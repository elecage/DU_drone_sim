// 고층건물(판상형 20층 아파트) 화면 모델: 지도 structures 상자(본체·옥탑)를 아파트 외벽으로 그린다.
// - 남·북 외벽: 층마다 콘크리트 띠(층 바닥에서 0.9m)·창(창틀 나눔)·실외기실 루버·세대 사이 벽
// - 동·서 측벽: 민 콘크리트 도장, 위쪽에 동 번호와 색 띠
// - 옥상: 난간 갓돌, 옥탑(승강기 기계실)·물탱크, 1층 출입구 캐노피, 마당(주차선·화단)
// 외벽 무늬는 상자 겉면에서 5mm 띄운 얇은 판에 그린다(결함 자국은 15mm라 그 위에 보인다).
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";

type Box = [number, number, number, number, number, number];

const FLOOR_H = 3;
/** 층 띠(콘크리트) 높이: 층 바닥에서 */
const BAND_H = 0.9;
/** 세대 폭(m): 외벽 무늬 한 칸 */
const UNIT_W = 7.5;

/** 외벽 한 칸(세대 폭 × 한 층): 아래 콘크리트 띠, 위 창(창틀), 오른쪽 실외기실 루버, 양옆 세대 벽 */
function facadeTile(scene: Scene, name: string, opts: { balconyRail: boolean; tint: string }) {
  const W = 512;
  const H = Math.round((W * FLOOR_H) / UNIT_W);
  const tex = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  const px = W / UNIT_W; // 1m
  const y = (m: number) => H - m * px; // 위로 m(바닥 = 아래)
  // 바탕: 외벽 도장
  g.fillStyle = opts.tint;
  g.fillRect(0, 0, W, H);
  // 창(띠 위 ~ 2.7m): 짙은 유리 + 하늘 반사 + 창틀
  const wx0 = 0.35 * px;
  const wx1 = W - 1.75 * px;
  const grd = g.createLinearGradient(0, y(2.7), 0, y(BAND_H));
  grd.addColorStop(0, "#7d98ad");
  grd.addColorStop(0.55, "#3d5568");
  grd.addColorStop(1, "#2c3e4d");
  g.fillStyle = grd;
  g.fillRect(wx0, y(2.7), wx1 - wx0, (2.7 - BAND_H) * px);
  g.fillStyle = "#e9e9e6";
  const panes = 4;
  for (let k = 0; k <= panes; k++) g.fillRect(wx0 + ((wx1 - wx0) * k) / panes - 2, y(2.7), 4, (2.7 - BAND_H) * px);
  g.fillRect(wx0, y(2.7), wx1 - wx0, 4);
  g.fillRect(wx0, y(BAND_H) - 4, wx1 - wx0, 4);
  // 실외기실 루버(오른쪽)
  const lx0 = W - 1.5 * px;
  const lx1 = W - 0.3 * px;
  g.fillStyle = "#c9c6bf";
  g.fillRect(lx0, y(2.7), lx1 - lx0, (2.7 - BAND_H) * px);
  g.fillStyle = "rgba(80,80,78,0.55)";
  for (let m = BAND_H + 0.1; m < 2.65; m += 0.12) g.fillRect(lx0 + 3, y(m), lx1 - lx0 - 6, 3);
  // 콘크리트 띠(0 ~ 0.9m)와 위 인방(2.7 ~ 3m)
  g.fillStyle = "#d9d5cc";
  g.fillRect(0, y(BAND_H), W, BAND_H * px);
  g.fillRect(0, 0, W, 0.3 * px);
  // 난간(발코니형 창 앞 유리 난간 윗대)
  if (opts.balconyRail) {
    g.fillStyle = "rgba(60,64,66,0.9)";
    g.fillRect(wx0, y(BAND_H + 0.25), wx1 - wx0, 3);
  }
  // 세대 사이 벽(칸 양끝)
  g.fillStyle = "#cbc7be";
  g.fillRect(0, 0, 0.3 * px, H);
  g.fillRect(W - 0.3 * px, 0, 0.3 * px, H);
  // 얼룩
  let s = name.length * 131 + 7;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let k = 0; k < 400; k++) {
    g.fillStyle = `rgba(90,90,85,${0.04 + rnd() * 0.06})`;
    g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  tex.update();
  tex.wrapU = DynamicTexture.WRAP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.WRAP_ADDRESSMODE;
  return tex;
}

/** 측벽(폭 w × 높이 h): 민 도장, 아래 짙은 띠, 위쪽 동 번호와 색 띠 */
function sideWall(scene: Scene, name: string, w: number, h: number, label: string) {
  const W = 512;
  const H = Math.round((W * h) / w);
  const tex = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  const px = W / w;
  g.fillStyle = "#e4e0d6";
  g.fillRect(0, 0, W, H);
  // 1~2층 석재 마감
  g.fillStyle = "#a59c8c";
  g.fillRect(0, H - 6 * px, W, 6 * px);
  g.strokeStyle = "rgba(70,64,56,0.5)";
  for (let m = 0; m < 6; m += 1.2) {
    g.beginPath();
    g.moveTo(0, H - m * px);
    g.lineTo(W, H - m * px);
    g.stroke();
  }
  // 세로 색 띠(단지 상징색)
  g.fillStyle = "#5f8fb3";
  g.fillRect(W * 0.78, 0, W * 0.06, H - 6 * px);
  g.fillStyle = "#9cc3df";
  g.fillRect(W * 0.86, 0, W * 0.03, H - 6 * px);
  // 층 이음 줄
  g.strokeStyle = "rgba(150,146,138,0.35)";
  for (let m = 6; m < h; m += FLOOR_H) {
    g.beginPath();
    g.moveTo(0, H - m * px);
    g.lineTo(W, H - m * px);
    g.stroke();
  }
  // 동 번호(맨 위 층들)
  g.fillStyle = "#3a5f7d";
  g.font = `bold ${Math.round(3.2 * px)}px sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, W * 0.38, 2.6 * px);
  tex.update();
  return tex;
}

function mat(scene: Scene, name: string, color: Color3, spec = 0.05) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = color;
  m.specularColor = new Color3(spec, spec, spec);
  return m;
}

/** 상자 한 면 위 무늬 판(면 바깥 5mm) */
function skin(
  scene: Scene,
  root: TransformNode,
  [x, y, w, d, z0, z1]: Box,
  face: "s" | "n" | "e" | "w",
  m: StandardMaterial,
  topZ = z1,
) {
  const along = face === "s" || face === "n" ? w : d;
  const h = topZ - z0;
  const p = CreatePlane(`towerSkin-${face}`, { width: along, height: h }, scene);
  const off = 0.005;
  const c = enu(
    face === "e" ? x + w / 2 + off : face === "w" ? x - w / 2 - off : x,
    face === "s" ? y - d / 2 - off : face === "n" ? y + d / 2 + off : y,
    z0 + h / 2,
  );
  p.position = c;
  // 평면의 앞(-Z)이 바깥을 보게: 바깥 쪽을 바라보는 방향의 반대를 본다
  const n = face === "s" ? enu(0, -1, 0) : face === "n" ? enu(0, 1, 0) : face === "e" ? enu(1, 0, 0) : enu(-1, 0, 0);
  p.lookAt(c.subtract(n));
  p.material = m;
  p.parent = root;
  p.receiveShadows = true;
  return p;
}

export function buildTower(
  scene: Scene,
  root: TransformNode,
  structures: Box[],
  parts: string[],
  shadows: ShadowGenerator | null,
  label = "101",
) {
  const concrete = mat(scene, "twConcrete", new Color3(0.84, 0.82, 0.78));
  const roofMat = mat(scene, "twRoof", new Color3(0.45, 0.55, 0.5));
  const steel = mat(scene, "twSteel", new Color3(0.6, 0.63, 0.66), 0.3);
  const tankMat = mat(scene, "twTank", new Color3(0.78, 0.8, 0.82), 0.2);
  const lawn = mat(scene, "twLawn", new Color3(0.36, 0.5, 0.28));
  const glassMat = mat(scene, "twGlass", new Color3(0.32, 0.42, 0.5), 0.6);

  const merge: Mesh[] = [];
  structures.forEach((b, i) => {
    const role = parts[i] ?? "tower";
    const [x, y, w, d, z0, z1] = b;
    if (role === "tower") {
      // 본체: 옥상 바닥은 난간 높이(1.2m) 아래
      const roofZ = z1 - 1.2;
      // 본체는 옥상 바닥까지(그 위 1.2m는 난간 벽만: 판정 상자는 난간 높이까지 한 덩어리)
      const body = CreateBox("towerBody", { width: w, depth: d, height: roofZ - z0 }, scene);
      body.position = enu(x, y, (z0 + roofZ) / 2);
      body.material = concrete;
      body.parent = root;
      body.receiveShadows = true;
      shadows?.addShadowCaster(body);
      // 남(앞)·북(뒤) 외벽 무늬: 세대 칸 × 층
      for (const face of ["s", "n"] as const) {
        const t = facadeTile(scene, `towerFacade-${face}`, {
          balconyRail: face === "s",
          tint: face === "s" ? "#ece8df" : "#e2ded4",
        });
        t.uScale = w / UNIT_W;
        t.vScale = roofZ / FLOOR_H;
        const m = new StandardMaterial(`towerFacadeMat-${face}`, scene);
        m.diffuseTexture = t;
        m.specularColor = new Color3(0.08, 0.08, 0.08);
        skin(scene, root, [x, y, w, d, z0, z1], face, m, roofZ);
      }
      // 동·서 측벽: 동 번호
      for (const face of ["e", "w"] as const) {
        const m = new StandardMaterial(`towerSideMat-${face}`, scene);
        m.diffuseTexture = sideWall(scene, `towerSide-${face}`, d, roofZ, `${label}동`);
        m.specularColor = new Color3(0.05, 0.05, 0.05);
        skin(scene, root, [x, y, w, d, z0, z1], face, m, roofZ);
      }
      // 옥상 바닥(방수 도장)과 난간 갓돌
      const roof = CreateGround("towerRoof", { width: w - 0.4, height: d - 0.4 }, scene);
      roof.position = enu(x, y, roofZ + 0.01);
      roof.material = roofMat;
      roof.parent = root;
      for (const [cx, cy, cw, cd] of [
        [x, y - d / 2 + 0.15, w, 0.3],
        [x, y + d / 2 - 0.15, w, 0.3],
        [x - w / 2 + 0.15, y, 0.3, d],
        [x + w / 2 - 0.15, y, 0.3, d],
      ]) {
        const wall = CreateBox("towerParapet", { width: cw, depth: cd, height: z1 - roofZ }, scene);
        wall.position = enu(cx, cy, (roofZ + z1) / 2);
        merge.push(wall);
        const c = CreateBox("towerCoping", { width: cw + 0.1, depth: cd + 0.1, height: 0.12 }, scene);
        c.position = enu(cx, cy, z1 + 0.06);
        merge.push(c);
      }
      // 옥상 물탱크(옥탑 사이)
      const tank = CreateCylinder("towerTank", { diameter: 3, height: 2.6, tessellation: 20 }, scene);
      tank.position = enu(x, y + d / 2 - 4, roofZ + 1.3);
      tank.material = tankMat;
      tank.parent = root;
      shadows?.addShadowCaster(tank);
      // 1층 출입구 캐노피(북쪽 = 단지 안 길 쪽)와 유리문
      const can = CreateBox("towerCanopy", { width: 6, depth: 2.4, height: 0.25 }, scene);
      can.position = enu(x, y + d / 2 + 1.2, 3.1);
      merge.push(can);
      const door = CreatePlane("towerDoor", { width: 4, height: 2.6 }, scene);
      door.position = enu(x, y + d / 2 + 0.02, 1.3);
      door.lookAt(door.position.subtract(enu(0, 1, 0)));
      door.material = glassMat;
      door.parent = root;
      // 피뢰침
      const rod = CreateCylinder("towerRod", { diameter: 0.06, height: 3, tessellation: 6 }, scene);
      rod.position = enu(x + w / 2 - 1, y - d / 2 + 1, z1 + 1.5);
      rod.material = steel;
      rod.parent = root;
    } else if (role === "penthouse") {
      const roofZ = structures[0][5] - 1.2;
      const ph = CreateBox("towerPenthouse", { width: w, depth: d, height: z1 - roofZ }, scene);
      ph.position = enu(x, y, (roofZ + z1) / 2);
      merge.push(ph);
      // 기계실 환기 루버·문
      const lv = CreatePlane("towerLouver", { width: 2.4, height: 1.2 }, scene);
      lv.position = enu(x, y - d / 2 - 0.01, z1 - 1.2);
      lv.lookAt(lv.position.subtract(enu(0, -1, 0)));
      lv.material = steel;
      lv.parent = root;
    }
  });
  if (merge.length) {
    const m = Mesh.MergeMeshes(merge, true, true, undefined, false, false);
    if (m) {
      m.material = concrete;
      m.parent = root;
      m.receiveShadows = true;
      shadows?.addShadowCaster(m);
    }
  }

  // 마당: 남쪽 주차장(주차선)과 건물 둘레 화단
  const tower = structures[parts.indexOf("tower")] ?? structures[0];
  if (tower) {
    const [x, y, w] = tower;
    const lot = CreateGround("towerLot", { width: w + 20, height: 14 }, scene);
    lot.position = enu(x, y - 26, 0.015);
    const lt = new DynamicTexture("towerLotTex", { width: 512, height: 256 }, scene, true);
    const g = lt.getContext() as unknown as CanvasRenderingContext2D;
    g.fillStyle = "#5c5e62";
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = "#e8e8e2";
    g.lineWidth = 3;
    const slots = Math.floor((w + 20) / 2.5);
    for (let k = 0; k <= slots; k++) {
      const px = (k / slots) * 512;
      g.beginPath();
      g.moveTo(px, 0);
      g.lineTo(px, 100);
      g.moveTo(px, 156);
      g.lineTo(px, 256);
      g.stroke();
    }
    lt.update();
    const lm = new StandardMaterial("towerLotMat", scene);
    lm.diffuseTexture = lt;
    lm.specularColor = new Color3(0.05, 0.05, 0.05);
    lot.material = lm;
    lot.parent = root;
    const bed = CreateGround("towerLawn", { width: w + 8, height: 3 }, scene);
    bed.position = enu(x, y - 13.5 + 0.0, 0.012);
    bed.material = lawn;
    bed.parent = root;
  }
}
