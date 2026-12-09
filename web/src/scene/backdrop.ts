// 원경 배경: 연습장(시뮬레이션 공간) 바깥을 비워 두지 않고 그 과정에 맞는 풍경을 깐다.
//  - 땅: 연습장 둘레에 구멍을 뚫은 큰 지형 한 장. 연습장 가장자리 높이를 그대로 이어 받아(지형이면 지형 높이) 바깥으로
//    들판·언덕을 거쳐 멀리 산줄기로 올라간다(우리나라처럼 어디서나 산이 보이게).
//  - 시가지(정찰): 연습장 밖으로도 길과 건물 블록이 계속 이어지고, 그 뒤에 산.
//  - 해안·갯벌: 북쪽은 바다(수면 아래로 내려감)와 섬들, 남쪽 뒤로 산.
//  - 강: 연습장 남북으로 강줄기가 이어진다.
//  - 들(1종 시험장·방제·FPV): 논밭 무늬, 마을(색 지붕 집), 비닐하우스, 뒤에 산.
// 멀리 있는 것일수록 하늘색에 섞어(대기 원근) 흐리게 한다. 충돌·채점과는 상관없는 그림이다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector4 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";

export type BackdropKind = "rural" | "city" | "forest" | "coast" | "tidal" | "river";

export interface BackdropSpec {
  kind: BackdropKind;
  /** 구멍(연습장 바닥이 덮는 곳) [x0, y0, x1, y1] */
  rect: [number, number, number, number];
  /** 가장자리 높이(지형). 없으면 edgeZ */
  edge?: (x: number, y: number) => number;
  edgeZ?: number;
  /** 구멍 가장자리 꼭짓점 간격(지형 칸과 같게 하면 틈이 없다) */
  step?: number;
  /** 수면 높이(해안·갯벌·강) */
  waterLevel?: number;
  /** 시가지: 남북 길(x)·동서 길(y) 자리 — 연습장 밖으로 이어 간다 */
  city?: { xs: number[]; ys: number[]; district?: string };
  seed?: number;
}

const FAR = 6500;
const SKY = new Color3(0.64, 0.76, 0.88);

/** 결정적 값 잡음 */
function hash(ix: number, iy: number, seed: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, seed: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  const u = s(fx);
  const v = s(fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, seed: number, oct = 4) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let k = 0; k < oct; k++) {
    sum += amp * vnoise(x * f, y * f, seed + k * 101);
    f *= 2.03;
    amp *= 0.5;
  }
  return sum / (1 - Math.pow(0.5, oct));
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 산줄기: 능선이 날카로운 잡음(0~1) */
const ridge = (x: number, y: number, seed: number) => {
  const n = fbm(x, y, seed, 5);
  return 1 - Math.abs(n * 2 - 1);
};

export class Backdrop {
  private root: TransformNode;
  private mats: StandardMaterial[] = [];
  private texs: Texture[] = [];
  private seed: number;

  constructor(
    private scene: Scene,
    private spec: BackdropSpec,
  ) {
    this.root = new TransformNode("backdrop", scene);
    this.seed = (spec.seed ?? 7) | 0;
    this.buildGround();
    if (spec.kind === "city" && spec.city) this.buildCity(spec.city);
    if (spec.kind === "rural") this.buildVillages();
  }

  dispose() {
    this.root.dispose(false, true);
    for (const m of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
  }

  private mat(name: string, c: Color3) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = c;
    m.specularColor = Color3.Black();
    this.mats.push(m);
    return m;
  }

  /** 구멍 가장자리에서 바깥으로 거리 */
  private dist(x: number, y: number) {
    const [x0, y0, x1, y1] = this.spec.rect;
    const dx = Math.max(x0 - x, 0, x - x1);
    const dy = Math.max(y0 - y, 0, y - y1);
    return Math.hypot(dx, dy);
  }

  private edgeAt(x: number, y: number) {
    const [x0, y0, x1, y1] = this.spec.rect;
    const ex = Math.max(x0, Math.min(x1, x));
    const ey = Math.max(y0, Math.min(y1, y));
    return this.spec.edge ? this.spec.edge(ex, ey) : (this.spec.edgeZ ?? 0);
  }

  /** 강줄기(가장자리에서 물에 잠긴 구간을 남북으로 이어 간다): [가운데 x, 반폭] — 북쪽·남쪽 */
  private riverSpan = new Map<"n" | "s", [number, number]>();
  private findRiver() {
    const { rect, waterLevel, edge, step } = this.spec;
    if (waterLevel === undefined || !edge) return;
    const [x0, y0, x1, y1] = rect;
    for (const [k, y] of [
      ["n", y1],
      ["s", y0],
    ] as const) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let x = x0; x <= x1; x += step ?? 4)
        if (edge(x, y) < waterLevel) {
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      if (hi > lo) this.riverSpan.set(k, [(lo + hi) / 2, (hi - lo) / 2 + 2]);
    }
  }

  /** 바깥 땅 높이(가장자리에서 멀어질수록 이 값으로) */
  private farHeight(x: number, y: number, d: number) {
    const s = this.seed;
    const k = this.spec.kind;
    const [, , , y1] = this.spec.rect;
    const lvl = this.spec.waterLevel ?? 0;
    // 산줄기: 가까이는 낮은 언덕, 멀리 갈수록 높은 산(우리나라 어디서나 보이는 산)
    const near = k === "forest" ? 0 : k === "city" ? 1400 : k === "river" ? 300 : 650;
    const far = near + (k === "forest" ? 900 : 1400);
    const amp = k === "forest" ? 420 : k === "city" ? 520 : 460;
    const mount = smooth(near, far, d) * amp * (0.35 + 0.65 * ridge(x / 1400, y / 1400, s));
    const hills = smooth(0, 400, d) * (k === "city" ? 0 : 12) * fbm(x / 260, y / 260, s + 7);
    let h = mount + hills;
    if (k === "coast" || k === "tidal") {
      // 북쪽은 바다: 연습장 북쪽 가장자리 너머(동서 가장자리도 물에 잠긴 곳이면 바다)
      const north = y > y1 - 40 ? smooth(y1 - 40, y1 + 120, y) : 0;
      const wet = this.edgeAt(x, y) < lvl ? 1 : 0;
      const sea = Math.max(north, wet * smooth(0, 60, d));
      // 섬: 바다 멀리 둥근 산
      const isl = Math.max(0, fbm(x / 700, y / 700, s + 31, 3) - 0.56) * 900 * smooth(y1 + 500, y1 + 1200, y);
      const seaH = lvl - 7 + isl;
      // 바다 쪽 뒤로는 산을 두지 않는다(남쪽 육지 뒤에만)
      const landMount = y < y1 ? mount : mount * (1 - smooth(y1, y1 + 300, y));
      h = (landMount + hills + Math.max(0, lvl) + 2) * (1 - sea) + seaH * sea;
    } else if (k === "river") {
      h = Math.max(h, lvl + 1.5);
      const [, ry0, , ry1] = this.spec.rect;
      const span = y > ry1 ? this.riverSpan.get("n") : y < ry0 ? this.riverSpan.get("s") : undefined;
      if (span) {
        const off = Math.abs(x - span[0]);
        const bank = smooth(span[1], span[1] + 25, off);
        h = (lvl - 1.5) * (1 - bank) + h * bank;
      }
    }
    return h;
  }

  private height(x: number, y: number) {
    const d = this.dist(x, y);
    if (d <= 0) return this.edgeAt(x, y);
    const e = this.edgeAt(x, y);
    const w = smooth(0, this.spec.kind === "forest" ? 160 : 260, d);
    return e * (1 - w) + this.farHeight(x, y, d) * w;
  }

  private color(x: number, y: number, z: number, d: number): [number, number, number] {
    const k = this.spec.kind;
    const s = this.seed;
    const lvl = this.spec.waterLevel ?? -Infinity;
    const n = fbm(x / 90, y / 90, s + 3, 3);
    let c: [number, number, number];
    if (z < lvl - 0.3)
      c = [0.55, 0.5, 0.38]; // 물 밑(모래·뻘)
    else if (z > 260) {
      // 높은 산: 숲 사이로 바위
      const rock = smooth(260, 520, z) * 0.5;
      c = [0.2 + rock * 0.3, 0.3 + rock * 0.15, 0.18 + rock * 0.25];
    } else if (z > 25 || (k === "forest" && d > 30)) {
      // 산: 짙은 숲(소나무·참나무)
      c = [0.16 + 0.06 * n, 0.3 + 0.08 * n, 0.15 + 0.04 * n];
    } else if (k === "city") {
      c = [0.4 + 0.05 * n, 0.4 + 0.05 * n, 0.41 + 0.05 * n];
    } else {
      // 들: 논(초록)·밭(갈색)·과수원 조각보
      const cx = Math.floor(x / 55);
      const cy = Math.floor(y / 38);
      const p = hash(cx, cy, s + 11);
      c =
        p < 0.45
          ? [0.34 + 0.05 * n, 0.5 + 0.06 * n, 0.24]
          : p < 0.7
            ? [0.5 + 0.05 * n, 0.44 + 0.04 * n, 0.3]
            : p < 0.85
              ? [0.28, 0.42 + 0.05 * n, 0.2]
              : [0.42, 0.47, 0.3];
      if (k === "coast" || k === "tidal") c = [0.42 + 0.05 * n, 0.46, 0.3];
    }
    // 대기 원근: 멀수록 하늘색에 섞는다
    const haze = Math.pow(smooth(150, FAR * 0.9, d), 0.7) * 0.8;
    return [c[0] + (SKY.r - c[0]) * haze, c[1] + (SKY.g - c[1]) * haze, c[2] + (SKY.b - c[2]) * haze];
  }

  /** 구멍 가장자리는 촘촘히(지형 칸과 같게), 바깥은 점점 성기게 나눈 격자선 */
  private lines(a: number, b: number, step: number) {
    const out: number[] = [];
    for (let v = a; v < b - 1e-6; v += step) out.push(v);
    out.push(b);
    let gap = step * 1.5;
    for (let v = b + gap; v < b + FAR; v += gap, gap = Math.min(gap * 1.16, 420)) out.push(v);
    out.push(b + FAR);
    const before: number[] = [];
    gap = step * 1.5;
    for (let v = a - gap; v > a - FAR; v -= gap, gap = Math.min(gap * 1.16, 420)) before.unshift(v);
    before.unshift(a - FAR);
    return [...before, ...out];
  }

  private buildGround() {
    const [x0, y0, x1, y1] = this.spec.rect;
    if (this.spec.kind === "river") this.findRiver();
    const step = this.spec.step ?? 10;
    const xs = this.lines(x0, x1, step);
    const ys = this.lines(y0, y1, step);
    const W = xs.length;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j < ys.length; j++)
      for (let i = 0; i < W; i++) {
        const x = xs[i];
        const y = ys[j];
        const z = this.height(x, y);
        positions.push(x, z, y);
        const [r, g, b] = this.color(x, y, z, this.dist(x, y));
        colors.push(r, g, b, 1);
      }
    for (let j = 0; j + 1 < ys.length; j++)
      for (let i = 0; i + 1 < W; i++) {
        const cx = (xs[i] + xs[i + 1]) / 2;
        const cy = (ys[j] + ys[j + 1]) / 2;
        if (cx > x0 && cx < x1 && cy > y0 && cy < y1) continue; // 연습장(구멍)
        const a = j * W + i;
        indices.push(a, a + 1, a + W, a + 1, a + W + 1, a + W);
      }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.colors = colors;
    const mesh = new Mesh("backdropGround", this.scene);
    vd.applyToMesh(mesh);
    const m = this.mat("backdropGroundMat", new Color3(1, 1, 1));
    mesh.material = m;
    mesh.isPickable = false;
    mesh.parent = this.root;
    mesh.freezeWorldMatrix();
  }

  /** 창문 무늬(한 칸 = 한 층 × 한 칸, 3m) */
  private facade(name: string, wall: string, win: string) {
    const t = new DynamicTexture(name, { width: 64, height: 64 }, this.scene, true);
    const g = t.getContext() as unknown as CanvasRenderingContext2D;
    g.fillStyle = wall;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = win;
    g.fillRect(10, 16, 44, 30);
    t.update();
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    this.texs.push(t);
    const m = this.mat(`${name}-m`, new Color3(1, 1, 1));
    m.diffuseTexture = t;
    return m;
  }

  /** 시가지: 연습장 밖으로 같은 길 줄을 이어 가며 블록마다 건물(가까이는 상가·사무실, 멀리 아파트 단지) */
  private buildCity(c: { xs: number[]; ys: number[]; district?: string }) {
    // 지역 유형: 공업 단지·구도심은 낮게(공장·저층 상가), 주거 단지는 아파트가 많게
    const low = c.district === "industrial" || c.district === "oldtown";
    const hMul = c.district === "industrial" ? 0.35 : c.district === "oldtown" ? 0.45 : 1;
    const aptShare = c.district === "residential" ? 0.25 : low ? 1.01 : 0.55;
    const [x0, y0, x1, y1] = this.spec.rect;
    const extend = (vals: number[], lo: number, hi: number, pitch: number) => {
      const out = vals.slice().sort((a, b) => a - b);
      while (out[0] > lo) out.unshift(out[0] - pitch);
      while (out[out.length - 1] < hi) out.push(out[out.length - 1] + pitch);
      return out;
    };
    const R = 1000;
    const gx = extend(c.xs, x0 - R, x1 + R, 64);
    const gy = extend(c.ys, y0 - R, y1 + R, 52);
    const styles = [
      this.facade("bdWallA", "#b9b2a6", "#4f6474"),
      this.facade("bdWallB", "#9aa3ab", "#3c5262"),
      this.facade("bdWallC", "#c8c2b4", "#5a6b78"),
      this.facade("bdWallD", "#8f8577", "#43535f"),
      this.facade("bdApt", "#e4e1d8", "#6a7f8e"),
    ];
    const roof = this.mat("bdRoof", new Color3(0.35, 0.36, 0.37));
    const bins = new Map<StandardMaterial, Mesh[]>();
    const put = (m: StandardMaterial, mesh: Mesh) => {
      const l = bins.get(m) ?? [];
      l.push(mesh);
      bins.set(m, l);
    };
    const s = this.seed;
    const road = 12;
    for (let a = 0; a + 1 < gx.length; a++)
      for (let b = 0; b + 1 < gy.length; b++) {
        const bx0 = gx[a] + road / 2 + 3;
        const bx1 = gx[a + 1] - road / 2 - 3;
        const by0 = gy[b] + road / 2 + 3;
        const by1 = gy[b + 1] - road / 2 - 3;
        if (bx1 - bx0 < 8 || by1 - by0 < 8) continue;
        // 연습장(시가지) 안 블록은 그 장면이 그린다
        if (bx1 > x0 - 2 && bx0 < x1 + 2 && by1 > y0 - 2 && by0 < y1 + 2) continue;
        const cx = (bx0 + bx1) / 2;
        const cy = (by0 + by1) / 2;
        const d = this.dist(cx, cy);
        if (d > R) continue;
        const r = hash(a, b, s + 5);
        if (r < 0.06) continue; // 공원·주차장
        // 멀리(500m 밖)는 블록마다 큰 건물 하나(그려야 할 상자를 줄인다)
        if (d > 500) {
          const h = Math.max(7, (12 + hash(a, b, s + 41) * (r > aptShare ? 60 : 30)) * hMul);
          this.boxB(
            put,
            styles[r > aptShare ? 4 : Math.floor(hash(a, b, s + 43) * 4)],
            null,
            cx,
            cy,
            bx1 - bx0,
            (by1 - by0) * 0.8,
            h,
          );
          continue;
        }
        const apt = d > 250 && r > aptShare;
        if (apt) {
          // 아파트 단지: 긴 판상 동 2~3개(15~25층)
          const n = 2 + Math.floor(hash(a, b, s + 9) * 2);
          for (let k = 0; k < n; k++) {
            const h = 45 + Math.floor(hash(a + k, b, s + 13) * 30);
            const w = (bx1 - bx0) * 0.8;
            const dd = 12;
            const yy = by0 + ((k + 0.5) * (by1 - by0)) / n;
            this.boxB(put, styles[4], roof, cx, yy, w, dd, h);
          }
          continue;
        }
        // 상가·사무실: 블록 길이를 따라 붙은 건물들
        let x = bx0;
        let k = 0;
        while (x < bx1 - 4) {
          const w = Math.min(bx1 - x, 8 + hash(a * 7 + k, b, s + 17) * 16);
          const tall = Math.max(
            6,
            (d < 200 ? 12 + hash(k, a + b, s + 19) * 30 : 9 + hash(k, a + b, s + 19) * 45) * hMul,
          );
          const dd = (by1 - by0) * (0.45 + 0.4 * hash(k, a, s + 23));
          const st = styles[Math.floor(hash(k, b, s + 29) * 4)];
          this.boxB(put, st, roof, x + w / 2, by0 + dd / 2, w - 0.6, dd, tall);
          if (by1 - by0 > 30) {
            const t2 = Math.max(6, (9 + hash(k + 3, a + b, s + 31) * 30) * hMul);
            this.boxB(put, st, roof, x + w / 2, by1 - dd / 2, w - 0.6, dd, t2);
          }
          x += w;
          k++;
        }
      }
    for (const [m, list] of bins) {
      const merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
      if (!merged) continue;
      merged.material = m;
      merged.isPickable = false;
      merged.parent = this.root;
      merged.freezeWorldMatrix();
    }
  }

  /** 건물 상자(옆면은 3m 칸 창문 무늬, 윗면은 옥상 색) */
  private boxB(
    put: (m: StandardMaterial, mesh: Mesh) => void,
    wall: StandardMaterial,
    roof: StandardMaterial | null,
    x: number,
    y: number,
    w: number,
    d: number,
    h: number,
  ) {
    const z = this.height(x, y);
    const u = (v: number) => Math.max(1, Math.round(v / 3));
    const fu = (a: number) => new Vector4(0, 0, u(a), u(h));
    const faceUV = [fu(w), fu(w), fu(d), fu(d), new Vector4(0, 0, 0.01, 0.01), new Vector4(0, 0, 0.01, 0.01)];
    const b = CreateBox("bdB", { width: w, height: h, depth: d, faceUV, wrap: true }, this.scene);
    b.position.set(x, z + h / 2 - 0.2, y);
    put(wall, b);
    if (!roof) return;
    const top = CreateBox("bdR", { width: w - 0.3, height: 0.3, depth: d - 0.3 }, this.scene);
    top.position.set(x, z + h - 0.05, y);
    put(roof, top);
  }

  /** 들: 마을(색 지붕 집 무리)·비닐하우스 줄 */
  private buildVillages() {
    const s = this.seed;
    const walls = this.mat("bdHouse", new Color3(0.86, 0.84, 0.78));
    const roofs = [
      this.mat("bdRoofBlue", new Color3(0.2, 0.36, 0.62)),
      this.mat("bdRoofRed", new Color3(0.62, 0.22, 0.18)),
      this.mat("bdRoofGreen", new Color3(0.24, 0.48, 0.3)),
      this.mat("bdRoofGray", new Color3(0.4, 0.4, 0.42)),
    ];
    const film = this.mat("bdGreenhouse", new Color3(0.9, 0.92, 0.9));
    film.alpha = 0.9;
    const bins = new Map<StandardMaterial, Mesh[]>();
    const put = (m: StandardMaterial, mesh: Mesh) => {
      const l = bins.get(m) ?? [];
      l.push(mesh);
      bins.set(m, l);
    };
    const [x0, y0, x1, y1] = this.spec.rect;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const R0 = Math.max(x1 - x0, y1 - y0) / 2;
    for (let v = 0; v < 26; v++) {
      const ang = hash(v, 1, s) * Math.PI * 2;
      const r = R0 + 120 + hash(v, 2, s) * 650;
      const vx = cx + Math.cos(ang) * r;
      const vy = cy + Math.sin(ang) * r;
      if (this.dist(vx, vy) < 60 || this.height(vx, vy) > 20) continue;
      if (hash(v, 3, s) < 0.45) {
        // 비닐하우스 단지: 길쭉한 반원통 줄
        const n = 4 + Math.floor(hash(v, 4, s) * 6);
        const rot = hash(v, 5, s) < 0.5 ? 0 : Math.PI / 2;
        for (let k = 0; k < n; k++) {
          const ox = (k - n / 2) * 9;
          const px = vx + (rot ? 0 : ox);
          const py = vy + (rot ? ox : 0);
          const g = CreateBox("bdGh", { width: 6.5, height: 2.8, depth: 48 }, this.scene);
          g.rotation.y = rot;
          g.position.set(px, this.height(px, py) + 1.3, py);
          put(film, g);
        }
        continue;
      }
      // 마을: 집 6~16채
      const n = 6 + Math.floor(hash(v, 6, s) * 10);
      for (let k = 0; k < n; k++) {
        const px = vx + (hash(v, 10 + k, s) - 0.5) * 90;
        const py = vy + (hash(v, 40 + k, s) - 0.5) * 70;
        if (this.dist(px, py) < 25) continue;
        const z = this.height(px, py);
        const w = 8 + hash(v, 70 + k, s) * 6;
        const d = 6 + hash(v, 90 + k, s) * 3;
        const h = hash(v, 110 + k, s) < 0.2 ? 6.5 : 3.6;
        const body = CreateBox("bdHs", { width: w, height: h, depth: d }, this.scene);
        body.position.set(px, z + h / 2 - 0.1, py);
        put(walls, body);
        const roof = CreateBox("bdHr", { width: w + 0.8, height: 0.5, depth: d + 0.8 }, this.scene);
        roof.position.set(px, z + h + 0.15, py);
        put(roofs[Math.floor(hash(v, 130 + k, s) * roofs.length)], roof);
      }
    }
    for (const [m, list] of bins) {
      const merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
      if (!merged) continue;
      merged.material = m;
      merged.isPickable = false;
      merged.parent = this.root;
      merged.freezeWorldMatrix();
    }
  }
}
