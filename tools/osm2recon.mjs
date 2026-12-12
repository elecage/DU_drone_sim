#!/usr/bin/env node
// OpenStreetMap 내보내기(.osm XML) → 정찰 지도 JSON(maps/recon-songdo.json) 변환기.
// 앱이 돌 때가 아니라 미리(오프라인) 한 번 돌려 결과 JSON을 저장소에 넣는다. 의존성 없음(Node 20+).
//
//   node tools/osm2recon.mjs <입력.osm> [출력.json]     (출력 기본값: maps/recon-songdo.json)
//
// 좌표: 범위(bounds) 가운데를 원점으로 한 등장방형 투영, x = 동쪽, y = 북쪽(m), 0.1m로 반올림.
// 담는 것: 건물 바닥 윤곽(단순화)과 높이·이름·종류, 공원·정원·잔디·물(호수·수로)·용도 지역, 차도 중심선(등급·폭·이름),
// 공원 산책로·자전거길, 교차로(만나는 길 이름), 지하철역 출입구·버스 정류장, 순찰 임무 배치(이착륙장·경로점). 범위 밖은 잘라 낸다.
// 지하(tunnel·layer<0) 길과 지하철은 그리지 않는다. 지도 자료 © OpenStreetMap 기여자(ODbL).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const R_EARTH = 6371008.8;

// ── XML 읽기(OSM 0.6 형식만: node·way·relation, tag·nd·member) ──
const attr = (s, k) => {
  const m = new RegExp(`\\s${k}="([^"]*)"`).exec(s);
  return m ? decodeXml(m[1]) : undefined;
};
const decodeXml = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

export function parseOsm(xml) {
  const nodes = new Map();
  const ways = [];
  const relations = [];
  let bounds = null;
  const b = /<bounds\b([^>]*)\/>/.exec(xml);
  if (b)
    bounds = {
      minlat: Number(attr(b[1], "minlat")),
      minlon: Number(attr(b[1], "minlon")),
      maxlat: Number(attr(b[1], "maxlat")),
      maxlon: Number(attr(b[1], "maxlon")),
    };
  const tagsOf = (body) => {
    const t = {};
    for (const m of body.matchAll(/<tag\b([^>]*)\/>/g)) t[attr(m[1], "k")] = attr(m[1], "v");
    return t;
  };
  // 닫는 태그가 있는 요소와 스스로 닫는 요소 둘 다
  const re = /<(node|way|relation)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  for (const m of xml.matchAll(re)) {
    const [, kind, head, , body = ""] = m;
    const id = attr(head, "id");
    if (kind === "node") {
      nodes.set(id, { id, lat: Number(attr(head, "lat")), lon: Number(attr(head, "lon")), tags: tagsOf(body) });
    } else if (kind === "way") {
      const refs = [...body.matchAll(/<nd\b([^>]*)\/>/g)].map((n) => attr(n[1], "ref"));
      ways.push({ id, refs, tags: tagsOf(body) });
    } else {
      const members = [...body.matchAll(/<member\b([^>]*)\/>/g)].map((n) => ({
        type: attr(n[1], "type"),
        ref: attr(n[1], "ref"),
        role: attr(n[1], "role") ?? "",
      }));
      relations.push({ id, members, tags: tagsOf(body) });
    }
  }
  return { bounds, nodes, ways, relations };
}

// ── 좌표 ──
/** 범위 가운데를 원점으로 한 등장방형 투영(x 동·y 북, m) */
export function makeProjection(bounds) {
  const lat0 = (bounds.minlat + bounds.maxlat) / 2;
  const lon0 = (bounds.minlon + bounds.maxlon) / 2;
  const k = Math.PI / 180;
  const kx = k * R_EARTH * Math.cos(lat0 * k);
  const ky = k * R_EARTH;
  return {
    lat0,
    lon0,
    project: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
    unproject: (x, y) => [lat0 + y / ky, lon0 + x / kx],
    rect: [(bounds.minlon - lon0) * kx, (bounds.minlat - lat0) * ky, (bounds.maxlon - lon0) * kx, (bounds.maxlat - lat0) * ky],
  };
}
export const round1 = (v) => Math.round(v * 10) / 10;

// ── 높이 ──
/** height 값(예: "305", "15 m", "146m", "24'", "30 ft", "1,000")을 m로. 읽을 수 없으면 null */
export function parseHeight(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim().toLowerCase().replace(/,/g, "");
  const ftIn = /^(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)\s*")?$/.exec(s);
  if (ftIn) return Number(ftIn[1]) * 0.3048 + (ftIn[2] ? Number(ftIn[2]) * 0.0254 : 0);
  const m = /^(\d+(?:\.\d+)?)\s*(m|meters?|metres?|ft|feet)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return m[2] === "ft" || m[2] === "feet" ? n * 0.3048 : n;
}
const COMMERCIAL = new Set(["commercial", "office", "retail", "hotel", "supermarket", "hospital", "public"]);
/** 층 높이(m): 주거 3.0, 상업·업무 3.8, 그 밖 3.2 */
export const floorHeight = (type) => (type === "apartments" || type === "residential" ? 3.0 : COMMERCIAL.has(type) ? 3.8 : 3.2);
/** 종류별 기본 높이(m): 높이·층수 둘 다 없을 때 */
const DEFAULT_H = {
  apartments: 60,
  residential: 30,
  house: 7,
  commercial: 15,
  retail: 10,
  supermarket: 12,
  office: 40,
  hotel: 40,
  school: 15,
  kindergarten: 8,
  hospital: 25,
  public: 12,
  industrial: 10,
  boathouse: 5,
  garage: 4,
  shed: 3,
  roof: 4,
};
/** 건물 높이(m): height → building:levels × 층 높이 → 종류 기본값. height가 층수와 터무니없이 어긋나면 층수를 믿는다.
 * 높이·층수가 없는 작은 건물(바닥 150m² 미만: 공원 정자·안내소·매점 등)은 단층(5m)으로 본다 */
export function buildingHeight(tags, footArea = Infinity) {
  const type = tags.building ?? "yes";
  const levels = Number.parseFloat(tags["building:levels"] ?? "");
  const byLevels = Number.isFinite(levels) && levels > 0 ? levels * floorHeight(type) : null;
  const h = parseHeight(tags.height);
  if (h !== null && h > 0) {
    if (byLevels !== null && (h < levels * 2 || h > levels * 9)) return round1(byLevels);
    return round1(h);
  }
  if (byLevels !== null) return round1(byLevels);
  if (footArea < 150) return Math.min(5, DEFAULT_H[type] ?? 5);
  return DEFAULT_H[type] ?? 12;
}

// ── 기하 ──
export function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}
/** 다각형을 축 정렬 사각형 [x0, y0, x1, y1]로 자른다(Sutherland–Hodgman). 닫는 점 없이 */
export function clipPolygon(pts, rect) {
  const [x0, y0, x1, y1] = rect;
  const edges = [
    (p) => p[0] >= x0,
    (p) => p[0] <= x1,
    (p) => p[1] >= y0,
    (p) => p[1] <= y1,
  ];
  const cut = [
    (a, b) => lerpAt(a, b, (x0 - a[0]) / (b[0] - a[0])),
    (a, b) => lerpAt(a, b, (x1 - a[0]) / (b[0] - a[0])),
    (a, b) => lerpAt(a, b, (y0 - a[1]) / (b[1] - a[1])),
    (a, b) => lerpAt(a, b, (y1 - a[1]) / (b[1] - a[1])),
  ];
  let out = pts;
  for (let e = 0; e < 4 && out.length; e++) {
    const inp = out;
    out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i];
      const b = inp[(i + 1) % inp.length];
      const ia = edges[e](a);
      const ib = edges[e](b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut[e](a, b));
    }
  }
  return out;
}
const lerpAt = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** 꺾은선을 사각형으로 자른다(Liang–Barsky): 안에 남은 조각들 */
export function clipPolyline(pts, rect) {
  const [x0, y0, x1, y1] = rect;
  const pieces = [];
  let cur = [];
  const flush = () => {
    if (cur.length >= 2) pieces.push(cur);
    cur = [];
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const d = [b[0] - a[0], b[1] - a[1]];
    let t0 = 0;
    let t1 = 1;
    let ok = true;
    for (const [p, q] of [
      [-d[0], a[0] - x0],
      [d[0], x1 - a[0]],
      [-d[1], a[1] - y0],
      [d[1], y1 - a[1]],
    ]) {
      if (p === 0) {
        if (q < 0) ok = false;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (!ok || t0 > t1) {
      flush();
      continue;
    }
    const pa = lerpAt(a, b, t0);
    const pb = lerpAt(a, b, t1);
    if (!cur.length) cur.push(pa);
    else if (t0 > 0) {
      flush();
      cur.push(pa);
    }
    cur.push(pb);
    if (t1 < 1) flush();
  }
  flush();
  return pieces;
}
/** Douglas–Peucker 단순화(열린 선) */
export function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const dx = bx - ax;
    const dy = by - ay;
    const l = Math.hypot(dx, dy) || 1e-9;
    let best = -1;
    let bd = tol;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / l;
      if (d > bd) {
        bd = d;
        best = k;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([i, best], [best, j]);
    }
  }
  return pts.filter((_, k) => keep[k]);
}
/** 닫힌 고리 단순화: 가장 먼 두 점에서 나눠 두 열린 선으로 */
export function simplifyRing(pts, tol) {
  if (pts.length <= 4) return pts.slice();
  let far = 0;
  let fd = -1;
  for (let k = 1; k < pts.length; k++) {
    const d = Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]);
    if (d > fd) {
      fd = d;
      far = k;
    }
  }
  const a = simplifyLine(pts.slice(0, far + 1), tol);
  const b = simplifyLine([...pts.slice(far), pts[0]], tol);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : pts.slice();
}
const r1pts = (pts) => {
  const out = [];
  for (const [x, y] of pts) {
    const p = [round1(x), round1(y)];
    const q = out[out.length - 1];
    if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p);
  }
  return out;
};
/** 닫힌 고리: 마지막 = 처음이면 빼고, 0.1m로 반올림, 반시계 방향으로 */
function ringOut(pts, tol) {
  let r = pts.slice();
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
  r = r1pts(simplifyRing(r, tol));
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop();
  if (r.length < 3) return null;
  if (polygonArea(r) < 0) r.reverse();
  return r;
}

/** 관계(multipolygon)의 같은 역할 길들을 이어 닫힌 고리들로 */
export function assembleRings(wayRefs) {
  const segs = wayRefs.map((r) => r.slice());
  const rings = [];
  while (segs.length) {
    let ring = segs.shift();
    let grew = true;
    while (ring[0] !== ring[ring.length - 1] && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const end = ring[ring.length - 1];
        if (s[0] === end) ring = ring.concat(s.slice(1));
        else if (s[s.length - 1] === end) ring = ring.concat(s.slice(0, -1).reverse());
        else if (s[s.length - 1] === ring[0]) ring = s.concat(ring.slice(1));
        else if (s[0] === ring[0]) ring = s.slice().reverse().concat(ring.slice(1));
        else continue;
        segs.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length >= 4 && ring[0] === ring[ring.length - 1]) rings.push(ring);
  }
  return rings;
}

// ── 분류 ──
/** 넓이 있는 땅 종류(그릴 순서: 아래 → 위) */
const AREA_ORDER = ["landuse", "parking", "green", "plaza", "water", "island"];
export function areaKind(t) {
  if (t.natural === "water" || t.waterway === "riverbank" || t.landuse === "reservoir" || t.landuse === "basin" || t.water)
    return "water";
  if (["park", "garden", "playground", "pitch", "dog_park"].includes(t.leisure)) return "green";
  if (["grass", "meadow", "greenfield", "village_green", "recreation_ground", "forest"].includes(t.landuse)) return "green";
  if (["grassland", "wood", "scrub", "heath"].includes(t.natural)) return "green";
  if (t.amenity === "parking" && !t.parking?.includes("underground") && t.parking !== "multi-storey") return "parking";
  if ((t.highway === "pedestrian" && t.area === "yes") || t.place === "square" || t["area:highway"] === "pedestrian")
    return "plaza";
  if (["residential", "commercial", "retail", "construction", "education", "industrial"].includes(t.landuse))
    return "landuse";
  return null;
}
/** 차도 등급별 기본 폭(m, 양방향 한 줄로 그린 길) — 일방(나뉜 차로)이면 반쯤 */
const ROAD_W = {
  secondary: 24,
  secondary_link: 8,
  tertiary: 14,
  tertiary_link: 7,
  unclassified: 9,
  residential: 9,
  service: 5,
  living_street: 6,
};
const PATH_W = { footway: 2.5, cycleway: 2.5, pedestrian: 5, path: 2, steps: 3, track: 3 };
/** 차도 폭(m): 차로 수(lanes)가 있으면 3.3m × 차로 + 갓길, 없으면 등급 기본값(일방이면 반) */
export function roadWidth(t) {
  const cls = t.highway;
  const lanes = Number.parseInt(t.lanes ?? "", 10);
  const oneway = t.oneway === "yes" || t.oneway === "1" || t.oneway === "-1";
  if (Number.isFinite(lanes) && lanes > 0) return round1(lanes * 3.3 + (oneway ? 1 : 2));
  const w = ROAD_W[cls] ?? 8;
  return oneway && w > 10 ? round1(w * 0.5) : w;
}
const underground = (t) => t.tunnel === "yes" || t.tunnel === "building_passage" || Number(t.layer ?? 0) < 0 || t.location === "underground";

/** 건물 종류(화면 겉모양): apt·office·hotel·retail·school·civic·low */
export function buildingKind(t, h) {
  const b = t.building ?? "yes";
  if (b === "apartments" || b === "residential") return "apt";
  if (b === "hotel" || t.tourism === "hotel") return "hotel";
  if (b === "retail" || b === "supermarket" || t.shop === "supermarket" || t.shop === "mall") return "retail";
  if (b === "school" || b === "kindergarten" || b === "university" || t.amenity === "school") return "school";
  if (b === "office" || ((b === "commercial" || b === "yes") && h >= 40)) return "office";
  if (b === "commercial") return "shop";
  if (b === "public" || b === "civic" || t.tourism === "museum" || t.amenity) return "civic";
  return "low";
}

// ── 변환 ──
export function convert(xml, opts = {}) {
  const osm = parseOsm(xml);
  if (!osm.bounds) throw new Error("bounds가 없는 OSM 파일입니다");
  const P = makeProjection(osm.bounds);
  const rect = P.rect;
  const wayById = new Map(osm.ways.map((w) => [w.id, w]));
  const xyOf = (ref) => {
    const n = osm.nodes.get(ref);
    return n ? P.project(n.lat, n.lon) : null;
  };
  const ptsOf = (refs) => refs.map(xyOf).filter(Boolean);

  const buildings = [];
  const areas = [];
  const roads = [];
  const paths = [];
  const addBuilding = (id, tags, ring) => {
    const clipped = clipPolygon(ptsOf(ring), rect);
    const pts = clipped.length >= 3 ? ringOut(clipped, 0.5) : null;
    if (!pts || Math.abs(polygonArea(pts)) < 6) return;
    const h = buildingHeight(tags, Math.abs(polygonArea(ptsOf(ring))));
    const b = { id: Number(id), kind: buildingKind(tags, h), h, pts };
    const name = tags.name ?? tags["name:ko"];
    if (name) b.name = name;
    if (tags.building && tags.building !== "yes") b.type = tags.building;
    const lv = Number.parseFloat(tags["building:levels"] ?? "");
    if (Number.isFinite(lv)) b.levels = lv;
    buildings.push(b);
  };
  const addArea = (kind, tags, ring, holes = []) => {
    const clipped = clipPolygon(ptsOf(ring), rect);
    const pts = clipped.length >= 3 ? ringOut(clipped, 1.0) : null;
    if (!pts || Math.abs(polygonArea(pts)) < 20) return;
    const a = { kind, pts };
    if (kind === "landuse") a.use = tags.landuse;
    if (kind === "green") a.use = tags.leisure ?? tags.landuse ?? tags.natural;
    if (tags.name) a.name = tags.name;
    areas.push(a);
    // 호수 안의 섬: 물 위에 풀밭으로 덮는다(구멍을 따로 다루지 않게)
    if (kind === "water")
      for (const h of holes) {
        const hc = clipPolygon(ptsOf(h), rect);
        const hp = hc.length >= 3 ? ringOut(hc, 1.0) : null;
        if (hp && Math.abs(polygonArea(hp)) >= 20) areas.push({ kind: "island", pts: hp });
      }
  };

  for (const w of osm.ways) {
    const t = w.tags;
    const closed = w.refs.length >= 4 && w.refs[0] === w.refs[w.refs.length - 1];
    if (t.building && closed && !underground(t)) {
      addBuilding(w.id, t, w.refs);
      continue;
    }
    if (t["building:part"]) continue;
    const ak = closed ? areaKind(t) : null;
    if (ak && !(t.highway && t.area !== "yes")) {
      addArea(ak, t, w.refs);
      continue;
    }
    if (t.highway && !underground(t)) {
      const cls = t.highway;
      const car = cls in ROAD_W;
      const path = cls in PATH_W;
      if (!car && !path) continue;
      for (const piece of clipPolyline(ptsOf(w.refs), rect)) {
        const pts = r1pts(simplifyLine(piece, 1.0));
        if (pts.length < 2) continue;
        if (car) {
          const r = { id: Number(w.id), cls, w: roadWidth(t), pts };
          if (t.name) r.name = t.name;
          if (t.oneway === "yes" || t.oneway === "1") r.oneway = 1;
          if (t.oneway === "-1") {
            r.oneway = 1;
            r.pts.reverse();
          }
          if (t.bridge === "yes") r.bridge = 1;
          const lanes = Number.parseInt(t.lanes ?? "", 10);
          if (Number.isFinite(lanes)) r.lanes = lanes;
          roads.push(r);
        } else paths.push({ cls, w: PATH_W[cls], pts, ...(t.bridge === "yes" ? { bridge: 1 } : {}) });
      }
    }
    // 지하철(railway=subway)은 이 구역에서 지하(tunnel)라 그리지 않는다. 지상 철도만 그린다
  }
  for (const rel of osm.relations) {
    const t = rel.tags;
    if (t.type !== "multipolygon") continue;
    const refsOf = (role) =>
      rel.members
        .filter((m) => m.type === "way" && (m.role === role || (role === "outer" && m.role === "")))
        .map((m) => wayById.get(m.ref)?.refs)
        .filter(Boolean);
    const outers = assembleRings(refsOf("outer"));
    const inners = assembleRings(refsOf("inner"));
    if (t.building && !underground(t)) for (const o of outers) addBuilding(rel.id, t, o);
    else {
      const ak = areaKind(t);
      if (ak) for (const o of outers) addArea(ak, t, o, inners);
    }
  }
  areas.sort((a, b) => AREA_ORDER.indexOf(a.kind) - AREA_ORDER.indexOf(b.kind));

  const junctions = findJunctions(osm, xyOf, rect);
  // 지하철역 출입구·버스 정류장(점)
  const entrances = [];
  const busStops = [];
  const inRect = (p) => p[0] >= rect[0] && p[0] <= rect[2] && p[1] >= rect[1] && p[1] <= rect[3];
  for (const n of osm.nodes.values()) {
    const t = n.tags;
    const sub = t.railway === "subway_entrance" || t.entrance === "subway";
    const bus = t.highway === "bus_stop" || (t.public_transport === "platform" && t.bus === "yes");
    if (!sub && !bus) continue;
    const p = P.project(n.lat, n.lon);
    if (!inRect(p)) continue;
    const o = { x: round1(p[0]), y: round1(p[1]), ...(t.name ? { name: t.name } : {}), ...(t.ref ? { ref: t.ref } : {}) };
    (sub ? entrances : busStops).push(o);
  }
  entrances.sort((a, b) => a.x - b.x || a.y - b.y);
  busStops.sort((a, b) => a.x - b.x || a.y - b.y);
  // OSM에 건물이 아직 그려지지 않은 블록(받은 자료 당시 공사 중 등)을 그 용도에 맞는 건물로 채운다(순찰 선 둘레는 비움)
  if (opts.infill) buildings.push(...infillBuildings(buildings, areas, roads, opts.missions ?? []));
  const missions = opts.missions?.map((m) => planMission(m, buildings));
  const out = {
    id: "recon-songdo",
    title: "송도 센트럴파크(실제 지형 바탕)",
    source: {
      attribution: "지도 자료 © OpenStreetMap 기여자",
      license: "ODbL 1.0 (https://www.openstreetmap.org/copyright)",
      exported: opts.exported ?? null,
      bounds: osm.bounds,
      origin: { lat: P.lat0, lon: P.lon0 },
    },
    rect: rect.map(round1),
    buildings,
    areas,
    roads,
    paths,
    junctions,
    entrances,
    bus_stops: busStops,
    ...(missions ? { missions } : {}),
  };
  return out;
}

// ── 빈 블록 채우기 ──
/** 채우는 땅 용도와 건물 꼴: 바닥 w×d(m, w가 블록 긴 축), 건물 사이(긴 축·짧은 축), 층수 범위, 층 높이 */
const INFILL_STYLE = {
  apt: {
    w: 36,
    d: 18,
    gapW: 24,
    gapD: 32,
    floors: [25, 45],
    fh: 3.0,
    type: "apartments",
    kind: "apt",
  },
  office: {
    w: 40,
    d: 30,
    gapW: 26,
    gapD: 26,
    floors: [12, 32],
    fh: 3.8,
    type: "office",
    kind: "office",
  },
  school: {
    w: 60,
    d: 16,
    gapW: 30,
    gapD: 40,
    floors: [4, 5],
    fh: 3.6,
    type: "school",
    kind: "school",
  },
};
/** 블록 안 건물 바닥이 이 몫 넘게 덮여 있으면(이미 그려진 블록) 채우지 않는다 */
const INFILL_MAX_COVER = 0.08;
/** 블록 경계에서 물러서는 거리(m), 길 가장자리·다른 건물과 띄우는 거리(m) */
const INFILL_SETBACK = 8;
const INFILL_GAP = 6;
/** 순찰 선·경로점·이착륙장에서 비워 두는 거리(m): 순찰 띠(선 30m·경로점 45m) 밖이라 상황 자리·순찰 높이가 바뀌지 않는다 */
export const INFILL_KEEP_OUT = { route: 34, waypoint: 50, start: 60 };

/** 작은 결정적 난수 */
function mulberry(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 다각형을 감싸는 가장 작은 직사각형(변 방향 중에서): 가운데, 긴 축 단위 벡터, 긴 축·짧은 축 길이 */
export function minAreaRect(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const v = [-u[1], u[0]];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of pts) {
      const pu = p[0] * u[0] + p[1] * u[1];
      const pv = p[0] * v[0] + p[1] * v[1];
      u0 = Math.min(u0, pu);
      u1 = Math.max(u1, pu);
      v0 = Math.min(v0, pv);
      v1 = Math.max(v1, pv);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const cu = (u0 + u1) / 2;
      const cv = (v0 + v1) / 2;
      const c = [u[0] * cu + v[0] * cv, u[1] * cu + v[1] * cv];
      best =
        u1 - u0 >= v1 - v0 ? { area, c, u, len: u1 - u0, wid: v1 - v0 } : { area, c, u: v, len: v1 - v0, wid: u1 - u0 };
    }
  }
  return best;
}
/** 점과 다각형 테두리 거리 */
function edgeDist(p, poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, segDist(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}
/** 두 다각형 사이 수평 거리(겹치면 0) */
function polyDist(a, b) {
  let d = Infinity;
  for (let i = 0; i < a.length && d > 0; i++) d = Math.min(d, segPolygonDist(a[i], a[(i + 1) % a.length], b));
  return d;
}
/**
 * OSM에 건물이 아직 없는 땅(주거·상업·공사 중·학교 용지, 바닥이 INFILL_MAX_COVER 이하로 덮인 블록)에 그 용도의 건물을 줄지어 짓는다.
 * 주거·큰 공사 중 블록 = 아파트 단지(25~45층), 상업·작은 공사 중 블록 = 업무 빌딩(12~32층), 학교 용지 = 학교 동.
 * 블록 경계에서 8m 물러서고, 길·풀밭·물·주차장·광장과 이미 있는 건물을 피하며, 순찰 선·경로점·이착륙장 둘레는 비운다.
 * 지은 건물은 infill: 1(실제 모양이 아니라 추정해 채운 것), id는 음수
 */
export function infillBuildings(buildings, areas, roads, missions) {
  const keep = [];
  for (const m of missions) {
    const nodes = [m.start, ...(m.route ?? m.waypoints ?? []).map((n) => n.at), m.start];
    for (let i = 0; i + 1 < nodes.length; i++) keep.push({ a: nodes[i], b: nodes[i + 1], r: INFILL_KEEP_OUT.route });
    for (const n of m.route ?? m.waypoints ?? [])
      if (n.wp || n.name) keep.push({ a: n.at, b: n.at, r: INFILL_KEEP_OUT.waypoint });
    keep.push({ a: m.start, b: m.start, r: INFILL_KEEP_OUT.start });
  }
  const avoid = areas.filter((a) => ["green", "water", "parking", "plaza", "island"].includes(a.kind));
  const out = [];
  let id = -1;
  areas.forEach((a, ai) => {
    if (a.kind !== "landuse" || !["residential", "commercial", "retail", "construction", "education"].includes(a.use))
      return;
    const A = Math.abs(polygonArea(a.pts));
    if (A < 4000) return;
    // 이미 덮인 몫: 5m 격자로 센다
    const ob = minAreaRect(a.pts);
    const v = [-ob.u[1], ob.u[0]];
    let inside = 0;
    let covered = 0;
    for (let t = -ob.len / 2; t <= ob.len / 2; t += 5)
      for (let w = -ob.wid / 2; w <= ob.wid / 2; w += 5) {
        const p = [ob.c[0] + ob.u[0] * t + v[0] * w, ob.c[1] + ob.u[1] * t + v[1] * w];
        if (!pointInPolygon(p, a.pts)) continue;
        inside++;
        if (buildings.some((b) => pointInPolygon(p, b.pts))) covered++;
      }
    if (!inside || covered / inside > INFILL_MAX_COVER) return;
    const style =
      a.use === "education"
        ? INFILL_STYLE.school
        : a.use === "commercial" || a.use === "retail" || (a.use === "construction" && A < 20000)
          ? INFILL_STYLE.office
          : INFILL_STYLE.apt;
    const r = mulberry(ai * 7919 + 17);
    const stepL = style.w + style.gapW;
    const stepW = style.d + style.gapD;
    const nL = Math.max(1, Math.floor((ob.len - 2 * INFILL_SETBACK + style.gapW) / stepL));
    const nW = Math.max(1, Math.floor((ob.wid - 2 * INFILL_SETBACK + style.gapD) / stepW));
    for (let i = 0; i < nL; i++)
      for (let j = 0; j < nW; j++) {
        const t = (i - (nL - 1) / 2) * stepL + (r() - 0.5) * 4;
        const w = (j - (nW - 1) / 2) * stepW + (r() - 0.5) * 4;
        const c = [ob.c[0] + ob.u[0] * t + v[0] * w, ob.c[1] + ob.u[1] * t + v[1] * w];
        const hw = style.w / 2;
        const hd = style.d / 2;
        const foot = [
          [-hw, -hd],
          [hw, -hd],
          [hw, hd],
          [-hw, hd],
        ].map(([x, y]) => [round1(c[0] + ob.u[0] * x + v[0] * y), round1(c[1] + ob.u[1] * x + v[1] * y)]);
        const floors = Math.round(style.floors[0] + r() * (style.floors[1] - style.floors[0]));
        if (!foot.every((p) => pointInPolygon(p, a.pts) && edgeDist(p, a.pts) >= INFILL_SETBACK)) continue;
        if (keep.some((k) => segPolygonDist(k.a, k.b, foot) < k.r)) continue;
        if ([...buildings, ...out].some((b) => polyDist(foot, b.pts) < INFILL_GAP * 2)) continue;
        if (
          avoid.some((ar) => polyDist(foot, ar.pts) < 2 && (pointInPolygon(c, ar.pts) || polyDist(foot, ar.pts) === 0))
        )
          continue;
        if (
          roads.some((rd) =>
            rd.pts.some((p, k) => k > 0 && segPolygonDist(rd.pts[k - 1], p, foot) < rd.w / 2 + INFILL_GAP),
          )
        )
          continue;
        out.push({
          id: id--,
          kind: style.kind,
          h: round1(floors * style.fh),
          pts: polygonArea(foot) < 0 ? foot.reverse() : foot,
          type: style.type,
          levels: floors,
          infill: 1,
        });
      }
  });
  return out;
}

// ── 순찰 임무 배치 ──
/**
 * 송도 센트럴파크 순찰 시나리오 둘(지역 고르기에서 "송도 서쪽"·"송도 동쪽"). 배터리 하나(교체 없음)로 공원 일부와
 * 둘레 건물 앞(보도·출입구·광장·주차장·마트 앞)을 돈다. 좌표는 이 변환기의 좌표(m), 높이는 planMission이 둘레 옥상으로 정한다.
 * route = 출발 뒤 순서대로 지나는 점(출발점으로 돌아오는 길은 따로 적지 않는다):
 *   wp(이름) = 채점 경로점, side(건물 이름) = 이 점까지 오는 구간은 기수를 그 건물 쪽(진행 방향과 직각)에 둔 옆걸음,
 *   없으면 경유점. fronts = 둘레 띠(벽에서 0~20m 열린 땅)를 순찰 구역에 넣는 건물(지나는 면이 순찰 선 45m 안인 것만).
 * 모든 구간은 20m 넘는 건물에서 22m 넘게 떨어져(옆 15m 판정보다 바깥) 높이 30m를 지킨다(osm2recon.test.mjs).
 */
const UN_PLAZA = { start: [73, -81], pilot: [67, -87], startName: "센트럴파크 UN광장" };
export const SONGDO_MISSIONS = [
  {
    id: "west",
    name: "송도 서쪽",
    brief: "센트럴파크 서쪽(호수·트라이볼·G타워 앞 광장)과 센트럴파크역 출구, 인천타워대로 업무지구 앞마당, 코스트코 주차장, 호텔 둘레",
    ...UN_PLAZA,
    route: [
      { at: [44, 26], wp: "센트럴파크 호수 다리" },
      { at: [-15, 105] },
      { at: [-120, 150] },
      { at: [-230, 215], wp: "트라이볼 옆 수로" },
      { at: [-300, 340] },
      { at: [-375, 345], side: "G타워" },
      { at: [-415, 395], wp: "G타워 서쪽 광장(아트센터대로)" },
      { at: [-385, 300] },
      { at: [-339, 218] },
      { at: [-318, 160] },
      { at: [-343, 107], wp: "센트럴파크역 교차로(인천타워대로)" },
      { at: [-344, 62] },
      { at: [-300, 62] },
      { at: [-268, 95] },
      { at: [-250, 0] },
      { at: [-245, -70], wp: "인천타워대로 업무지구 남쪽", side: "부영 송도 타워" },
      { at: [-300, -165] },
      { at: [-470, -172], wp: "코스트코 앞 주차장" },
      { at: [-300, -182], side: "Costco" },
      { at: [-175, -70], wp: "관광안내소·인천도시역사관 앞" },
      { at: [-150, -105] },
      { at: [-132, -150] },
      { at: [-132, -200], wp: "송도센트럴파크호텔 서쪽", side: "송도센트럴파크호텔" },
      { at: [-132, -245], side: "송도센트럴파크호텔" },
      { at: [-95, -292] },
      { at: [-30, -298] },
      { at: [28, -272] },
      { at: [70, -190] },
    ],
    fronts: [
      "G타워",
      "트라이볼",
      "부영 송도 타워",
      "포스코건설 송도사옥",
      "Costco",
      "송도센트럴파크호텔",
      "인천도시역사관",
      "인천종합관광안내소",
      "센트럴파크 안내소",
    ],
  },
  {
    id: "east",
    name: "송도 동쪽",
    brief: "센트럴파크 동쪽(산책정원·센트럴로 단지 앞)과 컨벤시아 정문, 포스코타워 앞마당, 롯데마트 둘레, 컨벤시아 주차장, 오라카이·인천스타트업파크 앞",
    ...UN_PLAZA,
    route: [
      { at: [200, -40] },
      { at: [300, -10], wp: "산책정원 놀이터·운동시설" },
      { at: [365, 52], wp: "센트럴로 공원 동쪽 교차로" },
      { at: [445, -20], side: "센트럴로 단지" },
      { at: [530, -95], side: "센트럴로 단지" },
      { at: [636, -150], wp: "컨벤시아 앞 교차로(센트럴로–컨벤시아대로)" },
      { at: [700, -212] },
      { at: [760, -262], wp: "컨벤시아 북쪽 정문 앞" },
      { at: [700, -212] },
      { at: [636, -150] },
      { at: [563, -247] },
      { at: [492, -330], side: "포스코타워-송도" },
      { at: [400, -410], wp: "롯데마트 북서 모퉁이" },
      { at: [380, -500], side: "롯데마트" },
      { at: [470, -575], side: "롯데마트" },
      { at: [600, -600], wp: "컨벤시아 2관 남쪽" },
      { at: [690, -640], wp: "컨벤시아 주차장" },
      { at: [745, -548] },
      { at: [700, -560] },
      { at: [300, -420], wp: "테라스정원(공원 남쪽 끝, 오라카이 앞)" },
      { at: [230, -405], side: "오라카이 송도파크호텔" },
      { at: [160, -392], side: "인천스타트업파크" },
      { at: [140, -330] },
      { at: [100, -215] },
    ],
    fronts: ["포스코타워-송도", "롯데마트", "송도컨벤시아", "쉐라톤 인천호텔", "오라카이 송도파크호텔", "인천스타트업파크"],
  },
];
/** 옆걸음 기수를 정할 때 건물 대신 쓰는 이름 있는 자리(이름 없는 아파트 단지 등) */
const SIDE_TARGETS = { "센트럴로 단지": [522, -3] };
/** 가장 낮은 순찰 높이(m), 길 양옆으로 볼 거리(m), 옥상 위 여유(m): 데모 조종사(reconPilot safeAlt)와 같은 규칙 */
export const PATROL_ALT = { minAlt: 30, clearM: 15, marginM: 10 };

/** 점 p와 선분 a–b 거리 */
function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
}
export function pointInPolygon(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/** 선분 a–b와 다각형 사이 수평 거리(지나가면 0) */
export function segPolygonDist(a, b, poly) {
  if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return 0;
  const cr = (o, u, v) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (cr(a, b, p) * cr(a, b, q) < 0 && cr(p, q, a) * cr(p, q, b) < 0) return 0;
    d = Math.min(d, segDist(p, a, b), segDist(q, a, b), segDist(a, p, q), segDist(b, p, q));
  }
  return d;
}
/** 선분 a–b 양옆 clear m 안의 가장 높은 옥상(m) */
export function topAlong(a, b, buildings, clear) {
  let top = 0;
  for (const bl of buildings) if (bl.h > top && segPolygonDist(a, b, bl.pts) < clear) top = bl.h;
  return top;
}
/** 경로점 높이: 들어오는 길·나가는 길 양옆 옥상 + 여유, 가장 낮은 순찰 높이 이상(5m 단위로 올림).
 * cfg.route가 있으면(경유점·옆걸음이 든 순찰 선) 경로점 앞뒤 경유 구간으로 셈하고, 순찰 선·옆걸음 기수·둘레 띠 건물도 적는다 */
export function planMission(cfg, buildings) {
  const c = { ...PATROL_ALT, ...cfg };
  const altAt = (prev, p, next) => {
    const top = Math.max(topAlong(prev, p, buildings, c.clearM), topAlong(p, next, buildings, c.clearM));
    return Math.max(c.minAlt, Math.ceil((top + c.marginM) / 5) * 5);
  };
  if (!cfg.route) {
    const pts = cfg.waypoints.map((w) => w.at);
    const route = [cfg.start, ...pts, cfg.start];
    return {
      start: cfg.start,
      pilot: cfg.pilot,
      start_name: cfg.startName,
      waypoints: pts.map((p, i) => [p[0], p[1], altAt(route[i], p, route[i + 2])]),
      waypoint_names: cfg.waypoints.map((w) => w.name),
    };
  }
  const nodes = [{ at: cfg.start }, ...cfg.route, { at: cfg.start }];
  const byName = (n) => buildings.find((b) => b.name === n);
  const waypoints = [];
  const waypoint_names = [];
  const route = cfg.route.map((n, k) => {
    const prev = nodes[k].at;
    const out = { at: n.at };
    if (n.wp) {
      out.wp = waypoints.length;
      const top = altAt(prev, n.at, nodes[k + 2].at);
      waypoints.push([n.at[0], n.at[1], top]);
      waypoint_names.push(n.wp);
    }
    if (n.side) {
      // 옆걸음: 진행 방향과 직각, 건물(또는 정한 자리) 가운데가 있는 쪽
      const b = byName(n.side);
      const t = b ? centroidOf(b.pts) : SIDE_TARGETS[n.side];
      if (!t) throw new Error(`옆걸음 대상 건물이 지도에 없습니다: ${n.side}`);
      const d = [n.at[0] - prev[0], n.at[1] - prev[1]];
      const m = [(n.at[0] + prev[0]) / 2, (n.at[1] + prev[1]) / 2];
      const cr = d[0] * (t[1] - m[1]) - d[1] * (t[0] - m[0]);
      const brg = (Math.atan2(d[0], d[1]) * 180) / Math.PI;
      out.face = Math.round((((brg + (cr > 0 ? -90 : 90)) % 360) + 360) % 360);
      out.side = n.side;
    }
    return out;
  });
  const fronts = (cfg.fronts ?? []).flatMap((n) => {
    // 같은 이름의 동(예: 컨벤시아 1·2관)은 모두
    const bs = buildings.filter((b) => b.name === n);
    if (!bs.length) throw new Error(`둘레 띠 건물이 지도에 없습니다: ${n}`);
    return bs.map((b) => b.id);
  });
  return {
    id: cfg.id,
    name: cfg.name,
    brief: cfg.brief,
    start: cfg.start,
    pilot: cfg.pilot,
    start_name: cfg.startName,
    waypoints,
    waypoint_names,
    route,
    fronts: [...new Set(fronts)],
  };
}
function centroidOf(pts) {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
  }
  return [x / pts.length, y / pts.length];
}

/** 교차로: 차도(이면도로 이상) 둘 이상이 만나는 점. 나뉜 차로(일방 두 줄)로 생긴 가까운 점들은 30m 안에서 하나로 */
export function findJunctions(osm, xyOf, rect) {
  const CAR = new Set(["secondary", "secondary_link", "tertiary", "tertiary_link", "residential", "unclassified"]);
  const use = new Map();
  for (const w of osm.ways) {
    const t = w.tags;
    if (!CAR.has(t.highway) || underground(t)) continue;
    w.refs.forEach((r, i) => {
      const u = use.get(r) ?? { n: 0, names: new Set(), cls: new Set() };
      u.n += i === 0 || i === w.refs.length - 1 ? 1 : 2;
      if (t.name) u.names.add(t.name);
      u.cls.add(t.highway.replace("_link", ""));
      use.set(r, u);
    });
  }
  const pts = [];
  for (const [ref, u] of use) {
    if (u.n < 3) continue;
    const p = xyOf(ref);
    if (!p || p[0] < rect[0] || p[0] > rect[2] || p[1] < rect[1] || p[1] > rect[3]) continue;
    pts.push({ p, names: u.names, major: u.cls.has("secondary") || u.cls.has("tertiary") });
  }
  // 30m 안의 점들을 묶는다
  const groups = [];
  for (const q of pts) {
    const g = groups.find((g) => Math.hypot(g.x / g.k - q.p[0], g.y / g.k - q.p[1]) < 30);
    if (g) {
      g.x += q.p[0];
      g.y += q.p[1];
      g.k++;
      for (const n of q.names) g.names.add(n);
      g.major ||= q.major;
    } else groups.push({ x: q.p[0], y: q.p[1], k: 1, names: new Set(q.names), major: q.major });
  }
  return groups.map((g) => ({
    x: round1(g.x / g.k),
    y: round1(g.y / g.k),
    major: g.major ? 1 : 0,
    names: [...g.names].sort(),
  }));
}

// ── 명령줄 ──
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [inp, outp = fileURLToPath(new URL("../maps/recon-songdo.json", import.meta.url))] = process.argv.slice(2);
  if (!inp) {
    console.error("사용법: node tools/osm2recon.mjs <입력.osm> [출력.json]");
    console.error("       node tools/osm2recon.mjs --missions [지도.json]  (지도는 그대로 두고 순찰 시나리오만 다시 계획)");
    process.exit(1);
  }
  if (inp === "--missions") {
    // 이미 바꾼 지도에 순찰 시나리오(경로점 높이·옆걸음 기수·둘레 띠 건물)만 다시 적는다
    const map = JSON.parse(readFileSync(outp, "utf8"));
    delete map.mission;
    map.missions = SONGDO_MISSIONS.map((m) => planMission(m, map.buildings));
    writeFileSync(outp, stringify(map));
    for (const m of map.missions)
      console.log(`${m.name}: 경로점 ${m.waypoints.length}곳(높이 ${[...new Set(m.waypoints.map((w) => w[2]))].join("·")}m), 순찰 선 ${m.route.length}점 → ${outp}`);
    process.exit(0);
  }
  const xml = readFileSync(inp, "utf8");
  const ts = /timestamp="([^"]+)"/g;
  let last = "";
  for (const m of xml.matchAll(ts)) if (m[1] > last) last = m[1];
  const map = convert(xml, {
    exported: process.env.OSM_EXPORTED ?? (last ? `${last.slice(0, 10)} 이후` : null),
    missions: SONGDO_MISSIONS,
    infill: true,
  });
  writeFileSync(outp, stringify(map));
  console.log(
    `건물 ${map.buildings.length}채, 땅 ${map.areas.length}곳, 차도 ${map.roads.length}줄, 길 ${map.paths.length}줄, 교차로 ${map.junctions.length}곳 → ${outp}`,
  );
}

/** 읽기 쉬우면서 작게: 한 물체 한 줄 */
export function stringify(map) {
  const lines = ["{"];
  const keys = Object.keys(map);
  keys.forEach((k, i) => {
    const v = map[k];
    const comma = i < keys.length - 1 ? "," : "";
    if (Array.isArray(v) && v.length && typeof v[0] === "object") {
      lines.push(`  ${JSON.stringify(k)}: [`);
      v.forEach((o, j) => lines.push(`    ${JSON.stringify(o)}${j < v.length - 1 ? "," : ""}`));
      lines.push(`  ]${comma}`);
    } else lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}${comma}`);
  });
  lines.push("}");
  return lines.join("\n") + "\n";
}
