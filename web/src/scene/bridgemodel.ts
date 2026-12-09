// 교량(PSC I형 거더교) 화면 모델: 지도 structures 상자를 부재 종류(parts)에 맞는 모양·재질로 그리고,
// 시뮬레이션에 없는 작은 부속(포장·차선·난간·가로등·교량받침·신축이음·배수관·기초·호안)을 더한다.
// 부딪힘·가림 판정은 sim-core가 structures 상자로만 하므로, 부속은 상자 밖으로 크게 나오지 않게 둔다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";

type Box = [number, number, number, number, number, number];

/** 접속 도로 비탈 길이(m): 노면 9.35m를 약 8% 경사로 내려간다 */
const RAMP_RUN = 115;

/** 흙 둑(삼각 기둥): x=out에서 높이 h, 바깥쪽(sgn)으로 run만큼 가며 땅(0)까지, 폭 d(남북) */
function wedge(scene: Scene, out: number, sgn: number, y: number, d: number, h: number, run: number): Mesh {
  const x1 = out + sgn * run;
  const [y0, y1] = [y - d / 2, y + d / 2];
  // ENU → Babylon(x, z위, y북)
  const P = (ex: number, ny: number, up: number) => [ex, up, ny];
  const pts = [
    P(out, y0, h),
    P(out, y1, h),
    P(x1, y1, 0),
    P(x1, y0, 0), // 윗면(비탈)
    P(out, y0, 0),
    P(out, y0, h),
    P(x1, y0, 0), // 남쪽 옆
    P(out, y1, 0),
    P(x1, y1, 0),
    P(out, y1, h), // 북쪽 옆
  ].flat();
  const idx = sgn > 0 ? [0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9] : [0, 2, 1, 0, 3, 2, 4, 6, 5, 7, 9, 8];
  const m = new Mesh("approachWedge", scene);
  const vd = new VertexData();
  vd.positions = pts;
  vd.indices = idx;
  const normals: number[] = [];
  VertexData.ComputeNormals(pts, idx, normals);
  vd.normals = normals;
  // 다른 흙 조각과 합칠 수 있게 무늬 좌표도(흙은 단색이라 값은 상관없다)
  vd.uvs = new Array((pts.length / 3) * 2).fill(0);
  vd.applyToMesh(m);
  return m;
}

/** 콘크리트 면: 바탕 얼룩 + 거푸집 이음(가로 줄 간격 ~1.2m 기준) + 아래쪽 물때(옵션) */
function concreteTex(scene: Scene, name: string, base: string, opts: { stain?: boolean; joints?: boolean } = {}) {
  const W = 512;
  const tex = new DynamicTexture(name, { width: W, height: W }, scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = base;
  g.fillRect(0, 0, W, W);
  let s = name.length * 7919 + 13;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let k = 0; k < 2200; k++) {
    const v = 150 + rnd() * 60;
    g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.22)`;
    g.fillRect(rnd() * W, rnd() * W, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  // 빗물 자국(위에서 아래로 흐른 옅은 줄)
  for (let k = 0; k < 14; k++) {
    const x = rnd() * W;
    const grd = g.createLinearGradient(0, 0, 0, W * (0.3 + rnd() * 0.5));
    grd.addColorStop(0, "rgba(70,72,70,0.18)");
    grd.addColorStop(1, "rgba(70,72,70,0)");
    g.fillStyle = grd;
    g.fillRect(x, 0, 3 + rnd() * 8, W);
  }
  if (opts.joints !== false) {
    g.strokeStyle = "rgba(110,106,98,0.55)";
    g.lineWidth = 2;
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.moveTo((k * W) / 4, 0);
      g.lineTo((k * W) / 4, W);
      g.stroke();
    }
    g.strokeStyle = "rgba(110,106,98,0.35)";
    g.beginPath();
    g.moveTo(0, W / 2);
    g.lineTo(W, W / 2);
    g.stroke();
  }
  if (opts.stain) {
    // 물에 잠겼던 아래쪽: 짙고 푸르스름한 물때
    const grd = g.createLinearGradient(0, W, 0, W * 0.55);
    grd.addColorStop(0, "rgba(55,68,60,0.75)");
    grd.addColorStop(1, "rgba(55,68,60,0)");
    g.fillStyle = grd;
    g.fillRect(0, W * 0.55, W, W * 0.45);
  }
  tex.update();
  // 면 크기에 맞춰 되풀이(기본은 가장자리 고정이라 늘어나 줄무늬가 된다)
  tex.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  return tex;
}

/** 아스팔트 노면 한 칸(길이 10m × 폭 roadW): 가운데 황색 2줄, 가장자리 흰 실선 */
function roadTex(scene: Scene, roadW: number) {
  const W = 512;
  const H = Math.round((W * roadW) / 10);
  const tex = new DynamicTexture("bridgeRoadTex", { width: W, height: H }, scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = "#3b3d40";
  g.fillRect(0, 0, W, H);
  let s = 77;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let k = 0; k < 3000; k++) {
    const v = 45 + rnd() * 40;
    g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`;
    g.fillRect(rnd() * W, rnd() * H, 2, 2);
  }
  const px = H / roadW;
  g.fillStyle = "#e8b83a";
  g.fillRect(0, H / 2 - 0.2 * px, W, 0.12 * px);
  g.fillRect(0, H / 2 + 0.08 * px, W, 0.12 * px);
  g.fillStyle = "#e9e9e4";
  g.fillRect(0, 0.45 * px, W, 0.15 * px);
  g.fillRect(0, H - 0.6 * px, W, 0.15 * px);
  tex.update();
  // 면 크기에 맞춰 되풀이(기본은 가장자리 고정이라 늘어나 줄무늬가 된다)
  tex.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  return tex;
}

/** 보강토 옹벽 블록 */
function blockTex(scene: Scene) {
  const W = 256;
  const tex = new DynamicTexture("bridgeBlockTex", { width: W, height: W }, scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = "#a49d90";
  g.fillRect(0, 0, W, W);
  g.strokeStyle = "rgba(70,66,60,0.8)";
  g.lineWidth = 3;
  const rows = 6;
  const h = W / rows;
  for (let r = 0; r < rows; r++) {
    g.beginPath();
    g.moveTo(0, r * h);
    g.lineTo(W, r * h);
    g.stroke();
    const off = r % 2 ? h : 0;
    for (let x = off; x < W; x += 2 * h) {
      g.beginPath();
      g.moveTo(x, r * h);
      g.lineTo(x, (r + 1) * h);
      g.stroke();
    }
  }
  tex.update();
  // 면 크기에 맞춰 되풀이(기본은 가장자리 고정이라 늘어나 줄무늬가 된다)
  tex.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  return tex;
}

/** 호안 사석(둥근 돌) */
function ripTex(scene: Scene) {
  const W = 256;
  const tex = new DynamicTexture("bridgeRipTex", { width: W, height: W }, scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = "#6f6c64";
  g.fillRect(0, 0, W, W);
  let s = 5;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let k = 0; k < 160; k++) {
    const v = 110 + rnd() * 70;
    g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
    g.beginPath();
    g.ellipse(rnd() * W, rnd() * W, 6 + rnd() * 10, 5 + rnd() * 7, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  tex.update();
  // 면 크기에 맞춰 되풀이(기본은 가장자리 고정이라 늘어나 줄무늬가 된다)
  tex.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  return tex;
}

function mat(scene: Scene, name: string, tex: DynamicTexture | null, color?: Color3, spec = 0.05) {
  const m = new StandardMaterial(name, scene);
  if (tex) m.diffuseTexture = tex;
  if (color) m.diffuseColor = color;
  m.specularColor = new Color3(spec, spec, spec);
  return m;
}

/** 상자. tile(m)을 주면 면마다 크기에 맞춰 무늬를 되풀이한다(긴 거더·옹벽에서 무늬가 늘어나 흐려지지 않게) */
function box(scene: Scene, [x, y, w, d, z0, z1]: Box, tile = 0): Mesh {
  const h = z1 - z0;
  const uv = (a: number, b: number) => new Vector4(0, 0, tile ? a / tile : 1, tile ? b / tile : 1);
  const b = CreateBox(
    "bridgePart",
    {
      width: w,
      depth: d,
      height: h,
      // 면 순서: 앞·뒤(가로×높이), 오른쪽·왼쪽(세로×높이), 위·아래(가로×세로)
      faceUV: [uv(w, h), uv(w, h), uv(d, h), uv(d, h), uv(w, d), uv(w, d)],
    },
    scene,
  );
  b.position = enu(x, y, (z0 + z1) / 2);
  return b;
}

/** 재질별로 모은 조각을 하나로 합쳐 그린다(그리기 횟수 줄이기) */
class Batch {
  private lists = new Map<StandardMaterial, Mesh[]>();
  add(m: StandardMaterial, mesh: Mesh) {
    const l = this.lists.get(m) ?? [];
    l.push(mesh);
    this.lists.set(m, l);
  }
  flush(root: TransformNode, shadows: ShadowGenerator | null, noShadow: Set<StandardMaterial>) {
    for (const [m, list] of this.lists) {
      const merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
      if (!merged) continue;
      merged.material = m;
      merged.parent = root;
      merged.receiveShadows = true;
      if (!noShadow.has(m)) shadows?.addShadowCaster(merged);
    }
    this.lists.clear();
  }
}

export function buildBridge(
  scene: Scene,
  root: TransformNode,
  structures: Box[],
  parts: string[],
  shadows: ShadowGenerator | null,
  cables: [number, number, number, number, number, number, number][] = [],
  river: [number, number] = [0, 64],
) {
  const concrete = mat(scene, "brConcrete", concreteTex(scene, "brConcreteTex", "#bdb9b0"));
  // 강상자 보강거더(현수교): 연회색 도장, 케이블: 짙은 회색 강선
  const steelBox = mat(
    scene,
    "brSteelBox",
    concreteTex(scene, "brSteelBoxTex", "#a9b6bf", { joints: true }),
    undefined,
    0.25,
  );
  const cableMat = mat(scene, "brCable", null, new Color3(0.32, 0.34, 0.37), 0.4);
  const girderMat = mat(scene, "brGirder", concreteTex(scene, "brGirderTex", "#c3c0b8", { joints: false }));
  const pierMat = mat(scene, "brPier", concreteTex(scene, "brPierTex", "#b3afa6", { stain: true }));
  const parapetMat = mat(scene, "brParapet", concreteTex(scene, "brParapetTex", "#cfccc4", { joints: false }));
  const blockMat = mat(scene, "brBlock", blockTex(scene));
  const earth = mat(scene, "brEarth", null, new Color3(0.42, 0.38, 0.3));
  // 흙 둑(삼각 기둥)은 면 방향과 상관없이 보이게
  earth.backFaceCulling = false;
  const steel = mat(scene, "brSteel", null, new Color3(0.62, 0.65, 0.68), 0.35);
  const rubber = mat(scene, "brRubber", null, new Color3(0.12, 0.12, 0.13));
  const lampMat = new StandardMaterial("brLamp", scene);
  lampMat.diffuseColor = new Color3(0.9, 0.9, 0.85);
  lampMat.emissiveColor = new Color3(0.35, 0.35, 0.3);
  const pipeMat = mat(scene, "brPipe", null, new Color3(0.35, 0.37, 0.4), 0.2);
  const asphalt = mat(scene, "brAsphalt", null, new Color3(0.24, 0.25, 0.26));
  // 바닥판 밑은 그늘이 짙다: 콘크리트에 약한 자체 밝기(하늘·물 반사광)를 줘 결함이 보이게
  for (const m of [concrete, girderMat, pierMat]) m.emissiveColor = new Color3(0.16, 0.16, 0.15);
  const batch = new Batch();

  let deck: Box | null = null;
  const girderY: number[] = [];
  const piers: Box[] = [];
  const copings: Box[] = [];
  const abuts: Box[] = [];
  const parapets: Box[] = [];
  const retainings: Box[] = [];
  const fills: Box[] = [];
  const lamps: Box[] = [];
  structures.forEach((b, i) => {
    const role = parts[i] ?? "deck";
    const [x, y, w, d, z0, z1] = b;
    switch (role) {
      case "deck_steel":
        deck = b;
        batch.add(steelBox, box(scene, b, 8));
        break;
      case "pylon":
      case "anchorage":
        batch.add(concrete, box(scene, b, 6));
        break;
      case "deck":
        deck = b;
        batch.add(concrete, box(scene, b, 6));
        break;
      case "parapet":
        parapets.push(b);
        // 방호벽: 아래가 넓은 단면(아래 1/3은 조금 더 넓게)
        batch.add(parapetMat, box(scene, [x, y, w, d, z0 + (z1 - z0) * 0.3, z1], 6));
        batch.add(parapetMat, box(scene, [x, y, w, d + 0.12, z0, z0 + (z1 - z0) * 0.3], 6));
        break;
      case "girder":
        girderY.push(y);
        batch.add(girderMat, box(scene, b, 6));
        break;
      case "girder_flange":
      case "crossbeam":
        batch.add(girderMat, box(scene, b, 6));
        break;
      case "pier": {
        // 벽식 교각: 물 흐름 방향(남북)으로 긴 벽, 양끝은 둥근 머리
        piers.push(b);
        const long = d >= w;
        const core = long ? d - w : w - d;
        const dia = long ? w : d;
        batch.add(pierMat, box(scene, long ? [x, y, w, core, z0, z1] : [x, y, core, d, z0, z1]));
        for (const s of [-1, 1]) {
          const c = CreateCylinder("pierNose", { diameter: dia, height: z1 - z0, tessellation: 20 }, scene);
          c.position = long ? enu(x, y + (s * core) / 2, (z0 + z1) / 2) : enu(x + (s * core) / 2, y, (z0 + z1) / 2);
          batch.add(pierMat, c);
        }
        // 기초(물속·하상)
        batch.add(pierMat, box(scene, [x, y, w + 1.8, d + 1.6, -0.8, 0.25]));
        break;
      }
      case "coping":
        copings.push(b);
        batch.add(concrete, box(scene, b, 6));
        break;
      case "abutment":
        abuts.push(b);
        batch.add(concrete, box(scene, b, 6));
        break;
      case "backwall":
        batch.add(concrete, box(scene, b, 6));
        break;
      case "retaining":
        retainings.push(b);
        batch.add(blockMat, box(scene, b, 2.4));
        // 옹벽 위 갓돌
        batch.add(concrete, box(scene, [x, y, w, d + 0.1, z1, z1 + 0.15], 6));
        break;
      case "fill": {
        fills.push(b);
        batch.add(earth, box(scene, [x, y, w, d, z0, z1 - 0.02]));
        // 접속 도로 끝: 땅으로 내려가는 성토 비탈(흙 둑)과 그 위 길 — 도로 경사 약 8%(낭떠러지·급경사로 끝나지 않게)
        const out = x > 0 ? x + w / 2 : x - w / 2;
        const sgn = x > 0 ? 1 : -1;
        const runL = RAMP_RUN;
        batch.add(earth, wedge(scene, out, sgn, y, d, z1, runL));
        const ang = Math.atan2(z1, runL);
        const hyp = Math.hypot(runL, z1);
        const lane = CreateGround("approachRoad", { width: hyp, height: d - 0.9 }, scene);
        lane.position = enu(out + (sgn * runL) / 2, y, z1 / 2 + 0.03);
        lane.rotation.z = -sgn * ang;
        const lt = roadTex(scene, d - 0.9);
        lt.uScale = hyp / 10;
        lane.material = mat(scene, "brRampRoad", lt);
        lane.parent = root;
        lane.receiveShadows = true;
        break;
      }
      case "lamp":
        lamps.push(b);
        break;
      default:
        batch.add(concrete, box(scene, b, 6));
    }
  });

  // 노면: 방호벽 사이 아스팔트·차선(교량과 접속 도로 전체)
  if (parapets.length >= 2) {
    const ys = parapets.map((p) => p[1]).sort((a, b) => a - b);
    const inner0 = ys[0] + parapets[0][3] / 2;
    const inner1 = ys[ys.length - 1] - parapets[0][3] / 2;
    const roadW = inner1 - inner0;
    // 바닥판과 접속 도로(성토) 끝까지
    const spans = [...parapets, ...fills, ...retainings];
    const xmin = Math.min(...spans.map((p) => p[0] - p[2] / 2));
    const xmax = Math.max(...spans.map((p) => p[0] + p[2] / 2));
    const len = xmax - xmin;
    const top = parapets[0][4];
    const road = CreateGround("bridgeRoad", { width: len, height: roadW }, scene);
    road.position = enu((xmin + xmax) / 2, (inner0 + inner1) / 2, top + 0.02);
    const rt = roadTex(scene, roadW);
    rt.uScale = len / 10;
    const rm = mat(scene, "brRoad", rt);
    road.material = rm;
    road.parent = root;
    road.receiveShadows = true;
    // 난간(방호벽 위 강관 2줄 + 2m 간격 지주)
    for (const p of [...parapets, ...retainings]) {
      const [px, py, pw, , , pz1] = p;
      for (let x = px - pw / 2 + 1; x <= px + pw / 2 - 1; x += 2)
        batch.add(steel, box(scene, [x, py, 0.08, 0.08, pz1, pz1 + 0.45]));
      for (const h of [0.25, 0.45]) {
        const r = CreateCylinder("rail", { diameter: 0.08, height: pw - 1, tessellation: 8 }, scene);
        r.rotation.z = Math.PI / 2;
        r.position = enu(px, py, pz1 + h);
        batch.add(steel, r);
      }
    }
    // 가로등: 지도의 lamp 상자(부딪힘 판정과 같은 자리), 팔은 도로 쪽으로
    for (const [lx, ly, , , lz0, lz1] of lamps) {
      const dir = ly < (inner0 + inner1) / 2 ? 1 : -1;
      const h = lz1 - lz0;
      const pole = CreateCylinder(
        "lampPole",
        { diameterTop: 0.12, diameterBottom: 0.2, height: h, tessellation: 10 },
        scene,
      );
      pole.position = enu(lx, ly, lz0 + h / 2);
      batch.add(steel, pole);
      batch.add(steel, box(scene, [lx, ly + dir * 0.9, 0.1, 1.8, lz1 - 0.15, lz1 - 0.05]));
      batch.add(lampMat as StandardMaterial, box(scene, [lx, ly + dir * 1.8, 0.35, 0.7, lz1 - 0.25, lz1 - 0.08]));
    }
    // 신축이음(교량 끝): 노면 위 강재 띠
    if (deck) {
      const [dx, , dw] = deck as Box;
      for (const s of [-1, 1])
        batch.add(steel, box(scene, [dx + (s * dw) / 2, (inner0 + inner1) / 2, 0.25, roadW, top, top + 0.03]));
    }
  }

  // 접속 도로가 비탈 아래에서 끊기지 않게: 평지로 이어지는 길(차선)과, 강을 따라가는 강변로(남북)와의 교차로
  if (parapets.length >= 2 && fills.length) {
    const ys2 = parapets.map((p) => p[1]).sort((a, b) => a - b);
    const roadW = ys2[ys2.length - 1] - ys2[0] - parapets[0][3];
    const cy = (ys2[0] + ys2[ys2.length - 1]) / 2;
    const groundRoad = (name: string, cx: number, cyy: number, len: number, w: number, ns: boolean) => {
      const g = CreateGround(name, { width: len, height: w }, scene);
      g.position = enu(cx, cyy, 0.03);
      if (ns) g.rotation.y = Math.PI / 2;
      const t = roadTex(scene, w);
      t.uScale = len / 10;
      g.material = mat(scene, `${name}Mat`, t);
      g.parent = root;
      g.receiveShadows = true;
    };
    for (const f of fills) {
      const sgn = f[0] > 0 ? 1 : -1;
      const foot = f[0] + (sgn * f[2]) / 2 + sgn * RAMP_RUN;
      // 비탈 아래부터 강변로까지, 강변로 너머로 더
      const cross = foot + sgn * 22;
      groundRoad("approachFlat", (foot + cross) / 2 - sgn * 0.5, cy, Math.abs(cross - foot) + 1, roadW, false);
      groundRoad("approachFar", cross + sgn * 95, cy, 170, roadW, false);
      // 강변로(남북 2차로): 교차로에서 위아래로 길게
      groundRoad("riverRoad", cross, cy, 420, 8, true);
      // 교차로 바닥(차선 없이)
      const j = CreateGround("riverJunction", { width: 8.4, height: roadW + 0.4 }, scene);
      j.position = enu(cross, cy, 0.035);
      j.material = asphalt;
      j.parent = root;
    }
  }

  // 교량받침: 거더마다 교대 받침 자리와 교각 코핑 위
  const bearingAt = (x: number, zTop: number, y: number) =>
    batch.add(rubber, box(scene, [x, y, 0.5, 0.55, zTop, zTop + 0.25]));
  for (const c of copings)
    for (const y of girderY) {
      bearingAt(c[0] - 0.55, c[5], y);
      bearingAt(c[0] + 0.55, c[5], y);
    }
  for (const a of abuts) {
    const face = a[0] > 0 ? a[0] - a[2] / 2 : a[0] + a[2] / 2;
    for (const y of girderY) bearingAt(face + (a[0] > 0 ? 0.35 : -0.35), a[5], y);
  }

  // 배수관: 바닥판 바깥 끝 아래로 내려온 관
  if (deck) {
    const [dx, dy, dw, dd, dz0] = deck as Box;
    for (const y of [dy - dd / 2 + 0.25, dy + dd / 2 - 0.25])
      for (let x = dx - dw / 2 + 6; x < dx + dw / 2 - 4; x += 15) {
        const pipe = CreateCylinder("drain", { diameter: 0.15, height: 1.6, tessellation: 8 }, scene);
        pipe.position = enu(x + 2, y, dz0 - 0.8);
        batch.add(pipeMat, pipe);
      }
  }

  // 케이블(주케이블·행어·사장 케이블): 두 끝을 잇는 원기둥
  const up = new Vector3(0, 1, 0);
  const fitMat = mat(scene, "brFitting", null, new Color3(0.42, 0.44, 0.47), 0.5);
  /** 케이블 위 t(0~1) 자리에 끼운 쇠 슬리브(밴드·소켓): 반지름 rr, 길이 l. bolts면 둘레에 볼트 머리 */
  const sleeve = (a: Vector3, dir: Vector3, t: number, rr: number, l: number, bolts = 0) => {
    const u = dir.normalizeToNew();
    const q = new Quaternion();
    Quaternion.FromUnitVectorsToRef(up, u, q);
    const at = a.add(dir.scale(t));
    const sl = CreateCylinder("cableFit", { diameter: 2 * rr, height: l, tessellation: 12 }, scene);
    sl.position = at;
    sl.rotationQuaternion = q;
    batch.add(fitMat, sl);
    // 볼트: 밴드 양쪽 귀(플랜지)에 축 방향으로 줄지어
    const side = Vector3.Cross(u, Math.abs(u.y) > 0.9 ? new Vector3(1, 0, 0) : up).normalize();
    for (let k = 0; k < bolts; k++)
      for (const sgn of [-1, 1]) {
        const bolt = CreateCylinder("cableBolt", { diameter: 0.05, height: 0.12, tessellation: 6 }, scene);
        bolt.position = at.add(side.scale(sgn * (rr + 0.04))).add(u.scale(((k + 0.5) / bolts - 0.5) * l * 0.8));
        const qb = new Quaternion();
        Quaternion.FromUnitVectorsToRef(up, side, qb);
        bolt.rotationQuaternion = qb;
        batch.add(fitMat, bolt);
      }
  };
  const mainCables = cables.filter((c) => c[6] >= 0.3);
  for (const [x0, y0, z0, x1, y1, z1, r] of cables) {
    const a = enu(x0, y0, z0);
    const b = enu(x1, y1, z1);
    const dir = b.subtract(a);
    const len = dir.length();
    if (len < 1e-3) continue;
    const c = CreateCylinder("cable", { diameter: 2 * r, height: len, tessellation: r > 0.2 ? 12 : 6 }, scene);
    c.position = a.add(b).scale(0.5);
    const q = new Quaternion();
    Quaternion.FromUnitVectorsToRef(up, dir.scale(1 / len), q);
    c.rotationQuaternion = q;
    batch.add(cableMat, c);
    if (r < 0.1) {
      // 행어: 위 끝 행어 밴드(소켓)와 아래 끝 정착 소켓. 주케이블에는 행어 자리마다 케이블 밴드
      sleeve(a, dir, 0.06, r + 0.08, 0.5, 2);
      sleeve(a, dir, 0.97, r + 0.06, 0.6);
      // 긴 행어: 높이 17.8m에 진동을 줄이는 댐퍼 클램프(maps 생성기와 같은 높이)
      if (z0 > 19 && z1 < 17.8) sleeve(a, dir, (z0 - 17.8) / (z0 - z1), r + 0.08, 0.35, 2);
      const mc = mainCables.find(
        (m) => Math.abs(m[1] - y0) < 0.5 && Math.min(m[0], m[3]) <= x0 && x0 <= Math.max(m[0], m[3]),
      );
      if (mc) {
        const ma = enu(mc[0], mc[1], mc[2]);
        const md = enu(mc[3], mc[4], mc[5]).subtract(ma);
        sleeve(ma, md, (x0 - mc[0]) / (mc[3] - mc[0]), mc[6] + 0.07, 0.8, 3);
      }
    } else if (r < 0.3) {
      // 사장 케이블: 두 끝 정착구 소켓(거더 쪽은 길고, 진동을 줄이는 댐퍼 통)
      sleeve(a, dir, 0.015, r + 0.1, 1.0);
      sleeve(a, dir, 0.965, r + 0.12, 1.4, 2);
      sleeve(a, dir, 0.93, r + 0.07, 0.8);
    }
  }

  batch.flush(root, shadows, new Set([lampMat as StandardMaterial]));

  // 호안(하천 가장자리 사석)과 둔치
  const rip = mat(scene, "brRip", ripTex(scene));
  (rip.diffuseTexture as DynamicTexture).uScale = 2;
  (rip.diffuseTexture as DynamicTexture).vScale = 60;
  for (const s of [-1, 1]) {
    const g = CreateGround("bridgeRiprap", { width: 4, height: 400 }, scene);
    g.position = enu(river[0] + s * (river[1] / 2 + 2), 40, 0.03);
    g.material = rip;
    g.parent = root;
    g.receiveShadows = true;
  }
}
