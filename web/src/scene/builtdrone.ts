// 드론 조립(에디터)으로 만든 기체의 모양: 고른 부품의 실제 치수로 짓는다.
// 카본 판(경량 구멍이 뚫린)·암, 모터(아래 스테이터 받침·위 벨의 냉각 구멍·사이로 보이는 구리 권선·축·프롭 너트),
// 비틀린 날개 프롭, 라벨 붙은 배터리와 전선·XT 커넥터·고정 스트랩, 비행제어기·변속기 스택(기판·칩·스탠드오프),
// GPS 마스트, 짐벌 카메라, FPV 카메라·영상 송신기 안테나. 에디터 미리보기와 비행 화면에 함께 쓴다.
import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Material } from "@babylonjs/core/Materials/material";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { CreateTube } from "@babylonjs/core/Meshes/Builders/tubeBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { AirframeInfo } from "../sim/protocol";

/** 모양을 짓는 데 쓰는 부품 치수(에디터가 고른 부품에서 뽑는다) */
export interface BuildVisual {
  class: "fpv5" | "mid" | "agri";
  frameName: string;
  wheelbaseMm: number;
  /** 암 두께·관 지름(mm) */
  armMm?: number;
  /** 모터 스테이터 "2207"처럼(지름 22mm·높이 7mm), 모르면 급별 기본 */
  stator?: string;
  motorColor?: string;
  propD: number;
  propPitch: number;
  propBlades: number;
  /** 배터리 치수(mm) [길이, 폭, 높이]·셀·용량 */
  battMm?: [number, number, number];
  battCells: number;
  battMah: number;
  fcBoard: "stack" | "pixhawk" | "box";
  /** 변속기: 4-in-1 한 장 / 모터마다 하나 / 모터에 내장 */
  escType?: "4in1" | "single" | "integrated";
  /** 개별 변속기 전원 분배: 분배 보드 / 프레임 아래판 내장 PDB */
  pdb?: "board" | "frame" | null;
  gps: boolean;
  gimbal: boolean;
  fpvCam: boolean;
  vtx: boolean;
  tankL?: number;
  /** 배선 작업용 부품 정보(예전에 저장한 기체에는 없다) */
  wiring?: import("../build/wiring").WiringInfo;
}

const rgb = (hex: string) => Color3.FromHexString(hex);

/** 카본 직물 무늬(트윌) 텍스처. holes면 경량 구멍을 뚫는다(알파) */
function carbonTex(scene: Scene, name: string, holes: [number, number, number, number][] = []) {
  const S = 256;
  const t = new DynamicTexture(name, { width: S, height: S }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = "#141516";
  g.fillRect(0, 0, S, S);
  const step = 8;
  for (let y = 0; y < S; y += step)
    for (let x = 0; x < S; x += step) {
      const on = (((x + y) / step) | 0) % 2 === 0;
      const grd = g.createLinearGradient(x, y, x + step, y + step);
      grd.addColorStop(0, on ? "#2b2d30" : "#1b1c1e");
      grd.addColorStop(1, on ? "#1d1e20" : "#26282b");
      g.fillStyle = grd;
      g.fillRect(x, y, step, step);
    }
  if (holes.length) {
    g.globalCompositeOperation = "destination-out";
    for (const [cx, cy, rx, ry] of holes) {
      g.beginPath();
      g.ellipse(cx * S, cy * S, rx * S, ry * S, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
    t.hasAlpha = true;
  }
  t.wrapU = Texture.WRAP_ADDRESSMODE;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.update();
  return t;
}

/** 기판(PCB) 텍스처: 녹색/검정 바탕, 칩·패드·글씨 */
function pcbTex(scene: Scene, name: string, base: string, label: string) {
  const S = 256;
  const t = new DynamicTexture(name, { width: S, height: S }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = "rgba(220,190,90,0.45)";
  for (let i = 0; i < 26; i++) {
    g.beginPath();
    g.moveTo(Math.random() * S, Math.random() * S);
    g.lineTo(Math.random() * S, Math.random() * S);
    g.stroke();
  }
  g.fillStyle = "#111";
  g.fillRect(S * 0.36, S * 0.36, S * 0.28, S * 0.28);
  for (let i = 0; i < 9; i++) g.fillRect(S * (0.1 + Math.random() * 0.75), S * (0.1 + Math.random() * 0.75), 14, 9);
  g.fillStyle = "#d9b44a";
  for (const [x, y] of [
    [0.08, 0.08],
    [0.92, 0.08],
    [0.08, 0.92],
    [0.92, 0.92],
  ]) {
    g.beginPath();
    g.arc(x * S, y * S, 9, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "rgba(255,255,255,0.8)";
  g.font = "bold 18px sans-serif";
  g.fillText(label, S * 0.12, S * 0.3);
  t.update();
  return t;
}

/** 배터리 라벨: 용량·셀 수·전압 */
function battTex(scene: Scene, cells: number, mah: number) {
  const W = 512;
  const H = 256;
  const t = new DynamicTexture("builtBattTex", { width: W, height: H }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  const grd = g.createLinearGradient(0, 0, W, H);
  grd.addColorStop(0, "#1c2430");
  grd.addColorStop(1, "#0d1117");
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#f2b01e";
  g.fillRect(0, H * 0.72, W, H * 0.08);
  g.fillStyle = "#fff";
  g.font = "bold 72px sans-serif";
  g.fillText(`${mah}mAh`, 24, 100);
  g.font = "bold 54px sans-serif";
  g.fillText(`${cells}S1P ${(cells * 3.7).toFixed(1)}V`, 24, 170);
  g.font = "26px sans-serif";
  g.fillStyle = "#ffd36b";
  g.fillText("LiPo · 충전 4.2V/셀 · 보관 3.8V/셀", 24, 240);
  t.update();
  return t;
}

/** 모터 벨 옆면: 냉각 구멍 줄과 아노다이징 색 */
function bellTex(scene: Scene, color: string) {
  const W = 256;
  const H = 64;
  const t = new DynamicTexture("builtBellTex", { width: W, height: H }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(255,255,255,0.18)";
  g.fillRect(0, 4, W, 6);
  g.fillStyle = "#0c0c0d";
  for (let i = 0; i < 12; i++) g.fillRect(i * (W / 12) + 6, H * 0.35, W / 12 - 12, H * 0.38);
  t.update();
  return t;
}

/** 비틀린 날개 하나(리본): 뿌리에서 끝으로 시위 길이가 줄고 피치 각이 작아진다 */
function blade(scene: Scene, name: string, R: number, pitchM: number, chordMax: number, dir: number) {
  const paths: Vector3[][] = [];
  const N = 12;
  const r0 = R * 0.12;
  for (let k = 0; k <= N; k++) {
    const r = r0 + ((R - r0) * k) / N;
    const u = (r - r0) / (R - r0);
    const chord = chordMax * (0.55 + 0.9 * u * (1 - u) * 1.6) * (1 - 0.55 * u * u);
    const beta = Math.atan(pitchM / (2 * Math.PI * r)) * dir;
    const t = chord * 0.12;
    // 앞전 → 윗면 → 뒷전 → 아랫면(닫힌 단면), 단면 평면은 날개 길이(x)에 수직
    const sec = [
      [chord * 0.45, 0],
      [0, t],
      [-chord * 0.55, 0],
      [0, -t * 0.4],
      [chord * 0.45, 0],
    ].map(([c, h]) => new Vector3(r, h * Math.cos(beta) + c * Math.sin(beta), c * Math.cos(beta) - h * Math.sin(beta)));
    paths.push(sec);
  }
  const m = CreateRibbon(name, { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE }, scene);
  return m;
}

/** 조립 작업대에서 단계마다 다는 부품 묶음 */
export type PartGroup = "frame" | "motors" | "stack" | "wiring" | "electronics" | "battery" | "props";

/** 메시 이름으로 묶음을 정한다 */
export function partGroupOf(name: string): PartGroup | null {
  if (/^(builtPlate|builtStandoff|arm\d|armPad|armJoint|builtSleeve|motorMount|builtLeg|builtSkid)/.test(name))
    return "frame";
  if (/^motor(Base|Winding|Bell|Cap|Shaft)/.test(name)) return "motors";
  if (/^(builtEsc|builtFc|builtCap|builtPdb|builtBattPad|builtDamper)/.test(name)) return "stack";
  if (/^(motorWire|builtXt)/.test(name)) return "wiring";
  if (/^(builtGps|builtMast|builtVtx|builtFpv|builtGimbal|builtLed|builtRx)/.test(name)) return "electronics";
  if (/^(builtBattery|builtStrap|builtLead|builtTank|builtPump|builtFlow|builtHose|builtNozzle)/.test(name))
    return "battery";
  if (/^(blade|propHub|propNut|blur)/.test(name)) return "props";
  return null;
}

/** 나사 자리: 들어가는 곳(기체 기준)과 방향(위로 = 아래에서 올려 조임) */
interface BoltSite {
  p: Vector3;
  up: boolean;
  /** 나일론 너트(스택): 기둥 나사에 너트를 위에서 돌려 내린다 */
  nut?: boolean;
}

/** 조립 작업대에서 지금 조이는 나사(꾹 누르는 동안 바뀐다) */
export interface BoltLive {
  /** 조립 단계 id(frame·motor0·stack…) */
  step: string;
  /** 몇 번째 나사(0부터) */
  n: number;
  torque: number;
  band: [number, number];
  /** 고른 나사 길이(mm, 모터) */
  lengthMm?: number;
  /** 들고 있는 공구·알맞은 육각 크기·나사 고정제 */
  tool?: string | null;
  hex?: string;
  lock?: boolean;
}

/** 납땜 결과(작업대 판정과 같은 말) */
/** bare: 납을 걷어 내 패드가 드러남(다시 납땜하기 전) */
export type SolderQuality = "good" | "cold" | "bridge" | "lifted" | "bare";

/** 조립 작업대에서 지금 하는 납땜(꾹 누르는 동안 바뀐다) */
export interface SolderLive {
  step: string;
  /** 납 제거 중: feed = 남은 납(솔더 윅·흡입기로 줄어든다) */
  desolder?: boolean;
  joint: number;
  temp: number;
  /** 데운 시간(s)·꾹 누르는 중인지 */
  heat: number;
  heating: boolean;
  /** 넣은 납 양(1 = 알맞음)·넣는 중인지 */
  feed: number;
  feeding: boolean;
  flux: boolean;
  /** 인두를 손에 들었나(공구함) */
  iron: boolean;
  /** 이 온도·플럭스에서 납이 녹기까지 데울 시간(s) */
  need: number;
  /** 알맞은 온도·가열 시간 */
  temps: [number, number];
  heats: [number, number];
}

interface SolderPad {
  pad: Mesh;
  padMat: StandardMaterial;
  blob: Mesh;
  blobMat: StandardMaterial;
  rest: Vector3;
}

interface SolderSite {
  pads: Vector3[];
  /** 패드가 늘어선 방향 */
  along: Vector3;
  /** 패드 크기 배율·패드 이름(묶음) */
  size: number;
  prefix: string;
}

/** 나사·납땜 말고 다른 조립 단계의 지금 상태(작업대가 알린다) */
export type StepLive =
  | { kind: "orient"; deg: number }
  | { kind: "props"; picks: Record<number, "cw" | "ccw">; last: number | null }
  | { kind: "short"; probing: boolean; beep: boolean }
  | { kind: "polarity"; red: "+" | "-" | null; blk?: "+" | "-" | null; cap: "+" | "-" | null }
  /** 중형: 모터선 k → 변속기 커넥터 links[k] */
  | { kind: "plug"; motor: number; links: Record<number, number> }
  /** 변속기 i 신호선 → 비행제어기 출력 links[i](0 = M1) */
  | { kind: "signal"; links: Record<number, number> }
  | { kind: "wire"; device: string; links: Record<string, string> };

interface Screw {
  /** 나사 구멍(그 부품이 달리기 전에는 숨김) */
  hole: Mesh | null;
  node: TransformNode;
  spin: TransformNode;
  shank: Mesh | null;
  /** 나사 고정제(청색)를 바른 자리 */
  lockBand: Mesh | null;
  stud: Mesh | null;
  travel: number;
  nut: boolean;
  len: number;
}

interface Rotor {
  spin: TransformNode;
  blades: Mesh[];
  /** 반대 방향용 프롭(조립에서 잘못 고르면 이것이 달린다) */
  alt: Mesh[];
  hub: Mesh;
  nut: Mesh;
  blur: Mesh;
  dir: number;
  angle: number;
}

export class BuiltDroneModel {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[] = [];
  private rotors: Rotor[] = [];
  private leds: { mesh: Mesh; front: boolean }[] = [];
  private blink = 0;
  private scene: Scene;
  private sites = new Map<string, BoltSite[]>();
  private screws = new Map<string, Screw[]>();
  private lens = new Map<string, number>();
  private hexKey: TransformNode | null = null;
  private driver: TransformNode | null = null;
  private mark: Mesh | null = null;
  private solderSites = new Map<string, SolderSite>();
  private solderPads = new Map<string, SolderPad[]>();
  private iron: TransformNode | null = null;
  private solderWire: TransformNode | null = null;
  private flux: Mesh | null = null;
  private smoke: Mesh[] = [];
  private torqueDriver: TransformNode | null = null;
  private keyMm = 2;
  private locks = new Map<string, boolean>();
  private fluxPen: TransformNode | null = null;
  private fluxAt = -1;
  private fluxWas = false;
  /** 비행제어기(돌려 달 수 있게 한 덩어리)·화살표 */
  private fcNode: TransformNode | null = null;
  private fcY = 0;
  private fcDeg = 0;
  private capBand: Mesh | null = null;
  /** 배터리 선 패드·피그테일(빨강·검정) */
  private battPads: Vector3[] = [];
  /** 중형: 변속기 끝 바나나 커넥터 3개(모터마다)·모터선이 오는 곳 */
  private bullets: Vector3[][] = [];
  private bulletFrom: Vector3[] = [];
  /** 변속기 신호선이 나오는 곳(모터마다) */
  private sigFrom: Vector3[] = [];
  /** 지금 그린 모터선 꽂기·신호선(바뀔 때만 다시 그린다) */
  private linkKey = new Map<string, string>();
  /** 비행제어기 출력 핀이 옆면(픽스호크류 뒤쪽 핀 줄)인가 — FPV는 보드 위 패드 */
  private fcOutSide = false;
  private linkMeshes = new Map<string, Mesh[]>();
  private pigtail: Mesh[] = [];
  private pigRed: StandardMaterial | null = null;
  private pigBlk: StandardMaterial | null = null;
  private polarity: { red: "+" | "-" | null; cap: "+" | "-" | null } = { red: "+", cap: "-" };
  /** UART 배선: 장치마다 모듈 핀 자리·선 4가닥·이은 상태 */
  private uart = new Map<string, { pins: Vector3[]; wires: Mesh[]; links: Record<string, string> }>();
  private uartPads: Vector3[] = [];
  /** 멀티미터·탐침 */
  private meter: TransformNode | null = null;
  private meterTex: DynamicTexture | null = null;
  private meterText = "";
  private probes: TransformNode[] = [];
  private probeLeads: Mesh[] = [];
  private meterJacks: Vector3[] = [];
  /** 프롭: 고른 방향·단 시각, 프롭 렌치 */
  private propPick: Record<number, "cw" | "ccw"> = {};
  private propAt = new Map<number, number>();
  private propWrench: TransformNode | null = null;
  /** 부품이 나타난 시각(내려앉는 모습)·원래 높이 */
  private appearAt = new Map<AbstractMesh, number>();
  private baseY = new Map<AbstractMesh, number>();
  private dropH = 0.03;
  private gpsPos: Vector3 | null = null;
  private xtPos: Vector3 | null = null;
  /** 방제기 살포 계통 자리(기체 기준): 약통·펌프·노즐, 접이식 암 잠금 슬리브 */
  private tankPos: Vector3 | null = null;
  private pumpPos: Vector3 | null = null;
  private nozzlePos: Vector3[] = [];
  private sleeves: { mesh: Mesh; pos: Vector3 }[] = [];
  private sleeveMat: { open: StandardMaterial; locked: StandardMaterial } | null = null;
  private rxPos: Vector3 | null = null;
  private wasOn = new Map<AbstractMesh, boolean>();
  private topOff = false;
  /** 납땜·배선 중에는 윗판·비행제어기를 떼어 둔다(아래 패드가 보이게) */
  private fcLifted = false;

  constructor(scene: Scene, a: AirframeInfo, layout: number[], v: BuildVisual) {
    this.scene = scene;
    this.root = new TransformNode("drone", scene);
    const mat = (name: string, c: Color3, spec = 0.25, emissive = false) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(spec, spec, spec);
      if (emissive) {
        m.emissiveColor = c;
        m.disableLighting = true;
      }
      return m;
    };
    const texMat = (name: string, tex: DynamicTexture, cut = false, spec = 0.3) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseTexture = tex;
      m.specularColor = new Color3(spec, spec, spec);
      if (cut) {
        m.useAlphaFromDiffuseTexture = true;
        m.transparencyMode = Material.MATERIAL_ALPHATEST;
        m.alphaCutOff = 0.5;
        m.backFaceCulling = false;
      }
      return m;
    };
    const fpv = v.class === "fpv5";
    const agri = v.class === "agri";
    // 예전에 저장한 기체(escType 없음): 중형은 개별 변속기 + 분배 보드였다
    const single = v.escType ? v.escType === "single" : v.class === "mid";
    this.dropH = fpv ? 0.03 : agri ? 0.15 : 0.06;
    if (v.class === "mid" && v.pdb === undefined) v = { ...v, pdb: "board" };
    const R = (v.wheelbaseMm / 2000) * 1; // 모터 중심 반지름(m)
    const propR = a.rotors.prop_diameter_m / 2;
    const rotorH = a.rotor_height_m;
    const skid = a.skid_height_m;

    // ── 몸체 판(경량 구멍) ──
    const plateW = fpv ? 0.042 : agri ? 0.42 : 0.15;
    const plateL = fpv ? 0.13 : agri ? 0.42 : 0.15;
    const plateT = fpv ? 0.003 : agri ? 0.004 : 0.002;
    const holes: [number, number, number, number][] = fpv
      ? [
          [0.5, 0.2, 0.18, 0.06],
          [0.5, 0.8, 0.18, 0.06],
          [0.25, 0.5, 0.06, 0.12],
          [0.75, 0.5, 0.06, 0.12],
        ]
      : [
          [0.3, 0.3, 0.08, 0.08],
          [0.7, 0.3, 0.08, 0.08],
          [0.3, 0.7, 0.08, 0.08],
          [0.7, 0.7, 0.08, 0.08],
          [0.5, 0.5, 0.12, 0.05],
        ];
    const plateMat = texMat("builtPlate", carbonTex(scene, "builtPlateTex", holes), true);
    const standH = fpv ? 0.03 : agri ? 0.08 : 0.04;
    for (const [y, name] of [
      [0, "builtPlateBottom"],
      [standH, "builtPlateTop"],
    ] as const) {
      const p = CreateBox(name, { width: plateW, height: plateT, depth: plateL }, scene);
      p.position.y = y;
      this.add(p, plateMat);
    }
    // 스탠드오프(알루미늄, FPV는 아노다이징 색)
    const standMat = mat("builtStand", fpv ? rgb("#8a3ad6") : rgb("#9aa0a6"), 0.7);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const s = CreateCylinder(
          "builtStandoff",
          { diameter: fpv ? 0.005 : 0.007, height: standH, tessellation: 6 },
          scene,
        );
        s.position.set(sx * plateW * 0.42, standH / 2, sz * plateL * 0.42);
        this.add(s, standMat);
      }
    // 스탠드오프 나사(아래판 아래에서 위로), 윗판 나사(위에서 아래로)
    const posts = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * plateW * 0.42, sz * plateL * 0.42]));
    this.sites.set(
      "standoff",
      posts.map(([x, z]) => ({ p: new Vector3(x, -plateT / 2, z), up: true })),
    );
    this.sites.set(
      "top",
      posts.map(([x, z]) => ({ p: new Vector3(x, standH + plateT / 2, z), up: false })),
    );

    // ── 비행제어기·변속기 스택 ──
    // 납땜 패드가 놓일 판(윗면 높이·모서리 반폭): 4-in-1 변속기 또는 분배 보드
    let padBoard: { y: number; hx: number; hz: number } | null = null;
    if (v.fcBoard === "stack") {
      if (single) {
        // 분배 보드(FCHUB-6S급 36×46mm): 모서리마다 변속기 전원 패드 한 쌍
        const pdb = CreateBox("builtPdb", { width: 0.036, height: 0.004, depth: 0.046 }, scene);
        pdb.position.y = 0.009;
        this.add(pdb, texMat("builtPdbMat", pcbTex(scene, "builtPdbTex", "#141414", "PDB"), false, 0.4));
        padBoard = { y: 0.011, hx: 0.013, hz: 0.019 };
      } else {
        const esc = CreateBox("builtEsc", { width: 0.036, height: 0.004, depth: 0.036 }, scene);
        esc.position.y = 0.009;
        this.add(esc, texMat("builtEscMat", pcbTex(scene, "builtEscTex", "#16351f", "ESC 4in1"), false, 0.4));
        padBoard = { y: 0.011, hx: 0.0125, hz: 0.0125 };
      }
      // 비행제어기: 화살표째 돌려 달 수 있게 한 덩어리로
      const fcNode = new TransformNode("builtFcNode", scene);
      fcNode.parent = this.root;
      this.fcNode = fcNode;
      this.fcY = 0.019 + 0.00175;
      const fc = CreateBox("builtFc", { width: 0.036, height: 0.0035, depth: 0.036 }, scene);
      fc.position.y = 0.019;
      this.add(fc, texMat("builtFcMat", pcbTex(scene, "builtFcTex", "#151515", "FC H7"), false, 0.4), fcNode);
      const arrowM = mat("builtFcArrowSMat", rgb("#e8762b"), 0.2);
      const shaftA = CreateBox("builtFcArrowS", { width: 0.0025, height: 0.0006, depth: 0.012 }, scene);
      shaftA.position.set(0, this.fcY + 0.0003, -0.002);
      this.add(shaftA, arrowM, fcNode);
      const headA = CreateCylinder("builtFcArrowHead", { diameter: 0.009, height: 0.0006, tessellation: 3 }, scene);
      headA.position.set(0, this.fcY + 0.0003, 0.0055);
      headA.rotation.y = Math.PI / 2;
      this.add(headA, arrowM, fcNode);
      // UART 패드(뒤 가장자리: TX2·RX2·5V·GND)
      this.uartPads = [0, 1, 2, 3].map((k) => new Vector3(-0.006 + k * 0.004, this.fcY, -0.0155));
      const upm = mat("builtUartPadMat", rgb("#d4a83c"), 0.9);
      this.uartPads.forEach((pp, k) => {
        const pad = CreateBox(`builtFcUartPad${k}`, { width: 0.0022, height: 0.0003, depth: 0.0026 }, scene);
        pad.position.copyFrom(pp);
        this.add(pad, upm, fcNode);
      });
      // 전원 입력 콘덴서(배터리 선 쪽): 회색 띠가 − 쪽
      const cap = CreateCylinder("builtCap", { diameter: 0.008, height: 0.016, tessellation: 10 }, scene);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(0, 0.004, -0.03);
      this.add(cap, mat("builtCapMat", rgb("#2a2a33"), 0.6));
      const band = CreateCylinder("builtCapBand", { diameter: 0.0083, height: 0.004, tessellation: 10 }, scene);
      band.position.y = -0.006;
      this.add(band, mat("builtCapBandMat", rgb("#b9bcc2"), 0.4), cap);
      this.capBand = band;
    } else {
      if (single && v.pdb === "board") {
        // 분배 보드(아래판 위, 두 판 사이)
        const pdb = CreateBox("builtPdb", { width: 0.045, height: 0.003, depth: 0.045 }, scene);
        pdb.position.y = plateT / 2 + 0.003;
        this.add(pdb, texMat("builtPdbMat", pcbTex(scene, "builtPdbTex", "#1d2a4a", "PDB 60A"), false, 0.4));
        padBoard = { y: plateT / 2 + 0.0045, hx: 0.017, hz: 0.017 };
      }
      // 픽스호크류: 알루미늄 케이스 + 진동 흡수 받침(한 덩어리로 돌려 달 수 있게)
      const fcNode = new TransformNode("builtFcNode", scene);
      fcNode.parent = this.root;
      this.fcNode = fcNode;
      this.fcY = standH + 0.021;
      const box = CreateBox("builtFc", { width: 0.05, height: 0.018, depth: 0.08 }, scene);
      box.position.y = standH + 0.012;
      this.add(box, mat("builtFcCase", rgb("#c7ccd1"), 0.6), fcNode);
      const lbl = CreateBox("builtFcStripe", { width: 0.051, height: 0.004, depth: 0.02 }, scene);
      lbl.position.set(0, standH + 0.016, 0.025);
      this.add(lbl, mat("builtFcStripeMat", rgb("#e8762b")), fcNode);
      const arrow = CreateBox("builtFcArrow", { width: 0.004, height: 0.0021, depth: 0.03 }, scene);
      arrow.position.set(0, standH + 0.0215, 0);
      this.add(arrow, mat("builtFcArrowMat", rgb("#111"), 0.1), fcNode);
      const headA = CreateCylinder("builtFcArrowHead", { diameter: 0.012, height: 0.0021, tessellation: 3 }, scene);
      headA.position.set(0, standH + 0.0215, 0.018);
      headA.rotation.y = Math.PI / 2;
      this.add(headA, mat("builtFcArrowHeadMat", rgb("#111"), 0.1), fcNode);
      // 뒤쪽 커넥터(TELEM·GPS 포트): UART 선이 꽂히는 자리
      this.uartPads = [0, 1, 2, 3].map((k) => new Vector3(-0.009 + k * 0.006, standH + 0.012, -0.0405));
    }

    // 스택 나사: 30.5mm 간격 기둥에 나일론 너트(위에서), 픽스호크는 윗판 방진 받침 나사
    const stackSites: BoltSite[] = [];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        stackSites.push(
          v.fcBoard === "stack"
            ? { p: new Vector3(sx * 0.01525, 0.019 + 0.00175, sz * 0.01525), up: false, nut: true }
            : { p: new Vector3(sx * 0.03, standH + plateT / 2, sz * 0.03), up: false },
        );
    this.sites.set("stack", stackSites);
    // 방진 고무(그로밋, 보드 구멍에 끼움) / 방진 받침(비행제어기 아래 네 모서리)
    const rubber = mat("builtDamperMat", rgb("#262626"), 0.05);
    stackSites.forEach((st, k) => {
      const d = CreateCylinder(
        `builtDamper${k}`,
        { diameter: st.nut ? 0.0065 : 0.009, height: st.nut ? 0.0035 : 0.005, tessellation: 14 },
        scene,
      );
      d.position.set(st.p.x, st.nut ? this.fcY - 0.00175 : st.p.y + 0.0025, st.p.z);
      this.add(d, rubber);
    });

    // ── 배터리(라벨·스트랩·전선·커넥터) ──
    const [bl, bw, bh] = (v.battMm ?? (fpv ? [75, 35, 38] : agri ? [250, 200, 120] : [140, 45, 35])).map(
      (x) => x / 1000,
    );
    const bat = CreateBox("builtBattery", { width: bw, height: bh, depth: bl }, scene);
    const battY = fpv ? standH + plateT + bh / 2 + 0.002 : agri ? -bh / 2 - 0.01 : standH + plateT + bh / 2 + 0.002;
    bat.position.set(0, battY, fpv ? -0.005 : 0);
    this.add(bat, texMat("builtBattMat", battTex(scene, v.battCells, v.battMah), false, 0.5));
    const strap = CreateBox("builtStrap", { width: bw + 0.004, height: bh + 0.004, depth: fpv ? 0.015 : 0.02 }, scene);
    strap.position.copyFrom(bat.position);
    this.add(strap, mat("builtStrapMat", rgb("#222"), 0.05));
    const leadMat = mat("builtLeadRed", rgb("#c8201e"), 0.4);
    const leadBlk = mat("builtLeadBlk", rgb("#3a3d42"), 0.9);
    for (const [dx, m] of [
      [-0.004, leadMat],
      [0.004, leadBlk],
    ] as const) {
      const p0 = new Vector3(dx, battY, -bl / 2);
      const lead = CreateTube(
        "builtLead",
        {
          path: [p0, p0.add(new Vector3(0, 0, -0.02)), new Vector3(dx, standH * 0.5, -plateL * 0.5 - 0.02)],
          radius: fpv ? 0.0022 : 0.003,
          tessellation: 8,
        },
        scene,
      );
      this.add(lead, m);
    }
    const xt = CreateBox("builtXt", { width: 0.016, height: 0.008, depth: 0.016 }, scene);
    xt.position.set(0, standH * 0.5, -plateL * 0.5 - 0.03);
    this.add(xt, mat("builtXtMat", rgb("#e7c21a"), 0.4));
    this.xtPos = xt.position.clone();
    // 기체 쪽 배터리 선(피그테일): 변속기·분배 보드 뒤 + · − 패드 → XT 커넥터
    if (!agri) {
      const by = padBoard ? padBoard.y : plateT / 2;
      const bz = padBoard ? -padBoard.hz - 0.002 : -plateL * 0.3;
      const gap = fpv ? 0.004 : 0.008;
      this.battPads = [new Vector3(-gap, by, bz), new Vector3(gap, by, bz)];
      const pm = mat("builtBattPadMat", rgb("#d4a83c"), 0.9);
      const mark = [mat("builtBattMarkP", rgb("#d02020"), 0.1), mat("builtBattMarkN", rgb("#f2f2f2"), 0.1)];
      this.battPads.forEach((pp, k) => {
        const k2 = fpv ? 1 : 1.6;
        const pad = CreateBox(`builtBattPad${k}`, { width: 0.003 * k2, height: 0.0003, depth: 0.004 * k2 }, scene);
        pad.position.copyFrom(pp);
        this.add(pad, pm);
        // 실크 표시(+ 빨강, − 흰색)
        const dot = CreateBox(
          `builtBattPadMark${k}`,
          { width: 0.0012 * k2, height: 0.0002, depth: 0.0012 * k2 },
          scene,
        );
        dot.position.copyFrom(pp).addInPlace(new Vector3(0, 0, 0.0035 * k2));
        this.add(dot, mark[k]);
      });
      this.pigRed = mat("builtPigRed", rgb("#c8201e"), 0.4);
      this.pigBlk = mat("builtPigBlk", rgb("#3a3d42"), 0.9);
      this.battPads.forEach((pp, k) => {
        const end = xt.position.add(new Vector3((k ? 1 : -1) * 0.004, 0, 0.008));
        const mid = Vector3.Lerp(pp, end, 0.5).add(new Vector3(0, 0.006, 0));
        const w = CreateTube(
          `motorWire-battlead-${k}`,
          { path: [pp.add(new Vector3(0, 0.0012, 0)), mid, end], radius: fpv ? 0.0018 : 0.0025, tessellation: 8 },
          scene,
        );
        this.add(w, k ? this.pigBlk! : this.pigRed!);
        this.pigtail.push(w);
      });
    }

    // ── 수신기(작은 기판, 뒤쪽 윗판 위) ──
    {
      const k = agri ? 2.5 : 1;
      const rx = CreateBox("builtRx", { width: 0.012 * k, height: 0.004 * k, depth: 0.02 * k }, scene);
      // FPV는 두 판 사이 스택 뒤(스탠드오프에 케이블 타이), 중형·방제기는 윗판 위
      this.rxPos = fpv
        ? new Vector3(0.012, standH - 0.006, -plateL * 0.36)
        : new Vector3(agri ? 0.1 : 0.035, standH + plateT / 2 + 0.002 * k, -plateL * 0.32);
      rx.position.copyFrom(this.rxPos);
      this.add(rx, texMat("builtRxMat", pcbTex(scene, "builtRxTex", "#1d1d6b", "RX"), false, 0.4));
    }

    // ── GPS·짐벌·FPV 카메라·영상 송신기 ──
    if (v.gps) {
      const mastH = fpv ? 0.02 : 0.09;
      const mast = CreateCylinder("builtGpsMast", { diameter: 0.006, height: mastH }, scene);
      mast.position.set(0, standH + mastH / 2, -plateL * 0.3);
      this.add(mast, mat("builtMast", rgb("#202020")));
      const puck = CreateCylinder("builtGps", { diameter: fpv ? 0.022 : 0.06, height: 0.014, tessellation: 24 }, scene);
      this.gpsPos = new Vector3(0, standH + mastH, -plateL * 0.3);
      puck.position.set(0, standH + mastH + 0.007, -plateL * 0.3);
      this.add(puck, mat("builtGpsMat", rgb("#e9eaec"), 0.5));
      const arr = CreateBox("builtGpsArrow", { width: 0.004, height: 0.0015, depth: fpv ? 0.01 : 0.025 }, scene);
      arr.position.set(0, standH + mastH + 0.0148, -plateL * 0.3);
      this.add(arr, mat("builtGpsArrowMat", rgb("#e8762b")));
    }
    if (v.fpvCam) {
      const cage = CreateBox("builtFpvCam", { width: 0.019, height: 0.019, depth: 0.02 }, scene);
      cage.position.set(0, standH / 2, plateL / 2 - 0.006);
      cage.rotation.x = -0.45;
      this.add(cage, mat("builtFpvCamMat", rgb("#1a1a1a"), 0.3));
      const lens = CreateCylinder("builtFpvLens", { diameter: 0.014, height: 0.012, tessellation: 18 }, scene);
      lens.rotation.x = Math.PI / 2 - 0.45;
      lens.position.set(0, standH / 2 + 0.005, plateL / 2 + 0.008);
      this.add(lens, mat("builtFpvLensMat", rgb("#0a1330"), 0.9));
    }
    if (v.vtx) {
      // 영상 송신기 본체(윗판 뒤쪽): 나사 2개로 고정
      const unit = CreateBox("builtVtxUnit", { width: 0.03, height: 0.01, depth: 0.03 }, scene);
      const uy = standH + plateT / 2 + 0.005;
      unit.position.set(0, uy, -plateL * 0.22);
      this.add(unit, mat("builtVtxUnitMat", rgb("#6d7176"), 0.5));
      this.sites.set(
        "vtx",
        [-1, 1].map((sx) => ({ p: new Vector3(sx * 0.011, uy + 0.005, -plateL * 0.22 + 0.011), up: false })),
      );
      const ant = CreateCylinder("builtVtxAnt", { diameter: 0.003, height: 0.05 }, scene);
      ant.position.set(0, standH + 0.02, -plateL / 2 - 0.015);
      ant.rotation.x = -0.6;
      this.add(ant, mat("builtAntMat", rgb("#222")));
      const cap = CreateSphere("builtVtxCap", { diameter: 0.014, segments: 8 }, scene);
      cap.position.set(0, standH + 0.04, -plateL / 2 - 0.03);
      this.add(cap, mat("builtAntCap", rgb("#d23c3c"), 0.2));
    }
    if (v.gimbal) {
      const mount = CreateBox("builtGimbalMount", { width: 0.04, height: 0.012, depth: 0.04 }, scene);
      mount.position.set(0, -0.012, plateL / 2 - 0.02);
      this.add(mount, mat("builtGimbalMountMat", rgb("#303236")));
      // 짐벌 받침 나사 4개(아래판 위에서 아래로)
      this.sites.set(
        "gimbal",
        [-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) => ({ p: new Vector3(sx * 0.014, plateT / 2, plateL / 2 - 0.02 + sz * 0.014), up: false })),
        ),
      );
      const cam = CreateBox("builtGimbalCam", { width: 0.045, height: 0.04, depth: 0.05 }, scene);
      cam.position.set(0, -0.045, plateL / 2 - 0.01);
      this.add(cam, mat("builtGimbalCamMat", rgb("#2b2d31"), 0.4));
      const lens = CreateCylinder("builtGimbalLens", { diameter: 0.024, height: 0.012, tessellation: 20 }, scene);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, -0.045, plateL / 2 + 0.02);
      this.add(lens, mat("builtGimbalLensMat", rgb("#06102a"), 0.9));
    }
    if (agri && v.tankL) {
      const r = Math.cbrt(v.tankL / 1000 / (Math.PI * 1.4)) * 1.0;
      const tank = CreateCylinder("builtTank", { diameter: r * 2, height: r * 2.8, tessellation: 24 }, scene);
      tank.position.set(0, -r * 1.4 - 0.05, 0);
      const tm = mat("builtTankMat", rgb("#e9eef2"), 0.3);
      tm.alpha = 0.92;
      this.add(tank, tm);
    }

    // ── 착륙 다리 ──
    if (!fpv) {
      const legMat = mat("builtLeg", rgb("#1d1e20"), 0.3);
      const spread = agri ? 0.32 : 0.09;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = CreateCylinder("builtLegTube", { diameter: agri ? 0.025 : 0.012, height: skid * 1.05 }, scene);
          leg.position.set(sx * spread * 0.8, -skid / 2, sz * spread * 0.6);
          leg.rotation.z = sx * 0.18;
          this.add(leg, legMat);
        }
        const rail = CreateCylinder("builtSkid", { diameter: agri ? 0.03 : 0.014, height: spread * 2.4 }, scene);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(sx * (spread * 0.8 + Math.tan(0.18) * skid * 0.5), -skid + 0.008, 0);
        this.add(rail, legMat);
      }
    }

    // ── 암·모터·프롭 ──
    // 암은 통짜 카본(구멍 없음) — 나사 구멍만 따로 뚫는다
    const armMat = texMat("builtArm", carbonTex(scene, "builtArmTex"));
    const [sd, sh] = (() => {
      const m = /^(\d{2})(\d{2})/.exec(v.stator ?? "");
      if (m) return [Number(m[1]) / 1000, Number(m[2]) / 1000];
      return fpv ? [0.022, 0.007] : agri ? [0.09, 0.025] : [0.022, 0.016];
    })();
    const bellD = sd + (agri ? 0.02 : 0.006);
    const bellH = sh + (agri ? 0.03 : 0.009);
    const bellMat = texMat(
      "builtBell",
      bellTex(scene, v.motorColor ?? (fpv ? "#c0242d" : agri ? "#2a2b2e" : "#26282c")),
      false,
      0.6,
    );
    const capMat = mat("builtBellCap", rgb(v.motorColor ?? (fpv ? "#c0242d" : "#2a2b2e")), 0.7);
    const baseMat = mat("builtMotorBase", rgb("#2a2b2e"), 0.4);
    const copper = mat("builtCopper", rgb("#b8692a"), 0.8);
    const steel = mat("builtShaft", rgb("#cfd3d7"), 0.9);
    const propCol = fpv ? new Color3(0.15, 0.55, 0.95) : new Color3(0.08, 0.08, 0.09);
    const propMat = mat("builtProp", propCol, 0.5);
    if (fpv) propMat.alpha = 0.85;
    const blurM = mat("builtBlur", propCol.scale(0.8).add(new Color3(0.25, 0.25, 0.27)));
    blurM.alpha = 0.22;
    blurM.backFaceCulling = false;
    const wireMat = mat("builtMotorWire", rgb("#111"), 0.2);

    const n = layout.length / 3;
    // 비행제어기 모터 출력(M1~): FPV는 보드 앞 가장자리 패드, 픽스호크류는 뒤쪽 출력 핀 줄
    if (this.fcNode) {
      const outM = mat("builtFcOutMat", rgb("#d4a83c"), 0.9);
      const gap = fpv ? 0.004 : Math.min(0.006, 0.04 / Math.max(1, n - 1));
      for (let j = 0; j < n; j++) {
        const pin = CreateBox(
          `builtFcOut${j}`,
          fpv ? { width: 0.0022, height: 0.0003, depth: 0.0026 } : { width: 0.0035, height: 0.005, depth: 0.002 },
          scene,
        );
        const x = (j - (n - 1) / 2) * gap;
        this.fcOutSide = !fpv;
        if (fpv) pin.position.set(x, this.fcY, 0.0155);
        else pin.position.set(x, standH + 0.006, -0.0405);
        this.add(pin, outM, this.fcNode);
      }
    }
    for (let i = 0; i < n; i++) {
      const mx = layout[i * 3];
      const mz = layout[i * 3 + 1];
      const cw = layout[i * 3 + 2] > 0.5;
      const r = Math.hypot(mx, mz) || R;
      const az = Math.atan2(mx, mz);
      const holder = new TransformNode(`armHold${i}`, scene);
      holder.parent = this.root;
      holder.rotation.y = az;
      // 암 기준(옆 x, 바깥쪽 z) → 기체 기준
      const loc = (x: number, y: number, z: number) =>
        new Vector3(x * Math.cos(az) + z * Math.sin(az), y, -x * Math.sin(az) + z * Math.cos(az));
      const frameSites = this.sites.get("frame") ?? [];
      this.sites.set("frame", frameSites);
      const motorSites: BoltSite[] = [];
      this.sites.set(`motor${i}`, motorSites);
      // 모터 나사 구멍 간격(16×16mm 등): 스테이터 지름에 비례
      const hs = fpv ? 0.008 : sd * 0.36;
      if (fpv) {
        // 넓적한 카본 암(두께 5mm), 모터 쪽 둥근 끝
        const armW = (v.armMm ?? 5) / 1000;
        // 암 고정 나사 2개(아래판·암을 아래에서 위로), 모터 나사 4개(암 끝 아래에서 위로)
        for (const d of [0.014, 0.028]) frameSites.push({ p: loc(0, -armW, d), up: true });
        for (const sx of [-1, 1])
          for (const sz of [-1, 1]) motorSites.push({ p: loc(sx * hs, -armW, r + sz * hs), up: true });
        const arm = CreateBox(`arm${i}`, { width: 0.024, height: armW, depth: r }, scene);
        arm.position.set(0, -armW / 2, r / 2);
        arm.parent = holder;
        arm.material = armMat;
        this.meshes.push(arm);
        const pad = CreateCylinder(`armPad${i}`, { diameter: 0.03, height: armW, tessellation: 20 }, scene);
        pad.position.set(mx, -armW / 2, mz);
        this.add(pad, armMat);
      } else {
        // 카본 관 암 + 모터 마운트 + 접이식 관절
        const tubeD = (v.armMm ?? (agri ? 30 : 16)) / 1000;
        const arm = CreateCylinder(`arm${i}`, { diameter: tubeD, height: r - bellD / 2, tessellation: 16 }, scene);
        arm.rotation.x = Math.PI / 2;
        arm.position.set(0, standH / 2, (r - bellD / 2) / 2 + plateW * 0.15);
        arm.parent = holder;
        arm.material = armMat;
        this.meshes.push(arm);
        const joint = CreateBox(`armJoint${i}`, { width: tubeD * 1.8, height: tubeD * 1.6, depth: tubeD * 2.2 }, scene);
        // 관절 고정 나사(위에서 아래로), 모터 마운트 나사(마운트 아래에서 위로)
        const jTop = standH / 2 + tubeD * 0.8;
        const jz = plateL * 0.55;
        const offs = agri
          ? [
              [-0.5, -0.6],
              [0.5, -0.6],
              [-0.5, 0.6],
              [0.5, 0.6],
            ]
          : [
              [0, -0.6],
              [0, 0.6],
            ];
        for (const [ox, oz] of offs) frameSites.push({ p: loc(ox * tubeD, jTop, jz + oz * tubeD), up: false });
        for (const sx of [-1, 1])
          for (const sz of [-1, 1]) motorSites.push({ p: loc(sx * hs, standH / 2 + tubeD / 2, r + sz * hs), up: true });
        joint.position.set(0, standH / 2, plateL * 0.55);
        joint.parent = holder;
        joint.material = baseMat;
        this.meshes.push(joint);
        const mount = CreateBox(`motorMount${i}`, { width: bellD * 1.1, height: 0.004, depth: bellD * 1.1 }, scene);
        mount.position.set(mx, standH / 2 + tubeD / 2 + 0.002, mz);
        this.add(mount, baseMat);
      }
      const baseY = fpv ? 0 : standH / 2 + (v.armMm ?? (agri ? 30 : 16)) / 1000 / 2 + 0.004;
      // 모터: 스테이터 받침 → 구리 권선(틈) → 벨(냉각 구멍) → 윗뚜껑 → 축·프롭 너트
      const base = CreateCylinder(
        `motorBase${i}`,
        { diameter: bellD * 0.92, height: bellH * 0.22, tessellation: 24 },
        scene,
      );
      base.position.set(mx, baseY + bellH * 0.11, mz);
      this.add(base, baseMat);
      const wind = CreateCylinder(`motorWinding${i}`, { diameter: sd, height: bellH * 0.12, tessellation: 24 }, scene);
      wind.position.set(mx, baseY + bellH * 0.27, mz);
      this.add(wind, copper);
      const bell = CreateCylinder(`motorBell${i}`, { diameter: bellD, height: bellH * 0.66, tessellation: 28 }, scene);
      bell.position.set(mx, baseY + bellH * 0.66, mz);
      this.add(bell, bellMat);
      const cap = CreateCylinder(
        `motorCap${i}`,
        { diameter: bellD * 0.96, height: bellH * 0.08, tessellation: 28 },
        scene,
      );
      cap.position.set(mx, baseY + bellH * 1.0, mz);
      this.add(cap, capMat);
      const shaft = CreateCylinder(
        `motorShaft${i}`,
        { diameter: agri ? 0.012 : 0.005, height: bellH * 0.5, tessellation: 10 },
        scene,
      );
      shaft.position.set(mx, baseY + bellH * 1.2, mz);
      this.add(shaft, steel);
      if (!fpv) {
        // 셀프 타이트닝 프롭 너트: 시계용은 검정, 반시계용은 은색(회전 방향별 모터)
        const nut = CreateCylinder(
          `motorNut${i}`,
          { diameter: agri ? 0.03 : 0.012, height: agri ? 0.012 : 0.006, tessellation: 6 },
          scene,
        );
        nut.position.set(mx, baseY + bellH * 1.25, mz);
        this.add(nut, i % 2 === 0 ? mat("builtNutCw", rgb("#0c0c0c"), 0.15) : mat("builtNutCcw", rgb("#e3e6ea"), 1));
      }
      // ── 변속기·납땜 자리·전선 ──
      // 바깥쪽 방향과 그에 수직인 방향(패드가 늘어선 방향)
      const out = new Vector3(mx, 0, mz).normalize();
      const along = new Vector3(-out.z, 0, out.x);
      const row = (c: Vector3, k: number, gap: number) =>
        Array.from({ length: k }, (_, j) => c.add(along.scale((j - (k - 1) / 2) * gap)));
      const corner = (b: { y: number; hx: number; hz: number }) =>
        new Vector3(Math.sign(mx || 1) * b.hx, b.y, Math.sign(mz || 1) * b.hz);
      const wireTo = (name: string, a: Vector3, b: Vector3, rad: number, m: StandardMaterial) => {
        const mid = Vector3.Lerp(a, b, 0.5).add(new Vector3(0, 0.003, 0));
        const w = CreateTube(name, { path: [a, mid, b], radius: rad, tessellation: 6 }, scene);
        this.add(w, m);
      };
      const motorEnd = new Vector3(mx * 0.97 - out.x * bellD * 0.4, baseY + 0.002, mz * 0.97 - out.z * bellD * 0.4);
      if (fpv && !single && padBoard) {
        // 4-in-1: 모터선 3가닥을 변속기 모서리 패드에
        const pads = row(corner(padBoard), 3, 0.0034);
        this.solderSites.set(`solder${i}`, { pads, along, size: 1, prefix: "builtEscPad" });
        pads.forEach((pp, k) =>
          wireTo(`motorWire-solder${i}-${k}`, motorEnd, pp.add(new Vector3(0, 0.0006, 0)), 0.0007, wireMat),
        );
      } else if (single && !agri) {
        // 개별 변속기: 암 위(FPV) 또는 관 아래(중형)에 케이블 타이로
        const tubeD = (v.armMm ?? 16) / 1000;
        const d = r * 0.55;
        const escL = fpv ? 0.033 : 0.05;
        const escH = fpv ? 0.006 : 0.008;
        const ey = fpv ? escH / 2 + 0.0005 : standH / 2 - tubeD / 2 - escH / 2 - 0.001;
        const ec = loc(0, ey, d);
        const esc = CreateBox(`builtEscArm${i}`, { width: fpv ? 0.016 : 0.022, height: escH, depth: escL }, scene);
        esc.position.copyFrom(ec);
        esc.rotation.y = az;
        this.add(esc, mat(`builtEscArmMat${i}`, rgb(fpv ? "#20262e" : "#1d3c8c"), 0.5));
        const tie = CreateBox(`builtEscTie${i}`, { width: 0.002, height: escH + 0.004, depth: 0.0025 }, scene);
        tie.position.copyFrom(ec);
        tie.rotation.y = az;
        this.add(tie, mat(`builtEscTieMat${i}`, rgb("#111"), 0.1));
        if (fpv) {
          // 모터선은 변속기 바깥 끝 패드 3개에 납땜
          const pads = row(loc(0, escH + 0.0005, d + escL / 2 - 0.003), 3, 0.0045);
          this.solderSites.set(`solder${i}`, { pads, along, size: 1, prefix: "builtEscPad" });
          pads.forEach((pp, k) =>
            wireTo(`motorWire-solder${i}-${k}`, motorEnd, pp.add(new Vector3(0, 0.0006, 0)), 0.0007, wireMat),
          );
        } else {
          // 중형: 모터와 변속기는 바나나 커넥터(납땜 없음) — 꽂는 단계(plug)부터 보인다
          const plugAt = loc(0, ey, d + escL / 2 + 0.012);
          wireTo(`motorWire-plug${i}-9`, motorEnd, plugAt, 0.002, wireMat);
          this.bulletFrom[i] = plugAt;
          this.bullets[i] = row(loc(0, ey, d + escL / 2 + 0.002), 3, 0.006);
        }
        this.sigFrom[i] = loc(0, ey, d - escL / 2);
        // 변속기 전원선(빨강·검정)을 분배 보드 / 프레임 아래판 패드에
        const key = fpv ? `power${i}` : `solder${i}`;
        // 중형은 관 암이 패드 위를 지나가므로 암 옆(두 암 사이 쪽)으로 비켜 둔다
        const pads =
          padBoard && v.pdb !== "frame"
            ? row(corner(padBoard).add(fpv ? Vector3.Zero() : along.scale(0.012)), 2, fpv ? 0.0042 : 0.006)
            : v.pdb === "frame"
              ? row(
                  out
                    .scale(plateW * 0.3)
                    .add(along.scale(plateW * 0.17))
                    .add(new Vector3(0, plateT / 2, 0)),
                  2,
                  0.007,
                )
              : null;
        if (pads) {
          this.solderSites.set(key, {
            pads,
            along,
            size: fpv ? 1.2 : 1.7,
            prefix: v.pdb === "frame" ? "builtPlatePad" : "builtPdbPad",
          });
          const start = loc(0, ey, d - escL / 2);
          const red = mat("builtEscLeadRed", rgb("#c8201e"), 0.4);
          const blk = mat("builtEscLeadBlk", rgb("#3a3d42"), 0.9);
          pads.forEach((pp, k) =>
            wireTo(
              `motorWire-${key}-${k}`,
              start.add(along.scale((k - 0.5) * 0.004)),
              pp.add(new Vector3(0, 0.0008, 0)),
              fpv ? 0.0011 : 0.0018,
              k === 0 ? red : blk,
            ),
          );
        }
      } else {
        // 모터선 3가닥(암을 따라 몸체로)
        wireTo(`motorWire${i}`, motorEnd, new Vector3(mx * 0.2, standH * 0.3, mz * 0.2), fpv ? 0.0012 : 0.002, wireMat);
      }
      // LED(앞 초록·뒤 빨강)
      const front = mz > 0;
      const led = CreateSphere(`builtLed${i}`, { diameter: fpv ? 0.006 : 0.012, segments: 6 }, scene);
      led.position.set(mx * 0.85, baseY - 0.004, mz * 0.85);
      this.add(led, mat(`builtLedMat${i}`, front ? new Color3(0.2, 1, 0.4) : new Color3(1, 0.15, 0.1), 0, true));
      this.leds.push({ mesh: led, front });

      // 프롭(비틀린 날개) + 허브 + 너트
      const spin = new TransformNode(`spin${i}`, scene);
      spin.parent = this.root;
      spin.position.set(mx, Math.max(rotorH, baseY + bellH * 1.15), mz);
      const blades: Mesh[] = [];
      const pitchM = v.propPitch * 0.0254;
      const chord = propR * (fpv ? 0.3 : 0.18);
      for (let b = 0; b < v.propBlades; b++) {
        const bm = blade(scene, `blade${i}-${b}`, propR, pitchM, chord, cw ? 1 : -1);
        bm.rotation.y = (b * 2 * Math.PI) / v.propBlades;
        this.add(bm, propMat, spin);
        blades.push(bm);
      }
      // 반대 방향용 프롭(조립에서 잘못 고르면 이것이 달린다, 평소에는 숨김)
      const alt: Mesh[] = [];
      for (let b = 0; b < v.propBlades; b++) {
        const bm = blade(scene, `blade${i}-alt${b}`, propR, pitchM, chord, cw ? -1 : 1);
        bm.rotation.y = (b * 2 * Math.PI) / v.propBlades;
        this.add(bm, propMat, spin);
        bm.setEnabled(false);
        alt.push(bm);
      }
      const hub = CreateCylinder(`propHub${i}`, { diameter: propR * 0.22, height: 0.008, tessellation: 18 }, scene);
      this.add(hub, propMat, spin);
      const nut = CreateCylinder(`propNut${i}`, { diameter: propR * 0.1, height: 0.008, tessellation: 6 }, scene);
      nut.position.y = 0.008;
      this.add(nut, steel, spin);
      const blur = CreateDisc(`blur${i}`, { radius: propR, tessellation: 40, sideOrientation: Mesh.DOUBLESIDE }, scene);
      blur.rotation.x = Math.PI / 2;
      blur.position.set(mx, spin.position.y + 0.002, mz);
      blur.isPickable = false;
      blur.visibility = 0;
      this.add(blur, blurM);
      this.rotors.push({ spin, blades, alt, hub, nut, blur, dir: cw ? 1 : -1, angle: (i * Math.PI) / 3 });
    }
    // 방제기 살포 계통: 약통 아래 펌프 → 유량계 → 호스 → 모터 아래 노즐, 접이식 암 관절의 잠금 슬리브
    if (agri) {
      const tr = v.tankL ? Math.cbrt(v.tankL / 1000 / (Math.PI * 1.4)) : 0.12;
      const tankY = -tr * 1.4 - 0.05;
      this.tankPos = new Vector3(0, tankY, 0);
      const pumpP = new Vector3(tr + 0.07, tankY - tr * 0.8, 0);
      const flowP = new Vector3(tr + 0.07, tankY - tr * 0.8, 0.13);
      this.pumpPos = pumpP;
      const pump = CreateBox("builtPump", { width: 0.08, height: 0.06, depth: 0.12 }, scene);
      pump.position.copyFrom(pumpP);
      this.add(pump, mat("builtPumpMat", rgb("#2b2d31"), 0.4));
      const flow = CreateCylinder("builtFlow", { diameter: 0.035, height: 0.06, tessellation: 16 }, scene);
      flow.rotation.x = Math.PI / 2;
      flow.position.copyFrom(flowP);
      this.add(flow, mat("builtFlowMat", rgb("#3a78c2"), 0.4));
      const hoseM = mat("builtHoseMat", rgb("#e8e2c8"), 0.2);
      hoseM.alpha = 0.85;
      const tube = (name: string, a: Vector3, b: Vector3, via?: Vector3[]) => {
        const path = via ? [a, ...via, b] : [a, Vector3.Lerp(a, b, 0.5).add(new Vector3(0, -0.03, 0)), b];
        this.add(CreateTube(name, { path, radius: 0.006, tessellation: 8 }, scene), hoseM);
      };
      tube("builtHose0", new Vector3(0, tankY - tr * 1.4, 0), pumpP.add(new Vector3(-0.04, 0, -0.04)));
      tube("builtHose1", pumpP.add(new Vector3(0, 0, 0.06)), flowP.add(new Vector3(0, 0, -0.03)));
      const nozM = mat("builtNozzleMat", rgb("#d64541"), 0.3);
      const armD = (v.armMm ?? 30) / 1000;
      const openM = mat("builtSleeveOpen", rgb("#d64541"), 0.3);
      const lockM = mat("builtSleeveLock", rgb("#3fbf6f"), 0.3);
      this.sleeveMat = { open: openM, locked: lockM };
      for (let i = 0; i < n; i++) {
        const mx = layout[i * 3];
        const mz = layout[i * 3 + 1];
        const p = new Vector3(mx * 0.9, standH / 2 - armD / 2 - 0.045, mz * 0.9);
        const noz = CreateCylinder(
          `builtNozzle${i}`,
          { diameterTop: 0.014, diameterBottom: 0.022, height: 0.045, tessellation: 12 },
          scene,
        );
        noz.position.copyFrom(p);
        this.add(noz, nozM);
        this.nozzlePos[i] = p;
        // 노즐 호스: 유량계에서 위로 올라 판 아래로, 암 아래를 따라 노즐까지(공중을 가로지르지 않게)
        const yu = standH / 2 - armD / 2 - 0.012;
        const top = flowP.add(new Vector3(0, 0.03, 0));
        tube(`builtHoseN${i}`, top, p.add(new Vector3(0, 0.022, 0)), [
          new Vector3(flowP.x * 0.6, yu, flowP.z * 0.6),
          new Vector3(mx * 0.3, yu, mz * 0.3),
          new Vector3(mx * 0.88, yu, mz * 0.88),
        ]);
        // 잠금 슬리브: 관절(암 기준 z = 판 길이의 0.55) 바로 바깥
        const az = Math.atan2(mx, mz);
        const zj = plateL * 0.55 + armD * 1.6;
        const sp = new Vector3(Math.sin(az) * zj, standH / 2, Math.cos(az) * zj);
        const sl = CreateCylinder(
          `builtSleeve${i}`,
          { diameter: armD * 1.5, height: armD * 1.3, tessellation: 16 },
          scene,
        );
        sl.rotation.x = Math.PI / 2;
        sl.rotation.y = az;
        sl.position.copyFrom(sp);
        this.add(sl, lockM);
        this.sleeves[i] = { mesh: sl, pos: sp };
      }
    }
    this.buildScrews(agri, mat);
    this.buildSolder(mat);
    this.buildBench(mat, skid, fpv, plateW, plateL, standH, propR);
  }

  /** 납땜 패드(금도금)·납(방울)·인두·실납·플럭스·연기 */
  private buildSolder(mat: (name: string, c: Color3, spec?: number, emissive?: boolean) => StandardMaterial) {
    const scene = this.scene;
    for (const [key, site] of this.solderSites) {
      const list: SolderPad[] = [];
      const ang = Math.atan2(site.along.x, site.along.z) - Math.PI / 2;
      site.pads.forEach((pp, j) => {
        const k = site.size;
        const pad = CreateBox(
          `${site.prefix}-${key}-${j}`,
          { width: 0.0026 * k, height: 0.0003, depth: 0.0036 * k },
          scene,
        );
        pad.position.copyFrom(pp);
        pad.rotation.y = ang;
        const padMat = mat(`builtPadMat-${key}-${j}`, rgb("#d4a83c"), 0.9);
        this.add(pad, padMat);
        const blob = CreateSphere(`solderBlob-${key}-${j}`, { diameter: 0.0028 * k, segments: 10 }, scene);
        blob.position.copyFrom(pp).addInPlace(new Vector3(0, 0.0007 * k, 0));
        blob.rotation.y = ang;
        blob.scaling.set(1.05, 0.55, 1.25);
        const blobMat = mat(`solderBlobMat-${key}-${j}`, rgb("#d9dde2"), 1);
        blobMat.specularPower = 64;
        blob.parent = this.root;
        blob.material = blobMat;
        list.push({ pad, padMat, blob, blobMat, rest: pp.clone() });
      });
      this.solderPads.set(key, list);
    }
    // 인두: 원뿔 팁 → 쇠 대 → 손잡이(고무 손잡이). 팁 끝이 원점
    const iron = new TransformNode("builtIron", scene);
    iron.parent = this.root;
    const tipMat = mat("builtIronTip", rgb("#c9ccd0"), 0.9);
    const tip = CreateCylinder("builtIronTipM", { diameterTop: 0.0026, diameterBottom: 0.0004, height: 0.007 }, scene);
    tip.position.y = 0.0035;
    tip.parent = iron;
    tip.material = tipMat;
    const shaft = CreateCylinder("builtIronShaft", { diameter: 0.0045, height: 0.03, tessellation: 14 }, scene);
    shaft.position.y = 0.007 + 0.015;
    shaft.parent = iron;
    shaft.material = mat("builtIronShaftMat", rgb("#8f9399"), 0.8);
    const grip = CreateCylinder("builtIronGrip", { diameter: 0.012, height: 0.07, tessellation: 18 }, scene);
    grip.position.y = 0.037 + 0.035;
    grip.parent = iron;
    grip.material = mat("builtIronGripMat", rgb("#2b6cb0"), 0.2);
    iron.setEnabled(false);
    this.iron = iron;
    // 실납(가는 은색 선): 끝이 원점
    const sw = new TransformNode("builtSolderWire", scene);
    sw.parent = this.root;
    const swm = CreateCylinder("builtSolderWireM", { diameter: 0.0008, height: 0.06, tessellation: 8 }, scene);
    swm.position.y = 0.03;
    swm.parent = sw;
    swm.material = mat("builtSolderWireMat", rgb("#cfd2d6"), 0.8);
    sw.setEnabled(false);
    this.solderWire = sw;
    // 플럭스(호박색 반투명 웅덩이)
    const fm = mat("builtFluxMat", rgb("#c98a1c"), 0.6);
    fm.alpha = 0.55;
    const flux = CreateCylinder("builtFlux", { diameter: 0.0045, height: 0.0002, tessellation: 18 }, scene);
    flux.parent = this.root;
    flux.material = fm;
    flux.setEnabled(false);
    this.flux = flux;
    // 연기(플럭스가 타며 오르는 흰 김)
    const sm = mat("builtSmokeMat", rgb("#e8e8e8"), 0, true);
    sm.alpha = 0.35;
    for (let k = 0; k < 5; k++) {
      const p = CreateSphere(`builtSmoke${k}`, { diameter: 0.003, segments: 6 }, scene);
      p.parent = this.root;
      p.material = sm;
      p.isPickable = false;
      p.setEnabled(false);
      this.smoke.push(p);
    }
  }

  /** 작업대 소품: 멀티미터·탐침, 프롭 렌치, 플럭스 펜 */
  private buildBench(
    mat: (name: string, c: Color3, spec?: number, emissive?: boolean) => StandardMaterial,
    skid: number,
    fpv: boolean,
    _plateW: number,
    plateL: number,
    standH: number,
    propR: number,
  ) {
    const scene = this.scene;
    const floor = -(skid + 0.01) + 0.001;
    // 멀티미터(노란 고무 테두리, 화면, 다이얼, 단자) — 기체 옆 바닥에 비스듬히
    const meter = new TransformNode("builtMeter", scene);
    meter.parent = this.root;
    // 뒤쪽 두 모터 사이, 프롭이 닿지 않는 자리
    meter.position.set(0, floor + 0.012, -(plateL * 0.5 + propR * 1.6 + 0.04));
    meter.rotation.set(-0.5, Math.PI, 0);
    const body = CreateBox("builtMeterBody", { width: 0.075, height: 0.024, depth: 0.15 }, scene);
    body.parent = meter;
    body.material = mat("builtMeterBodyMat", rgb("#f2c230"), 0.3);
    const face = CreateBox("builtMeterFace", { width: 0.064, height: 0.002, depth: 0.135 }, scene);
    face.position.y = 0.0125;
    face.parent = meter;
    face.material = mat("builtMeterFaceMat", rgb("#2a2c30"), 0.3);
    const tex = new DynamicTexture("builtMeterTex", { width: 256, height: 128 }, scene, true);
    this.meterTex = tex;
    const scr = CreateBox("builtMeterScreen", { width: 0.052, height: 0.001, depth: 0.03 }, scene);
    scr.position.set(0, 0.0138, 0.04);
    scr.parent = meter;
    const sm = new StandardMaterial("builtMeterScreenMat", scene);
    sm.diffuseTexture = tex;
    sm.emissiveColor = new Color3(0.55, 0.6, 0.5);
    sm.specularColor = Color3.Black();
    scr.material = sm;
    const dial = CreateCylinder("builtMeterDial", { diameter: 0.034, height: 0.004, tessellation: 24 }, scene);
    dial.position.set(0, 0.015, -0.01);
    dial.parent = meter;
    dial.material = mat("builtMeterDialMat", rgb("#1b1c1f"), 0.4);
    const ptr = CreateBox("builtMeterPtr", { width: 0.003, height: 0.002, depth: 0.014 }, scene);
    ptr.position.set(0.004, 0.0175, -0.004);
    ptr.rotation.y = -0.6;
    ptr.parent = meter;
    ptr.material = mat("builtMeterPtrMat", rgb("#f2f2f2"), 0.2);
    const jackM = [mat("builtJackR", rgb("#c8201e"), 0.4), mat("builtJackB", rgb("#3a3d42"), 0.9)];
    this.meterJacks = [];
    [-0.012, 0.012].forEach((x, k) => {
      const j = CreateCylinder(`builtMeterJack${k}`, { diameter: 0.008, height: 0.004, tessellation: 14 }, scene);
      j.position.set(x, 0.015, -0.052);
      j.parent = meter;
      j.material = jackM[k];
    });
    meter.computeWorldMatrix(true);
    // 단자 자리(기체 기준)
    for (const x of [-0.012, 0.012]) {
      const local = new Vector3(x, 0.017, -0.052);
      const w = Vector3.TransformCoordinates(local, meter.computeWorldMatrix(true));
      const inv = this.root.computeWorldMatrix(true).clone().invert();
      this.meterJacks.push(Vector3.TransformCoordinates(w, inv));
    }
    meter.setEnabled(false);
    this.meter = meter;
    // 탐침(빨강·검정): 끝이 원점, 손잡이는 +y
    const probeM = [mat("builtProbeR", rgb("#c8201e"), 0.3), mat("builtProbeB", rgb("#3a3d42"), 0.9)];
    const tipM = mat("builtProbeTip", rgb("#d6d9dd"), 0.9);
    this.probes = [0, 1].map((k) => {
      const pr = new TransformNode(`builtProbe${k}`, scene);
      pr.parent = this.root;
      const tip = CreateCylinder(
        `builtProbeTip${k}`,
        { diameterTop: 0.0018, diameterBottom: 0.0004, height: 0.012, tessellation: 8 },
        scene,
      );
      tip.position.y = 0.006;
      tip.parent = pr;
      tip.material = tipM;
      const grip = CreateCylinder(`builtProbeGrip${k}`, { diameter: 0.006, height: 0.07, tessellation: 12 }, scene);
      grip.position.y = 0.012 + 0.035;
      grip.parent = pr;
      grip.material = probeM[k];
      const guard = CreateCylinder(`builtProbeGuard${k}`, { diameter: 0.009, height: 0.002, tessellation: 12 }, scene);
      guard.position.y = 0.013;
      guard.parent = pr;
      guard.material = probeM[k];
      pr.setEnabled(false);
      return pr;
    });
    this.probeLeads = [0, 1].map((k) => {
      const a0 = this.meterJacks[k];
      const w = CreateTube(
        `builtProbeLead${k}`,
        {
          path: [a0, a0.add(new Vector3(0, 0.02, 0)), a0.add(new Vector3(0, 0.04, 0))],
          radius: 0.0012,
          tessellation: 6,
          updatable: true,
        },
        scene,
      );
      w.parent = this.root;
      w.material = probeM[k];
      w.setEnabled(false);
      return w;
    });
    // 프롭 렌치(소켓 + T 손잡이): 너트에 끼워 돌린다
    const pw = new TransformNode("builtPropWrench", scene);
    pw.parent = this.root;
    const sock = CreateCylinder("builtPwSocket", { diameter: propR * 0.14, height: 0.016, tessellation: 6 }, scene);
    sock.position.y = 0.012;
    sock.parent = pw;
    sock.material = mat("builtPwSocketMat", rgb("#b7bcc1"), 0.8);
    const bar = CreateCylinder("builtPwBar", { diameter: 0.006, height: fpv ? 0.05 : 0.08, tessellation: 10 }, scene);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 0.022;
    bar.parent = pw;
    bar.material = mat("builtPwBarMat", rgb("#c0392b"), 0.3);
    pw.setEnabled(false);
    this.propWrench = pw;
    // 플럭스 펜(호박색 몸통·붓 끝)
    const pen = new TransformNode("builtFluxPen", scene);
    pen.parent = this.root;
    const nib = CreateCylinder(
      "builtFluxNib",
      { diameterTop: 0.003, diameterBottom: 0.0008, height: 0.005, tessellation: 10 },
      scene,
    );
    nib.position.y = 0.0025;
    nib.parent = pen;
    nib.material = mat("builtFluxNibMat", rgb("#e8d9a8"), 0.2);
    const penBody = CreateCylinder("builtFluxPenBody", { diameter: 0.009, height: 0.07, tessellation: 14 }, scene);
    penBody.position.y = 0.005 + 0.035;
    penBody.parent = pen;
    const pbm = mat("builtFluxPenMat", rgb("#d99a1e"), 0.5);
    pbm.alpha = 0.85;
    penBody.material = pbm;
    pen.setEnabled(false);
    this.fluxPen = pen;
    void standH;
  }

  private drawMeter(text: string, alarm: boolean) {
    if (!this.meterTex || text === this.meterText) return;
    this.meterText = text;
    const g = this.meterTex.getContext() as unknown as CanvasRenderingContext2D;
    g.save();
    // 멀티미터를 기체 쪽으로 돌려 놓았으니 글씨를 뒤집어 그린다(바깥에서 바로 읽히게)
    g.translate(256, 128);
    g.rotate(Math.PI);
    g.fillStyle = alarm ? "#d9c27a" : "#9fb39a";
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = "#151515";
    g.font = "bold 72px monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 70);
    g.font = "bold 22px monospace";
    g.textAlign = "left";
    g.fillText(alarm ? "))) BEEP" : "Ω  ·)))", 10, 20);
    g.restore();
    this.meterTex.update();
  }

  /** 루트 기준 자리 → 비행제어기를 돌린 만큼 돌린 자리 */
  private onFc(p: Vector3) {
    const a = this.fcNode?.rotation.y ?? 0;
    return new Vector3(p.x * Math.cos(a) + p.z * Math.sin(a), p.y, -p.x * Math.sin(a) + p.z * Math.cos(a));
  }

  private uartFor(device: string) {
    let u = this.uart.get(device);
    if (u) return u;
    const gps = device === "GPS";
    const base = gps ? this.gpsPos : this.rxPos;
    if (!base) return null;
    const pins = [0, 1, 2, 3].map((k) =>
      gps
        ? base.add(new Vector3(-0.0045 + k * 0.003, -0.002, -0.004))
        : base.add(new Vector3(-0.0045 + k * 0.003, 0.002, 0.009)),
    );
    const cols = ["#f1c40f", "#f2f2f2", "#c8201e", "#3a3d42"];
    const wires = pins.map((pp, k) => {
      const w = CreateTube(
        `uart-${device}-${k}`,
        {
          path: [pp, pp.add(new Vector3(0, 0.004, 0)), pp.add(new Vector3(0, 0.008, 0))],
          radius: 0.0005,
          tessellation: 6,
          updatable: true,
        },
        this.scene,
      );
      w.parent = this.root;
      const m = new StandardMaterial(`uartMat-${device}-${k}`, this.scene);
      m.diffuseColor = rgb(cols[k]);
      m.specularColor = new Color3(0.2, 0.2, 0.2);
      w.material = m;
      w.setEnabled(false);
      return w;
    });
    u = { pins, wires, links: {} };
    this.uart.set(device, u);
    return u;
  }

  /**
   * 나사·납땜 말고 다른 단계의 3D: 비행제어기 방향(돌리는 대로), UART 선(이은 대로, 엇갈림이 보임),
   * 배터리 선 극성(빨강이 간 패드)·콘덴서 띠, 멀티미터 탐침·화면, 프롭(고른 방향의 날개가 내려앉고 프롭 렌치로 너트)
   */
  setStepLive(live: StepLive | null, current: string | null, done: Set<string>, t: number) {
    // 비행제어기 방향
    if (live?.kind === "orient") this.fcDeg = live.deg;
    if (this.fcNode) {
      const target = (this.fcDeg * Math.PI) / 180;
      this.fcNode.rotation.y += (target - this.fcNode.rotation.y) * 0.25;
    }
    // 배터리 선 극성·콘덴서
    if (live?.kind === "polarity") this.polarity = { red: live.red, cap: live.cap };
    if (this.pigtail.length === 2 && this.pigRed && this.pigBlk) {
      if (live?.kind === "polarity") {
        // 댄 선만 보인다: 패드 k 에 빨강·검정 중 무엇을 댔나
        const blk = live.blk ?? null;
        (["+", "-"] as const).forEach((pad, k) => {
          const w = this.pigtail[k];
          const on = live.red === pad ? "red" : blk === pad ? "blk" : null;
          w.setEnabled(on !== null);
          if (on) w.material = on === "red" ? this.pigRed! : this.pigBlk!;
        });
      } else {
        const redOnMinus = this.polarity.red === "-";
        this.pigtail[0].material = redOnMinus ? this.pigBlk : this.pigRed;
        this.pigtail[1].material = redOnMinus ? this.pigRed : this.pigBlk;
      }
    }
    if (this.capBand) {
      // 띠가 + 패드 쪽이면 거꾸로 단 것
      const capOn = live?.kind === "polarity" ? live.cap : this.polarity.cap;
      this.capBand.position.y = capOn === "+" ? 0.006 : -0.006;
    }
    // 모터선 꽂기·변속기 신호선: 바뀔 때만 다시 그린다(단계를 마친 뒤에도 남는다)
    if (live?.kind === "plug") {
      const i = live.motor;
      const from = this.bulletFrom[i];
      const to = this.bullets[i];
      if (from && to)
        this.drawLinks(
          `plug${i}`,
          Object.entries(live.links).map(([k, sk]) => [
            from.add(new Vector3(0, 0.001 * (Number(k) - 1), 0)),
            to[sk],
            // 어두운 배경에서도 보이게 밝은 회색 세 가지
            ["#c9ccd1", "#8d9299", "#6a6f77"][Number(k)] ?? "#c9ccd1",
          ]),
          0.0012,
        );
    }
    if (live?.kind === "signal") {
      const pins = (j: number) => {
        const e = this.meshes.find((x) => x.name === `builtFcOut${j}`);
        if (!e) return null;
        e.computeWorldMatrix(true);
        // 기체 기준 좌표로
        return Vector3.TransformCoordinates(
          e.getAbsolutePosition(),
          this.root.computeWorldMatrix(true).clone().invert(),
        );
      };
      const out: [Vector3, Vector3, string][] = [];
      for (const [k, j] of Object.entries(live.links)) {
        const i = Number(k);
        const r = this.rotors[i];
        const p = pins(j);
        if (!p) continue;
        const from =
          this.sigFrom[i] ??
          (r
            ? Vector3.TransformCoordinates(
                r.spin.getAbsolutePosition(),
                this.root.computeWorldMatrix(true).clone().invert(),
              )
                .scale(0.3)
                .add(new Vector3(0, p.y * 0.5, 0))
            : null);
        if (from) out.push([from, p, "#f2f2f2"]);
      }
      this.drawLinks("escsig", out, 0.0006);
    }
    // UART 배선
    for (const dev of ["수신기", "GPS"]) {
      const id = dev === "GPS" ? "gps" : "rx";
      const cur = live?.kind === "wire" && live.device === dev;
      const u = cur || done.has(id) || this.uart.has(dev) ? this.uartFor(dev) : null;
      if (!u) continue;
      if (cur) u.links = { ...live.links };
      const order = ["TX", "RX", "5V", "GND"];
      u.wires.forEach((w, k) => {
        const to = u.links[order[k]];
        const on = !!to && (cur || done.has(id));
        w.setEnabled(on);
        if (!on) return;
        const a = u.pins[k];
        const b = this.onFc(this.uartPads[order.indexOf(to)] ?? this.uartPads[0]).add(new Vector3(0, 0.0005, 0));
        const mid = Vector3.Lerp(a, b, 0.5).add(new Vector3(0, 0.008, 0));
        CreateTube(w.name, { path: [a, mid, b], instance: w as Mesh }, this.scene);
      });
    }
    // 멀티미터·탐침
    const shortNow = current === "short";
    this.meter?.setEnabled(shortNow);
    const probing = live?.kind === "short" && live.probing;
    this.probes.forEach((pr, k) => {
      pr.setEnabled(shortNow);
      const lead = this.probeLeads[k];
      lead.setEnabled(shortNow);
      if (!shortNow) return;
      let tip: Vector3;
      if (probing && this.xtPos) {
        // XT 커넥터 뒤(꽂는 쪽) 두 핀에 탐침을 꽂는다(빨강 +, 검정 −)
        tip = this.xtPos.add(new Vector3(k ? 0.0035 : -0.0035, 0, -0.008));
        pr.rotation.set(-Math.PI / 2 + 0.25, 0, k ? -0.2 : 0.2);
      } else {
        // 멀티미터 옆에 눕혀 둔다
        tip = this.meterJacks[k].add(new Vector3(k ? 0.03 : -0.03, -0.008, 0.04));
        pr.rotation.set(Math.PI / 2, 0, 0);
      }
      pr.position.copyFrom(tip);
      pr.computeWorldMatrix(true);
      const tail = Vector3.TransformCoordinates(new Vector3(0, 0.082, 0), pr.getWorldMatrix());
      const inv = this.root.getWorldMatrix().clone().invert();
      const tailL = Vector3.TransformCoordinates(tail, inv);
      const j = this.meterJacks[k];
      const mid = Vector3.Lerp(j, tailL, 0.5).add(new Vector3(0, 0.03, 0));
      CreateTube(lead.name, { path: [j, mid, tailL], instance: lead as Mesh }, this.scene);
    });
    if (shortNow) {
      const beep = live?.kind === "short" && live.probing && live.beep;
      this.drawMeter(probing ? (beep ? "0.0" : "OL") : "- - -", !!beep && Math.sin(t * 20) > 0);
    }
    // 프롭: 고른 방향의 날개(틀리면 반대 모양), 단 순간 내려앉고 프롭 렌치가 너트를 돌린다
    if (live?.kind === "props") {
      for (const [k, v] of Object.entries(live.picks)) {
        const i = Number(k);
        if (this.propPick[i] !== v) this.propAt.set(i, t);
        this.propPick[i] = v;
      }
      // 정비: 떼어 낸 프롭은 사라진다
      for (const k of Object.keys(this.propPick)) if (!(k in live.picks)) delete this.propPick[Number(k)];
    }
    const propsNow = current === "props";
    const propsDone = done.has("props");
    let wrenchOn = false;
    this.rotors.forEach((r, i) => {
      const pick = this.propPick[i];
      if (!propsNow && !propsDone) {
        r.alt.forEach((b) => b.setEnabled(false));
        return;
      }
      const has = !!pick;
      const natural = r.dir > 0 ? "cw" : "ccw";
      const wrong = has && pick !== natural;
      r.blades.forEach((b) => b.setEnabled(has && !wrong));
      r.alt.forEach((b) => b.setEnabled(has && wrong));
      r.hub.setEnabled(has);
      r.nut.setEnabled(has);
      r.blur.setEnabled(false);
      const at = this.propAt.get(i);
      const k = at === undefined ? 1 : Math.min(1, (t - at) / 0.6);
      const drop = this.dropH * (1 - k * k);
      r.blades.concat(r.alt, [r.hub]).forEach((m) => (m.position.y = drop));
      r.nut.position.y = 0.008 + drop;
      // 너트 조이기(내려앉은 뒤 1초)
      if (at !== undefined && t - at < 1.6 && t - at > 0.5 && this.propWrench) {
        wrenchOn = true;
        this.propWrench.parent = r.spin;
        this.propWrench.position.set(0, 0.004, 0);
        this.propWrench.rotation.y = (t - at) * 9;
        r.nut.rotation.y = (t - at) * 9;
      }
    });
    this.propWrench?.setEnabled(wrenchOn);
  }

  /** 나사·납땜이 아닌 단계에서 볼 자리(세계 좌표)·내려다보는 각·거리 배율 */
  stepFocus(current: string, live: StepLive | null): { pos: Vector3; beta: number; scale: number } | null {
    const w = (p: Vector3) => Vector3.TransformCoordinates(p, this.root.computeWorldMatrix(true));
    // 방제기 살포 계통·접이식 암: 그 자리를 비스듬히 위에서
    if ((current === "tank" || current === "nozzles") && this.tankPos)
      return {
        pos: w(this.tankPos),
        beta: current === "nozzles" ? 1.1 : 1.25,
        scale: current === "nozzles" ? 0.75 : 0.5,
      };
    if ((current === "pump" || current === "plumb") && this.pumpPos)
      return { pos: w(this.pumpPos), beta: 1.2, scale: 0.35 };
    const lock = /^armlock(\d+)$/.exec(current);
    if (lock && this.sleeves[Number(lock[1])])
      return { pos: w(this.sleeves[Number(lock[1])].pos), beta: 0.9, scale: 0.25 };
    if (current === "orient" && this.fcNode) return { pos: w(new Vector3(0, this.fcY, 0)), beta: 0.35, scale: 0.3 };
    if (current === "battlead" && this.battPads.length)
      return { pos: w(Vector3.Lerp(this.battPads[0], this.battPads[1], 0.5)), beta: 0.6, scale: 0.18 };
    const plug = /^plug(\d+)$/.exec(current);
    if (plug && this.bullets[Number(plug[1])])
      // 변속기는 관 암 아래에 있으니 옆·아래에서 본다
      return { pos: w(this.bullets[Number(plug[1])][1]), beta: 1.75, scale: 0.22 };
    if (current === "escsig") {
      // 출력 핀 줄 가운데를 가까이(핀이 화면에서 서로 떨어져 보이게)
      const pins = this.meshes.filter((x) => /^builtFcOut\d+$/.test(x.name));
      if (pins.length) {
        const c = pins
          .map((x) => (x.computeWorldMatrix(true), x.getAbsolutePosition()))
          .reduce((a, b) => a.add(b), Vector3.Zero())
          .scale(1 / pins.length);
        return { pos: c, beta: this.fcOutSide ? 1.2 : 0.55, scale: 0.14 };
      }
    }
    if ((current === "rx" || current === "gps") && this.uartPads.length) {
      const m = current === "gps" ? this.gpsPos : this.rxPos;
      const c = m ? Vector3.Lerp(m, this.uartPads[1], 0.5) : this.uartPads[1];
      return { pos: w(c), beta: 0.55, scale: 0.3 };
    }
    if (current === "short" && this.meter && this.xtPos)
      return { pos: w(Vector3.Lerp(this.xtPos, this.meterJacks[0], 0.5)), beta: 0.75, scale: 0.5 };
    if (current === "props") {
      const i = live?.kind === "props" && live.last !== null ? live.last : 0;
      const r = this.rotors[i];
      if (r) return { pos: r.spin.getAbsolutePosition().clone(), beta: 0.8, scale: 0.45 };
    }
    return null;
  }

  /** 선 몇 가닥(기체 기준 시작·끝, 색)을 그린다: 같은 것이면 그대로 둔다 */
  private drawLinks(step: string, links: [Vector3, Vector3, string][], radius: number) {
    const key = JSON.stringify(links.map(([a, b, c]) => [a.asArray(), b.asArray(), c]));
    if (this.linkKey.get(step) === key) return;
    this.linkKey.set(step, key);
    for (const old of this.linkMeshes.get(step) ?? []) {
      const k = this.meshes.indexOf(old);
      if (k >= 0) this.meshes.splice(k, 1);
      old.material?.dispose();
      old.dispose();
    }
    const scene = this.root.getScene();
    const made = links.map(([a, b, c], k) => {
      const mid = Vector3.Lerp(a, b, 0.5).add(new Vector3(0, 0.006, 0));
      const t = CreateTube(`motorWire-${step}-${k}`, { path: [a, mid, b], radius, tessellation: 6 }, scene);
      const m = new StandardMaterial(`linkMat-${step}-${k}`, scene);
      m.diffuseColor = Color3.FromHexString(c);
      m.specularColor = new Color3(0.6, 0.6, 0.6);
      this.add(t, m);
      return t;
    });
    this.linkMeshes.set(step, made);
  }

  /** 부품·공구를 놓는 자리(세계 좌표): 조립 작업대의 끌어다 놓기 */
  slotWorld(id: string): Vector3 | null {
    const w = (p: Vector3) => Vector3.TransformCoordinates(p, this.root.computeWorldMatrix(true));
    let m: RegExpExecArray | null;
    if (id === "frame") return w(new Vector3(0, 0, 0));
    // 정비: 암 볼트(첫 암의 가운데)·배터리
    if (id === "arms") {
      const r = this.rotors[0];
      return r ? Vector3.Lerp(w(Vector3.Zero()), r.spin.getAbsolutePosition(), 0.45) : null;
    }
    // 비행제어기 모터 출력 핀(M1~)·변속기 바나나 커넥터
    if ((m = /^fc:M(\d+)$/.exec(id))) {
      const e = this.meshes.find((x) => x.name === `builtFcOut${Number(m![1]) - 1}`);
      if (!e) return null;
      e.computeWorldMatrix(true);
      return e.getAbsolutePosition().clone();
    }
    if (id === "fcout") return this.slotWorld("fc:M1");
    if ((m = /^plug(\d+)$/.exec(id)) && this.bulletFrom[Number(m[1])]) return w(this.bulletFrom[Number(m[1])]);
    if ((m = /^bullet(\d+):(\d)$/.exec(id)) && this.bullets[Number(m[1])])
      return w(this.bullets[Number(m[1])][Number(m[2])]);
    // 배터리 선 패드(+ 빨강 표시·− 흰 표시). 패드가 없는 기체는 커넥터 양옆
    if (id === "batt+" || id === "batt-") {
      const k = id === "batt+" ? 0 : 1;
      if (this.battPads[k]) return w(this.battPads[k]);
      return this.xtPos ? w(this.xtPos.add(new Vector3(k ? 0.01 : -0.01, 0.01, 0))) : null;
    }
    if (id === "tank" && this.tankPos) return w(this.tankPos);
    if (id === "pump" && this.pumpPos) return w(this.pumpPos);
    if ((m = /^nozzle(\d+)$/.exec(id)) && this.nozzlePos[Number(m[1])]) return w(this.nozzlePos[Number(m[1])]);
    if ((m = /^arm(\d+)$/.exec(id)) && this.sleeves[Number(m[1])]) return w(this.sleeves[Number(m[1])].pos);
    if (id === "battery") {
      const e = this.meshes.find((x) => x.name === "builtBattery");
      if (!e) return null;
      e.computeWorldMatrix(true);
      return e.getAbsolutePosition().clone();
    }
    if (id === "standoff" || id === "top") {
      const st = this.sites.get(id);
      return st ? w(new Vector3(st[0].p.x, id === "top" ? st[0].p.y : this.fcY * 0.5, st[0].p.z)) : null;
    }
    if ((m = /^(motor|props)(\d+)$/.exec(id))) {
      const r = this.rotors[Number(m[2])];
      return r ? r.spin.getAbsolutePosition().clone() : null;
    }
    if (id === "stack" || id === "board") return w(new Vector3(0, this.fcY || 0.02, 0));
    if ((m = /^esc(\d+)$/.exec(id))) {
      const e = this.meshes.find((x) => x.name === `builtEscArm${m![1]}`);
      if (!e) return null;
      e.computeWorldMatrix(true);
      return e.getAbsolutePosition().clone();
    }
    if ((m = /^pads?:(\w+)$/.exec(id))) {
      const st = this.solderSites.get(m[1]);
      if (!st) return null;
      const c = st.pads.reduce((a, b) => a.add(b), Vector3.Zero()).scale(1 / st.pads.length);
      return w(c);
    }
    if (id === "xt" && this.xtPos) return w(this.xtPos);
    if (id === "rx" && this.rxPos) return w(this.rxPos);
    if (id === "gps" && this.gpsPos) return w(this.gpsPos);
    if (id === "vtx" || id === "gimbal") {
      const e = this.meshes.find((x) => x.name === (id === "vtx" ? "builtVtxUnit" : "builtGimbalCam"));
      if (!e) return null;
      e.computeWorldMatrix(true);
      return e.getAbsolutePosition().clone();
    }
    return null;
  }

  /** 이 단계에 납땜 자리가 있나 */
  hasSolder(step: string) {
    return this.solderPads.has(step);
  }

  /** j번째 패드 자리(세계 좌표) */
  solderFocus(step: string, j: number): Vector3 | null {
    const list = this.solderPads.get(step);
    if (!list?.length) return null;
    const p = list[Math.min(j, list.length - 1)].pad;
    p.computeWorldMatrix(true);
    return p.getAbsolutePosition().clone();
  }

  /**
   * 조립 작업대 납땜: 끝낸 패드는 결과대로(매끈한 원뿔·회색 냉납·이웃에 붙은 브릿지·들뜬 패드),
   * 지금 패드는 인두가 닿아 데워지고(패드가 달아오름) 납이 녹을 만큼 데워졌을 때만 납이 녹아 퍼진다.
   */
  setSolder(live: SolderLive | null, done: Set<string>, results: Map<string, SolderQuality[]>, t: number) {
    let activePad: SolderPad | null = null;
    let site: SolderSite | null = null;
    for (const [key, list] of this.solderPads) {
      const cur = live?.step === key;
      const finished = done.has(key);
      const res = results.get(key) ?? [];
      const st = this.solderSites.get(key)!;
      list.forEach((sp, j) => {
        // 지금 작업하는 이음은 결과 대신 진행 상태로 그린다(납 제거 중에도)
        const now = cur && !!live && j === live.joint;
        const q: SolderQuality | undefined = now ? undefined : (res[j] ?? (finished ? "good" : undefined));
        // 패드 기본 모양
        sp.pad.position.copyFrom(sp.rest);
        sp.pad.rotation.z = 0;
        sp.padMat.diffuseColor = rgb("#d4a83c");
        sp.padMat.emissiveColor = Color3.Black();
        sp.blob.position.copyFrom(sp.rest).addInPlace(new Vector3(0, 0.0007 * st.size, 0));
        if (q === "bare") {
          sp.blob.setEnabled(false);
          return;
        }
        if (q) {
          this.blobLook(sp, q, st);
          sp.blob.setEnabled(true);
          return;
        }
        if (cur && live && j === live.joint) {
          activePad = sp;
          site = st;
          const [h0, h1] = live.heats;
          // 패드가 달아오름(데운 시간에 따라), 너무 오래·뜨거우면 갈색으로 타 들뜬다
          const hot = Math.min(1, live.heat / Math.max(0.1, h1));
          sp.padMat.emissiveColor = new Color3(0.55 * hot, 0.18 * hot, 0.02 * hot);
          const over = live.heat > h1 * 1.6 || live.temp > live.temps[1] + 40;
          if (over) {
            sp.padMat.diffuseColor = rgb("#5a3a1e");
            sp.pad.position.y += 0.0006;
            sp.pad.rotation.z = 0.3;
          }
          const melted = live.heat >= live.need && live.temp >= live.temps[0] - 40;
          if (live.feed > 0.02) {
            sp.blob.setEnabled(true);
            if (melted) {
              // 녹은 납: 양만큼 커지고, 넘치면 이웃 패드로 퍼진다
              const a = Math.min(live.feed, 1.8);
              const k = 0.4 + 0.6 * Math.min(1, a);
              sp.blob.scaling.set(1.05 * k * (a > 1.35 ? 1 + (a - 1.35) * 3 : 1), 0.55 * k, 1.25 * k);
              sp.blobMat.diffuseColor = rgb("#d9dde2");
              sp.blobMat.specularColor = new Color3(1, 1, 1);
              sp.blobMat.emissiveColor = new Color3(0.12, 0.12, 0.12);
            } else if (live.desolder) {
              // 납 제거: 아직 안 녹은 이음은 굳은 납 그대로(남은 양만큼)
              const a = Math.min(live.feed, 1.8);
              const k = 0.4 + 0.6 * Math.min(1, a);
              sp.blob.scaling.set(1.05 * k, 0.55 * k, 1.25 * k);
              sp.blobMat.diffuseColor = rgb("#b9bdc2");
              sp.blobMat.specularColor = new Color3(0.4, 0.4, 0.4);
              sp.blobMat.emissiveColor = Color3.Black();
            } else {
              // 덜 데워져 녹지 않음: 작은 회색 덩어리
              sp.blob.scaling.set(0.5, 0.5, 0.5);
              sp.blobMat.diffuseColor = rgb("#8c8f93");
              sp.blobMat.specularColor = new Color3(0.1, 0.1, 0.1);
              sp.blobMat.emissiveColor = Color3.Black();
            }
          } else sp.blob.setEnabled(false);
          void h0;
          return;
        }
        // 아직 안 한 패드: 납 없음(비행 화면처럼 setSolder를 부르지 않으면 다 납땜된 모양)
        sp.blob.setEnabled(false);
      });
    }
    const ap = activePad as SolderPad | null;
    const ss = site as SolderSite | null;
    if (this.iron && this.solderWire && this.flux) {
      this.iron.setEnabled(!!ap && !!live?.iron);
      this.solderWire.setEnabled(!!ap && !!live && live.feeding);
      this.flux.setEnabled(!!ap && !!live && live.flux);
      if (ap && ss && live) {
        const p = ap.rest;
        const out = new Vector3(p.x, 0, p.z);
        if (out.lengthSquared() < 1e-8) out.set(0, 0, 1);
        out.normalize();
        // 인두: 바깥쪽 위에서 45°로 패드에 댄다(데우는 중이 아니면 살짝 들려 있음)
        // 한 번 댄 인두는 '인두 떼기' 전까지 패드에 머문다
        const lift = live.heating || live.heat > 0 ? 0 : 0.005;
        this.iron.position.set(p.x - ss.along.x * 0.0012, p.y + 0.0006 * ss.size + lift, p.z - ss.along.z * 0.0012);
        // 시점(바깥쪽)에서 옆모습이 보이게 패드 줄 방향으로 눕힌다
        this.iron.rotation.set(0.8, Math.atan2(ss.along.x, ss.along.z), 0);
        // 실납: 반대쪽에서 이음 자리로
        this.solderWire.position.set(p.x + ss.along.x * 0.0012, p.y + 0.001 * ss.size, p.z + ss.along.z * 0.0012);
        this.solderWire.rotation.set(0.9, Math.atan2(-ss.along.x, -ss.along.z) + 0.3, 0);
        this.flux.position.set(p.x, p.y + 0.0003, p.z);
        this.flux.scaling.setAll(ss.size);
        // 연기: 데우는 동안 피어오른다(플럭스가 있으면 더)
        const smoking = live.heating && live.heat > 0.3;
        this.smoke.forEach((m, k) => {
          const ph = (t * 0.7 + k / this.smoke.length) % 1;
          m.setEnabled(smoking && (live.flux || k < 2));
          m.position.set(p.x + Math.sin(k * 2.1 + t) * 0.002, p.y + 0.002 + ph * 0.02, p.z + Math.cos(k * 1.7) * 0.002);
          m.scaling.setAll(0.6 + ph * 2);
          m.visibility = (1 - ph) * 0.8;
        });
      } else this.smoke.forEach((m) => m.setEnabled(false));
    }
    // 플럭스 펜: 바르는 순간 패드에 콕콕 찍는다
    const fl = !!live?.flux;
    if (fl && !this.fluxWas) this.fluxAt = t;
    this.fluxWas = fl;
    if (this.fluxPen) {
      const on = !!ap && t - this.fluxAt < 1.2 && this.fluxAt >= 0;
      this.fluxPen.setEnabled(on);
      if (on && ap) {
        const p = (ap as SolderPad).rest;
        this.fluxPen.position.set(p.x, p.y + 0.0006 + Math.abs(Math.sin((t - this.fluxAt) * 9)) * 0.002, p.z);
        this.fluxPen.rotation.set(0.5, 0.8, 0);
      }
    }
  }

  private blobLook(sp: SolderPad, q: SolderQuality, st: SolderSite) {
    const m = sp.blobMat;
    m.emissiveColor = Color3.Black();
    if (q === "good") {
      // 매끈하고 반짝이는 원뿔
      sp.blob.scaling.set(1.05, 0.55, 1.25);
      m.diffuseColor = rgb("#d9dde2");
      m.specularColor = new Color3(1, 1, 1);
    } else if (q === "cold") {
      // 회색·울퉁불퉁(덜 녹아 공처럼 뭉침)
      sp.blob.scaling.set(0.75, 0.85, 0.8);
      m.diffuseColor = rgb("#85888c");
      m.specularColor = new Color3(0.05, 0.05, 0.05);
    } else if (q === "bridge") {
      // 넘친 납이 이웃 패드까지
      sp.blob.scaling.set(2.6, 0.6, 1.1);
      sp.blob.position.addInPlace(st.along.scale(0.0017 * st.size));
      m.diffuseColor = rgb("#d9dde2");
      m.specularColor = new Color3(1, 1, 1);
    } else {
      // 패드가 타서 들뜸
      sp.pad.position.y += 0.0006;
      sp.pad.rotation.z = 0.3;
      sp.padMat.diffuseColor = rgb("#5a3a1e");
      sp.blob.scaling.set(0.8, 0.6, 0.9);
      m.diffuseColor = rgb("#6b6258");
      m.specularColor = new Color3(0.1, 0.1, 0.1);
    }
  }

  /** 나사 구멍·나사(머리 육각 홈·나사산)·나일론 너트, 조립 작업대용 육각렌치·너트 드라이버 */
  private buildScrews(
    agri: boolean,
    mat: (name: string, c: Color3, spec?: number, emissive?: boolean) => StandardMaterial,
  ) {
    const scene = this.scene;
    const shD = agri ? 0.004 : 0.003;
    const headD = agri ? 0.007 : 0.0055;
    const headH = agri ? 0.004 : 0.003;
    const screwMat = mat("builtScrewMat", rgb("#2e3034"), 0.8);
    const threadMat = mat("builtThreadMat", rgb("#9a9ea4"), 0.9);
    const socketMat = mat("builtSocketMat", rgb("#040404"), 0);
    const holeMat = mat("builtHoleMat", rgb("#050505"), 0);
    const nutMat = mat("builtNutMat", rgb("#b9bec4"), 0.8);
    const nylonMat = mat("builtNylonMat", rgb("#f0f0ea"), 0.2);
    const lockMat = mat("builtLockMat", rgb("#1f5fd6"), 0.5);
    lockMat.alpha = 0.85;
    for (const [key, list] of this.sites) {
      const out: Screw[] = [];
      list.forEach((site, j) => {
        const node = new TransformNode(`screwAt-${key}-${j}`, scene);
        node.parent = this.root;
        node.position.copyFrom(site.p);
        // 노드의 +y = 나사가 들어가는 방향
        if (!site.up) node.rotation.x = Math.PI;
        const spin = new TransformNode(`screwSpin-${key}-${j}`, scene);
        spin.parent = node;
        const len = key.startsWith("motor") ? 0.008 : agri ? 0.012 : 0.01;
        if (site.nut) {
          // 스택 기둥 나사(끝이 보드 위로 솟음) + 나일론 너트
          const stud = CreateCylinder("builtStud", { diameter: shD, height: 0.007, tessellation: 10 }, scene);
          stud.position.y = -0.0035;
          stud.parent = node;
          stud.material = threadMat;
          const nut = CreateCylinder("builtNut", { diameter: 0.0062, height: 0.0032, tessellation: 6 }, scene);
          nut.position.y = -0.0016;
          nut.parent = spin;
          nut.material = nutMat;
          const ny = CreateCylinder("builtNylon", { diameter: 0.0054, height: 0.0012, tessellation: 16 }, scene);
          ny.position.y = -0.0038;
          ny.parent = spin;
          ny.material = nylonMat;
          out.push({ hole: null, node, spin, shank: null, lockBand: null, stud, travel: 0.006, nut: true, len });
          return;
        }
        // 나사 구멍(판·암에 뚫린 검은 구멍)
        const hole = CreateCylinder("builtHole", { diameter: shD * 1.15, height: 0.0003, tessellation: 14 }, scene);
        hole.position.y = -0.00012;
        hole.parent = node;
        hole.material = holeMat;
        const head = CreateCylinder("builtScrewHead", { diameter: headD, height: headH, tessellation: 20 }, scene);
        head.position.y = -headH / 2;
        head.parent = spin;
        head.material = screwMat;
        const sock = CreateCylinder(
          "builtScrewSocket",
          { diameter: headD * 0.5, height: 0.0005, tessellation: 6 },
          scene,
        );
        sock.position.y = -headH - 0.0001;
        sock.parent = spin;
        sock.material = socketMat;
        const shank = CreateCylinder("builtScrewShank", { diameter: shD, height: len, tessellation: 10 }, scene);
        shank.position.y = len / 2;
        shank.parent = spin;
        shank.material = threadMat;
        // 나사산 끝에 바른 나사 고정제(청색)
        const lockBand = CreateCylinder(
          "builtThreadLock",
          { diameter: shD * 1.18, height: len * 0.4, tessellation: 10 },
          scene,
        );
        lockBand.position.y = len * 0.72;
        lockBand.parent = shank.parent;
        lockBand.material = lockMat;
        lockBand.setEnabled(false);
        out.push({ hole, node, spin, shank, lockBand, stud: null, travel: len, nut: false, len });
      });
      this.screws.set(key, out);
    }
    // 육각렌치(L자): 짧은 쪽을 나사 머리 홈에 꽂는다
    const keyMat = mat("builtHexKeyMat", rgb("#1b1c1f"), 0.7);
    const kd = agri ? 0.003 : 0.002;
    this.keyMm = kd * 1000;
    const hk = new TransformNode("builtHexKey", scene);
    hk.parent = this.root;
    const shortLeg = CreateCylinder("builtHexKeyShort", { diameter: kd, height: 0.014, tessellation: 6 }, scene);
    shortLeg.position.y = -headH - 0.006;
    shortLeg.parent = hk;
    shortLeg.material = keyMat;
    const longLeg = CreateCylinder("builtHexKeyLong", { diameter: kd, height: 0.05, tessellation: 6 }, scene);
    longLeg.rotation.z = Math.PI / 2;
    longLeg.position.set(0.025, -headH - 0.013, 0);
    longLeg.parent = hk;
    longLeg.material = keyMat;
    hk.setEnabled(false);
    this.hexKey = hk;
    // 토크 드라이버: 비트 → 쇠 대 → 눈금 고리 → 손잡이(나사 축을 따라 바깥으로)
    const td = new TransformNode("builtTorqueDriver", scene);
    td.parent = this.root;
    const bit = CreateCylinder("builtTdBit", { diameter: kd, height: 0.012, tessellation: 6 }, scene);
    bit.position.y = -headH - 0.005;
    bit.parent = td;
    bit.material = keyMat;
    const tshaft = CreateCylinder("builtTdShaft", { diameter: 0.005, height: 0.03, tessellation: 12 }, scene);
    tshaft.position.y = -headH - 0.026;
    tshaft.parent = td;
    tshaft.material = mat("builtTdShaftMat", rgb("#a9adb2"), 0.8);
    const ring = CreateCylinder("builtTdRing", { diameter: 0.016, height: 0.008, tessellation: 20 }, scene);
    ring.position.y = -headH - 0.045;
    ring.parent = td;
    ring.material = mat("builtTdRingMat", rgb("#e2e4e7"), 0.7);
    const thandle = CreateCylinder("builtTdHandle", { diameter: 0.022, height: 0.07, tessellation: 18 }, scene);
    thandle.position.y = -headH - 0.084;
    thandle.parent = td;
    thandle.material = mat("builtTdHandleMat", rgb("#2b2d31"), 0.3);
    td.setEnabled(false);
    this.torqueDriver = td;
    // 너트 드라이버(빨간 손잡이)
    const dr = new TransformNode("builtNutDriver", scene);
    dr.parent = this.root;
    const sleeve = CreateCylinder("builtDriverSleeve", { diameter: 0.0085, height: 0.03, tessellation: 6 }, scene);
    sleeve.position.y = -0.0035 - 0.015;
    sleeve.parent = dr;
    sleeve.material = mat("builtDriverSleeveMat", rgb("#aeb3b8"), 0.8);
    const handle = CreateCylinder("builtDriverHandle", { diameter: 0.016, height: 0.05, tessellation: 16 }, scene);
    handle.position.y = -0.0035 - 0.03 - 0.025;
    handle.parent = dr;
    handle.material = mat("builtDriverHandleMat", rgb("#c0392b"), 0.3);
    dr.setEnabled(false);
    this.driver = dr;
    // 지금 조일 구멍 표시(노란 고리)
    const mk = CreateTorus("builtBoltMark", { diameter: headD * 1.9, thickness: 0.0008, tessellation: 24 }, scene);
    mk.material = mat("builtBoltMarkMat", rgb("#ffd23f"), 0, true);
    mk.isPickable = false;
    mk.parent = this.root;
    mk.setEnabled(false);
    this.mark = mk;
  }

  /** 이 단계에 나사 자리가 있나 */
  hasBolts(step: string) {
    return (this.screws.get(step)?.length ?? 0) > 0;
  }

  /** n번째 나사 자리(세계 좌표)와 아래에서 올려 조이는지 */
  boltFocus(step: string, n: number): { pos: Vector3; up: boolean } | null {
    const list = this.screws.get(step);
    if (!list?.length) return null;
    const s = list[Math.min(n, list.length - 1)];
    s.node.computeWorldMatrix(true);
    return { pos: s.node.getAbsolutePosition().clone(), up: s.node.rotation.x === 0 };
  }

  /**
   * 조립 작업대: 끝낸 단계의 나사는 박혀 있고, 지금 단계는 조인 만큼만 들어가며 돈다
   * (토크가 알맞은 범위 아래 끝에 닿으면 다 들어감, 너무 세게 조이면 나사산이 뭉개져 헛돈다).
   */
  setBolts(live: BoltLive | null, done: Set<string>, t: number, current?: string | null) {
    if (live?.lengthMm) this.lens.set(live.step, live.lengthMm);
    if (live && live.lock !== undefined) this.locks.set(live.step, live.lock);
    let active: Screw | null = null;
    let activeProg = 1;
    for (const [key, list] of this.screws) {
      const isCur = live?.step === key;
      const finished = done.has(key);
      list.forEach((s, j) => {
        let show = finished;
        let prog = 1;
        let extra = 0;
        if (!finished && isCur && live) {
          if (j < live.n) show = true;
          else if (j === live.n) {
            show = true;
            prog = Math.min(1, live.torque / Math.max(1e-6, live.band[0]));
            // 나사산이 뭉개지면 더 들어가지 않고 헛돈다
            const strip = live.band[1] * 1.25;
            if (live.torque > strip) extra = (live.torque - strip) * 80;
            active = s;
            activeProg = prog;
          }
        }
        // 구멍은 그것이 뚫린 부품(프레임·영상 송신기)이 달린 뒤에 보인다
        if (s.hole) {
          const host = key === "vtx" ? "vtx" : key === "top" ? "top" : "frame";
          s.hole.setEnabled(done.has(host) || current === host);
        }
        // 비행제어기를 들어 둔 동안 스택 너트도 함께 치운다
        const away = s.nut && this.fcLifted;
        s.spin.setEnabled(show && !away);
        if (s.stud) s.stud.setEnabled((finished || isCur) && !away);
        s.spin.position.y = -(1 - prog) * s.travel;
        // 머리 쪽에서 보아 시계 방향으로 돌며 들어간다(오른나사 조이기). 노드 +y가 들어가는 방향이라
        // 왼손 좌표계(Babylon)에서는 음의 회전이 머리 쪽에서 본 시계 방향
        s.spin.rotation.y = -(prog * 10 * Math.PI + extra);
        // 고정제: 바른 단계의 나사 끝이 파랗다(끝낸 단계는 바른 그대로 남는다)
        if (s.lockBand) s.lockBand.setEnabled(show && (this.locks.get(key) ?? false));
        const L = this.lens.get(key);
        if (s.shank && L) {
          const l = L / 1000;
          s.shank.scaling.y = l / s.len;
          s.shank.position.y = l / 2;
          s.travel = l;
        }
      });
    }
    const a = active as Screw | null;
    if (this.hexKey && this.driver && this.mark && this.torqueDriver) {
      const tool = live?.tool ?? null;
      const hexTool = !!tool && /^hex\d\d$/.test(tool);
      const useTd = tool === "torque";
      this.hexKey.setEnabled(!!a && !a.nut && hexTool);
      this.torqueDriver.setEnabled(!!a && !a.nut && useTd);
      this.driver.setEnabled(!!a && a.nut && (hexTool || useTd));
      if (a && hexTool && !a.nut) {
        // 육각렌치 크기(1.5~3mm)대로, 맞지 않는 크기는 홈에서 헛돈다(작으면 덜그럭, 크면 안 들어감)
        const size = Number(tool!.slice(3)) / 10;
        const want = Number((live?.hex ?? tool!).slice(3)) / 10;
        this.hexKey.scaling.setAll(size / this.keyMm);
        const off = size === want ? 0 : size > want ? -0.004 : -0.0008;
        this.hexKey.position.set(0, off, 0);
        this.hexKey.rotation.z = size === want ? 0 : 0.2 * Math.sin(t * 18);
      }
      if (a) {
        (a.nut ? this.driver : useTd ? this.torqueDriver : this.hexKey).parent = a.spin;
        this.mark.parent = a.node;
        this.mark.position.y = -0.0004;
        this.mark.scaling.setAll(1 + 0.15 * Math.sin(t * 6));
      }
      this.mark.setEnabled(!!a && activeProg < 1);
    }
  }

  update(rpm: ArrayLike<number>, armed: boolean, dt: number, health?: ArrayLike<number>) {
    this.rotors.forEach((r, i) => {
      const broken = (health?.[i] ?? 1) < 0.5;
      const w = Math.max(0, rpm[i] ?? 0);
      const rev = Math.min(w / 60, 40);
      r.angle = (r.angle + r.dir * rev * 2 * Math.PI * dt) % (2 * Math.PI);
      r.spin.rotation.y = r.angle;
      const k = broken ? 0 : Math.min(1, Math.max(0, (w - 1500) / 4000));
      for (const b of r.blades) {
        b.visibility = 1 - 0.85 * k;
        b.scaling.x = broken ? 0.3 : 1;
      }
      r.blur.visibility = k * 0.6;
    });
    this.blink += dt;
    const on = this.blink % 0.8 < 0.4;
    for (const l of this.leds) l.mesh.visibility = !armed || !l.front || on ? 1 : 0.25;
  }

  setDefect(kind: string | null, rotor = 0) {
    void kind;
    void rotor;
  }

  rotorClockwise(i: number): boolean | null {
    const r = this.rotors[i];
    return r ? r.dir > 0 : null;
  }

  rotorWorld(i: number): Vector3 | null {
    const r = this.rotors[i];
    return r ? r.spin.getAbsolutePosition().clone() : null;
  }

  dispose() {
    this.root.dispose(false, true);
    void this.scene;
  }

  /** 조립 작업대: 부품 묶음을 보이거나 숨기고(조립한 만큼만), 지금 작업하는 묶음을 깜빡이게 */
  /** 이 부품을 다는 조립 단계(단계마다 하나씩 보이게) */
  private static ownerStep(name: string): string | null {
    let m: RegExpExecArray | null;
    if ((m = /^motor(?:Base|Winding|Bell|Cap|Shaft|Nut)(\d+)$/.exec(name))) return `motor${m[1]}`;
    if ((m = /^builtLed(?:Mat)?(\d+)$/.exec(name))) return `motor${m[1]}`;
    if ((m = /^builtEsc(?:Arm|Tie)(\d+)$/.exec(name))) return `solder${m[1]}`;
    if ((m = /^motorWire(\d+)$/.exec(name))) return `solder${m[1]}`;
    if ((m = /^motorWire-(\w+?)-\d+$/.exec(name))) return m[1];
    // 변속기·분배 보드(스택 아래 판): 비행제어기보다 먼저 올린다
    if (/^(builtEsc$|builtEscPad|builtPdb|builtCap|builtBattPad)/.test(name)) return "board";
    if (/^builtDamper/.test(name)) return "damper";
    if (/^builtPlateTop/.test(name)) return "top";
    if (/^builtStandoff/.test(name)) return "standoff";
    if (/^builtXt$/.test(name)) return "battlead";
    if (/^builtRx/.test(name)) return "rx";
    if (/^builtGps/.test(name)) return "gps";
    if (/^(builtVtx|builtFpv)/.test(name)) return "vtx";
    if (/^builtGimbal/.test(name)) return "gimbal";
    if (/^builtTank/.test(name)) return "tank";
    if (/^builtPump/.test(name)) return "pump";
    if (/^(builtFlow|builtHose)/.test(name)) return "plumb";
    if ((m = /^builtNozzle(\d+)$/.exec(name))) return `nozzle${m[1]}`;
    return null;
  }

  setAssembly(
    visible: Set<PartGroup>,
    highlight: PartGroup | null,
    t: number,
    done?: Set<string>,
    current?: string,
    steps?: Set<string>,
  ) {
    const pulse = 0.35 + 0.35 * Math.sin(t * 6);
    this.paintSleeves(done, steps);
    // 납땜·배선하는 동안은 윗판·비행제어기를 잠시 떼어 둔다(실제로도 배선을 마치고 덮는다)
    // 순서를 실제대로(변속기 판 → 납땜 → 비행제어기 → 윗판) 바꿔 들어 두거나 떼어 둘 일이 없다
    this.fcLifted = false;
    // FPV 스택: 스택을 올릴 때부터 수신기 배선까지 윗판을 떼어 둔다(비행제어기 화살표·UART 패드가 보이게)
    this.topOff = false;
    for (const m of this.meshes) {
      const g = partGroupOf(m.name);
      if (!g) continue;
      let on = visible.has(g) || g === highlight;
      // 부품은 그것을 다는 단계부터 보인다(모터는 하나씩, 전선은 그 납땜 단계부터, 수신기·GPS·영상 송신기는 그 단계부터)
      const owner = BuiltDroneModel.ownerStep(m.name);
      if (owner && done && (!steps || steps.has(owner))) on = done.has(owner) || current === owner;
      // FPV 4-in-1 납땜 중에는 비행제어기를 들어 둔다(아래 패드가 보이게)
      if (this.fcLifted && /^builtFc/.test(m.name)) on = false;
      if (this.topOff && /^builtPlateTop/.test(m.name)) on = false;
      // 단락 검사는 배터리를 꽂기 전에 한다
      if (current === "short" && /^(builtBattery|builtStrap|builtLead)/.test(m.name)) on = false;
      // 새로 단 부품은 위에서 제자리로 내려앉는다(프롭은 setStepLive가 따로)
      const was = this.wasOn.get(m) ?? true;
      this.wasOn.set(m, on);
      if (!this.baseY.has(m)) this.baseY.set(m, m.position.y);
      if (on && !was && g !== "props") this.appearAt.set(m, t);
      const at = this.appearAt.get(m);
      if (at !== undefined) {
        const k = Math.min(1, (t - at) / 0.7);
        m.position.y = this.baseY.get(m)! + this.dropH * (1 - k) * (1 - k);
        if (k >= 1) this.appearAt.delete(m);
      }
      m.setEnabled(on);
      if (m.name.startsWith("blur")) m.setEnabled(false);
      const mat = m.material as StandardMaterial | null;
      if (!mat || !(mat instanceof StandardMaterial)) continue;
      // 모터·전선 재질은 함께 쓰므로 하나만 깜빡일 수 없다 — 나사 자리 고리·인두·시점으로 보여 준다
      if (g === highlight && !((g === "motors" || g === "wiring") && done)) {
        if (!(mat.metadata as { base?: Color3 } | null)?.base) mat.metadata = { base: mat.emissiveColor.clone() };
        mat.emissiveColor = new Color3(pulse, pulse * 0.8, 0.1);
      } else if ((mat.metadata as { base?: Color3 } | null)?.base) {
        mat.emissiveColor = (mat.metadata as { base: Color3 }).base;
      }
    }
  }

  /** 방제기 접이식 암: 잠근 암은 슬리브가 초록, 아직이면 빨강 */
  private paintSleeves(done?: Set<string>, steps?: Set<string>) {
    if (!this.sleeveMat) return;
    this.sleeves.forEach((s, i) => {
      const id = `armlock${i}`;
      const locked = !done || !steps?.has(id) || done.has(id);
      s.mesh.material = locked ? this.sleeveMat!.locked : this.sleeveMat!.open;
    });
  }

  private add(mesh: Mesh, m: StandardMaterial, parent: TransformNode = this.root) {
    mesh.parent = parent;
    mesh.material = m;
    this.meshes.push(mesh);
  }
}
