// 로터 둘레 공기 흐름의 단순 모델(CFD 아님): 기체 좌표에서 어느 점의 공기 속도를 준다. 로터 흐름 단면(flowsection.ts)이 쓴다.
//
// 속도 = 기체에 대한 바깥 공기의 속도(바람 − 기체 속도: 내려가면 위로 부는 바람) + 로터가 만든 속도(유도 속도)
//
// - 하강풍: 로터마다 날개 끝 와류가 쌓인 원통(와류 고리를 촘촘히 쌓은 것). 고리마다 비오–사바르 법칙으로 더한다.
//   로터면 가운데에서 v_i, 멀리 아래에서 2v_i가 된다(운동량 이론과 같음).
// - 유도 속도 v_i: 제자리 v_h = √(T / 2ρA)에, 하강 속도에 따른 실험 맞춤식(Leishman, Principles of Helicopter
//   Aerodynamics: v_i/v_h = 1 − 1.125μ − 1.372μ² − 1.718μ³ − 0.655μ⁴, μ = 상승 속도/v_h, −2 ≤ μ ≤ 0)을 쓴다.
//   그보다 빨리 내려가면(풍차 상태) 후류가 로터 위로 간다.
// - 와류 고리 상태(VRS): sim-core의 정도(0~1)만큼 로터마다의 원통이 기체를 두르는 고리 하나로 말린다(쿼드콥터 하강 실험에서
//   하강이 빨라지면 로터들의 후류가 큰 고리 하나로 합쳐진다). 고리 세기는 가운데 유도 속도가 v_i와 같게 잡는다.
// - 땅: 땅 아래에 거울상을 두어 땅을 뚫는 흐름이 없게 한다(하강풍이 땅에서 옆으로 퍼진다).
//
// 좌표: 기체 좌표(x 오른쪽, y 앞, z 위, 원점 = 로터면 가운데), m·m/s.

const RHO = 1.225;

export type Vec3 = [number, number, number];

export interface RotorFlowInput {
  /** 로터 자리(기체 좌표 m)와 추력(N) */
  rotors: { x: number; y: number; thrust: number }[];
  /** 프로펠러 반지름(m) */
  propR: number;
  /** VRS 고리 반지름(m): 기체 가운데에서 바깥 날개 끝까지 */
  ringR: number;
  /** 기체에 대한 바깥 공기의 속도(바람 − 기체 속도, 기체 좌표) */
  rel: Vec3;
  /** 와류 고리 상태 정도 0~1(sim-core) */
  vrs: number;
  /** 로터면에서 땅(수면)까지 높이(m) */
  height: number;
  /** 하강풍의 유도 속도(m/s, sim-core). 없으면(리플레이) 지금 추력으로 구한다 */
  wakeV?: number;
}

/** 하강 속도에 따른 유도 속도 비 v_i/v_h. `mu` = 공기에 대한 추력축 방향 상승 속도 ÷ v_h(내려가면 음수) */
export function inducedRatio(mu: number): number {
  if (mu >= 0) return -mu / 2 + Math.sqrt((mu / 2) ** 2 + 1);
  if (mu >= -2) return 1 - 1.125 * mu - 1.372 * mu ** 2 - 1.718 * mu ** 3 - 0.655 * mu ** 4;
  return -mu / 2 - Math.sqrt(Math.max(0, (mu / 2) ** 2 - 1));
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── 단위 와류(반지름 1, 가운데 속도 1, 위로)의 속도 표 ──
const STEP = 0.1;
const R_MAX = 6;
const Z_MAX = 8;
/** 원통을 이루는 고리를 여기까지(반지름 배) 아래로 쌓는다 */
const TUBE = 20;
const NR = Math.round(R_MAX / STEP) + 1;
const NZ = Math.round((2 * Z_MAX) / STEP) + 1;
/** 와류 심 굵기(반지름 배): 심에서 속도가 무한대가 되지 않게 */
const CORE_TUBE = 0.15;
const CORE_RING = 0.22;

/** 반지름 1 고리가 (r, z)에 만드는 속도(바깥쪽, 위쪽). 비오–사바르 적분, 가운데가 1이 되게 맞춤 */
export function unitRing(r: number, z: number, core: number): [number, number] {
  const n = 48;
  let ur = 0;
  let uz = 0;
  for (let k = 0; k < n; k++) {
    const c = Math.cos(((k + 0.5) * 2 * Math.PI) / n);
    const d2 = r * r + 1 - 2 * r * c + z * z + core * core;
    const w = 1 / (d2 * Math.sqrt(d2));
    ur += z * c * w;
    uz += (1 - r * c) * w;
  }
  const norm = (1 + core * core) ** 1.5 / n;
  return [ur * norm, uz * norm];
}

interface Table {
  ur: Float64Array;
  uz: Float64Array;
}

let tables: { ring: Table; tube: Table } | null = null;

function buildTables() {
  const make = (): Table => ({ ur: new Float64Array(NR * NZ), uz: new Float64Array(NR * NZ) });
  const ring = make();
  const tube = make();
  // 고리: z가 양수일 때만 구하고 대칭으로(바깥쪽 속도는 홀, 위쪽 속도는 짝)
  const mid = (NZ - 1) / 2;
  const nTube = Math.round(TUBE / STEP);
  const m = mid + nTube + 1;
  const fr = new Float64Array(m);
  const fz = new Float64Array(m);
  for (let i = 0; i < NR; i++) {
    for (let j = 0; j <= mid; j++) {
      const [a, b] = unitRing(i * STEP, j * STEP, CORE_RING);
      ring.ur[i * NZ + mid + j] = a;
      ring.ur[i * NZ + mid - j] = -a;
      ring.uz[i * NZ + mid + j] = b;
      ring.uz[i * NZ + mid - j] = b;
    }
    for (let j = 0; j < m; j++) [fr[j], fz[j]] = unitRing(i * STEP, j * STEP, CORE_TUBE);
    // 원통: 고리를 z = 0에서 아래로 쌓는다(맨 위 고리는 반만)
    for (let j = 0; j < NZ; j++) {
      let a = 0;
      let b = 0;
      for (let k = 0; k <= nTube; k++) {
        const d = j - mid + k; // 고리에서 본 높이(칸)
        const w = k === 0 ? 0.5 : 1;
        a += w * (d < 0 ? -fr[-d] : fr[d]);
        b += w * fz[Math.abs(d)];
      }
      tube.ur[i * NZ + j] = a;
      tube.uz[i * NZ + j] = b;
    }
  }
  const at0 = tube.uz[mid];
  for (let i = 0; i < NR * NZ; i++) {
    tube.ur[i] /= at0;
    tube.uz[i] /= at0;
  }
  return { ring, tube };
}

/** 표에서 (r, z)의 속도를 읽어(사이 값은 이어서) `out`에 `k`배로 더한다. `flip`이면 위아래를 뒤집은 와류 */
function add(t: Table, r: number, z: number, k: number, flip: boolean, out: [number, number]) {
  if (r >= R_MAX || z >= Z_MAX) return;
  if (flip) z = -z;
  const fi = r / STEP;
  const fj = Math.min(NZ - 1.001, Math.max(0, (z + Z_MAX) / STEP));
  const i = Math.min(NR - 2, Math.floor(fi));
  const j = Math.floor(fj);
  const a = fi - i;
  const b = fj - j;
  const p = i * NZ + j;
  const mix = (v: Float64Array) =>
    (1 - a) * ((1 - b) * v[p] + b * v[p + 1]) + a * ((1 - b) * v[p + NZ] + b * v[p + NZ + 1]);
  out[0] += (flip ? -k : k) * mix(t.ur);
  out[1] += k * mix(t.uz);
}

export class RotorFlow {
  private rotors: { x: number; y: number; vi: number; up: number }[] = [];
  private propR = 0.1;
  private ringR = 0.2;
  private rel: Vec3 = [0, 0, 0];
  private vrs = 0;
  private height = 100;
  private ringV = 0;
  /** 후류가 옆으로 눕는 정도(아래로 1m마다 옆으로 몇 m) */
  private skew: [number, number] = [0, 0];
  /** 하강풍의 유도 속도(로터 평균). 시뮬레이터의 값(wakeV)이 있으면 그것 */
  vh = 0;

  set(q: RotorFlowInput) {
    this.propR = q.propR;
    this.ringR = q.ringR;
    this.rel = q.rel;
    this.vrs = Math.min(1, Math.max(0, q.vrs));
    this.height = Math.max(0.05, q.height);
    const area = Math.PI * q.propR * q.propR;
    const side = Math.hypot(q.rel[0], q.rel[1]);
    let sumT = 0;
    let sumV = 0;
    let sumTT = 0;
    for (const r of q.rotors) {
      sumT += Math.max(0, r.thrust);
      sumTT += Math.max(0, r.thrust) ** 2;
    }
    // 힘을 내는 로터의 평균 추력(추력으로 가중)의 유도 속도: sim-core와 같은 방식
    const now = sumT > 0 ? Math.sqrt(sumTT / sumT / (2 * RHO * area)) : 0;
    // 하강풍은 추력을 늦게 따라가므로 로터마다 같은 비율로 맞춘다(VRS 판정과 같은 기준)
    const lag = q.wakeV && now > 1e-3 ? q.wakeV / now : 1;
    this.rotors = q.rotors.map((r) => {
      const vh = lag * Math.sqrt(Math.max(0, r.thrust) / (2 * RHO * area));
      if (vh < 1e-3) return { x: r.x, y: r.y, vi: 0, up: 0 };
      const mu = -q.rel[2] / vh;
      // 옆으로 빠르게 날면 유도 속도가 준다(Glauert: 빠를 때 v_h²/V)
      const vi = (vh * inducedRatio(mu)) / Math.sqrt(1 + (side / vh) ** 2);
      sumV += vi * r.thrust;
      // 풍차 상태(μ < −2)면 후류가 위로 간다
      return { x: r.x, y: r.y, vi, up: smooth(1.8, 2.2, -mu) };
    });
    this.vh = lag * now;
    this.ringV = sumT > 0 ? sumV / sumT : 0;
    const down = Math.max(0.35 * Math.max(this.vh, 0.1), this.ringV - q.rel[2]);
    this.skew = [q.rel[0] / down, q.rel[1] / down];
  }

  /** 로터가 만든 속도(유도 속도)만 */
  induced(x: number, y: number, z: number): Vec3 {
    tables ??= buildTables();
    let ax = 0;
    let ay = 0;
    let az = 0;
    const put = (t: Table, cx: number, cy: number, scale: number, k: number, flip: boolean) => {
      if (Math.abs(k) < 1e-4) return;
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const r = d / scale;
      const zz = z / scale;
      const h = this.height / scale;
      const o: [number, number] = [0, 0];
      if (t === tables!.ring) {
        add(t, r, zz, 1, false, o);
        add(t, r, zz + 2 * h, -1, false, o);
      } else if (flip) add(t, r, zz, 1, true, o);
      else {
        // 땅에서 끊긴 원통과 땅 아래 거울상
        add(t, r, zz, 1, false, o);
        add(t, r, zz + h, -2, false, o);
        add(t, r, zz + 2 * h, 1, false, o);
      }
      // 표는 위로 도는 와류라, 하강풍은 반대로
      if (d > 1e-6) {
        ax -= (k * o[0] * dx) / d;
        ay -= (k * o[0] * dy) / d;
      }
      az -= k * o[1];
    };
    const sx = z < 0 ? -z * this.skew[0] : 0;
    const sy = z < 0 ? -z * this.skew[1] : 0;
    for (const r of this.rotors) {
      put(tables.tube, r.x + sx, r.y + sy, this.propR, r.vi * (1 - this.vrs) * (1 - r.up), false);
      put(tables.tube, r.x, r.y, this.propR, r.vi * (1 - this.vrs) * r.up, true);
    }
    put(tables.ring, 0, 0, this.ringR, this.ringV * this.vrs, false);
    return [ax, ay, az];
  }

  /** 기체에서 본 공기 속도(바깥 공기 + 유도 속도) */
  at(x: number, y: number, z: number): Vec3 {
    const [a, b, c] = this.induced(x, y, z);
    return [this.rel[0] + a, this.rel[1] + b, this.rel[2] + c];
  }
}

// ── 세로 단면: 로터축과 방위 `az`(기체 기준, 0 = 앞, 시계 방향)를 지나는 평면. a = 옆(바깥), b = 위 ──

/**
 * 로터 방위 `az`들 가운데, 기체 좌표로 (cx, cz)(오른쪽, 앞) 쪽에 있는 카메라에서 가장 정면으로 보이고 +쪽이 화면
 * 오른쪽인 것. 짝이 없는 로터 배치도 있어 반대 방향도 후보다. `now`와 비슷하면 그대로 둔다
 */
export function faceOn(az: number[], now: number, cx: number, cz: number): number {
  const all = az.flatMap((a) => [a, a > 0 ? a - Math.PI : a + Math.PI]);
  const right = (a: number) => Math.cos(a) * cx - Math.sin(a) * cz;
  let best = all.includes(now) ? now : all[0];
  for (const a of all) if (right(a) > right(best) + 0.12) best = a;
  return best;
}

/** 단면에 투영한 속도(옆, 위)와 전체 속도 크기 */
export function sectionAt(f: RotorFlow, az: number, a: number, b: number): [number, number, number] {
  const s = Math.sin(az);
  const c = Math.cos(az);
  const v = f.at(a * s, a * c, b);
  return [v[0] * s + v[1] * c, v[2], Math.hypot(v[0], v[1], v[2])];
}

/** 단면 범위(고리 반지름 R 배)와 화살표 간격 */
export const SECTION = { half: 2.2, top: 1.6, bottom: 2.4, step: 0.275 } as const;

/** 유선을 시작하는 자리(R 배, 로터면 높이) */
export const SEEDS = [-1.7, -1.3, -0.8, -0.5, -0.2, 0.2, 0.5, 0.8, 1.3, 1.7];
/** 유선 하나의 점 수(앞뒤로 절반씩) */
export const LINE_PTS = 91;

/** (a0, b0)를 지나는 유선: 같은 길이 간격으로 앞뒤를 따라간다. 단면 밖·땅·멈춘 공기에서는 마지막 점에 머문다 */
export function streamline(f: RotorFlow, az: number, R: number, a0: number, b0: number, floor: number): Float64Array {
  const out = new Float64Array(LINE_PTS * 2);
  const mid = (LINE_PTS - 1) / 2;
  const h = 0.09 * R;
  out[mid * 2] = a0;
  out[mid * 2 + 1] = b0;
  for (const dir of [1, -1]) {
    let a = a0;
    let b = b0;
    let stop = false;
    for (let k = 1; k <= mid; k++) {
      if (!stop) {
        const [u, w] = sectionAt(f, az, a, b);
        const s = Math.hypot(u, w);
        const [u2, w2] = s > 0.05 ? sectionAt(f, az, a + (dir * h * u) / s / 2, b + (dir * h * w) / s / 2) : [0, 0];
        // 흐름이 멈춘 점을 넘어 방향이 뒤집히면 그친다(그 점에서 지그재그로 떨지 않게)
        const s2 = u * u2 + w * w2 > 0 ? Math.hypot(u2, w2) : 0;
        const a1 = a + (s2 > 0.05 ? (dir * h * u2) / s2 : 0);
        const b1 = b + (s2 > 0.05 ? (dir * h * w2) / s2 : 0);
        stop =
          s2 <= 0.05 ||
          Math.abs(a1) > SECTION.half * R ||
          b1 > SECTION.top * R ||
          b1 < -SECTION.bottom * R ||
          b1 < floor;
        if (!stop) {
          a = a1;
          b = b1;
        }
      }
      const i = (mid + dir * k) * 2;
      out[i] = a;
      out[i + 1] = b;
    }
  }
  return out;
}

/** 단면 창과 3D 단면이 함께 쓰는 지금 상태 */
export interface FlowView {
  flow: RotorFlow;
  /** 단면 방위(rad): 마주 보는 두 로터를 지난다 */
  az: number;
  /** 고리 반지름 = 기체 가운데에서 바깥 날개 끝까지(m) */
  R: number;
  propR: number;
  /** 로터 자리·추력(N), 제자리 비행에 필요한 로터 하나의 추력(N) */
  rotors: { x: number; y: number; thrust: number }[];
  hoverThrust: number;
  vrs: number;
  /** 로터면에서 땅까지(m) */
  height: number;
  /** 추력축을 따라 내려가는 속도(공기 기준, m/s) */
  descent: number;
}
