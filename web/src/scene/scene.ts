// 3D 화면(Babylon.js). 물리 좌표 ENU(x 오른쪽, y 전방, z 위)를
// Babylon 좌표(왼손, x 오른쪽, y 위, z 전방)로 바꿔 그린다: (x, y, z)ENU → (x, z, y)
// 필요한 모듈만 경로로 가져와 번들 크기를 줄인다(전체 import 시 약 7MB).
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";

const MeshBuilder = { CreateGround, CreateCylinder, CreateBox, CreateTorus, CreatePlane };
import rules from "../../../rules/ts-1jong.json";
import { STATE } from "../sim/protocol";

export type ViewMode = "pilot" | "fpv" | "examiner";

const enu = (x: number, y: number, z = 0) => new Vector3(x, z, y);
const EYE_HEIGHT = 1.6;

type CoursePoints = Record<string, { xy: [number, number]; label: string }>;
const points = rules.course.points as unknown as CoursePoints;

export function coursePoint(name: string): [number, number] {
  return points[name].xy;
}

export class SimScene {
  readonly engine: Engine;
  readonly scene: Scene;
  private drone: TransformNode;
  private cameras: Record<ViewMode, UniversalCamera>;
  private view: ViewMode = "pilot";

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.62, 0.78, 0.93, 1);

    new HemisphericLight("sky", new Vector3(0, 1, 0), this.scene).intensity = 0.75;
    const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, 0.3), this.scene);
    sun.intensity = 0.6;

    this.buildCourse();
    this.drone = this.buildDrone();

    // 일반 조종: 조종자 위치(P)에서 눈높이로 기체를 바라본다
    const [px, py] = coursePoint("P");
    const pilot = new UniversalCamera("pilot", enu(px, py, EYE_HEIGHT), this.scene);
    // FPV: 기체 앞쪽에 고정, 약간 아래를 본다
    const fpv = new UniversalCamera("fpv", new Vector3(0, 0.15, 0.9), this.scene);
    fpv.parent = this.drone;
    fpv.rotation.x = (10 * Math.PI) / 180;
    // 외부 시험감독관: 조종자 옆 1m 이내(표준서), 조금 뒤에서 넓게 본다
    const off = rules.course.examiner_offset_from_p_m;
    const examiner = new UniversalCamera("examiner", enu(px + off, py - 0.8, 1.7), this.scene);
    examiner.fov = 1.1;
    this.cameras = { pilot, fpv, examiner };
    for (const c of Object.values(this.cameras)) {
      c.minZ = 0.05;
      c.inputs.clear(); // 마우스로 시점이 흔들리지 않게 한다. 줌은 setZoom으로만.
    }

    this.setView("pilot");

    this.scene.onBeforeRenderObservable.add(() => {
      if (this.view !== "fpv") this.cameras[this.view].setTarget(this.drone.position);
    });
  }

  setView(v: ViewMode) {
    this.view = v;
    this.scene.activeCamera = this.cameras[v];
  }

  /** 줌: 시야각을 바꾼다. factor > 1 이면 확대 */
  zoom(factor: number) {
    const c = this.cameras[this.view];
    c.fov = Math.min(1.4, Math.max(0.15, c.fov / factor));
  }

  applyState(s: Float64Array) {
    this.drone.position.copyFrom(enu(s[STATE.x], s[STATE.y], s[STATE.z]));
    // 좌표축 교환(x,y,z → x,z,y)은 손잡이 방향을 바꾸므로 벡터부 부호를 뒤집는다
    this.drone.rotationQuaternion = new Quaternion(-s[STATE.qx], -s[STATE.qz], -s[STATE.qy], s[STATE.qw]);
  }

  run() {
    this.engine.runRenderLoop(() => this.scene.render());
  }

  resize() {
    this.engine.resize();
  }

  dispose() {
    this.engine.dispose();
  }

  private mat(name: string, color: Color3, emissive = false) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = color;
    m.specularColor = Color3.Black();
    if (emissive) m.emissiveColor = color.scale(0.6);
    return m;
  }

  private buildCourse() {
    const [w, l] = rules.course.field_m;
    // 실기시험장 35m × 80m. 조종자(P) 뒤 7.5m부터 시작한다고 가정(도면 판독, 검수 필요)
    const [, py] = coursePoint("P");
    const fieldStartY = py - 7.5;
    const field = MeshBuilder.CreateGround("field", { width: w, height: l }, this.scene);
    field.position = enu(0, fieldStartY + l / 2, 0);
    field.material = this.mat("grass", new Color3(0.36, 0.55, 0.27));

    const around = MeshBuilder.CreateGround("around", { width: 400, height: 400 }, this.scene);
    around.position = enu(0, 10, -0.02);
    around.material = this.mat("ground", new Color3(0.47, 0.5, 0.36));

    const line = this.mat("line", new Color3(0.95, 0.95, 0.95));
    // A–E 직선 경로
    const [ax, ay] = coursePoint("A");
    const [, ey] = coursePoint("E");
    const path = MeshBuilder.CreateGround("pathAE", { width: 0.1, height: ey - ay }, this.scene);
    path.position = enu(ax, (ay + ey) / 2, 0.01);
    path.material = line;
    // 원주비행 반경 7.5m
    const r = rules.tolerances.circle_radius_m;
    const ring = MeshBuilder.CreateTorus("ring", { diameter: 2 * r, thickness: 0.08, tessellation: 96 }, this.scene);
    ring.position = enu(ax, ay, 0.01);
    ring.scaling.y = 0.05;
    ring.material = line;

    // 이착륙장(H)·비상착륙장(F): 2m × 2m
    const pad = rules.course.landing_pad_m;
    for (const [name, color] of [
      ["H", new Color3(0.9, 0.9, 0.9)],
      ["F_right", new Color3(0.95, 0.75, 0.2)],
      ["F_left", new Color3(0.95, 0.75, 0.2)],
    ] as const) {
      const [x, y] = coursePoint(name);
      const p = MeshBuilder.CreateGround(`pad-${name}`, { width: pad, height: pad }, this.scene);
      p.position = enu(x, y, 0.02);
      p.material = this.mat(`pad-${name}`, color);
    }

    // 조종자 위치(P): 사람이 서는 자리라 기둥 대신 바닥 표시만 둔다
    const [ppx, ppy] = coursePoint("P");
    const pMark = MeshBuilder.CreateGround("pad-P", { width: 1, height: 1 }, this.scene);
    pMark.position = enu(ppx, ppy, 0.02);
    pMark.material = this.mat("pad-P", new Color3(0.2, 0.4, 0.85));

    // 지점 표지(A~E)
    for (const name of ["A", "B", "C", "D", "E"]) {
      const [x, y] = coursePoint(name);
      const pole = MeshBuilder.CreateCylinder(`pole-${name}`, { height: 1.2, diameter: 0.06 }, this.scene);
      pole.position = enu(x, y, 0.6);
      pole.material = this.mat(`pole-${name}`, new Color3(0.85, 0.2, 0.2));
      this.label(name, enu(x, y, 1.6));
    }
  }

  private label(text: string, at: Vector3) {
    const tex = new DynamicTexture(`lbl-${text}`, { width: 128, height: 128 }, this.scene);
    tex.hasAlpha = true;
    tex.drawText(text, null, 96, "bold 88px sans-serif", "#ffffff", "transparent", true);
    const m = new StandardMaterial(`lblm-${text}`, this.scene);
    m.diffuseTexture = tex;
    m.emissiveColor = Color3.White();
    m.disableLighting = true;
    m.useAlphaFromDiffuseTexture = true;
    const plane = MeshBuilder.CreatePlane(`lblp-${text}`, { size: 0.8 }, this.scene);
    plane.position = at;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.material = m;
  }

  /** 헥사콥터 형상(임시). 기체 원점 = 질량 중심, 앞쪽(+z)에 빨간 표시 */
  private buildDrone(): TransformNode {
    const root = new TransformNode("drone", this.scene);
    root.rotationQuaternion = Quaternion.Identity();
    const body = MeshBuilder.CreateBox("body", { width: 0.5, height: 0.25, depth: 0.5 }, this.scene);
    body.parent = root;
    body.material = this.mat("body", new Color3(0.15, 0.15, 0.17));
    const tank = MeshBuilder.CreateCylinder("tank", { height: 0.35, diameter: 0.45 }, this.scene);
    tank.parent = root;
    tank.position.y = -0.3;
    tank.material = this.mat("tank", new Color3(0.85, 0.85, 0.85));

    const arm = this.mat("arm", new Color3(0.2, 0.2, 0.22));
    const prop = this.mat("prop", new Color3(0.1, 0.1, 0.1));
    const armLen = 0.75;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      const dir = new Vector3(Math.sin(a), 0, Math.cos(a));
      const am = MeshBuilder.CreateCylinder(`arm${i}`, { height: armLen, diameter: 0.05 }, this.scene);
      am.parent = root;
      am.rotation.x = Math.PI / 2;
      am.rotation.y = a;
      am.position = dir.scale(armLen / 2);
      am.material = arm;
      const disc = MeshBuilder.CreateCylinder(`prop${i}`, { height: 0.01, diameter: 0.9 }, this.scene);
      disc.parent = root;
      disc.position = dir.scale(armLen).add(new Vector3(0, 0.08, 0));
      disc.material = prop;
      disc.visibility = 0.35;
    }
    const nose = MeshBuilder.CreateBox("nose", { width: 0.12, height: 0.06, depth: 0.25 }, this.scene);
    nose.parent = root;
    nose.position = new Vector3(0, 0.1, 0.35);
    nose.material = this.mat("nose", new Color3(0.9, 0.1, 0.1), true);

    const skid = this.mat("skid", new Color3(0.3, 0.3, 0.3));
    for (const x of [-0.35, 0.35]) {
      const s = MeshBuilder.CreateCylinder(`skid${x}`, { height: 0.9, diameter: 0.04 }, this.scene);
      s.parent = root;
      s.rotation.x = Math.PI / 2;
      s.position = new Vector3(x, -0.5, 0);
      s.material = skid;
    }
    return root;
  }
}
