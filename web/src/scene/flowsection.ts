// 로터 흐름 단면(⚙ 화면 표시 → 로터 흐름): 기체를 지나는 세로 단면에 공기 속도 벡터장(화살표)과 유선을, 로터마다 추력
// 화살표를 실제 크기로 그린다. 속도는 rotorflow.ts의 모델 계산값(CFD 아님)이고 추력은 sim-core가 쓰는 값 그대로다.
//
// - 화살표: 기체에서 본 공기의 방향·세기(단면에 투영, 길이 ∝ 속도, 색은 바람 줄기와 같음)
// - 단면은 마주 보는 두 로터를 지나고, 여러 쌍 가운데 카메라에서 가장 정면으로 보이는 것을 고른다
// - 기체에 붙어 있어(부모 = 기체) 빠르게 떨어져도 어긋나지 않는다
import type { Scene } from "@babylonjs/core/scene";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { CreateLineSystem } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { LINE_PTS, SECTION, SEEDS, sectionAt, streamline, type FlowView } from "./rotorflow";
import { speedColor } from "./flowcolor";

const NA = Math.round((2 * SECTION.half) / SECTION.step) + 1;
const NB = Math.round((SECTION.top + SECTION.bottom) / SECTION.step) + 1;
const N = NA * NB;
const MAX_ROTORS = 8;
/** 카메라가 기체에 이보다 가까우면(FPV 시점) 3D 단면은 숨긴다(m) */
const NEAR = 0.6;

export class FlowSection {
  private root: TransformNode;
  private arrows: Mesh;
  private pos = new Float32Array(N * 7 * 3);
  private col = new Float32Array(N * 7 * 4);
  private lines: LinesMesh;
  private linePos: Float32Array;
  private thrust: { node: TransformNode; shaft: Mesh; head: Mesh; mark: Mesh }[] = [];
  private inv = new Matrix();
  private cam = new Vector3();

  constructor(scene: Scene, anchor: TransformNode) {
    this.root = new TransformNode("flowSection", scene);
    this.root.parent = anchor;

    // 화살표: 몸통 사각형 + 머리 삼각형(점 7개)을 한 메시에
    const idx: number[] = [];
    for (let i = 0; i < N; i++) {
      const p = i * 7;
      idx.push(p, p + 1, p + 2, p, p + 2, p + 3, p + 4, p + 5, p + 6);
    }
    this.arrows = new Mesh("flowArrows", scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.colors = this.col;
    vd.indices = idx;
    vd.applyToMesh(this.arrows, true);
    const mat = new StandardMaterial("flowArrowMat", scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.backFaceCulling = false;
    this.arrows.material = mat;
    this.arrows.parent = this.root;
    this.arrows.isPickable = false;
    this.arrows.alwaysSelectAsActiveMesh = true;

    this.lines = CreateLineSystem(
      "flowLines",
      { lines: SEEDS.map(() => Array.from({ length: LINE_PTS }, () => Vector3.Zero())), updatable: true },
      scene,
    );
    this.lines.color = new Color3(0.75, 0.9, 1.0);
    this.lines.alpha = 0.6;
    this.lines.parent = this.root;
    this.lines.isPickable = false;
    this.lines.alwaysSelectAsActiveMesh = true;
    this.linePos = new Float32Array(SEEDS.length * LINE_PTS * 3);

    // 추력 화살표: 몸통·머리와, 제자리 비행에 필요한 추력 높이의 흰 표시
    const tm = new StandardMaterial("flowThrustMat", scene);
    tm.disableLighting = true;
    tm.emissiveColor = new Color3(0.25, 0.95, 0.5);
    const mm = new StandardMaterial("flowMarkMat", scene);
    mm.disableLighting = true;
    mm.emissiveColor = Color3.White();
    for (let i = 0; i < MAX_ROTORS; i++) {
      const node = new TransformNode(`flowThrust${i}`, scene);
      node.parent = this.root;
      const shaft = CreateCylinder(`flowThrustShaft${i}`, { height: 1, diameter: 1, tessellation: 8 }, scene);
      const head = CreateCylinder(
        `flowThrustHead${i}`,
        { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 10 },
        scene,
      );
      const mark = CreateCylinder(`flowThrustMark${i}`, { height: 1, diameter: 1, tessellation: 12 }, scene);
      shaft.material = tm;
      head.material = tm;
      mark.material = mm;
      for (const m of [shaft, head, mark]) {
        m.parent = node;
        m.isPickable = false;
      }
      this.thrust.push({ node, shaft, head, mark });
    }
    this.root.setEnabled(false);
  }

  hide() {
    this.root.setEnabled(false);
  }

  /** 카메라에서 가장 정면으로 보이는 단면 방위를 고른다. 지금 것(`now`)과 비슷하면 그대로 둔다(깜빡이지 않게) */
  pickAzimuth(rotors: { x: number; y: number }[], now: number, camera: Vector3 | undefined): number {
    const az = rotors.map((r) => Math.atan2(r.x, r.y));
    if (!az.length) return 0;
    if (!camera) return az.includes(now) ? now : az[0];
    this.root.parent!.computeWorldMatrix(true).invertToRef(this.inv);
    Vector3.TransformCoordinatesToRef(camera, this.inv, this.cam);
    const d = Math.hypot(this.cam.x, this.cam.z) || 1;
    // 단면의 법선과 시선이 나란할수록 정면
    const facing = (a: number) => Math.abs((Math.cos(a) * this.cam.x - Math.sin(a) * this.cam.z) / d);
    let best = az.includes(now) ? now : az[0];
    for (const a of az) if (facing(a) > facing(best) + 0.12) best = a;
    return best;
  }

  /** 단면을 그린다. `hubZ` = 기체 원점에서 로터면까지 높이(m) */
  update(v: FlowView, hubZ: number, camera: Vector3 | undefined) {
    const here = (this.root.parent as TransformNode).getAbsolutePosition();
    if (camera && Vector3.Distance(camera, here) < NEAR) {
      this.root.setEnabled(false);
      return;
    }
    this.root.setEnabled(true);
    this.root.position.y = hubZ;
    const { flow, az, R } = v;
    const s = Math.sin(az);
    const c = Math.cos(az);
    const cell = SECTION.step * R;
    // 화살표 길이: 제자리 비행 후류 속도(2v_h)에서 칸을 채운다
    const full = 2 * Math.max(flow.vh, 1);
    const w = cell * 0.07;
    const rgb = { r: 1, g: 1, b: 1 };
    const P = this.pos;
    const C = this.col;
    for (let i = 0; i < NA; i++)
      for (let j = 0; j < NB; j++) {
        const a = -SECTION.half * R + i * cell;
        const b = -SECTION.bottom * R + j * cell;
        const [u, z, sp] = sectionAt(flow, az, a, b);
        const m = Math.hypot(u, z);
        const under = b < -v.height;
        const len = under || m < 1e-3 ? 0 : cell * Math.min(1.15, 0.15 + (m / full) * 0.85);
        const ux = m > 1e-3 ? u / m : 0;
        const uz = m > 1e-3 ? z / m : 1;
        const hl = Math.min(len * 0.45, cell * 0.32);
        const hw = len > 0 ? hl * 0.45 : 0;
        const sw = len > 0 ? w : 0;
        // 화살표 가운데가 격자점에 오게
        const a0 = a - (ux * len) / 2;
        const b0 = b - (uz * len) / 2;
        const a1 = a0 + ux * (len - hl);
        const b1 = b0 + uz * (len - hl);
        let k = (i * NB + j) * 21;
        const put = (pa: number, pb: number) => {
          P[k++] = pa * s;
          P[k++] = pb;
          P[k++] = pa * c;
        };
        put(a0 - uz * sw, b0 + ux * sw);
        put(a0 + uz * sw, b0 - ux * sw);
        put(a1 + uz * sw, b1 - ux * sw);
        put(a1 - uz * sw, b1 + ux * sw);
        put(a1 - uz * hw, b1 + ux * hw);
        put(a1 + uz * hw, b1 - ux * hw);
        put(a0 + ux * len, b0 + uz * len);
        speedColor(sp, rgb);
        let q = (i * NB + j) * 28;
        for (let n = 0; n < 7; n++) {
          C[q++] = rgb.r;
          C[q++] = rgb.g;
          C[q++] = rgb.b;
          C[q++] = 1;
        }
      }
    this.arrows.updateVerticesData(VertexBuffer.PositionKind, P);
    this.arrows.updateVerticesData(VertexBuffer.ColorKind, C);

    let k = 0;
    for (const x of SEEDS) {
      const l = streamline(flow, az, R, x * R, 0, -v.height);
      for (let i = 0; i < LINE_PTS; i++) {
        this.linePos[k++] = l[i * 2] * s;
        this.linePos[k++] = l[i * 2 + 1];
        this.linePos[k++] = l[i * 2] * c;
      }
    }
    this.lines.updateVerticesData(VertexBuffer.PositionKind, this.linePos);

    // 추력: 제자리 비행 추력에서 0.9R 길이
    const unit = 0.9 * R;
    this.thrust.forEach((t, i) => {
      const r = v.rotors[i];
      t.node.setEnabled(!!r);
      if (!r) return;
      const len = Math.max(0.001, (r.thrust / Math.max(1e-3, v.hoverThrust)) * unit);
      const hd = Math.min(len * 0.5, 0.18 * R);
      t.node.position.set(r.x, 0, r.y);
      t.shaft.scaling.set(0.05 * R, len - hd, 0.05 * R);
      t.shaft.position.y = (len - hd) / 2;
      t.head.scaling.set(0.14 * R, hd, 0.14 * R);
      t.head.position.y = len - hd / 2;
      t.mark.scaling.set(0.2 * R, 0.015 * R, 0.2 * R);
      t.mark.position.y = unit;
    });
  }
}
