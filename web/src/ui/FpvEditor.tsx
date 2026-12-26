// FPV 코스 편집기: 위에서 본 지도에서 게이트·깃발 기둥·출발점을 놓고 옮기고 돌린다.
// - 도구: 선택·옮기기(끌기), ＋게이트, ＋깃발 기둥(지도를 누른 자리에 놓임)
// - 고른 것: 위치·높이·방향·크기를 숫자·버튼으로, 게이트 순서 바꾸기, 지우기
// - 코스: 이름·랩 수·설명, 점검(문이 겹침·땅에 묻힘 등), 저장·저장하고 날기·JSON 내보내기
import { useEffect, useMemo, useRef, useState } from "react";
import { josa } from "../build/maintbench";
import type { FpvCourse, FpvGate } from "../scene/fpvfield";
import { checkCourse, isBuiltin, loadCustomCourses, saveCustomCourses } from "../fpv/courses";
import { SAVE_FAILED } from "../store";
import { boundsOf, drawMark, drawPoly, drawText, fitCanvas, MapView, type XY } from "../map2d/map2d";
import { MAP_BG } from "../map2d/layers";

type Sel = { kind: "gate" | "pole"; i: number } | { kind: "start" } | null;
type Tool = "select" | "gate" | "pole";

const snap = (v: number) => Math.round(v * 2) / 2;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** 새 코스(게이트 3개) */
export function newCourse(): FpvCourse {
  return {
    id: `my-${Date.now().toString(36)}`,
    title: "새 코스",
    level: "내 코스",
    description: "",
    pilot: [-8, -10],
    start: [0, -4],
    start_heading_deg: 0,
    laps: 3,
    gates: [
      { center: [0, 8, 1.8], heading_deg: 0, width: 2.4, height: 2 },
      { center: [10, 28, 1.8], heading_deg: -60, width: 2.4, height: 2 },
      { center: [-10, 22, 1.8], heading_deg: 160, width: 2.4, height: 2 },
    ],
    poles: [],
  };
}

/** 코스 점검: 바로 고쳐야 할 것(error)과 확인해 볼 것(warn) */
function review(c: FpvCourse): { level: "error" | "warn"; text: string }[] {
  const out: { level: "error" | "warn"; text: string }[] = [];
  const why = checkCourse(c);
  if (why) out.push({ level: "error", text: why });
  if (!c.title.trim()) out.push({ level: "error", text: "코스 이름을 넣으세요" });
  const name = (i: number) => (i === 0 ? "S" : `${i}번`);
  c.gates.forEach((g, i) => {
    if (g.center[2] - g.height / 2 < 0.1)
      out.push({ level: "error", text: `${name(i)} 게이트 아래가 땅에 묻혔습니다(가운데 높이를 올리세요)` });
    c.gates.forEach((h, j) => {
      if (j > i && Math.hypot(g.center[0] - h.center[0], g.center[1] - h.center[1]) < 2)
        out.push({ level: "warn", text: `${name(i)}·${name(j)} 게이트가 2m 안으로 붙어 있습니다` });
    });
    (c.poles ?? []).forEach((p, k) => {
      if (Math.hypot(g.center[0] - p[0], g.center[1] - p[1]) < g.width / 2 + 0.6)
        out.push({ level: "warn", text: `${josa(`깃발 ${k + 1}`, "이가")} ${name(i)} 게이트에 너무 가깝습니다` });
    });
  });
  const g0 = c.gates[0];
  if (g0 && Math.hypot(g0.center[0] - c.start[0], g0.center[1] - c.start[1]) < 4)
    out.push({ level: "warn", text: "출발점이 S 게이트에 너무 가깝습니다(4m 이상 띄우기)" });
  return out;
}

export function FpvEditor({
  course,
  onSaved,
  onClose,
}: {
  course: FpvCourse;
  /** 저장했다(fly면 바로 그 코스로) */
  onSaved: (c: FpvCourse, fly: boolean) => void;
  onClose: () => void;
}) {
  const [c, setC] = useState<FpvCourse>(() => ({ poles: [], ...structuredClone(course), level: "내 코스" }));
  const [sel, setSel] = useState<Sel>({ kind: "gate", i: 0 });
  const [tool, setTool] = useState<Tool>("select");
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 640, h: 520 });
  // 지도 범위: 코스를 넉넉히 담고, 끄는 동안에는 흔들리지 않게 고정한다. 창 크기가 바뀔 때만 지금 코스로 다시 맞춘다
  // (여백에 놓은 게이트가 좁아진 창 밖으로 사라지지 않게)
  const boundsFor = (now: FpvCourse) =>
    boundsOf(
      [
        ...now.gates.map((g) => [g.center[0], g.center[1]] as XY),
        ...(now.poles ?? []).map((p) => [p[0], p[1]] as XY),
        now.start,
        now.pilot,
        [-30, -12],
        [30, 70],
      ],
      6,
    );
  const [fit, setFit] = useState(() => ({ size, bounds: boundsFor(c) }));
  if (fit.size !== size) setFit({ size, bounds: boundsFor(c) });
  const bounds = fit.bounds;
  const view = useMemo(() => new MapView(bounds, size.w, size.h, 12), [bounds, size]);
  const issues = useMemo(() => review(c), [c]);
  const errors = issues.filter((x) => x.level === "error");

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 그리기
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = fitCanvas(cv, size.w, size.h);
    if (!ctx) return;
    ctx.fillStyle = MAP_BG;
    ctx.fillRect(0, 0, size.w, size.h);
    // 5m 격자, 10m마다 숫자
    const b = bounds;
    ctx.lineWidth = 1;
    for (let x = Math.ceil(b.x0 / 5) * 5; x <= b.x1; x += 5) {
      drawPoly(
        ctx,
        view,
        [
          [x, b.y0],
          [x, b.y1],
        ],
        { stroke: x % 10 ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.14)" },
        false,
      );
      if (x % 10 === 0)
        drawText(ctx, view, x, b.y0 + 1.2, `${x}`, { color: "rgba(255,255,255,0.5)", font: "10px system-ui" });
    }
    for (let y = Math.ceil(b.y0 / 5) * 5; y <= b.y1; y += 5) {
      drawPoly(
        ctx,
        view,
        [
          [b.x0, y],
          [b.x1, y],
        ],
        { stroke: y % 10 ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.14)" },
        false,
      );
      if (y % 10 === 0)
        drawText(ctx, view, b.x0 + 1.5, y, `${y}`, { color: "rgba(255,255,255,0.5)", font: "10px system-ui" });
    }
    // 순서 선 S → 1 → … → S
    const order: XY[] = [...c.gates, c.gates[0]].filter(Boolean).map((g) => [g.center[0], g.center[1]]);
    drawPoly(ctx, view, order, { stroke: "rgba(255,255,255,0.35)", width: 1, dash: [4, 4] }, false);
    // 깃발 기둥
    (c.poles ?? []).forEach((p, k) => {
      const on = sel?.kind === "pole" && sel.i === k;
      drawMark(ctx, view, p[0], p[1], { r: on ? 7 : 5, fill: "#e53935", stroke: on ? "#ffd23f" : "#fff" });
      drawText(ctx, view, p[0], p[1], `${p[3].toFixed(1)}m`, { dy: 12, font: "10px system-ui", color: "#ffcdd2" });
    });
    // 게이트: 문 폭만큼 선 + 지나가는 방향 화살표 + 번호·높이
    c.gates.forEach((g, i) => {
      const on = sel?.kind === "gate" && sel.i === i;
      const h = (g.heading_deg * Math.PI) / 180;
      const rx = Math.cos(h) * (g.width / 2);
      const ry = -Math.sin(h) * (g.width / 2);
      const [cx, cy] = [g.center[0], g.center[1]];
      drawPoly(
        ctx,
        view,
        [
          [cx - rx, cy - ry],
          [cx + rx, cy + ry],
        ],
        { stroke: on ? "#ffd23f" : i === 0 ? "#3ddc84" : "#ff9f1c", width: on ? 6 : 4 },
        false,
      );
      const fx = Math.sin(h) * 2;
      const fy = Math.cos(h) * 2;
      drawPoly(
        ctx,
        view,
        [
          [cx - fx * 0.3, cy - fy * 0.3],
          [cx + fx, cy + fy],
        ],
        { stroke: "#fff", width: 1.5 },
        false,
      );
      drawMark(ctx, view, cx + fx, cy + fy, { r: 2.5, fill: "#fff" });
      drawText(ctx, view, cx, cy, i === 0 ? "S" : String(i), {
        dy: -14,
        font: "bold 12px system-ui",
        color: on ? "#ffd23f" : "#fff",
      });
      drawText(ctx, view, cx, cy, `${g.center[2].toFixed(1)}m`, {
        dy: 14,
        font: "10px system-ui",
        color: "rgba(255,255,255,0.75)",
      });
    });
    // 출발점(기수)·조종자
    const on = sel?.kind === "start";
    const [sx, sy] = c.start;
    const sh = ((c.start_heading_deg ?? 0) * Math.PI) / 180;
    drawPoly(
      ctx,
      view,
      [
        [sx, sy],
        [sx + Math.sin(sh) * 2.5, sy + Math.cos(sh) * 2.5],
      ],
      { stroke: "#fff", width: 1.5 },
      false,
    );
    drawMark(ctx, view, sx, sy, {
      r: on ? 9 : 7,
      fill: "#2b2f33",
      stroke: on ? "#ffd23f" : "#fff",
      label: "H",
      font: "bold 9px system-ui",
    });
    drawMark(ctx, view, c.pilot[0], c.pilot[1], { r: 4, fill: "#5aa9ff", stroke: "#fff" });
    drawText(ctx, view, c.pilot[0], c.pilot[1], "조종자", { dy: 12, font: "10px system-ui", color: "#cfe3ff" });
  }, [c, sel, size, view, bounds]);

  const pt = (e: React.MouseEvent): XY => {
    const r = (e.target as HTMLElement).getBoundingClientRect();
    return view.world(e.clientX - r.left, e.clientY - r.top);
  };
  /** 누른 자리에서 가장 가까운 것(화면 14px 안) */
  const hit = (x: number, y: number): Sel => {
    const lim = 14 / view.scale;
    let best: { d: number; s: Sel } = { d: lim, s: null };
    const consider = (px: number, py: number, s: Sel) => {
      const d = Math.hypot(px - x, py - y);
      if (d < best.d) best = { d, s };
    };
    c.gates.forEach((g, i) => consider(g.center[0], g.center[1], { kind: "gate", i }));
    (c.poles ?? []).forEach((p, i) => consider(p[0], p[1], { kind: "pole", i }));
    consider(c.start[0], c.start[1], { kind: "start" });
    return best.s;
  };
  const posOf = (s: Sel): XY | null =>
    !s
      ? null
      : s.kind === "gate"
        ? [c.gates[s.i].center[0], c.gates[s.i].center[1]]
        : s.kind === "pole"
          ? [c.poles![s.i][0], c.poles![s.i][1]]
          : c.start;
  const moveTo = (s: Sel, x: number, y: number) => {
    if (!s) return;
    setC((o) => {
      const n = structuredClone(o);
      if (s.kind === "gate") n.gates[s.i].center = [snap(x), snap(y), n.gates[s.i].center[2]];
      else if (s.kind === "pole") n.poles![s.i] = [snap(x), snap(y), n.poles![s.i][2], n.poles![s.i][3]];
      else n.start = [snap(x), snap(y)];
      return n;
    });
  };
  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = pt(e);
    if (tool === "gate") {
      const g: FpvGate = { center: [snap(x), snap(y), 1.8], heading_deg: 0, width: 2.4, height: 2 };
      setC((o) => ({ ...o, gates: [...o.gates, g] }));
      setSel({ kind: "gate", i: c.gates.length });
      setTool("select");
      return;
    }
    if (tool === "pole") {
      setC((o) => ({ ...o, poles: [...(o.poles ?? []), [snap(x), snap(y), 0.1, 3]] }));
      setSel({ kind: "pole", i: (c.poles ?? []).length });
      setTool("select");
      return;
    }
    const s = hit(x, y);
    setSel(s);
    const p = posOf(s);
    drag.current = p ? { dx: p[0] - x, dy: p[1] - y } : null;
  };
  const onMove = (e: React.MouseEvent) => {
    if (!drag.current || !sel) return;
    const [x, y] = pt(e);
    // 보이는 지도 밖으로 끌면 다시 집을 수 없다: 가장자리에서 멈춘다
    const [ax, ay] = view.world(0, 0);
    const [bx, by] = view.world(size.w, size.h);
    const to = (v: number, a: number, b: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
    moveTo(sel, to(x + drag.current.dx, ax, bx), to(y + drag.current.dy, ay, by));
  };

  // 고른 것 고치기
  const setGate = (i: number, f: (g: FpvGate) => FpvGate) =>
    setC((o) => ({ ...o, gates: o.gates.map((g, k) => (k === i ? f(structuredClone(g)) : g)) }));
  const setPole = (i: number, f: (p: [number, number, number, number]) => [number, number, number, number]) =>
    setC((o) => ({ ...o, poles: (o.poles ?? []).map((p, k) => (k === i ? f([...p] as typeof p) : p)) }));
  const remove = () => {
    if (!sel || sel.kind === "start") return;
    if (sel.kind === "gate") {
      if (c.gates.length <= 2) return;
      setC((o) => ({ ...o, gates: o.gates.filter((_, k) => k !== sel.i) }));
    } else setC((o) => ({ ...o, poles: (o.poles ?? []).filter((_, k) => k !== sel.i) }));
    setSel(null);
  };
  const reorder = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= c.gates.length) return;
    setC((o) => {
      const gates = [...o.gates];
      [gates[i], gates[j]] = [gates[j], gates[i]];
      return { ...o, gates };
    });
    setSel({ kind: "gate", i: j });
  };

  // 키: Delete 지우기, Q/E 돌리기(게이트·출발점). 편집기가 열린 동안 다른 키(시동·조종)는 막는다(Esc는 닫기)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea") || e.code === "Escape") return;
      e.stopPropagation();
      if (e.code === "Delete" || e.code === "Backspace") remove();
      else if ((e.code === "KeyQ" || e.code === "KeyE") && sel) {
        const d = e.code === "KeyQ" ? -15 : 15;
        if (sel.kind === "gate") setGate(sel.i, (g) => ({ ...g, heading_deg: wrap(g.heading_deg + d) }));
        else if (sel.kind === "start") setC((o) => ({ ...o, start_heading_deg: wrap((o.start_heading_deg ?? 0) + d) }));
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const [saveError, setSaveError] = useState(false);
  const save = (fly: boolean) => {
    if (errors.length) return;
    const out: FpvCourse = {
      ...c,
      id: isBuiltin(c.id) ? `my-${Date.now().toString(36)}` : c.id,
      level: "내 코스",
    };
    const list = loadCustomCourses();
    const k = list.findIndex((x) => x.id === out.id);
    if (k >= 0) list[k] = out;
    else list.push(out);
    if (!saveCustomCourses(list)) return setSaveError(true);
    onSaved(out, fly);
  };
  const exportJson = () => {
    const a = document.createElement("a");
    a.download = `${c.title.replace(/[\\/:*?"<>|\s]+/g, "_") || "fpv-course"}.json`;
    a.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 2)], { type: "application/json" }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const num = (label: string, v: number, set: (v: number) => void, step = 0.5, min = -999, max = 999) => (
    <label className="ed-num">
      <span>{label}</span>
      <input
        type="number"
        value={Number(v.toFixed(2))}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) set(Math.min(max, Math.max(min, n)));
        }}
      />
    </label>
  );

  const g = sel?.kind === "gate" ? c.gates[sel.i] : null;
  const p = sel?.kind === "pole" ? c.poles?.[sel.i] : null;

  return (
    <div className="panel analysis fpv-editor" role="dialog" aria-label="코스 편집기">
      <div className="analysis-head">
        <strong>✏ 코스 편집기</strong>
        <div className="group" role="group" aria-label="도구">
          <button className={tool === "select" ? "on" : ""} onClick={() => setTool("select")}>
            선택·옮기기
          </button>
          <button className={tool === "gate" ? "on" : ""} onClick={() => setTool("gate")}>
            ＋ 게이트
          </button>
          <button className={tool === "pole" ? "on" : ""} onClick={() => setTool("pole")}>
            ＋ 깃발 기둥
          </button>
        </div>
        <span className="muted small">
          {tool === "select"
            ? "눌러서 고르고 끌어서 옮깁니다 · Q/E 돌리기 · Delete 지우기"
            : "지도를 누른 자리에 놓입니다"}
        </span>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="analysis-body">
        <div className="analysis-left">
          <div className="analysis-map" ref={wrapRef}>
            <canvas
              ref={canvas}
              style={{
                width: size.w,
                height: size.h,
                cursor: tool === "select" ? "default" : "copy",
                touchAction: "none",
              }}
              aria-label="코스 지도"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
            />
          </div>
          <div className="muted small">
            위 = 앞(+y) · 격자 5m · 초록 = 출발·결승(S) · 흰 화살표 = 지나가는 방향 · 아래 숫자 = 문 가운데 높이
          </div>
        </div>
        <div className="analysis-side">
          <section>
            <h4>코스</h4>
            <label className="ed-row">
              <span>이름</span>
              <input value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} aria-label="코스 이름" />
            </label>
            {num("랩 수", c.laps ?? 3, (v) => setC({ ...c, laps: Math.round(v) }), 1, 1, 10)}
            <label className="ed-row">
              <span>설명</span>
              <textarea
                value={c.description ?? ""}
                rows={2}
                onChange={(e) => setC({ ...c, description: e.target.value })}
              />
            </label>
          </section>
          <section aria-label="고른 것">
            <h4>
              {g && sel?.kind === "gate"
                ? `${sel.i === 0 ? "S(출발·결승)" : `${sel.i}번`} 게이트`
                : p
                  ? "깃발 기둥"
                  : sel?.kind === "start"
                    ? "출발점"
                    : "고른 것 없음"}
            </h4>
            {g && sel?.kind === "gate" && (
              <>
                <div className="ed-grid">
                  {num("x (m)", g.center[0], (v) =>
                    setGate(sel.i, (q) => ({ ...q, center: [v, q.center[1], q.center[2]] })),
                  )}
                  {num("y (m)", g.center[1], (v) =>
                    setGate(sel.i, (q) => ({ ...q, center: [q.center[0], v, q.center[2]] })),
                  )}
                  {num(
                    "가운데 높이",
                    g.center[2],
                    (v) => setGate(sel.i, (q) => ({ ...q, center: [q.center[0], q.center[1], v] })),
                    0.1,
                    0.4,
                    15,
                  )}
                  {num("방향(°)", g.heading_deg, (v) => setGate(sel.i, (q) => ({ ...q, heading_deg: wrap(v) })), 5)}
                  {num("폭", g.width, (v) => setGate(sel.i, (q) => ({ ...q, width: v })), 0.1, 1, 6)}
                  {num("높이", g.height, (v) => setGate(sel.i, (q) => ({ ...q, height: v })), 0.1, 0.8, 4)}
                </div>
                <div className="row">
                  <button onClick={() => setGate(sel.i, (q) => ({ ...q, heading_deg: wrap(q.heading_deg - 15) }))}>
                    ⟲ 15°
                  </button>
                  <button onClick={() => setGate(sel.i, (q) => ({ ...q, heading_deg: wrap(q.heading_deg + 15) }))}>
                    ⟳ 15°
                  </button>
                  <button disabled={sel.i === 0} onClick={() => reorder(sel.i, -1)} title="순서를 앞으로">
                    ◀ 순서
                  </button>
                  <button disabled={sel.i === c.gates.length - 1} onClick={() => reorder(sel.i, 1)} title="순서를 뒤로">
                    순서 ▶
                  </button>
                  <button disabled={c.gates.length <= 2} onClick={remove}>
                    지우기
                  </button>
                </div>
              </>
            )}
            {p && sel?.kind === "pole" && (
              <>
                <div className="ed-grid">
                  {num("x (m)", p[0], (v) => setPole(sel.i, (q) => [v, q[1], q[2], q[3]]))}
                  {num("y (m)", p[1], (v) => setPole(sel.i, (q) => [q[0], v, q[2], q[3]]))}
                  {num("높이", p[3], (v) => setPole(sel.i, (q) => [q[0], q[1], q[2], v]), 0.5, 1, 15)}
                  {num("굵기(반지름)", p[2], (v) => setPole(sel.i, (q) => [q[0], q[1], v, q[3]]), 0.05, 0.05, 1.5)}
                </div>
                <button onClick={remove}>지우기</button>
              </>
            )}
            {sel?.kind === "start" && (
              <div className="ed-grid">
                {num("x (m)", c.start[0], (v) => setC({ ...c, start: [v, c.start[1]] }))}
                {num("y (m)", c.start[1], (v) => setC({ ...c, start: [c.start[0], v] }))}
                {num("기수(°)", c.start_heading_deg ?? 0, (v) => setC({ ...c, start_heading_deg: wrap(v) }), 15)}
              </div>
            )}
            {!sel && <div className="muted small">지도에서 게이트·깃발·출발점(H)을 누르세요.</div>}
          </section>
          <section>
            <h4>점검</h4>
            {issues.length === 0 ? (
              <div className="ok small">✓ 문제 없음</div>
            ) : (
              <ul className="spray-viol">
                {issues.map((x) => (
                  <li key={x.text} className={x.level === "error" ? "bad" : "warn"}>
                    {x.level === "error" ? "✗" : "⚠"} {x.text}
                  </li>
                ))}
              </ul>
            )}
            <div className="muted small">
              게이트 {c.gates.length}개 · 깃발 기둥 {c.poles?.length ?? 0}개
            </div>
          </section>
          {saveError && (
            <div className="bad small" role="alert">
              {SAVE_FAILED} — [⬇ 파일로 내보내기]로 받아 두세요
            </div>
          )}
          <div className="row">
            <button className="on" disabled={errors.length > 0} onClick={() => save(true)}>
              💾 저장하고 비행하기
            </button>
            <button disabled={errors.length > 0} onClick={() => save(false)}>
              저장
            </button>
            <button onClick={exportJson} title="코스를 파일로 받아 다른 컴퓨터에서 불러올 수 있습니다">
              ⬇ 파일로 내보내기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
