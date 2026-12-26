// 비행 전 기체 점검(구호): 기체 주위를 돌며 부위를 가까이 보고 "○○ 이상 무!" 구호를 외친다.
// 순서·구호는 rules/checklist-1jong.json 의 walkaround 에서 읽는다(교수가 고치면 화면이 함께 바뀜).
// 결과는 점검표(비행 전 점검)의 해당 항목에 양호/불량으로 표시된다.
import { uiText } from "./phone/usePhone";
import { useEffect, useRef } from "react";
import checklist from "../../../rules/checklist-1jong.json";
import type { ChecklistResult, Mark } from "./Checklist";
import type { PreflightScore } from "../sim/protocol";

interface RawStep {
  focus: string;
  per_rotor?: boolean;
  text: string;
  look: string;
  items: string[];
  live?: string;
  callout: string;
}
interface RawDefect {
  id: string;
  focus: string;
  text: string;
  fix: string;
}
type Walk = {
  name: string;
  steps: RawStep[];
  done_callout: string;
  defects?: { chance: number; kinds: RawDefect[] };
};
const WALK = checklist.walkaround as unknown as Walk;
/** 비행 후 점검(착륙해 시동을 끈 뒤) */
const WALK_POST = (checklist as unknown as { walkaround_post: Walk }).walkaround_post;
/** 비행 전(pre)·비행 후(post) 점검 */
export type WalkPhase = "pre" | "post";
const walkOf = (phase: WalkPhase) => (phase === "post" ? WALK_POST : WALK);

/** 점검 연습용으로 기체에 심은 이상 하나 */
export interface Defect {
  /** 화면에 그리는 모양(drone.ts setDefect) */
  kind: string;
  rotor?: number;
  /** "3번 프로펠러 날 끝 파손" */
  text: string;
  fix: string;
  /** 이 이상을 찾아야 하는 점검 단계 */
  stepKey: string;
}

/**
 * 낮은 확률(rules의 defects.chance)로 이상 하나를 고른다. 없으면 null.
 * `rand`는 테스트에서 고정할 수 있게 받는다.
 */
export function rollDefect(
  steps: WalkStep[],
  rotors: number,
  /** 나올 확률(없으면 rules의 기본값) */
  chance?: number,
  rand: () => number = Math.random,
): Defect | null {
  const d = WALK.defects;
  if (!d || !d.kinds.length || rand() >= (chance ?? d.chance)) return null;
  const k = d.kinds[Math.floor(rand() * d.kinds.length)];
  const rotor = k.focus === "rotor" ? Math.floor(rand() * Math.max(1, rotors)) : undefined;
  const step = steps.find((s) => s.focus === k.focus && (rotor === undefined || s.rotor === rotor));
  if (!step) return null;
  const fill = (t: string) => t.replaceAll("{n}", String((rotor ?? 0) + 1));
  return { kind: k.id, rotor, text: fill(k.text), fix: fill(k.fix), stepKey: step.key };
}

/**
 * 이번 점검에 심을 이상: 보통은 낮은 확률로 무작위.
 * 시연·테스트용으로 주소에 ?defect=prop-tip-2 처럼 주면 그 이상을(2 = 로터 번호), ?defect=none 이면 이상 없이.
 */
export function pickDefect(steps: WalkStep[], rotors: number, chance?: number): Defect | null {
  const want =
    new URLSearchParams(window.location.search).get("defect") ?? (window as unknown as { __defect?: string }).__defect;
  if (!want) return rollDefect(steps, rotors, chance);
  const m = /^([a-z]+(?:-[a-z]+)*?)(?:-(\d+))?$/.exec(want);
  const k = m && WALK.defects?.kinds.find((x) => x.id === m[1]);
  if (!k) return null;
  const rotor = k.focus === "rotor" ? Math.max(0, Number(m[2] ?? 1) - 1) : undefined;
  const step = steps.find((s) => s.focus === k.focus && (rotor === undefined || s.rotor === rotor));
  if (!step) return null;
  const fill = (t: string) => t.replaceAll("{n}", String((rotor ?? 0) + 1));
  return { kind: k.id, rotor, text: fill(k.text), fix: fill(k.fix), stepKey: step.key };
}

export interface WalkStep {
  key: string;
  focus: string;
  rotor?: number;
  text: string;
  look: string;
  items: string[];
  live?: string;
  callout: string;
}

/** ok: 이상 무 · bad: 불량 · fixed: 불량이었다가 수리해서 이상 무 */
export type StepResult = "ok" | "bad" | "fixed";
export const isOk = (r: StepResult | undefined) => r === "ok" || r === "fixed";

/** 로터 수에 맞춰 점검 단계를 펼친다({n} = 로터 번호, {dir} = 회전 방향). phase: 비행 전·비행 후 */
export function walkSteps(
  rotors: number,
  clockwise: (i: number) => boolean | null,
  phase: WalkPhase = "pre",
): WalkStep[] {
  // 비행 후 단계는 키 앞에 p를 붙인다(비행 전 결과와 섞이지 않게)
  const pfx = phase === "post" ? "p" : "";
  return walkOf(phase).steps.flatMap((s, k) => {
    if (!s.per_rotor) return [{ ...s, key: `${pfx}${k}` }];
    return Array.from({ length: rotors }, (_, i) => {
      const cw = clockwise(i);
      const fill = (t: string) =>
        t
          .replaceAll("{n}", String(i + 1))
          .replaceAll("{dir}", cw == null ? "CW/CCW" : cw ? "시계 방향(CW)" : "반시계 방향(CCW)");
      return {
        ...s,
        key: `${pfx}${k}-${i}`,
        rotor: i,
        text: fill(s.text),
        look: fill(s.look),
        callout: fill(s.callout),
      };
    });
  });
}

export const DONE_CALLOUT = WALK.done_callout;
export const POST_DONE_CALLOUT = WALK_POST.done_callout;
/** 점검 이름(화면 제목) */
export const walkName = (phase: WalkPhase) => walkOf(phase).name;

/** 모의 평가 결과에 남길 비행 전 점검 요약 */
export function preflightScore(
  steps: WalkStep[],
  results: Record<string, StepResult>,
  armedBeforeDone: boolean,
  durationS: number,
  /** found: 앞서 불량으로 찾았다 · repaired: 수리했다(뒤에 다시 이상 무로 확인해도 그대로) */
  defect?: (Defect & { found?: boolean; repaired?: boolean }) | null,
): PreflightScore {
  const ok = steps.filter((s) => isOk(results[s.key])).length;
  const markedBad = (k: string) => results[k] === "bad" || results[k] === "fixed";
  return {
    done: steps.every((s) => results[s.key]),
    total: steps.length,
    ok,
    // 심은 이상을 불량으로 표시한 것은 맞게 찾은 것이라 따로 센다
    bad: steps.filter((s) => markedBad(s.key) && s.key !== defect?.stepKey).map((s) => s.text),
    skipped: steps.filter((s) => !results[s.key]).map((s) => s.text),
    armed_before_done: armedBeforeDone,
    duration_s: Math.round(durationS),
    ...(defect
      ? {
          defect: {
            text: defect.text,
            found: !!defect.found || markedBad(defect.stepKey),
            repaired: !!defect.repaired || results[defect.stepKey] === "fixed",
          },
        }
      : {}),
  };
}

/** 점검표 항목을 눌렀을 때 3D 화면에서 가까이 볼 부위 */
export function focusForItem(id: string): { part: string; rotor?: number } {
  const items = (checklist.phases as unknown as { sections: { items: { id: string; focus?: string }[] }[] }[])
    .flatMap((p) => p.sections)
    .flatMap((s) => s.items);
  const own = items.find((i) => i.id === id)?.focus;
  if (own) return { part: own };
  const step = WALK.steps.find((s) => s.items.includes(id));
  if (!step) return { part: "overview" };
  return { part: step.per_rotor ? "rotors" : step.focus };
}

/**
 * 단계 결과를 점검표에 옮긴다. 한 항목이 여러 단계에 나오면 하나라도 불량이면 불량,
 * 모두 이상 무일 때만 양호. 아직 안 본 단계가 있으면 그 항목은 건드리지 않는다.
 */
export function applyToChecklist(
  r: ChecklistResult,
  steps: WalkStep[],
  results: Record<string, StepResult>,
): ChecklistResult {
  const marks: Record<string, Mark> = { ...r.marks };
  const notes = { ...r.notes };
  const ids = [...new Set(steps.flatMap((s) => s.items))];
  let changed = false;
  for (const id of ids) {
    const mine = steps.filter((s) => s.items.includes(id));
    const bad = mine.filter((s) => results[s.key] === "bad");
    const fixed = mine.filter((s) => results[s.key] === "fixed");
    const next: Mark | undefined = bad.length ? "bad" : mine.every((s) => isOk(results[s.key])) ? "ok" : undefined;
    if (!next) continue;
    const note =
      next === "bad"
        ? `불량: ${bad.map((s) => s.text).join(", ")}`
        : fixed.length
          ? `수리함: ${fixed.map((s) => s.text).join(", ")}`
          : undefined;
    if (marks[id] !== next) {
      marks[id] = next;
      changed = true;
    }
    if (note !== undefined && notes[id] !== note) {
      notes[id] = note;
      changed = true;
    } else if (note === undefined && /^(불량|수리함): /.test(notes[id] ?? "")) {
      // 점검이 남긴 메모만 지우고, 학생이 직접 쓴 메모는 둔다
      delete notes[id];
      changed = true;
    }
  }
  if (!changed) return r;
  const completed = { ...r.completed };
  // 고치면 다시 완료 확인(비행 후 점검 항목이면 비행 후 쪽만)
  if (ids.every((id) => id.startsWith("post-"))) delete completed.post;
  else delete completed.pre;
  return { ...r, marks, notes, completed };
}

export function InspectionPanel({
  steps,
  index,
  results,
  live,
  auto,
  exam,
  note,
  onSkip,
  onStopDemo,
  onMark,
  onRepair,
  onGo,
  onOpenChecklist,
  onClose,
  phase = "pre",
}: {
  /** 비행 전(pre)·비행 후(post) 점검 */
  phase?: WalkPhase;
  steps: WalkStep[];
  /** steps.length 이면 끝(요약) */
  index: number;
  results: Record<string, StepResult>;
  live: Record<string, string>;
  /** 데모 비행 전 자동 점검: 버튼 없이 저절로 넘어간다 */
  auto?: boolean;
  /** 모의 평가: 구호·확인 내용을 보여 주지 않는다(학생이 직접 외침) */
  exam?: boolean;
  /** 눈에 띄게 보여 줄 한 줄(데모에서 찾은 이상·정비) */
  note?: { text: string; tone: "ok" | "bad" };
  onSkip?: () => void;
  onStopDemo?: () => void;
  onMark: (r: "ok" | "bad") => void;
  /** 불량으로 표시한 부위를 고쳐 이상 무로 바꾼다 */
  onRepair: () => void;
  onGo: (i: number) => void;
  onOpenChecklist: () => void;
  onClose: () => void;
}) {
  const step = steps[index];
  // 단계마다 "이상 무" 버튼에 초점을 둔다. 툴바의 점검 버튼에 초점이 남아 있으면 Enter가 점검을 닫아 버린다
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okRef.current?.focus({ preventScroll: true });
  }, [step]);
  // Enter = 이상 무 (글자 입력 중이 아닐 때)
  useEffect(() => {
    if (!step || auto) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.repeat || t?.closest("input, textarea, select, button")) return;
      if (e.key === "Enter") {
        e.preventDefault();
        onMark("ok");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, auto, onMark]);

  const okN = steps.filter((s) => isOk(results[s.key])).length;
  const bad = steps.filter((s) => results[s.key] === "bad");
  const cur = step ? results[step.key] : undefined;
  return (
    <div
      className="panel coach inspect-panel"
      role="dialog"
      aria-label={phase === "post" ? "비행 후 점검" : "비행 전 기체 점검"}
    >
      <div className="row">
        <strong>🔍 {walkName(phase)}</strong>
        <span className="muted small">
          {Math.min(index + 1, steps.length)}/{steps.length}
        </span>
      </div>
      <div className="inspect-dots" aria-hidden>
        {steps.map((s, i) => (
          <button
            key={s.key}
            tabIndex={-1}
            className={`dot ${results[s.key] ?? ""} ${i === index ? "cur" : ""}`}
            title={s.text}
            onClick={() => !auto && onGo(i)}
          />
        ))}
      </div>
      {step ? (
        <>
          <div className="coach-say">{step.text}</div>
          {exam ? (
            <div className="inspect-callout" aria-label="구호">
              📣 모의 평가: 부위를 가리키며 구호를 직접 외치세요
            </div>
          ) : (
            <>
              <div className="small">{step.look}</div>
              {step.live && live[step.live] && <div className="small live">지금: {live[step.live]}</div>}
              <div className="inspect-callout" aria-label="구호">
                📣 “{step.callout}”
              </div>
            </>
          )}
          {note && <div className={`inspect-note ${note.tone}`}>{note.text}</div>}
          <div className="muted small">
            {auto
              ? "데모: 비행 전에 기체를 이렇게 점검합니다. 끝나면 이륙합니다."
              : uiText("가리키며 구호를 외치세요. 화면을 끌면 돌려 보고, 휠·+/−로 가까이 봅니다.")}
          </div>
          {auto ? (
            <div className="row">
              <button className="on" onClick={onSkip}>
                점검 건너뛰고 비행 ▶
              </button>
              <button onClick={onStopDemo} title="Esc 키">
                ■ 데모 중지
              </button>
            </div>
          ) : null}
          {!auto && cur && (
            <div className={`small ${cur === "bad" ? "bad" : "ok"}`}>
              {cur === "ok"
                ? "✓ 이상 무로 표시함"
                : cur === "fixed"
                  ? "🔧 수리함 → 이상 무"
                  : "✗ 불량으로 표시함 — 고쳤으면 🔧 수리, 그대로 두려면 다음 ▶"}
            </div>
          )}
          <div className="row" hidden={auto}>
            {cur === "bad" && (
              <button className="on repair" onClick={onRepair} title="부품을 수리하거나 교체하고 이상 무로 바꿉니다">
                🔧 수리
              </button>
            )}
            <button ref={okRef} className={cur === "bad" ? "" : "on"} onClick={() => onMark("ok")} title="Enter 키">
              ✓ 이상 무
            </button>
            <button onClick={() => onMark("bad")}>✗ 불량</button>
            <button disabled={index === 0} onClick={() => onGo(index - 1)}>
              ◀ 이전
            </button>
            <button onClick={() => onGo(index + 1)}>다음 ▶</button>
            <button onClick={onClose} title="Esc 키">
              닫기
            </button>
          </div>
        </>
      ) : auto ? (
        <div className="coach-say ok">✓ “{DONE_CALLOUT}” 곧 이륙합니다.</div>
      ) : exam ? (
        <>
          <div>
            {okN + bad.length < steps.length
              ? `아직 확인하지 않은 곳이 ${steps.length - okN - bad.length}곳 있습니다(평가에 반영). 위 점을 눌러 갈 수 있습니다.`
              : phase === "post"
                ? `비행 후 점검을 마쳤습니다${bad.length ? ` (불량 ${bad.length}곳 — 정비 요청)` : ""}. 곧 채점합니다.`
                : `비행 전 점검을 마쳤습니다${bad.length ? ` (수리하지 않은 불량 ${bad.length}곳)` : ""}. 닫고 시동을 걸어 이륙하세요.`}
          </div>
          <div className="row">
            <button onClick={() => onGo(0)}>처음부터</button>
            <button className="on" onClick={onClose}>
              닫기
            </button>
          </div>
        </>
      ) : (
        <>
          {bad.length > 0 ? (
            <div className="bad">
              불량 {bad.length}곳: {bad.map((s) => s.text).join(", ")}. 정비 후 다시 점검하세요. 불량 상태로는 비행하지
              않습니다.
            </div>
          ) : okN === steps.length ? (
            <div className="coach-say ok">✓ “{phase === "post" ? POST_DONE_CALLOUT : DONE_CALLOUT}”</div>
          ) : (
            <div>아직 확인하지 않은 곳이 {steps.length - okN}곳 있습니다. 위 점을 눌러 해당 부위로 갈 수 있습니다.</div>
          )}
          <div className="muted small">
            홈 지점·모터 회전·저고도 점검은 시동을 건 뒤 점검표에서 표시하고, 점검표에서 “비행 전 점검 완료”를 누르세요.
          </div>
          <div className="row">
            <button className="on" onClick={onOpenChecklist}>
              점검표 열기
            </button>
            <button onClick={() => onGo(0)}>처음부터</button>
            <button onClick={onClose}>닫기</button>
          </div>
        </>
      )}
    </div>
  );
}
