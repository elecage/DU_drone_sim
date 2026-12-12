// 송도 센트럴파크(실제 지형 바탕) 정찰 임무: OpenStreetMap에서 바꾼 지도(maps/recon-songdo.json, tools/osm2recon.mjs)의
// 실제 건물·차도·공원 위에, seed로 경찰이 출동해야 할 상황 3~5개를 실제 차도·보도·광장·공원 산책로·건물 앞에만 놓는다
// (같은 seed면 같은 임무). 같은 지도에 순찰 시나리오가 둘("송도 서쪽"·"송도 동쪽")이고, 저마다 순찰 선(경유점·옆걸음)·
// 경로점·둘레 띠 건물이 정해져 있다. 이착륙장은 둘 다 센트럴파크 UN광장.
// 상황이 일어나는 곳 = 순찰 지시로 정한 구역: 순찰 선 30m 안, 경로점 45m 안, 지나는 건물 둘레 띠(벽에서 20m 안),
// 지도에서 아는 중점 지점(역 출구·광장·주차장·건물 정문). 카메라 값은 구역에 쓰지 않는다(카메라가 바뀌어도 구역은 그대로).
// 상황 종류·문항은 격자 시가지(cityGen.ts)와 같다(방위는 길이 비스듬해 8방위).
// 건물은 바닥 윤곽 × 높이(겉모양 덩어리, songdoShapes.ts)로 시뮬레이터에 넘겨 충돌·시야 가림에 쓴다.
import type { ReconMap, ReconPoi } from "../scene/reconfield";
import songdoJson from "../../../maps/recon-songdo.json" with { type: "json" };
import {
  CAR_COLORS,
  COLOR_NAME,
  REPORT_112,
  SHIRTS,
  SHIRT_NAME,
  SITUATION,
  choices,
  countBand,
  rng,
  type CityData,
  type CityMap,
  type CityPerson,
  type CityProp,
  type Vehicle,
} from "./cityGen";
import {
  BEARING8,
  RealIndex,
  alongPolyline,
  bearing8,
  centroid,
  headingOf,
  orientedBox,
  pointInPolygon,
  polygonArea,
  polygonDist,
  polylineLength,
  segDist,
  type RealBuilding,
  type RealCity,
  type RealMission,
  type RealCrosswalk,
  type RealMapFile,
  type RealRoad,
  type XY,
} from "./realMap";
import { landmarkOf, massOf } from "./songdoShapes";

export const SONGDO_FILE = songdoJson as unknown as RealMapFile & {
  entrances: { x: number; y: number; ref?: string }[];
  bus_stops: { x: number; y: number; name?: string }[];
};
/** 화면에 보일 지도 이름 */
export const SONGDO_TITLE = "송도 센트럴파크(실제 지형 바탕)";
export const SONGDO_ATTRIBUTION = SONGDO_FILE.source.attribution;
/** 순찰 시나리오: 서쪽·동쪽(같은 지도, 배터리 하나씩) */
export type SongdoArea = "west" | "east";
export const SONGDO_AREAS: SongdoArea[] = ["west", "east"];
export function songdoMission(area: SongdoArea): RealMission {
  const m = SONGDO_FILE.missions.find((q) => q.id === area);
  if (!m) throw new Error(`송도 순찰 시나리오가 없습니다: ${area}`);
  return m;
}
/** 지역 고르기에 보일 이름(예: "송도 서쪽") */
export const songdoName = (area: SongdoArea) => songdoMission(area).name;
/** 순찰 선 전체(출발 → 경유점·경로점 → 출발) */
export const songdoLine = (area: SongdoArea): XY[] => {
  const m = songdoMission(area);
  return [m.start, ...m.route.map((n) => n.at), m.start];
};

/** 지도에서 아는 중점 지점(경찰관이 관내 지도로 아는 것): 역 출구, 300m² 넘는 광장, 순찰 선 40m에 걸친 주차장,
 * 둘레 띠 건물 중 이름 있는 건물의 정문(길을 향한 가장 긴 변 가운데). 데모 조종사(둘러보기·겨눠 보기)와 생성기(상황 자리)가 같이 쓴다.
 * 생성기는 이 목록보다 넓게(보도·공원 길·이름 없는 건물 앞) 상황을 놓는다 */
export interface Hotspot {
  kind: "exit" | "plaza" | "parking" | "door";
  at: XY;
  name: string;
  /** 광장·주차장 다각형 */
  poly?: XY[];
  /** 정문: 건물 바깥쪽 방향(단위) */
  out?: XY;
}
const hotCache = new Map<SongdoArea, Hotspot[]>();
export function songdoHotspots(area: SongdoArea): Hotspot[] {
  const hit = hotCache.get(area);
  if (hit) return hit;
  const f = SONGDO_FILE;
  const line = songdoLine(area);
  const m = songdoMission(area);
  const idx = prep().idx;
  const out: Hotspot[] = [];
  // 역 출구(같은 자리에 겹쳐 적힌 출구는 하나로, 번호는 함께: "3·4번 출구"): 순찰 선 60m 안
  const exits: { at: XY; refs: string[] }[] = [];
  for (const e of f.entrances) {
    const at: XY = [e.x, e.y];
    if (routeDist(line, at) > 60) continue;
    const same = exits.find((q) => Math.hypot(q.at[0] - e.x, q.at[1] - e.y) < 6);
    if (same) {
      if (e.ref && !same.refs.includes(e.ref)) same.refs.push(e.ref);
    } else exits.push({ at, refs: e.ref ? [e.ref] : [] });
  }
  for (const q of exits)
    out.push({
      kind: "exit",
      at: q.at,
      name: `센트럴파크역 ${q.refs.length ? `${q.refs.sort().join("·")}번 ` : ""}출구`,
    });
  for (const a of f.areas) {
    const ar = Math.abs(polygonArea(a.pts));
    // 이착륙장이 있는 광장은 빼고(이륙·착륙 자리)
    if (pointInPolygon(m.start, a.pts)) continue;
    if (a.kind === "plaza" && ar >= 300 && a.pts.some((p) => routeDist(line, p) <= 45))
      out.push({ kind: "plaza", at: centroid(a.pts), name: a.name ?? "광장", poly: a.pts });
    if (a.kind === "parking" && ar >= 400 && a.pts.some((p) => routeDist(line, p) <= 40))
      out.push({ kind: "parking", at: centroid(a.pts), name: "주차장", poly: a.pts });
  }
  // 정문: 이름 있는 둘레 띠 건물, 8m 넘는 변 중 바깥 12m 안에 차도·보도가 있는 가장 긴 변, 순찰 선 45m 안
  for (const b of frontBuildings(m)) {
    if (!b.name) continue;
    const ccw = polygonArea(b.pts) > 0;
    const ring = ccw ? b.pts : b.pts.slice().reverse();
    let best: { at: XY; out: XY; l: number } | null = null;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 8) return;
      const o: XY = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
      const mid: XY = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const door: XY = [mid[0] + o[0] * 3, mid[1] + o[1] * 3];
      const street: XY = [mid[0] + o[0] * 12, mid[1] + o[1] * 12];
      if (idx.inKind("building", door) || (idx.roadAt(street, 4) < 0 && !idx.onPath(street, 4))) return;
      if (routeDist(line, door) > 45) return;
      if (!best || l > best.l) best = { at: door, out: o, l };
    });
    const bb = best as { at: XY; out: XY; l: number } | null;
    if (bb && !out.some((h) => h.kind === "door" && h.name === `${b.name} 정문`))
      out.push({ kind: "door", at: bb.at, out: bb.out, name: `${b.name} 정문` });
  }
  hotCache.set(area, out);
  return out;
}
function frontBuildings(m: RealMission): RealBuilding[] {
  const ids = new Set(m.fronts);
  return SONGDO_FILE.buildings.filter((b) => ids.has(b.id));
}

/** 상황 자리 종류(측정·문서용, 조종사는 쓰지 않는다): 중점 지점 / 건물 둘레 띠 / 경로점 둘레 / 순찰 선 띠 */
export type PlaceKind = "hot" | "front" | "wp" | "band";
export function songdoPlaceKind(area: SongdoArea, p: XY): PlaceKind {
  const z = zoneOf(area);
  if (z.hot(p)) return "hot";
  if (z.front(p)) return "front";
  if (routeDist(z.line, p) > 30) return "wp";
  return "band";
}
/** 시나리오의 순찰 구역 판정(seed와 상관없음) */
interface Zone {
  line: XY[];
  hot: (p: XY) => boolean;
  front: (p: XY) => boolean;
  inPatrol: (p: XY) => boolean;
}
const zoneCache = new Map<SongdoArea, Zone>();
function zoneOf(area: SongdoArea): Zone {
  const hit = zoneCache.get(area);
  if (hit) return hit;
  const m = songdoMission(area);
  const line = songdoLine(area);
  const hots = songdoHotspots(area);
  const fronts = frontBuildings(m);
  const near = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const hot = (p: XY) =>
    hots.some((h) =>
      h.kind === "exit" || h.kind === "door"
        ? near(p, h.at) <= 10
        : !!h.poly && pointInPolygon(p, h.poly) && routeDist(line, p) <= 45,
    );
  // 둘레 띠: 벽에서 20m 안(건물 밖), 그 자리가 순찰 선 45m 안
  const front = (p: XY) =>
    routeDist(line, p) <= 45 && fronts.some((b) => !pointInPolygon(p, b.pts) && polygonDist(p, b.pts) <= 20);
  const nearWp = (p: XY) => m.waypoints.some((w) => near(p, [w[0], w[1]]) < 45);
  const inPatrol = (p: XY) => (routeDist(line, p) <= 30 || nearWp(p) || front(p) || hot(p)) && near(p, m.start) > 40;
  const z = { line, hot, front, inPatrol };
  zoneCache.set(area, z);
  return z;
}

const rad = (d: number) => (d * Math.PI) / 180;
const CAR_ROADS = new Set(["secondary", "tertiary", "residential", "unclassified", "secondary_link", "tertiary_link"]);
/** 교차로 반지름(m): 횡단보도·차선 끊는 자리 */
const JR_MAJOR = 18;
const JR_MINOR = 10;

/** 길 방향의 주된 각(도, 0~90): 경로점에서 살필 방향을 길 방향에 맞춘다 */
function gridAngle(roads: RealRoad[]) {
  const bins = new Array(90).fill(0);
  for (const r of roads) {
    if (!CAR_ROADS.has(r.cls)) continue;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const dx = r.pts[i + 1][0] - r.pts[i][0];
      const dy = r.pts[i + 1][1] - r.pts[i][1];
      bins[Math.round(headingOf(dx, dy)) % 90] += Math.hypot(dx, dy);
    }
  }
  return bins.indexOf(Math.max(...bins));
}

/** 공통(seed와 상관없는) 준비: 실제 지형·색인·교차로 연결·횡단보도·충돌 윤곽 */
interface Prep {
  city: RealCity;
  idx: RealIndex;
  carRoads: number[];
  /** 교차로 → 그 교차로에 닿는 길 끝(길 번호, 끝이 점 순서의 끝인지) */
  approaches: { road: number; atEnd: boolean }[][];
  /** 교차로 연결(길로 이어진 이웃 교차로) */
  links: Set<number>[];
  /** 교차로·들어오는 길마다 횡단보도("교차로:길") */
  crosswalkOf: Map<string, RealCrosswalk>;
  footprints: { pts: XY[]; h: number }[];
}
let prepCache: Prep | null = null;
function prep(): Prep {
  if (prepCache) return prepCache;
  const f = SONGDO_FILE;
  const roads = f.roads;
  const idx = new RealIndex(f);
  const carRoads = roads.map((_, i) => i).filter((i) => CAR_ROADS.has(roads[i].cls));
  const J = f.junctions;
  const jr = (k: number) => (J[k].major ? JR_MAJOR : JR_MINOR);
  const approaches: Prep["approaches"] = J.map(() => []);
  const links: Set<number>[] = J.map(() => new Set());
  for (const ri of carRoads) {
    const r = roads[ri];
    for (const atEnd of [false, true]) {
      const e = atEnd ? r.pts[r.pts.length - 1] : r.pts[0];
      J.forEach((j, k) => {
        if (Math.hypot(j.x - e[0], j.y - e[1]) < jr(k) + 12) approaches[k].push({ road: ri, atEnd });
      });
    }
    // 이 길을 따라 놓인 교차로들(길 따라 거리 순)을 이웃으로
    const on: { k: number; s: number }[] = [];
    J.forEach((j, k) => {
      let acc = 0;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i];
        const b = r.pts[i + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segDist([j.x, j.y], a, b) < r.w / 2 + 14) {
          const t = Math.max(0, Math.min(l, ((j.x - a[0]) * (b[0] - a[0]) + (j.y - a[1]) * (b[1] - a[1])) / (l || 1)));
          on.push({ k, s: acc + t });
          return;
        }
        acc += l;
      }
    });
    on.sort((a, b) => a.s - b.s);
    for (let i = 0; i + 1 < on.length; i++)
      if (on[i].k !== on[i + 1].k) {
        links[on[i].k].add(on[i + 1].k);
        links[on[i + 1].k].add(on[i].k);
      }
  }
  // 횡단보도: 큰 교차로로 들어오는 길마다, 교차로 가운데에서 JR_MAJOR m
  const crosswalks: RealCrosswalk[] = [];
  const crosswalkOf = new Map<string, RealCrosswalk>();
  J.forEach((j, k) => {
    if (!j.major) return;
    for (const ap of approaches[k]) {
      const r = roads[ap.road];
      if (r.w < 6) continue;
      const L = polylineLength(r.pts);
      // 길 끝(교차로 쪽)에서 안으로 걸어 들어가며 교차로 가운데에서 JR_MAJOR m 되는 자리
      for (let s = 0; s < Math.min(L, 40); s += 1) {
        const q = alongPolyline(r.pts, ap.atEnd ? L - s : s);
        if (Math.hypot(q.p[0] - j.x, q.p[1] - j.y) < JR_MAJOR) continue;
        if (crosswalks.some((c) => Math.hypot(c.x - q.p[0], c.y - q.p[1]) < 6)) break;
        const cw = { x: q.p[0], y: q.p[1], heading: headingOf(q.dir[0], q.dir[1]), len: r.w - 1, width: 3 };
        crosswalks.push(cw);
        crosswalkOf.set(`${k}:${ap.road}`, cw);
        break;
      }
    }
  });
  const city: RealCity = {
    id: f.id,
    attribution: f.source.attribution,
    rect: f.rect,
    buildings: f.buildings,
    areas: f.areas,
    roads,
    paths: f.paths,
    junctions: J,
    crosswalks,
  };
  const footprints = f.buildings.flatMap((b) => massOf(b).collide);
  prepCache = { city, idx, carRoads, approaches, links, crosswalkOf, footprints };
  return prepCache;
}

/** 순찰 선(이착륙장 → 경유점·경로점 → 이착륙장)까지 거리 */
function routeDist(route: XY[], p: XY) {
  let d = Infinity;
  for (let i = 0; i + 1 < route.length; i++) d = Math.min(d, segDist(p, route[i], route[i + 1]));
  return d;
}

export function generateSongdo(
  base: ReconMap,
  seed: number,
  opts: { must?: string[]; area?: SongdoArea } = {},
): CityMap {
  const P = prep();
  const f = SONGDO_FILE;
  const area = opts.area ?? "west";
  const mission = songdoMission(area);
  const zone = zoneOf(area);
  const hots = songdoHotspots(area);
  const route = zone.line;
  const { city, idx } = P;
  const roads = city.roads;
  const J = city.junctions;
  const r = rng(seed);
  const vehicles: Vehicle[] = [];
  const persons: CityPerson[] = [];
  const props: CityProp[] = [];
  const near = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  /** 사건·물건을 둘 수 있는 순찰 구역(순찰 지시: 순찰 선 30m·경로점 45m·건물 둘레 띠·중점 지점, 이착륙장 40m 밖) */
  const inPatrol = zone.inPatrol;
  const inBuilding = (p: XY, pad = 0) => idx.inKind("building", p, pad);
  const inWater = (p: XY) => idx.inKind("water", p) && !idx.inKind("island", p);
  const roadLen = (ri: number) => polylineLength(roads[ri].pts);
  const laneCount = (rd: RealRoad) =>
    Math.max(1, rd.oneway ? (rd.lanes ?? Math.round(rd.w / 3.4)) : Math.round(rd.w / 2 / 3.4));
  /** 길 ri 위 진행 거리 s(방향 dir), 차로 k(오른쪽 끝 0)의 자리와 진행 방향 */
  const lanePos = (ri: number, dir: 1 | -1, s: number, k: number): { p: XY; d: XY } => {
    const rd = roads[ri];
    const L = roadLen(ri);
    const at = alongPolyline(rd.pts, dir > 0 ? s : L - s);
    const d: XY = [at.dir[0] * dir, at.dir[1] * dir];
    const n = laneCount(rd);
    const laneW = rd.oneway ? rd.w / n : rd.w / 2 / n;
    const off = rd.oneway ? -rd.w / 2 + (n - 1 - k + 0.5) * laneW : (k + 0.5) * laneW;
    return { p: [at.p[0] + d[1] * off, at.p[1] - d[0] * off], d };
  };
  /** 길 가장자리(오른쪽, 차도 안 1.2m)·보도(차도 밖 2.2m) */
  const edgePos = (ri: number, dir: 1 | -1, s: number, out: number): { p: XY; d: XY } => {
    const rd = roads[ri];
    const L = roadLen(ri);
    const at = alongPolyline(rd.pts, dir > 0 ? s : L - s);
    const d: XY = [at.dir[0] * dir, at.dir[1] * dir];
    const off = rd.w / 2 + out;
    return { p: [at.p[0] + d[1] * off, at.p[1] - d[0] * off], d };
  };
  const nearJunction = (p: XY, rad = 26) => J.some((j) => near(p, [j.x, j.y]) < rad);
  /** 보도 자리: 차도 밖 2.2m, 다른 차도·건물·물이 아닌 곳 */
  const sidewalkSpot = (): { p: XY; d: XY; ri: number; dir: 1 | -1; s: number } | null => {
    for (let k = 0; k < 80; k++) {
      const ri = r.pick(P.carRoads);
      const rd = roads[ri];
      if (rd.cls === "secondary_link" || rd.cls === "tertiary_link") continue;
      const L = roadLen(ri);
      if (L < 40) continue;
      const dir: 1 | -1 = rd.oneway ? 1 : r.f() < 0.5 ? 1 : -1;
      const s = r.range(15, L - 15);
      const e = edgePos(ri, dir, s, 2.2);
      if (!inPatrol(e.p) || nearJunction(e.p, 22)) continue;
      if (idx.roadAt(e.p, 0.8) >= 0 || inBuilding(e.p, 1.5) || inWater(e.p)) continue;
      return { ...e, ri, dir, s };
    }
    return null;
  };
  /** 공원 산책로·광장 자리 */
  const parkSpot = (): { p: XY; d: XY } | null => {
    for (let k = 0; k < 120; k++) {
      const pa = r.pick(city.paths);
      if (pa.cls !== "footway" && pa.cls !== "pedestrian") continue;
      const L = polylineLength(pa.pts);
      if (L < 8) continue;
      const q = alongPolyline(pa.pts, r.range(2, L - 2));
      if (!inPatrol(q.p) || idx.roadAt(q.p, 3) >= 0 || inBuilding(q.p, 3) || inWater(q.p)) continue;
      if (!idx.inKind("green", q.p) && !idx.inKind("plaza", q.p) && !idx.inKind("island", q.p)) continue;
      return { p: q.p, d: q.dir };
    }
    return null;
  };

  /** 건물 둘레 띠 자리: 순찰 선에서 보이는 둘레 띠 건물 벽 바깥 3~15m의 보도·앞마당(차도·건물·물 아님) */
  const fronts = frontBuildings(mission);
  const frontSpot = (): { p: XY; d: XY } | null => {
    for (let k = 0; k < 60 && fronts.length; k++) {
      const b = r.pick(fronts);
      const i = r.int(0, b.pts.length - 1);
      const a = b.pts[i];
      const c = b.pts[(i + 1) % b.pts.length];
      const l = near(a, c);
      if (l < 6) continue;
      const t = r.range(0.1, 0.9);
      const m0: XY = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
      const d: XY = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
      const off = r.range(3, 15);
      for (const sg of [1, -1]) {
        const p: XY = [m0[0] + d[1] * off * sg, m0[1] - d[0] * off * sg];
        if (pointInPolygon(p, b.pts) || !inPatrol(p)) continue;
        if (idx.roadAt(p, 1) >= 0 || inBuilding(p, 1.5) || inWater(p)) continue;
        return { p, d };
      }
    }
    return null;
  };
  /** 광장·주차장(중점 지점 다각형) 안 자리: 다각형 안 아무 곳(같은 자리가 되풀이되지 않게) */
  const plazaSpot = (kinds: Hotspot["kind"][] = ["plaza"]): { p: XY; d: XY } | null => {
    const polys = hots.filter((h) => kinds.includes(h.kind) && h.poly);
    for (let k = 0; k < 60 && polys.length; k++) {
      const h = r.pick(polys);
      const xs = h.poly!.map((q) => q[0]);
      const ys = h.poly!.map((q) => q[1]);
      const p: XY = [r.range(Math.min(...xs), Math.max(...xs)), r.range(Math.min(...ys), Math.max(...ys))];
      if (!pointInPolygon(p, h.poly!) || !inPatrol(p)) continue;
      if (idx.roadAt(p, 1.5) >= 0 || inBuilding(p, 2) || inWater(p)) continue;
      const a = r.range(0, Math.PI * 2);
      return { p, d: [Math.sin(a), Math.cos(a)] };
    }
    return null;
  };

  // ── 배경: 공원·보도를 걷는 사람, 주차장 차, 도로명판 ──
  for (let k = 0, n = 0; k < 400 && n < 70; k++) {
    const pa = r.pick(city.paths);
    if (pa.cls !== "footway" && pa.cls !== "pedestrian") continue;
    for (let i = 0; i + 1 < pa.pts.length; i++) {
      const a = pa.pts[i];
      const b = pa.pts[i + 1];
      if (near(a, b) < 14 || routeDist(route, a) > 120) continue;
      if (idx.roadAt(a, 1) >= 0 || idx.roadAt(b, 1) >= 0 || inBuilding(a, 1) || inBuilding(b, 1)) continue;
      const t = r.range(0.1, 0.9);
      const p: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const back = r.f() < 0.5;
      persons.push({
        x: p[0],
        y: p[1],
        heading: headingOf(b[0] - a[0], b[1] - a[1]),
        pose: 3,
        shirt: r.pick(SHIRTS),
        walkTo: r.f() < 0.85 ? (back ? a : b) : undefined,
      });
      n++;
      break;
    }
  }
  for (let k = 0; k < 40; k++) {
    const s = sidewalkSpot();
    if (!s) continue;
    const to: XY = [
      s.p[0] + s.d[0] * r.range(15, 35) * r.pick([-1, 1]),
      s.p[1] + s.d[1] * r.range(15, 35) * r.pick([-1, 1]),
    ];
    const ok = idx.roadAt(to, 0.8) < 0 && !inBuilding(to, 1);
    persons.push({
      x: s.p[0],
      y: s.p[1],
      heading: headingOf(s.d[0], s.d[1]),
      pose: 3,
      shirt: r.pick(SHIRTS),
      walkTo: ok ? to : undefined,
    });
  }
  // 주차장(지상): 긴 축을 따라 두 줄씩, 칸마다 60%쯤
  let parked = 0;
  for (const a of city.areas) {
    if (a.kind !== "parking" || parked > 140) continue;
    const ar = Math.abs(polygonArea(a.pts));
    if (ar < 150 || ar > 9000 || routeDist(route, centroid(a.pts)) > 220) continue;
    const ob = orientedBox(a.pts);
    const v: XY = [-ob.u[1], ob.u[0]];
    for (let t = -ob.len / 2 + 2; t < ob.len / 2 - 2; t += 2.7)
      for (let w = -ob.wid / 2 + 3; w < ob.wid / 2 - 2.5; w += 6) {
        const p: XY = [ob.c[0] + ob.u[0] * t + v[0] * w, ob.c[1] + ob.u[1] * t + v[1] * w];
        if (r.f() > 0.6 || !pointInPolygon(p, a.pts) || idx.roadAt(p, 0.5) >= 0 || inBuilding(p, 1)) continue;
        vehicles.push({
          x: p[0],
          y: p[1],
          heading: headingOf(v[0], v[1]),
          color: r.pick(CAR_COLORS),
          kind: "car",
          simple: true,
        });
        parked++;
      }
  }
  // 도로명판: 큰 교차로로 들어오는 이름 있는 길마다 오른쪽 보도에(판은 다가오는 차를 본다)
  J.forEach((j, k) => {
    if (!j.major) return;
    const named = new Set<string>();
    for (const ap of P.approaches[k]) {
      const rd = roads[ap.road];
      if (!rd.name || named.has(rd.name)) continue;
      const L = polylineLength(rd.pts);
      const q = alongPolyline(rd.pts, ap.atEnd ? Math.max(0, L - 4) : Math.min(L, 4));
      // 교차로에서 밖으로 향하는 방향
      const out: XY = ap.atEnd ? [-q.dir[0], -q.dir[1]] : q.dir;
      const p: XY = [
        j.x + out[0] * (JR_MAJOR + 3) - out[1] * (rd.w / 2 + 1.5),
        j.y + out[1] * (JR_MAJOR + 3) + out[0] * (rd.w / 2 + 1.5),
      ];
      if (idx.roadAt(p, 0.3) >= 0 || inBuilding(p, 0.5) || inWater(p)) continue;
      props.push({ kind: "sign", sign: "name", text: rd.name, x: p[0], y: p[1], heading: headingOf(out[0], out[1]) });
      named.add(rd.name);
    }
  });

  // ── 사건 ──
  type Make = () => { poi: ReconPoi; at: XY } | null;
  const keep = new Set<object>();
  const clearAround = (p: XY, rad: number) => {
    for (let i = vehicles.length - 1; i >= 0; i--)
      if (!keep.has(vehicles[i]) && near([vehicles[i].x, vehicles[i].y], p) < rad) vehicles.splice(i, 1);
    for (let i = persons.length - 1; i >= 0; i--)
      if (!keep.has(persons[i]) && near([persons[i].x, persons[i].y], p) < rad) persons.splice(i, 1);
  };
  const usedJ = new Set<number>();
  /** 큰 교차로(순찰 구역 안)와 그리로 들어오는 길들 */
  const pickJunction = () => {
    const cand = J.map((j, k) => ({ j, k })).filter(
      ({ j, k }) => j.major && !usedJ.has(k) && inPatrol([j.x, j.y]) && P.approaches[k].length >= 2,
    );
    if (!cand.length) return null;
    const c = r.pick(cand);
    usedJ.add(c.k);
    return c;
  };
  /** 교차로 k로 들어오는 차로들(길 번호, 방향, 교차로 쪽 끝까지 거리 L): 진행 방향이 교차로를 향하는 것만 */
  const inbound = (k: number) =>
    P.approaches[k]
      .map((ap) => {
        const rd = roads[ap.road];
        const dir: 1 | -1 = ap.atEnd ? 1 : -1;
        if (rd.oneway && dir < 0) return null;
        return { ri: ap.road, dir, L: roadLen(ap.road) };
      })
      .filter((x): x is { ri: number; dir: 1 | -1; L: number } => !!x && x.L > 30);

  const accident: Make = () => {
    const c = pickJunction();
    if (!c) return null;
    const { j, k } = c;
    const jp: XY = [j.x, j.y];
    clearAround(jp, 16);
    const nCars = r.int(2, 3);
    const h0 = r.range(0, 360);
    vehicles.push({
      x: j.x - 1.5,
      y: j.y + 1,
      heading: h0,
      color: r.pick(CAR_COLORS),
      kind: "car",
      tilt: 0,
      hazard: true,
    });
    vehicles.push({
      x: j.x + 2.2,
      y: j.y - 1.2,
      heading: (h0 + 85) % 360,
      color: r.pick(CAR_COLORS),
      kind: "car",
      tilt: 0,
      hazard: true,
    });
    if (nCars === 3)
      vehicles.push({
        x: j.x + 1,
        y: j.y + 4.5,
        heading: (h0 + 170) % 360,
        color: r.pick(CAR_COLORS),
        kind: r.pick(["car", "truck"] as const),
        tilt: r.f() < 0.5 ? 70 : 0,
        hazard: true,
      });
    for (let q = 0; q < 8; q++)
      props.push({ kind: "debris", x: j.x + r.range(-3, 3), y: j.y + r.range(-3, 3), heading: r.range(0, 360) });
    const injured = r.int(0, 2);
    for (let q = 0; q < injured; q++)
      persons.push({
        x: j.x - 4 + q * 1.6,
        y: j.y - 3.5,
        heading: r.range(0, 360),
        pose: 0,
        shirt: r.pick(SHIRTS),
        road: true,
      });
    for (let q = 0; q < r.int(1, 3); q++)
      persons.push({
        x: j.x + 5 + q,
        y: j.y + r.range(-2, 2),
        heading: 270,
        pose: 3,
        shirt: r.pick(SHIRTS),
        road: true,
      });
    // 정체: 들어오는 길 하나에 줄지어 선 차
    const ins = inbound(k);
    if (!ins.length) return null;
    const lane = r.pick(ins);
    const qn = Math.min(r.int(4, 9), Math.floor((lane.L - JR_MAJOR - 6) / 6.2));
    if (qn < 3) return null;
    let qp: XY = jp;
    for (let q = 0; q < qn; q++) {
      const s = lane.L - (JR_MAJOR + 5 + q * 6.2);
      const lp = lanePos(lane.ri, lane.dir, s, 0);
      qp = lp.p;
      vehicles.push({
        x: lp.p[0],
        y: lp.p[1],
        heading: headingOf(lp.d[0], lp.d[1]),
        color: r.pick(CAR_COLORS),
        kind: "car",
        simple: true,
      });
    }
    const side = bearing8(qp[0] - j.x, qp[1] - j.y);
    const support = injured > 0 ? "경찰·구급차·견인차" : "경찰·견인차";
    const q1 = choices(r, `${nCars}대`, ["1대", "2대", "3대", "4대"]);
    const q2 = choices(r, injured === 0 ? "없음" : `${injured}명`, ["없음", "1명", "2명", "3명"]);
    const q3 = choices(r, side, farBearings(side));
    const q4 = choices(r, support, ["경찰만", "경찰·구급차", "경찰·견인차", "경찰·구급차·견인차", "소방차"]);
    return {
      at: jp,
      poi: {
        id: "accident",
        name: "교차로 교통사고",
        kind: "traffic_accident",
        pos: jp,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "부딪힌 차는 몇 대인가요?", ...q1 },
          { text: "쓰러져 있는 사람(부상자)은 몇 명인가요?", ...q2 },
          { text: "사고로 차가 밀려 줄지어 선(정체) 쪽은 교차로의 어느 쪽인가요?", ...q3 },
          { text: "필요한 지원은?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const congestion: Make = () => {
    const big = P.carRoads.filter((ri) => roads[ri].cls === "secondary" && roadLen(ri) > 140);
    for (let tries = 0; tries < 20 && big.length; tries++) {
      const ri = r.pick(big);
      const rd = roads[ri];
      const L = roadLen(ri);
      const dir: 1 | -1 = rd.oneway || r.f() < 0.5 ? 1 : -1;
      const s0 = r.range(90, L - 25);
      const head = lanePos(ri, dir, s0, 0);
      if (!inPatrol(head.p) || nearJunction(head.p, 25)) continue;
      clearAround(head.p, 30);
      const cause = r.int(0, 1);
      const hd = headingOf(head.d[0], head.d[1]);
      vehicles.push({
        x: head.p[0],
        y: head.p[1],
        heading: hd,
        color: r.pick(CAR_COLORS),
        kind: cause === 0 ? "truck" : "car",
        hazard: true,
      });
      const tri = lanePos(ri, dir, s0 - 8, 0);
      props.push({ kind: "triangle", x: tri.p[0], y: tri.p[1], heading: hd });
      const lanes = laneCount(rd);
      const n = r.int(5, 18);
      let made = 0;
      for (let q = 1; made < n && q < 40; q++)
        for (let ln = 0; ln < lanes && made < n; ln++) {
          const s = s0 - 7 - q * 6.2;
          if (s < 8) break;
          const lp = lanePos(ri, dir, s, ln);
          if (nearJunction(lp.p, 16)) continue;
          vehicles.push({
            x: lp.p[0],
            y: lp.p[1],
            heading: hd,
            color: r.pick(CAR_COLORS),
            kind: r.f() < 0.1 ? "bus" : "car",
          });
          made++;
        }
      const goes = bearing8(head.d[0], head.d[1]);
      const q1 = choices(r, "길에 멈춰 선 고장 차량", [
        "길에 멈춰 선 고장 차량",
        "도로 공사",
        "신호 고장",
        "집회·행사",
      ]);
      const q2 = choices(
        r,
        countBand(made, [
          [0, 5, "5대 이하"],
          [6, 10, "6~10대"],
          [11, 20, "11~20대"],
          [21, 999, "20대 넘음"],
        ]),
        ["5대 이하", "6~10대", "11~20대", "20대 넘음"],
      );
      const q3 = choices(
        r,
        `${goes}으로 가는 차로`,
        farBearings(goes).map((d2) => `${d2}으로 가는 차로`),
      );
      const q4 = choices(r, "경찰 교통 통제·견인차", ["경찰 교통 통제·견인차", "구급차", "소방차", "할 일 없음"]);
      return {
        at: head.p,
        poi: {
          id: "congestion",
          name: "큰길 정체",
          kind: "traffic",
          pos: head.p,
          question: "",
          options: [],
          answer: 0,
          questions: [
            { text: "정체의 원인은?", ...q1 },
            { text: "고장 차 뒤로 줄지어 선 차는 대략 몇 대인가요?", ...q2 },
            { text: "막힌 쪽은?", ...q3 },
            { text: "필요한 조치는?", ...q4 },
          ],
        } as ReconPoi,
      };
    }
    return null;
  };

  const illegalParking: Make = () => {
    const c = pickJunction();
    if (!c) return null;
    const ins = inbound(c.k).filter((x) => x.L > 50);
    if (!ins.length) return null;
    const lane = r.pick(ins);
    const where = r.int(0, 2);
    const n = r.int(1, 3);
    const rd = roads[lane.ri];
    const lanes = laneCount(rd);
    const cw = P.crosswalkOf.get(`${c.k}:${lane.ri}`);
    let at: XY;
    if (where === 0 && cw) {
      // 횡단보도 위: 차로마다 나란히(횡단보도 자리의 진행 거리를 찾아)
      let sCw = lane.L - JR_MAJOR;
      let bd = Infinity;
      for (let q = Math.max(0, lane.L - 45); q <= lane.L; q += 0.5) {
        const d = near(lanePos(lane.ri, lane.dir, q, 0).p, [cw.x, cw.y]);
        if (d < bd) {
          bd = d;
          sCw = q;
        }
      }
      at = lanePos(lane.ri, lane.dir, sCw, 0).p;
      clearAround(at, 10);
      for (let q = 0; q < Math.min(n, lanes); q++) {
        const lp = lanePos(lane.ri, lane.dir, sCw, q);
        vehicles.push({
          x: lp.p[0],
          y: lp.p[1],
          heading: headingOf(lp.d[0], lp.d[1]),
          color: r.pick(CAR_COLORS),
          kind: "car",
        });
      }
    } else {
      // 교차로 모퉁이(소화전 앞)·버스 정류장 앞: 오른쪽 가장자리에 앞뒤로
      const s0 = lane.L - (where === 2 ? JR_MAJOR + 22 : JR_MAJOR + 7);
      const e0 = edgePos(lane.ri, lane.dir, s0, -1.2);
      at = e0.p;
      clearAround(at, 12);
      const walk = edgePos(lane.ri, lane.dir, s0, 1.6);
      if (idx.roadAt(walk.p, 0.2) >= 0 || inBuilding(walk.p, 0.5)) return null;
      if (where === 2)
        props.push({ kind: "busstop", x: walk.p[0], y: walk.p[1], heading: 90, angle: headingOf(e0.d[0], e0.d[1]) });
      else props.push({ kind: "hydrant", x: walk.p[0], y: walk.p[1], heading: 0 });
      for (let q = 0; q < n; q++) {
        const e = edgePos(lane.ri, lane.dir, s0 - q * 5.4, -1.2);
        vehicles.push({
          x: e.p[0],
          y: e.p[1],
          heading: headingOf(e.d[0], e.d[1]),
          color: r.pick(CAR_COLORS),
          kind: "car",
        });
      }
    }
    if (!inPatrol(at)) return null;
    const placeName = where === 0 && cw ? "횡단보도 위" : where === 2 ? "버스 정류장 앞" : "교차로 모퉁이(소화전 앞)";
    const q1 = choices(r, `${where === 0 && cw ? Math.min(n, lanes) : n}대`, ["1대", "2대", "3대", "4대"]);
    const q2 = choices(r, placeName, ["횡단보도 위", "교차로 모퉁이(소화전 앞)", "버스 정류장 앞", "주차장 안"]);
    const q3 = choices(r, "단속·견인 요청", ["단속·견인 요청", "구급차 요청", "할 일 없음", "소방차 요청"]);
    return {
      at,
      poi: {
        id: "parking",
        name: "불법 주정차",
        kind: "traffic",
        pos: at,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "불법으로 세운 차는 몇 대인가요?", ...q1 },
          { text: "어디에 세워 두었나요?", ...q2 },
          { text: "필요한 조치는?", ...q3 },
        ],
      } as ReconPoi,
    };
  };

  const suspicious: Make = () => {
    // 주차장 차량 털이: 순찰 구역 안 지상 주차장에 세워 둔 차 하나의 문 옆에 사람
    const lotCars = vehicles.filter(
      (v) =>
        v.simple &&
        inPatrol([v.x, v.y]) &&
        hots.some((h) => h.kind === "parking" && pointInPolygon([v.x, v.y], h.poly!)),
    );
    if (lotCars.length && r.f() < 0.4) {
      const car = r.pick(lotCars);
      const hd = car.heading;
      const sideV: XY = [Math.cos(rad(hd)), -Math.sin(rad(hd))];
      const pp: XY = [car.x + sideV[0] * 1.6, car.y + sideV[1] * 1.6];
      if (!inBuilding(pp, 0.3) && idx.roadAt(pp, 0.3) < 0) {
        keep.add(car);
        clearAround(pp, 6);
        const shirt = r.pick(SHIRTS.filter((c) => c !== "gray"));
        persons.push({ x: pp[0], y: pp[1], heading: (hd + 270) % 360, pose: 1, shirt });
        const lookout = r.f() < 0.4;
        if (lookout)
          persons.push({ x: pp[0] + 3, y: pp[1] + 2, heading: r.range(0, 360), pose: 3, shirt: r.pick(SHIRTS) });
        return suspiciousPoi(pp, 1, shirt, lookout);
      }
    }
    const s = sidewalkSpot();
    if (!s) return null;
    clearAround(s.p, 8);
    const act = r.int(0, 1);
    const shirt = r.pick(SHIRTS.filter((c) => c !== "gray"));
    const hd = headingOf(s.d[0], s.d[1]);
    if (act === 0) {
      // 담 넘기: 보도 바깥쪽 가장자리(차도 밖 3.6m) 길 따라 선 담 위에 앉은 사람
      const w = edgePos(s.ri, s.dir, s.s, 3.6);
      if (inBuilding(w.p, 0.3) || idx.roadAt(w.p, 0.3) >= 0) return null;
      props.push({ kind: "wall", x: w.p[0], y: w.p[1], heading: 90, angle: hd, len: 8, h: 2.2 });
      persons.push({ x: w.p[0], y: w.p[1], heading: (hd + 90) % 360, pose: 1, shirt, z: 2.2 });
    } else {
      // 주차된 차 문 열기: 차는 차도 가장자리, 사람은 그 옆 보도
      const car = edgePos(s.ri, s.dir, s.s, -1.3);
      vehicles.push({ x: car.p[0], y: car.p[1], heading: hd, color: r.pick(CAR_COLORS), kind: "car" });
      const pp = edgePos(s.ri, s.dir, s.s + 0.8, 0.9);
      persons.push({ x: pp.p[0], y: pp.p[1], heading: (hd + 270) % 360, pose: 1, shirt });
    }
    const lookout = r.f() < 0.4;
    if (lookout) {
      const l = edgePos(s.ri, s.dir, s.s + 3, 2.2);
      persons.push({ x: l.p[0], y: l.p[1], heading: r.range(0, 360), pose: 3, shirt: r.pick(SHIRTS) });
    }
    return suspiciousPoi(s.p, act, shirt, lookout);
  };
  const suspiciousPoi = (at: XY, act: number, shirt: string, lookout: boolean) => {
    const q1 = choices(r, act === 0 ? "담을 넘고 있다" : "주차된 차 문을 열려고 한다", [
      "담을 넘고 있다",
      "주차된 차 문을 열려고 한다",
      "가게 앞에서 줄을 서 있다",
      "쓰러져 있다",
    ]);
    const q2 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
    const q3 = choices(r, lookout ? "2명(한 명은 망을 봄)" : "1명", [
      "1명",
      "2명(한 명은 망을 봄)",
      "3명 이상",
      "없음",
    ]);
    const q4 = choices(r, "경찰 출동 요청(계속 감시)", [
      "경찰 출동 요청(계속 감시)",
      "구급차 요청",
      "소방차 요청",
      "할 일 없음",
    ]);
    return {
      at,
      poi: {
        id: "suspicious",
        name: "수상한 사람",
        kind: "suspicious",
        pos: at,
        h: act === 0 ? 2.8 : 1,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "수상한 사람은 무엇을 하고 있나요?", ...q1 },
          { text: "수상한 사람의 윗옷 색은?", ...q2 },
          { text: "관련된 사람은 몇 명인가요?", ...q3 },
          { text: "가장 알맞은 조치는?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const fight: Make = () => {
    // 공원 길·광장(역 광장·G타워 광장·놀이터)·건물 앞마당·보도
    const u = r.f();
    const s = (u < 0.3 ? parkSpot() : u < 0.55 ? plazaSpot() : u < 0.75 ? frontSpot() : null) ?? sidewalkSpot();
    if (!s) return null;
    const [x, y] = s.p;
    clearAround(s.p, 8);
    const n = r.int(3, 5);
    const down = r.f() < 0.6;
    for (let q = 0; q < n; q++) {
      const a = (q / n) * Math.PI * 2;
      persons.push({
        x: x + Math.cos(a) * 1.3,
        y: y + Math.sin(a) * 1.3,
        heading: ((((-a * 180) / Math.PI + 270) % 360) + 360) % 360,
        pose: down && q === 0 ? 0 : 2,
        shirt: r.pick(SHIRTS),
      });
    }
    const q1 = choices(r, "여러 사람이 싸우고 있다(폭행)", [
      "여러 사람이 싸우고 있다(폭행)",
      "버스를 기다리고 있다",
      "공연을 보고 있다",
      "교통정리를 하고 있다",
    ]);
    const q2 = choices(
      r,
      countBand(n, [
        [1, 2, "2명 이하"],
        [3, 3, "3명"],
        [4, 4, "4명"],
        [5, 99, "5명 이상"],
      ]),
      ["2명 이하", "3명", "4명", "5명 이상"],
    );
    const q3 = choices(r, down ? "있다" : "없다", ["있다", "없다"]);
    const q4 = choices(r, down ? "경찰·구급차" : "경찰", ["경찰", "경찰·구급차", "소방차", "견인차"]);
    return {
      at: s.p,
      poi: {
        id: "fight",
        name: "공원·보도 위 다툼",
        kind: "crime",
        pos: s.p,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "사람들은 지금 어떻게 하고 있나요?", ...q1 },
          { text: "관련된 사람은 몇 명인가요?", ...q2 },
          { text: "쓰러진 사람이 있나요?", ...q3 },
          { text: "필요한 지원은?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const terror: Make = () => {
    // 사람이 많이 드나드는 곳: 역 출구 앞 보도, 이름 있는 건물 정문 앞, 큰 광장(지도에서 아는 중점 지점).
    // 자리는 출구·정문 둘레 5m, 광장 안 아무 곳(같은 자리가 되풀이되지 않게)
    const exits = hots.filter((h) => h.kind === "exit");
    const doors = hots.filter((h) => h.kind === "door");
    let spot: XY | null = null;
    let ent: Hotspot | null = null;
    for (let tries = 0; tries < 16 && !spot; tries++) {
      const u = r.f();
      const pool = u < 0.45 ? exits : u < 0.75 ? doors : [];
      if (pool.length) {
        const e = r.pick(pool);
        const a = r.range(0, Math.PI * 2);
        const p: XY = [e.at[0] + Math.cos(a) * 5, e.at[1] + Math.sin(a) * 5];
        // 출입구 앞 보도(차도 가장자리에서 6m 안)나 산책로·광장·앞마당
        const walkway = idx.roadAt(p, 6) >= 0 || idx.onPath(p, 3) || idx.inKind("plaza", p) || e.kind === "door";
        if (walkway && inPatrol(p) && idx.roadAt(p, 1) < 0 && !inBuilding(p, 1) && !inWater(p)) {
          spot = p;
          ent = e;
        }
      } else {
        const q = plazaSpot();
        if (q) spot = q.p;
      }
    }
    if (!spot) return null;
    const [x, y] = spot;
    clearAround(spot, 16);
    if (ent?.kind === "exit")
      props.push({
        kind: "station",
        x: ent.at[0],
        y: ent.at[1],
        heading: 0,
        angle: headingOf(ent.at[0] - x, ent.at[1] - y),
      });
    const item = r.int(0, 2);
    props.push({ kind: (["suitcase", "backpack", "box"] as const)[item], x, y });
    const want = r.pick([0, 3, 8, 14, 20]);
    let crowd = 0;
    for (let q = 0; q < want * 6 && crowd < want; q++) {
      const a = r.range(0, Math.PI * 2);
      const d = r.range(2, 9);
      const p: XY = [x + Math.cos(a) * d, y + Math.sin(a) * d];
      if (inBuilding(p, 0.3) || inWater(p) || (ent && near(p, ent.at) < 3.5)) continue;
      persons.push({ x: p[0], y: p[1], heading: r.range(0, 360), pose: 3, shirt: r.pick(SHIRTS) });
      crowd++;
    }
    const q1 = choices(r, ["여행 가방", "배낭", "종이 상자"][item], ["여행 가방", "배낭", "종이 상자", "쓰레기 봉투"]);
    const q2 = choices(
      r,
      countBand(crowd, [
        [0, 0, "없음"],
        [1, 5, "1~5명"],
        [6, 15, "6~15명"],
        [16, 999, "16명 이상"],
      ]),
      ["없음", "1~5명", "6~15명", "16명 이상"],
    );
    const q3 = choices(r, "주변 통제·대피, 폭발물 처리반 요청", [
      "주변 통제·대피, 폭발물 처리반 요청",
      "드론을 내려 직접 확인",
      "분실물이니 무시",
      "청소 요청",
    ]);
    return {
      at: spot,
      poi: {
        id: "terror",
        name:
          ent?.kind === "exit" ? "역 출입구 앞 방치된 물건" : ent ? "건물 정문 앞 방치된 물건" : "광장의 방치된 물건",
        kind: "terror",
        pos: spot,
        h: 0.4,
        question: "",
        options: [],
        answer: 0,
        report: ent ? `${ent.name} 앞에 주인 없는 물건이 한참 놓여 있다` : undefined,
        questions: [
          { text: "주인 없이 놓여 있는 물건은?", ...q1 },
          { text: "물건 둘레 10m 안의 사람은 대략 몇 명인가요?", ...q2 },
          { text: "가장 먼저 할 조치는?", ...q3 },
        ],
      } as ReconPoi,
    };
  };

  const collapse: Make = () => {
    // 공원 길·건물 출입구 앞 보도·보도
    const u = r.f();
    const s = (u < 0.4 ? parkSpot() : u < 0.7 ? frontSpot() : null) ?? sidewalkSpot();
    if (!s) return null;
    const [x, y] = s.p;
    clearAround(s.p, 7);
    const shirt = r.pick(SHIRTS.filter((c) => c !== "gray"));
    persons.push({ x, y, heading: headingOf(s.d[0], s.d[1]), pose: 0, shirt });
    const helpers = r.int(0, 2);
    for (let q = 0; q < helpers; q++)
      persons.push({
        x: x + s.d[0] * (q === 0 ? 1.3 : -1.5),
        y: y + s.d[1] * (q === 0 ? 1.3 : -1.5),
        heading: r.range(0, 360),
        pose: q === 0 ? 1 : 2,
        shirt: r.pick(SHIRTS),
      });
    const q2 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
    const q3 = choices(r, helpers === 0 ? "아무도 없다" : helpers === 1 ? "1명" : "2명", [
      "아무도 없다",
      "1명",
      "2명",
      "5명 이상",
    ]);
    const q4 = choices(r, "구급차(119)·경찰 출동", [
      "구급차(119)·경찰 출동",
      "견인차",
      "소방차(화재 진압)",
      "할 일 없음",
    ]);
    return {
      at: s.p,
      poi: {
        id: "collapse",
        name: "쓰러진 사람",
        kind: "person",
        pos: s.p,
        h: 0.4,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "쓰러진 사람의 윗옷 색은?", ...q2 },
          { text: "곁에서 돕는 사람은 몇 명인가요?", ...q3 },
          { text: "필요한 지원은?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const roadPerson: Make = () => {
    for (let tries = 0; tries < 30; tries++) {
      const ri = r.pick(P.carRoads);
      const rd = roads[ri];
      const L = roadLen(ri);
      if (L < 50 || rd.cls.endsWith("_link")) continue;
      const dir: 1 | -1 = rd.oneway || r.f() < 0.5 ? 1 : -1;
      const lp = lanePos(ri, dir, r.range(15, L - 15), r.int(0, laneCount(rd) - 1));
      if (!inPatrol(lp.p) || nearJunction(lp.p, 22)) continue;
      clearAround(lp.p, 10);
      const shirt = r.pick(SHIRTS.filter((c) => c !== "gray" && c !== "black"));
      persons.push({ x: lp.p[0], y: lp.p[1], heading: r.range(0, 360), pose: 1, shirt, road: true });
      const big = rd.cls === "secondary" || laneCount(rd) >= 2;
      const q2 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
      const q3 = choices(r, big ? "큰길(여러 차로)" : "이면도로(한 차로)", [
        "큰길(여러 차로)",
        "이면도로(한 차로)",
        "공원 안",
        "건물 옥상",
      ]);
      const q4 = choices(r, "경찰 출동(차량 통제·보호 조치)", [
        "경찰 출동(차량 통제·보호 조치)",
        "견인차",
        "소방차(화재 진압)",
        "할 일 없음",
      ]);
      return {
        at: lp.p,
        poi: {
          id: "roadPerson",
          name: "차도 위 사람",
          kind: "person",
          pos: lp.p,
          h: 0.8,
          question: "",
          options: [],
          answer: 0,
          questions: [
            { text: "그 사람의 윗옷 색은?", ...q2 },
            { text: "어떤 길인가요?", ...q3 },
            { text: "필요한 조치는?", ...q4 },
          ],
        } as ReconPoi,
      };
    }
    return null;
  };

  const rooftop: Make = () => {
    // 낮은 건물(12~45m, 대표 건물 빼고) 옥상 끝(길 쪽 변)에 걸터앉은 사람
    const cand = city.buildings.filter(
      // 순찰 높이(30m)에서 내려다보이는 낮은 건물(12~20m)
      (b) => b.h >= 12 && b.h <= 20 && !landmarkOf(b) && massOf(b).tiers.length > 0 && b.pts.some(inPatrol),
    );
    for (let tries = 0; tries < 15 && cand.length; tries++) {
      const b = r.pick(cand);
      const ccw = polygonArea(b.pts) > 0;
      const ring = ccw ? b.pts : b.pts.slice().reverse();
      const edges = ring
        .map((p, i) => ({ p, q: ring[(i + 1) % ring.length] }))
        .filter(({ p, q }) => near(p, q) >= 8)
        .map(({ p, q }) => {
          const l = near(p, q);
          const d: XY = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
          const out: XY = [d[1], -d[0]];
          const m: XY = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          return { m, out };
        })
        .filter(({ m, out }) => inPatrol(m) && !inBuilding([m[0] + out[0] * 5, m[1] + out[1] * 5]));
      if (!edges.length) continue;
      const e = r.pick(edges);
      const x = e.m[0] - e.out[0] * 0.6;
      const y = e.m[1] - e.out[1] * 0.6;
      if (!pointInPolygon([x, y], b.pts)) continue;
      const shirt = r.pick(SHIRTS.filter((c) => c !== "gray"));
      persons.push({ x, y, heading: headingOf(e.out[0], e.out[1]), pose: 1, shirt, z: b.h });
      const floors = b.levels ?? Math.round(b.h / 3.2);
      const q2 = choices(r, floors <= 5 ? "5층 이하" : floors <= 10 ? "6~10층" : "11층 이상", [
        "5층 이하",
        "6~10층",
        "11층 이상",
        "1층",
      ]);
      const q3 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
      const q4 = choices(r, "경찰·소방(에어매트)·구급차 출동", [
        "경찰·소방(에어매트)·구급차 출동",
        "견인차",
        "할 일 없음",
        "교통 통제만",
      ]);
      return {
        at: [x, y],
        poi: {
          id: "rooftop",
          name: "옥상 끝의 사람",
          kind: "person",
          pos: [x, y],
          h: b.h + 0.9,
          question: "",
          options: [],
          answer: 0,
          questions: [
            { text: "건물은 대략 몇 층인가요?", ...q2 },
            { text: "그 사람의 윗옷 색은?", ...q3 },
            { text: "필요한 지원은?", ...q4 },
          ],
        } as ReconPoi,
      };
    }
    return null;
  };

  const pursuit: Make = () => {
    // 도주 차량: 길로 이어진 교차로 넷이 이루는 블록 둘레를 돈다(오른쪽 차로 쪽으로 비켜)
    const loops = blockLoops(P, r, route);
    if (!loops.length) return null;
    const loop = r.pick(loops);
    const k0 = r.int(0, loop.length - 1);
    const path = [...loop.slice(k0), ...loop.slice(0, k0)];
    const color = r.pick(["white", "black", "gray", "silver", "blue", "red", "yellow"]);
    const kind = r.f() < 0.75 ? "car" : "truck";
    vehicles.push({ x: path[0][0], y: path[0][1], heading: 0, color, kind, hazard: false, chase: true });
    const q1 = choices(r, COLOR_NAME[color], Object.values(COLOR_NAME));
    const q2 = choices(r, kind === "car" ? "승용차" : "트럭", ["승용차", "트럭", "버스", "오토바이"]);
    const q3 = choices(r, "놓치지 않게 따라가며 위치를 계속 알림(순찰차 유도)", [
      "놓치지 않게 따라가며 위치를 계속 알림(순찰차 유도)",
      "드론으로 앞을 막아 세움",
      "번호판만 찍고 귀환",
      "구급차 요청",
    ]);
    return {
      at: centroid(loop),
      poi: {
        id: "pursuit",
        name: "도주 차량",
        kind: "pursuit",
        pos: path[0],
        h: 1.2,
        path,
        speed: r.range(10, 13),
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "도주 차량의 색은?", ...q1 },
          { text: "도주 차량의 종류는?", ...q2 },
          { text: "가장 알맞은 조치는?", ...q3 },
        ],
      } as ReconPoi,
    };
  };

  const byId: Record<string, Make> = {
    collapse,
    roadPerson,
    rooftop,
    accident,
    suspicious,
    fight,
    terror,
    congestion,
    parking: illegalParking,
    pursuit,
  };
  const must = (opts.must ?? []).map((id) => byId[id]).filter(Boolean);
  const makers: Make[] = [...must, ...r.shuffle(Object.values(byId).filter((m) => !must.includes(m)))];
  const want = r.int(3, 5);
  const incidents: { poi: ReconPoi; at: XY; objs: { inc?: number }[] }[] = [];
  const done = new Set<Make>();
  for (let pass = 0; pass < 6 && incidents.length < want; pass++)
    for (const m of makers) {
      if (incidents.length >= want) break;
      if (done.has(m)) continue;
      const snap = [vehicles.slice(), persons.slice(), props.slice()] as const;
      const it = m();
      if (it && incidents.every((o) => near(o.at, it.at) > 60)) {
        const before = new Set<object>([...snap[0], ...snap[1], ...snap[2]]);
        const objs = [...vehicles, ...persons, ...props].filter((o) => !before.has(o));
        for (const o of objs) keep.add(o);
        incidents.push({ ...it, objs });
        done.add(m);
      } else {
        vehicles.splice(0, vehicles.length, ...snap[0]);
        persons.splice(0, persons.length, ...snap[1]);
        props.splice(0, props.length, ...snap[2]);
      }
    }
  // 배경 사람: 건물 안·상황 둘레 16m 안으로 걸어 들어가지 않게(사람 수 문항이 흔들리지 않게)
  for (let i = persons.length - 1; i >= 0; i--) {
    const q = persons[i];
    if (keep.has(q)) continue;
    if (inBuilding([q.x, q.y])) persons.splice(i, 1);
    else if (q.walkTo) {
      const a: XY = [q.x, q.y];
      if (incidents.some(({ at }) => segDist(at, a, q.walkTo!) < 16)) q.walkTo = undefined;
    } else if (incidents.some(({ at }) => near(at, [q.x, q.y]) < 12)) persons.splice(i, 1);
  }
  for (let i = vehicles.length - 1; i >= 0; i--) {
    const v = vehicles[i];
    if (keep.has(v)) continue;
    if (incidents.some(({ at }) => near(at, [v.x, v.y]) < 10)) vehicles.splice(i, 1);
  }

  // 차를 더(배경): 순찰 선에서 먼 지상 주차장과 단지 안 길(service) 가장자리 주차.
  // 상황 생성과 같은 난수(r)를 쓰면 seed마다 상황이 바뀌므로 따로 둔 난수로, 상황 둘레 12m·다른 차 4.5m 안은 비운다
  {
    const r2 = rng(seed ^ 0x3c4a1);
    const clear = (p: XY) =>
      !inBuilding(p, 1) &&
      !inWater(p) &&
      !incidents.some(({ at }) => near(at, p) < 12) &&
      !vehicles.some((v) => Math.abs(v.x - p[0]) < 4.5 && Math.abs(v.y - p[1]) < 4.5);
    let extra = 0;
    for (const a of city.areas) {
      if (a.kind !== "parking" || extra > 260) continue;
      const ar = Math.abs(polygonArea(a.pts));
      if (ar < 150 || ar > 12000) continue;
      const ob = orientedBox(a.pts);
      const v: XY = [-ob.u[1], ob.u[0]];
      for (let t = -ob.len / 2 + 2; t < ob.len / 2 - 2; t += 2.7)
        for (let w = -ob.wid / 2 + 3; w < ob.wid / 2 - 2.5; w += 6) {
          const p: XY = [ob.c[0] + ob.u[0] * t + v[0] * w, ob.c[1] + ob.u[1] * t + v[1] * w];
          if (r2.f() > 0.7 || !pointInPolygon(p, a.pts) || idx.roadAt(p, 0.5) >= 0 || !clear(p)) continue;
          vehicles.push({
            x: p[0],
            y: p[1],
            heading: headingOf(v[0], v[1]),
            color: r2.pick(CAR_COLORS),
            kind: "car",
            simple: true,
          });
          extra++;
        }
    }
    // 단지 안 길: 길 가장자리 밖에 나란히(다니는 차는 이 길로 들어오지 않는다)
    for (const rd of roads) {
      if (rd.cls !== "service" || extra > 420) continue;
      const L = polylineLength(rd.pts);
      for (let d = 6; d < L - 6; d += 6.5)
        for (const side of [1, -1]) {
          if (r2.f() > 0.35) continue;
          const at = alongPolyline(rd.pts, d);
          const n: XY = [at.dir[1] * side, -at.dir[0] * side];
          const off = rd.w / 2 + 1.1;
          const p: XY = [at.p[0] + n[0] * off, at.p[1] + n[1] * off];
          if (idx.roadAt(p, 0.3) >= 0 || !clear(p)) continue;
          vehicles.push({
            x: p[0],
            y: p[1],
            heading: headingOf(at.dir[0], at.dir[1]),
            color: r2.pick(CAR_COLORS),
            kind: "car",
            simple: true,
          });
          extra++;
        }
    }
  }

  const mixed = r.shuffle(incidents);
  const lateN = r.int(0, Math.min(2, mixed.length - 1));
  const tStart = mixed.map((it, i) => (i < lateN && !opts.must?.includes(it.poi.id) ? r.int(45, 150) : 0));
  const pois = mixed.map(({ poi, objs }, i): ReconPoi => {
    for (const o of objs) o.inc = i;
    const sit = choices(r, SITUATION[poi.id], Object.values(SITUATION));
    return {
      ...poi,
      name: `상황 ${i + 1}`,
      t_start: tStart[i],
      report: poi.report ?? REPORT_112[poi.id],
      questions: [{ text: "현장 상황은 무엇인가요?", ...sit }, ...(poi.questions ?? [])],
    };
  });

  const g = gridAngle(roads);
  const look_dirs = [0, 1, 2, 3].map((k) => {
    const deg = (g + k * 90) % 360;
    return { deg, name: `${BEARING8[Math.round(deg / 45) % 8]}` };
  });
  const cityData: CityData = {
    streets: [],
    junctions: J.map((j): [number, number, number, number] => {
      const s = (j.major ? JR_MAJOR : JR_MINOR) * 2;
      return [j.x, j.y, s, s];
    }),
    sidewalks: [],
    crosswalks: [],
    alleys: [],
    open: [],
    bstyle: [],
    persons,
    props,
    signals: [],
  };
  const m = mission;
  return {
    ...base,
    id: `songdo-${area}-${seed}`,
    title: `${SONGDO_TITLE} ${m.name} · 경찰 상황`,
    start: m.start,
    pilot: m.pilot,
    start_name: m.start_name,
    waypoints: m.waypoints,
    waypoint_names: m.waypoint_names,
    route: m.route,
    hotspots: hots.map((h) => ({ kind: h.kind, at: h.at, name: h.name })),
    area_name: m.name,
    brief: m.brief,
    look_dirs,
    waypoint_radius_m: 10,
    waypoint_alt_tol_m: 6,
    buildings: [],
    footprints: P.footprints,
    attribution: f.source.attribution,
    pois,
    vehicles,
    rooftop: [],
    roads: [],
    lots: [],
    city: cityData,
    real: city,
  };
}

/** 정답과 45°보다 멀리 떨어진 방위들(보기: 헷갈릴 만큼 가까운 방위는 빼고) */
function farBearings(right: string) {
  const i = BEARING8.indexOf(right as (typeof BEARING8)[number]);
  return BEARING8.filter((_, k) => {
    const d = Math.min((k - i + 8) % 8, (i - k + 8) % 8);
    return d >= 2;
  });
}

/** 블록 둘레 고리: 길로 이어진 교차로 넷(a→b→c→d→a), 둘레 250~900m, 고리 길이의 절반 이상이 순찰 선 30m 안(두 변 이상을
 * 순찰 선이 따라간다), 한쪽으로만 도는 볼록 사각형.
 * 길 가운데(나뉜 차로면 가운데 분리대)에서 진행 방향 오른쪽 차로로 비켜 둔다 */
function blockLoops(P: Prep, r: ReturnType<typeof rng>, route: XY[]): XY[][] {
  const J = P.city.junctions;
  const pos = (k: number): XY => [J[k].x, J[k].y];
  const out: XY[][] = [];
  const seen = new Set<string>();
  /** 고리 둘레 중 순찰 선 30m 안인 몫(5m 간격 점으로) */
  const inBand = (pts: XY[]) => {
    let n = 0;
    let k = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (let s = 0; s < l; s += 5, k++) {
        const t = s / l;
        if (routeDist(route, [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]) < 30) n++;
      }
    }
    return k ? n / k : 0;
  };
  for (let a = 0; a < J.length; a++) {
    if (!J[a].major || routeDist(route, pos(a)) > 30) continue;
    for (const b of P.links[a])
      for (const c of P.links[b]) {
        if (c === a) continue;
        for (const d of P.links[c]) {
          if (d === a || d === b || !P.links[d].has(a)) continue;
          const ks = [a, b, c, d];
          const key = [...ks].sort((x, y) => x - y).join(",");
          if (seen.has(key)) continue;
          const pts = ks.map(pos);
          let per = 0;
          let sign = 0;
          let convex = true;
          for (let i = 0; i < 4; i++) {
            const p = pts[i];
            const q = pts[(i + 1) % 4];
            const w = pts[(i + 2) % 4];
            per += Math.hypot(q[0] - p[0], q[1] - p[1]);
            const cr = (q[0] - p[0]) * (w[1] - q[1]) - (q[1] - p[1]) * (w[0] - q[0]);
            if (sign === 0) sign = Math.sign(cr);
            else if (Math.sign(cr) !== sign) convex = false;
          }
          if (!convex || per < 250 || per > 900) continue;
          seen.add(key);
          if (inBand(pts) < 0.5) continue;
          // 반시계로 돌면 오른쪽 = 바깥. 다리마다 오른쪽 차로 쪽으로 비킨 거리(나뉜 차로면 그 차로 가운데)
          const ring = polygonArea(pts) > 0 ? pts : pts.slice().reverse();
          const offs = ring.map((p, i) => legOffset(P, p, ring[(i + 1) % 4]));
          const shifted = ring.map((p, i) => {
            const prev = ring[(i + 3) % 4];
            const next = ring[(i + 1) % 4];
            const n1 = rightN(prev, p);
            const n2 = rightN(p, next);
            const o1 = offs[(i + 3) % 4];
            const o2 = offs[i];
            return [p[0] + n1[0] * o1 + n2[0] * o2, p[1] + n1[1] * o1 + n2[1] * o2] as XY;
          });
          out.push(shifted);
        }
      }
  }
  return r.shuffle(out).slice(0, 8);
}
const rightN = (a: XY, b: XY): XY => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
};
/** a→b 다리를 따라 달릴 차로까지 오른쪽 거리: 같은 방향 일방 차로(나뉜 차로)가 오른쪽에 있으면 그 가운데, 아니면 3m */
function legOffset(P: Prep, a: XY, b: XY) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const d: XY = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const m: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const rn = rightN(a, b);
  let best = 3;
  let bestD = Infinity;
  for (const ri of P.carRoads) {
    const rd = P.city.roads[ri];
    if (!rd.oneway) continue;
    for (let i = 0; i + 1 < rd.pts.length; i++) {
      const p = rd.pts[i];
      const q = rd.pts[i + 1];
      const ll = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      if (((q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1]) / ll < 0.9) continue;
      const dd = segDist(m, p, q);
      const side = (m[0] - p[0]) * rn[0] + (m[1] - p[1]) * rn[1];
      // 차로가 다리 오른쪽(가운데선 기준)으로 20m 안
      const lat = -side;
      if (dd < 20 && lat > 0 && dd < bestD) {
        bestD = dd;
        best = Math.min(18, dd + rd.w / 4);
      }
    }
  }
  return best;
}
