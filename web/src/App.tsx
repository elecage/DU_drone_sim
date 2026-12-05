import { useEffect, useRef, useState } from "react";
import { SimClient } from "./sim/client";
import { STATE, type CourseSegment, type WindSetting } from "./sim/protocol";
import rules from "../../rules/ts-1jong.json";
import { SimScene, coursePoint, type ViewMode } from "./scene/scene";
import { DEFAULT_PROFILE, KeyboardSticks, readGamepad, toFunctions, type StickMode } from "./input/input";
import { supabase } from "./supabase";
import { saveFlight, type RecordedFlight } from "./data/api";
import { SidePanel, useAccount } from "./ui/SidePanel";
import { ComparisonView } from "./ui/Comparison";
import { WindControl, WindIndicator, windFromName } from "./ui/Wind";
import { GpsControl, GpsStatus, MiniMap, type GpsHud } from "./ui/Gps";
import { Checklist, loadResult, phaseStatus, type ChecklistResult } from "./ui/Checklist";

interface Hud {
  t: number;
  alt: number;
  heading: number;
  speed: number;
  onGround: boolean;
  armed: boolean;
  windX: number;
  windY: number;
  demoT: number;
  demoSegment: number;
  x: number;
  y: number;
  gpsX: number;
  gpsY: number;
  gps: GpsHud;
}

const MANEUVER_NAME: Record<string, string> = Object.fromEntries(rules.maneuvers.map((m) => [m.id, m.name]));
const RULES_JSON = JSON.stringify(rules);

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "pilot", label: "일반 조종" },
  { id: "fpv", label: "FPV" },
  { id: "examiner", label: "시험감독관" },
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SimScene | null>(null);
  const simRef = useRef<SimClient | null>(null);
  const [view, setView] = useState<ViewMode>("pilot");
  const [gps, setGps] = useState(false);
  const [stickMode, setStickMode] = useState<StickMode>(2);
  const stickModeRef = useRef(stickMode);
  stickModeRef.current = stickMode;
  const [airframe, setAirframe] = useState<{ name: string; provisional: boolean } | null>(null);
  const [inputSource, setInputSource] = useState("키보드");
  const [hud, setHud] = useState<Hud | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recordStartRef = useRef<Date | null>(null);
  const [recorded, setRecorded] = useState<RecordedFlight | null>(null);
  const [saveState, setSaveState] = useState<{ busy: boolean; msg?: string; ok?: boolean }>({ busy: false });
  const [flightsVersion, setFlightsVersion] = useState(0);
  const [wind, setWind] = useState<WindSetting>({ speed: 0, fromDeg: 90, gust: 0 });
  const windRef = useRef(wind);
  windRef.current = wind;
  const [showWind, setShowWind] = useState(false);
  const [showGps, setShowGps] = useState(false);
  const [rtk, setRtk] = useState(false);
  const [gpsSignal, setGpsSignal] = useState(true);
  const [showChecklist, setShowChecklist] = useState(false);
  const [check, setCheck] = useState<ChecklistResult>(() => loadResult("", ""));
  const checkRef = useRef(check);
  checkRef.current = check;
  const [demo, setDemo] = useState(false);
  const demoRef = useRef(false);
  const recordedDemoRef = useRef(false);
  const [showRef, setShowRef] = useState(true);
  const [showTrail, setShowTrail] = useState(true);
  const [course, setCourse] = useState<{ refPath: Float32Array; segments: CourseSegment[] } | null>(null);
  const account = useAccount();

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new SimScene(canvas);
    const sim = new SimClient();
    const keyboard = new KeyboardSticks();
    sceneRef.current = scene;
    simRef.current = sim;

    sim.onReady = (info) => {
      setAirframe({ name: info.airframeName, provisional: info.provisional });
      scene.setup(info.airframe, info.motorLayout, info.refPath, info.segments);
      setCourse({ refPath: info.refPath, segments: info.segments });
      sim.setWind(windRef.current);
    };
    sim.onDemo = (on) => {
      demoRef.current = on;
      setDemo(on);
    };
    sim.onError = setError;
    sim.onRecording = setRecording;
    sim.onRecorded = (r) => {
      setRecorded({
        ...r,
        startedAt: recordStartRef.current ?? new Date(),
        wind: windRef.current,
        demo: recordedDemoRef.current,
        checklist: checkRef.current,
      });
      setSaveState({ busy: false });
      scene.overlay?.showAnalyzed(
        r.data,
        r.meta.fields.length,
        r.perSample,
        rules.tolerances.position_radius_m,
        rules.tolerances.altitude_band_m,
      );
    };
    sim.init(`${import.meta.env.BASE_URL}airframes/generic-1jong.json`, RULES_JSON, coursePoint("H"));

    keyboard.attach();
    let lastFrame = performance.now();
    let hudTimer = 0;
    let lastSource = "";
    const obs = scene.scene.onBeforeRenderObservable.add(() => {
      const now = performance.now();
      const dt = (now - lastFrame) / 1000;
      lastFrame = now;

      // 입력: 키보드를 누르고 있으면 키보드 우선, 아니면 조종기
      const kb = keyboard.update(dt);
      const pad = readGamepad(DEFAULT_PROFILE);
      const useKb = keyboard.active || !pad;
      const raw = useKb ? kb : pad!.raw;
      const source = useKb ? "키보드" : `조종기: ${pad!.id}`;
      if (source !== lastSource) {
        lastSource = source;
        setInputSource(source);
      }
      sim.setSticks(toFunctions(raw, stickModeRef.current));

      const s = sim.latest;
      if (s) {
        scene.applyState(s);
        hudTimer += dt;
        if (hudTimer > 0.1) {
          hudTimer = 0;
          setHud({
            t: s[STATE.t],
            alt: s[STATE.skidAlt],
            heading: Math.round((s[STATE.headingDeg] + 360) % 360) % 360,
            speed: Math.hypot(s[STATE.vx], s[STATE.vy]),
            onGround: s[STATE.onGround] > 0.5,
            armed: s[STATE.armed] > 0.5,
            windX: s[STATE.windX],
            windY: s[STATE.windY],
            demoT: s[STATE.demoT],
            demoSegment: s[STATE.demoSegment],
            x: s[STATE.x],
            y: s[STATE.y],
            gpsX: s[STATE.gpsX],
            gpsY: s[STATE.gpsY],
            gps: {
              fix: s[STATE.gpsFix],
              sats: s[STATE.sats],
              hdop: s[STATE.hdop],
              homeX: s[STATE.homeX],
              homeY: s[STATE.homeY],
              rthPhase: s[STATE.rthPhase],
              active: s[STATE.gpsActive] > 0.5,
              signal: s[STATE.gpsSignal] > 0.5,
              rthAborted: s[STATE.rthAborted] > 0.5,
            },
          });
        }
      }
    });

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      scene.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Equal" || e.code === "NumpadAdd") scene.zoom(1.1);
      if (e.code === "Minus" || e.code === "NumpadSubtract") scene.zoom(1 / 1.1);
    };
    const onResize = () => scene.resize();
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    scene.run();

    return () => {
      scene.scene.onBeforeRenderObservable.remove(obs);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      keyboard.detach();
      sim.dispose();
      scene.dispose();
    };
  }, []);

  useEffect(() => sceneRef.current?.setView(view), [view]);
  useEffect(() => simRef.current?.setGps(gps), [gps]);
  useEffect(() => simRef.current?.setWind(wind), [wind]);
  useEffect(() => simRef.current?.rtk(rtk), [rtk]);
  useEffect(() => simRef.current?.gpsSignal(gpsSignal), [gpsSignal]);
  // 점검표 기본값: 로그인 이름·기체 이름
  useEffect(() => {
    setCheck((c) => ({
      ...c,
      inspector: c.inspector || account.profile?.display_name || "",
      airframe: c.airframe || airframe?.name || "",
    }));
  }, [account.profile?.display_name, airframe?.name]);
  useEffect(() => sceneRef.current?.overlay?.setReferenceVisible(showRef), [showRef, course]);
  useEffect(() => sceneRef.current?.overlay?.setTrailVisible(showTrail), [showTrail, course]);

  const toggleDemo = () => {
    if (demo) {
      simRef.current?.demo(false);
    } else {
      sceneRef.current?.overlay?.clearTrails();
      setRecorded(null);
      simRef.current?.demo(true);
    }
  };

  const resetToPad = () => {
    simRef.current?.reset(coursePoint("H"));
    sceneRef.current?.overlay?.clearTrails();
  };

  const toggleRecord = () => {
    if (recording) {
      simRef.current?.record(false);
    } else {
      recordStartRef.current = new Date();
      recordedDemoRef.current = demoRef.current;
      setRecorded(null);
      sceneRef.current?.overlay?.clearTrails();
      simRef.current?.record(true);
    }
  };

  const save = async () => {
    const uid = account.session?.user.id;
    if (!recorded || !uid) return;
    setSaveState({ busy: true });
    try {
      await saveFlight(uid, account.approvedClassId, recorded);
      setSaveState({ busy: false, ok: true, msg: "저장했습니다" });
      setFlightsVersion((v) => v + 1);
    } catch (e) {
      setSaveState({ busy: false, ok: false, msg: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="app">
      <canvas ref={canvasRef} className="view" />
      <div className="panel top">
        <strong>동서울대학교 드론 1종 시뮬레이터</strong>
        <span className="muted">개발 뼈대 v0.1</span>
      </div>
      <div className="panel controls">
        <div className="group">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? "on" : ""} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="group">
          <button className={!gps ? "on" : ""} onClick={() => setGps(false)}>자세모드(ATTI)</button>
          <button className={gps ? "on" : ""} onClick={() => setGps(true)}>GPS</button>
        </div>
        <div className="group">
          <button className={stickMode === 2 ? "on" : ""} onClick={() => setStickMode(2)}>모드 2</button>
          <button className={stickMode === 1 ? "on" : ""} onClick={() => setStickMode(1)}>모드 1</button>
        </div>
        <button onClick={resetToPad}>이착륙장으로 리셋</button>
        <button className={demo ? "on" : ""} onClick={toggleDemo} title="이착륙장에서 시험 코스 전체를 자동으로 비행해 보여줍니다">
          {demo ? "■ 데모 중지" : "▶ 데모 비행"}
        </button>
        <div className="group">
          <button className={showRef ? "on" : ""} onClick={() => setShowRef((v) => !v)}>
            기준 경로
          </button>
          <button className={showTrail ? "on" : ""} onClick={() => setShowTrail((v) => !v)}>
            내 궤적
          </button>
          <button onClick={() => sceneRef.current?.overlay?.clearTrails()}>지우기</button>
        </div>
        <button className={showGps ? "on" : ""} onClick={() => setShowGps((v) => !v)}>
          GPS 설정
        </button>
        <button
          disabled={!hud || hud.onGround || hud.gps.fix === 0 || !Number.isFinite(hud.gps.homeX) || demo}
          className={hud && hud.gps.rthPhase > 0 ? "on" : ""}
          onClick={() => simRef.current?.rth(!(hud && hud.gps.rthPhase > 0))}
          title="귀환 고도까지 상승한 뒤 홈 지점으로 돌아와 착륙합니다(GPS 필요)"
        >
          {hud && hud.gps.rthPhase > 0 ? "■ 귀환 취소" : "⌂ 자동 귀환"}
        </button>
        <button className={phaseStatus(check, "pre").done ? "" : "attn"} onClick={() => setShowChecklist(true)}>
          점검표 {phaseStatus(check, "pre").done ? "✓" : ""}
        </button>
        <button className={showWind ? "on" : ""} onClick={() => setShowWind((v) => !v)}>
          바람 {wind.speed > 0 ? `${wind.speed}m/s` : "없음"}
        </button>
        <button className={recording ? "rec on" : "rec"} onClick={toggleRecord}>
          {recording ? "■ 기록 종료" : "● 기록 시작"}
        </button>
      </div>
      {showGps && (
        <div className={`panel wind-panel ${showWind ? "second" : ""}`}>
          <GpsControl rtk={rtk} signal={gpsSignal} onRtk={setRtk} onSignal={setGpsSignal} />
        </div>
      )}
      {showChecklist && (
        <Checklist
          value={check}
          onChange={setCheck}
          onClose={() => setShowChecklist(false)}
          live={{
            gps: hud
              ? `${hud.gps.signal ? (["위치 미확정", "3D 확정", "RTK 확정"][hud.gps.fix] ?? "") : "신호 없음"} · 위성 ${hud.gps.sats}개`
              : "",
            wind: hud
              ? `${Math.hypot(hud.windX, hud.windY).toFixed(1)} m/s, ${windFromName(wind.fromDeg)}에서 (돌풍 ±${wind.gust})`
              : "",
            home: hud ? (Number.isFinite(hud.gps.homeX) ? "기록됨" : "아직 없음(시동할 때 기록)") : "",
          }}
        />
      )}
      {showWind && (
        <div className="panel wind-panel">
          <WindControl value={wind} onChange={setWind} />
        </div>
      )}
      {demo && hud && hud.demoT >= 0 && course && (
        <div className="panel demo-banner">
          <div className="muted">데모 비행 · {MANEUVER_NAME[course.segments[hud.demoSegment]?.maneuver] ?? ""}</div>
          <strong>{course.segments[hud.demoSegment]?.label}</strong>
          <div className="progress">
            <div
              style={{
                width: `${(100 * hud.demoT) / (course.segments.at(-1)!.t0 + course.segments.at(-1)!.duration)}%`,
              }}
            />
          </div>
        </div>
      )}
      <SidePanel account={account} flightsVersion={flightsVersion} />
      {recorded && (
        <div className="panel result">
          <strong>비행 기록{recorded.demo ? " (데모)" : ""}</strong>
          <div>
            시간 {recorded.summary.duration_s.toFixed(1)} s · 최고 고도 {recorded.summary.max_skid_alt_m.toFixed(2)} m
          </div>
          <div>
            이동 거리 {recorded.summary.distance_m.toFixed(1)} m · 최고 속도{" "}
            {recorded.summary.max_horizontal_speed_mps.toFixed(1)} m/s
          </div>
          <div className="muted">
            표본 {recorded.summary.samples}개 ({recorded.meta.sampleHz}Hz) · 자세모드 비율{" "}
            {(recorded.summary.atti_ratio * 100).toFixed(0)}%
          </div>
          <div className="row">
            {account.session ? (
              <button disabled={saveState.busy || saveState.ok} onClick={save}>
                {saveState.busy ? "저장 중…" : "저장"}
              </button>
            ) : (
              <span className="muted">{supabase ? "로그인하면 저장할 수 있습니다" : "오프라인 모드: 저장 안 됨"}</span>
            )}
            <button onClick={() => setRecorded(null)}>닫기</button>
          </div>
          {saveState.msg && <div className={saveState.ok ? "ok" : "error"}>{saveState.msg}</div>}
          {course && (
            <ComparisonView
              data={recorded.data}
              stride={recorded.meta.fields.length}
              perSample={recorded.perSample}
              comparison={recorded.comparison}
              refPath={course.refPath}
            />
          )}
        </div>
      )}
      <div className="panel hud">
        {hud ? (
          <>
            <div>시간 {hud.t.toFixed(1)} s</div>
            <div>고도(스키드) {hud.alt.toFixed(2)} m</div>
            <div>기수 {hud.heading.toFixed(0)}°</div>
            <div>수평 속도 {hud.speed.toFixed(1)} m/s</div>
            <div>
              {hud.onGround ? "지상" : "비행 중"} · {hud.armed ? "시동 켜짐" : "시동 꺼짐"}
            </div>
            <WindIndicator wx={hud.windX} wy={hud.windY} />
            <GpsStatus g={hud.gps} gpsSelected={gps} x={hud.x} y={hud.y} />
            {hud.armed && !phaseStatus(check, "pre").done && (
              <div className="warn">비행 전 점검을 마치지 않고 시동했습니다</div>
            )}
          </>
        ) : (
          <div>시뮬레이터 준비 중…</div>
        )}
        <div className="muted">입력: {inputSource}</div>
        {airframe && (
          <div className="muted">
            기체: {airframe.name}
            {airframe.provisional && " — 임시 제원"}
          </div>
        )}
        <div className="muted">서버: {supabase ? "Supabase 연결 설정됨" : "오프라인(설정 없음)"}</div>
        {error && <div className="error">오류: {error}</div>}
      </div>
      {hud && (
        <div className="panel map-panel">
          <MiniMap
            x={hud.x}
            y={hud.y}
            heading={hud.heading}
            gx={hud.gpsX}
            gy={hud.gpsY}
            hasFix={hud.gps.fix > 0}
            homeX={hud.gps.homeX}
            homeY={hud.gps.homeY}
            refPath={course?.refPath ?? null}
          />
          <div className="muted small">흰 화살표 = 기체, 파란 점 = GPS가 알려 준 위치</div>
        </div>
      )}
      <div className="panel help muted">
        왼쪽 스틱 W·A·S·D / 오른쪽 스틱 방향키 · 줌 휠 또는 +/−{demo && " · 데모 중에는 조종 입력이 무시됩니다"}
      </div>
    </div>
  );
}
