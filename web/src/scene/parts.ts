// 조립 기체의 부품을 실물 구조대로 짓는 도구: 모서리를 다듬은 덩어리·깎은 판·돌림 형상을 재질별로 모아 한 메시로 합친다.
// 금속은 작은 주변 비침 텍스처로 반짝이게 한다(별도 그림 파일 없이 화면에서 그린다).
import earcut from "earcut";
import type { Scene } from "@babylonjs/core/scene";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";

/** 판 위의 점(오른쪽 x, 앞 z) */
export type P2 = [number, number];
/** 놓을 자리: 위치와 회전(라디안) */
export interface At {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** 모서리가 둥근 네모 외곽선 */
export function roundRect(w: number, d: number, r: number, cx = 0, cz = 0, seg = 4): P2[] {
  const out: P2[] = [];
  const q = Math.min(r, w / 2, d / 2);
  if (q <= 0 || seg < 1)
    return [
      [cx + w / 2, cz + d / 2],
      [cx - w / 2, cz + d / 2],
      [cx - w / 2, cz - d / 2],
      [cx + w / 2, cz - d / 2],
    ];
  for (const [sx, sz, a0] of [
    [1, 1, 0],
    [-1, 1, 90],
    [-1, -1, 180],
    [1, -1, 270],
  ])
    for (let k = 0; k <= seg; k++) {
      const a = ((a0 + (k * 90) / seg) * Math.PI) / 180;
      out.push([cx + sx * (w / 2 - q) + q * Math.cos(a), cz + sz * (d / 2 - q) + q * Math.sin(a)]);
    }
  return out;
}
export const circle = (r: number, cx = 0, cz = 0, seg = 20): P2[] =>
  Array.from({ length: seg }, (_, k) => {
    const a = (k / seg) * Math.PI * 2;
    return [cx + r * Math.cos(a), cz + r * Math.sin(a)];
  });
/** 부채꼴 창(모터 벨 윗면의 살 사이) */
export function sector(r0: number, r1: number, a0: number, a1: number, seg = 5): P2[] {
  const arc = (r: number, a: number, b: number): P2[] =>
    Array.from({ length: seg + 1 }, (_, k) => {
      const t = a + ((b - a) * k) / seg;
      return [r * Math.cos(t), r * Math.sin(t)];
    });
  return [...arc(r1, a0, a1), ...arc(r0, a1, a0)];
}

/** 삼각형 모음(한 재질) */
class Geo {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  vert(p: Vector3, n: Vector3, u: number, v: number) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }
  /** 겉면이 법선 쪽을 보게 감는 방향을 맞춘다 */
  tri(a: number, b: number, c: number) {
    const p = (i: number) => V(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    const n = V(this.nor[a * 3], this.nor[a * 3 + 1], this.nor[a * 3 + 2]);
    const f = Vector3.Cross(p(a).subtract(p(b)), p(c).subtract(p(b)));
    if (Vector3.Dot(f, n) >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }
}

/** 부품 하나를 이루는 모양들을 재질별로 모은다 */
export class Kit {
  readonly geos = new Map<string, Geo>();
  private geo(mat: string) {
    let g = this.geos.get(mat);
    if (!g) this.geos.set(mat, (g = new Geo()));
    return g;
  }
  private static place(at: At = {}) {
    const m = Matrix.Compose(
      Vector3.One(),
      Quaternion.FromEulerAngles(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0),
      V(at.x ?? 0, at.y ?? 0, at.z ?? 0),
    );
    return {
      p: (x: number, y: number, z: number) => Vector3.TransformCoordinates(V(x, y, z), m),
      n: (x: number, y: number, z: number) => Vector3.TransformNormal(V(x, y, z), m),
    };
  }

  /** 볼록한 외곽선을 높이마다 안으로 들여 가며 쌓은 덩어리(모서리 다듬기) */
  private loft(mat: string, out: P2[], levels: [number, number][], at?: At) {
    const g = this.geo(mat);
    const t = Kit.place(at);
    const n = out.length;
    // 꼭짓점마다 안쪽 방향(양옆 변 법선의 평균)
    const area = out.reduce((s, [x, z], i) => {
      const [x2, z2] = out[(i + 1) % n];
      return s + x * z2 - x2 * z;
    }, 0);
    const sg = area > 0 ? 1 : -1;
    const edge = (i: number): P2 => {
      const [x, z] = out[(i + n) % n];
      const [x2, z2] = out[(i + 1 + n) % n];
      const l = Math.hypot(x2 - x, z2 - z) || 1;
      return [(sg * (z2 - z)) / l, (-sg * (x2 - x)) / l];
    };
    const mid = (i: number): P2 => {
      const a = edge(i - 1);
      const b = edge(i);
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    const ring = (inset: number) =>
      out.map(([x, z], i): P2 => {
        const m = mid(i);
        const e = edge(i);
        const k = inset / Math.max(0.5, m[0] * e[0] + m[1] * e[1]);
        return [x - m[0] * k, z - m[1] * k];
      });
    const xs = out.map((p) => p[0]);
    const zs = out.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const cap = (y: number, inset: number, up: number) => {
      const r = ring(inset);
      const nn = t.n(0, up, 0);
      const ids = r.map(([x, z]) => g.vert(t.p(x, y, z), nn, (x - x0) / (x1 - x0), (z - z0) / (z1 - z0)));
      for (let i = 1; i < n - 1; i++) g.tri(ids[0], ids[i], ids[i + 1]);
    };
    cap(levels[0][0], levels[0][1], -1);
    cap(levels[levels.length - 1][0], levels[levels.length - 1][1], 1);
    for (let L = 0; L < levels.length - 1; L++) {
      const [ya, ia] = levels[L];
      const [yb, ib] = levels[L + 1];
      const ra = ring(ia);
      const rb = ring(ib);
      const h = Math.hypot(yb - ya, ib - ia) || 1;
      const ny = (ib - ia) / h;
      const nh = (yb - ya) / h;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const e = edge(i);
        const soft = (k: number, o: P2) => (o[0] * e[0] + o[1] * e[1] > 0.8 ? mid(k) : e);
        const na = soft(i, edge(i - 1));
        const nb = soft(j, edge(i + 1));
        const v = [
          g.vert(t.p(ra[i][0], ya, ra[i][1]), t.n(na[0] * nh, ny, na[1] * nh), 0, 0),
          g.vert(t.p(ra[j][0], ya, ra[j][1]), t.n(nb[0] * nh, ny, nb[1] * nh), 1, 0),
          g.vert(t.p(rb[j][0], yb, rb[j][1]), t.n(nb[0] * nh, ny, nb[1] * nh), 1, 1),
          g.vert(t.p(rb[i][0], yb, rb[i][1]), t.n(na[0] * nh, ny, na[1] * nh), 0, 1),
        ];
        g.tri(v[0], v[1], v[2]);
        g.tri(v[0], v[2], v[3]);
      }
    }
  }

  /** 모서리를 다듬은 상자(가운데 기준). r: 세로 모서리 둥글기, c: 위아래 모따기 */
  slab(mat: string, w: number, h: number, d: number, at?: At, r = 0.0015, c = 0.0006) {
    return this.solid(mat, roundRect(w, d, r, 0, 0, 3), h, at, c);
  }
  /** 볼록한 외곽선을 높이 h로 세운 덩어리(가운데 기준) */
  solid(mat: string, out: P2[], h: number, at?: At, c = 0.0004) {
    const levels: [number, number][] = [
      [-h / 2, c],
      [-h / 2 + c, 0],
      [h / 2 - c, 0],
      [h / 2, c],
    ];
    this.loft(mat, out, c > 0 ? levels : [levels[0], levels[3]], at);
    return this;
  }
  /** 각진 작은 상자(소자·핀) */
  box(mat: string, w: number, h: number, d: number, at?: At) {
    return this.solid(mat, roundRect(w, d, 0, 0, 0, 0), h, at, 0);
  }

  /** 구멍 뚫린 판(아무 외곽선). tile: 무늬 한 칸의 크기(m) */
  plate(mat: string, out: P2[], holes: P2[][], h: number, at?: At, tile = 0.02, edgeMat = mat) {
    const g = this.geo(mat);
    const t = Kit.place(at);
    const flat = [...out, ...holes.flat()];
    const starts: number[] = [];
    let k = out.length;
    for (const o of holes) {
      starts.push(k);
      k += o.length;
    }
    const tris = earcut(flat.flat(), starts);
    for (const up of [-1, 1]) {
      const n = t.n(0, up, 0);
      const ids = flat.map(([x, z]) => g.vert(t.p(x, (up * h) / 2, z), n, x / tile, z / tile));
      for (let i = 0; i < tris.length; i += 3) g.tri(ids[tris[i]], ids[tris[i + 1]], ids[tris[i + 2]]);
    }
    const eg = this.geo(edgeMat);
    [out, ...holes].forEach((loop, li) => {
      const n = loop.length;
      const area = loop.reduce((s, [x, z], i) => {
        const [x2, z2] = loop[(i + 1) % n];
        return s + x * z2 - x2 * z;
      }, 0);
      const sg = (area > 0 ? 1 : -1) * (li ? -1 : 1);
      const e = loop.map(([x, z], i): P2 => {
        const [x2, z2] = loop[(i + 1) % n];
        const l = Math.hypot(x2 - x, z2 - z) || 1;
        return [(sg * (z2 - z)) / l, (-sg * (x2 - x)) / l];
      });
      const soft = (a: P2, b: P2): P2 => {
        if (a[0] * b[0] + a[1] * b[1] < 0.8) return a;
        const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
        return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
      };
      let run = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const na = soft(e[i], e[(i + n - 1) % n]);
        const nb = soft(e[i], e[j]);
        const len = Math.hypot(loop[j][0] - loop[i][0], loop[j][1] - loop[i][1]);
        const [u0, u1] = [run / tile, (run + len) / tile];
        run += len;
        const v = [
          eg.vert(t.p(loop[i][0], -h / 2, loop[i][1]), t.n(na[0], 0, na[1]), u0, 0),
          eg.vert(t.p(loop[j][0], -h / 2, loop[j][1]), t.n(nb[0], 0, nb[1]), u1, 0),
          eg.vert(t.p(loop[j][0], h / 2, loop[j][1]), t.n(nb[0], 0, nb[1]), u1, h / tile),
          eg.vert(t.p(loop[i][0], h / 2, loop[i][1]), t.n(na[0], 0, na[1]), u0, h / tile),
        ];
        eg.tri(v[0], v[1], v[2]);
        eg.tri(v[0], v[2], v[3]);
      }
    });
    return this;
  }

  /** 돌림 형상: [반지름, 높이] 점들을 바깥 면이 오른쪽이 되게(아래 → 바깥 → 위) 잇는다. tile을 주면 무늬를 실제 크기로 */
  lathe(mat: string, prof: P2[], seg = 24, at?: At, tile = 0) {
    const g = this.geo(mat);
    const t = Kit.place(at);
    const segN = prof.slice(1).map(([r, y], i): P2 => {
      const [r0, y0] = prof[i];
      const l = Math.hypot(r - r0, y - y0) || 1;
      return [(y - y0) / l, -(r - r0) / l];
    });
    const ys = prof.map((p) => p[1]);
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const rMax = Math.max(...prof.map((p) => p[0]));
    const mix = (a: P2, b?: P2): P2 => {
      if (!b || a[0] * b[0] + a[1] * b[1] < 0.72) return a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    for (let i = 0; i < segN.length; i++) {
      const na = mix(segN[i], segN[i - 1]);
      const nb = mix(segN[i], segN[i + 1]);
      const row = (r: number, y: number, n: P2) =>
        Array.from({ length: seg + 1 }, (_, k) => {
          const a = (k / seg) * Math.PI * 2;
          const u = tile ? (Math.round((Math.PI * 2 * rMax) / tile) * k) / seg : k / seg;
          return g.vert(
            t.p(r * Math.cos(a), y, r * Math.sin(a)),
            t.n(n[0] * Math.cos(a), n[1], n[0] * Math.sin(a)),
            u,
            tile ? y / tile : (y - y0) / (y1 - y0 || 1),
          );
        });
      const A = row(prof[i][0], prof[i][1], na);
      const B = row(prof[i + 1][0], prof[i + 1][1], nb);
      for (let k = 0; k < seg; k++) {
        if (prof[i][0] > 1e-7) g.tri(A[k], A[k + 1], B[k + 1]);
        if (prof[i + 1][0] > 1e-7) g.tri(A[k], B[k + 1], B[k]);
      }
    }
    return this;
  }
  /** 모따기한 원기둥(가운데 기준) */
  rod(mat: string, r: number, h: number, at?: At, seg = 16, c = Math.min(r, h) * 0.12, tile = 0) {
    return this.lathe(
      mat,
      [
        [0, -h / 2],
        [r - c, -h / 2],
        [r, -h / 2 + c],
        [r, h / 2 - c],
        [r - c, h / 2],
        [0, h / 2],
      ],
      seg,
      at,
      tile,
    );
  }
  /** 속 빈 관(가운데 기준) */
  pipe(mat: string, r1: number, r0: number, h: number, at?: At, seg = 20, tile = 0) {
    return this.lathe(
      mat,
      [
        [r0, h / 2],
        [r0, -h / 2],
        [r1, -h / 2],
        [r1, h / 2],
        [r0, h / 2],
      ],
      seg,
      at,
      tile,
    );
  }

  /** 점들을 잇는 둥근 줄(전선·케이블). 양 끝은 막는다 */
  tube(mat: string, path: Vector3[], r: number, seg = 8) {
    const g = this.geo(mat);
    // 줄이 꼬이지 않게 앞 단면의 방향을 이어받는다
    let side: Vector3 | null = null;
    const rows = path.map((p, i) => {
      const d = path[Math.min(path.length - 1, i + 1)].subtract(path[Math.max(0, i - 1)]).normalize();
      const seed: Vector3 = side ?? (Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0));
      side = seed.subtract(d.scale(Vector3.Dot(seed, d))).normalize();
      const up = Vector3.Cross(d, side);
      return Array.from({ length: seg + 1 }, (_, k) => {
        const a = (k / seg) * Math.PI * 2;
        const n = side!.scale(Math.cos(a)).add(up.scale(Math.sin(a)));
        return g.vert(p.add(n.scale(r)), n, k / seg, i / (path.length - 1));
      });
    });
    for (let i = 1; i < rows.length; i++)
      for (let k = 0; k < seg; k++) {
        g.tri(rows[i - 1][k], rows[i - 1][k + 1], rows[i][k + 1]);
        g.tri(rows[i - 1][k], rows[i][k + 1], rows[i][k]);
      }
    for (const [i, j] of [
      [0, 1],
      [path.length - 1, path.length - 2],
    ]) {
      const n = path[i].subtract(path[j]).normalize();
      const at = (id: number) => V(g.pos[id * 3], g.pos[id * 3 + 1], g.pos[id * 3 + 2]);
      const ids = rows[i].slice(0, seg).map((id) => g.vert(at(id), n, 0, 0));
      for (let k = 1; k < seg - 1; k++) g.tri(ids[0], ids[k], ids[k + 1]);
    }
    return this;
  }

  /**
   * 감은 구리선 한 뭉치: 축(y)을 따라 turns 가닥이 나란하다. 안쪽 폭 d0 → 바깥 폭 d1, 높이 w.
   */
  winding(mat: string, w: number, d0: number, d1: number, len: number, turns: number, at?: At) {
    const levels: [number, number][] = [];
    const groove = (len / turns) * 0.3;
    for (let i = 0; i <= turns; i++) {
      const y = -len / 2 + (len * i) / turns;
      const taper = (d1 - d0) * 0.5 * (1 - i / turns);
      levels.push([y, taper + groove]);
      if (i < turns) {
        levels.push([y + (len / turns) * 0.3, taper]);
        levels.push([y + (len / turns) * 0.7, taper]);
      }
    }
    this.loft(mat, roundRect(w, d1, Math.min(w, d1) * 0.3, 0, 0, 2), levels, at);
    return this;
  }

  /** 나사산이 보이는 기둥(가운데 기준) */
  thread(mat: string, r: number, h: number, pitch: number, at?: At, seg = 16) {
    const n = Math.max(2, Math.round(h / pitch));
    const prof: P2[] = [[0, -h / 2]];
    for (let i = 0; i <= n; i++) {
      const y = -h / 2 + (h * i) / n;
      prof.push([r * 0.86, y]);
      if (i < n) prof.push([r, y + h / n / 2]);
    }
    prof.push([0, h / 2]);
    return this.lathe(mat, prof, seg, at);
  }

  /** 케이블 타이: 네모 둘레를 감은 얇은 띠와 머리(z축 방향으로 두께 b) */
  tie(mat: string, w: number, h: number, b: number, at: At = {}, r = 0.0015) {
    const t = 0.0006;
    this.plate(mat, roundRect(w + 2 * t, h + 2 * t, r + t), [roundRect(w, h, r)], b, {
      ...at,
      rx: (at.rx ?? 0) + Math.PI / 2,
    });
    return this.slab(mat, b * 1.5, b * 1.1, b * 1.5, { ...at, y: (at.y ?? 0) + h / 2 + b * 0.5 }, 0.0004, 0.0002);
  }
}

/** 재질 표: [색, 빛남, 비침 정도] */
const LOOK: Record<string, [string, number, number]> = {
  carbon: ["#ffffff", 0.3, 0.07],
  carbonEdge: ["#ffffff", 0.08, 0],
  plastic: ["#2b2d30", 0.12, 0.02],
  nylon: ["#2a2c2f", 0.06, 0],
  rubber: ["#222325", 0.02, 0],
  foam: ["#1d1e20", 0, 0],
  alu: ["#6a6f75", 0.4, 0.34],
  aluBlack: ["#33363a", 0.4, 0.14],
  steel: ["#5c6167", 0.6, 0.6],
  darkSteel: ["#2e3134", 0.45, 0.34],
  magnet: ["#4c5056", 0.5, 0.45],
  lam: ["#4a4d51", 0.25, 0.1],
  hose: ["#a59d80", 0.25, 0.03],
  copper: ["#6f3010", 0.55, 0.22],
  gold: ["#b98a2c", 0.6, 0.3],
  tin: ["#83888d", 0.5, 0.4],
  pcb: ["#14171a", 0.2, 0.03],
  pcbGreen: ["#123a24", 0.2, 0.04],
  pcbBlue: ["#16284f", 0.2, 0.04],
  chip: ["#26282b", 0.14, 0.02],
  mlcc: ["#8d6b47", 0.2, 0.03],
  ferrite: ["#4b4e52", 0.15, 0.03],
  ceramic: ["#a8936a", 0.12, 0.02],
  white: ["#9c9e9f", 0.2, 0.03],
  cream: ["#a39a7c", 0.12, 0],
  yellow: ["#c99a0e", 0.2, 0.04],
  red: ["#a81a18", 0.25, 0.04],
  redAno: ["#8a1a22", 0.5, 0.2],
  purpleAno: ["#4a2a78", 0.5, 0.22],
  black: ["#1c1d20", 0.2, 0.03],
  shrink: ["#23252a", 0.3, 0.05],
  shrinkBlue: ["#17306f", 0.35, 0.06],
  silicone: ["#26282b", 0.1, 0.02],
  orange: ["#d2631c", 0.2, 0.02],
  glass: ["#070b1c", 1, 0.55],
  ledGreen: ["#2bd65a", 0.2, 0],
  lamCoat: ["#1d3a2c", 0.25, 0.06],
  wire: ["#1f2023", 0.16, 0.02],
  ledBlue: ["#3f7dff", 0.2, 0],
};

/**
 * 가까이서만 보이는 속 부품의 재질(권선·철심·자석·칩·납땜 다리). 멀어지면 그리지 않는다 —
 * 비행 화면은 기체를 수 미터 밖에서 보므로 부품을 자세히 지어도 느려지지 않는다.
 */
const FINE = new Set(["copper", "lam", "lamCoat", "magnet", "tin", "gold", "mlcc", "chip", "white", "ferrite"]);
/** 크기 r(m)의 부품이 몇 픽셀로 줄어드는 거리부터 뺀다 */
const FAR = 90;

/** 카본 직물(2×2 능직) 한 타일: 이어 붙여도 이음매가 없다. 다발마다 가는 섬유 결이 보인다 */
function twill(scene: Scene) {
  const S = 512;
  const N = 8;
  const c = S / N;
  const t = new DynamicTexture("partTwill", { width: S, height: S }, scene, true);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const warp = (x + y) % 4 < 2;
      // 위로 올라온 다발은 두 칸을 지난다: 두 칸에 걸쳐 볼록하게 밝아진다
      const first = warp ? (x + y) % 4 === 0 : (x + y) % 4 === 2;
      const px = x * c;
      const py = y * c;
      const along = warp
        ? g.createLinearGradient(0, py - (first ? 0 : c), 0, py + (first ? 2 * c : c))
        : g.createLinearGradient(px - (first ? 0 : c), 0, px + (first ? 2 * c : c), 0);
      const [a, b] = warp ? ["#1d1f21", "#3d4145"] : ["#151618", "#282b2e"];
      along.addColorStop(0, a);
      along.addColorStop(0.5, b);
      along.addColorStop(1, a);
      g.fillStyle = along;
      g.fillRect(px, py, c, c);
      // 섬유 결과 다발 사이 골
      for (let i = 0; i < 12; i++) {
        g.fillStyle = (i * 7 + x * 3 + y * 5) % 4 < 2 ? "rgba(255,255,255,0.045)" : "rgba(0,0,0,0.14)";
        const o = (i * c) / 12;
        if (warp) g.fillRect(px + o, py, c / 22, c);
        else g.fillRect(px, py + o, c, c / 22);
      }
      g.fillStyle = "rgba(0,0,0,0.5)";
      if (warp) {
        g.fillRect(px, py, 2, c);
        g.fillRect(px + c - 2, py, 2, c);
      } else {
        g.fillRect(px, py, c, 2);
        g.fillRect(px, py + c - 2, c, 2);
      }
    }
  t.update();
  return t;
}

/** 카본 판의 잘린 옆면: 겹겹이 쌓인 층(한 타일 = 16mm, 한 겹 = 0.25mm) */
function plies(scene: Scene) {
  const t = new DynamicTexture("partPlies", { width: 8, height: 512 }, scene, true);
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  for (let i = 0; i < 64; i++) {
    g.fillStyle = i % 2 ? "#1b1c1e" : "#303236";
    g.fillRect(0, i * 8, 8, 8);
    g.fillStyle = "#0e0f10";
    g.fillRect(0, i * 8, 8, 2);
  }
  t.update();
  return t;
}

/** 금속에 비치는 주변(작업등 두 줄이 있는 방) */
function room(scene: Scene) {
  const S = 256;
  const t = new DynamicTexture("partRoom", { width: S, height: S }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  const grd = g.createLinearGradient(0, 0, 0, S);
  grd.addColorStop(0, "#8f99a3");
  grd.addColorStop(0.3, "#6d757e");
  grd.addColorStop(0.47, "#59616a");
  grd.addColorStop(0.53, "#141618");
  grd.addColorStop(0.75, "#24262a");
  grd.addColorStop(1, "#55585c");
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  g.filter = "blur(4px)";
  g.fillStyle = "#ffffff";
  g.fillRect(S * 0.22, S * 0.16, S * 0.2, S * 0.1);
  g.fillRect(S * 0.6, S * 0.2, S * 0.24, S * 0.07);
  t.update();
  t.coordinatesMode = Texture.SPHERICAL_MODE;
  return t;
}

/** 재질·부품을 만들어 주는 곳(기체 하나에 하나) */
export class Parts {
  private mats = new Map<string, StandardMaterial>();
  private cache = new Map<string, Mesh[]>();
  private prints = new Map<string, StandardMaterial>();
  private env: DynamicTexture;
  private weave: DynamicTexture;
  private plies: DynamicTexture;
  private scene: Scene;
  private onMesh: (m: Mesh) => void;

  constructor(scene: Scene, onMesh: (m: Mesh) => void) {
    this.scene = scene;
    this.onMesh = onMesh;
    this.env = room(scene);
    this.weave = twill(scene);
    this.plies = plies(scene);
  }

  /** 금속 비침(색을 띤 금속은 비친 상도 그 색) */
  shine(m: StandardMaterial, level: number, tint = m.diffuseColor) {
    if (level <= 0) return m;
    m.reflectionTexture = this.env;
    const f = new FresnelParameters();
    f.leftColor = Color3.Lerp(tint, Color3.White(), 0.35).scale(level * 1.2);
    f.rightColor = Color3.Lerp(tint, Color3.White(), 0.15).scale(level * 0.6);
    f.power = 2;
    f.bias = 0.1;
    m.reflectionFresnelParameters = f;
    return m;
  }

  /** key는 재질 표의 이름이거나 "#색", 색을 입힌 알루미늄은 "ano#색" */
  mat(key: string, group = ""): StandardMaterial {
    const id = `${group}:${key}`;
    let m = this.mats.get(id);
    if (!m) {
      const [c, spec, refl] = LOOK[key] ?? (key.startsWith("ano") ? [key.slice(3), 0.5, 0.24] : [key, 0.3, 0.06]);
      m = new StandardMaterial(`part-${id}`, this.scene);
      m.diffuseColor = Color3.FromHexString(c);
      m.specularColor = new Color3(spec, spec, spec);
      m.specularPower = 24 + spec * 70;
      if (key === "carbon") m.diffuseTexture = this.weave;
      if (key === "carbonEdge") m.diffuseTexture = this.plies;
      this.shine(m, refl);
      this.mats.set(id, m);
    }
    return m;
  }

  /**
   * 부품 하나: 첫 재질의 메시가 몸통(name)이고 나머지는 그 자식이다(숨기거나 옮기면 함께 따라간다).
   * share를 주면 같은 모양을 다시 쓸 때 도형을 나눠 쓴다.
   */
  make(name: string, group: string, fn: (k: Kit) => void, share?: string): Mesh {
    const had = share ? this.cache.get(share) : undefined;
    let list: Mesh[];
    if (had) list = had.map((m, i) => m.clone(i ? `det-${name}-${i}` : name, null, true));
    else {
      const k = new Kit();
      fn(k);
      list = [...k.geos].map(([key, g], i) => {
        const mesh = new Mesh(i ? `det-${name}-${i}` : name, this.scene);
        const vd = new VertexData();
        vd.positions = g.pos;
        vd.normals = g.nor;
        vd.uvs = g.uv;
        vd.indices = g.idx;
        vd.applyToMesh(mesh);
        mesh.material = this.mat(key, group);
        return mesh;
      });
      if (share) this.cache.set(share, list);
    }
    list.slice(1).forEach((m) => {
      m.parent = list[0];
      const key = m.material!.name.slice(`part-${group}:`.length);
      if (FINE.has(key)) m.addLODLevel(m.getBoundingInfo().boundingSphere.radius * FAR, null);
      this.onMesh(m);
    });
    return list[0];
  }

  /** 라벨 한 장(윗면이 앞을 보는 얇은 판): 캔버스에 그린 그림을 붙인다 */
  label(
    name: string,
    parent: TransformNode,
    w: number,
    d: number,
    px: number,
    at: At,
    draw: (g: CanvasRenderingContext2D, W: number, H: number) => void,
    spec = 0.2,
    look: { round?: boolean; clear?: boolean; arc?: number } = {},
  ): Mesh {
    const g = new Geo();
    if (look.arc) {
      // 원통 옆면에 두른 라벨: arc = 반지름, 가운데가 −z를 본다(y가 위)
      const N = 14;
      const span = w / look.arc;
      const col = (k: number, v: number) => {
        const a = (k / N - 0.5) * span;
        const n = V(Math.sin(a), 0, -Math.cos(a));
        return g.vert(n.scale(look.arc!).add(V(0, (v - 0.5) * d, 0)), n, k / N, v);
      };
      const rows = Array.from({ length: N + 1 }, (_, k) => [col(k, 0), col(k, 1)]);
      for (let k = 0; k < N; k++) {
        g.tri(rows[k][0], rows[k + 1][0], rows[k + 1][1]);
        g.tri(rows[k][0], rows[k + 1][1], rows[k][1]);
      }
    } else {
      const out: P2[] = look.round
        ? circle(w / 2, 0, 0, 36)
        : [
            [-w / 2, -d / 2],
            [w / 2, -d / 2],
            [w / 2, d / 2],
            [-w / 2, d / 2],
          ];
      const ids = out.map(([x, z]) => g.vert(V(x, 0, z), Vector3.Up(), x / w + 0.5, z / d + 0.5));
      for (let k = 1; k < ids.length - 1; k++) g.tri(ids[0], ids[k], ids[k + 1]);
    }
    // 같은 이름은 그림·재질을 나눠 쓴다(모터마다 같은 각인)
    let m = this.prints.get(name);
    if (!m) {
      const H = Math.max(8, Math.round((px * d) / w));
      const t = new DynamicTexture(`${name}Tex`, { width: px, height: H }, this.scene, true);
      t.anisotropicFilteringLevel = 8;
      draw(t.getContext() as unknown as CanvasRenderingContext2D, px, H);
      t.update();
      m = new StandardMaterial(`${name}Mat`, this.scene);
      m.diffuseTexture = t;
      m.specularColor = new Color3(spec, spec, spec);
      if (look.clear) {
        // 바탕이 비치는 인쇄(기판 글자·레이저 각인)
        t.hasAlpha = true;
        m.useAlphaFromDiffuseTexture = true;
        m.zOffset = -1;
      }
      if (look.arc || look.clear) this.prints.set(name, m);
    }
    const mesh = new Mesh(`det-${name}`, this.scene);
    const vd = new VertexData();
    vd.positions = g.pos;
    vd.normals = g.nor;
    vd.uvs = g.uv;
    vd.indices = g.idx;
    vd.applyToMesh(mesh);
    mesh.material = m;
    if (look.arc || look.clear) mesh.addLODLevel(w * 60, null);
    mesh.parent = parent;
    mesh.position.set(at.x ?? 0, at.y ?? 0, at.z ?? 0);
    mesh.rotation.set(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0);
    this.onMesh(mesh);
    return mesh;
  }
}

// ── 부품들(모두 실물 치수를 받아 짓는다) ──

/** 모터 받침과 권선: 받침판(나사 자리 4개) + 적층 철심 12극 + 이마다 감은 구리선. −z 쪽으로 선 세 가닥이 나간다 */
export function motorBase(k: Kit, bellD: number, sd: number, bellH: number, screw: number) {
  const r = bellD * 0.46;
  const t = Math.max(0.0018, bellH * 0.12);
  const quad = [0, 1, 2, 3].map((q): P2 => [screw * (q % 2 ? 1 : -1), screw * (q > 1 ? 1 : -1)]);
  const hr = Math.max(0.0011, r * 0.09);
  // 나사 자리 사이를 깎아 낸 받침판
  const ribs = [0, 1, 2, 3].map((q) => sector(r * 0.44, r * 0.8, (q * Math.PI) / 2 - 0.36, (q * Math.PI) / 2 + 0.36));
  k.plate(
    "aluBlack",
    circle(r, 0, 0, 36),
    [...quad.map(([x, z]) => circle(hr, x, z, 12)), ...ribs, circle(r * 0.2, 0, 0, 16)],
    t,
    { y: t / 2 },
  );
  // 절삭으로 드러난 은색 모서리
  k.pipe("alu", r * 1.002, r * 0.965, t * 0.12, { y: t }, 36);
  k.pipe("steel", r * 0.32, r * 0.2, t * 1.25, { y: t * 0.63 }, 18);
  const [y0, y1] = [bellH * 0.17, bellH * 0.8];
  const mid = (y0 + y1) / 2;
  const tall = y1 - y0;
  // 축 받침 기둥과 베어링
  k.pipe("aluBlack", sd * 0.17, sd * 0.13, tall, { y: mid }, 20);
  k.pipe("steel", sd * 0.128, sd * 0.07, tall * 0.18, { y: y1 - tall * 0.06 }, 18);
  k.pipe("lam", sd * 0.26, sd * 0.17, tall * 0.8, { y: mid }, 24);
  // 철심 위아래의 절연 코팅
  for (const e of [-1, 1]) k.pipe("lamCoat", sd * 0.262, sd * 0.172, tall * 0.03, { y: mid + e * tall * 0.41 }, 24);
  const wedge = sd / 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const at = (rad: number, y: number): At => ({ x: Math.cos(a) * rad, y, z: Math.sin(a) * rad, ry: -a });
    // 이(철심) 끝의 넓은 신발과 그 안쪽에 감은 구리선
    k.box("lam", wedge * 0.08, tall * 0.8, wedge * 0.44, at(wedge * 0.95, mid));
    k.box("lamCoat", wedge * 0.4, tall * 0.84, wedge * 0.13, at(wedge * 0.73, mid));
    k.winding("copper", tall * 0.98, wedge * 0.24, wedge * 0.4, wedge * 0.38, sd > 0.05 ? 9 : 7, {
      ...at(wedge * 0.71, mid),
      rz: -Math.PI / 2,
    });
  }
  // 상 선 세 가닥이 받침판 옆 홈으로 나간다
  const wr = Math.min(0.0024, Math.max(0.0009, sd * 0.028));
  k.slab("rubber", wr * 7.4, wr * 2.6, r * 0.2, { y: t + wr * 0.8, z: -r * 0.92 }, wr * 0.8, wr * 0.4);
}

/** 모터 벨: 자석을 붙인 고리(위아래 모서리를 은색으로 절삭) + 살이 있는 윗뚜껑(살 사이로 권선이 보인다) */
export function motorBell(k: Kit, bellD: number, bellH: number, color: string, spokes: number) {
  const r = bellD / 2;
  const w = Math.max(0.0009, bellD * 0.035);
  const [y0, y1] = [bellH * 0.155, bellH * 0.84];
  const body = color.startsWith("#") ? `ano${color}` : color;
  const g = bellH * 0.012;
  // 자석이 붙는 강철 고리(아래로 살짝 보인다)
  k.pipe("darkSteel", r - w * 0.18, r - w, y1 - y0, { y: (y0 + y1) / 2 }, 44);
  k.lathe(
    body,
    [
      [r - w * 0.2, y0 + bellH * 0.05],
      [r - w * 0.05, y0 + bellH * 0.05],
      [r, y0 + bellH * 0.065],
      [r, y0 + bellH * 0.15],
      [r - w * 0.22, y0 + bellH * 0.15 + g],
      [r - w * 0.22, y0 + bellH * 0.18],
      [r, y0 + bellH * 0.18 + g],
      [r, y1 - bellH * 0.05],
    ],
    44,
  );
  // 윗모서리: 은색으로 깎은 띠 → 둥글게 넘어가는 어깨
  k.lathe(
    "alu",
    [
      [r, y1 - bellH * 0.05],
      [r - bellD * 0.006, y1 - bellH * 0.01],
    ],
    44,
  );
  const rt = r - bellD * 0.05;
  const top = bellH * 0.95;
  k.lathe(
    body,
    [
      [r - bellD * 0.006, y1 - bellH * 0.01],
      [r - bellD * 0.014, y1 + bellH * 0.06],
      [r - bellD * 0.03, y1 + bellH * 0.115],
      [rt, top + bellH * 0.035],
    ],
    44,
  );
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const m = r - w * 1.6;
    k.box("magnet", w * 1.1, y1 - y0 - bellH * 0.05, r * 0.36, {
      x: Math.cos(a) * m,
      y: (y0 + y1) / 2,
      z: Math.sin(a) * m,
      ry: -a,
    });
  }
  const gap = (Math.PI * 2) / spokes;
  k.plate(
    body,
    circle(rt, 0, 0, 44),
    Array.from({ length: spokes }, (_, i) =>
      sector(r * 0.4, rt * 0.87, i * gap + gap * 0.13, (i + 1) * gap - gap * 0.13, 8),
    ),
    bellH * 0.07,
    { y: top },
  );
  // 프롭이 앉는 가운데 자리: 미끄럼을 막는 톱니 고리
  k.lathe(
    body,
    [
      [r * 0.4, top + bellH * 0.03],
      [r * 0.37, top + bellH * 0.075],
      [r * 0.35, top + bellH * 0.085],
    ],
    32,
  );
  k.lathe(
    "alu",
    [
      [r * 0.35, top + bellH * 0.085],
      [r * 0.33, top + bellH * 0.12],
      [0, top + bellH * 0.12],
    ],
    32,
  );
}

/** XT60 한 쌍(물린 모양): 한쪽 변의 모서리가 깎인 단면, 뒤로 금도금 핀 두 개. z = 선이 나가는 방향 */
export function xt60(k: Kit) {
  const [w, h] = [0.0162, 0.0081];
  const c = 0.0026;
  // 단면은 x-y, 앞뒤(z)로 세운다. 깎인 쪽이 −(오른쪽)
  const body = (q: number): P2[] => [
    [-w / 2 + q, -h / 2 + q],
    [w / 2 - c, -h / 2 + q],
    [w / 2 - q, -h / 2 + c],
    [w / 2 - q, h / 2 - c],
    [w / 2 - c, h / 2 - q],
    [-w / 2 + q, h / 2 - q],
  ];
  const up = { rx: Math.PI / 2 };
  k.solid("yellow", body(0), 0.0085, { ...up, z: 0.0038 }, 0.0005);
  k.solid("yellow", body(0.0006), 0.0075, { ...up, z: -0.0042 }, 0.0005);
  // 손가락이 걸리는 골
  for (let i = 0; i < 3; i++)
    for (const s of [-1, 1])
      k.box("yellow", 0.009, 0.0006, 0.0008, { x: -0.001, y: (s * h) / 2, z: 0.0015 + i * 0.002 });
  for (const x of [-0.0042, 0.0042]) {
    k.pipe("gold", 0.0024, 0.0015, 0.0022, { ...up, x, z: -0.0084 }, 16);
    k.rod("gold", 0.0022, 0.003, { ...up, x, z: 0.0092 }, 14);
  }
}

/** 배터리: 수축 필름으로 싼 셀 묶음(양 끝에 접힌 필름), 균형 충전 커넥터(JST-XH), 굵은 선이 나오는 뒤쪽 마감 */
export function battery(k: Kit, w: number, h: number, l: number, cells: number) {
  const r = Math.min(0.004, w * 0.1);
  k.slab("shrink", w, h, l - 0.004, {}, r, Math.min(0.0025, h * 0.08));
  // 끝으로 말려 접힌 필름 테두리와 그 안의 완충 폼
  const lip = (s: number): At => ({ z: s * (l / 2 - 0.001), rx: Math.PI / 2 });
  for (const s of [-1, 1]) {
    k.plate("shrink", roundRect(w * 0.97, h * 0.97, r), [roundRect(w * 0.86, h * 0.86, r)], 0.003, lip(s));
    k.slab("foam", w * 0.9, h * 0.9, 0.002, { z: s * (l / 2 - 0.0012) }, 0.002, 0.0002);
  }
  // 옆면에 비치는 셀 경계
  for (let i = 1; i < Math.min(cells, 12); i++)
    for (const s of [-1, 1])
      k.box("black", 0.0003, 0.0005, l * 0.9, { x: (s * w) / 2, y: -h / 2 + (h * i) / Math.min(cells, 12) });
  // 선이 나오는 자리: 두 선을 함께 감싼 수축 튜브
  const lr = Math.min(0.0045, h * 0.12);
  k.slab("shrink", 0.009 + lr * 2, lr * 2.4, 0.007, { z: -l / 2 - 0.0025 }, lr, 0.0006);
  const n = Math.min(cells, 13);
  const bw = Math.min((n + 1) * 0.0025 + 0.0024, w * 0.96);
  const pitch = (bw - 0.0024) / (n + 1);
  const bx = -w / 2 + bw / 2;
  const z = -l / 2 - 0.02;
  const y = h * 0.22;
  // 커넥터 몸통·걸리는 턱·접점 창
  k.slab("white", bw, 0.0058, 0.0095, { x: bx, y, z }, 0.0006, 0.0003);
  for (const s of [-1, 1])
    k.slab("white", 0.0008, 0.0068, 0.006, { x: bx + s * bw * 0.36, y, z: z - 0.001 }, 0.0002, 0.0001);
  for (let i = 0; i <= n; i++) {
    const x = bx + (i - n / 2) * pitch;
    k.box("tin", pitch * 0.4, 0.0001, 0.0034, { x, y: y + 0.00292, z: z - 0.0016 });
    // 끝면에서 나와 휘어 들어가는 가는 선
    const from = V(bx * 0.4 + (i - n / 2) * pitch * 0.55, y + h * 0.1, -l / 2 + 0.001);
    k.tube(
      i === 0 ? "black" : i === n ? "red" : "white",
      [
        from,
        from.add(V(0, 0.0004, -0.004)),
        V(x * 0.6 + from.x * 0.4, y + h * 0.1 + 0.001, -l / 2 - 0.0085),
        V(x, y + 0.001, z + 0.0085),
        V(x, y, z + 0.0045),
      ],
      0.0007,
      6,
    );
  }
}

/** 배터리 끈(벨크로)과 버클: 폭 w·높이 h를 감싸는 띠, 띠 폭 b */
export function strap(k: Kit, w: number, h: number, b: number) {
  const t = 0.0012;
  k.plate("nylon", roundRect(w + 2 * t, h + 2 * t, 0.004), [roundRect(w, h, 0.0035)], b, { rx: Math.PI / 2 });
  k.plate("steel", roundRect(0.006, b + 0.005, 0.0012), [roundRect(0.0035, b + 0.001, 0.0006)], 0.0016, {
    x: w * 0.2,
    y: h / 2 + t + 0.0008,
  });
  k.slab("#8a1f1f", w * 0.42, 0.0011, b * 0.96, { x: -w * 0.08, y: h / 2 + t + 0.0006 }, 0.002, 0.0003);
}

/** 변속기(개별): 기판 양끝이 보이는 수축 튜브. 튜브 밑으로 부품이 도드라진다 */
export function escArm(k: Kit, w: number, h: number, l: number, blue: boolean) {
  const skin = blue ? "shrinkBlue" : "shrink";
  k.slab(skin, w * 0.95, h * 0.8, l * 0.86, {}, 0.0024, h * 0.2);
  // MOSFET 줄과 구동부가 있는 자리, 끝단에서 조여든 튜브 주름
  k.slab(skin, w * 0.86, h, l * 0.34, { z: l * 0.17 }, 0.003, h * 0.16);
  for (const s of [-1, 1])
    for (let i = 0; i < 2; i++)
      k.slab(
        skin,
        w * (0.97 - i * 0.02),
        h * (0.6 - i * 0.12),
        l * 0.012,
        { z: s * l * (0.405 + i * 0.022) },
        0.0024,
        0.0002,
      );
  k.box(blue ? "pcbBlue" : "pcb", w * 0.82, 0.0014, l);
  for (const s of [-1, 1])
    for (let j = 0; j < (s > 0 ? 3 : 2); j++) {
      const x = (j - (s > 0 ? 1 : 0.5)) * w * 0.27;
      k.box("gold", w * 0.18, 0.0016, l * 0.05, { x, z: (s * l) / 2 - s * l * 0.027 });
      // 중형은 암놈 바나나 커넥터 세 개가 나와 있다
      if (blue && s > 0) k.rod("shrink", 0.0026, 0.008, { x: (j - 1) * 0.006, z: l / 2, rx: Math.PI / 2 }, 14);
    }
  // 수축 튜브 밑으로 도드라진 콘덴서 두 개
  for (const q of [-1, 1])
    k.rod(skin, h * 0.4, w * 0.36, { rz: Math.PI / 2, x: q * w * 0.21, y: h * 0.24, z: -l * 0.24 }, 14, h * 0.1);
}

/** 4-in-1 변속기 기판(36×36mm): 모터마다 MOSFET 6개·구동 칩, 가운데 줄 세라믹 콘덴서 */
export function esc4in1(k: Kit) {
  const T = 0.0016;
  const holes = [-1, 1].flatMap((x) => [-1, 1].map((z): P2 => [x * 0.01525, z * 0.01525]));
  k.plate(
    "pcb",
    roundRect(0.036, 0.036, 0.0022),
    holes.map(([x, z]) => circle(0.0019, x, z, 16)),
    T,
    {},
    0.02,
    "#4a4632",
  );
  const y = T / 2;
  // 고정 구멍의 금도금 테
  for (const [x, z] of holes) k.pipe("gold", 0.0026, 0.0019, T + 0.0001, { x, z }, 18);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      for (let c = 0; c < 6; c++) {
        const at = {
          x: sx * (0.0024 + (c % 3) * 0.0036),
          y: y + 0.0004,
          z: sz * (0.0046 + Math.floor(c / 3) * 0.0037),
        };
        k.box("tin", 0.0031, 0.0003, 0.0009, { ...at, y: y + 0.00015, z: at.z - sz * 0.0012 });
        for (let q = 0; q < 4; q++)
          k.box("tin", 0.0004, 0.0003, 0.0008, {
            x: at.x + (q - 1.5) * 0.00074,
            y: y + 0.00015,
            z: at.z + sz * 0.0013,
          });
        k.slab("chip", 0.003, 0.0009, 0.0025, at, 0.0002, 0.00015);
      }
      const d = { x: sx * 0.0085, y: y + 0.0004, z: sz * 0.0013 };
      k.slab("chip", 0.0024, 0.0009, 0.0024, d, 0.0002, 0.0001);
      for (let q = 0; q < 5; q++)
        for (const e of [-1, 1])
          k.box("tin", 0.0005, 0.0002, 0.00022, { x: d.x + e * 0.0013, y: y + 0.0001, z: d.z + (q - 2) * 0.00045 });
      // 구동 칩 옆의 저항·콘덴서
      for (let q = 0; q < 3; q++) chipCap(k, sx * 0.0115, y, sz * (0.0008 + q * 0.0012), 0.00055, true);
      chipCap(k, sx * 0.0125, y, sz * 0.0082, 0.0009, false, true);
    }
  for (let i = 0; i < 6; i++) chipCap(k, (i - 2.5) * 0.0019, y, 0, 0.0012, false);
  // 뒤쪽 전류 측정 저항(R002)
  k.box("tin", 0.0062, 0.0008, 0.003, { y: y + 0.0004, z: -0.0125 });
  k.box("chip", 0.0038, 0.0009, 0.0031, { y: y + 0.0004, z: -0.0125 });
}

/** 양 끝에 은색 전극이 있는 작은 소자(콘덴서는 갈색, 저항은 검정). s = 폭, 길이는 1.6배 */
function chipCap(k: Kit, x: number, y: number, z: number, s: number, res: boolean, turn = false) {
  const h = res ? s * 0.45 : s * 0.85;
  const ry = turn ? Math.PI / 2 : 0;
  k.box(res ? "chip" : "mlcc", s, h, s * 1.05, { x, y: y + h / 2, z, ry });
  for (const e of [-1, 1]) {
    const o = e * s * 0.68;
    k.box("tin", s * 1.02, h * 1.04, s * 0.32, { x: x + (turn ? o : 0), y: y + h / 2, z: z + (turn ? 0 : o), ry });
  }
}

/** 분배 보드. bec: 강압 회로(코일·칩·콘덴서)가 있는 것 / 없으면 굵은 동박과 콘덴서뿐인 것(중형 키트의 60A 보드) */
export function pdb(k: Kit, w: number, d: number, pcb: string, hole: number, bec: boolean) {
  const T = 0.0016;
  const hz = Math.min(hole, d / 2 - 0.0035);
  const holes = [-1, 1].flatMap((x) => [-1, 1].map((z): P2 => [x * hole, z * hz]));
  k.plate(
    pcb,
    roundRect(w, d, 0.0025),
    holes.map(([x, z]) => circle(0.0016, x, z, 14)),
    T,
    {},
    0.02,
    "#4a4632",
  );
  const y = T / 2;
  for (const [x, z] of holes) k.pipe("gold", 0.0024, 0.0016, T + 0.0001, { x, z }, 18);
  if (!bec) {
    // 납을 올린 + · − 동박 띠와 그 사이를 잇는 콘덴서, 역전압 보호 다이오드
    for (const s of [-1, 1]) {
      k.slab("tin", 0.0042, 0.0005, 0.013, { x: s * 0.0074, y: y + 0.0002, z: 0.001 }, 0.0015, 0.0002);
      for (let i = 0; i < 6; i++) chipCap(k, s * 0.0024, y, -0.0044 + i * 0.0023, 0.0012, false, true);
    }
    k.box("tin", 0.0078, 0.0006, 0.002, { y: y + 0.0003, z: -0.0088 });
    k.slab("chip", 0.0056, 0.0022, 0.0038, { y: y + 0.0011, z: -0.0088 }, 0.0002, 0.0003);
    k.box("#1f7a3c", 0.0008, 0.0006, 0.0016, { y: y + 0.0003, z: 0.0125 });
    return;
  }
  for (const s of [-1, 1]) {
    // 코일: 검은 틀 위의 페라이트 덮개와 양옆 단자
    k.box("tin", 0.0078, 0.0004, 0.0028, { x: s * 0.0055, y: y + 0.0002, z: 0.0038 });
    k.slab("ferrite", 0.0068, 0.003, 0.0068, { x: s * 0.0055, y: y + 0.0016, z: 0.0038 }, 0.0014, 0.0005);
    k.slab("chip", 0.0049, 0.0014, 0.0039, { x: s * 0.0055, y: y + 0.0008, z: -0.0035 }, 0.0002, 0.0002);
    k.rod("lam", 0.0003, 0.00005, { x: s * 0.0055 - 0.0018, y: y + 0.00152, z: -0.0022 }, 8);
    for (let i = 0; i < 4; i++)
      for (const e of [-1, 1])
        k.box("tin", 0.0004, 0.0003, 0.0009, {
          x: s * 0.0055 + (i - 1.5) * 0.00127,
          y: y + 0.00015,
          z: -0.0035 + e * 0.0024,
        });
    for (let i = 0; i < 3; i++) chipCap(k, s * (0.0036 + i * 0.0019), y, -0.0086, 0.0012, false);
    for (let i = 0; i < 4; i++) chipCap(k, s * 0.0103, y, -0.0055 + i * 0.0013, 0.0006, i % 2 === 0, true);
  }
  k.box("#1f7a3c", 0.0008, 0.0006, 0.0016, { y: y + 0.0003, z: 0.0085 });
}

/** 관(반지름 r)과 그 아래 변속기(폭 w)를 함께 감은 케이블 타이. 전체 높이 h의 가운데가 원점, z = 관 방향 */
export function hugTie(k: Kit, r: number, w: number, h: number, z: number) {
  const loop = (t: number): P2[] => {
    // 판을 세우면(rx = 90°) 외곽선의 z가 아래를 본다
    const c = -h / 2 + r;
    const arc = Array.from({ length: 13 }, (_, i): P2 => {
      const a = Math.PI + (i / 12) * Math.PI;
      return [(r + t) * Math.cos(a), c + (r + t) * Math.sin(a)];
    });
    const [b, q] = [w / 2 + t, h / 2 + t];
    return [...arc, [b, q - 0.004], [b, q - 0.001], [b - 0.001, q], [-b + 0.001, q], [-b, q - 0.001], [-b, q - 0.004]];
  };
  k.plate("nylon", loop(0.0006), [loop(0)], 0.0025, { z, rx: Math.PI / 2 });
  k.slab("nylon", 0.0038, 0.0028, 0.0038, { y: h / 2 + 0.0012, z }, 0.0004, 0.0002);
}

/** 기체 등: 가는 기판 위에 5050 LED 여러 개(불빛 자체는 따로 만든다). 길이는 z */
export function ledBoard(k: Kit, w: number, l: number, n: number) {
  k.slab("pcb", w, 0.0008, l, { y: 0.0004 }, 0.0008, 0);
  for (let i = 0; i < n; i++) k.box("white", w * 0.66, 0.0008, w * 0.66, { y: -0.0004, z: ledZ(l, n, i) });
  for (const s of [-1, 1])
    for (const q of [-1, 1])
      k.box("gold", w * 0.2, 0.0001, l * 0.05, { x: q * w * 0.22, y: -0.00005, z: s * l * 0.46 });
}
export function ledLight(k: Kit, w: number, l: number, n: number) {
  for (let i = 0; i < n; i++) k.rod("#ffffff", w * 0.26, 0.0005, { y: -0.0009, z: ledZ(l, n, i) }, 14, 0.0002);
}
const ledZ = (l: number, n: number, i: number) => ((i + 0.5) / n - 0.5) * l * 0.86;

/** 전해 콘덴서(가운데 기준, y가 축): 수축 필름·알루미늄 윗면의 안전 홈 */
export function capacitor(k: Kit, r: number, h: number) {
  k.lathe("#20242c", [
    [0, -h / 2],
    [r * 0.86, -h / 2],
    [r, -h / 2 + r * 0.14],
    [r, -h * 0.36],
    [r * 0.93, -h * 0.33],
    [r, -h * 0.3],
    [r, h / 2 - r * 0.12],
    [r * 0.86, h / 2],
  ]);
  k.lathe("alu", [
    [r * 0.86, h / 2],
    [r * 0.84, h / 2 - 0.0003],
    [0, h / 2 - 0.0003],
  ]);
  for (const a of [0, Math.PI / 2]) k.box("black", r * 1.1, 0.0001, r * 0.08, { y: h / 2 - 0.0002, ry: a });
}

/** GPS: 원반 케이스(위가 둥근)·안전 스위치·표시등 */
export function gpsPuck(k: Kit, r: number, h: number) {
  k.lathe(
    "plastic",
    [
      [0, -h / 2],
      [r * 0.9, -h / 2],
      [r * 0.98, -h * 0.36],
      [r, -h * 0.05],
      [r * 0.985, 0],
      [r, h * 0.05],
      [r * 0.97, h * 0.28],
      [r * 0.88, h * 0.44],
      [r * 0.76, h / 2],
      [0, h / 2],
    ],
    48,
  );
}

/** 작은 FPV용 GPS: 세라믹 안테나가 올라간 모듈 */
export function gpsPatch(k: Kit, s: number, h: number) {
  k.slab("pcbBlue", s, 0.0012, s, { y: -h / 2 + 0.003 }, 0.0008, 0.0001);
  k.slab("ceramic", s * 0.86, h * 0.34, s * 0.86, { y: -h / 2 + 0.0036 + h * 0.17 }, 0.0006, 0.0003);
  k.box("tin", s * 0.66, 0.0002, s * 0.66, { y: -h / 2 + 0.0037 + h * 0.34 });
  k.rod("tin", 0.0009, 0.0006, { x: s * 0.1, y: -h / 2 + 0.004 + h * 0.34 }, 10);
  k.slab("nylon", s * 1.1, 0.0026, s * 1.1, { y: -h / 2 + 0.0012 }, 0.0015, 0.0005);
}

/** 수신기: FPV는 맨 기판(차폐 캔·세라믹 안테나), 큰 기체는 케이스 + 안테나 두 가닥 */
export function receiver(k: Kit, w: number, h: number, l: number, bare: boolean) {
  if (bare) {
    k.slab("pcb", w, 0.0011, l, {}, 0.0006, 0.0001);
    k.slab("tin", w * 0.72, 0.0016, l * 0.4, { y: 0.0013, z: l * 0.12 }, 0.0004, 0.0002);
    k.slab("chip", w * 0.36, 0.0009, w * 0.36, { x: -w * 0.18, y: 0.001, z: -l * 0.24 }, 0.0002, 0.0001);
    k.box("mlcc", 0.0008, 0.0008, 0.0014, { x: w * 0.2, y: 0.0009, z: -l * 0.2 });
    for (let i = 0; i < 4; i++) k.box("gold", 0.0014, 0.0012, 0.0016, { x: (i - 1.5) * w * 0.22, z: l / 2 - 0.0009 });
    k.box("ceramic", w * 0.8, 0.0012, 0.0018, { y: 0.0011, z: -l / 2 + 0.0014 });
    return;
  }
  k.slab("plastic", w, h, l, {}, w * 0.12, h * 0.14);
  k.box("black", w * 0.75, h * 0.5, 0.0006, { z: l / 2 });
  for (let i = 0; i < 3; i++) k.box("gold", 0.0006, 0.0006, 0.003, { x: (i - 1) * 0.0025, z: l / 2 + 0.001 });
  for (const s of [-1, 1])
    k.rod("black", 0.0006, l * 1.5, { x: s * w * 0.6, z: -l * 0.95, rx: Math.PI / 2, ry: s * 0.5 }, 6);
}

/** FPV 카메라(렌즈가 −x 회전 전 +z를 본다): 19mm 하우징·옆 나사·단이 진 렌즈통 */
export function fpvCam(k: Kit) {
  k.slab("plastic", 0.019, 0.019, 0.014, { z: -0.002 }, 0.0012, 0.0008);
  k.slab("aluBlack", 0.0175, 0.0175, 0.004, { z: 0.0062 }, 0.0025, 0.0006);
  for (const s of [-1, 1]) {
    k.rod("steel", 0.0019, 0.0016, { x: s * 0.0102, rz: Math.PI / 2 }, 14);
    k.plate(
      "carbon",
      roundRect(0.018, 0.024, 0.004),
      [circle(0.0024, -0.005, 0, 12)],
      0.002,
      { x: s * 0.0125, rz: Math.PI / 2 },
      0.02,
      "carbonEdge",
    );
  }
  k.box("white", 0.008, 0.003, 0.002, { y: -0.004, z: -0.0098 });
}
/** 카메라 렌즈: y축이 보는 방향, 가운데 기준 */
export function lens(k: Kit, r: number, h: number) {
  k.lathe(
    "aluBlack",
    [
      [r * 0.78, -h / 2],
      [r * 0.8, -h * 0.1],
      [r * 0.92, -h * 0.08],
      [r * 0.92, h * 0.05],
      [r, h * 0.08],
      [r, h * 0.44],
      [r * 0.95, h / 2],
      [r * 0.8, h / 2],
      [r * 0.62, h * 0.32],
    ],
    32,
  );
  k.lathe("glass", [
    [r * 0.64, h * 0.3],
    [r * 0.48, h * 0.37],
    [r * 0.25, h * 0.41],
    [0, h * 0.42],
  ]);
}

/** 디지털 영상 송신기: 방열 핀이 있는 알루미늄 케이스(가운데 기준) */
export function vtx(k: Kit, w: number, h: number, l: number) {
  k.slab("aluBlack", w, h * 0.62, l, { y: -h * 0.19 }, 0.0025, 0.0006);
  for (let i = 0; i < 9; i++)
    k.box("aluBlack", 0.0011, h * 0.42, l * 0.6, { x: (i - 4) * w * 0.095, y: h * 0.29, z: -l * 0.1 });
  for (const s of [-1, 1])
    k.slab("aluBlack", w * 0.2, h * 0.38, l * 0.18, { x: s * w * 0.37, y: h * 0.29, z: l * 0.37 }, 0.001, 0.0003);
  k.box("cream", 0.009, 0.0035, 0.002, { y: -h * 0.15, z: l / 2 });
  k.rod("gold", 0.0019, 0.005, { y: -h * 0.1, z: -l / 2 - 0.002, rx: Math.PI / 2 }, 14);
}

/** 짐벌 카메라: 요 모터 → ㄱ자 팔 → 롤 모터 → 카메라 몸통. 몸통 가운데가 원점 */
export function gimbalCam(k: Kit, drop: number) {
  k.slab("plastic", 0.04, 0.034, 0.03, { z: 0.004 }, 0.006, 0.004);
  k.slab("aluBlack", 0.03, 0.026, 0.006, { z: 0.02 }, 0.004, 0.001);
  k.rod("aluBlack", 0.0115, 0.011, { z: -0.0165, rx: Math.PI / 2 }, 26);
  // 몸통 앞뒤가 만나는 접합선·옆면 방열 홈·앞판 나사
  k.slab("black", 0.0403, 0.0343, 0.0005, { z: 0.0075 }, 0.0062, 0);
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++)
      k.slab("black", 0.0006, 0.011, 0.0012, { x: s * 0.02, z: 0.0105 + i * 0.0021 }, 0.0002, 0);
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      const at = { x: x * 0.0128, y: y * 0.0108, rx: Math.PI / 2 };
      k.rod("steel", 0.0013, 0.0006, { ...at, z: 0.0232 }, 12);
      k.solid("black", circle(0.0006, 0, 0, 6), 0.0001, { ...at, z: 0.02352 }, 0);
    }
  // 모터 뚜껑의 테와 고정 나사, 팔을 따라 도는 필름 케이블
  k.pipe("alu", 0.0117, 0.0112, 0.0008, { z: -0.0205, rx: Math.PI / 2 }, 28);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    k.rod(
      "steel",
      0.0012,
      0.0006,
      { x: Math.cos(a) * 0.006, y: 0.009 + Math.sin(a) * 0.006, z: -0.0267, rx: Math.PI / 2 },
      10,
    );
  }
  for (let i = -2; i <= 2; i++)
    k.tube(
      "wire",
      [
        V(0.0105 + i * 0.0002, 0.026, -0.006 + i * 0.0009),
        V(0.0112, 0.019, -0.012 + i * 0.0009),
        V(0.0118, 0.01, -0.0135 + i * 0.0009),
        V(0.0125, 0.002, -0.0085 + i * 0.0009),
      ],
      0.0005,
      6,
    );
  k.slab("alu", 0.018, 0.0045, 0.02, { y: 0.0225, z: -0.021 }, 0.003, 0.0008);
  k.slab("alu", 0.018, 0.028, 0.004, { y: 0.009, z: -0.0245 }, 0.002, 0.0008);
  k.slab("alu", 0.018, 0.0045, 0.026, { y: 0.0225, z: -0.008 }, 0.004, 0.0008);
  k.rod(
    "aluBlack",
    0.013,
    Math.max(0.006, drop - 0.025),
    { y: 0.025 + Math.max(0.006, drop - 0.025) / 2, z: -0.01 },
    28,
  );
  k.rod("aluBlack", 0.009, 0.004, { x: 0.0215, rz: Math.PI / 2 }, 22);
}
/** 짐벌 받침: 위아래 판 사이 방진 고무 네 개(가운데 기준) */
export function gimbalMount(k: Kit) {
  const o = roundRect(0.042, 0.042, 0.006);
  const h = [-1, 1].flatMap((x) => [-1, 1].map((z) => circle(0.0016, x * 0.014, z * 0.014, 10)));
  k.plate("carbon", o, [...h, circle(0.006)], 0.0018, { y: 0.0051 }, 0.02, "carbonEdge");
  k.plate("carbon", o, [circle(0.006)], 0.0018, { y: -0.0051 }, 0.02, "carbonEdge");
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      k.lathe(
        "rubber",
        [
          [0.002, -0.0042],
          [0.0034, -0.0036],
          [0.0044, -0.0012],
          [0.0044, 0.0012],
          [0.0034, 0.0036],
          [0.002, 0.0042],
        ],
        14,
        { x: x * 0.0165, z: z * 0.0165 },
      );
}

/** 몸체 판. 큰 창은 배선·끈이 지나가고 무게를 줄인다 */
export function framePlate(
  k: Kit,
  kind: "fpv" | "mid" | "agri",
  w: number,
  l: number,
  t: number,
  top: boolean,
  posts: number[][],
) {
  const [a, b] = [w / 2, l / 2];
  const bolt = posts.map(([x, z]) => circle(kind === "agri" ? 0.0026 : 0.0016, x, z, 10));
  let out: P2[];
  let holes: P2[][];
  if (kind === "fpv") {
    // 앞뒤가 넓고 허리가 잘록한 윤곽
    const half: P2[] = [
      [a * 0.72, -b],
      [a, -b + 0.006],
      [a, -b + 0.02],
      [a * 0.8, -b + 0.034],
      [a * 0.8, b - 0.034],
      [a, b - 0.02],
      [a, b - 0.006],
      [a * 0.72, b],
    ];
    out = [...half, ...half.map(([x, z]): P2 => [-x, z]).reverse()];
    holes = top
      ? [
          roundRect(0.003, 0.022, 0.0015, a * 0.62, 0.012),
          roundRect(0.003, 0.022, 0.0015, -a * 0.62, 0.012),
          roundRect(0.014, 0.02, 0.004, 0, 0.034),
          roundRect(0.014, 0.02, 0.004, 0, -0.036),
        ]
      : [roundRect(0.016, 0.018, 0.005, 0, 0.044), roundRect(0.016, 0.014, 0.005, 0, -0.046)];
  } else {
    const c = a * 0.2;
    out = [
      [a - c, -b],
      [a, -b + c],
      [a, -b * 0.45],
      [a * 0.93, -b * 0.36],
      [a * 0.93, b * 0.36],
      [a, b * 0.45],
      [a, b - c],
      [a - c, b],
      [a * 0.45, b],
      [a * 0.36, b * 0.93],
      [-a * 0.36, b * 0.93],
      [-a * 0.45, b],
      [-a + c, b],
      [-a, b - c],
      [-a, b * 0.45],
      [-a * 0.93, b * 0.36],
      [-a * 0.93, -b * 0.36],
      [-a, -b * 0.45],
      [-a, -b + c],
      [-a + c, -b],
      [-a * 0.45, -b],
      [-a * 0.36, -b * 0.93],
      [a * 0.36, -b * 0.93],
      [a * 0.45, -b],
    ];
    holes = [];
    if (top) {
      // 비행제어기 앞뒤·옆의 배선 구멍
      for (const s of [-1, 1]) {
        holes.push(roundRect(a * 0.5, b * 0.07, 0.0025, 0, s * b * 0.8));
        holes.push(roundRect(a * 0.09, b * 0.42, 0.003, s * a * 0.4, 0));
        holes.push(roundRect(a * 0.22, b * 0.12, 0.004, s * a * 0.5, b * 0.42));
      }
    } else {
      for (const s of [-1, 1]) {
        holes.push(roundRect(a * 0.62, b * 0.07, 0.0025, 0, s * b * 0.83));
        holes.push(roundRect(a * 0.07, b * 0.5, 0.0025, s * a * 0.83, 0));
        for (const q of [-1, 1]) holes.push(circle(a * 0.085, s * a * 0.47, q * b * 0.47, 22));
      }
    }
  }
  k.plate("carbon", out, [...holes, ...bolt], t, {}, 0.016, "carbonEdge");
}

/** FPV 암(z = 바깥쪽, 몸체 가운데가 원점): 뿌리는 옆 암과 맞닿게 뾰족하고 끝은 모터 자리 */
export function fpvArm(k: Kit, r: number, t: number, hs: number) {
  const n = 0.0078;
  const half: P2[] = [
    [0.0098, 0.0104],
    [0.0104, 0.021],
    [0.0088, 0.03],
    [n, 0.036],
    [n, r - 0.0225],
    [0.0092, r - 0.0165],
    [0.0135, r - 0.0095],
    [0.0149, r - 0.004],
    [0.015, r + 0.003],
    [0.0128, r + 0.0085],
    [0.0085, r + 0.0128],
    [0.0045, r + 0.0145],
  ];
  const out: P2[] = [[0, 0.0006], ...half, ...half.map(([x, z]): P2 => [-x, z]).reverse()];
  const holes = [circle(0.0015, 0, 0.014, 12), circle(0.0015, 0, 0.028, 12), circle(0.0036, 0, r, 18)];
  for (const x of [-1, 1]) for (const z of [-1, 1]) holes.push(circle(0.0016, x * hs, r + z * hs, 12));
  k.plate("carbon", out, holes, t, {}, 0.016, "carbonEdge");
}

/** 관 암을 무는 나일론 클램프(반쪽 둘, 볼트 자리). y = 위, z = 암 방향, 가운데 기준 */
export function armClamp(k: Kit, tube: number, bolts: number[][]) {
  const [w, h, d] = [tube * 1.7, tube * 1.56, tube * 2.2];
  for (const s of [-1, 1]) k.slab("nylon", w, h * 0.47, d, { y: s * h * 0.255 }, tube * 0.22, tube * 0.08);
  k.slab("rubber", w * 0.94, h * 0.06, d * 0.96, {}, tube * 0.2, 0);
  // 관이 들어가는 목
  k.pipe("nylon", tube * 0.68, tube * 0.5, tube * 0.6, { z: d / 2 + tube * 0.2, rx: Math.PI / 2 }, 24);
  k.pipe("nylon", tube * 0.74, tube * 0.6, tube * 0.12, { z: d / 2 + tube * 0.44, rx: Math.PI / 2 }, 24);
  for (const [x, z] of bolts)
    k.pipe(
      "aluBlack",
      Math.min(0.0045, tube * 0.24),
      Math.min(0.0026, tube * 0.14),
      h + 0.0012,
      { x: x * tube, z: z * tube },
      14,
    );
}

/** 관 끝 모터 마운트: 둥근 받침판 + 관을 감싸는 클램프. 받침판 가운데가 원점, z = 바깥쪽 */
export function motorMount(k: Kit, r: number, tube: number) {
  k.rod("nylon", r, 0.004, {}, 36, 0.0008);
  k.pipe("nylon", tube * 0.66, tube * 0.5, r * 1.5, { y: -0.002 - tube / 2, z: -r * 0.2, rx: Math.PI / 2 }, 24);
  for (const s of [-1, 1])
    k.slab(
      "nylon",
      tube * 0.28,
      tube * 0.7,
      r * 1.1,
      { x: s * tube * 0.62, y: -tube * 0.35 - 0.001, z: -r * 0.2 },
      0.001,
      0.0005,
    );
  k.rod("nylon", tube * 0.56, 0.003, { y: -0.002 - tube / 2, z: r * 0.56, rx: Math.PI / 2 }, 24);
}

/** 접지봉(누운 관): 고무 폼 두 덩이와 끝마개, z = 앞뒤 */
export function skid(k: Kit, r: number, len: number) {
  const f = { rx: Math.PI / 2 };
  k.pipe("carbon", r * 0.72, r * 0.6, len, f, 20, 0.016);
  for (const s of [-1, 1]) {
    k.rod("foam", r, len * 0.24, { ...f, z: s * len * 0.34 }, 18);
    k.rod("rubber", r * 0.86, r * 1.2, { ...f, z: (s * len) / 2 }, 16);
  }
  for (const s of [-1, 1]) k.slab("nylon", r * 1.9, r * 1.9, r * 2.6, { z: s * len * 0.13 }, r * 0.4, r * 0.2);
}

/** 접지 다리(세로 관)와 위아래 소켓 */
export function leg(k: Kit, r: number, len: number) {
  k.pipe("carbon", r, r * 0.82, len, {}, 20, 0.016);
  k.lathe(
    "nylon",
    [
      [r * 1.02, len / 2 - r * 5],
      [r * 1.35, len / 2 - r * 4.8],
      [r * 1.45, len / 2 - r],
      [r * 2.1, len / 2 - r * 0.7],
      [r * 2.1, len / 2],
      [0, len / 2],
    ],
    20,
  );
  k.pipe("nylon", r * 1.4, r, r * 3, { y: -len / 2 + r * 1.6 }, 20);
}

/** 스탠드오프: 가운데를 잘록하게 깎은 알루미늄 기둥 */
export function standoff(k: Kit, r: number, h: number, color: string) {
  k.lathe(
    color,
    [
      [r * 0.5, -h / 2],
      [r * 0.9, -h / 2],
      [r, -h / 2 + 0.0004],
      [r, -h * 0.3],
      [r * 0.76, -h * 0.24],
      [r * 0.76, h * 0.24],
      [r, h * 0.3],
      [r, h / 2 - 0.0004],
      [r * 0.9, h / 2],
      [r * 0.5, h / 2],
    ],
    20,
  );
}

/** 호스 끝(끝이 원점, +y로 뻗음): 꼭지를 감싸는 고무 호스 토막 */
export function hoseEnd(k: Kit) {
  k.pipe("hose", 0.0082, 0.0058, 0.03, { y: 0.015 }, 20);
}

/** 호스 클램프(가운데 기준, 축 y): 스테인리스 띠와 조임 나사 */
export function hoseClamp(k: Kit) {
  k.pipe("steel", 0.0096, 0.0083, 0.0075, {}, 24);
  k.slab("steel", 0.009, 0.0075, 0.005, { x: 0.0005, z: 0.0112 }, 0.0008, 0.0004);
  k.rod("darkSteel", 0.0022, 0.013, { x: 0.001, z: 0.0118, rz: Math.PI / 2 }, 6);
}

/** 구리 연결 막대(바닥이 원점): 양 끝에 절연 너트 */
export function linkBar(k: Kit) {
  k.slab("copper", 0.034, 0.003, 0.012, { y: 0.0015 }, 0.003, 0.0004);
  for (const x of [-0.012, 0.012]) {
    k.rod("plastic", 0.0052, 0.005, { x, y: 0.0055 }, 6);
    k.rod("gold", 0.0022, 0.003, { x, y: 0.0092 }, 12);
  }
}
