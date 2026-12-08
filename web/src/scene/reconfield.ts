// 정찰 구역 장면: 건물(사무동 옥상 태양광), 도로·주차장, 차량(승용차·트럭·버스), 경로점(공중 고리·번호), 관심 지점(바닥 원), 조준점.
// 지도는 maps/recon-*.json. 식별 문제 정답은 이 장면에 그린 물체와 맞아야 한다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";
import { OVERLAY_LAYER } from "./searchfield";

export interface ReconPoi {
  id: string;
  name: string;
  pos: [number, number];
  question: string;
  options: string[];
  answer: number;
}
export interface ReconMap {
  id: string;
  title: string;
  pilot: [number, number];
  start: [number, number];
  waypoints: [number, number, number][];
  waypoint_radius_m: number;
  pois: ReconPoi[];
  buildings: [number, number, number, number, number][];
  battery_wh: number;
  reserve_pct: number;
  detect_range_m: number;
  observe_s: number;
  vehicles: { x: number; y: number; heading: number; color: string; kind: "car" | "truck" | "bus" }[];
  rooftop: { x: number; y: number; kind: string }[];
  roads: [number, number][][];
  lots: [number, number, number, number][];
}

const COLOR: Record<string, Color3> = {
  red: new Color3(0.8, 0.1, 0.1),
  white: new Color3(0.92, 0.92, 0.92),
  black: new Color3(0.08, 0.08, 0.1),
  blue: new Color3(0.15, 0.3, 0.8),
  green: new Color3(0.15, 0.6, 0.2),
  yellow: new Color3(0.95, 0.8, 0.1),
};

export class ReconField {
  readonly root: TransformNode;
  private rings: Mesh[] = [];
  private aim: Mesh;
  private ringOn: StandardMaterial;
  private ringOff: StandardMaterial;
  private ringDone: StandardMaterial;

  constructor(
    scene: Scene,
    readonly map: ReconMap,
    shadows?: ShadowGenerator,
  ) {
    this.root = new TransformNode(`recon-${map.id}`, scene);
    const mat = (name: string, c: Color3, emissive = 0, alpha = 1) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = Color3.Black();
      m.emissiveColor = c.scale(emissive);
      m.alpha = alpha;
      return m;
    };
    const asphalt = mat("asphalt", new Color3(0.28, 0.28, 0.3));
    const wall = mat("wall", new Color3(0.78, 0.76, 0.72));
    const roofM = mat("roof", new Color3(0.45, 0.47, 0.5));
    // 도로·주차장
    for (const r of map.roads) {
      for (let i = 0; i + 1 < r.length; i++) {
        const [x0, y0] = r[i];
        const [x1, y1] = r[i + 1];
        const len = Math.hypot(x1 - x0, y1 - y0);
        const g = CreateGround("road", { width: 6, height: len }, scene);
        g.position = enu((x0 + x1) / 2, (y0 + y1) / 2, 0.015);
        g.rotation.y = Math.atan2(x1 - x0, y1 - y0);
        g.material = asphalt;
        g.receiveShadows = true;
        g.parent = this.root;
      }
    }
    for (const [x, y, w, d] of map.lots) {
      const g = CreateGround("lot", { width: w, height: d }, scene);
      g.position = enu(x, y, 0.02);
      g.material = asphalt;
      g.receiveShadows = true;
      g.parent = this.root;
    }
    // 건물
    for (const [x, y, w, d, h] of map.buildings) {
      const b = CreateBox("building", { width: w, height: h, depth: d }, scene);
      b.position = enu(x, y, h / 2);
      b.material = wall;
      b.receiveShadows = true;
      b.parent = this.root;
      shadows?.addShadowCaster(b, false);
      const roof = CreateBox("roofTop", { width: w + 0.3, height: 0.3, depth: d + 0.3 }, scene);
      roof.position = enu(x, y, h + 0.15);
      roof.material = roofM;
      roof.parent = this.root;
    }
    // 옥상 물체
    const solar = mat("solar", new Color3(0.08, 0.12, 0.35), 0.1);
    for (const r of map.rooftop) {
      const b = map.buildings.find((q) => Math.hypot(q[0] - r.x, q[1] - r.y) < 1);
      const h = (b?.[4] ?? 8) + 0.3;
      for (let k = -2; k <= 2; k++) {
        const p = CreateBox("solarPanel", { width: 1.8, height: 0.08, depth: 1.0 }, scene);
        p.position = enu(r.x + k * 2.1, r.y, h + 0.4);
        p.rotation.x = -0.4;
        p.material = solar;
        p.parent = this.root;
      }
    }
    // 차량
    for (const v of map.vehicles) {
      const size = v.kind === "bus" ? [2.5, 3.0, 11] : v.kind === "truck" ? [2.3, 2.6, 7] : [1.8, 1.4, 4.3];
      const node = new TransformNode(`veh-${v.kind}`, scene);
      node.parent = this.root;
      node.position = enu(v.x, v.y, 0);
      node.rotation.y = (v.heading * Math.PI) / 180;
      const c = COLOR[v.color] ?? COLOR.white;
      if (v.kind === "truck") {
        const cab = CreateBox("truckCab", { width: size[0], height: 2.2, depth: 2.0 }, scene);
        cab.position.set(0, 1.2, size[2] / 2 - 1.0);
        cab.material = mat(`cab-${v.x}`, COLOR.white);
        cab.parent = node;
        const box = CreateBox("truckBox", { width: size[0], height: size[1], depth: size[2] - 2.2 }, scene);
        box.position.set(0, size[1] / 2 + 0.3, -1.1);
        box.material = mat(`cargo-${v.x}`, c);
        box.parent = node;
        shadows?.addShadowCaster(box, false);
      } else {
        const body = CreateBox(`${v.kind}Body`, { width: size[0], height: size[1], depth: size[2] }, scene);
        body.position.set(0, size[1] / 2 + 0.2, 0);
        body.material = mat(`veh-${v.x}-${v.y}`, c);
        body.parent = node;
        shadows?.addShadowCaster(body, false);
        if (v.kind === "car") {
          const glass = CreateBox("carCabin", { width: size[0] * 0.85, height: 0.5, depth: size[2] * 0.5 }, scene);
          glass.position.set(0, size[1] + 0.4, -0.2);
          glass.material = mat("glass", new Color3(0.15, 0.2, 0.25));
          glass.parent = node;
        }
      }
    }
    // 관심 지점: 바닥 원 + 이름(바깥 화면에만)
    const poiM = mat("poiMat", new Color3(1, 0.4, 0.1), 0.6, 0.35);
    for (const p of map.pois) {
      const d = CreateDisc(`poi-${p.id}`, { radius: 4, tessellation: 32 }, scene);
      d.rotation.x = Math.PI / 2;
      d.position = enu(p.pos[0], p.pos[1], 0.05);
      d.material = poiM;
      d.layerMask = OVERLAY_LAYER;
      d.parent = this.root;
      this.label(scene, p.name, p.pos[0], p.pos[1], 3.5);
    }
    // 경로점: 공중 고리 + 번호
    this.ringOff = mat("wpOff", new Color3(0.3, 0.7, 1), 0.5, 0.6);
    this.ringOn = mat("wpOn", new Color3(0.2, 1, 0.4), 0.8, 0.9);
    this.ringDone = mat("wpDone", new Color3(0.6, 0.6, 0.6), 0.2, 0.35);
    map.waypoints.forEach(([x, y, z], i) => {
      const t = CreateTorus(`wp${i}`, { diameter: map.waypoint_radius_m * 2, thickness: 0.3, tessellation: 32 }, scene);
      t.position = enu(x, y, z);
      t.material = this.ringOff;
      t.layerMask = OVERLAY_LAYER;
      t.parent = this.root;
      this.rings.push(t);
      this.label(scene, `경로점 ${i + 1}`, x, y, z + 2.5);
    });
    this.aim = CreateTorus("reconAim", { diameter: 1.2, thickness: 0.12, tessellation: 24 }, scene);
    this.aim.material = mat("reconAimMat", new Color3(1, 0.9, 0.1), 0.8);
    this.aim.layerMask = OVERLAY_LAYER;
    this.aim.parent = this.root;
    this.aim.setEnabled(false);
    this.setNext(0);
  }

  private label(scene: Scene, text: string, x: number, y: number, z: number) {
    const plane = CreatePlane(`lbl-${text}`, { width: 4, height: 1 }, scene);
    plane.position = enu(x, y, z);
    plane.billboardMode = 7;
    plane.layerMask = OVERLAY_LAYER;
    plane.parent = this.root;
    const tex = new DynamicTexture(`lblTex-${text}`, { width: 256, height: 64 }, scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "rgba(20,24,28,0.75)";
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 30px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 128, 34);
    tex.update();
    tex.hasAlpha = true;
    const m = new StandardMaterial(`lblMat-${text}`, scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.emissiveColor = new Color3(1, 1, 1);
    m.disableLighting = true;
    plane.material = m;
  }

  /** 다음 경로점을 초록으로, 지난 것은 회색 */
  setNext(i: number) {
    this.rings.forEach((r, k) => (r.material = k < i ? this.ringDone : k === i ? this.ringOn : this.ringOff));
  }

  setAim(p: [number, number] | null) {
    this.aim.setEnabled(!!p);
    if (p) this.aim.position = enu(p[0], p[1], 0.08);
  }

  dispose() {
    this.root.dispose(false, true);
    this.rings = [];
  }
}
