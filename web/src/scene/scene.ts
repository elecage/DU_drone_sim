// 3D 화면(Babylon.js). 물리 좌표 ENU(x 오른쪽, y 전방, z 위)를
// Babylon 좌표(왼손, x 오른쪽, y 위, z 전방)로 바꿔 그린다: (x, y, z)ENU → (x, z, y)
// 필요한 모듈만 경로로 가져와 번들 크기를 줄인다(전체 import 시 약 7MB).
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import "@babylonjs/core/Particles/particleSystemComponent";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import "@babylonjs/core/Cameras/Inputs/arcRotateCameraPointersInput";
import { HighlightLayer } from "@babylonjs/core/Layers/highlightLayer";
import "@babylonjs/core/Layers/effectLayerSceneComponent";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import rules from "../../../rules/ts-1jong.json";
import { MAX_MOTORS, STATE, type AirframeInfo, type CourseSegment } from "../sim/protocol";
import { Course, coursePoint, enu } from "./course";
import { DroneModel } from "./drone";
import { PathOverlay } from "./paths";
import { Debris } from "./debris";
import { washAt, type WashSource } from "./downwash";
import { WindViz } from "./windviz";
import { FlowSection } from "./flowsection";
import { RotorFlow, type FlowView, type Vec3 } from "./rotorflow";
import { DroneSound } from "./sound";
import { SprayField, type SprayMap } from "./sprayfield";
import { FpvField, type FpvCourse } from "./fpvfield";
import { FpvDroneModel } from "./fpvdrone";
import { BuiltDroneModel, type BuildVisual } from "./builtdrone";
import { QuadDroneModel } from "./quaddrone";
import { FLOW_LAYER, HEAT_LAYER, OVERLAY_LAYER, SearchField, type SearchMap } from "./searchfield";
import { InspectField, type InspectMap } from "./inspectfield";
import { ReconField, floorAt, type ReconMap } from "./reconfield";
import { CityField } from "./cityfield";
import { Backdrop, type BackdropSpec } from "./backdrop";
import { heightAt, type TerrainInfo } from "./terrainview";
import type { CityMap } from "../scenario/cityGen";
import { BlackAndWhitePostProcess } from "@babylonjs/core/PostProcesses/blackAndWhitePostProcess";

export { coursePoint };
/** 비행 중 시점: 일반 조종·FPV·시험감독관. 리플레이 분석에는 추적·위·옆 시점이 더 있다 */
export type ViewMode = "pilot" | "fpv" | "examiner" | "chase" | "top" | "side";

/** 4분할 화면의 배치(왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래) */
export const SPLIT_VIEWS: ViewMode[] = ["pilot", "chase", "top", "side"];
const SPLIT_PORTS = [
  new Viewport(0, 0.5, 0.5, 0.5),
  new Viewport(0.5, 0.5, 0.5, 0.5),
  new Viewport(0, 0, 0.5, 0.5),
  new Viewport(0.5, 0, 0.5, 0.5),
];
const FULL = new Viewport(0, 0, 1, 1);
/** FPV 조종기 화면 바깥 바탕 */
const FRAME_BG = new Color4(0.055, 0.063, 0.071, 1);

/** 조종자·감독관 키(m). 눈높이는 정수리보다 약 11cm 아래 */
const PERSON_HEIGHT = 1.75;
const EYE_HEIGHT = PERSON_HEIGHT - 0.11;
/** 평소 시선: 수평보다 약간 아래(지평선과 이착륙장이 함께 보이게) */
const HEAD_REST_PITCH = (-4 * Math.PI) / 180;
/** 기체가 화면 세로 시야의 이 비율보다 위·아래로 벗어나면 고개를 든다(눈으로 먼저 따라가는 범위) */
const HEAD_EYE_MARGIN = 0.15;
/** 고개가 따라가는 시간 상수(s) */
const HEAD_TAU = 0.3;

/** 사람이 서서 기체를 보는 시점: 좌우는 기체 쪽으로 돌리고, 위아래는 기체가 시야 위쪽에 닿을 때만 고개를 든다 */
class Head {
  yaw = 0;
  pitch = HEAD_REST_PITCH;
  private ready = false;

  update(cam: UniversalCamera, target: Vector3, dt: number) {
    const d = target.subtract(cam.position);
    const yawT = Math.atan2(d.x, d.z);
    const elev = Math.atan2(d.y, Math.hypot(d.x, d.z));
    const m = HEAD_EYE_MARGIN * cam.fov;
    const pitchT = Math.min(elev + m, Math.max(elev - m, HEAD_REST_PITCH));
    if (!this.ready) {
      this.yaw = yawT;
      this.pitch = pitchT;
      this.ready = true;
    }
    const k = 1 - Math.exp(-dt / HEAD_TAU);
    this.yaw += Math.atan2(Math.sin(yawT - this.yaw), Math.cos(yawT - this.yaw)) * k;
    this.pitch += (pitchT - this.pitch) * k;
    // Babylon: rotation.x 가 +이면 아래를 본다
    cam.rotation.set(-this.pitch, this.yaw, 0);
  }
}

const GLOW = new Color3(1, 0.78, 0.15);

interface InspectPart {
  part: string;
  match: (name: string, rotor: number) => boolean;
  /** 카메라가 있을 쪽(기체 좌표: x 오른쪽, y 위, z 기수) */
  dir: Vector3;
  /** 위에서 내려다보는 정도(0 = 바로 위, π/2 = 수평) */
  beta: number;
  /** 부위 크기 × scale 만큼 떨어져서 본다 */
  scale: number;
  minRadius: number;
  glow: boolean;
}
const has = (re: RegExp) => (n: string) => re.test(n);
const part = (p: InspectPart): [string, InspectPart] => [p.part, p];
const INSPECT_PARTS: Record<string, InspectPart> = Object.fromEntries([
  part({
    part: "area",
    match: () => false,
    dir: new Vector3(0.3, 0, -1),
    beta: 1.15,
    scale: 1,
    minRadius: 9,
    glow: false,
  }),
  part({
    part: "overview",
    match: () => true,
    dir: new Vector3(0.6, 0, -1),
    beta: 1.05,
    scale: 1.3,
    minRadius: 2.4,
    glow: false,
  }),
  part({
    part: "frame",
    match: has(/^(plateTop|plateBottom|canopy|stripe|joint\d+)$/),
    dir: new Vector3(0.5, 0, 1),
    beta: 0.85,
    scale: 1.6,
    minRadius: 1.1,
    glow: true,
  }),
  part({
    part: "rotor",
    match: (n, i) =>
      new RegExp(`^(arm|joint|clamp|motorBase|bell|bellMark|hub|spinner|nozzlePipe|nozzle)${i}$|^blade${i}-\\d+$`).test(
        n,
      ),
    dir: new Vector3(0, 0, 1),
    beta: 0.9,
    scale: 1,
    minRadius: 1.25,
    glow: true,
  }),
  part({
    part: "rotors",
    match: has(/^(arm|joint|clamp|motorBase|bell|bellMark|hub|spinner)\d+$|^blade\d+-\d+$/),
    dir: new Vector3(0.5, 0, -1),
    beta: 0.7,
    scale: 1.05,
    minRadius: 2.2,
    glow: true,
  }),
  part({
    part: "wiring",
    match: has(/^(arm|joint|clamp)\d+$/),
    dir: new Vector3(-0.6, 0, 1),
    beta: 0.7,
    scale: 1.05,
    minRadius: 1.6,
    glow: true,
  }),
  part({
    part: "gear",
    match: has(/^(leg|foot|skid|skidCap|brace)/),
    dir: new Vector3(1, 0, 0.35),
    beta: 1.42,
    scale: 1.5,
    minRadius: 1.4,
    glow: true,
  }),
  part({
    part: "tank",
    match: has(/^(tank|tankBottom|tankCap|tankCapStrap|tankSpill|pump|radar|nozzle\d+)$/),
    dir: new Vector3(-0.5, 0, 1),
    beta: 1.35,
    scale: 1.0,
    minRadius: 0.85,
    glow: true,
  }),
  part({
    part: "battery",
    match: has(/^(battery|battLabel|battHandle)$/),
    dir: new Vector3(0.6, 0, -1),
    beta: 0.8,
    scale: 3.2,
    minRadius: 0.75,
    glow: true,
  }),
  part({
    part: "gps",
    match: has(/^(gpsMast|gpsPuck)/),
    dir: new Vector3(-0.4, 0, -1),
    beta: 0.9,
    scale: 3,
    minRadius: 0.75,
    glow: true,
  }),
]);

/** 메시들의 월드 경계 상자 중심과 대각선 길이 */
function bounds(meshes: AbstractMesh[]) {
  let min = new Vector3(Infinity, Infinity, Infinity);
  let max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const m of meshes) {
    m.computeWorldMatrix(true);
    const b = m.getBoundingInfo().boundingBox;
    min = Vector3.Minimize(min, b.minimumWorld);
    max = Vector3.Maximize(max, b.maximumWorld);
  }
  return { center: min.add(max).scale(0.5), size: max.subtract(min).length() };
}

export class SimScene {
  readonly engine: Engine;
  readonly scene: Scene;
  private anchor: TransformNode;
  private drone: DroneModel | FpvDroneModel | QuadDroneModel | BuiltDroneModel | null = null;
  private course: Course;
  private paths: PathOverlay | null = null;
  private shadows: ShadowGenerator;
  private cameras: Record<ViewMode, UniversalCamera>;
  private view: ViewMode = "pilot";
  private split = false;
  /** 리플레이 중에는 실시간 궤적을 쌓지 않는다 */
  replayMode = false;
  private chaseHeading = 0;
  private heads = { pilot: new Head(), examiner: new Head() };
  private lastRender = performance.now();
  private latest: Float64Array | null = null;
  private airframe: AirframeInfo | null = null;
  private debris: Debris;
  /** 바람 보기: 바람 줄기·화살표(☼ 화면 표시 → 바람) */
  private windViz: WindViz;
  /** 기체 소리 */
  readonly sound = new DroneSound(MAX_MOTORS);
  /** 마지막으로 본 충돌·파손 사건 수(늘어나면 파편을 뿌린다, 줄면 리셋) */
  private damageSeen = 0;
  // 기체 점검(근접 보기): 마우스·손가락으로 돌려 보는 카메라와 점검 부위 강조
  private inspectCam: ArcRotateCamera;
  private inspecting = false;
  private inspectGoal: { target: Vector3; alpha: number; beta: number; radius: number; t: number } | null = null;
  private highlight: HighlightLayer | null = null;
  /** 기체를 화면 왼쪽으로 옮겨 보여 줄 비율(오른쪽에 점검표가 붙어 있을 때, 화면 너비 대비) */
  private inspectShift = 0;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.62, 0.78, 0.93, 1);
    this.scene.ambientColor = new Color3(0.25, 0.25, 0.25);

    const sky = new HemisphericLight("sky", new Vector3(0, 1, 0), this.scene);
    sky.intensity = 0.7;
    sky.groundColor = new Color3(0.35, 0.38, 0.3);
    const sun = new DirectionalLight("sun", new Vector3(-0.35, -1, 0.45), this.scene);
    sun.position = new Vector3(20, 60, -30);
    sun.intensity = 0.75;
    this.sky = sky;
    this.sun = sun;
    // 그림자: 지면에 비친 기체 그림자는 고도·위치를 가늠하는 가장 중요한 단서다
    this.shadows = new ShadowGenerator(2048, sun);
    this.shadows.useBlurExponentialShadowMap = true;
    this.shadows.blurKernel = 16;
    this.shadows.setDarkness(0.35);

    this.course = new Course(this.scene);
    this.debris = new Debris(this.scene);
    this.windViz = new WindViz(this.scene);
    const [hx, hy] = coursePoint("H");
    this.anchor = new TransformNode("droneAnchor", this.scene);
    this.anchor.position = enu(hx, hy, 0.5);
    this.anchor.rotationQuaternion = Quaternion.Identity();

    // 일반 조종: 조종자 위치(P)에서 눈높이로 기체를 바라본다
    const [px, py] = coursePoint("P");
    const pilot = new UniversalCamera("pilot", enu(px, py, EYE_HEIGHT), this.scene);
    // FPV: 기체 앞쪽 카메라 위치에 고정, 약간 아래를 본다
    const fpv = new UniversalCamera("fpv", new Vector3(0, 0.08, 0.34), this.scene);
    fpv.parent = this.anchor;
    fpv.rotation.x = (12 * Math.PI) / 180;
    fpv.fov = 1.2;
    // 외부 시험감독관: 조종자 옆 1m 이내(표준서), 조금 뒤에서 넓게 본다
    const off = rules.course.examiner_offset_from_p_m;
    const examiner = new UniversalCamera("examiner", enu(px + off, py - 0.8, EYE_HEIGHT), this.scene);
    examiner.fov = 1.1;
    // 분석용: 기체 뒤를 따라가는 추적, 바로 위에서 내려다보기(위 = 전방), 오른쪽 옆에서 보기(고도 변화)
    const chase = new UniversalCamera("chase", new Vector3(0, 3, -10), this.scene);
    chase.fov = 0.9;
    const top = new UniversalCamera("top", new Vector3(0, 25, 0), this.scene);
    top.fov = 0.8;
    const side = new UniversalCamera("side", new Vector3(14, 3, 0), this.scene);
    side.fov = 0.8;
    this.cameras = { pilot, fpv, examiner, chase, top, side };
    fpv.layerMask = 0x0fffffff & ~FLOW_LAYER;
    for (const c of Object.values(this.cameras)) {
      c.minZ = 0.05;
      c.inputs.clear(); // 마우스로 시점이 흔들리지 않게 한다. 줌은 setZoom으로만.
    }
    // 기체 점검: 기체 둘레를 도는 카메라. 끌어서 돌리고, 휠·+/−·두 손가락으로 거리 조절(zoom)
    this.inspectCam = new ArcRotateCamera("inspect", -Math.PI / 2, 1.1, 2.5, this.anchor.position.clone(), this.scene);
    this.inspectCam.minZ = 0.02;
    this.inspectCam.fov = 0.8;
    this.inspectCam.lowerRadiusLimit = 0.35;
    this.inspectCam.upperRadiusLimit = 12;
    this.inspectCam.lowerBetaLimit = 0.08;
    this.inspectCam.inputs.clear();
    this.inspectCam.inputs.addPointers();
    this.inspectCam.panningSensibility = 0;
    this.inspectCam.pinchPrecision = 120;
    this.setView("pilot");
    // 원경 배경(시험장 둘레 들·마을·산)
    this.examBackdrop();

    this.scene.onBeforeRenderObservable.add(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.lastRender) / 1000);
      this.lastRender = now;
      const s = this.latest;
      if (s) {
        const wash = this.washSource(s);
        const wx = s[STATE.windX];
        const wy = s[STATE.windY];
        const wz = s[STATE.windZ];
        const air = (x: number, y: number, z: number): [number, number, number] => {
          if (!wash) return [wx, wy, wz];
          const [a, b, c] = washAt(wash, x, y, z);
          return [wx + a, wy + b, wz + c];
        };
        this.course.update(air, dt, this.scene.activeCamera?.globalPosition);
        this.drone?.update(
          s.subarray(STATE.motorRpm0, STATE.motorRpm0 + MAX_MOTORS),
          s[STATE.armed] > 0.5,
          dt,
          s.subarray(STATE.propHealth0, STATE.propHealth0 + MAX_MOTORS),
        );
        this.updateSound(s);
        if (!this.replayMode)
          this.paths?.update(s[STATE.x], s[STATE.y], s[STATE.z], s[STATE.skidAlt] > 0.3, s[STATE.demoT]);
      }
      this.debris.update(dt);
      this.updateCameras(s, dt);
      if (this.inspecting) this.updateInspect(dt);
    });
  }

  /** 바람 보기 켜기·끄기(기체 둘레 바람 줄기·하강풍, 기체 위 바람 화살표) */
  setWindVisible(on: boolean) {
    this.windViz.setVisible(on);
  }

  /** 로터 흐름 단면(3D·확대 창) 켜기·끄기 */
  setFlowVisible(on: boolean) {
    this.flowOn = on;
    if (on) this.flowSection ??= new FlowSection(this.scene, this.anchor);
    else {
      this.flowSection?.hide();
      this.flowNow = null;
    }
  }
  /** 지금 로터 흐름(확대 단면 창이 그린다). 꺼져 있거나 로터가 멈췄으면 null */
  get flowView(): FlowView | null {
    return this.flowNow;
  }

  /** 시뮬레이터가 기체 제원·모터 배치·기준 경로를 알려 주면 기체와 경로를 만든다 */
  /** 현재 모터 회전수로 본 로터 하강풍 원천 */
  private washSource(s: Float64Array): WashSource | null {
    const a = this.airframe;
    if (!a) return null;
    let thrust = 0;
    for (let i = 0; i < a.rotors.count; i++) {
      const r = s[STATE.motorRpm0 + i] / a.rotors.max_rpm;
      thrust += a.rotors.max_thrust_n * r * r;
    }
    const pr = a.rotors.prop_diameter_m / 2;
    return {
      x: s[STATE.x],
      y: s[STATE.y],
      z: s[STATE.z] + a.rotor_height_m,
      thrust,
      diskArea: a.rotors.count * Math.PI * pr * pr,
      radius: a.rotors.arm_length_m + pr,
    };
  }

  setup(airframe: AirframeInfo, motorLayout: number[], refPath: Float32Array, segments: CourseSegment[]) {
    this.setAirframe(airframe, motorLayout);
    this.paths = new PathOverlay(this.scene, airframe.skid_height_m);
    this.paths.setReference(refPath, segments, rules.tolerances.position_radius_m, rules.tolerances.altitude_band_m);
  }

  get overlay() {
    return this.paths;
  }

  /** 기체 모양을 바꾼다(방제기 ↔ FPV 쿼드). FPV 카메라 위치도 기체에 맞춘다 */
  setAirframe(airframe: AirframeInfo, motorLayout: number[]) {
    this.drone?.root.dispose(false, true);
    this.airframe = airframe;
    this.motorXY = Array.from({ length: airframe.rotors.count }, (_, i) => [
      motorLayout[i * 3],
      motorLayout[i * 3 + 1],
    ]);
    const style = (airframe as { style?: string }).style;
    const fpv = style === "fpv";
    // 드론 조립으로 만든 기체: 고른 부품 치수로 짓는다
    const build = (airframe as { build?: BuildVisual }).build;
    this.drone = build
      ? new BuiltDroneModel(this.scene, airframe, motorLayout, build)
      : fpv
        ? new FpvDroneModel(this.scene, airframe, motorLayout)
        : style === "quad"
          ? new QuadDroneModel(this.scene, airframe, motorLayout)
          : new DroneModel(this.scene, airframe, motorLayout);
    this.drone.root.parent = this.anchor;
    this.drone.root.setEnabled(this.split || this.view !== "fpv");
    for (const m of this.drone.meshes) this.shadows.addShadowCaster(m, false);
    const cam = this.cameras.fpv;
    cam.position.set(0, fpv ? 0.03 : 0.08, fpv ? 0.08 : style === "quad" ? 0.1 : 0.34);
    this.setFpvCamera(fpv ? 25 : -12, fpv ? 1.75 : 1.2);
  }

  /** FPV 카메라: 위로 든 각(도, 앞으로 날 때 기체가 숙여져도 앞이 보이게)과 시야각(라디안, 세로) */
  setFpvCamera(upTiltDeg: number, fov: number) {
    this.cameras.fpv.rotation.x = (-upTiltDeg * Math.PI) / 180;
    this.cameras.fpv.fov = fov;
  }

  // ── 수색·구조: 짐벌 카메라 보조 화면(오른쪽 아래) ──
  private searchField: SearchField | null = null;
  private gimbal: UniversalCamera | null = null;
  private gimbalPitch = 45;
  private thermal: BlackAndWhitePostProcess | null = null;
  /** 보조 화면 자리(화면 비율, 아래에서): App의 화면 틀(.gimbal-frame)과 같게 */
  static readonly PIP = new Viewport(0.69, 0.1, 0.3, 0.32);
  get search() {
    return this.searchField;
  }
  enterSearch(map: SearchMap) {
    this.leaveFields();
    this.course.setExamVisible(false);
    this.course.placeWindsock(map.pilot[0] - 4, map.pilot[1] + 2);
    this.searchField = new SearchField(this.scene, map, this.shadows);
    // 지형이면 지형을 받은 뒤(terrainBackdrop) 배경을 깐다
    if (!map.terrain) this.examBackdrop();
    else this.setBackdrop(null);
    // 지형(산림·해안·갯벌·강)이면 평평한 바닥을 숨기고 지형을 그린다(setTerrain)
    this.course.setBaseGroundVisible(!map.terrain);
    this.placeObservers(map.pilot[0], map.pilot[1]);
    this.openGimbal();
  }
  exitSearch() {
    if (!this.searchField) return;
    this.setEnvironment({ night: false, fog: 0, rain: 0, spotlight: false });
    this.searchField.dispose();
    this.searchField = null;
    this.closeGimbal();
    this.backToExam();
  }

  // ── 순찰·감시(짐벌 보조 화면을 함께 쓴다) ──
  private reconField: ReconField | CityField | null = null;
  get recon() {
    return this.reconField;
  }
  enterRecon(map: ReconMap) {
    this.leaveFields();
    this.course.setExamVisible(false);
    // 풍향등은 조종자 곁(옥상이면 옥상 위)
    this.course.placeWindsock(
      map.pilot[0] - 4,
      map.pilot[1] + 2,
      floorAt(map.buildings, map.pilot[0] - 4, map.pilot[1] + 2, map.footprints),
    );
    this.reconField =
      "city" in map
        ? new CityField(this.scene, map as CityMap, this.shadows)
        : new ReconField(this.scene, map, this.shadows);
    // 배경: 시가지면 밖으로도 길·건물이 이어지고(시험장 풀밭 바닥은 숨김), 그 뒤에 산
    if ("city" in map) {
      const c = (map as CityMap).city;
      const uniq = (v: number[]) => [...new Set(v.map((x) => Math.round(x * 10) / 10))];
      this.course.setBaseGroundVisible(false);
      const real = (map as CityMap).real;
      // 실제 지형 바탕 지도(송도 등): 지도 범위 밖으로 고층 주거 단지 블록이 이어진다(배경 그림, 실제 모양 아님)
      if (real) {
        const [x0, y0, x1, y1] = real.rect;
        const xs: number[] = [];
        const ys: number[] = [];
        for (let x = x0 - 2; x <= x1 + 2; x += 160) xs.push(Math.round(x));
        for (let y = y0 - 2; y <= y1 + 2; y += 140) ys.push(Math.round(y));
        this.setBackdrop({ kind: "city", rect: [x0, y0, x1, y1], edgeZ: 0, city: { xs, ys, district: "residential" } });
      } else
        this.setBackdrop({
          kind: "city",
          rect: [-120, -27, 120, 203],
          edgeZ: 0,
          city: {
            xs: uniq(c.junctions.map((j) => j[0])),
            ys: uniq(c.junctions.map((j) => j[1])),
            district: (map as CityMap).district,
          },
        });
    } else this.examBackdrop();
    this.groundAt = (x, y) => floorAt(map.buildings, x, y, map.footprints);
    // 조종자는 이착륙장과 같은 바닥(옥상이면 옥상)에 선다
    this.placeObservers(map.pilot[0], map.pilot[1], floorAt(map.buildings, map.pilot[0], map.pilot[1], map.footprints));
    this.openGimbal();
  }
  exitRecon() {
    if (!this.reconField) return;
    this.reconField.dispose();
    this.reconField = null;
    this.closeGimbal();
    this.backToExam();
  }

  // ── 시설물 점검(교량·고층건물, 짐벌 보조 화면을 함께 쓴다) ──
  private inspectField: InspectField | null = null;
  get inspectSite() {
    return this.inspectField;
  }
  enterInspect(map: InspectMap) {
    this.leaveFields();
    this.course.setExamVisible(false);
    this.course.placeWindsock(map.pilot[0] - 4, map.pilot[1] + 2);
    this.inspectField = new InspectField(this.scene, map, this.shadows);
    this.examBackdrop();
    this.placeObservers(map.pilot[0], map.pilot[1]);
    this.openGimbal();
  }
  exitInspect() {
    if (!this.inspectField) return;
    this.inspectField.dispose();
    this.inspectField = null;
    this.closeGimbal();
    this.backToExam();
  }

  // ── 원경 배경 ──
  private backdrop: Backdrop | null = null;
  /** 배경을 바꾼다(null이면 없앤다) */
  setBackdrop(spec: BackdropSpec | null) {
    this.groundAt = null;
    this.backdrop?.dispose();
    this.backdrop = spec ? new Backdrop(this.scene, spec) : null;
  }
  /** 평평한 연습장(시험장 바닥 400m × 400m) 둘레의 들·마을·산 */
  private examBackdrop() {
    this.setBackdrop({ kind: "rural", rect: [-200, -190, 200, 210], edgeZ: -0.02 });
  }
  /** 지형 연습장(산림·해안·갯벌·강): 지형 가장자리를 이어 받아 산·바다·섬·강줄기 */
  private groundAt: ((x: number, y: number) => number) | null = null;
  terrainBackdrop(info: TerrainInfo, heights: Float32Array) {
    const kind = info.kind === "coast" || info.kind === "tidal" || info.kind === "river" ? info.kind : "forest";
    this.setBackdrop({
      kind,
      rect: [info.x0, info.y0, info.x0 + info.nx * info.cell, info.y0 + info.ny * info.cell],
      step: info.cell,
      edge: (x, y) => heightAt(info, heights, x, y),
      waterLevel: info.water?.level0,
    });
    this.groundAt = (x, y) => Math.max(heightAt(info, heights, x, y), info.water?.level0 ?? -Infinity);
  }

  /** 다른 연습장을 모두 정리한다(시험장으로 돌리지는 않음) */
  private leaveFields() {
    this.exitSearch();
    this.exitRecon();
    this.exitInspect();
    this.exitFpv();
    this.exitSpray();
  }
  private backToExam() {
    this.course.setExamVisible(true);
    this.course.setBaseGroundVisible(true);
    this.examBackdrop();
    this.course.placeWindsock(6, 18);
    const [px, py] = coursePoint("P");
    this.placeObservers(px, py);
  }
  private openGimbal() {
    const cam = new UniversalCamera("gimbal", new Vector3(0, 0, 0), this.scene);
    cam.minZ = 0.1;
    cam.inputs.clear();
    cam.viewport = this.pip;
    cam.layerMask = 0x0fffffff & ~OVERLAY_LAYER & ~FLOW_LAYER;
    this.gimbal = cam;
    this.setGimbal(45, 1);
    this.applyCameras();
  }
  /** 짐벌 보조 화면 자리(다른 창을 피해 옮김) */
  private pip = SimScene.PIP;
  private gimbalShown = true;
  setGimbalViewport(x: number, y: number, w: number, h: number) {
    const p = this.pip;
    if (p.x === x && p.y === y && p.width === w && p.height === h) return;
    this.pip = new Viewport(x, y, w, h);
    if (this.gimbal) this.gimbal.viewport = this.pip;
  }
  /** 짐벌 보조 화면 보이기/숨기기(관찰 판정은 그대로) */
  setGimbalShown(on: boolean) {
    this.gimbalShown = on;
    this.applyCameras();
  }
  private closeGimbal() {
    this.thermal?.dispose();
    this.thermal = null;
    this.gimbal?.dispose();
    this.gimbal = null;
    this.applyCameras();
  }
  /** 짐벌: 아래로 든 각(도), 줌(세로 화각 60° ÷ 줌) */
  setGimbal(pitchDeg: number, zoom: number) {
    this.gimbalPitch = pitchDeg;
    if (this.gimbal) this.gimbal.fov = ((60 / Math.max(1, zoom)) * Math.PI) / 180;
  }
  /** 열화상: 흑백 + 사람 열 덩어리만 하얗게(보조 화면만) */
  setThermal(on: boolean) {
    const cam = this.gimbal;
    if (!cam) return;
    if (on && !this.thermal) this.thermal = new BlackAndWhitePostProcess("thermal", 1.0, cam);
    if (!on && this.thermal) {
      this.thermal.dispose(cam);
      this.thermal = null;
    }
    cam.layerMask = (on ? 0x0fffffff | HEAT_LAYER : 0x0fffffff) & ~OVERLAY_LAYER & ~FLOW_LAYER;
  }
  // ── 환경: 밤·안개·비, 탐조등 ──
  private sky!: HemisphericLight;
  private sun!: DirectionalLight;
  /** 지금 환경(밤이면 기체 불빛 등을 켤 때 참고) */
  env = { night: false, fog: 0, rain: 0, spotlight: false };
  private rainPs: ParticleSystem | null = null;
  private spot: SpotLight | null = null;
  private envHook = false;
  /** 밤·안개(0~1)·비(0~1)·탐조등. 열화상 보조 화면은 안개를 덜 받는다 */
  setEnvironment(e: { night: boolean; fog: number; rain: number; spotlight: boolean }) {
    this.env = { ...e };
    const n = e.night;
    const fogC = n
      ? new Color3(0.05, 0.06, 0.09)
      : new Color3(0.72 - 0.1 * e.rain, 0.75 - 0.1 * e.rain, 0.78 - 0.08 * e.rain);
    const clear = e.fog > 0 || e.rain > 0 ? fogC : n ? new Color3(0.02, 0.03, 0.07) : new Color3(0.62, 0.78, 0.93);
    this.envClear = new Color4(clear.r, clear.g, clear.b, 1);
    this.scene.clearColor = this.fpvFramed ? FRAME_BG : this.envClear;
    this.sky.intensity = n ? 0.1 : 0.7 - 0.25 * Math.max(e.fog, e.rain);
    this.sky.diffuse = n ? new Color3(0.55, 0.62, 0.9) : new Color3(1, 1, 1);
    this.sun.intensity = n ? 0.06 : 0.75 - 0.5 * Math.max(e.fog, e.rain);
    this.shadows.setDarkness(n ? 0.9 : 0.35 + 0.4 * Math.max(e.fog, e.rain));
    this.scene.ambientColor = n ? new Color3(0.04, 0.04, 0.06) : new Color3(0.25, 0.25, 0.25);
    const density = e.fog > 0 ? 0.004 + 0.045 * e.fog : e.rain > 0 ? 0.004 + 0.01 * e.rain : n ? 0.006 : 0;
    this.scene.fogMode = density > 0 ? Scene.FOGMODE_EXP2 : Scene.FOGMODE_NONE;
    this.scene.fogDensity = density;
    this.scene.fogColor = fogC;
    // 열화상 보조 화면: 안개를 덜(적외선은 안개를 더 잘 뚫는다)
    if (!this.envHook) {
      this.envHook = true;
      let saved = 0;
      this.scene.onBeforeCameraRenderObservable.add((cam) => {
        saved = this.scene.fogDensity;
        if (cam === this.gimbal && this.thermal) this.scene.fogDensity = saved * 0.3;
      });
      this.scene.onAfterCameraRenderObservable.add(() => {
        this.scene.fogDensity = saved;
      });
    }
    // 비: 카메라 둘레로 떨어지는 빗줄기
    if (e.rain > 0 && !this.rainPs) {
      const ps = new ParticleSystem("rain", 4000, this.scene);
      const tex = new DynamicTexture("rainTex", { width: 4, height: 32 }, this.scene, false);
      const c = tex.getContext() as unknown as CanvasRenderingContext2D;
      const g = c.createLinearGradient(0, 0, 0, 32);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(1, "rgba(220,230,255,0.9)");
      c.fillStyle = g;
      c.fillRect(0, 0, 4, 32);
      tex.update();
      tex.hasAlpha = true;
      ps.particleTexture = tex;
      ps.minEmitBox = new Vector3(-25, 20, -25);
      ps.maxEmitBox = new Vector3(25, 22, 25);
      ps.direction1 = new Vector3(-0.5, -12, -0.5);
      ps.direction2 = new Vector3(0.5, -14, 0.5);
      ps.minLifeTime = 1.4;
      ps.maxLifeTime = 1.8;
      ps.minSize = 0.05;
      ps.maxSize = 0.08;
      ps.minScaleY = 8;
      ps.maxScaleY = 12;
      ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
      ps.color1 = new Color4(0.8, 0.85, 1, 0.5);
      ps.color2 = new Color4(0.8, 0.85, 1, 0.35);
      ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      ps.emitter = this.anchor.position;
      ps.start();
      this.rainPs = ps;
    }
    if (this.rainPs) {
      this.rainPs.emitRate = 2500 * e.rain;
      if (e.rain <= 0) {
        this.rainPs.dispose();
        this.rainPs = null;
      }
    }
    // 탐조등: 기체 밑에서 짐벌이 보는 쪽으로
    if (n && e.spotlight && !this.spot) {
      const sp = new SpotLight("searchlight", Vector3.Zero(), new Vector3(0, -1, 0.5), Math.PI / 5, 8, this.scene);
      sp.intensity = 2.2;
      sp.range = 80;
      sp.diffuse = new Color3(1, 0.97, 0.88);
      this.spot = sp;
    } else if (!(n && e.spotlight) && this.spot) {
      this.spot.dispose();
      this.spot = null;
    }
  }

  /** 보조 화면이 있으면 [지금 시점, 짐벌] 두 카메라로 그린다 */
  private applyCameras() {
    if (this.split) return;
    const main = this.spotCam ?? this.cameras[this.view];
    this.scene.activeCameras = this.gimbal && this.gimbalShown && !this.spotCam ? [main, this.gimbal] : [];
    this.scene.activeCamera = main;
  }

  // ── 현장 보기(순찰 결과: 못 찾은 상황이 어디서 어떻게 일어났는지) ──
  private spotCam: ArcRotateCamera | null = null;
  private spotMark: Mesh | null = null;
  /** 점 p(ENU)를 둘러보는 카메라로 바꾼다(끌어서 돌리기·휠로 거리). null이면 원래 시점으로 */
  /** 현장 보기: p를 둘러보는 카메라와 빨간 고리. normal(결함 면의 바깥 방향)이 있으면 그 앞에서 면을 바라보고 고리도 면에 붙인다 */
  showSpot(p: [number, number, number] | null, normal?: [number, number, number]) {
    this.spotCam?.dispose();
    this.spotCam = null;
    this.spotMark?.dispose(false, true);
    this.spotMark = null;
    if (p) {
      const target = enu(p[0], p[1], p[2]);
      const cam = new ArcRotateCamera("spot", -Math.PI / 2 - 0.5, 1.0, 24, target, this.scene);
      cam.minZ = 0.1;
      cam.lowerRadiusLimit = normal ? 2 : 6;
      cam.upperRadiusLimit = 80;
      // 교량 아래면 결함은 아래에서 올려다봐야 한다
      cam.upperBetaLimit = normal ? Math.PI - 0.05 : 1.45;
      if (normal) cam.setPosition(enu(p[0] + normal[0] * 8, p[1] + normal[1] * 8, p[2] + normal[2] * 8));
      cam.inputs.clear();
      cam.inputs.addPointers();
      cam.inputs.addMouseWheel();
      cam.attachControl(this.canvas, true);
      this.spotCam = cam;
      // 현장을 둘러싼 빨간 고리(위에서 봐도 보이게)
      const ring = CreateTorus(
        "spotRing",
        normal
          ? { diameter: 1.6, thickness: 0.08, tessellation: 40 }
          : { diameter: 9, thickness: 0.35, tessellation: 40 },
        this.scene,
      );
      if (normal) {
        // 고리의 축(위)을 면의 바깥 방향에 맞추고 면에서 조금 띄운다
        const nb = enu(normal[0], normal[1], normal[2]).normalize();
        ring.rotationQuaternion = new Quaternion();
        Quaternion.FromUnitVectorsToRef(Vector3.Up(), nb, ring.rotationQuaternion);
        ring.position = enu(p[0] + normal[0] * 0.15, p[1] + normal[1] * 0.15, p[2] + normal[2] * 0.15);
      } else ring.position = enu(p[0], p[1], Math.max(0.3, p[2] - 0.8));
      const m = new StandardMaterial("spotRingMat", this.scene);
      m.emissiveColor = new Color3(1, 0.25, 0.2);
      m.disableLighting = true;
      ring.material = m;
      this.spotMark = ring;
    }
    if (this.split) return;
    if (this.gimbal) this.applyCameras();
    else this.scene.activeCamera = this.spotCam ?? this.cameras[this.view];
  }

  // ── FPV 비행 ──
  private fpvField: FpvField | null = null;
  get fpv() {
    return this.fpvField;
  }
  enterFpv(course: FpvCourse) {
    this.leaveFields();
    this.course.setExamVisible(false);
    this.course.placeWindsock(course.pilot[0] - 4, course.pilot[1] + 2);
    this.fpvField = new FpvField(this.scene, course, this.shadows);
    this.examBackdrop();
    this.placeObservers(course.pilot[0], course.pilot[1]);
  }
  exitFpv() {
    if (!this.fpvField) return;
    this.fpvField.dispose();
    this.fpvField = null;
    this.course.setExamVisible(true);
    this.examBackdrop();
    this.course.placeWindsock(6, 18);
    const [px, py] = coursePoint("P");
    this.placeObservers(px, py);
  }

  // ── 방제 교육 ──
  private sprayField: SprayField | null = null;
  get spray() {
    return this.sprayField;
  }
  /** 방제 연습장으로: 시험장을 숨기고 지도의 논·하우스를 만들고, 조종자·감독관 시점을 지도 위치로 옮긴다 */
  enterSpray(map: SprayMap) {
    this.leaveFields();
    this.course.setExamVisible(false);
    if (map.windsock) this.course.placeWindsock(...map.windsock);
    this.sprayField = new SprayField(this.scene, map, this.shadows);
    if (!map.terrain) this.examBackdrop();
    else this.setBackdrop(null);
    // 산림 방제: 평평한 바닥을 숨기고 지형을 그린다(SprayField.setTerrain)
    this.course.setBaseGroundVisible(!map.terrain);
    this.placeObservers(map.pilot[0], map.pilot[1]);
  }
  /** 실기시험장으로 되돌린다 */
  exitSpray() {
    if (!this.sprayField) return;
    this.sprayField.dispose();
    this.sprayField = null;
    this.course.setExamVisible(true);
    this.course.setBaseGroundVisible(true);
    this.examBackdrop();
    this.course.placeWindsock(6, 18);
    const [px, py] = coursePoint("P");
    this.placeObservers(px, py);
  }
  private placeObservers(px: number, py: number, floor = 0) {
    this.cameras.pilot.position = enu(px, py, floor + EYE_HEIGHT);
    const off = rules.course.examiner_offset_from_p_m;
    this.cameras.examiner.position = enu(px + off, py - 0.8, floor + EYE_HEIGHT);
  }

  /** 고정 시점은 기체를 바라보게, 따라가는 시점은 기체 위치로 옮긴다 */
  private updateCameras(s: Float64Array | null, dt: number) {
    const p = this.anchor.position;
    const c = this.cameras;
    this.heads.pilot.update(c.pilot, p, dt);
    this.heads.examiner.update(c.examiner, p, dt);
    const h = s ? (s[STATE.headingDeg] * Math.PI) / 180 : 0;
    // 기수 변화를 조금 늦게 따라가 화면이 흔들리지 않게
    let d = h - this.chaseHeading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.chaseHeading += d * Math.min(1, dt * 3);
    const fx = Math.sin(this.chaseHeading);
    const fz = Math.cos(this.chaseHeading);
    c.chase.position.set(p.x - fx * 8, p.y + 2.5, p.z - fz * 8);
    c.chase.setTarget(p);
    // 바로 위: 화면 위쪽이 전방(E지점)이 되도록 아주 조금 뒤에서 내려다본다
    c.top.position.set(p.x, p.y + 22, p.z - 0.01);
    c.top.setTarget(p);
    c.side.position.set(p.x + 14, p.y + 0.3, p.z);
    c.side.setTarget(p);
    // 짐벌 카메라: 기체 아래에 달려 기수 방향을 보고, 롤·피치 흔들림은 짐벌이 잡는다
    if (this.spot) {
      // 탐조등: 짐벌 방향(기수 + 숙인 각)
      const pr = (this.gimbalPitch * Math.PI) / 180;
      this.spot.position.set(p.x, p.y - 0.3, p.z);
      this.spot.direction.set(Math.sin(h) * Math.cos(pr), -Math.sin(pr), Math.cos(h) * Math.cos(pr));
    }
    if (this.rainPs) {
      const cam = this.scene.activeCamera?.position ?? p;
      this.rainPs.emitter = new Vector3(cam.x, cam.y - 8, cam.z);
    }
    if (this.gimbal) {
      // 스키드보다 아래(자기 다리가 화면을 가리지 않게)
      // 위를 보면(시설물 점검: 교량 아래면) 기체 위에 단 짐벌로 — 자기 프로펠러가 화면을 가리지 않게
      if (this.gimbalPitch < 0) this.gimbal.position.set(p.x, p.y + 0.6, p.z);
      else this.gimbal.position.set(p.x, p.y - (this.airframe?.skid_height_m ?? 0.5) - 0.12, p.z);
      this.gimbal.rotation.set((this.gimbalPitch * Math.PI) / 180, h, 0);
    }
  }

  setView(v: ViewMode) {
    this.view = v;
    if (this.inspecting) return; // 점검이 끝나면 이 시점으로 돌아간다
    if (!this.split) {
      this.scene.activeCamera = this.cameras[v];
      if (this.gimbal) this.applyCameras();
    }
    // FPV에서는 자기 기체가 화면을 가리지 않도록 숨긴다
    this.drone?.root.setEnabled(this.split || v !== "fpv");
  }

  /** FPV 화면을 조종기·고글 크기 창(화면 픽셀 rect)에만 그린다. null이면 전체 화면 */
  setFpvScreen(rect: { left: number; top: number; width: number; height: number } | null, w: number, h: number) {
    const cam = this.cameras.fpv;
    this.fpvFramed = !!rect && w > 0 && h > 0;
    cam.viewport =
      rect && this.fpvFramed
        ? new Viewport(rect.left / w, 1 - (rect.top + rect.height) / h, rect.width / w, rect.height / h)
        : FULL;
    // 창 밖(조종기 화면 바깥)은 하늘색 대신 어두운 바탕으로 비운다
    this.scene.clearColor = this.fpvFramed ? FRAME_BG : this.envClear;
  }
  private fpvFramed = false;
  private envClear = new Color4(0.62, 0.78, 0.93, 1);

  /** 4분할 화면(리플레이 분석용) */
  setSplit(on: boolean) {
    this.split = on;
    this.scene.activeCameras = on ? SPLIT_VIEWS.map((v) => this.cameras[v]) : [];
    SPLIT_VIEWS.forEach((v, i) => (this.cameras[v].viewport = on ? SPLIT_PORTS[i] : FULL));
    if (on) this.scene.activeCamera = this.cameras[SPLIT_VIEWS[0]];
    this.setView(this.view);
  }

  /** 줌: 시야각을 바꾼다. factor > 1 이면 확대. 4분할에서는 네 화면 모두 */
  zoom(factor: number, pinch = false) {
    if (pinch && this.spotCam) return; // 현장 보기 카메라도 두 손가락 확대를 스스로 한다
    if (this.inspecting) {
      if (pinch) return; // 점검 카메라는 두 손가락 확대를 스스로 한다
      const c = this.inspectCam;
      c.radius = Math.min(c.upperRadiusLimit ?? 12, Math.max(c.lowerRadiusLimit ?? 0.35, c.radius / factor));
      if (this.inspectGoal) this.inspectGoal.radius = c.radius;
      return;
    }
    const cams = this.split ? SPLIT_VIEWS.map((v) => this.cameras[v]) : [this.cameras[this.view]];
    for (const c of cams) c.fov = Math.min(1.4, Math.max(0.15, c.fov / factor));
  }

  applyState(s: Float64Array) {
    this.latest = s;
    this.anchor.position.copyFrom(enu(s[STATE.x], s[STATE.y], s[STATE.z]));
    // 좌표축 교환(x,y,z → x,z,y)은 손잡이 방향을 바꾸므로 벡터부 부호를 뒤집는다
    this.anchor.rotationQuaternion = new Quaternion(-s[STATE.qx], -s[STATE.qz], -s[STATE.qy], s[STATE.qw]);
    this.watchDamage(s);
    this.updateWindViz(s);
    if (this.flowOn) this.updateFlow(s);
  }

  // ── 로터 흐름 단면 ──
  private flowOn = false;
  private flowSection: FlowSection | null = null;
  private flowNow: FlowView | null = null;
  private flowModel = new RotorFlow();
  private motorXY: [number, number][] = [];

  /** 지금 주로 보는 카메라(scene.activeCamera는 그리고 나면 짐벌 등 마지막 카메라로 바뀌어 있다). 4분할은 첫 화면 */
  private mainCamera() {
    if (this.inspecting) return this.inspectCam;
    return this.spotCam ?? this.cameras[this.split ? SPLIT_VIEWS[0] : this.view];
  }

  private updateFlow(s: Float64Array) {
    const a = this.airframe;
    // 로터 추력: 시뮬레이터 값 그대로. 리플레이에는 없어 회전수로 어림한다(추력 ∝ rpm², 부러진 프로펠러는 0)
    const live = !this.replayMode;
    const rotors = this.motorXY.map(([x, y], i) => ({
      x,
      y,
      thrust: live
        ? s[STATE.motorThrust0 + i]
        : (a?.rotors.max_thrust_n ?? 0) *
          (s[STATE.motorRpm0 + i] / (a?.rotors.max_rpm ?? 1)) ** 2 *
          s[STATE.propHealth0 + i],
    }));
    // 방제기는 약제를 뿌릴수록 가벼워진다
    const mass = (live && s[STATE.massKg]) || (a?.mass_kg ?? 0);
    const hoverThrust = (mass * 9.80665) / Math.max(1, rotors.length);
    if (!a || rotors.reduce((t, r) => t + r.thrust, 0) < 0.05 * hoverThrust * rotors.length) {
      this.flowNow = null;
      this.flowSection?.hide();
      return;
    }
    // 바깥 공기의 속도(바람 − 기체 속도)를 기체 좌표로. 땅에 있으면 바람만
    const v = [s[STATE.windX] - s[STATE.vx], s[STATE.windY] - s[STATE.vy], s[STATE.windZ] - s[STATE.vz]];
    const [x, y, z, w] = [-s[STATE.qx], -s[STATE.qy], -s[STATE.qz], s[STATE.qw]];
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    const rel: Vec3 = [
      v[0] + w * t[0] + y * t[2] - z * t[1],
      v[1] + w * t[1] + z * t[0] - x * t[2],
      v[2] + w * t[2] + x * t[1] - y * t[0],
    ];
    const propR = a.rotors.prop_diameter_m / 2;
    const R = a.rotors.arm_length_m + propR;
    const vrs = s[STATE.vrs] ?? 0;
    // 리플레이에는 지면 높이가 없어 지형·건물(옥상)에서 읽는다(그 밖에는 0m)
    const ground = live ? s[STATE.groundZ] : (this.groundAt?.(s[STATE.x], s[STATE.y]) ?? 0);
    const height = Math.max(0.02, s[STATE.z] + a.rotor_height_m - ground);
    this.flowModel.set({ rotors, propR, ringR: R, rel, vrs, height, wakeV: live ? s[STATE.wakeV] : 0 });
    // FPV 시점은 조종사가 기체 뒤에서 앞을 보는 것과 같다
    const cam = this.mainCamera();
    const eye = cam === this.cameras.fpv ? undefined : cam.globalPosition;
    const az = this.flowSection!.pickAzimuth(rotors, this.flowNow?.az ?? 0, eye);
    this.flowNow = { flow: this.flowModel, az, R, propR, rotors, hoverThrust, vrs, height, descent: rel[2] };
    this.flowSection!.update(this.flowNow, a.rotor_height_m);
  }

  /**
   * 바람 보기: 기체 상태가 들어온 바로 그때(장면의 매 프레임 처리보다 늦게 와서, 거기서 하면 한 프레임 전 기체 자리를 쓴다:
   * 빠르게 떨어지면 줄기가 기체보다 1m 가까이 위에 남는다) 기체 그림과 같은 자리에서 갱신한다
   */
  private windVizAt = 0;
  private updateWindViz(s: Float64Array) {
    const now = performance.now();
    const dt = this.windVizAt ? Math.min(0.1, (now - this.windVizAt) / 1000) : 0;
    this.windVizAt = now;
    if (!this.windViz.visible || dt <= 0) return;
    const wash = this.washSource(s);
    const wx = s[STATE.windX];
    const wy = s[STATE.windY];
    const wz = s[STATE.windZ];
    const air = (x: number, y: number, z: number): [number, number, number] => {
      if (!wash) return [wx, wy, wz];
      const [a, b, c] = washAt(wash, x, y, z);
      return [wx + a, wy + b, wz + c];
    };
    // 기체 밑 지면(물 위면 수면) 높이. 리플레이처럼 값이 없으면 해발 0m
    const floor = s[STATE.groundZ] ?? 0;
    const washR = wash && wash.thrust > 1 ? wash.radius : 0;
    this.windViz.update(air, [s[STATE.x], s[STATE.y], s[STATE.z]], floor, [wx, wy, wz], dt, enu, washR);
  }

  /** 새 충돌·파손 사건이면 파편과 흙먼지를 뿌린다. 사건 수가 줄면(리셋) 파편을 치운다 */
  private watchDamage(s: Float64Array) {
    const n = s[STATE.damageCount] ?? 0;
    if (n < this.damageSeen) this.debris.clear();
    if (n > this.damageSeen) {
      const kind = s[STATE.lastDamageKind];
      const motor = s[STATE.lastDamageMotor];
      const vel = enu(s[STATE.vx], s[STATE.vy], s[STATE.vz]);
      this.anchor.computeWorldMatrix(true);
      const at = (motor >= 0 && this.drone?.rotorWorld(motor)) || this.anchor.position.clone();
      // 1 경착륙 · 2 프로펠러 파손 · 3 충돌 · 4 전복 · 5 추락
      const [count, heavy] =
        kind === 5
          ? [22, true]
          : kind === 4
            ? [12, true]
            : kind === 2
              ? [7, false]
              : kind === 3
                ? [4, false]
                : [0, false];
      this.debris.burst(at, vel, count, heavy);
    }
    this.damageSeen = n;
  }

  /** 로터 개수(점검 단계 수를 정할 때) */
  get rotorCount() {
    return this.drone?.meshes.filter((m) => /^motorBase\d+$/.test(m.name)).length ?? 0;
  }

  /** 비행 전 점검 연습용 이상(모양만). null이면 정상 */
  setDefect(kind: string | null, rotor?: number) {
    this.drone?.setDefect(kind, rotor);
  }

  /** 로터 i가 위에서 볼 때 시계 방향인지 */
  rotorClockwise(i: number) {
    return this.drone?.rotorClockwise(i) ?? null;
  }

  /**
   * 기체 점검 시점: 부위를 가까이 보여 주고 빛나게 강조한다. null이면 점검을 끝내고 원래 시점으로 돌아간다.
   * 부위: area(주변) · overview(기체 전체) · frame · rotor(i) · wiring · gear · tank · battery · gps
   */
  inspect(focus: { part: string; rotor?: number } | null) {
    const cam = this.inspectCam;
    if (!focus) {
      if (!this.inspecting) return;
      this.inspecting = false;
      this.inspectGoal = null;
      cam.detachControl();
      this.highlight?.dispose();
      this.highlight = null;
      this.setView(this.view);
      return;
    }
    if (!this.drone) return;
    if (!this.inspecting) {
      this.inspecting = true;
      cam.target.copyFrom(this.anchor.position);
      cam.radius = 6;
      cam.alpha = -Math.PI / 2;
      cam.beta = 1.1;
      this.scene.activeCamera = cam;
      this.drone.root.setEnabled(true);
      cam.attachControl(this.canvas, true);
    }
    this.anchor.computeWorldMatrix(true);
    const spec = INSPECT_PARTS[focus.part] ?? INSPECT_PARTS.overview;
    const meshes = this.drone.meshes.filter((m) => spec.match(m.name, focus.rotor ?? -1));
    // 로터는 팔까지 강조하되 화면 가운데에는 모터·프로펠러 축을 둔다
    const aim = focus.part === "rotor" ? meshes.filter((m) => /^(motorBase|bell|hub)\d+$/.test(m.name)) : meshes;
    const { center, size } = bounds(aim.length ? aim : meshes.length ? meshes : this.drone.meshes);
    // 바라보는 방향(기체 좌표). 로터는 팔 바깥쪽에서 안쪽을 본다
    const world = this.anchor.getWorldMatrix();
    let dir: Vector3;
    if (focus.part === "rotor") {
      const out = center.subtract(this.anchor.position);
      out.y = 0;
      dir = out.lengthSquared() > 1e-6 ? out.normalize() : new Vector3(0, 0, -1);
    } else dir = Vector3.TransformNormal(spec.dir, world).normalize();
    const radius = Math.max(spec.minRadius, size * spec.scale);
    this.inspectGoal = {
      target: spec.part === "area" ? this.anchor.position.clone() : center,
      alpha: Math.atan2(dir.z, dir.x),
      beta: spec.beta,
      radius,
      t: 0,
    };
    // 강조: 점검 부위만 빛나게
    if (!this.highlight) {
      this.highlight = new HighlightLayer("inspectGlow", this.scene, {
        camera: cam,
        blurHorizontalSize: 1,
        blurVerticalSize: 1,
      });
      this.highlight.innerGlow = false;
    }
    this.highlight.removeAllMeshes();
    if (spec.glow) for (const m of meshes) this.highlight.addMesh(m as Mesh, GLOW);
  }

  /** 근접 보기에서 기체를 화면 왼쪽으로 `fraction`(화면 너비 대비)만큼 옮겨 보여 준다 */
  setInspectShift(fraction: number) {
    this.inspectShift = fraction;
  }

  private updateInspect(dt: number) {
    const cam = this.inspectCam;
    // 화면 오른쪽 창에 가리지 않게 시선을 옆으로 민다(거리에 비례)
    const halfW = cam.radius * Math.tan(cam.fov / 2) * this.engine.getAspectRatio(cam);
    cam.targetScreenOffset.x += (-this.inspectShift * 2 * halfW - cam.targetScreenOffset.x) * Math.min(1, dt * 5);
    // 땅 밑으로 들어가지 않게
    const ground = 0.06;
    cam.upperBetaLimit = Math.acos(Math.max(-1, Math.min(1, (ground - cam.target.y) / cam.radius)));
    const g = this.inspectGoal;
    if (!g) return;
    g.t += dt;
    const k = Math.min(1, dt * 5);
    let da = g.alpha - cam.alpha;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    cam.alpha += da * k;
    cam.beta += (Math.min(g.beta, cam.upperBetaLimit) - cam.beta) * k;
    cam.radius += (g.radius - cam.radius) * k;
    // target 대입은 각도·거리를 지금 위치에서 다시 계산하므로 값만 옮긴다
    cam.target.copyFrom(Vector3.Lerp(cam.target, g.target, k));
    // 1.2초 뒤에는 학생이 돌려 보는 대로 둔다
    if (g.t > 1.2) this.inspectGoal = null;
  }

  private updateSound(s: NonNullable<typeof this.latest>) {
    if (!this.airframe) return;
    this.sound.update(
      s.subarray(STATE.motorRpm0, STATE.motorRpm0 + MAX_MOTORS),
      this.airframe.rotors,
      s[STATE.armed] > 0.5,
      this.anchor.position,
      this.scene.activeCamera,
    );
  }

  /** 다른 창이 화면을 덮는 동안 켠다: 그리지 않고 모터 소리만 이어 가 그 창이 매끄럽게 돌게 한다 */
  covered = false;
  /** 창 크기가 바뀌면 캔버스가 비므로 덮여 있어도 한 번 그린다 */
  private resized = false;

  run() {
    this.engine.runRenderLoop(() => {
      if (this.covered && !this.resized) {
        if (this.latest) this.updateSound(this.latest);
        return;
      }
      this.resized = false;
      this.scene.render();
    });
  }

  resize() {
    this.engine.resize();
    this.resized = true;
  }

  dispose() {
    this.sound.dispose();
    this.engine.dispose();
  }
}
