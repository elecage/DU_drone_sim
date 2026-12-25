// 정찰 데모 조종사: 정해진 대본이 아니라 '지금 짐벌 카메라에 실제로 보이는 것'으로 판단해 난다.
//  - 비행 전 브리핑(경로·예상 시간·배터리 계획) → 경찰서 옥상에서 이륙 → 순찰 경로점(교차로 상공)마다 간다.
//  - 이동 중에는 "길 따라 훑기"(경로 수색): 짐벌을 앞 20m 길 가운데에 두고, 화면 먼 끝까지 식별 거리 안인 가장 낮은 줌.
//  - 경로점 위에서는 높이를 경로점 높이 ±4m 안에서 유지하고(오르내림 줄이기) 네 갈래 길을 지금 기수에서 가까운 쪽부터 본다.
//  - 카메라가 알아볼 수 있는(화면 안·식별 거리 안·건물에 가리지 않은) 상황이 생기면 멈춰서 조준하고 3초 확인한 뒤 보고(F),
//    보고 카드의 문항에 답하고 112 무전 형식(무엇·몇·어디·언제·지원 요청)으로 알린 다음, 하던 다리의 남은 일만 이어 간다.
//  - 알아보지 못하면 영영 건너뛰지 않고 '보류 목록'(이유, 재시도 2번까지)에 적는다. 멈춰 있는 상황은 길 위 다른 자리로
//    한 번 옮겨 다시 본다. 줌은 늘 필요한 가장 낮은 줌(다시 볼 때도 올리지 않는다).
//  - 배터리는 고정 %가 아니라 에너지(빙고)로 판단한다: 지금까지 쓴 속도로 "남은 순찰 + 집까지 + 예비"가 되는지.
//    모자라면 교차로 관찰을 줄여 경로점부터 지나고, 그래도 모자라면 돌아간다. 착륙하면 짧게 디브리핑.
// 조종사는 화면에 보이는 것(보이는 상황·상태 줄·지도)만 쓴다. 움직이는 차는 보이는 진행 방향으로만 몇 초 앞을 겨눈다.
// 비행은 시뮬레이터의 자동 비행(지금 자리에서 리셋 없이 동작 목록)을 짧은 구간(다리)으로 나눠 맡긴다.
// 다리 끝에는 오래 정지비행하는 대기 구간을 붙여 두어, 다음 다리를 정하는 동안 데모가 끝나지 않게 한다.
// 순찰 선이 있는 지도(송도 서쪽·동쪽)는 경로점 사이 경유점을 멈추지 않고 이어 날고(이어진 곡선), 돌아올 때도 순찰 선을 따른다.
// 전략(ReconStrategy)은 측정으로 고른다: 좌우로 나눠 훑기(위빙)·중점 경로점 둘러보기·옥상 가장자리 보기·움직이는 차 따라가기·
// 건물 앞 옆걸음·역 출구 겨눠 보기. 옛 전략(OLD_STRATEGY)과 새 전략을 같은 빌드에서 견줄 수 있다(측정용 localStorage 값).
import { floorAt, pathPos, poiQuestions, type ReconMap } from "../scene/reconfield";
import { centroid, pointInPolygon, polygonDist, segDist, segPolygonDist, segmentHitsPrism } from "./realMap";
import { NEW_STRATEGY, type PilotStats, type ReconStrategy } from "./reconStrategy";
import { BingoMeter } from "./bingo";
import { planRoofPass } from "./roofPass";
export {
  NEW_STRATEGY,
  OLD_STRATEGY,
  RECON_STRATEGY_KEY,
  pilotView,
  strategyFrom,
  type PilotStats,
  type ReconStrategy,
} from "./reconStrategy";
import type { CityMap } from "./cityGen";

type Op = Record<string, unknown>;
type XYZ = [number, number, number];
type XY = [number, number];

/** 다리 끝 대기 구간 이름(이 구간에 들어서면 그 다리를 마친 것) */
export const RECON_PILOT_WAIT = "다음 할 일을 정하는 중";
const ZOOMS = [1, 2, 4];
/** 순항 속도(m/s): 관찰 순찰이라 6m/s까지만(훑기 띠 안에 한 점이 3초쯤 머문다) */
const CRUISE = 6;
/** 경로점 높이에서 이만큼(m) 안이면 높이를 바꾸지 않는다(통과 허용 ±6m) */
const HOLD_M = 4;
/** 다시 시도 횟수(처음 한 번 + 이만큼) */
const MAX_RETRY = 2;
/** 오르내림(m/s): 자동 비행 기본 */
const VERT = 1;
/** 줌 1배 화각(도): 가로·세로(search.rs HFOV_DEG·VFOV_DEG) */
const VFOV = 60;
const HFOV = 80;
const DIRS = [
  { deg: 0, name: "북쪽" },
  { deg: 90, name: "동쪽" },
  { deg: 180, name: "남쪽" },
  { deg: 270, name: "서쪽" },
];

/** 위빙: 진폭(도)·주기(초), 이만큼(m) 넘는 이동에서만 */
const WEAVE: [number, number] = [40, 10];
const WEAVE_MIN_M = 60;
/** 옆걸음 속도(m/s)·짐벌(도) */
const SIDE_SPEED = 4;
const SIDE_PITCH = 60;
/** 둘러보기: 경로점 높이 − 4m, 짐벌 45°, 줌 2, 60°씩 6방향 */
const RING_PITCH = 45;
/** 옥상 가장자리 보기: 순찰 높이보다 이만큼(m) 넘게 낮은 옥상, 3층(9m) 이상, 변을 따라 12m 간격(건물마다 10점까지) */
const ROOF_BELOW = 8;
const ROOF_MIN_H = 9;
const ROOF_STEP = 12;
const ROOF_MAX_PTS = 10;
/** 이동 훑기 화면(짐벌 55°·줌 2)이 지나가며 덮는 옥상 끝의 옆 거리(m): 이보다 가까운 점은 따로 겨누지 않는다 */
const ROOF_SWEPT = 9;
/** 옥상 끝 따로 보기는 배터리가 남은 순찰 + 집까지 + 예비 + 이만큼(%) 남을 때만. 측정(송도 40회): 10%면 찾음 +6이지만
 * 귀환 길에 상황을 여럿 보고한 비행이 착륙 24%(기준 28% 미달), 15%면 한 번도 하지 않아 효과 없음 → 새 전략에 넣지 않았다 */
const ROOF_MARGIN = 10;

/**
 * 옥상 옆 지나며 보기: 기수를 옥상 쪽으로 돌려 보는 길이 상한(m)·담을 옥상 끝 비율 — 그동안은 길을 못 본다.
 * 측정(송도 40회, 옆보기): 상한 없음 찾음 +22·잃음 13, 80m +18·7, 60m +18·4, 40m(80%) +18·6 → 60m
 */
const ROOF_PASS_MAX = 60;
const ROOF_PASS_COVER = 0.9;
/** 측정: 옥상 옆을 지나며 짐벌을 든 동안 하던 일 */
const ROOF_PASS_ACT = "옥상 지나며";

const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
/** 줌별 세로·가로 반화각(도) */
const vHalf = (zoom: number) => deg(Math.atan(Math.tan(rad(VFOV / 2)) / zoom));
const hHalf = (zoom: number) => deg(Math.atan(Math.tan(rad(HFOV / 2)) / zoom));
/** (dx, dy) 방위 이름 */
const bearingName = (dx: number, dy: number) => {
  const b = (deg(Math.atan2(dx, dy)) + 360) % 360;
  return ["북쪽", "북동쪽", "동쪽", "남동쪽", "남쪽", "남서쪽", "서쪽", "북서쪽"][Math.round(b / 45) % 8];
};
const mmss = (s: number) => `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초`;

/** 선분 a–b가 상자[x, y, 가로, 세로, 높이]를 지나는지(recon.rs segment_hits_box와 같은 슬랩 방식) */
function segmentHitsBox(a: XYZ, b: XYZ, bx: [number, number, number, number, number]) {
  const lo = [bx[0] - bx[2] / 2, bx[1] - bx[3] / 2, 0];
  const hi = [bx[0] + bx[2] / 2, bx[1] + bx[3] / 2, bx[4]];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-12) {
      if (a[i] < lo[i] || a[i] > hi[i]) return false;
      continue;
    }
    let u0 = (lo[i] - a[i]) / d;
    let u1 = (hi[i] - a[i]) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  return t1 > 0.02 && t0 < 0.98;
}

export interface ReconPilotInput {
  /** 기체 위치(ENU, z = 스키드 고도), 기수(도, 북 0 시계) */
  pos: XYZ;
  heading: number;
  onGround: boolean;
  /** 자동 비행 중 지금 구간 이름(없으면 null)과 구간 목록(새 다리가 들어왔는지 알아보는 데만 쓴다) */
  seg: string | null;
  segs: unknown;
  crashed: boolean;
  /** 화면에 보이는 정찰 상태만(pilotView) */
  stats: PilotStats | null;
  /** 열려 있는 보고 카드(상황 번호) */
  card: number | null;
  /** 임무 시간(s): 움직이는 대상 자리, 배터리 쓰는 속도 */
  missionT: number;
  /** 지금 시각(s, 실시간): 답하는 사이 간격 */
  now: number;
}

export interface ReconPilotIO {
  /** 지금 자리에서 자동 비행(첫 동작 start는 조종사가 붙인다) */
  fly(ops: Op[]): void;
  answer(poi: number, q: number, choice: number): void;
  /** 화면 안내(데모 안내 창)와 음성 */
  caption(text: string, speak?: boolean): void;
  /** 데모를 마침 */
  finish(text: string): void;
}

export interface ReconPilotOptions {
  /** 상황을 찾아 보고할지(경로만 나는 회차는 false) */
  observe: boolean;
  thermal: boolean;
  /** 야간(열화상이 아니면 식별 거리 반) */
  night: boolean;
  /** 순찰할 경로점 수(앞에서부터, 없으면 모두) */
  legs?: number;
  /** 전략(없으면 NEW_STRATEGY) */
  strategy?: ReconStrategy;
}

/** 다리 안의 일: 경로점으로 가기(순찰 선을 따라) → 관찰 높이 맞추기 → 한 갈래씩 보기 / 6방향 둘러보기 / 출구·정문 겨눠 보기 */
type Step =
  | { k: "go" }
  | { k: "settle"; ring: boolean }
  | { k: "look"; deg: number; name: string }
  | { k: "ring"; deg: number; n: number }
  | { k: "spot"; at: XY; name: string }
  | { k: "roof"; key: number };
/** 순찰 선의 점: face = 이 점까지 옆걸음(기수), roof = 이 점에서 옥상 가장자리 보기(건물 번호) */
interface PNode {
  at: XY;
  face?: number;
  roof?: number;
  /** 순찰 선이 앞을 지나라고 정한 건물(자막용) */
  side?: string;
}
/** 옥상 가장자리 보기 대상: 겨눌 점(옥상 높이) */
interface Roof {
  key: number;
  h: number;
  pts: XY[];
}

/** 보류 목록: 알아보지 못한 까닭, 시도 횟수, 자리를 옮겨 봤는지, 마지막 시도(임무 시간) */
interface Hold {
  reason: string;
  tries: number;
  moved: boolean;
  t: number;
}

type State =
  | { k: "takeoff" }
  | { k: "leg"; i: number }
  | { k: "aim"; poi: number; tries: number; at: number; fr: number; moving: boolean }
  | { k: "move"; poi: number; tries: number }
  | { k: "track"; poi: number; tries: number; n: number }
  | { k: "answer"; poi: number; next: number }
  | { k: "radio"; until: number }
  | { k: "return" }
  | { k: "landed"; until: number }
  | { k: "done" };

/** 조종사 쪽 측정 기록(착륙 뒤 App이 판정 값과 합쳐 콘솔에 한 줄로 남긴다) */
export interface ReconPilotLog {
  waypoints: string;
  minutes: number;
  battery: number;
  falseReports: number;
  holds: string[];
  landed: boolean;
  belowReserve: boolean;
  /** 상황마다 처음 화면에 든 때 하던 일(이동 훑기·위빙·둘러보기·옥상·옆걸음·겨눠 보기·네 갈래·귀환) */
  seenDuring: Record<number, string>;
  /** 조종사 판단 틱 간격(초): 중앙값·90% */
  tickMed: number;
  tickP90: number;
  strategy: ReconStrategy;
}

export class ReconPilot {
  private st: State = { k: "takeoff" };
  /** 다리를 보냈는지, 보낸 시각, 보낼 때 화면에 있던 구간 목록(앞 다리의 대기 구간을 새 다리의 끝으로 보지 않게) */
  private sent = false;
  private sentAt = 0;
  private oldSegs: unknown = null;
  /** 보류 목록(상황 번호 → 까닭·시도) */
  private hold = new Map<number, Hold>();
  private floor: number;
  private wps: XYZ[];
  /** 마지막으로 하던 다리(-1 = 귀환 중, null = 아직 없음) */
  private legIdx: number | null = null;
  /**
   * 지금 다리: 일 목록, 어디까지 했는지(구간 이름으로 따라간다), 관찰을 줄였는지,
   * 순찰 선(path[0] = 다리를 시작한 자리), 순찰 선 어느 구간까지 왔는지(prog), 마친 옥상 보기
   */
  private leg: {
    i: number;
    steps: Step[];
    at: number;
    light: boolean;
    path: PNode[];
    prog: number;
    roofDone: Set<number>;
  } | null = null;
  /** 귀환 순찰 선(정상 귀환: 마지막 경로점 뒤 경유점 → 출발점) */
  private ret: { path: PNode[]; prog: number; via: boolean; roofDone: Set<number> } | null = null;
  private labelStep = new Map<string, number>();
  /** 구간 이름 → 하던 일(측정: 처음 본 때 하던 일), 옥상 보기 구간 → 건물 번호 */
  private labelAct = new Map<string, string>();
  private labelRoof = new Map<string, number>();
  private bingo: BingoMeter;
  private sweepSaid = false;
  private lightSaid = false;
  private said = new Set<string>();
  private reports = 0;
  private sg: ReconStrategy;
  /** 순찰 선(출발 뒤 순서대로)과 다리마다의 점, 귀환 점 */
  private legNodes: PNode[][];
  private retNodes: PNode[];
  private roofs: Roof[] = [];
  /** 옥상 끝 따로 보기를 아직 하는지(배터리 여유가 줄면 끈다) */
  private roofOn = true;
  /** 측정: 상황마다 처음 화면에 든 때 하던 일, 틱 간격 */
  private seenDuring: Record<number, string> = {};
  private act = "이륙";
  private lastTick = -1;
  private tickGaps: number[] = [];

  constructor(
    private map: ReconMap,
    private io: ReconPilotIO,
    private o: ReconPilotOptions,
  ) {
    this.floor = floorAt(map.buildings, map.start[0], map.start[1], map.footprints);
    this.wps = map.waypoints.slice(0, o.legs ?? map.waypoints.length) as XYZ[];
    // 측정 전 기본 소모: 제자리 약 200W(400mm급 쿼드) → %/초
    this.bingo = new BingoMeter(200 / 36 / Math.max(1, map.battery_wh));
    this.sg = o.strategy ?? NEW_STRATEGY;
    // 순찰 선을 다리로 나눈다(경로점까지). 순찰 선이 없으면 경로점 하나씩
    this.legNodes = this.wps.map((w): PNode[] => [{ at: [w[0], w[1]] }]);
    this.retNodes = [];
    if (map.route?.length) {
      let cur: PNode[] = [];
      let leg = 0;
      for (const n of map.route) {
        const node: PNode = {
          at: n.at,
          ...(n.face !== undefined && this.sg.sidepass ? { face: n.face } : {}),
          ...(n.side ? { side: n.side } : {}),
        };
        if (leg >= this.wps.length) {
          this.retNodes.push(node);
          continue;
        }
        cur.push(node);
        if (n.wp !== undefined) {
          this.legNodes[leg] = cur;
          cur = [];
          leg++;
        }
      }
      this.retNodes.push(...cur);
    }
    if (this.sg.roofScan) this.roofs = this.findRoofs();
  }

  get state() {
    return this.st.k;
  }

  /** 한 번이라도 자동 비행을 보냈는지(그 뒤에 데모가 꺼지면 데모가 끝난 것) */
  get flying() {
    return this.sent;
  }

  /** 순찰 선이 있는 지도(송도처럼 경유점이 든 순찰 시나리오) */
  private get patrolLine() {
    return !!this.map.route?.length;
  }

  /** a → b 직선 위(양옆 15m) 가장 높은 옥상 + 10m: 건물 사이 대각선으로 날 때 부딪히지 않는 높이 */
  private safeAlt(a: XY, b: XY) {
    const [ax, ay] = a;
    const dx = b[0] - ax;
    const dy = b[1] - ay;
    const l2 = Math.max(1e-9, dx * dx + dy * dy);
    let top = 0;
    for (const [cx, cy, w, d, h] of this.map.buildings) {
      const u = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2));
      const qx = ax + dx * u;
      const qy = ay + dy * u;
      const ex = Math.max(0, Math.abs(qx - cx) - w / 2);
      const ey = Math.max(0, Math.abs(qy - cy) - d / 2);
      if (Math.hypot(ex, ey) < 15) top = Math.max(top, h);
    }
    // 다각형 건물(실제 지형 바탕 지도)
    for (const f of this.map.footprints ?? []) if (f.h > top && segPolygonDist(a, b, f.pts) < 15) top = f.h;
    return top > 0 ? Math.ceil(top + 10) : 0;
  }

  /** 카메라 a에서 대상 b까지 건물이 가리는지(대상이 서 있는 건물은 뺀다: recon.rs blocked와 같음) */
  private blocked(a: XYZ, b: XYZ) {
    return (
      this.map.buildings.some((bx) => {
        const under = Math.abs(b[0] - bx[0]) <= bx[2] / 2 && Math.abs(b[1] - bx[1]) <= bx[3] / 2;
        return !under && segmentHitsBox(a, b, bx);
      }) ||
      (this.map.footprints ?? []).some(
        (f) => !pointInPolygon([b[0], b[1]], f.pts) && segmentHitsPrism(a, b, f.pts, f.h),
      )
    );
  }

  /** 식별 거리(m): 줌만큼 늘고, 야간에 열화상이 아니면 반 */
  private range(zoom: number) {
    return this.map.detect_range_m * zoom * (this.o.night && !this.o.thermal ? 0.5 : 1);
  }

  /**
   * 이동 중 길 따라 훑기: 앞 20m 길 가운데를 화면 가운데에 두고, 화면 먼 끝(위쪽 가장자리)이 식별 거리 안에 드는
   * 가장 낮은 줌(넓은 화면). 어느 줌으로도 안 되면 줌 4×에서 먼 끝이 식별 거리에 맞게 짐벌을 더 숙인다.
   * near·far = 화면이 땅에서 덮는 앞쪽 거리(m)
   */
  private sweepCam(alt: number): { pitch: number; zoom: number; near: number; far: number; short: boolean } {
    const h = Math.max(1, alt - 1);
    const edge = (pitch: number, zoom: number) => {
      const a = pitch - vHalf(zoom);
      const b = Math.min(89.9, pitch + vHalf(zoom));
      return { far: a > 2 ? h / Math.tan(rad(a)) : Infinity, slant: a > 2 ? h / Math.sin(rad(a)) : Infinity, b };
    };
    const pitch = Math.round(deg(Math.atan2(h, 20)));
    for (const zoom of ZOOMS) {
      const e = edge(pitch, zoom);
      if (e.slant <= this.range(zoom)) return { pitch, zoom, near: h / Math.tan(rad(e.b)), far: e.far, short: false };
    }
    // 식별 거리가 모자람(밤에 낮 카메라 등): 줌 4×로 먼 끝을 식별 거리에 맞춘다
    const r = this.range(4) * 0.95;
    const a = r > h ? deg(Math.asin(h / r)) : 89;
    const p = Math.round(Math.min(90, a + vHalf(4)));
    const e = edge(p, 4);
    return { pitch: p, zoom: 4, near: h / Math.tan(rad(e.b)), far: e.far, short: r <= h };
  }

  private send(inp: ReconPilotInput, ops: Op[]) {
    const [x, y, z] = inp.pos;
    this.io.fly([{ op: "start", xy: [x, y], z: inp.onGround ? this.floor : z, heading: inp.heading }, ...ops]);
    this.sent = true;
    this.sentAt = inp.now;
    this.oldSegs = inp.segs;
  }

  /** 보낸 다리의 끝(대기 구간)에 왔는지. 새 다리를 보낸 직후 앞 다리의 대기 구간을 끝으로 보지 않게 잠깐 기다린다 */
  private legDone(inp: ReconPilotInput) {
    return this.sent && inp.segs !== this.oldSegs && inp.now - this.sentAt > 0.5 && inp.seg === RECON_PILOT_WAIT;
  }

  private wait(): Op {
    return { op: "hover", s: 900, label: RECON_PILOT_WAIT };
  }

  /** 순찰 선 길이(m): 지금 자리에서 점들을 차례로 */
  private pathLen(from: XY, nodes: PNode[]) {
    let d = 0;
    let p = from;
    for (const n of nodes) {
      d += Math.hypot(n.at[0] - p[0], n.at[1] - p[1]);
      p = n.at;
    }
    return d;
  }

  // ── 시간·배터리 셈 ──

  /** 집(출발점)까지 돌아가는 데 드는 배터리(%): 곧장(비상) 또는 순찰 선을 따라(via) */
  private needHome(p: XY, alt: number, via?: PNode[]) {
    const [sx, sy] = this.map.start;
    const h = via ? null : this.homePath(p, alt);
    return this.bingo.needPct({
      distM: via ? this.pathLen(p, [...via, { at: [sx, sy] }]) : h!.dist,
      heightM: Math.max(alt, this.floor + 15) - this.floor + (h?.climb ?? 0),
      cruiseMps: CRUISE,
      descentMps: VERT,
    });
  }

  /** 순찰 선 점들 사이 곧게 가도 높이를 바꾸지 않아도 되는지(고층 옆 15m 밖), 그 길이 — 한 번만 셈 */
  private graph: { pts: XY[]; d: number[][] } | null = null;
  /**
   * 집까지 가는 길: 곧장(고층을 넘으면 그만큼 오르내림) 또는 순찰 선 점들을 이어(이미 아는, 높이를 바꾸지 않는 길)
   * 중 짧은 쪽. 오르내림은 시간으로 바꿔 견준다(오르고 내려야 하니 2배)
   */
  private homePath(p: XY, alt: number): { nodes: PNode[]; dist: number; climb: number } {
    const start = this.map.start;
    const direct = {
      nodes: [] as PNode[],
      dist: Math.hypot(p[0] - start[0], p[1] - start[1]),
      climb: Math.max(0, this.safeAlt(p, start) - alt),
    };
    if (!this.patrolLine || direct.climb <= 0) return direct;
    const lim = Math.max(alt, Math.min(...this.wps.map((w) => w[2])));
    if (!this.graph) {
      const pts: XY[] = [start];
      for (const n of [...this.legNodes.flat(), ...this.retNodes])
        if (!pts.some((q) => Math.hypot(q[0] - n.at[0], q[1] - n.at[1]) < 1)) pts.push(n.at);
      const d = pts.map((a) =>
        pts.map((b) => (this.safeAlt(a, b) <= lim ? Math.hypot(b[0] - a[0], b[1] - a[1]) : Infinity)),
      );
      this.graph = { pts, d };
    }
    const { pts, d } = this.graph;
    // 다익스트라(집 = 0번 점)에서 거꾸로: 지금 자리 → 이을 수 있는 점 → … → 집
    const n = pts.length;
    const dist = new Array<number>(n).fill(Infinity);
    const prev = new Array<number>(n).fill(-1);
    const done = new Array<boolean>(n).fill(false);
    dist[0] = 0;
    for (let it = 0; it < n; it++) {
      let u = -1;
      for (let k = 0; k < n; k++) if (!done[k] && (u < 0 || dist[k] < dist[u])) u = k;
      if (u < 0 || dist[u] === Infinity) break;
      done[u] = true;
      for (let v = 0; v < n; v++)
        if (dist[u] + d[u][v] < dist[v]) {
          dist[v] = dist[u] + d[u][v];
          prev[v] = u;
        }
    }
    let best = -1;
    let bd = Infinity;
    for (let k = 0; k < n; k++) {
      if (dist[k] === Infinity || this.safeAlt(p, pts[k]) > lim) continue;
      const t = Math.hypot(pts[k][0] - p[0], pts[k][1] - p[1]) + dist[k];
      if (t < bd) {
        bd = t;
        best = k;
      }
    }
    const directCost = direct.dist + (2 * direct.climb * CRUISE) / VERT;
    if (best < 0 || bd >= directCost) return direct;
    const nodes: PNode[] = [];
    for (let k = best; k > 0; k = prev[k]) nodes.push({ at: pts[k] });
    return { nodes, dist: bd, climb: 0 };
  }

  /** 경로점 i에서 하는 보기의 시간(초) 어림 */
  private looksTime(i: number) {
    if (!this.o.observe) return 1;
    const st = this.lookPlan(i, 0);
    let t = 1;
    for (const s of st)
      t += s.k === "look" ? 5.5 : s.k === "ring" ? 60 / 45 + 1 : s.k === "spot" ? 6 : s.k === "roof" ? 10 : 0;
    return t;
  }

  /** 다리 i에 걸리는 시간(초) 어림: 가속·기수 + 순찰 선 길이 ÷ 순항(옆걸음은 느리게) + 높이 맞추기 + 보기 */
  private legTime(from: XYZ, i: number, looks: boolean) {
    const w = this.wps[i];
    const nodes = this.legNodes[i];
    let d = 0;
    let side = 0;
    let p: XY = [from[0], from[1]];
    for (const n of nodes) {
      const l = Math.hypot(n.at[0] - p[0], n.at[1] - p[1]);
      if (n.face !== undefined) side += l;
      else d += l;
      p = n.at;
    }
    const dz = Math.max(0, Math.abs(from[2] - w[2]) - HOLD_M);
    const roofs = (this.roofOn ? this.roofs : [])
      .filter((r) => {
        const v = this.roofVantage(r);
        return v.leg === i && !v.wp;
      })
      .reduce((t) => t + 22, 0);
    return 4 + d / CRUISE + side / SIDE_SPEED + (side ? 8 : 0) + dz / VERT + (looks ? this.looksTime(i) + roofs : 1);
  }

  /** 다리 i부터 끝까지 걸리는 시간(초) */
  private restTime(i: number, from: XYZ, looks: boolean) {
    let t = 0;
    let p = from;
    for (let j = i; j < this.wps.length; j++) {
      t += this.legTime(p, j, looks);
      p = this.wps[j];
    }
    return t;
  }

  // ── 경로점에서 볼 것 ──

  /** 길 네 갈래: 도착할 때 기수에서 가까운 쪽부터 시계 방향으로(짧게 돌기) */
  private lookSteps(arrive: number): Step[] {
    // 길이 비스듬한 실제 지형 지도는 지도에 적힌 길 방향으로(없으면 동서남북)
    const dirs = this.map.look_dirs?.length ? this.map.look_dirs : DIRS;
    const first = dirs.reduce(
      (bi, d, i) => (Math.abs(wrap(d.deg - arrive)) < Math.abs(wrap(dirs[bi].deg - arrive)) ? i : bi),
      0,
    );
    return dirs.map((_, k) => {
      const d = dirs[(first + k) % dirs.length];
      return { k: "look", deg: d.deg, name: d.name };
    });
  }

  /** 중점 경로점: 지도에서 아는 중점 지점(역 출구·광장·주차장·건물 정문)이 45m 안, 둘레 30m 안에 20m 넘는 건물이 없어 내려가 둘러볼 수 있는 곳 */
  private hotWaypoint(i: number) {
    const w = this.wps[i];
    const at: XY = [w[0], w[1]];
    const hot = (this.map.hotspots ?? []).some((h) => Math.hypot(h.at[0] - w[0], h.at[1] - w[1]) <= 45);
    const clear = !(this.map.footprints ?? []).some((f) => f.h > 20 && polygonDist(at, f.pts) < 30);
    return hot && clear;
  }

  /** 경로점 i에서 볼 것(전략대로): 네 갈래 / 중점 경로점 6방향 둘러보기 + 출구·정문 겨눠 보기 */
  private lookPlan(i: number, arrive: number): Step[] {
    const ring = this.sg.looks !== "4way" && this.patrolLine && this.hotWaypoint(i);
    const steps: Step[] = [];
    if (ring) for (let n = 1; n <= 6; n++) steps.push({ k: "ring", deg: Math.round(arrive + n * 60), n });
    else if (this.sg.looks !== "auto" || !this.patrolLine) steps.push(...this.lookSteps(arrive));
    if (this.sg.exitLooks) {
      const w = this.wps[i];
      const line = this.fullLine();
      for (const h of this.map.hotspots ?? []) {
        if (h.kind !== "exit" && h.kind !== "door") continue;
        const d = Math.hypot(h.at[0] - w[0], h.at[1] - w[1]);
        // 30~60m 떨어지고 순찰 선에서 25m 넘게 비켜 있어 지나가며 훑는 화면에 잘 안 드는 출구·정문
        if (d < 30 || d > 60 || lineDist(line, h.at) <= 25) continue;
        steps.push({ k: "spot", at: h.at, name: h.name });
      }
    }
    if (this.sg.roofScan && this.roofOn)
      for (const r of this.roofs) {
        const v = this.roofVantage(r);
        if (v.wp && v.leg === i) steps.push({ k: "roof", key: r.key });
      }
    return steps;
  }

  private fullLine(): XY[] {
    const s = this.map.start;
    return [s, ...this.legNodes.flat().map((n) => n.at), ...this.retNodes.map((n) => n.at), s];
  }

  /** 한 갈래 보기: 길 따라 35m 앞 바닥을 화면 가운데에, 그 거리를 알아볼 가장 낮은 줌 */
  private lookOps(alt: number, s: Step & { k: "look" }): Op[] {
    const ahead = 35;
    const pitch = Math.round(deg(Math.atan2(alt - 0.5, ahead)));
    const d = Math.hypot(alt, ahead);
    const zoom = ZOOMS.find((z) => this.range(z) >= d * 1.15) ?? 4;
    return [
      { op: "yaw", deg: s.deg, label: `${s.name} 길로 기수를 돌림` },
      { op: "camera", pitch, zoom, thermal: this.o.thermal },
      { op: "hover", s: 2.5, label: `${s.name} 길을 살핌(짐벌 ${pitch}°·줌 ${zoom}×)` },
    ];
  }

  /** 6방향 둘러보기 한 칸: 60° 돌고 잠깐 멈춤(돌 때도 화면은 계속 본다) */
  private ringOps(s: Step & { k: "ring" }): Op[] {
    const zoom = this.o.night && !this.o.thermal ? 4 : 2;
    return [
      { op: "camera", pitch: RING_PITCH, zoom, thermal: this.o.thermal },
      { op: "yaw", deg: s.deg, label: `둘러보기 ${s.n}/6(60°씩, 짐벌 ${RING_PITCH}°·줌 ${zoom}×)` },
    ];
  }

  /** 출구·정문 겨눠 보기: 그 자리를 화면 가운데에, 알아볼 가장 낮은 줌, 3초 */
  private spotOps(pos: XYZ, s: Step & { k: "spot" }): Op[] {
    const dh = Math.hypot(s.at[0] - pos[0], s.at[1] - pos[1]);
    const hd = Math.round(deg(Math.atan2(s.at[0] - pos[0], s.at[1] - pos[1])));
    const pitch = Math.round(deg(Math.atan2(pos[2] - 0.5, Math.max(1, dh))));
    const zoom = ZOOMS.find((z) => this.range(z) >= Math.hypot(dh, pos[2]) * 1.15) ?? 4;
    return [
      { op: "yaw", deg: hd, label: `${s.name} 쪽으로 기수` },
      { op: "camera", pitch, zoom, thermal: this.o.thermal },
      { op: "hover", s: 3, label: `${s.name} 앞을 겨눠 봄(줌 ${zoom}×)` },
    ];
  }

  // ── 옥상 가장자리 ──

  /**
   * 순찰 띠(순찰 선 30m)에 걸친 낮은 옥상: 순찰 높이보다 8m 넘게 낮고 3층 이상. 변을 따라 12m 간격(모서리 포함, 1m 안쪽)으로
   * 겨눌 점을 둔다(어느 변·어느 자리에 사람이 있을지는 모른다: 지도에 있는 건물 윤곽·높이만 쓴다)
   */
  private findRoofs(): Roof[] {
    const line = this.fullLine();
    const alt = Math.min(...this.wps.map((w) => w[2]));
    const out: Roof[] = [];
    // 실제 지형 지도의 다각형 건물만(격자 시가지는 낮은 상자 건물이 순찰 선마다 수십 채라 다 멈춰 보면 비행이 크게 늘고,
    // 순찰 높이가 옥상 + 8m 이상이라 네 갈래 보기로 옥상이 이미 보인다 — 측정에서 격자 시가지 옥상 놓침은 33건 중 2건)
    const shapes = (this.map.footprints ?? []).map((f, key) => ({ key, pts: f.pts, h: f.h }));
    for (const f of shapes) {
      if (f.h < ROOF_MIN_H || f.h > alt - ROOF_BELOW) continue;
      if (!f.pts.some((p) => lineDist(line, p) <= 30)) continue;
      const c = centroid(f.pts);
      const pts: XY[] = [];
      f.pts.forEach((p, i) => {
        const q = f.pts[(i + 1) % f.pts.length];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const n = Math.max(1, Math.round(l / ROOF_STEP));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          const e: XY = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
          const dc = Math.hypot(c[0] - e[0], c[1] - e[1]) || 1;
          const r: XY = [e[0] + ((c[0] - e[0]) / dc) * 1, e[1] + ((c[1] - e[1]) / dc) * 1];
          // 지나가며 훑는 화면(순찰 선 옆 약 10m)에 이미 드는 옥상 끝은 따로 겨누지 않는다
          if (lineDist(line, r) >= ROOF_SWEPT) pts.push(r);
        }
      });
      if (!pts.length) continue;
      // 너무 많으면 고르게 덜어낸다(건물마다 10점까지)
      const step = Math.ceil(pts.length / ROOF_MAX_PTS);
      out.push({ key: f.key, h: f.h, pts: pts.filter((_, k) => k % step === 0) });
    }
    return out;
  }

  /** 옥상을 볼 다리(그 건물에 가장 가까운 순찰 선 구간이 든 다리, 귀환이면 -1)와 자리 */
  private roofVantage(r: Roof): { leg: number; seg: number; at: XY; wp: boolean } {
    const c = centroid(r.pts);
    let best = { leg: -1, seg: 0, at: this.map.start as XY, d: Infinity, wp: false };
    let prev: XY = this.map.start;
    const legs = [...this.legNodes, this.retNodes];
    legs.forEach((nodes, li) => {
      nodes.forEach((n, k) => {
        const a = prev;
        const b = n.at;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l2 = dx * dx + dy * dy || 1e-9;
        const u = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / l2));
        const q: XY = [a[0] + dx * u, a[1] + dy * u];
        const d = Math.hypot(q[0] - c[0], q[1] - c[1]);
        if (d < best.d && n.face === undefined)
          best = { leg: li < this.legNodes.length ? li : -1, seg: k, at: q, d, wp: false };
        prev = b;
      });
    });
    // 경로점(어차피 멈추는 곳)에서 70m 안이고 순찰 선 가장 가까운 자리보다 25m 넘게 멀지 않으면 그 경로점에서 본다
    // (따로 멈췄다 다시 가속하는 시간을 아낀다)
    let wpBest = -1;
    let wd = Infinity;
    this.wps.forEach((w, j) => {
      const d = Math.hypot(w[0] - c[0], w[1] - c[1]);
      if (d <= 70 && d <= best.d + 25 && d < wd) {
        wd = d;
        wpBest = j;
      }
    });
    if (wpBest >= 0) {
      const w = this.wps[wpBest];
      return { leg: wpBest, seg: this.legNodes[wpBest].length, at: [w[0], w[1]], wp: true };
    }
    return best;
  }
  private roofLeg(r: Roof) {
    return this.roofVantage(r).leg;
  }

  /**
   * 옥상 가장자리 보기 동작: 겨눌 점들을 짐벌 각이 비슷한 것끼리 묶어, 묶음마다 기수를 한쪽 끝에서 다른 끝까지 한 번에 돌리며 훑는다
   * (점마다 멈춰 돌면 느리다: 화면 폭 안에 드는 점은 한 번에 본다). 가리거나 식별 거리 밖인 점은 뺀다
   */
  private roofOps(pos: XYZ, r: Roof, name: string): Op[] {
    const c = centroid(r.pts);
    const bc = deg(Math.atan2(c[0] - pos[0], c[1] - pos[1]));
    const pts: { rel: number; pitch: number; zoom: number }[] = [];
    for (const p of r.pts) {
      const tgt: XYZ = [p[0], p[1], r.h + 0.9];
      const dh = Math.hypot(p[0] - pos[0], p[1] - pos[1]);
      const dz = Math.max(0.5, pos[2] - tgt[2]);
      // 줌은 2배 하나로(넓은 화면 — 묶음이 적어 빨리 훑는다), 그 식별 거리 밖의 먼 끝은 순찰 구역 밖이라 뺀다
      const zoom = this.o.night && !this.o.thermal ? 4 : 2;
      if (this.range(zoom) < Math.hypot(dh, dz) * 1.1 || this.blocked(pos, tgt)) continue;
      const rel = dh < 2 ? 0 : wrap(deg(Math.atan2(p[0] - pos[0], p[1] - pos[1])) - bc);
      pts.push({ rel, pitch: Math.min(89, deg(Math.atan2(dz, Math.max(dh, 0.01)))), zoom });
    }
    // 짐벌 각·줌이 비슷한 점끼리(화면 세로 반각 안)
    pts.sort((a, b) => a.zoom - b.zoom || a.pitch - b.pitch);
    const groups: { zoom: number; lo: number; hi: number; rel: number[] }[] = [];
    for (const p of pts) {
      const g = groups[groups.length - 1];
      if (g && g.zoom === p.zoom && p.pitch - g.lo <= vHalf(p.zoom) * 1.2) {
        g.hi = p.pitch;
        g.rel.push(p.rel);
      } else groups.push({ zoom: p.zoom, lo: p.pitch, hi: p.pitch, rel: [p.rel] });
    }
    const ops: Op[] = [];
    groups.forEach((g, gi) => {
      const pitch = Math.round((g.lo + g.hi) / 2);
      const half = hHalf(g.zoom) * 0.6;
      const rel = g.rel.sort((a, b) => a - b);
      const lo = rel[0] + half;
      const hi = rel[rel.length - 1] - half;
      const label = `${name} ${gi + 1}/${groups.length}(짐벌 ${pitch}°·줌 ${g.zoom}×)`;
      ops.push({ op: "camera", pitch, zoom: g.zoom, thermal: this.o.thermal });
      if (hi <= lo) {
        ops.push({ op: "yaw", deg: Math.round(bc + (rel[0] + rel[rel.length - 1]) / 2), label });
        ops.push({ op: "hover", s: 0.5, label: `${label} ·` });
        return;
      }
      // 한쪽 끝으로 돌린 뒤 다른 끝까지 천천히(한 번에 150°까지씩)
      ops.push({ op: "yaw", deg: Math.round(bc + lo), label });
      for (let a = lo; a < hi;) {
        a = Math.min(hi, a + 150);
        ops.push({ op: "yaw", deg: Math.round(bc + a), label: `${label} ·${Math.round(a)}` });
      }
    });
    return ops;
  }

  // ── 순찰 선 따라가기 ──

  /** 다리의 남은 점: 지금 자리를 순찰 선에 비춰 지난 구간은 빼고(보고로 끊겼다 이어 갈 때) */
  private remaining(path: PNode[], prog: number, at: XY): { nodes: PNode[]; prog: number } {
    let best = prog;
    let bd = Infinity;
    for (let j = prog; j + 1 < path.length; j++) {
      const d = segDist(at, path[j].at, path[j + 1].at);
      if (d < bd - 1) {
        bd = d;
        best = j;
      }
    }
    return { nodes: path.slice(best + 1), prog: best };
  }

  /**
   * 낮은 옥상 옆을 지나는 동안만 짐벌을 드는 조각(이어진 곡선 위 거리): 옥상 쪽 조각(짐벌을 들고, "look"이면 기수도 옥상 쪽으로)과
   * 다시 길을 보는 조각을 번갈아. 지도에 있는 건물 윤곽·높이와 순찰 선만 쓴다(roofPass.ts)
   */
  private roofParts(
    poly: XY[],
    alt: number,
    weave: boolean,
    sweep: { pitch: number; zoom: number },
    label: string,
  ): Op[] {
    if (this.sg.roofPass === "off" || !this.o.observe || !this.patrolLine) return [];
    // 가림 판정은 이 길 둘레(식별 거리 안)의, 옥상 끝 사람보다 높은 건물만(recon.rs blocked와 같은 규칙)
    const fps = this.map.footprints ?? [];
    const xs = poly.map((q) => q[0]);
    const ys = poly.map((q) => q[1]);
    const m = this.range(4) + 10;
    const [x0, x1, y0, y1] = [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...ys) - m, Math.max(...ys) + m];
    const near = fps.filter(
      (f) =>
        f.h > ROOF_MIN_H &&
        f.pts.some((q) => q[0] >= x0) &&
        f.pts.some((q) => q[0] <= x1) &&
        f.pts.some((q) => q[1] >= y0) &&
        f.pts.some((q) => q[1] <= y1),
    );
    const boxes = this.map.buildings.filter((b) => b[4] > ROOF_MIN_H);
    const blocked = (a: XYZ, b: XYZ) =>
      boxes.some((bx) => {
        const under = Math.abs(b[0] - bx[0]) <= bx[2] / 2 && Math.abs(b[1] - bx[1]) <= bx[3] / 2;
        return !under && segmentHitsBox(a, b, bx);
      }) || near.some((f) => !pointInPolygon([b[0], b[1]], f.pts) && segmentHitsPrism(a, b, f.pts, f.h));
    const wins = planRoofPass({
      poly,
      alt,
      roofs: fps,
      range: (z) => this.range(z),
      blocked,
      mode: this.sg.roofPass,
      ...(weave ? { weave: WEAVE } : {}),
      speed: CRUISE,
      maxLen: ROOF_PASS_MAX,
      cover: ROOF_PASS_COVER,
    });
    const parts: Op[] = [];
    for (const w of wins) {
      const side = w.look === undefined ? "" : `, 기수 ${w.look > 0 ? "오른쪽" : "왼쪽"} ${Math.abs(w.look)}°`;
      parts.push({
        at: Math.round(w.from * 10) / 10,
        pitch: w.pitch,
        zoom: w.zoom,
        ...(w.look !== undefined ? { look: w.look } : {}),
        label: `낮은 옥상(${Math.round(w.h)}m) 옆 — 짐벌을 들어 옥상 끝을 보며 지나감(짐벌 ${w.pitch}°·줌 ${w.zoom}×${side})`,
      });
      parts.push({ at: Math.round(w.to * 10) / 10, pitch: sweep.pitch, zoom: sweep.zoom, label });
    }
    if (wins.length && !this.said.has("roofPass")) {
      this.said.add("roofPass");
      const w = wins[0];
      const turn = { look: " 기수를 옥상 쪽으로 돌려", auto: " (먼 옥상은 기수도 옥상 쪽으로 돌려)", tilt: "" }[
        this.sg.roofPass
      ];
      this.io.caption(
        `낮은 옥상 옆을 지납니다 — 길을 보는 짐벌(${sweep.pitch}°)로는 순찰 높이보다 10m 넘게 낮은 옥상 끝이 화면 위로 벗어납니다. ` +
          `멈추지 않고 지나가며 짐벌을 ${w.pitch}°쯤으로 들고${turn} 옥상 끝에 사람이 있는지 본 뒤, 다시 길을 봅니다`,
        true,
      );
    }
    return parts;
  }

  /**
   * 순찰 선 점들을 따라가는 동작: 옆걸음이 아닌 점들은 이어진 곡선(멈추지 않음, 60m 넘으면 위빙),
   * 옆걸음 구간은 기수를 건물 쪽에 두고 옆으로 4m/s(짐벌 60°), 옥상 점에서는 멈춰 가장자리를 본다.
   * z = 지금 높이, w = 이 다리의 경로점(높이 ±4m 안이면 그대로), 끝 높이를 돌려준다
   */
  private pathOps(
    from: XYZ,
    nodes: PNode[],
    wz: number,
    what: string,
    tag: (o: Op, act: string) => void,
    hold = HOLD_M,
  ): number {
    let p: XY = [from[0], from[1]];
    let z = from[2];
    let heading = Number.NaN;
    let run: PNode[] = [];
    const flush = () => {
      if (!run.length) return;
      const pts = run.map((n) => n.at);
      let alt = clamp(z, wz - hold, wz + hold);
      let q = p;
      let len = 0;
      for (const t of pts) {
        alt = Math.max(alt, this.safeAlt(q, t));
        len += Math.hypot(t[0] - q[0], t[1] - q[1]);
        q = t;
      }
      const c = this.sweepCam(alt);
      tag({ op: "camera", pitch: c.pitch, zoom: c.zoom, thermal: this.o.thermal }, "");
      if (alt > z + 0.5) tag({ op: "alt", z: alt, label: "가는 길의 건물보다 높이 상승" }, "이동 훑기");
      const weave = this.sg.weave && this.o.observe && len > WEAVE_MIN_M;
      const act = weave ? "위빙" : "이동 훑기";
      const how = weave ? "좌우로 나눠 훑기" : "길 따라 훑기";
      const parts = this.roofParts(
        [p, ...pts],
        alt,
        weave,
        c,
        `${what} · ${how}${pts.length > 1 ? `(경유점 ${pts.length - 1}곳)` : ""}`,
      );
      if (pts.length === 1 && !parts.length) {
        tag(
          {
            op: "fly",
            to: [pts[0][0], pts[0][1], alt],
            speed: CRUISE,
            label: `${what} · ${how}`,
            ...(weave ? { weave: WEAVE } : {}),
          },
          act,
        );
      } else {
        // 이어진 곡선은 진행 방향으로 기수를 두므로 먼저 첫 구간 쪽으로 돈다
        const b0 = deg(Math.atan2(pts[0][0] - p[0], pts[0][1] - p[1]));
        if (Number.isNaN(heading) || Math.abs(wrap(b0 - heading)) > 5)
          tag({ op: "yaw", deg: Math.round(b0), label: `${what} · 가는 쪽으로 기수` }, act);
        tag(
          {
            op: "route",
            pts: pts.map((t) => [t[0], t[1], alt]),
            speed: CRUISE,
            label: `${what} · ${how}${pts.length > 1 ? `(경유점 ${pts.length - 1}곳)` : ""}`,
            ...(weave ? { weave: WEAVE } : {}),
            ...(parts.length ? { parts } : {}),
          },
          act,
        );
      }
      const last = pts[pts.length - 1];
      const prev = pts.length > 1 ? pts[pts.length - 2] : p;
      heading = deg(Math.atan2(last[0] - prev[0], last[1] - prev[1]));
      p = last;
      z = alt;
      run = [];
    };
    for (const n of nodes) {
      // 지금 자리(또는 바로 앞 점)와 겹친 점은 건너뛴다(보고 뒤 이어 갈 때)
      const cur = run.length ? run[run.length - 1].at : p;
      if (n.roof === undefined && Math.hypot(n.at[0] - cur[0], n.at[1] - cur[1]) < 2 && n !== nodes[nodes.length - 1])
        continue;
      if (n.face !== undefined) {
        flush();
        // 옆걸음: 건물 쪽으로 기수, 짐벌 60°(벽 앞 8~34m), 4m/s
        const alt = Math.max(clamp(z, wz - hold, wz + hold), this.safeAlt(p, n.at));
        if (alt > z + 0.5) tag({ op: "alt", z: alt, label: "가는 길의 건물보다 높이 상승" }, "옆걸음");
        if (Number.isNaN(heading) || Math.abs(wrap(n.face - heading)) > 3)
          tag({ op: "yaw", deg: n.face, label: `${what} · 건물 쪽으로 기수` }, "옆걸음");
        tag({ op: "camera", pitch: SIDE_PITCH, zoom: 2, thermal: this.o.thermal }, "");
        tag(
          {
            op: "fly",
            to: [n.at[0], n.at[1], alt],
            speed: SIDE_SPEED,
            face: false,
            label: `${what} · 건물 앞 옆걸음(기수는 건물 쪽, 짐벌 ${SIDE_PITCH}°)`,
          },
          "옆걸음",
        );
        heading = n.face;
        p = n.at;
        z = alt;
      } else if (n.roof !== undefined) {
        run.push(n);
        flush();
        const r = this.roofs.find((q) => q.key === n.roof);
        if (r) {
          const ops = this.roofOps([p[0], p[1], z], r, `옥상 가장자리 훑기(${Math.round(r.h)}m 건물)`);
          for (const o of ops) {
            if (typeof o.label === "string") this.labelRoof.set(o.label, r.key);
            tag(o, "옥상");
          }
          heading = Number.NaN;
        }
      } else run.push(n);
    }
    flush();
    return z;
  }

  /** 다리(귀환이면 -1)의 순찰 선에 옥상 보기 점을 끼운다(그 건물에 가장 가까운 자리) */
  private withRoofs(i: number, nodes: PNode[], done: Set<number>): PNode[] {
    if (!this.sg.roofScan || !this.o.observe || !this.roofOn) return nodes;
    const out = nodes.slice();
    const full = i < 0 ? this.retNodes : this.legNodes[i];
    const off = full.length - nodes.length;
    const add: { seg: number; n: PNode }[] = [];
    for (const r of this.roofs) {
      if (done.has(r.key)) continue;
      const v = this.roofVantage(r);
      if (v.wp || v.leg !== i || v.seg < off) continue;
      add.push({ seg: v.seg - off, n: { at: v.at, roof: r.key } });
    }
    // 같은 구간에 여럿이면 가는 순서대로(뒤 구간부터 끼워 앞 번호가 밀리지 않게)
    add.sort((a, b) => b.seg - a.seg);
    for (const a of add) out.splice(a.seg, 0, a.n);
    return out;
  }

  /** 지금 다리의 from번째 일부터 끝까지의 동작(구간 이름 → 일 번호를 적어 두어 끊겨도 남은 일만 다시 보낸다) */
  private legOps(inp: ReconPilotInput, from: number): Op[] {
    const lg = this.leg!;
    const w = this.wps[lg.i];
    const [x, y] = inp.pos;
    let z = inp.pos[2];
    this.labelStep.clear();
    this.labelAct.clear();
    this.labelRoof.clear();
    const ops: Op[] = [];
    const tag = (k: number, o: Op, act = "") => {
      if (typeof o.label === "string") {
        this.labelStep.set(o.label, k);
        if (act) this.labelAct.set(o.label, act);
      }
      // 이어진 곡선을 나눈 조각(옥상 옆에서 짐벌을 드는 곳)
      for (const p of (o.parts as Op[] | undefined) ?? [])
        if (typeof p.label === "string" && p.label !== o.label) {
          this.labelStep.set(p.label, k);
          this.labelAct.set(p.label, ROOF_PASS_ACT);
        }
      ops.push(o);
    };
    const name = `순찰 경로점 ${lg.i + 1}(${this.map.waypoint_names?.[lg.i] ?? "교차로 상공 관찰 지점"})으로`;
    // 하던 일이 경로점 위의 일인데 자리를 옮겼으면(다시 보려고 옮긴 경우) 먼저 경로점 위로 돌아간다
    if (from > 0 && Math.hypot(w[0] - x, w[1] - y) > 6) {
      const alt = Math.max(z, this.safeAlt([x, y], [w[0], w[1]]));
      const c = this.sweepCam(alt);
      ops.push({ op: "camera", pitch: c.pitch, zoom: c.zoom, thermal: this.o.thermal });
      if (alt > z + 0.5) ops.push({ op: "alt", z: alt, label: "건물보다 높이 상승" });
      ops.push({ op: "fly", to: [w[0], w[1], alt], speed: CRUISE, label: `순찰 경로점 ${lg.i + 1} 위로 돌아감` });
      z = alt;
    }
    for (let k = from; k < lg.steps.length; k++) {
      const s = lg.steps[k];
      if (s.k === "go") {
        const rest = this.remaining(lg.path, lg.prog, [x, y]);
        lg.prog = rest.prog;
        const nodes = this.withRoofs(lg.i, rest.nodes, lg.roofDone);
        z = this.pathOps([x, y, z], nodes.length ? nodes : [{ at: [w[0], w[1]] }], w[2], name, (o, act) =>
          tag(k, o, act),
        );
      } else if (s.k === "settle") {
        // 둘러볼 경로점은 허용 아래 끝(−4m)까지 내려와 줌 2로 멀리까지, 아니면 ±4m 안 그대로
        const alt = s.ring ? w[2] - HOLD_M : clamp(z, w[2] - HOLD_M, w[2] + HOLD_M);
        if (Math.abs(alt - z) > 0.5)
          tag(k, {
            op: "alt",
            z: alt,
            label: s.ring
              ? `둘러볼 높이 ${alt}m로 내려감(경로점 ${w[2]}m −${HOLD_M}m)`
              : `관찰 높이 ${alt}m(경로점 ${w[2]}m ±${HOLD_M}m 안)`,
          });
        z = alt;
      } else if (s.k === "look") for (const o of this.lookOps(z, s)) tag(k, o, "네 갈래");
      else if (s.k === "ring") for (const o of this.ringOps(s)) tag(k, o, "둘러보기");
      else if (s.k === "roof") {
        const r = this.roofs.find((q) => q.key === s.key);
        if (r)
          for (const o of this.roofOps([w[0], w[1], z], r, `옥상 가장자리 훑기(${Math.round(r.h)}m 건물)`))
            tag(k, o, "옥상");
      } else for (const o of this.spotOps([w[0], w[1], z], s)) tag(k, o, "겨눠 보기");
    }
    if (!lg.steps.some((s) => s.k !== "go" && s.k !== "settle")) ops.push({ op: "hover", s: 1, label: "경로점 통과" });
    ops.push(this.wait());
    return ops;
  }

  private startLeg(inp: ReconPilotInput, i: number) {
    const w = this.wps[i];
    const [x, y, z] = inp.pos;
    // 빙고: 남은 순찰을 다 하고(또는 관찰을 줄이고) 집까지 돌아가 예비량을 남길 수 있나
    const pct = inp.stats?.battery_pct ?? 100;
    const last = this.wps[this.wps.length - 1];
    const needLast = this.needHome([last[0], last[1]], last[2], this.retNodes);
    const reserve = this.map.reserve_pct;
    let light = !this.o.observe;
    if (this.o.observe && !this.bingo.canAfford(pct, reserve, needLast, this.restTime(i, inp.pos, true))) {
      const okLight = this.bingo.canAfford(pct, reserve, needLast, this.restTime(i, inp.pos, false));
      const okNext = this.bingo.canAfford(
        pct,
        reserve,
        this.needHome([w[0], w[1]], w[2]),
        this.legTime(inp.pos, i, false),
      );
      if (!okLight && !okNext)
        return this.startReturn(
          inp,
          `배터리 ${Math.round(pct)}% — 돌아갈 몫과 예비 ${reserve}%만 남았습니다. 순찰을 멈추고 귀환합니다`,
        );
      light = true;
      if (!this.lightSaid) {
        this.lightSaid = true;
        this.io.caption(
          `배터리 ${Math.round(pct)}% — 여유가 줄어 남은 경로점에서는 길 훑기만 하고 경로점부터 지납니다`,
          true,
        );
      }
    }
    // 옥상 끝 따로 보기: 배터리에 여유(예비 + 10%)가 있을 때만. 모자라면 남은 순찰에서는 그만둔다
    if (this.roofs.length && this.roofOn && !light) {
      const rest = this.restTime(i, inp.pos, true) + this.roofs.filter((r) => this.roofLeg(r) < 0).length * 22;
      if (!this.bingo.canAfford(pct, reserve + ROOF_MARGIN, needLast, rest)) {
        this.roofOn = false;
        this.io.caption(
          `배터리 ${Math.round(pct)}% — 여유가 줄어 남은 순찰에서는 옥상 끝을 따로 겨눠 보지 않고 지나가며 훑습니다`,
          true,
        );
      }
    }
    const nodes = this.legNodes[i];
    const before = nodes.length > 1 ? nodes[nodes.length - 2].at : ([x, y] as XY);
    const arrive =
      Math.hypot(w[0] - before[0], w[1] - before[1]) > 2
        ? deg(Math.atan2(w[0] - before[0], w[1] - before[1]))
        : inp.heading;
    const plan = light ? [] : this.lookPlan(i, arrive);
    this.leg = {
      i,
      light,
      at: 0,
      steps: [{ k: "go" }, { k: "settle", ring: plan.some((s) => s.k === "ring") }, ...plan],
      path: [{ at: [x, y] }, ...nodes],
      prog: 0,
      roofDone: new Set(),
    };
    this.st = { k: "leg", i };
    this.legIdx = i;
    const alt = Math.max(clamp(z, w[2] - HOLD_M, w[2] + HOLD_M), this.safeAlt([x, y], nodes[0].at));
    const c = this.sweepCam(alt);
    const need = this.needHome([x, y], z);
    const left = this.wps.length - i;
    const restMin = Math.max(1, Math.round((this.restTime(i, inp.pos, !light) + 40) / 60));
    this.io.caption(
      `순찰 경로점 ${i + 1}/${this.wps.length}로 — 길 따라 훑기(짐벌 ${c.pitch}°·줌 ${c.zoom}×: 앞 ${Math.round(c.near)}~${Math.round(c.far)}m 길)` +
        ` · 배터리 ${Math.round(pct)}%, 돌아가는 데 약 ${Math.max(1, Math.round(need))}% · 남은 순찰 ${left}곳 약 ${restMin}분`,
    );
    if (!this.sweepSaid && this.o.observe) {
      this.sweepSaid = true;
      this.io.caption(
        c.short
          ? `이 높이(${Math.round(alt)}m)에서는 식별 거리가 모자라 이동 중에는 바로 아래만 겨우 봅니다 — 교차로에서 네 갈래를 살핍니다`
          : `이동할 때는 카메라를 길 가운데 앞 20m에 두고 훑습니다(짐벌 ${c.pitch}°·줌 ${c.zoom}×, 화면 끝까지 식별 거리 안). ` +
              (this.sg.looks === "4way" || !this.patrolLine
                ? "교차로에서는 네 갈래 길을 멀리까지 봅니다"
                : this.sg.looks === "mixed"
                  ? "교차로에서는 네 갈래 길을, 중점 지점(역 출구·광장·주차장·건물 정문) 둘레 경로점에서는 조금 내려와 한 바퀴 둘러봅니다"
                  : "중점 지점(역 출구·광장·주차장·건물 정문) 둘레 경로점에서는 조금 내려와 한 바퀴 둘러봅니다"),
        true,
      );
    }
    this.teach(i, plan);
    this.send(inp, this.legOps(inp, 0));
  }

  /** 가르치는 자막: 처음 하는 전략마다 한 번, 왜 그렇게 하는지 */
  private teach(i: number, plan: Step[]) {
    const say = (k: string, t: string) => {
      if (this.said.has(k)) return;
      this.said.add(k);
      this.io.caption(t, true);
    };
    if (!this.o.observe) return;
    const nodes = this.legNodes[i];
    const from: XY = i > 0 ? this.legNodes[i - 1][this.legNodes[i - 1].length - 1].at : this.map.start;
    if (this.sg.weave && this.pathLen(from, nodes) > WEAVE_MIN_M)
      say(
        "weave",
        "화면 폭은 순찰 선 양옆 18m쯤뿐인데 보도·건물 앞은 그보다 멉니다 — 이동하며 기수를 좌우로 40°씩 번갈아 돌려 양쪽을 나눠 훑습니다(길은 그대로)",
      );
    if (nodes.some((n) => n.face !== undefined))
      say(
        "side",
        "건물 앞을 지날 때는 기수를 건물 쪽에 두고 옆으로 천천히 갑니다 — 출입구·앞마당이 화면 가운데에 옵니다. 고층 벽에서는 15m 넘게 떨어져 순찰 높이(30m)를 지킵니다",
      );
    else {
      const b = nodes.find((n) => n.side)?.side;
      if (b)
        say(
          "front",
          `${b} 앞을 지납니다 — 출입구·앞마당·주차장 앞은 사람이 드나들어 상황이 잦습니다. 고층 벽에서 15m 넘게(이 순찰 선은 20m 넘게) 떨어져 지나야 ` +
            "건물보다 높이 오르지 않고 순찰 높이(30m)에서 앞마당까지 화면에 담깁니다",
        );
    }
    // 순찰 선이 역 출구 가까이를 지나면 왜 그 길로 가는지
    const line: XY[] = [from, ...nodes.map((n) => n.at)];
    const exit = (this.map.hotspots ?? []).find((h) => h.kind === "exit" && lineDist(line, h.at) <= 30);
    if (exit)
      say(
        "exit",
        `${exit.name} 위를 지납니다 — 역 출구 앞은 사람이 많이 드나들어 주인 없는 짐·다툼이 생기기 쉬운 중점 지점이라, 순찰 선을 출구 위로 잡았습니다`,
      );
    if (plan.some((s) => s.k === "ring"))
      say(
        "ring",
        "중점 지점(광장·역 출구·주차장) 둘레 경로점입니다 — 사방에서 사람이 드나드니 4m 내려와(26m) 줌 2배로 60°씩 한 바퀴 둘러봅니다. 넓게 찾고, 보이면 좁혀 봅니다",
      );
    if (plan.some((s) => s.k === "spot"))
      say(
        "spot",
        `${(plan.find((s) => s.k === "spot") as { name: string }).name}처럼 사람이 많이 드나드는 출구·정문은 주인 없는 짐이 놓이기 쉬운 곳입니다 — 순찰 선에서 멀어 지나가며 안 보이니 줌으로 겨눠 따로 봅니다`,
      );
    if (this.roofs.some((r) => this.roofLeg(r) === i))
      say(
        "roof",
        "순찰 높이보다 낮은 옥상은 가장자리를 따라 한 바퀴 겨눠 봅니다(투신 의심 확인) — 앞만 보고 지나가면 옥상 끝은 화면에 들지 않습니다",
      );
  }

  /** 보고를 마친 뒤: 하던 다리의 남은 일만 이어서 */
  private continueLeg(inp: ReconPilotInput, why: string) {
    const lg = this.leg;
    if (!lg) return this.startLeg(inp, 0);
    this.st = { k: "leg", i: lg.i };
    this.legIdx = lg.i;
    const rest = lg.steps.slice(lg.at).filter((s) => s.k !== "go" && s.k !== "settle");
    const what =
      lg.at === 0
        ? "가던 길을 마저 훑으며 갑니다"
        : rest.length
          ? `남은 일: ${rest.map((s) => (s.k === "look" ? `${s.name} 길` : s.k === "ring" ? `둘러보기 ${s.n}` : s.k === "roof" ? "옥상 가장자리" : s.name)).join("·")}`
          : "남은 일 없음";
    this.io.caption(`${why} — 순찰 경로점 ${lg.i + 1}/${this.wps.length}, 하던 일을 이어 갑니다(${what})`);
    this.send(inp, this.legOps(inp, lg.at));
  }

  /** 귀환: 순찰을 다 돌았으면 순찰 선을 따라(via), 배터리 비상이면 곧장 */
  private startReturn(inp: ReconPilotInput, why: string, via = false) {
    this.st = { k: "return" };
    this.legIdx = -1;
    const [x, y] = this.map.start;
    // 비상 귀환: 곧장 가면 고층을 넘어야 하면 순찰 선 점을 이어 높이를 지키며 돌아간다
    if (via)
      this.ret = { path: [{ at: [inp.pos[0], inp.pos[1]] }, ...this.retNodes], prog: 0, via, roofDone: new Set() };
    else if (!this.ret)
      this.ret = {
        path: [{ at: [inp.pos[0], inp.pos[1]] }, ...this.homePath([inp.pos[0], inp.pos[1]], inp.pos[2]).nodes],
        prog: 0,
        via: false,
        roofDone: new Set(),
      };
    const rest = this.remaining(this.ret.path, this.ret.prog, [inp.pos[0], inp.pos[1]]);
    this.ret.prog = rest.prog;
    const ops: Op[] = [];
    this.labelAct.clear();
    this.labelRoof.clear();
    let z = inp.pos[2];
    // 순찰을 마치고 순찰 선으로 돌아갈 때는 그 길의 낮은 옥상도 본다(옥상 보기를 아직 하고 있으면)
    const nodes = this.ret.via ? this.withRoofs(-1, rest.nodes, this.ret.roofDone) : rest.nodes;
    if (nodes.length) {
      const wz = this.wps[this.wps.length - 1]?.[2] ?? z;
      z = this.pathOps(inp.pos, nodes, wz, "귀환 순찰 선", (o, act) => {
        if (typeof o.label === "string" && act) this.labelAct.set(o.label, `귀환 ${act}`);
        for (const p of (o.parts as Op[] | undefined) ?? [])
          if (typeof p.label === "string" && p.label !== o.label) this.labelAct.set(p.label, `귀환 ${ROOF_PASS_ACT}`);
        ops.push(o);
      });
    }
    const from = nodes.length ? nodes[nodes.length - 1].at : ([inp.pos[0], inp.pos[1]] as XY);
    // 귀환 높이: 지금 높이, 옥상 위 15m, 돌아가는 길 위 건물 + 10m 중 가장 높게
    const alt = Math.max(z, this.floor + 15, this.safeAlt(from, [x, y]));
    const c = this.sweepCam(alt);
    this.io.caption(why, true);
    this.send(inp, [
      ...ops,
      { op: "camera", pitch: c.pitch, zoom: c.zoom, thermal: this.o.thermal },
      ...(alt > z + 0.5 ? [{ op: "alt", z: alt, label: "귀환 고도" }] : []),
      {
        op: "fly",
        to: [x, y, alt],
        speed: CRUISE,
        label: `출발점(${this.map.start_name ?? "경찰서 옥상"}) 상공으로 귀환`,
      },
      { op: "land", label: this.floor > 0 ? "옥상 이착륙장에 착륙" : "이착륙장에 착륙", z: this.floor },
      this.wait(),
    ]);
  }

  // ── 상황 ──

  private moving(k: number) {
    const p = this.map.pois[k];
    return !!(p.path && p.path.length > 1 && (p.speed ?? 0) > 0.5);
  }

  /**
   * 지금 알아볼 수 있는(또는 방금 화면을 스친), 아직 보고하지 않은 상황(보류한 것은 시간이 지나 다시 보이면 2번까지 다시).
   * 움직이는 차는 지금 화면에 보일 때만(스친 뒤에는 어디로 갔는지 모른다)
   */
  private newlySeen(inp: ReconPilotInput): number | null {
    const st = inp.stats;
    if (!st || !this.o.observe) return null;
    const cand = [...st.visible, ...st.seen_recent.filter((k) => !st.visible.includes(k) && !this.moving(k))];
    for (const k of cand) {
      if (st.pois[k]?.found) continue;
      // 움직이는 대상은 빗나가면 오보가 되므로, 오보가 이미 2번이면 쏘지 않는다(허용 3번)
      if (this.moving(k) && st.false_reports >= 2) continue;
      const h = this.hold.get(k);
      if (!h) return k;
      // 움직이는 차는 곧 다시 겨눌 수 있다(멈춰 있는 상황은 자리를 옮기거나 다른 각도에서 다시)
      const cool = this.moving(k) ? 4 : 10;
      if (h.tries <= MAX_RETRY && inp.missionT - h.t > cool) return k;
    }
    return null;
  }

  /** 측정: 처음 화면에 든 상황마다 그때 하던 일 */
  private noteSeen(inp: ReconPilotInput) {
    const st = inp.stats;
    if (!st) return;
    if (inp.seg && this.labelAct.has(inp.seg)) this.act = this.labelAct.get(inp.seg)!;
    for (const k of [...st.visible, ...st.seen_recent]) if (!(k in this.seenDuring)) this.seenDuring[k] = this.act;
  }

  /** 상황 자리(움직이는 차는 지금 자리: 화면에 보이는 곳) */
  private poiAt(k: number, missionT: number): XYZ {
    const p = this.map.pois[k];
    if (this.moving(k)) {
      const at = pathPos(p.path!, p.speed ?? 0, Math.max(0, missionT - (p.t_start ?? 0)));
      if (at) return [at.x, at.y, p.h ?? 1];
    }
    return [p.pos[0], p.pos[1], p.h ?? 1];
  }

  /** 움직이는 차의 진행 방향(화면에 보이는 방향, 단위 벡터) */
  private carDir(k: number, missionT: number): XY {
    const p = this.map.pois[k];
    const at = pathPos(p.path!, p.speed ?? 0, Math.max(0, missionT - (p.t_start ?? 0)));
    const h = rad(at?.heading ?? 0);
    return [Math.sin(h), Math.cos(h)];
  }

  /** 지금 자리에서 점 (tx, ty, th)를 화면 가운데에 두는 기수·짐벌, 그 거리를 알아볼 가장 낮은 줌 */
  private pointAt(inp: ReconPilotInput, tx: number, ty: number, th: number) {
    const [x, y, z] = inp.pos;
    const dh = Math.hypot(tx - x, ty - y);
    const dz = Math.max(0.5, z - th);
    const hd = dh < 2 ? inp.heading : deg(Math.atan2(tx - x, ty - y));
    const pitch = Math.round(Math.min(90, deg(Math.atan2(dz, Math.max(dh, 0.01)))));
    const dist = Math.hypot(dh, dz);
    // 필요한 가장 낮은 줌(다시 볼 때도 올리지 않는다: 좁은 화면은 조금만 어긋나도 놓친다)
    const zoom = ZOOMS.find((zz) => this.range(zz) >= dist * 1.1) ?? 4;
    return { hd, pitch, zoom };
  }

  /** 조준을 시작했으면 true(움직이는 차는 지금 쏠 수 없으면 false — 따라가기로 넘기면 true) */
  private aim(inp: ReconPilotInput, poi: number, tries: number): boolean {
    if (this.moving(poi)) {
      if (this.aimMoving(inp, poi, tries)) return true;
      return this.sg.carFallback ? this.track(inp, poi, tries, 0) : false;
    }
    const [tx, ty, th] = this.poiAt(poi, inp.missionT);
    const { hd, pitch, zoom } = this.pointAt(inp, tx, ty, th);
    const look = Math.max(2, this.map.observe_s || 3);
    this.st = { k: "aim", poi, tries, at: inp.now, fr: inp.stats?.false_reports ?? 0, moving: false };
    const again = tries > 0 ? `다시 보기 ${tries}/${MAX_RETRY} — ` : "";
    this.io.caption(
      `${again}카메라에 무언가 보입니다 — 멈추고 ${look}초 확인한 뒤 보고합니다(짐벌 ${pitch}°·줌 ${zoom}×)`,
      true,
    );
    this.send(inp, [
      { op: "yaw", deg: Math.round(hd), label: "기수를 상황 쪽으로" },
      { op: "camera", pitch, zoom, thermal: this.o.thermal },
      { op: "hover", s: look, label: "확인: 무엇인지, 몇 명·몇 대인지 살핌" },
      { op: "report", label: "🎯 발견 보고(F)" },
      this.wait(),
    ]);
    return true;
  }

  /**
   * 움직이는 차: 바로 쏘면 기수·짐벌이 도는 사이 차가 지나가 오보가 된다. 화면에 보이는 진행 방향으로 몇 초(4초 이하) 앞 길에
   * 조준점을 두고, 기수를 돌린 뒤 차가 그 자리에 올 때까지 기다렸다가 보고한다(기다리는 시간은 자동 비행 안에서 재어 정확하다).
   * 차는 교차로에서 돌 수 있으니 다음 교차로(지도) 앞까지만 내다본다. 차가 교차로 안에 있으면 지나갈 때까지 쏘지 않는다.
   * 길을 미리 알지 않는다. 쏠 수 없으면 false.
   */
  private aimMoving(inp: ReconPilotInput, poi: number, tries: number): boolean {
    const [cx, cy, th] = this.poiAt(poi, inp.missionT);
    const dir = this.carDir(poi, inp.missionT);
    const v = this.map.pois[poi].speed ?? 0;
    // 다음 교차로 가운데까지 곧게 갈 수 있는 거리(m)
    let free = Infinity;
    for (const [jx, jy, w, d] of (this.map as Partial<CityMap>).city?.junctions ?? []) {
      if (Math.abs(cx - jx) <= w / 2 + 1 && Math.abs(cy - jy) <= d / 2 + 1) free = 0;
      const t = (jx - cx) * dir[0] + (jy - cy) * dir[1];
      const lat = Math.abs((jx - cx) * dir[1] - (jy - cy) * dir[0]);
      if (t > 0 && lat < Math.max(w, d) / 2) free = Math.min(free, t);
    }
    // 보고가 화면에서 실제로 눌리기까지(구간이 바뀌어 F가 들어감) 약 0.4초
    const lag = 0.4;
    for (let lead = 1.5; lead <= 4.001; lead += 0.25) {
      if (v * lead > free - 4) break;
      const p: XY = [cx + dir[0] * v * lead, cy + dir[1] * v * lead];
      const { hd, pitch, zoom } = this.pointAt(inp, p[0], p[1], th);
      const yawS = 1 + Math.abs(wrap(hd - inp.heading)) / 45;
      const hold = lead - lag - yawS;
      if (hold < 0.2) continue;
      if (this.blocked(inp.pos, [p[0], p[1], th])) continue;
      this.st = { k: "aim", poi, tries, at: inp.now, fr: inp.stats?.false_reports ?? 0, moving: true };
      const again = tries > 0 ? `다시 보기 ${tries}/${MAX_RETRY} — ` : "";
      this.io.caption(
        `${again}빠르게 움직이는 차 — 지금 자리를 바로 겨누지 않고, 보이는 진행 방향 ${Math.round(v * lead)}m 앞 길(다음 교차로 전)에 조준점을 두고 차가 들어오는 순간 보고합니다(짐벌 ${pitch}°·줌 ${zoom}×, 넓은 화면)`,
        true,
      );
      this.send(inp, [
        { op: "yaw", deg: Math.round(hd), label: "기수를 차가 갈 길 쪽으로" },
        { op: "camera", pitch, zoom, thermal: this.o.thermal },
        { op: "hover", s: Math.round(hold * 10) / 10, label: "차가 조준점에 들어오기를 기다림" },
        { op: "report", label: "🎯 발견 보고(F)" },
        this.wait(),
      ]);
      return true;
    }
    return false;
  }

  /**
   * 움직이는 차를 앞질러 겨눌 수 없을 때(교차로 근처·기수가 너무 많이 돌아야 함): 지금 보이는 차 쪽으로 기수만 돌려
   * 넓은 화면(줌 1~2)으로 1.5초 따라가고, 다음 틱에 다시 셈한다. 세 번 안 되면 보류에 까닭을 적는다
   */
  private track(inp: ReconPilotInput, poi: number, tries: number, n: number): boolean {
    if (n >= 3) {
      const h = this.hold.get(poi) ?? { reason: "", tries: 0, moved: false, t: 0 };
      h.reason = "움직이는 차: 교차로 근처라 겨누지 못함";
      h.tries = tries + 1;
      h.t = inp.missionT;
      this.hold.set(poi, h);
      this.io.caption(
        "움직이는 차가 교차로 근처를 지나 앞질러 겨눌 곳이 없습니다 — 보류 목록에 적고, 다시 보이면 겨눕니다",
        true,
      );
      this.resume(inp, "보류");
      return true;
    }
    const [cx, cy, th] = this.poiAt(poi, inp.missionT);
    const { hd, pitch } = this.pointAt(inp, cx, cy, th);
    const zoom = this.range(1) >= Math.hypot(cx - inp.pos[0], cy - inp.pos[1], inp.pos[2] - th) * 1.1 ? 1 : 2;
    this.st = { k: "track", poi, tries, n: n + 1 };
    if (n === 0)
      this.io.caption(
        "움직이는 차 — 교차로 근처라 갈 길을 내다볼 수 없어, 넓은 화면으로 기수를 따라 돌리며 곧은 길에 들어서기를 기다립니다",
        true,
      );
    this.send(inp, [
      { op: "yaw", deg: Math.round(hd), label: "기수로 차를 따라감" },
      { op: "camera", pitch, zoom, thermal: this.o.thermal },
      { op: "hover", s: 1.5, label: "차를 화면에 두고 따라감" },
      this.wait(),
    ]);
    return true;
  }

  /** 멈춰 있는 상황을 다시 볼 자리: 상황에서 20~30m 떨어진 길 축 위, 건물에 가리지 않고 식별 거리 안, 가장 가까운 곳 */
  private relocSpot(inp: ReconPilotInput, poi: number): XYZ | null {
    const [px, py, ph] = this.poiAt(poi, inp.missionT);
    const [x, y, z] = inp.pos;
    const cands: XY[] = [];
    const city = (this.map as Partial<CityMap>).city;
    if (city) {
      for (const s of city.streets) {
        const [cx, cy, w, d] = s.rect;
        const ns = s.dir === "ns";
        const lat = ns ? Math.abs(cx - px) : Math.abs(cy - py);
        for (const r of [22, 28]) {
          if (r <= lat) continue;
          const off = Math.sqrt(r * r - lat * lat);
          for (const sg of [-1, 1]) {
            const c: XY = ns ? [cx, py + sg * off] : [px + sg * off, cy];
            const along = ns ? c[1] - cy : c[0] - cx;
            if (Math.abs(along) <= (ns ? d : w) / 2) cands.push(c);
          }
        }
      }
      for (const [jx, jy] of city.junctions) {
        const r = Math.hypot(jx - px, jy - py);
        if (r >= 12 && r <= 35) cands.push([jx, jy]);
      }
    }
    // 격자 길이 없는 지도(예전 정찰 지도·실제 지형 바탕 지도): 둘레 25m 여덟 곳
    if (!city?.streets.length)
      for (let a = 0; a < 360; a += 45) cands.push([px + 25 * Math.sin(rad(a)), py + 25 * Math.cos(rad(a))]);
    let best: { p: XYZ; d: number } | null = null;
    for (const c of cands) {
      if (Math.hypot(c[0] - x, c[1] - y) < 10) continue;
      if (floorAt(this.map.buildings, c[0], c[1], this.map.footprints) > 0) continue;
      const alt = Math.max(z, this.safeAlt([x, y], c));
      const p: XYZ = [c[0], c[1], alt];
      if (Math.hypot(c[0] - px, c[1] - py, alt - ph) > this.range(4) * 0.95) continue;
      if (this.blocked(p, [px, py, ph])) continue;
      const d = Math.hypot(c[0] - x, c[1] - y);
      if (!best || d < best.d) best = { p, d };
    }
    return best?.p ?? null;
  }

  /** 보고했는데 찾은 것으로 안 나옴: 까닭을 적고, 멈춰 있는 상황이면 자리를 한 번 옮겨 다시 본다 */
  private failed(inp: ReconPilotInput, s: State & { k: "aim" }) {
    const stats = inp.stats!;
    const falseInc = stats.false_reports > s.fr;
    const seen = stats.visible.includes(s.poi);
    const reason = s.moving
      ? falseInc
        ? "움직이는 차를 빗나감(오보)"
        : "움직이는 차가 화면에서 벗어남"
      : falseInc
        ? "조준이 어긋남(오보)"
        : seen
          ? "조준점이 상황에 닿지 않음"
          : "건물에 가리거나 멀어서 알아볼 수 없음";
    const h = this.hold.get(s.poi) ?? { reason, tries: 0, moved: false, t: 0 };
    h.reason = reason;
    h.tries = s.tries + 1;
    h.t = inp.missionT;
    this.hold.set(s.poi, h);
    const pct = stats.battery_pct;
    // 자리 옮기기: 멈춰 있는 상황, 아직 옮겨 보지 않았고, 돌아갈 몫을 남기고 40초를 더 쓸 수 있을 때(귀환 중에는 안 함)
    if (!s.moving && !h.moved && h.tries <= MAX_RETRY && this.legIdx !== -1) {
      const spot = this.relocSpot(inp, s.poi);
      if (spot && this.bingo.canAfford(pct, this.map.reserve_pct, this.needHome([spot[0], spot[1]], spot[2]), 40)) {
        h.moved = true;
        const [px, py] = this.poiAt(s.poi, inp.missionT);
        const where = `${bearingName(spot[0] - px, spot[1] - py)} ${Math.round(Math.hypot(spot[0] - px, spot[1] - py))}m`;
        this.io.caption(`${reason} — 보류하고, 길 위 다른 자리(상황에서 ${where})로 옮겨 다시 봅니다`, true);
        this.st = { k: "move", poi: s.poi, tries: h.tries };
        const c = this.sweepCam(spot[2]);
        this.send(inp, [
          { op: "camera", pitch: c.pitch, zoom: c.zoom, thermal: this.o.thermal },
          ...(spot[2] > inp.pos[2] + 0.5 ? [{ op: "alt", z: spot[2], label: "건물보다 높이 상승" }] : []),
          { op: "fly", to: spot, speed: 4, label: "가리지 않는 자리로 옮김" },
          this.wait(),
        ]);
        return;
      }
    }
    const left = MAX_RETRY + 1 - h.tries;
    this.io.caption(
      left > 0
        ? `${reason} — 보류 목록에 적고 순찰을 이어 갑니다(다시 보이면 ${left}번 더 시도)`
        : `${reason} — 세 번 모두 알아보지 못해 보류로 남기고 순찰을 이어 갑니다`,
      true,
    );
    this.resume(inp, "보류");
  }

  // ── 112 무전 보고 ──

  /** 상황 자리 말하기: 가장 가까운 교차로(도로명판에 보이는 이름) + 방위·거리 */
  private placeOf(px: number, py: number) {
    const city = (this.map as Partial<CityMap>).city;
    if (city?.junctions.length) {
      const j = city.junctions.reduce((b, q) =>
        Math.hypot(q[0] - px, q[1] - py) < Math.hypot(b[0] - px, b[1] - py) ? q : b,
      );
      const names = city.props
        .filter(
          (p) =>
            p.kind === "sign" &&
            p.sign === "name" &&
            p.text &&
            Math.hypot(p.x - j[0], p.y - j[1]) < Math.hypot(j[2], j[3]) / 2 + 4,
        )
        .map((p) => p.text!);
      const at = names.length ? `${[...new Set(names)].join("–")} 교차로` : "교차로";
      const d = Math.hypot(px - j[0], py - j[1]);
      return d < 8 ? `${at} 안` : `${at} ${bearingName(px - j[0], py - j[1])} ${Math.round(d / 5) * 5}m`;
    }
    const [sx, sy] = this.map.start;
    return `${this.map.start_name ?? "경찰서"}에서 ${bearingName(px - sx, py - sy)} ${Math.round(Math.hypot(px - sx, py - sy) / 10) * 10}m`;
  }

  /** 112 무전 형식: 무엇·몇·어디·언제·지원 요청(답한 문항으로 만든다) */
  private radio(poi: number, missionT: number) {
    const p = this.map.pois[poi];
    const qs = poiQuestions(p);
    const ans = (q: (typeof qs)[number]) => q.options[q.answer] ?? "";
    const what = qs.find((q) => q.text.includes("현장 상황")) ?? qs[0];
    const counts = qs
      .filter((q) => q.text.includes("몇"))
      .map((q) => {
        const subj = q.text
          .split("몇")[0]
          .replace(/대략\s*$/, "")
          .trim()
          .replace(/(은|는|이|가)$/, "");
        return `${subj} ${ans(q)}`;
      });
    const help = qs
      .filter((q) => /지원|조치/.test(q.text))
      .map((q) => (q.text.includes("지원") ? `${ans(q)} 지원 요청` : `조치: ${ans(q)}`));
    const [px, py] = this.poiAt(poi, missionT);
    const parts = [
      `112상황실, 여기는 드론1. ${this.placeOf(px, py)}, ${ans(what)}`,
      ...counts,
      `임무 ${mmss(missionT)}에 확인`,
      ...help,
    ];
    return `📻 ${parts.join(". ")}.`;
  }

  // ── 매 틱 ──

  tick(inp: ReconPilotInput) {
    if (this.lastTick >= 0) this.tickGaps.push(inp.now - this.lastTick);
    this.lastTick = inp.now;
    const s = this.st;
    const stats = inp.stats;
    if (stats) this.bingo.feed(inp.missionT, stats.battery_pct, !inp.onGround);
    this.noteSeen(inp);
    if (inp.crashed && s.k !== "done") {
      this.st = { k: "done" };
      this.io.finish("기체가 부딪혀 데모를 멈춥니다");
      return;
    }
    // 빙고(비상): 지금 자리에서 집까지 돌아갈 몫 + 예비가 겨우 남으면(관찰·조준 중이어도) 돌아간다
    if ((s.k === "leg" || s.k === "aim" || s.k === "move" || s.k === "track") && stats && !inp.onGround) {
      const need = this.needHome([inp.pos[0], inp.pos[1]], inp.pos[2]);
      if (!this.bingo.canAfford(stats.battery_pct, this.map.reserve_pct + 1, need, 0))
        return this.startReturn(
          inp,
          `배터리 ${Math.round(stats.battery_pct)}% — 돌아가는 데 약 ${Math.round(need)}%가 들어 예비 ${this.map.reserve_pct}%를 지키려면 지금 돌아가야 합니다. 귀환합니다`,
        );
    }
    switch (s.k) {
      case "takeoff":
        if (!this.sent) {
          // 첫 경로점 높이까지, 옥상 위 15m보다는 높게(옥상 가장자리·옆 건물과 거리를 둔다)
          const alt = Math.max(this.wps[0]?.[2] ?? 0, this.floor + 15);
          this.io.caption(this.briefing(alt), true);
          this.send(inp, [
            { op: "takeoff", alt, label: `${this.floor > 0 ? "옥상에서 " : ""}수직 상승(고도 ${Math.round(alt)}m)` },
            { op: "camera", pitch: 35, zoom: 2, thermal: this.o.thermal },
            this.wait(),
          ]);
        } else if (this.legDone(inp)) this.startLeg(inp, 0);
        return;
      case "leg": {
        // 어디까지 했는지(구간 이름으로): 끊겨도 남은 일만 다시 하게
        const lg = this.leg;
        const k0 = inp.seg ? this.labelStep.get(inp.seg) : undefined;
        if (lg && k0 !== undefined && k0 > lg.at) lg.at = k0;
        const rf = inp.seg ? this.labelRoof.get(inp.seg) : undefined;
        if (lg && rf !== undefined) lg.roofDone.add(rf);
        const k = this.newlySeen(inp);
        if (k !== null && this.aim(inp, k, this.hold.get(k)?.tries ?? 0)) return;
        if (this.legDone(inp)) {
          if (s.i + 1 < this.wps.length) this.startLeg(inp, s.i + 1);
          else this.startReturn(inp, "순찰 경로점을 모두 돌았습니다 — 순찰 선을 따라 출발점으로 귀환", true);
        }
        return;
      }
      case "aim": {
        if (!stats) return;
        if (stats.pois[s.poi]?.found) {
          this.hold.delete(s.poi);
          this.reports++;
          this.st = { k: "answer", poi: s.poi, next: inp.now + 1.5 };
          this.io.caption("발견 보고 — 짐벌 화면을 보고 보고 카드의 문항에 차례로 답합니다", true);
          return;
        }
        if (this.legDone(inp) && inp.now - s.at > 4) return this.failed(inp, s);
        return;
      }
      case "move":
        if (this.legDone(inp)) this.aim(inp, s.poi, s.tries);
        return;
      case "track": {
        if (!this.legDone(inp)) return;
        // 따라간 뒤: 아직 보이면 다시 앞질러 겨누기, 안 보이면 보류
        if (stats?.visible.includes(s.poi)) {
          if (this.aimMoving(inp, s.poi, s.tries)) return;
          this.track(inp, s.poi, s.tries, s.n);
        } else this.track(inp, s.poi, s.tries, 3);
        return;
      }

      case "answer": {
        if (!stats || inp.now < s.next) return;
        const answers = stats.pois[s.poi]?.answers ?? [];
        const q = answers.findIndex((a) => a == null);
        if (q < 0) {
          // 모두 답함: 이 상황의 카드가 닫히면(다른 카드를 열어 두었어도) 112에 무전으로 알리고 순찰을 이어 간다
          if (inp.card !== s.poi) {
            this.io.caption(this.radio(s.poi, inp.missionT), true);
            this.st = { k: "radio", until: inp.now + 3 };
          }
          return;
        }
        const qs = poiQuestions(this.map.pois[s.poi]);
        const right = qs[q]?.answer ?? 0;
        this.io.caption(`문항 ${q + 1}: ${qs[q]?.text} → ${qs[q]?.options[right] ?? ""}`);
        this.io.answer(s.poi, q, right);
        this.st = { k: "answer", poi: s.poi, next: inp.now + 1.8 };
        return;
      }
      case "radio":
        if (inp.now >= s.until) this.resume(inp, "보고를 마쳤습니다");
        return;
      case "return": {
        const rf = inp.seg ? this.labelRoof.get(inp.seg) : undefined;
        if (this.ret && rf !== undefined) this.ret.roofDone.add(rf);
        const k = this.newlySeen(inp);
        if (k !== null && !inp.onGround && inp.pos[2] > this.floor + 5)
          if (this.aim(inp, k, this.hold.get(k)?.tries ?? 0)) return;
        if (this.legDone(inp) && inp.onGround) this.st = { k: "landed", until: inp.now + 2 };
        return;
      }
      case "landed":
        // 착륙 판정(출발점에 내려앉음)이 상태에 들어올 때까지 잠깐 기다렸다가 디브리핑
        if (stats?.landed_home || inp.now >= s.until) {
          this.st = { k: "done" };
          this.io.finish(this.debrief(inp));
        }
        return;
      case "done":
        return;
    }
  }

  /** 보고·보류 뒤: 하던 다리의 남은 일만(귀환 중이면 귀환을 이어서) */
  private resume(inp: ReconPilotInput, why: string) {
    const last = this.legIdx;
    if (last === null) return this.startLeg(inp, 0);
    if (last === -1) return this.startReturn(inp, `${why} — 출발점으로 귀환을 이어 갑니다`);
    this.continueLeg(inp, why);
  }

  /** 비행 전 브리핑: 맡은 구역·경로·예상 시간·배터리 계획 */
  private briefing(alt: number) {
    const [sx, sy] = this.map.start;
    let t = alt / VERT + 10;
    let p: XYZ = [sx, sy, alt];
    const len = this.pathLen([sx, sy], [...this.legNodes.flat(), ...this.retNodes, { at: [sx, sy] }]);
    this.wps.forEach((w, i) => {
      t += this.legTime(p, i, true);
      p = w;
    });
    t += this.pathLen([p[0], p[1]], [...this.retNodes, { at: [sx, sy] }]) / CRUISE + (p[2] - this.floor) / VERT + 10;
    const use = Math.round(t * this.bingo.ratePerS());
    const area = this.map.area_name
      ? `오늘 맡은 구역은 ${this.map.area_name}(${this.map.brief ?? ""})입니다. 배터리 하나로 돕니다. `
      : "";
    const plan = this.o.observe
      ? `가는 길은 카메라로 길${this.sg.weave ? "과 양쪽 보도·건물 앞을 좌우로 나눠" : "을"} 훑고, ${
          this.patrolLine && this.sg.looks === "auto"
            ? "중점 지점 둘레 경로점에서는 한 바퀴 둘러봅니다"
            : "교차로에서는 네 갈래 길을 봅니다"
        }. 상황이 보이면 멈춰 확인한 뒤 보고합니다`
      : "이번에는 경로만 정확히 지나는 연습입니다";
    return (
      `비행 전 브리핑: ${area}순찰 경로점 ${this.wps.length}곳, 약 ${(len / 1000).toFixed(1)}km, 상황이 없으면 약 ${Math.max(1, Math.round(t / 60))}분(배터리 약 ${use}%). ` +
      `${plan}. 배터리는 귀환 기준 ${this.map.reserve_pct}%와 돌아갈 몫을 늘 남기고, 모자라면 관찰을 줄여 경로점부터 지납니다`
    );
  }

  /** 조종사 쪽 측정 기록(App이 착륙 뒤 판정 값과 합쳐 콘솔에 남긴다) */
  log(inp: { stats: PilotStats | null; missionT: number }): ReconPilotLog {
    const st = inp.stats;
    const held = [...this.hold.entries()].filter(([k]) => !st?.pois[k]?.found);
    const g = this.tickGaps.slice().sort((a, b) => a - b);
    const q = (f: number) =>
      g.length ? Math.round(g[Math.min(g.length - 1, Math.floor(g.length * f))] * 100) / 100 : 0;
    return {
      waypoints: `${st?.waypoints_done ?? 0}/${st?.waypoints_total ?? this.wps.length}`,
      minutes: Math.round((inp.missionT / 60) * 10) / 10,
      battery: Math.round(st?.battery_pct ?? 0),
      falseReports: st?.false_reports ?? 0,
      holds: held.map(([k, h]) => `${this.map.pois[k]?.name ?? k}:${h.reason}(${h.tries}번)`),
      landed: !!st?.landed_home,
      belowReserve: !!st?.below_reserve,
      seenDuring: this.seenDuring,
      tickMed: q(0.5),
      tickP90: q(0.9),
      strategy: this.sg,
    };
  }

  /** 착륙 뒤 짧은 디브리핑 */
  private debrief(inp: ReconPilotInput) {
    const st = inp.stats;
    const log = this.log(inp);
    const held = [...this.hold.entries()].filter(([k]) => !st?.pois[k]?.found);
    const found = st?.pois.filter((p) => p.found).length ?? this.reports;
    const holdTxt = held.length
      ? `보류 ${held.length}건(${[...new Set(held.map(([, h]) => h.reason))].join(", ")})`
      : "보류 없음";
    return (
      `착륙 — 디브리핑: 상황 ${found}건 보고, ${holdTxt}, 경로점 ${log.waypoints}, 오보 ${log.falseReports}번, ` +
      `배터리 ${log.battery}% 남김(귀환 기준 ${this.map.reserve_pct}%), 비행 ${mmss(inp.missionT)}. 데모를 마칩니다`
    );
  }
}

/** 점 p에서 꺾은선까지 거리 */
function lineDist(line: XY[], p: XY) {
  let d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, segDist(p, line[i], line[i + 1]));
  return d;
}
