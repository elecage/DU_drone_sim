// 실기시험장: 잔디·경로 표시·이착륙장, 지점 표지 콘(주황+흰 반사띠)과 꼭대기의 술(바람 표시), 풍향계.
import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import rules from "../../../rules/ts-1jong.json";

type CoursePoints = Record<string, { xy: [number, number]; label: string }>;
const points = rules.course.points as unknown as CoursePoints;

export function coursePoint(name: string): [number, number] {
  return points[name].xy;
}

/** ENU(x 오른쪽, y 전방, z 위) → Babylon(x, y 위, z 전방) */
export const enu = (x: number, y: number, z = 0) => new Vector3(x, z, y);

/** 바닥 엠블럼 페인트 진하기(1 = 불투명). 흰 경로선·표지보다 눈에 덜 띄게 */
const EMBLEM_PAINT = 0.6;

/** 교통 콘 치수(국내에서 흔한 70cm급 고무 콘) */
const CONE_H = 0.7;
const CONE_BASE = 0.38;
/** 술: 가닥 수, 마디 수, 마디 길이(m). 조종자 위치(15~60m)에서 날리는 모습이 보이도록 길고 넓은 형광 띠 */
const TASSEL_STRANDS = 4;
const TASSEL_NODES = 11;
const TASSEL_SEG = 0.075;
/** 띠 반폭(m) */
const TASSEL_HALF_WIDTH = 0.05;
/** 술을 매다는 막대: 콘 꼭대기 위로 이만큼(하늘·잔디를 배경으로 보이게) */
const TASSEL_POLE = 0.45;

interface Strand {
  mesh: Mesh;
  top: Vector3;
  phase: number;
  /** 가닥마다 바람 받는 정도가 조금씩 다르다 */
  gain: number;
  path: [Vector3[], Vector3[]];
}

interface Sock {
  pivot: TransformNode;
  segments: TransformNode[];
}

export class Course {
  private strands: Strand[] = [];
  private sock: Sock;
  private time = 0;
  /** 시험장 물체(방제 교육에서는 숨김). 바깥 땅(around)·풍향계는 빼고 */
  private examMeshes: AbstractMesh[] = [];
  /** 풍향계 중 피벗에 달리지 않은 것(기둥·글자): 옮길 때 같이 옮긴다 */
  private sockLoose: AbstractMesh[] = [];
  private sockAt: [number, number] = [6, 18];
  private sockZ = 0;

  constructor(private scene: Scene) {
    const before = new Set(scene.meshes);
    this.buildField();
    for (const name of ["A", "B", "C", "D", "E"]) {
      const [x, y] = coursePoint(name);
      this.cone(name, x, y);
    }
    // 풍향계: 코스 앞쪽 오른편(조종자 시선에서 약 8°). 조종자 시점이 기체를 따라 B·D·비상착륙장 쪽으로 돌아도
    // 화면에 남고, 직진 경로(x=0)·원주·삼각 경로에서는 충분히 떨어져 있다
    const beforeSock = new Set(scene.meshes);
    this.sock = this.windsock(...this.sockAt);
    const sockMeshes = scene.meshes.filter((m) => !beforeSock.has(m));
    this.sockLoose = sockMeshes.filter((m) => !m.parent);
    this.examMeshes = scene.meshes.filter((m) => !before.has(m) && m.name !== "around" && !sockMeshes.includes(m));
  }

  /** 시험장(콘·이착륙장·경로선·엠블럼…)을 보이거나 숨긴다 */
  setExamVisible(on: boolean) {
    for (const m of this.examMeshes) m.setEnabled(on);
  }

  /** 평평한 바닥(시험장·주변 풀밭): 지형이 있는 연습장에서는 숨긴다 */
  private baseGround: import("@babylonjs/core/Meshes/mesh").Mesh[] = [];
  setBaseGroundVisible(on: boolean) {
    for (const m of this.baseGround) m.setEnabled(on);
  }

  /** 풍향계를 (x, y)로 옮긴다(방제 연습장 등) */
  /** 풍향등을 (x, y)로 옮긴다. z: 세울 바닥 높이(옥상이면 옥상) */
  placeWindsock(x: number, y: number, z = 0) {
    const [ox, oy] = this.sockAt;
    const d = enu(x - ox, y - oy, z - this.sockZ);
    for (const m of this.sockLoose) m.position.addInPlace(d);
    this.sock.pivot.position.addInPlace(d);
    this.sockAt = [x, y];
    this.sockZ = z;
  }

  /**
   * 공기 흐름에 맞춰 술과 풍향계를 움직인다.
   * `airAt(x, y, z)`: ENU 위치의 공기 속도(바람 + 로터 하강풍, m/s, ENU)
   */
  update(
    airAt: (x: number, y: number, z: number) => [number, number, number],
    dt: number,
    /** 지금 보는 눈의 위치(Babylon 좌표). 띠의 넓은 면이 이쪽을 향해 옆에서 봐도 얇아지지 않는다 */
    viewer?: Vector3,
  ) {
    this.time += dt;
    const width = TASSEL_HALF_WIDTH;
    for (const s of this.strands) {
      // 술 위치의 공기 속도(Babylon 좌표로 바꿈: x, 위, 전방)
      const [ax, ay, az] = airAt(s.top.x, s.top.z, s.top.y - 0.2);
      const air = new Vector3(ax, az, ay);
      const hSpeed = Math.hypot(ax, ay);
      const speed = air.length();
      const dir = hSpeed > 1e-3 ? new Vector3(ax / hSpeed, 0, ay / hSpeed) : new Vector3(1, 0, 0);
      const side = new Vector3(dir.z, 0, -dir.x);
      // 난류 세기: 바람이 셀수록, 하강풍(위아래 흐름)이 섞일수록 크게 펄럭인다
      const turb = Math.min(1.6, speed / 2) * (1 + 1.5 * Math.min(1, Math.abs(az) / 3));
      const flutterF = 2 + 2.2 * speed;
      let p = s.top.clone();
      const [left, right] = s.path;
      const pts: Vector3[] = new Array(TASSEL_NODES);
      for (let k = 0; k < TASSEL_NODES; k++) {
        if (k > 0) {
          const u = k / (TASSEL_NODES - 1);
          const flutter = turb * (0.25 + 0.9 * u);
          const ph = s.phase + u * 4.5;
          const wob = Math.sin(this.time * flutterF + ph) * flutter;
          const wob2 = Math.sin(this.time * flutterF * 1.7 + ph * 1.3) * flutter * 0.6;
          const lift = Math.cos(this.time * flutterF * 0.8 + s.phase * 1.7 + u * 3) * flutter * 0.4;
          // 마디 방향 = 중력 + 공기 흐름(속도²에 비례하는 항력) + 펄럭임
          const d = new Vector3(0, -1 + lift, 0)
            .addInPlace(air.scale(0.07 * speed * s.gain))
            .addInPlace(side.scale(wob * (0.25 + 0.1 * speed)))
            .addInPlace(dir.scale(wob2 * 0.2));
          d.normalize();
          p = p.add(d.scale(TASSEL_SEG));
        }
        pts[k] = p;
      }
      // 띠의 폭 방향: 띠 방향과 시선에 모두 수직(넓은 면이 보는 사람을 향함). 시선이 없으면 흐름에 수직인 수평 방향
      for (let k = 0; k < TASSEL_NODES; k++) {
        let w = side;
        if (viewer) {
          const t = pts[Math.min(k + 1, TASSEL_NODES - 1)].subtract(pts[Math.max(k - 1, 0)]);
          const c = Vector3.Cross(viewer.subtract(pts[k]), t);
          if (c.lengthSquared() > 1e-8) w = c.normalize();
        }
        left[k].copyFrom(pts[k].add(w.scale(width)));
        right[k].copyFrom(pts[k].subtract(w.scale(width)));
      }
      CreateRibbon("tassel", { pathArray: s.path, instance: s.mesh });
    }

    // 풍향계: 바람 부는 쪽으로 돌고, 약하면 아래로 처진다(약 7m/s 이상에서 수평)
    const sp = this.sock.pivot.position;
    const [wx, wy] = airAt(sp.x, sp.z, sp.y);
    const speed = Math.hypot(wx, wy);
    if (speed > 0.05) this.sock.pivot.rotation.y = Math.atan2(wx, wy);
    const droop = (1 - Math.min(1, speed / 7)) * 1.25;
    this.sock.segments.forEach((seg, i) => {
      const flap = Math.sin(this.time * (3 + speed) + i) * 0.04 * Math.min(1, speed / 3);
      seg.rotation.x = droop / this.sock.segments.length + flap;
    });
  }

  private mat(name: string, color: Color3, emissive = 0) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = color;
    m.specularColor = Color3.Black();
    if (emissive > 0) m.emissiveColor = color.scale(emissive);
    return m;
  }

  private buildField() {
    const scene = this.scene;
    const [w, l] = rules.course.field_m;
    // 실기시험장 35m × 80m. 조종자(P) 뒤 7.5m부터 시작한다고 가정(도면 판독, 검수 필요)
    const [, py] = coursePoint("P");
    const fieldStartY = py - 7.5;
    const field = CreateGround("field", { width: w, height: l }, scene);
    field.position = enu(0, fieldStartY + l / 2, 0);
    field.material = this.grassMaterial();
    field.receiveShadows = true;

    const around = CreateGround("around", { width: 400, height: 400 }, scene);
    around.position = enu(0, 10, -0.02);
    this.baseGround = [field, around];
    around.material = this.mat("ground", new Color3(0.47, 0.5, 0.36));
    around.receiveShadows = true;

    const line = this.mat("line", new Color3(0.95, 0.95, 0.95), 0.3);
    // A–E 직선 경로
    const [ax, ay] = coursePoint("A");
    const [, ey] = coursePoint("E");
    const path = CreateGround("pathAE", { width: 0.1, height: ey - ay }, scene);
    path.position = enu(ax, (ay + ey) / 2, 0.01);
    path.material = line;
    // 원주비행 반경 7.5m
    const r = rules.tolerances.circle_radius_m;
    const ring = CreateTorus("ring", { diameter: 2 * r, thickness: 0.08, tessellation: 96 }, scene);
    ring.position = enu(ax, ay, 0.01);
    ring.scaling.y = 0.05;
    ring.material = line;

    // 이착륙장(H)·비상착륙장(F): 2m × 2m
    const pad = rules.course.landing_pad_m;
    for (const [name, color, text] of [
      ["H", new Color3(0.92, 0.92, 0.92), "H"],
      ["F_right", new Color3(0.95, 0.75, 0.2), "F"],
      ["F_left", new Color3(0.95, 0.75, 0.2), "F"],
    ] as const) {
      const [x, y] = coursePoint(name);
      const p = CreateGround(`pad-${name}`, { width: pad, height: pad }, scene);
      p.position = enu(x, y, 0.02);
      p.material = this.padMaterial(name, color, text);
      p.receiveShadows = true;
    }

    this.emblem(w);

    // 조종자 위치(P): 사람이 서는 자리라 표지 대신 바닥 표시만 둔다
    const [ppx, ppy] = coursePoint("P");
    const pMark = CreateGround("pad-P", { width: 1, height: 1 }, scene);
    pMark.position = enu(ppx, ppy, 0.02);
    pMark.material = this.mat("pad-P", new Color3(0.2, 0.4, 0.85));
  }

  /**
   * 바닥 엠블럼: 시험장 가운데(원주비행 원과 E지점 사이 빈 잔디)에 흰 페인트로 칠한다.
   * 그림의 색칠된(녹색·청록) 부분만 흰색으로, 흰 부분은 잔디가 보이게 한다. 시험에 방해되지 않도록
   * 반투명하게 칠하고, A–E 경로선은 그 위에 그대로 보이게 한다.
   */
  private emblem(fieldWidth: number) {
    const [, cy] = coursePoint("C");
    const [, ey] = coursePoint("E");
    const size = Math.min(10, fieldWidth * 0.28);
    const res = 1024;
    const tex = new DynamicTexture("emblemTex", { width: res, height: res }, this.scene, true);
    tex.hasAlpha = true;
    const mesh = CreateGround("emblem", { width: size, height: size }, this.scene);
    mesh.position = enu(0, (cy + ey) / 2, 0.006);
    const m = new StandardMaterial("emblemMat", this.scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(0.15, 0.15, 0.15);
    mesh.material = m;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.setEnabled(false);

    const img = new Image();
    img.onload = () => {
      // 그림이 오기 전에 장면을 닫았으면(화면 전환, 개발 모드의 두 번 마운트) 텍스처가 이미 버려졌다
      if (mesh.isDisposed() || this.scene.isDisposed) return;
      const ctx = tex.getContext() as unknown as CanvasRenderingContext2D | null;
      if (!ctx) return;
      ctx.clearRect(0, 0, res, res);
      ctx.drawImage(img, 0, 0, res, res);
      const data = ctx.getImageData(0, 0, res, res);
      const px = data.data;
      // 색칠된 정도 = 흰색에서 먼 정도(255 - 가장 어두운 채널). 로고의 청록(녹색) 부분이 1, 흰 바탕이 0.
      // 가장 진한 색을 1로 맞춰 경계의 부드러운 화소는 반쯤 칠한다
      let top = 1;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] > 0) top = Math.max(top, 255 - Math.min(px[i], px[i + 1], px[i + 2]));
      }
      for (let i = 0; i < px.length; i += 4) {
        const ink = (255 - Math.min(px[i], px[i + 1], px[i + 2])) / top;
        const a = px[i + 3] / 255;
        px[i] = px[i + 1] = px[i + 2] = 255;
        px[i + 3] = Math.round(255 * EMBLEM_PAINT * Math.min(1, ink) * a);
      }
      ctx.putImageData(data, 0, 0);
      tex.update();
      mesh.setEnabled(true);
    };
    img.src = `${import.meta.env.BASE_URL}emblem.svg`;
  }

  /** 교통 콘: 검은 사각 받침 + 주황 몸체 + 흰 반사띠 2줄, 꼭대기에 술 */
  private cone(name: string, x: number, y: number) {
    const scene = this.scene;
    const root = new TransformNode(`cone-${name}`, scene);
    root.position = enu(x, y, 0);
    const orange = this.mat("coneOrange", new Color3(1, 0.36, 0.05), 0.15);
    const white = this.mat("coneWhite", new Color3(0.97, 0.97, 0.97), 0.25);
    const black = this.mat("coneBase", new Color3(0.1, 0.1, 0.1));

    const base = CreateBox(`coneBase-${name}`, { width: CONE_BASE, height: 0.03, depth: CONE_BASE }, scene);
    base.position.y = 0.015;
    base.parent = root;
    base.material = black;

    // 몸체를 높이 구간으로 나눠 색을 바꾼다: 주황 / 흰 / 주황 / 흰 / 주황
    const bands: [number, number, StandardMaterial][] = [
      [0.03, 0.3, orange],
      [0.3, 0.4, white],
      [0.4, 0.48, orange],
      [0.48, 0.56, white],
      [0.56, CONE_H, orange],
    ];
    const rAt = (h: number) => 0.15 - (0.15 - 0.025) * ((h - 0.03) / (CONE_H - 0.03));
    for (const [h0, h1, m] of bands) {
      const seg = CreateCylinder(
        `cone-${name}-${h0}`,
        { diameterBottom: 2 * rAt(h0), diameterTop: 2 * rAt(h1), height: h1 - h0, tessellation: 28 },
        scene,
      );
      seg.position.y = (h0 + h1) / 2;
      seg.parent = root;
      seg.material = m;
    }

    // 술: 콘 꼭대기에 꽂은 막대 끝에 매단 형광 분홍·노랑 띠(잔디·하늘 어느 쪽을 배경으로도 잘 보이는 색)
    const stickTop = CONE_H + TASSEL_POLE;
    const stick = CreateCylinder(`tasselStick-${name}`, { diameter: 0.02, height: TASSEL_POLE + 0.05 }, scene);
    stick.position.y = CONE_H + TASSEL_POLE / 2 - 0.02;
    stick.parent = root;
    stick.material = black;
    const colors = [new Color3(1, 0.08, 0.55), new Color3(1, 0.92, 0.05)];
    for (let k = 0; k < TASSEL_STRANDS; k++) {
      const a = (k / TASSEL_STRANDS) * Math.PI * 2;
      const top = enu(x + Math.cos(a) * 0.01, y + Math.sin(a) * 0.01, stickTop);
      const left = Array.from({ length: TASSEL_NODES }, (_, i) => top.add(new Vector3(0.01, -i * TASSEL_SEG, 0)));
      const right = Array.from({ length: TASSEL_NODES }, (_, i) => top.add(new Vector3(-0.01, -i * TASSEL_SEG, 0)));
      const path: [Vector3[], Vector3[]] = [left, right];
      const mesh = CreateRibbon(
        `tassel-${name}-${k}`,
        { pathArray: path, updatable: true, sideOrientation: Mesh.DOUBLESIDE },
        scene,
      );
      const m = this.mat(`tasselMat-${name}-${k}`, colors[k % 2], 0.7);
      m.backFaceCulling = false;
      mesh.material = m;
      this.strands.push({
        mesh,
        top,
        phase: k * 1.3 + x * 0.7 + y * 0.3,
        gain: 0.85 + (0.3 * ((k * 37) % 7)) / 7,
        path,
      });
    }

    this.label(name, enu(x, y, stickTop + 0.45));
  }

  /** 공항식 풍향계: 기둥 + 주황·흰 줄무늬 자루 */
  private windsock(x: number, y: number): Sock {
    const scene = this.scene;
    // 멀리서도 보이게 실제 시험장 풍향계 크기(기둥 5m, 자루 지름 0.6m)
    const poleH = 5;
    const k = 1.5;
    const pole = CreateCylinder("sockPole", { diameter: 0.08, height: poleH }, scene);
    pole.position = enu(x, y, poleH / 2);
    pole.material = this.mat("sockPoleMat", new Color3(0.75, 0.75, 0.78));
    const pivot = new TransformNode("sockPivot", scene);
    pivot.position = enu(x, y, poleH - 0.1);
    const ring = CreateTorus("sockRing", { diameter: 0.4 * k, thickness: 0.03, tessellation: 24 }, scene);
    ring.rotation.x = Math.PI / 2;
    ring.parent = pivot;
    ring.material = this.mat("sockRingMat", new Color3(0.3, 0.3, 0.3));

    const orange = this.mat("sockOrange", new Color3(1, 0.38, 0.05), 0.2);
    const white = this.mat("sockWhite", new Color3(0.97, 0.97, 0.97), 0.2);
    const segments: TransformNode[] = [];
    let parent: TransformNode = pivot;
    const n = 5;
    const segLen = 0.3 * k;
    for (let i = 0; i < n; i++) {
      const joint = new TransformNode(`sockJoint${i}`, scene);
      joint.parent = parent;
      joint.position.z = i === 0 ? 0 : segLen;
      const d0 = (0.4 - i * 0.045) * k;
      const d1 = (0.4 - (i + 1) * 0.045) * k;
      const cone = CreateCylinder(
        `sockSeg${i}`,
        { diameterTop: d1, diameterBottom: d0, height: segLen, tessellation: 20, sideOrientation: Mesh.DOUBLESIDE },
        scene,
      );
      cone.rotation.x = Math.PI / 2;
      cone.position.z = segLen / 2;
      cone.parent = joint;
      cone.material = i % 2 === 0 ? orange : white;
      segments.push(joint);
      parent = joint;
    }
    this.label("풍향", enu(x, y, poleH + 0.9), 1.4);
    return { pivot, segments };
  }

  private label(text: string, at: Vector3, size = 0.8) {
    const tex = new DynamicTexture(`lbl-${text}`, { width: 256, height: 128 }, this.scene);
    tex.hasAlpha = true;
    tex.drawText(text, null, 96, "bold 80px sans-serif", "#ffffff", "transparent", true);
    const m = new StandardMaterial(`lblm-${text}`, this.scene);
    m.diffuseTexture = tex;
    m.emissiveColor = Color3.White();
    m.disableLighting = true;
    m.useAlphaFromDiffuseTexture = true;
    const plane = CreatePlane(`lblp-${text}`, { width: size * 2, height: size }, this.scene);
    plane.position = at;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.material = m;
  }

  private grassMaterial() {
    // 잔디 깎은 줄무늬: 높이를 가늠하는 데 도움이 된다
    const tex = new DynamicTexture("grassTex", { width: 64, height: 512 }, this.scene);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 === 0 ? "#5d8c45" : "#557f3f";
      ctx.fillRect(0, i * 32, 64, 32);
    }
    tex.update();
    const m = new StandardMaterial("grass", this.scene);
    m.diffuseTexture = tex;
    m.specularColor = Color3.Black();
    return m;
  }

  private padMaterial(name: string, color: Color3, text: string) {
    const tex = new DynamicTexture(`padTex-${name}`, { width: 256, height: 256 }, this.scene);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = color.toHexString();
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#333";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 246);
    tex.update();
    tex.drawText(text, null, 190, "bold 170px sans-serif", "#2a2a2a", null, true);
    const m = new StandardMaterial(`padMat-${name}`, this.scene);
    m.diffuseTexture = tex;
    m.specularColor = Color3.Black();
    return m;
  }
}
