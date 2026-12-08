// 살포 물방울 무리(화면 표현): 물방울마다 공기 흐름을 따라 움직인다.
//  - 크기: 굵은 방울(대부분, 낙하 약 1.1 m/s)은 빨리, 작은 방울(낙하 약 0.25 m/s)은 천천히 떨어진다.
//    방울은 반응 시간 τ = 낙하 속도 ÷ g 로 주변 공기 속도에 따라붙는다(굵을수록 둔하게, 작을수록 공기를 그대로 탄다).
//  - 공기 흐름 = 바람(돌풍 포함) + 난류(방울마다 다른 소용돌이, 바람이 셀수록 큼)
//    + 하강풍(로터 아래 원기둥, 깊어질수록 약해지고 앞으로 날면 약해지며 뒤로 끌림)
//    + 로터 가장자리 소용돌이(하강풍 바깥 고리에서 밖·위로 말려 올라감)
//    + 작물 위에서 하강풍이 옆으로 퍼짐.
//  - 방울은 기체 속도를 그대로 가지고 나와 공기에 늦춰지고, 작물(수관) 높이에 닿으면 내려앉아 사라진다.
// 살포량 지도(sim-core droplet.rs)와 같은 공기 흐름·방울 식·상수를 쓴다: 지도는 방울 무리의 평균 경로로,
// 화면은 방울마다(난류 포함) 움직인다. 상수를 바꾸면 droplet.rs의 같은 이름 상수도 함께 바꾼다.
import type { Scene } from "@babylonjs/core/scene";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { Particle } from "@babylonjs/core/Particles/particle";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

const G = 9.81;
/** 하강풍(sim-core droplet.rs와 같은 값): 제자리 세기(m/s), 앞으로 날 때 반으로 줄어드는 속도, 깊이에 따라 줄어드는 거리 */
const DOWNWASH_W0 = 6.0;
const DOWNWASH_HALF_SPEED = 3.5;
const DOWNWASH_FADE_M = 3.0;
/** 노즐에서 뿜어지는 아래쪽 속도(m/s) */
const JET_COARSE = 4.5;
const JET_FINE = 3.0;
/** 노즐 높이 = 스키드 바닥 + 0.3m(팔 아래 노즐, spray.rs nozzle_h와 같다) */
const NOZZLE_ABOVE_SKID = 0.3;
/** 정지 공기 낙하 속도(m/s, droplet.rs settle_mps) */
const settle = (um: number) => Math.max(0.1, 0.0043 * um - 0.16);
/** 굵은 방울(대표 200μm의 0.8~1.25배)·작은 방울(70~130μm) 낙하 속도 범위 — droplet.rs bins와 같다 */
const COARSE_SETTLE: [number, number] = [settle(200 * 0.8), settle(200 * 1.25)];
const FINE_SETTLE: [number, number] = [settle(70), settle(130)];
/** 깊이 depth의 하강풍 공기가 로터를 지난 뒤 걸린 시간(s) — droplet.rs downwash_lag */
const downwashLag = (depth: number, w0: number) =>
  depth <= 0 ? 0 : Math.min(6, (DOWNWASH_FADE_M / Math.max(0.3, w0)) * (Math.exp(depth / DOWNWASH_FADE_M) - 1));

export interface PlumeState {
  /** 기체 위치(ENU, 스키드 바닥 높이 m) */
  x: number;
  y: number;
  skid: number;
  /** 기체 속도(ENU m/s) */
  vx: number;
  vy: number;
  /** 기체 자리 바람(ENU m/s, 돌풍 포함) */
  wx: number;
  wy: number;
  /** 지금 살포폭(m) */
  swath: number;
  /** 지금 물이 나오는지 */
  flowing: boolean;
}

/** 작은 결정적 해시(방울 번호 → 0~1) */
const hash = (n: number, k: number) => {
  const s = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

function dotTexture(scene: Scene, name: string, inner: string, outer: string) {
  const t = new DynamicTexture(name, { width: 32, height: 32 }, scene, false);
  const c = t.getContext() as unknown as CanvasRenderingContext2D;
  const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  c.fillStyle = g;
  c.fillRect(0, 0, 32, 32);
  t.update();
  t.hasAlpha = true;
  return t;
}

export class SprayPlume {
  private coarse: ParticleSystem;
  private fine: ParticleSystem;
  private at = new Vector3();
  private s: PlumeState = { x: 0, y: 0, skid: 0, vx: 0, vy: 0, wx: 0, wy: 0, swath: 5, flowing: false };
  private t = 0;

  /** top(x, y): 방울이 내려앉는 높이(작물·수관 꼭대기, 없으면 지면) */
  constructor(
    private scene: Scene,
    private top: (x: number, y: number) => number,
  ) {
    this.coarse = this.make("sprayCoarse", 2500, COARSE_SETTLE, [0.05, 0.1], new Color4(0.93, 0.97, 1, 0.55));
    this.fine = this.make("sprayFine", 3000, FINE_SETTLE, [0.18, 0.42], new Color4(0.93, 0.97, 1, 0.22));
    this.coarse.particleTexture = dotTexture(scene, "coarseDot", "rgba(235,245,255,1)", "rgba(235,245,255,0)");
    this.fine.particleTexture = dotTexture(scene, "fineDot", "rgba(240,248,255,0.8)", "rgba(240,248,255,0)");
  }

  /**
   * settle: 이 무리의 정지 공기 낙하 속도 범위(m/s). 방울마다 크기(size)로 그 안의 값을 정한다
   * (같은 무리에서 큰 점일수록 굵은 방울 → 빨리 떨어짐).
   */
  private make(name: string, cap: number, settle: [number, number], size: [number, number], color: Color4) {
    const ps = new ParticleSystem(name, cap, this.scene);
    ps.emitter = this.at;
    ps.minSize = size[0];
    ps.maxSize = size[1];
    ps.color1 = color;
    ps.color2 = color;
    ps.colorDead = new Color4(color.r, color.g, color.b, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    // 나이는 초로 센다(아래 update가 dt를 더함). 땅에 닿으면 먼저 사라진다
    ps.minLifeTime = 6;
    ps.maxLifeTime = 10;
    ps.minEmitPower = 1;
    ps.maxEmitPower = 1;
    ps.emitRate = 0;
    ps.updateFunction = (particles: Particle[]) => this.update(ps, particles, settle, size, color);
    ps.start();
    return ps;
  }

  /** 기체 상태를 받아 방울을 내보낸다(매 프레임) */
  set(st: PlumeState) {
    this.s = st;
    const on = st.flowing;
    const w = Math.hypot(st.wx, st.wy);
    // 노즐: 로터 아래 줄(기체 폭쯤, 살포폭의 절반 — droplet.rs nozzle_half), 노즐 높이 = 스키드 + 0.3m
    const half = Math.min(1.4, Math.max(0.6, st.swath * 0.25));
    this.at.set(st.x, st.skid + NOZZLE_ABOVE_SKID, st.y);
    for (const ps of [this.coarse, this.fine]) {
      ps.minEmitBox = new Vector3(-half, 0, -0.35);
      ps.maxEmitBox = new Vector3(half, 0, 0.35);
      // 방울은 기체 속도를 가지고 노즐에서 아래로 뿜어져 나온다(ENU → 화면: x=동, y=위, z=북)
      const down = ps === this.coarse ? JET_COARSE : JET_FINE;
      ps.direction1 = new Vector3(st.vx - 0.6, -down - 0.8, st.vy - 0.6);
      ps.direction2 = new Vector3(st.vx + 0.6, -down + 0.8, st.vy + 0.6);
    }
    // 방울 수: 굵은 방울이 대부분, 작은 방울은 바람이 셀수록 눈에 띄게(더 멀리 날아 오래 보임)
    this.coarse.emitRate = on ? 900 : 0;
    this.fine.emitRate = on ? 260 + 260 * Math.min(1, w / 3) : 0;
  }

  /** 공기 속도(ENU, 화면 좌표 Vector3로: x=동, y=위, z=북) */
  private air(px: number, pz: number, py: number, id: number, out: Vector3) {
    const s = this.s;
    const ws = Math.hypot(s.wx, s.wy);
    // 난류: 방울마다 다른 위상·주기의 소용돌이(바람이 셀수록, 위로 갈수록 큼)
    const a = 0.25 + 0.22 * ws;
    const f1 = 0.7 + hash(id, 1) * 1.3;
    const f2 = 0.5 + hash(id, 2) * 1.1;
    const ph = hash(id, 3) * 6.283;
    let ux = s.wx + a * Math.sin(this.t * f1 + ph);
    let uz = s.wy + a * Math.cos(this.t * f2 + ph * 1.7);
    let uy = 0.45 * a * Math.sin(this.t * (f1 + f2) * 0.5 + ph * 2.3);
    // 하강풍: 기체 아래 원기둥. 앞으로 날면 약해지고(전진 비행의 양력), 그 깊이까지 내려오는 동안
    // 기체는 앞으로 갔고 공기는 바람에 실려 갔으므로 원기둥 가운데가 뒤로·바람 쪽으로 끌린다
    const sp = Math.hypot(s.vx, s.vy);
    const depth = s.skid + NOZZLE_ABOVE_SKID - py;
    if (s.flowing && depth > -0.3 && depth < 7) {
      const w0 = DOWNWASH_W0 / (1 + sp / DOWNWASH_HALF_SPEED);
      const lag = downwashLag(depth, w0);
      const cx = s.x + (s.wx - s.vx) * lag;
      const cz = s.y + (s.wy - s.vy) * lag;
      const R = Math.min(2.2, Math.max(1.0, s.swath * 0.32)) + 0.12 * Math.max(0, depth);
      const dx = px - cx;
      const dz = pz - cz;
      const r = Math.hypot(dx, dz) || 1e-6;
      const fade = Math.exp(-Math.max(0, depth) / DOWNWASH_FADE_M);
      if (r < R) {
        // 원기둥 안: 아래로(가운데 셈), 작물 가까이 오면 옆으로 퍼짐
        const core = 1 - (r / R) * (r / R);
        uy -= w0 * fade * core;
        const hTop = this.top(px, pz);
        const nearCrop = Math.max(0, 1 - (py - hTop) / 0.8);
        ux += (dx / r) * w0 * fade * 0.7 * nearCrop;
        uz += (dz / r) * w0 * fade * 0.7 * nearCrop;
      } else if (r < R * 1.8 && depth < 2.8) {
        // 가장자리 소용돌이: 밖으로·위로 말려 올라감(위쪽일수록 셈)
        const k = (1 - (r - R) / (0.8 * R)) * (1 - Math.max(0, depth) / 2.8) * w0 * 0.45;
        ux += (dx / r) * k;
        uz += (dz / r) * k;
        uy += k * 0.9;
      }
    }
    out.set(ux, uy, uz);
  }

  private tmp = new Vector3();

  private update(
    ps: ParticleSystem,
    particles: Particle[],
    settle: [number, number],
    size: [number, number],
    color: Color4,
  ) {
    const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() / 1000);
    if (ps === this.coarse) this.t += dt;
    const u = this.tmp;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.age += dt;
      const pos = p.position;
      // 이 방울의 낙하 속도(크기로) → 반응 시간 τ
      const k = (p.size - size[0]) / Math.max(1e-6, size[1] - size[0]);
      const vt = settle[0] + (settle[1] - settle[0]) * k;
      const tau = vt / G;
      this.air(pos.x, pos.z, pos.y, p.id, u);
      // 방울 속도: 공기 속도 + 낙하 속도로 지수적으로 따라붙음(암시적 적분이라 작은 τ에도 안정)
      const a = dt / tau;
      const v = p.direction;
      v.x = (v.x + u.x * a) / (1 + a);
      v.z = (v.z + u.z * a) / (1 + a);
      v.y = (v.y + (u.y - vt) * a) / (1 + a);
      pos.x += v.x * dt;
      pos.y += v.y * dt;
      pos.z += v.z * dt;
      // 작물(수관)에 닿으면 내려앉음
      const landed = pos.y <= this.top(pos.x, pos.z);
      // 투명도: 처음엔 진하고, 작은 방울은 날아가며 옅어진다
      const life = p.age / p.lifeTime;
      p.color.set(color.r, color.g, color.b, color.a * Math.max(0, 1 - life * life));
      if (landed || p.age >= p.lifeTime) {
        ps.recycleParticle(p);
        i--;
      }
    }
  }

  dispose() {
    this.coarse.dispose();
    this.fine.dispose();
  }
}
