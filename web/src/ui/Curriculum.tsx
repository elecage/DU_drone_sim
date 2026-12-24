// 회차별 과정: 회차 목록·조종 가이드·조종기 조작도, 연습 중 단계 안내(코치), 실시간 스틱 표시.
import { uiText } from "./phone/usePhone";
import { useState } from "react";
import type { StickMode } from "../input/input";
import { HideBtn, ShowBtn } from "./Fold";
import type { Sticks as StickValues } from "../sim/protocol";
export type { StickValues };
import { variantText, type ExamVariant } from "../sim/variant";
import {
  curriculum,
  weekForVariant,
  type Course,
  speak,
  voiceSupported,
  type CheckItem,
  type StickGuideItem,
  type Week,
} from "../curriculum/curriculum";
import { safeSet } from "../store";

const DONE_KEY = "du-drone-sim.curriculum.done";
export function loadDone(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(DONE_KEY) ?? "{}");
  } catch {
    return {};
  }
}
export function saveDone(d: Record<string, string>) {
  safeSet(DONE_KEY, JSON.stringify(d));
}
/** 회차를 마친 것으로 적는다(이미 마쳤으면 처음 날짜를 둔다). 적은 날짜를 돌려준다 */
export function markDone(id: string): string {
  const d = loadDone();
  d[id] ??= new Date().toISOString();
  saveDone(d);
  return d[id];
}

const FN_NAME: Record<string, string> = {
  throttle: "스로틀",
  yaw: "러더",
  pitch: "엘리베이터",
  roll: "에일러론",
  csc: "시동(CSC)",
  all: "전체",
};

/** 모드별로 기능이 어느 스틱의 어느 축인지: [왼쪽/오른쪽, 세로/가로] */
function stickOf(fn: string, mode: StickMode): ["L" | "R", "v" | "h"] | null {
  if (fn === "yaw") return ["L", "h"];
  if (fn === "roll") return ["R", "h"];
  if (fn === "throttle") return [mode === 2 ? "L" : "R", "v"];
  if (fn === "pitch") return [mode === 2 ? "R" : "L", "v"];
  return null;
}

export function stickPlace(fn: string, mode: StickMode): string {
  const s = stickOf(fn, mode);
  if (!s) return "";
  return `${s[0] === "L" ? "왼쪽" : "오른쪽"} 스틱 ${s[1] === "v" ? "위아래" : "좌우"}`;
}

const ARROW = "#f2c230";

/** 스틱 한 개 그림. arrows: 중심에서 뻗는 방향 [x, y](위 +) 목록, dot: 스틱 위치 */
/** 바람 버팀 표시 색 */
const HOLD = "#fbb315";

function Gimbal({
  arrows,
  dot,
  hold,
  label,
}: {
  arrows: [number, number][];
  dot?: [number, number];
  /** 바람을 버티는 몫(주황 고리) */
  hold?: [number, number];
  label: string;
}) {
  // 가로 c = 44(그림 폭 88: 라벨 공간), 세로 중심 32
  const c = 44;
  const cy = 32;
  const k = 22;
  return (
    <svg className="gimbal" width="88" height="76" viewBox="0 0 88 76" role="img" aria-label={label}>
      <rect x="14" y="2" width="60" height="60" rx="8" fill="#191919" stroke="#474747" />
      <line x1={c} y1="6" x2={c} y2="58" stroke="#303030" />
      <line x1="18" y1={cy} x2="70" y2={cy} stroke="#303030" />
      {arrows.map(([ax, ay], i) => {
        const x2 = c + ax * k;
        const y2 = cy - ay * k;
        const len = Math.hypot(ax, ay) || 1;
        const ux = ax / len;
        const uy = -ay / len;
        const head = `${x2},${y2} ${x2 - ux * 7 - uy * 5},${y2 - uy * 7 + ux * 5} ${x2 - ux * 7 + uy * 5},${y2 - uy * 7 - ux * 5}`;
        return (
          <g key={i}>
            <line x1={c} y1={cy} x2={x2} y2={y2} stroke={ARROW} strokeWidth="3" strokeLinecap="round" />
            <polygon points={head} fill={ARROW} />
          </g>
        );
      })}
      {hold && Math.hypot(hold[0], hold[1]) > 0.02 && (
        <g>
          <line
            x1={c}
            y1={cy}
            x2={c + hold[0] * k}
            y2={cy - hold[1] * k}
            stroke={HOLD}
            strokeWidth="2"
            strokeDasharray="3 2"
          />
          <circle cx={c + hold[0] * k} cy={cy - hold[1] * k} r="7" fill="none" stroke={HOLD} strokeWidth="2" />
        </g>
      )}
      <circle
        cx={c + (dot?.[0] ?? 0) * k}
        cy={cy - (dot?.[1] ?? 0) * k}
        r="5"
        fill="#338ced"
        stroke="#191919"
        strokeWidth="2"
      />
      <text x={c} y="73" textAnchor="middle" fontSize="9.5" fill="#9c9c9c">
        {label}
      </text>
    </svg>
  );
}

/** 조작 한 가지를 모드에 맞춰 양쪽 스틱 그림으로 */
export function StickGuide({ item, mode }: { item: StickGuideItem; mode: StickMode }) {
  const L: [number, number][] = [];
  const R: [number, number][] = [];
  let dl: [number, number] | undefined;
  let dr: [number, number] | undefined;
  if (item.fn === "csc") {
    // 두 스틱 아래 안쪽
    L.push([0.75, -0.75]);
    R.push([-0.75, -0.75]);
    dl = [0.75, -0.75];
    dr = [-0.75, -0.75];
  } else {
    const s = stickOf(item.fn, mode);
    if (s) {
      const list = s[0] === "L" ? L : R;
      const dirs = item.dir === 0 ? [1, -1] : [item.dir];
      for (const d of dirs) list.push(s[1] === "v" ? [0, d] : [d, 0]);
      const dot: [number, number] | undefined =
        item.dir === 0 ? undefined : s[1] === "v" ? [0, item.dir * 0.75] : [item.dir * 0.75, 0];
      if (s[0] === "L") dl = dot;
      else dr = dot;
    }
  }
  const leftName = mode === 2 ? "스로틀·러더" : "엘리베이터·러더";
  const rightName = mode === 2 ? "엘리베이터·에일러론" : "스로틀·에일러론";
  return (
    <div className="stick-guide">
      <div className="pair">
        <Gimbal arrows={L} dot={dl} label={leftName} />
        <Gimbal arrows={R} dot={dr} label={rightName} />
      </div>
      <div>
        <strong>{FN_NAME[item.fn]}</strong>
        {stickOf(item.fn, mode) && <span className="muted small"> · {stickPlace(item.fn, mode)}</span>}
        <div>{item.text}</div>
      </div>
    </div>
  );
}

/** 실시간 스틱 위치(FC에 들어간 입력). 데모 조종사의 조작도 보인다 */
export function LiveSticks({
  sticks,
  mode,
  hold,
}: {
  sticks: StickValues;
  mode: StickMode;
  /** 바람을 버티는 몫(엘리베이터·에일러론) */
  hold?: { pitch: number; roll: number };
}) {
  const left: [number, number] = mode === 2 ? [sticks.yaw, sticks.throttle] : [sticks.yaw, sticks.pitch];
  const right: [number, number] = mode === 2 ? [sticks.roll, sticks.pitch] : [sticks.roll, sticks.throttle];
  const holdL: [number, number] | undefined = hold && mode === 1 ? [0, hold.pitch] : undefined;
  const holdR: [number, number] | undefined = hold
    ? mode === 2
      ? [hold.roll, hold.pitch]
      : [hold.roll, 0]
    : undefined;
  const arrow = (v: [number, number]): [number, number][] => (Math.hypot(v[0], v[1]) > 0.08 ? [v] : []);
  return (
    <div className="pair live-sticks" title={`조종기 입력(모드 ${mode})`}>
      <Gimbal arrows={arrow(left)} dot={left} hold={holdL} label={mode === 2 ? "스로틀·러더" : "엘리베이터·러더"} />
      <Gimbal
        arrows={arrow(right)}
        dot={right}
        hold={holdR}
        label={mode === 2 ? "엘리베이터·에일러론" : "스로틀·에일러론"}
      />
    </div>
  );
}

/** 데모 조종사가 바람을 버티는 몫을 말로. 없으면 null */
export function describeWindHold(hold: { pitch: number; roll: number }): string | null {
  const parts: string[] = [];
  const pct = (v: number) => `${Math.round(Math.abs(v) * 100)}%`;
  if (Math.abs(hold.roll) >= 0.02) parts.push(`에일러론 ${hold.roll > 0 ? "오른쪽" : "왼쪽"} ${pct(hold.roll)}`);
  if (Math.abs(hold.pitch) >= 0.02) parts.push(`엘리베이터 ${hold.pitch > 0 ? "앞" : "뒤"} ${pct(hold.pitch)}`);
  return parts.length ? parts.join(" · ") : null;
}

/** 지금 스틱 입력을 말로(가장 큰 조작 두 가지). `gps`: GPS 모드로 나는지(모르면 생략) — 중립일 때 뜻이 다르다 */
export function describeSticks(k: StickValues, gps?: boolean): string {
  // 두 스틱을 아래 안쪽(또는 바깥쪽)으로 모은 시동 조작(CSC): 오르내림이 아니다
  if (k.throttle < -0.8 && Math.abs(k.yaw) > 0.8 && k.pitch < -0.8 && Math.abs(k.roll) > 0.8)
    return "시동 조작(CSC): 두 스틱을 아래 안쪽으로 모음";
  const parts: [number, string][] = [
    [k.throttle, k.throttle > 0 ? "스로틀 올림(상승)" : "스로틀 내림(하강)"],
    [k.yaw, k.yaw > 0 ? "러더 오른쪽(기수 시계 방향)" : "러더 왼쪽(기수 반시계)"],
    [k.pitch, k.pitch > 0 ? "엘리베이터 앞(전진)" : "엘리베이터 뒤(후진)"],
    [k.roll, k.roll > 0 ? "에일러론 오른쪽" : "에일러론 왼쪽"],
  ];
  const act = parts.filter(([v]) => Math.abs(v) > 0.1).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  return act.length
    ? act
        .slice(0, 2)
        .map(([, t]) => t)
        .join(" + ")
    : gps === false
      ? "스틱 중립(자세모드: 수평만 유지 — 제자리에 서지 않고 흐르거나 바람에 밀림)"
      : gps === true
        ? "스틱 중립(GPS: 제자리 유지)"
        : "스틱 중립";
}

/** 회차 준비의 비행 모드: FPV는 앵글·아크로, 그 밖은 GPS·자세모드 */
function setupMode(st: Week["setup"]): string {
  if (st.start === "fpv") return st.acro ? "아크로 모드" : "앵글 모드(기울기 자동 복귀)";
  return st.gps ? "GPS 모드" : "자세모드(ATTI)";
}

/** 회차 준비의 시작 자리 */
function setupStart(start: string | undefined): string {
  switch (start) {
    case "H":
    case "pad":
      return "이착륙장";
    case "F_left":
      return "왼쪽 비상착륙장";
    case "F_right":
      return "비상착륙장";
    case "fpv":
      return "출발 게이트 앞";
    case "search":
      return "수색 출발점";
    case "recon":
      return "순찰 출발점";
    default:
      return "이착륙장";
  }
}

export function CurriculumPanel({
  selected,
  onSelect,
  mode,
  onDemo,
  onPractice,
  onMockExam,
  onClose,
  variant,
  course = curriculum,
  onTool,
}: {
  /** 🧭 코스 방향: 방향이 있는 회차는 이 방향으로 보여 준다 */
  variant: ExamVariant;
  /** 보여 줄 과정(기본: 1종 실기시험) */
  course?: Course;
  /** 회차 도구(약량 계산기·작업 판단 시나리오) 열기 */
  onTool?: (t: "calc" | "judge") => void;
  selected: string;
  onSelect: (id: string) => void;
  mode: StickMode;
  onDemo: (w: Week) => void;
  onPractice: (w: Week) => void;
  onMockExam: (w: Week) => void;
  onClose: () => void;
}) {
  const done = loadDone();
  // 데모·연습은 원래 회차를 넘기고(App이 방향을 맞춘다), 화면에는 방향을 맞춘 내용을 보여 준다
  const base = course.weeks.find((x) => x.id === selected) ?? course.weeks[0];
  const w = weekForVariant(base, variant);
  const readGuide = () => speak(`${w.week}회차, ${w.title}. ${w.guide.join(" ")}`, { force: true, mode: "interrupt" });
  return (
    <div className="checklist-backdrop" onClick={onClose}>
      <div className="panel curriculum" role="dialog" aria-label="회차별 과정" onClick={(e) => e.stopPropagation()}>
        <div className="cl-head">
          <div>
            <h3>회차별 과정</h3>
            <div className="muted small">
              {course.title} · {course.version} · 내용은 교수 검수 후 확정됩니다
            </div>
          </div>
          <button onClick={onClose}>닫기</button>
        </div>
        <div className="cur-body">
          <ol className="cur-weeks">
            {course.weeks.map((x) => (
              <li key={x.id}>
                <button className={x.id === w.id ? "on" : ""} onClick={() => onSelect(x.id)}>
                  <span className="wk">{x.week}회</span> {x.title}
                  {done[x.id] && <span className="ok"> ✓</span>}
                </button>
              </li>
            ))}
          </ol>
          <div className="cur-detail">
            <h3>
              {w.week}회차 · {w.title}
            </h3>
            <p>{w.summary}</p>
            {w.variant && (
              <div className="muted small">
                🧭 코스 방향을 따릅니다: {variantText(variant)} (메뉴의 🧭 코스 방향에서 바꿈)
              </div>
            )}
            <div className="row cur-actions">
              {base.demo.length > 0 && (
                <button
                  className="on"
                  onClick={() => onDemo(base)}
                  title="자동 조종으로 이번 회차 비행을 보여 줍니다(음성 해설)"
                >
                  ▶ 데모 보기
                </button>
              )}
              {w.tool && onTool && (
                <button onClick={() => onTool(w.tool!)}>
                  {w.tool === "calc" ? "🧮 약량 계산기" : "⚖ 작업 판단 시나리오"}
                </button>
              )}
              {w.mock_exam ? (
                <button onClick={() => onMockExam(base)}>📝 모의 평가 시작</button>
              ) : (
                <button onClick={() => onPractice(base)} title="단계별로 확인하며 연습합니다">
                  ✈ 단계별 연습 시작
                </button>
              )}
              {voiceSupported && <button onClick={readGuide}>🔊 설명 듣기</button>}
            </div>
            <div className="muted small">
              준비: {setupMode(w.setup)} · 바람{" "}
              {w.setup.wind.speed > 0 ? `${w.setup.wind.speed}m/s(돌풍 ±${w.setup.wind.gust})` : "없음"} · 시작{" "}
              {setupStart(w.setup.start)}
              {w.setup.liquid !== undefined && ` · 약액 ${w.setup.liquid}L`}
              {w.setup.speed_link && " · 속도 연동 유량"}
              {w.setup.display === "exam" && " · 보조 표시 없음"}
            </div>
            <h4>목표</h4>
            <ul>
              {w.goals.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
            <h4>조종 가이드</h4>
            {w.guide.map((p) => (
              <p key={p}>{p}</p>
            ))}
            {w.sticks.length > 0 && (
              <>
                <h4>조종기 조작 (모드 {mode})</h4>
                <div className="stick-guides">
                  {w.sticks.map((s, i) => (
                    <StickGuide key={i} item={s} mode={mode} />
                  ))}
                </div>
              </>
            )}
            {w.tips.length > 0 && (
              <>
                <h4>요령</h4>
                <ul>
                  {w.tips.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </>
            )}
            {w.mistakes.length > 0 && (
              <>
                <h4>자주 하는 실수</h4>
                <ul>
                  {w.mistakes.map((t) => (
                    <li key={t} className="warn">
                      {t}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {w.steps.length > 0 && (
              <>
                <h4>연습 단계</h4>
                <ol>
                  {w.steps.map((s, i) => (
                    <li key={i}>
                      {s.say}
                      {s.hold_s ? <span className="muted small"> ({s.hold_s}초 유지)</span> : null}
                    </li>
                  ))}
                </ol>
              </>
            )}
            <h4>통과 기준</h4>
            <p>{w.pass}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 연습 중 단계 안내 */
export function LessonCoach({
  week,
  step,
  done,
  items,
  hold,
  sticks,
  mode,
  gpsActive,
  onRepeat,
  onSkip,
  onRestart,
  onStop,
  onOpen,
}: {
  week: Week;
  step: number;
  done: boolean;
  items: CheckItem[];
  hold: number;
  sticks: StickValues | null;
  mode: StickMode;
  /** GPS 모드로 나는지(스틱 중립의 뜻) */
  gpsActive?: boolean;
  onRepeat: () => void;
  onSkip: () => void;
  onRestart: () => void;
  onStop: () => void;
  onOpen: () => void;
}) {
  const s = week.steps[step];
  const need = s?.hold_s ?? 0;
  const [hidden, setHidden] = useState(false);
  if (hidden)
    return (
      <div className="panel coach folded">
        <ShowBtn
          label={done ? `${week.week}회차 완료` : `${week.week}회차 단계 ${step + 1}/${week.steps.length}`}
          onClick={() => setHidden(false)}
        />
      </div>
    );
  return (
    <div className="panel coach" aria-live="polite">
      <div className="row coach-head">
        <strong>
          {week.week}회차 · {week.title}
        </strong>
        <span className="muted small">{done ? "완료" : `단계 ${step + 1} / ${week.steps.length}`}</span>
        <HideBtn label="단계 안내" onClick={() => setHidden(true)} />
      </div>
      {done ? (
        <>
          <div className="coach-say ok">모든 단계를 마쳤습니다.</div>
          <div className="muted small">통과 기준: {week.pass}</div>
        </>
      ) : (
        s && (
          <>
            <div className="coach-say">{uiText(s.say)}</div>
            <ul className="coach-checks">
              {items.map((i) => (
                <li key={i.label} className={i.ok ? "ok" : "bad"}>
                  {i.ok ? "✓" : "✗"} {uiText(i.label)}
                </li>
              ))}
            </ul>
            {need > 0 && (
              <div className="coach-hold" title={`${need}초 유지`}>
                <div style={{ width: `${hold * 100}%` }} />
                <span>
                  {(hold * need).toFixed(1)} / {need}초 유지
                </span>
              </div>
            )}
          </>
        )
      )}
      {sticks && (
        <div className="coach-sticks">
          <LiveSticks sticks={sticks} mode={mode} />
          <span className="muted small">{describeSticks(sticks, gpsActive)}</span>
        </div>
      )}
      <div className="row">
        {!done && <button onClick={onRepeat}>🔊 다시 듣기</button>}
        {!done && <button onClick={onSkip}>건너뛰기</button>}
        <button onClick={onRestart}>처음부터</button>
        <button onClick={onOpen}>설명 보기</button>
        <button onClick={onStop}>끝내기</button>
      </div>
    </div>
  );
}
