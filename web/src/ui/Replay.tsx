// 리플레이 조작 막대: 재생·일시정지, 속도, 타임라인(기동 구간·감점 표시), 시점 선택, 스틱 입력 표시.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import rules from "../../../rules/ts-1jong.json";
import {
  REF_STRIDE,
  STATE,
  STATE_LEN,
  type CourseSegment,
  type DamageEvent,
  type ExamEvent,
  type ExamEventKind,
} from "../sim/protocol";
import { damageLine } from "./damageText";
import type { Replay, ReplaySticks } from "../replay/replay";
import type { ViewMode } from "../scene/scene";
import type { StickMode } from "../input/input";
import { COLORS } from "../scene/paths";
import { safeSet } from "../store";

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const MANEUVER_NAME: Record<string, string> = Object.fromEntries(rules.maneuvers.map((m) => [m.id, m.name]));

export const REPLAY_VIEWS: { id: ViewMode | "split"; label: string }[] = [
  { id: "pilot", label: "조종자" },
  { id: "examiner", label: "감독관" },
  { id: "chase", label: "추적" },
  { id: "top", label: "위" },
  { id: "side", label: "옆" },
  { id: "fpv", label: "FPV" },
  { id: "split", label: "4분할" },
];

const EVENT_COLOR: Record<ExamEventKind, string> = {
  hesitation: COLORS.warning,
  heading: COLORS.warning,
  stop: COLORS.critical,
  hover_fail: COLORS.critical,
  stick_check: COLORS.warning,
};
const EVENT_NAME: Record<ExamEventKind, string> = {
  hesitation: "머뭇거림",
  heading: "기수 이탈",
  stop: "멈춤",
  hover_fail: "정지비행 미달",
  stick_check: "조종면 점검 안 함",
};

interface Span {
  t0: number;
  t1: number;
  maneuver: string;
}

/** 표본별 기준 경로 구간 번호(-1 = 지상) */
export function sampleSegments(perSample: Float32Array, refPath: Float32Array): Int32Array {
  const n = perSample.length / 3;
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const j = perSample[i * 3];
    out[i] = j < 0 ? -1 : refPath[j * REF_STRIDE + 5];
  }
  return out;
}

export function ReplayBar({
  replay,
  t,
  playing,
  speed,
  view,
  stickMode,
  segments,
  segOf,
  perSample,
  events,
  damage,
  title,
  showExam,
  showDisplay,
  onToggleDisplay,
  pathToggles,
  onPlay,
  onSeek,
  onSpeed,
  onView,
  onToggleExam,
  onClose,
  examTools = true,
  scoreSheet = examTools,
  onAnalyze,
  analyzing = false,
}: {
  /** 과정 비행: 분석 창 열기/닫기(지나온 길이 기록돼 있을 때) */
  onAnalyze?: () => void;
  analyzing?: boolean;
  /** 실기시험 비행이면 기준 경로 버튼을 보인다(과정 비행은 숨김) */
  examTools?: boolean;
  /** 채점표 버튼: 시험 비행은 시험 채점표, 과정 비행은 과정 기준 채점표(결과가 기록돼 있을 때) */
  scoreSheet?: boolean;
  replay: Replay;
  t: number;
  playing: boolean;
  speed: number;
  view: ViewMode | "split";
  stickMode: StickMode;
  segments: CourseSegment[];
  segOf: Int32Array;
  perSample: Float32Array;
  events: ExamEvent[];
  damage: DamageEvent[];
  title: string;
  showExam: boolean;
  showDisplay: boolean;
  onToggleDisplay: () => void;
  /** 기준 경로·허용 범위 바로 켜기/끄기 버튼 */
  pathToggles?: ReactNode;
  onPlay: (on: boolean) => void;
  onSeek: (t: number) => void;
  onSpeed: (s: number) => void;
  onView: (v: ViewMode | "split") => void;
  onToggleExam: () => void;
  onClose: () => void;
}) {
  const spans = useMemo(() => {
    const out: Span[] = [];
    const n = replay.n;
    for (let i = 0; i < n; i++) {
      const s = segOf[i];
      if (s < 0) continue;
      const m = segments[s]?.maneuver ?? "";
      const ti = replay.data[i * replay.stride];
      const last = out.at(-1);
      if (last && last.maneuver === m) last.t1 = ti;
      else out.push({ t0: ti, t1: ti, maneuver: m });
    }
    return out;
  }, [replay, segOf, segments]);

  // 아래 화면(4분할의 아래 칸 등)을 보려고 접을 수 있다. 접으면 재생·시간·펼치기만 남는다(브라우저에 기억)
  const [folded, setFolded] = useState(() => localStorage.getItem("du-drone-sim.replayFolded") === "1");
  useEffect(() => void safeSet("du-drone-sim.replayFolded", folded ? "1" : "0"), [folded]);
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty("--rp-bar-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--rp-bar-h");
    };
  }, []);

  const i = replay.index(t);
  const s = replay.stateAt(t, new Float64Array(STATE_LEN));
  const seg = segOf[i] >= 0 ? segments[segOf[i]] : null;
  const dh = perSample[i * 3 + 1];
  const dv = perSample[i * 3 + 2];
  const active = events.filter((e) => t >= e.t && t <= e.t + e.duration_s);
  const rel = t - replay.t0;
  const frame = 1 / 50;

  if (folded)
    return (
      <div ref={barRef} className="panel replay-bar folded" role="region" aria-label="리플레이">
        <div className="rp-row">
          <button
            className="rp-fold"
            aria-expanded={false}
            aria-label="리플레이 창 펼치기"
            title="리플레이 창 펼치기"
            onClick={() => setFolded(false)}
          >
            ▲
          </button>
          <strong>리플레이</strong>
          <button className="play" onClick={() => onPlay(!playing)} title="재생/일시정지 (스페이스)">
            {playing ? "⏸" : "▶"}
          </button>
          <span className="num">
            {fmt(rel)} / {fmt(replay.duration)}
          </span>
          <button onClick={onClose} title="리플레이를 닫고 비행 화면으로 돌아갑니다 (Esc)">
            닫기 ✕
          </button>
        </div>
      </div>
    );

  return (
    <div ref={barRef} className="panel replay-bar" role="region" aria-label="리플레이">
      <div className="rp-row">
        <button
          className="rp-fold"
          aria-expanded={true}
          aria-label="리플레이 창 접기"
          title="리플레이 창 접기 — 아래 화면을 가리지 않게"
          onClick={() => setFolded(true)}
        >
          ▼
        </button>
        <strong>리플레이</strong>
        <span className="muted">{title}</span>
        <span className="spacer" />
        {examTools && pathToggles}
        <button className={showDisplay ? "on" : ""} onClick={onToggleDisplay} title="기준 경로·허용 범위·궤적 표시">
          ⚙ 표시
        </button>
        {onAnalyze && (
          <button className={analyzing ? "on" : ""} onClick={onAnalyze} title="기록 끝의 결과와 지나온 길로 분석합니다">
            🔬 분석
          </button>
        )}
        {scoreSheet && (
          <button className={showExam ? "on" : ""} onClick={onToggleExam}>
            채점표
          </button>
        )}
        <button onClick={onClose} title="리플레이를 닫고 비행 화면으로 돌아갑니다 (Esc)">
          닫기 ✕
        </button>
      </div>
      <Timeline replay={replay} t={t} spans={spans} events={events} damage={damage} exam={examTools} onSeek={onSeek} />
      <div className="rp-row">
        <div className="group">
          <button onClick={() => onSeek(t - 5)} title="5초 뒤로 (←)">
            ⏪
          </button>
          <button onClick={() => onSeek(t - frame)} title="한 프레임 뒤로 (,)">
            ⏮
          </button>
          <button className="play" onClick={() => onPlay(!playing)} title="재생/일시정지 (스페이스)">
            {playing ? "⏸" : "▶"}
          </button>
          <button onClick={() => onSeek(t + frame)} title="한 프레임 앞으로 (.)">
            ⏭
          </button>
          <button onClick={() => onSeek(t + 5)} title="5초 앞으로 (→)">
            ⏩
          </button>
        </div>
        <span className="num">
          {fmt(rel)} / {fmt(replay.duration)}
        </span>
        <div className="group" aria-label="재생 속도">
          {SPEEDS.map((v) => (
            <button key={v} className={speed === v ? "on" : ""} onClick={() => onSpeed(v)}>
              {v}×
            </button>
          ))}
        </div>
        <div className="group" aria-label="시점">
          {REPLAY_VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? "on" : ""} onClick={() => onView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <div className="rp-row rp-info">
        <Sticks sticks={replay.sticks(t)} mode={stickMode} />
        <div className="rp-now">
          <div>
            <span className="muted">
              {seg ? MANEUVER_NAME[seg.maneuver] : s[STATE.onGround] > 0.5 ? "지상" : "비행 중"}
            </span>{" "}
            {seg?.label ?? ""}
          </div>
          <div className="num">
            고도 {Math.max(0, s[STATE.skidAlt]).toFixed(2)}m · 기수{" "}
            {Math.round((s[STATE.headingDeg] + 360) % 360) % 360}° · 속도{" "}
            {Math.hypot(s[STATE.vx], s[STATE.vy]).toFixed(1)}m/s
            {seg && (
              <>
                {" "}
                · 기준 경로와 수평{" "}
                <span className={dh > rules.tolerances.position_radius_m ? "warn" : ""}>{dh.toFixed(2)}m</span> / 고도{" "}
                <span className={dv > rules.tolerances.altitude_band_m ? "warn" : ""}>{dv.toFixed(2)}m</span>
              </>
            )}
          </div>
          <div>
            {active.map((e, k) => (
              <span key={k} className={e.kind === "stop" || e.kind === "hover_fail" ? "bad" : "warn"}>
                ▲ {e.text}{" "}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function fmt(s: number) {
  const m = Math.floor(Math.max(0, s) / 60);
  const r = Math.max(0, s) - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, "0")}`;
}

function Timeline({
  replay,
  t,
  spans,
  events,
  damage,
  exam,
  onSeek,
}: {
  replay: Replay;
  t: number;
  spans: Span[];
  events: ExamEvent[];
  damage: DamageEvent[];
  /** 실기시험 코스 비행인지(감점 표시 설명은 시험 비행에만) */
  exam: boolean;
  onSeek: (t: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null);
  const H = 42;
  const { t0, duration } = replay;
  const xOf = (tt: number) => ((tt - t0) / Math.max(1e-6, duration)) * w;
  const tOf = (x: number) => t0 + (x / w) * duration;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ro = new ResizeObserver(() => setW(c.clientWidth));
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, H);
    ctx.fillStyle = "#191919";
    ctx.fillRect(0, 0, w, H);
    // 기동 구간: 번갈아 밝기를 바꾼 띠 + 이름
    ctx.font = "10px system-ui, sans-serif";
    ctx.textBaseline = "top";
    spans.forEach((s, k) => {
      const x0 = xOf(s.t0);
      const x1 = Math.max(x0 + 1, xOf(s.t1));
      ctx.fillStyle = k % 2 ? "#303030" : "#3b3b3b";
      ctx.fillRect(x0, 2, x1 - x0, 16);
      const name = MANEUVER_NAME[s.maneuver] ?? "";
      if (x1 - x0 > ctx.measureText(name).width + 6) {
        ctx.fillStyle = "#9c9c9c";
        ctx.fillText(name, x0 + 3, 5);
      }
    });
    // 감점 사건
    for (const e of events) {
      const x0 = xOf(e.t);
      const x1 = Math.max(x0 + 3, xOf(e.t + e.duration_s));
      ctx.fillStyle = EVENT_COLOR[e.kind];
      ctx.fillRect(x0, 22, x1 - x0, 12);
    }
    // 충돌·파손: 아래 줄에 세모(추락은 빨강)
    for (const e of damage) {
      const x = xOf(e.t);
      ctx.fillStyle = e.kind === "crash" || e.kind === "tip_over" ? COLORS.critical : COLORS.warning;
      ctx.beginPath();
      ctx.moveTo(x, 35);
      ctx.lineTo(x - 5, H - 1);
      ctx.lineTo(x + 5, H - 1);
      ctx.closePath();
      ctx.fill();
    }
    // 재생 위치
    const px = xOf(t);
    ctx.fillStyle = "#efefef";
    ctx.fillRect(px - 1, 0, 2, H);
    if (hover) {
      ctx.fillStyle = "#efefef55";
      ctx.fillRect(hover.x, 0, 1, H);
    }
  });

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(w, Math.max(0, e.clientX - r.left));
  };
  const hoverEvents = hover ? events.filter((e) => hover.t >= e.t - 0.5 && hover.t <= e.t + e.duration_s + 0.5) : [];
  const hoverSpan = hover ? spans.find((s) => hover.t >= s.t0 && hover.t <= s.t1) : undefined;
  const hoverDamage = hover ? damage.filter((e) => Math.abs(hover.t - e.t) < Math.max(0.5, replay.duration / 150)) : [];

  return (
    <div className="rp-timeline">
      <canvas
        ref={ref}
        style={{ width: "100%", height: H }}
        aria-label="타임라인: 눌러서 이동"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          onSeek(tOf(pick(e)));
        }}
        onPointerMove={(e) => {
          const x = pick(e);
          setHover({ x, t: tOf(x) });
          if (e.buttons & 1) onSeek(tOf(x));
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hover && (
        <div className="rp-tip" style={{ left: Math.min(hover.x, w - 220) }}>
          <div className="num">{fmt(hover.t - t0)}</div>
          {hoverSpan && <div className="muted">{MANEUVER_NAME[hoverSpan.maneuver]}</div>}
          {hoverEvents.map((e, k) => (
            <div key={k}>
              <span style={{ color: EVENT_COLOR[e.kind] }}>■</span> {EVENT_NAME[e.kind]}: {e.text}
            </div>
          ))}
          {hoverDamage.map((e, k) => (
            <div key={`d${k}`}>
              <span style={{ color: e.kind === "crash" || e.kind === "tip_over" ? COLORS.critical : COLORS.warning }}>
                ▲
              </span>{" "}
              {damageLine(e)}
            </div>
          ))}
        </div>
      )}
      <div className="rp-legend muted small">
        {exam && (
          <>
            {" "}
            <span>
              <span style={{ color: COLORS.warning }}>■</span> 머뭇거림·기수 이탈
            </span>
            <span>
              <span style={{ color: COLORS.critical }}>■</span> 멈춤·정지비행 미달
            </span>
          </>
        )}{" "}
        {damage.length > 0 && (
          <span>
            <span style={{ color: COLORS.critical }}>▲</span> 충돌·파손·추락
          </span>
        )}
      </div>
    </div>
  );
}

/** 조종기 스틱 위치(기록된 입력). 모드에 따라 왼쪽·오른쪽 스틱 배치가 다르다 */
function Sticks({ sticks, mode }: { sticks: ReplaySticks; mode: StickMode }) {
  const left = mode === 2 ? [sticks.yaw, sticks.throttle] : [sticks.yaw, sticks.pitch];
  const right = mode === 2 ? [sticks.roll, sticks.pitch] : [sticks.roll, sticks.throttle];
  const box = (v: number[], label: string) => (
    <div className="stick" aria-label={label}>
      <div className="stick-dot" style={{ left: `${50 + 42 * v[0]}%`, top: `${50 - 42 * v[1]}%` }} />
      <span className="stick-label">{label}</span>
    </div>
  );
  return (
    <div className="sticks" title={`조종 입력(모드 ${mode})`}>
      {box(left, "왼쪽")}
      {box(right, "오른쪽")}
    </div>
  );
}
