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

/** 선분 a–b 중 볼록 다각형 안에 드는 구간 [t0, t1](0~1, 없으면 null). Cyrus–Beck */
function insideSpan(a: [number, number], b: [number, number], poly: [number, number][]): [number, number] | null {
  const d: [number, number] = [b[0] - a[0], b[1] - a[1]];
  // 다각형 방향(반시계면 +)
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    area += x0 * y1 - x1 * y0;
  }
  const sgn = area >= 0 ? 1 : -1;
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    // 안쪽 법선
    const nx = -(q[1] - p[1]) * sgn;
    const ny = (q[0] - p[0]) * sgn;
    const num = nx * (a[0] - p[0]) + ny * (a[1] - p[1]);
    const den = nx * d[0] + ny * d[1];
    if (Math.abs(den) < 1e-12) {
      if (num < 0) return null;
      continue;
    }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/** 살포 제외 구역(전선 아래 등)을 비우고 줄을 나눈다. 짧은 조각(minLen m 미만)은 버린다 */
export function clipLines(lines: PlanLine[], exclude: [number, number][][], minLen = 3): PlanLine[] {
  if (!exclude.length) return lines;
  const out: PlanLine[] = [];
  for (const ln of lines) {
    let keep: [number, number][] = [[0, 1]];
    for (const poly of exclude) {
      const cut = insideSpan(ln.a, ln.b, poly);
      if (!cut) continue;
      keep = keep.flatMap(([s, e]): [number, number][] => {
        const r: [number, number][] = [];
        if (cut[0] > s) r.push([s, Math.min(e, cut[0])]);
        if (cut[1] < e) r.push([Math.max(s, cut[1]), e]);
        return r.filter(([x, y]) => y > x);
      });
    }
    const L = Math.hypot(ln.b[0] - ln.a[0], ln.b[1] - ln.a[1]);
    const at = (t: number): [number, number] => [ln.a[0] + (ln.b[0] - ln.a[0]) * t, ln.a[1] + (ln.b[1] - ln.a[1]) * t];
    for (const [s, e] of keep) if ((e - s) * L >= minLen) out.push({ a: at(s), b: at(e) });
  }
  return out;
}

/**
 * 여러 필지(다랑이 논 등)를 차례로: 필지마다 planLines로 줄을 만들고 제외 구역을 비운 뒤 이어 붙인다.
 * 줄마다 앞 줄이 끝난 곳에 가까운 끝에서 시작하도록 방향을 맞춘다(지그재그가 필지를 넘어 이어짐).
 * 필지 순서: from이 low면 아래(남쪽·서쪽)부터.
 */
export function planFields(fields: [number, number][][], p: AutoPlan, exclude: [number, number][][] = []): PlanLine[] {
  const key = (f: [number, number][]) => {
    const b = bboxOf(f);
    return p.dir === "ns" ? b.x0 : b.y0;
  };
  const order = [...fields].sort((f, g) => (p.from === "low" ? key(f) - key(g) : key(g) - key(f)));
  const all = clipLines(
    order.flatMap((f) => planLines(f, p)),
    exclude,
  );
  for (let k = 1; k < all.length; k++) {
    const e = all[k - 1].b;
    const ln = all[k];
    if (Math.hypot(ln.b[0] - e[0], ln.b[1] - e[1]) < Math.hypot(ln.a[0] - e[0], ln.a[1] - e[1]))
      all[k] = { a: ln.b, b: ln.a };
  }
  return all;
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
  exclude: [number, number][][] = [],
): object[] {
  const R = runUp(speed);
  const ops: object[] = [
    { op: "start", xy: [start.x, start.y], z: start.alt, heading: start.heading },
    { op: "spray", on: false },
  ];
  // 줄 끝에서 경계 밖으로 내밀 거리: 속도를 붙이고 줄이는 거리(R). 살포 제외 구역(전선 아래 등)에는 들어가지 않게
  // 구역 1m 앞까지만 — 그만큼 줄 안에서 빨라지고 느려지며, 그동안은 속도 연동으로 적게 뿌린다
  const reach = (from: [number, number], u: number[]) => {
    const to: [number, number] = [from[0] + u[0] * R, from[1] + u[1] * R];
    let d = R;
    for (const poly of exclude) {
      const sp = insideSpan(from, to, poly);
      if (sp && sp[1] > sp[0]) d = Math.min(d, Math.max(0, sp[0] * R - 1));
    }
    return d;
  };
  const ext = (ln: PlanLine) => {
    const dx = ln.b[0] - ln.a[0];
    const dy = ln.b[1] - ln.a[1];
    const L = Math.hypot(dx, dy) || 1;
    const u = [dx / L, dy / L];
    const ra = reach(ln.a, [-u[0], -u[1]]);
    const rb = reach(ln.b, u);
    const a: [number, number] = [ln.a[0] - u[0] * ra, ln.a[1] - u[1] * ra];
    const b: [number, number] = [ln.b[0] + u[0] * rb, ln.b[1] + u[1] * rb];
    return { a, b, span: [ra, ra + L] };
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
      // 속도 연동 살포면 줄(경계 안) 구간에서는 빨라지거나 느려지는 동안에도 뿌린다(제외 구역 앞 줄 끝까지)
      spray_span: [r(e.span[0]), r(e.span[1])],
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
