// 1종 방제용 헥사콥터 3D 모델. 치수는 기체 설정 JSON(팔 길이·프로펠러 지름·스키드 높이·로터 높이)과
// 시뮬레이터가 알려 주는 모터 배치를 그대로 쓴다. 기체 제원을 바꾸면 모양도 따라 바뀐다.
//
// Babylon 기체 좌표: x 오른쪽, y 위, z 앞(기수). 원점 = 질량 중심.
// 스키드 바닥 = -skid_height_m, 프로펠러 회전면 = +rotor_height_m.
import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { CreateTube } from "@babylonjs/core/Meshes/Builders/tubeBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { AirframeInfo } from "../sim/protocol";

interface Rotor {
  /** 프로펠러(허브·날개)와 모터 벨이 함께 도는 노드 */
  spin: TransformNode;
  blades: Mesh[];
  blur: Mesh;
  /** +1 = 위에서 볼 때 시계 방향 */
  dir: number;
  angle: number;
  broken: boolean;
}

/** 이보다 빠르면 날개 대신 회전 원판(잔상)이 보인다 */
const BLUR_START_RPM = 250;
const BLUR_FULL_RPM = 1800;
/** 화면에 보이는 최대 회전 속도(rev/s). 실제 rpm(초당 수십 바퀴)을 그대로 그리면 프레임마다 날개가 튀어 보인다. */
const MAX_VISIBLE_REV_S = 6;

export class DroneModel {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[] = [];
  private rotors: Rotor[] = [];
  private navLights: Mesh[] = [];
  private blink = 0;
  /** 점검 연습용 이상: 바꾼 메시의 원래 자세를 기억했다가 되돌린다 */
  private defectUndo: (() => void)[] = [];

  constructor(
    private scene: Scene,
    a: AirframeInfo,
    layout: number[],
  ) {
    this.root = new TransformNode("drone", scene);
    const skidH = a.skid_height_m;
    const rotorH = a.rotor_height_m;
    const propR = a.rotors.prop_diameter_m / 2;
    const blades = a.rotors.blades;

    const carbon = this.mat("carbon", new Color3(0.07, 0.07, 0.08), 0.25);
    const shell = this.mat("shell", new Color3(0.93, 0.94, 0.95), 0.5);
    // 포인트 색: 동서울대학교 청록(특정 제품의 도색을 따르지 않는다)
    const accent = this.mat("accent", new Color3(0.0, 0.39, 0.46), 0.3);
    const alu = this.mat("alu", new Color3(0.62, 0.64, 0.67), 0.8);
    const darkGray = this.mat("dark", new Color3(0.18, 0.19, 0.2), 0.3);
    const tankMat = this.mat("tank", new Color3(0.92, 0.93, 0.92), 0.2);
    tankMat.alpha = 0.93;
    const motorMat = this.mat("motor", new Color3(0.1, 0.1, 0.11), 0.9);
    const bellMat = this.mat("bell", new Color3(0.7, 0.72, 0.75), 1.0);
    const propMat = this.mat("prop", new Color3(0.08, 0.08, 0.09), 0.4);
    propMat.backFaceCulling = false;

    // ── 중앙 프레임: 위·아래 카본 판 + 흰색 덮개(캐노피)
    const plateR = 0.24;
    for (const [y, name] of [
      [0.045, "plateTop"],
      [-0.035, "plateBottom"],
    ] as const) {
      const p = CreateCylinder(name, { diameter: plateR * 2, height: 0.008, tessellation: 6 }, scene);
      p.rotation.y = Math.PI / 6;
      p.position.y = y;
      this.add(p, carbon);
    }
    const canopy = CreateSphere("canopy", { diameter: 1, segments: 24, slice: 0.5 }, scene);
    canopy.scaling.set(0.44, 0.26, 0.6);
    canopy.position.y = 0.045;
    this.add(canopy, shell);
    // 동서울대학교 엠블럼: 캐노피 앞 비탈·약통 양옆
    const emblem = this.emblemMat();
    const top = CreateGround("emblemTop", { width: 0.15, height: 0.15 }, scene);
    top.rotation.x = 0.29; // 캐노피 앞 비탈을 따라
    top.position.set(0, 0.158, 0.17);
    this.add(top, emblem);
    for (const side of [-1, 1]) {
      const d = CreatePlane(`emblemTank${side}`, { size: 0.17 }, scene);
      d.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      d.position.set(side * 0.147, -0.17, 0);
      this.add(d, emblem);
    }
    // 기수 쪽 청록 띠와 전방 카메라
    const stripe = CreateBox("stripe", { width: 0.3, height: 0.012, depth: 0.08 }, scene);
    stripe.position.set(0, 0.168, 0.05);
    stripe.rotation.x = -0.35;
    this.add(stripe, accent);
    const cam = CreateBox("fpvCam", { width: 0.06, height: 0.045, depth: 0.04 }, scene);
    cam.position.set(0, 0.08, 0.3);
    this.add(cam, darkGray);
    const lens = CreateCylinder("lens", { diameter: 0.03, height: 0.015 }, scene);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.08, 0.322);
    this.add(lens, this.mat("lensGlass", new Color3(0.05, 0.1, 0.2), 1.0));

    // 배터리(위에서 꽂는 방식) + 손잡이
    const batt = CreateBox("battery", { width: 0.2, height: 0.12, depth: 0.22 }, scene);
    batt.position.set(0, 0.17, -0.1);
    this.add(batt, darkGray);
    const battLabel = CreateBox("battLabel", { width: 0.202, height: 0.03, depth: 0.15 }, scene);
    battLabel.position.set(0, 0.18, -0.1);
    this.add(battLabel, accent);
    const handle = CreateTube(
      "battHandle",
      {
        path: [
          new Vector3(0, 0.23, -0.17),
          new Vector3(0, 0.27, -0.14),
          new Vector3(0, 0.27, -0.06),
          new Vector3(0, 0.23, -0.03),
        ],
        radius: 0.008,
        tessellation: 8,
      },
      scene,
    );
    this.add(handle, carbon);

    // RTK 이중 안테나(뒤쪽 마스트 두 개)
    for (const x of [-0.13, 0.13]) {
      const mast = CreateCylinder(`gpsMast${x}`, { diameter: 0.012, height: 0.12 }, scene);
      mast.position.set(x, 0.12, -0.22);
      this.add(mast, carbon);
      const puck = CreateCylinder(`gpsPuck${x}`, { diameterTop: 0.05, diameterBottom: 0.08, height: 0.025 }, scene);
      puck.position.set(x, 0.19, -0.22);
      this.add(puck, shell);
    }

    // ── 약제 탱크(10L급) + 뚜껑 + 펌프 + 지형 추종 레이더
    const tank = CreateCylinder("tank", { diameter: 0.34, height: 0.26, tessellation: 32 }, scene);
    tank.scaling.x = 0.85;
    tank.position.y = -0.18;
    this.add(tank, tankMat);
    const tankBottom = CreateSphere("tankBottom", { diameter: 0.34, slice: 0.5, segments: 16 }, scene);
    tankBottom.scaling.set(0.85, 0.35, 1);
    tankBottom.rotation.x = Math.PI;
    tankBottom.position.y = -0.31;
    this.add(tankBottom, tankMat);
    const cap = CreateCylinder("tankCap", { diameter: 0.08, height: 0.03 }, scene);
    cap.position.set(0, -0.04, 0.1);
    this.add(cap, accent);
    const pump = CreateBox("pump", { width: 0.09, height: 0.06, depth: 0.08 }, scene);
    pump.position.set(0, -0.39, -0.05);
    this.add(pump, darkGray);
    const radar = CreateBox("radar", { width: 0.12, height: 0.05, depth: 0.08 }, scene);
    radar.position.set(0, -0.34, 0.2);
    radar.rotation.x = 0.4;
    this.add(radar, darkGray);

    // ── 착륙 장치: 좌우 각 2개의 다리 + 수평 스키드 + 가로 보강대
    const skidY = -skidH + 0.015;
    const skidX = 0.36;
    const skidLen = 0.82;
    for (const side of [-1, 1]) {
      for (const z of [-0.2, 0.2]) {
        const leg = CreateTube(
          `leg${side}${z}`,
          {
            path: [
              new Vector3(side * 0.15, -0.04, z * 0.8),
              new Vector3(side * 0.24, -0.25, z),
              new Vector3(side * skidX, skidY, z),
            ],
            radius: 0.014,
            tessellation: 10,
          },
          scene,
        );
        this.add(leg, carbon);
        const foot = CreateCylinder(`foot${side}${z}`, { diameter: 0.045, height: 0.05 }, scene);
        foot.position.set(side * skidX, skidY + 0.02, z);
        this.add(foot, alu);
      }
      const skid = CreateCylinder(`skid${side}`, { diameter: 0.028, height: skidLen }, scene);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(side * skidX, skidY, 0);
      this.add(skid, carbon);
      for (const z of [-skidLen / 2, skidLen / 2]) {
        const capEnd = CreateSphere(`skidCap${side}${z}`, { diameter: 0.034, segments: 8 }, scene);
        capEnd.position.set(side * skidX, skidY, z);
        this.add(capEnd, darkGray);
      }
    }
    for (const z of [-0.2, 0.2]) {
      const brace = CreateCylinder(`brace${z}`, { diameter: 0.016, height: 0.5 }, scene);
      brace.rotation.z = Math.PI / 2;
      brace.position.set(0, -0.25, z);
      this.add(brace, carbon);
    }

    // ── 팔·모터·프로펠러·분사 노즐
    const n = layout.length / 3;
    const armY = 0.01;
    for (let i = 0; i < n; i++) {
      const mx = layout[i * 3];
      const mz = layout[i * 3 + 1];
      const cw = layout[i * 3 + 2] > 0.5;
      const r = Math.hypot(mx, mz);
      const dir = new Vector3(mx / r, 0, mz / r);
      const az = Math.atan2(mx, mz);

      // 카본 팔(접이식 관절 포함)
      const armStart = plateR * 0.85;
      const armLen = r - armStart;
      const arm = CreateCylinder(`arm${i}`, { diameter: 0.04, height: armLen, tessellation: 16 }, scene);
      arm.rotation.set(Math.PI / 2, az, 0);
      arm.position = dir.scale(armStart + armLen / 2).add(new Vector3(0, armY, 0));
      this.add(arm, carbon);
      const joint = CreateBox(`joint${i}`, { width: 0.07, height: 0.06, depth: 0.09 }, scene);
      joint.rotation.y = az;
      joint.position = dir.scale(plateR + 0.04).add(new Vector3(0, armY, 0));
      this.add(joint, accent);
      const clamp = CreateBox(`clamp${i}`, { width: 0.07, height: 0.05, depth: 0.12 }, scene);
      clamp.rotation.y = az;
      clamp.position = dir.scale(r - 0.03).add(new Vector3(0, armY, 0));
      this.add(clamp, alu);

      // 모터: 고정자 받침 + 회전하는 벨
      const motorBaseH = rotorH - armY - 0.06;
      const motorBase = CreateCylinder(`motorBase${i}`, { diameter: 0.1, height: motorBaseH, tessellation: 24 }, scene);
      motorBase.position.set(mx, armY + 0.02 + motorBaseH / 2, mz);
      this.add(motorBase, motorMat);

      const spin = new TransformNode(`spin${i}`, scene);
      spin.parent = this.root;
      spin.position.set(mx, rotorH, mz);
      const bell = CreateCylinder(`bell${i}`, { diameter: 0.11, height: 0.035, tessellation: 24 }, scene);
      bell.position.y = -0.025;
      this.add(bell, bellMat, spin);
      const bellStripe = CreateBox(`bellMark${i}`, { width: 0.112, height: 0.01, depth: 0.012 }, scene);
      bellStripe.position.y = -0.02;
      this.add(bellStripe, accent, spin);
      const hub = CreateCylinder(`hub${i}`, { diameter: 0.06, height: 0.025 }, scene);
      this.add(hub, alu, spin);
      const spinner = CreateSphere(`spinner${i}`, { diameter: 0.04, slice: 0.5, segments: 8 }, scene);
      spinner.position.y = 0.012;
      this.add(spinner, alu, spin);

      const bladeMeshes: Mesh[] = [];
      for (let b = 0; b < blades; b++) {
        const blade = this.blade(`blade${i}-${b}`, propR, cw);
        blade.rotation.y = (b * 2 * Math.PI) / blades;
        this.add(blade, propMat, spin);
        bladeMeshes.push(blade);
      }
      const blur = CreateDisc(`blur${i}`, { radius: propR, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE }, scene);
      blur.rotation.x = Math.PI / 2;
      blur.position.set(mx, rotorH + 0.004, mz);
      this.add(blur, this.blurMaterial());
      blur.visibility = 0;
      blur.isPickable = false;

      // 분사 노즐: 모터 아래로 내려온 배관 끝
      const pipe = CreateCylinder(`nozzlePipe${i}`, { diameter: 0.014, height: 0.16 }, scene);
      pipe.position.set(mx, armY - 0.08, mz);
      this.add(pipe, darkGray);
      const nozzle = CreateCylinder(`nozzle${i}`, { diameterTop: 0.03, diameterBottom: 0.012, height: 0.035 }, scene);
      nozzle.position.set(mx, armY - 0.175, mz);
      this.add(nozzle, accent);

      // 항법등: 앞쪽 팔은 빨강, 뒤쪽 팔은 초록
      const front = mz > 0.05;
      const rear = mz < -0.05;
      if (front || rear) {
        const led = CreateSphere(`led${i}`, { diameter: 0.035, segments: 8 }, scene);
        led.position.set(mx, armY - 0.035, mz);
        const c = front ? new Color3(1, 0.1, 0.08) : new Color3(0.1, 1, 0.25);
        const m = this.mat(`ledMat${i}`, c, 0);
        m.emissiveColor = c;
        m.disableLighting = true;
        this.add(led, m);
        this.navLights.push(led);
      }

      this.rotors.push({
        spin,
        blades: bladeMeshes,
        blur,
        dir: cw ? 1 : -1,
        angle: Math.random() * Math.PI * 2,
        broken: false,
      });
    }
  }

  /** 모터 rpm에 맞춰 프로펠러를 돌린다. `health`가 0.5 미만인 프로펠러는 부러진 토막으로 그린다 */
  update(rpm: ArrayLike<number>, armed: boolean, dt: number, health?: ArrayLike<number>) {
    this.rotors.forEach((r, i) => {
      const broken = (health?.[i] ?? 1) < 0.5;
      if (broken !== r.broken) {
        r.broken = broken;
        r.blades.forEach((b, k) => {
          // 날개마다 부러진 길이가 조금씩 다르다
          b.scaling.x = broken ? 0.22 + 0.12 * ((k * 0.37 + i * 0.21) % 1) : 1;
        });
      }
      const w = Math.max(0, rpm[i] ?? 0);
      const rev = Math.min(w / 60, MAX_VISIBLE_REV_S);
      r.angle = (r.angle + r.dir * rev * 2 * Math.PI * dt) % (2 * Math.PI);
      r.spin.rotation.y = r.angle;
      const k = broken ? 0 : Math.min(1, Math.max(0, (w - BLUR_START_RPM) / (BLUR_FULL_RPM - BLUR_START_RPM)));
      for (const b of r.blades) b.visibility = 1 - 0.85 * k;
      // 회전 원판은 rpm이 높을수록 진해진다(모터마다 다른 추력이 눈에 보인다)
      r.blur.visibility = k * (0.35 + 0.25 * Math.min(1, w / 4500));
    });
    // 시동 중이면 항법등이 깜빡인다
    this.blink += dt;
    const on = !armed || this.blink % 1 < 0.6;
    for (const l of this.navLights) l.visibility = on ? 1 : 0.15;
  }

  /**
   * 비행 전 점검 연습용 이상을 모양으로 보여 준다(비행 물리에는 영향 없음). null이면 정상으로 되돌린다.
   * kind: prop-tip · prop-loose(로터 i) · battery-unseated · tank-cap · gps-tilt · skid-bent
   */
  setDefect(kind: string | null, rotor = 0) {
    for (const undo of this.defectUndo.splice(0).reverse()) undo();
    if (!kind) return;
    const byName = (n: string) => this.meshes.find((m) => m.name === n);
    const move = (n: string, f: (m: AbstractMesh) => void) => {
      const m = byName(n);
      if (!m) return;
      const pos = m.position.clone();
      const rot = m.rotation.clone();
      const scl = m.scaling.clone();
      f(m);
      this.defectUndo.push(() => {
        m.position.copyFrom(pos);
        m.rotation.copyFrom(rot);
        m.scaling.copyFrom(scl);
      });
    };
    const r = this.rotors[rotor];
    switch (kind) {
      case "prop-tip": // 날개 하나의 끝이 떨어져 나감
        if (r) {
          const b = r.blades[0];
          if (!r.broken) b.scaling.x = 0.72;
          // 그사이 추락으로 부러졌으면 부러진 모양을 그대로 둔다(되돌리면 멀쩡해 보임)
          this.defectUndo.push(() => {
            if (!r.broken) b.scaling.x = 1;
          });
        }
        break;
      case "prop-loose": // 프로펠러·벨이 축에서 기울어짐
        if (r) {
          const z = r.spin.rotation.z;
          r.spin.rotation.z = 0.16;
          this.defectUndo.push(() => (r.spin.rotation.z = z));
        }
        break;
      case "battery-unseated": // 슬롯에서 덜 꽂혀 떠 있고 기울어짐
        for (const n of ["battery", "battLabel", "battHandle"])
          move(n, (m) => {
            m.position.y += 0.06;
            m.rotation.z += 0.12;
          });
        break;
      case "tank-cap": {
        // 뚜껑이 열려 끈에 매달린 채 탱크 앞면에 늘어져 있고, 약제가 흘러내린 자국이 있다.
        // 뚜껑 자리는 몸체 아래라 잘 안 보이므로 탱크 앞면(점검할 때 보는 쪽)에 드러나게 둔다
        move("tankCap", (m) => {
          m.position.set(-0.06, -0.12, 0.19);
          m.rotation.set(Math.PI / 2 - 0.25, 0, 0.35);
        });
        const strap = CreateTube(
          "tankCapStrap",
          {
            path: [new Vector3(0, -0.04, 0.12), new Vector3(-0.03, -0.055, 0.185), new Vector3(-0.055, -0.1, 0.2)],
            radius: 0.005,
            tessellation: 6,
          },
          this.scene,
        );
        strap.parent = this.root;
        strap.material = this.mat("tankCapStrap", new Color3(0.12, 0.12, 0.12), 0.2);
        const spill = CreateCylinder(
          "tankSpill",
          { diameterTop: 0.05, diameterBottom: 0.025, height: 0.2, tessellation: 12 },
          this.scene,
        );
        spill.scaling.z = 0.12; // 탱크 겉면을 따라 흐른 얇은 자국
        spill.position.set(0.03, -0.16, 0.17);
        spill.parent = this.root;
        const wet = this.mat("tankSpill", new Color3(0.35, 0.75, 0.35), 1);
        wet.alpha = 0.85;
        wet.emissiveColor = new Color3(0.05, 0.18, 0.05);
        spill.material = wet;
        for (const m of [strap, spill]) this.meshes.push(m);
        this.defectUndo.push(() => {
          for (const m of [strap, spill]) {
            this.meshes.splice(this.meshes.indexOf(m), 1);
            m.material?.dispose();
            m.dispose();
          }
        });
        break;
      }
      case "gps-tilt": // 왼쪽 안테나가 기울어짐
        move("gpsPuck-0.13", (m) => {
          m.rotation.z = 0.7;
          m.position.x -= 0.03;
          m.position.y -= 0.02;
        });
        move("gpsMast-0.13", (m) => (m.rotation.z = 0.35));
        break;
      case "skid-bent": // 오른쪽 스키드가 휨
        move("skid1", (m) => {
          m.rotation.x += 0.14; // 앞쪽이 들리고 뒤쪽이 내려앉음
          m.position.y += 0.025;
        });
        break;
    }
  }

  /** 로터 i가 위에서 볼 때 시계 방향(CW)인지 */
  rotorClockwise(i: number): boolean | null {
    const r = this.rotors[i];
    return r ? r.dir > 0 : null;
  }

  /** 프로펠러 허브의 월드 위치: 파편이 튀어 나오는 곳 */
  rotorWorld(i: number): Vector3 | null {
    const r = this.rotors[i];
    return r ? r.spin.getAbsolutePosition().clone() : null;
  }

  /** 날개 한 장: 뿌리에서 끝으로 갈수록 좁아지고 비틀림각이 줄어든다(실제 프로펠러 평면형) */
  private blade(name: string, R: number, cw: boolean): Mesh {
    const root = 0.035;
    const stations = 14;
    const lead: Vector3[] = [];
    const trail: Vector3[] = [];
    // 위에서 볼 때 시계 방향(cw)이면 +x에 있는 날개는 -z 쪽으로 움직이므로 앞전이 -z
    const s = cw ? -1 : 1;
    for (let k = 0; k <= stations; k++) {
      const u = k / stations;
      const r = root + (R - root) * u;
      const chord = u < 0.25 ? 0.05 + 0.08 * (u / 0.25) : 0.13 - 0.09 * ((u - 0.25) / 0.75) ** 1.2;
      const twist = ((24 - 16 * u) * Math.PI) / 180;
      const half = chord / 2;
      // 앞전은 위로, 뒷전은 아래로(받음각). 앞전 쪽으로 조금 더 넓게(25% 지점이 축)
      lead.push(new Vector3(r, Math.sin(twist) * half * 0.5, s * Math.cos(twist) * half * 0.5));
      trail.push(new Vector3(r, -Math.sin(twist) * half * 1.5, -s * Math.cos(twist) * half * 1.5));
    }
    return CreateRibbon(name, { pathArray: [lead, trail], sideOrientation: Mesh.DOUBLESIDE }, this.scene);
  }

  private blurMaterial() {
    const tex = new DynamicTexture("propBlurTex", { width: 256, height: 256 }, this.scene);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
    g.addColorStop(0, "rgba(20,20,22,0.0)");
    g.addColorStop(0.15, "rgba(20,20,22,0.55)");
    g.addColorStop(0.55, "rgba(20,20,22,0.35)");
    g.addColorStop(0.93, "rgba(25,25,28,0.5)");
    g.addColorStop(0.97, "rgba(240,240,240,0.35)"); // 날개 끝 표시선
    g.addColorStop(1, "rgba(20,20,22,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    tex.hasAlpha = true;
    tex.update();
    const m = new StandardMaterial("propBlur", this.scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    return m;
  }

  /** 동서울대학교 엠블럼(받은 로고를 그린 emblem.svg) 무늬 — 둥근 판에 붙인다 */
  private emblemMat() {
    const res = 256;
    const tex = new DynamicTexture("droneEmblemTex", { width: res, height: res }, this.scene, true);
    tex.hasAlpha = true;
    const m = new StandardMaterial("droneEmblem", this.scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.specularColor = new Color3(0.1, 0.1, 0.1);
    m.zOffset = -2; // 바로 밑 몸체 면과 겹쳐 깜빡이지 않게
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, res, res);
    tex.update();
    const img = new Image();
    img.onload = () => {
      if (this.scene.isDisposed) return;
      ctx.clearRect(0, 0, res, res);
      ctx.drawImage(img, 0, 0, res, res);
      tex.update();
    };
    img.src = `${import.meta.env.BASE_URL}emblem.svg`;
    return m;
  }

  private mat(name: string, color: Color3, spec: number) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = color;
    m.specularColor = new Color3(spec, spec, spec).scale(0.4);
    m.specularPower = 48;
    return m;
  }

  private add(mesh: Mesh, mat: StandardMaterial, parent: TransformNode = this.root) {
    mesh.parent = parent;
    mesh.material = mat;
    this.meshes.push(mesh);
  }
}
