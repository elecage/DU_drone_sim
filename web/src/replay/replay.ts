// 리플레이: 저장된 비행 기록(50Hz 표본)을 시간에 맞춰 보간해 시뮬레이터와 같은 STATE 배열을 만든다.
// 화면(SimScene)은 실시간 비행과 똑같이 그리므로, 리플레이 중에는 물리 계산을 멈추고 이 배열만 넘긴다.
import { MAX_MOTORS, STATE, STATE_LEN, type AirframeInfo, type WindSetting } from "../sim/protocol";

/** 기록 칸 번호(crates/sim-core/src/record.rs FIELDS) */
const F = { t: 0, x: 1, y: 2, z: 3, qx: 4, qy: 5, qz: 6, qw: 7, skid: 8, heading: 9, thr: 10, yaw: 11, pitch: 12, roll: 13, gps: 14 };

export interface ReplaySticks {
  throttle: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export class Replay {
  readonly n: number;
  readonly t0: number;
  readonly t1: number;
  private state = new Float64Array(STATE_LEN);

  constructor(
    readonly data: Float32Array,
    readonly stride: number,
    private airframe: AirframeInfo | null,
    private wind: WindSetting | null,
  ) {
    this.n = Math.floor(data.length / stride);
    this.t0 = this.n ? data[0] : 0;
    this.t1 = this.n ? data[(this.n - 1) * stride] : 0;
    // 기록에는 파손 정보가 없다: 프로펠러는 모두 정상으로 그린다
    this.state.fill(1, STATE.propHealth0, STATE.propHealth0 + MAX_MOTORS);
  }

  get duration() {
    return this.t1 - this.t0;
  }

  /** 시각 t 바로 앞 표본 번호 */
  index(t: number): number {
    const { data, stride } = this;
    let lo = 0;
    let hi = this.n - 1;
    if (t <= data[0]) return 0;
    if (t >= data[hi * stride]) return hi;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (data[mid * stride] <= t) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  private v(i: number, f: number) {
    return this.data[i * this.stride + f];
  }

  sticks(t: number): ReplaySticks {
    const i = this.index(t);
    return { throttle: this.v(i, F.thr), yaw: this.v(i, F.yaw), pitch: this.v(i, F.pitch), roll: this.v(i, F.roll) };
  }

  /** 시각 t의 STATE 배열(out을 주지 않으면 내부 배열을 다시 쓴다) */
  stateAt(t: number, out?: Float64Array): Float64Array {
    const s = out ?? this.state;
    const i = this.index(t);
    const j = Math.min(i + 1, this.n - 1);
    const ta = this.v(i, F.t);
    const tb = this.v(j, F.t);
    const u = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
    const lerp = (f: number) => this.v(i, f) + (this.v(j, f) - this.v(i, f)) * u;
    s[STATE.t] = t;
    s[STATE.x] = lerp(F.x);
    s[STATE.y] = lerp(F.y);
    s[STATE.z] = lerp(F.z);
    // 자세: 구면 보간
    slerp(
      this.v(i, F.qx), this.v(i, F.qy), this.v(i, F.qz), this.v(i, F.qw),
      this.v(j, F.qx), this.v(j, F.qy), this.v(j, F.qz), this.v(j, F.qw),
      u, s, STATE.qx,
    );
    // 속도: 앞뒤 0.1초 위치 차
    const a = Math.max(0, i - 5);
    const b = Math.min(this.n - 1, i + 5);
    const dt = this.v(b, F.t) - this.v(a, F.t);
    s[STATE.vx] = dt > 0 ? (this.v(b, F.x) - this.v(a, F.x)) / dt : 0;
    s[STATE.vy] = dt > 0 ? (this.v(b, F.y) - this.v(a, F.y)) / dt : 0;
    s[STATE.vz] = dt > 0 ? (this.v(b, F.z) - this.v(a, F.z)) / dt : 0;
    const skid = lerp(F.skid);
    s[STATE.skidAlt] = skid;
    // 기수: 359° → 1° 처럼 넘어갈 때 돌아가지 않게
    const ha = this.v(i, F.heading);
    let dh = this.v(j, F.heading) - ha;
    dh = ((dh + 540) % 360) - 180;
    s[STATE.headingDeg] = ha + dh * u;
    const onGround = skid < 0.03;
    s[STATE.onGround] = onGround ? 1 : 0;
    // 바람: 기록에는 평균 설정만 있다(돌풍은 재현하지 않음)
    const w = this.wind;
    const from = ((w?.fromDeg ?? 0) * Math.PI) / 180;
    s[STATE.windX] = -(w?.speed ?? 0) * Math.sin(from);
    s[STATE.windY] = -(w?.speed ?? 0) * Math.cos(from);
    s[STATE.windZ] = 0;
    const thr = this.v(i, F.thr);
    const armed = !onGround || thr > -0.9;
    s[STATE.armed] = armed ? 1 : 0;
    s[STATE.gps] = this.v(i, F.gps);
    s[STATE.demoT] = -1;
    s[STATE.demoSegment] = 0;
    // 모터 회전수: 기록에 없으므로 정지비행 회전수에 스로틀 입력을 더해 어림한다(프로펠러·하강풍 표시용)
    const af = this.airframe;
    const rpm = af
      ? armed
        ? onGround && thr < -0.5
          ? 0.25 * af.rotors.max_rpm
          : Math.min(
              af.rotors.max_rpm,
              af.rotors.max_rpm * Math.sqrt((af.mass_kg * 9.81) / (af.rotors.count * af.rotors.max_thrust_n)) * (1 + 0.25 * thr),
            )
        : 0
      : 0;
    for (let k = 0; k < MAX_MOTORS; k++) s[STATE.motorRpm0 + k] = af && k < af.rotors.count ? rpm : 0;
    s[STATE.gpsFix] = 1;
    s[STATE.sats] = 14;
    s[STATE.hdop] = 0.8;
    s[STATE.homeX] = NaN;
    s[STATE.homeY] = NaN;
    s[STATE.rthPhase] = 0;
    s[STATE.gpsActive] = this.v(i, F.gps) > 0.5 ? 1 : 0;
    s[STATE.gpsSignal] = 1;
    s[STATE.rthAborted] = 0;
    s[STATE.gpsX] = s[STATE.x];
    s[STATE.gpsY] = s[STATE.y];
    return s;
  }
}

function slerp(
  ax: number, ay: number, az: number, aw: number,
  bx: number, by: number, bz: number, bw: number,
  u: number, out: Float64Array, o: number,
) {
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) {
    d = -d;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let ka: number;
  let kb: number;
  if (d > 0.9995) {
    ka = 1 - u;
    kb = u;
  } else {
    const th = Math.acos(d);
    const sn = Math.sin(th);
    ka = Math.sin((1 - u) * th) / sn;
    kb = Math.sin(u * th) / sn;
  }
  const x = ka * ax + kb * bx;
  const y = ka * ay + kb * by;
  const z = ka * az + kb * bz;
  const w = ka * aw + kb * bw;
  const m = Math.hypot(x, y, z, w) || 1;
  out[o] = x / m;
  out[o + 1] = y / m;
  out[o + 2] = z / m;
  out[o + 3] = w / m;
}
