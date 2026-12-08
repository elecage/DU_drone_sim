// 살포 분석: 전체 지도에서 어디에 얼마나 뿌렸는지 본다(실제 논에서는 볼 수 없는 것).
// - 살포량 지도: 등급(미살포·부족·적정·많음·과다) 또는 목표 대비 연속 색, 마우스를 올리면 그 칸의 L/ha
// - 비행 경로: 뿌린 구간·안 뿌린 구간·운용 기준을 벗어난 구간
// - 단면: 지도 위를 끌어 선을 그으면 그 선을 따라 살포량 그래프(살포폭 겹침·빈 줄이 보임)
// - 오른쪽: 요약, 살포량 분포(면적), 필지별 표, 약액 수지, 비행·위반 시간, 그림 저장
import { useEffect, useMemo, useRef, useState } from "react";
import { site, type SprayGoal } from "../spray/site";
import type { SprayStats } from "../sim/protocol";
import { rateColor, type SprayMap } from "../scene/sprayfield";
import {
  drawPoly,
  drawTrail,
  fitCanvas,
  insidePoly,
  MapView,
  type GridInfo,
  type TrailPt,
  type XY,
} from "../map2d/map2d";
import { drawSprayBase, drawSprayHeat, drawSprayOutlines, drawTerrain, MAP_BG, sprayBounds } from "../map2d/layers";
import type { TerrainInfo } from "../scene/terrainview";

const Q = site().q; // 등급 경계(ok_band·under·over)는 논·산림이 같다
const OK_LO = 1 - Q.ok_band;
const OK_HI = 1 + Q.ok_band;

export interface SprayGridData {
  grid: Float32Array;
  info: GridInfo;
  stats: SprayStats;
}

/** 등급(색·이름): 목표 대비 비율 기준 */
export const GRADES: { name: string; lo: number; hi: number; mid: number }[] = [
  { name: "미살포", lo: 0, hi: Q.under_ratio, mid: 0.3 },
  { name: "부족", lo: Q.under_ratio, hi: OK_LO, mid: 0.6 },
  { name: "적정", lo: OK_LO, hi: OK_HI, mid: 1 },
  { name: "많음", lo: OK_HI, hi: Q.over_ratio, mid: 1.4 },
  { name: "과다", lo: Q.over_ratio, hi: Infinity, mid: 2 },
];

/** 연속 색(발산형): 목표(1)는 밝은 회색, 적으면 파랑, 많으면 빨강으로 진해진다(2배 이상은 가장 진함) */
export function divergeColor(r: number): [number, number, number] {
  const mid: [number, number, number] = [236, 234, 226];
  const lo: [number, number, number] = [33, 84, 190];
  const hi: [number, number, number] = [196, 32, 38];
  const mix = (a: number[], b: number[], t: number) =>
    [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as [number, number, number];
  if (r <= 1) return mix(lo, mid, Math.max(0, r));
  return mix(mid, hi, Math.min(1, r - 1));
}
const css = (c: number[]) => `rgb(${c.join(",")})`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

const WARN_KEYS = ["wind", "out", "stop", "low", "high", "fast", "near", "far"];
const warnName = (k: string): string => {
  const { ops, crop, field } = site();
  const names: Record<string, string> = {
    wind: `풍속 ${ops.wind_max_mps}m/s 초과`,
    out: `${field} 밖 살포`,
    stop: "멈춘 채 살포",
    low: `${crop} 위 ${ops.alt_above_crop_m[0]}m보다 낮게`,
    high: `${crop} 위 ${ops.alt_above_crop_m[1]}m보다 높게`,
    fast: `속도 ${ops.speed_max_mps}m/s 초과`,
    near: "조종자에게 너무 가깝게",
    far: "조종자에게서 너무 멀리",
  };
  return names[k] ?? k;
};
const VIOL = "#ff3df2";

/** 필지별·전체 분석(칸 가운데가 필지 안인 칸) */
function analyze(map: SprayMap, d: SprayGridData) {
  const { grid, info } = d;
  const target = d.stats.target_rate_lpha;
  const cellA = info.cell * info.cell;
  const cellHa = cellA / 10_000;
  const bins = GRADES.map(() => 0);
  const fields = map.fields.map((f) => ({ id: f.id, name: f.name, n: 0, sum: 0, sum2: 0, g: GRADES.map(() => 0) }));
  for (let j = 0; j < info.ny; j++) {
    for (let i = 0; i < info.nx; i++) {
      const x = info.x0 + (i + 0.5) * info.cell;
      const y = info.y0 + (j + 0.5) * info.cell;
      const fi = map.fields.findIndex((f) => insidePoly(f.polygon, x, y));
      if (fi < 0) continue;
      const rate = grid[j * info.nx + i] / cellHa;
      const r = rate / target;
      const gi = GRADES.findIndex((g) => r >= g.lo && r < g.hi);
      const f = fields[fi];
      f.n++;
      f.sum += rate;
      f.sum2 += rate * rate;
      f.g[gi]++;
      bins[gi]++;
    }
  }
  const total = bins.reduce((a, b) => a + b, 0);
  return {
    bins: bins.map((b) => (total ? b / total : 0)),
    fields: fields.map((f) => {
      const mean = f.n ? f.sum / f.n : 0;
      const sd = f.n ? Math.sqrt(Math.max(0, f.sum2 / f.n - mean * mean)) : 0;
      return { ...f, area: f.n * cellA, mean, cv: mean > 0 ? sd / mean : 0, g: f.g.map((v) => (f.n ? v / f.n : 0)) };
    }),
    needL: (total * cellA * target) / 10_000,
  };
}

/** 선을 따라 살포량(L/ha) 표본: 칸 크기의 절반 간격 */
function profile(d: SprayGridData, a: XY, b: XY) {
  const { grid, info } = d;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const step = info.cell / 2;
  const n = Math.max(2, Math.ceil(len / step) + 1);
  const cellHa = (info.cell * info.cell) / 10_000;
  const out: { s: number; rate: number }[] = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    const x = a[0] + (b[0] - a[0]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    const i = Math.floor((x - info.x0) / info.cell);
    const j = Math.floor((y - info.y0) / info.cell);
    const v = i >= 0 && j >= 0 && i < info.nx && j < info.ny ? grid[j * info.nx + i] / cellHa : 0;
    out.push({ s: t * len, rate: v });
  }
  return { len, pts: out };
}

function cellAt(d: SprayGridData, x: number, y: number) {
  const { info } = d;
  const i = Math.floor((x - info.x0) / info.cell);
  const j = Math.floor((y - info.y0) / info.cell);
  if (i < 0 || j < 0 || i >= info.nx || j >= info.ny) return null;
  return d.grid[j * info.nx + i] / ((info.cell * info.cell) / 10_000);
}

export function SprayAnalysis({
  map,
  terrain,
  data,
  trail,
  goal,
  onClose,
}: {
  map: SprayMap;
  /** 지금 회차의 살포 기준(있으면 이것으로 표시) */
  goal?: SprayGoal | null;
  /** 산림 방제: 산비탈 지형(높이 음영·등고선·나무) */
  terrain?: { info: TerrainInfo; heights: Float32Array } | null;
  data: SprayGridData | null;
  trail: TrailPt[];
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"grade" | "rate">("grade");
  const [showPath, setShowPath] = useState(true);
  const [showViol, setShowViol] = useState(true);
  const f0 = map.fields[0]?.polygon ?? [];
  const fb = sprayBoundsOfPoly(f0);
  // 처음 단면: 첫 필지 가운데를 가로지르는 선(보통 앞뒤로 날므로 살포폭 겹침이 보인다)
  const [section, setSection] = useState<[XY, XY] | null>(() =>
    f0.length
      ? [
          [fb.x0 - 3, (fb.y0 + fb.y1) / 2],
          [fb.x1 + 3, (fb.y0 + fb.y1) / 2],
        ]
      : null,
  );
  const [hover, setHover] = useState<{ x: number; y: number; px: number; py: number } | null>(null);
  const drag = useRef<XY | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 640, h: 480 });
  const bounds = useMemo(() => sprayBounds(map, 4), [map]);
  const view = useMemo(() => new MapView(bounds, size.w, size.h, 10), [bounds, size]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const target = data?.stats.target_rate_lpha ?? site().q.target_rate_lpha;
  const colorOf = mode === "grade" ? rateColor : divergeColor;

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = fitCanvas(c, size.w, size.h);
    if (!ctx) return;
    ctx.fillStyle = MAP_BG;
    ctx.fillRect(0, 0, size.w, size.h);
    if (terrain) drawTerrain(ctx, view, terrain.info, terrain.heights, 0);
    drawSprayBase(ctx, view, map);
    if (data) drawSprayHeat(ctx, view, data.grid, data.info, target, colorOf, 235);
    drawSprayOutlines(ctx, view, map, true);
    if (showPath)
      drawTrail(ctx, view, trail, (p) =>
        showViol && p.warn
          ? { stroke: VIOL, width: 3 }
          : p.on
            ? { stroke: "rgba(20,20,20,0.85)", width: 1.6 }
            : { stroke: "rgba(255,255,255,0.55)", width: 1, dash: [3, 3] },
      );
    if (section) {
      const [a, b] = section;
      drawPoly(ctx, view, [a, b], { stroke: "#ffd23f", width: 2.5 }, false);
      for (const [p, t] of [
        [a, "A"],
        [b, "B"],
      ] as [XY, string][]) {
        const [px, py] = view.px(p[0], p[1]);
        ctx.fillStyle = "#ffd23f";
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#1b1f23";
        ctx.font = "bold 10px system-ui";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(t, px, py + 0.5);
      }
    }
    if (hover && data) {
      const { info } = data;
      const i = Math.floor((hover.x - info.x0) / info.cell);
      const j = Math.floor((hover.y - info.y0) / info.cell);
      const [cx, cy] = view.px(info.x0 + i * info.cell, info.y0 + (j + 1) * info.cell);
      const s = info.cell * view.scale;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, cy, Math.max(3, s), Math.max(3, s));
    }
  }, [data, trail, mode, showPath, showViol, section, hover, size, view, map, terrain, target, colorOf]);

  const an = useMemo(() => (data ? analyze(map, data) : null), [map, data]);
  const prof = useMemo(() => (data && section ? profile(data, section[0], section[1]) : null), [data, section]);

  const toWorld = (e: React.MouseEvent): XY => {
    const r = (e.target as HTMLElement).getBoundingClientRect();
    return view.world(e.clientX - r.left, e.clientY - r.top);
  };
  const onDown = (e: React.MouseEvent) => {
    const p = toWorld(e);
    drag.current = p;
    setSection([p, p]);
  };
  const onMove = (e: React.MouseEvent) => {
    const [x, y] = toWorld(e);
    const r = (e.target as HTMLElement).getBoundingClientRect();
    setHover({ x, y, px: e.clientX - r.left, py: e.clientY - r.top });
    if (drag.current) setSection([drag.current, [x, y]]);
  };
  const onUp = () => {
    if (drag.current && section && Math.hypot(section[1][0] - section[0][0], section[1][1] - section[0][1]) < 1)
      setSection(null);
    drag.current = null;
  };

  const save = () => {
    const c = canvas.current;
    if (!c) return;
    const a = document.createElement("a");
    a.download = `살포지도-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.png`;
    a.href = c.toDataURL("image/png");
    a.click();
  };

  // 비행 경로 집계(0.1초 간격 점)
  const flight = useMemo(() => {
    let onDist = 0;
    let offDist = 0;
    let onT = 0;
    const warn: Record<string, number> = {};
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > 8) continue;
      const dt = Math.max(0, b.t - a.t);
      if (b.on) {
        onDist += d;
        onT += dt;
      } else offDist += d;
      if (b.warn) warn[b.warn] = (warn[b.warn] ?? 0) + dt;
    }
    return { onDist, offDist, onT, warn };
  }, [trail]);

  const hoverRate = hover && data ? cellAt(data, hover.x, hover.y) : null;
  const hoverField = hover ? map.fields.find((f) => insidePoly(f.polygon, hover.x, hover.y)) : undefined;
  const hoverZone = hover ? map.zones.find((z) => insidePoly(z.polygon, hover.x, hover.y)) : undefined;
  const st = data?.stats;
  // 회차 기준이 있으면 그 기준(미살포를 따지지 않는 회차면 없음), 없으면 연습장 기준
  const underMax = goal ? goal.under : site().q.pass_under_area;

  return (
    <div className="panel analysis" role="dialog" aria-label="살포 분석">
      <div className="analysis-head">
        <strong>🔬 살포 분석</strong>
        <span className="muted small">실제 논에서는 볼 수 없는 살포 결과를 전체 지도로 확인합니다</span>
        <div className="group">
          <button className={mode === "grade" ? "on" : ""} onClick={() => setMode("grade")}>
            등급 색
          </button>
          <button className={mode === "rate" ? "on" : ""} onClick={() => setMode("rate")}>
            목표 대비 색
          </button>
        </div>
        <button className={showPath ? "on" : ""} onClick={() => setShowPath((v) => !v)}>
          비행 경로
        </button>
        <button className={showViol ? "on" : ""} onClick={() => setShowViol((v) => !v)} disabled={!showPath}>
          기준 위반 구간
        </button>
        <button onClick={save}>🖼 그림 저장</button>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="analysis-body">
        <div className="analysis-left">
          <div className="analysis-map" ref={wrap}>
            <canvas
              ref={canvas}
              style={{ width: size.w, height: size.h }}
              aria-label="살포량 지도"
              onMouseDown={onDown}
              onMouseMove={onMove}
              onMouseUp={onUp}
              onMouseLeave={() => {
                setHover(null);
                drag.current = null;
              }}
            />
            {hover && (
              <div
                className="analysis-tip"
                style={{ left: Math.min(hover.px + 14, size.w - 190), top: Math.max(4, hover.py - 46) }}
              >
                {hoverRate !== null ? (
                  <>
                    <b>{hoverRate.toFixed(1)} L/ha</b> · 목표의 {pct(hoverRate / target)}
                  </>
                ) : (
                  "지도 밖"
                )}
                <div className="muted">
                  {hoverField ? hoverField.name : hoverZone ? `${hoverZone.name}(민감 구역)` : "필지 밖"} · x{" "}
                  {hover.x.toFixed(1)} · y {hover.y.toFixed(1)} m
                </div>
              </div>
            )}
          </div>
          <Legend mode={mode} target={target} />
          <Profile prof={prof} target={target} />
        </div>
        <div className="analysis-side">
          {!st || !an ? (
            <div className="muted">살포 기록을 불러오는 중…</div>
          ) : (
            <>
              <section>
                <h4>요약</h4>
                <div className="kpis">
                  <Kpi
                    label="적정 면적"
                    value={pct(st.ok_ratio)}
                    good={st.ok_ratio >= (goal?.ok ?? site().q.pass_ok_area)}
                    note={`${goal ? "회차 " : ""}기준 ${pct(goal?.ok ?? site().q.pass_ok_area)}↑`}
                  />
                  <Kpi
                    label="미살포 면적"
                    value={pct(st.under_ratio)}
                    good={underMax === undefined ? undefined : st.under_ratio <= underMax}
                    note={underMax === undefined ? "회차 기준 없음" : `${goal ? "회차 " : ""}기준 ${pct(underMax)}↓`}
                  />
                  <Kpi label="평균 살포량" value={`${st.mean_rate_lpha.toFixed(1)}`} note={`목표 ${target} L/ha`} />
                  <Kpi label="균일도(변동계수)" value={st.cv.toFixed(2)} good={st.cv <= 0.3} note="낮을수록 고름" />
                </div>
              </section>
              <section>
                <h4>살포량 분포(필지 면적)</h4>
                <Histogram bins={an.bins} />
              </section>
              <section>
                <h4>필지별</h4>
                <table className="list">
                  <thead>
                    <tr>
                      <th>필지</th>
                      <th className="num">면적</th>
                      <th className="num">평균</th>
                      <th className="num">적정</th>
                      <th className="num">미살포</th>
                      <th className="num">과다</th>
                    </tr>
                  </thead>
                  <tbody>
                    {an.fields.map((f) => (
                      <tr key={f.id}>
                        <td>{f.name}</td>
                        <td className="num">{Math.round(f.area)}m²</td>
                        <td className="num">{f.mean.toFixed(1)}</td>
                        <td className="num">{pct(f.g[2])}</td>
                        <td className="num">{pct(f.g[0])}</td>
                        <td className="num">{pct(f.g[4])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section>
                <h4>약액 수지</h4>
                <table className="list">
                  <tbody>
                    <tr>
                      <td>필요한 양(목표 × 필지 면적)</td>
                      <td className="num">{an.needL.toFixed(2)} L</td>
                    </tr>
                    <tr>
                      <td>뿌린 양</td>
                      <td className="num">{st.sprayed_l.toFixed(2)} L</td>
                    </tr>
                    <tr>
                      <td>· 필지 안에 떨어짐</td>
                      <td className="num">
                        {st.in_field_l.toFixed(2)} L ({pct(st.sprayed_l > 0 ? st.in_field_l / st.sprayed_l : 0)})
                      </td>
                    </tr>
                    <tr>
                      <td>· 필지 밖으로 나감(비산 포함)</td>
                      <td className={st.outside_l > 0.05 * Math.max(0.01, st.sprayed_l) ? "num warn" : "num"}>
                        {st.outside_l.toFixed(2)} L
                      </td>
                    </tr>
                    {st.zones.map((z) => (
                      <tr key={z.id}>
                        <td>· {z.name}(민감 구역)</td>
                        <td className={z.liters > 0.005 ? "num bad" : "num ok"}>{(z.liters * 1000).toFixed(0)} mL</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section>
                <h4>비행</h4>
                <table className="list">
                  <tbody>
                    <tr>
                      <td>살포하며 난 거리 · 시간</td>
                      <td className="num">
                        {Math.round(flight.onDist)} m · {flight.onT.toFixed(0)}초
                      </td>
                    </tr>
                    <tr>
                      <td>살포 없이 난 거리</td>
                      <td className="num">{Math.round(flight.offDist)} m</td>
                    </tr>
                    {WARN_KEYS.filter((k) => !!site().ops.pilot_range_m || (k !== "near" && k !== "far")).map((k) => (
                      <tr key={k}>
                        <td>
                          <span className="dot" style={{ background: VIOL }} /> {warnName(k)}
                        </td>
                        <td className={(flight.warn[k] ?? 0) > 0.5 ? "num bad" : "num ok"}>
                          {(flight.warn[k] ?? 0).toFixed(1)}초
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="muted small">
                  경로: 검은 실선 = 살포 중, 흰 점선 = 살포 안 함, 분홍 = 운용 기준을 벗어나 살포한 구간
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function sprayBoundsOfPoly(poly: XY[]) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

function Kpi({ label, value, note, good }: { label: string; value: string; note?: string; good?: boolean }) {
  return (
    <div className="kpi">
      <div className="muted small">{label}</div>
      <div className={good === undefined ? "kpi-v" : good ? "kpi-v ok" : "kpi-v bad"}>
        {good === undefined ? "" : good ? "✓ " : "✗ "}
        {value}
      </div>
      {note && <div className="muted small">{note}</div>}
    </div>
  );
}

function Legend({ mode, target }: { mode: "grade" | "rate"; target: number }) {
  if (mode === "grade")
    return (
      <div className="analysis-legend" aria-label="범례">
        {GRADES.map((g) => (
          <span key={g.name}>
            <i style={{ background: css(rateColor(g.mid)) }} />
            {g.name}
            <span className="muted">
              {" "}
              {g.hi === Infinity ? `${pct(g.lo)}↑` : g.lo === 0 ? `${pct(g.hi)}↓` : `${pct(g.lo)}~${pct(g.hi)}`}
            </span>
          </span>
        ))}
        <span className="muted">(목표 {target} L/ha 대비)</span>
      </div>
    );
  const stops = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => `${css(divergeColor(r))} ${(r / 2) * 100}%`);
  return (
    <div className="analysis-legend" aria-label="범례">
      <div className="grad">
        <div className="grad-bar" style={{ background: `linear-gradient(to right, ${stops.join(",")})` }} />
        <div className="grad-ticks">
          {[0, 0.5, 1, 1.5, 2].map((r) => (
            <span key={r} style={{ left: `${(r / 2) * 100}%` }}>
              {r === 1 ? `목표 ${target}` : r === 2 ? `${(target * r).toFixed(0)}↑` : (target * r).toFixed(0)}
            </span>
          ))}
        </div>
      </div>
      <span className="muted">L/ha · 목표보다 적으면 파랑, 많으면 빨강</span>
    </div>
  );
}

function Histogram({ bins }: { bins: number[] }) {
  const max = Math.max(0.01, ...bins);
  return (
    <div className="hist" role="img" aria-label="살포량 분포">
      {GRADES.map((g, i) => (
        <div key={g.name} className="hist-col" title={`${g.name}: 필지의 ${pct(bins[i])}`}>
          <div className="hist-v">{pct(bins[i])}</div>
          <div className="hist-bar-wrap">
            <div
              className="hist-bar"
              style={{ height: `${(bins[i] / max) * 100}%`, background: css(rateColor(g.mid)) }}
            />
          </div>
          <div className="hist-l">{g.name}</div>
        </div>
      ))}
    </div>
  );
}

/** 단면 그래프: 선 A→B를 따라 살포량. 목표 ±허용 범위를 띠로 */
function Profile({
  prof,
  target,
}: {
  prof: { len: number; pts: { s: number; rate: number }[] } | null;
  target: number;
}) {
  const [hx, setHx] = useState<number | null>(null);
  const W = 600;
  const H = 130;
  const P = { l: 40, r: 10, t: 10, b: 22 };
  if (!prof)
    return (
      <div className="analysis-profile muted small">
        지도 위를 끌어 선을 그으면 그 선을 따라 살포량 단면을 보여 줍니다.
      </div>
    );
  const ymax = Math.max(target * 2, ...prof.pts.map((p) => p.rate)) * 1.05;
  const X = (s: number) => P.l + (s / Math.max(prof.len, 1e-3)) * (W - P.l - P.r);
  const Y = (v: number) => P.t + (1 - v / ymax) * (H - P.t - P.b);
  const line = prof.pts.map((p, i) => `${i ? "L" : "M"}${X(p.s).toFixed(1)},${Y(p.rate).toFixed(1)}`).join("");
  const area = `${line}L${X(prof.len)},${Y(0)}L${X(0)},${Y(0)}Z`;
  const ticks = niceTicks(prof.len);
  const hp = hx !== null ? prof.pts[Math.round(hx * (prof.pts.length - 1))] : null;
  return (
    <div className="analysis-profile">
      <div className="small">
        단면 A→B ({prof.len.toFixed(1)} m) <span className="muted">— 지도 위를 끌어 다시 그을 수 있습니다</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={H}
        preserveAspectRatio="none"
        aria-label="단면 살포량 그래프"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * W;
          setHx(Math.min(1, Math.max(0, (x - P.l) / (W - P.l - P.r))));
        }}
        onMouseLeave={() => setHx(null)}
      >
        <rect
          x={P.l}
          width={W - P.l - P.r}
          y={Y(target * OK_HI)}
          height={Y(target * OK_LO) - Y(target * OK_HI)}
          fill="rgba(60,200,80,0.18)"
        />
        {[0, target, target * 2].map((v) => (
          <g key={v}>
            <line x1={P.l} x2={W - P.r} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.15)" />
            <text x={P.l - 4} y={Y(v) + 3} textAnchor="end" fontSize="10" fill="#cfd4d8">
              {v.toFixed(0)}
            </text>
          </g>
        ))}
        <line x1={P.l} x2={W - P.r} y1={Y(target)} y2={Y(target)} stroke="#3ddc84" strokeDasharray="4 3" />
        <path d={area} fill="rgba(255,210,63,0.25)" />
        <path d={line} fill="none" stroke="#ffd23f" strokeWidth="2" />
        {ticks.map((s) => (
          <text key={s} x={X(s)} y={H - 6} textAnchor="middle" fontSize="10" fill="#cfd4d8">
            {s}m
          </text>
        ))}
        {hp && (
          <g>
            <line x1={X(hp.s)} x2={X(hp.s)} y1={P.t} y2={H - P.b} stroke="#fff" strokeWidth="1" />
            <circle cx={X(hp.s)} cy={Y(hp.rate)} r="4" fill="#ffd23f" stroke="#1b1f23" />
            <text
              x={Math.min(X(hp.s) + 6, W - 120)}
              y={P.t + 12}
              fontSize="11"
              fill="#fff"
              stroke="rgba(0,0,0,0.6)"
              strokeWidth="3"
              paintOrder="stroke"
            >
              {hp.s.toFixed(1)}m · {hp.rate.toFixed(1)} L/ha
            </text>
          </g>
        )}
      </svg>
      <div className="muted small">
        L/ha · 초록 띠 = 적정(목표 ±{pct(Q.ok_band)}) · 봉우리·골이 반복되면 살포폭 겹침·간격이 고르지 않은 것
      </div>
    </div>
  );
}

function niceTicks(len: number) {
  const step = len > 60 ? 10 : len > 25 ? 5 : len > 10 ? 2 : 1;
  const out: number[] = [];
  for (let s = 0; s <= len + 1e-6; s += step) out.push(Math.round(s));
  return out;
}
