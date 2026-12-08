// 수색 구역 장면: 구역 경계(테이프), 나무, 숨은 실종자(+ 열화상용 열 덩어리), 헷갈리는 물체, 본 곳 지도, 조준점, 정답 표시.
// 지도는 maps/search-*.json(SearchMap). 실종자 자리는 수색을 시작할 때 sim-core가 고른다(setTargets).
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";
import type { SearchGridInfo } from "../sim/protocol";

export interface SearchMap {
  id: string;
  title: string;
  pilot: [number, number];
  start: [number, number];
  area: [number, number][];
  cell_m: number;
  candidates: [number, number][];
  target_count: number;
  trees: [number, number, number, number][];
  detect_range_m: number;
}

/** 열화상 카메라에만 보이는 메시 */
export const HEAT_LAYER = 0x10000000;
/** 바깥 시점에만 보이는 표시(본 곳 지도·조준점): 짐벌 카메라는 이 비트를 빼고 본다 */
export const OVERLAY_LAYER = 0x01000000;

export class SearchField {
  readonly root: TransformNode;
  private people: TransformNode[] = [];
  private flags: Mesh[] = [];
  private aim: Mesh;
  private cover: { mesh: Mesh; tex: RawTexture; px: Uint8Array; info: SearchGridInfo } | null = null;
  private coverVisible = true;
  private mats: Record<string, StandardMaterial> = {};

  constructor(
    private scene: Scene,
    readonly map: SearchMap,
    private shadows?: ShadowGenerator,
  ) {
    this.root = new TransformNode(`search-${map.id}`, scene);
    const mat = (name: string, c: Color3, emissive = 0) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = Color3.Black();
      m.emissiveColor = c.scale(emissive);
      this.mats[name] = m;
      return m;
    };
    const trunk = mat("trunk", new Color3(0.36, 0.25, 0.15));
    const crown = mat("crown", new Color3(0.18, 0.38, 0.16));
    const tape = mat("tape", new Color3(0.95, 0.55, 0.1), 0.3);

    // 구역 경계: 바닥 테이프
    const a = map.area;
    for (let i = 0; i < a.length; i++) {
      const [x0, y0] = a[i];
      const [x1, y1] = a[(i + 1) % a.length];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const t = CreateBox("searchTape", { width: 0.25, height: 0.03, depth: len }, scene);
      t.position = enu((x0 + x1) / 2, (y0 + y1) / 2, 0.02);
      t.rotation.y = Math.atan2(x1 - x0, y1 - y0);
      t.material = tape;
      t.parent = this.root;
    }
    // 나무: 줄기 + 둥근 잎
    for (const [x, y, , h] of map.trees) {
      const tr = CreateCylinder("treeTrunk", { diameter: 0.35, height: h * 0.45 }, scene);
      tr.position = enu(x, y, h * 0.225);
      tr.material = trunk;
      tr.parent = this.root;
      const cr = CreateSphere("treeCrown", { diameter: h * 0.55, segments: 8 }, scene);
      cr.scaling.y = 1.25;
      cr.position = enu(x, y, h * 0.62);
      cr.material = crown;
      cr.parent = this.root;
      shadows?.addShadowCaster(cr, false);
    }
    // 헷갈리는 물체(바위·통나무·옷가지 색 천): 실종자가 아닌 후보 자리 근처
    const rock = mat("rock", new Color3(0.45, 0.44, 0.42));
    const log = mat("log", new Color3(0.42, 0.3, 0.18));
    map.candidates.forEach(([x, y], i) => {
      const k = i % 3;
      const m = CreateBox(
        `decoy${i}`,
        { width: k === 1 ? 1.6 : 0.8, height: 0.35, depth: k === 1 ? 0.35 : 0.7 },
        scene,
      );
      m.position = enu(x + 6, y - 4, 0.17);
      m.rotation.y = i;
      m.material = k === 1 ? log : rock;
      m.parent = this.root;
    });

    // 조준점(화면 가운데가 땅에 닿는 곳)
    this.aim = CreateTorus("searchAim", { diameter: 1.2, thickness: 0.12, tessellation: 24 }, scene);
    this.aim.material = mat("aimMat", new Color3(1, 0.9, 0.1), 0.8);
    this.aim.isPickable = false;
    this.aim.layerMask = OVERLAY_LAYER;
    this.aim.parent = this.root;
    this.aim.setEnabled(false);
  }

  /** 실종자를 둔다(옷 색은 여러 가지). 열화상 카메라용 열 덩어리를 함께 둔다 */
  setTargets(pos: [number, number][]) {
    for (const p of this.people) p.dispose(false, true);
    this.people = [];
    const colors = [new Color3(0.85, 0.15, 0.12), new Color3(0.15, 0.35, 0.85), new Color3(0.9, 0.75, 0.1)];
    pos.forEach(([x, y], i) => {
      const node = new TransformNode(`person${i}`, this.scene);
      node.parent = this.root;
      node.position = enu(x, y, 0);
      node.rotation.y = i * 1.3;
      const cloth = new StandardMaterial(`cloth${i}`, this.scene);
      cloth.diffuseColor = colors[i % colors.length];
      cloth.specularColor = Color3.Black();
      // 누워 있는 사람: 몸통·다리·머리
      const body = CreateBox(`personBody${i}`, { width: 0.45, height: 0.25, depth: 0.7 }, this.scene);
      body.position.set(0, 0.13, 0.1);
      body.material = cloth;
      body.parent = node;
      const legs = CreateBox(`personLegs${i}`, { width: 0.38, height: 0.2, depth: 0.85 }, this.scene);
      legs.position.set(0, 0.1, -0.65);
      legs.material = this.mats["rock"] ?? cloth;
      legs.parent = node;
      const head = CreateSphere(`personHead${i}`, { diameter: 0.24, segments: 8 }, this.scene);
      head.position.set(0, 0.13, 0.6);
      head.material = this.mats["trunk"];
      head.parent = node;
      this.shadows?.addShadowCaster(body, false);
      // 열 덩어리: 열화상 카메라에서만 하얗게
      const heat = CreateSphere(`personHeat${i}`, { diameter: 1.4, segments: 8 }, this.scene);
      heat.scaling.y = 0.4;
      heat.position.set(0, 0.2, 0);
      const hm = new StandardMaterial(`heatMat${i}`, this.scene);
      hm.emissiveColor = new Color3(1, 1, 1);
      hm.disableLighting = true;
      heat.material = hm;
      heat.layerMask = HEAT_LAYER;
      heat.isPickable = false;
      heat.parent = node;
      this.people.push(node);
    });
  }

  /** 조준점 위치(없으면 숨김) */
  setAim(p: [number, number] | null) {
    this.aim.setEnabled(!!p);
    if (p) this.aim.position = enu(p[0], p[1], 0.06);
  }

  /** 정답 보기: 실종자 위에 깃발 */
  reveal(pos: [number, number][] | null) {
    for (const f of this.flags) f.dispose();
    this.flags = [];
    if (!pos) return;
    const m = new StandardMaterial("revealFlag", this.scene);
    m.diffuseColor = new Color3(1, 0.2, 0.6);
    m.emissiveColor = new Color3(0.6, 0.1, 0.3);
    for (const [x, y] of pos) {
      const f = CreateCylinder("revealPole", { diameterTop: 0.6, diameterBottom: 0.05, height: 4 }, this.scene);
      f.position = enu(x, y, 2.2);
      f.material = m;
      f.parent = this.root;
      this.flags.push(f);
    }
  }

  setCoverVisible(on: boolean) {
    this.coverVisible = on;
    this.cover?.mesh.setEnabled(on);
  }

  /** 본 곳 지도: 본 칸을 옅은 파랑으로 */
  updateCover(grid: Uint8Array, info: SearchGridInfo) {
    if (grid.length !== info.nx * info.ny) return;
    if (!this.cover || this.cover.info.nx !== info.nx || this.cover.info.ny !== info.ny) {
      this.cover?.mesh.dispose(false, true);
      const px = new Uint8Array(info.nx * info.ny * 4);
      const tex = RawTexture.CreateRGBATexture(
        px,
        info.nx,
        info.ny,
        this.scene,
        false,
        false,
        Texture.NEAREST_SAMPLINGMODE,
      );
      tex.wrapU = Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      tex.hasAlpha = true;
      const mesh = CreateGround("searchCover", { width: info.nx * info.cell, height: info.ny * info.cell }, this.scene);
      mesh.position = enu(info.x0 + (info.nx * info.cell) / 2, info.y0 + (info.ny * info.cell) / 2, 0.03);
      const m = new StandardMaterial("searchCoverMat", this.scene);
      m.diffuseTexture = tex;
      m.useAlphaFromDiffuseTexture = true;
      m.emissiveColor = new Color3(1, 1, 1);
      m.specularColor = Color3.Black();
      m.disableLighting = true;
      mesh.material = m;
      mesh.isPickable = false;
      mesh.layerMask = OVERLAY_LAYER;
      mesh.parent = this.root;
      mesh.setEnabled(this.coverVisible);
      this.cover = { mesh, tex, px, info };
    }
    const { tex, px } = this.cover;
    for (let k = 0; k < grid.length; k++) {
      const o = k * 4;
      px[o] = 70;
      px[o + 1] = 140;
      px[o + 2] = 255;
      px[o + 3] = grid[k] ? 80 : 0;
    }
    tex.update(px);
  }

  dispose() {
    this.root.dispose(false, true);
    this.people = [];
    this.flags = [];
    this.cover = null;
  }
}
