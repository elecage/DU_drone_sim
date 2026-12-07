// 방제 연습장 장면: 논(벼)·논둑·농로·이착륙장·시설하우스, 살포량 지도(히트맵), 분무 모양.
// 지도 데이터는 maps/*.json(SprayMap). 좌표는 ENU(m)이고 enu()로 Babylon 좌표로 바꾼다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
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
import { enu } from "./course";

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
  private heatVisible = true;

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

    // 논: 작물(벼) 높이만큼 올라온 상자, 윗면은 포기 줄무늬
    const rice = this.riceMaterial();
    const levee = mat("levee", new Color3(0.42, 0.5, 0.28));
    for (const f of map.fields) {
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

    // 이착륙장(H) 2m, 조종자 자리 표시
    const pad = CreateGround("sprayPad", { width: 2, height: 2 }, scene);
    pad.position = enu(map.pad[0], map.pad[1], 0.03);
    pad.material = this.padMaterial();
    pad.receiveShadows = true;
    pad.parent = this.root;
    const pm = CreateGround("sprayPilot", { width: 1, height: 1 }, scene);
    pm.position = enu(map.pilot[0], map.pilot[1], 0.03);
    pm.material = mat("sprayPilotMat", new Color3(0.2, 0.4, 0.85));
    pm.parent = this.root;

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

  private padMaterial() {
    const tex = new DynamicTexture("sprayPadTex", { width: 128, height: 128 }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "#ededed";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#333";
    ctx.font = "bold 90px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("H", 64, 70);
    tex.update();
    const m = new StandardMaterial("sprayPadMat", this.scene);
    m.diffuseTexture = tex;
    m.specularColor = Color3.Black();
    return m;
  }

  /** 분무 모양: pos = 기체 위치(ENU, 스키드 바닥 고도), 살포폭(m), 그 자리 작물 높이 */
  updateMist(x: number, y: number, skidAlt: number, flowing: boolean, swath: number, cropH: number) {
    const h = skidAlt - cropH + 0.3;
    const on = flowing && h > 0.2;
    this.mist.setEnabled(on);
    if (!on) return;
    this.mist.scaling.set(swath, h, swath);
    this.mist.position = enu(x, y, cropH + h / 2);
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
      const mesh = CreateGround(
        "sprayHeatMesh",
        { width: info.nx * info.cell, height: info.ny * info.cell },
        this.scene,
      );
      mesh.position = enu(info.x0 + (info.nx * info.cell) / 2, info.y0 + (info.ny * info.cell) / 2, cropTop + 0.04);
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

  dispose() {
    this.root.dispose(false, true);
    this.heat = null;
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
