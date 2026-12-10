// FPV 연습 코스 장면: 게이트(주황·검정 문, 번호), 다음 게이트 강조(초록 + 화살표), 출발 패드.
// 지도는 maps/fpv-*.json(FpvCourse). 게이트 heading_deg 방향으로 지나간다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";
import { makePad } from "./pad";

export interface FpvGate {
  center: [number, number, number];
  heading_deg: number;
  width: number;
  height: number;
}
export interface FpvCourse {
  id: string;
  title: string;
  /** 난이도(입문·초급·중급·고급·내 코스)와 설명 */
  level?: string;
  description?: string;
  /** 깃발 기둥(장애물): [x, y, 반지름, 높이] */
  poles?: [number, number, number, number][];
  pilot: [number, number];
  start: [number, number];
  start_heading_deg?: number;
  laps?: number;
  gates: FpvGate[];
}

export class FpvField {
  readonly root: TransformNode;
  private frames: Mesh[][] = [];
  private arrow: Mesh;
  private normal: StandardMaterial;
  private next: StandardMaterial;

  constructor(
    scene: Scene,
    readonly course: FpvCourse,
    shadows?: ShadowGenerator,
  ) {
    this.root = new TransformNode(`fpv-${course.id}`, scene);
    const mat = (name: string, c: Color3, emissive = 0) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = Color3.Black();
      m.emissiveColor = c.scale(emissive);
      return m;
    };
    this.normal = mat("gateOrange", new Color3(0.98, 0.45, 0.08), 0.15);
    this.next = mat("gateNext", new Color3(0.2, 0.95, 0.35), 0.6);
    const post = mat("gatePost", new Color3(0.15, 0.15, 0.17));

    course.gates.forEach((g, i) => {
      const node = new TransformNode(`gate${i}`, scene);
      node.parent = this.root;
      node.position = enu(g.center[0], g.center[1], 0);
      node.rotation.y = (g.heading_deg * Math.PI) / 180;
      const t = 0.14;
      const W = g.width;
      const H = g.height;
      const cz = g.center[2];
      const parts: Mesh[] = [];
      // 문틀: 위·아래·좌·우(문 안쪽이 통과 영역)
      for (const [w, h, x, y] of [
        [W + 2 * t, t, 0, cz + H / 2 + t / 2],
        [W + 2 * t, t, 0, cz - H / 2 - t / 2],
        [t, H, -(W / 2 + t / 2), cz],
        [t, H, W / 2 + t / 2, cz],
      ] as const) {
        const b = CreateBox(`gateFrame${i}`, { width: w, height: h, depth: t }, scene);
        b.position.set(x, y, 0);
        b.parent = node;
        b.material = this.normal;
        shadows?.addShadowCaster(b, false);
        parts.push(b);
      }
      // 기둥(충돌 장애물과 같은 자리)
      for (const s of [-1, 1]) {
        const p = CreateCylinder(`gatePost${i}`, { diameter: 0.1, height: cz - H / 2 }, scene);
        p.position.set(s * (W / 2 + 0.05), (cz - H / 2) / 2, 0);
        p.parent = node;
        p.material = post;
      }
      // 번호판(문 위)
      const label = CreatePlane(`gateNo${i}`, { width: 0.7, height: 0.5 }, scene);
      label.position.set(0, cz + H / 2 + 0.5, 0);
      label.billboardMode = 7;
      label.parent = node;
      const tex = new DynamicTexture(`gateNoTex${i}`, { width: 128, height: 96 }, scene, false);
      const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.fillStyle = i === 0 ? "#1f6f3a" : "#222";
      ctx.fillRect(0, 0, 128, 96);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 64px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(i === 0 ? "S" : String(i), 64, 52);
      tex.update();
      const lm = new StandardMaterial(`gateNoMat${i}`, scene);
      lm.diffuseTexture = tex;
      lm.emissiveColor = new Color3(0.6, 0.6, 0.6);
      lm.specularColor = Color3.Black();
      label.material = lm;
      this.frames.push(parts);
    });

    // 깃발 기둥(장애물, 충돌 반지름과 같은 굵기): 흰 기둥 + 빨간 띠 + 위 깃발
    const poleM = mat("flagPole", new Color3(0.92, 0.92, 0.92));
    const redM = mat("flagRed", new Color3(0.9, 0.12, 0.12), 0.2);
    (course.poles ?? []).forEach(([x, y, r, h], i) => {
      const pole = CreateCylinder(`flagPole${i}`, { diameter: Math.max(0.05, 2 * r), height: h }, scene);
      pole.position = enu(x, y, h / 2);
      pole.material = poleM;
      pole.parent = this.root;
      shadows?.addShadowCaster(pole, false);
      for (const f of [0.35, 0.65]) {
        const band = CreateCylinder(`flagBand${i}`, { diameter: Math.max(0.06, 2 * r) + 0.01, height: 0.15 }, scene);
        band.position = enu(x, y, h * f);
        band.material = redM;
        band.parent = this.root;
      }
      const flag = CreatePlane(`flag${i}`, { width: 0.6, height: 0.4, sideOrientation: Mesh.DOUBLESIDE }, scene);
      flag.position = enu(x + 0.3, y, h - 0.25);
      flag.material = redM;
      flag.parent = this.root;
    });

    // 출발·착륙 패드(이착륙장). 바닥이 평평하니 1cm만 띄운다(FPV 몸체 높이 3.5cm라 0.1m면 판에 묻힌다)
    makePad(scene, this.root, course.start[0], course.start[1], 0, 1.4, 0.01);
    // 다음 게이트 위 화살표(아래를 가리키는 원뿔)
    this.arrow = CreateCylinder(
      "gateArrow",
      { diameterTop: 0.5, diameterBottom: 0, height: 0.6, tessellation: 4 },
      scene,
    );
    this.arrow.material = this.next;
    this.arrow.parent = this.root;
    this.setNext(0);
  }

  /** 다음 게이트를 초록으로, 위에 화살표 */
  setNext(i: number) {
    this.frames.forEach((parts, k) => parts.forEach((p) => (p.material = k === i ? this.next : this.normal)));
    const g = this.course.gates[i];
    if (g) this.arrow.position = enu(g.center[0], g.center[1], g.center[2] + g.height / 2 + 1.3);
  }

  /** 고스트(내 최고 랩): 반투명 파란 기체. null이면 숨김. z는 기체 중심 높이, heading은 도(북 0, 시계) */
  setGhost(p: { x: number; y: number; z: number; heading: number } | null) {
    if (!p) {
      this.ghost?.setEnabled(false);
      return;
    }
    if (!this.ghost) {
      const g = new TransformNode("ghost", this.root.getScene());
      g.parent = this.root;
      const m = new StandardMaterial("ghostMat", this.root.getScene());
      m.diffuseColor = new Color3(0.3, 0.7, 1);
      m.emissiveColor = new Color3(0.15, 0.45, 0.8);
      m.alpha = 0.45;
      const body = CreateBox("ghostBody", { width: 0.12, height: 0.05, depth: 0.2 }, this.root.getScene());
      body.material = m;
      body.parent = g;
      for (const [x, z] of [
        [0.1, 0.1],
        [-0.1, 0.1],
        [0.1, -0.1],
        [-0.1, -0.1],
      ]) {
        const r = CreateCylinder("ghostProp", { diameter: 0.13, height: 0.01, tessellation: 16 }, this.root.getScene());
        r.position.set(x, 0.03, z);
        r.material = m;
        r.parent = g;
      }
      this.ghost = g;
    }
    this.ghost.setEnabled(true);
    this.ghost.position = enu(p.x, p.y, p.z);
    this.ghost.rotation.y = (p.heading * Math.PI) / 180;
  }
  private ghost: TransformNode | null = null;

  /** 화살표를 돌린다(눈에 띄게) */
  animate(t: number) {
    this.arrow.rotation.y = t * 2;
  }

  dispose() {
    this.root.dispose(false, true);
    this.ghost = null;
  }
}
