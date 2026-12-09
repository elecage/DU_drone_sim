// 정찰 시가지 교통(화면용 계산, 렌더링과 분리): 교차로를 잇는 도로망을 따라 차가 달린다.
//  - 오른쪽 통행. 차로는 가운데선 쪽부터 0번(1차로). 좌회전은 1차로에서, 우회전은 맨 바깥 차로에서, 직진은 아무 차로.
//  - 교차로마다 한국식 신호: 남북 직진(녹색) → 남북 좌회전(화살표) → 동서 직진 → 동서 좌회전, 사이마다 황색.
//    우회전은 신호와 상관없이 천천히(서행) 돈다. 빨간불·황색이면 정지선 앞에 멈춘다(차 앞이 정지선을 넘지 않게).
//  - 앞차와 간격을 두고 따라가고, 나갈 차로 끝이 막혀 있으면 교차로에 들어가지 않는다(꼬리물기 금지).
//  - 사고 차량·잔해 같은 장애물이 차로를 막으면 옆 차로가 비었을 때 비켜 가고, 아니면 그 뒤에 멈춰 선다.
//    장애물이 교차로 안이면 그 장애물을 지나는 움직임(직진·회전)은 하지 않고, 갈 수 있는 쪽으로 돌아간다.
//  - 한 차로 길에서는 비보호 좌회전(녹색에 마주 오는 차가 없을 때)도 한다. 우회전은 들어갈 길로 오는 차에 양보한다.
//  - 장애물로 모든 차로가 막힌 길(정체 줄 등)에는 들어가지 않고, 이미 그 안에서 막힌 차는 유턴해 돌아 나온다.
//  - 늦게 일어난 상황의 장애물이 생기는 자리에 있던 차는 다른 곳으로 옮긴다(겹쳐 보이지 않게).
//  - 시가지 밖으로 나간 차는 다른 들어오는 길에서 다시 들어온다(차 수 유지).

type XY = [number, number];

export type CarKind = "sedan" | "suv" | "taxi" | "van" | "bus" | "truck";

/** 차 길이(m)·폭(m)·바라는 속도 배율 */
export const CAR_DIM: Record<CarKind, { L: number; W: number; speed: number }> = {
  sedan: { L: 4.7, W: 1.85, speed: 1 },
  suv: { L: 4.8, W: 1.95, speed: 1 },
  taxi: { L: 4.8, W: 1.85, speed: 1.05 },
  van: { L: 5.1, W: 1.9, speed: 0.95 },
  bus: { L: 11.0, W: 2.5, speed: 0.8 },
  truck: { L: 6.8, W: 2.2, speed: 0.85 },
};

export interface Road {
  /** 길 가운데선 좌표(남북 길이면 x, 동서 길이면 y), 차도 폭, 한 방향 차로 수 */
  at: number;
  width: number;
  lanes: number;
}

export interface TrafficNet {
  /** 남북 길(서쪽부터), 동서 길(남쪽부터) */
  ns: Road[];
  ew: Road[];
  /** 동서 길이 이어진 x 범위, 남북 길이 이어진 북쪽 끝 y(남쪽 끝은 맨 아래 동서 길) */
  x0: number;
  x1: number;
  y1: number;
}

/** 차로를 막는 장애물(원): 이 시각(임무 시간)부터 */
export interface Obstacle {
  x: number;
  y: number;
  r: number;
  from: number;
}

interface Link {
  id: number;
  /** 시작·끝 점(교차로 가운데 또는 시가지 끝), 방향(단위 벡터) */
  a: XY;
  b: XY;
  d: XY;
  len: number;
  lanes: number;
  laneW: number;
  /** 들어오는 쪽 교차로(없으면 -1)·나가는 쪽 교차로(없으면 -1, 시가지 밖으로 나감) */
  ja: number;
  jb: number;
  /** 차가 다니는 구간: 앞 교차로를 벗어난 곳(sIn) ~ 정지선(sStop) */
  sIn: number;
  sStop: number;
  /** 이 길이 남북 축인지 */
  nsAxis: boolean;
}

type Turn = "S" | "L" | "R" | "U";

interface Move {
  from: Link;
  to: Link;
  turn: Turn;
  inLane: number;
  outLane: number;
  /** 교차로를 지나는 길(점들)과 길이 */
  pts: XY[];
  len: number;
  /** 나간 길에서 이어 갈 진행 거리(보통 to.sIn, 길 가운데 유턴이면 그 자리) */
  outS: number;
}

export interface Car {
  id: number;
  kind: CarKind;
  color: string;
  /** 지금 위치·기수(북 0, 시계 방향 도) — 화면이 읽는다 */
  x: number;
  y: number;
  heading: number;
  half: number;
  v: number;
  v0: number;
  link: Link;
  lane: number;
  /** 길 위 진행 거리(교차로 안이면 move 길 위 거리) */
  s: number;
  /** 다음 교차로에서 할 움직임(길에 들어설 때 정함) */
  next: Move | null;
  /** 교차로를 지나는 중이면 그 움직임 */
  move: Move | null;
  /** 차로 바꾸는 중: 옆으로 옮겨 가는 몫(0~1)과 원래 차로 */
  shift: number;
  fromLane: number;
  /** 갈 데가 없어 멈춘 채 지난 시간(유턴 판단) */
  stuckT: number;
  /** 신호는 되는데 나갈 길이 차서 정지선에서 기다린 시간(다른 길로 바꿈) */
  holdT: number;
}

/** 작은 결정적 난수(mulberry32) */
function rng(seed: number) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f,
    pick: <T>(xs: T[]) => xs[Math.floor(f() * xs.length)],
    range: (lo: number, hi: number) => lo + (hi - lo) * f(),
  };
}

/** 신호(교차로·시각): 남북·동서 각각 직진 녹색/황색/빨강, 좌회전 화살표 */
export interface SignalLights {
  green: boolean;
  yellow: boolean;
  red: boolean;
  arrow: boolean;
}

/** 신호 주기(초): 남북 직진 18 → 황 3 → 남북 좌회전 8 → 황 3 → 동서 직진 18 → 황 3 → 동서 좌회전 8 → 황 3 */
export const SIGNAL_CYCLE_S = 64;
const PHASES: {
  ns: "go" | "left" | "yellowGo" | "yellowLeft" | "stop";
  ew: (typeof PHASES)[number]["ns"];
  dur: number;
}[] = [
  { ns: "go", ew: "stop", dur: 18 },
  { ns: "yellowGo", ew: "stop", dur: 3 },
  { ns: "left", ew: "stop", dur: 8 },
  { ns: "yellowLeft", ew: "stop", dur: 3 },
  { ns: "stop", ew: "go", dur: 18 },
  { ns: "stop", ew: "yellowGo", dur: 3 },
  { ns: "stop", ew: "left", dur: 8 },
  { ns: "stop", ew: "yellowLeft", dur: 3 },
];

/** 교차로 j의 지금 신호 단계(남북 nsAxis=true, 동서 false). 교차로마다 조금씩 어긋난다 */
function phaseOf(j: number, nsAxis: boolean, t: number) {
  let ph = (((t + j * 9) % SIGNAL_CYCLE_S) + SIGNAL_CYCLE_S) % SIGNAL_CYCLE_S;
  for (const p of PHASES) {
    if (ph < p.dur) return nsAxis ? p.ns : p.ew;
    ph -= p.dur;
  }
  return "stop" as const;
}

export function signalLights(j: number, nsAxis: boolean, t: number): SignalLights {
  const p = phaseOf(j, nsAxis, t);
  return {
    green: p === "go",
    yellow: p === "yellowGo" || p === "yellowLeft",
    red: p === "stop" || p === "left" || p === "yellowLeft",
    arrow: p === "left",
  };
}

/** 이 움직임이 지금 신호로 교차로에 들어가도 되는지 */
function mayGo(m: Move, t: number) {
  if (m.from.jb < 0) return true;
  if (m.turn === "R") return true; // 우회전: 신호와 상관없이 서행(양보는 따로)
  const p = phaseOf(m.from.jb, m.from.nsAxis, t);
  return m.turn === "S" ? p === "go" : p === "left";
}

/** 녹색 신호에 마주 오는 차가 없으면 할 수 있는 비보호 좌회전·유턴(한 차로 길) */
function mayGoUnprotected(m: Move, t: number) {
  if (m.from.jb < 0 || (m.turn !== "L" && m.turn !== "U") || m.from.lanes > 1) return false;
  return phaseOf(m.from.jb, m.from.nsAxis, t) === "go";
}

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const add = (a: XY, b: XY): XY => [a[0] + b[0], a[1] + b[1]];
const mul = (a: XY, k: number): XY => [a[0] * k, a[1] * k];
const len2 = (a: XY) => Math.hypot(a[0], a[1]);

export class Traffic {
  readonly links: Link[] = [];
  readonly cars: Car[] = [];
  /** 교차로 가운데·크기 [x, y, 동서 폭, 남북 폭] */
  readonly junctions: [number, number, number, number][] = [];
  private moves = new Map<string, Move>();
  private r: ReturnType<typeof rng>;
  private entries: Link[] = [];
  private t = 0;
  /** 지금 있는 장애물 수(바뀌면 막힌 길을 다시 계산) */
  private activeN = -1;
  /** 모든 차로가 막혔거나, 끝 교차로에서 갈 곳이 없는 길 */
  private dead = new Set<Link>();

  constructor(
    net: TrafficNet,
    private obstacles: Obstacle[],
    seed: number,
    /** 한 차로 몇 m마다 한 대(큰길·작은길) */
    density = { big: 16, small: 46 },
  ) {
    this.r = rng(seed ^ 0x7a1f);
    const { ns, ew } = net;
    ns.forEach((rx) => ew.forEach((ry) => this.junctions.push([rx.at, ry.at, rx.width, ry.width])));
    const J = (i: number, j: number) => i * ew.length + j;
    const mk = (a: XY, b: XY, road: Road, ja: number, jb: number, nsAxis: boolean) => {
      const v = sub(b, a);
      const L = len2(v);
      const d: XY = [v[0] / L, v[1] / L];
      // 앞·뒤 교차로의 길 방향 반폭 + 횡단보도(3m)·여유 → 차가 다니는 구간, 정지선은 횡단보도 바로 앞
      const half = (j: number) => {
        if (j < 0) return 0;
        const [, , w, h] = this.junctions[j];
        return (nsAxis ? h : w) / 2;
      };
      const sIn = ja < 0 ? 0 : half(ja) + 4;
      const sStop = jb < 0 ? L : L - half(jb) - 4.6;
      const link: Link = {
        id: this.links.length,
        a,
        b,
        d,
        len: L,
        lanes: road.lanes,
        laneW: road.width / 2 / road.lanes,
        ja,
        jb,
        sIn,
        sStop,
        nsAxis,
      };
      this.links.push(link);
      if (ja < 0) this.entries.push(link);
      return link;
    };
    // 동서 길: 서쪽 끝 ↔ 교차로들 ↔ 동쪽 끝, 양방향
    ew.forEach((ry, j) => {
      const pts: { p: XY; jn: number }[] = [
        { p: [net.x0, ry.at], jn: -1 },
        ...ns.map((rx, i) => ({ p: [rx.at, ry.at] as XY, jn: J(i, j) })),
        { p: [net.x1, ry.at], jn: -1 },
      ];
      for (let k = 0; k + 1 < pts.length; k++) {
        mk(pts[k].p, pts[k + 1].p, ry, pts[k].jn, pts[k + 1].jn, false);
        mk(pts[k + 1].p, pts[k].p, ry, pts[k + 1].jn, pts[k].jn, false);
      }
    });
    // 남북 길: 맨 아래 동서 길 교차로 ↔ … ↔ 북쪽 끝
    ns.forEach((rx, i) => {
      const pts: { p: XY; jn: number }[] = [
        ...ew.map((ry, j) => ({ p: [rx.at, ry.at] as XY, jn: J(i, j) })),
        { p: [rx.at, net.y1], jn: -1 },
      ];
      for (let k = 0; k + 1 < pts.length; k++) {
        mk(pts[k].p, pts[k + 1].p, rx, pts[k].jn, pts[k + 1].jn, true);
        mk(pts[k + 1].p, pts[k].p, rx, pts[k + 1].jn, pts[k].jn, true);
      }
    });
    // 처음 차 배치
    const kinds: [CarKind, number][] = [
      ["sedan", 0.46],
      ["suv", 0.2],
      ["taxi", 0.1],
      ["van", 0.08],
      ["truck", 0.08],
      ["bus", 0.08],
    ];
    const pickKind = () => {
      let u = this.r.f();
      for (const [k, p] of kinds) if ((u -= p) <= 0) return k;
      return "sedan" as CarKind;
    };
    const colors = ["white", "white", "white", "black", "gray", "silver", "silver", "blue", "red"];
    this.markDead();
    for (const link of this.links) {
      if (this.dead.has(link)) continue; // 막힌 길(사고·정체)에는 처음부터 놓지 않는다
      const gap = link.lanes >= 3 ? density.big : density.small;
      for (let lane = 0; lane < link.lanes; lane++) {
        for (let s = link.sIn + this.r.range(0, gap); s < link.sStop - 3; s += gap * this.r.range(0.7, 1.3)) {
          // 버스는 큰길에만
          let kind = pickKind();
          if (link.lanes < 2 && kind === "bus") kind = "sedan";
          const dim = CAR_DIM[kind];
          // 차 앞(버스·트럭은 길다)이 정지선을 넘지 않게
          if (s + dim.L / 2 > link.sStop - 1) continue;
          const p = this.lanePos(link, lane, s);
          if (this.blockedAt(p, dim.L / 2 + 2, 0)) continue;
          const car: Car = {
            id: this.cars.length,
            kind,
            color: kind === "taxi" ? "orange" : kind === "bus" ? this.r.pick(["green", "blue"]) : this.r.pick(colors),
            x: p[0],
            y: p[1],
            heading: headingOf(link.d),
            half: dim.L / 2,
            v: 0,
            v0: (link.lanes >= 3 ? this.r.range(11, 14) : this.r.range(7, 9.5)) * dim.speed,
            link,
            lane,
            s,
            next: null,
            move: null,
            shift: 1,
            fromLane: lane,
            stuckT: 0,
            holdT: 0,
          };
          // 정지선 가까이 놓인 차는 서 있는 채로 시작(처음부터 신호를 넘지 않게)
          car.v = s > link.sStop - 16 ? 0 : Math.min(car.v0, vmaxOf(link)) * 0.6;
          car.next = this.chooseMove(car);
          this.cars.push(car);
          s += dim.L;
        }
      }
    }
  }

  /** 차로 lane의 진행 거리 s 지점(오른쪽 통행: 진행 방향 오른쪽이 바깥) */
  lanePos(link: Link, lane: number, s: number): XY {
    const right: XY = [link.d[1], -link.d[0]];
    // 1차로 이면도로는 가장자리에 주차한 차를 비켜 가운데선 쪽으로 난다(차로 폭의 30%)
    const off = link.lanes === 1 ? 0.3 * link.laneW : (lane + 0.5) * link.laneW;
    return add(add(link.a, mul(link.d, s)), mul(right, off));
  }

  private obstacleActive(o: Obstacle) {
    return this.t >= o.from;
  }

  /** 점 p 둘레 rad 안에 (지금 있는) 장애물이 있는지 */
  private blockedAt(p: XY, rad: number, extra = 0) {
    return this.obstacles.some((o) => this.obstacleActive(o) && Math.hypot(o.x - p[0], o.y - p[1]) < o.r + rad + extra);
  }

  /** 길 끝 교차로에서 할 수 있는 움직임 */
  private movesAt(link: Link, lane: number, uturn = false): Move[] {
    if (link.jb < 0) return [];
    const out: Move[] = [];
    for (const to of this.links) {
      if (to.ja !== link.jb) continue;
      if (to.jb === link.ja) {
        // 유턴: 다른 길이 모두 막혔을 때만, 1차로에서
        if (uturn && lane === 0 && to.jb >= 0) out.push(this.move(link, to, "U", 0, 0));
        continue;
      }
      const cross = link.d[0] * to.d[1] - link.d[1] * to.d[0];
      const dot = link.d[0] * to.d[0] + link.d[1] * to.d[1];
      const turn: Turn = dot > 0.7 ? "S" : cross > 0 ? "L" : "R";
      // 차로 규칙: 좌회전은 1차로(0번), 우회전은 맨 바깥 차로, 직진은 아무 차로(한 차로 길은 모두)
      if (link.lanes > 1) {
        if (turn === "L" && lane !== 0) continue;
        if (turn === "R" && lane !== link.lanes - 1) continue;
      }
      const outLane = turn === "L" ? 0 : turn === "R" ? to.lanes - 1 : Math.min(lane, to.lanes - 1);
      out.push(this.move(link, to, turn, lane, outLane));
    }
    return out;
  }

  private move(from: Link, to: Link, turn: Turn, inLane: number, outLane: number): Move {
    const key = `${from.id}:${to.id}:${inLane}`;
    const hit = this.moves.get(key);
    if (hit) return hit;
    const p0 = this.lanePos(from, inLane, from.sStop);
    const p1 = this.lanePos(to, outLane, to.sIn);
    const dist = len2(sub(p1, p0));
    const pts: XY[] = [];
    const N = 16;
    if (turn === "S") for (let k = 0; k <= N; k++) pts.push(add(p0, mul(sub(p1, p0), k / N)));
    else {
      // 3차 베지어: 들어온 방향으로 나아가다 나갈 방향으로 돈다(유턴은 교차로 안쪽까지 나가서 돈다)
      // 좌회전은 덜 부풀린다: 마주 오는 좌회전 차(동시 좌회전 신호)와 교차로 가운데에서 겹치지 않게
      const reach = turn === "U" ? from.len - from.sStop - 2 : dist * (turn === "L" ? 0.3 : 0.55);
      const c1 = add(p0, mul(from.d, reach));
      const c2 = sub(p1, mul(to.d, turn === "U" ? reach + (from.len - from.sStop - to.sIn) : reach));
      for (let k = 0; k <= N; k++) {
        const u = k / N;
        const a = (1 - u) ** 3;
        const b = 3 * (1 - u) ** 2 * u;
        const c = 3 * (1 - u) * u * u;
        const e = u ** 3;
        pts.push([a * p0[0] + b * c1[0] + c * c2[0] + e * p1[0], a * p0[1] + b * c1[1] + c * c2[1] + e * p1[1]]);
      }
    }
    let L = 0;
    for (let k = 1; k < pts.length; k++) L += len2(sub(pts[k], pts[k - 1]));
    const m: Move = { from, to, turn, inLane, outLane, pts, len: L, outS: to.sIn };
    this.moves.set(key, m);
    return m;
  }

  /** 길 가운데에서 하는 유턴(맞은편 길 1차로로): 막힌 길에서 돌아 나올 때 */
  private midUturn(car: Car): Move | null {
    const link = car.link;
    const rev = this.links.find((l) => l.ja === link.jb && l.jb === link.ja);
    if (!rev) return null;
    const p0 = this.lanePos(link, car.lane, car.s);
    const outS = Math.max(rev.sIn, Math.min(rev.sStop - 2, link.len - car.s));
    const p1 = this.lanePos(rev, 0, outS);
    const side = len2(sub(p1, p0));
    const R = Math.max(2.5, side * 0.55);
    // 앞에 장애물이 가까우면 돌 자리가 없다
    if (this.obstacleAhead(car, link, car.lane, car.s) < R * 0.8) return null;
    if (this.blockedAt(p1, 2.5) || this.gapAhead(car, rev, 0, outS - car.half * 2 - 6) < car.half * 2 + 6) return null;
    const c1 = add(p0, mul(link.d, R));
    const c2 = sub(p1, mul(rev.d, R));
    const pts: XY[] = [];
    const N = 16;
    for (let k = 0; k <= N; k++) {
      const u = k / N;
      const a = (1 - u) ** 3;
      const b = 3 * (1 - u) ** 2 * u;
      const c = 3 * (1 - u) * u * u;
      const e = u ** 3;
      pts.push([a * p0[0] + b * c1[0] + c * c2[0] + e * p1[0], a * p0[1] + b * c1[1] + c * c2[1] + e * p1[1]]);
    }
    let L = 0;
    for (let k = 1; k < pts.length; k++) L += len2(sub(pts[k], pts[k - 1]));
    return { from: link, to: rev, turn: "U", inLane: car.lane, outLane: 0, pts, len: L, outS };
  }

  /** 장애물이 바뀌면: 막힌 길을 다시 계산하고, 장애물 자리에 있던 차는 옮기고, 다음 움직임을 다시 고른다 */
  private refresh() {
    this.markDead();
    for (const car of this.cars) {
      if (this.blockedAt([car.x, car.y], car.half * 0.8)) {
        for (let k = 0; k < 4 && !this.respawn(car); k++);
        this.place(car);
      } else if (!car.move && car.next && (this.moveBlocked(car.next) || this.dead.has(car.next.to)))
        car.next = this.chooseMove(car);
    }
  }

  private markDead() {
    this.dead.clear();
    const laneBlocked = (l: Link, lane: number) => {
      for (let s = 0; s <= l.len; s += 1.5) if (this.blockedAt(this.lanePos(l, lane, s), l.laneW * 0.45)) return true;
      return false;
    };
    for (const l of this.links) {
      let all = true;
      for (let lane = 0; lane < l.lanes && all; lane++) if (!laneBlocked(l, lane)) all = false;
      if (all) this.dead.add(l);
    }
    // 끝 교차로에서 (유턴 말고) 갈 수 있는 움직임이 하나도 없는 길(새로 막힌 길이 없을 때까지)
    for (let changed = true; changed;) {
      changed = false;
      for (const l of this.links) {
        if (l.jb < 0 || this.dead.has(l)) continue;
        let any = false;
        for (let lane = 0; lane < l.lanes && !any; lane++)
          for (const m of this.movesAt(l, lane)) if (!this.moveBlocked(m) && !this.dead.has(m.to)) any = true;
        if (!any) {
          this.dead.add(l);
          changed = true;
        }
      }
    }
  }

  /** 움직임이 장애물에 막혔는지(교차로 안 사고 등) */
  private moveBlocked(m: Move) {
    return m.pts.some((p) => this.blockedAt(p, 1.2));
  }

  /** 다음 교차로에서 할 움직임: 직진이 많고, 막힌 움직임·막힌 길은 피한다(갈 데가 없으면 유턴, 그것도 안 되면 없음) */
  private chooseMove(car: Car): Move | null {
    const ms = this.movesAt(car.link, car.lane);
    if (car.link.jb < 0) return null;
    const ok = (m: Move) => !this.moveBlocked(m) && !this.dead.has(m.to);
    let pool = ms.filter(ok);
    if (!pool.length) pool = this.movesAt(car.link, car.lane, true).filter((m) => m.turn === "U" && ok(m));
    if (!pool.length) return null;
    const w = (m: Move) => (m.turn === "S" ? 3 : 1);
    if (pool.length === 1) return pool[0];
    let u = this.r.f() * pool.reduce((a, m) => a + w(m), 0);
    for (const m of pool) if ((u -= w(m)) <= 0) return m;
    return pool[0];
  }

  /** 움직임 길 위 거리 s의 점·방향 */
  private along(m: Move, s: number): { p: XY; d: XY } {
    let acc = 0;
    for (let k = 1; k < m.pts.length; k++) {
      const seg = sub(m.pts[k], m.pts[k - 1]);
      const l = len2(seg);
      if (acc + l >= s || k === m.pts.length - 1) {
        const f = l > 0 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
        return { p: add(m.pts[k - 1], mul(seg, f)), d: l > 0 ? mul(seg, 1 / l) : [0, 1] };
      }
      acc += l;
    }
    return { p: m.pts[m.pts.length - 1], d: [0, 1] };
  }

  /** 같은 길·차로에서 앞차까지 남은 거리(앞차 뒤꽁무니 − 내 앞) — 교차로에서 들어오는 차도 센다 */
  private gapAhead(car: Car, link: Link, lane: number, s: number) {
    let best = Infinity;
    for (const o of this.cars) {
      if (o === car) continue;
      let os: number | null = null;
      if (!o.move && o.link === link && (o.lane === lane || (o.shift < 1 && o.fromLane === lane))) os = o.s;
      else if (o.move && o.move.to === link && o.move.outLane === lane) os = o.move.outS - (o.move.len - o.s);
      // 정지선을 막 넘어 교차로로 들어간 앞차(같은 차로에서 나감)
      else if (o.move && o.move.from === link && o.move.inLane === lane && o.move.outS === o.move.to.sIn)
        os = link.sStop + o.s;
      if (os === null || os <= s) continue;
      best = Math.min(best, os - o.half - (s + car.half));
    }
    return best;
  }

  /** 이 길·차로에서 거리 s 앞쪽 처음 만나는 장애물까지 남은 거리 */
  private obstacleAhead(car: Car, link: Link, lane: number, s: number) {
    let best = Infinity;
    for (let ds = 2; ds < 45; ds += 1.5) {
      const ss = s + ds;
      if (ss > link.len) break;
      if (this.blockedAt(this.lanePos(link, lane, ss), link.laneW * 0.45)) {
        best = ds - car.half - 1.5;
        break;
      }
    }
    return best;
  }

  /** 옆 차로로 비켜 갈 수 있는지(그 차로에 장애물·차가 없을 때) */
  private freeLane(car: Car, lane: number) {
    const link = car.link;
    if (lane < 0 || lane >= link.lanes) return false;
    if (this.obstacleAhead(car, link, lane, car.s - 6) < 20) return false;
    for (const o of this.cars) {
      if (o === car || o.move || o.link !== link) continue;
      if ((o.lane === lane || (o.shift < 1 && o.fromLane === lane)) && Math.abs(o.s - car.s) < o.half + car.half + 4)
        return false;
    }
    return true;
  }

  /** 시가지 밖으로 나간 차를 다른 들어오는 길 처음에 다시 놓는다(자리가 비어 있을 때) */
  private respawn(car: Car) {
    for (let k = 0; k < 6; k++) {
      const link = this.r.pick(this.entries);
      const lane = Math.floor(this.r.f() * link.lanes);
      if (this.dead.has(link) || this.obstacleAhead(car, link, lane, -car.half) < 25) continue;
      if (this.gapAhead(car, link, lane, -car.half) < 4) continue;
      car.link = link;
      car.lane = lane;
      car.fromLane = lane;
      car.shift = 1;
      car.s = 0;
      car.move = null;
      car.stuckT = 0;
      car.holdT = 0;
      car.next = this.chooseMove(car);
      return true;
    }
    return false;
  }

  /** dt만큼 움직인다. t = 장면 시각(신호), missionT = 임무 시간(늦게 일어난 상황의 장애물이 나타나는 시각) */
  step(t: number, dt: number, missionT = t) {
    this.t = missionT;
    const n = this.obstacles.reduce((a, o) => a + (this.obstacleActive(o) ? 1 : 0), 0);
    if (n !== this.activeN) {
      this.activeN = n;
      this.refresh();
    }
    if (dt <= 0) return;
    for (const car of this.cars) {
      if (car.move) this.stepMove(car, t, dt);
      else this.stepLink(car, t, dt);
    }
  }

  private accel(car: Car, room: number, dt: number, vmax = Infinity) {
    const want = room < 0.3 ? 0 : Math.min(car.v0, vmax, Math.sqrt(2 * 3.5 * room));
    car.v = want > car.v ? Math.min(want, car.v + 2.2 * dt) : want;
  }

  private stepLink(car: Car, t: number, dt: number) {
    const link = car.link;
    let room = this.gapAhead(car, link, car.lane, car.s) - 2;
    // 장애물: 옆 차로가 비면 비켜 가고, 아니면 그 앞에 멈춘다
    const obs = this.obstacleAhead(car, link, car.lane, car.s);
    if (obs < 30 && car.shift >= 1) {
      const side = [car.lane + 1, car.lane - 1].find((l) => this.freeLane(car, l));
      if (side !== undefined) {
        car.fromLane = car.lane;
        car.lane = side;
        car.shift = 0;
        car.next = this.chooseMove(car);
      }
    }
    room = Math.min(room, this.obstacleAhead(car, link, car.lane, car.s));
    // 정지선: 신호가 막거나, 나갈 차로가 막혀 있으면(꼬리물기 금지) 차 앞이 정지선을 넘지 않게 멈춘다
    let hold = false;
    if (link.jb >= 0) {
      const m = car.next;
      const toStop = link.sStop - (car.s + car.half);
      const brake = (car.v * car.v) / (2 * 3.5);
      hold = !m;
      if (m && !mayGo(m, t)) {
        // 비보호 좌회전은 정지선에서 멈췄다가 마주 오는 차가 없을 때만
        const unprot = mayGoUnprotected(m, t) && toStop < 1.5 && this.oppClear(m);
        // 황색이면 편하게 설 수 있을 때만 서고(딜레마 구간은 지나감), 빨강이면 급제동해서라도 선다
        const yellow = signalLights(m.from.jb, m.from.nsAxis, t).yellow;
        const canStop = yellow ? toStop > brake * 0.7 : toStop > (car.v * car.v) / (2 * 7) - 0.5;
        if (!unprot) hold = canStop || car.v < 1;
      }
      if (m && !hold) {
        const tail = this.gapAhead(car, m.to, m.outLane, m.to.sIn - 0.01);
        if (tail < car.half * 2 + 2) {
          hold = true;
          // 나갈 길이 오래 차 있으면(엉킴) 지금 갈 수 있는 다른 길로 바꾼다
          car.holdT = toStop < 2 && car.v < 0.2 ? car.holdT + dt : 0;
          if (car.holdT > 8) {
            const alt = this.movesAt(link, car.lane).find(
              (o) =>
                o !== m &&
                !this.moveBlocked(o) &&
                !this.dead.has(o.to) &&
                this.gapAhead(car, o.to, o.outLane, o.to.sIn - 0.01) > car.half * 2 + 4,
            );
            if (alt) {
              car.next = alt;
              car.holdT = 0;
            }
          }
        } else car.holdT = 0;
        if (this.moveBlocked(m)) hold = true;
        if (m.turn === "R" && toStop < 6 && !this.rightClear(m, t)) hold = true;
        if (
          m.turn !== "S" &&
          this.cars.some((o) => o.move && o.move.to === m.to && o.move !== m && o.s < o.move.len - 2)
        )
          hold = toStop > 0.5 || hold;
      }
      if (hold) room = Math.min(room, toStop);
      // 우회전·좌회전은 천천히
      else if (m && m.turn !== "S") room = Math.min(room, toStop + 6);
    }
    this.accel(car, room, dt, vmaxOf(link));
    car.s += car.v * dt;
    if (car.shift < 1) car.shift = Math.min(1, car.shift + dt / 2.2);
    // 갈 데가 없거나(다음 움직임 없음) 장애물에 막혀 한참 서 있으면 길 가운데에서 유턴해 돌아간다
    const stuckCause = (link.jb >= 0 && !car.next) || this.obstacleAhead(car, link, car.lane, car.s) < 12;
    car.stuckT = car.v < 0.2 && stuckCause ? car.stuckT + dt : 0;
    if (car.stuckT > 6 && car.shift >= 1) {
      const u = this.midUturn(car);
      if (u) {
        car.move = u;
        car.s = 0;
        car.stuckT = 0;
        this.place(car);
        return;
      }
      // 돌 자리도 없으면(양쪽이 다 막힘) 한참 뒤 다른 들어오는 길로 옮긴다(시가지 끝 길이면 빨리)
      if (car.stuckT > (link.ja < 0 ? 20 : 45) && this.respawn(car)) {
        this.place(car);
        return;
      }
    }
    // 정지선을 지나면 교차로로(시가지 끝이면 다시 들어온다)
    if (car.s + car.half >= link.sStop && link.jb >= 0 && car.next && !hold) {
      car.move = car.next;
      car.s = 0;
      car.shift = 1;
    } else if (link.jb < 0 && car.s > link.len + car.half) {
      if (!this.respawn(car)) car.s = link.len + car.half; // 자리가 없으면 밖에서 기다림
    }
    this.place(car);
  }

  /** 비보호 좌회전·유턴: 마주 오는 길에서 곧 들어올 차·교차로 안에서 직진·우회전 중인 차가 없을 때 */
  private oppClear(m: Move) {
    const j = m.from.jb;
    for (const o of this.cars) {
      if (o.move) {
        if (o.move.from.jb === j && o.move.from !== m.from && o.move.turn !== "L" && o.s < o.move.len - 3) {
          const od = o.move.from.d;
          if (od[0] * m.from.d[0] + od[1] * m.from.d[1] < -0.7) return false;
        }
        continue;
      }
      const l = o.link;
      if (l.jb !== j || l === m.from) continue;
      if (l.d[0] * m.from.d[0] + l.d[1] * m.from.d[1] > -0.7) continue;
      const toStop = l.sStop - (o.s + o.half);
      if (o.next && o.next.turn === "L") continue;
      if (toStop < 40 && (o.v > 1 || toStop < 3)) return false;
    }
    return true;
  }

  /** 우회전: 들어갈 길로 직진해 들어오는(녹색인) 차가 가깝지 않을 때 */
  private rightClear(m: Move, t: number) {
    const j = m.from.jb;
    for (const o of this.cars) {
      if (o.move) {
        // 교차로 안에서 같은 길로 나가는 차(직진·좌회전)
        if (o.move.to === m.to && o.move !== m && o.s < o.move.len - 2) return false;
        continue;
      }
      const l = o.link;
      if (l.jb !== j || !o.next || o.next.to !== m.to || o.next.turn === "R") continue;
      if (!mayGo(o.next, t)) continue;
      const toStop = l.sStop - (o.s + o.half);
      if (toStop < 30 && o.v > 1.5) return false;
    }
    return true;
  }

  private stepMove(car: Car, t: number, dt: number) {
    const m = car.move!;
    // 같은 움직임 앞차
    let room = Infinity;
    for (const o of this.cars)
      if (
        o !== car &&
        o.move &&
        o.s > car.s &&
        (o.move === m || (o.move.from === m.from && o.move.inLane === m.inLane && o.s < 10 && car.s < 10))
      )
        room = Math.min(room, o.s - o.half - car.s - car.half - 2);
    // 나갈 차로 끝
    room = Math.min(room, m.len - car.s + this.gapAhead(car, m.to, m.outLane, m.to.sIn - 0.01) - 2);
    const vmax = m.turn === "S" ? vmaxOf(m.to) : m.turn === "L" ? 6 : m.turn === "U" ? 3.5 : 4.5;
    this.accel(car, room, dt, vmax);
    car.s += car.v * dt;
    void t;
    if (car.s >= m.len) {
      car.link = m.to;
      car.lane = m.outLane;
      car.fromLane = m.outLane;
      car.s = m.outS + (car.s - m.len);
      car.move = null;
      car.stuckT = 0;
      car.next = this.chooseMove(car);
    }
    this.place(car);
  }

  private place(car: Car) {
    if (car.move) {
      const { p, d } = this.along(car.move, car.s);
      car.x = p[0];
      car.y = p[1];
      car.heading = headingOf(d);
      return;
    }
    const link = car.link;
    let p = this.lanePos(link, car.lane, car.s);
    if (car.shift < 1) {
      // 차로를 바꾸는 중: 원래 차로에서 옆으로 부드럽게
      const q = this.lanePos(link, car.fromLane, car.s);
      const f = car.shift * car.shift * (3 - 2 * car.shift);
      p = add(q, mul(sub(p, q), f));
      const side = (car.lane - car.fromLane) * link.laneW;
      const yaw = Math.atan2(side * 6 * car.shift * (1 - car.shift), 2.2 * Math.max(car.v, 1));
      car.heading = headingOf(link.d) + (yaw * 180) / Math.PI;
    } else car.heading = headingOf(link.d);
    car.x = p[0];
    car.y = p[1];
  }

  /** 정지선(그릴 것): 교차로로 들어가는 길마다 [x1, y1, x2, y2] */
  stopLines(): [number, number, number, number][] {
    return this.links
      .filter((l) => l.jb >= 0)
      .map((l) => {
        const p0 = this.lanePos(l, 0, l.sStop + 0.2);
        const p1 = this.lanePos(l, l.lanes - 1, l.sStop + 0.2);
        const right: XY = [l.d[1], -l.d[0]];
        const a = sub(p0, mul(right, l.laneW / 2));
        const b = add(p1, mul(right, l.laneW / 2));
        return [a[0], a[1], b[0], b[1]];
      });
  }

  /** 신호등(그릴 것): 교차로로 들어오는 길마다 교차로 건너편 오른쪽 모퉁이 기둥 자리·가로 팔 끝·바라보는 방향(도)·교차로 번호·축 */
  signalHeads(): { pole: XY; head: XY; facing: number; j: number; nsAxis: boolean }[] {
    return this.links
      .filter((l) => l.jb >= 0)
      .map((l) => {
        const [jx, jy, w, h] = this.junctions[l.jb];
        const along = (l.nsAxis ? h : w) / 2;
        const across = (l.nsAxis ? w : h) / 2;
        const right: XY = [l.d[1], -l.d[0]];
        const c: XY = [jx, jy];
        // 건너편(교차로를 지난 쪽) 오른쪽 모퉁이 보도에 기둥, 가로 팔이 차로 위로
        const pole = add(add(c, mul(l.d, along + 1.2)), mul(right, across + 1.2));
        const head = add(add(c, mul(l.d, along + 1.2)), mul(right, across * 0.45));
        return { pole, head, facing: headingOf(mul(l.d, -1)), j: l.jb, nsAxis: l.nsAxis };
      });
  }
}

/** 길의 제한 속도(m/s): 큰길(편도 3차로) 50km/h, 2차로 40km/h, 이면도로 30km/h 남짓 */
function vmaxOf(l: Link) {
  return l.lanes >= 3 ? 14 : l.lanes === 2 ? 11 : 9;
}

/** 방향 벡터 → 기수(북 0, 시계 방향 도) */
function headingOf(d: XY) {
  return (Math.atan2(d[0], d[1]) * 180) / Math.PI;
}
