// 로터 흐름 단면 창: 기체를 지나는 세로 단면의 공기 속도 벡터장·유선과 로터 추력을 기체 크기에 맞춰 확대해 보인다
// (3D 단면은 실제 크기라 작은 기체는 멀리서 안 보인다). 계산은 scene/rotorflow.ts(모델 계산, CFD 아님).
import { useEffect, useRef, useState } from "react";
import { LINE_PTS, SECTION, SEEDS, sectionAt, streamline, type FlowView } from "../scene/rotorflow";
import { speedColor } from "../scene/flowcolor";

const W = 240;
const H = Math.round((W * (SECTION.top + SECTION.bottom)) / (2 * SECTION.half));

function draw(ctx: CanvasRenderingContext2D, v: FlowView) {
  const { flow, az, R } = v;
  const k = W / (2 * SECTION.half * R);
  const X = (a: number) => W / 2 + a * k;
  const Y = (b: number) => (SECTION.top * R - b) * k;
  ctx.clearRect(0, 0, W, H);
  // 땅
  if (v.height < SECTION.bottom * R) {
    ctx.fillStyle = "rgba(120, 100, 60, 0.55)";
    ctx.fillRect(0, Y(-v.height), W, H);
  }
  // 유선
  ctx.strokeStyle = "rgba(190, 228, 255, 0.45)";
  ctx.lineWidth = 1;
  for (const s of SEEDS) {
    const l = streamline(flow, az, R, s * R, 0, -v.height);
    ctx.beginPath();
    for (let i = 0; i < LINE_PTS; i++) ctx.lineTo(X(l[i * 2]), Y(l[i * 2 + 1]));
    ctx.stroke();
  }
  // 벡터장
  const cell = SECTION.step * R;
  const full = 2 * Math.max(flow.vh, 1);
  const rgb = { r: 1, g: 1, b: 1 };
  for (let a = -SECTION.half * R + cell / 2; a < SECTION.half * R; a += cell)
    for (let b = -SECTION.bottom * R + cell / 2; b < SECTION.top * R; b += cell) {
      if (b < -v.height) continue;
      const [u, w, sp] = sectionAt(flow, az, a, b);
      const m = Math.hypot(u, w);
      if (m < 0.05) continue;
      const len = cell * k * Math.min(1.15, 0.15 + (m / full) * 0.85);
      const ux = u / m;
      const uy = -w / m;
      const x1 = X(a) + (ux * len) / 2;
      const y1 = Y(b) + (uy * len) / 2;
      const h = Math.min(5, len * 0.45);
      speedColor(sp, rgb);
      ctx.strokeStyle = ctx.fillStyle = `rgb(${rgb.r * 255}, ${rgb.g * 255}, ${rgb.b * 255})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x1 - ux * len, y1 - uy * len);
      ctx.lineTo(x1 - ux * h, y1 - uy * h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - ux * h - uy * h * 0.5, y1 - uy * h + ux * h * 0.5);
      ctx.lineTo(x1 - ux * h + uy * h * 0.5, y1 - uy * h - ux * h * 0.5);
      ctx.fill();
    }
  // 단면이 지나는 로터: 날개(흰 선)와 추력 화살표(초록), 제자리 비행에 필요한 추력(흰 점선)
  for (const r of v.rotors) {
    const a = r.x * Math.sin(az) + r.y * Math.cos(az);
    const off = Math.abs(r.x * Math.cos(az) - r.y * Math.sin(az));
    if (off > v.propR * 0.5) continue;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X(a - v.propR), Y(0));
    ctx.lineTo(X(a + v.propR), Y(0));
    ctx.stroke();
    // 창보다 길면(제자리 추력의 약 1.7배부터) 창 위 끝에서 멈추고 몇 배인지 적는다
    const ratio = r.thrust / Math.max(1e-3, v.hoverThrust);
    const full = Y(ratio * 0.9 * R);
    const top = Math.max(14, full);
    ctx.strokeStyle = ctx.fillStyle = "#40f280";
    ctx.beginPath();
    ctx.moveTo(X(a), Y(0));
    ctx.lineTo(X(a), Math.min(Y(0), top + 6));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(X(a), top);
    ctx.lineTo(X(a) - 5, top + 8);
    ctx.lineTo(X(a) + 5, top + 8);
    ctx.fill();
    if (full < top) {
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${ratio.toFixed(1)}배`, X(a), 11);
    }
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(X(a) - 12, Y(0.9 * R));
    ctx.lineTo(X(a) + 12, Y(0.9 * R));
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function FlowPanel({ view }: { view: () => FlowView | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [info, setInfo] = useState<{ descent: number; thrust: number; vrs: number } | null>(null);
  useEffect(() => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = ref.current!;
    cv.width = W * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext("2d")!;
    ctx.scale(dpr, dpr);
    const tick = () => {
      const v = viewRef.current();
      if (!v) {
        ctx.clearRect(0, 0, W, H);
        setInfo(null);
        return;
      }
      draw(ctx, v);
      const sum = v.rotors.reduce((a, r) => a + r.thrust, 0);
      setInfo({
        descent: v.descent,
        thrust: sum / Math.max(1e-3, v.hoverThrust * v.rotors.length),
        vrs: v.vrs,
      });
    };
    tick();
    const t = window.setInterval(tick, 100);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="panel flow-panel" role="figure" aria-label="로터 흐름 단면">
      <div className="small">
        <strong>로터 흐름 단면</strong> <span className="muted">(모델 계산, 기체에서 본 속도)</span>
      </div>
      <canvas ref={ref} style={{ width: W, height: H }} />
      <div className="flow-scale small" aria-hidden>
        <span>0</span>
        <i />
        <span>12+ m/s</span>
      </div>
      <div className="small">
        {info
          ? `하강 ${Math.max(0, info.descent).toFixed(1)}m/s · 추력/무게 ${Math.round(info.thrust * 100)}%${
              info.vrs > 0.05 ? ` · VRS ${Math.round(info.vrs * 100)}%` : ""
            }`
          : "로터가 멈춰 있습니다"}
      </div>
    </div>
  );
}
