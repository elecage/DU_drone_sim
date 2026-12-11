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
import { makePad } from "./pad";
import { HEAT_LAYER, OVERLAY_LAYER } from "./searchfield";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Person, lookOf } from "./person";
import { pointInPolygon } from "../scenario/realMap";

export interface ReconPoi {
  id: string;
  name: string;
  pos: [number, number];
  question: string;
  options: string[];
  answer: number;
  /** 상황 보고 문항들(있으면 위 한 문항 대신) */
  questions?: { text: string; options: string[]; answer: number }[];
  /** 사건 종류(traffic_accident·suspicious·crime·terror·traffic) */
  kind?: string;
  /** 보아야 할 높이(m) */
  h?: number;
  /** 112 신고 내용(무엇을 보러 가는지) */
  report?: string;
  /** 임무 시작 몇 초 뒤에 일어나는지(0·없음 = 처음부터) */
  t_start?: number;
  /** 움직이는 대상(도주 차량 등): 고리 경로와 속도(m/s). recon.rs path_pos와 같은 식으로 움직인다 */
  path?: [number, number][];
  speed?: number;
}

/** 고리 경로(마지막 점 → 첫 점으로 이어짐)를 speed로 t초 달린 자리와 진행 방향(heading, 북 0 시계, 도). recon.rs path_pos와 같음 */
export function pathPos(
  path: [number, number][],
  speed: number,
  t: number,
): { x: number; y: number; heading: number } | null {
  if (path.length < 2) return null;
  const segs = path.map((a, i) => {
    const b = path[(i + 1) % path.length];
    return { a, b, l: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
  const total = segs.reduce((s, g) => s + g.l, 0);
  if (total <= 0) return { x: path[0][0], y: path[0][1], heading: 0 };
  let d = (((speed * t) % total) + total) % total;
  for (const g of segs) {
    if (d <= g.l) {
      const f = g.l > 0 ? d / g.l : 0;
      const heading = (Math.atan2(g.b[0] - g.a[0], g.b[1] - g.a[1]) * 180) / Math.PI;
      return { x: g.a[0] + (g.b[0] - g.a[0]) * f, y: g.a[1] + (g.b[1] - g.a[1]) * f, heading };
    }
    d -= g.l;
  }
  return { x: path[0][0], y: path[0][1], heading: 0 };
}
/** (x, y) 바닥 높이: 건물 위면 옥상 높이(시뮬레이터와 같은 규칙), 아니면 0. 다각형 건물(footprints)도 */
export function floorAt(buildings: ReconMap["buildings"], x: number, y: number, footprints?: ReconMap["footprints"]) {
  let h = 0;
  for (const b of buildings)
    if (Math.abs(x - b[0]) <= b[2] / 2 && Math.abs(y - b[1]) <= b[3] / 2) h = Math.max(h, b[4]);
  for (const f of footprints ?? []) if (f.h > h && pointInPolygon([x, y], f.pts)) h = f.h;
  return h;
}
/** 관심 지점의 문항들(한 문항짜리 예전 형식도) */
export const poiQuestions = (p: ReconPoi) =>
  p.questions?.length ? p.questions : [{ text: p.question, options: p.options, answer: p.answer }];
export interface ReconMap {
  id: string;
  title: string;
  pilot: [number, number];
  start: [number, number];
  waypoints: [number, number, number][];
  waypoint_radius_m: number;
  waypoint_alt_tol_m?: number;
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
  /** 다각형 바닥 건물(실제 지형 바탕 지도): 충돌·시야 가림·옥상 높이(sim-core footprint.rs) */
  footprints?: { pts: [number, number][]; h: number }[];
  /** 경로점 이름(실제 지형 바탕 지도: 교차로·공원 자리) */
  waypoint_names?: string[];
  /** 경로점 위에서 살필 방향(도, 북 0 시계)과 이름 — 없으면 동서남북(격자 시가지) */
  look_dirs?: { deg: number; name: string }[];
  /** 이착륙장 이름(없으면 경찰서 옥상) */
  start_name?: string;
  /** 지도 자료 출처 표시(OpenStreetMap 등) */
  attribution?: string;
  /** 순찰 선(경유점·옆걸음이 든 실제 지형 순찰 시나리오): 출발 뒤 순서대로. 없으면 출발 → 경로점 → 출발 직선 */
  route?: { at: [number, number]; wp?: number; face?: number; side?: string }[];
  /** 지도에서 아는 중점 지점(역 출구·광장·주차장·건물 정문): 데모 조종사가 둘러보기·겨눠 보기를 정한다 */
  hotspots?: { kind: "exit" | "plaza" | "parking" | "door"; at: [number, number]; name: string }[];
  /** 브리핑: 오늘 맡은 순찰 구역(시나리오 이름·설명) */
  area_name?: string;
  brief?: string;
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
  private walkers: Person[] = [];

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
    const asphalt = mat("asphalt", new Color3(0.24, 0.24, 0.26));
    const walk = mat("sidewalk", new Color3(0.68, 0.67, 0.64));
    const curb = mat("curb", new Color3(0.8, 0.8, 0.78));
    const lineW = mat("lineWhite", new Color3(0.95, 0.95, 0.95), 0.3);
    const lineY = mat("lineYellow", new Color3(0.95, 0.75, 0.1), 0.3);
    const concrete = mat("plaza", new Color3(0.6, 0.6, 0.58));
    const shadow = (m: Mesh) => shadows?.addShadowCaster(m, false);
    const box = (
      name: string,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      m: StandardMaterial,
      rotY = 0,
      parent: TransformNode = this.root,
    ) => {
      const b = CreateBox(name, { width: w, height: h, depth: d }, scene);
      b.position = enu(x, y, z);
      b.rotation.y = rotY;
      b.material = m;
      b.parent = parent;
      return b;
    };
    // 시설 마당(콘크리트)
    const plaza = CreateGround("plaza", { width: 90, height: 70 }, scene);
    plaza.position = enu(0, 62, 0.008);
    plaza.material = concrete;
    plaza.receiveShadows = true;
    plaza.parent = this.root;
    // 도로: 아스팔트 7m, 가운데 노란 점선, 가장자리 흰 선, 양옆 보도(턱 0.15m)
    for (const r of map.roads) {
      for (let i = 0; i + 1 < r.length; i++) {
        const [x0, y0] = r[i];
        const [x1, y1] = r[i + 1];
        const len = Math.hypot(x1 - x0, y1 - y0);
        const rot = Math.atan2(x1 - x0, y1 - y0);
        const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
        const [ux, uy] = [(x1 - x0) / len, (y1 - y0) / len];
        const [nx, ny] = [uy, -ux];
        const g = CreateGround("road", { width: 7, height: len }, scene);
        g.position = enu(cx, cy, 0.015);
        g.rotation.y = rot;
        g.material = asphalt;
        g.receiveShadows = true;
        g.parent = this.root;
        for (const sgn of [-1, 1]) {
          box("sidewalk", 2.2, 0.15, len, cx + nx * sgn * 4.6, cy + ny * sgn * 4.6, 0.075, walk, rot);
          box("curb", 0.15, 0.17, len, cx + nx * sgn * 3.55, cy + ny * sgn * 3.55, 0.085, curb, rot);
          box("edgeLine", 0.12, 0.01, len, cx + nx * sgn * 3.25, cy + ny * sgn * 3.25, 0.022, lineW, rot);
        }
        for (let k = 1.5; k < len - 1.5; k += 6) {
          box("centerDash", 0.14, 0.01, 3, x0 + ux * k, y0 + uy * k, 0.022, lineY, rot);
        }
        // 가로등(20m마다, 한쪽 보도)
        for (let k = 8; k < len; k += 20) {
          const px = x0 + ux * k + nx * 5.2;
          const py = y0 + uy * k + ny * 5.2;
          const pole = CreateCylinder("lampPole", { diameter: 0.14, height: 6 }, scene);
          pole.position = enu(px, py, 3);
          pole.material = mat("lampPoleM", new Color3(0.35, 0.36, 0.38));
          pole.parent = this.root;
          shadow(pole);
          box(
            "lampHead",
            0.4,
            0.15,
            1.2,
            px - nx * 0.5,
            py - ny * 0.5,
            6,
            mat("lampHeadM", new Color3(0.9, 0.9, 0.8), 0.4),
            rot + Math.PI / 2,
          );
        }
      }
    }
    // 횡단보도(교차로 앞)
    for (let k = -3; k <= 3; k++) box("zebra", 0.5, 0.01, 3, k * 1.0, 96.5, 0.023, lineW);
    // 주차장: 아스팔트 + 주차 칸 선 + 둘레 울타리
    for (const [x, y, w, d] of map.lots) {
      const g = CreateGround("lot", { width: w, height: d }, scene);
      g.position = enu(x, y, 0.02);
      g.material = asphalt;
      g.receiveShadows = true;
      g.parent = this.root;
      for (let k = -w / 2 + 1.5; k <= w / 2 - 1.4; k += 3) {
        box("stall", 0.1, 0.01, 4.6, x + k, y - d / 2 + 2.5, 0.027, lineW);
        box("stall", 0.1, 0.01, 4.6, x + k, y + d / 2 - 2.5, 0.027, lineW);
      }
      const fence = mat("fence", new Color3(0.3, 0.32, 0.3));
      for (const [fx, fy, fw, fd] of [
        [x, y - d / 2 - 0.3, w, 0.05],
        [x - w / 2 - 0.3, y, 0.05, d],
        [x + w / 2 + 0.3, y, 0.05, d],
      ] as const)
        box("lotFence", fw, 1.1, fd, fx, fy, 0.55, fence);
    }
    // 건물: 벽 색, 창문 줄(층마다), 출입문, 옥상 난간·실외기
    const wallColors = [new Color3(0.78, 0.74, 0.66), new Color3(0.62, 0.66, 0.7), new Color3(0.72, 0.58, 0.5)];
    const winTex = (floors: number, cols: number, key: string) => {
      const t = new DynamicTexture(`win-${key}`, { width: 256, height: 256 }, scene, true);
      const c = t.getContext() as unknown as CanvasRenderingContext2D;
      c.fillStyle = "rgba(0,0,0,0)";
      c.clearRect(0, 0, 256, 256);
      const cw = 256 / cols;
      const fh = 256 / floors;
      for (let f = 0; f < floors; f++)
        for (let k = 0; k < cols; k++) {
          c.fillStyle = (f * 7 + k * 3) % 5 === 0 ? "rgba(210,200,150,0.95)" : "rgba(40,60,80,0.95)";
          c.fillRect(k * cw + cw * 0.18, f * fh + fh * 0.25, cw * 0.64, fh * 0.45);
        }
      t.hasAlpha = true;
      t.update();
      const m = new StandardMaterial(`winM-${key}`, scene);
      m.diffuseTexture = t;
      m.useAlphaFromDiffuseTexture = true;
      m.specularColor = new Color3(0.2, 0.2, 0.2);
      return m;
    };
    map.buildings.forEach(([x, y, w, d, h], bi) => {
      const wallM = mat(`wall${bi}`, wallColors[bi % wallColors.length]);
      const b = box("building", w, h, d, x, y, h / 2, wallM);
      b.receiveShadows = true;
      shadow(b);
      const floors = Math.max(1, Math.round(h / 3.2));
      for (const [fw, fx, fy, ry] of [
        [w, x, y - d / 2 - 0.03, 0],
        [w, x, y + d / 2 + 0.03, Math.PI],
        [d, x - w / 2 - 0.03, y, Math.PI / 2],
        [d, x + w / 2 + 0.03, y, -Math.PI / 2],
      ] as const) {
        const p = CreatePlane("facade", { width: fw, height: h - 0.6 }, scene);
        p.position = enu(fx, fy, (h - 0.6) / 2 + 0.3);
        p.rotation.y = ry;
        p.material = winTex(floors, Math.max(2, Math.round(fw / 2.5)), `${bi}-${fw}`);
        p.parent = this.root;
      }
      // 출입문(남쪽 가운데)
      box("door", 1.8, 2.3, 0.1, x, y - d / 2 - 0.06, 1.15, mat("doorM", new Color3(0.2, 0.25, 0.3)));
      // 옥상: 난간, 실외기
      const roofM = mat(`roof${bi}`, new Color3(0.42, 0.44, 0.46));
      box("roofSlab", w, 0.2, d, x, y, h + 0.1, roofM);
      const rail = mat("parapet", new Color3(0.7, 0.7, 0.68));
      box("parapet", w, 0.8, 0.2, x, y - d / 2 + 0.1, h + 0.5, rail);
      box("parapet", w, 0.8, 0.2, x, y + d / 2 - 0.1, h + 0.5, rail);
      box("parapet", 0.2, 0.8, d, x - w / 2 + 0.1, y, h + 0.5, rail);
      box("parapet", 0.2, 0.8, d, x + w / 2 - 0.1, y, h + 0.5, rail);
      const hasRoofItem = map.rooftop.some((r) => Math.hypot(r.x - x, r.y - y) < 1);
      if (!hasRoofItem)
        for (let k = 0; k < 2; k++)
          box("acUnit", 1.4, 1.0, 1.0, x - w / 4 + k * 2, y + d / 4, h + 0.7, mat("acM", new Color3(0.85, 0.85, 0.85)));
    });
    // 옥상 시설(식별 문제 정답): 태양광 패널·안테나·물탱크·헬기 착륙장
    const solar = mat("solar", new Color3(0.08, 0.12, 0.35), 0.1);
    solar.specularColor = new Color3(0.5, 0.5, 0.6);
    for (const r of map.rooftop) {
      const b = map.buildings.find((q) => Math.hypot(q[0] - r.x, q[1] - r.y) < 1);
      const h = (b?.[4] ?? 8) + 0.3;
      if (r.kind === "antenna") {
        const steel = mat("antennaM", new Color3(0.75, 0.75, 0.78));
        const mast = CreateCylinder("antenna", { diameter: 0.25, height: 6, tessellation: 8 }, scene);
        mast.position = enu(r.x, r.y, h + 3);
        mast.material = steel;
        mast.parent = this.root;
        for (const [z, len] of [
          [h + 4.5, 2.4],
          [h + 5.5, 1.6],
        ] as const) {
          const arm = CreateBox("antennaArm", { width: len, height: 0.12, depth: 0.12 }, scene);
          arm.position = enu(r.x, r.y, z);
          arm.material = steel;
          arm.parent = this.root;
        }
        continue;
      }
      if (r.kind === "tank") {
        const tank = CreateCylinder("waterTank", { diameter: 3.2, height: 2.6, tessellation: 20 }, scene);
        tank.position = enu(r.x, r.y, h + 1.3);
        tank.material = mat("tankM", new Color3(0.2, 0.45, 0.75));
        tank.parent = this.root;
        continue;
      }
      if (r.kind === "helipad") {
        const pad = CreateCylinder("helipad", { diameter: 7, height: 0.08, tessellation: 32 }, scene);
        pad.position = enu(r.x, r.y, h + 0.05);
        pad.material = mat("helipadM", new Color3(0.25, 0.27, 0.3));
        pad.parent = this.root;
        const white = mat("helipadH", new Color3(0.95, 0.95, 0.95), 0.2);
        for (const [dx, w, d] of [
          [-1.2, 0.5, 3.4],
          [1.2, 0.5, 3.4],
          [0, 2.4, 0.5],
        ] as const)
          box("helipadH", w, 0.05, d, r.x + dx, r.y, h + 0.12, white);
        continue;
      }
      for (let row = -1; row <= 1; row += 2)
        for (let k = -2; k <= 2; k++) {
          const p = CreateBox("solarPanel", { width: 1.8, height: 0.06, depth: 1.0 }, scene);
          p.position = enu(r.x + k * 2.1, r.y + row * 1.5, h + 0.5);
          p.rotation.x = -0.4;
          p.material = solar;
          p.parent = this.root;
        }
    }
    // 차량: 차체·지붕(창)·바퀴·전조등
    const tire = mat("tire", new Color3(0.06, 0.06, 0.06));
    const glassM = mat("glass", new Color3(0.12, 0.16, 0.22));
    glassM.specularColor = new Color3(0.6, 0.6, 0.6);
    const light = mat("headlight", new Color3(1, 0.95, 0.8), 0.6);
    const wheels = (node: TransformNode, w: number, zs: number[], r: number) => {
      for (const z of zs)
        for (const sx of [-1, 1]) {
          const t = CreateCylinder("wheel", { diameter: 2 * r, height: 0.25, tessellation: 14 }, scene);
          t.rotation.z = Math.PI / 2;
          t.position.set(sx * (w / 2 - 0.05), r, z);
          t.material = tire;
          t.parent = node;
        }
    };
    for (const v of map.vehicles) {
      const node = new TransformNode(`veh-${v.kind}`, scene);
      node.parent = this.root;
      node.position = enu(v.x, v.y, 0);
      node.rotation.y = (v.heading * Math.PI) / 180;
      const c = COLOR[v.color] ?? COLOR.white;
      const paint = mat(`paint-${v.x}-${v.y}`, c);
      paint.specularColor = new Color3(0.4, 0.4, 0.4);
      const part = (w: number, h: number, d: number, y: number, z: number, m: StandardMaterial) => {
        const p = CreateBox("vehPart", { width: w, height: h, depth: d }, scene);
        p.position.set(0, y, z);
        p.material = m;
        p.parent = node;
        shadow(p);
        return p;
      };
      if (v.kind === "car") {
        part(1.8, 0.7, 4.3, 0.65, 0, paint);
        part(1.6, 0.55, 2.2, 1.27, -0.25, paint);
        part(1.62, 0.42, 2.0, 1.27, -0.25, glassM).scaling.set(1.0, 1, 1.02);
        for (const sx of [-0.6, 0.6]) {
          const l = CreateBox("headlight", { width: 0.35, height: 0.12, depth: 0.05 }, scene);
          l.position.set(sx, 0.75, 2.16);
          l.material = light;
          l.parent = node;
        }
        wheels(node, 1.8, [-1.35, 1.35], 0.33);
      } else if (v.kind === "truck") {
        part(2.3, 2.0, 2.0, 1.4, 2.6, mat(`cab-${v.x}`, COLOR.white));
        part(2.0, 0.6, 0.06, 1.9, 3.62, glassM);
        part(2.4, 2.6, 5.0, 2.0, -0.9, paint);
        part(2.3, 0.3, 7.2, 0.55, 0, mat("chassis", new Color3(0.15, 0.15, 0.15)));
        wheels(node, 2.3, [2.6, -1.5, -2.6], 0.48);
      } else {
        part(2.5, 2.7, 11, 1.75, 0, paint);
        part(2.52, 0.9, 9.5, 2.3, -0.3, glassM);
        part(2.3, 1.1, 0.06, 2.2, 5.51, glassM);
        wheels(node, 2.5, [3.6, -3.4], 0.5);
      }
    }
    // 가로수(도로 옆 참나무·소나무)
    const trunkM = mat("rTrunk", new Color3(0.35, 0.25, 0.16));
    const leafM = mat("rLeaf", new Color3(0.22, 0.42, 0.18));
    const pineM = mat("rPine", new Color3(0.12, 0.3, 0.15));
    for (let k = 0; k < 9; k++) {
      for (const sx of [-1, 1]) {
        const x = sx * 8.5;
        const y = 8 + k * 10;
        if (map.buildings.some((b) => Math.abs(b[0] - x) < b[2] / 2 + 2 && Math.abs(b[1] - y) < b[3] / 2 + 2)) continue;
        if (map.lots.some((l) => Math.abs(l[0] - x) < l[2] / 2 + 2 && Math.abs(l[1] - y) < l[3] / 2 + 2)) continue;
        const pine = (k + (sx > 0 ? 1 : 0)) % 3 === 0;
        const h = pine ? 7 : 6;
        const tr = CreateCylinder("rTrunk", { diameter: 0.3, height: h * 0.5 }, scene);
        tr.position = enu(x, y, h * 0.25);
        tr.material = trunkM;
        tr.parent = this.root;
        const cr = pine
          ? CreateCylinder("rCrown", { diameterTop: 0, diameterBottom: 2.6, height: h * 0.75, tessellation: 8 }, scene)
          : CreateSphere("rCrown", { diameter: 3.2, segments: 8 }, scene);
        cr.position = enu(x, y, pine ? h * 0.6 : h * 0.72);
        cr.material = pine ? pineM : leafM;
        cr.parent = this.root;
        shadow(cr);
      }
    }
    // 보행자(정찰 대상 아님): 걷는 사람·서 있는 사람
    this.walkers = [
      new Person(scene, "ped0", 3, lookOf(1), HEAT_LAYER),
      new Person(scene, "ped1", 2, lookOf(3), HEAT_LAYER),
    ];
    this.walkers[0].root.parent = this.root;
    this.walkers[1].root.parent = this.root;
    this.walkers[1].root.position = enu(-6, 30, 0);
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
    const tol = map.waypoint_alt_tol_m ?? 5;
    const bandM = mat("wpBand", new Color3(0.3, 0.8, 1), 0.4, 0.12);
    bandM.backFaceCulling = false;
    const poleM = mat("wpPole", new Color3(0.9, 0.9, 0.9), 0.5, 0.5);
    map.waypoints.forEach(([x, y, z], i) => {
      const t = CreateTorus(`wp${i}`, { diameter: map.waypoint_radius_m * 2, thickness: 0.3, tessellation: 32 }, scene);
      t.position = enu(x, y, z);
      t.material = this.ringOff;
      t.layerMask = OVERLAY_LAYER;
      t.parent = this.root;
      this.rings.push(t);
      // 지나는 공간(반지름 × 높이 ±tol): 옅은 원기둥, 땅까지 기둥(높이 가늠)
      const band = CreateCylinder(
        `wpBand${i}`,
        { diameter: map.waypoint_radius_m * 2, height: 2 * tol, tessellation: 32, cap: 0 },
        scene,
      );
      band.position = enu(x, y, z);
      band.material = bandM;
      band.layerMask = OVERLAY_LAYER;
      band.isPickable = false;
      band.parent = this.root;
      const pole = CreateCylinder(`wpPole${i}`, { diameter: 0.08, height: z - tol }, scene);
      pole.position = enu(x, y, (z - tol) / 2);
      pole.material = poleM;
      pole.layerMask = OVERLAY_LAYER;
      pole.parent = this.root;
      this.badge(scene, `${i + 1}`, x, y, z + 2.2);
    });
    // 이착륙장(출발·귀환 지점)
    makePad(scene, this.root, map.start[0], map.start[1]);
    this.aim = CreateTorus("reconAim", { diameter: 1.2, thickness: 0.12, tessellation: 24 }, scene);
    this.aim.material = mat("reconAimMat", new Color3(1, 0.9, 0.1), 0.8);
    this.aim.layerMask = OVERLAY_LAYER;
    this.aim.parent = this.root;
    this.aim.setEnabled(false);
    this.setNext(0);
  }

  /** 경로점 번호: 작은 동그란 표(가까이 날 때 시야를 덜 가리게 — 글자 판 대신 번호만) */
  private badge(scene: Scene, text: string, x: number, y: number, z: number) {
    const plane = CreatePlane(`wpNum-${text}`, { width: 1.3, height: 1.3 }, scene);
    plane.position = enu(x, y, z);
    plane.billboardMode = 7;
    plane.layerMask = OVERLAY_LAYER;
    plane.parent = this.root;
    const tex = new DynamicTexture(`wpNumTex-${text}`, { width: 64, height: 64 }, scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = "rgba(20,60,110,0.85)";
    ctx.beginPath();
    ctx.arc(32, 32, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 32, 35);
    tex.update();
    tex.hasAlpha = true;
    const m = new StandardMaterial(`wpNumMat-${text}`, scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.emissiveColor = new Color3(1, 1, 1);
    m.disableLighting = true;
    plane.material = m;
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

  /** 보행자 움직임(보도를 오감) */
  setTime(t: number) {
    const w = this.walkers[0];
    if (w) {
      const s = (t * 0.7) % 80;
      const y = s < 40 ? 10 + s : 90 - s;
      w.root.position = enu(-4.8, y, 0.15);
      w.root.rotation.y = s < 40 ? 0 : Math.PI;
      w.applyPose(t);
    }
    this.walkers[1]?.applyPose(t);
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
