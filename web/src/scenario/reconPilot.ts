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
import { floorAt, pathPos, poiQuestions, type ReconMap } from "../scene/reconfield";
import { pointInPolygon, segPolygonDist, segmentHitsPrism } from "./realMap";
import type { ReconStats } from "../sim/protocol";
import { BingoMeter } from "./bingo";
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
const DIRS = [
  { deg: 0, name: "북쪽" },
  { deg: 90, name: "동쪽" },
  { deg: 180, name: "남쪽" },
  { deg: 270, name: "서쪽" },
];

const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
/** 줌별 세로 반화각(도) */
const vHalf = (zoom: number) => deg(Math.atan(Math.tan(rad(VFOV / 2)) / zoom));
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
  stats: ReconStats | null;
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
}

/** 다리 안의 일: 경로점으로 가기 → 관찰 높이 맞추기 → 한 갈래씩 보기 */
type Step = { k: "go" } | { k: "settle" } | { k: "look"; deg: number; name: string };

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
  | { k: "answer"; poi: number; next: number }
  | { k: "radio"; until: number }
  | { k: "return" }
  | { k: "landed"; until: number }
  | { k: "done" };

/** 측정용 한 줄 기록(콘솔): 데모가 끝날 때 */
export interface ReconPilotLog {
  found: number;
  happened: number;
  waypoints: string;
  minutes: number;
  battery: number;
  falseReports: number;
  holds: string[];
  landed: boolean;
  belowReserve: boolean;
  pass: boolean;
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
  /** 지금 다리의 일 목록, 어디까지 했는지(구간 이름으로 따라간다), 관찰을 줄였는지 */
  private leg: { i: number; steps: Step[]; at: number; light: boolean } | null = null;
  private labelStep = new Map<string, number>();
  private bingo: BingoMeter;
  private sweepSaid = false;
  private lightSaid = false;
  private reports = 0;

  constructor(
    private map: ReconMap,
    private io: ReconPilotIO,
    private o: ReconPilotOptions,
  ) {
    this.floor = floorAt(map.buildings, map.start[0], map.start[1], map.footprints);
    this.wps = map.waypoints.slice(0, o.legs ?? map.waypoints.length) as XYZ[];
    // 측정 전 기본 소모: 제자리 약 200W(400mm급 쿼드) → %/초
    this.bingo = new BingoMeter(200 / 36 / Math.max(1, map.battery_wh));
  }

  get state() {
    return this.st.k;
  }

  /** 한 번이라도 자동 비행을 보냈는지(그 뒤에 데모가 꺼지면 데모가 끝난 것) */
  get flying() {
    return this.sent;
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

  // ── 시간·배터리 셈 ──

  /** 집(출발점 옥상)까지 돌아가는 데 드는 배터리(%) */
  private needHome(p: XY, alt: number) {
    const [sx, sy] = this.map.start;
    const climb = Math.max(0, this.safeAlt(p, [sx, sy]) - alt);
    return this.bingo.needPct({
      distM: Math.hypot(p[0] - sx, p[1] - sy),
      heightM: Math.max(alt, this.floor + 15) - this.floor + climb,
      cruiseMps: CRUISE,
      descentMps: VERT,
    });
  }

  /** 다리 하나에 걸리는 시간(초) 어림: 가속·기수 4초 + 거리 ÷ 순항 + 높이 맞추기 + 네 갈래 보기 */
  private legTime(from: XYZ, w: XYZ, looks: boolean) {
    const d = Math.hypot(w[0] - from[0], w[1] - from[1]);
    const dz = Math.max(0, Math.abs(from[2] - w[2]) - HOLD_M);
    return 4 + d / CRUISE + dz / VERT + (looks && this.o.observe ? 4 * 5.5 : 1);
  }

  /** 다리 i부터 끝까지 걸리는 시간(초) */
  private restTime(i: number, from: XYZ, looks: boolean) {
    let t = 0;
    let p = from;
    for (let j = i; j < this.wps.length; j++) {
      t += this.legTime(p, this.wps[j], looks);
      p = this.wps[j];
    }
    return t;
  }

  // ── 다리(경로점 하나) ──

  /** 경로점 위에서 볼 갈래: 도착할 때 기수에서 가까운 쪽부터 시계 방향으로(짧게 돌기) */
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

  /** 지금 다리의 from번째 일부터 끝까지의 동작(구간 이름 → 일 번호를 적어 두어 끊겨도 남은 일만 다시 보낸다) */
  private legOps(inp: ReconPilotInput, from: number): Op[] {
    const lg = this.leg!;
    const w = this.wps[lg.i];
    const [x, y] = inp.pos;
    let z = inp.pos[2];
    this.labelStep.clear();
    const ops: Op[] = [];
    const tag = (k: number, o: Op) => {
      if (typeof o.label === "string") this.labelStep.set(o.label, k);
      ops.push(o);
    };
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
        // 경로점 높이 ±4m 안이면 지금 높이 그대로, 가는 길 위 건물보다는 높게
        const alt = Math.max(clamp(z, w[2] - HOLD_M, w[2] + HOLD_M), this.safeAlt([x, y], [w[0], w[1]]));
        const c = this.sweepCam(alt);
        ops.push({ op: "camera", pitch: c.pitch, zoom: c.zoom, thermal: this.o.thermal });
        if (alt > z + 0.5) tag(k, { op: "alt", z: alt, label: "가는 길의 건물보다 높이 상승" });
        tag(k, {
          op: "fly",
          to: [w[0], w[1], alt],
          speed: CRUISE,
          label: `순찰 경로점 ${lg.i + 1}(${this.map.waypoint_names?.[lg.i] ?? "교차로 상공 관찰 지점"})으로 · 길 따라 훑기`,
        });
        z = alt;
      } else if (s.k === "settle") {
        const alt = clamp(z, w[2] - HOLD_M, w[2] + HOLD_M);
        if (Math.abs(alt - z) > 0.5)
          tag(k, { op: "alt", z: alt, label: `관찰 높이 ${alt}m(경로점 ${w[2]}m ±${HOLD_M}m 안)` });
        z = alt;
      } else for (const o of this.lookOps(z, s)) tag(k, o);
    }
    if (!lg.steps.some((s) => s.k === "look")) ops.push({ op: "hover", s: 1, label: "경로점 통과" });
    ops.push(this.wait());
    return ops;
  }

  private startLeg(inp: ReconPilotInput, i: number) {
    const w = this.wps[i];
    const [x, y, z] = inp.pos;
    // 빙고: 남은 순찰을 다 하고(또는 관찰을 줄이고) 집까지 돌아가 예비량을 남길 수 있나
    const pct = inp.stats?.battery_pct ?? 100;
    const last = this.wps[this.wps.length - 1];
    const needLast = this.needHome([last[0], last[1]], last[2]);
    const reserve = this.map.reserve_pct;
    let light = !this.o.observe;
    if (this.o.observe && !this.bingo.canAfford(pct, reserve, needLast, this.restTime(i, inp.pos, true))) {
      const okLight = this.bingo.canAfford(pct, reserve, needLast, this.restTime(i, inp.pos, false));
      const okNext = this.bingo.canAfford(
        pct,
        reserve,
        this.needHome([w[0], w[1]], w[2]),
        this.legTime(inp.pos, w, false),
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
          `배터리 ${Math.round(pct)}% — 여유가 줄어 남은 교차로에서는 길 훑기만 하고 경로점부터 지납니다`,
          true,
        );
      }
    }
    const arrive = Math.hypot(w[0] - x, w[1] - y) > 2 ? deg(Math.atan2(w[0] - x, w[1] - y)) : inp.heading;
    this.leg = {
      i,
      light,
      at: 0,
      steps: [{ k: "go" }, { k: "settle" }, ...(light ? [] : this.lookSteps(arrive))],
    };
    this.st = { k: "leg", i };
    this.legIdx = i;
    const alt = Math.max(clamp(z, w[2] - HOLD_M, w[2] + HOLD_M), this.safeAlt([x, y], [w[0], w[1]]));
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
          : `이동할 때는 카메라를 길 가운데 앞 20m에 두고 훑습니다(짐벌 ${c.pitch}°·줌 ${c.zoom}×, 화면 끝까지 식별 거리 안). 교차로에서는 네 갈래 길을 멀리까지 봅니다`,
        true,
      );
    }
    this.send(inp, this.legOps(inp, 0));
  }

  /** 보고를 마친 뒤: 하던 다리의 남은 일만 이어서 */
  private continueLeg(inp: ReconPilotInput, why: string) {
    const lg = this.leg;
    if (!lg) return this.startLeg(inp, 0);
    this.st = { k: "leg", i: lg.i };
    this.legIdx = lg.i;
    const rest = lg.steps.slice(lg.at).filter((s): s is Step & { k: "look" } => s.k === "look");
    const what =
      lg.at === 0
        ? "가던 길을 마저 훑으며 갑니다"
        : rest.length
          ? `남은 일: ${rest.map((s) => s.name).join("·")} 길 보기`
          : "남은 일 없음";
    this.io.caption(`${why} — 순찰 경로점 ${lg.i + 1}/${this.wps.length}, 하던 일을 이어 갑니다(${what})`);
    this.send(inp, this.legOps(inp, lg.at));
  }

  private startReturn(inp: ReconPilotInput, why: string) {
    this.st = { k: "return" };
    this.legIdx = -1;
    const [x, y] = this.map.start;
    // 귀환 높이: 지금 높이, 옥상 위 15m, 돌아가는 길 위 건물 + 10m 중 가장 높게
    const alt = Math.max(inp.pos[2], this.floor + 15, this.safeAlt([inp.pos[0], inp.pos[1]], [x, y]));
    const c = this.sweepCam(alt);
    this.io.caption(why, true);
    this.send(inp, [
      { op: "camera", pitch: c.pitch, zoom: c.zoom, thermal: this.o.thermal },
      ...(alt > inp.pos[2] + 0.5 ? [{ op: "alt", z: alt, label: "귀환 고도" }] : []),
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

  /** 지금 자리에서 보이는, 아직 보고하지 않은 상황(보류한 것은 시간이 지나 다시 보이면 2번까지 다시) */
  private newlySeen(inp: ReconPilotInput): number | null {
    const st = inp.stats;
    if (!st || !this.o.observe) return null;
    for (const k of st.visible ?? []) {
      if (st.pois[k]?.found) continue;
      // 움직이는 대상은 빗나가면 오보가 되므로, 오보가 이미 2번이면 쏘지 않는다(허용 3번)
      if (this.moving(k) && (st.false_reports ?? 0) >= 2) continue;
      const h = this.hold.get(k);
      if (!h) return k;
      // 움직이는 차는 곧 다시 겨눌 수 있다(멈춰 있는 상황은 자리를 옮기거나 다른 각도에서 다시)
      const cool = this.moving(k) ? 4 : 10;
      if (h.tries <= MAX_RETRY && inp.missionT - h.t > cool) return k;
    }
    return null;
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

  /** 조준을 시작했으면 true(움직이는 차는 지금 쏠 수 없으면 false) */
  private aim(inp: ReconPilotInput, poi: number, tries: number): boolean {
    if (this.moving(poi)) return this.aimMoving(inp, poi, tries);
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
      { op: "hover", s: look, label: "확인: 무엇인지·몇인지 살핌" },
      { op: "report", label: "🎯 발견 보고(F)" },
      this.wait(),
    ]);
    return true;
  }

  /**
   * 움직이는 차: 바로 쏘면 기수·짐벌이 도는 사이 차가 지나가 오보가 된다. 화면에 보이는 진행 방향으로 몇 초(4초 이하) 앞 길에
   * 조준점을 두고, 기수를 돌린 뒤 차가 그 자리에 올 때까지 기다렸다가 보고한다(기다리는 시간은 자동 비행 안에서 재어 정확하다).
   * 차는 교차로에서 돌 수 있으니 다음 교차로(지도) 앞까지만 내다본다. 차가 교차로 안에 있으면 지나갈 때까지 쏘지 않는다.
   * 길을 미리 알지 않는다. 쏠 수 없으면 false(순찰을 이어 가다 다시 본다).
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
        `${again}빠르게 움직이는 차 — 바로 쏘지 않고, 보이는 진행 방향 ${Math.round(v * lead)}m 앞 길(다음 교차로 전)에 조준점을 두고 차가 들어오는 순간 보고합니다(짐벌 ${pitch}°·줌 ${zoom}×, 넓은 화면)`,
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
    const falseInc = (stats.false_reports ?? 0) > s.fr;
    const seen = (stats.visible ?? []).includes(s.poi);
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
    const s = this.st;
    const stats = inp.stats;
    if (stats) this.bingo.feed(inp.missionT, stats.battery_pct, !inp.onGround);
    if (inp.crashed && s.k !== "done") {
      this.st = { k: "done" };
      this.io.finish("기체가 부딪혀 데모를 멈춥니다");
      return;
    }
    // 빙고(비상): 지금 자리에서 집까지 돌아갈 몫 + 예비가 겨우 남으면(관찰·조준 중이어도) 돌아간다
    if ((s.k === "leg" || s.k === "aim" || s.k === "move") && stats && !inp.onGround) {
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
        const k = this.newlySeen(inp);
        if (k !== null && this.aim(inp, k, this.hold.get(k)?.tries ?? 0)) return;
        if (this.legDone(inp)) {
          if (s.i + 1 < this.wps.length) this.startLeg(inp, s.i + 1);
          else this.startReturn(inp, "순찰 경로점을 모두 돌았습니다 — 출발점으로 귀환");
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

  /** 비행 전 브리핑: 경로·예상 시간·배터리 계획 */
  private briefing(alt: number) {
    const [sx, sy] = this.map.start;
    let len = 0;
    let t = alt / VERT + 10;
    let p: XYZ = [sx, sy, alt];
    for (const w of this.wps) {
      len += Math.hypot(w[0] - p[0], w[1] - p[1]);
      t += this.legTime(p, w, true);
      p = w;
    }
    const home = Math.hypot(p[0] - sx, p[1] - sy);
    len += home;
    t += home / CRUISE + (p[2] - this.floor) / VERT + 10;
    const use = Math.round(t * this.bingo.ratePerS());
    const plan = this.o.observe
      ? "가는 길은 카메라로 길을 훑고, 교차로에서는 네 갈래 길을 봅니다. 상황이 보이면 멈춰 확인한 뒤 보고합니다"
      : "이번에는 경로만 정확히 지나는 연습입니다";
    return (
      `비행 전 브리핑: 순찰 경로점 ${this.wps.length}곳, 약 ${(len / 1000).toFixed(1)}km, 상황이 없으면 약 ${Math.max(1, Math.round(t / 60))}분(배터리 약 ${use}%). ` +
      `${plan}. 배터리는 귀환 기준 ${this.map.reserve_pct}%와 돌아갈 몫을 늘 남기고, 모자라면 관찰을 줄여 경로점부터 지납니다`
    );
  }

  /** 착륙 뒤 짧은 디브리핑(측정용 한 줄 기록도 콘솔에 남긴다) */
  private debrief(inp: ReconPilotInput) {
    const st = inp.stats;
    const held = [...this.hold.entries()].filter(([k]) => !st?.pois[k]?.found);
    const log: ReconPilotLog = {
      found: st?.found_n ?? this.reports,
      happened: st?.happened_n ?? 0,
      waypoints: `${st?.waypoints_done ?? 0}/${st?.waypoints_total ?? this.wps.length}`,
      minutes: Math.round((inp.missionT / 60) * 10) / 10,
      battery: Math.round(st?.battery_pct ?? 0),
      falseReports: st?.false_reports ?? 0,
      holds: held.map(([k, h]) => `${this.map.pois[k]?.name ?? k}:${h.reason}(${h.tries}번)`),
      landed: !!st?.landed_home,
      belowReserve: !!st?.below_reserve,
      pass: !!st?.pass,
    };
    console.info(`[recon-demo] ${JSON.stringify(log)}`);
    const holdTxt = held.length
      ? `보류 ${held.length}건(${[...new Set(held.map(([, h]) => h.reason))].join(", ")})`
      : "보류 없음";
    const qa = st?.questions_n ? `, 문항 ${st.correct_n ?? 0}/${st.questions_n} 맞음` : "";
    return (
      `착륙 — 디브리핑: 상황 ${log.found}건 보고${qa}, ${holdTxt}, 경로점 ${log.waypoints}, 오보 ${log.falseReports}번, ` +
      `배터리 ${log.battery}% 남김(귀환 기준 ${this.map.reserve_pct}%), 비행 ${mmss(inp.missionT)}. 데모를 마칩니다`
    );
  }
}
