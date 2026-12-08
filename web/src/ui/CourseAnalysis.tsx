// 과정 비행 분석(FPV·수색·정찰): 방제의 🔬 살포 분석처럼 연습장 전체 지도에 비행 경로(속도 색)·표시(게이트·실종자·
// 보고·경로점)를 그리고, 시간에 따른 값(속도·본 면적·배터리)과 과정별 표를 함께 보여 준다.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MapView, drawMark, drawTrail, fitCanvas, type Bounds, type TrailPt } from "../map2d/map2d";
import { MAP_BG } from "../map2d/layers";

/** 지도 위 표시: ok 초록 ✓, bad 빨강 ✗, info 흰 점 */
export interface AnalysisMark {
  x: number;
  y: number;
  kind: "ok" | "bad" | "info";
  label?: string;
}

/** 시간에 따른 값 한 가지(한 축) */
export interface AnalysisSeries {
  name: string;
  unit: string;
  points: [number, number][];
  /** 기준선(예: 귀환 기준 배터리) */
  refLine?: { v: number; label: string };
}

/** 속도 색(한 색조: 느림 옅은 주황 → 빠름 짙은 주황) */
function speedColor(k: number) {
  const a = [255, 224, 178];
  const b = [230, 81, 0];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, k))));
  return `rgb(${c.join(",")})`;
}

export function CourseAnalysis({
  title,
  subtitle,
  bounds,
  drawBase,
  trail,
  marks = [],
  series,
  children,
  onClose,
}: {
  title: string;
  subtitle: string;
  bounds: Bounds;
  /** 연습장 바탕(미니맵과 같은 그림) */
  drawBase: (ctx: CanvasRenderingContext2D, v: MapView) => void;
  trail: TrailPt[];
  marks?: AnalysisMark[];
  series?: AnalysisSeries;
  /** 오른쪽 과정별 표 */
  children: ReactNode;
  onClose: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 640, h: 480 });
  const [showPath, setShowPath] = useState(true);
  const view = useMemo(() => new MapView(bounds, size.w, size.h, 10), [bounds, size]);

  // 경로 점마다 속도(m/s)
  const speeds = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < trail.length; i++) {
      const a = trail[Math.max(0, i - 1)];
      const b = trail[i];
      const dt = b.t - a.t;
      out.push(dt > 1e-3 && dt < 2 ? Math.hypot(b.x - a.x, b.y - a.y) / dt : (out[i - 1] ?? 0));
    }
    return out;
  }, [trail]);
  const vmax = Math.max(1, ...speeds);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = fitCanvas(c, size.w, size.h);
    if (!ctx) return;
    ctx.fillStyle = MAP_BG;
    ctx.fillRect(0, 0, size.w, size.h);
    drawBase(ctx, view);
    if (showPath && trail.length > 1) {
      const idx = new Map(trail.map((p, i) => [p, i]));
      drawTrail(ctx, view, trail, (p) => ({ stroke: speedColor((speeds[idx.get(p) ?? 0] ?? 0) / vmax), width: 2.2 }));
    }
    for (const m of marks) {
      const fill = m.kind === "ok" ? "#3ddc84" : m.kind === "bad" ? "#ff5a5a" : "#ffffff";
      drawMark(ctx, view, m.x, m.y, {
        r: 6,
        fill,
        stroke: "#1b1b1b",
        label: m.kind === "ok" ? "✓" : m.kind === "bad" ? "✗" : "",
        font: "bold 9px system-ui",
      });
    }
  }, [size, view, drawBase, trail, marks, showPath, speeds, vmax]);

  const save = () => {
    const c = canvas.current;
    if (!c) return;
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `${title.replace(/[^\w가-힣]+/g, "-")}.png`;
    a.click();
  };

  return (
    <div className="panel analysis" role="dialog" aria-label={title}>
      <div className="analysis-head">
        <strong>🔬 {title}</strong>
        <span className="muted small">{subtitle}</span>
        <button className={showPath ? "on" : ""} onClick={() => setShowPath((v) => !v)}>
          비행 경로
        </button>
        <button onClick={save}>🖼 그림 저장</button>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="analysis-body">
        <div className="analysis-left">
          <div className="analysis-map" ref={wrap}>
            <canvas ref={canvas} style={{ width: size.w, height: size.h }} aria-label={`${title} 지도`} />
          </div>
          <div className="analysis-legend">
            <span className="grad">
              비행 경로 속도{" "}
              <span
                style={{
                  display: "inline-block",
                  verticalAlign: "middle",
                  width: 120,
                  height: 10,
                  margin: "0 6px",
                  borderRadius: 2,
                  background: `linear-gradient(90deg, ${speedColor(0)}, ${speedColor(1)})`,
                }}
              />
              0 ~ {vmax.toFixed(1)} m/s
            </span>
            {marks.some((m) => m.kind === "ok") && (
              <span>
                <i style={{ background: "#3ddc84" }} /> 성공
              </span>
            )}
            {marks.some((m) => m.kind === "bad") && (
              <span>
                <i style={{ background: "#ff5a5a" }} /> 놓침·잘못
              </span>
            )}
          </div>
          {series && <SeriesChart s={series} />}
        </div>
        <div className="analysis-side">{children}</div>
      </div>
    </div>
  );
}

/** 시간에 따른 값 한 줄(한 축). 마우스를 올리면 그 시각의 값 */
function SeriesChart({ s }: { s: AnalysisSeries }) {
  const W = 600;
  const H = 120;
  const pad = { l: 40, r: 10, t: 8, b: 20 };
  const [hover, setHover] = useState<number | null>(null);
  if (s.points.length < 2) return null;
  const t0 = s.points[0][0];
  const t1 = s.points[s.points.length - 1][0];
  const vs = s.points.map((p) => p[1]).concat(s.refLine ? [s.refLine.v] : []);
  const lo = Math.min(0, ...vs);
  const hi = Math.max(...vs, lo + 1e-6);
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1e-6, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const d = s.points.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  const hp = hover !== null ? s.points[hover] : null;
  return (
    <figure className="analysis-profile course-series" aria-label={`${s.name} 시간 그래프`}>
      <figcaption className="small">
        {s.name}({s.unit}) — 시간에 따라
        {hp && (
          <span className="muted">
            {" "}
            · {(hp[0] - t0).toFixed(1)}초: <b>{hp[1].toFixed(1)}</b>
            {s.unit}
          </span>
        )}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={H}
        preserveAspectRatio="none"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const t = t0 + ((((e.clientX - r.left) / r.width) * W - pad.l) / (W - pad.l - pad.r)) * (t1 - t0);
          let k = 0;
          while (k + 1 < s.points.length && s.points[k + 1][0] <= t) k++;
          setHover(k);
        }}
        onMouseLeave={() => setHover(null)}
      >
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,0.12)" />
            <text x={pad.l - 4} y={y(v) + 4} textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.6)">
              {v.toFixed(0)}
            </text>
          </g>
        ))}
        {s.refLine && (
          <g>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(s.refLine.v)}
              y2={y(s.refLine.v)}
              stroke="#ff5a5a"
              strokeDasharray="4 3"
            />
            <text x={W - pad.r} y={y(s.refLine.v) - 3} textAnchor="end" fontSize="10" fill="#ff9a9a">
              {s.refLine.label}
            </text>
          </g>
        )}
        <path d={d} fill="none" stroke="#5aa9ff" strokeWidth={2} />
        {hp && (
          <>
            <line x1={x(hp[0])} x2={x(hp[0])} y1={pad.t} y2={H - pad.b} stroke="rgba(255,255,255,0.5)" />
            <circle cx={x(hp[0])} cy={y(hp[1])} r={4} fill="#5aa9ff" stroke="#fff" />
          </>
        )}
        <text x={pad.l} y={H - 4} fontSize="10" fill="rgba(255,255,255,0.6)">
          0초
        </text>
        <text x={W - pad.r} y={H - 4} textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.6)">
          {(t1 - t0).toFixed(0)}초
        </text>
      </svg>
    </figure>
  );
}
