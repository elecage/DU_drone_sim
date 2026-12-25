// 드론 조립(에디터)으로 만든 기체의 모양: 고른 부품의 실제 치수로 짓는다.
// 카본 판(경량 구멍이 뚫린)·암, 모터(아래 스테이터 받침·위 벨의 냉각 구멍·사이로 보이는 구리 권선·축·프롭 너트),
// 비틀린 날개 프롭, 라벨 붙은 배터리와 전선·XT 커넥터·고정 스트랩, 비행제어기·변속기 스택(기판·칩·스탠드오프),
// GPS 마스트, 짐벌 카메라, FPV 카메라·영상 송신기 안테나. 에디터 미리보기와 비행 화면에 함께 쓴다.
import type { Scene } from "@babylonjs/core/scene";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Curve3 } from "@babylonjs/core/Maths/math.path";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { CreateTube } from "@babylonjs/core/Meshes/Builders/tubeBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { AirframeInfo } from "../sim/protocol";
import * as P from "./parts";
import { INPUT, inputAt, powerPanel, sprayParts } from "./agri";
import { Boards, HandsRig, curve, onViewPlane, type HandEnd, type HandsLive } from "./connectors";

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
  /** 모터 KV(벨 옆면 각인) */
  motorKv?: number;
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

/** 배터리 라벨: 용량·셀 수·전압(어느 크기에 그려도 비례한다) */
function battLabel(g: CanvasRenderingContext2D, W: number, H: number, cells: number, mah: number) {
  const u = Math.min(H / 256, W / 620);
  g.fillStyle = "#14181f";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#c98f12";
  g.beginPath();
  g.moveTo(W * 0.7, 0);
  g.lineTo(W, 0);
  g.lineTo(W, H);
  g.lineTo(W * 0.62, H);
  g.fill();
  g.fillStyle = "#eef0f2";
  g.textBaseline = "middle";
  g.font = `bold ${84 * u}px sans-serif`;
  g.fillText(`${mah}mAh`, 26 * u, H * 0.27);
  g.font = `bold ${50 * u}px sans-serif`;
  g.fillStyle = "#f0b93a";
  g.fillText(`${cells}S1P ${(cells * 3.7).toFixed(1)}V`, 26 * u, H * 0.58);
  g.fillStyle = "#b9bec4";
  g.font = `${25 * u}px sans-serif`;
  g.fillText("충전 4.2V/셀 · 보관 3.8V/셀", 26 * u, H * 0.84);
  g.fillStyle = "#14181f";
  g.textAlign = "center";
  g.font = `bold ${64 * u}px sans-serif`;
  g.fillText("LiPo", W * 0.83, H * 0.42);
  g.font = `bold ${24 * u}px sans-serif`;
  g.fillText("⚠ 찌르거나 누르지 마세요", W * 0.83, H * 0.72, W * 0.28);
  g.textAlign = "left";
}

/** 기판 인쇄(가운데가 원점인 mm 좌표, 앞이 위): 흰 글자·금색 패드·구리 배선 */
type Ink = {
  text: (t: string, x: number, z: number, size: number, color?: string) => void;
  pad: (x: number, z: number, w: number, d: number) => void;
  via: (x: number, z: number) => void;
  line: (pts: number[], w: number, color: string) => void;
};
function ink(g: CanvasRenderingContext2D, s: number, w: number, d: number): Ink {
  const X = (x: number) => (x + w / 2) * s;
  const Z = (z: number) => (d / 2 - z) * s;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  return {
    text: (t, x, z, size, color = "#e6e9ea") => {
      g.fillStyle = color;
      g.font = `700 ${size * s}px sans-serif`;
      g.fillText(t, X(x), Z(z));
    },
    pad: (x, z, pw, pd) => {
      g.fillStyle = "#c39a3c";
      g.fillRect(X(x - pw / 2), Z(z + pd / 2), pw * s, pd * s);
    },
    via: (x, z) => {
      g.fillStyle = "#b08a38";
      g.beginPath();
      g.arc(X(x), Z(z), 0.24 * s, 0, 7);
      g.fill();
      g.fillStyle = "#08090a";
      g.beginPath();
      g.arc(X(x), Z(z), 0.11 * s, 0, 7);
      g.fill();
    },
    line: (pts, lw, color) => {
      g.strokeStyle = color;
      g.lineWidth = lw * s;
      g.beginPath();
      for (let i = 0; i < pts.length; i += 2) g.lineTo(X(pts[i]), Z(pts[i + 1]));
      g.stroke();
    },
  };
}
/** 4-in-1 변속기 인쇄: 전원 동박·모터 번호·신호선·비아 */
function escPrint(g: CanvasRenderingContext2D, s: number) {
  const k = ink(g, s, 36, 36);
  const film = "rgba(120,134,142,0.16)";
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      // MOSFET에서 모서리 패드로 가는 넓은 동박
      for (let c = 0; c < 3; c++) k.line([sx * 11, sz * (3.6 + c * 3.2), sx * 16, sz * (3.6 + c * 3.2)], 2, film);
      for (let c = 0; c < 9; c++) k.via(sx * (1.4 + c * 1.2), sz * 10.6);
      k.line([sx * 7, sz * 1.6, sx * 4.5, sz * 2.6, sx * 2.4, sz * 2.6], 0.22, film);
      for (let c = 0; c < 4; c++)
        k.line(
          [sx * (7.8 + c * 0.5), sz * 0.2, sx * (12 + c * 0.6), 0, sx * (13.4 + c * 0.6), sz * (3 + c)],
          0.18,
          film,
        );
    }
  k.line([-6.5, -11, 6.5, -11], 0.25, "#d9dddf");
  ["M4", "M2", "M3", "M1"].forEach((t, i) => k.text(t, (i % 2 ? 1 : -1) * 10.4, i > 1 ? -12.7 : 12.7, 1.6));
  k.text("+", -7.6, -14.4, 2.6, "#ff7a66");
  k.text("−", 7.6, -14.4, 2.6);
  k.text("R002", 0, -12.5, 1);
  k.text("4in1 ESC ▲", 0, 15, 2.1);
}
/** 분배 보드 인쇄: 전원 동박, 강압 회로(bec)가 있으면 5V·10V 출력 패드 */
function pdbPrint(g: CanvasRenderingContext2D, s: number, w: number, d: number, bec: boolean) {
  const k = ink(g, s, w, d);
  const film = "rgba(160,186,214,0.15)";
  const [hx, hz] = [w / 2 - 6, d / 2 - 6];
  for (const sx of [-1, 1]) {
    k.line([sx * 2, -hz, sx * 2, -11, sx * (hx - 2), -8, sx * (hx - 2), hz - 3], 3.4, film);
    for (let i = 0; i < 7; i++) k.via(sx * (hx + 1.2), -6 + i * 1.6);
    if (!bec) continue;
    // 가장자리의 전압 출력 패드
    for (let i = 0; i < 3; i++) k.pad(sx * (w / 2 - 1.6), -3.4 + i * 3.2, 1.9, 1.7);
    k.text(sx < 0 ? "5V" : "10V", sx * (w / 2 - 4.8), 3, 1.7, "#ff9a86");
    k.text("S", sx * (w / 2 - 4.4), -0.2, 1.4);
    k.text("G", sx * (w / 2 - 4.4), -3.4, 1.4);
    k.text("4R7", sx * 5.5, 8.4, 1.1);
  }
  k.text("PDB", 0, hz + 2.6, 2.4);
  if (!bec) {
    k.text("+", -7.4, 9.6, 3, "#ff7a66");
    k.text("−", 7.4, 9.6, 3);
  }
  k.text("BAT", 0, -hz + 2.2, 1.6);
}

/** 꺾인 점들을 지나는 부드러운 선 */
const smooth = (p: Vector3[]) => Curve3.CreateCatmullRomSpline(p, 8).getPoints();

/** 비틀린 날개 하나(리본): 뿌리에서 끝으로 시위 길이가 줄고 피치 각이 작아진다 */
function blade(
  scene: Scene,
  name: string,
  R: number,
  pitchM: number,
  chordMax: number,
  dir: number,
  bellR: number,
  hubH: number,
) {
  const paths: Vector3[][] = [];
  const N = 26;
  const r0 = R * 0.09;
  // 익형 단면(앞전 0 → 뒷전 1): 휜 정도 4%, 두께는 뿌리 16% → 끝 8%
  const xs = [0, 0.03, 0.1, 0.25, 0.45, 0.7, 1];
  const thick = (x: number) =>
    5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  for (let k = 0; k <= N; k++) {
    // 끝으로 갈수록 촘촘히(둥근 끝)
    const u = 1 - (1 - k / N) ** 1.6;
    const r = r0 + (R - r0) * u;
    const root = 0.42 + 0.58 * Math.sin(Math.min(1, u * 3) * (Math.PI / 2));
    const tip = Math.sqrt(Math.max(0.02, 1 - Math.max(0, (u - 0.9) / 0.1) ** 2));
    const chord = chordMax * root * (1.12 - 0.62 * u) * tip;
    const beta = Math.atan(pitchM / (2 * Math.PI * r)) * dir;
    const tc = 0.16 - 0.08 * u;
    // 모터 벨 위를 지나는 뿌리는 허브 두께 안에 든다(벨에 닿지 않게) — 벨 바깥부터 피치 각이 다 산다
    const room = hubH * 0.9 + Math.max(0, r - bellR) * 0.7;
    const fit = Math.min(1, room / Math.max(1e-6, chord * 0.7 * Math.abs(Math.sin(beta))));
    // 끝이 뒤로 살짝 젖혀진다
    const sweep = chordMax * 0.16 * u * u;
    const pt = (x: number, up: number) => {
      const c = chord * (0.38 - x) - sweep;
      const h = chord * (0.16 * x * (1 - x) + up * thick(x) * tc);
      return new Vector3(r, (h * Math.cos(beta) + c * Math.sin(beta)) * fit, c * Math.cos(beta) - h * Math.sin(beta));
    };
    paths.push([...xs.map((x) => pt(x, 1)).reverse(), ...xs.slice(1).map((x) => pt(x, -1))]);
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
  if (/^motor(Base|Bell|Shaft|Nut)/.test(name)) return "motors";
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
  /** 방제기 배터리 배선: 멀티미터에 뜬 전압, 배터리마다 바꾼 횟수 */
  | { kind: "agri"; volt: string | null; swaps: [number, number] }
  /** 호스 잇기: 몸체 화살표가 거꾸로(오른쪽 → 왼쪽)인가 */
  | { kind: "plumb"; pump: boolean; flow: boolean }
  | { kind: "polarity"; red: "+" | "-" | null; blk?: "+" | "-" | null; cap: "+" | "-" | null };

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
  /** 너트·허브 높이(허브 가운데 기준) */
  nutY: number;
  hubH: number;
  blur: Mesh;
  dir: number;
  angle: number;
}

export class BuiltDroneModel {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[] = [];
  private rotors: Rotor[] = [];
  /** 돌아가는 모터 벨(프롭과 함께 돈다) */
  private bells: Mesh[] = [];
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
  private pigtail: Mesh[] = [];
  private pigRed: StandardMaterial | null = null;
  private pigBlk: StandardMaterial | null = null;
  private polarity: { red: "+" | "-" | null; cap: "+" | "-" | null } = { red: "+", cap: "-" };
  /** 비행제어기 소켓·패드와 손에 드는 플러그 */
  private boards!: Boards;
  private hands: HandsRig | null = null;
  private gpsFrom: Vector3 | null = null;
  /** 방제기 배터리 두 개·전원 판·살포 계통 */
  private batts: Mesh[] = [];
  private battFace: Vector3[] = [];
  private panelAt: Vector3 | null = null;
  private spray: ReturnType<typeof sprayParts> | null = null;
  private swapped: number[] = [];
  private meterPos: Vector3 | null = null;
  private fpv = false;
  private standTop = 0;
  /** 멀티미터·탐침 */
  private meter: TransformNode | null = null;
  private meterTex: DynamicTexture | null = null;
  private meterText = "";
  private meterJacks: Vector3[] = [];
  /** 프롭: 고른 방향·단 시각, 프롭 렌치 */
  private propPick: Record<number, "cw" | "ccw"> = {};
  private propAt = new Map<number, number>();
  private propWrench: TransformNode | null = null;
  /** 부품이 나타난 시각(내려앉는 모습)·원래 높이 */
  private appearAt = new Map<AbstractMesh, number>();
  private baseY = new Map<AbstractMesh, number>();
  private dropH = 0.03;
  private nutR = 0.005;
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
      // 금속(빛남이 큰 재질)은 주변이 비친다
      else if (spec >= 0.6) parts.shine(m, spec * 0.35);
      return m;
    };
    const parts = new P.Parts(scene, (m) => this.meshes.push(m));
    /** 실물 구조로 지은 부품 하나를 자리에 단다 */
    const part = (name: string, p: Vector3, fn: (k: P.Kit) => void, share?: string, parent?: TransformNode) => {
      const m = parts.make(name, partGroupOf(name) ?? "etc", fn, share);
      m.position.copyFrom(p);
      this.add(m, m.material as StandardMaterial, parent);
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
    const skid = a.skid_height_m;

    // ── 몸체 판(경량 구멍) ──
    const plateW = fpv ? 0.042 : agri ? 0.42 : 0.15;
    // FPV 윗판은 프롭이 도는 높이에 있어 프롭 원에 닿지 않게 좁다
    const topW = fpv ? 0.034 : plateW;
    const plateL = fpv ? 0.13 : agri ? 0.42 : 0.15;
    const plateT = fpv ? 0.003 : agri ? 0.004 : 0.002;
    const kind = fpv ? "fpv" : agri ? "agri" : "mid";
    const standH = fpv ? 0.03 : agri ? 0.08 : 0.04;
    const posts = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * topW * 0.42, sz * plateL * 0.42]));
    for (const [y, name] of [
      [0, "builtPlateBottom"],
      [standH, "builtPlateTop"],
    ] as const)
      part(name, new Vector3(0, y, 0), (k) =>
        P.framePlate(k, kind, y > 0 ? topW : plateW, plateL, plateT, y > 0, posts),
      );
    // 스탠드오프(알루미늄, FPV는 아노다이징 색)
    for (const [x, z] of posts)
      part(
        "builtStandoff",
        new Vector3(x, standH / 2, z),
        (k) => P.standoff(k, fpv ? 0.0028 : 0.0038, standH - plateT, fpv ? "purpleAno" : "alu"),
        "standoff",
      );
    // 스탠드오프 나사(아래판 아래에서 위로), 윗판 나사(위에서 아래로)
    this.sites.set(
      "standoff",
      posts.map(([x, z]) => ({ p: new Vector3(x, -plateT / 2, z), up: true })),
    );
    this.sites.set(
      "top",
      posts.map(([x, z]) => ({ p: new Vector3(x, standH + plateT / 2, z), up: false })),
    );

    // ── 비행제어기·변속기 스택 ──
    this.boards = new Boards(scene, mat, (m, mt, parent) => this.add(m, mt, parent), parts);
    // 납땜 패드가 놓일 판(윗면 높이·모서리 반폭): 4-in-1 변속기 또는 분배 보드
    let padBoard: { y: number; hx: number; hz: number } | null = null;
    if (v.fcBoard === "stack") {
      if (single) {
        // 분배 보드(FCHUB-6S급 36×46mm): 모서리마다 변속기 전원 패드 한 쌍
        const pdb = part("builtPdb", new Vector3(0, 0.0102, 0), (k) => P.pdb(k, 0.036, 0.046, "pcb", 0.01525, true));
        parts.label(
          "builtPdbMark",
          pdb,
          0.036,
          0.046,
          1024,
          { y: 0.00082 },
          (g, W) => pdbPrint(g, W / 36, 36, 46, true),
          0.3,
          { clear: true },
        );
        padBoard = { y: 0.011, hx: 0.013, hz: 0.019 };
      } else {
        const esc = part("builtEsc", new Vector3(0, 0.0102, 0), (k) => P.esc4in1(k));
        parts.label("builtEscMark", esc, 0.036, 0.036, 1024, { y: 0.00082 }, (g, W) => escPrint(g, W / 36), 0.3, {
          clear: true,
        });
        padBoard = { y: 0.011, hx: 0.0125, hz: 0.0125 };
      }
      // 비행제어기: 화살표째 돌려 달 수 있게 한 덩어리로
      const fcNode = new TransformNode("builtFcNode", scene);
      fcNode.parent = this.root;
      this.fcNode = fcNode;
      this.fcY = this.boards.fpvBoard(fcNode, 0.019, single ? layout.length / 3 : 0);
      // 전원 입력 콘덴서(배터리 선 쪽): 회색 띠가 − 쪽
      const cap = part("builtCap", new Vector3(0, plateT / 2 + 0.0042, -0.03), (k) => P.capacitor(k, 0.004, 0.016));
      cap.rotation.z = Math.PI / 2;
      const band = CreateCylinder("builtCapBand", { diameter: 0.0083, height: 0.004, tessellation: 20 }, scene);
      band.position.y = -0.006;
      this.add(band, mat("builtCapBandMat", rgb("#8e9196"), 0.3), cap);
      this.capBand = band;
    } else {
      if (single && v.pdb === "board") {
        // 분배 보드(아래판 위, 두 판 사이)
        const at = new Vector3(0, plateT / 2 + 0.0037, 0);
        const pdb = part("builtPdb", at, (k) => P.pdb(k, 0.045, 0.045, "pcbBlue", 0.0195, false));
        parts.label(
          "builtPdbMark",
          pdb,
          0.045,
          0.045,
          1024,
          { y: 0.00082 },
          (g, W) => pdbPrint(g, W / 45, 45, 45, false),
          0.3,
          { clear: true },
        );
        padBoard = { y: plateT / 2 + 0.0045, hx: 0.017, hz: 0.017 };
      }
      // 픽스호크류: 알루미늄 케이스 + 진동 흡수 받침(한 덩어리로 돌려 달 수 있게)
      const fcNode = new TransformNode("builtFcNode", scene);
      fcNode.parent = this.root;
      this.fcNode = fcNode;
      const y0 = standH + plateT / 2 + 0.005;
      this.fcY = agri
        ? this.boards.agriBox(fcNode, y0, layout.length / 3)
        : this.boards.pixhawk6c(fcNode, this.root, y0, standH + plateT / 2);
    }

    // 스택 나사: 30.5mm 간격 기둥에 나일론 너트(위에서), 픽스호크는 윗판 방진 받침 나사
    const stackSites: BoltSite[] = [];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        stackSites.push(
          v.fcBoard === "stack"
            ? { p: new Vector3(sx * 0.01525, 0.019 + 0.0012, sz * 0.01525), up: false, nut: true }
            : { p: new Vector3(sx * 0.0265, standH + plateT / 2, sz * 0.034), up: false },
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
      d.position.set(st.p.x, st.nut ? 0.019 : st.p.y + 0.0025, st.p.z);
      this.add(d, rubber);
    });

    // ── 배터리(라벨·스트랩·전선·커넥터) ──
    const [bl, bw, bh] = (v.battMm ?? (fpv ? [75, 35, 38] : agri ? [250, 200, 120] : [140, 45, 35])).map(
      (x) => x / 1000,
    );
    // 방제기: 똑같은 배터리 두 개를 윗판 뒤쪽 받침에 나란히 세워 싣는다(아래는 약통 자리). 뒤쪽 끝에 전원 판
    const battY = agri
      ? standH + plateT / 2 + 0.0045 + bw / 2
      : fpv
        ? standH + plateT + bh / 2 + 0.002
        : -bh / 2 - 0.008;
    // 중형(X500 V2급)은 아래판 밑 레일에, 앞쪽 짐벌을 피해 조금 뒤로
    // FPV는 윗판 앞쪽에 싣고, 그 뒤로 영상 송신기 → GPS가 서로 닿지 않게 줄지어 선다
    const battZ = fpv
      ? v.vtx || v.gps
        ? plateL / 2 - 0.002 - bl / 2
        : -0.005
      : agri
        ? -0.062 - bl / 2
        : v.gimbal
          ? -0.04
          : 0;
    const vtxZ = Math.min(-plateL * 0.22, battZ - bl / 2 - 0.0165);
    const battX = agri ? bh / 2 + 0.004 : 0;
    const paint = (g: CanvasRenderingContext2D, W: number, H: number) => battLabel(g, W, H, v.battCells, v.battMah);
    const lh = Math.min(bh * 0.86, bl * 0.42);
    (agri ? [-1, 1] : [0]).forEach((side, i) => {
      const bat = part(
        i ? "builtBatteryB" : "builtBattery",
        new Vector3(side * battX, battY, battZ),
        (k) => P.battery(k, bw, bh, bl, v.battCells),
        "battery",
      );
      if (agri) bat.rotation.z = Math.PI / 2;
      this.batts[i] = bat;
      for (const sd of [-1, 1]) {
        const at = { x: sd * (bw / 2 + 0.0004) };
        const l = parts.label(`builtBattLabel${sd}`, bat, bl * 0.9, lh, 1024, at, paint, 0.35);
        l.rotation.set(-Math.PI / 2, (-sd * Math.PI) / 2, 0);
      }
      for (const ud of [-1, 1]) {
        const at = { y: ud * (bh / 2 + 0.0002) };
        const l = parts.label(
          `builtBattTop${ud}`,
          bat,
          bl * 0.9,
          Math.min(bw * 0.86, bl * 0.42),
          1024,
          at,
          paint,
          0.35,
        );
        l.rotation.set(ud > 0 ? 0 : Math.PI, Math.PI / 2, 0);
      }
      if (agri) {
        // 뒤에서 보이는 이름표
        const holder = new TransformNode("builtBattTag", scene);
        holder.parent = this.root;
        holder.position.set(side * battX, battY + bw * 0.27, battZ - bl / 2 - 0.0022);
        holder.rotation.x = -Math.PI / 2;
        holder.setParent(bat);
        parts.label("builtBattTagFace", holder, bh * 0.7, bh * 0.5, 256, {}, (g, W, H) => {
          g.fillStyle = i ? "#6e431f" : "#234a7c";
          g.fillRect(0, 0, W, H);
          g.fillStyle = "#ffffff";
          g.font = `800 ${H * 0.42}px sans-serif`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(i ? "배터리 B" : "배터리 A", W / 2, H / 2, W * 0.9);
        });
      }
    });
    const [strapW, strapH] = agri ? [2 * bh + 0.008, bw] : [bw, bh];
    for (const dz of fpv ? [0] : [-bl * 0.28, bl * 0.28])
      part(
        "builtStrap",
        new Vector3(0, battY, battZ + dz),
        (k) => P.strap(k, strapW + 0.0012, strapH + 0.0012, fpv ? 0.015 : 0.02),
        "strap",
      );
    // XT60 자리: 배터리 선은 뒤쪽 금속 단자로 들어간다. 방제기는 배터리 받침 뒤 끝에 세운 전원 판의 입력 커넥터
    const xtZ = -plateL * 0.5 - 0.03;
    const leadMat = mat("builtLeadRed", rgb("#c8201e"), 0.4);
    const leadBlk = mat("builtLeadBlk", rgb("#1b1c1f"), 0.3);
    const lead = (path: Vector3[], radius: number, m: StandardMaterial) =>
      this.add(CreateTube("builtLead", { path, radius, tessellation: 12 }, scene), m);
    const panelAt = new Vector3(0, standH / 2, battZ - bl / 2);
    if (agri) {
      this.panelAt = panelAt;
      this.battFace = [-1, 1].map((q) => new Vector3(q * battX, battY - bw * 0.05, battZ - bl / 2));
      powerPanel(scene, this.root, panelAt, part, parts, this.boards);
      part("builtXtTray", new Vector3(0, standH + plateT / 2 + 0.0015, 0), (k) => {
        const z0 = -0.055;
        const z1 = panelAt.z - 0.004;
        k.slab("aluBlack", 2 * bh + 0.03, 0.003, z0 - z1, { z: (z0 + z1) / 2 }, 0.006, 0.0006);
      });
      // 전원 판을 받치는 두 팔: 아래판에서 뒤로 뻗는다
      part("builtXtRail", new Vector3(0, plateT / 2 + 0.005, 0), (k) => {
        const [z0, z1] = [-0.11, panelAt.z + 0.002];
        for (const q of [-1, 1]) k.slab("alu", 0.012, 0.01, z0 - z1, { x: q * 0.15, z: (z0 + z1) / 2 }, 0.001, 0.0006);
      });
      // 다 꽂은 모습(비행·전체 보기): 작업대에서는 손에 든 것들이 대신한다
      const main = (i: number) => {
        const s0 = 2.3;
        const p = inputAt(panelAt, i).add(new Vector3(0, 0, INPUT.center - INPUT.mouth - 0.0095 * s0 + 0.008));
        const plug = part("builtLeadPlug", p, P.xt60, "leadplug");
        plug.scaling.setAll(s0);
        plug.rotation.y = Math.PI;
        ([-1, 1] as const).forEach((q) =>
          lead(
            curve(
              p.add(new Vector3(q * 0.0042 * s0, 0, -0.0095 * s0)),
              new Vector3(0, 0, -1),
              this.battFace[i].add(new Vector3(q * 0.0097, 0, 0)),
              new Vector3(0, 0, -1),
              0.036,
            ),
            0.0045,
            q < 0 ? leadMat : leadBlk,
          ),
        );
      };
      main(0);
      main(1);
      for (const q of ["link:pp", "link:nn"]) {
        const site = this.boards.sockets.get(q)!.node;
        part("builtLeadBar", Vector3.Zero(), P.linkBar, "leadbar", site);
      }
    } else
      for (const [dx, m] of [
        [-0.004, leadMat],
        [0.004, leadBlk],
      ] as const) {
        const p0 = new Vector3(dx, battY, battZ - bl / 2);
        lead(
          smooth([
            p0,
            p0.add(new Vector3(0, 0, -0.02)),
            new Vector3(dx, (battY + standH * 0.5) / 2, Math.min(battZ - bl / 2 - 0.03, xtZ - 0.034)),
            new Vector3(dx, standH * 0.5, xtZ - 0.022),
            new Vector3(dx, standH * 0.5, xtZ - 0.009),
          ]),
          fpv ? 0.0022 : 0.003,
          m,
        );
      }
    const xt = part("builtXt", agri ? inputAt(panelAt, 0) : new Vector3(0, standH * 0.5, xtZ), P.xt60, "xt");
    if (!agri)
      parts.label(
        "builtXtText",
        xt,
        0.0088,
        0.0036,
        256,
        { x: -0.001, y: 0.00413, z: -0.0042 },
        (g, W, H) => {
          g.fillStyle = "rgba(92,66,0,0.75)";
          g.font = `800 ${H * 0.86}px sans-serif`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText("XT60", W / 2, H / 2);
        },
        0.2,
        { clear: true },
      );
    if (agri) {
      xt.scaling.setAll(INPUT.scale);
      part("builtXtB", inputAt(panelAt, 1), P.xt60, "xt").scaling.setAll(INPUT.scale);
    }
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
      this.pigBlk = mat("builtPigBlk", rgb("#1b1c1f"), 0.3);
      this.battPads.forEach((pp, k) => {
        const end = xt.position.add(new Vector3((k ? 1 : -1) * 0.004, 0, 0.008));
        const mid = Vector3.Lerp(pp, end, 0.5).add(new Vector3(0, 0.006, 0));
        const w = CreateTube(
          `motorWire-battlead-${k}`,
          {
            path: smooth([pp.add(new Vector3(0, 0.0012, 0)), mid, end]),
            radius: fpv ? 0.0018 : 0.0025,
            tessellation: 8,
          },
          scene,
        );
        this.add(w, k ? this.pigBlk! : this.pigRed!);
        this.pigtail.push(w);
      });
    }

    // ── 수신기(작은 기판, 뒤쪽 윗판 위) ──
    {
      const k = agri ? 2.5 : 1;
      // FPV는 두 판 사이 스택 뒤(스탠드오프에 케이블 타이), 중형·방제기는 윗판 위
      this.rxPos = fpv
        ? new Vector3(0.012, standH - 0.006, -plateL * 0.36)
        : new Vector3(agri ? 0.12 : 0.035, standH + plateT / 2 + 0.002 * k, agri ? 0.08 : -plateL * 0.32);
      const rx = part("builtRx", this.rxPos, (q) => P.receiver(q, 0.012 * k, 0.004 * k, 0.02 * k, fpv));
      if (fpv)
        parts.label("builtRxCan", rx, 0.0078, 0.0072, 256, { y: 0.00212, z: 0.0024 }, (g, W, H) => {
          g.fillStyle = "#74797e";
          g.fillRect(0, 0, W, H);
          g.fillStyle = "#1c1e21";
          g.textAlign = "center";
          g.font = `800 ${W * 0.27}px sans-serif`;
          g.fillText("ELRS", W / 2, H * 0.42);
          g.font = `600 ${W * 0.16}px sans-serif`;
          g.fillText("RX 2.4GHz", W / 2, H * 0.72);
        });
      else
        parts.label("builtRxLabel", rx, 0.0095 * k, 0.015 * k, 256, { y: 0.00205 * k }, (g, W, H) => {
          g.fillStyle = "#26282c";
          g.fillRect(0, 0, W, H);
          g.fillStyle = "#e4e7ea";
          g.textAlign = "center";
          g.font = `bold ${W * 0.3}px sans-serif`;
          g.fillText("RX", W / 2, H * 0.4);
          g.font = `${W * 0.13}px sans-serif`;
          g.fillText("2.4GHz", W / 2, H * 0.56);
          g.fillStyle = "#e8762b";
          g.fillRect(W * 0.15, H * 0.72, W * 0.7, H * 0.05);
        });
    }

    // ── GPS·짐벌·FPV 카메라·영상 송신기 ──
    if (v.gps) {
      const mastH = fpv ? 0.004 : 0.09;
      // 중형: 비행제어기(가운데)를 가리지 않게 윗판 앞 왼쪽 모서리에 기둥을 세운다
      const gx = fpv ? 0 : agri ? -0.12 : -0.052;
      const gz = fpv ? (v.vtx ? vtxZ - 0.0315 : -plateL * 0.36) : agri ? 0.1 : 0.056;
      part("builtGpsMast", new Vector3(gx, standH + mastH / 2, gz), (k) => {
        k.pipe("carbon", 0.003, 0.0022, mastH, {}, 16, 0.016);
        // 접이식 받침(볼트 두 개)과 위쪽 받침 접시
        k.slab("aluBlack", 0.02, 0.003, 0.02, { y: -mastH / 2 + plateT / 2 + 0.0015 }, 0.004, 0.0005);
        k.pipe(
          "aluBlack",
          0.0052,
          0.003,
          Math.min(0.014, mastH * 0.4),
          { y: -mastH / 2 + Math.min(0.01, mastH * 0.3) },
          20,
        );
        if (!fpv) k.rod("aluBlack", 0.016, 0.0025, { y: mastH / 2 - 0.0012 }, 28);
      });
      this.gpsPos = new Vector3(gx, standH + mastH, gz);
      this.gpsFrom = fpv ? this.gpsPos.clone() : new Vector3(gx, standH + 0.006, gz);
      const puck = part("builtGps", new Vector3(gx, standH + mastH + 0.007, gz), (k) =>
        fpv ? P.gpsPatch(k, 0.02, 0.014) : P.gpsPuck(k, 0.029, 0.014),
      );
      if (fpv) {
        const arr = CreateBox("builtGpsArrow", { width: 0.0025, height: 0.0006, depth: 0.007 }, scene);
        arr.position.set(gx + 0.0085, standH + mastH + 0.0055, gz);
        this.add(arr, mat("builtGpsArrowMat", rgb("#d2631c")));
      } else
        parts.label(
          "builtGpsFace",
          puck,
          0.043,
          0.043,
          512,
          { y: 0.00706 },
          (g, W) => {
            g.fillStyle = "#232527";
            g.fillRect(0, 0, W, W);
            // 기체 앞(위)을 가리키는 화살표·안전 스위치·표시등
            g.fillStyle = "#e6e8ea";
            g.beginPath();
            g.moveTo(W * 0.5, W * 0.08);
            g.lineTo(W * 0.66, W * 0.38);
            g.lineTo(W * 0.5, W * 0.31);
            g.lineTo(W * 0.34, W * 0.38);
            g.fill();
            g.font = `bold ${W * 0.12}px sans-serif`;
            g.textAlign = "center";
            g.fillText("GPS", W * 0.5, W * 0.56);
            g.strokeStyle = "#7c8187";
            g.lineWidth = W * 0.012;
            g.beginPath();
            g.arc(W * 0.5, W * 0.76, W * 0.1, 0, 7);
            g.stroke();
            g.fillStyle = "#c9302c";
            g.beginPath();
            g.arc(W * 0.5, W * 0.76, W * 0.05, 0, 7);
            g.fill();
            g.fillStyle = "#3fbf6f";
            g.fillRect(W * 0.26, W * 0.74, W * 0.06, W * 0.04);
          },
          0.12,
          { round: true },
        );
    }
    if (v.fpvCam) {
      const cage = part("builtFpvCam", new Vector3(0, standH / 2, plateL / 2 - 0.006), P.fpvCam);
      cage.rotation.x = -0.45;
      const eye = part("builtFpvLens", new Vector3(0, 0, 0.0135), (k) => P.lens(k, 0.0068, 0.012), undefined, cage);
      eye.rotation.x = Math.PI / 2;
    }
    if (v.vtx) {
      // 영상 송신기 본체(윗판 뒤쪽): 나사 2개로 고정
      const uy = standH + plateT / 2 + 0.005;
      part("builtVtxUnit", new Vector3(0, uy, vtxZ), (k) => P.vtx(k, 0.03, 0.01, 0.03));
      this.sites.set(
        "vtx",
        [-1, 1].map((sx) => ({ p: new Vector3(sx * 0.011, uy + 0.005, vtxZ + 0.011), up: false })),
      );
      const foot = new Vector3(0, uy - 0.001, vtxZ - 0.0175);
      const tip = new Vector3(0.013, standH + 0.034, -plateL / 2 - 0.027);
      const coax = CreateTube(
        "builtVtxAnt",
        {
          // GPS 옆을 돌아 뒤로 선다
          path: smooth([
            foot,
            foot.add(new Vector3(0.0045, 0.0004, -0.0024)),
            foot.add(new Vector3(0.0136, 0.001, -0.008)),
            foot.add(new Vector3(0.0142, 0.004, -0.024)),
            tip,
          ]),
          radius: 0.0011,
          tessellation: 10,
        },
        scene,
      );
      this.add(coax, mat("builtAntMat", rgb("#1a1b1d")));
      const cap = part("builtVtxCap", tip, (k) => {
        k.lathe(
          "redAno",
          [
            [0, -0.002],
            [0.004, -0.002],
            [0.0066, 0.0005],
            [0.0074, 0.004],
            [0.0074, 0.009],
            [0.0062, 0.0125],
            [0.0035, 0.0142],
            [0, 0.0145],
          ],
          28,
        );
        k.pipe("gold", 0.0022, 0.0011, 0.005, { y: -0.004 }, 14);
      });
      cap.rotation.x = -0.6;
    }
    if (v.gimbal) {
      part("builtGimbalMount", new Vector3(0, -0.012, plateL / 2 - 0.02), P.gimbalMount);
      // 짐벌 받침 나사 4개(아래판 위에서 아래로)
      this.sites.set(
        "gimbal",
        [-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) => ({ p: new Vector3(sx * 0.014, plateT / 2, plateL / 2 - 0.02 + sz * 0.014), up: false })),
        ),
      );
      const cam = part("builtGimbalCam", new Vector3(0, -0.055, plateL / 2 - 0.01), (k) => P.gimbalCam(k, 0.037));
      const eye = part("builtGimbalLens", new Vector3(0, 0, 0.0275), (k) => P.lens(k, 0.0118, 0.012), undefined, cam);
      eye.rotation.x = Math.PI / 2;
    }
    if (agri && v.tankL) {
      const r = Math.cbrt(v.tankL / 1000 / (Math.PI * 1.4)) * 1.0;
      const h = r * 2.8;
      const tank = part("builtTank", new Vector3(0, -r * 1.4 - 0.05, 0), (k) => {
        k.lathe(
          "#a9aeb0",
          [
            [0, -h / 2],
            [r * 0.45, -h / 2],
            [r * 0.92, -h * 0.4],
            [r, -h * 0.34],
            [r, -h * 0.03],
            [r * 0.965, -h * 0.015],
            [r * 0.965, h * 0.015],
            [r, h * 0.03],
            [r, h * 0.36],
            [r * 0.9, h * 0.46],
            [r * 0.6, h / 2],
            [0, h / 2],
          ],
          40,
        );
        // 주입구 마개(손잡이 홈)·바닥 배출구·고정 띠
        k.rod("black", r * 0.42, 0.022, { x: r * 0.3, y: h * 0.44, z: r * 0.62, rx: 0.6 }, 28);
        for (let i = 0; i < 12; i++) {
          const q = (i / 12) * Math.PI * 2;
          k.box("black", 0.004, 0.02, 0.004, {
            x: r * 0.3 + Math.cos(q) * r * 0.42,
            y: h * 0.44 - Math.sin(q) * r * 0.42 * Math.sin(0.6),
            z: r * 0.62 + Math.sin(q) * r * 0.42 * Math.cos(0.6),
            rx: 0.6,
          });
        }
        k.rod("black", r * 0.18, 0.03, { y: -h / 2 - 0.01 }, 20);
        for (const y of [-0.2, 0.22]) k.pipe("nylon", r * 1.012, r * 0.99, 0.022, { y: h * y }, 40);
      });
      // 눈금으로 남은 약제를 읽는다
      const L = v.tankL;
      const scaleBar = parts.label("builtTankScale", tank, 0.05, h * 0.62, 128, { z: r + 0.001 }, (g, W, H) => {
        g.fillStyle = "#a9aeb0";
        g.fillRect(0, 0, W, H);
        g.fillStyle = "#20262c";
        g.font = `bold ${W * 0.26}px sans-serif`;
        for (let i = 1; i <= 8; i++) {
          const y = H - (i / 8.5) * H;
          g.fillRect(W * 0.04, y, i % 2 ? W * 0.2 : W * 0.36, 4);
          if (i % 2 === 0) g.fillText(`${Math.round((L * i) / 8)}L`, W * 0.44, y + W * 0.1);
        }
      });
      scaleBar.rotation.set(-Math.PI / 2, Math.PI, 0);
    }

    // ── 착륙 다리 ──
    if (!fpv) {
      const spread = agri ? 0.32 : 0.09;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const lr = agri ? 0.0125 : 0.006;
          const lg = part(
            "builtLegTube",
            new Vector3(sx * spread * 0.8, -skid / 2, sz * spread * 0.6),
            (k) => P.leg(k, lr, skid * 1.02),
            "leg",
          );
          lg.rotation.z = sx * 0.18;
        }
        part(
          "builtSkid",
          new Vector3(sx * (spread * 0.8 + Math.tan(0.18) * skid * 0.5), -skid + 0.008, 0),
          (k) => P.skid(k, agri ? 0.018 : 0.0095, spread * 2.4),
          "skid",
        );
      }
    }

    // ── 암·모터·프롭 ──
    const [sd, sh] = (() => {
      const m = /^(\d{2})(\d{2})/.exec(v.stator ?? "");
      if (m) return [Number(m[1]) / 1000, Number(m[2]) / 1000];
      return fpv ? [0.022, 0.007] : agri ? [0.09, 0.025] : [0.022, 0.016];
    })();
    const bellD = sd + (agri ? 0.02 : 0.006);
    const bellH = sh + (agri ? 0.03 : 0.009);
    const bellLook = v.motorColor ?? (fpv ? "#7f1a22" : "#26282c");
    const propCol = fpv ? new Color3(0.1, 0.38, 0.68) : new Color3(0.13, 0.13, 0.14);
    const propMat = mat("builtProp", propCol, 0.22);
    if (fpv) propMat.alpha = 0.85;
    const blurM = mat("builtBlur", propCol.scale(0.8).add(new Color3(0.25, 0.25, 0.27)));
    blurM.alpha = 0.22;
    blurM.backFaceCulling = false;
    const wireMat = mat("builtMotorWire", rgb("#232427"), 0.25);

    const n = layout.length / 3;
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
        const under = -armW - plateT / 2;
        for (const d of [0.014, 0.028]) frameSites.push({ p: loc(0, under, d), up: true });
        for (const sx of [-1, 1])
          for (const sz of [-1, 1]) motorSites.push({ p: loc(sx * hs, under, r + sz * hs), up: true });
        const arm = part(`arm${i}`, new Vector3(0, -armW / 2 - plateT / 2, 0), (k) => P.fpvArm(k, r, armW, hs), "arm");
        arm.rotation.y = az;
      } else {
        // 카본 관 암 + 모터 마운트 + 접이식 관절
        const tubeD = (v.armMm ?? (agri ? 30 : 16)) / 1000;
        const a0 = plateL * 0.42;
        const arm = part(
          `arm${i}`,
          new Vector3(0, standH / 2, (a0 + r) / 2),
          (k) => k.pipe("carbon", tubeD / 2, tubeD / 2 - 0.001, r - a0, {}, 28, 0.016),
          "arm",
          holder,
        );
        arm.rotation.x = Math.PI / 2;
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
        part(`armJoint${i}`, new Vector3(0, standH / 2, jz), (k) => P.armClamp(k, tubeD, offs), "clamp", holder);
        const mount = part(
          `motorMount${i}`,
          new Vector3(mx, standH / 2 + tubeD / 2 + 0.002, mz),
          (k) => P.motorMount(k, bellD * 0.58, tubeD),
          "mount",
        );
        mount.rotation.y = az;
      }
      // FPV는 암 윗면에 바로 앉는다
      const baseY = fpv ? -plateT / 2 : standH / 2 + (v.armMm ?? (agri ? 30 : 16)) / 1000 / 2 + 0.004;
      // 모터: 받침판·철심·구리 권선 → 자석이 붙은 벨(살 사이로 권선이 보인다) → 축·프롭 너트
      const base = part(
        `motorBase${i}`,
        new Vector3(mx, baseY, mz),
        (k) => P.motorBase(k, bellD, sd, bellH, hs),
        "motorBase",
      );
      base.rotation.y = az;
      const bell = part(
        `motorBell${i}`,
        new Vector3(mx, baseY, mz),
        (k) => P.motorBell(k, bellD, bellH, bellLook, fpv ? 6 : 8),
        "motorBell",
      );
      this.bells.push(bell);
      // 벨 옆면의 레이저 각인(치수·KV)
      if (v.stator)
        for (const q of [0, 1]) {
          const mark = parts.label(
            "motorMark",
            bell,
            bellD * 1.05,
            bellH * 0.4,
            512,
            { y: bellH * 0.55 },
            (g, W, H) => {
              g.fillStyle = "rgba(226,229,232,0.86)";
              g.textAlign = "center";
              g.textBaseline = "middle";
              g.font = `800 ${H * 0.52}px sans-serif`;
              g.fillText(v.stator!, W / 2, H * (v.motorKv ? 0.32 : 0.5));
              g.font = `600 ${H * 0.3}px sans-serif`;
              if (v.motorKv) g.fillText(`${v.motorKv}KV`, W / 2, H * 0.78);
            },
            0.4,
            { clear: true, arc: bellD / 2 + 0.00006 },
          );
          mark.rotation.y = q * Math.PI;
        }
      // 프롭은 벨 윗면 위에 얹힌다: 허브 아랫면이 벨에 닿지 않고, 축이 허브·너트를 뚫고 나온다
      const bellTop = baseY + bellH * 1.07;
      const hubH = fpv ? 0.0035 : agri ? 0.0075 : 0.004;
      const spinY = bellTop + hubH + 0.0008;
      const nutH = fpv ? 0.0055 : agri ? 0.012 : 0.0065;
      const nutR = fpv ? 0.0046 : agri ? 0.013 : 0.0058;
      this.nutR = nutR;
      const [s0, s1] = [bellTop - 0.002, spinY + hubH + nutH + 0.0014];
      // 축: 아래는 매끈하고 너트가 물리는 위쪽은 나사산
      part(
        `motorShaft${i}`,
        new Vector3(mx, (s0 + s1) / 2, mz),
        (k) => {
          const sr = agri ? 0.006 : 0.0025;
          const cut = spinY + hubH * 0.4 - (s0 + s1) / 2;
          const half = (s1 - s0) / 2;
          k.rod("steel", sr * 0.97, cut + half, { y: (cut - half) / 2 }, 20, 0.0002);
          k.thread("steel", sr, half - cut, agri ? 0.00125 : 0.0008, { y: (cut + half) / 2 }, 18);
        },
        "motorShaft",
      );
      // 프롭 너트: 시계용은 검정, 반시계용은 은색(중형·방제기의 회전 방향별 모터), FPV는 나일론 너트
      const nutShape = (k: P.Kit) => {
        const look = fpv || !cw ? "steel" : "black";
        k.solid(look, P.circle(nutR, 0, 0, 6), nutH * 0.74, { y: -nutH * 0.05 }, 0.0004);
        k.rod(look, nutR * 1.12, nutH * 0.14, { y: -nutH * 0.43 }, 24, 0.0002);
        k.rod(fpv ? "#2d5fa8" : look, nutR * 0.8, nutH * 0.2, { y: nutH * 0.4 }, 20, 0.0003);
      };
      // 프롭을 달기 전에는 너트가 축에 끼워져 있다(달고 나면 프롭 쪽 너트가 보인다)
      if (!fpv) part(`motorNut${i}`, new Vector3(mx, spinY + hubH + nutH / 2, mz), nutShape).setEnabled(false);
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
        const w = CreateTube(name, { path: smooth([a, mid, b]), radius: rad, tessellation: 8 }, scene);
        this.add(w, m);
      };
      /** 모터 받침 옆 홈에서 나오는 상 선 한 가닥(q = −1·0·1): 받침 가까이는 나란히 붙어 있다 */
      const leadGap = Math.min(0.0024, Math.max(0.0009, sd * 0.028)) * 2.2;
      const leadY = baseY + Math.max(0.0018, bellH * 0.12) + leadGap * 0.36;
      const leadOut = (q: number, d: number, y = leadY) =>
        new Vector3(mx, y, mz).subtract(out.scale(d)).add(along.scale(q * leadGap));
      const wire = (name: string, path: Vector3[], rad: number, m = wireMat) =>
        this.add(CreateTube(name, { path: smooth(path), radius: rad, tessellation: 10, cap: Mesh.CAP_ALL }, scene), m);
      /** FPV: 상 선이 암 윗면에 누워 오다가 납땜 패드로 올라간다 */
      const armLeads = (pads: Vector3[], from: number, last: Vector3) => {
        const rad = 0.0009;
        const floor = -plateT / 2 + rad + 0.0002;
        const lie = (q: number, d: number) => loc(0, floor, d).add(along.scale(q * leadGap));
        pads.forEach((pp, k) => {
          const q = k - 1;
          wire(
            `motorWire-solder${i}-${k}`,
            [
              leadOut(q, bellD * 0.38),
              leadOut(q, bellD * 0.5 + 0.001),
              lie(q, r - bellD * 0.5 - 0.009),
              lie(q, (r + from) / 2),
              lie(q, from + 0.004),
              pp.add(last).add(new Vector3(0, 0.0016, 0)),
              pp.add(new Vector3(0, 0.0007, 0)),
            ],
            rad,
          );
        });
        // 선을 암에 묶는 케이블 타이 두 개
        const armT = (v.armMm ?? 5) / 1000;
        const tie = part(
          `motorWire-solder${i}-9`,
          loc(0, -plateT / 2 - armT / 2 + rad, (r + from) / 2),
          (k) => {
            for (const z of [-0.011, 0.011]) k.tie("nylon", 0.0159, armT + 2 * rad + 0.0004, 0.0024, { z });
          },
          "wireTie",
        );
        tie.rotation.y = az;
      };
      if (fpv && !single && padBoard) {
        // 4-in-1: 모터선 3가닥을 변속기 옆 가장자리 패드에(모서리는 고정 기둥 자리)
        const sx = Math.sign(mx || 1);
        const edge = new Vector3(0, 0, sx);
        const c = new Vector3(sx * 0.016, padBoard.y, Math.sign(mz || 1) * 0.0069);
        const pads = [-1, 0, 1].map((q) => c.add(edge.scale(q * 0.0034)));
        this.solderSites.set(`solder${i}`, { pads, along: edge, size: 1, prefix: "builtEscPad" });
        armLeads(pads, 0.034, new Vector3(sx * 0.0045, 0, 0));
      } else if (single && !agri) {
        // 개별 변속기: 암 위(FPV) 또는 관 아래(중형)에 케이블 타이로
        const tubeD = (v.armMm ?? 16) / 1000;
        const d = r * 0.55;
        const escL = fpv ? 0.033 : 0.05;
        const escH = fpv ? 0.006 : 0.008;
        const ey = fpv ? escH / 2 + 0.0005 : standH / 2 - tubeD / 2 - escH / 2 - 0.001;
        const ec = loc(0, ey, d);
        const esc = part(`builtEscArm${i}`, ec, (k) => P.escArm(k, fpv ? 0.016 : 0.022, escH, escL, !fpv), "escArm");
        esc.rotation.y = az;
        for (const ud of fpv ? [1] : [1, -1]) {
          const l = parts.label(
            `builtEscLabel${i}${ud}`,
            esc,
            escL * 0.6,
            fpv ? 0.011 : 0.015,
            384,
            { y: ud * (escH / 2 + 0.0002), z: escL * 0.06 },
            (g, W, H) => {
              g.fillStyle = fpv ? "#1b1d20" : "#17306f";
              g.fillRect(0, 0, W, H);
              g.fillStyle = "#eef1f3";
              g.textAlign = "center";
              g.font = `bold ${H * 0.42}px sans-serif`;
              g.fillText(fpv ? "ESC 45A" : "ESC", W / 2, H * 0.5);
              g.font = `${H * 0.2}px sans-serif`;
              g.fillText("BLHeli_S · DShot", W / 2, H * 0.8);
            },
          );
          l.rotation.set(ud > 0 ? 0 : Math.PI, Math.PI / 2, 0);
        }
        // 변속기를 암에 묶은 케이블 타이 두 개
        const [tw, th] = fpv ? [0.0166, escH + (v.armMm ?? 5) / 1000 + 0.0008] : [0.0226, escH + tubeD + 0.0016];
        const ty = fpv ? (escH - (v.armMm ?? 5) / 1000 - plateT / 2) / 2 : standH / 2 - escH / 2 - 0.0005;
        const tie = part(
          `builtEscTie${i}`,
          loc(0, ty, d),
          (k) => {
            for (const z of [-0.36, 0.3])
              if (fpv) k.tie("nylon", tw, th, 0.0025, { z: z * escL });
              else P.hugTie(k, tubeD / 2 + 0.0002, 0.0212, th, z * escL);
          },
          "escTie",
        );
        tie.rotation.y = az;
        if (fpv) {
          // 모터선은 변속기 바깥 끝 패드 3개에 납땜
          const pads = row(loc(0, escH + 0.0005, d + escL / 2 - 0.003), 3, 0.0045);
          this.solderSites.set(`solder${i}`, { pads, along, size: 1, prefix: "builtEscPad" });
          armLeads(pads, d + escL / 2 + 0.002, out.scale(0.003));
        } else {
          // 중형: 모터와 변속기는 바나나 커넥터(납땜 없음) — 꽂는 단계(plug)부터 보인다
          const plugAt = loc(0, ey, d + escL / 2 + 0.012);
          // 받침 뒤로 나온 세 가닥이 관 옆을 돌아 아래의 변속기로 간다
          const rad = 0.0012;
          const side = along.scale(tubeD / 2 + rad + 0.0006);
          const hub = bellD * 0.58;
          for (const q of [-1, 0, 1])
            wire(
              `motorWire-plug${i}-${8 + q}`,
              [
                leadOut(q, bellD * 0.4),
                leadOut(q, hub + 0.0015),
                loc(0, standH / 2 + tubeD * 0.36 - q * 0.0012, r - hub - 0.011).add(side.scale(0.82)),
                loc(0, standH / 2 - q * 0.0026, r - hub - 0.021).add(side),
                loc(0, standH / 2 - tubeD * 0.42 - q * 0.0012, r - hub - 0.034).add(side.scale(0.72)),
                loc(0, ey, d + escL / 2 + 0.022).add(along.scale(-q * 0.0036 + 0.002)),
                plugAt.add(along.scale(-q * 0.006)),
              ],
              rad,
            );
          // 관에 묶은 케이블 타이와 선 끝의 수놈 바나나(꽂은 뒤 모습)
          const tie = part(
            `motorWire-plug${i}-12`,
            loc(0, standH / 2, r - hub - 0.021).add(along.scale(rad)),
            (k) => k.tie("nylon", tubeD + 2 * rad + 0.0014, tubeD + 0.0006, 0.0026, {}, tubeD * 0.45),
            "wireTie",
          );
          tie.rotation.y = az;
          const males = part(
            `motorWire-plug${i}-11`,
            loc(0, ey, d + escL / 2 + 0.002),
            (k) => {
              for (const q of [-1, 0, 1]) {
                k.rod("gold", 0.0017, 0.006, { x: q * 0.006, z: 0.004, rx: Math.PI / 2 }, 14);
                k.rod("shrink", 0.0021, 0.0065, { x: q * 0.006, z: 0.0095, rx: Math.PI / 2 }, 14);
              }
            },
            "bullets",
          );
          males.rotation.y = az;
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
          const blk = mat("builtEscLeadBlk", rgb("#1b1c1f"), 0.3);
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
        // 모터 안에 변속기가 든 방제기: 전원선 두 가닥이 받침에서 관 속으로 들어간다
        const tube = (v.armMm ?? 30) / 2000;
        for (const q of [-1, 1])
          wire(
            q < 0 ? `motorWire${i}` : `motorWire-solder${i}-1`,
            [
              leadOut(q * 0.7, bellD * 0.42),
              leadOut(q * 0.7, bellD * 0.58 + 0.004),
              loc(0, standH / 2 + tube + 0.0026, r - bellD * 0.58 - 0.03).add(along.scale(q * 0.0026)),
              loc(0, standH / 2 + tube + 0.0026, plateL * 0.55 + tube * 7).add(along.scale(q * 0.0026)),
              loc(0, standH / 2 + tube * 0.4, plateL * 0.55 + tube * 5).add(along.scale(q * 0.0026)),
            ],
            0.0022,
          );
      }
      // LED(앞 초록·뒤 빨강)
      const front = mz > 0;
      const [lw, ll, ln] = fpv ? [0.005, 0.016, 2] : [0.007, 0.034, 4];
      const ledY = fpv ? -(v.armMm ?? 5) / 1000 - plateT / 2 : standH / 2 - (v.armMm ?? (agri ? 30 : 16)) / 2000;
      const ledZ = fpv ? r * 0.74 : r * 0.82;
      const led = part(`builtLed${i}`, loc(0, ledY - 0.0008, ledZ), (k) => P.ledLight(k, lw, ll, ln), "ledLight");
      led.rotation.y = az;
      led.material = mat(`builtLedMat${i}`, front ? new Color3(0.2, 1, 0.4) : new Color3(1, 0.15, 0.1), 0, true);
      part(`det-ledBoard${i}`, Vector3.Zero(), (k) => P.ledBoard(k, lw, ll, ln), "ledBoard", led);
      this.leds.push({ mesh: led, front });

      // 프롭(비틀린 날개) + 허브 + 너트
      const spin = new TransformNode(`spin${i}`, scene);
      spin.parent = this.root;
      spin.position.set(mx, spinY, mz);
      const blades: Mesh[] = [];
      const pitchM = v.propPitch * 0.0254;
      const chord = propR * (fpv ? 0.3 : 0.18);
      for (let b = 0; b < v.propBlades; b++) {
        const bm = blade(scene, `blade${i}-${b}`, propR, pitchM, chord, cw ? 1 : -1, bellD / 2, hubH);
        bm.rotation.y = (b * 2 * Math.PI) / v.propBlades;
        this.add(bm, propMat, spin);
        blades.push(bm);
      }
      // 반대 방향용 프롭(조립에서 잘못 고르면 이것이 달린다, 평소에는 숨김)
      const alt: Mesh[] = [];
      for (let b = 0; b < v.propBlades; b++) {
        const bm = blade(scene, `blade${i}-alt${b}`, propR, pitchM, chord, cw ? -1 : 1, bellD / 2, hubH);
        bm.rotation.y = (b * 2 * Math.PI) / v.propBlades;
        this.add(bm, propMat, spin);
        bm.setEnabled(false);
        alt.push(bm);
      }
      const hr = fpv ? 0.0068 : agri ? propR * 0.1 : 0.0095;
      const hub = parts.make(
        `propHub${i}`,
        "props",
        (k) =>
          k.lathe(
            "plastic",
            [
              [hr * 0.3, -hubH],
              [hr * 0.86, -hubH],
              [hr, -hubH * 0.7],
              [hr, hubH * 0.55],
              [hr * 0.82, hubH],
              [hr * 0.3, hubH],
            ],
            32,
          ),
        "hub",
      );
      this.add(hub, propMat, spin);
      const nutY = hubH + nutH / 2;
      const nut = part(`propNut${i}`, new Vector3(0, nutY, 0), nutShape, undefined, spin);
      const blur = CreateDisc(`blur${i}`, { radius: propR, tessellation: 40, sideOrientation: Mesh.DOUBLESIDE }, scene);
      blur.rotation.x = Math.PI / 2;
      blur.position.set(mx, spin.position.y + 0.002, mz);
      blur.isPickable = false;
      blur.visibility = 0;
      this.add(blur, blurM);
      this.rotors.push({ spin, blades, alt, hub, nut, nutY, hubH, blur, dir: cw ? 1 : -1, angle: (i * Math.PI) / 3 });
    }
    // 방제기 살포 계통: 약통 아래 펌프 → 유량계 → 호스 → 모터 아래 노즐, 접이식 암 관절의 잠금 슬리브
    if (agri) {
      const tr = v.tankL ? Math.cbrt(v.tankL / 1000 / (Math.PI * 1.4)) : 0.12;
      const tankY = -tr * 1.4 - 0.05;
      this.tankPos = new Vector3(0, tankY, 0);
      const spray = sprayParts(scene, this.root, part, parts, this.boards, tr, tankY, n);
      this.pumpPos = spray.at.pump;
      this.spray = spray;
      const hoseM = mat("builtHoseMat", rgb("#e8e2c8").scale(0.72), 0.25);
      const tube = (name: string, path: Vector3[], radius = 0.0045) =>
        this.add(CreateTube(name, { path, radius, tessellation: 10 }, scene), hoseM);
      // 다 이은 모습(비행·전체 보기): 작업대에서는 손에 든 호스가 대신한다
      const end = (port: string) => {
        const site = this.boards.sockets.get(`hose:${port}`)!.node;
        part("builtHoseEnd", Vector3.Zero(), P.hoseEnd, "hoseend", site);
        part("builtHoseClip", new Vector3(0, 0.01, 0), P.hoseClamp, "hoseclip", site);
        const dir = Vector3.TransformNormal(Vector3.Up(), site.computeWorldMatrix(true));
        return { p: site.position.add(dir.scale(0.026)), dir };
      };
      const [p1, p2, f1, f2] = ["P1", "P2", "F1", "F2"].map(end);
      tube("builtHose0", curve(p1.p, p1.dir, spray.at.tank, new Vector3(1, 0, 0), 0.09), 0.0078);
      tube("builtHose1", curve(p2.p, p2.dir, f1.p, f1.dir, 0.04), 0.0078);
      tube("builtHose2", curve(f2.p, f2.dir, spray.inlet, new Vector3(0, 0, 1), 0.07), 0.0078);
      const armD = (v.armMm ?? 30) / 1000;
      const openM = mat("builtSleeveOpen", rgb("#d64541"), 0.3);
      const lockM = mat("builtSleeveLock", rgb("#3fbf6f"), 0.3);
      this.sleeveMat = { open: openM, locked: lockM };
      for (let i = 0; i < n; i++) {
        const mx = layout[i * 3];
        const mz = layout[i * 3 + 1];
        const p = new Vector3(mx * 0.9, standH / 2 - armD / 2 - 0.045, mz * 0.9);
        part(
          `builtNozzle${i}`,
          p,
          (k) => {
            k.rod("plastic", 0.0085, 0.022, { y: 0.0115 }, 20);
            k.lathe(
              "#a83632",
              [
                [0.004, -0.022],
                [0.0105, -0.022],
                [0.012, -0.012],
                [0.012, 0.001],
                [0.0085, 0.003],
              ],
              24,
            );
            for (let q = 0; q < 6; q++) {
              const w = (q / 6) * Math.PI * 2;
              k.box("#a83632", 0.004, 0.011, 0.003, {
                x: Math.cos(w) * 0.012,
                y: -0.006,
                z: Math.sin(w) * 0.012,
                ry: -w,
              });
            }
            k.rod("plastic", 0.005, 0.016, { x: 0.012, y: 0.01, rz: Math.PI / 2 }, 16);
          },
          "nozzle",
        );
        this.nozzlePos[i] = p;
        // 노즐 호스: 분배관에서 위로 올라 판 아래로, 암 아래를 따라 노즐까지(공중을 가로지르지 않게)
        const yu = standH / 2 - armD / 2 - 0.012;
        const top = spray.outlet(i);
        tube(
          `builtHoseN${i}`,
          smooth([
            top,
            new Vector3(top.x, yu - 0.03, top.z),
            new Vector3(mx * 0.3, yu, mz * 0.3),
            new Vector3(mx * 0.88, yu, mz * 0.88),
            p.add(new Vector3(0, 0.022, 0)),
          ]),
        );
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
    this.fpv = fpv;
    this.standTop = standH + plateT / 2;
    // 중형 바나나 커넥터(변속기 끝, 바깥쪽에서 안으로 꽂는다)·배터리 선 패드도 꽂는 자리
    this.bullets.forEach((row, i) =>
      row.forEach((p, k) => {
        const node = this.boards.site(`bullet${i}:${k}`, this.root, p, 0.006, 0.006);
        const az = Math.atan2(layout[i * 3], layout[i * 3 + 1]);
        // −y(꽂는 방향)가 몸체 쪽을 향하게
        node.rotation.set(Math.PI / 2, az, 0);
      }),
    );
    (this.battPads.length
      ? this.battPads
      : [-0.01, 0.01].map((x) => this.xtPos!.add(new Vector3(agri ? x * 0.9 : x, 0.01, agri ? 0.004 : 0)))
    ).forEach((p, k) =>
      this.boards.site(k ? "batt-" : "batt+", this.root, p.add(new Vector3(0, 0.0004, 0)), 0.006, 0.007),
    );
    // 배터리 커넥터의 두 핀(뒤에서 꽂는다): 단락 검사 때 탐침을 댄다
    const xs = agri ? INPUT.scale : 1;
    [-0.0042, 0.0042].forEach((x, k) => {
      const at = this.xtPos!.add(new Vector3(x * xs, 0, -0.008 * xs));
      this.boards.site(k ? "xt-" : "xt+", this.root, at, 0.006 * xs, 0.007 * xs, "back");
    });
    // 방제기: 내려놓은 배터리 커넥터의 두 구멍(탐침을 대 전압을 잰다)
    if (agri)
      ["A", "B"].forEach((b, i) =>
        [-1, 1].forEach((q) => {
          const at = this.mainRest(i).add(new Vector3(q * 0.0097, 0, -0.006));
          this.boards.site(`cell:${b}${q < 0 ? "+" : "-"}`, this.root, at, 0.013, 0.015, "back");
        }),
      );
    this.hands = new HandsRig(scene, parts, this.root, this.boards.sockets, {
      origin: (from) => this.handOrigin(from),
      dir: (from) => this.handDir(from),
      rest: (step, k, m, e) => this.handRest(step, k, m, e),
      tilt: (step, e, held) => this.handTilt(step, e, held),
      via: (plug, from, e) => this.handVia(plug, from, e),
    });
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
        const blobMat = mat(`solderBlobMat-${key}-${j}`, rgb("#85898e"), 1);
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
    if (this.panelAt) {
      // 방제기: 전원 판 옆에 걸어 둔다(화면이 뒤를 봄)
      this.meterPos = this.panelPoint(0.215, 0.03, 0.02);
      meter.position.copyFrom(this.meterPos);
      meter.rotation.set(-Math.PI / 2, 0, 0);
    }
    const body = CreateBox("builtMeterBody", { width: 0.075, height: 0.024, depth: 0.15 }, scene);
    body.parent = meter;
    body.material = mat("builtMeterBodyMat", rgb("#f2c230"), 0.3);
    const face = CreateBox("builtMeterFace", { width: 0.064, height: 0.002, depth: 0.135 }, scene);
    face.position.y = 0.0125;
    face.parent = meter;
    face.material = mat("builtMeterFaceMat", rgb("#2a2c30"), 0.3);
    const tex = new DynamicTexture("builtMeterTex", { width: 256, height: 128 }, scene, true);
    this.meterTex = tex;
    const scr = CreateGround("builtMeterScreen", { width: 0.052, height: 0.03 }, scene);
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
    const jackM = [mat("builtJackR", rgb("#c8201e"), 0.4), mat("builtJackB", rgb("#1b1c1f"), 0.3)];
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
    // 프롭 렌치(소켓 + T 손잡이): 너트에 끼워 돌린다
    const pw = new TransformNode("builtPropWrench", scene);
    pw.parent = this.root;
    const sock = CreateCylinder("builtPwSocket", { diameter: this.nutR * 2.6, height: 0.016, tessellation: 6 }, scene);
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

  private drawMeter(text: string, alarm: boolean, mode = "Ω  ·)))") {
    if (!this.meterTex || text + mode === this.meterText) return;
    this.meterText = text + mode;
    const g = this.meterTex.getContext() as unknown as CanvasRenderingContext2D;
    g.save();
    // 멀티미터를 기체 쪽으로 돌려 놓았으니 글씨를 뒤집어 그린다(바깥에서 바로 읽히게)
    if (!this.panelAt) {
      g.translate(256, 128);
      g.rotate(Math.PI);
    }
    g.fillStyle = alarm ? "#d9c27a" : "#9fb39a";
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = "#151515";
    g.font = "bold 72px monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 70);
    g.font = "bold 22px monospace";
    g.textAlign = "left";
    g.fillText(alarm ? "))) BEEP" : mode, 10, 20);
    g.restore();
    this.meterTex.update();
  }

  /** 배터리를 떼어 놓고 하는 작업(방제기의 배터리 배선은 실은 채로) */
  private battAway(current: string | null) {
    if (current === "fcpower") return !this.panelAt;
    return !!current && /^(short|orient|escsig|rx|gps|battlead)$/.test(current);
  }

  /** 방제기: 아직 꽂지 않은 배터리 커넥터가 매달린 자리(두 구멍이 뒤를 본다) */
  private mainRest(i: number) {
    const f = this.battFace[i];
    return new Vector3(f.x * 1.12, this.standTop + 0.058, f.z - 0.058);
  }

  /** 전원 판 앞의 자리(x 오른쪽, up 판 가운데에서 위, out 판에서 뒤로) */
  private panelPoint(x: number, up: number, out: number) {
    return this.panelAt!.add(new Vector3(x, up, -out));
  }

  /** 선이 나오는 방향(기체 기준): 굵은 배터리 선·호스는 단자 방향대로 뻗는다 */
  private handDir(from: string): Vector3 | null {
    if (/^main|^motlead/.test(from)) return new Vector3(0, 0, -1);
    if (/^pmu/.test(from)) return new Vector3(0, -1, -0.4);
    if (from === "tankout") return new Vector3(1, 0, 0);
    if (from === "mani") return new Vector3(0, 0, 1);
    return null;
  }

  /** 내려놓거나 손에 든 끝의 기울기: 방제기 커넥터·호스는 꽂을 쪽을 보게 */
  private handTilt(step: string, e: HandEnd, held: boolean): number {
    const back = Math.PI / 2;
    if (this.panelAt && step === "fcpower") {
      if (e.shape === "main") return held ? -back : back;
      if (e.shape === "bar" || held) return -back;
      return e.shape === "tap" || e.shape === "probe" ? 0 : -back;
    }
    if (this.panelAt && step === "short") return held ? -back : 0;
    if (step === "plumb") return e.id === "tank" || e.id === "mid2" ? -back : back;
    return held ? 0 : -0.9;
  }

  /** 선이 나오는 곳(기체 기준) */
  private handOrigin(from: string): Vector3 | null {
    if (this.panelAt) {
      const g = /^(main|motlead|pmu)(\d+)$/.exec(from);
      const i = Number(g?.[2] ?? 0);
      if (g?.[1] === "main") return this.battFace[i];
      if (g?.[1] === "pmu") return this.panelPoint(i ? 0.009 : -0.009, -0.018, 0.009);
      if (g?.[1] === "motlead") {
        // 두 판 사이로 들어와 암으로 간다
        const r = this.rotors[i].spin.position;
        return new Vector3(Math.sign(r.x || 1) * Math.min(0.13, Math.abs(r.x) * 0.3), this.standTop * 0.45, -0.16);
      }
      if (from === "tankout") return this.spray?.at.tank ?? null;
      if (from === "mani") return this.spray?.inlet ?? null;
      if (from === "batt0" || from === "batt1")
        return this.xtPos!.add(new Vector3(from === "batt0" ? -0.008 : 0.008, -0.05, 0.02));
    }
    const m = /^(esc|motor|batt)(\d+)?$/.exec(from);
    if (from === "rx") return this.rxPos ? this.rxPos.add(new Vector3(0, 0.002, this.fpv ? 0.009 : 0.01)) : null;
    if (from === "gps") return this.gpsFrom;
    if (from === "pm") return this.xtPos ? this.xtPos.add(new Vector3(0, 0.006, 0.006)) : null;
    if (from === "bec") return new Vector3(0.05, this.standTop, -0.066);
    if (from === "meter0" || from === "meter1") return this.meterJacks[Number(from[5])] ?? null;
    if (from === "stack") return new Vector3(0, 0.0115, -0.016);
    if (m?.[1] === "motor") return this.bulletFrom[Number(m[2])] ?? null;
    if (m?.[1] === "batt")
      return this.xtPos ? this.xtPos.add(new Vector3(m[2] === "0" ? -0.004 : 0.004, 0, 0.008)) : null;
    if (m?.[1] === "esc") {
      const i = Number(m[2]);
      if (this.sigFrom[i]) return this.sigFrom[i];
      // 방제기: 암 끝 변속기에서 암을 따라 온 신호선이 윗판 가장자리로 올라온다
      const r = this.rotors[i]?.spin.position;
      return r
        ? new Vector3(r.x, 0, r.z)
            .normalize()
            .scale(0.13)
            .add(new Vector3(0, this.standTop, 0))
        : null;
    }
    return null;
  }

  /** 꽂은 선을 비행제어기 옆·뒤로 돌려 소켓과 글자를 덮지 않게 한다 */
  private handVia(plug: Vector3, from: Vector3, e: HandEnd): Vector3 | null {
    // 방제기 모터 전원선: 전원 판 아래를 돌아 들어간다
    if (e.shape === "mpow") return new Vector3(plug.x, this.panelAt!.y - 0.046, this.panelAt!.z - 0.012);
    if (this.panelAt && /^(main|tap|hose|probe|bar)$/.test(e.shape)) return null;
    // FPV: 양옆 패드의 선은 보드 가장자리를 따라 뒤로(다른 패드·글자를 덮지 않게)
    if (this.fpv)
      return Math.abs(plug.x) > 0.014 && Math.abs(plug.x) < 0.02
        ? new Vector3(Math.sign(plug.x) * 0.0208, this.fcY + 0.002, Math.min(plug.z - 0.004, -0.017))
        : null;
    if (plug.y < this.standTop) return null;
    const y = this.standTop + 0.007;
    // 비행제어기 윗면 소켓: 가까운 옆으로 바로 내린다
    if (Math.abs(plug.x) < 0.026 && Math.abs(plug.z) < 0.044)
      return new Vector3(plug.x > 0.004 ? 0.03 : -0.03, y, plug.z + (from.z > plug.z ? 0.006 : -0.006));
    // 반대편으로 건너가는 선: 비행제어기 앞이나 뒤로
    if (plug.x * from.x < 0) return new Vector3(0, y, from.z > 0 ? 0.053 : -0.055);
    return null;
  }

  /** 아직 꽂지 않은 끝을 내려놓은 자리(기체 기준): 비행제어기 둘레의 빈 곳 */
  private handRest(step: string, k: number, n: number, e: HandEnd): Vector3 {
    const no = Number(/\d+$/.exec(e.id)?.[0] ?? 0);
    if (this.panelAt && step === "fcpower") {
      if (e.shape === "main") return this.mainRest(no);
      // 막대는 판 위쪽 보관 자리에, 비행제어기 전원선은 PMU 아래로 늘어진다
      if (e.shape === "bar") return this.panelPoint(no ? 0.02 : -0.02, 0.03, 0.008);
      if (e.shape === "tap") return this.panelPoint(no ? 0.015 : -0.015, -0.058, 0.022);
      if (e.shape === "probe") return this.meterPos!.add(new Vector3(k % 2 ? 0.022 : -0.022, -0.16, -0.03));
      const r = this.rotors[no].spin.position;
      const side = r.x < 0 ? -1 : 1;
      const same = this.rotors.slice(0, no).filter((q) => q.spin.position.x < 0 === side < 0).length;
      return this.panelPoint(side * (0.055 + same * 0.028), -0.066, 0.03);
    }
    if (step === "plumb" && this.spray) {
      const P0 = this.spray.at.pump;
      const [y, z] = { tank: [-0.03, -0.14], mid1: [-0.05, 0.04], mid2: [-0.05, 0.17], mani: [0.045, 0.35] }[e.id] ?? [
        0, 0,
      ];
      return P0.add(new Vector3(0.05, y, z));
    }
    if (this.panelAt && step === "battlead")
      return this.xtPos!.add(new Vector3((k - (n - 1) / 2) * 0.026, 0.02, -0.055));
    const plug = /^plug(\d+)$/.exec(step);
    if (plug) {
      const i = Number(plug[1]);
      const b = this.bullets[i];
      const out = this.bulletFrom[i].subtract(b[1]).normalize();
      return b[k].add(out.scale(0.02));
    }
    if (step === "battlead" && this.battPads.length) {
      const c = Vector3.Lerp(this.battPads[0], this.battPads[1], 0.5);
      const g = Math.abs(this.battPads[1].x - this.battPads[0].x) * 1.3;
      return c.add(new Vector3((k - (n - 1) / 2) * g, 0.004, -g * 1.1));
    }
    if (step === "short" && this.panelAt) return this.meterPos!.add(new Vector3(k ? 0.022 : -0.022, -0.16, -0.03));
    if (step === "short") {
      return this.xtPos!.add(new Vector3(k ? 0.018 : -0.018, 0, -0.03));
    }
    const y = this.fpv ? this.fcY + 0.002 : this.standTop + 0.004;
    if (step === "escsig" && e.shape !== "sh") {
      const r = this.rotors[Number(/\d+/.exec(e.from)?.[0] ?? 0)]?.spin.position ?? new Vector3(0, 0, 1);
      const d = new Vector3(r.x, 0, r.z).normalize();
      return this.fpv ? new Vector3(d.x * 0.031, y, d.z * 0.026) : new Vector3(d.x * 0.09, y, d.z * 0.07);
    }
    if (this.fpv) return new Vector3((k - (n - 1) / 2) * 0.0062, y, -0.0275);
    return new Vector3((k - (n - 1) / 2) * 0.026 + 0.004, y, -0.055);
  }

  /** 조립 작업대의 손작업: 든 플러그는 손끝(화면 좌표)을 따라오고, 놓으면 소켓으로 밀려 들어간다 */
  setHands(
    live: HandsLive | null,
    done: Set<string>,
    current: string | null,
    view: { w: number; h: number; viewProj: Matrix; eye: Vector3 },
    dt: number,
  ) {
    let at: Vector3 | null = null;
    if (live?.held && this.hands) {
      // 손은 자리들보다 조금 앞(눈 쪽)에서 움직인다
      const c = this.stepFocus(live.step, null)?.pos ?? this.root.getAbsolutePosition();
      const p = c.add(
        view.eye
          .subtract(c)
          .normalize()
          .scale(this.fpv ? 0.006 : 0.014),
      );
      const w = onViewPlane(live.held.x, live.held.y, view.w, view.h, view.viewProj, p);
      at = Vector3.TransformCoordinates(w, this.root.computeWorldMatrix(true).clone().invert());
    }
    // 배터리를 떼어 놓은 동안은 그 커넥터도 없다
    const noBatt = this.battAway(current);
    this.hands?.update(live, done, current, at, dt, (s, e) => noBatt && s !== current && e.shape === "main");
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
      // 가까운 쪽으로 돈다(350° → 10°에서 거꾸로 한 바퀴 돌지 않게)
      const d = target - this.fcNode.rotation.y;
      this.fcNode.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * 0.25;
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
    // 멀티미터·탐침
    const shortNow = current === "short";
    const volt = live?.kind === "agri" ? live : null;
    this.meter?.setEnabled(shortNow || !!volt);
    if (volt) {
      this.drawMeter(volt.volt ?? "- - -", false, "V ⎓");
      // 새 배터리: 위에서 내려앉는다
      volt.swaps.forEach((c, i) => {
        if (c > (this.swapped[i] ?? 0) && this.batts[i]) this.appearAt.set(this.batts[i], t);
        this.swapped[i] = c;
      });
    }
    // 펌프·유량계를 단 방향(몸체의 흐름 화살표)
    if (live?.kind === "plumb" && this.spray) {
      this.spray.arrows.pump.rotation.y = live.pump ? Math.PI : 0;
      this.spray.arrows.flow.rotation.y = live.flow ? Math.PI : 0;
    }
    const probing = live?.kind === "short" && live.probing;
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
      r.nut.position.y = r.nutY + drop;
      // 너트 조이기(내려앉은 뒤 1초)
      if (at !== undefined && t - at < 1.6 && t - at > 0.5 && this.propWrench) {
        wrenchOn = true;
        this.propWrench.parent = r.spin;
        this.propWrench.position.set(0, r.hubH, 0);
        this.propWrench.rotation.y = (t - at) * 9;
        r.nut.rotation.y = (t - at) * 9;
      }
    });
    this.propWrench?.setEnabled(wrenchOn);
  }

  /** 나사·납땜이 아닌 단계에서 볼 자리(세계 좌표)·내려다보는 각·거리 배율 */
  stepFocus(
    current: string,
    live: StepLive | null,
  ): { pos: Vector3; beta: number; scale: number; alpha?: number; radius?: number } | null {
    const w = (p: Vector3) => Vector3.TransformCoordinates(p, this.root.computeWorldMatrix(true));
    // 방제기 살포 계통·접이식 암: 그 자리를 비스듬히 위에서
    if ((current === "tank" || current === "nozzles") && this.tankPos)
      return {
        pos: w(this.tankPos),
        beta: current === "nozzles" ? 1.1 : 1.25,
        scale: current === "nozzles" ? 0.75 : 0.5,
      };
    if (current === "pump" && this.pumpPos) return { pos: w(this.pumpPos), beta: 1.2, scale: 0.35 };
    // 호스 잇기: 옆에서 본다(왼쪽 펌프 → 오른쪽 유량계, 그 위 노즐 분배관)
    if (current === "plumb" && this.pumpPos)
      return { pos: w(this.pumpPos.add(new Vector3(0.03, 0.025, 0.115))), beta: 1.3, scale: 1, alpha: 0, radius: 0.64 };
    // 방제기 전원 판: 뒤에서
    if (this.panelAt && /^(fcpower|short|battlead)$/.test(current)) {
      const near = current === "battlead";
      return {
        pos: w(near ? this.xtPos! : this.panelPoint(0.035, current === "short" ? 0.01 : 0.035, 0)),
        beta: near ? 1.0 : 1.32,
        scale: 1,
        alpha: -Math.PI / 2,
        radius: near ? 0.24 : 0.5,
      };
    }
    const lock = /^armlock(\d+)$/.exec(current);
    if (lock && this.sleeves[Number(lock[1])])
      return { pos: w(this.sleeves[Number(lock[1])].pos), beta: 0.9, scale: 0.25 };
    // 비행제어기 일: 뒤쪽 위에서 내려다본다(화면 위 = 기체 앞, 글자가 바로 읽힌다)
    if (/^(orient|fcpower|escsig|rx|gps)$/.test(current) && this.fcNode) {
      const behind = { scale: 1, alpha: -Math.PI / 2 };
      if (this.fpv) return { ...behind, pos: w(new Vector3(0, this.fcY, -0.005)), beta: 0.22, radius: 0.078 };
      const wide = current === "escsig" || current === "orient";
      return {
        ...behind,
        pos: w(new Vector3(0, this.fcY, wide ? 0 : -0.021)),
        beta: 0.14,
        radius: wide ? 0.19 : 0.13,
      };
    }
    if (current === "battlead" && this.battPads.length)
      return { pos: w(Vector3.Lerp(this.battPads[0], this.battPads[1], 0.5)), beta: 0.6, scale: 0.18 };
    const plug = /^plug(\d+)$/.exec(current);
    if (plug && this.bullets[Number(plug[1])])
      // 변속기는 관 암 아래에 있으니 옆·아래에서 본다
      return { pos: w(this.bullets[Number(plug[1])][1]), beta: 1.75, scale: 0.22, radius: 0.12 };
    if (current === "short" && this.meter && this.xtPos)
      return {
        pos: w(this.xtPos.add(new Vector3(0, 0, -0.02))),
        beta: 0.85,
        scale: 1,
        alpha: -Math.PI / 2,
        radius: 0.16,
      };
    if (current === "props") {
      const i = live?.kind === "props" && live.last !== null ? live.last : 0;
      const r = this.rotors[i];
      if (r) return { pos: r.spin.getAbsolutePosition().clone(), beta: 0.8, scale: 0.45 };
    }
    return null;
  }

  /** 소켓·패드 네 모서리(세계 좌표): 화면에서 누를 넓이 */
  socketBox(id: string): Vector3[] | null {
    const k = this.boards.sockets.get(id);
    if (!k) return null;
    const m = k.node.computeWorldMatrix(true);
    return [-1, 1].flatMap((x) =>
      [-1, 1].map((z) => Vector3.TransformCoordinates(new Vector3((x * k.w) / 2, 0, (z * k.d) / 2), m)),
    );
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
    if (id === "fcout") return this.slotWorld("sock:esc") ?? this.slotWorld("out:main:0");
    const sock = this.boards.sockets.get(id);
    if (sock) {
      sock.node.computeWorldMatrix(true);
      return sock.node.getAbsolutePosition().clone();
    }
    // 손에 들 선 끝·지금 조일 나사·지금 납땜할 이음·프롭 너트
    if ((m = /^end:([^/]+)\/(.+)$/.exec(id))) return this.hands?.endWorld(m[1], m[2]) ?? null;
    if ((m = /^clamp:([^/]+)\/(.+)$/.exec(id))) return this.hands?.clampWorld(m[1], m[2]) ?? null;
    if ((m = /^battbox(\d)$/.exec(id)) && this.battFace[Number(m[1])])
      return w(this.battFace[Number(m[1])].add(new Vector3(0, 0.1, 0)));
    if ((m = /^screw:(\w+):(\d+)$/.exec(id))) return this.boltFocus(m[1], Number(m[2]))?.pos ?? null;
    if ((m = /^joint:(\w+):(\d+)$/.exec(id)))
      return this.solderFocus(m[1], Number(m[2])) ?? this.slotWorld(m[2] === "0" ? "batt+" : "batt-");
    if ((m = /^plug(\d+)$/.exec(id)) && this.bulletFrom[Number(m[1])]) return w(this.bulletFrom[Number(m[1])]);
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
              sp.blobMat.diffuseColor = rgb("#85898e");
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
      m.diffuseColor = rgb("#85898e");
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
      m.diffuseColor = rgb("#85898e");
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
    const threadMat = mat("builtThreadMat", rgb("#63676c"), 0.9);
    const socketMat = mat("builtSocketMat", rgb("#040404"), 0);
    const holeMat = mat("builtHoleMat", rgb("#050505"), 0);
    const nutMat = mat("builtNutMat", rgb("#7d8287"), 0.6);
    const nylonMat = mat("builtNylonMat", rgb("#8d8e89"), 0.1);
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
      if (this.bells[i]) this.bells[i].rotation.y = r.angle;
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
    this.hands?.dispose();
    this.root.dispose(false, true);
    void this.scene;
  }

  /** 조립 작업대: 부품 묶음을 보이거나 숨기고(조립한 만큼만), 지금 작업하는 묶음을 깜빡이게 */
  /** 이 부품을 다는 조립 단계(단계마다 하나씩 보이게) */
  private static ownerStep(name: string): string | null {
    let m: RegExpExecArray | null;
    if ((m = /^motor(?:Base|Bell|Shaft|Nut)(\d+)$/.exec(name))) return `motor${m[1]}`;
    if ((m = /^builtLed(?:Mat)?(\d+)$/.exec(name))) return `motor${m[1]}`;
    if ((m = /^builtEsc(?:Arm|Tie)(\d+)$/.exec(name))) return `solder${m[1]}`;
    if ((m = /^motorWire(\d+)$/.exec(name))) return `solder${m[1]}`;
    if ((m = /^motorWire-(\w+?)-\d+$/.exec(name))) return m[1];
    // 변속기·분배 보드(스택 아래 판): 비행제어기보다 먼저 올린다
    if (/^(builtEsc$|builtEscPad|builtPdb|builtCap|builtBattPad)/.test(name)) return "board";
    if (/^builtDamper/.test(name)) return "damper";
    if (/^builtPlateTop/.test(name)) return "top";
    if (/^builtStandoff/.test(name)) return "standoff";
    if (/^builtXtTray/.test(name)) return "top";
    if (/^builtXt/.test(name)) return "battlead";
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
    // 배선만 연습(FPV): 다 조립한 기체에서 배선하는 동안 윗판·배터리를 떼어 둔다
    const boardWork = !!current && /^(orient|fcpower|escsig|rx|gps|battlead)$/.test(current);
    const noBatt = this.battAway(current ?? null);
    for (const m of this.meshes) {
      const g = partGroupOf(m.name);
      if (!g) continue;
      let on = visible.has(g) || g === highlight;
      // 부품은 그것을 다는 단계부터 보인다(모터는 하나씩, 전선은 그 납땜 단계부터, 수신기·GPS·영상 송신기는 그 단계부터)
      const owner = BuiltDroneModel.ownerStep(m.name);
      if (owner && done && (!steps || steps.has(owner))) on = done.has(owner) || current === owner;
      // 방제기 배터리는 전원 배선 때 싣는다
      if (this.panelAt && /^(builtBattery|builtStrap|builtLead)/.test(m.name) && done && steps?.has("fcpower"))
        on = done.has("fcpower") || current === "fcpower";
      // 손으로 꽂은 선·호스가 있으면 완성 모습 대신 그것을 보인다
      if (this.panelAt && /^builtLead/.test(m.name) && (current === "fcpower" || this.hands?.has("fcpower")))
        on = false;
      if (/^builtHose(\d|End|Clip)/.test(m.name) && (current === "plumb" || this.hands?.has("plumb"))) on = false;
      // FPV 4-in-1 납땜 중에는 비행제어기를 들어 둔다(아래 패드가 보이게)
      if (this.fcLifted && /^builtFc/.test(m.name)) on = false;
      if (boardWork && this.fpv && /^(builtPlateTop|builtVtx|builtGpsMast)/.test(m.name)) on = false;
      // 단락 검사·배선은 배터리를 꽂기 전에(배선만 연습도 배터리를 떼어 놓고 한다)
      if (noBatt && /^(builtBattery|builtStrap|builtLead)/.test(m.name)) on = false;
      // 꽂기 전의 바나나 커넥터는 손에 든 선 끝이 대신한다
      if (/^motorWire-plug\d+-11$/.test(m.name) && (current === owner || this.hands?.has(owner!))) on = false;
      // 프롭을 달면 너트는 프롭 위로 옮겨 간다
      if (m.name.startsWith("motorNut") && this.rotors[Number(m.name.slice(8))]?.hub.isEnabled()) on = false;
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
      if (
        g === highlight &&
        !(
          current === "plumb" ||
          (current === "short" && this.panelAt) ||
          ((g === "motors" || g === "wiring" || boardWork) && done)
        )
      ) {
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
