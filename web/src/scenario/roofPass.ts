// 정찰 데모: 낮은 옥상 옆을 지나며 옥상 끝 보기(멈추지 않음).
// 이동 훑기 화면(높이 30m, 짐벌 55°·줌 2×)은 앞 20m 길을 보므로 화면 위 끝이 아래로 39°쯤이다. 순찰 높이보다 9~18m 낮은 옥상 끝이
// 순찰 선 옆 16m 넘게 떨어져 있으면 그보다 얕은 각(아래로 13~35°)에 있어 화면 위로 벗어난다. 그래서 낮은 옥상 옆을 지나는 동안만
// 짐벌을 들고(필요하면 기수를 옥상 쪽으로 돌려) 옥상 끝 띠를 화면에 담은 뒤 다시 길을 본다.
// 쓰는 것은 공개 지도(건물 윤곽·높이, 순찰 선)뿐이다: 옥상 가장자리 전체를 3m 간격 점으로 보고, 어느 변·어느 자리에 사람이 있을지는 모른다.
// 브라우저와 Node 단위 시험에서 함께 불러오도록 다른 모듈을 값으로 불러오지 않는다(가림 판정은 부르는 쪽이 준다).

type XY = [number, number];
type XYZ = [number, number, number];

/** 줌 1배 화각(도): 가로·세로(search.rs HFOV_DEG·VFOV_DEG) */
const HFOV = 80;
const VFOV = 60;
/** 순찰 높이보다 이만큼(m) 넘게 낮고 3층(9m) 이상인 옥상만 */
export const ROOF_BELOW = 8;
export const ROOF_MIN_H = 9;
/** 옥상 끝 점: 변을 따라 3m 간격, 안쪽 1m, 앉은 사람 높이(옥상 + 0.9m) */
const EDGE_STEP = 3;
const EDGE_INSET = 1;
const SEAT_H = 0.9;
/** 이동 훑기 화면이 지나가며 이미 담는 옆 거리(m): 이보다 가까운 옥상 끝은 따로 보지 않는다 */
const SWEPT = 9;
/** 순찰 선 위 따져 볼 자리 간격(m) */
const STATION = 2;
/** 고를 짐벌 각(도)·옆보기 각(도, 진행 방향에서) */
const PITCHES = [10, 15, 20, 25, 30, 35, 40, 45];
const LOOKS = [30, 45, 60, 75, 90];
/** 옥상 끝 점을 이만큼(비율) 담는 가장 짧은 구간만 짐벌을 든다 */
const COVER = 0.9;
/** auto: 기수를 돌리면 짐벌만 들 때보다 이 배 넘게 담을 때만 기수도 돌린다 */
const AUTO_RATIO = 2;
/** 담을 점이 이보다 적으면 하지 않는다 */
const MIN_PTS = 3;
/** 옆보기로 기수를 돌리고 되돌리는 시간(s, course.rs LOOK_RAMP_S)만큼 구간 앞뒤를 늘린다(그 몫의 80%) */
export const LOOK_RAMP_S = 2.5;

const rad = (d: number) => (d * Math.PI) / 180;

/** search.rs camera_sees3와 같은 판정: 기수·짐벌·줌으로 점 t가 화면 안·식별 거리 안인지 */
export function cameraSees(pos: XYZ, headingDeg: number, pitchDeg: number, zoom: number, t: XYZ, range: number) {
  const d = [t[0] - pos[0], t[1] - pos[1], t[2] - pos[2]];
  if (Math.hypot(d[0], d[1], d[2]) > range) return false;
  const p = rad(pitchDeg);
  const h = rad(headingDeg);
  const f = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), -Math.sin(p)];
  const r = [Math.cos(h), -Math.sin(h), 0];
  // u = r × f
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = dot(d, f);
  if (z <= 0) return false;
  const zm = Math.max(1, zoom);
  const th = Math.tan(rad(HFOV / 2)) / zm;
  const tv = Math.tan(rad(VFOV / 2)) / zm;
  return Math.abs(dot(d, r) / z) <= th && Math.abs(dot(d, u) / z) <= tv;
}

function segDist(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
}
function lineDist(line: XY[], p: XY) {
  let d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, segDist(p, line[i], line[i + 1]));
  return d;
}

/** 옥상 가장자리 전체(모든 변)를 3m 간격으로, 안쪽 1m 점 */
export function roofEdgePoints(pts: XY[]): XY[] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ccw = area > 0;
  const out: XY[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const d: XY = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    // 안쪽 법선: 반시계 윤곽이면 진행 방향 왼쪽
    const inn: XY = ccw ? [-d[1], d[0]] : [d[1], -d[0]];
    const n = Math.max(1, Math.round(l / EDGE_STEP));
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) * l) / n;
      out.push([a[0] + d[0] * t + inn[0] * EDGE_INSET, a[1] + d[1] * t + inn[1] * EDGE_INSET]);
    }
  }
  return out;
}

export interface RoofPassInput {
  /** 이번 이동의 순찰 선(첫 점 = 지금 자리) */
  poly: XY[];
  /** 이동 높이(m) */
  alt: number;
  /** 지도의 건물 윤곽·높이 */
  roofs: { pts: XY[]; h: number }[];
  /** 줌별 식별 거리(m) */
  range: (zoom: number) => number;
  /** 카메라에서 점까지 건물이 가리는지(대상이 앉은 건물은 뺀다) */
  blocked: (a: XYZ, b: XYZ) => boolean;
  /**
   * tilt: 짐벌만 든다(기수는 위빙 그대로) · look: 짐벌을 들고 기수도 옥상 쪽으로 돌린다 ·
   * auto: 짐벌만 들어서는 위빙이 닿지 않는 먼 옥상 끝(기수를 돌려야 두 배 넘게 담김)만 기수도 돌린다
   */
  mode: "tilt" | "look" | "auto";
  /** 이 이동의 위빙 [진폭(도), 주기(s)](없으면 기수는 진행 방향): 짐벌만 들 때 그 자리의 기수를 셈한다 */
  weave?: [number, number];
  /** 순항 속도(m/s) */
  speed: number;
  /** 기수를 돌려 옆을 보는 구간 한 번의 길이 상한(m, 앞뒤 늘림 빼고: 그동안 길을 못 본다), 담을 비율(기본 0.9) */
  maxLen?: number;
  cover?: number;
}

/** 순찰 선 위 짐벌을 드는 구간 하나: 거리 [from, to](m), 짐벌·줌, 옆보기 각(오른쪽 +), 담는 옥상 끝 점 수, 옥상 높이 */
export interface RoofPassWindow {
  from: number;
  to: number;
  pitch: number;
  zoom: number;
  look?: number;
  pts: number;
  total: number;
  h: number;
}

interface Station {
  s: number;
  pos: XYZ;
  /** 진행 방향(도), 그 자리를 지날 때의 위빙 몫(도) */
  hd: number;
  off: number;
}

/** 이동 시작·끝 가감속(m/s², course.rs ACCEL), 위빙을 켜고 끄는 시간(s, course.rs WEAVE_FADE_S) */
const ACCEL = 0.6;
const WEAVE_FADE_S = 3;
/** 사다리꼴 속도(course.rs trapezoid)로 길이 len을 갈 때 거리 d에 닿는 시각과 전체 시간 */
export function tauAt(d: number, len: number, v: number): { tau: number; full: number } {
  const ta = v / ACCEL;
  const da = 0.5 * ACCEL * ta * ta;
  if (2 * da >= len) {
    const full = 2 * Math.sqrt(len / ACCEL);
    return { tau: d <= len / 2 ? Math.sqrt((2 * d) / ACCEL) : full - Math.sqrt((2 * (len - d)) / ACCEL), full };
  }
  const full = 2 * ta + (len - 2 * da) / v;
  const tau =
    d <= da
      ? Math.sqrt((2 * d) / ACCEL)
      : d <= len - da
        ? ta + (d - da) / v
        : full - Math.sqrt((2 * Math.max(0, len - d)) / ACCEL);
  return { tau, full };
}
/** course.rs weave_offset와 같은 위빙 몫(도) */
export function weaveOffset(weave: [number, number], tau: number, full: number) {
  const [amp, period] = weave;
  if (period <= 0 || amp === 0) return 0;
  const sn = Math.max(-1, Math.min(1, 1.6 * Math.sin((2 * Math.PI * tau) / period)));
  const fade = Math.max(0, Math.min(1, tau / WEAVE_FADE_S, (full - tau) / WEAVE_FADE_S));
  return amp * sn * fade;
}
interface Group {
  pts: XYZ[];
  h: number;
}

/**
 * 순찰 선을 따라 낮은 옥상 옆을 지나는 동안 짐벌을 들 구간들(겹치지 않게, 앞에서부터).
 * 옥상마다 가장 많은 가장자리 점을 담는 짐벌 각(과 옆보기 각)을 고르고, 그 점의 90%를 담는 가장 짧은 구간만 든다.
 */
export function planRoofPass(inp: RoofPassInput): RoofPassWindow[] {
  const { poly, alt } = inp;
  if (poly.length < 2) return [];
  const zoom = [1, 2, 4].find((z) => inp.range(z) >= 40) ?? 4;
  const R = inp.range(zoom);
  // 순찰 선 위 자리(2m 간격)
  const st: Station[] = [];
  let acc = 0;
  let next = 0;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const hd = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
    for (; next < acc + l; next += STATION) {
      const t = next - acc;
      st.push({ s: next, pos: [a[0] + ((b[0] - a[0]) * t) / l, a[1] + ((b[1] - a[1]) * t) / l, alt], hd, off: 0 });
    }
    acc += l;
  }
  const total = acc;
  if (!st.length) return [];
  if (inp.weave)
    for (const x of st) {
      const { tau, full } = tauAt(x.s, total, inp.speed);
      x.off = weaveOffset(inp.weave, tau, full);
    }
  // 옥상마다: 지나가며 이미 보는 가까운 끝과 식별 거리 밖은 뺀 가장자리 점
  const groups: Group[] = [];
  for (const f of inp.roofs) {
    if (f.h < ROOF_MIN_H || f.h > alt - ROOF_BELOW) continue;
    const dz = alt - (f.h + SEAT_H);
    const reach = Math.sqrt(Math.max(0, R * R - dz * dz));
    const pts = roofEdgePoints(f.pts)
      .filter((p) => {
        const d = lineDist(poly, p);
        return d >= SWEPT && d <= reach;
      })
      .map((p): XYZ => [p[0], p[1], f.h + SEAT_H]);
    if (pts.length >= MIN_PTS) groups.push({ pts, h: f.h });
  }
  // 옥상마다 따로 고른 뒤, 구간이 겹치는 것끼리 묶어 다시 고른다
  const one = groups.map((g) => best(inp, st, [g], zoom, R)).filter((w): w is RoofPassWindow => !!w);
  const idx = one.map((w, k) => ({ w, k })).sort((a, b) => a.w.from - b.w.from);
  const out: RoofPassWindow[] = [];
  let cl: number[] = [];
  let end = -Infinity;
  const flush = () => {
    if (!cl.length) return;
    const w =
      cl.length === 1
        ? one[cl[0]]
        : best(
            inp,
            st,
            cl.map((k) => groups[k]),
            zoom,
            R,
          );
    if (w) out.push(w);
    cl = [];
  };
  for (const { w, k } of idx) {
    if (w.from > end) flush();
    cl.push(k);
    end = Math.max(end, w.to);
  }
  flush();
  // 다시 고른 구간이 앞 구간과 겹치면 뒤 구간 시작을 민다(짧아지면 뺀다)
  const res: RoofPassWindow[] = [];
  for (const w of out.sort((a, b) => a.from - b.from)) {
    const prev = res[res.length - 1];
    const from = Math.max(w.from, prev ? prev.to : 2);
    const to = Math.min(w.to, total - 2);
    if (to - from >= 8) res.push({ ...w, from, to });
  }
  return res;
}

/** 옥상 묶음을 가장 많이 담는 짐벌 각·옆보기 각과 그 구간 */
function best(inp: RoofPassInput, st: Station[], gs: Group[], zoom: number, R: number): RoofPassWindow | null {
  if (inp.mode !== "auto") return bestOf(inp, st, gs, zoom, R, inp.mode);
  const t = bestOf(inp, st, gs, zoom, R, "tilt");
  const l = bestOf(inp, st, gs, zoom, R, "look");
  if (l && (!t || (l.pts >= AUTO_RATIO * t.pts && l.pts - t.pts >= MIN_PTS))) return l;
  return t;
}

function bestOf(
  inp: RoofPassInput,
  st: Station[],
  gs: Group[],
  zoom: number,
  R: number,
  mode: "tilt" | "look",
): RoofPassWindow | null {
  const maxLen = mode === "look" ? (inp.maxLen ?? Infinity) : Infinity;
  const cover = inp.cover ?? COVER;
  const pts = gs.flatMap((g) => g.pts);
  const h = Math.min(...gs.map((g) => g.h));
  // 볼 수 있는 자리만(식별 거리 안에 점이 하나라도)
  const near = st
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => pts.some((p) => Math.hypot(p[0] - s.pos[0], p[1] - s.pos[1]) <= R));
  if (!near.length) return null;
  const blk = new Map<number, boolean>();
  const isBlocked = (si: number, pi: number) => {
    const key = si * pts.length + pi;
    let b = blk.get(key);
    if (b === undefined) {
      b = inp.blocked(st[si].pos, pts[pi]);
      blk.set(key, b);
    }
    return b;
  };
  // 옆보기 각(look)이 없으면 그 자리를 지날 때의 위빙 기수 그대로
  const combos: { look?: number; pitch: number }[] = [];
  for (const pitch of PITCHES) {
    if (mode === "look") for (const l of LOOKS) for (const sg of [-1, 1]) combos.push({ look: sg * l, pitch });
    else combos.push({ pitch });
  }
  // 식별 거리 안인 (자리, 점) 짝만 미리
  const pairs: { i: number; pi: number }[] = [];
  for (const { s, i } of near)
    pts.forEach((p, pi) => {
      if (Math.hypot(p[0] - s.pos[0], p[1] - s.pos[1], p[2] - s.pos[2]) <= R) pairs.push({ i, pi });
    });
  let top: RoofPassWindow | null = null;
  for (const c of combos) {
    // 점마다 보이는 자리들
    const vis: number[][] = pts.map(() => []);
    for (const { i, pi } of pairs) {
      const s = st[i];
      if (cameraSees(s.pos, s.hd + (c.look ?? s.off), c.pitch, zoom, pts[pi], R) && !isBlocked(i, pi)) vis[pi].push(i);
    }
    const ev: { i: number; pi: number }[] = [];
    vis.forEach((v, pi) => v.forEach((i) => ev.push({ i, pi })));
    ev.sort((x, y) => x.i - y.i);
    // 구간 길이를 maxLen 안으로 할 때 담는 가장 많은 점 수(긴 건물은 일부만: 그동안 길을 못 보므로)
    const cov = mostWithin(ev, st, maxLen);
    if (cov < MIN_PTS) continue;
    const need = Math.ceil(cov * cover);
    // 가장 짧은 구간 [a, b](자리 번호): 두 포인터
    const cnt = new Map<number, number>();
    let have = 0;
    let lo = 0;
    let bestLen = Infinity;
    let ba = 0;
    let bb = 0;
    for (let hi = 0; hi < ev.length; hi++) {
      const n = (cnt.get(ev[hi].pi) ?? 0) + 1;
      cnt.set(ev[hi].pi, n);
      if (n === 1) have++;
      while (have >= need) {
        const len = st[ev[hi].i].s - st[ev[lo].i].s;
        if (len < bestLen) {
          bestLen = len;
          ba = ev[lo].i;
          bb = ev[hi].i;
        }
        const m = cnt.get(ev[lo].pi)! - 1;
        cnt.set(ev[lo].pi, m);
        if (m === 0) have--;
        lo++;
      }
    }
    if (!Number.isFinite(bestLen)) continue;
    if (!top || cov > top.pts || (cov === top.pts && bestLen < top.to - top.from)) {
      // 옆보기는 기수를 돌리고 되돌리는 동안 덜 보이니 앞뒤로 늘린다
      const pad = c.look !== undefined ? LOOK_RAMP_S * inp.speed * 0.8 : STATION;
      top = {
        from: st[ba].s - pad,
        to: st[bb].s + pad,
        pitch: c.pitch,
        zoom,
        ...(c.look !== undefined ? { look: c.look } : {}),
        pts: cov,
        total: pts.length,
        h,
      };
    }
  }
  return top;
}

/** 길이 maxLen(m) 안의 구간이 담는 서로 다른 점의 가장 많은 수(ev는 자리 번호 순) */
function mostWithin(ev: { i: number; pi: number }[], st: Station[], maxLen: number) {
  const cnt = new Map<number, number>();
  let have = 0;
  let most = 0;
  let lo = 0;
  for (let hi = 0; hi < ev.length; hi++) {
    const n = (cnt.get(ev[hi].pi) ?? 0) + 1;
    cnt.set(ev[hi].pi, n);
    if (n === 1) have++;
    while (st[ev[hi].i].s - st[ev[lo].i].s > maxLen) {
      const m = cnt.get(ev[lo].pi)! - 1;
      cnt.set(ev[lo].pi, m);
      if (m === 0) have--;
      lo++;
    }
    most = Math.max(most, have);
  }
  return most;
}
