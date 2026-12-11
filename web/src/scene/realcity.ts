// 실제 지형 바탕 시가지 장면(송도 센트럴파크 — OpenStreetMap에서 바꾼 지도): 땅(용도 지역·공원·광장·주차장·물·섬),
// 차도(실제 중심선·폭, 차선·중앙선, 횡단보도), 공원 산책로·자전거길, 건물(바닥 윤곽 위에 종류별 모양·벽 무늬 —
// songdoShapes.ts), 대표 건물(포스코타워·G타워·트라이볼·컨벤시아), 공원 나무·가로수.
// 같은 재질은 한 메시로 직접 만들어(VertexData) 그리는 수를 줄이고, 나무는 얇은 인스턴스(thin instance)로 그린다.
// 좌표: ENU(x 동, y 북, z 위) → Babylon (x, z, y). 위에서 볼 때 반시계 삼각형이 앞면(위)이다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import {
  RealIndex,
  alongPolyline,
  centroid,
  clipToConvex,
  orientedBox,
  polygonArea,
  polylineLength,
  pointInPolygon,
  triangulate,
  type RealCity,
  type XY,
} from "../scenario/realMap";
import { POSCO_SHAFT, POSCO_TOP_SCALE, boxPts, massOf, type Facade } from "../scenario/songdoShapes";

/** 한 재질로 그릴 삼각형 모음(ENU로 받아 Babylon 좌표로 넣는다). 바깥에서 볼 때 ENU 오른손 법선이 바깥을 향하는
 * 감기(위에서 본 반시계)가 앞면이다 */
class Geo {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  get empty() {
    return this.idx.length === 0;
  }
  private v(x: number, y: number, z: number, n: [number, number, number], u: number, w: number) {
    this.pos.push(x, z, y);
    this.nrm.push(n[0], n[2], n[1]);
    this.uv.push(u, w);
    return this.pos.length / 3 - 1;
  }
  /** 수평면(윗면): 다각형을 z 높이 함수로(평면이면 상수). 법선은 면마다 계산 */
  cap(pts: XY[], z: number | ((p: XY) => number), uvScale = 0.1) {
    const zf = typeof z === "number" ? () => z : z;
    const tri = triangulate(pts);
    for (let k = 0; k < tri.length; k += 3) {
      const ps = [pts[tri[k]], pts[tri[k + 1]], pts[tri[k + 2]]];
      // 반시계로(위가 앞면)
      if ((ps[1][0] - ps[0][0]) * (ps[2][1] - ps[0][1]) - (ps[1][1] - ps[0][1]) * (ps[2][0] - ps[0][0]) < 0)
        ps.reverse();
      const zs = ps.map(zf);
      const a: [number, number, number] = [ps[1][0] - ps[0][0], ps[1][1] - ps[0][1], zs[1] - zs[0]];
      const b: [number, number, number] = [ps[2][0] - ps[0][0], ps[2][1] - ps[0][1], zs[2] - zs[0]];
      const n = norm([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
      const base = ps.map((p, i) => this.v(p[0], p[1], zs[i], n, p[0] * uvScale, p[1] * uvScale));
      // ENU에서 위에서 본 반시계 = 앞면(groundBuilder와 같은 감기)
      this.idx.push(base[0], base[1], base[2]);
    }
  }
  /** 사각형 벽 한 장: 바닥 선분 p→q(바깥은 진행 방향 오른쪽), 아래 z0, 위 z1(끝마다 다를 수 있음) */
  wall(
    p: XY,
    q: XY,
    z0: number,
    z1p: number,
    z1q: number,
    u0: number,
    u1: number,
    v0: number,
    v1p: number,
    v1q: number,
  ) {
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const l = Math.hypot(dx, dy) || 1;
    const n: [number, number, number] = [dy / l, -dx / l, 0];
    const a = this.v(p[0], p[1], z0, n, u0, v0);
    const b = this.v(q[0], q[1], z0, n, u1, v0);
    const c = this.v(q[0], q[1], z1q, n, u1, v1q);
    const d = this.v(p[0], p[1], z1p, n, u0, v1p);
    this.idx.push(a, b, c, a, c, d);
  }
  /** 기둥 벽(다각형 둘레): 창 무늬가 bay m × floorH m마다 반복 */
  walls(pts: XY[], z0: number, z1: number, bay: number, floorH: number) {
    const ccw = polygonArea(pts) > 0;
    const ring = ccw ? pts : pts.slice().reverse();
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 0.05) continue;
      // 반시계 윤곽에서 바깥은 진행 방향 오른쪽 → wall()의 법선과 같다
      const u1 = u + Math.max(1, Math.round(l / bay));
      this.wall(p, q, z0, z1, z1, u, u1, 0, (z1 - z0) / floorH, (z1 - z0) / floorH);
      u = u1;
    }
  }
  /** 회전한 상자(옥상 기계실 등) */
  box(c: XY, len: number, wid: number, rot: number, z0: number, z1: number) {
    const u: XY = [Math.sin(rot), Math.cos(rot)];
    const pts = boxPts(c, u, len, wid);
    this.walls(pts, z0, z1, 3, 3);
    this.cap(pts, z1);
  }
  /** 띠(선분을 폭 w로 편 납작한 사각형, z 높이) */
  strip(a: XY, b: XY, w: number, z: number, uvLen = 0) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) return;
    const nx = (-dy / l) * (w / 2);
    const ny = (dx / l) * (w / 2);
    const up: [number, number, number] = [0, 0, 1];
    const v0 = uvLen ? 0 : a[0] * 0.1;
    const v1 = uvLen ? l / uvLen : b[0] * 0.1;
    const i0 = this.v(a[0] - nx, a[1] - ny, z, up, 0, v0);
    const i1 = this.v(b[0] - nx, b[1] - ny, z, up, 0, v1);
    const i2 = this.v(b[0] + nx, b[1] + ny, z, up, 1, v1);
    const i3 = this.v(a[0] + nx, a[1] + ny, z, up, 1, v0);
    // a-n, b-n, b+n, a+n: 위에서 반시계
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }
  /** 납작한 원(길 꺾이는 곳 메우기) */
  disc(c: XY, r: number, z: number, seg = 10) {
    const pts: XY[] = [];
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      pts.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]);
    }
    this.cap(pts, z);
  }
  /** 다른 메시(Babylon 좌표, 월드 위치) 삼각형을 그대로 붙인다 */
  addMesh(m: Mesh) {
    m.computeWorldMatrix(true);
    const wm = m.getWorldMatrix();
    const p = m.getVerticesData("position") ?? [];
    const n = m.getVerticesData("normal") ?? [];
    const uv = m.getVerticesData("uv") ?? [];
    const ix = m.getIndices() ?? [];
    const base = this.pos.length / 3;
    const tmp = new Vector3();
    for (let i = 0; i < p.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(p[i], p[i + 1], p[i + 2], wm, tmp);
      this.pos.push(tmp.x, tmp.y, tmp.z);
      Vector3.TransformNormalFromFloatsToRef(n[i] ?? 0, n[i + 1] ?? 1, n[i + 2] ?? 0, wm, tmp);
      tmp.normalize();
      this.nrm.push(tmp.x, tmp.y, tmp.z);
    }
    for (let i = 0; i < p.length / 3; i++) this.uv.push(uv[i * 2] ?? 0, uv[i * 2 + 1] ?? 0);
    for (const i of ix) this.idx.push(base + i);
    m.dispose();
  }
  build(name: string, scene: Scene, parent: TransformNode, mat: StandardMaterial): Mesh | null {
    if (this.empty) return null;
    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.normals = this.nrm;
    vd.uvs = this.uv;
    vd.indices = this.idx;
    vd.applyToMesh(mesh, false);
    mesh.material = mat;
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}
const norm = (v: [number, number, number]): [number, number, number] => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** 벽 무늬: 한 칸(창 한 칸 × 한 층)을 그린다. 낮·밤(불 켠 창) */
interface FacadeSpec {
  bay: number;
  wall: string;
  draw: (g: CanvasRenderingContext2D, S: number, night: boolean) => void;
}
const FACADES: Record<Facade, FacadeSpec> = {
  // 아파트: 흰 벽, 발코니 난간 띠(가로로 길게), 넓은 창 — 송도 고층 아파트
  apt: { bay: 3.4, wall: "#e9e6de", draw: (g, S, n) => aptTile(g, S, n, "#e9e6de", "#4d6273", "#c9c6bd") },
  aptAlt: { bay: 3.4, wall: "#d7dade", draw: (g, S, n) => aptTile(g, S, n, "#d7dade", "#3f5869", "#aab1b8") },
  aptWarm: { bay: 3.4, wall: "#e6dccb", draw: (g, S, n) => aptTile(g, S, n, "#e6dccb", "#52606a", "#c2b59f") },
  // 업무: 유리 커튼월(멀리언 세로줄·층 띠)
  office: { bay: 3.0, wall: "#5d7a90", draw: (g, S, n) => glassTile(g, S, n, "#5d7a90", "#8fb0c4", "#3c5466") },
  officeDark: { bay: 3.0, wall: "#36505c", draw: (g, S, n) => glassTile(g, S, n, "#36505c", "#5f8493", "#22343d") },
  hotel: { bay: 3.6, wall: "#cbbfae", draw: (g, S, n) => punchTile(g, S, n, "#cbbfae", "#46596a", 0.5) },
  shop: { bay: 3.2, wall: "#d9d4cb", draw: (g, S, n) => punchTile(g, S, n, "#d9d4cb", "#4a5c6a", 0.62) },
  storefront: { bay: 6, wall: "#3c4650", draw: storefrontTile },
  bigbox: { bay: 12, wall: "#d8d6cf", draw: bigboxTile },
  school: { bay: 3.4, wall: "#b7826a", draw: (g, S, n) => punchTile(g, S, n, "#b7826a", "#3f5160", 0.55) },
  civic: { bay: 4, wall: "#e4e4e0", draw: (g, S, n) => glassTile(g, S, n, "#e4e4e0", "#6b8799", "#cfd2d2") },
  low: { bay: 3.2, wall: "#c4c1ba", draw: (g, S, n) => punchTile(g, S, n, "#c4c1ba", "#4b5a66", 0.45) },
  crown: { bay: 2, wall: "#b9c0c6", draw: crownTile },
  posco: { bay: 3.0, wall: "#4f7591", draw: (g, S, n) => glassTile(g, S, n, "#4f7591", "#9cc3da", "#2f4b60") },
  gtower: { bay: 3.0, wall: "#4e7f83", draw: (g, S, n) => glassTile(g, S, n, "#4e7f83", "#a6d2d0", "#2c4f52") },
  convensia: { bay: 4, wall: "#7d939f", draw: (g, S, n) => glassTile(g, S, n, "#7d939f", "#b9cfd9", "#d7dcdf") },
};
const FLOOR_H: Partial<Record<Facade, number>> = { posco: 4.2, gtower: 4.2, convensia: 6 };

function aptTile(g: CanvasRenderingContext2D, S: number, night: boolean, wall: string, glass: string, rail: string) {
  g.fillStyle = night ? "#000" : wall;
  g.fillRect(0, 0, S, S);
  g.fillStyle = night ? "rgb(200,160,90)" : glass;
  g.fillRect(S * 0.06, S * 0.12, S * 0.88, S * 0.5);
  if (night) return;
  // 발코니 난간(가로 띠)·슬래브
  g.fillStyle = rail;
  g.fillRect(0, S * 0.62, S, S * 0.14);
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.fillRect(0, S * 0.62, S, S * 0.03);
  g.fillStyle = "rgba(0,0,0,0.12)";
  g.fillRect(S * 0.48, S * 0.12, S * 0.04, S * 0.5);
}
function glassTile(g: CanvasRenderingContext2D, S: number, night: boolean, glass: string, sky: string, frame: string) {
  if (night) {
    g.fillStyle = "#000";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "rgb(150,165,175)";
    g.fillRect(S * 0.04, S * 0.08, S * 0.92, S * 0.7);
    return;
  }
  // 하늘이 비치는 유리(위쪽이 밝게), 층 띠(스팬드럴), 멀리언
  const grd = g.createLinearGradient(0, 0, 0, S);
  grd.addColorStop(0, sky);
  grd.addColorStop(0.75, glass);
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  g.fillStyle = frame;
  g.fillRect(0, S * 0.82, S, S * 0.18);
  g.fillRect(0, 0, S * 0.03, S);
  g.fillRect(S * 0.5, 0, S * 0.02, S);
}
function punchTile(g: CanvasRenderingContext2D, S: number, night: boolean, wall: string, glass: string, w: number) {
  g.fillStyle = night ? "#000" : wall;
  g.fillRect(0, 0, S, S);
  g.fillStyle = night ? "rgb(190,165,110)" : glass;
  g.fillRect(S * (0.5 - w / 2), S * 0.2, S * w, S * 0.5);
}
function storefrontTile(g: CanvasRenderingContext2D, S: number, night: boolean) {
  // 1층 가게: 큰 유리 진열창 + 위쪽 간판 띠(색)
  g.fillStyle = night ? "#000" : "#3c4650";
  g.fillRect(0, 0, S, S);
  g.fillStyle = night ? "rgb(230,210,160)" : "#6f8796";
  g.fillRect(S * 0.05, S * 0.32, S * 0.9, S * 0.62);
  const signs = ["#c0392b", "#1f6fb2", "#e2a51b", "#2e8b57"];
  g.fillStyle = night ? "rgb(240,220,170)" : signs[1];
  g.fillRect(0, S * 0.04, S * 0.5, S * 0.2);
  g.fillStyle = night ? "rgb(230,180,120)" : signs[2];
  g.fillRect(S * 0.5, S * 0.04, S * 0.5, S * 0.2);
}
function bigboxTile(g: CanvasRenderingContext2D, S: number, night: boolean) {
  // 대형마트: 패널 벽(가로 홈), 위쪽 붉은 간판 띠
  g.fillStyle = night ? "#000" : "#d8d6cf";
  g.fillRect(0, 0, S, S);
  if (!night) {
    g.fillStyle = "rgba(0,0,0,0.08)";
    for (let y = S * 0.3; y < S; y += S * 0.1) g.fillRect(0, y, S, 2);
  }
  g.fillStyle = night ? "rgb(230,80,60)" : "#c8352b";
  g.fillRect(0, S * 0.04, S, S * 0.14);
  g.fillStyle = night ? "rgb(220,200,150)" : "#5d7484";
  g.fillRect(S * 0.3, S * 0.78, S * 0.4, S * 0.22);
}
function crownTile(g: CanvasRenderingContext2D, S: number, night: boolean) {
  // 꼭대기 장식 띠: 금속 세로 핀
  g.fillStyle = night ? "#000" : "#b9c0c6";
  g.fillRect(0, 0, S, S);
  g.fillStyle = night ? "rgb(120,140,160)" : "#8d969e";
  for (let x = 0; x < S; x += S / 4) g.fillRect(x, 0, S * 0.08, S);
}

/** 땅 종류별 색(위에서 아래 순서로 겹쳐 그린다) */
const GROUND: Record<string, { color: Color3; z: number; zOff: number }> = {
  base: { color: new Color3(0.46, 0.46, 0.44), z: 0.0, zOff: 0 },
  landuse: { color: new Color3(0.42, 0.42, 0.4), z: 0.02, zOff: -1 },
  construction: { color: new Color3(0.5, 0.43, 0.34), z: 0.02, zOff: -1 },
  parking: { color: new Color3(0.3, 0.3, 0.32), z: 0.03, zOff: -2 },
  green: { color: new Color3(0.25, 0.39, 0.19), z: 0.04, zOff: -3 },
  garden: { color: new Color3(0.3, 0.44, 0.22), z: 0.04, zOff: -3 },
  plaza: { color: new Color3(0.6, 0.58, 0.53), z: 0.05, zOff: -4 },
  water: { color: new Color3(0.14, 0.27, 0.36), z: 0.06, zOff: -5 },
  island: { color: new Color3(0.26, 0.4, 0.2), z: 0.07, zOff: -6 },
  path: { color: new Color3(0.64, 0.61, 0.55), z: 0.08, zOff: -7 },
  cycle: { color: new Color3(0.52, 0.32, 0.28), z: 0.08, zOff: -7 },
  road: { color: new Color3(0.2, 0.2, 0.22), z: 0.09, zOff: -8 },
  lineW: { color: new Color3(0.92, 0.92, 0.9), z: 0.1, zOff: -9 },
  lineY: { color: new Color3(0.93, 0.74, 0.12), z: 0.1, zOff: -9 },
};

export interface RealCityStats {
  meshes: number;
  trees: number;
  buildings: number;
}

export class RealCityView {
  private mats: StandardMaterial[] = [];
  private texs: DynamicTexture[] = [];
  private facadeMats = new Map<Facade, { m: StandardMaterial; night: DynamicTexture | null }>();
  readonly stats: RealCityStats = { meshes: 0, trees: 0, buildings: 0 };
  private meshes: Mesh[] = [];

  constructor(
    private scene: Scene,
    private root: TransformNode,
    private city: RealCity,
    private shadows?: ShadowGenerator,
  ) {
    const idx = new RealIndex(city);
    this.ground();
    this.roads();
    this.buildings();
    this.trees(idx);
    this.stats.meshes = this.meshes.length;
  }

  private mat(name: string, c: Color3, zOff = 0, spec = 0) {
    const m = new StandardMaterial(`rc-${name}`, this.scene);
    m.diffuseColor = c;
    m.specularColor = new Color3(spec, spec, spec);
    if (zOff) m.zOffset = zOff;
    this.mats.push(m);
    return m;
  }

  private add(geo: Geo, name: string, m: StandardMaterial, opts: { cast?: boolean; receive?: boolean } = {}) {
    const mesh = geo.build(name, this.scene, this.root, m);
    if (!mesh) return null;
    mesh.receiveShadows = opts.receive ?? true;
    if (opts.cast) this.shadows?.addShadowCaster(mesh, false);
    this.meshes.push(mesh);
    return mesh;
  }

  // ── 땅 ──
  private ground() {
    const [x0, y0, x1, y1] = this.city.rect;
    const geos = new Map<string, Geo>();
    const geo = (k: string) => {
      let g = geos.get(k);
      if (!g) geos.set(k, (g = new Geo()));
      return g;
    };
    geo("base").cap(
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      GROUND.base.z,
    );
    for (const a of this.city.areas) {
      const key =
        a.kind === "landuse"
          ? a.use === "construction"
            ? "construction"
            : "landuse"
          : a.kind === "green" && (a.use === "garden" || a.use === "playground")
            ? "garden"
            : a.kind;
      geo(key).cap(a.pts, GROUND[key].z);
    }
    for (const [k, g] of geos) {
      const spec = GROUND[k];
      const m = this.mat(`ground-${k}`, spec.color, spec.zOff, k === "water" ? 0.18 : 0);
      if (k === "water") {
        m.specularPower = 96;
        m.emissiveColor = new Color3(0.03, 0.06, 0.09);
      }
      this.add(g, `rc-${k}`, m);
    }
  }

  // ── 차도·차선·횡단보도·산책로 ──
  private roads() {
    const road = new Geo();
    const white = new Geo();
    const yellow = new Geo();
    const path = new Geo();
    const cycle = new Geo();
    const zr = GROUND.road.z;
    const junctions = this.city.junctions;
    const nearJ = (p: XY) => junctions.some((j) => Math.hypot(j.x - p[0], j.y - p[1]) < (j.major ? 22 : 12));
    for (const r of this.city.roads) {
      for (let i = 0; i + 1 < r.pts.length; i++) road.strip(r.pts[i], r.pts[i + 1], r.w, zr);
      for (const p of r.pts) road.disc(p, r.w / 2, zr, 12);
      // 차선: 큰길(일방 = 나뉜 차로 한쪽)은 흰 점선 차로, 양방향 길은 노란 가운데선(넓으면 흰 점선도)
      if (!["secondary", "tertiary", "residential", "unclassified"].includes(r.cls) || r.w < 6) continue;
      const L = polylineLength(r.pts);
      const marks: { off: number; g: Geo; dash: boolean }[] = [];
      if (r.oneway) {
        const n = r.lanes ?? Math.max(1, Math.round(r.w / 3.4));
        for (let k = 1; k < n; k++) marks.push({ off: -r.w / 2 + (k * r.w) / n, g: white, dash: true });
      } else {
        marks.push({ off: -0.18, g: yellow, dash: r.cls === "residential" }, { off: 0.18, g: yellow, dash: false });
        const n = Math.max(1, Math.round(r.w / 2 / 3.4));
        for (let k = 1; k < n; k++)
          for (const sg of [-1, 1]) marks.push({ off: sg * ((k * r.w) / 2 / n), g: white, dash: true });
      }
      for (const mk of marks) {
        const dash = mk.dash ? 3 : 4;
        const gap = mk.dash ? 5 : 0;
        for (let s = 1; s + dash < L - 1; s += dash + gap) {
          const a = alongPolyline(r.pts, s);
          const b = alongPolyline(r.pts, s + dash);
          if (nearJ(a.p) || nearJ(b.p)) continue;
          const off = (q: { p: XY; dir: XY }): XY => [q.p[0] + q.dir[1] * mk.off, q.p[1] - q.dir[0] * mk.off];
          mk.g.strip(off(a), off(b), 0.15, GROUND.lineW.z);
        }
      }
    }
    // 횡단보도: 길 방향으로 긴 흰 줄을 길을 가로질러 늘어놓는다
    for (const c of this.city.crosswalks) {
      const h = (c.heading * Math.PI) / 180;
      const d: XY = [Math.sin(h), Math.cos(h)];
      const side: XY = [d[1], -d[0]];
      const n = Math.floor(c.len / 1.1);
      for (let k = 0; k < n; k++) {
        const t = -((n - 1) * 1.1) / 2 + k * 1.1;
        const m: XY = [c.x + side[0] * t, c.y + side[1] * t];
        white.strip(
          [m[0] - (d[0] * c.width) / 2, m[1] - (d[1] * c.width) / 2],
          [m[0] + (d[0] * c.width) / 2, m[1] + (d[1] * c.width) / 2],
          0.55,
          GROUND.lineW.z + 0.002,
        );
      }
    }
    for (const p of this.city.paths) {
      const g = p.cls === "cycleway" ? cycle : path;
      const z = GROUND.path.z;
      for (let i = 0; i + 1 < p.pts.length; i++) g.strip(p.pts[i], p.pts[i + 1], p.w, z);
      for (const q of p.pts) g.disc(q, p.w / 2, z, 6);
    }
    this.add(road, "rc-road", this.mat("road", GROUND.road.color, GROUND.road.zOff));
    this.add(white, "rc-lineW", this.mat("lineW", GROUND.lineW.color, GROUND.lineW.zOff));
    this.add(yellow, "rc-lineY", this.mat("lineY", GROUND.lineY.color, GROUND.lineY.zOff));
    this.add(path, "rc-path", this.mat("path", GROUND.path.color, GROUND.path.zOff));
    this.add(cycle, "rc-cycle", this.mat("cycle", GROUND.cycle.color, GROUND.cycle.zOff));
  }

  // ── 건물 ──
  private facadeMat(f: Facade) {
    const hit = this.facadeMats.get(f);
    if (hit) return hit.m;
    const spec = FACADES[f];
    const S = 128;
    const t = new DynamicTexture(`rc-fac-${f}`, { width: S, height: S }, this.scene, true);
    spec.draw(t.getContext() as unknown as CanvasRenderingContext2D, S, false);
    t.update();
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    this.texs.push(t);
    const m = new StandardMaterial(`rc-wall-${f}`, this.scene);
    m.diffuseTexture = t;
    const glassy = f === "office" || f === "officeDark" || f === "posco" || f === "gtower" || f === "convensia";
    m.specularColor = glassy ? new Color3(0.35, 0.38, 0.4) : new Color3(0.05, 0.05, 0.05);
    m.specularPower = glassy ? 48 : 16;
    this.mats.push(m);
    this.facadeMats.set(f, { m, night: null });
    return m;
  }

  /** 밤: 창에 불(벽 무늬의 밤 판을 발광 무늬로) */
  setNight(on: boolean) {
    for (const [f, e] of this.facadeMats) {
      if (!on) {
        e.m.emissiveTexture = null;
        continue;
      }
      if (!e.night) {
        const S = 128;
        const t = new DynamicTexture(`rc-fac-${f}-night`, { width: S, height: S }, this.scene, true);
        FACADES[f].draw(t.getContext() as unknown as CanvasRenderingContext2D, S, true);
        t.update();
        t.wrapU = Texture.WRAP_ADDRESSMODE;
        t.wrapV = Texture.WRAP_ADDRESSMODE;
        this.texs.push(t);
        e.night = t;
      }
      e.m.emissiveTexture = e.night;
    }
  }

  private buildings() {
    const walls = new Map<Facade, Geo>();
    const wallGeo = (f: Facade) => {
      let g = walls.get(f);
      if (!g) walls.set(f, (g = new Geo()));
      return g;
    };
    const roof = new Geo();
    const roofLight = new Geo();
    const units = new Geo();
    const white = new Geo();
    const metal = new Geo();
    const green = new Geo();
    for (const b of this.city.buildings) {
      const m = massOf(b);
      this.stats.buildings++;
      if (m.landmark === "posco") this.posco(b.pts, b.h, wallGeo("posco"), metal);
      else if (m.landmark === "gtower") this.gtower(b.pts, b.h, wallGeo("gtower"), wallGeo("officeDark"), green, roof);
      else if (m.landmark === "tribowl") this.tribowl(b.pts, b.h, white, metal);
      else if (m.landmark === "convensia") this.convensia(b.pts, b.h, wallGeo("convensia"), metal);
      for (const t of m.tiers) {
        const fh = FLOOR_H[t.facade] ?? t.floorH;
        wallGeo(t.facade).walls(t.pts, t.z0, t.z1, FACADES[t.facade].bay, fh);
        if (t.cap) (b.kind === "apt" ? roofLight : roof).cap(t.pts, t.z1 - 0.02);
      }
      for (const [x, y, len, wid, rot, z0, z1] of m.boxes) units.box([x, y], len, wid, rot, z0, z1);
    }
    for (const [f, g] of walls) this.add(g, `rc-walls-${f}`, this.facadeMat(f), { cast: true });
    this.add(roof, "rc-roof", this.mat("roof", new Color3(0.36, 0.37, 0.38)), { cast: true });
    this.add(roofLight, "rc-roofLight", this.mat("roofLight", new Color3(0.6, 0.6, 0.58)), { cast: true });
    this.add(units, "rc-units", this.mat("units", new Color3(0.72, 0.73, 0.72)), { cast: true });
    const wm = this.mat("bowl", new Color3(0.92, 0.93, 0.94), 0, 0.5);
    this.add(white, "rc-white", wm, { cast: true });
    this.add(metal, "rc-metal", this.mat("metal", new Color3(0.62, 0.66, 0.7), 0, 0.4), { cast: true });
    this.add(green, "rc-skygarden", this.mat("skygarden", new Color3(0.3, 0.5, 0.26)));
  }

  /**
   * 포스코타워-송도(동북아무역센터, 305m·68층): 바닥 윤곽이 위로 갈수록 62%까지 가늘어지는 유리탑(16마디),
   * 꼭대기 6%는 한쪽으로 솟는 비스듬한 유리 왕관, 그 위 피뢰침. 근사 모양
   */
  private posco(pts: XY[], h: number, glass: Geo, metal: Geo) {
    const c = centroid(pts);
    const shaft = h * POSCO_SHAFT;
    const N = 16;
    const ring = (z: number) => {
      const k = 1 - (1 - POSCO_TOP_SCALE) * Math.min(1, z / shaft);
      return pts.map(([x, y]): XY => [c[0] + (x - c[0]) * k, c[1] + (y - c[1]) * k]);
    };
    const ccw = polygonArea(pts) > 0;
    for (let s = 0; s < N; s++) {
      const z0 = (s / N) * shaft;
      const z1 = ((s + 1) / N) * shaft;
      const a = ring(z0);
      const b = ring(z1);
      const ra = ccw ? a : a.slice().reverse();
      const rb = ccw ? b : b.slice().reverse();
      let u = 0;
      for (let i = 0; i < ra.length; i++) {
        const j = (i + 1) % ra.length;
        const l = Math.hypot(ra[j][0] - ra[i][0], ra[j][1] - ra[i][1]);
        const u1 = u + Math.max(1, Math.round(l / 3));
        this.slanted(glass, ra[i], ra[j], rb[i], rb[j], z0, z1, u, u1, z0 / 4.2, z1 / 4.2);
        u = u1;
      }
    }
    // 왕관: 맨 위 고리에서 긴 축 방향으로 기울어 올라가는 지붕(벽은 고리에서 지붕까지)
    const top = ring(shaft);
    const ob = orientedBox(top);
    const proj = (p: XY) => (p[0] - ob.c[0]) * ob.u[0] + (p[1] - ob.c[1]) * ob.u[1];
    const zt = (p: XY) => shaft + (h - shaft) * Math.max(0, Math.min(1, proj(p) / ob.len + 0.5));
    const rt = ccw ? top : top.slice().reverse();
    let u = 0;
    for (let i = 0; i < rt.length; i++) {
      const p = rt[i];
      const q = rt[(i + 1) % rt.length];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const u1 = u + Math.max(1, Math.round(l / 3));
      glass.wall(p, q, shaft, zt(p), zt(q), u, u1, shaft / 4.2, zt(p) / 4.2, zt(q) / 4.2);
      u = u1;
    }
    glass.cap(top, zt, 0.25);
    // 피뢰침(높은 쪽 가장자리 근처)
    const hi: XY = [ob.c[0] + ob.u[0] * ob.len * 0.3, ob.c[1] + ob.u[1] * ob.len * 0.3];
    const mast = CreateCylinder(
      "rcMast",
      { diameterTop: 0.15, diameterBottom: 0.7, height: 14, tessellation: 6 },
      this.scene,
    );
    mast.position = new Vector3(hi[0], zt(hi) + 7, hi[1]);
    metal.addMesh(mast);
  }

  /** 기울어진 벽 한 장(아래 선분 a0–a1, 위 선분 b0–b1): 법선을 면에서 계산 */
  private slanted(
    g: Geo,
    a0: XY,
    a1: XY,
    b0: XY,
    b1: XY,
    z0: number,
    z1: number,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
  ) {
    // 바깥 법선: (a1 - a0) × (b0 - a0) 의 반대가 아니라, 반시계 둘레에서 오른쪽(바깥)을 향하게
    const e: [number, number, number] = [a1[0] - a0[0], a1[1] - a0[1], 0];
    const up: [number, number, number] = [b0[0] - a0[0], b0[1] - a0[1], z1 - z0];
    const n = norm([e[1] * up[2] - e[2] * up[1], e[2] * up[0] - e[0] * up[2], e[0] * up[1] - e[1] * up[0]]);
    const base = g.pos.length / 3;
    const put = (p: XY, z: number, u: number, v: number) => {
      g.pos.push(p[0], z, p[1]);
      g.nrm.push(n[0], n[2], n[1]);
      g.uv.push(u, v);
    };
    put(a0, z0, u0, v0);
    put(a1, z0, u1, v0);
    put(b1, z1, u1, v1);
    put(b0, z1, u0, v1);
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * G타워(인천경제자유구역청, 146m·33층): 유리 업무탑. 윗부분에 한 둘레 넓은 전망층 띠(어두운 유리), 꼭대기는 긴 축으로
   * 비스듬히 솟는 유리 지붕, 한쪽 긴 벽에 세로로 긴 하늘 정원(초록) 띠. 근사 모양
   */
  private gtower(pts: XY[], h: number, glass: Geo, dark: Geo, green: Geo, roof: Geo) {
    const deck0 = h * 0.86;
    const deck1 = deck0 + 4;
    glass.walls(pts, 0, deck0, 3, 4.2);
    const c = centroid(pts);
    const wide = pts.map(([x, y]): XY => {
      const d = Math.hypot(x - c[0], y - c[1]) || 1;
      return [x + ((x - c[0]) / d) * 1.2, y + ((y - c[1]) / d) * 1.2];
    });
    dark.walls(wide, deck0, deck1, 3, 4);
    roof.cap(wide, deck0 - 0.05);
    const ob = orientedBox(pts);
    const proj = (p: XY) => (p[0] - ob.c[0]) * ob.u[0] + (p[1] - ob.c[1]) * ob.u[1];
    const zt = (p: XY) => deck1 + (h - deck1) * Math.max(0, Math.min(1, proj(p) / ob.len + 0.5));
    const ccw = polygonArea(pts) > 0;
    const ring = ccw ? pts : pts.slice().reverse();
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      const u1 = u + Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3));
      glass.wall(p, q, deck1, zt(p), zt(q), u, u1, deck1 / 4.2, zt(p) / 4.2, zt(q) / 4.2);
      u = u1;
    }
    glass.cap(wide, deck1);
    glass.cap(pts, zt, 0.25);
    // 하늘 정원: 가장 긴 변 가운데 1/3, 바깥으로 0.4m 띄워 세로 띠
    let best = 0;
    let bl = 0;
    for (let i = 0; i < ring.length; i++) {
      const q = ring[(i + 1) % ring.length];
      const l = Math.hypot(q[0] - ring[i][0], q[1] - ring[i][1]);
      if (l > bl) {
        bl = l;
        best = i;
      }
    }
    const p = ring[best];
    const q = ring[(best + 1) % ring.length];
    const d: XY = [(q[0] - p[0]) / bl, (q[1] - p[1]) / bl];
    const out: XY = [d[1] * 0.4, -d[0] * 0.4];
    const a: XY = [p[0] + d[0] * bl * 0.38 + out[0], p[1] + d[1] * bl * 0.38 + out[1]];
    const b: XY = [p[0] + d[0] * bl * 0.62 + out[0], p[1] + d[1] * bl * 0.62 + out[1]];
    green.wall(a, b, 12, deck0 - 6, deck0 - 6, 0, 1, 0, 1, 1);
  }

  /** 트라이볼: 물 위에 놓인 하얀 그릇 셋(아래가 좁고 위가 넓은 원뿔대), 가운데 받침. 근사 모양 */
  private tribowl(pts: XY[], h: number, white: Geo, metal: Geo) {
    const ob = orientedBox(pts);
    const v: XY = [-ob.u[1], ob.u[0]];
    const r = Math.min(ob.len * 0.3, ob.wid * 0.42);
    const cs: XY[] = [
      [
        ob.c[0] + ob.u[0] * ob.len * 0.22 - v[0] * ob.wid * 0.14,
        ob.c[1] + ob.u[1] * ob.len * 0.22 - v[1] * ob.wid * 0.14,
      ],
      [
        ob.c[0] - ob.u[0] * ob.len * 0.22 - v[0] * ob.wid * 0.14,
        ob.c[1] - ob.u[1] * ob.len * 0.22 - v[1] * ob.wid * 0.14,
      ],
      [ob.c[0] + v[0] * ob.wid * 0.2, ob.c[1] + v[1] * ob.wid * 0.2],
    ];
    cs.forEach((c, i) => {
      const rr = r * (i === 2 ? 1.1 : 0.95);
      const hh = h * (i === 2 ? 1 : 0.85);
      const bowl = CreateCylinder(
        "rcBowl",
        {
          diameterTop: 2 * rr,
          diameterBottom: 0.7 * rr,
          height: hh - 2,
          tessellation: 36,
        },
        this.scene,
      );
      bowl.position = new Vector3(c[0], 2 + (hh - 2) / 2, c[1]);
      white.addMesh(bowl);
      const stem = CreateCylinder("rcStem", { diameter: 0.6 * rr, height: 2.2, tessellation: 16 }, this.scene);
      stem.position = new Vector3(c[0], 1.1, c[1]);
      metal.addMesh(stem);
    });
  }

  /** 송도컨벤시아: 낮고 넓은 전시장, 지붕은 긴 축을 따라 되풀이되는 세모 봉우리(톱날·산 모양). 근사 모양 */
  private convensia(pts: XY[], h: number, wall: Geo, roofG: Geo) {
    const eave = Math.round(h * 0.6);
    const rise = h - eave;
    wall.walls(pts, 0, eave, 4, 6);
    const ob = orientedBox(pts);
    const v: XY = [-ob.u[1], ob.u[0]];
    const k = Math.max(2, Math.round(ob.len / 24));
    const W = ob.len / k;
    const far = ob.wid + 10;
    const half = (a: number, b: number): XY[] => {
      const p = (t: number, s: number): XY => [ob.c[0] + ob.u[0] * t + v[0] * s, ob.c[1] + ob.u[1] * t + v[1] * s];
      return [p(a, -far), p(b, -far), p(b, far), p(a, far)];
    };
    const proj = (p: XY) => (p[0] - ob.c[0]) * ob.u[0] + (p[1] - ob.c[1]) * ob.u[1];
    for (let i = 0; i < k; i++) {
      const a = -ob.len / 2 + i * W;
      const m = a + W / 2;
      for (const [s0, s1, up] of [
        [a, m, true],
        [m, a + W, false],
      ] as const) {
        const piece = clipToConvex(pts, half(s0, s1));
        if (piece.length < 3 || Math.abs(polygonArea(piece)) < 1) continue;
        const z = (p: XY) =>
          eave + rise * Math.max(0, Math.min(1, up ? (proj(p) - s0) / (s1 - s0) : (s1 - proj(p)) / (s1 - s0)));
        roofG.cap(piece, z, 0.2);
        // 바깥 윤곽 쪽 변만 처마에서 지붕까지 벽(나눈 자리의 변은 이웃 조각 지붕과 이어진다)
        const ccw = polygonArea(piece) > 0;
        const ring = ccw ? piece : piece.slice().reverse();
        for (let e = 0; e < ring.length; e++) {
          const p = ring[e];
          const q = ring[(e + 1) % ring.length];
          const onCut = (t: number) => Math.abs(proj(p) - t) < 0.05 && Math.abs(proj(q) - t) < 0.05;
          if (onCut(s0) || onCut(s1)) continue;
          if (z(p) - eave < 0.05 && z(q) - eave < 0.05) continue;
          wall.wall(p, q, eave, z(p), z(q), 0, 1, eave / 6, z(p) / 6, z(q) / 6);
        }
      }
    }
  }

  // ── 나무: 공원·정원 안(길·물·광장·건물 피함), 큰길 가로수 ──
  private trees(idx: RealIndex) {
    const spots: { p: XY; s: number; pine: boolean }[] = [];
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return seed / 4294967296;
    };
    const free = (p: XY) =>
      idx.roadAt(p, 2) < 0 &&
      !idx.onPath(p, 1.2) &&
      !idx.inKind("water", p) &&
      !idx.inKind("plaza", p) &&
      !idx.inKind("building", p, 2.5);
    for (const a of this.city.areas) {
      if (a.kind !== "green" && a.kind !== "island") continue;
      if (a.name === "Songdo Shopping") continue; // 단지 전체를 덮은 공원 태그(건물·길이 많다)
      const area = Math.abs(polygonArea(a.pts));
      const n = Math.min(1600, Math.floor(area / (a.use === "garden" ? 160 : 230)));
      const xs = a.pts.map((p) => p[0]);
      const ys = a.pts.map((p) => p[1]);
      const [bx0, bx1, by0, by1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      for (let k = 0, tries = 0; k < n && tries < n * 4; tries++) {
        const p: XY = [bx0 + rnd() * (bx1 - bx0), by0 + rnd() * (by1 - by0)];
        if (!pointInPolygon(p, a.pts) || !free(p)) continue;
        spots.push({ p, s: 0.8 + rnd() * 0.5, pine: rnd() < 0.3 });
        k++;
      }
    }
    for (const r of this.city.roads) {
      if (r.cls !== "secondary" && r.cls !== "tertiary") continue;
      const L = polylineLength(r.pts);
      for (let s = 6; s < L - 6; s += 9) {
        const q = alongPolyline(r.pts, s);
        for (const sg of r.oneway ? [1] : [-1, 1]) {
          const off = r.w / 2 + 2;
          const p: XY = [q.p[0] + q.dir[1] * off * sg, q.p[1] - q.dir[0] * off * sg];
          if (!free(p)) continue;
          if (this.city.junctions.some((j) => Math.hypot(j.x - p[0], j.y - p[1]) < 24)) continue;
          spots.push({ p, s: 0.75 + rnd() * 0.25, pine: false });
        }
      }
    }
    const trunk = CreateCylinder(
      "rcTrunk",
      { diameterTop: 0.22, diameterBottom: 0.32, height: 1, tessellation: 5 },
      this.scene,
    );
    const crown = CreateSphere("rcCrown", { diameter: 1, segments: 4 }, this.scene);
    const pine = CreateCylinder(
      "rcPine",
      { diameterTop: 0, diameterBottom: 1, height: 1, tessellation: 6 },
      this.scene,
    );
    trunk.material = this.mat("trunk", new Color3(0.36, 0.27, 0.18));
    crown.material = this.mat("crown", new Color3(0.24, 0.42, 0.18));
    pine.material = this.mat("pine", new Color3(0.14, 0.32, 0.17));
    const tm: number[] = [];
    const cm: number[] = [];
    const pm: number[] = [];
    const put = (arr: number[], sx: number, sy: number, x: number, z: number, y: number, rot: number) =>
      Matrix.Compose(
        new Vector3(sx, sy, sx),
        Quaternion.RotationYawPitchRoll(rot, 0, 0),
        new Vector3(x, z, y),
      ).copyToArray(arr, arr.length);
    for (const { p, s, pine: isPine } of spots) {
      const h = 7 * s;
      const rot = (p[0] * 13.1 + p[1] * 7.7) % 6.28;
      put(tm, 1, h * 0.45, p[0], h * 0.225, p[1], rot);
      if (isPine) put(pm, 3 * s, h * 0.75, p[0], h * 0.6, p[1], rot);
      else put(cm, 4.2 * s, 3.8 * s, p[0], h * 0.68, p[1], rot);
    }
    for (const [mesh, arr] of [
      [trunk, tm],
      [crown, cm],
      [pine, pm],
    ] as const) {
      mesh.parent = this.root;
      mesh.isPickable = false;
      if (!arr.length) {
        mesh.setEnabled(false);
        continue;
      }
      mesh.thinInstanceSetBuffer("matrix", new Float32Array(arr), 16, true);
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.receiveShadows = true;
      this.meshes.push(mesh);
    }
    this.stats.trees = spots.length;
  }

  dispose() {
    for (const m of this.meshes) m.dispose();
    for (const t of this.texs) t.dispose();
    for (const m of this.mats) m.dispose();
    this.meshes = [];
    this.facadeMats.clear();
  }
}
