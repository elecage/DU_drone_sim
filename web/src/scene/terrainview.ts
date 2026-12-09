// 수색 지형 그리기: 높이 격자 → 지면 메시(지형·높이·경사에 따라 색), 수면(밀물이면 오르내림), 소나무·참나무(얇은 인스턴스).
// 높이·나무는 sim-core terrain.rs가 만든 것을 그대로 받아 물리·판정과 똑같은 지형을 그린다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import "@babylonjs/core/Meshes/thinInstanceMesh";

/** wasm search_terrain() */
export interface TerrainInfo {
  kind: "forest" | "coast" | "tidal" | "river" | string;
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  water: { level0: number; rise_mps: number; max_level: number } | null;
  /** [x, y, 밑동, 높이, 수관 반지름, 수관 아래, 종류(0 소나무·1 참나무·2 피해 소나무)] */
  trees: [number, number, number, number, number, number, number][];
  /** 등산로(산림): 4m 간격 점으로 된 선들 */
  trails?: [number, number][][];
}

export const waterLevel = (t: TerrainInfo, time: number) =>
  t.water ? Math.min(t.water.level0 + t.water.rise_mps * Math.max(0, time), t.water.max_level) : -Infinity;

/** 지면 높이(이중 선형 보간, sim-core Terrain::height와 같게) */
export function heightAt(t: TerrainInfo, h: Float32Array, x: number, y: number): number {
  const gx = Math.min(Math.max((x - t.x0) / t.cell, 0), t.nx);
  const gy = Math.min(Math.max((y - t.y0) / t.cell, 0), t.ny);
  const i = Math.min(Math.floor(gx), t.nx - 1);
  const j = Math.min(Math.floor(gy), t.ny - 1);
  const fx = gx - i;
  const fy = gy - j;
  const w = t.nx + 1;
  const at = (a: number, b: number) => h[b * w + a];
  const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
  const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
  return a + (b - a) * fy;
}

/** 지형 종류·높이·경사에 따른 땅 색(r, g, b 0~1) */
function groundColor(kind: string, z: number, slope: number, wl: number, n: number): [number, number, number] {
  const mix = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * Math.min(1, Math.max(0, k)));
  const vary = (c: number[]) =>
    c.map((v) => Math.min(1, Math.max(0, v * (0.92 + 0.16 * n)))) as [number, number, number];
  switch (kind) {
    case "forest":
    case "pest": {
      // 숲 바닥(낙엽·풀), 가파르면 바위
      const floor = [0.27, 0.33, 0.17];
      const rock = [0.45, 0.43, 0.4];
      return vary(mix(floor, rock, (slope - 0.6) * 1.5));
    }
    case "coast": {
      const sand = [0.86, 0.8, 0.62];
      const grass = [0.36, 0.45, 0.24];
      const rock = [0.42, 0.4, 0.38];
      const wet = [0.55, 0.5, 0.4];
      if (z < wl + 0.2) return vary(wet);
      if (slope > 0.7) return vary(rock);
      return vary(mix(sand, grass, (z - wl - 1.2) / 1.5));
    }
    case "tidal": {
      // 갯벌(짙은 회갈색 펄), 제방(풀)
      const mud = [0.36, 0.33, 0.28];
      const dike = [0.42, 0.48, 0.3];
      return vary(mix(mud, dike, (z - (wl > -Infinity ? 0 : 0) + 1.5) / 1.5));
    }
    case "valley": {
      // 계곡: 물가는 자갈·너덜(밝은 회색), 바닥 풀, 비탈은 숲 바닥, 가파르면 바위
      const gravel = [0.58, 0.56, 0.52];
      const grass = [0.36, 0.45, 0.24];
      const floor = [0.27, 0.33, 0.17];
      const rock = [0.45, 0.43, 0.4];
      if (z < wl + 0.5) return vary(gravel);
      if (slope > 0.75) return vary(rock);
      return vary(mix(grass, floor, (z - wl - 1.5) / 3));
    }
    case "reservoir": {
      // 저수지: 물가 진흙·모래, 둘레 풀밭, 산은 숲 바닥
      const mud = [0.55, 0.5, 0.4];
      const grass = [0.38, 0.48, 0.25];
      const floor = [0.27, 0.33, 0.17];
      if (z < wl + 0.35) return vary(mud);
      return vary(mix(grass, floor, (z - wl - 2.5) / 6));
    }
    case "river": {
      const sand = [0.75, 0.7, 0.55];
      const reed = [0.5, 0.55, 0.3];
      const grass = [0.34, 0.46, 0.22];
      if (z < wl + 0.4) return vary(sand);
      return vary(mix(reed, grass, (z - wl - 1.0) / 2.0));
    }
    default:
      return vary([0.4, 0.5, 0.3]);
  }
}

export class TerrainView {
  readonly root: TransformNode;
  private water: Mesh | null = null;

  constructor(
    private scene: Scene,
    readonly info: TerrainInfo,
    readonly h: Float32Array,
  ) {
    this.root = new TransformNode(`terrain-${info.kind}`, scene);
    this.buildGround();
    this.buildWater();
    this.buildTrees();
  }

  height(x: number, y: number) {
    return heightAt(this.info, this.h, x, y);
  }

  private buildGround() {
    const t = this.info;
    const w = t.nx + 1;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const wl = t.water ? t.water.max_level : -Infinity;
    for (let j = 0; j <= t.ny; j++) {
      for (let i = 0; i <= t.nx; i++) {
        const x = t.x0 + i * t.cell;
        const y = t.y0 + j * t.cell;
        const z = this.h[j * w + i];
        // Babylon: x = 동(+x), y = 위, z = 북(+y)
        positions.push(x, z, y);
        const zx = this.h[j * w + Math.min(i + 1, t.nx)] - this.h[j * w + Math.max(i - 1, 0)];
        const zy = this.h[Math.min(j + 1, t.ny) * w + i] - this.h[Math.max(j - 1, 0) * w + i];
        const slope = Math.hypot(zx, zy) / (2 * t.cell);
        const n = Math.sin(x * 0.37 + y * 0.11) * Math.cos(y * 0.29 - x * 0.07) * 0.5 + 0.5;
        const [r, g, b] = groundColor(t.kind, z, slope, wl, n);
        colors.push(r, g, b, 1);
      }
    }
    for (let j = 0; j < t.ny; j++) {
      for (let i = 0; i < t.nx; i++) {
        const a = j * w + i;
        indices.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.colors = colors;
    const mesh = new Mesh("terrainGround", this.scene);
    vd.applyToMesh(mesh);
    const m = new StandardMaterial("terrainMat", this.scene);
    m.specularColor = Color3.Black();
    m.diffuseColor = new Color3(1, 1, 1);
    mesh.material = m;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.parent = this.root;
  }

  private buildWater() {
    if (!this.info.water) return;
    const water = CreateGround("terrainWater", { width: 14000, height: 14000 }, this.scene); // 원경 바다까지
    const m = new StandardMaterial("waterMat", this.scene);
    const deep = this.info.kind === "river" ? new Color3(0.2, 0.33, 0.32) : new Color3(0.13, 0.3, 0.42);
    const tidal = this.info.kind === "tidal" ? new Color3(0.33, 0.36, 0.32) : deep;
    m.diffuseColor = tidal;
    m.specularColor = new Color3(0.35, 0.35, 0.35);
    m.specularPower = 48;
    m.alpha = 0.82;
    water.material = m;
    water.isPickable = false;
    water.parent = this.root;
    this.water = water;
    this.setTime(0);
  }

  /** 밀물: 시각에 맞춰 수면 높이를 바꾼다 */
  setTime(time: number) {
    if (!this.water) return;
    const cx = this.info.x0 + (this.info.nx * this.info.cell) / 2;
    const cy = this.info.y0 + (this.info.ny * this.info.cell) / 2;
    this.water.position.set(cx, waterLevel(this.info, time), cy);
  }

  /** 소나무(원뿔 수관)·참나무(둥근 수관): 종류별 줄기·수관 메시 하나에 얇은 인스턴스로 */
  private buildTrees() {
    const trees = this.info.trees;
    if (!trees.length) return;
    const mat = (name: string, c: Color3) => {
      const m = new StandardMaterial(name, this.scene);
      m.diffuseColor = c;
      m.specularColor = Color3.Black();
      return m;
    };
    const trunk = CreateCylinder(
      "treeTrunkBase",
      { diameterTop: 0.7, diameterBottom: 1, height: 1, tessellation: 6 },
      this.scene,
    );
    trunk.material = mat("trunkMat", new Color3(0.33, 0.24, 0.16));
    const pine = CreateCylinder(
      "pineCrownBase",
      { diameterTop: 0, diameterBottom: 2, height: 1, tessellation: 8 },
      this.scene,
    );
    pine.material = mat("pineMat", new Color3(0.12, 0.27, 0.14));
    // 피해 소나무(재선충병 등): 잎이 붉게 마른 원뿔
    const dead = CreateCylinder(
      "deadPineCrownBase",
      { diameterTop: 0, diameterBottom: 2, height: 1, tessellation: 8 },
      this.scene,
    );
    dead.material = mat("deadPineMat", new Color3(0.58, 0.32, 0.16));
    const oak = CreateSphere("oakCrownBase", { diameter: 2, segments: 6 }, this.scene);
    oak.material = mat("oakMat", new Color3(0.24, 0.4, 0.16));
    const tm: number[] = [];
    const pm: number[] = [];
    const om: number[] = [];
    const dm: number[] = [];
    const push = (arr: number[], s: Vector3, p: Vector3, rotY: number) => {
      Matrix.Compose(s, Quaternion.RotationYawPitchRoll(rotY, 0, 0), p).copyToArray(arr, arr.length);
    };
    for (const [x, y, base, height, cr, cb, kind] of trees) {
      const rot = (x * 13.1 + y * 7.7) % 6.28;
      // 줄기: 밑동부터 수관 안쪽까지
      const th = cb + (height - cb) * 0.3;
      push(tm, new Vector3(0.36, th, 0.36), new Vector3(x, base + th / 2, y), rot);
      if (kind === 0 || kind === 2) {
        // 소나무(2 = 피해목): 수관 아래부터 꼭대기까지 원뿔(층이 지게 두 겹)
        const ch = height - cb;
        const arr = kind === 2 ? dm : pm;
        push(arr, new Vector3(cr, ch * 0.65, cr), new Vector3(x, base + cb + ch * 0.32, y), rot);
        push(arr, new Vector3(cr * 0.7, ch * 0.55, cr * 0.7), new Vector3(x, base + cb + ch * 0.72, y), rot + 0.5);
      } else {
        const ch = height - cb;
        push(om, new Vector3(cr, ch * 0.55, cr), new Vector3(x, base + cb + ch * 0.5, y), rot);
      }
    }
    const apply = (mesh: Mesh, m: number[]) => {
      if (!m.length) {
        mesh.dispose();
        return;
      }
      mesh.thinInstanceSetBuffer("matrix", new Float32Array(m), 16, true);
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.alwaysSelectAsActiveMesh = true;
    };
    apply(trunk, tm);
    apply(pine, pm);
    apply(oak, om);
    apply(dead, dm);
  }

  dispose() {
    this.root.dispose(false, true);
  }
}

/** 지면(물이면 최고 수면)과 근처 나무 꼭대기 중 높은 것: 데모 비행 높이를 정할 때 */
export function topSampler(t: TerrainInfo, h: Float32Array): (x: number, y: number) => number {
  const cell = 8;
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number) => i * 100003 + j;
  t.trees.forEach((tr, k) => {
    const i = Math.floor(tr[0] / cell);
    const j = Math.floor(tr[1] / cell);
    const g = grid.get(key(i, j));
    if (g) g.push(k);
    else grid.set(key(i, j), [k]);
  });
  const wl = t.water ? t.water.max_level : -Infinity;
  return (x, y) => {
    let top = Math.max(heightAt(t, h, x, y), wl);
    const i0 = Math.floor(x / cell);
    const j0 = Math.floor(y / cell);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++)
        for (const k of grid.get(key(i, j)) ?? []) {
          const tr = t.trees[k];
          if (Math.hypot(tr[0] - x, tr[1] - y) < tr[4] + 3) top = Math.max(top, tr[2] + tr[3]);
        }
    return top;
  };
}
