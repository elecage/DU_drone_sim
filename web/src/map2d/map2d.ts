// 위에서 본 2D 지도 그리기(미니맵·살포 분석 공용). 좌표는 ENU(m): +x 오른쪽, +y 앞(지도 위쪽).
// 캔버스는 y가 아래로 커지므로 MapView가 뒤집어 준다.

export type XY = [number, number];
export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 격자 정보(sim-core spray::Grid·search 격자와 같은 모양) */
export interface GridInfo {
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
}

/** 비행 경로 한 점(0.1초마다): 살포 중이면 on, 운용 기준을 벗어났으면 warn(경고 key) */
export interface TrailPt {
  x: number;
  y: number;
  t: number;
  on?: boolean;
  warn?: string;
  /** 시간 그래프 값(수색 본 면적 %, 정찰 배터리 %) */
  v?: number;
}

export function boundsOf(points: XY[], margin = 0): Bounds {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of points) {
    b.x0 = Math.min(b.x0, x);
    b.y0 = Math.min(b.y0, y);
    b.x1 = Math.max(b.x1, x);
    b.y1 = Math.max(b.y1, y);
  }
  if (!Number.isFinite(b.x0)) return { x0: -10, y0: -10, x1: 10, y1: 10 };
  return { x0: b.x0 - margin, y0: b.y0 - margin, x1: b.x1 + margin, y1: b.y1 + margin };
}

/** 세계(m) ↔ 캔버스(px) 변환. 가로세로 비율을 지키고 가운데 맞춘다 */
export class MapView {
  readonly scale: number;
  private ox: number;
  private oy: number;
  constructor(
    readonly b: Bounds,
    readonly w: number,
    readonly h: number,
    pad = 6,
  ) {
    const bw = Math.max(1e-3, b.x1 - b.x0);
    const bh = Math.max(1e-3, b.y1 - b.y0);
    this.scale = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh);
    this.ox = (w - bw * this.scale) / 2 - b.x0 * this.scale;
    this.oy = (h + bh * this.scale) / 2 + b.y0 * this.scale;
  }
  px(x: number, y: number): XY {
    return [this.ox + x * this.scale, this.oy - y * this.scale];
  }
  world(px: number, py: number): XY {
    return [(px - this.ox) / this.scale, (this.oy - py) / this.scale];
  }
}

export interface Stroke {
  fill?: string;
  stroke?: string;
  width?: number;
  dash?: number[];
}

export function drawPoly(ctx: CanvasRenderingContext2D, v: MapView, poly: XY[], s: Stroke, closed = true) {
  if (poly.length < 2) return;
  ctx.beginPath();
  poly.forEach(([x, y], i) => {
    const [px, py] = v.px(x, y);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  if (closed) ctx.closePath();
  ctx.setLineDash(s.dash ?? []);
  if (s.fill && closed) {
    ctx.fillStyle = s.fill;
    ctx.fill();
  }
  if (s.stroke) {
    ctx.strokeStyle = s.stroke;
    ctx.lineWidth = s.width ?? 1;
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** 가운데(x, y)·가로 w·세로 d 사각형 */
export const rect = (x: number, y: number, w: number, d: number): XY[] => [
  [x - w / 2, y - d / 2],
  [x + w / 2, y - d / 2],
  [x + w / 2, y + d / 2],
  [x - w / 2, y + d / 2],
];

let gridCanvas: HTMLCanvasElement | null = null;

/** 격자 값을 색으로(행 우선, j=0이 아래쪽). color가 null이면 그 칸은 비운다 */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  info: GridInfo,
  color: (k: number) => [number, number, number, number] | null,
) {
  const { nx, ny } = info;
  if (nx <= 0 || ny <= 0) return;
  // 격자 그림용 캔버스는 다시 쓴다(미니맵은 0.1초마다 그림)
  const off = (gridCanvas ??= document.createElement("canvas"));
  if (off.width !== nx || off.height !== ny) {
    off.width = nx;
    off.height = ny;
  }
  const octx = off.getContext("2d");
  if (!octx) return;
  const img = octx.createImageData(nx, ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = color(j * nx + i);
      if (!c) continue;
      const o = ((ny - 1 - j) * nx + i) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = c[3];
    }
  }
  octx.putImageData(img, 0, 0);
  const [ax, ay] = v.px(info.x0, info.y0 + ny * info.cell);
  const s = info.cell * v.scale;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, ax, ay, nx * s, ny * s);
  ctx.imageSmoothingEnabled = smooth;
}

/** 비행 경로: style이 점마다 선 모양을 정한다. 순간이동(리셋)은 끊어 그린다 */
export function drawTrail(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  pts: TrailPt[],
  style: (p: TrailPt) => Stroke | null,
) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) > 8) continue;
    const s = style(b);
    if (!s?.stroke) continue;
    const [ax, ay] = v.px(a.x, a.y);
    const [bx, by] = v.px(b.x, b.y);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.setLineDash(s.dash ?? []);
    ctx.strokeStyle = s.stroke;
    ctx.lineWidth = s.width ?? 1.5;
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** 기체: 기수 방향을 가리키는 삼각형. heading 0° = 앞(+y), 시계 방향 + */
export function drawDrone(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  x: number,
  y: number,
  headingDeg: number,
  size = 9,
) {
  const [px, py] = v.px(x, y);
  const h = (headingDeg * Math.PI) / 180;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(h);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.65, size * 0.7);
  ctx.lineTo(0, size * 0.35);
  ctx.lineTo(-size * 0.65, size * 0.7);
  ctx.closePath();
  ctx.fillStyle = "#ffd23f";
  ctx.strokeStyle = "#1b1f23";
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** 점 표시(원) + 글자 */
export function drawMark(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  x: number,
  y: number,
  o: { r?: number; fill?: string; stroke?: string; label?: string; text?: string; font?: string },
) {
  const [px, py] = v.px(x, y);
  const r = o.r ?? 4;
  ctx.beginPath();
  ctx.arc(px, py, r, 0, Math.PI * 2);
  if (o.fill) {
    ctx.fillStyle = o.fill;
    ctx.fill();
  }
  if (o.stroke) {
    ctx.strokeStyle = o.stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  if (o.label) {
    ctx.font = o.font ?? "bold 10px system-ui, sans-serif";
    ctx.fillStyle = o.text ?? "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(o.label, px, py + 0.5);
  }
}

/** 글자(가운데 정렬, 그림자 테두리) */
export function drawText(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  x: number,
  y: number,
  text: string,
  o: { color?: string; font?: string; dy?: number } = {},
) {
  const [px, py] = v.px(x, y);
  ctx.font = o.font ?? "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0,0,0,0.65)";
  ctx.strokeText(text, px, py + (o.dy ?? 0));
  ctx.fillStyle = o.color ?? "#fff";
  ctx.fillText(text, px, py + (o.dy ?? 0));
}

/** 캔버스를 화면 픽셀 밀도에 맞춘다(CSS 크기 w×h). 2D 컨텍스트를 돌려준다 */
export function fitCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(w * dpr);
  const H = Math.round(h * dpr);
  if (c.width !== W || c.height !== H) {
    c.width = W;
    c.height = H;
  }
  const ctx = c.getContext("2d");
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** 점이 다각형 안에 있는지 */
export function insidePoly(poly: XY[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
