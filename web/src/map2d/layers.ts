// 과정별 지도 바탕 그리기(미니맵·분석 공용): 방제 논·민감 구역, FPV 게이트, 수색 구역·나무·본 곳, 정찰 도로·건물·경로점·관심(신고) 지점.
import type { CityData } from "../scenario/cityGen";
import type { RealCity } from "../scenario/realMap";
import type { SprayMap } from "../scene/sprayfield";
import { rateColor } from "../scene/sprayfield";
import type { FpvCourse } from "../scene/fpvfield";
import type { SearchMap } from "../scene/searchfield";
import { waterLevel, type TerrainInfo } from "../scene/terrainview";
import type { ReconMap } from "../scene/reconfield";
import type { InspectMap } from "../scene/inspectfield";
import {
  boundsOf,
  drawGrid,
  drawMark,
  drawPoly,
  drawText,
  rect,
  type Bounds,
  type GridInfo,
  type MapView,
  type XY,
} from "./map2d";

export const MAP_BG = "#4d6b3a";

// ── 방제 ──
export function sprayBounds(m: SprayMap, margin = 6): Bounds {
  const pts: XY[] = [...m.fields.flatMap((f) => f.polygon), ...m.zones.flatMap((z) => z.polygon), m.pad, m.pilot];
  return boundsOf(pts, margin);
}

/** 살포량 격자(칸마다 L)를 목표 대비 비율로 칠한다. 목표의 5% 미만은 비운다 */
export function drawSprayHeat(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  grid: Float32Array,
  info: GridInfo,
  targetLpha: number,
  color: (r: number) => [number, number, number] = rateColor,
  alpha = 210,
) {
  const cellHa = (info.cell * info.cell) / 10_000;
  drawGrid(ctx, v, info, (k) => {
    const r = grid[k] / cellHa / targetLpha;
    if (!(r >= 0.05)) return null;
    const [a, b, c] = color(r);
    return [a, b, c, alpha];
  });
}

export function drawSprayBase(ctx: CanvasRenderingContext2D, v: MapView, m: SprayMap) {
  for (const f of m.fields) drawPoly(ctx, v, f.polygon, { fill: "rgba(120,150,60,0.55)" });
  for (const z of m.zones) drawPoly(ctx, v, z.polygon, { fill: "rgba(230,230,235,0.55)" });
}

export function drawSprayOutlines(ctx: CanvasRenderingContext2D, v: MapView, m: SprayMap, labels = false) {
  for (const f of m.fields) {
    drawPoly(ctx, v, f.polygon, { stroke: "#f4f1de", width: 1.5 });
    if (labels) {
      const c = center(f.polygon);
      drawText(ctx, v, c[0], c[1], f.name, { color: "rgba(255,255,255,0.75)", font: "bold 12px system-ui" });
    }
  }
  // 살포 제외 구역(전선 아래): 빨간 빗금 테두리
  for (const z of m.no_spray ?? []) {
    drawPoly(ctx, v, z.polygon, { fill: "rgba(220,40,40,0.18)", stroke: "#ff5a5a", width: 1.5, dash: [5, 3] });
    if (labels) {
      const c = center(z.polygon);
      drawText(ctx, v, c[0], c[1], "🚫 살포 제외", { color: "#ffb0b0", font: "bold 11px system-ui" });
    }
  }
  // 전선(검은 선)과 전봇대(점)
  for (const w of m.wires ?? []) {
    const [ax, ay] = v.px(w.a[0], w.a[1]);
    const [bx, by] = v.px(w.b[0], w.b[1]);
    ctx.save();
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.restore();
    for (const p of [w.a, w.b]) drawMark(ctx, v, p[0], p[1], { r: 3, fill: "#bbb", stroke: "#111" });
  }
  for (const z of m.zones) {
    drawPoly(ctx, v, z.polygon, { stroke: "#ff8c42", width: 1.5, dash: [4, 3] });
    if (labels) {
      const c = center(z.polygon);
      drawText(ctx, v, c[0], c[1], `⚠ ${z.name}`, { color: "#ffb380", font: "bold 11px system-ui" });
    }
  }
  drawMark(ctx, v, m.pad[0], m.pad[1], {
    r: 6,
    fill: "#2b2f33",
    stroke: "#fff",
    label: "H",
    font: "bold 8px system-ui",
  });
  drawMark(ctx, v, m.pilot[0], m.pilot[1], { r: 3.5, fill: "#5aa9ff", stroke: "#fff" });
}

const center = (poly: XY[]): XY => {
  const b = boundsOf(poly);
  return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
};

// ── FPV ──
export function fpvBounds(c: FpvCourse, margin = 8): Bounds {
  return boundsOf([...c.gates.map((g) => [g.center[0], g.center[1]] as XY), c.start, c.pilot], margin);
}

/** 게이트를 위에서 본 선(폭)으로, 다음 게이트는 초록·크게, 지난 순서 번호 */
export function drawFpv(ctx: CanvasRenderingContext2D, v: MapView, c: FpvCourse, next: number) {
  // 코스 순서 선(S → 1 → … → S)
  const order: XY[] = [
    ...c.gates.map((g) => [g.center[0], g.center[1]] as XY),
    [c.gates[0].center[0], c.gates[0].center[1]],
  ];
  drawPoly(ctx, v, order, { stroke: "rgba(255,255,255,0.3)", width: 1, dash: [3, 4] }, false);
  c.gates.forEach((g, i) => {
    const h = (g.heading_deg * Math.PI) / 180;
    // 게이트 면은 진행 방향(기수)에 수직
    const rx = Math.cos(h) * (g.width / 2);
    const ry = -Math.sin(h) * (g.width / 2);
    const isNext = i === next;
    drawPoly(
      ctx,
      v,
      [
        [g.center[0] - rx, g.center[1] - ry],
        [g.center[0] + rx, g.center[1] + ry],
      ],
      { stroke: isNext ? "#3ddc84" : "#ff9f1c", width: isNext ? 4 : 2.5 },
      false,
    );
    drawText(ctx, v, g.center[0], g.center[1], i === 0 ? "S" : String(i), {
      color: isNext ? "#3ddc84" : "#fff",
      font: "bold 11px system-ui",
      dy: -10,
    });
  });
  drawMark(ctx, v, c.start[0], c.start[1], {
    r: 6,
    fill: "#2b2f33",
    stroke: "#fff",
    label: "H",
    font: "bold 8px system-ui",
  });
  drawMark(ctx, v, c.pilot[0], c.pilot[1], { r: 3.5, fill: "#5aa9ff", stroke: "#fff" });
}

// ── 수색 ──
export function searchBounds(m: SearchMap, margin = 6): Bounds {
  return boundsOf([...m.area, m.start, m.pilot], margin);
}

export function drawSearch(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  m: SearchMap,
  seen?: { grid: Uint8Array; info: GridInfo } | null,
  terrain?: { info: TerrainInfo; heights: Float32Array } | null,
  time = 0,
) {
  if (terrain) drawTerrain(ctx, v, terrain.info, terrain.heights, time);
  drawPoly(ctx, v, m.area, {
    fill: terrain ? undefined : "rgba(90,120,60,0.5)",
    stroke: "#f4f1de",
    width: 1.5,
  });
  if (seen) drawGrid(ctx, v, seen.info, (k) => (seen.grid[k] ? [70, 140, 255, 110] : null));
  for (const [x, y, , h] of m.trees ?? []) {
    const [, py0] = v.px(0, 0);
    const [, py1] = v.px(0, Math.max(1.2, h * 0.25));
    drawMark(ctx, v, x, y, { r: Math.max(2, Math.abs(py0 - py1)), fill: "#2e5a2a", stroke: "rgba(0,0,0,0.3)" });
  }
  drawMark(ctx, v, m.start[0], m.start[1], {
    r: 6,
    fill: "#2b2f33",
    stroke: "#fff",
    label: "H",
    font: "bold 8px system-ui",
  });
  drawMark(ctx, v, m.pilot[0], m.pilot[1], { r: 3.5, fill: "#5aa9ff", stroke: "#fff" });
}

/** 지형: 높이 음영(높을수록 밝게, 10m 등고선), 물(밀물 수면), 나무(소나무 짙은 초록·참나무 밝은 초록) */
export function drawTerrain(ctx: CanvasRenderingContext2D, v: MapView, t: TerrainInfo, h: Float32Array, time: number) {
  const w = t.nx + 1;
  const wl = waterLevel(t, time);
  let lo = Infinity;
  let hi = -Infinity;
  for (const z of h) {
    lo = Math.min(lo, z);
    hi = Math.max(hi, z);
  }
  const span = Math.max(1, hi - lo);
  const base: Record<string, [number, number, number]> = {
    forest: [70, 95, 55],
    pest: [70, 95, 55],
    coast: [190, 175, 130],
    tidal: [95, 88, 75],
    river: [105, 130, 75],
  };
  const [br, bg, bb] = base[t.kind] ?? [90, 110, 70];
  drawGrid(ctx, v, { x0: t.x0, y0: t.y0, cell: t.cell, nx: t.nx, ny: t.ny }, (k) => {
    const i = k % t.nx;
    const j = Math.floor(k / t.nx);
    const z = h[j * w + i];
    if (z < wl) {
      const d = Math.min(1, (wl - z) / 4);
      return [Math.round(70 - 40 * d), Math.round(120 - 40 * d), Math.round(150 + 30 * d), 255];
    }
    const k2 = 0.7 + 0.45 * ((z - lo) / span);
    // 10m 등고선
    const contour = Math.abs(((z % 10) + 10) % 10) < 0.35 && (t.kind === "forest" || t.kind === "pest");
    const f = contour ? 0.75 : k2;
    return [Math.min(255, br * f), Math.min(255, bg * f), Math.min(255, bb * f), 255];
  });
  // 등산로: 흙색 점선
  if (t.trails?.length) {
    ctx.save();
    ctx.strokeStyle = "#d8c08a";
    ctx.lineWidth = Math.max(1.5, v.scale * 1.6);
    ctx.setLineDash([6, 4]);
    for (const tr of t.trails) {
      ctx.beginPath();
      tr.forEach(([x, y], i) => {
        const [px, py] = v.px(x, y);
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      });
      ctx.stroke();
    }
    ctx.restore();
  }
  // 나무(많으면 작게)
  const r = Math.max(1, Math.min(3, v.scale * 1.5));
  ctx.globalAlpha = 0.85;
  for (const [x, y, , , , , kind] of t.trees) {
    const [px, py] = v.px(x, y);
    ctx.fillStyle = kind === 0 ? "#1f3d22" : kind === 2 ? "#a0522d" : "#3d6a2c";
    ctx.fillRect(px - r / 2, py - r / 2, r, r);
  }
  ctx.globalAlpha = 1;
}

// ── 정찰 ──
export function reconBounds(m: ReconMap, margin = 8): Bounds {
  return boundsOf(
    [
      ...m.waypoints.map((w) => [w[0], w[1]] as XY),
      ...(m.route ?? []).map((n) => n.at as XY),
      ...m.pois.map((p) => p.pos as XY),
      ...m.buildings.flatMap((b) => rect(b[0], b[1], b[2], b[3])),
      ...m.lots.flatMap((l) => rect(l[0], l[1], l[2], l[3])),
      m.start,
      m.pilot,
    ],
    // 실제 지형 바탕 지도는 순찰 경로 둘레 60m까지 보이게(상황은 경로 30m·경로점 45m 안)
    (m as { real?: RealCity }).real ? Math.max(margin, 60) : margin,
  );
}

/** 정찰 지도. found = 상황마다 발견했는지(발견한 것만 그림), showAll = 못 찾은 것도 그림(임무를 마친 뒤) */
export function drawRecon(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  m: ReconMap,
  next: number,
  found?: boolean[],
  showAll = false,
) {
  const roadW = Math.max(2, 6 * v.scale);
  const real = (m as { real?: RealCity }).real;
  if (real) {
    // 실제 지형: 공원·광장·물, 차도(실제 폭), 산책로, 건물 윤곽
    const fill: Record<string, string> = {
      green: "#3f7a3a",
      island: "#3f7a3a",
      plaza: "#b9b4a8",
      water: "#36596a",
      parking: "#5b5e63",
    };
    for (const a of real.areas) if (fill[a.kind]) drawPoly(ctx, v, a.pts, { fill: fill[a.kind] });
    for (const r of real.roads)
      drawPoly(ctx, v, r.pts, { stroke: "#45484d", width: Math.max(1.5, r.w * v.scale) }, false);
    for (const p of real.paths)
      if (p.cls === "footway" || p.cls === "pedestrian")
        drawPoly(ctx, v, p.pts, { stroke: "rgba(220,210,190,0.5)", width: 1 }, false);
    for (const b of real.buildings) drawPoly(ctx, v, b.pts, { fill: "#9aa0a6", stroke: "#2b2f33", width: 0.5 });
  }
  const city = (m as { city?: CityData }).city;
  if (city && !real) {
    for (const [x, y, w, d, k] of city.open)
      drawPoly(ctx, v, rect(x, y, w, d), { fill: k === 0 ? "#3f7a3a" : "#b9b4a8" });
    for (const [x, y, w, d] of city.sidewalks) drawPoly(ctx, v, rect(x, y, w, d), { fill: "#8f9194" });
    for (const s of city.streets) drawPoly(ctx, v, rect(...s.rect), { fill: "#45484d" });
    for (const [x, y, w, d] of city.junctions) drawPoly(ctx, v, rect(x, y, w, d), { fill: "#45484d" });
  }
  for (const r of m.roads) drawPoly(ctx, v, r, { stroke: "#5b5e63", width: roadW }, false);
  for (const [x, y, w, d] of m.lots) drawPoly(ctx, v, rect(x, y, w, d), { fill: "#5b5e63" });
  for (const [x, y, w, d] of m.buildings) drawPoly(ctx, v, rect(x, y, w, d), { fill: "#9aa0a6", stroke: "#2b2f33" });
  // 경로(출발 → 경로점 → 출발). 순찰 선이 있는 지도(송도 서쪽·동쪽)는 경유점·옆걸음 구간까지 그 선으로
  const route: XY[] = m.route?.length
    ? [m.start, ...m.route.map((n) => n.at), m.start]
    : [m.start, ...m.waypoints.map((w) => [w[0], w[1]] as XY), m.start];
  drawPoly(ctx, v, route, { stroke: "rgba(255,255,255,0.45)", width: 1, dash: [3, 4] }, false);
  m.waypoints.forEach((w, i) => {
    const done = i < next;
    const isNext = i === next;
    drawMark(ctx, v, w[0], w[1], {
      r: isNext ? 8 : 6.5,
      fill: done ? "#6b7075" : isNext ? "#3ddc84" : "#2b2f33",
      stroke: "#fff",
      label: String(i + 1),
      font: "bold 9px system-ui",
    });
  });
  m.pois.forEach((p, i) => {
    const ok = found?.[i];
    // 정찰은 상황이 어디서 일어날지 모르므로 찾은 것만(임무를 마치면 못 찾은 것도 주황으로)
    if (!ok && !showAll) return;
    const [px, py] = v.px(p.pos[0], p.pos[1]);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = ok ? "#3ddc84" : "#ff9f1c";
    ctx.strokeStyle = "#1b1f23";
    ctx.lineWidth = 1.5;
    ctx.fillRect(-4.5, -4.5, 9, 9);
    ctx.strokeRect(-4.5, -4.5, 9, 9);
    ctx.restore();
  });
  drawMark(ctx, v, m.start[0], m.start[1], {
    r: 6,
    fill: "#2b2f33",
    stroke: "#fff",
    label: "H",
    font: "bold 8px system-ui",
  });
  drawMark(ctx, v, m.pilot[0], m.pilot[1], { r: 3.5, fill: "#5aa9ff", stroke: "#fff" });
}

/** 수색 탐색 패턴: 꺾는 점을 잇는 점선(지난 곳은 흐리게), 다음 점은 노란 동그라미, 구조 물품 떨어진 자리(주황) */
export function drawSearchGuide(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  points: XY[] | null,
  next: number,
  drops: { at: [number, number, number]; ok: boolean }[] = [],
) {
  if (points?.length) {
    drawPoly(ctx, v, points.slice(0, next + 1), { stroke: "rgba(255,220,80,0.35)", width: 1.5 }, false);
    drawPoly(ctx, v, points.slice(Math.max(0, next - 1)), { stroke: "#ffd23c", width: 1.5, dash: [4, 3] }, false);
    if (next < points.length)
      drawMark(ctx, v, points[next][0], points[next][1], { r: 6, fill: "#ffd23c", stroke: "#1b1f23", label: "" });
  }
  for (const d of drops)
    drawMark(ctx, v, d.at[0], d.at[1], { r: 4, fill: d.ok ? "#3ddc84" : "#ff9f1c", stroke: "#1b1f23", label: "" });
}

/** 점검 현장(교량·건물) 위에서 본 범위 */
export function inspectBounds(m: InspectMap, margin = 10): Bounds {
  return boundsOf([...m.structures.flatMap((b) => rect(b[0], b[1], b[2], b[3])), m.start, m.pilot], margin);
}

/** 점검 현장: 구조물(공중 바닥판은 옅게), 찾은 결함(초록 ◆), 점검을 마쳤으면 못 찾은 결함(주황) */
export function drawInspect(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  m: InspectMap,
  defects: { pos: [number, number, number]; found: boolean }[],
  showAll = false,
) {
  if (m.kind === "bridge") {
    const [rx, rw] = m.river ?? [0, 64];
    drawPoly(ctx, v, rect(rx, 40, rw, 400), { fill: "#36596a" });
  }
  // 바닥판 밑 부재(거더·가로보·코핑)와 방호벽은 위에서 보이지 않으니 그리지 않는다
  const hidden = new Set(["girder", "girder_flange", "crossbeam", "coping", "parapet", "backwall", "lamp"]);
  for (const [i, [x, y, w, d, z0]] of m.structures.entries()) {
    if (m.parts && hidden.has(m.parts[i])) continue;
    drawPoly(ctx, v, rect(x, y, w, d), {
      fill: z0 > 0.05 ? "rgba(170,170,165,0.55)" : "#9aa0a6",
      stroke: "#2b2f33",
    });
  }
  // 케이블(현수교 주케이블·행어, 사장교 케이블): 위에서 본 선
  for (const [x0, y0, , x1, y1, , r] of m.cables ?? [])
    drawPoly(
      ctx,
      v,
      [
        [x0, y0],
        [x1, y1],
      ],
      { stroke: r > 0.2 ? "#2d3136" : "rgba(45,49,54,0.6)", width: r > 0.2 ? 2 : 1 },
      false,
    );
  for (const d of defects) {
    if (!d.found && !showAll) continue;
    drawMark(ctx, v, d.pos[0], d.pos[1], { r: 4.5, fill: d.found ? "#3ddc84" : "#f0a030", stroke: "#fff" });
  }
}
