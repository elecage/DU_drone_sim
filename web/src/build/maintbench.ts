// 정비 작업대(실습형): 공구를 기체의 자리에 대어 점검하고, 공구로 풀어 떼어 내고, 부품함의 새 부품을 달아 다시 조인다.
// 연습은 이 기체가 실제로 날며 닳은 상태로, 평가는 학생마다(시작할 때마다) 다른 고장을 숨겨 둔 상태로 한다.
// 이 파일은 화면 없이 규칙만: 어떤 문제가 남았나, 어느 공구로 점검하나, 채점.
import type { Fault, Tool } from "./assembly";
import type { Mistake, Report } from "./kit";
import type { Wear } from "./maintenance";

/** 점검·작업하는 자리(3D 기체 위의 점) */
export type Target = string; // props{i} · motor{i} · arms · battery · xt

/** 정비로 고쳐야 할 문제(마모가 기준을 넘음) */
export interface Problem {
  key: string;
  target: Target;
  text: string;
  /** 그대로 날면 사고(프롭 이 빠짐·볼트 풀림·배터리 수명 끝·커넥터) */
  crit: boolean;
}

export function problemsOf(w: Wear): Problem[] {
  const out: Problem[] = [];
  w.props.forEach((d, i) => {
    if (d > 0.5) out.push({ key: `prop${i}`, target: `props${i}`, text: `프롭 ${i + 1}: 이 빠짐·금`, crit: true });
  });
  w.bearings.forEach((d, i) => {
    if (d > 0.7) out.push({ key: `motor${i}`, target: `motor${i}`, text: `모터 ${i + 1}: 베어링 마모`, crit: false });
  });
  if (w.sinceBoltCheck > 300) out.push({ key: "bolts", target: "arms", text: "암·모터 볼트 풀림", crit: true });
  if (batteryDead(w))
    out.push({ key: "battery", target: "battery", text: "배터리 수명 끝(셀 차이·내부 저항)", crit: true });
  else if (w.cellDiff > 30)
    out.push({ key: "balance", target: "battery", text: "배터리 셀 차이(밸런스 충전 필요)", crit: false });
  if (w.connector > 0.6) out.push({ key: "connector", target: "xt", text: "전원 커넥터 그을음·헐거움", crit: true });
  return out;
}

export const batteryDead = (w: Wear) => w.cellDiff > 100 || w.battIr > 1.35;

/** 결정적 난수(평가 문제를 다시 만들 수 있게) */
export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POOL = ["prop", "bearing", "bolts", "balance", "battdead", "connector"] as const;

/**
 * 고장 문제 만들기: 이 기체의 마모 위에 n가지 고장을 숨긴다(종류·모터는 seed에 따라).
 * 고장 아닌 곳에도 "쓸 만한 흠"을 섞어, 멀쩡한 부품까지 바꾸는지(불필요한 교체)도 본다.
 */
export function withProblems(base: Wear, seed: number, n = 3): Wear {
  const r = mulberry(seed);
  const w = structuredClone(base);
  const rotors = w.props.length;
  // 고르게 섞는다(Fisher–Yates: sort(무작위)는 앞쪽 종류가 훨씬 자주 뽑힌다)
  const kinds: string[] = [...POOL];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  // 배터리 고장은 하나만(밸런스·수명 끝 중)
  const picked: string[] = [];
  for (const k of kinds) {
    if (picked.length >= n) break;
    if ((k === "balance" && picked.includes("battdead")) || (k === "battdead" && picked.includes("balance"))) continue;
    picked.push(k);
  }
  const motor = () => Math.floor(r() * rotors);
  for (const k of picked) {
    if (k === "prop") w.props[motor()] = 0.75 + r() * 0.2;
    if (k === "bearing") w.bearings[motor()] = 0.8 + r() * 0.15;
    if (k === "bolts") w.sinceBoltCheck = 320 + r() * 120;
    if (k === "balance") w.cellDiff = 45 + r() * 40;
    if (k === "battdead") {
      w.cellDiff = 120 + r() * 60;
      w.battIr = 1.4 + r() * 0.2;
      w.battCycles = Math.max(w.battCycles, 180 + Math.floor(r() * 80));
    }
    if (k === "connector") w.connector = 0.7 + r() * 0.25;
  }
  // 쓸 만한 흠(바꿀 필요 없음): 고장이 아닌 프롭 하나에 자잘한 흠집, 모터 하나는 조금 거침
  const p = motor();
  if (w.props[p] <= 0.5) w.props[p] = Math.max(w.props[p], 0.3);
  const m = motor();
  if (w.bearings[m] <= 0.7) w.bearings[m] = Math.max(w.bearings[m], 0.5);
  return w;
}

/** 자리마다 점검하는 공구 */
export function inspectTool(target: Target): Tool {
  if (target === "arms") return "torque";
  if (target === "battery") return "cellcheck";
  return "hand";
}

/** 자리 이름(화면 글) */
export function targetName(t: Target): string {
  let m: RegExpExecArray | null;
  if ((m = /^props(\d+)$/.exec(t))) return `프롭 ${Number(m[1]) + 1}`;
  if ((m = /^motor(\d+)$/.exec(t))) return `모터 ${Number(m[1]) + 1}`;
  if (t === "arms") return "암·모터 볼트";
  if (t === "battery") return "배터리";
  if (t === "xt") return "전원 커넥터";
  return t;
}

/** 정비 결과 채점: 남은 문제·새로 만든 결함·실수·점검하지 않은 자리 */
export function scoreMaint(o: {
  remaining: Problem[];
  faults: Fault[];
  mistakes: Mistake[];
  notes: string[];
  /** 점검하지 않고 넘어간 자리 수 */
  unchecked: number;
  /** 떼어 놓고 다시 달지 않은 부품 */
  missing: string[];
}): Report {
  const lines: { text: string; points: number }[] = [];
  const crit = o.remaining.filter((p) => p.crit);
  const minor = o.remaining.length - crit.length;
  if (crit.length)
    lines.push({ text: `놓친 위험 고장 ${crit.length}곳(그대로 비행하면 사고)`, points: -25 * crit.length });
  if (minor) lines.push({ text: `놓친 고장 ${minor}곳`, points: -12 * minor });
  if (o.missing.length)
    lines.push({ text: `다시 달지 않은 부품: ${o.missing.join(", ")}`, points: -25 * o.missing.length });
  const fcrit = o.faults.filter(
    (f) => f.kind === "prop_wrong" || f.kind === "bridge" || f.kind === "long_screw",
  ).length;
  const fminor = o.faults.length - fcrit;
  if (fcrit) lines.push({ text: `정비하다 만든 치명 결함 ${fcrit}곳(프롭 방향·합선 등)`, points: -20 * fcrit });
  if (fminor) lines.push({ text: `정비하다 만든 결함 ${fminor}곳(풀림·냉납 등)`, points: -10 * fminor });
  const count = (k: Mistake["kind"]) => o.mistakes.filter((m) => m.kind === k).length;
  const wt = count("wrong_tool");
  const un = count("unneeded");
  const od = count("order");
  const wp = count("wrong_part");
  if (wt) lines.push({ text: `맞지 않는 공구 ${wt}번`, points: -3 * wt });
  if (un) lines.push({ text: `멀쩡한 부품을 바꿈 ${un}번(비용·시간 낭비)`, points: -5 * un });
  if (od) lines.push({ text: `순서를 어김 ${od}번`, points: -4 * od });
  if (wp) lines.push({ text: `맞지 않는 부품을 고름 ${wp}번`, points: -5 * wp });
  if (o.unchecked) lines.push({ text: `점검하지 않은 자리 ${o.unchecked}곳`, points: -2 * o.unchecked });
  const n = new Set(o.notes).size;
  if (n) lines.push({ text: `공구·작업 습관 지적 ${n}건`, points: -2 * n });
  const score = Math.max(0, 100 + lines.reduce((a, l) => a + l.points, 0));
  return {
    score,
    pass: score >= 70 && crit.length === 0 && fcrit === 0 && o.missing.length === 0,
    lines,
  };
}

/** 받침에 맞는 조사(을/를·은/는·이/가·으로/로). 숫자로 끝나면 읽는 소리로(1 일, 2 이 …) */
export function josa(word: string, pair: "을를" | "은는" | "이가" | "으로로"): string {
  // 끝의 괄호 설명은 빼고 본다: "새 모터(같은 모델)" → "모터"
  const last = word
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim()
    .slice(-1);
  let jong = -1; // -1 모름, 0 받침 없음, 8 ㄹ, 그 밖 받침
  const code = last.charCodeAt(0) - 0xac00;
  if (code >= 0 && code <= 11171) jong = code % 28;
  else if (/[0-9]/.test(last)) jong = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0][Number(last)];
  else if (/[a-zA-Z]/.test(last)) jong = /[lmnr]/i.test(last) ? 8 : 0;
  const [a, b] =
    pair === "을를" ? ["을", "를"] : pair === "은는" ? ["은", "는"] : pair === "이가" ? ["이", "가"] : ["으로", "로"];
  if (jong < 0) return `${word}${a}(${b})`;
  if (pair === "으로로") return word + (jong === 0 || jong === 8 ? "로" : "으로");
  return word + (jong === 0 ? b : a);
}
