// 비행 후 비교: 위에서 본 경로(기준 vs 실제, 편차 색), 시간에 따른 고도(기준 ±허용 범위 vs 실제), 기동별 편차 표.
import { useEffect, useMemo, useRef, useState } from "react";
import rules from "../../../rules/ts-1jong.json";
import { REF_STRIDE, type Comparison as Cmp } from "../sim/protocol";
import { COLORS } from "../scene/paths";
import { coursePoint } from "../scene/course";

const INK = "#efefef";
const INK2 = "#9c9c9c";
const GRID = "#303030";
const AXIS = "#474747";
const SURFACE = "#191919";

const TW = 260;
const TH = 300;
const AW = 360;
const AH = 170;
const M = { l: 34, r: 8, t: 10, b: 22 };

const RADIUS = rules.tolerances.position_radius_m;
const BAND = rules.tolerances.altitude_band_m;
const MANEUVER_NAME: Record<string, string> = Object.fromEntries(rules.maneuvers.map((m) => [m.id, m.name]));

interface Props {
  data: Float32Array;
  stride: number;
  perSample: Float32Array;
  comparison: Cmp;
  refPath: Float32Array;
}

type Status = "good" | "warning" | "critical" | "ground";
function status(ref: number, h: number, v: number): Status {
  if (ref < 0) return "ground";
  if (h <= RADIUS && v <= BAND) return "good";
  return h <= 2 * RADIUS ? "warning" : "critical";
}
const STATUS_LABEL: Record<Status, string> = {
  good: "허용 범위 안",
  warning: "1~2m 벗어남",
  critical: "2m 넘게 벗어남",
  ground: "지상",
};
const STATUS_COLOR: Record<Status, string> = {
  good: COLORS.good,
  warning: COLORS.warning,
  critical: COLORS.critical,
  ground: "#777777",
};

function setupCanvas(c: HTMLCanvasElement, w: number, h: number) {
  const dpr = window.devicePixelRatio || 1;
  c.width = w * dpr;
  c.height = h * dpr;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = SURFACE;
  ctx.fillRect(0, 0, w, h);
  ctx.font = "11px system-ui, sans-serif";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  return ctx;
}

export function ComparisonView({ data, stride, perSample, comparison, refPath }: Props) {
  const n = Math.min(data.length / stride, perSample.length / 3);
  const [hover, setHover] = useState<number | null>(null);
  const topRef = useRef<HTMLCanvasElement>(null);
  const altRef = useRef<HTMLCanvasElement>(null);
  const [showTable, setShowTable] = useState(true);

  // 공통 시간축: 기록 시작부터(s)
  const t0 = n > 0 ? data[0] : 0;
  const tEnd = n > 0 ? data[(n - 1) * stride] : 1;

  // ── 위에서 본 경로
  const top = useMemo(() => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < refPath.length; i += REF_STRIDE) {
      xs.push(refPath[i + 1]);
      ys.push(refPath[i + 2]);
    }
    for (let i = 0; i < n; i++) {
      xs.push(data[i * stride + 1]);
      ys.push(data[i * stride + 2]);
    }
    const pad = 3;
    const x0 = Math.min(...xs) - pad;
    const x1 = Math.max(...xs) + pad;
    const y0 = Math.min(...ys) - pad;
    const y1 = Math.max(...ys) + pad;
    const s = Math.min((TW - 16) / (x1 - x0), (TH - 16) / (y1 - y0));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    return {
      s,
      px: (x: number) => TW / 2 + (x - cx) * s,
      py: (y: number) => TH / 2 - (y - cy) * s,
    };
  }, [refPath, data, n, stride]);

  useEffect(() => {
    const c = topRef.current;
    if (!c) return;
    const ctx = setupCanvas(c, TW, TH);
    // 기준 경로(허용 폭만큼 반투명, 가운데 선)
    ctx.strokeStyle = COLORS.reference + "33";
    ctx.lineWidth = Math.max(2, 2 * RADIUS * top.s);
    ctx.beginPath();
    for (let i = 0; i < refPath.length; i += REF_STRIDE) {
      if (refPath[i + 3] < 0.3) continue;
      const X = top.px(refPath[i + 1]);
      const Y = top.py(refPath[i + 2]);
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.stroke();
    ctx.strokeStyle = COLORS.reference;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // 지점
    for (const name of ["H", "A", "B", "C", "D", "E", "F_right"]) {
      const [x, y] = coursePoint(name);
      ctx.fillStyle = INK2;
      ctx.beginPath();
      ctx.arc(top.px(x), top.py(y), 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(name === "F_right" ? "F" : name, top.px(x) + 5, top.py(y) - 4);
    }
    // 실제 궤적: 편차 상태별 색
    ctx.lineWidth = 2;
    for (let i = 1; i < n; i++) {
      const st = status(perSample[i * 3], perSample[i * 3 + 1], perSample[i * 3 + 2]);
      ctx.strokeStyle = STATUS_COLOR[st];
      ctx.beginPath();
      ctx.moveTo(top.px(data[(i - 1) * stride + 1]), top.py(data[(i - 1) * stride + 2]));
      ctx.lineTo(top.px(data[i * stride + 1]), top.py(data[i * stride + 2]));
      ctx.stroke();
    }
    if (hover !== null) {
      const X = top.px(data[hover * stride + 1]);
      const Y = top.py(data[hover * stride + 2]);
      ctx.strokeStyle = SURFACE;
      ctx.lineWidth = 2;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(X, Y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // 방향 표시: 위 = E지점(전방)
    ctx.fillStyle = INK2;
    ctx.fillText("↑ 전방(E)", 6, 14);
  }, [top, refPath, data, perSample, n, stride, hover]);

  // ── 고도-시간
  const alt = useMemo(() => {
    let zmax = 1;
    for (let i = 0; i < n; i++) zmax = Math.max(zmax, data[i * stride + 8]);
    zmax = Math.ceil(zmax + 0.5);
    return {
      zmax,
      px: (t: number) => M.l + ((t - t0) / Math.max(1e-6, tEnd - t0)) * (AW - M.l - M.r),
      py: (z: number) => AH - M.b - (z / zmax) * (AH - M.t - M.b),
    };
  }, [data, n, stride, t0, tEnd]);

  useEffect(() => {
    const c = altRef.current;
    if (!c) return;
    const ctx = setupCanvas(c, AW, AH);
    // 격자·축
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.fillStyle = INK2;
    for (let z = 0; z <= alt.zmax; z++) {
      const Y = Math.round(alt.py(z)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(M.l, Y);
      ctx.lineTo(AW - M.r, Y);
      ctx.stroke();
      ctx.fillText(`${z}`, M.l - 14, Y + 4);
    }
    const span = tEnd - t0;
    const tick = span > 240 ? 60 : span > 100 ? 30 : span > 40 ? 10 : 5;
    for (let t = 0; t <= span; t += tick) {
      const X = alt.px(t0 + t);
      ctx.fillText(`${t}`, X - 6, AH - 6);
    }
    ctx.strokeStyle = AXIS;
    ctx.beginPath();
    ctx.moveTo(M.l, alt.py(0) + 0.5);
    ctx.lineTo(AW - M.r, alt.py(0) + 0.5);
    ctx.stroke();
    ctx.fillText("m", 4, M.t + 8);
    ctx.fillText("s", AW - M.r - 6, AH - 6);

    // 기준 고도(대응점) ± 허용 범위: 연속 구간마다 다각형 하나로 칠한다(겹쳐 칠하면 진해진다)
    ctx.fillStyle = COLORS.reference + "33";
    let run: [number, number][] = [];
    const fillRun = () => {
      if (run.length < 2) return;
      ctx.beginPath();
      run.forEach(([X, z], k) => (k === 0 ? ctx.moveTo(X, alt.py(z + BAND)) : ctx.lineTo(X, alt.py(z + BAND))));
      for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(run[k][0], alt.py(run[k][1] - BAND));
      ctx.closePath();
      ctx.fill();
    };
    for (let i = 0; i < n; i++) {
      const ref = perSample[i * 3];
      if (ref < 0) {
        fillRun();
        run = [];
        continue;
      }
      run.push([alt.px(data[i * stride]), refPath[ref * REF_STRIDE + 3]]);
    }
    fillRun();
    ctx.strokeStyle = COLORS.reference;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < n; i++) {
      const ref = perSample[i * 3];
      if (ref < 0) {
        pen = false;
        continue;
      }
      const X = alt.px(data[i * stride]);
      const Y = alt.py(refPath[ref * REF_STRIDE + 3]);
      if (!pen) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
      pen = true;
    }
    ctx.stroke();
    // 실제 고도
    ctx.strokeStyle = COLORS.mine;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const X = alt.px(data[i * stride]);
      const Y = alt.py(data[i * stride + 8]);
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.stroke();
    if (hover !== null) {
      const X = Math.round(alt.px(data[hover * stride])) + 0.5;
      ctx.strokeStyle = INK2;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X, M.t);
      ctx.lineTo(X, AH - M.b);
      ctx.stroke();
      ctx.fillStyle = COLORS.mine;
      ctx.strokeStyle = SURFACE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(X, alt.py(data[hover * stride + 8]), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [alt, data, perSample, refPath, n, stride, t0, tEnd, hover]);

  // 마우스 위치 → 가장 가까운 표본
  const onAltMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - r.left - M.l) / (AW - M.l - M.r)) * (tEnd - t0);
    setHover(Math.max(0, Math.min(n - 1, Math.round(((t - t0) / Math.max(1e-6, tEnd - t0)) * (n - 1)))));
  };
  const onTopMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    let best = -1;
    let bd = 12 * 12;
    for (let i = 0; i < n; i++) {
      const dx = top.px(data[i * stride + 1]) - mx;
      const dy = top.py(data[i * stride + 2]) - my;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    setHover(best >= 0 ? best : null);
  };

  const h = hover !== null ? hover : null;
  const tip =
    h !== null
      ? {
          t: data[h * stride] - t0,
          z: data[h * stride + 8],
          st: status(perSample[h * 3], perSample[h * 3 + 1], perSample[h * 3 + 2]),
          dh: perSample[h * 3 + 1],
          dv: perSample[h * 3 + 2],
        }
      : null;

  return (
    <div className="cmp">
      <div className="cmp-head">
        <strong>기준 경로와 비교</strong>
        <span className="muted">
          코스 진행 {(comparison.progress * 100).toFixed(0)}% · 허용 범위: 수평 {RADIUS}m, 고도 ±{BAND}m
        </span>
      </div>
      <div className="legend">
        <span>
          <i style={{ background: COLORS.reference }} /> 기준 경로
        </span>
        <span>
          <i style={{ background: COLORS.mine }} /> 실제 고도
        </span>
        {(["good", "warning", "critical"] as Status[]).map((s) => (
          <span key={s}>
            <i style={{ background: STATUS_COLOR[s] }} /> {STATUS_LABEL[s]}
          </span>
        ))}
      </div>
      <div className="cmp-charts" onPointerLeave={() => setHover(null)}>
        <figure>
          <figcaption className="muted">위에서 본 경로</figcaption>
          <canvas ref={topRef} onPointerMove={onTopMove} />
        </figure>
        <figure>
          <figcaption className="muted">시간에 따른 스키드 고도</figcaption>
          <canvas ref={altRef} onPointerMove={onAltMove} />
          <div className="tip">
            {tip ? (
              <>
                {tip.t.toFixed(1)}s · 고도 {tip.z.toFixed(2)}m
                {tip.st !== "ground" && (
                  <>
                    {" "}
                    · 수평 편차 {tip.dh.toFixed(2)}m · 고도 편차 {tip.dv.toFixed(2)}m ·{" "}
                    <b style={{ color: STATUS_COLOR[tip.st] }}>{tip.st === "good" ? "✓" : "!"}</b>{" "}
                    {STATUS_LABEL[tip.st]}
                  </>
                )}
              </>
            ) : (
              <span className="muted">그래프에 마우스를 올리면 그 순간의 편차가 보입니다</span>
            )}
          </div>
        </figure>
      </div>
      <button className="link" onClick={() => setShowTable((v) => !v)}>
        {showTable ? "기동별 표 숨기기" : "기동별 표 보기"}
      </button>
      {showTable && (
        <table className="cmp-table">
          <thead>
            <tr>
              <th>기동</th>
              <th>수평 편차 평균/최대</th>
              <th>고도 편차 최대</th>
              <th>허용 범위 안</th>
            </tr>
          </thead>
          <tbody>
            {comparison.maneuvers.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  판정 구간을 비행한 기록이 없습니다
                </td>
              </tr>
            )}
            {comparison.maneuvers.map((m) => {
              const ok = m.within_ratio >= 0.95;
              const st: Status = ok ? "good" : m.within_ratio >= 0.7 ? "warning" : "critical";
              return (
                <tr key={m.maneuver}>
                  <td>{MANEUVER_NAME[m.maneuver] ?? m.maneuver}</td>
                  <td>
                    {m.mean_h_m.toFixed(2)} / {m.max_h_m.toFixed(2)} m
                  </td>
                  <td>{m.max_v_m.toFixed(2)} m</td>
                  <td>
                    <b style={{ color: STATUS_COLOR[st] }}>{ok ? "✓" : "!"}</b> {(m.within_ratio * 100).toFixed(0)}%
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="muted small">연습용 참고 지표입니다. 공식 채점 기준은 교수 검수 후 확정됩니다.</div>
    </div>
  );
}
