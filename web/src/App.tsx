import { useEffect, useRef, useState } from "react";
import { SimClient } from "./sim/client";
import { STATE, type CourseSegment, type ExamScore, type WindSetting } from "./sim/protocol";
import rules from "../../rules/ts-1jong.json";
import { SimScene, coursePoint, type ViewMode } from "./scene/scene";
import { DEFAULT_PROFILE, KeyboardSticks, readGamepad, toFunctions, type StickMode } from "./input/input";
import { supabase } from "./supabase";
import { downloadFlightLog, saveFlight, type FlightRow, type RecordedFlight } from "./data/api";
import { SidePanel, useAccount } from "./ui/SidePanel";
import { ComparisonView } from "./ui/Comparison";
import { WindControl, WindIndicator, windFromName } from "./ui/Wind";
import { GpsControl, GpsStatus, MiniMap, type GpsHud } from "./ui/Gps";
import { Checklist, loadResult, phaseStatus, type ChecklistResult } from "./ui/Checklist";
import { ExamView } from "./ui/Exam";
import { DisplayPanel, loadDisplay, saveDisplay, type DisplaySettings } from "./ui/Display";
import { ReplayBar, sampleSegments } from "./ui/Replay";
import { Replay } from "./replay/replay";
import { SPLIT_VIEWS } from "./scene/scene";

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

interface ReplaySession {
  replay: Replay;
  perSample: Float32Array;
  segOf: Int32Array;
  exam: ExamScore;
  title: string;
}

const SPLIT_LABEL: Record<string, string> = { pilot: "조종자", chase: "추적", top: "위(위쪽 = 전방)", side: "옆(오른쪽에서)" };

function hudFrom(s: Float64Array): Hud {
  return {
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
  };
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
  // 오른쪽 위 설정 창은 한 번에 하나만 연다
  const [openPanel, setOpenPanel] = useState<"wind" | "gps" | "display" | null>(null);
  const togglePanel = (p: "wind" | "gps" | "display") => setOpenPanel((o) => (o === p ? null : p));
  const [display, setDisplay] = useState<DisplaySettings>(loadDisplay);
  const [rtk, setRtk] = useState(false);
  const [gpsSignal, setGpsSignal] = useState(true);
  const [showChecklist, setShowChecklist] = useState(false);
  const [check, setCheck] = useState<ChecklistResult>(() => loadResult("", ""));
  const checkRef = useRef(check);
  checkRef.current = check;
  const [demo, setDemo] = useState(false);
  const demoRef = useRef(false);
  const recordedDemoRef = useRef(false);
  const [course, setCourse] = useState<{ refPath: Float32Array; segments: CourseSegment[] } | null>(null);
  const account = useAccount();
  const airframeInfoRef = useRef<import("./sim/protocol").AirframeInfo | null>(null);
  // 리플레이: 화면 루프가 읽는 값은 ref, 화면 표시는 state(10Hz로 갱신)
  const [rp, setRp] = useState<ReplaySession | null>(null);
  const rpLive = useRef<{ session: ReplaySession | null; t: number; playing: boolean; speed: number }>({
    session: null,
    t: 0,
    playing: false,
    speed: 1,
  });
  const [rpT, setRpT] = useState(0);
  const [rpPlaying, setRpPlaying] = useState(false);
  const [rpSpeed, setRpSpeed] = useState(1);
  const [rpView, setRpView] = useState<ViewMode | "split">("chase");
  const [showExam, setShowExam] = useState(true);
  const closeReplayRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new SimScene(canvas);
    const sim = new SimClient();
    const keyboard = new KeyboardSticks();
    sceneRef.current = scene;
    simRef.current = sim;

    sim.onReady = (info) => {
      setAirframe({ name: info.airframeName, provisional: info.provisional });
      airframeInfoRef.current = info.airframe;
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

      // 리플레이 중이면 기록에서 보간한 상태를, 아니면 시뮬레이터 상태를 그린다
      const live = rpLive.current;
      let s = sim.latest;
      if (live.session) {
        const r = live.session.replay;
        if (live.playing) {
          live.t = Math.min(r.t1, live.t + dt * live.speed);
          if (live.t >= r.t1) {
            live.playing = false;
            setRpPlaying(false);
          }
        }
        s = r.stateAt(live.t);
      }
      if (s) {
        scene.applyState(s);
        hudTimer += dt;
        if (hudTimer > 0.1) {
          hudTimer = 0;
          setHud(hudFrom(s));
          if (live.session) setRpT(live.t);
        }
      }
    });

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      scene.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    const onKey = (e: KeyboardEvent) => {
      const live = rpLive.current;
      if (live.session && !(e.target instanceof HTMLInputElement)) {
        const r = live.session.replay;
        const seekBy = (d: number) => {
          live.t = Math.min(r.t1, Math.max(r.t0, live.t + d));
          setRpT(live.t);
        };
        if (e.code === "Escape") closeReplayRef.current();
        else if (e.code === "Space") {
          e.preventDefault();
          live.playing = !live.playing;
          if (live.playing && live.t >= r.t1) live.t = r.t0;
          setRpPlaying(live.playing);
        } else if (e.code === "ArrowLeft") seekBy(-5);
        else if (e.code === "ArrowRight") seekBy(5);
        else if (e.code === "Comma") seekBy(-1 / 50);
        else if (e.code === "Period") seekBy(1 / 50);
      }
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
  useEffect(() => {
    saveDisplay(display);
    const o = sceneRef.current?.overlay;
    o?.setReferenceVisible(display.refLine);
    o?.setZonesVisible(display.zones);
    o?.setTrailVisible(display.trail);
  }, [display, course]);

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

  // ── 리플레이 ──
  const openReplay = (data: Float32Array, stride: number, perSample: Float32Array, exam: ExamScore, wind: WindSetting | null, title: string) => {
    const scene = sceneRef.current;
    if (!scene || !course) return;
    const replay = new Replay(data, stride, airframeInfoRef.current, wind);
    const segOf = sampleSegments(perSample, course.refPath);
    const session: ReplaySession = { replay, perSample, segOf, exam, title };
    simRef.current?.pause(true);
    scene.replayMode = true;
    scene.overlay?.showAnalyzed(data, stride, perSample, rules.tolerances.position_radius_m, rules.tolerances.altitude_band_m);
    // 이륙 1초 전부터
    let first = 0;
    while (first < replay.n && data[first * stride + 8] < 0.05) first++;
    const t0 = Math.max(replay.t0, (first < replay.n ? data[first * stride] : replay.t0) - 1);
    rpLive.current = { session, t: t0, playing: true, speed: rpLive.current.speed };
    setRp(session);
    setRpT(t0);
    setRpPlaying(true);
    setRpSpeed(rpLive.current.speed);
    applyRpView(rpView);
  };

  const closeReplay = () => {
    const scene = sceneRef.current;
    rpLive.current = { ...rpLive.current, session: null, playing: false };
    setRp(null);
    if (scene) {
      scene.replayMode = false;
      scene.setSplit(false);
      scene.setView(view);
    }
    simRef.current?.pause(false);
  };

  closeReplayRef.current = closeReplay;

  const applyRpView = (v: ViewMode | "split") => {
    const scene = sceneRef.current;
    setRpView(v);
    if (!scene) return;
    if (v === "split") scene.setSplit(true);
    else {
      scene.setSplit(false);
      scene.setView(v);
    }
  };

  const rpSeek = (t: number) => {
    const r = rpLive.current.session?.replay;
    if (!r) return;
    rpLive.current.t = Math.min(r.t1, Math.max(r.t0, t));
    setRpT(rpLive.current.t);
  };

  const replaySaved = async (row: FlightRow) => {
    if (!row.log_path) throw new Error("이 기록에는 원본 로그가 없습니다");
    if (!simRef.current) return;
    const raw = await downloadFlightLog(row.log_path);
    const { data, analysis } = await simRef.current.analyze(raw);
    const who = row.profiles?.display_name ? `${row.profiles.display_name} · ` : "";
    setRecorded(null);
    openReplay(
      data,
      row.auto_score?.fields?.length ?? 15,
      analysis.perSample,
      analysis.exam,
      row.auto_score?.wind ?? null,
      `${who}${new Date(row.started_at).toLocaleString("ko-KR")}`,
    );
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
      <div className="panel top" hidden={!!rp}>
        <strong>동서울대학교 드론 1종 시뮬레이터</strong>
        <span className="muted">1종 실기시험 연습</span>
      </div>
      <div className="panel controls" hidden={!!rp}>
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
        <button
          className={openPanel === "display" ? "on" : ""}
          onClick={() => togglePanel("display")}
          title="보조 창(상태 정보·미니맵 등)과 기준 경로·허용 범위·궤적 표시를 켜고 끕니다"
        >
          ⚙ 화면 표시
        </button>
        <button className={openPanel === "gps" ? "on" : ""} onClick={() => togglePanel("gps")}>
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
        <button className={openPanel === "wind" ? "on" : ""} onClick={() => togglePanel("wind")}>
          바람 {wind.speed > 0 ? `${wind.speed}m/s` : "없음"}
        </button>
        <button className={recording ? "rec on" : "rec"} onClick={toggleRecord}>
          {recording ? "■ 기록 종료" : "● 기록 시작"}
        </button>
      </div>
      {openPanel === "display" && !rp && (
        <div className="panel wind-panel">
          <DisplayPanel
            value={display}
            onChange={setDisplay}
            onClearTrail={() => sceneRef.current?.overlay?.clearTrails()}
            onClose={() => setOpenPanel(null)}
          />
        </div>
      )}
      {openPanel === "gps" && !rp && (
        <div className="panel wind-panel">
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
      {openPanel === "wind" && !rp && (
        <div className="panel wind-panel">
          <WindControl value={wind} onChange={setWind} />
        </div>
      )}
      {demo && !rp && display.demoBanner && hud && hud.demoT >= 0 && course && (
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
      <SidePanel account={account} flightsVersion={flightsVersion} onReplay={course ? replaySaved : undefined} />
      {rp && course && (
        <ReplayBar
          replay={rp.replay}
          t={rpT}
          playing={rpPlaying}
          speed={rpSpeed}
          view={rpView}
          stickMode={stickMode}
          segments={course.segments}
          segOf={rp.segOf}
          perSample={rp.perSample}
          events={rp.exam.events}
          title={rp.title}
          showExam={showExam}
          showDisplay={openPanel === "display"}
          onToggleDisplay={() => togglePanel("display")}
          onPlay={(on) => {
            const live = rpLive.current;
            if (on && live.session && live.t >= live.session.replay.t1) live.t = live.session.replay.t0;
            live.playing = on;
            setRpPlaying(on);
          }}
          onSeek={rpSeek}
          onSpeed={(v) => {
            rpLive.current.speed = v;
            setRpSpeed(v);
          }}
          onView={applyRpView}
          onToggleExam={() => setShowExam((v) => !v)}
          onClose={closeReplay}
        />
      )}
      {rp && openPanel === "display" && (
        <div className="panel display-replay">
          <DisplayPanel value={display} onChange={setDisplay} replay onClose={() => setOpenPanel(null)} />
        </div>
      )}
      {rp && showExam && (
        <div className="panel exam-panel">
          <strong>자동 채점</strong>
          <ExamView exam={rp.exam} onSeek={rpSeek} />
        </div>
      )}
      {rp && rpView === "split" && (
        <div className="split-labels" aria-hidden>
          {SPLIT_VIEWS.map((v, i) => (
            <span key={v} className={`split-label q${i}`}>
              {SPLIT_LABEL[v]}
            </span>
          ))}
        </div>
      )}
      {recorded && !rp && (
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
            <button
              onClick={() =>
                openReplay(
                  recorded.data,
                  recorded.meta.fields.length,
                  recorded.perSample,
                  recorded.exam,
                  recorded.wind,
                  `방금 기록한 비행${recorded.demo ? " (데모)" : ""}`,
                )
              }
            >
              ▶ 리플레이
            </button>
            <button onClick={() => setRecorded(null)}>닫기</button>
          </div>
          {saveState.msg && <div className={saveState.ok ? "ok" : "error"}>{saveState.msg}</div>}
          <ExamView exam={recorded.exam} />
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
      {!rp && !display.hud && hud && (hud.gps.rthAborted || !hud.gps.signal || hud.gps.rthPhase > 0 || error) && (
        <div className="panel alerts">
          {!hud.gps.signal && <div className="bad">GPS 신호 없음 — 자세모드로 동작</div>}
          {hud.gps.rthPhase > 0 && <div className="warn">⌂ 자동 귀환 중</div>}
          {hud.gps.rthAborted && <div className="bad">자동 귀환 중단: GPS 위치 없음 — 직접 조종하세요</div>}
          {error && <div className="error">오류: {error}</div>}
        </div>
      )}
      <div className="panel hud" hidden={!!rp || !display.hud}>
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
      {hud && !rp && display.minimap && (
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
      <div className="panel help muted" hidden={!!rp || !display.help}>
        왼쪽 스틱 W·A·S·D / 오른쪽 스틱 방향키 · 줌 휠 또는 +/−{demo && " · 데모 중에는 조종 입력이 무시됩니다"}
      </div>
    </div>
  );
}
