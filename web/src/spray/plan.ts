// 방제 작업 계획(2단계): 필지 자동 경로와 A-B 반자동 왕복을 자동 비행 동작 목록(sim-core DemoOp)으로 만든다.
// 줄마다 양끝 밖에서 속도를 붙이고(일정한 속도인 동안만 살포 — 데모 조종사 spray_on), 줄 간격·방향·경계 여유·속도·높이를 학생이 정한다.
// 산림(지형)이면 줄 양끝 높이를 지면 + 수관 + 계획 높이로 잡는다.

/** 데모 조종사 가속도(sim-core course.rs ACCEL)와 같다 */
const ACCEL = 0.6;

/** 속도를 붙일 거리: 일정한 속도(97%)가 되는 거리보다 1m 짧게(경계 안에서 살포 시작) */
export const runUp = (speed: number) => Math.max(1, (0.97 * speed) ** 2 / (2 * ACCEL) - 1);

export interface AutoPlan {
  /** 줄 방향: "ns" 남북(세로, 필지 긴 쪽이 y면 보통), "ew" 동서(가로) */
  dir: "ns" | "ew";
  /** 줄 간격(m) = 살포폭 × (1 − 겹침) */
  spacing: number;
  /** 경계 여유(m): 필지 가장자리에서 첫·끝 줄까지 더 들여 놓는 거리(0이면 살포폭의 절반) */
  margin: number;
  /** 시작 쪽: 줄을 옮겨 가는 방향의 처음(서쪽·남쪽에서 시작이면 "low") */
  from: "low" | "high";
  speed: number;
  /** 작물(수관) 위 높이(m) */
  height: number;
}

export interface PlanLine {
  a: [number, number];
  b: [number, number];
}

export interface PlanSummary {
  lines: PlanLine[];
  /** 살포하며 나는 거리·전체 거리(m), 예상 시간(s) */
  sprayDist: number;
  totalDist: number;
  timeS: number;
}

const bboxOf = (poly: [number, number][]) => {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

/** 필지(사각형으로 어림) 위 자동 경로의 줄들 */
export function planLines(field: [number, number][], p: AutoPlan): PlanLine[] {
  const b = bboxOf(field);
  const ns = p.dir === "ns";
  // 줄을 옮겨 가는 축(ns면 x)과 줄을 따라가는 축
  const [c0, c1] = ns ? [b.x0, b.x1] : [b.y0, b.y1];
  const [l0, l1] = ns ? [b.y0, b.y1] : [b.x0, b.x1];
  const edge = p.margin > 0 ? p.margin : p.spacing / 2;
  const width = c1 - c0 - 2 * edge;
  const n = Math.max(1, Math.round(width / p.spacing) + 1);
  const step = n > 1 ? width / (n - 1) : 0;
  const lines: PlanLine[] = [];
  for (let k = 0; k < n; k++) {
    const i = p.from === "low" ? k : n - 1 - k;
    const c = n > 1 ? c0 + edge + i * step : (c0 + c1) / 2;
    // 지그재그: 짝수 줄은 l0→l1, 홀수 줄은 l1→l0
    const [s, e] = k % 2 === 0 ? [l0, l1] : [l1, l0];
    lines.push(ns ? { a: [c, s], b: [c, e] } : { a: [s, c], b: [e, c] });
  }
  return lines;
}

/** A-B 반자동: A→B 줄을 옆으로 `spacing`씩 옮기며 `count`줄 왕복. side: 진행 방향 기준 오른쪽(1)·왼쪽(-1)으로 옮김 */
export function abLines(a: [number, number], b: [number, number], spacing: number, count: number, side: 1 | -1) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1;
  // 진행 방향(dx, dy)의 오른쪽 = (dy, -dx)
  const ox = (dy / L) * spacing * side;
  const oy = (-dx / L) * spacing * side;
  const lines: PlanLine[] = [];
  for (let k = 0; k < count; k++) {
    const sa: [number, number] = [a[0] + ox * k, a[1] + oy * k];
    const sb: [number, number] = [b[0] + ox * k, b[1] + oy * k];
    lines.push(k % 2 === 0 ? { a: sa, b: sb } : { a: sb, b: sa });
  }
  return lines;
}

/** 줄 목록의 거리·시간(줄 이동 2m/s, 가속 포함 어림) */
export function summarize(lines: PlanLine[], speed: number): PlanSummary {
  const R = runUp(speed);
  let sprayDist = 0;
  let move = 0;
  let prev: [number, number] | null = null;
  for (const ln of lines) {
    const L = Math.hypot(ln.b[0] - ln.a[0], ln.b[1] - ln.a[1]);
    sprayDist += L;
    if (prev) move += Math.hypot(ln.a[0] - prev[0], ln.a[1] - prev[1]);
    prev = ln.b;
  }
  const lineTime =
    lines.length * ((2 * speed) / ACCEL) +
    (sprayDist + 2 * R * lines.length - (lines.length * (speed * speed)) / ACCEL) / speed;
  const timeS = lineTime + move / 2 + lines.length * 4;
  return { lines, sprayDist, totalDist: sprayDist + move + 2 * R * lines.length, timeS };
}

/**
 * 자동 비행 동작 목록: 지금 자리(공중)에서 첫 줄 시작(양끝 밖 R m)으로 → 줄마다 살포 켜고 끝까지 → 끄고 다음 줄로,
 * 마지막에 `home`(이착륙장) 상공으로 돌아와 착륙. `z(x, y)` = 그 자리의 비행 고도(스키드, 지면 + 작물(수관) + 높이)
 */
export function autoOps(
  start: { x: number; y: number; alt: number; heading: number },
  lines: PlanLine[],
  speed: number,
  z: (x: number, y: number) => number,
  home: [number, number] | null,
  safeAlt: number,
): object[] {
  const R = runUp(speed);
  const ops: object[] = [
    { op: "start", xy: [start.x, start.y], z: start.alt, heading: start.heading },
    { op: "spray", on: false },
  ];
  const ext = (ln: PlanLine) => {
    const dx = ln.b[0] - ln.a[0];
    const dy = ln.b[1] - ln.a[1];
    const L = Math.hypot(dx, dy) || 1;
    const u = [dx / L, dy / L];
    const a: [number, number] = [ln.a[0] - u[0] * R, ln.a[1] - u[1] * R];
    const b: [number, number] = [ln.b[0] + u[0] * R, ln.b[1] + u[1] * R];
    return { a, b };
  };
  const r = (v: number) => Math.round(v * 100) / 100;
  // 나무·장애물 위로: 시작 높이가 안전 고도보다 낮으면 먼저 올린다
  if (start.alt < safeAlt - 0.3) ops.push({ op: "alt", z: r(safeAlt), label: "안전 고도로 상승" });
  lines.forEach((ln, k) => {
    const e = ext(ln);
    ops.push({
      op: "fly",
      to: [r(e.a[0]), r(e.a[1]), r(z(e.a[0], e.a[1]))],
      speed: k === 0 ? 4 : 2,
      face: false,
      label: k === 0 ? "첫 줄 시작점(경계 밖, 속도를 붙일 거리)으로" : `${k + 1}번째 줄로 이동`,
    });
    ops.push({ op: "spray", on: true });
    ops.push({
      op: "fly",
      to: [r(e.b[0]), r(e.b[1]), r(z(e.b[0], e.b[1]))],
      speed,
      face: false,
      label: `${k + 1} / ${lines.length}줄 자동 살포`,
    });
    ops.push({ op: "spray", on: false });
  });
  if (home) {
    ops.push({
      op: "fly",
      to: [r(home[0]), r(home[1]), r(safeAlt)],
      speed: 4,
      face: false,
      label: "이착륙장 상공으로 귀환",
    });
    ops.push({ op: "land", label: "자동 착륙" });
  }
  return ops;
}

/** 중단점이 놓인 줄: 점에서 가장 가까운 줄(선분)의 번호 */
export function lineAt(lines: PlanLine[], at: [number, number]): number {
  let best = 0;
  let bestD = Infinity;
  lines.forEach((ln, k) => {
    const dx = ln.b[0] - ln.a[0];
    const dy = ln.b[1] - ln.a[1];
    const L2 = dx * dx + dy * dy || 1;
    const t = Math.min(1, Math.max(0, ((at[0] - ln.a[0]) * dx + (at[1] - ln.a[1]) * dy) / L2));
    const d = Math.hypot(ln.a[0] + t * dx - at[0], ln.a[1] + t * dy - at[1]);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  });
  return best;
}

/** 중단점에서 이어 할 줄: 멈춘 줄은 중단점(줄 위로 옮긴 점)부터 끝까지, 그 뒤 줄은 모두 */
export function resumeLines(lines: PlanLine[], line: number, at: [number, number]): PlanLine[] {
  const ln = lines[line];
  if (!ln) return [];
  const dx = ln.b[0] - ln.a[0];
  const dy = ln.b[1] - ln.a[1];
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.min(1, Math.max(0, ((at[0] - ln.a[0]) * dx + (at[1] - ln.a[1]) * dy) / L2));
  const rest = lines.slice(line + 1);
  // 줄 끝에서 1m도 안 남았으면 그 줄은 끝난 것으로 본다
  if ((1 - t) * Math.sqrt(L2) < 1) return rest;
  const p: [number, number] = [ln.a[0] + t * dx, ln.a[1] + t * dy];
  return [{ a: p, b: ln.b }, ...rest];
}
