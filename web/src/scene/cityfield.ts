// 정찰 시가지 장면(무작위 도시): 차도·교차로·차선·횡단보도·보도·골목·공원/광장, 블록마다 붙어 선 건물(창문 무늬를 반복),
// 신호등, 통행·주차 차량, 보행자, 사건 현장(사고 차량·잔해·쓰러진 사람·방치된 가방·담·정류장·소화전).
// 같은 재질의 고정 물체는 합쳐(Mesh.MergeMeshes) 그리는 수를 줄인다. 경로점 고리·신고 지점 표시·조준점은 ReconField와 같다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { enu } from "./course";
import { makePad } from "./pad";
import { Person, type PersonLook } from "./person";
import { HEAT_LAYER, OVERLAY_LAYER } from "./searchfield";
import { floorAt, pathPos } from "./reconfield";
import type { CityMap, CityPerson, Vehicle } from "../scenario/cityGen";
import { Traffic, signalLights, type Obstacle, type TrafficNet } from "./traffic";
import { CarModels } from "./carmodel";
import { RealCityView } from "./realcity";
import { RoadTraffic } from "./roadtraffic";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";

const PAINT: Record<string, Color3> = {
  red: new Color3(0.78, 0.1, 0.1),
  white: new Color3(0.92, 0.92, 0.92),
  black: new Color3(0.07, 0.07, 0.09),
  gray: new Color3(0.45, 0.46, 0.48),
  silver: new Color3(0.7, 0.71, 0.73),
  blue: new Color3(0.15, 0.3, 0.75),
  green: new Color3(0.12, 0.55, 0.25),
  yellow: new Color3(0.95, 0.78, 0.1),
};
const SHIRT: Record<string, Color3> = {
  red: new Color3(0.8, 0.12, 0.1),
  blue: new Color3(0.15, 0.32, 0.8),
  black: new Color3(0.08, 0.08, 0.09),
  white: new Color3(0.93, 0.93, 0.92),
  yellow: new Color3(0.93, 0.78, 0.1),
  green: new Color3(0.2, 0.55, 0.22),
  gray: new Color3(0.5, 0.5, 0.52),
};
/** 벽 색(상가·빌라는 붉은 벽돌·베이지·회색, 오피스텔은 유리 빛) */
const WALL = [
  new Color3(0.62, 0.36, 0.28),
  new Color3(0.78, 0.72, 0.6),
  new Color3(0.66, 0.66, 0.64),
  new Color3(0.85, 0.82, 0.74),
  new Color3(0.5, 0.42, 0.36),
  new Color3(0.72, 0.58, 0.46),
  new Color3(0.58, 0.6, 0.64),
  new Color3(0.9, 0.88, 0.84),
];

export class CityField {
  readonly root: TransformNode;
  private rings: Mesh[] = [];
  private aim: Mesh;
  private ringOn: StandardMaterial;
  private ringOff: StandardMaterial;
  private ringDone: StandardMaterial;
  private badges: { plane: Mesh; mats: StandardMaterial[] }[] = [];
  private walkers: { p: Person; a: [number, number]; b: [number, number]; spd: number }[] = [];
  private idle: Person[] = [];
  private hazards: StandardMaterial[] = [];
  private mats = new Map<string, StandardMaterial>();
  /** 합칠 고정 물체(재질별) */
  private bins = new Map<StandardMaterial, Mesh[]>();
  /** 지금 만드는 물체를 넣을 묶음(임무 중에 늦게 일어나는 상황 — 합치지 않고 그 시각에 켠다) */
  private group: TransformNode | null = null;
  private late: { node: TransformNode; t: number }[] = [];
  /** 상황 표시(발견한 뒤에만 바깥 화면에): 바닥 원·이름표 */
  private poiMarks: { disc: Mesh; label: Mesh | null; n: number }[] = [];
  private poiMat!: StandardMaterial;
  /** 다니는 차: 도로망 교통(traffic.ts)과 차마다 그린 인스턴스 */
  private traffic: Traffic | RoadTraffic | null = null;
  /** 실제 지형 바탕 시가지 장면(있으면) */
  private realView: RealCityView | null = null;
  private carModels!: CarModels;
  private carMeshes: InstancedMesh[] = [];
  private lastT = -1;
  /** 임무 시간(s): 늦게 일어난 상황 때문에 통제된 차로의 차를 없앤다 */
  private missionT = 0;
  /** 도주 차량(상황 번호) */
  private chasers: { node: TransformNode; inc: number }[] = [];
  /** 신호등 등(교차로·축마다 적·황·좌회전 화살표·녹 재질) */
  private sigMats = new Map<string, StandardMaterial[]>();
  private arrowTex: DynamicTexture | null = null;
  private signalMats(j: number, nsAxis: boolean) {
    const key = `${j}${nsAxis ? "n" : "e"}`;
    let m = this.sigMats.get(key);
    if (!m) {
      m = [0, 1, 2, 3].map((i) => {
        const mm = new StandardMaterial(`sig-${key}-${i}`, this.scene);
        mm.diffuseColor = new Color3(0.06, 0.06, 0.06);
        mm.specularColor = Color3.Black();
        return mm;
      });
      this.sigMats.set(key, m);
    }
    return m;
  }
  /** 좌회전 화살표 무늬(초록 ←) */
  private arrow() {
    if (this.arrowTex) return this.arrowTex;
    const t = new DynamicTexture("sigArrow", { width: 64, height: 64 }, this.scene, false);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = "#3dff7a";
    ctx.beginPath();
    ctx.moveTo(8, 32);
    ctx.lineTo(30, 12);
    ctx.lineTo(30, 24);
    ctx.lineTo(56, 24);
    ctx.lineTo(56, 40);
    ctx.lineTo(30, 40);
    ctx.lineTo(30, 52);
    ctx.closePath();
    ctx.fill();
    t.update();
    this.arrowTex = t;
    return t;
  }
  /** 신호등 등 켜기: 대한민국 가로형 4색등(왼쪽부터 적·황·좌회전 화살표·녹) */
  private updateSignals(t: number) {
    const red = new Color3(1, 0.12, 0.08);
    const yellow = new Color3(1, 0.72, 0.05);
    const green = new Color3(0.15, 1, 0.45);
    for (const [key, mats] of this.sigMats) {
      const j = Number(key.slice(0, -1));
      const L = signalLights(j, key.endsWith("n"), t);
      mats[0].emissiveColor = L.red ? red : Color3.Black();
      mats[1].emissiveColor = L.yellow ? yellow : Color3.Black();
      // 화살표 등: 발광 무늬(검정 바탕에 초록 ←)만 쓴다 — 발광 색은 무늬에 더해지므로 흰색을 주면 등 전체가 하얗게 된다
      mats[2].emissiveTexture = L.arrow ? this.arrow() : null;
      mats[2].emissiveColor = Color3.Black();
      mats[3].emissiveColor = L.green ? green : Color3.Black();
    }
  }

  constructor(
    private scene: Scene,
    readonly map: CityMap,
    private shadows?: ShadowGenerator,
  ) {
    this.root = new TransformNode(`city-${map.id}`, scene);
    const c = map.city;
    const asphalt = this.mat("cAsphalt", new Color3(0.22, 0.22, 0.24));
    const walk = this.mat("cWalk", new Color3(0.66, 0.65, 0.62));
    const alley = this.mat("cAlley", new Color3(0.5, 0.49, 0.47));
    const white = this.mat("cWhite", new Color3(0.95, 0.95, 0.95), 0.3);
    const yellow = this.mat("cYellow", new Color3(0.95, 0.75, 0.1), 0.3);
    const park = this.mat("cPark", new Color3(0.32, 0.5, 0.25));
    const plaza = this.mat("cPlaza", new Color3(0.7, 0.66, 0.6));
    // 실제 지형 바탕 시가지(송도 등): 땅·차도·건물·나무는 실제 지도로(realcity.ts), 아니면 격자 시가지
    if (map.real) this.realView = new RealCityView(scene, this.root, map.real, shadows);
    else {
      // 바닥(도시 전체)
      const base = CreateGround("cityBase", { width: 240, height: 230 }, scene);
      base.position = enu(0, 88, 0.004);
      base.material = this.mat("cBase", new Color3(0.42, 0.42, 0.42));
      base.receiveShadows = true;
      base.parent = this.root;
      // 차도·교차로
      for (const s of c.streets) this.flat(s.rect, 0.012, asphalt);
      for (const j of c.junctions) this.flat(j, 0.013, asphalt);
      // 차선: 큰길은 노란 겹선 + 흰 점선 차로, 이면도로는 노란 점선
      for (const s of c.streets) {
        const [cx, cy, w, d] = s.rect;
        const ns = s.dir === "ns";
        const len = ns ? d : w;
        const width = ns ? w : d;
        if (s.lanes >= 2) {
          for (const o of [-0.15, 0.15]) this.stripe(cx, cy, ns, len, o, 0.15, yellow);
          const laneW = width / 2 / s.lanes;
          for (let k = 1; k < s.lanes; k++)
            for (const sg of [-1, 1]) this.dashes(cx, cy, ns, len, sg * k * laneW, white, 3, 6);
        } else this.dashes(cx, cy, ns, len, 0, yellow, 2.5, 5);
      }
      // 횡단보도 줄무늬
      for (const [x, y, w, d, o] of c.crosswalks) {
        const n = Math.floor((o === 1 ? w : d) / 1.1);
        for (let k = 0; k < n; k++) {
          const t = -((n - 1) * 1.1) / 2 + k * 1.1;
          if (o === 1) this.box("zebra", 0.55, 0.01, d * 0.9, x + t, y, 0.021, white);
          else this.box("zebra", w * 0.9, 0.01, 0.55, x, y + t, 0.021, white);
        }
      }
      // 보도(턱 0.15m)·골목·공원·광장
      for (const s of c.sidewalks) this.box("walk", s[2], 0.15, s[3], s[0], s[1], 0.075, walk);
      for (const a of c.alleys) this.flat(a, 0.018, alley);
      for (const [x, y, w, d, k] of c.open) this.flat([x, y, w, d], 0.02, k === 0 ? park : plaza);
      // 공원 나무
      const trunk = this.mat("cTrunk", new Color3(0.35, 0.25, 0.16));
      const leaf = this.mat("cLeaf", new Color3(0.2, 0.42, 0.18));
      for (const [x, y, w, d, k] of c.open) {
        if (k !== 0) continue;
        for (let i = 0; i < Math.floor((w * d) / 120); i++) {
          const tx = x - w / 2 + 3 + ((i * 37) % Math.max(1, w - 6));
          const ty = y - d / 2 + 3 + ((i * 53) % Math.max(1, d - 6));
          this.box("tTrunk", 0.4, 3, 0.4, tx, ty, 1.5, trunk);
          const cr = CreateCylinder(
            "tCrown",
            { diameterTop: 0, diameterBottom: 3.2, height: 4.5, tessellation: 8 },
            scene,
          );
          cr.position = enu(tx, ty, 5);
          this.bin(cr, leaf);
        }
      }
      // 건물: 상자 하나 + 옥상 판(창문 무늬는 재질의 반복으로)
      const roof = this.mat("cRoof", new Color3(0.38, 0.39, 0.4));
      map.buildings.forEach(([x, y, w, d, h], i) => {
        const st = c.bstyle[i] ?? { color: 0, kind: "shop" };
        const fh = st.kind === "villa" || st.kind === "apt" ? 2.9 : st.kind === "factory" ? 5 : 3.4;
        const floors = Math.max(1, h / fh);
        const bay = st.kind === "office" ? 2.2 : st.kind === "factory" ? 6 : 3.2;
        const m = this.wallMat(st.kind, st.color);
        const faceUV = [
          new Vector4(0, 0, w / bay, floors),
          new Vector4(0, 0, w / bay, floors),
          new Vector4(0, 0, d / bay, floors),
          new Vector4(0, 0, d / bay, floors),
          new Vector4(0, 0, 0.01, 0.01),
          new Vector4(0, 0, 0.01, 0.01),
        ];
        const b = CreateBox("bld", { width: w, height: h, depth: d, faceUV, wrap: true }, scene);
        b.position = enu(x, y, h / 2);
        b.receiveShadows = true;
        this.bin(b, m);
        // 옥상 바닥: 윗면이 건물 높이와 거의 같게(시뮬레이터는 옥상 높이에서 이착륙한다 — 이착륙장이 묻히지 않게)
        this.box("roof", w - 0.4, 0.25, d - 0.4, x, y, h - 0.1, roof);
        // 빌라 옥상 물탱크(우리나라 다세대 주택에 흔함)
        if (st.kind === "villa" && i % 3 === 0) {
          const t = CreateCylinder("wTank", { diameter: 1.6, height: 1.4, tessellation: 12 }, scene);
          t.position = enu(x + w / 4, y, h + 0.95);
          this.bin(t, this.mat("cTank", new Color3(0.2, 0.42, 0.72)));
        }
      });
    }
    // 늦게 일어나는 상황의 물체는 상황마다 묶어 두었다가 그 시각에 켠다
    const lateGroups = new Map<number, TransformNode>();
    const groupFor = (inc?: number) => {
      const t = inc === undefined ? 0 : (map.pois[inc]?.t_start ?? 0);
      if (inc === undefined || t <= 0) return null;
      let g = lateGroups.get(inc);
      if (!g) {
        g = new TransformNode(`late${inc}`, scene);
        g.parent = this.root;
        g.setEnabled(false);
        lateGroups.set(inc, g);
        this.late.push({ node: g, t });
      }
      return g;
    };
    // 물건
    for (const p of c.props) {
      this.group = groupFor(p.inc);
      this.prop(p);
    }
    // 차량
    for (const v of map.vehicles) {
      this.group = groupFor(v.inc);
      this.vehicle(v);
    }
    // 사람
    c.persons.forEach((p, i) => {
      this.group = groupFor(p.inc);
      this.person(p, i);
    });
    this.group = null;
    // 다니는 차: 교차로를 잇는 도로망을 따라(좌·우회전, 신호, 사고 현장 피하기). 사건 차량·잔해가 장애물
    this.carModels = new CarModels(scene);
    this.traffic = map.real
      ? new RoadTraffic(map.real.roads, obstaclesOf(map), seedOf(map))
      : new Traffic(netOf(map), obstaclesOf(map), seedOf(map));
    for (const car of this.traffic.cars) {
      const inst = this.carModels.model(car.kind, car.color).createInstance(`car${car.id}`);
      inst.parent = this.root;
      inst.isPickable = false;
      this.carMeshes.push(inst);
      this.shadows?.addShadowCaster(inst, false);
    }
    this.placeCars();
    // 정지선(횡단보도 바로 앞, 들어오는 차로 폭만큼)
    for (const [x1, y1, x2, y2] of this.traffic.stopLines()) {
      const ln = Math.hypot(x2 - x1, y2 - y1);
      const b = CreateBox("stopLine", { width: 0.45, height: 0.01, depth: ln }, scene);
      b.position = enu((x1 + x2) / 2, (y1 + y2) / 2, 0.025);
      b.rotation.y = Math.atan2(x2 - x1, y2 - y1);
      this.bin(b, white);
    }
    // 신호등: 교차로로 들어오는 길마다 건너편 오른쪽 모퉁이 기둥 + 차로 위로 뻗은 가로 팔 + 가로형 4색등
    const pole = this.mat("cPole", new Color3(0.55, 0.56, 0.58));
    const housing = this.mat("cSig", new Color3(0.08, 0.08, 0.08));
    for (const h of this.traffic.signalHeads()) {
      const [px, py] = h.pole;
      const [hx, hy] = h.head;
      const z = 5.6;
      const pl = CreateCylinder("sigPole", { diameter: 0.28, height: z + 0.4, tessellation: 10 }, scene);
      pl.position = enu(px, py, (z + 0.4) / 2);
      this.bin(pl, pole);
      const armL = Math.hypot(hx - px, hy - py) + 0.8;
      const arm = CreateBox("sigArm", { width: 0.16, height: 0.16, depth: armL }, scene);
      arm.position = enu((px + hx) / 2, (py + hy) / 2, z + 0.25);
      arm.rotation.y = Math.atan2(hx - px, hy - py);
      this.bin(arm, pole);
      const face = (h.facing * Math.PI) / 180;
      // 차가 바라보는 쪽(facing의 반대)으로 등이 보인다. 운전자 왼쪽부터 적·황·화살표·녹
      const fx = Math.sin(face);
      const fy = Math.cos(face);
      const rx = -fy; // 운전자 기준 오른쪽(운전자는 -facing 방향을 본다)
      const ry = fx;
      const box = CreateBox("sigBox", { width: 1.62, height: 0.44, depth: 0.32 }, scene);
      box.position = enu(hx, hy, z);
      box.rotation.y = face;
      this.bin(box, housing);
      const lamps = this.signalMats(h.j, h.nsAxis);
      lamps.forEach((m, i) => {
        const o = (i - 1.5) * 0.38;
        const l = CreateCylinder("sigLamp", { diameter: 0.3, height: 0.04, tessellation: 16 }, scene);
        l.rotation.x = Math.PI / 2;
        const lp = new TransformNode("sigLampN", scene);
        lp.parent = this.root;
        lp.position = enu(hx + rx * o + fx * 0.17, hy + ry * o + fy * 0.17, z);
        lp.rotation.y = face;
        l.parent = lp;
        l.material = m;
        l.isPickable = false;
      });
    }
    // 고정 물체 합치기
    for (const [m, list] of this.bins) {
      if (!list.length) continue;
      const merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
      if (!merged) continue;
      merged.material = m;
      merged.receiveShadows = true;
      merged.parent = this.root;
      merged.freezeWorldMatrix();
      if (m.name === "cRoof" || m.name.startsWith("wall")) shadows?.addShadowCaster(merged, false);
    }
    this.bins.clear();

    // ── 상황 표시(발견한 뒤에만)·경로점·이착륙장·조준점(바깥 화면에만)
    this.poiMat = this.mat("cPoi", new Color3(1, 0.4, 0.1), 0.6, 0.35);
    map.pois.forEach((p) => {
      const disc = CreateDisc(`poi-${p.id}`, { radius: 5, tessellation: 32 }, scene);
      disc.rotation.x = Math.PI / 2;
      disc.position = enu(p.pos[0], p.pos[1], 0.06);
      disc.material = this.poiMat;
      disc.layerMask = OVERLAY_LAYER;
      disc.parent = this.root;
      disc.setEnabled(false);
      this.poiMarks.push({ disc, label: null, n: 0 });
    });
    this.ringOff = this.mat("cWpOff", new Color3(0.3, 0.7, 1), 0.5, 0.6);
    this.ringOn = this.mat("cWpOn", new Color3(0.2, 1, 0.4), 0.8, 0.9);
    this.ringDone = this.mat("cWpDone", new Color3(0.6, 0.6, 0.6), 0.2, 0.35);
    const tol = map.waypoint_alt_tol_m ?? 5;
    const band = this.mat("cWpBand", new Color3(0.3, 0.8, 1), 0.4, 0.12);
    band.backFaceCulling = false;
    map.waypoints.forEach(([x, y, z], i) => {
      const t = CreateTorus(
        `wp${i}`,
        { diameter: map.waypoint_radius_m * 2, thickness: 0.35, tessellation: 32 },
        scene,
      );
      t.position = enu(x, y, z);
      t.material = this.ringOff;
      t.layerMask = OVERLAY_LAYER;
      t.parent = this.root;
      this.rings.push(t);
      const b = CreateCylinder(
        `wpBand${i}`,
        { diameter: map.waypoint_radius_m * 2, height: 2 * tol, tessellation: 32, cap: 0 },
        scene,
      );
      b.position = enu(x, y, z);
      b.material = band;
      b.layerMask = OVERLAY_LAYER;
      b.isPickable = false;
      b.parent = this.root;
      this.badge(`${i + 1}`, x, y, z + 2.2);
    });
    // 이착륙장: 경찰서 옥상(시가지 건물보다 높은 곳에서 뜨고 내린다)
    makePad(
      scene,
      this.root,
      map.start[0],
      map.start[1],
      floorAt(map.buildings, map.start[0], map.start[1], map.footprints),
      3,
    );
    this.aim = CreateTorus("cityAim", { diameter: 1.6, thickness: 0.15, tessellation: 24 }, scene);
    this.aim.material = this.mat("cAim", new Color3(1, 0.9, 0.1), 0.8);
    this.aim.layerMask = OVERLAY_LAYER;
    this.aim.parent = this.root;
    this.aim.setEnabled(false);
    this.setNext(0);
  }

  private mat(name: string, c: Color3, emissive = 0, alpha = 1) {
    const hit = this.mats.get(name);
    if (hit) return hit;
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = c;
    m.specularColor = Color3.Black();
    m.emissiveColor = c.scale(emissive);
    m.alpha = alpha;
    this.mats.set(name, m);
    return m;
  }

  /** 벽 재질: 창문 한 칸(한 층 × 한 칸) 무늬를 반복. 종류마다 창 모양이 다르다 */
  private wallMat(kind: string, color: number) {
    const key = `wall-${kind}-${color}`;
    const hit = this.mats.get(key);
    if (hit) return hit;
    const wall = kind === "police" ? new Color3(0.9, 0.92, 0.95) : WALL[color % WALL.length];
    const t = new DynamicTexture(`${key}-tex`, { width: 64, height: 64 }, this.scene, true);
    const g = t.getContext() as unknown as CanvasRenderingContext2D;
    const css = (c: Color3) => `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`;
    g.fillStyle = css(wall);
    g.fillRect(0, 0, 64, 64);
    if (kind === "office") {
      // 유리 커튼월: 큰 창, 얇은 멀리언
      g.fillStyle = "rgb(70,95,120)";
      g.fillRect(3, 6, 58, 50);
    } else if (kind === "apt") {
      // 아파트: 발코니 줄 + 창
      g.fillStyle = "rgb(60,80,95)";
      g.fillRect(6, 14, 52, 30);
      g.fillStyle = css(wall.scale(0.85));
      g.fillRect(0, 44, 64, 8);
    } else if (kind === "villa") {
      g.fillStyle = "rgb(55,70,85)";
      g.fillRect(16, 16, 32, 26);
    } else if (kind === "factory") {
      // 공장·창고: 골강판(세로 골) + 위쪽 좁은 띠 창
      g.fillStyle = css(wall.scale(0.82));
      for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 3, 64);
      g.fillStyle = "rgb(70,90,105)";
      g.fillRect(0, 6, 64, 8);
    } else {
      // 상가·지구대: 가로로 긴 창
      g.fillStyle = "rgb(60,78,95)";
      g.fillRect(6, 14, 52, 30);
    }
    t.update();
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    const m = new StandardMaterial(key, this.scene);
    m.diffuseTexture = t;
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    this.mats.set(key, m);
    return m;
  }

  /** 밤: 창문에 불(벽은 어둡게, 창만 빛남). 낮이면 끈다 */
  setNight(on: boolean) {
    this.realView?.setNight(on);
    for (const [key, m] of this.mats) {
      if (!key.startsWith("wall-")) continue;
      if (!on) {
        m.emissiveTexture = null;
        continue;
      }
      let t = this.nightTex.get(key);
      if (!t) {
        const kind = key.split("-")[1];
        t = new DynamicTexture(`${key}-night`, { width: 64, height: 64 }, this.scene, true);
        const g = t.getContext() as unknown as CanvasRenderingContext2D;
        g.fillStyle = "rgb(0,0,0)";
        g.fillRect(0, 0, 64, 64);
        // 사무동은 흰 형광등, 집(아파트·빌라)은 따뜻한 불빛, 상가는 밝은 간판 불빛
        g.fillStyle =
          kind === "office"
            ? "rgb(150,160,170)"
            : kind === "shop" || kind === "police"
              ? "rgb(190,170,120)"
              : "rgb(170,130,70)";
        if (kind === "office") g.fillRect(3, 6, 58, 50);
        else if (kind === "villa") g.fillRect(16, 16, 32, 26);
        else g.fillRect(6, 14, 52, 30);
        t.update();
        t.wrapU = Texture.WRAP_ADDRESSMODE;
        t.wrapV = Texture.WRAP_ADDRESSMODE;
        this.nightTex.set(key, t);
      }
      m.emissiveTexture = t;
    }
  }
  private nightTex = new Map<string, DynamicTexture>();

  private bin(m: Mesh, mat: StandardMaterial) {
    if (this.group) {
      m.material = mat;
      m.parent = this.group;
      return;
    }
    const list = this.bins.get(mat) ?? [];
    list.push(m);
    this.bins.set(mat, list);
  }

  private box(
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    m: StandardMaterial,
    rotY = 0,
  ) {
    const b = CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    b.position = enu(x, y, z);
    b.rotation.y = rotY;
    this.bin(b, m);
    return b;
  }

  private flat([x, y, w, d]: [number, number, number, number], z: number, m: StandardMaterial) {
    this.box("flat", w, 0.02, d, x, y, z, m);
  }

  /** 차로 방향으로 길게 그은 선(가운데에서 off만큼 옆) */
  private stripe(cx: number, cy: number, ns: boolean, len: number, off: number, w: number, m: StandardMaterial) {
    if (ns) this.box("stripe", w, 0.01, len, cx + off, cy, 0.022, m);
    else this.box("stripe", len, 0.01, w, cx, cy + off, 0.022, m);
  }

  private dashes(
    cx: number,
    cy: number,
    ns: boolean,
    len: number,
    off: number,
    m: StandardMaterial,
    dash: number,
    gap: number,
  ) {
    for (let t = -len / 2 + 1; t + dash < len / 2 - 1; t += dash + gap) {
      const c = t + dash / 2;
      if (ns) this.box("dash", 0.14, 0.01, dash, cx + off, cy + c, 0.022, m);
      else this.box("dash", dash, 0.01, 0.14, cx + c, cy + off, 0.022, m);
    }
  }

  private prop(p: CityMap["city"]["props"][number]) {
    const rot = ((p.heading ?? 0) * Math.PI) / 180;
    switch (p.kind) {
      case "debris":
        this.box("debris", 0.5, 0.06, 0.35, p.x, p.y, 0.05, this.mat("cDebris", new Color3(0.25, 0.25, 0.27)), rot);
        break;
      case "triangle": {
        const t = CreateCylinder(
          "tri",
          { diameterTop: 0, diameterBottom: 0.8, height: 0.7, tessellation: 3 },
          this.scene,
        );
        t.position = enu(p.x, p.y, 0.35);
        this.bin(t, this.mat("cTri", new Color3(0.95, 0.15, 0.1), 0.4));
        break;
      }
      case "suitcase":
        this.box("suitcase", 0.45, 0.7, 0.28, p.x, p.y, 0.35, this.mat("cCase", new Color3(0.15, 0.17, 0.22)), rot);
        break;
      case "backpack":
        this.box("backpack", 0.35, 0.5, 0.25, p.x, p.y, 0.25, this.mat("cPack", new Color3(0.55, 0.15, 0.1)), rot);
        break;
      case "box":
        this.box("cbox", 0.6, 0.45, 0.45, p.x, p.y, 0.23, this.mat("cCard", new Color3(0.66, 0.5, 0.3)), rot);
        break;
      case "trashbag":
        this.box("trash", 0.6, 0.5, 0.5, p.x, p.y, 0.25, this.mat("cTrash", new Color3(0.1, 0.1, 0.1)), rot);
        break;
      case "wall": {
        const len = p.len ?? 8;
        const h = p.h ?? 2.2;
        if (p.angle !== undefined) {
          // 실제 지형: 길 방향(angle)으로 긴 담
          this.box(
            "wall",
            0.3,
            h,
            len,
            p.x,
            p.y,
            h / 2,
            this.mat("cWall", new Color3(0.72, 0.7, 0.66)),
            (p.angle * Math.PI) / 180,
          );
          break;
        }
        this.box(
          "wall",
          rot ? 0.3 : len,
          h,
          rot ? len : 0.3,
          p.x,
          p.y,
          h / 2,
          this.mat("cWall", new Color3(0.72, 0.7, 0.66)),
        );
        break;
      }
      case "station": {
        if (p.angle !== undefined) {
          // 실제 지형: 출입구가 angle 쪽(물건 쪽)을 보게 돌린 덮개·옆벽·간판
          const a = (p.angle * Math.PI) / 180;
          const [fx, fy] = [Math.sin(a), Math.cos(a)];
          const [sx, sy] = [fy, -fx];
          this.box("stationRoof", 4, 0.25, 6, p.x, p.y, 2.8, this.mat("cStation", new Color3(0.55, 0.58, 0.6)), a);
          for (const sg of [-1, 1])
            this.box(
              "stationWall",
              0.2,
              2.6,
              6,
              p.x + sx * 2 * sg,
              p.y + sy * 2 * sg,
              1.3,
              this.mat("cStationW", new Color3(0.75, 0.77, 0.78)),
              a,
            );
          this.box(
            "stationSign",
            1.6,
            0.6,
            0.15,
            p.x + fx * 3,
            p.y + fy * 3,
            3.3,
            this.mat("cStationSign", new Color3(0.1, 0.6, 0.3), 0.5),
            a,
          );
          break;
        }
        // 지하철역 입구: 계단 덮개 + 초록 간판
        this.box("stationRoof", 4, 0.25, 6, p.x, p.y, 2.8, this.mat("cStation", new Color3(0.55, 0.58, 0.6)));
        this.box("stationWall", 0.2, 2.6, 6, p.x - 2, p.y, 1.3, this.mat("cStationW", new Color3(0.75, 0.77, 0.78)));
        this.box("stationWall", 0.2, 2.6, 6, p.x + 2, p.y, 1.3, this.mat("cStationW", new Color3(0.75, 0.77, 0.78)));
        this.box(
          "stationSign",
          1.6,
          0.6,
          0.15,
          p.x,
          p.y - 3,
          3.3,
          this.mat("cStationSign", new Color3(0.1, 0.6, 0.3), 0.5),
        );
        break;
      }
      case "busstop":
        if (p.angle !== undefined) {
          // 실제 지형: 길 방향(angle)으로 긴 지붕·뒤 유리
          const a = (p.angle * Math.PI) / 180;
          this.box("busRoof", 1.6, 0.12, 4, p.x, p.y, 2.5, this.mat("cBusRoof", new Color3(0.3, 0.45, 0.65)), a);
          this.box(
            "busBack",
            0.1,
            2.3,
            4,
            p.x + Math.cos(a) * 0.75,
            p.y - Math.sin(a) * 0.75,
            1.2,
            this.mat("cBusGlass", new Color3(0.6, 0.7, 0.75), 0, 0.6),
            a,
          );
          break;
        }
        this.box("busRoof", 1.6, 0.12, 4, p.x, p.y, 2.5, this.mat("cBusRoof", new Color3(0.3, 0.45, 0.65)));
        this.box(
          "busBack",
          0.1,
          2.3,
          4,
          p.x - 0.75,
          p.y,
          1.2,
          this.mat("cBusGlass", new Color3(0.6, 0.7, 0.75), 0, 0.6),
        );
        break;
      case "hydrant": {
        const h = CreateCylinder("hydrant", { diameter: 0.3, height: 0.8, tessellation: 10 }, this.scene);
        h.position = enu(p.x, p.y, 0.4);
        this.bin(h, this.mat("cHydrant", new Color3(0.85, 0.12, 0.1)));
        break;
      }
      case "sign": {
        // 기둥 + 표지 판(앞면 무늬, 뒷면 회색). 판은 heading 쪽(다가오는 차)을 본다
        const kind = p.sign ?? "limit30";
        const wide = kind === "name";
        const [pw, ph] = wide ? [1.5, 0.45] : [0.8, 0.8];
        const top = wide ? 3.0 : 2.6;
        const pole = CreateCylinder("signPole", { diameter: 0.08, height: top, tessellation: 6 }, this.scene);
        pole.position = enu(p.x, p.y, top / 2);
        this.bin(pole, this.mat("cSignPole", new Color3(0.62, 0.64, 0.66)));
        this.signPlate(kind, p.text ?? "", pw, ph, p.x, p.y, top - ph / 2, p.heading ?? 0);
        break;
      }
      case "overhead": {
        // 내민식 방향 안내: 보도 기둥(6.4m) + 차로 위로 내민 팔 + 파란 판(왼쪽·곧장·오른쪽)
        const reach = p.len ?? 5;
        const rot = ((p.heading ?? 0) * Math.PI) / 180;
        const [nx, ny] = [Math.sin(rot), Math.cos(rot)];
        // 팔 방향: 판이 보는 쪽에서 오른쪽으로 90°(오른쪽 통행 — 기둥은 오른쪽 보도, 팔은 차로 쪽)
        const [ax, ay] = [ny, -nx];
        const steel = this.mat("cGantry", new Color3(0.55, 0.58, 0.6));
        const post = CreateCylinder("ohPost", { diameter: 0.3, height: 6.4, tessellation: 8 }, this.scene);
        post.position = enu(p.x, p.y, 3.2);
        this.bin(post, steel);
        const arm = CreateBox("ohArm", { width: 0.18, height: 0.18, depth: reach }, this.scene);
        arm.position = enu(p.x + (ax * reach) / 2, p.y + (ay * reach) / 2, 6.2);
        arm.rotation.y = Math.atan2(ax, ay);
        this.bin(arm, steel);
        const pw = Math.min(reach * 0.95, 6);
        this.signPlate(
          "guide3",
          p.text ?? "||",
          pw,
          1.7,
          p.x + ax * (reach - pw / 2),
          p.y + ay * (reach - pw / 2),
          5.2,
          p.heading ?? 0,
        );
        break;
      }
      case "gantry": {
        // 문형 안내 표지: 길 양쪽 기둥 + 위 보(6m) + 방향 안내 판 두 장(오가는 쪽 각각)
        const span = p.len ?? 20;
        const steel = this.mat("cGantry", new Color3(0.55, 0.58, 0.6));
        for (const sgn of [-1, 1]) {
          const post = CreateCylinder("gPost", { diameter: 0.35, height: 6.6, tessellation: 8 }, this.scene);
          post.position = enu(p.x, p.y + (sgn * span) / 2, 3.3);
          this.bin(post, steel);
        }
        this.box("gBeam", 0.3, 0.3, span, p.x, p.y, 6.5, steel);
        const [east, west] = (p.text ?? "|").split("|");
        // 동쪽으로 가는 차로(남쪽 반)는 서쪽을 보는 판, 서쪽으로 가는 차로(북쪽 반)는 동쪽을 보는 판
        this.signPlate("guide", `↑ ${east}`, 4.5, 1.6, p.x - 0.2, p.y - span / 4, 5.6, 270);
        this.signPlate("guide", `↑ ${west}`, 4.5, 1.6, p.x + 0.2, p.y + span / 4, 5.6, 90);
        break;
      }
    }
  }

  /** 표지 판: 앞면 무늬(종류·글마다 한 번 그려 나눠 씀), 뒷면 회색 */
  private signPlate(
    kind: string,
    text: string,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    heading: number,
  ) {
    const key = `cSign-${kind}-${text}`;
    let m = this.mats.get(key);
    if (!m) {
      // 넓은 안내판은 글이 흐리지 않게 더 크게 그린다
      const W = kind.startsWith("guide") ? 768 : 256;
      const H = Math.round((W * h) / w);
      const tex = new DynamicTexture(key, { width: W, height: H }, this.scene, true);
      tex.hasAlpha = true;
      const g = tex.getContext() as unknown as CanvasRenderingContext2D;
      g.clearRect(0, 0, W, H);
      const font = (px: number) => `bold ${px}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      if (kind === "limit30" || kind === "limit50") {
        // 최고 속도 제한: 흰 바탕 빨간 테 원, 검은 숫자
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(W / 2, H / 2, W * 0.46, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = W * 0.09;
        g.strokeStyle = "#d32020";
        g.stroke();
        g.fillStyle = "#111";
        g.font = font(W * 0.42);
        g.fillText(kind === "limit30" ? "30" : "50", W / 2, H / 2 + 4);
      } else if (kind === "stop") {
        // 일시정지: 빨간 역삼각형, 흰 테, "일시정지"
        g.fillStyle = "#fff";
        g.beginPath();
        g.moveTo(W * 0.04, H * 0.08);
        g.lineTo(W * 0.96, H * 0.08);
        g.lineTo(W / 2, H * 0.94);
        g.closePath();
        g.fill();
        g.fillStyle = "#d32020";
        g.beginPath();
        g.moveTo(W * 0.13, H * 0.14);
        g.lineTo(W * 0.87, H * 0.14);
        g.lineTo(W / 2, H * 0.82);
        g.closePath();
        g.fill();
        g.fillStyle = "#fff";
        g.font = font(W * 0.13);
        g.fillText("일시정지", W / 2, H * 0.34);
      } else if (kind === "crosswalk") {
        // 횡단보도: 파란 네모, 흰 삼각형 속 걷는 사람과 줄무늬
        g.fillStyle = "#1f5fb8";
        g.fillRect(W * 0.04, H * 0.04, W * 0.92, H * 0.92);
        g.fillStyle = "#fff";
        g.beginPath();
        g.moveTo(W / 2, H * 0.14);
        g.lineTo(W * 0.86, H * 0.8);
        g.lineTo(W * 0.14, H * 0.8);
        g.closePath();
        g.fill();
        g.fillStyle = "#111";
        for (let k = 0; k < 4; k++) g.fillRect(W * (0.3 + k * 0.11), H * 0.68, W * 0.06, H * 0.08);
        g.beginPath();
        g.arc(W * 0.5, H * 0.36, W * 0.05, 0, Math.PI * 2);
        g.fill();
        g.fillRect(W * 0.47, H * 0.42, W * 0.06, H * 0.18);
      } else if (kind === "guide3") {
        // 방향 안내(일반도로: 파랑 바탕 흰 글): 왼쪽 ← 이름 | 곧장 ↑ 이름 | 이름 → 오른쪽
        const [l, c, r] = text.split("|");
        g.fillStyle = "#1f4f9c";
        g.fillRect(0, 0, W, H);
        g.strokeStyle = "#fff";
        g.lineWidth = Math.max(3, H * 0.04);
        g.strokeRect(H * 0.05, H * 0.05, W - H * 0.1, H - H * 0.1);
        g.fillStyle = "#fff";
        const fs = Math.min(H * 0.26, W * 0.07);
        g.font = font(fs * 1.25);
        g.fillText("↑", W / 2, H * 0.3);
        g.fillText("←", W * 0.13, H * 0.3);
        g.fillText("→", W * 0.87, H * 0.3);
        g.font = font(fs);
        g.fillText(c, W / 2, H * 0.68);
        g.fillText(l, W * 0.17, H * 0.68);
        g.fillText(r, W * 0.83, H * 0.68);
      } else {
        // 도로명판·문형 방향 안내(일반도로라 둘 다 파랑 바탕 흰 글)
        g.fillStyle = "#1f4f9c";
        g.fillRect(0, 0, W, H);
        g.strokeStyle = "#fff";
        g.lineWidth = Math.max(3, H * 0.05);
        g.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H - H * 0.12);
        g.fillStyle = "#fff";
        g.font = font(Math.min(H * 0.55, (W * 0.85) / Math.max(2, text.length)));
        g.fillText(text, W / 2, H / 2 + 2);
      }
      tex.update();
      m = new StandardMaterial(key, this.scene);
      m.diffuseTexture = tex;
      m.useAlphaFromDiffuseTexture = true;
      m.specularColor = Color3.Black();
      m.emissiveColor = new Color3(0.25, 0.25, 0.25);
      this.mats.set(key, m);
    }
    const rot = (heading * Math.PI) / 180;
    const n = enu(Math.sin(rot), Math.cos(rot), 0);
    const front = CreatePlane("signFace", { width: w, height: h }, this.scene);
    front.position = enu(x, y, z).add(n.scale(0.05));
    front.lookAt(front.position.subtract(n));
    this.bin(front, m);
    const back = CreatePlane("signBack", { width: w * 0.98, height: h * 0.98 }, this.scene);
    back.position = enu(x, y, z).add(n.scale(0.03));
    back.lookAt(back.position.add(n));
    this.bin(back, this.mat("cSignBack", new Color3(0.55, 0.56, 0.58)));
  }

  private vehicle(v: Vehicle) {
    const kind = v.kind;
    const L = kind === "bus" ? 11 : kind === "truck" ? 7 : 4.6;
    const W = kind === "bus" ? 2.5 : kind === "truck" ? 2.3 : 1.85;
    const paint = this.mat(`cPaint-${v.color}`, PAINT[v.color] ?? PAINT.white);
    const glass = this.mat("cGlass", new Color3(0.12, 0.16, 0.22));
    const rot = (v.heading * Math.PI) / 180;
    if (v.drive) return; // 다니는 차는 도로망 교통(traffic.ts)이 따로 만든다
    if (v.simple && !v.tilt) {
      // 멀리 있는 차: 차체 + 창(지붕) 두 상자, 차 방향은 heading(북 0, 시계)
      const body = CreateBox("vBody", { width: W, height: kind === "car" ? 0.8 : 2.4, depth: L }, this.scene);
      body.position = enu(v.x, v.y, kind === "car" ? 0.6 : 1.5);
      body.rotation.y = rot;
      this.bin(body, paint);
      if (kind === "car") {
        const top = CreateBox("vTop", { width: W * 0.9, height: 0.55, depth: L * 0.5 }, this.scene);
        top.position = enu(v.x, v.y, 1.27);
        top.rotation.y = rot;
        this.bin(top, glass);
      }
      return;
    }
    // 가까이 볼 차(사건): 따로 두고 기울기·비상등
    const node = new TransformNode("veh", this.scene);
    node.parent = this.group ?? this.root;
    node.position = enu(v.x, v.y, 0);
    node.rotation.y = rot;
    node.rotation.z = ((v.tilt ?? 0) * Math.PI) / 180;
    if (v.tilt) node.position.y = 0.9;
    const part = (w: number, h: number, d: number, y: number, z: number, m: StandardMaterial) => {
      const p = CreateBox("vPart", { width: w, height: h, depth: d }, this.scene);
      p.position.set(0, y, z);
      p.material = m;
      p.parent = node;
      this.shadows?.addShadowCaster(p, false);
    };
    if (kind === "car") {
      part(W, 0.75, L, 0.6, 0, paint);
      part(W * 0.88, 0.55, L * 0.5, 1.25, -0.2, glass);
    } else if (kind === "truck") {
      part(W, 2.0, 2.0, 1.3, L / 2 - 1, this.mat("cCab", new Color3(0.9, 0.9, 0.9)));
      part(W + 0.1, 2.5, L - 2.2, 1.65, -1.1, paint);
    } else {
      part(W, 2.6, L, 1.7, 0, paint);
      part(W + 0.02, 0.9, L * 0.86, 2.3, 0, glass);
    }
    const tire = this.mat("cTire", new Color3(0.05, 0.05, 0.05));
    for (const z of [L / 2 - 0.9, -L / 2 + 0.9])
      for (const sx of [-1, 1]) {
        const t = CreateCylinder("wheel", { diameter: 0.7, height: 0.25, tessellation: 12 }, this.scene);
        t.rotation.z = Math.PI / 2;
        t.position.set(sx * (W / 2 - 0.05), 0.35, z);
        t.material = tire;
        t.parent = node;
      }
    // 도주 차량: 상황 경로를 따라 움직인다(setMissionTime)
    if (v.chase && v.inc !== undefined) this.chasers.push({ node, inc: v.inc });
    if (v.hazard) {
      const hz = new StandardMaterial(`hz-${this.hazards.length}`, this.scene);
      hz.diffuseColor = new Color3(1, 0.55, 0.05);
      hz.specularColor = Color3.Black();
      this.hazards.push(hz);
      for (const z of [L / 2 - 0.05, -L / 2 + 0.05])
        for (const sx of [-1, 1]) {
          const l = CreateBox("hzLight", { width: 0.3, height: 0.18, depth: 0.1 }, this.scene);
          l.position.set(sx * (W / 2 - 0.25), 0.75, z);
          l.material = hz;
          l.parent = node;
        }
    }
  }

  private person(p: CityPerson, i: number) {
    const look: PersonLook = {
      top: SHIRT[p.shirt] ?? SHIRT.gray,
      pants: [new Color3(0.15, 0.18, 0.3), new Color3(0.2, 0.2, 0.22), new Color3(0.32, 0.27, 0.2)][i % 3],
      skin: [new Color3(0.86, 0.68, 0.55), new Color3(0.78, 0.6, 0.47)][i % 2],
      hair: new Color3(0.08, 0.06, 0.05),
    };
    const person = new Person(this.scene, `cp${i}`, p.pose, look, HEAT_LAYER);
    person.root.parent = this.group ?? this.root;
    person.root.position = enu(p.x, p.y, (p.z ?? 0) + (p.pose === 0 ? 0 : 0.15));
    person.root.rotation.y = (p.heading * Math.PI) / 180;
    if (p.walkTo) this.walkers.push({ p: person, a: [p.x, p.y], b: p.walkTo, spd: 0.9 + (i % 5) * 0.08 });
    else this.idle.push(person);
  }

  /** 경로점 번호: 동그란 표. 멀리서도 보이게 화면에서 늘 같은 크기(setTime에서 거리만큼 키운다),
   * 색은 다음 경로점 초록·지난 경로점 회색·남은 경로점 파랑 */
  private badge(text: string, x: number, y: number, z: number) {
    const plane = CreatePlane(`wpNum-${text}`, { width: 1, height: 1 }, this.scene);
    plane.position = enu(x, y, z);
    plane.billboardMode = 7;
    plane.layerMask = OVERLAY_LAYER;
    plane.parent = this.root;
    const mats = ["rgba(20,60,110,0.9)", "rgba(20,150,60,0.95)", "rgba(110,110,110,0.75)"].map((fill, k) => {
      const tex = new DynamicTexture(`wpNumTex-${text}-${k}`, { width: 64, height: 64 }, this.scene, false);
      const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 64, 64);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(32, 32, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 36px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k === 2 ? "✓" : text, 32, 35);
      tex.update();
      tex.hasAlpha = true;
      const m = new StandardMaterial(`wpNumMat-${text}-${k}`, this.scene);
      m.diffuseTexture = tex;
      m.useAlphaFromDiffuseTexture = true;
      m.emissiveColor = new Color3(1, 1, 1);
      m.disableLighting = true;
      return m;
    });
    plane.material = mats[0];
    this.badges.push({ plane, mats });
  }

  private label(text: string, x: number, y: number, z: number): Mesh {
    const plane = CreatePlane(`lbl-${text}`, { width: 5, height: 1.2 }, this.scene);
    plane.position = enu(x, y, z);
    plane.billboardMode = 7;
    plane.layerMask = OVERLAY_LAYER;
    plane.parent = this.root;
    const tex = new DynamicTexture(`lblTex-${text}`, { width: 256, height: 64 }, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "rgba(20,24,28,0.75)";
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 30px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 128, 34);
    tex.update();
    tex.hasAlpha = true;
    const m = new StandardMaterial(`lblMat-${text}`, this.scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.emissiveColor = new Color3(1, 1, 1);
    m.disableLighting = true;
    plane.material = m;
    return plane;
  }

  /** 늦게 일어나는 상황: 임무 시간이 되면 보인다 */
  setMissionTime(t: number) {
    this.missionT = t;
    for (const c of this.chasers) {
      const p = this.map.pois[c.inc];
      const at = p?.path ? pathPos(p.path, p.speed ?? 0, Math.max(0, t - (p.t_start ?? 0))) : null;
      if (!at) continue;
      c.node.position = enu(at.x, at.y, 0);
      c.node.rotation.y = (at.heading * Math.PI) / 180;
    }
    for (const l of this.late) if (l.node.isEnabled() !== t >= l.t) l.node.setEnabled(t >= l.t);
  }

  /** 발견한 상황만 바깥 화면에 표시(order[k] = 발견한 순서 1, 2, …, 못 찾았으면 0) */
  setFound(order: number[]) {
    this.poiMarks.forEach((m, k) => {
      const n = order[k] ?? 0;
      m.disc.setEnabled(n > 0);
      // 리셋하면 발견 순서가 바뀔 수 있다: 번호가 달라지면 이름표를 다시 만든다
      if (m.label && m.n !== n) {
        m.label.material?.dispose(true, true);
        m.label.dispose();
        m.label = null;
      }
      if (n > 0 && !m.label) {
        const p = this.map.pois[k];
        m.label = this.label(`발견 ${n}`, p.pos[0], p.pos[1], 4);
      }
      m.n = n;
    });
  }

  /** 다니는 차 인스턴스를 교통 계산 위치로 */
  private placeCars() {
    const tr = this.traffic;
    if (!tr) return;
    tr.cars.forEach((c, i) => {
      const m = this.carMeshes[i];
      m.position = enu(c.x, c.y, 0);
      m.rotation.y = (c.heading * Math.PI) / 180;
    });
  }

  /** 걷는 사람(보도를 오감)·다니는 차·비상등 깜빡임 */
  setTime(t: number) {
    const dt = this.lastT < 0 ? 0 : t - this.lastT;
    this.lastT = t;
    if (dt > 0 && dt < 0.5 && this.traffic) {
      this.traffic.step(t, dt, this.missionT);
      this.placeCars();
    }
    this.updateSignals(t);
    for (const w of this.walkers) {
      const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1;
      const s = (t * w.spd) % (2 * L);
      const f = s < L ? s / L : 2 - s / L;
      w.p.root.position = enu(w.a[0] + (w.b[0] - w.a[0]) * f, w.a[1] + (w.b[1] - w.a[1]) * f, 0.15);
      w.p.root.rotation.y = Math.atan2(w.b[0] - w.a[0], w.b[1] - w.a[1]) + (s < L ? 0 : Math.PI);
      w.p.applyPose(t);
    }
    for (const p of this.idle) p.applyPose(t);
    this.sizeBadges();
    const on = Math.floor(t * 1.6) % 2 === 0;
    for (const m of this.hazards) m.emissiveColor = on ? new Color3(1, 0.55, 0.05) : Color3.Black();
  }

  setNext(i: number) {
    this.rings.forEach((r, k) => (r.material = k < i ? this.ringDone : k === i ? this.ringOn : this.ringOff));
    this.badges.forEach((b, k) => (b.plane.material = b.mats[k < i ? 2 : k === i ? 1 : 0]));
  }

  /** 경로점 번호 표: 지금 화면 카메라에서 늘 같은 크기로 보이게 */
  private sizeBadges() {
    const cam = this.scene.activeCamera;
    if (!cam) return;
    const c = cam.globalPosition;
    for (const b of this.badges) {
      const d = Vector3.Distance(c, b.plane.getAbsolutePosition());
      b.plane.scaling.setAll(Math.max(1.2, d * 0.045));
    }
  }

  setAim(p: [number, number] | null) {
    this.aim.setEnabled(!!p);
    if (p) this.aim.position = enu(p[0], p[1], 0.08);
  }

  dispose() {
    this.realView?.dispose();
    this.realView = null;
    this.root.dispose(false, true);
    // 한 번도 쓰이지 않은 재질은 메시와 함께 정리되지 않는다
    for (const m of [this.ringOn, this.ringOff, this.ringDone]) m.dispose();
    for (const b of this.badges)
      for (const m of b.mats) {
        m.diffuseTexture?.dispose();
        m.dispose();
      }
    this.badges = [];
    for (const t of this.nightTex.values()) t.dispose();
    this.nightTex.clear();
    this.rings = [];
    this.walkers = [];
    this.idle = [];
  }
}

/** 시가지 도로망(교차로 줄·칸에서 남북·동서 길 위치·폭·차로 수) */
function netOf(map: CityMap): TrafficNet {
  const c = map.city;
  const uniq = (vals: [number, number][]) =>
    [...new Map(vals.map(([at, w]) => [Math.round(at * 10), { at, width: w }])).values()].sort((a, b) => a.at - b.at);
  const ns = uniq(c.junctions.map(([x, , w]) => [x, w])).map((r) => ({ ...r, lanes: r.width > 12 ? 2 : 1 }));
  const ew = uniq(c.junctions.map(([, y, , d]) => [y, d])).map((r) => ({ ...r, lanes: r.width > 15 ? 3 : 1 }));
  let x0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const st of c.streets) {
    const [cx, cy, w, d] = st.rect;
    if (st.dir === "ew") {
      x0 = Math.min(x0, cx - w / 2);
      x1 = Math.max(x1, cx + w / 2);
    } else y1 = Math.max(y1, cy + d / 2);
  }
  return { ns, ew, x0, x1, y1 };
}

/** 차로를 막는 장애물: 사건 차량(사고·정차)·잔해·삼각대. 늦게 일어나는 상황이면 그 시각부터 */
function obstaclesOf(map: CityMap): Obstacle[] {
  const from = (inc?: number) => (inc === undefined ? 0 : (map.pois[inc]?.t_start ?? 0));
  const out: Obstacle[] = [];
  for (const v of map.vehicles) {
    if (v.drive || v.chase) continue;
    // 이면도로 가장자리 주차(simple)는 차로 밖: 다니는 차는 가운데선 쪽으로 비켜 난다(traffic.ts lanePos)
    if (v.simple) continue;
    // 사건 차량·고장 차 뒤 줄 선 차·불법 주차 차: 다니는 차가 멈추거나 옆 차로로 비켜 간다
    const incident = v.inc !== undefined || v.tilt !== undefined || !!v.hazard;
    const r = v.kind === "bus" ? 5.5 : v.kind === "truck" ? 3.5 : incident ? 2.4 : 2.0;
    out.push({ x: v.x, y: v.y, r, from: from(v.inc) });
  }
  for (const p of map.city.props)
    if (p.kind === "debris" || p.kind === "triangle") out.push({ x: p.x, y: p.y, r: 1.0, from: from(p.inc) });
  // 차도 위 사람: 차가 멈추거나 비켜 간다
  for (const p of map.city.persons) if (p.road) out.push({ x: p.x, y: p.y, r: 1.2, from: from(p.inc) });
  return out;
}

/** 지도마다 같은 교통이 나오게(건물 배치로 만든 수) */
function seedOf(map: CityMap) {
  let h = 2166136261;
  for (const [x, y] of map.buildings) h = Math.imul(h ^ Math.round(x * 10 + y * 7), 16777619);
  return h >>> 0;
}
