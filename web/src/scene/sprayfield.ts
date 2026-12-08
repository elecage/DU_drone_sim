// 방제 연습장 장면: 논(벼)·논둑·농로·이착륙장·시설하우스, 살포량 지도(히트맵), 분무 모양.
// 산림 방제(지도에 terrain)면 지형(산비탈·소나무림)을 그리고, 임도·밭·마을·양봉장·소계곡·등산로·경계 깃발을
// 지형 위에 얹고, 살포량 지도는 임분 수관 높이를 따라 깐다(setTerrain).
// 지도 데이터는 maps/*.json(SprayMap). 좌표는 ENU(m)이고 enu()로 Babylon 좌표로 바꾼다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Mesh as BMesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { enu } from "./course";
import { makePad } from "./pad";
import { Person, lookOf } from "./person";
import { insidePoly } from "../spray/site";
import { TerrainView, heightAt, type TerrainInfo } from "./terrainview";

export interface SprayMapField {
  id: string;
  name: string;
  crop?: string;
  crop_height_m: number;
  polygon: [number, number][];
}
export interface SprayMapZone {
  id: string;
  name: string;
  kind: string;
  polygon: [number, number][];
}
export interface SprayMap {
  id: string;
  title: string;
  pilot: [number, number];
  pad: [number, number];
  windsock?: [number, number];
  cell_m: number;
  margin_m: number;
  fields: SprayMapField[];
  zones: SprayMapZone[];
  /** 산림 방제: 지형 설정(sim-core TerrainSpec). 있으면 지형을 그린다 */
  terrain?: unknown;
  /** 자동 비행 안전 고도(스키드, m): 이착륙장 오가며 나무 위로 날 높이 */
  safe_alt_m?: number;
}
/** 살포량 격자 정보(sim-core spray::Grid) */
export interface SprayGridInfo {
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
}

const bbox = (poly: [number, number][]) => {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

export class SprayField {
  readonly root: TransformNode;
  private heat: { mesh: Mesh; tex: RawTexture; px: Uint8Array; info: SprayGridInfo } | null = null;
  private mist: Mesh;
  /** 바람에 날리는 작은 물방울(비산): 기체 아래에서 나와 바람 따라 흘러간다 */
  private drift: ParticleSystem;
  private driftAt = new Vector3();
  private heatVisible = true;
  private terrain: TerrainView | null = null;
  private intruder: Person | null = null;
  private lastHeat: { grid: Float32Array; info: SprayGridInfo; target: number; cropTop: number } | null = null;

  constructor(
    private scene: Scene,
    readonly map: SprayMap,
    shadows?: ShadowGenerator,
  ) {
    this.root = new TransformNode(`spray-${map.id}`, scene);
    const mat = (name: string, c: Color3, alpha = 1) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = Color3.Black();
      m.alpha = alpha;
      return m;
    };

    // 산림 방제는 지형을 받은 뒤(setTerrain) 그린다. 여기서는 분무 모양만
    const flat = !map.terrain;
    // 논: 작물(벼) 높이만큼 올라온 상자, 윗면은 포기 줄무늬
    const rice = this.riceMaterial();
    const levee = mat("levee", new Color3(0.42, 0.5, 0.28));
    for (const f of flat ? map.fields : []) {
      const b = bbox(f.polygon);
      const w = b.x1 - b.x0;
      const l = b.y1 - b.y0;
      const h = Math.max(0.05, f.crop_height_m);
      const crop = CreateBox(`crop-${f.id}`, { width: w, depth: l, height: h }, scene);
      crop.position = enu((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, h / 2);
      const m = rice.clone(`rice-${f.id}`);
      (m.diffuseTexture as Texture).uScale = w / 4;
      (m.diffuseTexture as Texture).vScale = l / 4;
      crop.material = m;
      crop.receiveShadows = true;
      crop.parent = this.root;
      // 논둑: 둘레 0.5m 폭, 0.3m 높이
      const lw = 0.5;
      for (const [cx, cy, sx, sy] of [
        [(b.x0 + b.x1) / 2, b.y0 - lw / 2, w + 2 * lw, lw],
        [(b.x0 + b.x1) / 2, b.y1 + lw / 2, w + 2 * lw, lw],
        [b.x0 - lw / 2, (b.y0 + b.y1) / 2, lw, l],
        [b.x1 + lw / 2, (b.y0 + b.y1) / 2, lw, l],
      ] as const) {
        const d = CreateBox("levee", { width: sx, depth: sy, height: 0.3 }, scene);
        d.position = enu(cx, cy, 0.15);
        d.material = levee;
        d.receiveShadows = true;
        d.parent = this.root;
      }
      // 농로: 논 아래쪽(조종자 쪽)에 4m 폭 자갈길
      const road = CreateGround("farmRoad", { width: w + 30, height: 4 }, scene);
      road.position = enu((b.x0 + b.x1) / 2, b.y0 - lw - 2.2, 0.012);
      road.material = mat("road", new Color3(0.62, 0.58, 0.5));
      road.receiveShadows = true;
      road.parent = this.root;
    }

    if (flat) this.buildMarks(shadows);

    // 분무: 기체 아래로 퍼지는 반투명 원뿔(살포 중에만)
    this.mist = CreateCylinder(
      "sprayMist",
      { diameterTop: 0.6, diameterBottom: 1, height: 1, tessellation: 24 },
      scene,
    );
    const mm = mat("mistMat", new Color3(0.9, 0.95, 1), 0.22);
    mm.emissiveColor = new Color3(0.5, 0.55, 0.6);
    mm.backFaceCulling = false;
    this.mist.material = mm;
    this.mist.isPickable = false;
    this.mist.setEnabled(false);
    this.mist.parent = this.root;

    // 비산 입자: 둥글고 가장자리가 흐린 점
    const dot = new DynamicTexture("driftDot", { width: 32, height: 32 }, scene, false);
    const c = dot.getContext() as unknown as CanvasRenderingContext2D;
    const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(240,248,255,0.9)");
    g.addColorStop(1, "rgba(240,248,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
    dot.update();
    dot.hasAlpha = true;
    const ps = new ParticleSystem("sprayDrift", 1500, scene);
    ps.particleTexture = dot;
    ps.emitter = this.driftAt;
    ps.minLifeTime = 1.5;
    ps.maxLifeTime = 3.5;
    ps.minSize = 0.12;
    ps.maxSize = 0.35;
    ps.color1 = new Color4(0.92, 0.96, 1, 0.35);
    ps.color2 = new Color4(0.92, 0.96, 1, 0.2);
    ps.colorDead = new Color4(0.92, 0.96, 1, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.emitRate = 0;
    ps.start();
    this.drift = ps;
  }

  private mat(name: string, c: Color3, alpha = 1) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = c;
    m.specularColor = Color3.Black();
    m.alpha = alpha;
    return m;
  }

  /** 이착륙장·조종자 자리·민감 구역(평지) */
  private buildMarks(shadows?: ShadowGenerator, z = (_x: number, _y: number) => 0) {
    const { scene, map } = this;
    const mat = (name: string, c: Color3, alpha = 1) => this.mat(name, c, alpha);
    // 이착륙장(H) 2m, 조종자 자리 표시
    makePad(scene, this.root, map.pad[0], map.pad[1], z(map.pad[0], map.pad[1]));
    const pm = CreateGround("sprayPilot", { width: 1, height: 1 }, scene);
    pm.position = enu(map.pilot[0], map.pilot[1], z(map.pilot[0], map.pilot[1]) + 0.03);
    pm.material = mat("sprayPilotMat", new Color3(0.2, 0.4, 0.85));
    pm.parent = this.root;

    if (map.terrain) return;
    // 민감 구역: 시설하우스는 반투명 비닐 터널(길이 방향 = 긴 쪽)
    for (const z of map.zones) {
      const b = bbox(z.polygon);
      const w = b.x1 - b.x0;
      const l = b.y1 - b.y0;
      if (z.kind === "greenhouse") {
        const alongY = l >= w;
        const span = alongY ? w : l;
        const len = alongY ? l : w;
        const tunnel = CreateCylinder(
          `gh-${z.id}`,
          { diameter: span, height: len, arc: 0.5, tessellation: 24, enclose: true },
          scene,
        );
        tunnel.rotation.z = Math.PI / 2;
        if (alongY) tunnel.rotation.y = Math.PI / 2;
        tunnel.scaling.x = 1;
        tunnel.position = enu((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0);
        const film = mat(`film-${z.id}`, new Color3(0.92, 0.95, 0.96), 0.55);
        film.backFaceCulling = false;
        tunnel.material = film;
        tunnel.parent = this.root;
        shadows?.addShadowCaster(tunnel, false);
      } else {
        const g = CreateGround(`zone-${z.id}`, { width: w, height: l }, scene);
        g.position = enu((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0.02);
        g.material = mat(`zonem-${z.id}`, new Color3(0.75, 0.6, 0.3), 0.6);
        g.parent = this.root;
      }
    }
  }

  private riceMaterial() {
    // 벼 포기 줄: 4m 타일에 30cm 간격 줄무늬(살포 줄 간격을 가늠하는 데 도움)
    const tex = new DynamicTexture("riceTex", { width: 256, height: 256 }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "#5f9a3a";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#4e8530";
    for (let i = 0; i < 256; i += 19) ctx.fillRect(i, 0, 7, 256);
    tex.update();
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    const m = new StandardMaterial("rice", this.scene);
    m.diffuseTexture = tex;
    m.specularColor = Color3.Black();
    return m;
  }

  /** 방제 심화: 논으로 들어오는 사람(자동 비행 감시 연습). null이면 치운다 */
  showIntruder(at: [number, number] | null) {
    this.intruder?.dispose();
    this.intruder = null;
    if (!at) return;
    const p = new Person(this.scene, "intruder", 2, lookOf(2), 0x10000000);
    p.root.position = enu(at[0], at[1], this.ground(at[0], at[1]));
    p.root.rotation.y = Math.PI;
    p.applyPose(0);
    p.root.parent = this.root;
    this.intruder = p;
  }

  /** 지면 높이(지형이 없으면 0) */
  ground(x: number, y: number) {
    return this.terrain ? this.terrain.height(x, y) : 0;
  }

  /** 산림 방제: 지형(산비탈·나무)을 받아 그리고, 그 위에 임도·민감 구역·이착륙장·경계 깃발을 얹는다 */
  setTerrain(info: TerrainInfo, heights: Float32Array) {
    if (!this.map.terrain || this.terrain) return;
    this.terrain = new TerrainView(this.scene, info, heights);
    this.terrain.root.parent = this.root;
    const g = (x: number, y: number) => heightAt(info, heights, x, y);
    // 임도: 동서로 지나는 8m 폭 흙길(이착륙장·조종자 자리)
    const x0 = info.x0;
    const x1 = info.x0 + info.nx * info.cell;
    this.drape(
      "forestRoad",
      [
        [x0, -4],
        [x1, -4],
        [x1, 4],
        [x0, 4],
      ],
      new Color3(0.6, 0.55, 0.45),
      0.05,
    );
    const look: Record<string, Color3> = {
      crop: new Color3(0.45, 0.55, 0.25),
      apiary: new Color3(0.62, 0.6, 0.42),
      house: new Color3(0.55, 0.53, 0.5),
      water: new Color3(0.25, 0.42, 0.55),
      trail: new Color3(0.66, 0.58, 0.42),
    };
    for (const z of this.map.zones)
      this.drape(`zone-${z.id}`, z.polygon, look[z.kind] ?? new Color3(0.7, 0.6, 0.35), 0.08);
    this.buildVillage(g);
    this.buildMarks(undefined, g);
    this.buildFlags(g);
    if (this.lastHeat) {
      const h = this.lastHeat;
      this.heat?.mesh.dispose(false, true);
      this.heat = null;
      this.updateHeat(h.grid, h.info, h.target, h.cropTop);
    }
  }

  /** 다각형을 지형 위에 얇게 깐다(2m 격자로 잘라 칸 가운데가 안에 있는 칸만) */
  private drape(name: string, poly: [number, number][], color: Color3, lift: number) {
    const b = bbox(poly);
    const step = 2;
    const nx = Math.max(1, Math.ceil((b.x1 - b.x0) / step));
    const ny = Math.max(1, Math.ceil((b.y1 - b.y0) / step));
    const positions: number[] = [];
    const indices: number[] = [];
    const w = nx + 1;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const x = Math.min(b.x1, b.x0 + i * step);
        const y = Math.min(b.y1, b.y0 + j * step);
        positions.push(x, this.ground(x, y) + lift, y);
      }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const cx = b.x0 + (i + 0.5) * step;
        const cy = b.y0 + (j + 0.5) * step;
        if (!insidePoly(poly, cx, cy)) continue;
        const a = j * w + i;
        indices.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    if (!indices.length) return;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    const mesh = new BMesh(name, this.scene);
    vd.applyToMesh(mesh);
    mesh.material = this.mat(`${name}-m`, color);
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.parent = this.root;
  }

  /** 마을(집 몇 채)과 양봉장(벌통 줄) */
  private buildVillage(g: (x: number, y: number) => number) {
    const wall = this.mat("houseWall", new Color3(0.9, 0.88, 0.82));
    const roof = this.mat("houseRoof", new Color3(0.35, 0.45, 0.6));
    const hive = this.mat("hiveBox", new Color3(0.85, 0.75, 0.4));
    for (const z of this.map.zones) {
      const b = bbox(z.polygon);
      if (z.kind === "house") {
        for (let x = b.x0 + 5; x < b.x1 - 3; x += 10)
          for (let y = b.y0 + 5; y < b.y1 - 3; y += 11) {
            const h = CreateBox("house", { width: 7, depth: 6, height: 3 }, this.scene);
            h.position = enu(x, y, g(x, y) + 1.5);
            h.material = wall;
            h.parent = this.root;
            const r = CreateCylinder("roof", { diameter: 8, height: 7.6, tessellation: 3 }, this.scene);
            r.rotation.z = Math.PI / 2;
            r.scaling.set(1, 1, 0.45);
            r.position = enu(x, y, g(x, y) + 3.9);
            r.material = roof;
            r.parent = this.root;
          }
      } else if (z.kind === "apiary") {
        for (let x = b.x0 + 1.5; x < b.x1 - 1; x += 2.2)
          for (let y = b.y0 + 2; y < b.y1 - 1; y += 4) {
            const h = CreateBox("hive", { width: 0.6, depth: 0.5, height: 0.6 }, this.scene);
            h.position = enu(x, y, g(x, y) + 0.3);
            h.material = hive;
            h.parent = this.root;
          }
      }
    }
  }

  /**
   * 방제구역 경계 깃발(흰색): 꺾이는 곳마다, 직선은 50m마다. 나무 꼭대기보다 1m 넘게 높게(매뉴얼 별표 2).
   * 위험지역(민감 구역 쪽 가장자리) 깃발(빨간색)
   */
  private buildFlags(g: (x: number, y: number) => number) {
    const pole = this.mat("flagPole", new Color3(0.75, 0.7, 0.55));
    const white = this.mat("flagWhite", new Color3(0.97, 0.97, 0.97));
    const red = this.mat("flagRed", new Color3(0.85, 0.12, 0.1));
    white.backFaceCulling = false;
    red.backFaceCulling = false;
    white.emissiveColor = new Color3(0.4, 0.4, 0.4);
    red.emissiveColor = new Color3(0.35, 0.05, 0.05);
    const flag = (x: number, y: number, top: number, m: StandardMaterial) => {
      const base = g(x, y);
      const p = CreateCylinder("flagPole", { diameter: 0.12, height: top }, this.scene);
      p.position = enu(x, y, base + top / 2);
      p.material = pole;
      p.parent = this.root;
      const f = CreatePlane("flag", { width: 1.4, height: 1.0 }, this.scene);
      f.position = enu(x + 0.75, y, base + top - 0.55);
      f.material = m;
      f.parent = this.root;
    };
    for (const fd of this.map.fields) {
      const top = fd.crop_height_m + 2;
      const poly = fd.polygon;
      for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i];
        const [bx, by] = poly[(i + 1) % poly.length];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 50));
        for (let k = 0; k < n; k++) flag(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, top, white);
      }
    }
    // 위험지역: 민감 구역(물길·등산로) 가장자리, 임분 높이에 맞춰
    const top = (this.map.fields[0]?.crop_height_m ?? 10) + 2;
    for (const z of this.map.zones) {
      if (z.kind !== "water" && z.kind !== "trail") continue;
      const b = bbox(z.polygon);
      const x = z.kind === "water" ? b.x0 - 2 : b.x1 + 2;
      for (const y of [40, 70, 100]) if (y > b.y0 && y < b.y1) flag(x, y, top, red);
    }
  }

  /**
   * 분무 모양: pos = 기체 위치(ENU, 스키드 바닥 고도), 살포폭(m), 그 자리 작물 높이, 바람(m/s, ENU).
   * 굵은 물방울은 하강풍(약 3m/s)에 실려 떨어지며 바람만큼 밀려 원뿔이 바람 부는 쪽으로 기울고,
   * 작은 물방울(비산)은 천천히 떨어져 바람을 따라 멀리 흘러간다(sim-core 살포량 지도의 비산과 같은 뜻).
   */
  updateMist(
    x: number,
    y: number,
    skidAlt: number,
    flowing: boolean,
    swath: number,
    cropH: number,
    windX = 0,
    windY = 0,
  ) {
    const h = skidAlt - cropH + 0.3;
    const on = flowing && h > 0.2;
    this.mist.setEnabled(on);
    this.drift.emitRate = 0;
    if (!on) return;
    // 굵은 물방울: 떨어지는 동안(h ÷ 3m/s) 바람만큼 밀린다 → 아래쪽이 바람 부는 쪽으로
    const t = h / 3;
    const dx = windX * t;
    const dy = windY * t;
    this.mist.scaling.set(swath, h, swath);
    this.mist.position = enu(x + dx / 2, y + dy / 2, cropH + h / 2);
    this.mist.rotation.z = Math.atan2(dx, h);
    this.mist.rotation.x = -Math.atan2(dy, h);
    // 작은 물방울: 노즐 줄(살포폭)에서 나와 0.4~1m/s로 떨어지며 바람을 따라 흐른다. 바람이 셀수록 많이 보인다
    const w = Math.hypot(windX, windY);
    this.driftAt.copyFrom(enu(x, y, skidAlt - 0.2));
    this.drift.minEmitBox = new Vector3(-swath / 2, 0, -0.4);
    this.drift.maxEmitBox = new Vector3(swath / 2, 0, 0.4);
    this.drift.direction1 = enu(windX * 0.8, windY * 0.8, -1.0);
    this.drift.direction2 = enu(windX * 1.1, windY * 1.1, -0.4);
    this.drift.gravity = new Vector3(0, -0.05, 0);
    // 땅(작물)에 닿을 무렵 사라지게: 바람이 약하면 짧게
    this.drift.maxLifeTime = Math.max(1.2, Math.min(5, h / 0.5));
    this.drift.minLifeTime = this.drift.maxLifeTime * 0.5;
    this.drift.emitRate = 40 + 120 * Math.min(1, w / 3);
  }

  setHeatVisible(on: boolean) {
    this.heatVisible = on;
    this.heat?.mesh.setEnabled(on);
  }

  /**
   * 살포량 지도: 칸마다 목표 대비 비율로 색칠(없음 투명, 미살포 파랑, 적정 초록, 과다 빨강).
   * `grid`: 칸마다 L, `targetLpha`: 목표 살포량(L/ha)
   */
  updateHeat(grid: Float32Array, info: SprayGridInfo, targetLpha: number, cropTop: number) {
    if (grid.length !== info.nx * info.ny) return;
    this.lastHeat = { grid, info, target: targetLpha, cropTop };
    // 산림: 지형을 받기 전에는 그리지 않는다(받으면 다시 그린다)
    if (this.map.terrain && !this.terrain) return;
    if (!this.heat || this.heat.info.nx !== info.nx || this.heat.info.ny !== info.ny) {
      this.heat?.mesh.dispose(false, true);
      // 칸 하나 = 텍스처 한 점(1행 = 남쪽 끝, v=0). 크기가 2의 거듭제곱이 아니어도 되게 가장자리는 잘라 쓴다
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
      // 필지(임분) 안은 작물(수관) 윗면에, 밖(비산이 떨어진 논둑·농로·풀밭)은 땅에 깐다
      const mesh = this.drapedHeatMesh(info);
      const m = new StandardMaterial("sprayHeatMat", this.scene);
      m.diffuseTexture = tex;
      m.useAlphaFromDiffuseTexture = true;
      m.emissiveColor = new Color3(0.4, 0.4, 0.4);
      m.specularColor = Color3.Black();
      m.disableLighting = true;
      mesh.material = m;
      mesh.isPickable = false;
      mesh.parent = this.root;
      mesh.setEnabled(this.heatVisible);
      this.heat = { mesh, tex, px, info };
    }
    const { tex, px } = this.heat;
    const cellHa = (info.cell * info.cell) / 10_000;
    for (let k = 0; k < grid.length; k++) {
      const r = grid[k] / cellHa / targetLpha;
      const o = k * 4;
      // 목표의 5% 미만(아주 적게 날아온 것)은 그리지 않는다
      if (!(r >= 0.05)) {
        px[o + 3] = 0;
        continue;
      }
      const [cr, cg, cb] = rateColor(r);
      px[o] = cr;
      px[o + 1] = cg;
      px[o + 2] = cb;
      px[o + 3] = 190;
    }
    tex.update(px);
  }

  /**
   * 살포량 지도 메시: 필지(임분) 칸은 작물 윗면(산림은 수관 위 0.8m), 밖은 지면 바로 위.
   * 꼭짓점은 둘레 네 칸 가운데 하나라도 필지면 작물 높이로 올려, 필지 경계는 바깥 칸에서 비스듬히 내려간다.
   * 평지(논)는 칸마다(0.5m), 산림은 2m 간격
   */
  private drapedHeatMesh(info: SprayGridInfo): Mesh {
    const W = info.nx * info.cell;
    const H = info.ny * info.cell;
    const step = this.terrain ? 2 : info.cell;
    const fieldTop = (x: number, y: number) => {
      let top = -1;
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        const f = this.map.fields.find((fd) => insidePoly(fd.polygon, x + (dx * step) / 2, y + (dy * step) / 2));
        if (f) top = Math.max(top, f.crop_height_m);
      }
      return top;
    };
    const nx = Math.ceil(W / step);
    const ny = Math.ceil(H / step);
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const w = nx + 1;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const x = info.x0 + Math.min(W, i * step);
        const y = info.y0 + Math.min(H, j * step);
        const top = fieldTop(x, y);
        // 산림: 수관(평균 키) 위 0.8m·밖은 지면 위 0.15m, 논: 벼 윗면 위 4cm·밖은 땅 위 3cm
        const z = this.ground(x, y) + (top >= 0 ? top + (this.terrain ? 0.8 : 0.04) : this.terrain ? 0.15 : 0.03);
        positions.push(x, z, y);
        uvs.push((x - info.x0) / W, (y - info.y0) / H);
      }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * w + i;
        indices.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.uvs = uvs;
    const mesh = new BMesh("sprayHeatMesh", this.scene);
    vd.applyToMesh(mesh);
    return mesh;
  }

  dispose() {
    this.drift.dispose();
    this.root.dispose(false, true);
    this.heat = null;
    this.terrain = null;
  }
}

/** 목표 대비 살포 비율 → 색: 미살포(<0.5) 파랑, 부족(<0.75) 하늘, 적정 초록, 많음(<1.5) 노랑, 과다 빨강 */
export function rateColor(r: number): [number, number, number] {
  if (r < 0.5) return [60, 110, 230];
  if (r < 0.75) return [80, 200, 230];
  if (r <= 1.25) return [60, 200, 80];
  if (r <= 1.5) return [240, 200, 50];
  return [230, 60, 50];
}
