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
  gps: boolean;
  gimbal: boolean;
  fpvCam: boolean;
  vtx: boolean;
  tankL?: number;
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
  if (/^(builtPlate|builtStandoff|arm\d|armPad|armJoint|motorMount|builtLeg|builtSkid|builtTank)/.test(name))
    return "frame";
  if (/^motor(Base|Winding|Bell|Cap|Shaft)/.test(name)) return "motors";
  if (/^(builtEsc|builtFc|builtCap)/.test(name)) return "stack";
  if (/^(motorWire|builtLead|builtXt)/.test(name)) return "wiring";
  if (/^(builtGps|builtMast|builtVtx|builtFpv|builtGimbal|builtLed)/.test(name)) return "electronics";
  if (/^(builtBattery|builtStrap)/.test(name)) return "battery";
  if (/^(blade|propHub|propNut|blur)/.test(name)) return "props";
  return null;
}

interface Rotor {
  spin: TransformNode;
  blades: Mesh[];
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

    // ── 비행제어기·변속기 스택 ──
    if (v.fcBoard === "stack") {
      const esc = CreateBox("builtEsc", { width: 0.036, height: 0.004, depth: 0.036 }, scene);
      esc.position.y = 0.009;
      this.add(esc, texMat("builtEscMat", pcbTex(scene, "builtEscTex", "#16351f", "ESC 4in1"), false, 0.4));
      const fc = CreateBox("builtFc", { width: 0.036, height: 0.0035, depth: 0.036 }, scene);
      fc.position.y = 0.019;
      this.add(fc, texMat("builtFcMat", pcbTex(scene, "builtFcTex", "#151515", "FC H7"), false, 0.4));
      // 전원 입력 콘덴서(배터리 선 쪽)
      const cap = CreateCylinder("builtCap", { diameter: 0.008, height: 0.016, tessellation: 10 }, scene);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(0, 0.004, -0.03);
      this.add(cap, mat("builtCapMat", rgb("#2a2a33"), 0.6));
    } else {
      // 픽스호크류: 알루미늄 케이스 + 진동 흡수 받침
      const box = CreateBox("builtFc", { width: 0.05, height: 0.018, depth: 0.08 }, scene);
      box.position.y = standH + 0.012;
      this.add(box, mat("builtFcCase", rgb("#c7ccd1"), 0.6));
      const lbl = CreateBox("builtFcStripe", { width: 0.051, height: 0.004, depth: 0.02 }, scene);
      lbl.position.set(0, standH + 0.016, 0.025);
      this.add(lbl, mat("builtFcStripeMat", rgb("#e8762b")));
      const arrow = CreateBox("builtFcArrow", { width: 0.004, height: 0.0021, depth: 0.03 }, scene);
      arrow.position.set(0, standH + 0.0215, 0);
      this.add(arrow, mat("builtFcArrowMat", rgb("#111"), 0.1));
    }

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
    const leadBlk = mat("builtLeadBlk", rgb("#151515"), 0.4);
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

    // ── GPS·짐벌·FPV 카메라·영상 송신기 ──
    if (v.gps) {
      const mastH = fpv ? 0.02 : 0.09;
      const mast = CreateCylinder("builtGpsMast", { diameter: 0.006, height: mastH }, scene);
      mast.position.set(0, standH + mastH / 2, -plateL * 0.3);
      this.add(mast, mat("builtMast", rgb("#202020")));
      const puck = CreateCylinder("builtGps", { diameter: fpv ? 0.022 : 0.06, height: 0.014, tessellation: 24 }, scene);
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
    const armMat = texMat("builtArm", carbonTex(scene, "builtArmTex", fpv ? [[0.5, 0.5, 0.18, 0.22]] : []), fpv);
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
    for (let i = 0; i < n; i++) {
      const mx = layout[i * 3];
      const mz = layout[i * 3 + 1];
      const cw = layout[i * 3 + 2] > 0.5;
      const r = Math.hypot(mx, mz) || R;
      const az = Math.atan2(mx, mz);
      const holder = new TransformNode(`armHold${i}`, scene);
      holder.parent = this.root;
      holder.rotation.y = az;
      if (fpv) {
        // 넓적한 카본 암(두께 5mm), 모터 쪽 둥근 끝
        const armW = (v.armMm ?? 5) / 1000;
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
      // 모터선 3가닥(암을 따라 몸체로)
      const wire = CreateTube(
        `motorWire${i}`,
        {
          path: [new Vector3(mx * 0.97, baseY + 0.002, mz * 0.97), new Vector3(mx * 0.2, standH * 0.3, mz * 0.2)],
          radius: fpv ? 0.0012 : 0.002,
          tessellation: 6,
        },
        scene,
      );
      this.add(wire, wireMat);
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
      this.rotors.push({ spin, blades, blur, dir: cw ? 1 : -1, angle: (i * Math.PI) / 3 });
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
  setAssembly(visible: Set<PartGroup>, highlight: PartGroup | null, t: number) {
    const pulse = 0.35 + 0.35 * Math.sin(t * 6);
    for (const m of this.meshes) {
      const g = partGroupOf(m.name);
      if (!g) continue;
      const on = visible.has(g) || g === highlight;
      m.setEnabled(on);
      if (m.name.startsWith("blur")) m.setEnabled(false);
      const mat = m.material as StandardMaterial | null;
      if (!mat || !(mat instanceof StandardMaterial)) continue;
      if (g === highlight) {
        if (!(mat.metadata as { base?: Color3 } | null)?.base) mat.metadata = { base: mat.emissiveColor.clone() };
        mat.emissiveColor = new Color3(pulse, pulse * 0.8, 0.1);
      } else if ((mat.metadata as { base?: Color3 } | null)?.base) {
        mat.emissiveColor = (mat.metadata as { base: Color3 }).base;
      }
    }
  }

  private add(mesh: Mesh, m: StandardMaterial, parent: TransformNode = this.root) {
    mesh.parent = parent;
    mesh.material = m;
    this.meshes.push(mesh);
  }
}
