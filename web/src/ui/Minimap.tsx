// 미니맵: 화면 구석의 위에서 본 작은 지도. 기체 위치·기수, 지나온 길, 과정별 바탕(논·게이트·구역·경로점)을 0.1초마다 그린다.
// 전체 보기와 주변 보기(기체 중심 반경 radius m)를 바꿀 수 있다.
import { useEffect, useRef, useState } from "react";
import { drawDrone, drawTrail, fitCanvas, MapView, type Bounds, type TrailPt } from "../map2d/map2d";
import { MAP_BG } from "../map2d/layers";

export interface MinimapFrame {
  x: number;
  y: number;
  heading: number;
  trail: TrailPt[];
}

const SIZE = 210;

export function Minimap({
  bounds,
  getFrame,
  draw,
  trailStyle,
  radius = 25,
  legend,
  onRect,
}: {
  bounds: Bounds;
  /** 지금 기체 위치·지나온 길(0.1초마다 부름) */
  getFrame: () => MinimapFrame | null;
  /** 바탕 그리기(지도·격자·표시) */
  draw: (ctx: CanvasRenderingContext2D, v: MapView) => void;
  trailStyle?: (p: TrailPt) => { stroke?: string; width?: number; dash?: number[] } | null;
  radius?: number;
  legend?: React.ReactNode;
  /** 화면에서 차지한 자리(px, 접으면 열기 버튼 자리). 짐벌 보조 화면이 피해 가게 */
  onRect?: (r: { left: number; top: number; right: number; bottom: number } | null) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLElement>(null);
  const onRectRef = useRef(onRect);
  onRectRef.current = onRect;
  // 메뉴를 접고 펴면 위치가 바뀌므로 크기 감시 대신 0.25초마다 잰다
  useEffect(() => {
    let last = "";
    const measure = () => {
      const el = box.current;
      const r = el?.getBoundingClientRect();
      // 숨겨져 있으면(크기 없음) 자리를 차지하지 않는다
      const v = r?.width ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
      const key = v ? `${Math.round(v.left)},${Math.round(v.top)},${Math.round(v.right)},${Math.round(v.bottom)}` : "";
      if (key !== last) {
        last = key;
        onRectRef.current?.(v);
      }
    };
    measure();
    const id = setInterval(measure, 250);
    return () => {
      clearInterval(id);
      onRectRef.current?.(null);
    };
  }, []);
  const [near, setNear] = useState(false);
  const [open, setOpen] = useState(true);
  const live = useRef({ bounds, getFrame, draw, trailStyle, near, radius });
  live.current = { bounds, getFrame, draw, trailStyle, near, radius };

  useEffect(() => {
    if (!open) return;
    const paint = () => {
      const c = ref.current;
      if (!c) return;
      const ctx = fitCanvas(c, SIZE, SIZE);
      if (!ctx) return;
      const L = live.current;
      const f = L.getFrame();
      const b =
        L.near && f ? { x0: f.x - L.radius, x1: f.x + L.radius, y0: f.y - L.radius, y1: f.y + L.radius } : L.bounds;
      const v = new MapView(b, SIZE, SIZE, L.near ? 0 : 6);
      ctx.fillStyle = MAP_BG;
      ctx.fillRect(0, 0, SIZE, SIZE);
      L.draw(ctx, v);
      if (f) {
        drawTrail(ctx, v, f.trail, L.trailStyle ?? (() => ({ stroke: "rgba(255,255,255,0.85)", width: 1.5 })));
        drawDrone(ctx, v, f.x, f.y, f.heading);
      }
      // 북쪽(지도 위쪽 = +y) 표시와 축척
      ctx.font = "bold 10px system-ui, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("▲ 앞", 5, 4);
      const meters = niceScale(40 / v.scale);
      const w = meters * v.scale;
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(SIZE - 8 - w, SIZE - 8);
      ctx.lineTo(SIZE - 8, SIZE - 8);
      ctx.stroke();
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(`${meters}m`, SIZE - 8, SIZE - 11);
    };
    paint();
    const id = setInterval(paint, 100);
    return () => clearInterval(id);
  }, [open]);

  if (!open)
    return (
      <button
        ref={box as React.RefObject<HTMLButtonElement>}
        className="scn-map-open"
        onClick={() => setOpen(true)}
        title="미니맵 열기"
      >
        🗺 미니맵
      </button>
    );
  return (
    <div ref={box as React.RefObject<HTMLDivElement>} className="panel scn-map" aria-label="연습장 미니맵">
      <div className="scn-map-head">
        <strong>🗺 미니맵</strong>
        <div className="group">
          <button className={near ? "" : "on"} onClick={() => setNear(false)}>
            전체
          </button>
          <button className={near ? "on" : ""} onClick={() => setNear(true)}>
            주변
          </button>
        </div>
        <button className="x" onClick={() => setOpen(false)} title="미니맵 닫기" aria-label="미니맵 닫기">
          ✕
        </button>
      </div>
      <canvas ref={ref} style={{ width: SIZE, height: SIZE }} />
      {legend && <div className="scn-map-legend">{legend}</div>}
    </div>
  );
}

/** 축척 막대 길이(1·2·5 단위) */
function niceScale(m: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(m, 1e-3)));
  const n = m / p;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * p;
}
