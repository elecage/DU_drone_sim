// 시설물 점검 데모 조종사: 결함 자리를 미리 알고 날아가지 않고, 점검 계획(지도의 scan: 부재 순서대로 훑는 줄)을 따라
// 이격 거리를 지키며 짐벌로 면을 훑다가 '지금 카메라로 알아볼 수 있는' 결함이 생기면 멈추고, 기수·짐벌을 결함에 맞춰
// 보고(F)한 뒤 보고 카드 문항에 답하고(짐벌 화면에 보인 대로) 하던 줄을 잇는다. 정한 수를 찾거나 계획을 다 돌면 귀환·착륙.
// 비행은 자동 비행(지금 자리에서 리셋 없이 동작 목록)을 짧은 구간(다리)으로 나눠 맡긴다(수색·정찰 데모 조종사와 같은 방식).
//
// 점검 요령(데모가 보여 주고 자막으로 까닭을 말한다):
// - 비행 전 브리핑: 부재 순서·줄 수·예상 시간·배터리 계획
// - GPS 음영(바닥판 아래): 자세모드로 밀리므로 부재에서 2m 넘게 떨어져 천천히, 멈춘 채(초속 0.5m 아래)만 보고
// - 줌은 알아볼 수 있는 가장 낮은 단계만: 더 올리면 흔들릴 때 결함이 화면 밖으로 나간다(빗나가도 줌은 그대로)
// - 맞추지 못한 결함은 버리지 않고 '보류 목록'에 까닭과 함께 적어 두었다가, 계획을 마친 뒤 처음 본 줄을 천천히 다시 훑는다
// - 배터리는 줄이 끝난 자리에서만 바꾸러 가고(하던 조준을 버리지 않게), 교량 아래(음영)에 들어가기 전에 남은 양을 확인한다
// - 끝나면 부재별 결과와 '재점검 필요' 자리를 정리한다(디브리핑)
import type { InspectMap } from "../scene/inspectfield";
import { inspectNearest, inspectShadow } from "./inspectSites";
import { BingoMeter } from "./bingo";
import type { InspectStats } from "../sim/protocol";

type Op = Record<string, unknown>;

/** 구조물 바람 구역마다 데모가 보여 주는 대처(structwind.rs WindZone 순서) */
const ZONE_CAPTION: Record<number, string> = {
  1: "🌀 모서리 가속 바람 — 옆으로 밀리니 속도를 줄이고 바람 쪽으로 버팁니다",
  2: "🌀 바람 그늘의 소용돌이 — 좌우로 흔들리니 거리를 넉넉히 둡니다",
  3: "🌀 바닥판 아래 통로 바람 — 빨라지고 거칩니다, 천천히 움직입니다",
  4: "🌀 옥상 위 떠오르는 바람 — 고도가 오를 수 있어 높이를 지켜봅니다",
};
type XYZ = [number, number, number];

export const INSPECT_PILOT_WAIT = "다음 할 일을 정하는 중";
/** 결함을 확인할 때 쓰는 줌 단계 */
const ZOOMS = [1, 2, 4, 8];
/** 줌 1배 세로 반화각의 tan(세로 화각 60° — sim-core search.rs VFOV_DEG) */
const TAN_HALF_V = Math.tan((30 * Math.PI) / 180);
/** 조준 자리가 부재에서 떨어질 거리(m): 바깥(GPS)·음영(자세모드로 밀림) */
const STAND_CLEAR_M = 1.6;
const STAND_CLEAR_SHADOW_M = 2.1;
/** 음영에서 이보다 가까워지면 곧바로 물러난다(m) */
const BACK_OFF_M = 1.8;
/** 멈춘 것으로 보는 수평 속도(m/s): 음영은 채점의 '밀리는 중 보고' 기준(inspect.rs MOVING_MPS)과 같게 */
const CALM_GPS = 0.35;
const CALM_SHADOW = 0.5;
/** 한 번 맞출 때 기다리는 시간(초) */
const WAIT_GPS_S = 6;
const WAIT_SHADOW_S = 18;
/** 다시 확인: 결함마다 2번까지, 결함마다 60초·모두 합쳐 3분까지, 초속 1m로 */
const RECHECK_MAX = 2;
const RECHECK_PER_S = 60;
const RECHECK_TOTAL_S = 180;
const RECHECK_SPEED = 1.0;
/** 배터리 어림에서 결함 하나를 맞추고 답하는 데 드는 시간(초) */
const AIM_ALLOW_S = 45;

interface ScanLeg {
  name: string;
  via: XYZ[];
  from: XYZ;
  to: XYZ;
  heading: number;
  pitch: number;
  speed: number;
}
type ScanPlan = { legs: ScanLeg[]; exit: (number | "x" | "z")[][]; under_entry?: XYZ[] };

export interface InspectPilotInput {
  pos: XYZ;
  heading: number;
  onGround: boolean;
  seg: string | null;
  segs: unknown;
  crashed: boolean;
  stats: InspectStats | null;
  /** 수평 속도(m/s): 밀리는 중에는 보고하지 않는다 */
  speed?: number;
  /** 실제로 GPS로 위치를 잡고 있는지(false = GPS 음영·자세모드) */
  gps?: boolean;
  now: number;
}

export interface InspectPilotIO {
  fly(ops: Op[]): void;
  /** 지금 조준점으로 결함 보고(F) */
  report(): void;
  answer(k: number, q: number, choice: number): void;
  /** 출발점에 내려 배터리 교체 */
  swapBattery(): void;
  caption(text: string, speak?: boolean): void;
  finish(text: string): void;
}

export interface InspectPilotOptions {
  /** 보고할 결함 수(0 = 이격 거리만 보여 줌: 첫 줄 앞에서 정지했다가 귀환) */
  count: number;
  /** under: 교량 바닥판 아래 줄만(짐벌 위로) — GPS 음영 회차 */
  only?: "under";
}

/** 맞추지 못한 까닭(자막·디브리핑·측정 기록) */
const WHY = {
  drift: "바람에 밀림",
  miss: "조준선이 빗나감",
  far: "멀어서 알아보기 어려움",
  path: "가는 길이 부재에 막힘",
  close: "부재에 너무 가까움",
  refused: "보고가 인정되지 않음",
  unseen: "다시 훑었지만 보이지 않음",
  time: "다시 확인 시간을 다 씀",
} as const;
type Why = (typeof WHY)[keyof typeof WHY];

/** 보류 목록: 맞추지 못한 결함을 버리지 않고 적어 둔다(처음 본 줄·줄 위 자리·실패 횟수·까닭) */
interface Held {
  leg: number;
  u: number;
  n: number;
  why: Why;
  usedS: number;
  ok?: boolean;
}

type State =
  | { k: "takeoff" }
  | { k: "leg"; i: number }
  | { k: "hold" }
  | {
      k: "aim";
      d: number;
      tries: number;
      at: number;
      /** 줌 단계(ZOOMS 번호) */
      zi: number;
      /** 조준 자리: 면에서 떨어진 거리와 그 점 */
      stand: number;
      spot: XYZ;
      ready?: number;
      reported?: number;
      onAt?: unknown;
      /** 밀림·빗나감을 기다린다고 알렸는지 */
      waitSaid?: boolean;
      /** 맞추지 못한 까닭 세기(틱 수): 밀림·빗나감·멀어서 */
      drift: number;
      miss: number;
      far: number;
    }
  | { k: "answer"; d: number; next: number }
  | { k: "return" }
  /** 출발점에 내려 배터리를 바꾸는 중(바꾼 뒤 남은 줄부터 다시 이륙) */
  | { k: "swap"; at: number }
  | { k: "done" };

const dist3 = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp3 = (a: XYZ, b: XYZ, u: number): XYZ => [
  a[0] + (b[0] - a[0]) * u,
  a[1] + (b[1] - a[1]) * u,
  a[2] + (b[2] - a[2]) * u,
];
/** 점을 선분 a→b에 내린 자리(0~1) */
const along = (a: XYZ, b: XYZ, p: XYZ) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1;
  return Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2));
};

export class InspectPilot {
  private st: State = { k: "takeoff" };
  private sent = false;
  private sentAt = 0;
  private oldSegs: unknown = null;
  private legs: ScanLeg[];
  private exit: (number | "x" | "z")[][];
  private legIdx = 0;
  /** 줄마다 GPS 음영 안인지 */
  private legShadow: boolean[];
  /** 점검 계획의 길(출발점 → 줄마다 돌아가는 길·시작점·끝점)과 줄 시작점의 번호 — 다시 확인·배터리 교체 뒤 돌아갈 때 이 길로 */
  private plan: XYZ[] = [];
  private fromIdx: number[] = [];
  /** 지난 틱에 GPS로 위치를 잡고 있었는지(음영 들어감·나옴을 알린다) */
  private gpsWas: boolean | undefined;
  /** 지난번 알린 구조물 바람 구역(같은 구역을 되풀이해 말하지 않게) */
  private zoneSaid = 0;
  private zoneAt = -1e9;
  /** 배터리를 바꾸러 돌아가는 중인지, 바꾼 횟수(긴 점검은 배터리 2~3개로 나눠 한다) */
  private swapAfter = false;
  private swaps = 0;
  /** 구조물에서 마지막으로 물러난 때(같은 순간에 되풀이하지 않게) */
  private backAt = -1e9;
  /** 배터리를 바꾸고 다시 뜬 뒤: 줄 시작점까지 점검 계획의 길로 */
  private resumeFull = false;
  /** 배터리 쓰는 속도(에너지 기반 귀환 판단) */
  private meter = new BingoMeter();
  /** 보류 목록과 결함을 처음 본 자리(줄·줄 위 자리) */
  private held = new Map<number, Held>();
  private firstSeen = new Map<number, { leg: number; u: number }>();
  /** 지금 훑는 줄(다시 확인 포함) */
  private curLeg = 0;
  /** 다시 확인 중인 결함(처음 본 줄의 구간을 다시 훑는 중) */
  private recheck: { d: number; leg: number; a: XYZ; b: XYZ; sweepAt?: number } | null = null;
  private recheckUsed = 0;
  private recheckN = 0;
  private recheckOk = 0;
  private briefed = false;

  constructor(
    private map: InspectMap,
    private io: InspectPilotIO,
    private o: InspectPilotOptions,
  ) {
    const scan = (map as InspectMap & { scan?: ScanPlan }).scan;
    this.legs = scan?.legs ?? [];
    if (o.only === "under") {
      this.legs = this.legs.filter((l) => l.pitch <= -45);
      // 출발점에서 바닥판 아래로 들어가는 길(교대를 돌아서)
      if (this.legs[0] && scan?.under_entry)
        this.legs[0] = { ...this.legs[0], via: [...scan.under_entry, ...this.legs[0].via] };
    }
    this.exit = scan?.exit ?? [];
    this.legShadow = this.legs.map((l) => [0, 0.5, 1].some((u) => inspectShadow(map, ...lerp3(l.from, l.to, u))));
    const first = this.legs[0]?.via[0] ?? this.legs[0]?.from;
    this.plan.push([map.start[0], map.start[1], Math.max(3, first?.[2] ?? 5)]);
    for (const l of this.legs) {
      this.plan.push(...l.via);
      this.fromIdx.push(this.plan.length);
      this.plan.push(l.from, l.to);
    }
  }

  get state() {
    return this.st.k;
  }
  get flying() {
    return this.sent;
  }

  private send(inp: InspectPilotInput, ops: Op[]) {
    const [x, y, z] = inp.pos;
    this.io.fly([{ op: "start", xy: [x, y], z: inp.onGround ? 0 : z, heading: inp.heading }, ...ops]);
    this.sent = true;
    this.sentAt = inp.now;
    this.oldSegs = inp.segs;
  }
  private legDone(inp: InspectPilotInput) {
    return this.sent && inp.segs !== this.oldSegs && inp.now - this.sentAt > 0.5 && inp.seg === INSPECT_PILOT_WAIT;
  }
  private wait(): Op {
    return { op: "hover", s: 900, label: INSPECT_PILOT_WAIT };
  }
  private log(...a: unknown[]) {
    console.info("[inspect-demo]", ...a);
  }

  /** 줄 i를 나는 데 걸리는 시간(초): 돌아가는 길(초속 3m) + 줄(줄 속도) + 기수·정지 */
  private legTime(i: number) {
    const l = this.legs[i];
    let p: XYZ = i > 0 ? this.legs[i - 1].to : this.plan[0];
    let t = 6;
    for (const v of [...l.via, l.from]) {
      t += dist3(p, v) / 3;
      p = v;
    }
    return t + dist3(l.from, l.to) / l.speed;
  }

  /** 부재 이름: 지도의 부재 목록에서 줄 이름과 가장 많이 겹치는 것(없으면 줄 이름 앞부분) */
  private memberOf(name: string) {
    let best = "";
    let score = 0;
    for (const m of this.map.members ?? []) {
      const s = m.split(" ").filter((w) => name.includes(w)).length;
      if (s > score) [best, score] = [m, s];
    }
    return (
      best ||
      name
        .replace(/\(.*\)/, "")
        .replace(/\s*\d+\s*[열줄]?$/, "")
        .trim()
    );
  }

  /** 비행 전 브리핑: 부재 순서·줄 수·예상 시간·배터리 계획 */
  private brief() {
    if (this.briefed || this.o.count <= 0 || !this.legs.length) return;
    this.briefed = true;
    const order: string[] = [];
    for (const l of this.legs) {
      const m = this.memberOf(l.name);
      if (order[order.length - 1] !== m) order.push(m);
    }
    const t = this.legs.reduce((s, _, i) => s + this.legTime(i), 0) + this.o.count * AIM_ALLOW_S;
    const shadow = this.legShadow.some(Boolean);
    this.io.caption(
      `🗺 점검 계획: ${order.join(" → ")} (${this.legs.length}줄, 약 ${Math.round(t / 60)}분). ` +
        (shadow
          ? "🔋 교량 아래(GPS 음영)에 들어가기 전마다 배터리를 확인하고, 모자라면 줄이 끝난 자리에서 돌아와 바꿉니다"
          : "🔋 배터리가 모자라면 줄이 끝난 자리에서 돌아와 바꿉니다"),
      true,
    );
  }

  /** 집(출발점)까지 돌아가는 데 드는 배터리(%) — 구조물을 빠져나오는 길을 생각해 거리를 늘려 잡는다 */
  private needHome(inp: InspectPilotInput) {
    const [x, y, z] = inp.pos;
    return this.meter.needPct({
      distM: Math.hypot(x - this.map.start[0], y - this.map.start[1]) * 1.2 + 10,
      heightM: z,
      cruiseMps: 3.5,
    });
  }

  /**
   * 줄 경계에서만 하는 배터리 판단: 다음 줄(교량 아래 묶음에 들어갈 때는 그 묶음 전부)을 마치고 돌아와도
   * 예비량이 남는지. 모자라면 여기서 돌아가 바꾼다(하던 조준을 버리지 않게). 바꾸러 가면 false
   */
  private batteryGate(inp: InspectPilotInput, i: number): boolean {
    const st = inp.stats;
    if (!st || this.o.count <= 0 || i >= this.legs.length) return true;
    const pct = st.battery_pct;
    const reserve = this.map.reserve_pct ?? 25;
    const home = this.needHome(inp);
    const remaining = Math.max(1, this.o.count - (st.found_n ?? 0));
    const entering = this.legShadow[i] && (i === 0 || !this.legShadow[i - 1]);
    let work = 0;
    if (entering) {
      for (let j = i; j < this.legs.length && this.legShadow[j]; j++) work += this.legTime(j);
      work += Math.min(remaining, 3) * AIM_ALLOW_S;
    } else work = this.legTime(i) + AIM_ALLOW_S;
    const margin = entering ? 5 : 3;
    const ok = this.meter.canAfford(pct, reserve + margin, home, work);
    const usePct = Math.round(work * this.meter.ratePerS());
    if (entering && (ok || pct > 90)) {
      this.io.caption(
        `🔋 지금 배터리 ${Math.round(pct)}% — 교량 아래 점검(약 ${Math.max(1, Math.round(work / 60))}분, 약 ${usePct}%)을 마치고도 ` +
          `돌아올 만큼(귀환 기준 ${reserve}%) 남습니다. 들어갑니다`,
        true,
      );
      return true;
    }
    if (ok || pct > 90) return true;
    if (this.swaps < 2) {
      this.swapAfter = true;
      this.legIdx = i;
      this.startReturn(
        inp,
        entering
          ? `🔋 배터리 ${Math.round(pct)}% — 교량 아래(약 ${usePct}%)에서 배터리가 모자라지 않게, 들어가기 전에 돌아가 바꿉니다`
          : `🔋 배터리 ${Math.round(pct)}% — 다음 줄(약 ${usePct}%)을 마치면 귀환 기준에 가까워집니다. 줄이 끝난 지금 돌아가 바꿉니다`,
      );
      return false;
    }
    this.startReturn(inp, "🔋 배터리가 모자라 남은 점검을 멈추고 돌아갑니다");
    return false;
  }

  /** 두 점 사이가 구조물과 1.6m 넘게 떨어져 있는지 */
  private segmentClear(a: XYZ, b: XYZ) {
    const n = Math.max(1, Math.ceil(dist3(a, b) / 0.25));
    for (let k = 0; k <= n; k++) {
      const p = lerp3(a, b, k / n);
      // 상자와 케이블(현수교·사장교) 모두
      if (inspectNearest(this.map, p[0], p[1], p[2]) < STAND_CLEAR_M) return false;
    }
    return true;
  }
  /** 점검 계획의 길처럼: 바깥은 1.6m, GPS 음영은 2.0m 넘게(sim-core scan_plans_keep_standoff와 같은 기준) */
  private pathClear(a: XYZ, b: XYZ) {
    const n = Math.max(1, Math.ceil(dist3(a, b) / 0.25));
    for (let k = 0; k <= n; k++) {
      const p = lerp3(a, b, k / n);
      const need = inspectShadow(this.map, p[0], p[1], p[2]) ? 2.0 : STAND_CLEAR_M;
      if (inspectNearest(this.map, p[0], p[1], p[2]) < need) return false;
    }
    return true;
  }

  /**
   * 지금 자리에서 줄 i의 시작점(그다음 target)까지 점검 계획의 길을 따라가는 경로점.
   * 계획의 길(이미 이격이 확인된 길)을 앞이나 뒤로 거슬러 가되, 곧장 가도 비어 있는 곳은 건너뛴다(새 길을 만들지 않음)
   */
  private route(inp: InspectPilotInput, i: number, target?: XYZ): XYZ[] {
    const goal = this.fromIdx[i];
    const pos = inp.pos;
    const pathLen = (k: number) => {
      let s = 0;
      const step = k <= goal ? 1 : -1;
      for (let j = k; j !== goal; j += step) s += dist3(this.plan[j], this.plan[j + step]);
      return s;
    };
    let entry = -1;
    let best = Infinity;
    for (let k = 0; k < this.plan.length; k++) {
      const c = dist3(pos, this.plan[k]) + pathLen(k);
      if (c < best && this.segmentClear(pos, this.plan[k])) [entry, best] = [k, c];
    }
    if (entry < 0) return target ? [this.plan[goal], target] : [this.plan[goal]];
    const seq: XYZ[] = [pos];
    for (let j = entry; ; j += entry <= goal ? 1 : -1) {
      seq.push(this.plan[j]);
      if (j === goal) break;
    }
    if (target) seq.push(target);
    // 줄 잇기(string pulling): 곧장 가도 비어 있는 가장 먼 점으로
    const out: XYZ[] = [];
    let a = 0;
    while (a < seq.length - 1) {
      let b = Math.min(seq.length - 1, a + 12);
      const ok = (j: number) => (a === 0 ? this.segmentClear(seq[a], seq[j]) : this.pathClear(seq[a], seq[j]));
      while (b > a + 1 && !ok(b)) b--;
      out.push(seq[b]);
      a = b;
    }
    return out;
  }

  /**
   * 줄 i를 시작한다. next: 앞 줄에서 이어(돌아가는 길로), here: 보고하느라 줄 중간에서 멈췄으면 줄 위 가장 가까운 점부터
   * 남은 줄만, route: 배터리를 바꾸고 출발점에서 다시 왔으면 점검 계획의 길을 따라 시작점으로
   */
  private startLeg(inp: InspectPilotInput, i: number, mode: "next" | "here" | "route" = "next") {
    this.st = { k: "leg", i };
    this.legIdx = i;
    this.curLeg = i;
    const l = this.legs[i];
    const fromHere = mode === "here";
    const from = fromHere ? lerp3(l.from, l.to, along(l.from, l.to, inp.pos)) : l.from;
    const under = l.pitch <= -45 && this.legShadow[i];
    // 바닥판 아래 묶음에 들어설 때: 왜 낮고 천천히 나는지
    if (under && !fromHere && !(i > 0 && this.legs[i - 1].pitch <= -45 && mode === "next"))
      this.io.caption("📡 바닥판 아래는 GPS가 없어 거더에서 2m 넘게 떨어져 천천히 훑습니다", true);
    else
      this.io.caption(
        `점검 줄 ${i + 1}번째(모두 ${this.legs.length}줄): ${l.name} — 이격 거리를 지키며 훑습니다`,
        !fromHere,
      );
    const ops: Op[] = [{ op: "camera", pitch: l.pitch, zoom: 1, thermal: false }];
    if (mode === "next")
      for (const v of l.via) ops.push({ op: "fly", to: v, speed: 3, label: "돌아가는 길(구조물에서 떨어져)" });
    if (mode === "route")
      for (const v of this.route(inp, i).slice(0, -1))
        ops.push({ op: "fly", to: v, speed: 3, label: "돌아가는 길(점검 계획의 길로)" });
    ops.push({ op: "fly", to: from, speed: fromHere ? 1 : 2.5, label: `${l.name} 시작점으로` });
    ops.push({ op: "yaw", deg: l.heading, label: "기수를 점검 면 쪽으로" });
    ops.push({ op: "hover", s: 1, label: "정지 — 면을 확인" });
    if (this.o.count <= 0) {
      // 이격 거리 회차: 면 쪽으로 1m 더 다가가(약 2.5m) 회차 높이에서 10초 정지
      this.st = { k: "hold" };
      const h = (l.heading * Math.PI) / 180;
      ops.push({
        op: "fly",
        to: [from[0] + Math.sin(h), from[1] + Math.cos(h), Math.max(from[2], 10)],
        speed: 0.8,
        label: "면 쪽으로 천천히 다가감(2.5m)",
        face: false,
      });
      ops.push({ op: "hover", s: 10, label: "외벽 앞 이격 거리를 지키며 10초 정지" });
    } else ops.push({ op: "fly", to: l.to, speed: l.speed, label: `${l.name} 훑기`, face: false });
    ops.push(this.wait());
    this.send(inp, ops);
  }

  /** 다음 줄로(줄 경계): 배터리 판단 뒤 시작, 계획을 다 돌았으면 보류 목록 다시 확인 */
  private nextLeg(inp: InspectPilotInput, i: number, mode: "next" | "route" = "next") {
    this.legIdx = i;
    if (i >= this.legs.length) return this.nextRecheck(inp);
    if (!this.batteryGate(inp, i)) return;
    this.startLeg(inp, i, mode);
  }

  /** 보류 목록에서 다음으로 다시 확인할 결함을 골라 처음 본 줄의 그 구간을 천천히 다시 훑는다 */
  private nextRecheck(inp: InspectPilotInput) {
    const st = inp.stats;
    const left = [...this.held].filter(
      ([d, h]) => !st?.defects[d]?.found && !h.ok && h.n <= RECHECK_MAX && h.usedS < RECHECK_PER_S - 5,
    );
    if (!left.length || this.recheckUsed >= RECHECK_TOTAL_S - 5 || this.o.count <= 0)
      return this.startReturn(inp, this.doneWhy(inp));
    // 배터리: 다시 확인 하나(최대 1분)와 가는 길을 마치고 돌아올 수 있나 — 줄 경계와 같은 판단
    if (st) {
      const reserve = this.map.reserve_pct ?? 25;
      if (!this.meter.canAfford(st.battery_pct, reserve + 3, this.needHome(inp), RECHECK_PER_S + 40)) {
        if (this.swaps < 2 && st.battery_pct <= 90) {
          this.swapAfter = true;
          return this.startReturn(
            inp,
            `🔋 배터리 ${Math.round(st.battery_pct)}% — 다시 확인하러 가기 전에 돌아가 배터리를 바꿉니다`,
          );
        }
        return this.startReturn(inp, "🔋 배터리가 모자라 다시 확인하지 못하고 돌아갑니다 — " + this.doneWhy(inp));
      }
    }
    // 가까운 것부터
    const win = (h: Held) => {
      const l = this.legs[h.leg];
      return lerp3(l.from, l.to, h.u);
    };
    left.sort((p, q) => dist3(inp.pos, win(p[1])) - dist3(inp.pos, win(q[1])));
    const [d, h] = left[0];
    const l = this.legs[h.leg];
    const len = Math.max(1, dist3(l.from, l.to));
    const w = Math.min(1, 8 / len);
    const a = lerp3(l.from, l.to, Math.max(0, h.u - w));
    const b = lerp3(l.from, l.to, Math.min(1, h.u + w));
    this.recheck = { d, leg: h.leg, a, b };
    this.recheckN += 1;
    this.curLeg = h.leg;
    this.st = { k: "leg", i: h.leg };
    this.io.caption(
      `🔁 다시 확인(${h.n}/${RECHECK_MAX}): ${l.name}에서 ${h.why === WHY.path || h.why === WHY.close ? "다가가지 못한" : "맞추지 못한"} 결함 — ` +
        `처음 본 줄을 천천히(초속 1m) 다시 훑습니다`,
      true,
    );
    const ops: Op[] = [{ op: "camera", pitch: l.pitch, zoom: 1, thermal: false }];
    for (const v of this.route(inp, h.leg, a))
      ops.push({ op: "fly", to: v, speed: 3, label: "돌아가는 길(점검 계획의 길로)" });
    ops.push({ op: "yaw", deg: l.heading, label: "기수를 점검 면 쪽으로" });
    ops.push({ op: "hover", s: 1, label: "정지 — 면을 확인" });
    ops.push({ op: "fly", to: b, speed: RECHECK_SPEED, label: `${l.name} 다시 훑기`, face: false });
    ops.push(this.wait());
    this.send(inp, ops);
  }

  /** 다시 확인하던 구간을 이어서(다른 결함을 보고하느라 멈췄으면) */
  private continueRecheck(inp: InspectPilotInput) {
    const r = this.recheck!;
    const l = this.legs[r.leg];
    this.st = { k: "leg", i: r.leg };
    const p = lerp3(r.a, r.b, along(r.a, r.b, inp.pos));
    this.send(inp, [
      { op: "camera", pitch: l.pitch, zoom: 1, thermal: false },
      { op: "fly", to: p, speed: 1, label: `${l.name} 다시 볼 자리로` },
      { op: "yaw", deg: l.heading, label: "기수를 점검 면 쪽으로" },
      { op: "fly", to: r.b, speed: RECHECK_SPEED, label: `${l.name} 다시 훑기`, face: false },
      this.wait(),
    ]);
  }

  /** 다시 확인을 끝낸다(성공 또는 실패: 실패면 보류 횟수를 하나 올린다) */
  private closeRecheck(inp: InspectPilotInput, ok: boolean, why?: Why) {
    const r = this.recheck;
    if (!r) return;
    const h = this.held.get(r.d);
    const used = r.sweepAt !== undefined ? inp.now - r.sweepAt : 0;
    this.recheckUsed += used;
    this.recheck = null;
    if (!h) return;
    h.usedS += used;
    if (ok) {
      h.ok = true;
      this.recheckOk += 1;
      this.log("recheck ok", inp.stats?.defects[r.d]?.id, `${Math.round(used)}s`);
    } else {
      h.n += 1;
      if (why) h.why = why;
      this.log("recheck fail", inp.stats?.defects[r.d]?.id, h.why, `${Math.round(used)}s`);
    }
  }

  /** 맞추지 못한 결함을 보류 목록에 적는다(버리지 않음) */
  private hold(inp: InspectPilotInput, d: number, why: Why) {
    if (this.recheck?.d === d) {
      this.closeRecheck(inp, false, why);
      const h = this.held.get(d)!;
      this.io.caption(
        h.n <= RECHECK_MAX && h.usedS < RECHECK_PER_S - 5
          ? `📝 이번에도 ${why} — 한 번 더 다시 확인합니다`
          : `⚠ 다시 확인해도 ${why} — 이 결함은 보고서에 '재점검 필요'로 적고 다른 장비(근접 카메라 등)로 다시 봅니다`,
        true,
      );
      return this.resume(inp);
    }
    const seen = this.firstSeen.get(d) ?? { leg: this.curLeg, u: 0.5 };
    const h = this.held.get(d) ?? { ...seen, n: 0, why, usedS: 0 };
    h.n += 1;
    h.why = why;
    this.held.set(d, h);
    this.log("hold", inp.stats?.defects[d]?.id, why);
    this.io.caption(
      `📝 ${why} — 지금은 정확히 찍지 못했습니다. 자리를 적어 두고, 계획을 마친 뒤 다시 와서 확인합니다`,
      true,
    );
    return this.resume(inp);
  }

  private doneWhy(inp: InspectPilotInput) {
    const st = inp.stats;
    const left = [...this.held].filter(([d, h]) => !h.ok && !st?.defects[d]?.found).length;
    return left
      ? `점검 계획을 모두 마쳤습니다 — 확인하지 못한 ${left}곳은 '재점검 필요'로 적고 빠져나와 귀환`
      : "점검 계획을 모두 마쳤습니다 — 빠져나와 귀환";
  }

  private startReturn(inp: InspectPilotInput, why: string) {
    this.st = { k: "return" };
    this.io.caption(why, true);
    let [x, y, z] = inp.pos;
    const ops: Op[] = [{ op: "camera", pitch: 30, zoom: 1, thermal: false }];
    // 나가는 길의 첫 지점까지 곧장 가면 구조물에 닿으면(교량 북쪽 거더·교각 뒤) 먼저 내려가고 옆으로 비켜 간다
    const first = this.exit[0];
    if (first) {
      const fz = first[2] === "z" ? z : (first[2] as number);
      if (fz < z - 0.3) {
        ops.push({ op: "alt", z: fz, label: "구조물 아래 높이로 내려감" });
        z = fz;
      }
      const fy = first[1] as number;
      const clear = (px: number) => this.segmentClear([px, y, z], [px, fy, z]);
      if (first[0] === "x" && !clear(x)) {
        const nx = [4, -4, 8, -8, 12, -12]
          .map((d) => x + d)
          .find((px) => clear(px) && this.segmentClear([x, y, z], [px, y, z]));
        if (nx !== undefined) {
          ops.push({ op: "fly", to: [nx, y, z], speed: 2, label: "구조물을 비켜 옆으로" });
          x = nx;
        }
      }
    }
    for (const p of this.exit) {
      x = p[0] === "x" ? x : (p[0] as number);
      y = p[1] as number;
      z = p[2] === "z" ? z : (p[2] as number);
      ops.push({ op: "fly", to: [x, y, z], speed: 3, label: "구조물에서 빠져나옴" });
    }
    ops.push({
      op: "fly",
      to: [this.map.start[0], this.map.start[1], Math.max(z, 3)],
      speed: 4,
      label: "출발점 상공으로 귀환",
    });
    ops.push({ op: "land", label: "착륙" });
    ops.push(this.wait());
    this.send(inp, ops);
  }

  private newlySeen(inp: InspectPilotInput): number | null {
    const st = inp.stats;
    if (!st || this.o.count <= 0) return null;
    // 줄을 훑는 동안만(돌아가는 길·시작점으로 가는 중에는 보고하러 가지 않는다 — 우회로를 건너뛰지 않게)
    if (!inp.seg?.endsWith("훑기")) return null;
    // 줌 1로 훑을 때 가는 균열은 '가는 선'으로만 보인다 — 줌을 올리면 알아볼 수 있는 것까지 멈춰 확인한다.
    // 보류 목록에 있는 결함은 계획을 마친 뒤 다시 확인하므로 지금은 지나친다(다시 확인 중인 것만 노린다)
    const seen = (st.noticeable ?? st.visible ?? []).filter((k) => !st.defects[k]?.found);
    if (this.recheck && seen.includes(this.recheck.d)) return this.recheck.d;
    for (const k of seen) if (!this.held.has(k)) return k;
    return null;
  }

  /** 결함을 이 거리에서 알아볼 수 있는 줌 1배 거리(m) — sim-core range_of와 같은 식 */
  private baseRange(def: InspectStats["defects"][number]) {
    return def.kind === "crack" ? Math.min(18, Math.max(0.5, (2 * def.width_mm) / 0.13)) : 18;
  }

  /**
   * 결함 정면(면의 바깥 방향으로 이격 거리만큼)으로 옮겨 기수·짐벌을 면과 직각으로 맞추고 보고 — 정면 촬영(15° 안).
   * zi: 줌 단계(다시 맞출 때 그대로 두거나, 멀어서 못 알아볼 때만 한 단계 올린다)
   */
  private aim(inp: InspectPilotInput, d: number, tries: number, zi?: number) {
    const def = inp.stats!.defects[d];
    const [x, y, z] = inp.pos;
    const [tx, ty, tz] = def.pos;
    const [nx, ny, nz] = def.normal;
    if (tries === 0 && !this.firstSeen.has(d)) {
      const l = this.legs[this.curLeg];
      this.firstSeen.set(d, { leg: this.curLeg, u: l ? along(l.from, l.to, inp.pos) : 0.5 });
    }
    // 지금 면까지 거리(2.5~3.5m로). 다른 부재(거더·교각)와도 1.6m(GPS 음영이면 2.1m) 넘게 떨어진 곳까지 물러선다.
    // 벽(옆면)은 그래도 막히면 조금 낮추거나 높여(정면 15° 안) 거더 아래 플랜지 같은 부재를 피한다
    const dist = Math.hypot(tx - x, ty - y, tz - z);
    const vertical = Math.abs(nz) > 0.7;
    let pick: { stand: number; dz: number; spot: XYZ } | null = null;
    for (let stand = Math.min(3.5, Math.max(2.5, dist)); stand <= 5.5 + 1e-9 && !pick; stand += 0.1) {
      for (const dz of vertical ? [0] : [0, -0.3, 0.3, -0.6, 0.6, -0.9, 0.9]) {
        if (Math.abs(dz) > stand * 0.26) continue;
        const p: XYZ = [tx + nx * stand, ty + ny * stand, tz + nz * stand + dz];
        if (dz !== 0 && p[2] < 2) continue;
        const need = inspectShadow(this.map, ...p) ? STAND_CLEAR_SHADOW_M : STAND_CLEAR_M;
        if (inspectNearest(this.map, ...p) >= need) {
          pick = { stand, dz, spot: p };
          break;
        }
      }
    }
    if (!pick) return this.hold(inp, d, WHY.close);
    const { stand, dz, spot } = pick;
    // 가는 길이 부재에 걸리면 수평 먼저/수직 먼저 중 비어 있는 쪽으로, 둘 다 막히면 보류
    const viaH: XYZ = [spot[0], spot[1], z];
    const viaV: XYZ = [x, y, spot[2]];
    const via = this.segmentClear(inp.pos, spot)
      ? null
      : this.segmentClear(inp.pos, viaH) && this.segmentClear(viaH, spot)
        ? viaH
        : this.segmentClear(inp.pos, viaV) && this.segmentClear(viaV, spot)
          ? viaV
          : undefined;
    if (via === undefined) return this.hold(inp, d, WHY.path);
    // 줌: 이 거리에서 알아볼 수 있는 가장 낮은 단계(균열 폭 ÷ 해상도). 더 올리면 흔들릴 때 화면 밖으로 나간다
    const base = this.baseRange(def);
    let z0 = ZOOMS.findIndex((zz) => base * zz >= stand + 0.3);
    if (z0 < 0) z0 = ZOOMS.length - 1;
    const zIdx = Math.min(ZOOMS.length - 1, Math.max(z0, zi ?? 0));
    // 바닥판 아래면(법선 아래)은 바로 위로, 윗면은 바로 아래로, 벽은 법선 반대쪽을(조준 자리를 낮추거나 높였으면 그만큼 기울여) 본다
    const pitch = vertical ? (nz < 0 ? -90 : 90) : Math.round(((Math.atan2(dz, stand) * 180) / Math.PI) * 10) / 10;
    const heading = vertical ? inp.heading : (Math.atan2(-nx, -ny) * 180) / Math.PI;
    this.st = { k: "aim", d, tries, at: inp.now, zi: zIdx, stand, spot, drift: 0, miss: 0, far: 0 };
    if (tries === 0) {
      const zoom = ZOOMS[zIdx];
      this.io.caption(
        `짐벌 화면에 결함이 보입니다 — 결함 정면 ${stand.toFixed(1)}m로 옮겨 면과 직각으로 맞춥니다(정면 촬영)` +
          (def.kind === "crack" && zoom > 1
            ? `. 🔍 균열 폭 약 ${def.width_mm}mm — 이 거리에서 알아보려면 줌 ${zoom}배면 됩니다. 줌을 더 올리면 흔들릴 때 화면 밖으로 나갑니다`
            : ""),
        true,
      );
    }
    this.send(inp, [
      { op: "hover", s: 1, label: "멈춤 — 결함으로 보이는 것 확인" },
      ...(via ? [{ op: "fly" as const, to: via, speed: 1, label: "부재를 피해 돌아서", face: false }] : []),
      { op: "fly", to: spot, speed: 1, label: "결함 정면으로(이격 거리 유지)", face: false },
      { op: "yaw", deg: Math.round(heading), label: "기수를 면과 직각으로" },
      { op: "camera", pitch, zoom: ZOOMS[zIdx], thermal: false },
      // GPS 음영(자세모드)에서는 밀림이 잦아들 때까지 조금 더 버틴다
      { op: "hover", s: vertical ? 2.5 : 1.5, label: "조준선을 결함에 맞춤" },
      this.wait(),
    ]);
  }

  private enough(st: InspectStats | null) {
    return this.o.count > 0 && (st?.found_n ?? 0) >= Math.min(this.o.count, st?.total ?? this.o.count);
  }

  private resume(inp: InspectPilotInput) {
    // 다시 확인하던 결함을 찾았으면 먼저 성공으로 적는다(마지막 결함이어도 디브리핑에 남게)
    if (this.recheck && inp.stats?.defects[this.recheck.d]?.found) {
      this.closeRecheck(inp, true);
      this.io.caption("✅ 다시 확인 성공 — 보류했던 결함을 찾아 보고했습니다");
    }
    if (this.enough(inp.stats))
      return this.startReturn(
        inp,
        `목표로 한 결함 ${this.o.count}곳을 모두 찾아 보고했습니다 — 실제 점검이라면 남은 부재도 끝까지 훑습니다. 빠져나와 귀환`,
      );
    if (this.recheck) return this.continueRecheck(inp);
    if (this.legIdx < this.legs.length) return this.startLeg(inp, this.legIdx, "here");
    return this.nextRecheck(inp);
  }

  /** 끝맺음: 부재별 결과·다시 확인·재점검 필요·배터리(디브리핑) */
  private debrief(st: InspectStats | null) {
    if (!st || this.o.count <= 0) return;
    const by = new Map<string, [number, number]>();
    for (const d of st.defects) {
      const v = by.get(d.member) ?? [0, 0];
      v[1] += 1;
      if (d.found) v[0] += 1;
      by.set(d.member, v);
    }
    const left = [...this.held].filter(([d, h]) => !h.ok && !st.defects[d]?.found);
    const parts = [
      `📋 부재별 결과(찾음/있던 곳): ${[...by].map(([m, [f, t]]) => `${m} ${f}/${t}`).join(" · ")}`,
      this.recheckN ? `다시 확인 ${this.recheckN}번(성공 ${this.recheckOk}번)` : "",
      left.length
        ? `재점검 필요 ${left.length}곳(${left.map(([d, h]) => `${st.defects[d]?.member ?? "?"}: ${h.why}`).join(", ")})`
        : "",
      `오보 ${st.false_reports}번`,
      `배터리 교체 ${this.swaps}번`,
    ].filter(Boolean);
    this.io.caption(parts.join(" | "), true);
  }

  /** 측정용 한 줄(콘솔): 찾음·시간·배터리 교체·오보·보류 까닭·추락 */
  private summary(st: InspectStats | null, crashed: boolean) {
    this.log(
      "summary",
      JSON.stringify({
        site: this.map.id,
        found: st?.found_n ?? 0,
        total: st?.total ?? 0,
        elapsed: Math.round(st?.elapsed ?? 0),
        swaps: this.swaps,
        falseReports: st?.false_reports ?? 0,
        holds: [...this.held].map(([d, h]) => `${st?.defects[d]?.id ?? d}:${h.why}${h.ok ? "→다시 확인 성공" : ""}`),
        rechecks: this.recheckN,
        recheckOk: this.recheckOk,
        crashed,
      }),
    );
  }

  tick(inp: InspectPilotInput) {
    const s = this.st;
    const st = inp.stats;
    if (st) this.meter.feed(inp.now, st.battery_pct, !inp.onGround);
    if (inp.crashed && s.k !== "done") {
      this.st = { k: "done" };
      this.summary(st, true);
      this.io.finish("기체가 부딪혀 데모를 멈춥니다");
      return;
    }
    // GPS 음영: 들어가고 나올 때 무엇이 바뀌는지 알린다(실제로 겪는 일 — 피하는 법을 보여 준다)
    if (inp.gps !== undefined && !inp.onGround && s.k !== "takeoff") {
      if (this.gpsWas === true && !inp.gps)
        this.io.caption(
          "GPS 음영 — 바닥판에 위성이 가려 자세모드로 바뀝니다. 바람에 밀리니 천천히 움직이며 버팁니다",
          true,
        );
      else if (this.gpsWas === false && inp.gps) this.io.caption("GPS를 다시 잡았습니다 — 위치를 붙잡아 둡니다");
    }
    if (inp.gps !== undefined) this.gpsWas = inp.gps;
    // 구조물 주변 바람: 새 구역에 들어서면 무엇을 조심하는지 알린다(같은 구역은 30초에 한 번)
    const zone = st?.wind_zone ?? 0;
    if (zone > 0 && !inp.onGround && (zone !== this.zoneSaid || inp.now - this.zoneAt > 30)) {
      this.zoneSaid = zone;
      this.zoneAt = inp.now;
      this.io.caption(ZONE_CAPTION[zone] ?? "", false);
    } else if (zone === 0) this.zoneSaid = 0;
    // 비상: 지금 자리에서 돌아가는 데 드는 배터리만 남았으면 하던 일을 멈추고 돌아간다(평소에는 줄 경계에서 판단)
    if ((s.k === "leg" || s.k === "aim") && st) {
      const reserve = this.map.reserve_pct ?? 25;
      if (st.battery_pct < reserve + Math.max(3, this.needHome(inp))) {
        if (this.recheck) this.closeRecheck(inp, false, WHY.time);
        // 남은 점검이 있으면 돌아가 배터리를 바꾸고 이어 간다(실제로도 긴 점검은 배터리 여러 개로 나눠 한다)
        const work = this.legIdx < this.legs.length || [...this.held].some(([, h]) => !h.ok && h.n <= RECHECK_MAX);
        if (this.swaps < 2 && !this.enough(st) && work) {
          this.swapAfter = true;
          return this.startReturn(
            inp,
            "배터리가 귀환 기준에 가까워 출발점으로 돌아가 배터리를 바꿉니다 — 바꾼 뒤 남은 줄부터 이어 갑니다",
          );
        }
        return this.startReturn(inp, "배터리가 귀환 기준에 가까워 점검을 멈추고 돌아갑니다");
      }
    }
    // 다시 확인: 구간을 훑기 시작한 때부터 결함마다 1분·모두 합쳐 3분까지
    const r = this.recheck;
    if (r) {
      if (r.sweepAt === undefined && inp.seg?.endsWith("다시 훑기")) r.sweepAt = inp.now;
      const h = this.held.get(r.d);
      const used = r.sweepAt !== undefined ? inp.now - r.sweepAt : 0;
      if (
        h &&
        (s.k === "leg" || (s.k === "aim" && s.reported === undefined)) &&
        (h.usedS + used > RECHECK_PER_S || this.recheckUsed + used > RECHECK_TOTAL_S)
      ) {
        this.closeRecheck(inp, false, WHY.time);
        h.n = RECHECK_MAX + 1;
        this.io.caption(
          "⚠ 다시 확인 시간을 다 썼습니다 — 이 결함은 보고서에 '재점검 필요'로 적고 다른 장비(근접 카메라 등)로 다시 봅니다",
          true,
        );
        return this.resume(inp);
      }
    }
    // GPS 음영(자세모드)에서 결함을 맞추거나 답하는 동안 바람에 밀려 구조물에 1.8m보다 다가가면 곧바로 물러난다
    if (
      inp.gps === false &&
      !inp.onGround &&
      (s.k === "aim" || s.k === "answer") &&
      inp.now - this.backAt > 2 &&
      inspectNearest(this.map, inp.pos[0], inp.pos[1], inp.pos[2]) < BACK_OFF_M
    ) {
      this.backAt = inp.now;
      const def = st?.defects[s.d];
      if (def) {
        const [nx, ny, nz] = def.normal;
        // 조준 자리보다 더 바깥으로(적어도 3.2m, 조준 자리 + 0.3m)
        const stand = s.k === "aim" ? s.stand : 3.0;
        const base: XYZ = s.k === "aim" ? s.spot : [def.pos[0] + nx * 3, def.pos[1] + ny * 3, def.pos[2] + nz * 3];
        const out = Math.max(3.2, stand + 0.3) - stand;
        const away: XYZ = [base[0] + nx * out, base[1] + ny * out, base[2] + nz * out];
        this.io.caption("바람에 밀려 구조물에 가까워졌습니다 — 물러나 거리를 다시 둡니다", true);
        this.send(inp, [{ op: "fly", to: away, speed: 1.2, label: "구조물에서 물러남", face: false }, this.wait()]);
      }
    }
    switch (s.k) {
      case "takeoff":
        if (!this.sent) {
          const alt = this.plan[0][2];
          this.brief();
          this.io.caption(`이륙 — 점검 계획의 첫 줄 높이(${Math.round(alt)}m)까지`, true);
          this.send(inp, [{ op: "takeoff", alt, label: `수직 상승(고도 ${Math.round(alt)}m)` }, this.wait()]);
        } else if (this.legDone(inp)) {
          // 배터리를 바꾸고 다시 떴으면 점검 계획의 길로(출발점에서 곧장 가면 구조물에 걸린다)
          const full = this.resumeFull;
          this.resumeFull = false;
          if (this.legIdx < this.legs.length)
            this.nextLeg(inp, this.legIdx, full && this.legIdx > 0 ? "route" : "next");
          else if (this.o.count > 0) this.nextRecheck(inp);
          else this.startReturn(inp, "출발점으로 귀환");
        }
        return;
      case "hold":
        if (this.legDone(inp)) this.startReturn(inp, "이격 거리를 지키며 정지했습니다 — 물러나 귀환");
        return;
      case "leg": {
        const k = this.newlySeen(inp);
        if (k !== null) return this.aim(inp, k, 0);
        if (this.legDone(inp)) {
          if (this.recheck) {
            // 다시 훑었는데 보이지 않았다
            return this.hold(inp, this.recheck.d, WHY.unseen);
          }
          this.nextLeg(inp, s.i + 1);
        }
        return;
      }
      case "aim": {
        if (!st) return;
        if (st.defects[s.d]?.found) {
          this.st = { k: "answer", d: s.d, next: inp.now + 1.2 };
          this.io.caption("결함 보고 — 짐벌 화면을 확인하며 보고 카드에 차례로 답합니다", true);
          return;
        }
        if (!this.legDone(inp)) return;
        s.ready ??= inp.now;
        const def = st.defects[s.d];
        if (!def) return this.resume(inp);
        // 조준점이 결함에 맞았을 때만 보고한다(밀려서 빗나간 채 보고하면 오보).
        // 점검 결과(조준점)는 0.3초마다 오므로, 거의 멈춘 채 두 번 잇달아 결함 위에 있을 때만.
        // 허용폭은 지금 거리·줌의 화면 반 높이의 0.8배(0.45m 넘지 않게): 맞으면 결함이 화면 안에 있다
        const shadow = inp.gps === false;
        const calm = shadow ? CALM_SHADOW : CALM_GPS;
        const dist = Math.hypot(...inp.pos.map((v, i) => v - def.pos[i]));
        const zoom = ZOOMS[s.zi];
        const tol = Math.min(0.45, (0.8 * dist * TAN_HALF_V) / zoom);
        const err = st.aim ? Math.hypot(...st.aim.map((v, i) => v - def.pos[i])) : Infinity;
        const v = inp.speed ?? 0;
        const onTarget = err <= tol && v < calm;
        const visible = (st.visible ?? []).includes(s.d);
        if (v >= calm) s.drift += 1;
        else if (err > tol) s.miss += 1;
        else if (!visible) s.far += 1;
        if (!onTarget) s.onAt = undefined;
        else if (s.onAt === undefined) s.onAt = st;
        const steady = onTarget && s.onAt !== undefined && s.onAt !== st;
        if (s.reported === undefined && steady && visible) {
          s.reported = inp.now;
          this.io.caption("📍 멈춘 채 조준선이 결함 위에 머뭅니다 — 결함 보고(F)");
          this.log(
            "report",
            def.id,
            `조준 ${err.toFixed(2)}/${tol.toFixed(2)}m`,
            `초속 ${v.toFixed(2)}m`,
            shadow ? "음영" : "GPS",
          );
          this.io.report();
          return;
        }
        // 밀리거나 빗나간 채로는 보고하지 않는다: 왜 기다리는지 한 번 알린다(GPS 음영에서는 말로도)
        if (s.reported === undefined && !s.waitSaid && inp.now - s.ready > 1.2) {
          s.waitSaid = true;
          if (v >= calm)
            this.io.caption(
              shadow
                ? `GPS가 없어 기체가 바람에 밀립니다(초속 ${v.toFixed(1)}m) — 지금 보고하면 오보, 초속 ${calm}m 아래로 멈출 때까지 버티며 기다립니다`
                : `기체가 아직 움직입니다(초속 ${v.toFixed(1)}m) — 멈출 때까지 기다렸다 보고합니다`,
              shadow,
            );
          else if (err > tol) this.io.caption("조준선이 결함에서 벗어나 있습니다 — 결함 위에 머물 때까지 맞춥니다");
        }
        // 맞추지 못했거나(바깥 6초·음영 18초) 보고가 받아들여지지 않으면(2초) 다시 맞춘다.
        // 줌은 '멀어서 알아보지 못할 때'만 한 단계 올리고, 밀리거나 빗나갔을 때는 그대로 둔다. 그래도 안 되면 보류 목록에
        const late =
          s.reported !== undefined
            ? inp.now - s.reported > 2
            : inp.now - s.ready > (shadow ? WAIT_SHADOW_S : WAIT_GPS_S);
        if (late) {
          const why: Why =
            s.reported !== undefined
              ? WHY.refused
              : s.far > 0 && s.far >= s.drift && s.far >= s.miss
                ? WHY.far
                : s.drift >= s.miss
                  ? WHY.drift
                  : WHY.miss;
          const tooFar = dist > this.baseRange(def) * zoom;
          if (why === WHY.far && tooFar && s.zi < ZOOMS.length - 1) {
            this.io.caption(`멀어서 알아보기 어렵습니다 — 줌을 한 단계(${ZOOMS[s.zi + 1]}배) 올려 다시 맞춥니다`);
            return this.aim(inp, s.d, s.tries + 1, s.zi + 1);
          }
          const maxTries = shadow ? 3 : 2;
          if (s.tries < maxTries && (shadow || (st.noticeable ?? st.visible ?? []).includes(s.d))) {
            if (why === WHY.drift || why === WHY.miss)
              this.io.caption(
                `${why === WHY.drift ? "흔들려서" : "조준선이"} 빗나갔습니다 — 줌은 그대로 두고 다시 맞춥니다`,
              );
            return this.aim(inp, s.d, s.tries + 1, s.zi);
          }
          return this.hold(inp, s.d, why);
        }
        return;
      }
      case "answer": {
        if (!st || inp.now < s.next) return;
        const def = st.defects[s.d];
        const qs = st.questions?.[s.d] ?? [];
        const q = def?.answers.findIndex((a) => a == null) ?? -1;
        if (q < 0 || !qs[q]) return this.resume(inp);
        this.io.caption(`문항 ${q + 1}: ${qs[q].text} → ${qs[q].options[qs[q].answer]}`);
        this.io.answer(s.d, q, qs[q].answer);
        // GPS 음영에서는 밀리기 전에 빨리 답한다
        this.st = { k: "answer", d: s.d, next: inp.now + (inp.gps === false ? 0.5 : 1.6) };
        return;
      }
      case "return":
        if (this.legDone(inp) && inp.onGround && this.swapAfter) {
          this.swapAfter = false;
          this.swaps += 1;
          this.io.swapBattery();
          this.io.caption(
            `시동을 끄고 배터리를 새것으로 바꿉니다(${this.swaps}번째) — 찾은 결함 ${st?.found_n ?? 0}곳, 남은 일부터 이어 갑니다`,
            true,
          );
          this.st = { k: "swap", at: inp.now };
          return;
        }
        if (this.legDone(inp) && inp.onGround) {
          this.st = { k: "done" };
          this.debrief(st);
          this.summary(st, false);
          this.io.finish(`착륙했습니다 — 데모를 마칩니다(결함 ${st?.total ?? 0}곳 중 ${st?.found_n ?? 0}곳 찾음)`);
        }
        return;
      case "swap":
        // 배터리를 바꾸는 시간(몇 초) 뒤 다시 이륙
        if (inp.now - s.at > 4) {
          this.st = { k: "takeoff" };
          this.sent = false;
          this.resumeFull = true;
        }
        return;
      case "done":
        return;
    }
  }
}
