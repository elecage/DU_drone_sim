// 실제 지형 바탕 지도(OpenStreetMap에서 tools/osm2recon.mjs로 바꾼 maps/recon-*.json)의 자료 모양과 평면 기하 도우미.
// 좌표는 x = 동·y = 북(m). 화면(realcity.ts)·임무 생성(songdoGen.ts)·데모 조종사가 함께 쓴다(Babylon 없이).

export type XY = [number, number];

export interface RealBuilding {
  id: number;
  /** 겉모양 종류(변환기가 OSM building 태그로 정함) */
  kind: "apt" | "office" | "hotel" | "retail" | "school" | "civic" | "shop" | "low";
  h: number;
  /** 바닥 윤곽(반시계, 닫는 점 없음) */
  pts: XY[];
  name?: string;
  type?: string;
  levels?: number;
}
export interface RealArea {
  kind: "landuse" | "parking" | "green" | "plaza" | "water" | "island";
  pts: XY[];
  use?: string;
  name?: string;
}
export interface RealRoad {
  id: number;
  cls: string;
  /** 차도 폭(m) */
  w: number;
  pts: XY[];
  name?: string;
  /** 일방(나뉜 차로의 한쪽): pts 방향으로만 다닌다 */
  oneway?: number;
  bridge?: number;
  lanes?: number;
}
export interface RealPath {
  cls: string;
  w: number;
  pts: XY[];
  bridge?: number;
}
export interface RealJunction {
  x: number;
  y: number;
  major: number;
  names: string[];
}
/** 변환기가 만든 지도 파일 전체 */
export interface RealMapFile {
  id: string;
  title: string;
  source: { attribution: string; license: string; exported: string | null };
  rect: [number, number, number, number];
  buildings: RealBuilding[];
  areas: RealArea[];
  roads: RealRoad[];
  paths: RealPath[];
  junctions: RealJunction[];
  /** 순찰 시나리오(송도 서쪽·동쪽): 같은 지도, 다른 순찰 구역 */
  missions: RealMission[];
}
/** 순찰 선의 한 점: wp = 채점 경로점 번호, face = 이 점까지 오는 구간을 옆걸음으로 날 때의 기수(도), side = 그 건물 이름 */
export interface PatrolNode {
  at: XY;
  wp?: number;
  face?: number;
  side?: string;
}
/** 순찰 시나리오(osm2recon.mjs planMission) */
export interface RealMission {
  id: string;
  name: string;
  /** 브리핑: 오늘 맡은 구역 */
  brief?: string;
  start: XY;
  pilot: XY;
  start_name: string;
  waypoints: [number, number, number][];
  waypoint_names: string[];
  /** 출발 뒤 순서대로 지나는 점(경로점·경유점·옆걸음). 출발점으로 돌아오는 길은 적지 않는다 */
  route: PatrolNode[];
  /** 둘레 띠(벽에서 0~20m)를 순찰 구역에 넣는 건물 id */
  fronts: number[];
}
/** 횡단보도: 가운데, 길 방향(도, 북 0 시계), 길이(길을 가로지르는 폭)·너비 */
export interface RealCrosswalk {
  x: number;
  y: number;
  heading: number;
  len: number;
  width: number;
}
/** 화면이 그릴 실제 지형(지도 파일 + 임무 생성이 더한 횡단보도) */
export interface RealCity {
  id: string;
  attribution: string;
  rect: [number, number, number, number];
  buildings: RealBuilding[];
  areas: RealArea[];
  roads: RealRoad[];
  paths: RealPath[];
  junctions: RealJunction[];
  crosswalks: RealCrosswalk[];
}

// ── 평면 기하 ──
export function polygonArea(pts: XY[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}
export function centroid(pts: XY[]): XY {
  const a = polygonArea(pts);
  if (Math.abs(a) < 1e-9) {
    const n = pts.length || 1;
    return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    const f = x0 * y1 - x1 * y0;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}
export function pointInPolygon(p: XY, poly: XY[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/** 점 p와 선분 a–b 거리 */
export function segDist(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
}
/** 점과 다각형(윤곽) 거리, 안이면 0 */
export function polygonDist(p: XY, poly: XY[]) {
  if (pointInPolygon(p, poly)) return 0;
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}
const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** 선분 a–b와 다각형 사이 수평 거리(지나가면 0) */
export function segPolygonDist(a: XY, b: XY, poly: XY[]) {
  if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return 0;
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (cross(a, b, p) * cross(a, b, q) < 0 && cross(p, q, a) * cross(p, q, b) < 0) return 0;
    d = Math.min(d, segDist(p, a, b), segDist(q, a, b), segDist(a, p, q), segDist(b, p, q));
  }
  return d;
}
/** 꺾은선 위 점(진행 거리 s)과 그 자리 방향(단위 벡터) */
export function alongPolyline(pts: XY[], s: number): { p: XY; dir: XY } {
  let left = s;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= l || i + 2 === pts.length) {
      const f = l > 0 ? Math.max(0, Math.min(1, left / l)) : 0;
      const dir: XY = l > 0 ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : [0, 1];
      return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], dir };
    }
    left -= l;
  }
  return { p: pts[0], dir: [0, 1] };
}
export function polylineLength(pts: XY[]) {
  let l = 0;
  for (let i = 0; i + 1 < pts.length; i++) l += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return l;
}
/** 방향(단위 벡터 또는 dx, dy) → heading(도, 북 0 시계) */
export const headingOf = (dx: number, dy: number) => ((((Math.atan2(dx, dy) * 180) / Math.PI) % 360) + 360) % 360;
/** 여덟 방위 이름 */
export const BEARING8 = ["북쪽", "북동쪽", "동쪽", "남동쪽", "남쪽", "남서쪽", "서쪽", "북서쪽"] as const;
export const bearing8 = (dx: number, dy: number) => BEARING8[Math.round(headingOf(dx, dy) / 45) % 8];

/** 단순 다각형(반시계든 시계든) 귀 자르기 삼각형 분할: 꼭짓점 번호 세 개씩 */
export function triangulate(pts: XY[]): number[] {
  const n = pts.length;
  if (n < 3) return [];
  const ccw = polygonArea(pts) > 0;
  const idx = [...Array(n).keys()];
  if (!ccw) idx.reverse();
  const out: number[] = [];
  const inTri = (p: XY, a: XY, b: XY, c: XY) =>
    cross(a, b, p) >= -1e-12 && cross(b, c, p) >= -1e-12 && cross(c, a, p) >= -1e-12;
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length];
      const ib = idx[i];
      const ic = idx[(i + 1) % idx.length];
      const a = pts[ia];
      const b = pts[ib];
      const c = pts[ic];
      if (cross(a, b, c) <= 1e-12) continue; // 오목한 꼭짓점
      let ear = true;
      for (const k of idx) {
        if (k === ia || k === ib || k === ic) continue;
        const p = pts[k];
        if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1]))
          continue;
        if (inTri(p, a, b, c)) {
          ear = false;
          break;
        }
      }
      if (!ear) continue;
      out.push(ia, ib, ic);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  // 남은 것(3개, 또는 귀를 못 찾은 꼬인 다각형)은 부채꼴로
  for (let i = 1; i + 1 < idx.length; i++) out.push(idx[0], idx[i], idx[i + 1]);
  return out;
}

/** 다각형을 볼록 다각형(clip)으로 자른다(Sutherland–Hodgman) */
export function clipToConvex(subject: XY[], clip: XY[]): XY[] {
  let out = subject;
  const ccw = polygonArea(clip) > 0;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const inside = (p: XY) => (ccw ? cross(a, b, p) >= 0 : cross(a, b, p) <= 0);
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k];
      const q = inp[(k + 1) % inp.length];
      const ip = inside(p);
      const iq = inside(q);
      if (ip) out.push(p);
      if (ip !== iq) {
        const d1 = cross(a, b, p);
        const d2 = cross(a, b, q);
        const t = d1 / (d1 - d2);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  return out;
}

/** 가장 작은 둘레 직사각형(변 방향 중에서): 가운데, 긴 축 방향(단위), 긴 변·짧은 변 길이 */
export function orientedBox(pts: XY[]): { c: XY; u: XY; len: number; wid: number } {
  let best = { c: pts[0], u: [1, 0] as XY, len: 0, wid: 0, area: Infinity };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const u: XY = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const v: XY = [-u[1], u[0]];
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const p of pts) {
      const pu = p[0] * u[0] + p[1] * u[1];
      const pv = p[0] * v[0] + p[1] * v[1];
      u0 = Math.min(u0, pu);
      u1 = Math.max(u1, pu);
      v0 = Math.min(v0, pv);
      v1 = Math.max(v1, pv);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area) {
      const cu = (u0 + u1) / 2;
      const cv = (v0 + v1) / 2;
      const c: XY = [u[0] * cu + v[0] * cv, u[1] * cu + v[1] * cv];
      const long = u1 - u0 >= v1 - v0;
      best = {
        c,
        u: long ? u : v,
        len: Math.max(u1 - u0, v1 - v0),
        wid: Math.min(u1 - u0, v1 - v0),
        area,
      };
    }
  }
  return { c: best.c, u: best.u, len: best.len, wid: best.wid };
}

/** 다각형을 가운데(c) 기준으로 k배 */
export const scalePolygon = (pts: XY[], k: number, c: XY = centroid(pts)): XY[] =>
  pts.map(([x, y]) => [c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k]);

/** 다각형을 d m만큼 안으로 줄인 근사(꼭짓점마다 두 변의 안쪽 법선 평균으로 옮김; 작은 d에서만) */
export function insetPolygon(pts: XY[], d: number): XY[] {
  const ccw = polygonArea(pts) > 0 ? 1 : -1;
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n];
    const b = pts[(i + 1) % n];
    const n1 = inward(a, p, ccw);
    const n2 = inward(p, b, ccw);
    let nx = n1[0] + n2[0];
    let ny = n1[1] + n2[1];
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    // 모서리에서 두 변까지 d가 되게(너무 뾰족하면 2d까지만)
    const cos = Math.max(0.5, nx * n1[0] + ny * n1[1]);
    return [p[0] + (nx * d) / cos, p[1] + (ny * d) / cos];
  });
}
function inward(a: XY, b: XY, ccw: number): XY {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  // 반시계 다각형의 안쪽 = 진행 방향 왼쪽
  return [(-(b[1] - a[1]) / l) * ccw, ((b[0] - a[0]) / l) * ccw];
}

/** 실제 지형 점 질의(격자 색인): 차도 위·길 위·건물 안·물 안 등을 빨리 묻는다 */
export class RealIndex {
  private cell = 25;
  private segs = new Map<string, { a: XY; b: XY; half: number; road: number; path: boolean }[]>();
  private polys = new Map<string, { pts: XY[]; kind: string; i: number; min: XY; max: XY }[]>();
  constructor(readonly city: Pick<RealCity, "roads" | "paths" | "buildings" | "areas">) {
    city.roads.forEach((r, i) => {
      for (let k = 0; k + 1 < r.pts.length; k++) this.addSeg(r.pts[k], r.pts[k + 1], r.w / 2, i, false);
    });
    city.paths.forEach((p) => {
      for (let k = 0; k + 1 < p.pts.length; k++) this.addSeg(p.pts[k], p.pts[k + 1], p.w / 2, -1, true);
    });
    city.buildings.forEach((b, i) => this.addPoly(b.pts, "building", i));
    city.areas.forEach((a, i) => {
      if (a.kind !== "landuse") this.addPoly(a.pts, a.kind, i);
    });
  }
  private keys(x0: number, y0: number, x1: number, y1: number) {
    const out: string[] = [];
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++)
      for (let j = Math.floor(y0 / c); j <= Math.floor(y1 / c); j++) out.push(`${i},${j}`);
    return out;
  }
  private addSeg(a: XY, b: XY, half: number, road: number, path: boolean) {
    const pad = half + 2;
    for (const k of this.keys(
      Math.min(a[0], b[0]) - pad,
      Math.min(a[1], b[1]) - pad,
      Math.max(a[0], b[0]) + pad,
      Math.max(a[1], b[1]) + pad,
    )) {
      const l = this.segs.get(k) ?? [];
      l.push({ a, b, half, road, path });
      this.segs.set(k, l);
    }
  }
  private addPoly(pts: XY[], kind: string, i: number) {
    const min: XY = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))];
    const max: XY = [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
    for (const k of this.keys(min[0], min[1], max[0], max[1])) {
      const l = this.polys.get(k) ?? [];
      l.push({ pts, kind, i, min, max });
      this.polys.set(k, l);
    }
  }
  private at(p: XY) {
    return `${Math.floor(p[0] / this.cell)},${Math.floor(p[1] / this.cell)}`;
  }
  /** 차도 위(가장자리에서 pad m 안 포함)면 그 차도 번호, 아니면 -1 */
  roadAt(p: XY, pad = 0): number {
    for (const s of this.segs.get(this.at(p)) ?? []) if (!s.path && segDist(p, s.a, s.b) <= s.half + pad) return s.road;
    return -1;
  }
  onPath(p: XY, pad = 0) {
    return (this.segs.get(this.at(p)) ?? []).some((s) => s.path && segDist(p, s.a, s.b) <= s.half + pad);
  }
  /** 그 자리의 넓이 있는 땅 종류(건물·물·섬·광장·공원·주차장) 중 하나라도 kind면 true. pad > 0이면 건물은 둘레 pad m까지 */
  inKind(kind: string, p: XY, pad = 0): boolean {
    for (const q of this.polys.get(this.at(p)) ?? []) {
      if (q.kind !== kind) continue;
      if (p[0] < q.min[0] - pad || p[0] > q.max[0] + pad || p[1] < q.min[1] - pad || p[1] > q.max[1] + pad) continue;
      if (pad > 0 ? polygonDist(p, q.pts) <= pad : pointInPolygon(p, q.pts)) return true;
    }
    // 둘레 pad가 다음 칸으로 넘는 큰 건물은 이웃 칸에도 들어 있다(addPoly가 둘레 사각형 칸마다 넣음)
    return false;
  }
  /** 그 자리 건물 번호(없으면 -1) */
  buildingAt(p: XY): number {
    for (const q of this.polys.get(this.at(p)) ?? []) if (q.kind === "building" && pointInPolygon(p, q.pts)) return q.i;
    return -1;
  }
}

/** 3D 선분 a–b가 각기둥(바닥 윤곽 pts × 높이 0~h)을 지나는지: sim-core footprint.rs Prism::segment_hits와 같은 규칙
 * (길이 비율 0.02~0.98 안에서만 — 끝점이 닿는 것은 가림이 아님) */
export function segmentHitsPrism(a: [number, number, number], b: [number, number, number], pts: XY[], h: number) {
  let t0 = 0.02;
  let t1 = 0.98;
  const dz = b[2] - a[2];
  if (Math.abs(dz) < 1e-12) {
    if (a[2] < 0 || a[2] > h) return false;
  } else {
    let u0 = (0 - a[2]) / dz;
    let u1 = (h - a[2]) / dz;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 > t1) return false;
  }
  const at = (t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return segPolygonDist(at(t0), at(t1), pts) === 0;
}
