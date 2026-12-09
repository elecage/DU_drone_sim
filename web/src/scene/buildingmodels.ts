// 건물 외벽 점검 현장 모델(아파트 말고): 사무용 빌딩(유리 커튼월)·상가 건물(간판).
// 지도 structures 상자에 맞춰 그리고, 외벽 무늬는 상자 겉면에서 5mm 띄운 판에 그린다(결함 자국 15mm가 그 위에 보인다).
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";

type Box = [number, number, number, number, number, number];
type Face = "s" | "n" | "e" | "w";

function solid(scene: Scene, name: string, c: Color3, spec = 0.05, emissive = 0) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = c;
  m.specularColor = new Color3(spec, spec, spec);
  if (emissive) m.emissiveColor = c.scale(emissive);
  return m;
}

function textured(scene: Scene, name: string, tex: DynamicTexture, spec = 0.08) {
  const m = new StandardMaterial(name, scene);
  m.diffuseTexture = tex;
  m.specularColor = new Color3(spec, spec, spec);
  return m;
}

/** 상자 한 면 위 무늬 판(면 바깥 5mm), 높이는 z0~top */
function skin(scene: Scene, root: TransformNode, [x, y, w, d, z0]: Box, top: number, face: Face, m: StandardMaterial) {
  const along = face === "s" || face === "n" ? w : d;
  const h = top - z0;
  const p = CreatePlane(`bSkin-${face}`, { width: along, height: h }, scene);
  const off = 0.005;
  const c = enu(
    face === "e" ? x + w / 2 + off : face === "w" ? x - w / 2 - off : x,
    face === "s" ? y - d / 2 - off : face === "n" ? y + d / 2 + off : y,
    z0 + h / 2,
  );
  p.position = c;
  const n = face === "s" ? enu(0, -1, 0) : face === "n" ? enu(0, 1, 0) : face === "e" ? enu(1, 0, 0) : enu(-1, 0, 0);
  p.lookAt(c.subtract(n));
  p.material = m;
  p.parent = root;
  p.receiveShadows = true;
  return p;
}

function boxAt(scene: Scene, [x, y, w, d, z0, z1]: Box, name = "bPart"): Mesh {
  const b = CreateBox(name, { width: w, depth: d, height: z1 - z0 }, scene);
  b.position = enu(x, y, (z0 + z1) / 2);
  return b;
}

function addAll(root: TransformNode, shadows: ShadowGenerator | null, list: Mesh[], m: StandardMaterial) {
  if (!list.length) return;
  const merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
  if (!merged) return;
  merged.material = m;
  merged.parent = root;
  merged.receiveShadows = true;
  shadows?.addShadowCaster(merged);
}

// ── 사무용 빌딩: 유리 커튼월(멀리언 1.5m·층 4m, 층마다 불투명 스팬드럴), 동·서 콘크리트 코어 벽 ──

/** 커튼월 한 칸(멀리언 간격 1.5m × 층 4m): 유리, 바닥 쪽 스팬드럴(짙은 유리), 멀리언·트랜섬 */
function curtainTile(scene: Scene, name: string) {
  const W = 128;
  const H = Math.round((W * 4) / 1.5);
  const t = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  const grd = g.createLinearGradient(0, 0, W, H);
  grd.addColorStop(0, "#7fa6bd");
  grd.addColorStop(0.5, "#4d7590");
  grd.addColorStop(1, "#6d95ad");
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // 스팬드럴(층 바닥 0~0.9m): 짙은 유리
  g.fillStyle = "#2b3d4a";
  g.fillRect(0, H - (0.9 / 4) * H, W, (0.9 / 4) * H);
  // 하늘 반사 줄
  g.fillStyle = "rgba(255,255,255,0.12)";
  g.fillRect(W * 0.1, H * 0.1, W * 0.25, H * 0.55);
  // 멀리언(세로)·트랜섬(가로): 은색 알루미늄
  g.fillStyle = "#c9cdd0";
  g.fillRect(0, 0, 5, H);
  g.fillRect(W - 5, 0, 5, H);
  g.fillRect(0, H - (0.9 / 4) * H - 3, W, 6);
  g.fillRect(0, 0, W, 4);
  t.update();
  // 한 칸 무늬를 벽 전체에 되풀이한다(DynamicTexture는 기본이 가장자리 고정)
  t.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  t.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  return t;
}

/** 콘크리트 코어 벽: 층 이음 줄과 세로 홈, 위쪽 회사 이름 */
function coreWall(scene: Scene, name: string, w: number, h: number, label: string) {
  const W = 512;
  const H = Math.round((W * h) / w);
  const t = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = "#cfcbc3";
  g.fillRect(0, 0, W, H);
  const px = W / w;
  g.strokeStyle = "rgba(140,136,128,0.45)";
  for (let m = 4; m < h; m += 4) {
    g.beginPath();
    g.moveTo(0, H - m * px);
    g.lineTo(W, H - m * px);
    g.stroke();
  }
  g.strokeStyle = "rgba(120,116,110,0.35)";
  for (let m = 3; m < w; m += 3) {
    g.beginPath();
    g.moveTo(m * px, 0);
    g.lineTo(m * px, H);
    g.stroke();
  }
  g.fillStyle = "#3d5a78";
  g.font = `bold ${Math.round(2.4 * px)}px sans-serif`;
  g.textAlign = "center";
  g.fillText(label, W / 2, 4 * px);
  t.update();
  return t;
}

export function buildOffice(
  scene: Scene,
  root: TransformNode,
  structures: Box[],
  parts: string[],
  shadows: ShadowGenerator | null,
) {
  const body = structures[parts.indexOf("office")] ?? structures[0];
  if (!body) return;
  const [x, y, w, d, z0, z1] = body;
  const roofZ = z1 - 1.2;
  const concrete = solid(scene, "ofConcrete", new Color3(0.8, 0.79, 0.76));
  const metal = solid(scene, "ofMetal", new Color3(0.72, 0.75, 0.78), 0.4);
  const glassDark = solid(scene, "ofLobby", new Color3(0.25, 0.33, 0.4), 0.6);
  const core = boxAt(scene, [x, y, w, d, z0, roofZ], "ofBody");
  addAll(root, shadows, [core], concrete);
  // 남·북 커튼월
  for (const face of ["s", "n"] as const) {
    const t = curtainTile(scene, `ofCurtain-${face}`);
    t.uScale = w / 1.5;
    t.vScale = roofZ / 4;
    skin(scene, root, body, roofZ, face, textured(scene, `ofCurtainMat-${face}`, t, 0.5));
  }
  // 동·서 코어 벽
  for (const face of ["e", "w"] as const) {
    const t = coreWall(scene, `ofCore-${face}`, d, roofZ, "DU 타워");
    skin(scene, root, body, roofZ, face, textured(scene, `ofCoreMat-${face}`, t));
  }
  // 옥상: 난간 벽, 탑옥(설비실), 꼭대기 테두리 장식(크라운) 틀
  const parts2: Mesh[] = [];
  for (const [cx, cy, cw, cd] of [
    [x, y - d / 2 + 0.15, w, 0.3],
    [x, y + d / 2 - 0.15, w, 0.3],
    [x - w / 2 + 0.15, y, 0.3, d],
    [x + w / 2 - 0.15, y, 0.3, d],
  ] as const)
    parts2.push(boxAt(scene, [cx, cy, cw, cd, roofZ, z1]));
  structures.forEach((b, i) => {
    if (parts[i] === "penthouse") parts2.push(boxAt(scene, [b[0], b[1], b[2], b[3], roofZ, b[5]]));
  });
  addAll(root, shadows, parts2, concrete);
  const crown: Mesh[] = [];
  for (let k = 0; k <= 12; k++) {
    const fx = x - w / 2 + (k * w) / 12;
    crown.push(boxAt(scene, [fx, y - d / 2 + 0.2, 0.15, 0.15, z1, z1 + 3]));
  }
  crown.push(boxAt(scene, [x, y - d / 2 + 0.2, w, 0.15, z1 + 2.9, z1 + 3.05]));
  addAll(root, shadows, crown, metal);
  // 1층 로비(북쪽 출입구): 높은 유리와 캐노피
  const lobby = CreatePlane("ofLobbyGlass", { width: 14, height: 5.5 }, scene);
  lobby.position = enu(x, y + d / 2 + 0.02, 2.75);
  lobby.lookAt(lobby.position.subtract(enu(0, 1, 0)));
  lobby.material = glassDark;
  lobby.parent = root;
  addAll(root, shadows, [boxAt(scene, [x, y + d / 2 + 2, 16, 4, 5.6, 5.9])], metal);
  // 앞 광장 바닥
  const plaza = CreateGround("ofPlaza", { width: w + 24, height: 18 }, scene);
  plaza.position = enu(x, y - d / 2 - 12, 0.015);
  plaza.material = solid(scene, "ofPlazaMat", new Color3(0.66, 0.64, 0.6));
  plaza.parent = root;
}

// ── 상가 건물: 1층 상점 유리·셔터, 층마다 가로 간판, 돌출 간판(세로), 옥상 광고판 ──

const SHOP_SIGNS = [
  ["편의점", "#1f8a4c"],
  ["약국", "#2a9d48"],
  ["카페", "#6b4226"],
  ["치킨", "#d24b1f"],
  ["영어학원", "#2253a3"],
  ["수학학원", "#7a2fa0"],
  ["치과", "#1b7fa8"],
  ["내과", "#b32424"],
  ["PC방", "#222"],
  ["노래방", "#c0257d"],
  ["부동산", "#a8761b"],
  ["미용실", "#c94c80"],
  ["태권도", "#204a8a"],
  ["독서실", "#3f6c3a"],
  ["한의원", "#7b4b23"],
] as const;

/** 상가 정면 전체(가로 w × 높이 h): 층 3.6m, 1층 상점 유리·셔터 상자, 2층부터 창과 층마다 가로 간판 */
function shopFacade(scene: Scene, w: number, h: number) {
  const W = 1024;
  const H = Math.round((W * h) / w);
  const t = new DynamicTexture("shopFacadeTex", { width: W, height: H }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  const px = W / w;
  const Y = (m: number) => H - m * px;
  // 외장 타일(베이지) 바탕
  g.fillStyle = "#d9cdb8";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "rgba(150,138,118,0.35)";
  for (let m = 0.3; m < h; m += 0.3) {
    g.beginPath();
    g.moveTo(0, Y(m));
    g.lineTo(W, Y(m));
    g.stroke();
  }
  // 1층: 상점 유리 칸(4m)과 위 셔터 상자
  const bay = 5;
  let k = 0;
  for (let x0 = 0.4; x0 + bay <= w; x0 += bay) {
    g.fillStyle = "#3c5566";
    g.fillRect(x0 * px, Y(2.9), (bay - 0.6) * px, 2.8 * px);
    g.fillStyle = "rgba(255,240,200,0.35)";
    g.fillRect(x0 * px + 4, Y(2.6), (bay - 0.6) * px * 0.4, 2.2 * px);
    g.fillStyle = "#8d9196";
    g.fillRect(x0 * px, Y(3.4), (bay - 0.6) * px, 0.45 * px);
    // 1층 간판(셔터 상자 위)
    const [name, col] = SHOP_SIGNS[k++ % SHOP_SIGNS.length];
    g.fillStyle = col;
    g.fillRect(x0 * px, Y(3.55), (bay - 0.6) * px, 0.15 * px);
    void name;
  }
  // 2~5층: 창(가로로 긴 창)과 층 위 가로 간판
  for (let f = 1; f < Math.floor(h / 3.6); f++) {
    const base = f * 3.6;
    for (let x0 = 0.6; x0 + 3 <= w; x0 += 3.4) {
      g.fillStyle = "#4a6272";
      g.fillRect(x0 * px, Y(base + 2.3), 2.8 * px, 1.4 * px);
      g.fillStyle = "#e9e4da";
      g.fillRect(x0 * px + 2.8 * px * 0.5 - 2, Y(base + 2.3), 4, 1.4 * px);
    }
    // 가로 간판(층 위 띠): 상호 2~3개
    let x0 = 0.5;
    while (x0 < w - 4) {
      const [name, col] = SHOP_SIGNS[k++ % SHOP_SIGNS.length];
      const len = 7 + (k % 3) * 2;
      const end = Math.min(w - 0.5, x0 + len);
      g.fillStyle = col;
      g.fillRect(x0 * px, Y(base + 3.45), (end - x0) * px, 0.9 * px);
      g.fillStyle = "#fff";
      g.font = `bold ${Math.round(0.62 * px)}px sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(name, ((x0 + end) / 2) * px, Y(base + 3.0));
      x0 = end + 0.8;
    }
  }
  t.update();
  return t;
}

/** 세로 간판 글자(돌출 간판 옆면) */
function verticalSign(scene: Scene, name: string, text: string, col: string) {
  const W = 128;
  const H = 768;
  const t = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const g = t.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = col;
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#fff";
  g.font = "bold 92px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  [...text].forEach((ch, i, a) => g.fillText(ch, W / 2, ((i + 0.5) * H) / a.length));
  t.update();
  return t;
}

export function buildShop(
  scene: Scene,
  root: TransformNode,
  structures: Box[],
  parts: string[],
  shadows: ShadowGenerator | null,
) {
  const body = structures[parts.indexOf("shop")] ?? structures[0];
  if (!body) return;
  const [x, y, w, d, z0, z1] = body;
  const roofZ = z1 - 1.2;
  const paint = solid(scene, "spWall", new Color3(0.86, 0.83, 0.77));
  const metal = solid(scene, "spMetal", new Color3(0.55, 0.57, 0.6), 0.3);
  addAll(root, shadows, [boxAt(scene, [x, y, w, d, z0, roofZ], "spBody")], paint);
  // 남쪽 정면: 상점·간판
  const facade = shopFacade(scene, w, roofZ);
  skin(scene, root, body, roofZ, "s", textured(scene, "spFacadeMat", facade));
  // 옥상 난간
  const rim: Mesh[] = [];
  for (const [cx, cy, cw, cd] of [
    [x, y - d / 2 + 0.15, w, 0.3],
    [x, y + d / 2 - 0.15, w, 0.3],
    [x - w / 2 + 0.15, y, 0.3, d],
    [x + w / 2 - 0.15, y, 0.3, d],
  ] as const)
    rim.push(boxAt(scene, [cx, cy, cw, cd, roofZ, z1]));
  addAll(root, shadows, rim, paint);
  // 돌출 간판(세로)·옥상 광고판: 지도 상자 그대로(부딪힘 판정과 같은 자리)
  let si = 0;
  structures.forEach((b, i) => {
    const role = parts[i];
    if (role === "sign_v") {
      const [text, col] = [
        ["약국병원", "#2a9d48"],
        ["노래연습장", "#c0257d"],
      ][si++ % 2];
      const sign = boxAt(scene, b, "spSign");
      const tex = verticalSign(scene, `spSignTex${i}`, text, col);
      const m = textured(scene, `spSignMat${i}`, tex, 0.2);
      m.emissiveColor = new Color3(0.25, 0.25, 0.25);
      sign.material = m;
      sign.parent = root;
      shadows?.addShadowCaster(sign);
      // 벽에 붙이는 팔
      addAll(root, shadows, [boxAt(scene, [b[0], b[1] + b[3] / 2, 0.1, 0.3, b[4] + 0.5, b[4] + 0.6])], metal);
    } else if (role === "billboard") {
      const [bx, by, bw, bd, bz0, bz1] = b;
      const panel = CreatePlane("spBillboard", { width: bw, height: bz1 - bz0 - 1 }, scene);
      panel.position = enu(bx, by - bd / 2 - 0.02, (bz0 + 1 + bz1) / 2);
      panel.lookAt(panel.position.subtract(enu(0, -1, 0)));
      const tex = new DynamicTexture("spBillboardTex", { width: 512, height: 128 }, scene, true);
      const g = tex.getContext() as unknown as CanvasRenderingContext2D;
      g.fillStyle = "#123a6b";
      g.fillRect(0, 0, 512, 128);
      g.fillStyle = "#ffd400";
      g.font = "bold 64px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("상가 분양 문의", 256, 66);
      tex.update();
      panel.material = textured(scene, "spBillboardMat", tex);
      panel.parent = root;
      const legs: Mesh[] = [];
      for (const lx of [bx - bw / 2 + 1, bx, bx + bw / 2 - 1])
        legs.push(boxAt(scene, [lx, by, 0.2, 0.2, bz0, bz0 + 1]));
      legs.push(boxAt(scene, [bx, by + 0.05, bw, 0.2, bz0 + 1, bz1]));
      addAll(root, shadows, legs, metal);
    }
  });
  // 옥상 물탱크·실외기
  const tank = CreateCylinder("spTank", { diameter: 2.2, height: 2, tessellation: 16 }, scene);
  tank.position = enu(x + w / 2 - 4, y + 2, roofZ + 1);
  addAll(root, shadows, [tank], metal);
  // 앞 보도
  const walk = CreateGround("spWalk", { width: w + 12, height: 6 }, scene);
  walk.position = enu(x, y - d / 2 - 3, 0.015);
  walk.material = solid(scene, "spWalkMat", new Color3(0.62, 0.6, 0.58));
  walk.parent = root;
}
