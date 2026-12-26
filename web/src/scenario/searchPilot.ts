// 수색 데모 조종사: 실종자 자리를 미리 알고 곧장 날아가는 대본이 아니라, '지금 짐벌 카메라에 실제로 보이는 것'으로 판단해 난다.
//  - 비행 전 브리핑(패턴·줄 수·예상 시간·배터리 계획) → 이륙 → 탐색(마지막으로 본 자리에서 확대 정방형·섹터, 그다음 평행 줄)
//  - 높이는 '땅 위' 기준: max(지면 + 12m, 나무 꼭대기 + 7m). 한 줄은 멈추지 않는 route 동작 하나로(점 8m 간격,
//    앞 15m의 가장 높은 곳에 미리 올라 있게), 4m/s. 줄 간격은 카메라가 알아볼 수 있는 폭으로(낮 20m, 비 15~17m).
//    숲 위에서는 줄 간격을 넓히지 않고(수관에 가림) 짐벌을 80°로 세워 수관 사이를 내려다본다.
//  - 탐색 중 카메라로 알아볼 수 있는(화면 안·식별 거리 안·나무 수관에 가리지 않은) 실종자가 생기면 멈추고 다가가,
//    도착한 뒤 사람 자리를 다시 보고 기수·짐벌·줌을 맞춰 발견 보고 → (투하 회차) 바람 위쪽에서 구조 물품 투하 → 탐색을 이어 간다.
//  - 확인하지 못한 사람은 버리지 않고 '보류'로 적어 둔다(이유와 함께, 다시 보기 2번까지). 가렸으면 바로 위(짐벌 90°)에서
//    다시 보고, 다른 줄(20m 넘게 떨어진 자리)에서 또 보이면 다시 다가간다. 줌은 알아볼 수 있는 가장 낮은 배율(최대 2배).
//  - 배터리는 에너지로 판단한다(빙고): 지금까지 쓴 속도로 출발점까지 돌아가는 데 드는 양을 셈해, 지도의 귀환 기준(25%)을
//    남길 수 없으면 돌아온다. 끝나면 디브리핑(찾음·오보·본 면적·배터리·보류 이유).
// 비행은 자동 비행(지금 자리에서 리셋 없이 동작 목록)을 짧은 구간(다리)으로 나눠 맡긴다(순찰 데모 조종사와 같은 방식).
import { kitDrift, type TopAt } from "./demos";
import { BingoMeter } from "./bingo";
import { patternPoints } from "../search/pattern";
import { targetAt, type SearchMap } from "../scene/searchfield";
import type { SearchStats } from "../sim/protocol";

type Op = Record<string, unknown>;
type XY = [number, number];
type XYZ = [number, number, number];

/** 다리 끝 대기 구간 이름(이 구간에 들어서면 그 다리를 마친 것) */
export const SEARCH_PILOT_WAIT = "다음 할 일을 정하는 중";
/** 땅 위 높이(m)와 나무 꼭대기 위 여유(m) — sim-core search.rs demo_seed 시험과 같은 식 */
const AGL = 12;
const CLEARANCE = 7;
/** 줄 위 점 간격(m), 미리 오를 앞 거리(m), 내릴 때 뒤를 돌아보는 거리(m: 점 사이 직선이 지형을 긋지 않게) */
const PT_STEP = 8;
const LOOK_AHEAD = 15;
const LOOK_BEHIND = PT_STEP;
/** 오르내리는 기울기 상한(높이/수평 거리): 4m/s에서 오르내림 약 2m/s */
const MAX_SLOPE = 0.6;
/** 탐색 줄·이동·귀환 속도(m/s) */
const LANE_SPEED = 4;
const MOVE_SPEED = 5;
const HOME_SPEED = 6;
/** 트인 곳 낮 줄 간격(m): 12m 높이·짐벌 70°에서 카메라 폭(약 25m)의 80% */
const OPEN_SPACING = 20;
/** 보류한 사람을 다시 보는 최대 횟수, 다른 자리로 보는 최소 거리(m) */
const MAX_RETRIES = 2;
const RESEEN_M = 20;
/** 비행 전 계획에 쓰는 기체 평균 전력(W): 400mm급 수색 쿼드 어림(실제 비행에서는 잰 값으로 바꾼다) */
const PLAN_POWER_W = 200;

export interface SearchPilotInput {
  /** 기체 위치(ENU, z = 스키드 고도), 기수(도, 북 0 시계) */
  pos: XYZ;
  heading: number;
  onGround: boolean;
  seg: string | null;
  segs: unknown;
  crashed: boolean;
  stats: SearchStats | null;
  /** 지금 시각(s, 실시간) */
  now: number;
  /** 수색 시각(s): 걷는 실종자의 지금 자리 */
  time?: number;
  /** 소방헬기: 진입(내려야 함)·지나감(다시 떠도 됨) */
  heli?: "pending" | "clear" | null;
}

export interface SearchPilotIO {
  fly(ops: Op[]): void;
  caption(text: string, speak?: boolean): void;
  finish(text: string): void;
}

export interface SearchPilotOptions {
  /** 평행 탐색 줄 수(0 = 패턴 탐색, 큰 수 = 구역 전체) */
  legs: number;
  /** 발견 보고할 실종자 수(0 = 탐색만 보여 줌: 보여도 보고하지 않는다) */
  reports: number;
  thermal: boolean;
  /** 마지막으로 본 자리에서 탐색 패턴(legs가 0이면 확장 사각형) */
  pattern?: "square" | "sector";
  /** 발견한 실종자에게 구조 물품 투하 */
  drop?: boolean;
  /** 바람(ENU 속도 m/s): 투하할 때 바람 위쪽으로 비켜 선다 */
  wind?: XY;
  /** 지형이 있으면: 지면·나무 꼭대기 높이, 지면(물이면 수면) 높이 */
  top?: TopAt;
  ground?: (x: number, y: number) => number;
  /** 마지막으로 본 자리(신고 내용). 패턴 탐색의 시작점 */
  lastSeen?: XY;
  /** 신고 자리의 불확실 반경(m): 브리핑에서 말한다 */
  lastSeenR?: number;
  /** 수색 환경: 알아볼 수 있는 거리(줄 간격)와 브리핑 이유 */
  env?: { night: boolean; weather: "clear" | "fog" | "rain" };
  /** 줌 1배에서 알아볼 수 있는 거리(m, 환경·열화상 반영). 없으면 지도 값 */
  detectRange?: number;
}

/** 확인하지 못한 사람의 보류 이유 */
type HoldReason = "가림" | "빗나감" | "확인 안 됨";
const HOLD_TEXT: Record<HoldReason, string> = {
  가림: "나무·지형에 가려 확인하지 못함",
  빗나감: "조준점이 빗나감(오보)",
  "확인 안 됨": "보고했지만 '지금은 확인할 수 없음'(멀거나 잠깐 가림)",
};
interface Hold {
  reason: HoldReason;
  /** 다시 본 횟수(처음 시도 제외) */
  retries: number;
  /** 확인하지 못한 기체 자리(다른 줄에서 20m 넘게 떨어져 다시 보이면 다시 시도) */
  at: XY;
  /** 바로 위에서 본 적이 있는지 */
  overhead: boolean;
}

interface Leg {
  a: XY;
  b: XY;
  kind: "pattern" | "sweep";
}

type State =
  | { k: "takeoff" }
  | { k: "leg"; i: number }
  /** approach: 다가가는 중 → report: 도착해 다시 보고 조준·보고 */
  | {
      k: "aim";
      target: number;
      phase: "approach" | "report";
      overhead: boolean;
      at: number;
      falseAt: number;
      foundAt: number;
    }
  | { k: "drop"; target: number; at: number }
  | { k: "return" }
  /** 소방헬기 진입: 출발점으로 가서 내려앉아 기다린다(헬기가 지나가면 resumeAfterYield) */
  | { k: "yield" }
  | { k: "done" };

const DIRS = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
/** 출발점에서 본 방위·거리("이착륙장 북동쪽 85m") */
export function fromStart(start: XY, p: XY) {
  const [dx, dy] = [p[0] - start[0], p[1] - start[1]];
  const deg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  return `이착륙장 ${DIRS[Math.round(deg / 45) % 8]}쪽 ${Math.round(Math.hypot(dx, dy))}m`;
}

/** 신고자 진술의 불확실 반경(m): 진술 자리는 실제 자리에서 20~30m 어긋난다 */
export const WITNESS_R = 30;
/**
 * 신고자가 말한 '마지막으로 본 자리': 실제 자리에서 seed로 정한 방향·거리(20~30m)만큼 어긋난 곳(구역 안으로).
 * 데모는 이 자리와 불확실 원만 알고, 실제 자리는 모른다
 */
export function witnessSpot(p: XY, seed: number, area: XY[]): XY {
  // mulberry32: seed가 같으면 늘 같은 진술
  let a = (seed * 2654435761) >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const ang = rnd() * Math.PI * 2;
  const d = 20 + rnd() * (WITNESS_R - 20);
  const xs = area.map((q) => q[0]);
  const ys = area.map((q) => q[1]);
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi - 5, Math.max(lo + 5, v));
  return [
    clamp(p[0] + Math.sin(ang) * d, Math.min(...xs), Math.max(...xs)),
    clamp(p[1] + Math.cos(ang) * d, Math.min(...ys), Math.max(...ys)),
  ];
}

export class SearchPilot {
  private st: State = { k: "takeoff" };
  private sent = false;
  private sentAt = 0;
  private oldSegs: unknown = null;
  /** 확인하지 못한 사람(이유·다시 본 횟수) */
  private holds = new Map<number, Hold>();
  private dropped = new Set<number>();
  /** 헬기 피양 직전 자리(다시 뜨면 거기서 하던 줄을 잇는다) */
  private resumePos: XYZ | null = null;
  /** 탐색 다리(꺾는 점 사이 직선)들 */
  private legs: Leg[] = [];
  private legIdx = 0;
  private spacing: number;
  /** 줌 1배에서 알아볼 수 있는 거리(m) */
  private range1: number;
  private reserve: number;
  private bingo: BingoMeter;
  private briefed = false;
  private startT: number | null = null;

  constructor(
    private map: SearchMap,
    private io: SearchPilotIO,
    private o: SearchPilotOptions,
  ) {
    this.range1 = o.detectRange ?? map.detect_range_m;
    // 줄 간격: 알아볼 수 있는 거리가 짧으면(비·안개) 좁힌다. 숲은 넓히지 않는다(수관에 가려 줄 가장자리는 덜 보인다)
    this.spacing =
      this.range1 >= 25 ? OPEN_SPACING : Math.max(10, Math.min(OPEN_SPACING, Math.round(this.range1 * 0.9)));
    this.reserve = map.reserve_pct ?? 25;
    this.bingo = new BingoMeter(PLAN_POWER_W / ((map.battery_wh ?? 74) * 36));
    const xs = map.area.map((p) => p[0]);
    const ys = map.area.map((p) => p[1]);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const s = this.spacing;
    const lines: Leg[] = [];
    let k = 0;
    for (let x = box.x0 + s / 2; x < box.x1; x += s, k++)
      lines.push(
        k % 2 === 0
          ? { a: [x, box.y0 + 3], b: [x, box.y1 - 3], kind: "sweep" }
          : { a: [x, box.y1 - 3], b: [x, box.y0 + 3], kind: "sweep" },
      );
    const pattern = o.pattern ?? (o.legs > 0 ? null : "square");
    if (pattern && o.lastSeen) {
      // 마지막으로 본 자리에서 패턴 → 그래도 못 찾으면 평행 탐색으로 구역 전체
      const pts = patternPoints(pattern, o.lastSeen, box, s);
      for (let i = 1; i < pts.length; i++) this.legs.push({ a: pts[i - 1], b: pts[i], kind: "pattern" });
      this.legs.push(...lines);
    } else this.legs = o.reports > 0 ? lines : lines.slice(0, Math.max(0, o.legs));
  }

  get state() {
    return this.st.k;
  }

  get flying() {
    return this.sent;
  }

  /** 보류 목록(측정·디브리핑용) */
  get holdList() {
    return [...this.holds.entries()].map(([k, h]) => ({ target: k, ...h }));
  }

  // ── 높이 ──

  private ground(x: number, y: number) {
    return this.o.ground ? this.o.ground(x, y) : 0;
  }

  /** 이 자리에서 날 높이: 땅 위 12m, 나무 꼭대기 위 7m 중 높은 쪽 */
  private altAt(x: number, y: number) {
    const top = this.o.top ? this.o.top(x, y) : 0;
    return Math.max(this.ground(x, y) + AGL, top + CLEARANCE);
  }

  /** 나무 위인가(수관이 지면보다 3m 넘게 높다) */
  private canopy(x: number, y: number) {
    return !!this.o.top && this.o.top(x, y) - this.ground(x, y) > 3;
  }

  /**
   * a → b 비행 높이 곡선: 점 8m 간격, 각 점 높이는 뒤 8m~앞 15m 안 가장 높은 곳(미리 오르고, 지나서 내린다).
   * 오르내림 기울기는 MAX_SLOPE로 눌러(앞서 오르고 천천히 내린다) 높이를 올리기만 한다. z0: 시작 높이(이보다 낮게 시작하지 않음)
   */
  private profile(a: XY, b: XY, z0 = -Infinity): XYZ[] {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / PT_STEP));
    const at = (s: number): XY => [
      a[0] + ((b[0] - a[0]) * s) / Math.max(L, 1e-9),
      a[1] + ((b[1] - a[1]) * s) / Math.max(L, 1e-9),
    ];
    const pts: XYZ[] = [];
    for (let i = 0; i <= n; i++) {
      const s = (L * i) / n;
      let z = -Infinity;
      for (let q = Math.max(0, s - LOOK_BEHIND); q <= Math.min(L, s + LOOK_AHEAD) + 1e-6; q += 2) {
        const [x, y] = at(Math.min(q, L));
        z = Math.max(z, this.altAt(x, y));
      }
      const [x, y] = at(s);
      pts.push([x, y, z]);
    }
    pts[0][2] = Math.max(pts[0][2], z0);
    const seg = L / n;
    for (let i = n - 1; i >= 0; i--) pts[i][2] = Math.max(pts[i][2], pts[i + 1][2] - MAX_SLOPE * seg);
    for (let i = 1; i <= n; i++) pts[i][2] = Math.max(pts[i][2], pts[i - 1][2] - MAX_SLOPE * seg);
    return pts;
  }

  /** 지금 자리에서 to까지 멈추지 않는 route 하나로(먼저 오를 만큼 오른다). 끝 높이도 돌려준다 */
  private move(from: XYZ, to: XY, label: string, speed: number): { ops: Op[]; z: number } {
    const pts = this.profile([from[0], from[1]], to, from[2]);
    const ops: Op[] = [];
    if (pts[0][2] > from[2] + 0.5) ops.push({ op: "alt", z: pts[0][2], label: "지형·나무 위로 상승" });
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) > 0.5) ops.push({ op: "route", pts: pts.slice(1), speed, label });
    return { ops, z: pts[pts.length - 1][2] };
  }

  private send(inp: SearchPilotInput, ops: Op[]) {
    const [x, y, z] = inp.pos;
    this.io.fly([{ op: "start", xy: [x, y], z: inp.onGround ? 0 : z, heading: inp.heading }, ...ops]);
    this.sent = true;
    this.sentAt = inp.now;
    this.oldSegs = inp.segs;
  }

  private legDone(inp: SearchPilotInput) {
    return this.sent && inp.segs !== this.oldSegs && inp.now - this.sentAt > 0.5 && inp.seg === SEARCH_PILOT_WAIT;
  }

  private wait(): Op {
    return { op: "hover", s: 900, label: SEARCH_PILOT_WAIT };
  }

  private cam(pitch = 70, zoom = 1): Op {
    return { op: "camera", pitch, zoom, thermal: this.o.thermal };
  }

  // ── 배터리(빙고) ──

  /** 지금 자리에서 출발점까지 돌아가 내리는 데 드는 배터리(%) */
  private needHome(p: XYZ) {
    const [sx, sy] = this.map.start;
    return this.bingo.needPct({
      distM: Math.hypot(p[0] - sx, p[1] - sy),
      heightM: p[2] - this.ground(sx, sy),
      cruiseMps: HOME_SPEED,
    });
  }

  private legLen(l: Leg) {
    return Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]);
  }

  /** 비행 전 계획: 다리 길이·꺾기·보고로 예상 시간(초) */
  private planSeconds() {
    let len = 0;
    let here: XY = this.map.start;
    for (const l of this.legs) {
      len += Math.hypot(l.a[0] - here[0], l.a[1] - here[1]) / (MOVE_SPEED / LANE_SPEED) + this.legLen(l);
      here = l.b;
    }
    const home = Math.hypot(here[0] - this.map.start[0], here[1] - this.map.start[1]);
    return len / LANE_SPEED + this.legs.length * 6 + Math.max(0, this.o.reports) * 30 + home / HOME_SPEED + 40;
  }

  /** 비행 전 브리핑(말로): 패턴·줄 수·높이·예상 시간·배터리 계획 */
  private briefing() {
    const sweeps = this.legs.filter((l) => l.kind === "sweep").length;
    const pats = this.legs.length - sweeps;
    const env = this.o.env;
    const forest = this.legs.some((l) => this.canopy((l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2));
    const sensor = this.o.thermal
      ? env?.night
        ? "밤이라 열화상 카메라로 체온을 찾습니다. "
        : "열화상 카메라로 봅니다. "
      : env?.weather === "rain"
        ? "비가 오면 열화상보다 가시광 카메라가 멀리 봅니다. "
        : "";
    const why =
      this.spacing < OPEN_SPACING
        ? `알아볼 수 있는 거리가 ${Math.round(this.range1)}m로 줄어 줄 간격을 ${this.spacing}m로 좁힙니다`
        : forest
          ? `숲은 수관에 가려 줄 간격을 ${this.spacing}m로 두고 짐벌을 80°로 세웁니다`
          : `카메라 폭이 약 25m라 줄 간격 ${this.spacing}m로 겹치게 훑습니다`;
    const pattern =
      pats > 0 && this.o.lastSeen
        ? `신고자가 마지막으로 본 자리(반경 약 ${Math.round(this.o.lastSeenR ?? 30)}m) 둘레를 ${this.o.pattern === "sector" ? "섹터로" : "확대 정방형으로"} 먼저 돌고, 못 찾으면 `
        : "";
    const sec = this.planSeconds();
    const pct = Math.round(sec * this.bingo.ratePerS());
    const tight = pct > 100 - this.reserve - 5;
    return (
      `계획 — ${sensor}${pattern}평행 ${sweeps}줄. ${why}. 높이는 땅 위 ${AGL}m·나무 위 ${CLEARANCE}m. ` +
      `${this.o.reports > 0 ? "다 돌면 " : ""}약 ${Math.max(1, Math.round(sec / 60))}분, 배터리 약 ${pct}% 예상 — ` +
      (tight
        ? `다 돌면 귀환 기준 ${this.reserve}% 아래로 내려갈 수 있어, 줄마다 돌아갈 배터리를 따져 보고 모자라면 먼저 돌아옵니다.`
        : `귀환 기준 ${this.reserve}%를 남기고 돌아옵니다.`)
    );
  }

  // ── 탐색 줄 ──

  /** fromHere: 보고하느라 다리 중간에서 벗어났으면 줄 위 가장 가까운 점으로 돌아가 남은 줄만 난다 */
  private startLeg(inp: SearchPilotInput, i: number, fromHere = false) {
    const leg = this.legs[i];
    const [a0, b] = [leg.a, leg.b];
    let a = a0;
    // 헬기 피양 뒤면 비키기 직전 자리를 줄 위로 옮겨 잇는다(출발점을 투영하면 줄을 통째로 건너뛸 수 있다)
    const ref = fromHere && this.resumePos ? this.resumePos : inp.pos;
    this.resumePos = null;
    if (fromHere) {
      const [dx, dy] = [b[0] - a0[0], b[1] - a0[1]];
      const u = Math.max(
        0,
        Math.min(1, ((ref[0] - a0[0]) * dx + (ref[1] - a0[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy)),
      );
      a = [a0[0] + dx * u, a0[1] + dy * u];
    }
    // 배터리: 이 줄을 다 보고 그 끝에서 돌아가도 귀환 기준을 남기나
    const pct = inp.stats?.battery_pct;
    const laneS =
      (Math.hypot(a[0] - inp.pos[0], a[1] - inp.pos[1]) / MOVE_SPEED +
        Math.hypot(b[0] - a[0], b[1] - a[1]) / LANE_SPEED +
        8) |
      0;
    const homeAfter = this.needHome([b[0], b[1], this.altAt(b[0], b[1])]);
    if (pct != null && !this.bingo.canAfford(pct, this.reserve, homeAfter, laneS))
      return this.startReturn(
        inp,
        `배터리 ${Math.round(pct)}% — 다음 줄(약 ${laneS}초)을 보면 귀환 기준 ${this.reserve}% 아래로 내려갑니다. 지금 돌아갑니다`,
      );
    this.st = { k: "leg", i };
    this.legIdx = i;
    const sweeps = this.legs.filter((l) => l.kind === "sweep");
    const name =
      leg.kind === "sweep"
        ? `평행 ${sweeps.indexOf(leg) + 1}/${sweeps.length}`
        : `${this.o.pattern === "sector" ? "섹터" : "확대 정방형"} ${i + 1}/${this.legs.length - sweeps.length}`;
    // 숲 위를 지나는 줄이면 짐벌 80°(비스듬히 보면 수관에 가린다)
    const samples = Array.from({ length: 9 }, (_, q): XY => [
      a[0] + ((b[0] - a[0]) * q) / 8,
      a[1] + ((b[1] - a[1]) * q) / 8,
    ]);
    const forest = samples.filter(([x, y]) => this.canopy(x, y)).length >= 3;
    const pitch = forest ? 80 : 70;
    const need = pct != null ? Math.max(1, Math.round(this.needHome(inp.pos))) : null;
    this.io.caption(
      `${name} — ${forest ? "숲 위라 짐벌 80°로 수관 사이를 내려다봅니다" : `짐벌 ${pitch}°로 아래를 훑습니다`}, ${LANE_SPEED}m/s` +
        (pct != null ? ` · 배터리 ${Math.round(pct)}%, 돌아가는 데 약 ${need}%` : ""),
    );
    const here = inp.pos;
    const toStart =
      Math.hypot(a[0] - here[0], a[1] - here[1]) > 3
        ? this.move(here, a, `${name} 시작점으로`, MOVE_SPEED)
        : { ops: [], z: here[2] };
    const lane = this.profile(a, b, toStart.z);
    const ops: Op[] = [this.cam(pitch), ...toStart.ops];
    if (lane[0][2] > toStart.z + 0.5) ops.push({ op: "alt", z: lane[0][2], label: "줄 높이로" });
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 3) {
      // 줄 방향으로 기수를 먼저 돌리고(짧은 쪽), 줄은 멈추지 않고 한 번에
      ops.push({
        op: "yaw",
        deg: Math.round((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI),
        label: "줄 방향으로 기수",
      });
      ops.push({ op: "route", pts: lane.slice(1), speed: LANE_SPEED, label: name });
    }
    this.send(inp, [...ops, this.wait()]);
  }

  /** 소방헬기가 비행 공역에 들어옴(SOP 325: 즉시 착륙해 비켜 준다): 하던 일을 멈추고 출발점(안전한 이착륙장)에 내린다 */
  yieldNow(inp: SearchPilotInput) {
    if (this.st.k === "done" || this.st.k === "yield" || this.st.k === "return") return;
    this.st = { k: "yield" };
    this.resumePos = [...inp.pos];
    const [x, y] = this.map.start;
    this.io.caption("소방헬기 진입 — 수색을 멈추고 이착륙장에 바로 내려 비켜 줍니다", true);
    this.send(inp, [
      this.cam(45, 1),
      ...this.move(inp.pos, [x, y], "헬기 피양: 이착륙장으로", 7).ops,
      { op: "land", label: "착륙(피양)" },
      this.wait(),
    ]);
  }

  /** 헬기가 지나감: 다시 이륙해 하던 탐색 줄부터 잇는다 */
  resumeAfterYield() {
    if (this.st.k !== "yield") return;
    this.st = { k: "takeoff" };
    this.sent = false;
    this.io.caption("헬기가 지나갔습니다 — 다시 이륙해 수색을 이어 갑니다", true);
  }

  private startReturn(inp: SearchPilotInput, why: string) {
    this.st = { k: "return" };
    const [x, y] = this.map.start;
    this.io.caption(why, true);
    this.send(inp, [
      this.cam(45, 1),
      ...this.move(inp.pos, [x, y], "출발점 상공으로 귀환", HOME_SPEED).ops,
      { op: "land", label: "착륙" },
      this.wait(),
    ]);
  }

  // ── 발견·확인 ──

  /** 지금 보이는, 아직 보고하지 않은 실종자(보류한 사람은 다른 자리에서 다시 보일 때만) */
  private newlySeen(inp: SearchPilotInput): number | null {
    const st = inp.stats;
    if (!st || this.o.reports <= 0) return null;
    for (const k of st.visible ?? []) {
      if (st.targets[k]?.found_at != null) continue;
      const h = this.holds.get(k);
      if (!h) return k;
      if (h.retries < MAX_RETRIES && Math.hypot(inp.pos[0] - h.at[0], inp.pos[1] - h.at[1]) > RESEEN_M) return k;
    }
    return null;
  }

  /** 실종자 자리(걷는 사람은 수색 시각 + ahead초 뒤로 내다봄: 보이는 걸음 방향 그대로) */
  private targetAt(inp: SearchPilotInput, k: number, ahead = 0): XY {
    const t = inp.stats?.targets[k];
    if (!t) return [inp.pos[0], inp.pos[1]];
    const [x, y] = targetAt(t, (inp.time ?? 0) + ahead);
    return [x, y];
  }

  /** 알아볼 수 있는 가장 낮은 줌(최대 2배): 줌 1배 거리의 75% 안이면 1배 */
  private zoomFor(slant: number) {
    return slant <= this.range1 * 0.75 ? 1 : 2;
  }

  /**
   * 1단계: 멈추고 다가간다(숲이면 바로 옆 1.5m, 트인 곳은 10m 앞, overhead면 바로 위).
   * 도착하면 2단계(confirm)에서 사람 자리를 다시 보고 조준해 보고한다
   */
  private aim(inp: SearchPilotInput, target: number, overhead: boolean) {
    const walking = !!inp.stats?.targets[target]?.walk_to;
    const t = this.targetAt(inp, target);
    const [x, y] = inp.pos;
    const d = overhead ? 0 : this.o.top ? 1.5 : 10;
    const dh = Math.hypot(t[0] - x, t[1] - y);
    const ux = dh > 0.5 ? (x - t[0]) / dh : 0;
    const uy = dh > 0.5 ? (y - t[1]) / dh : -1;
    const spot: XY = dh > d + 1 ? [t[0] + ux * d, t[1] + uy * d] : [x, y];
    const mv = dh > d + 1 ? this.move(inp.pos, spot, "실종자 쪽으로 다가감", 3) : { ops: [], z: inp.pos[2] };
    const h = this.holds.get(target);
    this.st = {
      k: "aim",
      target,
      phase: "approach",
      overhead,
      at: inp.now,
      falseAt: inp.stats?.false_reports ?? 0,
      foundAt: inp.stats?.found ?? 0,
    };
    this.io.caption(
      h
        ? overhead
          ? "확인하지 못한 사람 — 이번에는 바로 위에서 짐벌 90°로 수관 사이를 내려다봅니다"
          : `보류했던 사람이 다른 자리에서 다시 보입니다 — 다른 방향에서 다가가 다시 확인합니다(${h.retries + 1}/${MAX_RETRIES}번째)`
        : walking
          ? "사람으로 보이는 것이 있습니다 — 걷고 있어 멈추고 다가간 뒤 자리를 다시 봅니다"
          : "사람으로 보이는 것이 있습니다 — 멈추고 다가갑니다",
      !h,
    );
    this.send(inp, [{ op: "hover", s: 1, label: "멈춤 — 사람으로 보이는 것 확인" }, ...mv.ops, this.wait()]);
  }

  /** 2단계: 도착한 자리에서 사람을 다시 보고(걷는 사람은 3초 앞을 내다봄) 기수·짐벌·줌을 맞춘 뒤 보고 */
  private confirm(inp: SearchPilotInput) {
    const s = this.st;
    if (s.k !== "aim") return;
    const t = this.targetAt(inp, s.target, 3);
    const [x, y, z] = inp.pos;
    const tz = this.o.ground ? this.o.ground(t[0], t[1]) + 0.3 : 0;
    const dist = Math.hypot(t[0] - x, t[1] - y);
    const deg = dist < 0.5 ? inp.heading : (Math.atan2(t[0] - x, t[1] - y) * 180) / Math.PI;
    const pitch = s.overhead ? 90 : Math.min(90, (Math.atan2(z + 0.2 - tz, Math.max(dist, 0.01)) * 180) / Math.PI);
    const zoom = this.zoomFor(Math.hypot(dist, z - tz));
    this.st = { ...s, phase: "report", at: inp.now };
    this.io.caption(
      `조준선을 사람에게 맞춥니다 — 짐벌 ${Math.round(pitch)}°·줌 ${zoom}배` +
        (zoom === 1
          ? "(가까워 1배로 충분: 화면이 넓어 놓치지 않습니다)"
          : "(조금 멀어 2배: 더 올리면 흔들릴 때 화면 밖으로 나갑니다)"),
    );
    this.send(inp, [
      ...(dist >= 0.5 ? [{ op: "yaw", deg: Math.round(deg), label: "기수를 실종자 쪽으로" }] : []),
      this.cam(Math.round(pitch * 10) / 10, zoom),
      { op: "hover", s: 2, label: "화면 가운데 조준선에 실종자를 맞춤" },
      { op: "report", label: "📍 발견 보고" },
      this.wait(),
    ]);
  }

  /** 확인하지 못함: 보류 목록에 이유와 함께 적고, 가렸으면 바로 위에서 한 번 더, 아니면 탐색을 잇는다 */
  private hold(inp: SearchPilotInput, target: number, reason: HoldReason, overheadTried: boolean) {
    const prev = this.holds.get(target);
    const h: Hold = {
      reason,
      retries: prev ? prev.retries + 1 : 0,
      at: [inp.pos[0], inp.pos[1]],
      overhead: overheadTried || !!prev?.overhead,
    };
    this.holds.set(target, h);
    const left = MAX_RETRIES - h.retries;
    // 오보가 아니면(가림·확인할 수 없음) 바로 위에서 한 번 더: 수관 사이로 가장 잘 보이는 자리
    if (reason !== "빗나감" && !h.overhead && left > 0) {
      h.retries += 1;
      this.holds.set(target, { ...h, overhead: true });
      return this.aim(inp, target, true);
    }
    this.io.caption(
      `보류 — ${HOLD_TEXT[reason]}. 오보를 내지 않게 보고하지 않고 적어 둡니다` +
        (left > 0
          ? `(다른 줄에서 다시 보이면 다시 확인, ${left}번 남음)`
          : "(다시 보기를 다 써서 디브리핑에 남깁니다)"),
      true,
    );
    return this.resume(inp);
  }

  private startDrop(inp: SearchPilotInput, target: number) {
    const t = this.targetAt(inp, target);
    const tz = this.o.ground ? this.o.ground(t[0], t[1]) : 0;
    const z = inp.pos[2];
    const [dx, dy] = kitDrift(z - tz, this.o.wind ?? [0, 0]);
    const spot: XY = [t[0] - dx + 1.5, t[1] - dy];
    const m = Math.round(Math.hypot(dx, dy) * 10) / 10;
    this.st = { k: "drop", target, at: inp.now };
    this.dropped.add(target);
    this.io.caption(
      m >= 1 ? `바람에 ${m}m 밀리므로 바람 위쪽에서 구조 물품을 떨어뜨립니다` : "실종자 옆 1.5m 위에서 구조 물품 투하",
      true,
    );
    this.send(inp, [
      { op: "fly", to: [spot[0], spot[1], z], speed: 1, label: "투하 지점으로(바람 위쪽)" },
      { op: "hover", s: 1, label: "멈춰서 투하 지점 확인" },
      { op: "drop", label: "📦 구조 물품 투하" },
      { op: "hover", s: 1, label: "투하 확인" },
      this.wait(),
    ]);
  }

  private enough(stats: SearchStats | null) {
    return this.o.reports > 0 && (stats?.found ?? 0) >= Math.min(this.o.reports, stats?.total ?? this.o.reports);
  }

  /** 보고·투하를 마친 뒤: 목표를 채웠으면 귀환, 아니면 하던 탐색 다리를 이어서 */
  private resume(inp: SearchPilotInput) {
    if (this.enough(inp.stats)) {
      const goal = this.o.reports;
      const total = inp.stats?.total ?? goal;
      return this.startReturn(
        inp,
        goal < total
          ? `이번 회차 목표(${goal}명)를 찾았습니다 — 출발점으로 귀환`
          : "찾을 실종자를 모두 찾았습니다 — 출발점으로 귀환",
      );
    }
    if (this.legIdx < this.legs.length) return this.startLeg(inp, this.legIdx, true);
    return this.startReturn(inp, "탐색 구역을 모두 돌았습니다 — 출발점으로 귀환");
  }

  /** 끝 디브리핑(SOP 113 순서: 결과 → 왜 → 다음에는) */
  private debrief(inp: SearchPilotInput) {
    const st = inp.stats;
    const found = st?.found ?? 0;
    const total = st?.total ?? 0;
    const parts = [
      `착륙했습니다 — 데모를 마칩니다. 디브리핑: 찾음 ${found}/${total}명${this.o.reports > 0 && this.o.reports < total ? `(목표 ${this.o.reports}명)` : ""}`,
      `오보 ${st?.false_reports ?? 0}번`,
      `본 면적 ${Math.round((st?.coverage ?? 0) * 100)}%`,
    ];
    if (st?.battery_pct != null) parts.push(`배터리 ${Math.round(st.battery_pct)}% 남김(귀환 기준 ${this.reserve}%)`);
    if (this.startT != null) parts.push(`비행 약 ${Math.max(1, Math.round((inp.now - this.startT) / 60))}분`);
    let text = parts.join(", ") + ".";
    const open = this.holdList.filter((h) => st?.targets[h.target]?.found_at == null);
    const late = this.holdList.length - open.length;
    if (open.length)
      text += ` 보류 ${open.length}명: ${open.map((h) => `${HOLD_TEXT[h.reason]}(다시 본 횟수 ${h.retries})`).join(", ")}.`;
    if (late) text += ` 보류했다가 다시 봐서 찾은 사람 ${late}명.`;
    if ((st?.missed_seen ?? 0) > 0)
      text += ` 화면에 잠깐 잡혔지만 보고하지 못한 사람 ${st?.missed_seen}명 — 다음에는 더 천천히 비행하거나 줄 간격을 좁힙니다.`;
    else if (open.some((h) => h.reason === "가림")) text += " 다음에는 가린 곳을 다른 방향에서 비스듬히 다시 봅니다.";
    return text;
  }

  tick(inp: SearchPilotInput) {
    const s = this.st;
    const stats = inp.stats;
    if (inp.crashed && s.k !== "done") {
      this.st = { k: "done" };
      this.io.finish("기체가 부딪혀 데모를 멈춥니다");
      return;
    }
    if (stats?.battery_pct != null) this.bingo.feed(inp.now, stats.battery_pct, !inp.onGround);
    if (inp.heli === "pending" && s.k !== "yield") return this.yieldNow(inp);
    if (inp.heli === "clear" && s.k === "yield" && inp.onGround && this.legDone(inp)) return this.resumeAfterYield();
    // 배터리(빙고): 지금 자리에서 돌아가도 귀환 기준을 남길 수 있나(투하 중에도 본다). 귀환 기준 + 2%는 비상 귀환
    if ((s.k === "leg" || s.k === "aim" || s.k === "drop") && stats?.battery_pct != null) {
      const pct = stats.battery_pct;
      const need = this.needHome(inp.pos);
      if (pct <= this.reserve + 2 || !this.bingo.canAfford(pct, this.reserve, need, 10))
        return this.startReturn(
          inp,
          `배터리 ${Math.round(pct)}% — 출발점까지 돌아가는 데 약 ${Math.max(1, Math.round(need))}%가 듭니다. 귀환 기준 ${this.reserve}%를 지키려고 지금 돌아갑니다`,
        );
    }
    switch (s.k) {
      case "takeoff":
        if (!this.sent) {
          const [sx, sy] = this.map.start;
          const alt = Math.max(...this.profile([sx, sy], [sx, sy + 15]).map((p) => p[2]));
          if (!this.briefed) {
            this.briefed = true;
            this.startT = inp.now;
            this.io.caption(this.briefing(), true);
          } else this.io.caption(`이륙 — 땅 위 ${AGL}m·나무 위 ${CLEARANCE}m 높이(${Math.round(alt)}m)까지 올라갑니다`);
          this.send(inp, [
            { op: "takeoff", alt, label: `수직 상승(고도 ${Math.round(alt)}m)` },
            this.cam(),
            this.wait(),
          ]);
        } else if (this.legDone(inp)) {
          if (this.legIdx < this.legs.length)
            this.startLeg(inp, this.legIdx, this.legIdx > 0 || this.resumePos !== null);
          else this.startReturn(inp, "출발점으로 귀환");
        }
        return;
      case "leg": {
        const k = this.newlySeen(inp);
        if (k !== null) {
          const h = this.holds.get(k);
          return this.aim(inp, k, !!h && h.reason !== "빗나감" && !h.overhead);
        }
        if (this.legDone(inp)) {
          this.legIdx = s.i + 1;
          if (s.i + 1 < this.legs.length) this.startLeg(inp, s.i + 1);
          else this.startReturn(inp, "탐색 구역을 모두 돌았습니다 — 출발점으로 귀환");
        }
        return;
      }
      case "aim": {
        if (!stats) return;
        // 보고가 맞았다(조준점 근처 다른 사람이 찾아졌어도 발견)
        if (stats.targets[s.target]?.found_at != null || (s.phase === "report" && stats.found > s.foundAt)) {
          // 위치는 보고한 조준점(화면 가운데)으로 말한다
          const last = [...stats.reports].reverse().find((r) => r.target != null);
          const k = last?.target ?? s.target;
          const p: XY = last?.aim ?? this.targetAt(inp, k);
          this.io.caption(
            `📍 발견 ${stats.found}명째 — 위치: ${fromStart(this.map.start, p)}. 상태는 짐벌 화면을 보고 현장지휘소에 무전으로 보고합니다`,
          );
          if (this.o.drop && !this.dropped.has(k) && (stats.kits_left ?? 0) > 0) return this.startDrop(inp, k);
          return this.resume(inp);
        }
        if (!this.legDone(inp)) return;
        if (s.phase === "approach") return this.confirm(inp);
        if (inp.now - s.at <= 3) return;
        // 보고했는데 찾은 것으로 안 나오면 이유를 가려 보류
        const visible = (stats.visible ?? []).includes(s.target);
        const reason: HoldReason = stats.false_reports > s.falseAt ? "빗나감" : !visible ? "가림" : "확인 안 됨";
        return this.hold(inp, s.target, reason, s.overhead);
      }
      case "drop":
        if (this.legDone(inp) && inp.now - s.at > 1) this.resume(inp);
        return;
      case "return":
        if (this.legDone(inp) && inp.onGround) {
          this.st = { k: "done" };
          this.io.finish(this.debrief(inp));
        }
        return;
      case "yield":
      case "done":
        return;
    }
  }
}
