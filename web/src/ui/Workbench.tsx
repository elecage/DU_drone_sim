// 조립 작업대(제작 시뮬레이터): 저장한 조립 기체를 실제 순서대로 조립한다.
// 공구를 골라 볼트를 정해진 토크로 조이고(꾹 눌러 조이다 놓기), 인두 온도·가열 시간·납 양을 맞춰 납땜하고,
// 비행제어기 방향·UART 배선(TX↔RX)·배터리 극성을 맞추고, 멀티미터로 단락을 검사한 뒤 프롭을 회전 방향에 맞게 단다.
// 실수는 결함으로 남아(Fault) 시험 비행에서 드러난다.
import { useOverlay, useWarnUnload } from "./useOverlay";
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { Preview, type PreviewApi } from "./BuildPreview";
import { KitIcon, ToolIcon } from "./KitIcons";
import { LockTask, OrientTask, PlumbTask, useStepLive, type Done } from "./DragTasks";
import { AtSpot, Hands, StageCtx, type StageCtxValue } from "./Stage";
import type { HandEnd, HandsLive } from "../scene/connectors";
import { GpsTask, HarnessTask, MotorOrderTask, PowerTask, RxTask } from "./WiringTasks";
import { motorLabel, planFor, posName, type Plan } from "../build/wiring";
import { BARE, blockersOf, needsMap, overheated, solderLeft, suckOnce, wickStep } from "../build/undo";
import { POWER_SOLDER } from "../build/assembly";
import { kitFor, scoreAssembly, type Action, type KitItem, type Mistake } from "../build/kit";
import { pushAssessment } from "../data/assessments";
import { josa } from "../build/maintbench";
import type { BoltLive, BuildVisual, PartGroup, SolderLive, SolderQuality, StepLive } from "../scene/builtdrone";
import type { SavedBuild } from "../build/builds";
import {
  FAULT_TEXT,
  TOOL_NAME,
  assemblySteps,
  faultWhere,
  judgeBolt,
  judgeSolder,
  solderNeed,
  type SolderSpec,
  motorSpinsCw,
  type Fault,
  type Step,
  type Tool,
} from "../build/assembly";

/** 실수와 결함 목록(조립 중에 펼친 목록과 끝난 뒤 결과가 같이 쓴다). redo: 결함 옆에 다시 하는 단추를 둔다 */
function MistakeItems({
  mistakes,
  faults,
  plan,
  redo,
}: {
  mistakes: Mistake[];
  faults: Fault[];
  plan: Plan;
  redo?: (f: Fault) => ReactNode;
}) {
  return (
    <>
      {mistakes.map((m, i) => (
        <li key={`m${i}`} className="warn">
          {m.kind === "order" ? "⏱ 순서: " : m.kind === "wrong_part" ? "🧩 부품: " : "📍 자리: "}
          {m.text}
        </li>
      ))}
      {faults.map((f, i) => (
        <li key={i} className="bad">
          ⛔ {faultWhere(f, plan)}
          {FAULT_TEXT[f.kind]}
          {"why" in f && f.why ? ` (${f.why})` : ""}
          {redo?.(f)}
        </li>
      ))}
    </>
  );
}

const ORDER: PartGroup[] = ["frame", "motors", "stack", "wiring", "electronics", "battery", "props"];

/** 꾹 누르고 있는 동안 값이 오른다(토크·가열·납 양) */
/** 납땜·납 제거 꾹 누르기에서 한 번 그릴 때 더하는 시간 상한(초) */
const SOLDER_MAX_DT = 0.1;
/** 꾹 누르는 동안 rate/초로 max까지 오르는 값. maxDt: 한 번 그릴 때 더하는 시간의 상한(초) */
function useHold(rate: number, max: number, maxDt = Infinity) {
  const [v, setV] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!held) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(maxDt, (now - last) / 1000);
      last = now;
      setV((x) => Math.min(max, x + rate * dt));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [held, rate, max, maxDt]);
  const bind = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      // 꺼진 단추에도 포인터 신호는 온다(공구 없이 조여지지 않게)
      if (e.currentTarget.disabled) return;
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      setHeld(true);
    },
    onPointerUp: () => setHeld(false),
    onPointerLeave: () => setHeld(false),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setHeld(true);
      }
    },
    onKeyUp: (e: React.KeyboardEvent) => e.code === "Space" && setHeld(false),
  };
  return { v, held, bind, reset: () => setV(0) };
}

/** 누르는 자리 둘레의 고리: 지금 값(주황)과 알맞은 범위(초록) — 0~1 */
function ringStyle(v: number, band: [number, number] | null): React.CSSProperties {
  const d = (x: number) => `${Math.round(Math.max(0, Math.min(1, x)) * 360)}deg`;
  const fill = `conic-gradient(#ffb347 0 ${d(v)}, transparent ${d(v)})`;
  const ok = band
    ? `conic-gradient(transparent ${d(band[0])}, #3fbf6f ${d(band[0])} ${d(band[1])}, transparent 0)`
    : "none";
  return { "--fill": fill, "--band": ok } as React.CSSProperties;
}

/** 바늘 게이지(0~max, 초록 띠 = 알맞은 범위) */
function Gauge({ v, max, band, unit }: { v: number; max: number; band: [number, number] | null; unit: string }) {
  const ang = (x: number) => -120 + (240 * Math.min(x, max)) / max;
  const arc = (a0: number, a1: number, r: number) => {
    const p = (a: number) => [50 + r * Math.sin((a * Math.PI) / 180), 55 - r * Math.cos((a * Math.PI) / 180)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1}`;
  };
  const a = ang(v);
  return (
    <svg viewBox="0 0 100 70" className="wb-gauge" aria-label={`${v.toFixed(2)} ${unit}`}>
      <path d={arc(-120, 120, 40)} stroke="#555" strokeWidth="6" fill="none" />
      {band && <path d={arc(ang(band[0]), ang(band[1]), 40)} stroke="#3fbf6f" strokeWidth="6" fill="none" />}
      <line
        x1="50"
        y1="55"
        x2={50 + 36 * Math.sin((a * Math.PI) / 180)}
        y2={55 - 36 * Math.cos((a * Math.PI) / 180)}
        stroke="#ffb347"
        strokeWidth="2.5"
      />
      <text x="50" y="68" textAnchor="middle" fontSize="10" fill="#ddd">
        {v.toFixed(2)} {unit}
      </text>
    </svg>
  );
}

export function BoltTask({
  step,
  tool,
  done,
  live,
  hint = true,
}: {
  step: Extract<Step, { kind: "bolt" }>;
  tool: Tool | null;
  done: Done;
  /** 연습 모드: 알맞은 토크 범위를 보여 준다(평가 모드는 숨김) */
  hint?: boolean;
  /** 3D 미리보기에 지금 나사(몇 번째·토크)를 알린다 */
  live: MutableRefObject<BoltLive | null>;
}) {
  const b = step.bolt;
  const [length, setLength] = useState<number | undefined>(undefined);
  const [lock, setLock] = useState(false);
  const max = b.torque[1] * 1.6;
  const hold = useHold(max / 3, max);
  const [n, setN] = useState(0);
  useEffect(() => {
    live.current = {
      step: step.id,
      n,
      torque: hold.v,
      band: b.torque,
      lengthMm: length,
      tool,
      hex: b.hex,
      lock,
    };
  }, [live, step.id, n, hold.v, b.torque, length, tool, b.hex, b.threadlock, lock]);
  useEffect(
    () => () => {
      live.current = null;
    },
    [live],
  );
  const [acc, setAcc] = useState<{ faults: Fault[]; notes: string[] }>({ faults: [], notes: [] });
  /** 마지막으로 조인 토크(같은 나사가 많으면 나머지를 같은 방법으로 한 번에) */
  const [lastTorque, setLastTorque] = useState<number | null>(null);
  const needLen = !!b.lengths && length === undefined;
  /** 방금 조인 나사 결과(연습 모드에서 바로 알려 준다) */
  const [said, setSaid] = useState<string | null>(null);
  /** 나사 하나(또는 남은 나사 모두)를 이 토크로 조였다 */
  const finishOne = (torque = hold.v, all = false) => {
    if (torque <= 0) return;
    const r = judgeBolt(step, { tool, length, threadlock: lock, torque });
    const next = { faults: [...acc.faults, ...r.faults], notes: [...acc.notes, ...r.notes] };
    hold.reset();
    setLastTorque(torque);
    setSaid(
      r.faults.length
        ? `✗ ${r.faults.map((f) => ("why" in f && f.why ? f.why : FAULT_TEXT[f.kind].split(" — ")[0])).join(" · ")}`
        : `✓ ${torque.toFixed(2)} N·m — 잘 조였습니다`,
    );
    if (all || n + 1 >= b.count) {
      // 같은 결함은 한 번만
      // 같은 결함(같은 자리·같은 까닭)은 한 번만 — 토크 숫자가 달라도
      const seen = new Set<string>();
      const key = (f: Fault) =>
        JSON.stringify({ ...f, why: "why" in f ? f.why?.replace(/^[\d.]+ N·m — /, "") : undefined });
      done({
        faults: next.faults.filter((f) => !seen.has(key(f)) && !!seen.add(key(f))),
        notes: [...new Set(next.notes)],
      });
    } else {
      setAcc(next);
      setN(n + 1);
    }
  };
  return (
    <div className="wb-task">
      {/* 나사 머리 위에서 바로: 꾹 누르면 공구가 돌고, 둘레의 고리가 토크 */}
      <AtSpot id={`screw:${step.id}:${n}`}>
        <button
          className="wb-ring wb-hold"
          disabled={!tool || needLen}
          {...hold.bind}
          aria-label="꾹 눌러 조이기"
          title={tool ? "나사를 꾹 눌러 조이기" : "공구함에서 공구를 드세요"}
          style={ringStyle(hold.v / max, hint ? [b.torque[0] / max, b.torque[1] / max] : null)}
        />
        <span className="wb-ringtext small">
          {!tool ? "공구를 드세요" : needLen ? "나사 길이를 고르세요" : `${hold.v.toFixed(2)} N·m`}
        </span>
        {hold.v > 0 && !hold.held && (
          <button className="wb-lift" onClick={() => finishOne()}>
            {n + 1 >= b.count ? "공구 떼기" : "다음 나사로"}
          </button>
        )}
      </AtSpot>
      <div className="small">
        나사 <b>{b.screw}</b> × {b.count}개{hint ? ` · 알맞은 토크 ${b.torque[0]}~${b.torque[1]} N·m` : ""}
      </div>
      {b.lengths && (
        <div className="row wrap" role="radiogroup" aria-label="나사 길이">
          <span className="small">나사 길이</span>
          {b.lengths.options.map((l) => (
            <button key={l} className={length === l ? "on" : ""} onClick={() => setLength(l)}>
              {l} mm
            </button>
          ))}
        </div>
      )}
      <label className="choice small">
        <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> 나사산에 고정제(청색)
        바르기
      </label>
      <div className="row">
        <Gauge v={hold.v} max={max} band={hint ? b.torque : null} unit="N·m" />
        <div className="col">
          <div className="small">
            {n + 1}/{b.count}번째 나사 · 들고 있는 공구: <b>{tool ? TOOL_NAME[tool] : "없음"}</b>
          </div>
          <div className="small muted">3D 화면의 나사를 꾹 누르면 조여집니다(키보드는 스페이스)</div>
          {/* 같은 나사가 많을 때(암·관절 볼트 8~16개): 두 개를 조인 뒤에는 나머지를 같은 공구·토크·고정제로 */}
          {n >= 2 && n < b.count && lastTorque !== null && hold.v <= 0 && (
            <button onClick={() => finishOne(lastTorque, true)}>
              나머지 {b.count - n}개도 같은 토크로(대각선 순서)
            </button>
          )}
          {!tool && <span className="warn small">아래 공구함에서 공구를 고르세요</span>}
          {hint && b.threadlock && !lock && (
            <span className="warn small">금속끼리 조이는 나사 — 고정제를 바르지 않으면 토크가 맞아도 풀립니다</span>
          )}
          {hint && said && <span className={`small ${said.startsWith("✓") ? "ok" : "warn"}`}>{said}</span>}
          {needLen && <span className="warn small">나사 길이를 먼저 고르세요</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * 납땜 이음을 옆에서 본 모양: 패드(금)·선(구리)과 그 위로 녹아 퍼진 납.
 * 적으면 패드·선 끝이 드러나고, 알맞으면 선을 감싼 오목한 원뿔(반짝임), 많으면 볼록한 덩어리가 이웃 패드까지.
 * 덜 데우면 납이 녹지 않고 회색 공으로 얹히고, 너무 데우면 패드가 타서 들뜬다.
 */
function JointView({
  amount,
  melted,
  burnt = false,
  small = false,
}: {
  amount: number;
  melted: boolean;
  burnt?: boolean;
  small?: boolean;
}) {
  const a = Math.min(amount, 2.2);
  const label = small ? (a < 0.6 ? "적음" : a <= 1.35 ? "알맞음" : "넘침") : null;
  // 오목한 원뿔(알맞음) → 볼록(넘침)으로: 가운데 높이와 퍼짐
  const h = 6 + 16 * Math.min(1, a);
  const spread = 16 + 22 * Math.min(1, a) + Math.max(0, a - 1.35) * 60;
  const bulge = a > 1.35 ? -12 : 10; // 음수면 볼록
  return (
    <svg viewBox="0 0 160 70" className={small ? "wb-joint small" : "wb-joint"} aria-label={label ?? "이음 모양"}>
      {/* 기판·패드 두 개(이웃 패드는 오른쪽) */}
      <rect x="0" y="52" width="160" height="18" fill="#16351f" />
      <rect
        x="40"
        y="48"
        width="44"
        height="5"
        fill={burnt ? "#5a3a1e" : "#d4a83c"}
        transform={burnt ? "rotate(-6 62 50)" : undefined}
      />
      <rect x="112" y="48" width="40" height="5" fill="#d4a83c" />
      {/* 선(피복 + 구리 끝) */}
      <rect x="0" y="38" width="46" height="9" rx="3" fill="#151515" />
      <rect x="44" y="40" width="34" height="6" rx="2" fill="#b8692a" />
      {a > 0.02 &&
        (melted ? (
          <path
            d={`M${62 - spread},48 Q${62 - spread / 2},${48 - h + bulge} 62,${48 - h} Q${62 + spread / 2},${48 - h + bulge} ${62 + spread},48 Z`}
            fill="#d9dde2"
            stroke="#9aa0a6"
          />
        ) : (
          <circle cx="62" cy={38 - 4 * a} r={4 + 5 * a} fill="#8c8f93" stroke="#666" />
        ))}
      {melted && a > 0.3 && <ellipse cx="56" cy={48 - h * 0.6} rx="4" ry="2" fill="#fff" opacity="0.7" />}
      {label && (
        <text x="80" y="14" fontSize="14" fill="#ddd" textAnchor="middle">
          {label}
        </text>
      )}
    </svg>
  );
}

/** 인두 온도 조절 범위(°C) */
const T_MIN = 250;
const T_MAX = 460;

export function SolderTask({
  step,
  tool,
  done,
  live,
  results,
  hint = true,
}: {
  step: Extract<Step, { kind: "solder" }>;
  /** 연습 모드: 알맞은 온도·시간과 지금 상태를 글로 알려 준다(평가 모드는 숨김) */
  hint?: boolean;
  tool: Tool | null;
  done: Done;
  /** 3D 미리보기에 지금 납땜(온도·가열·납 양)을 알린다 */
  live: MutableRefObject<SolderLive | null>;
  /** 패드마다 납땜 결과(미리보기가 결과 모양으로 그린다) */
  results: MutableRefObject<Map<string, SolderQuality[]>>;
}) {
  const sp = step.solder;
  const [temp, setTemp] = useState(300);
  const [flux, setFlux] = useState(false);
  // 납땜은 화면(이음 모양·초)을 보며 떼는 일: 화면이 잠깐 멈췄다 다시 그려지면(느린 컴퓨터) 그 사이 시간을
  // 한꺼번에 더하지 않는다(멈춘 동안은 보고 뗄 수 없으니 한 번에 SOLDER_MAX_DT까지만)
  const heat = useHold(1, 14, SOLDER_MAX_DT);
  // 납은 천천히 들어간다(알맞은 양 0.6~1.35를 손으로 맞출 수 있게: 약 1.5초 폭)
  const feed = useHold(0.5, 2.2, SOLDER_MAX_DT);
  const [joint, setJoint] = useState(0);
  const [faults, setFaults] = useState<Fault[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const canWork = tool === "iron";
  const need = solderNeed(sp, temp, flux);
  // 판정과 같은 기준: need 이상 데우고, 너무 오래(패드 들뜸) 전에 뗀다. 초록 띠는 지금 온도·플럭스에 따라 움직인다
  const burnAt = sp.heat[1] * 1.6;
  const heatMax = burnAt * 1.15;
  const tempOk = temp >= sp.temp[0] - 40 && temp <= sp.temp[1] + 40;
  useEffect(() => {
    // 다시 하는 단계(단락 검사에서 돌아옴)는 결과를 처음부터
    if (joint === 0) results.current.set(step.id, []);
  }, [results, step.id, joint]);
  useEffect(() => {
    live.current = {
      step: step.id,
      joint,
      temp,
      heat: heat.v,
      heating: heat.held,
      feed: feed.v,
      feeding: feed.held,
      flux,
      iron: canWork,
      need,
      temps: sp.temp,
      heats: sp.heat,
    };
  }, [live, step.id, joint, temp, heat.v, heat.held, feed.v, feed.held, flux, canWork, need, sp.temp, sp.heat]);
  useEffect(
    () => () => {
      live.current = null;
    },
    [live],
  );
  // 지금 이음 상태(눈으로 보는 것과 같은 말)
  const state =
    heat.v <= 0
      ? null
      : heat.v > sp.heat[1] * 1.6 || temp > sp.temp[1] + 40
        ? "🔥 너무 오래·뜨겁게 — 패드가 타서 들뜹니다"
        : heat.v < need || temp < sp.temp[0] - 40
          ? "패드가 아직 덜 데워졌습니다 — 납을 대도 녹지 않고 뭉칩니다"
          : feed.v > 1.35
            ? "납이 넘칩니다 — 이웃 패드로 흘러 붙습니다"
            : feed.v >= 0.6
              ? "납이 패드와 선을 감싸며 퍼졌습니다 — 인두를 뗄 때입니다"
              : "녹을 만큼 데워졌습니다 — 납을 넣으세요";
  const lift = () => {
    const r = judgeSolder(sp, step.motor ?? 0, { temp, heat: heat.v, flux, solderAmount: feed.v });
    results.current.set(step.id, [...(results.current.get(step.id) ?? []).slice(0, joint), r.quality]);
    setLast(
      r.quality === "good"
        ? "✓ 매끈하고 반짝이는 원뿔 — 잘 됐습니다"
        : r.quality === "cold"
          ? "✗ 회색·울퉁불퉁 — 덜 데웠거나 납이 모자란 냉납"
          : r.quality === "bridge"
            ? "✗ 납이 넘쳐 이웃 패드에 붙었습니다(브릿지)"
            : "✗ 패드가 들떴습니다(너무 뜨겁거나 오래)",
    );
    const all = [...faults, ...r.faults];
    heat.reset();
    feed.reset();
    setFlux(false);
    if (joint + 1 >= sp.joints.length) {
      const seen = new Set<string>();
      done({ faults: all.filter((f) => !seen.has(f.kind) && !!seen.add(f.kind)), notes: [] });
    } else {
      setFaults(all);
      setJoint(joint + 1);
    }
  };
  return (
    <div className="wb-task">
      <div className="small">
        납땜 자리: <b>{sp.joints[joint]}</b> ({joint + 1}/{sp.joints.length})
        {hint && ` · 알맞은 인두 ${sp.temp[0]}~${sp.temp[1]}°C · 플럭스를 바르면 더 빨리 녹습니다`}
      </div>
      <label className="small">
        인두 온도 {temp}°C{hint ? ` (알맞은 범위 ${sp.temp[0]}~${sp.temp[1]}°C)` : ""}
        <input
          type="range"
          min={T_MIN}
          max={T_MAX}
          step={5}
          value={temp}
          onChange={(e) => setTemp(Number(e.target.value))}
        />
      </label>
      {/* 연습 모드: 온도에도 알맞은 범위(초록)를 — 굵은 전원선(360~410°C)은 FPV 모터선보다 뜨거워야 녹는다 */}
      {hint && (
        <div className="wb-meter" aria-label="인두 온도">
          <i
            className="wb-band"
            style={{
              left: `${((sp.temp[0] - T_MIN) / (T_MAX - T_MIN)) * 100}%`,
              width: `${((sp.temp[1] - sp.temp[0]) / (T_MAX - T_MIN)) * 100}%`,
            }}
          />
          <span style={{ width: `${((temp - T_MIN) / (T_MAX - T_MIN)) * 100}%` }} className="heat" />
        </div>
      )}
      {hint && !tempOk && (
        <div className="warn small">
          {temp < sp.temp[0]
            ? `인두가 너무 차갑습니다 — 이 온도로는 납이 녹지 않아 냉납만 됩니다. ${sp.temp[0]}~${sp.temp[1]}°C로 올리세요`
            : `인두가 너무 뜨겁습니다 — 패드가 들뜹니다. ${sp.temp[0]}~${sp.temp[1]}°C로 내리세요`}
        </div>
      )}
      {/* 패드 위에서 바로: 플럭스를 들었으면 바르고, 인두를 들었으면 대고 데운다. 납은 다른 손으로 */}
      <AtSpot id={`joint:${step.id}:${joint}`}>
        {tool === "flux" ? (
          <button className={`wb-ring ${flux ? "on" : ""}`} onClick={() => setFlux(true)}>
            <span className="wb-sr">🧴 플럭스 바르기</span>
          </button>
        ) : (
          <button
            className="wb-ring wb-hold"
            disabled={!canWork}
            {...heat.bind}
            style={ringStyle(
              heat.v / heatMax,
              hint && tempOk && need < burnAt ? [need / heatMax, burnAt / heatMax] : null,
            )}
          >
            <span className="wb-sr">🔥 인두 대고 데우기 (꾹) {heat.v.toFixed(1)}초</span>
          </button>
        )}
        <span className="wb-ringtext small" aria-hidden>
          {tool === "flux"
            ? flux
              ? "플럭스 바름 — 인두를 드세요"
              : "패드를 눌러 플럭스 바르기"
            : canWork
              ? `🔥 꾹 ${heat.v.toFixed(1)}초`
              : "플럭스 → 인두를 드세요"}
        </span>
        {canWork && heat.v >= 0.5 && (
          <button className="wb-feed wb-hold" {...feed.bind}>
            🧵 납 넣기 (꾹) {Math.round(feed.v * 100)}%
          </button>
        )}
        {canWork && heat.v > 0 && !heat.held && !feed.held && (
          <button className="wb-lift" onClick={lift}>
            인두 떼기
          </button>
        )}
      </AtSpot>
      <div className="small muted">
        플럭스를 들고 패드를 한 번, 인두를 들고 패드를 꾹 누르세요. 데워지면 옆에 납 끝이 나타납니다 — 꾹 누르면
        들어갑니다{flux ? " · ✓ 플럭스 바름" : ""}
      </div>
      {!canWork && <span className="warn small">공구함에서 인두를 드세요(플럭스는 먼저 바릅니다)</span>}
      <JointView
        amount={feed.v}
        melted={heat.v >= need && temp >= sp.temp[0] - 40}
        burnt={heat.v > sp.heat[1] * 1.6 || temp > sp.temp[1] + 40}
      />
      <div className="small muted">
        가열
        {hint &&
          (tempOk
            ? ` — 지금 온도·플럭스로는 ${need.toFixed(1)}~${burnAt.toFixed(1)}초(초록)`
            : " — 인두 온도를 알맞은 범위로 맞추면 초록 구간이 나타납니다")}
      </div>
      <div className="wb-meter">
        {hint && tempOk && need < burnAt && (
          <i
            className="wb-band"
            style={{
              left: `${(need / heatMax) * 100}%`,
              width: `${((burnAt - need) / heatMax) * 100}%`,
            }}
          />
        )}
        <span style={{ width: `${Math.min(100, (heat.v / heatMax) * 100)}%` }} className="heat" />
      </div>
      <div className="small muted">납 양</div>
      <div className="wb-meter">
        {hint && <i className="wb-band" style={{ left: `${(0.6 / 2.2) * 100}%`, width: `${(0.75 / 2.2) * 100}%` }} />}
        <span style={{ width: `${Math.min(100, (feed.v / 2.2) * 100)}%` }} className="feed" />
      </div>
      {hint && (
        <div className="row small muted wb-examples">
          <JointView amount={0.3} melted small />
          <JointView amount={1} melted small />
          <JointView amount={1.8} melted small />
        </div>
      )}
      {hint && state && <div className="small wb-live">{state}</div>}
      {last && <div className="small">{last}</div>}
    </div>
  );
}

/**
 * 납 제거: 다시 납땜하려면 이음마다 굳은 납을 먼저 걷어 낸다.
 * - 솔더 윅: (플럭스) → 윅을 이음에 대고 그 위를 인두로 눌러 데운다 → 납이 녹으면 윅이 빨아들인다 → 윅·인두를 뗀다
 * - 납 흡입기: 인두로 이음을 녹인 채 흡입기 노즐을 대고 버튼을 누른다(한 번에 대부분, 얇은 막은 윅으로)
 * 너무 오래·뜨겁게 대면 패드가 들뜬다(납땜과 같은 기준)
 */
export function DesolderTask({
  stepId,
  spec,
  motor,
  tool,
  hint,
  live,
  results,
  finish,
}: {
  stepId: string;
  spec: SolderSpec;
  motor: number;
  tool: Tool | null;
  hint: boolean;
  live: MutableRefObject<SolderLive | null>;
  results: MutableRefObject<Map<string, SolderQuality[]>>;
  /** 모든 이음의 납을 걷어 냈다(그동안 생긴 결함: 패드 들뜸) */
  finish: (faults: Fault[]) => void;
}) {
  const [start] = useState(() => {
    const old = results.current.get(stepId) ?? [];
    const j = Math.max(
      0,
      old.findIndex((q) => q && q !== "bare"),
    );
    return { j, left: solderLeft(old[j]) };
  });
  const [joint, setJoint] = useState(start.j);
  const [left, setLeft] = useState(start.left);
  const [temp, setTemp] = useState(330);
  const [flux, setFlux] = useState(false);
  const heat = useHold(1, 14, SOLDER_MAX_DT);
  const [faults, setFaults] = useState<Fault[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  const wick = tool === "wick";
  const sucker = tool === "sucker";
  const need = solderNeed(spec, temp, flux);
  const melted = heat.v >= need * (wick ? 1.3 : 1);
  // 윅: 데우는 동안(녹은 뒤로) 남은 납이 줄어든다
  const prev = useRef(0);
  useEffect(() => {
    const dt = heat.v - prev.current;
    prev.current = heat.v;
    if (!wick || dt <= 0) return;
    setLeft((l) => wickStep(l, heat.v, need, flux, dt).left);
  }, [heat.v, wick, need, flux]);
  useEffect(() => {
    live.current = {
      step: stepId,
      joint,
      temp,
      heat: heat.v,
      heating: heat.held,
      feed: left,
      feeding: false,
      flux,
      iron: wick || sucker,
      need,
      temps: spec.temp,
      heats: spec.heat,
      desolder: true,
    };
  }, [live, stepId, joint, temp, heat.v, heat.held, left, flux, wick, sucker, need, spec.temp, spec.heat]);
  useEffect(
    () => () => {
      live.current = null;
    },
    [live],
  );
  const name = spec.joints[joint] ?? `${joint + 1}`;
  /** 이음 하나를 끝냈다(드러남·들뜸): 다음 납 있는 이음으로 */
  const next = (all: Fault[]) => {
    const arr = [...(results.current.get(stepId) ?? [])];
    arr[joint] = "bare";
    results.current.set(stepId, arr);
    heat.reset();
    prev.current = 0;
    setFlux(false);
    const k = arr.findIndex((q, i) => i > joint && q && q !== "bare");
    if (k < 0) {
      results.current.set(stepId, []);
      return finish(all);
    }
    setFaults(all);
    setJoint(k);
    setLeft(solderLeft(arr[k]));
  };
  const lift = () => {
    if (overheated(heat.v, temp, spec)) {
      setSaid("✗ 너무 오래·뜨겁게 대 패드가 들떴습니다 — 그 패드는 쓸 수 없게 됩니다");
      return next([...faults, { kind: "pad_lift", motor }]);
    }
    heat.reset();
    prev.current = 0;
    if (left < BARE) {
      setSaid(`✓ ${name}: 납이 걷혀 패드가 드러났습니다`);
      return next(faults);
    }
    setSaid(
      heat.v < need
        ? "아직 납이 녹지 않았습니다 — 더 데우세요(온도가 낮으면 오래 걸립니다)"
        : `납이 아직 남았습니다(${Math.round((left / Math.max(0.01, start.left)) * 100)}%) — 윅의 깨끗한 부분으로 다시 대세요`,
    );
  };
  const suck = () => {
    if (!melted) return setSaid("✗ 납이 아직 굳어 있어 빨려 나오지 않습니다 — 인두로 먼저 녹이세요");
    const l = suckOnce(left, true);
    setLeft(l);
    setSaid(
      l < BARE ? "✓ 쑥 — 납이 빨려 나갔습니다. 인두를 떼세요" : "쑥 — 대부분 빨려 나갔습니다. 남은 얇은 막은 한 번 더",
    );
  };
  return (
    <div className="wb-task">
      <div className="small">
        납 제거: <b>{name}</b> — 굳은 납을 걷어 내야 다시 납땜할 수 있습니다
        {hint && " · 솔더 윅이나 납 흡입기를 들고, 인두는 다른 손에"}
      </div>
      <label className="small">
        인두 온도 {temp}°C{hint ? ` (알맞은 범위 ${spec.temp[0]}~${spec.temp[1]}°C)` : ""}
        <input
          type="range"
          min={T_MIN}
          max={T_MAX}
          step={5}
          value={temp}
          onChange={(e) => setTemp(Number(e.target.value))}
        />
      </label>
      <AtSpot id={`joint:${stepId}:${joint}`}>
        {tool === "flux" ? (
          <button className={`wb-ring ${flux ? "on" : ""}`} onClick={() => setFlux(true)}>
            <span className="wb-sr">🧴 플럭스 바르기</span>
          </button>
        ) : (
          <button
            className="wb-ring wb-hold"
            disabled={!wick && !sucker}
            {...heat.bind}
            style={ringStyle(heat.v / (spec.heat[1] * 1.8), null)}
          >
            <span className="wb-sr">
              🔥 {wick ? "윅 위에 인두 대고 데우기" : "인두로 녹이기"} (꾹) {heat.v.toFixed(1)}초
            </span>
          </button>
        )}
        <span className="wb-ringtext small" aria-hidden>
          {tool === "flux"
            ? flux
              ? "플럭스 바름 — 윅을 드세요"
              : "이음을 눌러 플럭스 바르기"
            : wick || sucker
              ? `🔥 꾹 ${heat.v.toFixed(1)}초`
              : "솔더 윅·흡입기를 드세요"}
        </span>
        {sucker && heat.v > 0 && (
          <button className="wb-feed" onClick={suck}>
            💨 흡입기 버튼 누르기
          </button>
        )}
        {heat.v > 0 && !heat.held && (
          <button className="wb-lift" onClick={lift}>
            {wick ? "윅·인두 떼기" : "인두 떼기"}
          </button>
        )}
      </AtSpot>
      <div className="small muted">3D 화면의 이음 위를 꾹 눌러 녹입니다{flux ? " · ✓ 플럭스 바름" : ""}</div>
      {!wick && !sucker && (
        <span className="warn small">
          {tool === "iron"
            ? "인두만으로는 납을 걷어 낼 수 없습니다 — 솔더 윅이나 납 흡입기를 드세요(인두는 다른 손에 든 셈)"
            : "공구함에서 솔더 윅이나 납 흡입기를 드세요"}
        </span>
      )}
      <JointView amount={left} melted={melted} burnt={overheated(heat.v, temp, spec)} />
      <div className="small muted">남은 납</div>
      <div className="wb-meter">
        <span style={{ width: `${Math.min(100, (left / 1.6) * 100)}%` }} className="feed" />
      </div>
      {hint && (
        <div className="small muted">
          {wick
            ? `윅은 녹은 납만 빨아들입니다 — 지금 온도·플럭스로는 약 ${(need * 1.3).toFixed(1)}초부터. ${spec.heat[1] * 1.6}초 넘게 대면 패드가 들뜹니다. 플럭스를 바르면 훨씬 잘 빨립니다.`
            : sucker
              ? `납이 녹을 때까지(약 ${need.toFixed(1)}초) 데운 뒤 흡입기 버튼을 누릅니다. 남은 얇은 막은 한 번 더 빨거나 윅으로.`
              : "브릿지(넘친 납)는 양이 많아 더 오래 걸립니다."}
        </div>
      )}
      {said && (
        <div className={`small ${said.startsWith("✓") ? "ok" : said.startsWith("✗") ? "warn" : ""}`}>{said}</div>
      )}
    </div>
  );
}

function ShortTask({
  tool,
  faults,
  rework,
  done,
  step,
  plan,
}: {
  plan: Plan;
  tool: Tool | null;
  faults: Fault[];
  rework: (f: Fault) => void;
  done: Done;
  step: MutableRefObject<StepLive | null>;
}) {
  const [seat, setSeat] = useState<Record<string, string>>({});
  const bad = faults.find((f) => f.kind === "bridge" || f.kind === "polarity");
  const both = !!seat.red && !!seat.blk;
  const result = !both
    ? null
    : bad
      ? bad.kind === "bridge"
        ? `🔊 삐— 합선! ${motorLabel(plan, bad.motor)} 쪽 납땜 자리의 브릿지`
        : `🔊 극성이 뒤바뀐 자리가 있습니다(${("where" in bad && bad.where) || "배터리 선"})`
      : "조용함 — 단락 없음. 스모크 스토퍼로 전원을 넣어도 됩니다";
  useStepLive(step, { kind: "short", probing: both, beep: !!bad });
  return (
    <div className="wb-task">
      <Hands
        step="short"
        hint
        ends={(["red", "blk"] as const).map((k, i) => ({
          id: k,
          shape: "probe",
          pins: 1,
          colors: [k === "red" ? "#c8201e" : "#26282b"],
          from: `meter${i}`,
          seat: seat[k] ?? null,
        }))}
        name={(e) => (e === "red" ? "빨강 탐침" : "검정 탐침")}
        targets={["xt+", "xt-"]}
        targetName={(t) => (t === "xt+" ? "배터리 커넥터 + 핀" : "배터리 커넥터 − 핀")}
        fits={() => (tool === "multimeter" ? null : "공구함에서 멀티미터를 먼저 드세요(전원이 꺼져 있습니다)")}
        put={(e, t) =>
          setSeat((s) => {
            const x = Object.fromEntries(Object.entries(s).filter(([k, v]) => k !== e && v !== t));
            return t ? { ...x, [e]: t } : x;
          })
        }
      />
      <div className="small muted">📟 통전(삐—) 모드: 두 탐침을 배터리 커넥터의 + 핀과 − 핀에 하나씩 대세요</div>
      {tool !== "multimeter" && <span className="warn small">공구함에서 멀티미터를 드세요</span>}
      {result && <div className="small">{result}</div>}
      <div className="row">
        {bad && result && (
          <button className="on" onClick={() => rework(bad)}>
            🔧 그 자리를 다시 작업
          </button>
        )}
        <button disabled={!result} onClick={() => done({ faults: [], notes: [] })}>
          {bad && result ? "그냥 진행(위험)" : "다음"}
        </button>
      </div>
    </div>
  );
}

type Pad = "+" | "-";
/**
 * 배터리 선(XT 피그테일)·콘덴서: 다른 조립처럼 3D 보드 위 + · − 패드 점에 선 끝을 대고, 인두로 두 이음을 납땜한다.
 * 빨강을 − 에, 콘덴서 띠(−)를 + 쪽에 대면 극성 결함(전원을 넣는 순간 변속기가 탐)
 */
function BattLeadTask({
  tool,
  hint,
  live,
  results,
  stepLive,
  done,
}: {
  tool: Tool | null;
  hint: boolean;
  live: MutableRefObject<SolderLive | null>;
  results: MutableRefObject<Map<string, SolderQuality[]>>;
  stepLive: MutableRefObject<StepLive | null>;
  done: Done;
}) {
  const [pol, setPol] = useState<{ red: Pad | null; blk: Pad | null; cap: Pad | null }>({
    red: null,
    blk: null,
    cap: null,
  });
  const [soldering, setSoldering] = useState(false);
  // 3D: 선·콘덴서를 댄 대로 보여 준다
  useStepLive(stepLive, { kind: "polarity", red: pol.red, blk: pol.blk, cap: pol.cap });
  const placed = pol.red && pol.blk && pol.cap;
  const same = pol.red && pol.blk && pol.red === pol.blk;
  const padName = (p: Pad | null) => (p === "+" ? "+ 패드" : p === "-" ? "− 패드" : "아직 안 댐");
  const polarityFaults = (): Fault[] => [
    ...(pol.red !== "+" ? [{ kind: "polarity" as const, where: "배터리 선" }] : []),
    ...(pol.cap !== "-" ? [{ kind: "polarity" as const, where: "콘덴서" }] : []),
  ];
  if (soldering)
    return (
      <SolderTask
        step={{
          id: "battlead",
          title: "배터리 선 납땜(+ · −)",
          group: "wiring",
          kind: "solder",
          solder: { ...POWER_SOLDER, joints: ["빨강 선", "검정 선"] },
          tip: "굵은 전원선은 인두를 충분히 데워 패드와 선을 함께 달군 뒤 납을 넉넉히. 끝나면 콘덴서 다리도 같은 패드에.",
        }}
        tool={tool}
        hint={hint}
        live={live}
        results={results}
        done={(r) => done({ faults: [...polarityFaults(), ...r.faults], notes: r.notes })}
      />
    );
  const slotOf = (p: Pad | null) => (p === "+" ? "batt+" : p === "-" ? "batt-" : null);
  const NAMES = { red: "빨강 선 끝", blk: "검정 선 끝", cap: "콘덴서(띠 쪽 다리)" } as const;
  type K = keyof typeof NAMES;
  return (
    <div className="wb-task">
      <Hands
        step="battlead"
        hint={hint}
        ends={(["red", "blk", "cap"] as const).map((k): HandEnd => ({
          id: k,
          shape: k === "cap" ? "cap" : "wire",
          pins: 2,
          colors: [k === "red" ? "#c8201e" : "#26282b"],
          from: k === "blk" ? "batt1" : "batt0",
          seat: slotOf(pol[k]),
          // 댄 모습은 피그테일·콘덴서 그림이 보여 준다
          ghost: true,
        }))}
        name={(e) => NAMES[e as K]}
        targets={["batt+", "batt-"]}
        targetName={(t) => (t === "batt+" ? "+ 패드(빨강 표시)" : "− 패드(흰 표시)")}
        put={(e, t) => setPol((q) => ({ ...q, [e]: t === "batt+" ? "+" : t === "batt-" ? "-" : null }))}
      />
      <div className="small muted">
        선 끝과 콘덴서를 3D 화면에서 잡아 보드 뒤의 패드에 대세요. 보드에 + 는 빨강, − 는 흰 표시가 있습니다. 콘덴서는
        흰 띠가 있는 다리가 −입니다
      </div>
      <ul className="small">
        <li>빨강 선 → {padName(pol.red)}</li>
        <li>검정 선 → {padName(pol.blk)}</li>
        <li>콘덴서 띠(−) → {padName(pol.cap)}</li>
      </ul>
      {same && (
        <div className="warn small">
          두 선을 한 패드에 댈 수 없습니다 — 잘못 댄 선 끝을 다시 잡아 다른 패드로 옮기세요
        </div>
      )}
      {(pol.red || pol.blk || pol.cap) && (
        <button className="small" onClick={() => setPol({ red: null, blk: null, cap: null })}>
          ↺ 댄 것 모두 떼기
        </button>
      )}
      <button className="on" disabled={!placed || !!same} onClick={() => setSoldering(true)}>
        인두로 납땜하기
      </button>
    </div>
  );
}

const ABC = ["A", "B", "C"];

/**
 * 중형: 모터선 3가닥을 변속기 끝 바나나 커넥터 3개(A·B·C)에 꽂는다.
 * 어느 순서로 꽂아도 돌지만 두 가닥을 바꾸면 반대로 돈다 — 방향은 설정의 모터 시험에서 확인한다.
 */
function PlugTask({
  motor,
  hint,
  done,
}: {
  motor: number;
  hint: boolean;
  /** odd: 표준 순서(1→A·2→B·3→C)에서 두 가닥이 바뀐 꼴(회전 방향이 반대) */
  done: (r: { faults: Fault[]; notes: string[] }, odd: boolean) => void;
}) {
  const [links, setLinks] = useState<Record<number, number>>({});
  const complete = [0, 1, 2].every((k) => links[k] !== undefined);
  // 순열의 홀짝: 바뀐 자리 쌍의 수
  const odd =
    complete &&
    [0, 1, 2].reduce((n, a) => n + [0, 1, 2].filter((b) => b > a && links[a] > links[b]).length, 0) % 2 === 1;
  return (
    <div className="wb-task">
      <Hands
        step={`plug${motor}`}
        hint={hint}
        ends={[0, 1, 2].map((k) => ({
          id: `${k}`,
          shape: "bullet",
          pins: 1,
          colors: ["#26282b"],
          from: `motor${motor}`,
          seat: links[k] !== undefined ? `bullet${motor}:${links[k]}` : null,
        }))}
        name={(e) => `모터선 ${Number(e) + 1}`}
        targets={[0, 1, 2].map((k) => `bullet${motor}:${k}`)}
        targetName={(t) => `커넥터 ${ABC[Number(t.split(":")[1])]}`}
        put={(e, t) =>
          setLinks((l) => {
            const sk = t ? Number(t.split(":")[1]) : -1;
            // 그 커넥터에 꽂혀 있던 선은 빠진다
            const x = Object.fromEntries(Object.entries(l).filter(([k, v]) => k !== e && v !== sk));
            return t ? { ...x, [e]: sk } : x;
          })
        }
      />
      <div className="small muted">
        모터선 끝의 바나나 플러그를 3D 화면에서 잡아 변속기 커넥터(A·B·C)에 꽂으세요
        {hint ? " — 순서는 아무렇게나 꽂아도 돕니다" : ""}
      </div>
      <ul className="small">
        {[0, 1, 2].map((k) => (
          <li key={k}>
            모터선 {k + 1} → {links[k] !== undefined ? `커넥터 ${ABC[links[k]]}` : "아직 안 꽂음"}
          </li>
        ))}
      </ul>
      {hint && complete && (
        <div className="small muted">
          {odd
            ? "두 가닥이 엇갈린 순서입니다 — 다른 순서보다 반대로 돌 수 있습니다. 모터 시험에서 확인하세요"
            : "꽂았습니다 — 회전 방향은 설정의 모터 시험에서 확인합니다"}
        </div>
      )}
      <button className="on" disabled={!complete} onClick={() => done({ faults: [], notes: [] }, odd)}>
        끝까지 꽂혔는지 당겨 보고 끝내기
      </button>
    </div>
  );
}

/** 프롭 너트: 모터 위에 놓은 프롭을 프롭 렌치로 조인다 */
function PropNutTask({
  waiting,
  tool,
  hint,
  tighten,
  plan,
}: {
  plan: Plan;
  waiting: number[];
  tool: Tool | null;
  hint: boolean;
  tighten: (i: number) => void;
}) {
  if (!waiting.length) return null;
  return (
    <div className="wb-task">
      <div className="small">
        3D 화면에서 놓은 프롭의 너트를 조이세요{hint ? " — 공구함에서 🔧 프롭 렌치를 들고" : ""}
      </div>
      {waiting.map((i) => (
        <AtSpot key={i} id={`props${i}`}>
          <button
            className="wb-ring"
            disabled={!tool}
            onClick={() => tighten(i)}
            aria-label={`${motorLabel(plan, i)} 프롭 너트 조이기`}
          />
          <span className="wb-ringtext small" aria-hidden>
            {tool ? "🔩 눌러 너트 조이기" : "프롭 렌치를 드세요"}
          </span>
        </AtSpot>
      ))}
      {!tool && <span className="warn small">공구함에서 공구를 고르세요</span>}
      {hint && tool && tool !== "propwrench" && (
        <span className="warn small">프롭 너트는 프롭 렌치로 조입니다(손·다른 공구로 조이면 비행 중 풀립니다)</span>
      )}
    </div>
  );
}

/** 놓을 자리 이름(부품끼리의 자리로): 연습 모드 이름표·읽어 주기 */
function slotName(id: string, plan: Plan): string {
  let m: RegExpExecArray | null;
  const n = plan.rotors;
  if (id === "frame") return "작업대 가운데";
  if (id === "standoff") return "아래판 기둥 구멍";
  if (id === "top") return "스탠드오프 위";
  if (id === "stack" || id === "board") return "아래판 가운데(스택)";
  if ((m = /^(?:motor|props)(\d+)$/.exec(id)))
    return `${motorLabel(plan, Number(m[1]))} 자리 ${motorSpinsCw(Number(m[1]), plan.firstCw) ? "↻ 시계" : "↺ 반시계"}`;
  if ((m = /^plug(\d+)$/.exec(id))) return `${posName(n, Number(m[1]))} 변속기 끝(모터선 커넥터)`;
  if ((m = /^esc(\d+)$/.exec(id))) return `${posName(n, Number(m[1]))} 암 위`;
  if ((m = /^pads?:(?:solder|power)(\d+)$/.exec(id))) return `${motorLabel(plan, Number(m[1]))} 납땜 패드`;
  if ((m = /^nozzle(\d+)$/.exec(id))) return `${posName(n, Number(m[1]))} 암 아래`;
  if ((m = /^arm(\d+)$/.exec(id))) return `${posName(n, Number(m[1]))} 암 관절`;
  const named: Record<string, string> = {
    xt: "배터리 선 자리(전원)",
    fcout: "비행제어기 출력 핀(M1~)",
    rx: "수신기 자리",
    gps: "GPS 기둥",
    vtx: "앞쪽(영상 송신기)",
    gimbal: "앞 아래(짐벌)",
    tank: "착륙 다리 사이",
    pump: "약통 옆",
  };
  return named[id] ?? id;
}
const slotLabel = (ids: string[], plan: Plan) => [...new Set(ids.map((x) => slotName(x, plan)))].join(" · ");

const TOOLS: Tool[] = [
  "hex15",
  "hex20",
  "hex25",
  "hex30",
  "torque",
  "iron",
  "flux",
  "wick",
  "sucker",
  "multimeter",
  "propwrench",
];

type Held = { kind: "item"; id: string } | { kind: "tool"; id: Tool };

export function Workbench({
  build,
  onSave,
  onClose,
  userId,
}: {
  build: SavedBuild;
  /** 로그인했으면 끝낸 조립 결과를 반 현황(build_assessments)에 남긴다 */
  userId?: string;
  /** 조립 결과(결함)를 기체에 남긴다 */
  /** flips: 모터선을 두 가닥 바꿔 꽂은 모터(회전 방향이 반대) */
  onSave: (faults: Fault[], minutes: number, flips: number[]) => void;
  onClose: () => void;
}) {
  const steps = useMemo(() => assemblySteps(build), [build]);
  const plan = useMemo(() => planFor(build), [build]);
  const spinsCw = (i: number) => motorSpinsCw(i, plan.firstCw);
  /** 수신기가 차지한 패드(GPS가 같은 UART를 못 쓰게) */
  const [rxPads, setRxPads] = useState<string[]>([]);
  const kit = useMemo(() => kitFor(build, steps), [build, steps]);
  const byId = useMemo(() => new Map(steps.map((s) => [s.id, s])), [steps]);
  // 연습(안내 있음) / 평가(안내·범위·목록 없이, 끝나면 채점)
  const [mode, setMode] = useState<"practice" | "eval" | null>(null);
  const hint = mode !== "eval";
  const [done, setDone] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<string | null>(null);
  const [left, setLeft] = useState<Record<string, number>>(() =>
    Object.fromEntries(kit.items.map((it) => [it.id, it.count])),
  );
  const [faults, setFaults] = useState<Fault[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  /** 연습 모드: 조립 중에 지금까지의 실수 목록을 펼쳤는가 */
  const [listOpen, setListOpen] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  /** "이 작업 처음부터 다시"를 누른 횟수: 작업 화면을 새로 연다 */
  const [redo, setRedo] = useState(0);
  /** 모터선을 두 가닥 바꿔 꽂은 모터(회전 방향이 반대 — 설정의 모터 시험에서 바로잡는다) */
  const [flips, setFlips] = useState<Set<number>>(new Set());
  /** 프롭 너트를 조인 모터 */
  const [nuts, setNuts] = useState<Set<number>>(new Set());
  const [drag, setDrag] = useState<{ x: number; y: number; moved: boolean } | null>(null);
  const [dots, setDots] = useState<{ ids: string[]; x: number; y: number }[]>([]);
  const [picks, setPicks] = useState<Record<number, "cw" | "ccw">>({});
  /** 방제기: 노즐을 단 모터 */
  const [nozz, setNozz] = useState<Set<number>>(new Set());
  const t0 = useRef(performance.now());
  const api = useRef<PreviewApi | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const live = useRef<BoltLive | null>(null);
  const solderLive = useRef<SolderLive | null>(null);
  const solderResults = useRef(new Map<string, SolderQuality[]>());
  const stepLive = useRef<StepLive | null>(null);
  const hands = useRef<HandsLive | null>(null);
  const dropHand = useRef<(() => boolean) | null>(null);
  const [stageCtx] = useState<StageCtxValue>(() => ({ box: stage, api, hands, drop: dropHand }));
  // 결함이 어느 단계에서 났는지(단락 검사에서 그 단계로 돌아가려고)
  const faultStep = useRef(new WeakMap<Fault, string>());
  const [follow, setFollow] = useState(true);
  const step = active ? byId.get(active) : undefined;
  const finished = steps.every((s) => done.has(s.id));
  const visual = (build.airframe as { build?: BuildVisual }).build ?? null;
  const rotors = ((build.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
  const hasBoard = kit.actions.some((a) => a.step === "board");
  const toolSlots = useMemo(
    () => new Set(kit.actions.flatMap((a) => ("tool" in a.by ? [a.by.tool] : []))),
    [kit.actions],
  );
  const visible = useMemo(() => {
    const set = new Set<PartGroup>();
    steps.forEach((s) => done.has(s.id) && set.add(s.group));
    if (finished) ORDER.forEach((g) => set.add(g));
    return set;
  }, [steps, done, finished]);
  const allIds = useMemo(
    () =>
      new Set([
        ...steps.map((s) => s.id),
        "damper",
        ...(hasBoard ? ["board"] : []),
        // 방제기 노즐: 하나씩 단 대로 보인다
        ...(steps.some((s) => s.id === "nozzles") ? Array.from({ length: rotors }, (_, i) => `nozzle${i}`) : []),
      ]),
    [steps, hasBoard, rotors],
  );
  // 공구함: 손(방제기 접이식 암 잠금)은 쓰는 기체에만
  const tools = useMemo(() => (toolSlots.has("hand") ? [...TOOLS, "hand" as Tool] : TOOLS), [toolSlots]);
  const say = (text: string, bad = false) => setMsg({ text, bad });
  /** 배선만 연습: 배선(전원·신호선·수신기·GPS) 말고는 다 끝난 기체로 시작한다 */
  const WIRING = ["fcpower", "escsig", "rx", "gps"];
  const startWiring = () => {
    const pre = new Set([...allIds].filter((id) => !WIRING.includes(id)));
    setDone(pre);
    // 이미 단 부품은 부품함에서 뺀다(배선에 쓰는 부품만 남김)
    setLeft(
      Object.fromEntries(
        kit.items.map((it) => {
          const acts = kit.actions.filter((a) => "item" in a.by && a.by.item === it.id);
          const used = acts.length > 0 && acts.every((a) => pre.has(a.step));
          return [it.id, used || it.decoy ? 0 : it.count];
        }),
      ),
    );
    setPicks(Object.fromEntries(Array.from({ length: rotors }, (_, i) => [i, spinsCw(i) ? "cw" : "ccw"])));
    setNuts(new Set(Array.from({ length: rotors }, (_, i) => i)));
    setNozz(new Set(Array.from({ length: rotors }, (_, i) => i)));
    setMode("practice");
    say("배선만 연습: 몸체·납땜·프롭까지 끝난 기체입니다 — 배선 작업만 하세요");
  };
  const titleOf = (id: string) =>
    id === "board"
      ? "스택 아래 판(변속기·분배 보드) 올리기"
      : id === "damper"
        ? "방진 고무(받침) 끼우기"
        : (byId.get(id)?.title ?? id);

  /** 지금 작업을 시작하며 부품함에서 꺼낸 부품(그만두면 돌려놓는다)·작업 중에 꺼낸 부품(반전기·인코더) */
  const activeItem = useRef<string | null>(null);
  const takenKit = useRef<string[]>([]);
  /** 작업마다 남긴 지적(되돌리면 지운다)·끝낸 순서(마지막 작업 되돌리기) */
  const stepNotes = useRef(new Map<string, string[]>());
  const history = useRef<string[]>([]);
  /** 되돌리려는데 먼저 떼야 할 뒤 작업이 있을 때 묻는다 */
  const [undoAsk, setUndoAsk] = useState<{ target: string; chain: string[]; note?: string } | null>(null);
  const needs = useMemo(() => needsMap(kit.actions), [kit.actions]);
  const itemOf = (id: string) => {
    const a = kit.actions.find((x) => x.step === id && "item" in x.by);
    return a && "item" in a.by ? a.by.item : null;
  };
  const solderJoints = (id: string) => {
    const st = byId.get(id);
    return st?.kind === "solder" ? st.solder.joints.length : st?.kind === "polarity" ? 2 : 0;
  };
  /**
   * 지금 연 작업의 이음에 굳은 납이 남아 있어 다시 납땜하기 전에 걷어 내야 하는가.
   * 작업을 열 때(또는 다시 열 때)만 판단한다 — 납땜하는 동안 새로 생긴 이음으로 바뀌지 않게
   */
  const cleanAt = useRef({ key: "", v: false });
  const openKey = `${active}#${redo}`;
  if (cleanAt.current.key !== openKey)
    cleanAt.current = {
      key: openKey,
      v: !!active && (solderResults.current.get(active) ?? []).some((q) => q && q !== "bare"),
    };
  const cleaning = cleanAt.current.v;

  const done_: Done = (r) => {
    const id = active;
    if (!id) return;
    for (const f of r.faults) faultStep.current.set(f, id);
    setFaults((f) => [...f, ...r.faults]);
    setNotes((n) => [...n, ...r.notes]);
    stepNotes.current.set(id, [...(stepNotes.current.get(id) ?? []), ...r.notes]);
    history.current = [...history.current.filter((x) => x !== id), id];
    activeItem.current = null;
    takenKit.current = [];
    setDone((d) => new Set(d).add(id));
    setTool(null);
    setHeld(null);
    // 스택을 올리면 바로 비행제어기 방향을 맞춘다
    setActive(id === "stack" && byId.has("orient") ? "orient" : null);
  };
  // 단락 검사에서 찾은 브릿지·극성: 그 작업으로 돌아가 다시 하고, 단락 검사도 다시
  const rework = (f: Fault) => {
    const id = faultStep.current.get(f) ?? (f.kind === "bridge" ? `solder${f.motor}` : "battlead");
    // 단락 검사로 찾아 다시 했다는 것은 기록에 남긴다(평가에서 지워지지 않게)
    const note = `단락 검사에서 ${josa("where" in f && f.where ? f.where : f.kind === "bridge" ? `${motorLabel(plan, f.motor)} 쪽 브릿지` : "극성", "을를")} 찾아 다시 작업함`;
    // 단락 검사 작업은 지금 열려 있다(아직 안 끝남): 닫고 그 납땜 작업을 되돌린다
    setActive(null);
    requestUndo(id, note, new Set([...done].filter((x) => x !== "short")));
  };

  /**
   * 끝낸 작업을 다시 하기: 그 작업 위에 얹힌(그 작업이 먼저 끝나야 했던) 뒤 작업이 끝나 있으면 먼저 되돌려야 한다.
   * 없으면 바로 되돌려 다시 연다
   */
  const requestUndo = (target: string, note?: string, doneNow = done) => {
    const chain = blockersOf(needs, doneNow, target);
    if (chain.length) {
      setUndoAsk({ target, chain, note });
      return say(
        `${titleOf(target)}${josa(titleOf(target), "을를").slice(-1)} 다시 하려면 먼저 되돌려야 할 작업이 있습니다`,
        true,
      );
    }
    doUndo([], target, note);
  };

  /** chain(뒤 작업)을 되돌리고(부품을 떼어 부품함에) target을 다시 연다(부품은 단 채로) */
  const doUndo = (chain: string[], target: string, note?: string) => {
    const all = [...chain, target];
    const set = new Set(all);
    setUndoAsk(null);
    setFaults((fs) => fs.filter((f) => !set.has(faultStep.current.get(f) ?? "")));
    setNotes((ns) => {
      const out = [...ns];
      for (const id of all)
        for (const t of stepNotes.current.get(id) ?? []) {
          const k = out.lastIndexOf(t);
          if (k >= 0) out.splice(k, 1);
        }
      // 평가 모드: 되돌려 다시 한 것은 채점에 남긴다
      const add = [
        ...(note ? [note] : []),
        ...(!hint && !note ? [`되돌려 다시 함: ${titleOf(target).split(" — ")[0]}`] : []),
      ];
      return [...out, ...add];
    });
    for (const id of all) stepNotes.current.delete(id);
    history.current = history.current.filter((x) => !set.has(x));
    // 납땜한 작업은 이음에 납이 남아 있다(작업대 시작에서 미리 끝낸 작업은 결과가 없으니 잘 된 이음으로)
    for (const id of all)
      if (solderJoints(id) && done.has(id) && !(solderResults.current.get(id) ?? []).length)
        solderResults.current.set(id, Array(solderJoints(id)).fill("good"));
    // 떼어 낸 부품은 부품함으로(다시 여는 작업의 부품은 단 채로 — 그만두면 그때 돌려놓는다)
    setLeft((l) => {
      const x = { ...l };
      for (const id of all) {
        if (id === "props") {
          for (const v of Object.values(picks))
            x[v === "cw" ? "prop_cw" : "prop_ccw"] = (x[v === "cw" ? "prop_cw" : "prop_ccw"] ?? 0) + 1;
          continue;
        }
        if (id === "nozzles") {
          x.nozzle = (x.nozzle ?? 0) + nozz.size;
          continue;
        }
        const it = id === target ? null : itemOf(id);
        if (it) x[it] = (x[it] ?? 0) + 1;
      }
      return x;
    });
    if (set.has("props")) {
      setPicks({});
      setNuts(new Set());
    }
    if (set.has("nozzles")) setNozz(new Set());
    if (set.has("rx")) setRxPads([]);
    setFlips((f) => {
      const n = new Set(f);
      for (const id of all) {
        const m = /^plug(\d+)$/.exec(id);
        if (m) n.delete(Number(m[1]));
      }
      return n;
    });
    setDone((d) => {
      const n = new Set(d);
      for (const id of all) n.delete(id);
      if (set.has("nozzles")) for (let i = 0; i < rotors; i++) n.delete(`nozzle${i}`);
      return n;
    });
    setTool(null);
    setHeld(null);
    stepLive.current = null;
    takenKit.current = [];
    // 부품을 놓아 시작하는 작업(프롭·노즐·판)은 다시 놓으며 시작한다
    const reopen = !["props", "nozzles", "board", "damper"].includes(target);
    activeItem.current = reopen ? itemOf(target) : null;
    setActive(reopen ? target : null);
    setRedo((n) => n + 1);
    say(
      `${chain.length ? `${chain.length}개 작업을 함께 되돌리고 ` : ""}${titleOf(target).split(" — ")[0]}${josa(titleOf(target).split(" — ")[0], "을를").slice(-1)} 다시 합니다${
        reopen && solderJoints(target) ? " — 먼저 굳은 납을 걷어 냅니다" : ""
      }`,
    );
  };

  /** 지금 작업 그만두기: 끝내지 않은 채 작업대로(꺼낸 부품은 부품함에, 결함은 남기지 않음) */
  const cancelStep = () => {
    const id = active;
    if (!id) return;
    // 아래에서 비우기 전에 담아 둔다: 화면이 바쁘면 setLeft 안의 계산이 나중에 돌아 빈 목록을 읽는다
    const back = [...(activeItem.current ? [activeItem.current] : []), ...takenKit.current];
    setLeft((l) => {
      const x = { ...l };
      for (const k of back) x[k] = (x[k] ?? 0) + 1;
      if (id === "props")
        for (const v of Object.values(picks))
          x[v === "cw" ? "prop_cw" : "prop_ccw"] = (x[v === "cw" ? "prop_cw" : "prop_ccw"] ?? 0) + 1;
      return x;
    });
    if (id === "props") {
      setPicks({});
      setNuts(new Set());
    }
    setFaults((fs) => fs.filter((f) => faultStep.current.get(f) !== id));
    activeItem.current = null;
    takenKit.current = [];
    setActive(null);
    setTool(null);
    setHeld(null);
    stepLive.current = null;
    setRedo((n) => n + 1);
    say(`${titleOf(id).split(" — ")[0]} — 그만두었습니다. 꺼낸 부품은 부품함에 돌려놓았습니다`);
  };
  /** 마지막으로 끝낸 작업(지금 끝나 있는 것) */
  const lastDone = [...history.current].reverse().find((id) => done.has(id) && byId.has(id)) ?? null;

  /** 부품·공구를 자리(겹친 자리들)에 놓았다 */
  const drop = (h: Held, slots0: string[]) => {
    setHeld(null);
    setDrag(null);
    // 빈 작업대에 내려놓음: 아래판이면 기준 판으로, 다른 부품이면 그 부품의 자리로(먼저 놓을 판이 없어 순서 실수)
    const slots =
      slots0[0] === "bench"
        ? [kit.actions.find((a) => "item" in a.by && a.by.item === (h.kind === "item" ? h.id : ""))?.slot ?? "frame"]
        : slots0;
    if (h.kind === "item") {
      const item = kit.items.find((x) => x.id === h.id)!;
      if (item.decoy) {
        setMistakes((m) => [...m, { kind: "wrong_part", text: `${item.name}: ${item.decoy}` }]);
        return say(hint ? `✗ ${item.name} — ${item.decoy}` : "✗ 이 기체에 맞지 않는 부품입니다", true);
      }
    }
    const matches = (a: Action, sl: string) =>
      a.slot === sl &&
      ("item" in a.by ? h.kind === "item" && a.by.item === h.id : h.kind === "tool" && a.by.tool === h.id);
    const slot = slots.find((sl) => kit.actions.some((x) => x.slot === sl && matches(x, sl))) ?? slots[0];
    // 같은 공구·자리로 하는 작업이 여럿이면(손: 비행제어기 전원·신호선) 아직 안 한 것부터
    let a = kit.actions.find((x) => matches(x, slot) && !done.has(x.step)) ?? kit.actions.find((x) => matches(x, slot));
    // 회전 방향이 다른 모터(너트 색)를 그 자리에: 연습 모드는 알려 주고, 평가 모드는 달리되 결함(프롭 너트가 풀림)
    const mm = /^motor(\d+)$/.exec(slot);
    if (!a && mm && h.kind === "item" && (h.id === "motor_cw" || h.id === "motor_ccw")) {
      const i = Number(mm[1]);
      const want = spinsCw(i) ? "↻ 시계용(검은 너트)" : "↺ 반시계용(은색 너트)";
      if (hint) {
        setMistakes((m) => [
          ...m,
          { kind: "wrong_slot", text: `${motorLabel(plan, i)} 자리에 회전 방향이 다른 모터를 놓음` },
        ]);
        return say(
          `✗ ${motorLabel(plan, i)} 자리는 ${spinsCw(i) ? "↻ 시계" : "↺ 반시계"} 방향 — ${want} 모터를 다세요`,
          true,
        );
      }
      a = kit.actions.find((x) => x.slot === slot && "item" in x.by);
      if (a && !done.has(a.step) && !active && a.needs.every((n) => done.has(n))) {
        const f: Fault = { kind: "prop_nut", motor: i };
        faultStep.current.set(f, a.step);
        setFaults((x) => [...x, f]);
      }
    }
    if (!a) {
      if (h.kind === "tool") {
        // 공구는 손에 든다(나사 조이기 등은 공구만 고르면 된다)
        setTool(h.id);
        return;
      }
      const item = kit.items.find((x) => x.id === h.id)!;
      setMistakes((m) => [...m, { kind: "wrong_slot", text: `${josa(item.name, "을를")} 맞지 않는 자리에 놓음` }]);
      return say(hint ? `✗ ${josa(item.name, "은는")} 그 자리에 달지 않습니다` : "✗ 그 자리가 아닙니다", true);
    }
    if (active && !(active === a.step && (a.step === "props" || a.step === "nozzles")))
      return say("지금 하는 작업을 먼저 끝내세요", true);
    let missing = a.needs.filter((n) => !done.has(n));
    // 평가 모드: 방진 고무를 빠뜨리고 비행제어기를 달 수는 있다 — 결함으로 남아 비행에서 떤다
    if (!hint && a.step === "stack" && missing.length === 1 && missing[0] === "damper") {
      const f: Fault = { kind: "no_damper" };
      faultStep.current.set(f, "stack");
      setFaults((x) => [...x, f]);
      missing = [];
    }
    if (missing.length) {
      setMistakes((m) => [
        ...m,
        { kind: "order", text: `${titleOf(a.step)} — 먼저: ${missing.map(titleOf).join(", ")}` },
      ]);
      return say(
        hint ? `✗ 아직 이릅니다. 먼저: ${missing.map(titleOf).join(" · ")}` : "✗ 아직 그 작업을 할 순서가 아닙니다",
        true,
      );
    }
    if (done.has(a.step) && a.step !== "props") return say("이미 끝낸 작업입니다", true);
    if (a.step === "nozzles") {
      const i = Number(slot.replace("nozzle", ""));
      if (nozz.has(i)) return say("그 자리에는 이미 노즐을 달았습니다", true);
      setLeft((l) => ({ ...l, [h.id]: (l[h.id] ?? 1) - 1 }));
      const nn = new Set(nozz).add(i);
      setNozz(nn);
      setActive(nn.size >= rotors ? null : "nozzles");
      setDone((d) => {
        const x = new Set(d).add(`nozzle${i}`);
        if (nn.size >= rotors) x.add("nozzles");
        return x;
      });
      return say(nn.size >= rotors ? "노즐을 모두 달았습니다" : `노즐 ${nn.size}/${rotors}`);
    }
    if (h.kind === "item") setLeft((l) => ({ ...l, [h.id]: (l[h.id] ?? 1) - 1 }));
    else setTool(h.id);
    setMsg(null);
    setUndoAsk(null);
    activeItem.current = h.kind === "item" && !["board", "damper", "props"].includes(a.step) ? h.id : null;
    takenKit.current = [];
    if (a.step === "board") {
      setDone((d) => new Set(d).add("board"));
      return say("스택 아래 판을 올렸습니다 — 이제 비행제어기를 위에 올립니다");
    }
    if (a.step === "damper") {
      setDone((d) => new Set(d).add("damper"));
      return say("방진 고무(받침)를 끼웠습니다 — 비행제어기가 진동에서 떠 있게 됩니다");
    }
    if (a.step === "props") {
      const i = Number(slot.replace("props", ""));
      if (picks[i]) {
        setLeft((l) => ({ ...l, [h.id]: (l[h.id] ?? 0) + 1 }));
        return say("그 모터에는 이미 프롭을 달았습니다", true);
      }
      const np = { ...picks, [i]: h.id === "prop_cw" ? "cw" : "ccw" } as Record<number, "cw" | "ccw">;
      setPicks(np);
      stepLive.current = { kind: "props", picks: np, last: i };
      setActive("props");
      return say(
        hint
          ? `${motorLabel(plan, i)}에 프롭을 놓았습니다 — 프롭 렌치를 들고 그 너트를 눌러 조이세요`
          : `${motorLabel(plan, i)}에 프롭을 놓았습니다`,
      );
    }
    setActive(a.step);
  };

  /** 프롭 너트 조이기: 모든 모터에 프롭을 놓고 조이면 프롭 단계 끝(방향 틀린 프롭은 결함) */
  const tightenNut = (i: number) => {
    if (tool !== "propwrench")
      setNotes((n) => [...n, "프롭 너트는 프롭 렌치로 조입니다(손으로 조이면 비행 중 풀립니다)"]);
    const nn = new Set(nuts).add(i);
    setNuts(nn);
    stepLive.current = { kind: "props", picks, last: i };
    if (Object.keys(picks).length >= rotors && nn.size >= rotors) {
      const pf = Array.from({ length: rotors }, (_, k) => k)
        .filter((k) => (picks[k] === "cw") !== spinsCw(k))
        .map((k) => ({ kind: "prop_wrong", motor: k }) as Fault);
      for (const f of pf) faultStep.current.set(f, "props");
      setFaults((f) => [...f, ...pf]);
      setDone((d) => new Set(d).add("props"));
      setTimeout(() => setActive((x) => (x === "props" ? null : x)), 1800);
      say("프롭을 모두 달았습니다");
    } else say(`${motorLabel(plan, i)} 프롭 너트를 조였습니다`);
  };

  // 놓을 자리(아직 끝내지 않은 자리) 화면 좌표: 부품·공구를 들고 있는 동안
  const openSlots = useMemo(() => {
    if (!held) return [];
    const tools = held.kind === "tool";
    const set = new Set<string>();
    // 점은 이미 놓인 부품 위에만(부품끼리의 자리): 아래판을 놓기 전에는 점이 없고 작업대 어디에나 놓는다
    if (!done.has("frame")) return [];
    const matchesHeld = (a: Action) =>
      "item" in a.by ? held.kind === "item" && a.by.item === held.id : held.kind === "tool" && a.by.tool === held.id;
    // 이 기체에 맞지 않는 부품(자리가 없음)은 연습 모드에서도 모든 자리를 보여 대 보게 한다(왜 틀렸는지 알려 줌)
    const heldHasSlot = kit.actions.some(matchesHeld);
    for (const a of kit.actions) {
      if ("tool" in a.by !== tools) continue;
      // 연습 모드: 지금 든 부품·공구가 갈 수 있는 자리만(어디에 놓는지 배우는 단계). 평가 모드는 모든 자리
      if (hint && heldHasSlot && !matchesHeld(a)) continue;
      if (done.has(a.step) && a.step !== "props") continue;
      if (a.step === "props" && picks[Number(a.slot.replace("props", ""))]) continue;
      if (a.step === "nozzles" && nozz.has(Number(a.slot.replace("nozzle", "")))) continue;
      set.add(a.slot);
    }
    return [...set];
  }, [held, kit.actions, done, picks, nozz, hint]);
  useEffect(() => {
    if (!held) return setDots([]);
    let raf = 0;
    const tick = () => {
      // 같은 곳(화면에서 16px 안)의 자리는 하나로: 놓으면 그중 맞는 자리에 단다
      const merged: { ids: string[]; x: number; y: number }[] = [];
      const box = stage.current?.getBoundingClientRect();
      for (const p of api.current?.project(openSlots) ?? []) {
        // 3D 화면 밖으로 나간 자리는 그리지 않는다
        if (box && (p.x < 6 || p.y < 6 || p.x > box.width - 6 || p.y > box.height - 6)) continue;
        const m = merged.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 16);
        if (m) m.ids.push(p.id);
        else merged.push({ ids: [p.id], x: p.x, y: p.y });
      }
      setDots(merged);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [held, openSlots]);
  // 끌기: 놓은 자리의 점(가까운 점)에 놓는다
  useEffect(() => {
    if (!drag || !held) return;
    const move = (e: PointerEvent) => setDrag((d) => (d ? { x: e.clientX, y: e.clientY, moved: d.moved || true } : d));
    const up = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const dot = el?.closest("[data-slot]") as HTMLElement | null;
      if (dot) return drop(held, dot.dataset.slot!.split(","));
      const r = stage.current?.getBoundingClientRect();
      if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        let best: { ids: string[]; d: number } | null = null;
        for (const p of dots) {
          const d = Math.hypot(p.x + r.left - e.clientX, p.y + r.top - e.clientY);
          if (d < 50 && (!best || d < best.d)) best = { ids: p.ids, d };
        }
        if (best) return drop(held, best.ids);
      }
      // 놓을 자리 밖에 놓으면 손에 든 채로(점을 눌러 놓을 수 있다)
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    // 손가락으로 목록을 민 것: 든 것이 아니다
    const cancel = () => {
      setDrag(null);
      setHeld(null);
    };
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  });
  const grab = (h: Held, e: React.PointerEvent) => {
    e.preventDefault();
    setHeld(h);
    setDrag({ x: e.clientX, y: e.clientY, moved: false });
  };

  // 연습 모드에서 조립 중에 보는 실수 목록(평가 모드는 끝난 뒤에만, 끝나면 결과 화면이 대신한다)
  const cautions = [...new Set(notes)];
  const wrongs = faults.length + mistakes.length;
  const canList = hint && !finished && wrongs + cautions.length > 0;
  const showList = canList && listOpen;
  // 좁은 화면에서는 목록이 3D 화면 아래에 있다: 펼치면 그리로 옮겨 보인다
  const listBox = useRef<HTMLElement>(null);
  useEffect(() => {
    if (showList) listBox.current?.scrollIntoView({ block: "nearest" });
  }, [showList]);
  const tally = `실수 ${wrongs}${cautions.length ? ` · 주의 ${cautions.length}` : ""}`;
  /** 결함이 난 작업으로 돌아가는 단추. 다른 작업을 하는 중이면 그 작업부터 마쳐야 한다 */
  const redoButton = (f: Fault) => {
    const id = faultStep.current.get(f);
    if (!id || !done.has(id)) return null;
    const name = titleOf(id).split(" — ")[0];
    return (
      <>
        {" "}
        <button
          className="small"
          disabled={!!active}
          aria-label={`이 작업 다시 하기: ${name}`}
          onClick={() => {
            setListOpen(false);
            requestUndo(id);
          }}
        >
          ↩ 이 작업 다시 하기
        </button>
      </>
    );
  };

  // 조립 도중에 닫으면 한 일이 모두 사라진다: 한 번 더 묻는다
  const [confirmClose, setConfirmClose] = useState(false);
  const askClose = () => {
    if (!mode || finished || done.size === 0) return onClose();
    if (confirmClose) return onClose();
    setConfirmClose(true);
  };
  const root = useOverlay<HTMLDivElement>(() => {
    if (dropHand.current?.()) return;
    if (held) return setHeld(null);
    if (showList) return setListOpen(false);
    askClose();
  });
  useWarnUnload(!!mode && !finished && done.size > 0);
  const minutes = (performance.now() - t0.current) / 60000;
  const report = finished ? scoreAssembly(faults, mistakes, notes) : null;
  // 조립을 끝내면 한 번 서버에 남긴다(로그인했을 때만)
  const [saved, setSaved] = useState<"no" | "ok" | "fail" | null>(null);
  const pushedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!report || !mode || pushedFor.current === t0.current) return;
    pushedFor.current = t0.current;
    if (!userId) return setSaved("no");
    void pushAssessment(userId, {
      kind: "assembly",
      mode,
      build_class: build.class,
      frame: (build.airframe as { build?: { frameName?: string } }).build?.frameName ?? null,
      score: report.score,
      passed: report.pass,
      minutes: Math.round(((performance.now() - t0.current) / 60000) * 10) / 10,
      faults,
      mistakes,
    }).then((ok) => setSaved(ok ? "ok" : "fail"));
  }, [report, mode, userId, build, faults, mistakes]);
  const heldName = held
    ? held.kind === "tool"
      ? TOOL_NAME[held.id]
      : (kit.items.find((x) => x.id === held.id)?.name ?? "")
    : "";
  const nextUp = kit.actions
    .filter((a) => !done.has(a.step) && a.needs.every((n) => done.has(n)))
    .map((a) => a.step)
    .filter((x, i, arr) => arr.indexOf(x) === i);

  // 작업 중에는 공구를 손에 들기만 한다(기체 자리에 새로 댈 일이 없다)
  const busy = !!active && active !== "props" && active !== "nozzles";
  return (
    <StageCtx.Provider value={stageCtx}>
      <div className="panel builder wb" ref={root} role="dialog" aria-modal="true" aria-label="조립 작업대">
        <div className="row builder-head">
          <strong>🔧 조립 작업대 — {build.name}</strong>
          {mode && (
            <span className="muted small">
              {mode === "eval" ? "📝 평가 모드" : "📘 연습 모드"} · {steps.filter((x) => done.has(x.id)).length}/
              {steps.length} 작업{hint && !canList ? ` · ${tally}` : ""}
            </span>
          )}
          {canList && (
            <button
              className={`small${showList ? " on" : ""}`}
              aria-expanded={showList}
              onClick={() => setListOpen(!showList)}
            >
              {tally} {showList ? "▴ 목록 접기" : "▾ 목록 보기"}
            </button>
          )}
          {confirmClose ? (
            <span className="row warn small" role="alert">
              조립한 것이 모두 사라집니다 — <button onClick={onClose}>그래도 닫기</button>
              <button className="on" onClick={() => setConfirmClose(false)}>
                계속 조립
              </button>
            </span>
          ) : (
            <button onClick={askClose}>닫기</button>
          )}
        </div>
        {!mode ? (
          <div className="wb-start">
            <p>
              부품함에서 부품을, 공구 벽에서 공구를 골라 <b>기체의 알맞은 자리에 끌어다 놓으며</b> 조립합니다. 무엇을,
              어디에, 어떤 순서로 다는지는 스스로 정합니다. 이 기체에 맞지 않는 부품도 섞여 있습니다.
            </p>
            <div className="row">
              <button className="on" onClick={() => setMode("practice")}>
                📘 연습 모드 — 안내·알맞은 범위를 보며
              </button>
              <button onClick={() => setMode("eval")}>📝 평가 모드 — 안내 없이, 끝나면 채점</button>
              <button onClick={startWiring}>🔌 배선만 연습 — 몸체·납땜을 마친 기체에서 커넥터·포트·전원만</button>
            </div>
          </div>
        ) : (
          <div className="builder-body wb-body">
            <div className="wb-tray" role="list" aria-label="부품함">
              <b className="small">부품함</b>
              {kit.items.map((it: KitItem) => {
                const n = left[it.id] ?? 0;
                return (
                  <button
                    key={it.id}
                    role="listitem"
                    className={`wb-card ${held?.kind === "item" && held.id === it.id ? "on" : ""}`}
                    disabled={n <= 0 || finished}
                    aria-label={`${it.name} ${n}개`}
                    onPointerDown={(e) => n > 0 && grab({ kind: "item", id: it.id }, e)}
                    onClick={() => n > 0 && setHeld({ kind: "item", id: it.id })}
                  >
                    <KitIcon icon={it.icon} />
                    <span className="small">{it.name}</span>
                    <span className="wb-count">×{n}</span>
                  </button>
                );
              })}
            </div>
            <div className="builder-view">
              <div className="wb-stage" ref={stage}>
                <Preview
                  visual={visual}
                  airframe={build.airframe}
                  api={api}
                  assembly={{
                    visible,
                    highlight: step?.group ?? null,
                    done,
                    steps: allIds,
                    current: finished ? null : active,
                    live,
                    solder: solderLive,
                    solderResults: solderResults.current,
                    step: stepLive,
                    hands,
                    follow,
                  }}
                />
                {/* 아래판을 놓기 전: 작업대 어디에 놓아도 된다(첫 판이 기준, 다른 부품은 그 위 자리에) */}
                {held?.kind === "item" && !done.has("frame") && (
                  <button
                    className="wb-bench"
                    data-slot="bench"
                    aria-label="작업대 위"
                    onClick={() => held && drop(held, ["bench"])}
                  >
                    여기(작업대 위)에 내려놓기
                  </button>
                )}
                {dots.map((d, k) => (
                  <span key={d.ids.join(",")}>
                    <button
                      className="wb-dot"
                      data-slot={d.ids.join(",")}
                      aria-label={`놓을 자리 ${k + 1}: ${slotLabel(d.ids, plan)}`}
                      style={{ left: d.x, top: d.y }}
                      onClick={() => held && drop(held, d.ids)}
                    />
                    {/* 연습 모드: 어느 부품의 어디인지 이름표(평가 모드는 점만) */}
                    {hint && (
                      <span className="wb-dot-label small" style={{ left: d.x, top: d.y }} aria-hidden>
                        {slotLabel(d.ids, plan)}
                      </span>
                    )}
                  </span>
                ))}
                {done.size === 0 && !active && !held && (
                  <div className="wb-empty">🧰 빈 작업대 — 부품함에서 부품을 끌어다 놓으세요</div>
                )}
                {held && (
                  <div className="wb-heldtag small">
                    손에 든 것: <b>{heldName}</b> — 기체의 자리(점)에 놓으세요 ·{" "}
                    <button onClick={() => setHeld(null)}>내려놓기</button>
                  </div>
                )}
              </div>
              <div className="row small muted">
                <span>끌어서 돌리기 · 휠로 확대</span>
                <button className={follow ? "on" : ""} aria-pressed={follow} onClick={() => setFollow((f) => !f)}>
                  🎯 작업 자리 따라 보기
                </button>
              </div>
              <div className="wb-tools" role="toolbar" aria-label="공구함">
                {tools.map((t) => (
                  <button
                    key={t}
                    className={`wb-toolcard ${tool === t ? "on" : ""}`}
                    aria-label={TOOL_NAME[t]}
                    // 자리에 대어 시작하는 공구(인두·멀티미터)는 끌어다 놓고, 나머지는 눌러 손에 든다
                    onPointerDown={(e) => toolSlots.has(t) && !busy && grab({ kind: "tool", id: t }, e)}
                    onClick={() => {
                      setTool(t);
                      setHeld(toolSlots.has(t) && !busy ? { kind: "tool", id: t } : null);
                    }}
                  >
                    <ToolIcon tool={t} />
                    <span className="small">{TOOL_NAME[t]}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="builder-report">
              {showList && (
                <section className="wb-mistakes" ref={listBox} aria-label="지금까지 한 실수">
                  <b className="small">지금까지 한 실수</b>
                  <ul className="builder-issues">
                    <MistakeItems mistakes={mistakes} faults={faults} plan={plan} redo={redoButton} />
                    {cautions.map((n) => (
                      <li key={n} className="warn">
                        ⚠️ 주의: {n}
                      </li>
                    ))}
                  </ul>
                  {faults.length > 0 && (
                    <div className="muted small">
                      {active
                        ? "지금 하는 작업을 끝내거나 그만두면 ⛔ 작업을 다시 할 수 있습니다."
                        : "⛔는 다시 제대로 하면 목록에서 빠집니다."}
                    </div>
                  )}
                </section>
              )}
              {msg && <div className={`small ${msg.bad ? "warn" : "ok"}`}>{msg.text}</div>}
              {!finished && step ? (
                <>
                  {/* 평가 모드는 제목의 요령(— 뒤: 'TX·RX 엇갈림' 등)을 숨긴다 */}
                  <div className="builder-status">{hint ? step.title : step.title.split(" — ")[0]}</div>
                  <button
                    className="small"
                    onClick={() => {
                      // 지금 작업만 처음부터: 작업 화면을 새로 열고(대던 선·고른 포트를 비움) 든 것·공구를 내려놓는다
                      setRedo((n) => n + 1);
                      setHeld(null);
                      stepLive.current = null;
                      say("이 작업을 처음부터 다시 합니다");
                    }}
                  >
                    ↺ 이 작업 처음부터 다시
                  </button>{" "}
                  <button className="small" onClick={cancelStep}>
                    ✕ 이 작업 그만두기
                  </button>
                  {hint && <div className="muted small">💡 {step.tip}</div>}
                  {step.kind === "bolt" && (
                    <BoltTask key={`${step.id}#${redo}`} step={step} tool={tool} done={done_} live={live} hint={hint} />
                  )}
                  {(step.kind === "solder" || step.kind === "polarity") && cleaning && (
                    <DesolderTask
                      key={`${step.id}#${redo}`}
                      stepId={step.id}
                      spec={step.kind === "solder" ? step.solder : { ...POWER_SOLDER, joints: ["빨강 선", "검정 선"] }}
                      motor={step.kind === "solder" ? (step.motor ?? 0) : 0}
                      tool={tool}
                      hint={hint}
                      live={solderLive}
                      results={solderResults}
                      finish={(fs) => {
                        for (const f of fs) faultStep.current.set(f, step.id);
                        setFaults((x) => [...x, ...fs]);
                        setTool(null);
                        setRedo((n) => n + 1);
                        say("납을 모두 걷어 냈습니다 — 이제 다시 합니다");
                      }}
                    />
                  )}
                  {step.kind === "solder" && !cleaning && (
                    <SolderTask
                      key={`${step.id}#${redo}`}
                      step={step}
                      tool={tool}
                      done={done_}
                      live={solderLive}
                      results={solderResults}
                      hint={hint}
                    />
                  )}
                  {step.kind === "orient" && <OrientTask key={`${step.id}#${redo}`} done={done_} step={stepLive} />}
                  {step.kind === "wire" && step.device === "GPS" && (
                    <GpsTask key={`${step.id}#${redo}`} plan={plan} hint={hint} done={done_} taken={rxPads} />
                  )}
                  {step.kind === "wire" && step.device !== "GPS" && (
                    <RxTask
                      key={`${step.id}#${redo}`}
                      plan={plan}
                      hint={hint}
                      done={done_}
                      kitLeft={(id) => left[id] ?? 0}
                      takeKit={(id) => {
                        takenKit.current.push(id);
                        setLeft((l) => ({ ...l, [id]: Math.max(0, (l[id] ?? 0) - 1) }));
                      }}
                      onPads={setRxPads}
                    />
                  )}
                  {step.kind === "power" && (
                    <PowerTask
                      key={`${step.id}#${redo}`}
                      plan={plan}
                      hint={hint}
                      done={done_}
                      buildId={build.id}
                      cells={visual?.battCells ?? 12}
                      metering={tool === "multimeter"}
                      step={stepLive}
                    />
                  )}
                  {step.kind === "polarity" && !cleaning && (
                    <BattLeadTask
                      key={`${step.id}#${redo}`}
                      tool={tool}
                      hint={hint}
                      live={solderLive}
                      results={solderResults}
                      stepLive={stepLive}
                      done={done_}
                    />
                  )}
                  {step.kind === "plug" && (
                    <PlugTask
                      key={`${step.id}#${redo}`}
                      motor={step.motor}
                      hint={hint}
                      done={(r, odd) => {
                        setFlips((f) => {
                          const x = new Set(f);
                          if (odd) x.add(step.motor);
                          else x.delete(step.motor);
                          return x;
                        });
                        done_(r);
                      }}
                    />
                  )}
                  {step.kind === "signal" &&
                    (step.harness ? (
                      <HarnessTask key={`${step.id}#${redo}`} plan={plan} hint={hint} done={done_} />
                    ) : (
                      <MotorOrderTask key={`${step.id}#${redo}`} plan={plan} hint={hint} done={done_} />
                    ))}
                  {step.kind === "short" && (
                    <ShortTask
                      key={`${step.id}#${redo}`}
                      plan={plan}
                      tool={tool}
                      faults={faults}
                      rework={rework}
                      done={done_}
                      step={stepLive}
                    />
                  )}
                  {step.kind === "lock" && (
                    <LockTask key={`${step.id}#${redo}`} motor={step.motor} done={done_} hint={hint} />
                  )}
                  {step.kind === "plumb" && (
                    <PlumbTask key={`${step.id}#${redo}`} done={done_} hint={hint} step={stepLive} />
                  )}
                  {step.kind === "nozzles" && (
                    <div className="wb-task small">
                      노즐을 부품함에서 끌어 모터 아래 자리에 놓으세요 ({nozz.size}/{rotors})
                    </div>
                  )}
                  {step.kind === "props" && (
                    <div className="wb-task small">
                      프롭을 부품함에서 끌어 모터 위에 놓으세요 ({Object.keys(picks).length}/{rotors}) · 너트 조임{" "}
                      {nuts.size}/{rotors}
                      {hint &&
                        " — 모터 자리 점에 쓰인 회전 방향(↻ 시계·↺ 반시계)과 같은 프롭을 놓고, 프롭 렌치로 너트를 조입니다"}
                    </div>
                  )}
                  {step.kind === "props" && (
                    <PropNutTask
                      waiting={Object.keys(picks)
                        .map(Number)
                        .filter((i) => !nuts.has(i))}
                      tool={tool}
                      hint={hint}
                      plan={plan}
                      tighten={tightenNut}
                    />
                  )}
                </>
              ) : !finished ? (
                <>
                  <div className="builder-status">부품이나 공구를 끌어다 기체에 놓으세요</div>
                  {undoAsk ? (
                    <div className="wb-task small" role="alert">
                      <div>
                        <b>{titleOf(undoAsk.target).split(" — ")[0]}</b>
                        {josa(titleOf(undoAsk.target).split(" — ")[0], "을를").slice(-1)} 다시 하려면 그 위에 얹혀
                        있거나 손이 닿지 않게 가리는 뒤 작업을 먼저 되돌려야 합니다(부품을 떼어 냅니다):
                      </div>
                      <ul>
                        {undoAsk.chain.map((id) => (
                          <li key={id}>{titleOf(id).split(" — ")[0]}</li>
                        ))}
                      </ul>
                      <div className="row wrap">
                        <button className="on" onClick={() => doUndo(undoAsk.chain, undoAsk.target, undoAsk.note)}>
                          ↩ 이 작업들까지 함께 되돌리기({undoAsk.chain.length + 1}개)
                        </button>
                        <button onClick={() => setUndoAsk(null)}>그만두기</button>
                      </div>
                    </div>
                  ) : (
                    lastDone && (
                      <button className="small" onClick={() => requestUndo(lastDone)}>
                        ↩ 마지막 작업 되돌리기: {titleOf(lastDone).split(" — ")[0]}
                      </button>
                    )
                  )}
                  {hint ? (
                    <>
                      <div className="small muted">지금 할 수 있는 작업</div>
                      <ul className="small">
                        {nextUp.map((id) => (
                          <li key={id}>{titleOf(id)}</li>
                        ))}
                      </ul>
                      <ol className="wb-steps small">
                        {steps.map((s) => (
                          <li key={s.id} className={done.has(s.id) ? "ok" : "muted"}>
                            {done.has(s.id) ? "✓ " : ""}
                            {s.title}
                            {done.has(s.id) && (
                              <button
                                className="small"
                                aria-label={`되돌리기: ${s.title.split(" — ")[0]}`}
                                onClick={() => requestUndo(s.id)}
                              >
                                ↩
                              </button>
                            )}
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : (
                    <div className="small muted">
                      평가 모드: 작업 목록·알맞은 범위는 보이지 않습니다. 실수는 모두 기록되어 끝나면 채점됩니다.
                    </div>
                  )}
                </>
              ) : (
                <>
                  {report && (
                    <div className={`builder-status ${report.pass ? "ok" : "warn"}`}>
                      {mode === "eval" ? "📝 " : ""}
                      {report.score}점 — {report.pass ? "합격" : "불합격"}
                    </div>
                  )}
                  <div className="small">걸린 시간 {minutes.toFixed(1)}분</div>
                  {saved && (
                    <div className={`small ${saved === "ok" ? "ok" : "muted"}`}>
                      {saved === "ok"
                        ? "✓ 결과를 반 현황에 남겼습니다(교수님이 볼 수 있습니다)"
                        : saved === "no"
                          ? "로그인하면 결과가 반 현황에 남습니다"
                          : "반 현황에 남기지 못했습니다(연결을 확인하세요)"}
                    </div>
                  )}
                  {report && (
                    <table className="wb-score small">
                      <tbody>
                        {report.lines.map((l) => (
                          <tr key={l.text}>
                            <td>{l.text}</td>
                            <td>{l.points}</td>
                          </tr>
                        ))}
                        {!report.lines.length && (
                          <tr>
                            <td>실수 없음</td>
                            <td>0</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}
                  <ul className="builder-issues">
                    <MistakeItems mistakes={mistakes} faults={faults} plan={plan} />
                    {cautions.map((n) => (
                      <li key={n} className="warn">
                        ⚠️ {n}
                      </li>
                    ))}
                  </ul>
                  <div className="row">
                    <button className="on" onClick={() => onSave(faults, minutes, [...flips])}>
                      이 상태로 기체에 남기기
                    </button>
                    <button
                      onClick={() => {
                        setDone(new Set());
                        setActive(null);
                        setFaults([]);
                        setNotes([]);
                        setMistakes([]);
                        setListOpen(false);
                        setPicks({});
                        setNozz(new Set());
                        setLeft(Object.fromEntries(kit.items.map((it) => [it.id, it.count])));
                        solderResults.current = new Map();
                        stepLive.current = null;
                        setMode(null);
                        t0.current = performance.now();
                        setSaved(null);
                        setTool(null);
                        setHeld(null);
                        setMsg(null);
                        setFlips(new Set());
                        setNuts(new Set());
                        setRxPads([]);
                        setUndoAsk(null);
                        history.current = [];
                        stepNotes.current = new Map();
                        activeItem.current = null;
                        takenKit.current = [];
                      }}
                    >
                      처음부터 다시 조립
                    </button>
                  </div>
                  <div className="muted small">
                    남긴 결함은 시험 비행에서 그대로 드러납니다(다음 단계: 설정·모터 시험·PID·첫 비행).
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        {drag?.moved && held && (
          <div className="wb-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
            {held.kind === "tool" ? (
              <ToolIcon tool={held.id} />
            ) : (
              <KitIcon icon={kit.items.find((x) => x.id === held.id)!.icon} />
            )}
          </div>
        )}
      </div>
    </StageCtx.Provider>
  );
}
