// 수색 구역 장면: 구역 경계(테이프), 나무, 숨은 실종자(+ 열화상용 열 덩어리), 헷갈리는 물체, 이착륙장, 조준점, 정답 표시.
// 본 곳 지도는 3D 땅에 칠하지 않는다(밤에 길잡이가 됨) — 미니맵·결과 지도에만.
// 지도는 maps/search-*.json(SearchMap). 실종자 자리는 수색을 시작할 때 sim-core가 고른다(setTargets).
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";
import { makePad } from "./pad";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { TerrainView, heightAt, waterLevel, type TerrainInfo } from "./terrainview";
import { Person, lookOf } from "./person";

/** sim-core search::Target(자세·걷기) */
export interface SearchTarget {
  pos: [number, number];
  pose?: number;
  walk_to?: [number, number] | null;
  walk_mps?: number;
}

/** 시각 t의 위치와 걷는 방향(라디안, 걷지 않으면 null): sim-core Target::pos_at과 같은 식 */
export function targetAt(t: SearchTarget, time: number): [number, number, number | null] {
  const a = t.pos;
  const b = t.walk_to;
  if (!b) return [a[0], a[1], null];
  const len = Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const s = (Math.max(0, time) * (t.walk_mps ?? 0.6)) % (2 * len);
  const back = s > len;
  const f = back ? 2 - s / len : s / len;
  const dx = (b[0] - a[0]) * (back ? -1 : 1);
  const dy = (b[1] - a[1]) * (back ? -1 : 1);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(dx, dy)];
}

export interface SearchMap {
  id: string;
  title: string;
  pilot: [number, number];
  start: [number, number];
  area: [number, number][];
  cell_m: number;
  candidates?: [number, number][];
  target_count: number;
  trees?: [number, number, number, number][];
  detect_range_m: number;
  /** 지형(산림·해안·갯벌·강): 있으면 sim-core가 만든 높이·물·나무로 그린다(setTerrain) */
  terrain?: { kind: string; bounds: [number, number, number, number] };
  terrain_name?: string;
  description?: string;
  /** 배터리 용량(Wh)·귀환 기준(%): 지도에 없으면 sim-core 기본값(74Wh, 25%) */
  battery_wh?: number;
  reserve_pct?: number;
}

/** 열화상 카메라에만 보이는 메시 */
export const HEAT_LAYER = 0x10000000;
/** 바깥 시점에만 보이는 표시(본 곳 지도·조준점): 짐벌 카메라는 이 비트를 빼고 본다 */
export const OVERLAY_LAYER = 0x01000000;
/** 기체에 붙은 로터 흐름 단면: 기체에 달린 카메라(짐벌·FPV)는 이 비트를 빼고 본다(코앞에서 화면을 가리지 않게) */
export const FLOW_LAYER = 0x02000000;

export class SearchField {
  readonly root: TransformNode;
  private people: Person[] = [];
  private flags: Mesh[] = [];
  private aim: Mesh;
  private mats: Record<string, StandardMaterial> = {};
  private terrain: TerrainView | null = null;
  private targets: SearchTarget[] = [];
  private time = 0;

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

    // 구역 경계: 바닥 테이프(지형이 있으면 setTerrain에서 지형을 따라 긋는다)
    const a = map.terrain ? [] : map.area;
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
    for (const [x, y, , h] of map.trees ?? []) {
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
    mat("trail", new Color3(0.55, 0.45, 0.32));
    const log = mat("log", new Color3(0.42, 0.3, 0.18));
    (map.candidates ?? []).forEach(([x, y], i) => {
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
    // 이착륙장(출발점, 지형은 출발점 지면이 0)
    makePad(scene, this.root, map.start[0], map.start[1]);
    this.aim = CreateTorus("searchAim", { diameter: 1.2, thickness: 0.12, tessellation: 24 }, scene);
    this.aim.material = mat("aimMat", new Color3(1, 0.9, 0.1), 0.8);
    this.aim.isPickable = false;
    this.aim.layerMask = OVERLAY_LAYER;
    this.aim.parent = this.root;
    this.aim.setEnabled(false);
  }

  /** 지형(높이·물·나무)을 받아 그린다. 구역 경계 줄과 헷갈리는 물체(바위·통나무)도 지형 위에 */
  setTerrain(info: TerrainInfo, heights: Float32Array) {
    this.terrain?.dispose();
    this.terrain = new TerrainView(this.scene, info, heights);
    this.terrain.root.parent = this.root;
    const z = (x: number, y: number) => this.groundZ(x, y);
    // 구역 경계: 지형을 따라 주황 줄
    const a = this.map.area;
    const pts: Vector3[] = [];
    for (let i = 0; i <= a.length; i++) {
      const [x0, y0] = a[i % a.length];
      const [x1, y1] = a[(i + 1) % a.length];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
      if (i === a.length) break;
      for (let k = 0; k < n; k++) {
        const x = x0 + ((x1 - x0) * k) / n;
        const y = y0 + ((y1 - y0) * k) / n;
        pts.push(new Vector3(x, z(x, y) + 0.3, y));
      }
    }
    pts.push(pts[0].clone());
    const line = CreateLines("searchBorder", { points: pts }, this.scene);
    line.color = new Color3(1, 0.55, 0.1);
    line.parent = this.root;
    line.isPickable = false;
    // 등산로: 폭 1.6m 흙길을 지형에 붙여 그린다(실제 길이라 밤에도 보이는 길잡이가 맞다)
    (info.trails ?? []).forEach((tr, k) => {
      if (tr.length < 2) return;
      const left: Vector3[] = [];
      const right: Vector3[] = [];
      tr.forEach(([x, y], i) => {
        const [ax, ay] = tr[Math.max(0, i - 1)];
        const [bx, by] = tr[Math.min(tr.length - 1, i + 1)];
        const L = Math.hypot(bx - ax, by - ay) || 1;
        const nx = (-(by - ay) / L) * 0.8;
        const ny = ((bx - ax) / L) * 0.8;
        left.push(new Vector3(x + nx, z(x + nx, y + ny) + 0.06, y + ny));
        right.push(new Vector3(x - nx, z(x - nx, y - ny) + 0.06, y - ny));
      });
      const m = CreateRibbon(`trail${k}`, { pathArray: [left, right], sideOrientation: 2 }, this.scene);
      m.material = this.mats["trail"];
      m.isPickable = false;
      m.parent = this.root;
    });
    // 헷갈리는 물체: 바위·통나무·버려진 옷가지(구역 안에 흩어짐, 결정적)
    const rock = this.mats["rock"];
    const log = this.mats["log"];
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const xs = a.map((p) => p[0]);
    const ys = a.map((p) => p[1]);
    for (let i = 0; i < 40; i++) {
      const x = Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs));
      const y = Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys));
      if (waterLevel(info, 0) > heightAt(info, heights, x, y)) continue;
      const k = i % 3;
      const m = CreateBox(
        `decoy${i}`,
        { width: k === 1 ? 1.8 : 0.9, height: 0.4, depth: k === 1 ? 0.4 : 0.8 },
        this.scene,
      );
      m.position.set(x, z(x, y) + 0.15, y);
      m.rotation.y = i;
      m.material = k === 1 ? log : rock;
      m.parent = this.root;
    }
    this.setTargets(this.targets);
  }

  /** 지면 높이(지형이 없으면 0) */
  groundZ(x: number, y: number) {
    return this.terrain ? this.terrain.height(x, y) : 0;
  }

  /** 사람이 놓이는 높이: 물이 차면 수면(떠 있음), 아니면 지면 */
  private personZ(x: number, y: number) {
    const g = this.groundZ(x, y);
    return this.terrain ? Math.max(g, waterLevel(this.terrain.info, this.time)) : g;
  }

  /** 시각: 밀물 수면, 걷는 사람 이동·팔다리 동작(sim-core Target::pos_at과 같은 식), 물에 뜬 사람 */
  setTime(time: number) {
    this.time = time;
    this.terrain?.setTime(time);
    this.people.forEach((p, i) => {
      const t = this.targets[i];
      if (!t) return;
      const [x, y, heading] = targetAt(t, time);
      p.root.position = enu(x, y, this.personZ(x, y));
      if (heading !== null) p.root.rotation.y = heading;
      p.applyPose(time);
    });
    this.stepDrops();
  }

  /** 실종자를 둔다: 자세(누움·앉음·손짓·걷기), 옷 색 여러 가지. 열화상에서는 사람 모양 그대로 하얗게 */
  setTargets(targets: SearchTarget[]) {
    for (const p of this.people) p.dispose();
    this.people = [];
    this.targets = targets;
    targets.forEach((t, i) => {
      const p = new Person(this.scene, `person${i}`, t.pose ?? 0, lookOf(i), HEAT_LAYER, (m) =>
        this.shadows?.addShadowCaster(m, false),
      );
      p.root.parent = this.root;
      p.root.rotation.y = i * 1.3 + 0.4;
      this.people.push(p);
    });
    this.setTime(this.time);
  }

  /** 조준점 위치(없으면 숨김). z: 조준점 높이(지형) */
  setAim(p: [number, number] | null, z = 0) {
    this.aim.setEnabled(!!p);
    if (p) this.aim.position = enu(p[0], p[1], z + 0.06);
  }

  /** 구조 물품 투하: 떨어뜨린 자리에서 땅에 닿을 때까지 떨어지는 모습(주황 상자 + 작은 낙하산), 닿은 뒤에는 그 자리에 남음 */
  addDrop(from: [number, number, number], at: [number, number, number], fallS: number) {
    const node = new TransformNode("kit", this.scene);
    node.parent = this.root;
    const box = CreateBox("kitBox", { width: 0.45, height: 0.3, depth: 0.35 }, this.scene);
    const m = new StandardMaterial("kitMat", this.scene);
    m.diffuseColor = new Color3(1, 0.45, 0.05);
    m.emissiveColor = new Color3(0.35, 0.12, 0);
    box.material = m;
    box.parent = node;
    const chute = CreateSphere("kitChute", { diameter: 1.4, slice: 0.5, segments: 8 }, this.scene);
    const cm = new StandardMaterial("kitChuteMat", this.scene);
    cm.diffuseColor = new Color3(1, 1, 1);
    cm.backFaceCulling = false;
    chute.material = cm;
    chute.position.y = 1.2;
    chute.parent = node;
    this.drops.push({ node, chute, from, at, t0: performance.now() / 1000, fall: Math.max(0.3, fallS) });
  }
  private drops: {
    node: TransformNode;
    chute: Mesh;
    from: [number, number, number];
    at: [number, number, number];
    t0: number;
    fall: number;
  }[] = [];
  /** 떨어지는 물품 움직이기(실제 시각으로 — 땅에 닿는 데 걸린 시간만큼) */
  stepDrops() {
    const now = performance.now() / 1000;
    for (const d of this.drops) {
      const f = Math.min(1, (now - d.t0) / d.fall);
      // 수평은 고르게, 높이는 점점 빨리(자유 낙하에 가깝게)
      const x = d.from[0] + (d.at[0] - d.from[0]) * f;
      const y = d.from[1] + (d.at[1] - d.from[1]) * f;
      const z = d.from[2] + (d.at[2] - d.from[2]) * f * f;
      d.node.position = enu(x, y, z + 0.15);
      d.chute.setEnabled(f < 1);
    }
  }

  /** 탐색 패턴 안내: 남은 꺾는 점을 잇는 선과 다음 점의 빛기둥(바깥 화면에만). null이면 지운다 */
  setGuide(points: [number, number][] | null, next: number) {
    this.guideLine?.dispose();
    this.guideLine = null;
    this.guideBeacon?.dispose();
    this.guideBeacon = null;
    if (!points || next >= points.length) return;
    const rest = points.slice(next);
    if (rest.length > 1) {
      this.guideLine = CreateLines(
        "guideLine",
        { points: rest.map(([x, y]) => enu(x, y, this.groundZ(x, y) + 1.5)) },
        this.scene,
      );
      this.guideLine.color = new Color3(1, 0.85, 0.2);
      this.guideLine.layerMask = OVERLAY_LAYER;
      this.guideLine.parent = this.root;
    }
    const [x, y] = points[next];
    const b = CreateCylinder("guideBeacon", { diameter: 3, height: 40, tessellation: 16 }, this.scene);
    const m = new StandardMaterial("guideBeaconMat", this.scene);
    m.diffuseColor = new Color3(1, 0.85, 0.2);
    m.emissiveColor = new Color3(0.8, 0.6, 0.1);
    m.alpha = 0.25;
    b.material = m;
    b.position = enu(x, y, this.groundZ(x, y) + 20);
    b.layerMask = OVERLAY_LAYER;
    b.isPickable = false;
    b.parent = this.root;
    this.guideBeacon = b;
  }
  /** 신고자가 '마지막으로 본 자리'와 불확실 반경(m): 땅 위 주황 원(바깥 화면에만). null이면 지운다 */
  setLastSeen(center: [number, number] | null, r = 0) {
    this.lastSeenRing?.dispose();
    this.lastSeenRing = null;
    if (!center || r <= 0) return;
    const pts = Array.from({ length: 49 }, (_, k) => {
      const a = (k / 48) * Math.PI * 2;
      const [x, y] = [center[0] + Math.sin(a) * r, center[1] + Math.cos(a) * r];
      return enu(x, y, this.personZ(x, y) + 1.2);
    });
    const ring = CreateLines("lastSeenRing", { points: pts }, this.scene);
    ring.color = new Color3(1, 0.55, 0.1);
    ring.layerMask = OVERLAY_LAYER;
    ring.isPickable = false;
    ring.parent = this.root;
    this.lastSeenRing = ring;
  }
  private lastSeenRing: import("@babylonjs/core/Meshes/linesMesh").LinesMesh | null = null;
  private guideLine: import("@babylonjs/core/Meshes/linesMesh").LinesMesh | null = null;
  private guideBeacon: Mesh | null = null;

  /** 정답 보기: 실종자 위에 깃발 */
  reveal(targets: SearchTarget[] | null) {
    const pos = targets?.map((t) => targetAt(t, this.time)) ?? null;
    for (const f of this.flags) f.dispose();
    this.flags = [];
    if (!pos) return;
    const m = new StandardMaterial("revealFlag", this.scene);
    m.diffuseColor = new Color3(1, 0.2, 0.6);
    m.emissiveColor = new Color3(0.6, 0.1, 0.3);
    for (const [x, y] of pos) {
      const f = CreateCylinder("revealPole", { diameterTop: 0.6, diameterBottom: 0.05, height: 4 }, this.scene);
      f.position = enu(x, y, this.personZ(x, y) + 2.2);
      f.material = m;
      f.parent = this.root;
      this.flags.push(f);
    }
  }

  dispose() {
    this.terrain = null;
    this.root.dispose(false, true);
    this.people = [];
    this.flags = [];
    this.drops = [];
    this.guideLine = null;
    this.guideBeacon = null;
  }
}
