import { useEffect, useRef, useState } from "react";
import { SimClient } from "./sim/client";
import { STATE } from "./sim/protocol";
import { SimScene, coursePoint, type ViewMode } from "./scene/scene";
import { DEFAULT_PROFILE, KeyboardSticks, readGamepad, toFunctions, type StickMode } from "./input/input";
import { supabase } from "./supabase";
import { saveFlight, type RecordedFlight } from "./data/api";
import { SidePanel, useAccount } from "./ui/SidePanel";

interface Hud {
  t: number;
  alt: number;
  heading: number;
  speed: number;
  onGround: boolean;
}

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
  const account = useAccount();

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new SimScene(canvas);
    const sim = new SimClient();
    const keyboard = new KeyboardSticks();
    sceneRef.current = scene;
    simRef.current = sim;

    sim.onReady = (info) => setAirframe({ name: info.airframeName, provisional: info.provisional });
    sim.onError = setError;
    sim.onRecording = setRecording;
    sim.onRecorded = (r) => {
      setRecorded({ ...r, startedAt: recordStartRef.current ?? new Date() });
      setSaveState({ busy: false });
    };
    sim.init(`${import.meta.env.BASE_URL}airframes/generic-1jong.json`, coursePoint("H"));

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
            heading: (s[STATE.headingDeg] + 360) % 360,
            speed: Math.hypot(s[STATE.vx], s[STATE.vy]),
            onGround: s[STATE.onGround] > 0.5,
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

  const toggleRecord = () => {
    if (recording) {
      simRef.current?.record(false);
    } else {
      recordStartRef.current = new Date();
      setRecorded(null);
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
        <button onClick={() => simRef.current?.reset(coursePoint("H"))}>이착륙장으로 리셋</button>
        <button className={recording ? "rec on" : "rec"} onClick={toggleRecord}>
          {recording ? "■ 기록 종료" : "● 기록 시작"}
        </button>
      </div>
      <SidePanel account={account} flightsVersion={flightsVersion} />
      {recorded && (
        <div className="panel result">
          <strong>비행 기록</strong>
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
        </div>
      )}
      <div className="panel hud">
        {hud ? (
          <>
            <div>시간 {hud.t.toFixed(1)} s</div>
            <div>고도(스키드) {hud.alt.toFixed(2)} m</div>
            <div>기수 {hud.heading.toFixed(0)}°</div>
            <div>수평 속도 {hud.speed.toFixed(1)} m/s</div>
            <div>{hud.onGround ? "지상" : "비행 중"}</div>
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
      <div className="panel help muted">
        왼쪽 스틱 W·A·S·D / 오른쪽 스틱 방향키 · 줌 휠 또는 +/−
      </div>
    </div>
  );
}
