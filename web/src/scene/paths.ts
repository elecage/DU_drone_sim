// 기준 경로(노란 선)·허용 범위(반투명 띠/원통)·실제 비행 궤적·데모 목표점.
// 경로 높이는 스키드 고도이므로 기체 중심 높이(스키드 높이만큼 위)로 올려 그린다.
import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { REF_STRIDE, type CourseSegment } from "../sim/protocol";
import { enu } from "./course";

/** 색: 기준 = 노랑, 내 비행 = 파랑, 데모 = 보라 / 편차: 허용 이내 초록, 1~2m 노랑, 2m 넘음 빨강 */
export const COLORS = {
  reference: "#f2c230",
  mine: "#338ced",
  demo: "#9887ef",
  good: "#0aac23",
  warning: "#fbb315",
  critical: "#dc3c3d",
};

const TRAIL_CHUNK = 200;
const TRAIL_MIN_STEP_M = 0.08;

class Trail {
  private chunks: LinesMesh[] = [];
  private current: Vector3[] = [];
  private currentMesh: LinesMesh | null = null;
  private last: Vector3 | null = null;
  constructor(
    private scene: Scene,
    private color: Color3,
  ) {}

  push(p: Vector3) {
    if (this.last && Vector3.Distance(this.last, p) < TRAIL_MIN_STEP_M) return;
    this.last = p.clone();
    this.current.push(p.clone());
    this.currentMesh?.dispose();
    this.currentMesh = null;
    if (this.current.length >= 2) {
      this.currentMesh = this.line(this.current);
      if (this.current.length >= TRAIL_CHUNK) {
        this.chunks.push(this.currentMesh);
        this.currentMesh = null;
        this.current = [this.current[this.current.length - 1]];
      }
    }
  }

  setVisible(v: boolean) {
    for (const c of this.chunks) c.isVisible = v;
    if (this.currentMesh) this.currentMesh.isVisible = v;
  }

  clear() {
    for (const c of this.chunks) c.dispose();
    this.currentMesh?.dispose();
    this.chunks = [];
    this.current = [];
    this.currentMesh = null;
    this.last = null;
  }

  private line(points: Vector3[]) {
    const l = CreateLines("trail", { points }, this.scene);
    l.color = this.color;
    l.isPickable = false;
    return l;
  }
}

export class PathOverlay {
  /** 기준 경로 선과 허용 범위(띠·원통)는 따로 켜고 끈다. 시험 코스용과 회차 데모용을 따로 둔다 */
  private refRoot: TransformNode;
  private zoneRoot: TransformNode;
  private examRef: TransformNode;
  private examZone: TransformNode;
  private examPath: Float32Array = new Float32Array();
  private lessonRef: TransformNode | null = null;
  private lessonZone: TransformNode | null = null;
  private refVisible = true;
  private zonesVisible = true;
  private tol = { radius: 1, band: 0.5 };
  private mine: Trail;
  private demo: Trail;
  private analyzed: LinesMesh | null = null;
  private ghost: Mesh;
  /** 가이드 비행의 다음 목표(기둥 + 고리), 상태에 따라 색이 바뀐다 */
  private target: { root: TransformNode; ring: Mesh; beam: Mesh; mat: StandardMaterial } | null = null;
  private refPath: Float32Array = new Float32Array();
  private trailVisible = true;

  constructor(
    private scene: Scene,
    private skidHeight: number,
  ) {
    this.examRef = new TransformNode("reference", scene);
    this.examZone = new TransformNode("toleranceZones", scene);
    this.refRoot = this.examRef;
    this.zoneRoot = this.examZone;
    this.mine = new Trail(scene, Color3.FromHexString(COLORS.mine));
    this.demo = new Trail(scene, Color3.FromHexString(COLORS.demo));
    this.ghost = CreateSphere("demoTarget", { diameter: 0.35, segments: 12 }, scene);
    const gm = new StandardMaterial("demoTargetMat", scene);
    gm.emissiveColor = Color3.FromHexString(COLORS.reference);
    gm.disableLighting = true;
    gm.alpha = 0.55;
    this.ghost.material = gm;
    this.ghost.isVisible = false;
    this.ghost.isPickable = false;
  }

  /** 시험 코스 기준 경로와 허용 범위를 만든다(시작할 때 한 번) */
  setReference(path: Float32Array, segments: CourseSegment[], radius: number, band: number) {
    this.tol = { radius, band };
    this.examPath = path;
    this.refPath = path;
    this.build(path, segments, radius, band, this.examRef, this.examZone);
  }

  /** 가이드 비행 목표 표시. pos = [x, y, 스키드 고도], null이면 숨김 */
  setGuideTarget(pos: [number, number, number] | null, status: "ok" | "warn" | "bad" = "ok") {
    if (!pos) {
      this.target?.root.setEnabled(false);
      return;
    }
    if (!this.target) {
      const root = new TransformNode("guideTarget", this.scene);
      const mat = new StandardMaterial("guideTargetMat", this.scene);
      mat.disableLighting = true;
      mat.alpha = 0.55;
      const ring = CreateTorus("guideRing", { diameter: 1.4, thickness: 0.06, tessellation: 40 }, this.scene);
      ring.material = mat;
      ring.parent = root;
      ring.isPickable = false;
      const beam = CreateCylinder("guideBeam", { diameter: 0.05, height: 1 }, this.scene);
      beam.material = mat;
      beam.parent = root;
      beam.isPickable = false;
      this.target = { root, ring, beam, mat };
    }
    const t = this.target;
    t.root.setEnabled(true);
    const z = pos[2] + this.skidHeight;
    t.ring.position = enu(pos[0], pos[1], z);
    // 땅에서 목표 높이까지 세운 기둥: 멀리서도 어디로 가야 하는지 보인다
    const h = Math.max(0.3, z);
    t.beam.scaling.y = h;
    t.beam.position = enu(pos[0], pos[1], h / 2);
    t.mat.emissiveColor = Color3.FromHexString(status === "ok" ? "#3fd46a" : status === "warn" ? "#f0c232" : "#ff5a4f");
  }

  /** 코스 방향이 바뀌어 시험 코스 기준 경로·허용 범위를 다시 만든다 */
  replaceReference(path: Float32Array, segments: CourseSegment[]) {
    for (const n of [this.examRef, this.examZone]) for (const c of n.getChildren()) c.dispose(false, true);
    this.examPath = path;
    if (!this.lessonRef) this.refPath = path;
    this.build(path, segments, this.tol.radius, this.tol.band, this.examRef, this.examZone);
    this.applyVisibility();
    if (this.lessonRef) {
      this.examRef.setEnabled(false);
      this.examZone.setEnabled(false);
    }
  }

  /** 회차 데모 중: 그 회차 경로만 보이게 바꾼다 */
  showLesson(path: Float32Array, segments: CourseSegment[]) {
    this.clearLesson();
    this.lessonRef = new TransformNode("lessonReference", this.scene);
    this.lessonZone = new TransformNode("lessonZones", this.scene);
    this.build(path, segments, this.tol.radius, this.tol.band, this.lessonRef, this.lessonZone);
    this.examRef.setEnabled(false);
    this.examZone.setEnabled(false);
    this.refRoot = this.lessonRef;
    this.zoneRoot = this.lessonZone;
    this.refPath = path;
    this.applyVisibility();
  }

  /** 시험 코스 경로로 되돌린다 */
  clearLesson() {
    this.lessonRef?.dispose(false, true);
    this.lessonZone?.dispose(false, true);
    this.lessonRef = this.lessonZone = null;
    this.refRoot = this.examRef;
    this.zoneRoot = this.examZone;
    this.refPath = this.examPath;
    this.applyVisibility();
  }

  private applyVisibility() {
    this.refRoot.setEnabled(this.refVisible);
    this.zoneRoot.setEnabled(this.zonesVisible);
  }

  private build(
    path: Float32Array,
    segments: CourseSegment[],
    radius: number,
    band: number,
    refRoot: TransformNode,
    zoneRoot: TransformNode,
  ) {
    const n = path.length / REF_STRIDE;
    const at = (i: number) =>
      enu(path[i * REF_STRIDE + 1], path[i * REF_STRIDE + 2], path[i * REF_STRIDE + 3] + this.skidHeight);
    const pts: Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const p = at(i);
      if (pts.length === 0 || Vector3.Distance(pts[pts.length - 1], p) > 0.05) pts.push(p);
    }
    const line = CreateLines("refLine", { points: pts }, this.scene);
    line.color = Color3.FromHexString(COLORS.reference);
    line.parent = refRoot;
    line.isPickable = false;

    const corridor = new StandardMaterial("corridorMat", this.scene);
    corridor.diffuseColor = Color3.FromHexString(COLORS.reference);
    corridor.emissiveColor = corridor.diffuseColor.scale(0.4);
    corridor.alpha = 0.09;
    corridor.backFaceCulling = false;
    corridor.specularColor = Color3.Black();

    // 판정 구간: 이동은 폭 ±radius 띠, 정지는 반경 radius·높이 ±band 원통
    const holds = new Map<string, Vector3>();
    let left: Vector3[] = [];
    let right: Vector3[] = [];
    const flush = () => {
      if (left.length >= 2) {
        const r = CreateRibbon("corridor", { pathArray: [left, right], sideOrientation: Mesh.DOUBLESIDE }, this.scene);
        r.material = corridor;
        r.parent = zoneRoot;
        r.isPickable = false;
      }
      left = [];
      right = [];
    };
    let prev: Vector3 | null = null;
    for (let i = 0; i < n; i++) {
      const seg = segments[path[i * REF_STRIDE + 5]];
      const p = at(i);
      const moving = prev && Vector3.Distance(prev, p) > 1e-3;
      if (!seg?.scored || path[i * REF_STRIDE + 3] < 0.3) {
        flush();
        prev = p;
        continue;
      }
      if (!moving) {
        const key = `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`;
        if (!holds.has(key)) holds.set(key, p);
        prev = p;
        continue;
      }
      const d = p.subtract(prev!);
      d.y = 0;
      if (d.length() < 1e-4) {
        flush(); // 수직 이동
        prev = p;
        continue;
      }
      d.normalize();
      const side = new Vector3(d.z, 0, -d.x).scale(radius);
      left.push(p.add(side));
      right.push(p.subtract(side));
      prev = p;
    }
    flush();
    // 정지 구간: 아주 옅은 원통 + 위·아래 테두리 고리(고도 허용 범위)
    const rim = new StandardMaterial("holdRimMat", this.scene);
    rim.emissiveColor = Color3.FromHexString(COLORS.reference);
    rim.disableLighting = true;
    rim.alpha = 0.6;
    for (const p of holds.values()) {
      const c = CreateCylinder(
        "holdZone",
        { diameter: radius * 2, height: band * 2, tessellation: 32, cap: Mesh.NO_CAP },
        this.scene,
      );
      c.position = p;
      c.material = corridor;
      c.parent = zoneRoot;
      c.isPickable = false;
      for (const dz of [-band, band]) {
        const ring = CreateTorus("holdRim", { diameter: radius * 2, thickness: 0.025, tessellation: 40 }, this.scene);
        ring.position = p.add(new Vector3(0, dz, 0));
        ring.material = rim;
        ring.parent = zoneRoot;
        ring.isPickable = false;
      }
    }
  }

  setReferenceVisible(v: boolean) {
    this.refVisible = v;
    this.refRoot.setEnabled(v);
  }

  /** 허용 범위(이동 구간 띠, 정지비행 원통) */
  setZonesVisible(v: boolean) {
    this.zonesVisible = v;
    this.zoneRoot.setEnabled(v);
  }

  setTrailVisible(v: boolean) {
    this.trailVisible = v;
    this.mine.setVisible(v);
    this.demo.setVisible(v);
    if (this.analyzed) this.analyzed.isVisible = v;
  }

  /** 매 프레임: 기체 중심 위치(ENU)를 궤적에 더하고, 데모 중이면 목표점을 보여준다 */
  update(x: number, y: number, z: number, airborne: boolean, demoT: number) {
    const demo = demoT >= 0;
    if (airborne) (demo ? this.demo : this.mine).push(enu(x, y, z));
    this.ghost.isVisible = demo && this.refPath.length > 0;
    if (this.ghost.isVisible) {
      const n = this.refPath.length / REF_STRIDE;
      const i = Math.min(n - 1, Math.max(0, Math.round(demoT / 0.1)));
      const o = i * REF_STRIDE;
      this.ghost.position = enu(this.refPath[o + 1], this.refPath[o + 2], this.refPath[o + 3] + this.skidHeight);
    }
    if (!this.trailVisible) {
      this.mine.setVisible(false);
      this.demo.setVisible(false);
    }
  }

  clearTrails() {
    this.mine.clear();
    this.demo.clear();
    this.analyzed?.dispose();
    this.analyzed = null;
  }

  /**
   * 기록 분석 결과로 궤적을 편차 색으로 다시 그린다.
   * `data`: 기록(f32, stride), `perSample`: [기준점, 수평 편차, 고도 편차] × 표본
   */
  showAnalyzed(data: Float32Array, stride: number, perSample: Float32Array, radius: number, band: number) {
    this.clearTrails();
    const pts: Vector3[] = [];
    const cols: Color4[] = [];
    const good = Color4.FromHexString(COLORS.good + "ff");
    const warn = Color4.FromHexString(COLORS.warning + "ff");
    const crit = Color4.FromHexString(COLORS.critical + "ff");
    const ground = new Color4(0.7, 0.7, 0.7, 1);
    const n = Math.min(data.length / stride, perSample.length / 3);
    for (let i = 0; i < n; i++) {
      const o = i * stride;
      const p = enu(data[o + 1], data[o + 2], data[o + 8] + this.skidHeight);
      if (pts.length && Vector3.Distance(pts[pts.length - 1], p) < 0.03) continue;
      const ref = perSample[i * 3];
      const h = perSample[i * 3 + 1];
      const v = perSample[i * 3 + 2];
      pts.push(p);
      cols.push(ref < 0 ? ground : h <= radius && v <= band ? good : h <= 2 * radius ? warn : crit);
    }
    if (pts.length < 2) return;
    this.analyzed = CreateLines("analyzedTrail", { points: pts, colors: cols }, this.scene);
    this.analyzed.isPickable = false;
    this.analyzed.isVisible = this.trailVisible;
  }
}
