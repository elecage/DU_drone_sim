// 시설물 점검 장면: 교량(바닥판·거더·교각·교대, 아래 하천) 또는 고층건물(창문 격자 외벽), 결함 자국(균열·박리·철근 노출·백태·누수),
// 찾은 결함 표시, 조준점. 지도는 maps/inspect-*.json, 결함 자리·종류는 sim-core inspect.rs가 고른 것을 받는다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";
import { makePad } from "./pad";
import { OVERLAY_LAYER } from "./searchfield";
import { buildBridge } from "./bridgemodel";
import { buildTower } from "./towermodel";
import { buildOffice, buildShop } from "./buildingmodels";

export interface InspectDefect {
  id: string;
  kind: string;
  pos: [number, number, number];
  normal: [number, number, number];
  width_mm: number;
  member: string;
}

export interface InspectMap {
  id: string;
  title: string;
  kind: "bridge" | "tower";
  notes?: string[];
  pilot: [number, number];
  start: [number, number];
  /** [x, y, 가로, 세로, 아래 z, 위 z] */
  structures: [number, number, number, number, number, number][];
  /** structures 상자마다 부재 종류(교량 화면 모양·재질용: deck·parapet·girder·pier·coping·abutment …) */
  parts?: string[];
  /** 케이블(주케이블·행어·사장 케이블) [x0, y0, z0, x1, y1, z1, 반지름] */
  cables?: [number, number, number, number, number, number, number][];
  /** 모양: 교량 psc·suspension·cablestayed, 건물 apartment(없음)·office·shop */
  model?: string;
  /** 하천 [가운데 x, 폭](교량, 없으면 [0, 64]) */
  river?: [number, number];
  defects: InspectDefect[];
  count?: number;
  members: string[];
  battery_wh: number;
  reserve_pct?: number;
  min_standoff_m?: number;
}

/** 결함 자국 크기(m): 가로, 세로 */
const DECAL_SIZE: Record<string, [number, number]> = {
  crack: [0.9, 0.5],
  spall: [0.6, 0.45],
  rebar: [0.8, 0.4],
  efflor: [1.0, 0.8],
  leak: [0.6, 1.4],
  corrosion: [0.8, 0.6],
  sealant: [0.25, 1.4],
  sheath: [0.5, 0.5],
  clamp: [0.5, 0.5],
};

/** 결함 자국 그림(투명 바탕). 균열은 폭에 따라 선 굵기가 달라진다 */
function decalTexture(scene: Scene, kind: string, widthMm: number, seed: number): DynamicTexture {
  const S = 256;
  const tex = new DynamicTexture(`defect-${kind}`, { width: S, height: S }, scene, true);
  tex.hasAlpha = true;
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  g.clearRect(0, 0, S, S);
  let s = seed * 9301 + 49297;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  if (kind === "crack") {
    g.strokeStyle = "rgba(20,18,16,0.95)";
    g.lineWidth = Math.max(1, Math.min(7, widthMm * 5));
    g.lineCap = "round";
    g.beginPath();
    let x = 10;
    let y = S / 2 + (rnd() - 0.5) * 40;
    g.moveTo(x, y);
    while (x < S - 10) {
      x += 10 + rnd() * 14;
      y += (rnd() - 0.5) * 34;
      g.lineTo(x, Math.min(S - 10, Math.max(10, y)));
    }
    g.stroke();
    // 가지 균열
    g.lineWidth = Math.max(1, g.lineWidth * 0.5);
    g.beginPath();
    g.moveTo(S * 0.45, S / 2);
    g.lineTo(S * 0.55, S * 0.2 + rnd() * 30);
    g.stroke();
  } else if (kind === "spall") {
    // 떨어져 나간 자리: 거친 회색 구멍과 짙은 가장자리
    g.fillStyle = "rgba(95,92,88,0.95)";
    g.beginPath();
    for (let k = 0; k <= 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const r = S * (0.32 + rnd() * 0.12);
      g.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r * 0.8);
    }
    g.fill();
    g.strokeStyle = "rgba(40,38,36,0.9)";
    g.lineWidth = 5;
    g.stroke();
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(${60 + rnd() * 60},${60 + rnd() * 55},${55 + rnd() * 50},0.9)`;
      g.fillRect(S * 0.25 + rnd() * S * 0.5, S * 0.3 + rnd() * S * 0.4, 6, 6);
    }
  } else if (kind === "rebar") {
    // 철근 노출: 녹슨 철근 두 줄과 녹물 자국
    g.fillStyle = "rgba(100,95,90,0.9)";
    g.fillRect(S * 0.08, S * 0.3, S * 0.84, S * 0.4);
    g.strokeStyle = "rgba(140,60,20,1)";
    g.lineWidth = 12;
    for (const y of [0.42, 0.58]) {
      g.beginPath();
      g.moveTo(S * 0.1, S * y);
      g.lineTo(S * 0.9, S * y);
      g.stroke();
    }
    g.fillStyle = "rgba(150,70,25,0.45)";
    for (let k = 0; k < 6; k++) g.fillRect(S * (0.15 + k * 0.13), S * 0.68, 8, S * 0.25 * rnd() + 10);
  } else if (kind === "efflor") {
    // 백태(백화): 균열을 따라 흘러내린 흰 결정
    for (let k = 0; k < 90; k++) {
      g.fillStyle = `rgba(245,245,240,${0.35 + rnd() * 0.5})`;
      const x = S * 0.2 + rnd() * S * 0.6;
      g.fillRect(x, S * 0.2 + rnd() * S * 0.2, 5 + rnd() * 6, 10 + rnd() * S * 0.5);
    }
  } else if (kind === "corrosion") {
    // 부식: 도장이 들뜬 자리의 붉은 녹, 아래로 흘러내린 녹물
    for (let k = 0; k < 26; k++) {
      const x = S * (0.2 + rnd() * 0.6);
      const y = S * (0.25 + rnd() * 0.35);
      const r = S * (0.03 + rnd() * 0.07);
      g.fillStyle = `rgba(${120 + rnd() * 50},${45 + rnd() * 30},${15 + rnd() * 15},${0.7 + rnd() * 0.3})`;
      g.beginPath();
      g.ellipse(x, y, r, r * (0.6 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "rgba(140,62,22,0.4)";
    for (let k = 0; k < 6; k++) g.fillRect(S * (0.25 + rnd() * 0.5), S * 0.55, 5, S * (0.15 + rnd() * 0.3));
  } else if (kind === "sheath") {
    // 케이블 보호관(HDPE) 손상: 찢어진 자리로 드러난 검은 속과 은색 소선 다발, 너덜한 가장자리(둘레 거의 전체에)
    for (let k = 0; k < 3; k++) {
      const x0 = S * (0.05 + k * 0.32);
      const w = S * (0.18 + rnd() * 0.08);
      const y0 = S * (0.3 + rnd() * 0.1);
      const h = S * (0.3 + rnd() * 0.15);
      g.fillStyle = "rgba(22,22,24,0.95)";
      g.beginPath();
      g.moveTo(x0, y0);
      for (let i = 0; i <= 8; i++) g.lineTo(x0 + (w * i) / 8, y0 + (rnd() - 0.5) * 14);
      for (let i = 8; i >= 0; i--) g.lineTo(x0 + (w * i) / 8, y0 + h + (rnd() - 0.5) * 14);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(190,195,200,0.9)";
      g.lineWidth = 2;
      for (let yy = y0 + 6; yy < y0 + h - 4; yy += 7) {
        g.beginPath();
        g.moveTo(x0 + 3, yy + (rnd() - 0.5) * 2);
        g.lineTo(x0 + w - 3, yy + (rnd() - 0.5) * 2);
        g.stroke();
      }
    }
  } else if (kind === "clamp") {
    // 밴드·정착구 볼트 풀림: 볼트 둘레 녹물 줄기와 벌어진 이음 틈(둘레 전체)
    g.fillStyle = "rgba(25,22,20,0.95)";
    g.fillRect(0, S * 0.47, S, S * 0.06);
    for (let k = 0; k < 10; k++) {
      g.fillStyle = `rgba(${130 + rnd() * 40},${55 + rnd() * 25},${18 + rnd() * 10},0.85)`;
      const x = rnd() * S;
      g.fillRect(x, S * 0.5, 4 + rnd() * 5, S * (0.15 + rnd() * 0.35));
    }
  } else if (kind === "sealant") {
    // 실런트 열화: 유리 둘레 틈(세로 줄)의 마감재가 갈라지고 떨어져 나간 자리
    g.fillStyle = "rgba(30,30,32,0.95)";
    g.fillRect(S * 0.44, S * 0.02, S * 0.12, S * 0.96);
    g.fillStyle = "rgba(200,200,195,0.95)";
    for (let y = 0.04; y < 0.95; y += 0.08 + rnd() * 0.08) {
      if (rnd() < 0.45) continue; // 떨어져 나간 곳
      g.fillRect(S * 0.45, S * y, S * 0.1, S * (0.03 + rnd() * 0.05));
    }
  } else {
    // 누수 흔적: 위에서 아래로 번진 짙은 얼룩
    const grd = g.createLinearGradient(0, 0, 0, S);
    grd.addColorStop(0, "rgba(45,50,48,0.85)");
    grd.addColorStop(1, "rgba(45,50,48,0)");
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(S / 2, S * 0.45, S * 0.3, S * 0.45, 0, 0, Math.PI * 2);
    g.fill();
  }
  tex.update();
  return tex;
}

function concreteTexture(scene: Scene, name: string, windows: boolean): DynamicTexture {
  const W = 512;
  const tex = new DynamicTexture(name, { width: W, height: W }, scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = "#b9b5ac";
  g.fillRect(0, 0, W, W);
  for (let k = 0; k < 1600; k++) {
    const v = 160 + Math.random() * 40;
    g.fillStyle = `rgba(${v},${v - 4},${v - 10},0.25)`;
    g.fillRect(Math.random() * W, Math.random() * W, 3, 3);
  }
  if (windows) {
    // 한 칸 = 한 층(3m) × 3m: 창과 발코니 난간
    const n = 8;
    const c = W / n;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        g.fillStyle = "#3d4f5e";
        g.fillRect(i * c + c * 0.18, j * c + c * 0.2, c * 0.64, c * 0.5);
        g.fillStyle = "#d8d5cf";
        g.fillRect(i * c + c * 0.1, j * c + c * 0.72, c * 0.8, c * 0.06);
      }
  } else {
    // 거푸집 이음 줄
    g.strokeStyle = "rgba(120,116,108,0.6)";
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.moveTo((k * W) / 4, 0);
      g.lineTo((k * W) / 4, W);
      g.stroke();
    }
  }
  tex.update();
  return tex;
}

export class InspectField {
  readonly root: TransformNode;
  private decals: Mesh[] = [];
  private found: Mesh[] = [];
  private aimMark: Mesh;
  private concrete: StandardMaterial;

  constructor(
    private scene: Scene,
    readonly map: InspectMap,
    shadows: ShadowGenerator | null,
  ) {
    this.root = new TransformNode(`inspect-${map.id}`, scene);
    this.concrete = new StandardMaterial("inspectConcrete", scene);
    const ct = concreteTexture(scene, "concreteTex", false);
    ct.uScale = 2;
    ct.vScale = 1;
    this.concrete.diffuseTexture = ct;
    this.concrete.specularColor = new Color3(0.05, 0.05, 0.05);

    // 하천(교량 아래, 남북으로 흐름) — 물리는 없는 그림(땅 높이 0 그대로)
    const [riverX, riverW] = map.river ?? [0, 64];
    if (map.kind === "bridge") {
      const water = CreateGround("inspectRiver", { width: riverW, height: 400 }, scene);
      water.position = enu(riverX, 40, 0.02);
      const wm = new StandardMaterial("inspectRiverMat", scene);
      wm.diffuseColor = new Color3(0.2, 0.33, 0.38);
      wm.specularColor = new Color3(0.3, 0.3, 0.3);
      water.material = wm;
      water.parent = this.root;
    }
    // 교량: 부재별 모양(I형 거더·둥근 머리 교각·방호벽·포장·받침 …)으로
    if (map.kind === "bridge" && map.parts)
      buildBridge(scene, this.root, map.structures, map.parts, shadows, map.cables ?? [], [riverX, riverW]);
    // 건물: 아파트(층 띠·창·실외기실·동 번호)·사무용 빌딩(유리 커튼월)·상가(간판)
    else if (map.kind === "tower" && map.parts) {
      if (map.model === "office") buildOffice(scene, this.root, map.structures, map.parts, shadows);
      else if (map.model === "shop") buildShop(scene, this.root, map.structures, map.parts, shadows);
      else buildTower(scene, this.root, map.structures, map.parts, shadows);
    } else
      for (const [x, y, w, d, z0, z1] of map.structures) {
        const b = CreateBox("inspectPart", { width: w, depth: d, height: z1 - z0 }, scene);
        b.position = enu(x, y, (z0 + z1) / 2);
        // 고층건물 외벽은 층마다 창문(한 칸 3m)
        if (map.kind === "tower") {
          const m = new StandardMaterial("inspectFacadeBox", scene);
          const t = concreteTexture(scene, "facadeTex", true);
          // 한 칸 = 3m(한 층): 8칸 그림이 24m를 덮는다
          t.uScale = Math.max(w, d) / 24;
          t.vScale = (z1 - z0) / 24;
          m.diffuseTexture = t;
          m.specularColor = new Color3(0.08, 0.08, 0.08);
          b.material = m;
        } else b.material = this.concrete;
        b.parent = this.root;
        b.receiveShadows = true;
        shadows?.addShadowCaster(b);
      }
    makePad(scene, this.root, map.start[0], map.start[1]);

    this.aimMark = CreateSphere("inspectAim", { diameter: 0.25, segments: 8 }, scene);
    const am = new StandardMaterial("inspectAimMat", scene);
    am.emissiveColor = new Color3(1, 0.85, 0.1);
    am.disableLighting = true;
    this.aimMark.material = am;
    this.aimMark.layerMask = OVERLAY_LAYER;
    this.aimMark.isVisible = false;
    this.aimMark.parent = this.root;
  }

  /** 이번 점검에 고른 결함 자국을 그린다(점검마다 바뀜) */
  setDefects(defects: InspectDefect[]) {
    for (const m of this.decals) m.dispose(false, true);
    this.decals = [];
    defects.forEach((d, k) => {
      const onCable = this.cableAt(d.pos);
      if (onCable) {
        this.decals.push(...this.cableDefect(d, k, onCable));
        return;
      }
      const [w, h] = DECAL_SIZE[d.kind] ?? [0.6, 0.6];
      const p = CreatePlane(`defect-${d.id}`, { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      const n = enu(d.normal[0], d.normal[1], d.normal[2]);
      p.position = enu(d.pos[0], d.pos[1], d.pos[2]).add(n.scale(0.015));
      // 평면의 앞(-Z)이 면 바깥을 보게
      p.lookAt(p.position.subtract(n));
      const m = new StandardMaterial(`defectMat-${d.id}`, this.scene);
      m.diffuseTexture = decalTexture(this.scene, d.kind, d.width_mm, k + 1);
      m.useAlphaFromDiffuseTexture = true;
      m.specularColor = new Color3(0, 0, 0);
      // 붙은 부재와 같은 밝기(교량 콘크리트는 그늘에서도 보이게 약한 자체 밝기): 흰 백태가 바닥판 밑에서 검게 보이지 않게
      if (this.map.kind === "bridge") m.emissiveColor = new Color3(0.16, 0.16, 0.15);
      m.zOffset = -2;
      p.material = m;
      p.parent = this.root;
      this.decals.push(p);
    });
  }

  /** 결함 자리가 어느 케이블 겉면인지(축에서 반지름만큼 떨어진 점) */
  private cableAt(p: [number, number, number]) {
    for (const c of this.map.cables ?? []) {
      const ab = [c[3] - c[0], c[4] - c[1], c[5] - c[2]];
      const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
      const t = Math.max(0, Math.min(1, ((p[0] - c[0]) * ab[0] + (p[1] - c[1]) * ab[1] + (p[2] - c[2]) * ab[2]) / l2));
      const q = [c[0] + ab[0] * t, c[1] + ab[1] * t, c[2] + ab[2] * t];
      if (Math.abs(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) - c[6]) < 0.03) return { c, t, axis: q };
    }
    return null;
  }

  /** 케이블 결함: 케이블을 감싸는 슬리브에 그린다(보호관 찢김·부식), 볼트 풀림은 밴드·소켓에 녹물과 튀어나온 볼트 */
  private cableDefect(
    d: InspectDefect,
    k: number,
    { c, axis }: { c: [number, number, number, number, number, number, number]; axis: number[] },
  ): Mesh[] {
    const out: Mesh[] = [];
    const dir = enu(c[3] - c[0], c[4] - c[1], c[5] - c[2]).normalize();
    const q = new Quaternion();
    Quaternion.FromUnitVectorsToRef(new Vector3(0, 1, 0), dir, q);
    const at = enu(axis[0], axis[1], axis[2]);
    // 밴드·소켓 위(볼트 풀림)는 그 쇠 덮개 바깥, 나머지는 케이블 겉면 바로 바깥
    const clamp = d.kind === "clamp";
    const r = c[6] + (clamp ? (c[6] < 0.1 ? 0.09 : 0.13) : 0.012);
    const sl = CreateCylinder(
      `defect-${d.id}`,
      { diameter: 2 * r, height: clamp ? 0.55 : 0.7, tessellation: 16 },
      this.scene,
    );
    sl.position = at;
    sl.rotationQuaternion = q;
    const m = new StandardMaterial(`defectMat-${d.id}`, this.scene);
    m.diffuseTexture = decalTexture(this.scene, d.kind, d.width_mm, k + 1);
    m.useAlphaFromDiffuseTexture = true;
    m.specularColor = new Color3(0, 0, 0);
    m.emissiveColor = new Color3(0.16, 0.16, 0.15);
    m.zOffset = -2;
    sl.material = m;
    sl.parent = this.root;
    out.push(sl);
    if (clamp) {
      // 풀려 튀어나온 볼트 하나(나머지보다 길고 녹슨 색), 법선 쪽에
      const n = enu(d.normal[0], d.normal[1], d.normal[2]);
      const bolt = CreateCylinder(`defectBolt-${d.id}`, { diameter: 0.06, height: 0.26, tessellation: 8 }, this.scene);
      bolt.position = at.add(n.scale(r + 0.1));
      const qb = new Quaternion();
      Quaternion.FromUnitVectorsToRef(new Vector3(0, 1, 0), n, qb);
      bolt.rotationQuaternion = qb;
      const bm = new StandardMaterial(`defectBoltMat-${d.id}`, this.scene);
      bm.diffuseColor = new Color3(0.5, 0.25, 0.1);
      bm.specularColor = new Color3(0.1, 0.1, 0.1);
      bolt.material = bm;
      bolt.parent = this.root;
      out.push(bolt);
    }
    return out;
  }

  /** 찾은 결함에 초록 고리(조종 화면에만) */
  private foundKey = "";
  setFound(defects: InspectDefect[], found: boolean[]) {
    // 찾은 목록이 바뀔 때만 다시 그린다(0.3초마다 오는 결과마다 만들지 않게)
    const key = defects.map((d, k) => `${d.id}:${found[k] ? 1 : 0}`).join(",");
    if (key === this.foundKey) return;
    this.foundKey = key;
    for (const m of this.found) m.dispose(false, true);
    this.found = [];
    defects.forEach((d, k) => {
      if (!found[k]) return;
      const r = CreateTorus("inspectFound", { diameter: 1.1, thickness: 0.06, tessellation: 24 }, this.scene);
      const n = enu(d.normal[0], d.normal[1], d.normal[2]);
      r.position = enu(d.pos[0], d.pos[1], d.pos[2]).add(n.scale(0.05));
      // 고리 축(Y)이 면의 법선과 같게
      const up = new Vector3(0, 1, 0);
      const axis = Vector3.Cross(up, n);
      const ang = Math.acos(Math.min(1, Math.max(-1, Vector3.Dot(up, n))));
      if (axis.length() > 1e-6) r.rotate(axis.normalize(), ang);
      else if (ang > 1) r.rotation.x = Math.PI;
      const m = new StandardMaterial("inspectFoundMat", this.scene);
      m.emissiveColor = new Color3(0.2, 0.95, 0.4);
      m.disableLighting = true;
      r.material = m;
      r.layerMask = OVERLAY_LAYER;
      r.parent = this.root;
      this.found.push(r);
    });
  }

  /** 짐벌 조준점(구조물 면에 닿은 곳). 없으면 숨김 */
  setAim(p: [number, number, number] | null | undefined) {
    this.aimMark.isVisible = !!p;
    if (p) this.aimMark.position = enu(p[0], p[1], p[2]);
  }

  dispose() {
    this.root.dispose(false, true);
  }
}
