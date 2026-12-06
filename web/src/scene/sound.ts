// 기체 소리. 프로펠러 소리의 대부분은 날개가 지나가는 주파수(BPF = rpm/60 × 날개 수)와 그 배음의
// "웅―" 하는 음이다. 그래서 모터마다 회전 주파수를 기본음으로, 날개 수의 배수 배음을 강하게 넣은
// 파형을 만들고(회전 불균형 몫으로 회전 주파수 자체도 조금), 바람 가르는 소리는 낮은 대역의 잡음을
// 작게 섞되 날개가 지나갈 때마다 "훅훅" 맥동하게 한다.
// 거리가 멀수록 작고 둔해지며(높은 소리가 먼저 줄어듦), 보는 사람 기준 좌우로 들린다.
// 브라우저는 사용자가 누르거나 키를 쳐야 소리를 낼 수 있어 첫 입력 때 켠다.
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Camera } from "@babylonjs/core/Cameras/camera";

export interface RotorSpec {
  count: number;
  max_rpm: number;
  blades: number;
}

/** 이 거리(m)에서 원래 크기. 조종자 위치(기체까지 15~20m)에서 잘 들리게 잡았다 */
const REF_DIST = 12;
/** 거리 감쇠 지수: 실제(1)보다 완만하게(멀리 가도 소리가 너무 작아지지 않게) */
const DIST_EXP = 0.7;
/** 가까울 때 최대 배율(FPV·코앞) */
const NEAR_MAX = 1.6;
/** 전체 음량. 보통 크기·조종자 위치 호버링에서 실효값 약 0.06(약 -24dBFS, 음성 안내와 비슷한 크기) */
const MASTER = 2.1;

/** 기체 소리 크기 단계 */
export const SOUND_LEVELS = { low: 0.5, mid: 1, high: 2 } as const;
export type SoundLevel = keyof typeof SOUND_LEVELS;
/** 값이 바뀔 때 부드럽게 따라가는 시간 상수(s) */
const SMOOTH = 0.06;
/** 배음 개수: 날개 지나가는 소리의 10배음까지(호버링 때 약 1kHz) */
const BPF_HARMONICS = 10;
/** 모터 음(배음 합)의 크기 */
const TONE_GAIN = 0.16;
/** 바람 가르는 잡음의 크기(모터 음보다 훨씬 작게) */
const NOISE_GAIN = 0.08;
/** 잡음이 날개마다 맥동하는 깊이(0~1) */
const CHOP_DEPTH = 0.6;

/** 날개 수에 맞춘 한 바퀴 파형: 날개 수의 배수 배음이 주, 나머지는 회전 불균형 몫으로 아주 작게 */
function rotorWave(ctx: BaseAudioContext, blades: number) {
  const n = blades * BPF_HARMONICS + 1;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) {
    imag[k] = k % blades === 0 ? 1 / (k / blades) ** 0.8 : 0.05 / k;
  }
  return ctx.createPeriodicWave(real, imag);
}

/** 오디오 그래프(실시간·오프라인 분석 공용): 모터 음 + 맥동하는 낮은 잡음 → 거리 필터 → 좌우 → 음량 */
export class DroneVoice {
  private motors: { osc: OscillatorNode; gain: GainNode; jitter: number }[] = [];
  private noiseGain: GainNode;
  private chopLfo: OscillatorNode;
  private tone: BiquadFilterNode;
  private pan: StereoPannerNode;
  private master: GainNode;
  private blades = 0;
  /** 크게 들을 때 찢어지지 않게 마지막에 압축 */
  private limiter: DynamicsCompressorNode;

  constructor(
    private ctx: BaseAudioContext,
    count: number,
    dest: AudioNode = ctx.destination,
  ) {
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.Q.value = 0.5;
    this.tone.frequency.value = 2000;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -12;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 8;
    this.limiter.attack.value = 0.005;
    this.limiter.release.value = 0.2;
    this.tone.connect(this.pan).connect(this.master).connect(this.limiter).connect(dest);

    for (let i = 0; i < count; i++) {
      const osc = ctx.createOscillator();
      osc.frequency.value = 20;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(this.tone);
      osc.start();
      // 모터마다 아주 조금 다른 음정 → 맥놀이(멀티콥터의 "웅웅"거림)
      this.motors.push({ osc, gain, jitter: 1 + (i - (count - 1) / 2) * 0.004 });
    }

    // 바람 가르는 소리: 갈색 잡음(낮은 소리가 큰 잡음)을 낮은 대역만 남기고, 날개 주파수로 맥동
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = b * 3.5;
    }
    // 2초마다 되풀이하므로 끝과 처음이 이어지게 기울기를 빼 준다(이음매에서 "톡" 소리가 나지 않게)
    const drift = d[len - 1] - d[0];
    for (let i = 0; i < len; i++) d[i] -= (drift * i) / (len - 1);
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 450;
    const chop = ctx.createGain();
    chop.gain.value = 1 - CHOP_DEPTH / 2;
    this.chopLfo = ctx.createOscillator();
    this.chopLfo.frequency.value = 50;
    const depth = ctx.createGain();
    depth.gain.value = CHOP_DEPTH / 2;
    this.chopLfo.connect(depth).connect(chop.gain);
    this.chopLfo.start();
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    noise.connect(low).connect(chop).connect(this.noiseGain).connect(this.tone);
    noise.start();
  }

  /**
   * 목표값을 정한다. `active`가 아니면(시동 꺼짐·리플레이 일시정지) 잦아든다.
   * `dist`: 듣는 곳까지 거리(m), `side`: -1(왼쪽)~1(오른쪽), `gain`: 음량 배율(크기 단계 × 음성 안내 중 줄임)
   */
  set(t: number, rpm: ArrayLike<number>, rotors: RotorSpec, active: boolean, dist: number, side: number, gain = 1) {
    if (rotors.blades !== this.blades) {
      this.blades = rotors.blades;
      const wave = rotorWave(this.ctx, Math.max(1, rotors.blades));
      for (const m of this.motors) m.osc.setPeriodicWave(wave);
    }
    const n = Math.max(1, Math.min(rotors.count, this.motors.length));
    let load = 0;
    let bpf = 0;
    let spinning = 0;
    this.motors.forEach((m, i) => {
      const r = active && i < n ? Math.max(0, rpm[i] ?? 0) : 0;
      const u = Math.min(1.2, r / rotors.max_rpm);
      load += u * u;
      // 기본음 = 회전 주파수(rpm/60). 파형 안에 날개 수 배음이 들어 있다
      const f = Math.max(5, (r / 60) * m.jitter * (1 + (Math.random() - 0.5) * 0.003));
      if (r > 1) {
        bpf += f * rotors.blades;
        spinning++;
      }
      m.osc.frequency.setTargetAtTime(f, t, SMOOTH);
      m.gain.gain.setTargetAtTime(r > 1 ? (TONE_GAIN * u ** 1.5) / Math.sqrt(n) : 0, t, SMOOTH);
    });
    load /= n;
    if (spinning) this.chopLfo.frequency.setTargetAtTime(bpf / spinning, t, SMOOTH);
    this.noiseGain.gain.setTargetAtTime(NOISE_GAIN * load, t, SMOOTH);

    const level = Math.min(NEAR_MAX, (REF_DIST / Math.max(1, dist)) ** DIST_EXP);
    this.master.gain.setTargetAtTime(MASTER * level * gain, t, 0.1);
    // 멀수록 높은 배음이 먼저 줄어든다(공기 흡수·지면 반사를 단순화)
    this.tone.frequency.setTargetAtTime(Math.max(450, 2400 / Math.sqrt(Math.max(1, dist) / 2)), t, 0.1);
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, side * 0.8)), t, 0.1);
  }
}

export class DroneSound {
  private ctx: AudioContext | null = null;
  private voice: DroneVoice | null = null;
  private on = true;
  private volume = 1;
  /** 소리를 내도 되는 상황인지(리플레이 일시정지 중이면 false) */
  private live = true;
  /** 첫 입력을 기다리는 리스너(소리가 나기 시작하면 뗀다) */
  private listeners = new AbortController();
  /** 화면 가림 리스너(dispose 때 뗀다) */
  private page = new AbortController();

  constructor(private count: number) {
    const signal = this.listeners.signal;
    // 사용자 입력마다: 처음이면 오디오를 만들고, 아직 멈춰 있으면(Esc처럼 소리 허락이 안 되는 키였을 때) 다시 켠다
    const onGesture = () => {
      if (!this.ctx) this.unlock();
      else if (this.ctx.state === "suspended" && this.on && !document.hidden) void this.ctx.resume().catch(() => {});
      if (this.ctx?.state === "running") this.listeners.abort();
    };
    window.addEventListener("pointerdown", onGesture, { signal });
    window.addEventListener("keydown", onGesture, { signal });
    document.addEventListener("visibilitychange", () => this.sync(), { signal: this.page.signal });
  }

  /** 화면이 가려졌는지·소리를 켰는지에 맞춰 오디오를 멈추거나 다시 켠다 */
  private sync() {
    if (!this.ctx) return;
    // 닫힌 뒤 등 실패해도 조용히 넘어간다(소리는 부가 기능)
    (this.on && !document.hidden ? this.ctx.resume() : this.ctx.suspend()).catch(() => {});
  }

  /** 첫 사용자 입력 때 오디오 그래프를 만든다 */
  private unlock() {
    if (this.ctx || this.page.signal.aborted) return;
    try {
      this.ctx = new AudioContext();
      this.voice = new DroneVoice(this.ctx, this.count);
      this.sync();
    } catch {
      // 소리를 못 내는 환경(오래된 브라우저 등)이면 만든 것을 닫고 다시 시도하지 않는다
      void this.ctx?.close().catch(() => {});
      this.ctx = null;
      this.voice = null;
      this.listeners.abort();
      this.page.abort();
    }
  }

  setEnabled(on: boolean) {
    this.on = on;
    this.sync();
  }

  /** 크기 배율(SOUND_LEVELS) */
  setVolume(v: number) {
    this.volume = v;
  }

  /** 리플레이를 일시정지하면 같은 장면이 계속 그려지므로 소리는 잦아들게 한다 */
  setLive(live: boolean) {
    this.live = live;
  }

  /**
   * 매 프레임: 모터 rpm, 기체 제원(모터 수·최대 rpm·날개 수), 시동 여부, 기체 위치(Babylon), 듣는 카메라
   */
  update(rpm: ArrayLike<number>, rotors: RotorSpec, armed: boolean, at: Vector3, cam: Camera | null) {
    const ctx = this.ctx;
    if (!ctx || !this.voice || !this.on || ctx.state !== "running") return;
    let dist = REF_DIST;
    let side = 0;
    if (cam) {
      const to = at.subtract(cam.globalPosition);
      dist = Math.max(1, to.length());
      const right = cam.getDirection(Vector3.Right());
      side = Vector3.Dot(right, to.normalize());
    }
    // 음성 안내가 나오는 동안에는 조금 줄인다
    const duck = window.speechSynthesis?.speaking ? 0.5 : 1;
    this.voice.set(ctx.currentTime, rpm, rotors, armed && this.live, dist, side, duck * this.volume);
  }

  dispose() {
    this.listeners.abort();
    this.page.abort();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.voice = null;
  }
}
