// 실제 지형 바탕 시가지의 다니는 차: 실제 차도 중심선(꺾은선)을 따라 오른쪽 차로로 달린다(나뉜 차로는 그 방향으로만).
// 길 끝에 닿으면 그 끝에서 이어지는 길(크게 꺾이지 않는 쪽을 먼저)로 넘어가고, 갈 데가 없으면 양방향 길은 돌아 나오며
// 지도 가장자리의 일방 길은 다른 길 머리에서 다시 들어온다. 앞차·사건 차량(장애물)과 거리를 두고 멈춘다. 신호는 없다.
import { alongPolyline, polylineLength, type RealRoad, type XY } from "../scenario/realMap";
import type { CarKind, Obstacle } from "./traffic";

const CAR_KINDS: CarKind[] = ["sedan", "sedan", "sedan", "suv", "suv", "taxi", "van", "bus", "truck"];
/** 길 종류별로 한 차로 몇 m마다 한 대 */
const SPACING: Record<string, number> = {
  secondary: 30,
  secondary_link: 45,
  tertiary: 40,
  tertiary_link: 45,
  residential: 70,
  unclassified: 70,
};
const COLORS = ["white", "white", "white", "black", "gray", "silver", "silver", "blue", "red"];

export interface RoadCar {
  id: number;
  kind: CarKind;
  color: string;
  x: number;
  y: number;
  heading: number;
  /** 길 번호, 방향(+1 = 점 순서대로), 차로(오른쪽 끝 0), 진행 거리, 속도·바라는 속도 */
  road: number;
  dir: 1 | -1;
  lane: number;
  s: number;
  v: number;
  v0: number;
  half: number;
  stuck: number;
}

interface Lane {
  pts: XY[];
  len: number;
  w: number;
  oneway: boolean;
  lanes: number;
}

/** 작은 결정적 난수 */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RoadTraffic {
  readonly cars: RoadCar[] = [];
  private roads: Lane[];
  private r: () => number;
  /** 길마다 장애물(길 따라 거리 s, 옆 거리 lat, 반지름, 나타나는 시각) */
  private obs: { s: number; lat: number; r: number; from: number }[][];

  constructor(roads: RealRoad[], obstacles: Obstacle[], seed: number, maxCars = 600) {
    this.r = rng(seed);
    const drive = new Set(["secondary", "secondary_link", "tertiary", "tertiary_link", "residential", "unclassified"]);
    this.roads = roads.map((rd) => ({
      pts: drive.has(rd.cls) ? rd.pts : [],
      len: drive.has(rd.cls) ? polylineLength(rd.pts) : 0,
      w: rd.w,
      oneway: !!rd.oneway,
      lanes: Math.max(1, rd.oneway ? (rd.lanes ?? Math.round(rd.w / 3.4)) : Math.round(rd.w / 2 / 3.4)),
    }));
    // 장애물을 길마다 (길 따라 거리, 옆 거리)로
    this.obs = this.roads.map((rd) => {
      const out: { s: number; lat: number; r: number; from: number }[] = [];
      if (!rd.len) return out;
      for (const o of obstacles) {
        let acc = 0;
        for (let i = 0; i + 1 < rd.pts.length; i++) {
          const a = rd.pts[i];
          const b = rd.pts[i + 1];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
          const ux = (b[0] - a[0]) / l;
          const uy = (b[1] - a[1]) / l;
          const t = (o.x - a[0]) * ux + (o.y - a[1]) * uy;
          const lat = (o.x - a[0]) * uy - (o.y - a[1]) * ux; // 오른쪽 +
          if (t >= -1 && t <= l + 1 && Math.abs(lat) <= rd.w / 2 + 1) {
            out.push({ s: acc + t, lat, r: o.r, from: o.from });
            break;
          }
          acc += l;
        }
      }
      return out;
    });
    // 차: 한 차로 몇 m마다 한 대(큰길일수록 촘촘히, 송도 대로는 늘 차가 많다). 길마다 돌아가며 한 대씩 얹어 maxCars에서 멈추면
    // 어느 길이든 고르게 찬다
    const order = this.roads.map((_, i) => i).filter((i) => this.roads[i].len > 30);
    const want = order.map((ri) => {
      const rd = this.roads[ri];
      const per = SPACING[roads[ri].cls] ?? 70;
      return Math.max(1, Math.floor((rd.len / per) * rd.lanes * (rd.oneway ? 1 : 2)));
    });
    let id = 0;
    for (let pass = 0, more = true; more && this.cars.length < maxCars; pass++) {
      more = false;
      for (let k = 0; k < order.length; k++) {
        const ri = order[k];
        const rd = this.roads[ri];
        if (pass >= want[k]) continue;
        more = true;
        if (this.cars.length >= maxCars) break;
        const dir: 1 | -1 = rd.oneway || this.r() < 0.5 ? 1 : -1;
        const kind = CAR_KINDS[Math.floor(this.r() * CAR_KINDS.length)];
        const car: RoadCar = {
          id: id++,
          kind,
          color: kind === "bus" ? "green" : kind === "taxi" ? "orange" : COLORS[Math.floor(this.r() * COLORS.length)],
          x: 0,
          y: 0,
          heading: 0,
          road: ri,
          dir,
          lane: Math.floor(this.r() * rd.lanes),
          s: 5 + this.r() * Math.max(1, rd.len - 10),
          v: 0,
          v0: (kind === "bus" || kind === "truck" ? 9 : 11.5) + this.r() * 3,
          half: kind === "bus" ? 5.5 : kind === "truck" ? 3.4 : 2.4,
          stuck: 0,
        };
        if (this.cars.some((c) => c.road === ri && c.dir === dir && c.lane === car.lane && Math.abs(c.s - car.s) < 14))
          continue;
        car.v = car.v0 * 0.7;
        this.place(car);
        this.cars.push(car);
      }
    }
  }

  /** 진행 거리 s를 화면 자리로(오른쪽 차로) */
  private place(c: RoadCar) {
    const rd = this.roads[c.road];
    const at = alongPolyline(rd.pts, c.dir > 0 ? c.s : rd.len - c.s);
    const dx = at.dir[0] * c.dir;
    const dy = at.dir[1] * c.dir;
    // 오른쪽 법선(진행 방향 기준)
    const rx = dy;
    const ry = -dx;
    const laneW = rd.oneway ? rd.w / rd.lanes : rd.w / 2 / rd.lanes;
    const off = rd.oneway ? -rd.w / 2 + (rd.lanes - 1 - c.lane + 0.5) * laneW : (c.lane + 0.5) * laneW;
    c.x = at.p[0] + rx * off;
    c.y = at.p[1] + ry * off;
    c.heading = ((((Math.atan2(dx, dy) * 180) / Math.PI) % 360) + 360) % 360;
  }

  /** 길 끝에서 이어 갈 길: 끝점 12m 안에서 시작하는(양방향이면 어느 끝이든) 길, 덜 꺾이는 쪽을 자주 */
  private next(c: RoadCar): { road: number; dir: 1 | -1 } | null {
    const rd = this.roads[c.road];
    const end = c.dir > 0 ? rd.pts[rd.pts.length - 1] : rd.pts[0];
    const before = alongPolyline(rd.pts, c.dir > 0 ? rd.len - 1 : 1);
    const hx = before.dir[0] * c.dir;
    const hy = before.dir[1] * c.dir;
    const cands: { road: number; dir: 1 | -1; turn: number }[] = [];
    this.roads.forEach((o, i) => {
      if (!o.len || i === c.road) return;
      for (const dir of o.oneway ? ([1] as const) : ([1, -1] as const)) {
        const head = dir > 0 ? o.pts[0] : o.pts[o.pts.length - 1];
        if (Math.hypot(head[0] - end[0], head[1] - end[1]) > 12) continue;
        const a = alongPolyline(o.pts, dir > 0 ? 1 : o.len - 1);
        const turn = Math.acos(Math.max(-1, Math.min(1, hx * a.dir[0] * dir + hy * a.dir[1] * dir)));
        if (turn > 2.4) continue; // 유턴 아님
        cands.push({ road: i, dir, turn });
      }
    });
    if (!cands.length) return null;
    // 곧장 가는 길을 더 자주
    const w = cands.map((k) => 1.5 - k.turn / 2.4);
    let x = this.r() * w.reduce((s, v) => s + v, 0);
    for (let i = 0; i < cands.length; i++) {
      x -= w[i];
      if (x <= 0) return cands[i];
    }
    return cands[cands.length - 1];
  }

  step(_t: number, dt: number, missionT: number) {
    // 같은 길·방향·차로끼리 묶어 앞차를 찾는다(차가 수백 대라 모두 견주면 느리다)
    const lanes = new Map<number, RoadCar[]>();
    const key = (c: RoadCar) => (c.road * 2 + (c.dir > 0 ? 1 : 0)) * 16 + c.lane;
    for (const c of this.cars) {
      const k = key(c);
      const l = lanes.get(k);
      if (l) l.push(c);
      else lanes.set(k, [c]);
    }
    for (const c of this.cars) {
      const rd = this.roads[c.road];
      // 앞을 막는 것: 같은 길·방향·차로의 앞차, 같은 차로 안의 장애물
      let gap = Infinity;
      for (const o of lanes.get(key(c)) ?? []) {
        if (o === c || o.road !== c.road || o.dir !== c.dir || o.lane !== c.lane) continue;
        const d = o.s - c.s;
        if (d > 0 && d < gap) gap = d - o.half - c.half;
      }
      const laneW = rd.oneway ? rd.w / rd.lanes : rd.w / 2 / rd.lanes;
      const off = rd.oneway ? -rd.w / 2 + (rd.lanes - 1 - c.lane + 0.5) * laneW : (c.lane + 0.5) * laneW;
      for (const ob of this.obs[c.road]) {
        if (missionT < ob.from) continue;
        // 장애물 옆 거리(길 점 순서 기준 오른쪽 +)를 진행 방향 기준으로
        const lat = ob.lat * c.dir;
        if (Math.abs(lat - off) > laneW / 2 + ob.r) continue;
        const s = c.dir > 0 ? ob.s : rd.len - ob.s;
        const d = s - c.s;
        if (d > 0 && d - ob.r - c.half < gap) gap = d - ob.r - c.half;
      }
      const want = gap < 3 ? 0 : Math.min(c.v0, (gap - 3) * 0.9);
      c.v += Math.max(-6 * dt, Math.min(2.5 * dt, want - c.v));
      if (c.v < 0) c.v = 0;
      c.stuck = c.v < 0.2 ? c.stuck + dt : 0;
      c.s += c.v * dt;
      // 오래 막혀 있으면(사고 현장 등) 양방향 길은 돌아 나간다
      if (c.stuck > 20 && !rd.oneway) {
        c.dir = c.dir > 0 ? -1 : 1;
        c.s = rd.len - c.s;
        c.stuck = 0;
      }
      if (c.s >= rd.len) {
        const nx = this.next(c);
        if (nx) {
          c.s -= rd.len;
          c.road = nx.road;
          c.dir = nx.dir;
          c.lane = Math.min(c.lane, this.roads[nx.road].lanes - 1);
        } else if (!rd.oneway) {
          c.dir = c.dir > 0 ? -1 : 1;
          c.s = 0;
        } else {
          // 지도 가장자리: 다른 길 머리에서 다시 들어온다
          const starts = this.roads.map((_, i) => i).filter((i) => this.roads[i].len > 60 && i !== c.road);
          c.road = starts[Math.floor(this.r() * starts.length)] ?? c.road;
          c.dir = this.roads[c.road].oneway ? 1 : this.r() < 0.5 ? 1 : -1;
          c.s = 0;
          c.lane = Math.min(c.lane, this.roads[c.road].lanes - 1);
        }
      }
      this.place(c);
    }
  }

  stopLines(): [number, number, number, number][] {
    return [];
  }
  signalHeads(): { pole: XY; head: XY; facing: number; j: number; nsAxis: boolean }[] {
    return [];
  }
}
