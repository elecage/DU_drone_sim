// 바람 보기(☼ 화면 표시 → 바람): 기체 둘레 공기의 흐름을 바람 줄기(움직이는 짧은 선)로 보이고, 기체 위에 바람 화살표를 띄운다.
//
// - 줄기는 공기 알갱이: 기체가 지금 받는 바람(평균 + 돌풍 + 건물 둘레 바람, sim-core가 계산한 기체 자리 값)에
//   로터 하강풍·지면 유출류(downwash.ts)를 더한 속도로 떠내려간다. 그래서 바람 방향·세기와 함께 기체 밑으로
//   내리꽂히는 하강풍, 땅에 닿아 사방으로 퍼지는 바람도 보인다. 줄기 길이 ∝ 속도, 색은 느림(흰) → 빠름(빨강).
// - 바람은 기체 자리 값 하나를 둘레 전체에 쓴다(건물 뒤 소용돌이처럼 자리마다 다른 바람은 기체가 그 자리에 가야 보인다).
// - 화살표: 바람이 흘러가는 방향, 길이 ∝ 풍속. 무풍(0.3m/s 아래)이면 숨긴다.
// - 와류 고리 상태(VRS, sim-core physics::vrs_severity): 하강풍 줄기가 로터 안쪽으로 내려갔다가 날개 끝 바깥으로 올라와
//   다시 로터 위로 빨려 드는 도넛 모양(와류 고리)으로 돌고 자홍색이 되며, 로터 둘레에 반투명 붉은 고리가 VRS 정도만큼
//   진하게 뜬다. 고리는 기체와 함께 내려간다(기체 속도를 더함).
//
// 좌표: 입력은 ENU(m), 화면은 enu()로 바꾼다.
import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { CreateLineSystem } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";

/** 공기 속도(ENU, m/s)를 주는 함수 */
export type AirAt = (x: number, y: number, z: number) => [number, number, number];

/** 줄기 수 */
const COUNT = 420;
/** 줄기가 떠다니는 상자: 기체 둘레 가로·세로 반 길이(m), 기체 높이 위·아래(m) */
const HALF_W = 26;
const ABOVE = 9;
const BELOW = 12;
/** 줄기 수명(s): 다 되면 상자 안 아무 데서 다시 태어난다 */
const LIFE_MIN = 2.5;
const LIFE_MAX = 5.5;
/** 이만큼(비율)은 로터 바로 아래에서 태어나 하강풍·지면 유출류를 그린다 */
const WASH_SHARE = 0.2;
/** 줄기 길이 = 속도 × 이 시간(s), 최대 길이(m) */
const TRAIL_S = 0.45;
const TRAIL_MAX = 3.5;

/** 와류 고리 모양(하강풍 기둥 반지름 R 대비): 고리 가운데 원의 반지름, 로터면 아래 높이, 고리 굵기(반지름) */
const RING_R = 0.9;
const RING_Z = -0.25;
const RING_RHO = 0.45;
/** 와류 고리를 그리는 최소 반지름(m): 작은 기체(FPV 로터 반지름 약 0.15m)도 고리를 도는 모습이 보이게 키워 그린다 */
const RING_MIN_R = 0.8;
/** VRS 줄기 색(자홍) */
const VRS_COLOR = [1.0, 0.25, 0.85] as const;

/** 줄기 바깥에서 쓰는 선택 값 */
export interface WindExtras {
  /** 로터 하강풍 기둥 반지름(m, 0이면 하강풍 없음) */
  washR?: number;
  /** 와류 고리 상태 정도 0~1 */
  vrs?: number;
  /** 기체 속도(ENU, m/s): 와류 고리는 기체와 함께 움직인다 */
  droneVel?: [number, number, number];
}

/** 결정적이지 않아도 되는 화면 효과용 난수(재현이 필요 없음) */
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** 속도(m/s) → 색: 1m/s 흰색 → 4m/s 노랑 → 8m/s 주황 → 12m/s 이상 빨강 */
function speedColor(v: number, out: Color4) {
  const stops: [number, number, number, number][] = [
    [0, 0.85, 0.92, 1.0],
    [4, 1.0, 0.92, 0.35],
    [8, 1.0, 0.55, 0.15],
    [12, 0.95, 0.15, 0.1],
  ];
  let i = 0;
  while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
  const [v0, r0, g0, b0] = stops[i];
  const [v1, r1, g1, b1] = stops[i + 1];
  const t = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
  out.r = r0 + (r1 - r0) * t;
  out.g = g0 + (g1 - g0) * t;
  out.b = b0 + (b1 - b0) * t;
}

export class WindViz {
  private lines: LinesMesh;
  /** 알갱이 위치(ENU), 나이·수명(s) */
  private px = new Float64Array(COUNT);
  private py = new Float64Array(COUNT);
  private pz = new Float64Array(COUNT);
  private age = new Float64Array(COUNT);
  private life = new Float64Array(COUNT);
  private pos: Float32Array;
  private col: Float32Array;
  private arrow: TransformNode;
  private arrowMat: StandardMaterial;
  private shown = false;
  private seeded = false;
  private tmp = new Color4(1, 1, 1, 1);
  private ring: Mesh;
  /** 지난 프레임에 VRS였는지(막 시작되면 하강풍 줄기를 고리 위에 새로 낳는다) */
  private wasVrs = false;
  private ringMat: StandardMaterial;

  constructor(scene: Scene) {
    const init: Vector3[][] = [];
    const cols: Color4[][] = [];
    for (let i = 0; i < COUNT; i++) {
      init.push([Vector3.Zero(), Vector3.Zero()]);
      cols.push([new Color4(1, 1, 1, 0), new Color4(1, 1, 1, 0)]);
    }
    this.lines = CreateLineSystem(
      "windStreaks",
      { lines: init, colors: cols, updatable: true, useVertexAlpha: true },
      scene,
    );
    this.lines.isPickable = false;
    this.lines.alwaysSelectAsActiveMesh = true;
    this.lines.setEnabled(false);
    this.pos = new Float32Array(this.lines.getVerticesData(VertexBuffer.PositionKind)!);
    this.col = new Float32Array(this.lines.getVerticesData(VertexBuffer.ColorKind)!);

    // 바람 화살표: 몸통(원기둥) + 머리(원뿔). 기본은 +z(화면) 방향, 길이 1m
    this.arrow = new TransformNode("windArrow", scene);
    this.arrowMat = new StandardMaterial("windArrowMat", scene);
    this.arrowMat.disableLighting = true;
    this.arrowMat.emissiveColor = new Color3(0.4, 0.85, 1.0);
    this.arrowMat.alpha = 0.85;
    const shaft = CreateCylinder("windArrowShaft", { height: 0.7, diameter: 0.07, tessellation: 8 }, scene);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.35;
    const head = CreateCylinder(
      "windArrowHead",
      { height: 0.3, diameterTop: 0, diameterBottom: 0.22, tessellation: 12 },
      scene,
    );
    head.rotation.x = Math.PI / 2;
    head.position.z = 0.85;
    for (const m of [shaft, head]) {
      m.material = this.arrowMat;
      m.isPickable = false;
      m.parent = this.arrow;
    }
    this.arrow.setEnabled(false);

    // 와류 고리: 지름 1m 기준 고리(화면 y가 위라 기본이 수평), 하강풍 반지름에 맞춰 늘인다
    this.ring = CreateTorus(
      "vrsRing",
      { diameter: 1, thickness: (2 * RING_RHO) / RING_R / 2, tessellation: 40 },
      scene,
    );
    this.ringMat = new StandardMaterial("vrsRingMat", scene);
    this.ringMat.disableLighting = true;
    this.ringMat.emissiveColor = new Color3(1.0, 0.2, 0.35);
    this.ringMat.alpha = 0;
    this.ringMat.backFaceCulling = false;
    this.ring.material = this.ringMat;
    this.ring.isPickable = false;
    this.ring.setEnabled(false);
  }

  setVisible(on: boolean) {
    this.shown = on;
    this.lines.setEnabled(on);
    if (!on) {
      this.arrow.setEnabled(false);
      this.ring.setEnabled(false);
    }
    // 다시 켜면 기체 둘레에 새로 뿌린다
    if (on) this.seeded = false;
  }

  get visible() {
    return this.shown;
  }

  /**
   * 알갱이 하나를 새로 낳는다. 앞쪽 몇 개(WASH_SHARE)는 로터면 바로 아래(반지름 `washR`)에서 짧게 살며 하강풍을 그리고,
   * 나머지는 상자 안 아무 데(바람이 불어오는 쪽에 더 많이: 화면 안으로 흘러들어오게)
   */
  private spawn(
    i: number,
    cx: number,
    cy: number,
    cz: number,
    floor: number,
    wind: [number, number, number],
    washR: number,
    vrs: number,
    ringR: number,
  ) {
    if (washR > 0 && i < COUNT * WASH_SHARE && vrs > 0.05) {
      // VRS: 와류 고리 위 아무 데(둘레각 a, 고리를 도는 각 b)
      const a = Math.random() * 2 * Math.PI;
      const b = Math.random() * 2 * Math.PI;
      const rr = ringR * (RING_R + RING_RHO * Math.cos(b) * rnd(0.5, 1.1));
      this.px[i] = cx + rr * Math.cos(a);
      this.py[i] = cy + rr * Math.sin(a);
      this.pz[i] = Math.max(floor + 0.2, cz + ringR * (RING_Z + RING_RHO * Math.sin(b) * rnd(0.5, 1.1)));
      this.age[i] = 0;
      this.life[i] = rnd(1.5, 3.0);
      return;
    }
    if (washR > 0 && i < COUNT * WASH_SHARE) {
      const a = Math.random() * 2 * Math.PI;
      const r = washR * Math.sqrt(Math.random());
      this.px[i] = cx + r * Math.cos(a);
      this.py[i] = cy + r * Math.sin(a);
      this.pz[i] = Math.max(floor + 0.2, cz - rnd(0, 0.6));
      this.age[i] = 0;
      this.life[i] = rnd(0.8, 1.8);
      return;
    }
    const sp = Math.hypot(wind[0], wind[1]);
    // 불어오는 쪽으로 최대 반 상자만큼 치우쳐 낳는다
    const bias = sp > 0.3 ? Math.min(1, sp / 4) * HALF_W * 0.5 : 0;
    const ux = sp > 0.3 ? -wind[0] / sp : 0;
    const uy = sp > 0.3 ? -wind[1] / sp : 0;
    // 치우쳐도 상자(update의 범위 검사) 안에: 밖에 낳으면 그려지기 전에 바로 다시 태어난다
    const lim = HALF_W * 1.2;
    const clampTo = (v: number, c: number) => Math.min(c + lim, Math.max(c - lim, v));
    this.px[i] = clampTo(cx + rnd(-HALF_W, HALF_W) + ux * bias * Math.random(), cx);
    this.py[i] = clampTo(cy + rnd(-HALF_W, HALF_W) + uy * bias * Math.random(), cy);
    this.pz[i] = Math.max(floor + 0.2, cz + rnd(-BELOW, ABOVE));
    this.age[i] = 0;
    this.life[i] = rnd(LIFE_MIN, LIFE_MAX);
  }

  /**
   * 매 프레임: `center`(기체 ENU)·`floor`(기체 밑 지면 높이) 둘레에서 `air`(공기 속도)를 따라 줄기를 흘린다.
   * `wind`는 기체가 받는 바람(화살표·낳는 자리용), `extras`는 하강풍 반지름·VRS 정도·기체 속도
   */
  update(
    air: AirAt,
    center: [number, number, number],
    floor: number,
    wind: [number, number, number],
    dt: number,
    enu: (x: number, y: number, z: number) => Vector3,
    extras: WindExtras = {},
  ) {
    if (!this.shown) return;
    const [cx, cy, cz] = center;
    const washR = extras.washR ?? 0;
    const vrs = washR > 0 ? Math.min(1, Math.max(0, extras.vrs ?? 0)) : 0;
    // 고리를 그리는 반지름(작은 기체는 키워서)
    const ringR = Math.max(washR, RING_MIN_R);
    // VRS가 막 시작되면 하강풍 줄기를 고리 위에 새로 낳는다(멀리 퍼져 있던 줄기가 고리로 빨려 오며 긴 선을 긋지 않게)
    const vrsOn = vrs > 0.05;
    if (vrsOn && !this.wasVrs && this.seeded)
      for (let i = 0; i < COUNT * WASH_SHARE; i++) this.spawn(i, cx, cy, cz, floor, wind, washR, vrs, ringR);
    this.wasVrs = vrsOn;
    const [dvx, dvy, dvz] = extras.droneVel ?? [0, 0, 0];
    if (!this.seeded) {
      for (let i = 0; i < COUNT; i++) {
        this.spawn(i, cx, cy, cz, floor, wind, washR, vrs, ringR);
        // 처음에는 나이를 흩어 한꺼번에 다시 태어나지 않게
        this.age[i] = Math.random() * this.life[i];
      }
      this.seeded = true;
    }
    const c = this.tmp;
    for (let i = 0; i < COUNT; i++) {
      this.age[i] += dt;
      const out =
        Math.abs(this.px[i] - cx) > HALF_W * 1.3 ||
        Math.abs(this.py[i] - cy) > HALF_W * 1.3 ||
        this.pz[i] > cz + ABOVE * 1.5 ||
        this.pz[i] < floor;
      if (this.age[i] > this.life[i] || out) this.spawn(i, cx, cy, cz, floor, wind, washR, vrs, ringR);
      const [vx, vy, vz] = air(this.px[i], this.py[i], this.pz[i]);
      // 꼬리를 그릴 흐름(VRS 고리 줄기는 기체 기준)
      let rx: number, ry: number, rz: number;
      const inRing = vrs > 0.05 && i < COUNT * WASH_SHARE;
      if (inRing) {
        // 와류 고리: 고리 가운데 원에서 본 자리(바깥쪽 dr, 위쪽 dz)를 그 원 둘레로 돌린다 — 안쪽은 아래로, 바깥쪽은 위로,
        // 아래는 바깥으로, 위는 안쪽으로(로터로 다시 빨려 듦). 각도를 직접 돌리고 반지름은 고리 굵기로 서서히 모아서,
        // 프레임이 느려도(한 프레임에 원의 몇 분의 1을 돌아도) 고리를 벗어나 튕겨 나가지 않는다
        const dx = this.px[i] - cx;
        const dy = this.py[i] - cy;
        const rh = Math.hypot(dx, dy);
        const ux = rh > 1e-3 ? dx / rh : 1;
        const uy = rh > 1e-3 ? dy / rh : 0;
        const r0 = ringR * RING_R;
        const z0 = cz + ringR * RING_Z;
        const dr = rh - r0;
        const dz = this.pz[i] - z0;
        const d = Math.hypot(dr, dz) || 1e-3;
        const spin = (2.5 + 4.5 * vrs) * vrs;
        const th = (spin / Math.max(d, 0.05)) * dt;
        const d1 = d + (ringR * RING_RHO - d) * Math.min(1, 3 * dt);
        const c0 = Math.cos(th);
        const s0 = Math.sin(th);
        const dr1 = ((dr * c0 - dz * s0) / d) * d1;
        const dz1 = ((dr * s0 + dz * c0) / d) * d1;
        // 고리 흐름의 기체 기준 속도(꼬리용): 돌아간 방향
        const vr = (-dz / d) * spin;
        const vzz = (dr / d) * spin;
        // 기체 기준 흐름 = 고리 흐름 + 바람(VRS 안에서는 하강풍이 고리 흐름으로 바뀌므로 하강풍은 더하지 않는다)
        const [wx, wy, wz] = wind;
        rx = vr * ux + (1 - vrs) * wx;
        ry = vr * uy + (1 - vrs) * wy;
        rz = vzz + (1 - vrs) * wz;
        // 새 자리: 기체를 따라 움직인 고리 중심 기준으로 돌린 자리 + 바람에 밀린 만큼
        const rh1 = Math.max(0, r0 + dr1);
        this.px[i] = cx + dvx * dt + ux * rh1 + (1 - vrs) * wx * dt;
        this.py[i] = cy + dvy * dt + uy * rh1 + (1 - vrs) * wy * dt;
        this.pz[i] = Math.max(floor + 0.05, z0 + dvz * dt + dz1 + (1 - vrs) * wz * dt);
      } else {
        rx = vx;
        ry = vy;
        rz = vz;
        this.px[i] += vx * dt;
        this.py[i] += vy * dt;
        // 땅 밑으로는 들어가지 않는다(지면 유출류는 땅을 따라 퍼진다)
        this.pz[i] = Math.max(floor + 0.05, this.pz[i] + vz * dt);
      }
      const v = Math.hypot(rx, ry, rz);
      // 꼬리: 지나온 쪽으로 속도에 비례한 길이
      // VRS 고리 줄기는 고리 굵기만큼만(길면 고리를 도는 모습 대신 별 모양이 된다)
      const len = Math.min(inRing ? ringR * RING_RHO * 1.2 : TRAIL_MAX, v * TRAIL_S);
      const k = v > 1e-3 ? len / v : 0;
      const head = enu(this.px[i], this.py[i], this.pz[i]);
      const tail = enu(this.px[i] - rx * k, this.py[i] - ry * k, this.pz[i] - rz * k);
      const p = i * 6;
      this.pos[p] = tail.x;
      this.pos[p + 1] = tail.y;
      this.pos[p + 2] = tail.z;
      this.pos[p + 3] = head.x;
      this.pos[p + 4] = head.y;
      this.pos[p + 5] = head.z;
      // 태어날 때·사라질 때 흐리게, 거의 멈춘 공기는 옅게
      const t = this.age[i] / this.life[i];
      const fade = Math.min(1, t * 4, (1 - t) * 4);
      const a = fade * Math.min(1, 0.35 + v / 3);
      speedColor(v, c);
      if (inRing) {
        c.r += (VRS_COLOR[0] - c.r) * vrs;
        c.g += (VRS_COLOR[1] - c.g) * vrs;
        c.b += (VRS_COLOR[2] - c.b) * vrs;
      }
      const q = i * 8;
      this.col[q] = c.r;
      this.col[q + 1] = c.g;
      this.col[q + 2] = c.b;
      this.col[q + 3] = 0; // 꼬리 끝은 투명
      this.col[q + 4] = c.r;
      this.col[q + 5] = c.g;
      this.col[q + 6] = c.b;
      this.col[q + 7] = a;
    }
    this.lines.updateVerticesData(VertexBuffer.PositionKind, this.pos);
    this.lines.updateVerticesData(VertexBuffer.ColorKind, this.col);

    // 와류 고리: 로터 둘레(로터면 조금 아래), VRS 정도만큼 진하게
    if (vrs > 0.05) {
      this.ring.setEnabled(true);
      this.ring.position.copyFrom(enu(cx, cy, cz + ringR * RING_Z));
      const s = 2 * ringR * RING_R;
      this.ring.scaling.set(s, s, s);
      this.ringMat.alpha = 0.06 + 0.2 * vrs;
    } else this.ring.setEnabled(false);

    // 화살표: 기체 1.2m 위, 바람이 흘러가는 방향, 길이 = 0.5m + 풍속 × 0.35m(최대 5m)
    const sp = Math.hypot(wind[0], wind[1], wind[2]);
    if (sp < 0.3) {
      this.arrow.setEnabled(false);
      return;
    }
    this.arrow.setEnabled(true);
    this.arrow.position.copyFrom(enu(cx, cy, cz + 1.2));
    const dir = enu(wind[0], wind[1], wind[2]).normalize();
    // 기본 +z를 dir로: 수평각(y축 둘레)과 올려본 각(x축)
    this.arrow.rotation.set(-Math.asin(Math.max(-1, Math.min(1, dir.y))), Math.atan2(dir.x, dir.z), 0);
    const len = Math.min(5, 0.5 + sp * 0.35);
    this.arrow.scaling.set(1, 1, len);
    speedColor(Math.hypot(wind[0], wind[1]), c);
    this.arrowMat.emissiveColor.set(c.r, c.g, c.b);
  }
}
