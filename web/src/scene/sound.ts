// 기체 소리: 모터마다 날개 지나가는 주파수(rpm/60 × 날개 수)의 톱니파 + 공기 가르는 잡음.
// 거리가 멀수록 작고 둔해지며(높은 소리가 먼저 줄어듦), 보는 사람 기준 좌우로 들린다.
// 브라우저는 사용자가 한 번 누르거나 키를 쳐야 소리를 낼 수 있어 첫 입력 때 켠다.
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Camera } from "@babylonjs/core/Cameras/camera";

/** 이 거리(m)에서 원래 크기, 더 멀면 거리에 반비례 */
const REF_DIST = 4;
/** 전체 음량(음성 안내가 묻히지 않게) */
const MASTER = 0.22;
/** 값이 바뀔 때 부드럽게 따라가는 시간 상수(s) */
const SMOOTH = 0.06;

export class DroneSound {
  private ctx: AudioContext | null = null;
  private motors: { osc: OscillatorNode; gain: GainNode; jitter: number }[] = [];
  private noiseGain!: GainNode;
  private tone!: BiquadFilterNode;
  private pan!: StereoPannerNode;
  private master!: GainNode;
  private on = true;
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
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.pan = ctx.createStereoPanner();
      this.tone = ctx.createBiquadFilter();
      this.tone.type = "lowpass";
      this.tone.frequency.value = 3000;
      this.tone.connect(this.pan).connect(this.master).connect(ctx.destination);

      for (let i = 0; i < this.count; i++) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = 50;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        osc.connect(gain).connect(this.tone);
        osc.start();
        // 모터마다 아주 조금 다른 음정 → 맥놀이(실제 멀티콥터의 "웅웅"거림)
        this.motors.push({ osc, gain, jitter: 1 + (i - (this.count - 1) / 2) * 0.004 });
      }

      // 프로펠러가 공기를 가르는 쉬익 소리: 흰 잡음을 대역 통과
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 900;
      band.Q.value = 0.6;
      this.noiseGain = ctx.createGain();
      this.noiseGain.gain.value = 0;
      noise.connect(band).connect(this.noiseGain).connect(this.tone);
      noise.start();
      this.sync();
    } catch {
      // 소리를 못 내는 환경(오래된 브라우저 등)이면 만든 것을 닫고 다시 시도하지 않는다
      void this.ctx?.close().catch(() => {});
      this.ctx = null;
      this.listeners.abort();
      this.page.abort();
    }
  }

  setEnabled(on: boolean) {
    this.on = on;
    this.sync();
  }

  /** 리플레이를 일시정지하면 같은 장면이 계속 그려지므로 소리는 잦아들게 한다 */
  setLive(live: boolean) {
    this.live = live;
  }

  /**
   * 매 프레임: 모터 rpm, 기체 제원(모터 수·최대 rpm·날개 수), 시동 여부, 기체 위치(Babylon), 듣는 카메라
   */
  update(
    rpm: ArrayLike<number>,
    rotors: { count: number; max_rpm: number; blades: number },
    armed: boolean,
    at: Vector3,
    cam: Camera | null,
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.on || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const n = Math.min(rotors.count, this.motors.length);
    let load = 0;
    this.motors.forEach((m, i) => {
      const r = armed && this.live && i < n ? Math.max(0, rpm[i] ?? 0) : 0;
      const u = Math.min(1.2, r / rotors.max_rpm);
      load += u * u;
      const f = Math.max(20, (r / 60) * rotors.blades * m.jitter * (1 + (Math.random() - 0.5) * 0.004));
      m.osc.frequency.setTargetAtTime(f, t, SMOOTH);
      m.gain.gain.setTargetAtTime(r > 1 ? (0.08 * u ** 1.5) / Math.sqrt(n) : 0, t, SMOOTH);
    });
    load /= Math.max(1, n);
    this.noiseGain.gain.setTargetAtTime(0.5 * load, t, SMOOTH);

    // 거리·방향
    let dist = REF_DIST;
    let side = 0;
    if (cam) {
      const to = at.subtract(cam.globalPosition);
      dist = Math.max(1, to.length());
      const right = cam.getDirection(Vector3.Right());
      side = Vector3.Dot(right, to.normalize());
    }
    const level = Math.min(1.5, REF_DIST / dist);
    // 음성 안내가 나오는 동안에는 조금 줄인다
    const duck = window.speechSynthesis?.speaking ? 0.5 : 1;
    this.master.gain.setTargetAtTime(MASTER * level * duck, t, 0.1);
    this.tone.frequency.setTargetAtTime(Math.max(700, 6000 / Math.sqrt(dist / 2)), t, 0.1);
    this.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, side * 0.8)), t, 0.1);
  }

  dispose() {
    this.listeners.abort();
    this.page.abort();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
