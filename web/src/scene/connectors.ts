// 조립 작업대의 비행제어기·커넥터(실물 치수)와 손에 드는 플러그·선 끝.
// 픽스호크: Holybro Pixhawk 6C(84.8 × 44 × 12.4mm) 윗면의 JST-GH 소켓 배치 — PX4 문서의 장착 방향 도면에서 잰 자리.
//   변속기 신호선은 비행제어기에 바로 꽂지 않고, I/O·FMU PWM OUT(10핀 GH)에서 나온 분배판의 3핀 헤더에 꽂는다.
// FPV: 36×36mm(구멍 간격 30.5mm) 보드 — 특정 제품이 아닌 흔한 배치(가운데 MCU, 옆면 USB-C, 뒤 8핀 SH, 양옆 납땜 패드).
// 농업용 상자는 키트 전용 커넥터라 배치를 단순하게 그렸다(실물 도면으로 확인하지 못함).
import type { Scene } from "@babylonjs/core/scene";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateTube } from "@babylonjs/core/Meshes/Builders/tubeBuilder";
import { hoseClamp, hoseEnd, linkBar, roundRect, xt60, type Parts } from "./parts";
import { PX6C, type Shape } from "../build/sockets";

/** 손에 들 수 있는 선 끝 하나 */
export interface HandEnd {
  id: string;
  shape: Shape;
  pins: number;
  /** 선 색(핀마다). 없으면 1번 빨강·나머지 검정(GH 케이블) */
  colors?: string[];
  /** 선이 나오는 곳(장치) */
  from: string;
  /** 꽂힌 소켓·패드 id */
  seat: string | null;
  /** 3핀 서보: 뒤집어 꽂음(신호선이 − 줄) */
  flip?: boolean;
  /** 꽂힌 모습은 다른 그림이 맡는다(배터리 선) */
  ghost?: boolean;
  /** 호스: 클램프를 조였나 */
  tight?: boolean;
}

/** 손에 드는 끝들이 놓일 자리(기체 기준): 기체 모델이 알려 준다 */
export interface HandSpots {
  /** 선이 나오는 곳 */
  origin(from: string): Vector3 | null;
  /** 선이 나오는 방향(없으면 위로) */
  dir(from: string): Vector3 | null;
  /** 내려놓은 자리 */
  rest(step: string, k: number, n: number, end: HandEnd): Vector3;
  /** 내려놓거나 손에 든 동안의 기울기(rad, x축) */
  tilt(step: string, end: HandEnd, held: boolean): number;
  /** 선이 돌아갈 자리(비행제어기 소켓을 덮지 않게 가장자리로) */
  via(plug: Vector3, from: Vector3, end: HandEnd): Vector3 | null;
}

/** 작업대가 3D에 알리는 손작업: 선 끝들과 지금 든 것(화면 좌표, 캔버스 왼쪽 위 기준 px) */
export interface HandsLive {
  step: string;
  ends: HandEnd[];
  held: { id: string; x: number; y: number; over: string | null } | null;
}

/** 소켓·패드: 노드의 −y 가 꽂는 방향, x 가 핀이 늘어선 방향 */
export interface Socket {
  node: TransformNode;
  /** 화면에서 누를 자리의 크기(m) */
  w: number;
  d: number;
}

type Mat = (name: string, c: Color3, spec?: number, emissive?: boolean) => StandardMaterial;
type Add = (mesh: Mesh, m: StandardMaterial, parent?: TransformNode) => void;
const rgb = (hex: string) => Color3.FromHexString(hex);
const mm = (x: number) => x / 1000;

/** GH 소켓 바깥 폭(mm): 도면에서 잰 값과 맞음(4핀 8.8 · 6핀 11.4 · 10핀 16.4) */
const ghW = (pins: number) => 1.25 * (pins - 1) + 5.1;
const shW = (pins: number) => pins - 1 + 3.4;

/** 윗면에 까는 글자·무늬 판(캔버스 위쪽 = 앞) */
function face(
  scene: Scene,
  name: string,
  w: number,
  l: number,
  px: number,
  draw: (g: CanvasRenderingContext2D, s: number) => void,
) {
  const s = px / w; // 1mm 당 픽셀
  const H = Math.round(l * s);
  const t = new DynamicTexture(`${name}Tex`, { width: px, height: H }, scene, true);
  t.anisotropicFilteringLevel = 8;
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  g.save();
  // 가운데가 (0,0), 오른쪽 +x, 앞(위) +z 인 mm 좌표로 그리게
  g.translate(px / 2, H / 2);
  draw(g, s);
  g.restore();
  t.update();
  const m = new StandardMaterial(`${name}Mat`, scene);
  m.diffuseTexture = t;
  m.specularColor = new Color3(0.12, 0.12, 0.12);
  const mesh = CreateGround(name, { width: mm(w), height: mm(l) }, scene);
  return { mesh, m };
}
const text = (
  g: CanvasRenderingContext2D,
  s: number,
  str: string,
  x: number,
  z: number,
  size: number,
  color = "#eceff1",
  align: CanvasTextAlign = "center",
  weight = "600",
) => {
  g.fillStyle = color;
  g.font = `${weight} ${size * s}px sans-serif`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillText(str, x * s, -z * s);
};

/** 소켓·패드 자리를 모으고 3D로 그리는 판 만들기 */
export class Boards {
  readonly sockets = new Map<string, Socket>();
  private scene: Scene;
  private mat: Mat;
  private add: Add;
  private cream: StandardMaterial | null = null;
  private gold: StandardMaterial | null = null;
  private black: StandardMaterial | null = null;

  private parts: Parts;

  constructor(scene: Scene, mat: Mat, add: Add, parts: Parts) {
    this.parts = parts;
    this.scene = scene;
    this.mat = mat;
    this.add = add;
  }

  /** 모서리를 다듬은 케이스(사출·절삭 부품) */
  private shell(name: string, w: number, h: number, d: number, r = 0.0015, c = 0.0005) {
    return this.parts.make(name, "stack", (k) => k.slab("plastic", w, h, d, {}, r, c));
  }

  private mats() {
    this.cream ??= this.mat("builtFcCream", rgb("#a39a7c"), 0.12);
    this.gold ??= this.mat("builtFcGold", rgb("#e0b64a"), 0.9);
    this.black ??= this.mat("builtFcBlack", rgb("#17181a"), 0.25);
    return { cream: this.cream, gold: this.gold, black: this.black };
  }

  /** 자리 등록. pitch: 0 = 위에서 아래로 꽂음, ±90 = 옆으로 꽂음(뒤쪽 소켓은 앞으로 밀어 넣음) */
  site(id: string, parent: TransformNode, p: Vector3, w: number, d: number, side: "top" | "back" | "front" = "top") {
    const node = new TransformNode(`sock-${id}`, this.scene);
    node.parent = parent;
    node.position.copyFrom(p);
    // −y(꽂는 방향)가 뒤쪽 소켓이면 +z(앞으로), 앞쪽 소켓이면 −z(뒤로)를 향하게
    node.rotation.x = side === "back" ? -Math.PI / 2 : side === "front" ? Math.PI / 2 : 0;
    this.sockets.set(id, { node, w, d });
    return node;
  }

  /** 위로 열린 커넥터 소켓 여럿을 한 번에(벽은 크림색, 핀은 금색): 노드 기준 */
  private shells(
    name: string,
    parent: TransformNode,
    list: { node: TransformNode; w: number; d: number; h: number; pins: number; pitch: number }[],
  ) {
    const walls: Mesh[] = [];
    const pins: Mesh[] = [];
    const t = 0.0007;
    for (const { node, w, d, h, pins: n, pitch } of list) {
      node.computeWorldMatrix(true);
      const inv = parent.computeWorldMatrix(true).clone().invert();
      const toParent = node.getWorldMatrix().multiply(inv);
      const put = (b: Mesh, x: number, y: number, z: number, to: Mesh[]) => {
        b.position.set(x, y, z);
        b.bakeCurrentTransformIntoVertices();
        b.bakeTransformIntoVertices(toParent);
        to.push(b);
      };
      const box = (bw: number, bh: number, bd: number) =>
        CreateBox("builtFcShell", { width: bw, height: bh, depth: bd }, this.scene);
      put(box(w, 0.0006, d), 0, 0.0003, 0, walls);
      put(box(t, h, d), -w / 2 + t / 2, h / 2, 0, walls);
      put(box(t, h, d), w / 2 - t / 2, h / 2, 0, walls);
      put(box(w, h, t), 0, h / 2, d / 2 - t / 2, walls);
      // 뒤쪽 벽은 가운데가 트여 있다(플러그의 걸쇠 자리 — 거꾸로는 들어가지 않는다)
      const seg = w * 0.24;
      put(box(seg, h, t), -w / 2 + seg / 2, h / 2, -d / 2 + t / 2, walls);
      put(box(seg, h, t), w / 2 - seg / 2, h / 2, -d / 2 + t / 2, walls);
      for (let k = 0; k < n; k++)
        put(box(0.00035, h * 0.75, 0.00035), (k - (n - 1) / 2) * pitch, h * 0.4, d * 0.1, pins);
    }
    const { cream, gold } = this.mats();
    const a = Mesh.MergeMeshes(walls, true, true);
    const b = Mesh.MergeMeshes(pins, true, true);
    if (a) {
      a.name = `${name}Shells`;
      this.add(a, cream, parent);
    }
    if (b) {
      b.name = `${name}Pins`;
      this.add(b, gold, parent);
    }
  }

  /** 3핀 서보 헤더 cols 칸(칸마다 S·+·−): 노드 자리 id(k) */
  private header(
    name: string,
    parent: TransformNode,
    c: Vector3,
    cols: number,
    id: (k: number) => string,
    pitch = 0.00254,
  ) {
    const { black, gold } = this.mats();
    const base = CreateBox(`${name}Base`, { width: cols * pitch + 0.0004, height: 0.0025, depth: 0.0078 }, this.scene);
    base.position.copyFrom(c).addInPlace(new Vector3(0, 0.00125, 0));
    this.add(base, black, parent);
    const pins: Mesh[] = [];
    for (let k = 0; k < cols; k++) {
      const x = c.x + (k - (cols - 1) / 2) * pitch;
      this.site(id(k), parent, new Vector3(x, c.y + 0.0025, c.z), pitch, 0.0095);
      for (let r = -1; r <= 1; r++) {
        const p = CreateBox("builtFcPin", { width: 0.00064, height: 0.0065, depth: 0.00064 }, this.scene);
        p.position.set(x, c.y + 0.0055, c.z + r * 0.00254);
        p.bakeCurrentTransformIntoVertices();
        pins.push(p);
      }
    }
    const m = Mesh.MergeMeshes(pins, true, true);
    if (m) {
      m.name = `${name}HeaderPins`;
      this.add(m, gold, parent);
    }
  }

  /** Pixhawk 6C 본체 + PWM 분배판 두 개(오른쪽 I/O = MAIN, 왼쪽 FMU = AUX). y0: 올려놓는 면. 윗면 높이를 돌려준다 */
  pixhawk6c(fc: TransformNode, root: TransformNode, y0: number, boardY: number): number {
    const scene = this.scene;
    const shell = this.mat("builtFcCase", rgb("#202124"), 0.35);
    const H = 0.0098;
    const body = this.shell("builtFc", 0.044, H, 0.0848, 0.0022, 0.0008);
    body.position.set(0, y0 + H / 2, 0);
    this.add(body, shell, fc);
    // 위아래 케이스가 만나는 접합선, 고정 귀
    const seam = this.shell("builtFcSeam", 0.0444, 0.0005, 0.0852, 0.0022, 0);
    seam.position.set(0, y0 + H * 0.42, 0);
    this.add(seam, this.mats().black, fc);
    // 앞쪽(로고·표시등)은 한 단 높다
    const nose = this.shell("builtFcNose", 0.044, 0.0026, 0.0305, 0.0022, 0.0004);
    nose.position.set(0, y0 + H + 0.0013, 0.0848 / 2 - 0.0305 / 2);
    this.add(nose, shell, fc);
    const slope = CreateBox("builtFcSlope", { width: 0.0438, height: 0.0026, depth: 0.006 }, scene);
    slope.position.set(0, y0 + H, 0.0116);
    slope.rotation.x = 0.42;
    this.add(slope, shell, fc);
    const torx = (g: CanvasRenderingContext2D, s: number, x: number, z: number) => {
      g.fillStyle = "#b9bdc2";
      g.beginPath();
      g.arc(x * s, -z * s, 1.9 * s, 0, 7);
      g.fill();
      g.fillStyle = "#26282b";
      g.beginPath();
      g.arc(x * s, -z * s, 0.8 * s, 0, 7);
      g.fill();
    };
    // 앞면: 화살표·표시등·이름
    const top = face(scene, "builtFcNoseFace", 43.4, 30, 1024, (g, s) => {
      g.fillStyle = "#202124";
      g.fillRect(-30 * s, -20 * s, 60 * s, 40 * s);
      g.fillStyle = "#f4f6f7";
      g.beginPath();
      g.moveTo(0, -11.5 * s);
      g.lineTo(2.3 * s, -2 * s);
      g.lineTo(0, -3.6 * s);
      g.lineTo(-2.3 * s, -2 * s);
      g.fill();
      torx(g, s, -16, 5.5);
      torx(g, s, 16, 5.5);
      for (const [side, name] of [
        [-1, "I/O"],
        [1, "FMU"],
      ] as const) {
        ["PWR", "B/E", "ACT"].forEach((n, k) => {
          const z = 1.2 - k * 4.1;
          text(g, s, n, side * 16, z, 1.5);
          g.fillStyle = k === 0 ? "#51d07a" : "#55585d";
          g.beginPath();
          g.arc(side * 16 * s, -(z - 1.8) * s, 0.6 * s, 0, 7);
          g.fill();
        });
        text(g, s, name, side * 20, -3.2, 1.5);
      }
      text(g, s, "Pixhawk 6C", 0, -9.5, 3.4, "#f4f6f7", "center", "italic 700");
    });
    top.mesh.position.set(0, y0 + H + 0.0027, 0.0848 / 2 - 0.0305 / 2);
    this.add(top.mesh, top.m, fc);
    // 소켓 면: 이름 글자
    const ports = face(scene, "builtFcPortFace", 43.6, 51, 1024, (g, s) => {
      g.fillStyle = "#1c1d20";
      g.fillRect(-30 * s, -30 * s, 60 * s, 60 * s);
      const cz = -16.8; // 판 가운데(본체 기준 mm)
      for (const [, name, pins, x, z] of PX6C) {
        text(g, s, name, x, z - cz + 3.55, 1.6);
        const w = ghW(pins) + 0.8;
        g.fillStyle = "#0c0d0e";
        g.fillRect((x - w / 2) * s, -(z - cz + 2.6) * s, w * s, 5.2 * s);
      }
      torx(g, s, -16.2, -29 - cz);
      torx(g, s, 16.2, -29 - cz);
    });
    ports.mesh.position.set(0, y0 + H + 0.0001, mm(-16.8));
    this.add(ports.mesh, ports.m, fc);
    const y = y0 + H;
    this.shells(
      "builtFcPort",
      fc,
      PX6C.map(([id, , pins, x, z]) => ({
        node: this.site(id, fc, new Vector3(mm(x), y, mm(z)), mm(ghW(pins)), 0.0058),
        w: mm(ghW(pins)),
        d: 0.0047,
        h: 0.0032,
        pins,
        pitch: 0.00125,
      })),
    );
    // microSD 자리(뒷면)
    const sd = CreateBox("builtFcSd", { width: 0.013, height: 0.0014, depth: 0.0006 }, scene);
    sd.position.set(0, y0 + 0.004, -0.0425);
    this.add(sd, this.mats().black, fc);
    // PWM 분배판: 비행제어기 양옆(케이블로 이어짐, 비행제어기를 돌려 달아도 판은 그대로)
    for (const [side, rail, name, port] of [
      [1, "main", "I/O PWM OUT", "port:IOPWM"],
      [-1, "aux", "FMU PWM OUT", "port:FMUPWM"],
    ] as const) {
      const c = new Vector3(side * 0.048, boardY, -0.012);
      const b = this.shell(`builtFcPwm${rail}`, 0.0285, 0.006, 0.027);
      b.position.copyFrom(c).addInPlace(new Vector3(0, 0.003, 0));
      this.add(b, shell, root);
      const f = face(scene, `builtFcPwmFace${rail}`, 27, 25.5, 512, (g, s) => {
        g.fillStyle = "#1c1d20";
        g.fillRect(-20 * s, -20 * s, 40 * s, 40 * s);
        text(g, s, name, 0, 10.6, 2.5);
        text(g, s, rail === "main" ? "(MAIN)" : "(AUX)", 0, 7.8, 1.9, "#ffd36b");
        for (let k = 0; k < 8; k++) text(g, s, String(k + 1), (k - 3.5) * 2.54 + 0.8, -5.2, 2.1);
        ["S", "+", "−"].forEach((r, k) => text(g, s, r, -11.4, 3.2 - k * 2.54, 2, "#ffd36b"));
      });
      f.mesh.position.copyFrom(c).addInPlace(new Vector3(0, 0.0061, 0));
      this.add(f.mesh, f.m, root);
      this.header(`builtFcPwm${rail}`, root, c.add(new Vector3(0.0008, 0.0061, 0.0007)), 8, (k) => `out:${rail}:${k}`);
      // 분배판 케이블(10핀 GH): 비행제어기 소켓에 꽂혀 있다
      const s = this.sockets.get(port)!.node.position;
      const plug = this.shell(`builtFcPwmPlug${rail}`, 0.0148, 0.005, 0.0034, 0.0005, 0.0003);
      plug.position.copyFrom(s).addInPlace(new Vector3(0, 0.0032, 0));
      this.add(plug, this.mats().cream, fc);
      const end = new Vector3(c.x, boardY + 0.003, c.z - 0.013);
      for (let k = 0; k < 5; k++) {
        const dx = (k - 2) * 0.0022;
        const a = s.add(new Vector3(dx, 0.0055, 0));
        const e = end.add(new Vector3(dx, 0, 0));
        const cab = CreateTube(
          `builtFcPwmCable${rail}${k}`,
          {
            path: curve(a, new Vector3(0, 1, -0.4), e, new Vector3(0, 0.2, -1), 0.016),
            radius: 0.0005,
            tessellation: 5,
          },
          scene,
        );
        this.add(cab, k === 0 ? this.mat(`builtFcCabR${rail}`, rgb("#c8201e")) : this.mats().black, root);
      }
    }
    // 수신기 변환 케이블: PPM/SBUS RC(5핀 GH) → 3핀 헤더(RC IN)
    {
      const c = new Vector3(-0.034, boardY, -0.054);
      const b = this.shell("builtFcRcBlock", 0.012, 0.005, 0.018);
      b.position.copyFrom(c).addInPlace(new Vector3(0, 0.0025, 0));
      this.add(b, shell, root);
      const f = face(scene, "builtFcRcFace", 11, 17, 256, (g, s) => {
        g.fillStyle = "#1c1d20";
        g.fillRect(-10 * s, -10 * s, 20 * s, 20 * s);
        text(g, s, "RC IN", 0, 6.2, 2.9);
        ["S", "+", "−"].forEach((r, k) => text(g, s, r, -3.6, 0.6 - k * 2.54, 2, "#ffd36b"));
      });
      f.mesh.position.copyFrom(c).addInPlace(new Vector3(0, 0.0051, 0));
      this.add(f.mesh, f.m, root);
      this.header("builtFcRc", root, c.add(new Vector3(0, 0.0051, -0.0019)), 1, () => "port:RCIN");
      const s = this.sockets.get("port:RCGH")!.node.position;
      const plug = this.shell("builtFcRcPlug", 0.0085, 0.005, 0.0034, 0.0005, 0.0003);
      plug.position.copyFrom(s).addInPlace(new Vector3(0, 0.0032, 0));
      this.add(plug, this.mats().cream, fc);
      const cols = ["#f2f2f2", "#c8201e", "#26282b"];
      cols.forEach((col, k) => {
        const a = s.add(new Vector3((k - 1) * 0.0022, 0.0055, 0));
        const e = new Vector3(c.x + 0.0055, boardY + 0.0025, c.z + 0.003 - k * 0.0022);
        const cab = CreateTube(
          `builtFcRcCable${k}`,
          {
            path: curve(a, new Vector3(-0.2, 1, -0.3), e, new Vector3(1, 0.15, 0), 0.012),
            radius: 0.0005,
            tessellation: 5,
          },
          scene,
        );
        this.add(cab, this.mat(`builtFcRcCab${k}`, rgb(col)), root);
      });
    }
    return y0 + H + 0.0027;
  }

  /** FPV 비행제어기(36×36mm). y: 보드 가운데 높이. 윗면 높이를 돌려준다 */
  fpvBoard(fc: TransformNode, y: number, motorPads: number): number {
    const scene = this.scene;
    const T = 0.0016;
    const top = y + T / 2;
    const pcb = CreateBox("builtFc", { width: 0.036, height: T, depth: 0.036 }, scene);
    pcb.position.y = y;
    this.add(pcb, this.mat("builtFcPcb", rgb("#15171a"), 0.3), fc);
    // 양옆 납땜 패드: 이름 = 배선 판정의 패드 이름
    const pads: [string, number, number, string?][] = [
      ...(["T1", "R1", "T2", "R2", "SDA", "SCL"] as const).map(
        (n, k) => [n, -16.2, 8 - k * 3.1] as [string, number, number],
      ),
      ["5V", 16.2, 9.4, "#ff8f7a"],
      ["9V", 16.2, 6.5, "#ff8f7a"],
      ["VBAT", 16.2, 3.6, "#ff8f7a"],
      ["G", 16.2, 0.7, "#b9c0c8"],
    ];
    const mPads = Array.from({ length: motorPads }, (_, k) => (k - (motorPads - 1) / 2) * 3.4);
    const f = face(scene, "builtFcFace", 36, 36, 1024, (g, s) => {
      g.fillStyle = "#15171a";
      g.fillRect(-18 * s, -18 * s, 36 * s, 36 * s);
      // 구리 배선(고정된 무늬)
      g.strokeStyle = "#23282d";
      g.lineWidth = 0.35 * s;
      for (let k = 0; k < 14; k++) {
        const z = -8 + k * 1.25;
        g.beginPath();
        g.moveTo(-15 * s, -z * s);
        g.lineTo((-9 + (k % 3)) * s, -z * s);
        g.lineTo(-5 * s, -(z * 0.4) * s);
        g.moveTo(15 * s, -z * s);
        g.lineTo((9 - (k % 4)) * s, -z * s);
        g.lineTo(5 * s, -(z * 0.4) * s);
        g.stroke();
      }
      // 고정 구멍(30.5mm 간격, 금도금 테)
      for (const x of [-15.25, 15.25])
        for (const z of [-15.25, 15.25]) {
          g.fillStyle = "#c9a13b";
          g.beginPath();
          g.arc(x * s, -z * s, 2.6 * s, 0, 7);
          g.fill();
          g.fillStyle = "#050505";
          g.beginPath();
          g.arc(x * s, -z * s, 2 * s, 0, 7);
          g.fill();
        }
      // 납땜 패드: 녹색 도막이 벗겨진 테 → 금도금 → 선을 꿰는 구멍
      const gold = (x: number, z: number, w: number, d: number, hole: number) => {
        g.fillStyle = "#050607";
        g.beginPath();
        g.roundRect((x - w / 2 - 0.18) * s, -(z + d / 2 + 0.18) * s, (w + 0.36) * s, (d + 0.36) * s, 0.7 * s);
        g.fill();
        const shade = g.createLinearGradient(0, -(z + d / 2) * s, 0, -(z - d / 2) * s);
        shade.addColorStop(0, "#e3bd5b");
        shade.addColorStop(1, "#b98c2f");
        g.fillStyle = shade;
        g.beginPath();
        g.roundRect((x - w / 2) * s, -(z + d / 2) * s, w * s, d * s, 0.6 * s);
        g.fill();
        g.fillStyle = "#1a1408";
        g.beginPath();
        g.arc((x + hole) * s, -z * s, 0.42 * s, 0, 7);
        g.fill();
      };
      // 비아
      for (let k = 0; k < 46; k++) {
        const [x, z] = [((k * 7.3) % 25) - 12.5, ((k * 11.9) % 25) - 12.5];
        if (Math.abs(x) < 6 && Math.abs(z + 1.6) < 6.4) continue;
        g.fillStyle = "#6f5a2a";
        g.beginPath();
        g.arc(x * s, -z * s, 0.17 * s, 0, 7);
        g.fill();
      }
      for (const [n, x, z, col] of pads) {
        gold(x, z, 2.5, 2.1, x < 0 ? -0.55 : 0.55);
        text(g, s, n, x < 0 ? x + 1.7 : x - 1.7, z, 1.75, col ?? "#f4f6f7", x < 0 ? "left" : "right", "700");
      }
      mPads.forEach((x, k) => {
        gold(x, 10.4, 2.2, 2.4, 0);
        text(g, s, `M${k + 1}`, x, 7.9, 1.7, "#f4f6f7", "center", "700");
      });
      // 앞 방향 화살표
      g.fillStyle = "#ff8a3c";
      g.beginPath();
      g.moveTo(9.2 * s, -14.8 * s);
      g.lineTo(11 * s, -11 * s);
      g.lineTo(7.4 * s, -11 * s);
      g.fill();
      text(g, s, "FRONT", 9.2, 9.9, 1.3, "#ff8a3c");
      text(g, s, "ESC", -8.5, -14.4, 1.7);
      text(g, s, "HD VTX", -8.2, 14.6, 1.6);
      text(g, s, "BOOT", -8.6, -9.2, 1.3);
      // 저항·콘덴서
      for (let k = 0; k < 16; k++) {
        const x = [-7.6, -6.2, 6.6, 8][k % 4];
        const z = 4.6 - Math.floor(k / 4) * 2.6;
        g.fillStyle = k % 3 ? "#8a6a48" : "#2c2f33";
        g.fillRect((x - 0.5) * s, -(z + 0.3) * s, 1 * s, 0.6 * s);
        g.fillStyle = "#c8ccd0";
        g.fillRect((x - 0.62) * s, -(z + 0.3) * s, 0.22 * s, 0.6 * s);
        g.fillRect((x + 0.4) * s, -(z + 0.3) * s, 0.22 * s, 0.6 * s);
      }
    });
    f.mesh.position.y = top + 0.00005;
    this.add(f.mesh, f.m, fc);
    const { black } = this.mats();
    const chip = (name: string, w: number, d: number, h: number, x: number, z: number, m: StandardMaterial) => {
      const c = this.shell(name, mm(w), mm(h), mm(d), 0.0002, 0.0001);
      c.position.set(mm(x), top + mm(h) / 2, mm(z));
      this.add(c, m, fc);
      return c;
    };
    const steel = this.mat("builtFcSteel", rgb("#7b8086"), 0.15);
    chip("builtFcMcu", 10, 10, 1.1, 0, -1.6, black);
    const legs = this.parts.make("builtFcLegs", "stack", (k) => {
      for (const s of [-1, 1])
        for (let i = 0; i < 16; i++) {
          k.box("tin", 0.00028, 0.0002, 0.0011, { x: (i - 7.5) * 0.00056, z: s * 0.0054 });
          k.box("tin", 0.0011, 0.0002, 0.00028, { z: (i - 7.5) * 0.00056, x: s * 0.0054 });
        }
    });
    legs.position.set(0, top + 0.0002, mm(-1.6));
    this.add(legs, this.parts.mat("tin", "stack"), fc);
    const label = face(scene, "builtFcMcuFace", 9, 9, 256, (g, s) => {
      g.fillStyle = "#1d1f22";
      g.fillRect(-5 * s, -5 * s, 10 * s, 10 * s);
      text(g, s, "STM32", 0, 1.4, 1.7, "#aab0b6");
      text(g, s, "ARM MCU", 0, -0.8, 1.1, "#8c9298");
      g.fillStyle = "#8c9298";
      g.beginPath();
      g.arc(-3.4 * s, 3.4 * s, 0.4 * s, 0, 7);
      g.fill();
    });
    label.mesh.position.set(0, top + mm(1.12), mm(-1.6));
    this.add(label.mesh, label.m, fc);
    chip("builtFcGyro", 3, 3, 0.9, 0, 5.4, black);
    chip("builtFcBaro", 2.4, 2, 0.9, -5.2, 6.4, steel);
    chip("builtFcFlash", 5, 4, 0.9, 4.4, -9.6, black);
    chip("builtFcBoot", 2.8, 2.4, 1.4, -8.6, -11.4, steel);
    // USB-C: 납작한 타원 통 + 가운데 혀
    const usb = this.parts.make("builtFcUsb", "stack", (k) => {
      const rim = roundRect(0.0089, 0.0031, 0.0015, 0, 0, 6);
      k.plate("steel", rim, [roundRect(0.0083, 0.0025, 0.0012, 0, 0, 6)], 0.0072, { rx: Math.PI / 2 });
      k.box("chip", 0.0082, 0.0024, 0.0004, { z: 0.0026 });
      k.slab("chip", 0.0066, 0.0007, 0.0056, { z: -0.0004 }, 0.0003, 0.0001);
      for (let i = 0; i < 12; i++) k.box("gold", 0.0003, 0.00074, 0.003, { x: (i - 5.5) * 0.0005, z: -0.0016 });
    });
    usb.position.set(mm(14.6), top + 0.00155, mm(-6.6));
    // 입구가 보드 오른쪽 바깥을 본다
    usb.rotation.y = -Math.PI / 2;
    this.add(usb, this.parts.mat("steel", "stack"), fc);
    // SH 소켓: 뒤 8핀(ESC)·앞 6핀(HD 영상 송신기) — 옆으로 꽂는다
    const back = this.site("sock:esc", fc, new Vector3(0, top + 0.0016, -0.0135), mm(shW(8)), 0.0048, "back");
    const front = this.site("sock:vtx", fc, new Vector3(0, top + 0.0016, 0.0148), mm(shW(6)), 0.0048, "front");
    this.shells("builtFcSh", fc, [
      { node: back, w: mm(shW(8)), d: 0.003, h: 0.0038, pins: 8, pitch: 0.001 },
      { node: front, w: mm(shW(6)), d: 0.003, h: 0.0032, pins: 6, pitch: 0.001 },
    ]);
    for (const [n, x, z] of pads) this.site(`pad:${n}`, fc, new Vector3(mm(x), top + 0.0002, mm(z)), 0.0032, 0.0028);
    mPads.forEach((x, k) => this.site(`out:main:${k}`, fc, new Vector3(mm(x), top + 0.0002, mm(10.4)), 0.003, 0.003));
    return top;
  }

  /** 농업용 비행제어기 상자: 뒤쪽 전용 커넥터(PMU·GPS·LED)와 3핀 RC, 앞쪽 모터 출력 헤더 */
  agriBox(fc: TransformNode, y0: number, motors: number): number {
    const scene = this.scene;
    const H = 0.018;
    const top = y0 + H;
    const cols = Math.max(8, motors);
    const box = this.shell("builtFc", 0.054, H, 0.082, 0.004, 0.0012);
    box.position.y = y0 + H / 2;
    this.add(box, this.mat("builtFcCase", rgb("#2a2d31"), 0.5), fc);
    const own: [string, string, number][] = [
      ["port:PMU", "PMU", -17],
      ["port:GPS", "GPS", -4.5],
      ["port:LED", "LED", 8],
    ];
    const f = face(scene, "builtFcFace", 51, 79, 1024, (g, s) => {
      g.fillStyle = "#26292d";
      g.fillRect(-30 * s, -45 * s, 60 * s, 90 * s);
      g.fillStyle = "#e8762b";
      g.beginPath();
      g.moveTo(0, -17 * s);
      g.lineTo(5 * s, -6 * s);
      g.lineTo(0, -8.5 * s);
      g.lineTo(-5 * s, -6 * s);
      g.fill();
      text(g, s, "AGRI FC", 0, -1, 5, "#f4f6f7", "center", "700");
      text(g, s, "모터 출력 M1~", 0, 36, 3);
      for (let k = 0; k < cols; k++) text(g, s, String(k + 1), (k - (cols - 1) / 2) * 4, 22.2, 2.6);
      ["S", "+", "−"].forEach((r, k) => text(g, s, r, -(cols / 2) * 4 - 1.8, 31.5 - k * 2.54, 2.2, "#ffd36b"));
      for (const [, n, x] of own) text(g, s, n, x, -22.5, 2.8);
      text(g, s, "RC", 19.5, -22, 2.8);
    });
    f.mesh.position.y = top + 0.0001;
    this.add(f.mesh, f.m, fc);
    this.header("builtFcOut", fc, new Vector3(0, top, mm(29)), cols, (k) => `out:main:${k}`, 0.004);
    this.header("builtFcRc", fc, new Vector3(mm(19.5), top, mm(-29)), 1, () => "port:RCIN");
    this.shells(
      "builtFcOwn",
      fc,
      own.map(([id, , x]) => ({
        node: this.site(id, fc, new Vector3(mm(x), top, mm(-29)), 0.0105, 0.007),
        w: 0.0101,
        d: 0.0055,
        h: 0.004,
        pins: 5,
        pitch: 0.00125,
      })),
    );
    return top;
  }
}

/** a에서 da 방향으로 나와 b에 db 방향에서 들어가는 부드러운 선(3차 베지어) */
export function curve(a: Vector3, da: Vector3, b: Vector3, db: Vector3, pull: number, n = 14): Vector3[] {
  const c1 = a.add(da.normalizeToNew().scale(pull));
  const c2 = b.add(db.normalizeToNew().scale(pull));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return a
      .scale(u * u * u)
      .add(c1.scale(3 * u * u * t))
      .add(c2.scale(3 * u * t * t))
      .add(b.scale(t * t * t));
  });
}

interface Plug {
  key: string;
  node: TransformNode;
  /** 선이 나오는 자리(플러그 기준)·선 */
  tails: Vector3[];
  wires: Mesh[];
  /** 마지막으로 그린 선(움직일 때만 다시 그린다) */
  drawn: string;
  seat: string | null;
  /** 소켓 위에 떠 있는 높이(놓으면 0으로 밀려 들어간다) */
  gap: number;
  /** 화면에서 잡을 높이(플러그 기준) */
  grip: number;
  /** 가닥 사이 간격·휘는 정도(굵은 선은 크게 돈다) */
  spread: number;
  bend: number;
  /** 호스 클램프 */
  clamp: Mesh | null;
}

/** 호스 끝의 클램프 자리(끝에서부터) */
const CLAMP_Y = 0.01;

/** 손에 드는 플러그·선 끝: 끌면 따라오고, 소켓에 놓으면 밀려 들어가며, 끝낸 단계의 것은 꽂힌 채 남는다 */
export class HandsRig {
  private scene: Scene;
  private root: TransformNode;
  private sockets: Map<string, Socket>;
  private parts: Parts;
  private plugs = new Map<string, Plug>();
  private last = new Map<string, HandEnd[]>();
  private mats = new Map<string, StandardMaterial>();
  private at: HandSpots;

  constructor(scene: Scene, parts: Parts, root: TransformNode, sockets: Map<string, Socket>, at: HandSpots) {
    this.parts = parts;
    this.scene = scene;
    this.root = root;
    this.sockets = sockets;
    this.at = at;
  }

  /** 이 단계의 선 끝을 들고 있나(없으면 기체에 그려 둔 완성 모습을 보인다) */
  has(step: string) {
    return this.last.has(step);
  }

  private mat(c: string, spec = 0.25) {
    let m = this.mats.get(c);
    if (!m) {
      m = new StandardMaterial(`handMat${c}`, this.scene);
      // 작업대 조명이 밝아 흰 선·흰 플러그가 하얗게 날아가지 않게 한 단 어둡게
      m.diffuseColor = rgb(c).scale(0.72);
      m.specularColor = new Color3(spec, spec, spec);
      this.mats.set(c, m);
    }
    return m;
  }

  private make(id: string, e: HandEnd): Plug {
    const node = new TransformNode(`hand-${id}`, this.scene);
    node.parent = this.root;
    const part = (m: Mesh, x: number, y: number, z: number, c: string, spec?: number) => {
      m.position.set(x, y, z);
      m.parent = node;
      m.material = this.mat(c, spec);
      m.isPickable = false;
    };
    const box = (w: number, h: number, d: number) =>
      CreateBox(`hand-${id}-b`, { width: w, height: h, depth: d }, this.scene);
    const soft = (w: number, h: number, d: number, r = 0.0004, c = 0.0002) =>
      this.parts.make(`hand-${id}-b`, "hands", (k) => k.slab("cream", w, h, d, {}, r, c));
    const cols = e.colors ?? Array.from({ length: e.pins }, (_, k) => (k === 0 ? "#c8201e" : "#26282b"));
    const tails: Vector3[] = [];
    let r = 0.0005;
    let grip: number | null = null;
    let spread = 0.0011;
    let bend = 0.02;
    let clamp: Mesh | null = null;
    /** 노란 2극 전원 커넥터(XT 모양): 배율 s, 끝이 sink만큼 짝 안으로 들어간다 */
    const xtPlug = (s: number, sink: number) => {
      const m = this.parts.make(`hand-${id}-b`, "hands", xt60);
      const y = 0.0095 * s - sink;
      m.scaling.setAll(s);
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.parent = node;
      m.isPickable = false;
      for (const q of [-1, 1]) tails.push(new Vector3(q * 0.0042 * s, y + 0.0095 * s, 0));
      spread = 0.0084 * s;
    };
    if (e.shape === "gh" || e.shape === "sh") {
      const gh = e.shape === "gh";
      const pitch = gh ? 0.00125 : 0.001;
      const w = mm(gh ? ghW(e.pins) : shW(e.pins)) - 0.0018;
      const h = gh ? 0.0058 : 0.0044;
      const d = gh ? 0.0031 : 0.0019;
      part(soft(w, h, d), 0, h / 2 + 0.0004, 0, "#f1ead6");
      // 양옆 안내 턱, 손톱이 걸리는 위 턱
      for (const q of [-1, 1]) part(soft(0.0007, h * 0.6, d * 0.5), q * (w / 2 + 0.0002), h * 0.34, 0, "#e6dcbc");
      part(soft(w * 0.98, h * 0.16, d * 1.22), 0, h * 0.94, 0, "#f1ead6");
      // 걸쇠(뒤쪽): 소켓의 트인 쪽과 맞아야 들어간다
      part(soft(w * 0.36, h * 0.8, 0.0008), 0, h * 0.62, -d / 2 - 0.0004, "#d8cfae");
      part(soft(w * 0.3, h * 0.12, 0.0013), 0, h * 0.3, -d / 2 - 0.0006, "#e6dcbc");
      // 접점 구멍
      for (let k = 0; k < e.pins; k++) {
        const x = (k - (e.pins - 1) / 2) * pitch;
        part(box(pitch * 0.45, h * 0.5, 0.0001), x, h * 0.45, d / 2 + 0.00006, "#8d8365");
        tails.push(new Vector3(x, h + 0.0004, 0));
      }
      r = gh ? 0.00045 : 0.0003;
    } else if (e.shape === "servo") {
      part(soft(0.0025, 0.0125, 0.0076, 0.0003, 0.0002), 0, 0.0064, 0, "#26272b");
      cols.forEach((c, k) => {
        const z = (1 - k) * 0.0025;
        // 옆면 창으로 보이는 금속 접점
        part(box(0.0025, 0.0022, 0.0009), 0, 0.0085, z, "#c9a13b", 0.8);
        // 선 색이 위에서도 보이게 뒤끝에 색 피복
        part(box(0.0017, 0.0022, 0.0019), 0, 0.0136, z, c);
        tails.push(new Vector3(0, 0.0146, z));
      });
      r = 0.0006;
    } else if (e.shape === "bullet") {
      const c = CreateCylinder(`hand-${id}-c`, { diameter: 0.0035, height: 0.01, tessellation: 14 }, this.scene);
      part(c, 0, 0.005, 0, "#d8ac3c", 0.9);
      const sl = CreateCylinder(`hand-${id}-s`, { diameter: 0.0042, height: 0.006, tessellation: 14 }, this.scene);
      part(sl, 0, 0.012, 0, cols[0]);
      tails.push(new Vector3(0, 0.015, 0));
      r = 0.0012;
    } else if (e.shape === "cap") {
      // 전해 콘덴서: 흰 띠가 − 다리 쪽. 집는 끝은 띠 쪽 다리
      const can = CreateCylinder(`hand-${id}-c`, { diameter: 0.009, height: 0.016, tessellation: 24 }, this.scene);
      part(can, 0.002, 0.013, 0, "#20242c", 0.5);
      part(box(0.0028, 0.015, 0.0006), 0.0002, 0.013, -0.0043, "#d9dde2");
      part(box(0.0006, 0.006, 0.0006), 0, 0.003, 0, "#c3c7cb", 0.8);
      part(box(0.0006, 0.006, 0.0006), 0.004, 0.003, 0, "#c3c7cb", 0.8);
    } else if (e.shape === "main") {
      xtPlug(2.3, 0.008);
      r = 0.0045;
      bend = 0.04;
    } else if (e.shape === "mpow") {
      xtPlug(0.95, 0.003);
      r = 0.0018;
      bend = 0.03;
      spread = 0.004;
    } else if (e.shape === "tap") {
      // 잠금 턱이 있는 작은 2핀 전원 플러그
      part(soft(0.0092, 0.013, 0.0062), 0, 0.0045, 0, "#f1ead6");
      part(soft(0.004, 0.009, 0.0014), 0, 0.006, -0.0037, "#d8cfae");
      for (const q of [-1, 1]) tails.push(new Vector3(q * 0.0021, 0.011, 0));
      r = 0.0011;
      spread = 0.0042;
    } else if (e.shape === "bar") {
      // 구리 연결 막대: 양 끝 구멍을 두 기둥에 끼우고 너트로 누른다
      const m = this.parts.make(`hand-${id}-b`, "hands", linkBar);
      m.parent = node;
      m.isPickable = false;
      grip = 0.003;
    } else if (e.shape === "hose") {
      const m = this.parts.make(`hand-${id}-b`, "hands", hoseEnd);
      m.parent = node;
      m.isPickable = false;
      clamp = this.parts.make(`hand-${id}-k`, "hands", hoseClamp);
      clamp.parent = node;
      clamp.isPickable = false;
      // 짧은 호스의 다른 쪽 끝은 짝이 관을 그린다
      if (e.from !== "none") tails.push(new Vector3(0, 0.026, 0));
      r = 0.0078;
      bend = 0.09;
      grip = 0.042;
    } else if (e.shape === "probe") {
      const tip = CreateCylinder(
        `hand-${id}-t`,
        { diameterTop: 0.002, diameterBottom: 0.0004, height: 0.014 },
        this.scene,
      );
      part(tip, 0, 0.007, 0, "#c3c7cb", 0.9);
      const grip = CreateCylinder(`hand-${id}-g`, { diameter: 0.007, height: 0.05, tessellation: 16 }, this.scene);
      part(grip, 0, 0.039, 0, cols[0]);
      tails.push(new Vector3(0, 0.064, 0));
      r = 0.0012;
    } else {
      // 벗긴 선 끝: 구리 심 + 피복
      const thick = e.pins; // 선 굵기 배율
      const c = CreateCylinder(
        `hand-${id}-c`,
        { diameter: 0.0008 * thick, height: 0.0022, tessellation: 10 },
        this.scene,
      );
      part(c, 0, 0.0011, 0, "#cf7f3c", 0.8);
      const sl = CreateCylinder(
        `hand-${id}-s`,
        { diameter: 0.0014 * thick, height: 0.005, tessellation: 12 },
        this.scene,
      );
      part(sl, 0, 0.0047, 0, cols[0]);
      tails.push(new Vector3(0, 0.0072, 0));
      r = 0.00065 * thick;
    }
    const wires = tails.map((_, k) => {
      const w = CreateTube(
        `hand-${id}-w${k}`,
        {
          path: Array.from({ length: 15 }, (_x, i) => new Vector3(0, i * 0.001, 0)),
          radius: r,
          tessellation: r > 0.003 ? 12 : 6,
          updatable: true,
        },
        this.scene,
      );
      w.parent = this.root;
      w.material = this.mat(cols[k] ?? cols[0]);
      w.isPickable = false;
      return w;
    });
    return {
      key: `${e.shape}${e.pins}${cols.join()}`,
      node,
      tails,
      wires,
      drawn: "",
      seat: null,
      gap: 0,
      grip: grip ?? (tails.length ? tails[0].y * 0.6 : 0),
      spread,
      bend,
      clamp,
    };
  }

  private drop(id: string) {
    const p = this.plugs.get(id);
    if (!p) return;
    p.node.dispose();
    p.wires.forEach((w) => w.dispose());
    this.plugs.delete(id);
  }

  /** 선 끝이 놓인 자리(세계 좌표): 화면에서 잡을 곳 */
  endWorld(step: string, id: string): Vector3 | null {
    const p = this.plugs.get(`${step}/${id}`);
    if (!p || !p.node.isEnabled()) return null;
    p.node.computeWorldMatrix(true);
    return Vector3.TransformCoordinates(new Vector3(0, p.grip, 0), p.node.getWorldMatrix());
  }

  /** 호스 끝의 클램프 자리(세계 좌표) */
  clampWorld(step: string, id: string): Vector3 | null {
    const p = this.plugs.get(`${step}/${id}`);
    if (!p?.clamp || !p.node.isEnabled()) return null;
    p.node.computeWorldMatrix(true);
    return Vector3.TransformCoordinates(new Vector3(0, CLAMP_Y, 0), p.node.getWorldMatrix());
  }

  /** at: 손에 든 끝을 둘 자리(기체 기준), away: 지금은 치워 둔 끝 */
  update(
    live: HandsLive | null,
    done: Set<string>,
    current: string | null,
    at: Vector3 | null,
    dt: number,
    away?: (step: string, e: HandEnd) => boolean,
  ) {
    if (live && live.step === current) this.last.set(live.step, live.ends);
    for (const step of [...this.last.keys()])
      if (step !== current && !done.has(step)) {
        for (const e of this.last.get(step)!) this.drop(`${step}/${e.id}`);
        this.last.delete(step);
      }
    const rootInv = this.root.computeWorldMatrix(true).clone().invert();
    for (const [step, ends] of this.last) {
      const ids = new Set(ends.map((e) => `${step}/${e.id}`));
      for (const id of [...this.plugs.keys()]) if (id.startsWith(`${step}/`) && !ids.has(id)) this.drop(id);
      ends.forEach((e, k) => {
        const id = `${step}/${e.id}`;
        let p = this.plugs.get(id);
        const cols = e.colors ?? Array.from({ length: e.pins }, (_, j) => (j === 0 ? "#c8201e" : "#26282b"));
        if (p && p.key !== `${e.shape}${e.pins}${cols.join()}`) {
          this.drop(id);
          p = undefined;
        }
        if (!p) this.plugs.set(id, (p = this.make(id, e)));
        const held = live?.step === step && live.held?.id === e.id ? live.held : null;
        // 다 끝낸 단계에서 꽂지 않은 끝(쓰지 않은 BEC 선 등)·다른 그림이 맡는 끝은 숨긴다
        const on = !((step !== current && !e.seat) || (e.ghost && e.seat && !held) || away?.(step, e));
        p.node.setEnabled(on);
        p.wires.forEach((w) => w.setEnabled(on));
        if (!on) return;
        const target = held ? held.over : e.seat;
        const sock = target ? this.sockets.get(target) : undefined;
        const spin = e.flip ? Math.PI : 0;
        if (sock) {
          if (p.node.parent !== sock.node) {
            p.node.parent = sock.node;
            p.gap = held || p.seat !== target ? 0.006 : 0;
          }
          p.gap = held ? 0.006 : Math.max(0, p.gap - dt * 0.03);
          p.node.position.set(0, p.gap, 0);
          p.node.rotation.set(0, spin, 0);
          if (!held) p.seat = target;
        } else {
          p.node.parent = this.root;
          p.seat = null;
          const to = held && at ? at : this.at.rest(step, k, ends.length, e);
          p.node.position.copyFrom(to);
          p.node.rotation.set(this.at.tilt(step, e, !!held), spin, 0);
        }
        if (p.clamp) {
          // 풀린 클램프는 헐겁게 호스 뒤로 밀려 있고, 조이면 이음 위에서 오므라든다
          const q = 1 - Math.exp(-dt * 10);
          const to = e.tight ? 1 : 1.3;
          const s = p.clamp.scaling.x + (to - p.clamp.scaling.x) * q;
          p.clamp.scaling.set(s, 1, s);
          p.clamp.position.y = CLAMP_Y + ((s - 1) / 0.3) * 0.008;
        }
      });
      // 선은 끝이 모두 자리를 잡은 뒤에(짧은 호스는 다른 쪽 끝까지 이어진다)
      ends.forEach((e) => {
        const p = this.plugs.get(`${step}/${e.id}`);
        if (!p || !p.node.isEnabled() || !p.wires.length) return;
        const held = live?.step === step && live.held?.id === e.id;
        const sock = p.node.parent !== this.root;
        const w = p.node.computeWorldMatrix(true).multiply(rootInv);
        const up = Vector3.TransformNormal(Vector3.Up(), w);
        const mate = e.from.startsWith("end:") ? this.plugs.get(`${step}/${e.from.slice(4)}`) : null;
        let from = this.at.origin(e.from) ?? Vector3.Zero();
        let out = this.at.dir(e.from) ?? new Vector3(0, 0.7, 0);
        if (mate) {
          const mw = mate.node.computeWorldMatrix(true).multiply(rootInv);
          from = Vector3.TransformCoordinates(new Vector3(0, 0.026, 0), mw);
          out = Vector3.TransformNormal(Vector3.Up(), mw);
        }
        const key = `${w
          .asArray()
          .map((x) => x.toFixed(5))
          .join()}|${from
          .asArray()
          .map((x) => x.toFixed(4))
          .join()}|${out.x.toFixed(2)},${out.y.toFixed(2)},${out.z.toFixed(2)}`;
        if (p.drawn === key) return;
        p.drawn = key;
        p.wires.forEach((mesh, j) => {
          const a = Vector3.TransformCoordinates(p.tails[j], w);
          const b = from.add(new Vector3((j - (p.wires.length - 1) / 2) * p.spread, 0, 0));
          const v = sock && !held ? this.at.via(a, from, e) : null;
          let path: Vector3[];
          if (v) {
            const c = v.add(new Vector3((j - (p.wires.length - 1) / 2) * p.spread * 0.7, (j % 2) * 0.0008, 0));
            const dir = b.subtract(a);
            dir.y = 0;
            const r1 = Math.min(p.bend, Vector3.Distance(a, c) * 0.45);
            const r2 = Math.min(0.03, Vector3.Distance(c, b) * 0.4);
            path = [...curve(a, up, c, dir.scale(-1), r1, 7), ...curve(c, dir, b, out, r2, 7).slice(1)];
          } else {
            const len = Vector3.Distance(a, b);
            path = curve(a, up, b, out, Math.min(p.bend, len * 0.35));
          }
          CreateTube(mesh.name, { path, instance: mesh }, this.scene);
        });
      });
    }
  }

  dispose() {
    for (const id of [...this.plugs.keys()]) this.drop(id);
    this.mats.forEach((m) => m.dispose());
  }
}

/** 화면 점(x, y) → 눈앞에 세운 평면(p를 지나고 시선에 수직)의 점 */
export function onViewPlane(x: number, y: number, w: number, h: number, viewProj: Matrix, p: Vector3): Vector3 {
  const clip = Vector3.TransformCoordinates(p, viewProj);
  return Vector3.TransformCoordinates(new Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, clip.z), viewProj.clone().invert());
}
