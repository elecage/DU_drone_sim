// 400mm급 수색·정찰용 쿼드콥터 모양(airframe.style === "quad"): 가운데 몸체 덮개, 둥근 팔 4개, 모터·2엽 프로펠러,
// 착륙 다리, 위쪽 배터리·GPS 기둥, 아래 앞쪽 짐벌 카메라. DroneModel·FpvDroneModel과 같은 쓰임새로 scene.ts가 바꿔 끼운다.
import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { AirframeInfo } from "../sim/protocol";

interface Rotor {
  spin: TransformNode;
  blades: Mesh[];
  blur: Mesh;
  dir: number;
  angle: number;
}

export class QuadDroneModel {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[] = [];
  private rotors: Rotor[] = [];
  private leds: { mesh: Mesh; front: boolean }[] = [];
  private blink = 0;

  constructor(scene: Scene, a: AirframeInfo, layout: number[]) {
    this.root = new TransformNode("drone", scene);
    const mat = (name: string, c: Color3, emissive = false, spec = 0.2) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(spec, spec, spec);
      if (emissive) {
        m.emissiveColor = c;
        m.disableLighting = true;
      }
      return m;
    };
    const shell = mat("quadShell", new Color3(0.86, 0.87, 0.88), false, 0.35);
    const dark = mat("quadDark", new Color3(0.12, 0.12, 0.13));
    const arm = mat("quadArm", new Color3(0.18, 0.18, 0.2));
    const accent = mat("quadAccent", new Color3(0.95, 0.45, 0.1));
    const propM = mat("quadProp", new Color3(0.1, 0.1, 0.1));
    const blurM = mat("quadBlur", new Color3(0.35, 0.35, 0.38));
    blurM.alpha = 0.22;
    blurM.backFaceCulling = false;
    const rotorH = a.rotor_height_m;
    const propR = a.rotors.prop_diameter_m / 2;
    const skid = a.skid_height_m;

    // 몸체: 납작한 덮개(위는 둥글게), 배터리, GPS 기둥
    const body = CreateBox("quadBody", { width: 0.1, height: 0.05, depth: 0.16 }, scene);
    body.position.y = 0.01;
    this.add(body, shell);
    const dome = CreateSphere("quadDome", { diameter: 0.12, segments: 12 }, scene);
    dome.scaling.set(0.85, 0.35, 1.25);
    dome.position.y = 0.035;
    this.add(dome, shell);
    const batt = CreateBox("quadBattery", { width: 0.06, height: 0.035, depth: 0.12 }, scene);
    batt.position.set(0, -0.032, -0.01);
    this.add(batt, dark);
    const mast = CreateCylinder("quadGpsMast", { diameter: 0.008, height: 0.07 }, scene);
    mast.position.set(0, 0.085, -0.04);
    this.add(mast, dark);
    const gps = CreateCylinder("quadGps", { diameter: 0.05, height: 0.012, tessellation: 20 }, scene);
    gps.position.set(0, 0.125, -0.04);
    this.add(gps, shell);
    // 앞 표시(주황 줄)
    const nose = CreateBox("quadNose", { width: 0.06, height: 0.006, depth: 0.01 }, scene);
    nose.position.set(0, 0.03, 0.08);
    this.add(nose, accent);

    // 착륙 다리: 좌우 세로 다리 2쌍 + 가로 스키드
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = CreateCylinder(`quadLeg${sx}${sz}`, { diameter: 0.012, height: skid }, scene);
        leg.position.set(sx * 0.07, -skid / 2, sz * 0.05);
        leg.rotation.z = sx * 0.12;
        this.add(leg, dark);
      }
      const rail = CreateCylinder(`quadSkid${sx}`, { diameter: 0.014, height: 0.22 }, scene);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(sx * (0.07 + Math.tan(0.12) * skid * 0.5), -skid + 0.007, 0);
      this.add(rail, dark);
    }

    // 짐벌 카메라(아래 앞쪽): 매달림 축 + 카메라 몸통 + 렌즈
    const yoke = CreateBox("quadGimbalYoke", { width: 0.05, height: 0.03, depth: 0.012 }, scene);
    yoke.position.set(0, -0.05, 0.06);
    this.add(yoke, dark);
    const camBody = CreateSphere("quadGimbalCam", { diameter: 0.05, segments: 12 }, scene);
    camBody.position.set(0, -0.075, 0.065);
    this.add(camBody, dark);
    const lens = CreateCylinder("quadGimbalLens", { diameter: 0.022, height: 0.012, tessellation: 16 }, scene);
    lens.rotation.x = Math.PI / 2 + 0.7;
    lens.position.set(0, -0.085, 0.087);
    this.add(lens, mat("quadLensMat", new Color3(0.05, 0.08, 0.2), false, 0.8));

    const n = layout.length / 3;
    for (let i = 0; i < n; i++) {
      const mx = layout[i * 3];
      const mz = layout[i * 3 + 1];
      const cw = layout[i * 3 + 2] > 0.5;
      const r = Math.hypot(mx, mz);
      const az = Math.atan2(mx, mz);
      // 둥근 팔(탄소 튜브)
      const tube = CreateCylinder(`arm${i}`, { diameter: 0.016, height: r - 0.04 }, scene);
      tube.rotation.x = Math.PI / 2;
      const holder = new TransformNode(`armHold${i}`, scene);
      holder.parent = this.root;
      holder.rotation.y = az;
      holder.position.set(mx / 2 + Math.sin(az) * 0.02, 0.012, mz / 2 + Math.cos(az) * 0.02);
      tube.parent = holder;
      tube.material = arm;
      this.meshes.push(tube);
      const motor = CreateCylinder(`motorBase${i}`, { diameter: 0.034, height: 0.03, tessellation: 18 }, scene);
      motor.position.set(mx, 0.025, mz);
      this.add(motor, dark);
      // 모터 아래 LED(앞 2개 초록 깜빡임, 뒤 2개 빨강)
      const front = mz > 0;
      const led = CreateSphere(`quadLed${i}`, { diameter: 0.014, segments: 6 }, scene);
      led.position.set(mx, 0.004, mz);
      this.add(led, mat(`quadLedMat${i}`, front ? new Color3(0.2, 1, 0.4) : new Color3(1, 0.15, 0.1), true));
      this.leds.push({ mesh: led, front });

      const spin = new TransformNode(`spin${i}`, scene);
      spin.parent = this.root;
      spin.position.set(mx, rotorH + 0.005, mz);
      const blades: Mesh[] = [];
      for (let b = 0; b < a.rotors.blades; b++) {
        const blade = CreateBox(`blade${i}-${b}`, { width: propR * 0.94, height: 0.003, depth: 0.022 }, scene);
        blade.setPivotPoint(new Vector3(-propR * 0.47, 0, 0));
        blade.position.x = propR * 0.47;
        blade.rotation.y = (b * 2 * Math.PI) / a.rotors.blades;
        this.add(blade, propM, spin);
        blades.push(blade);
      }
      const blur = CreateDisc(`blur${i}`, { radius: propR, tessellation: 36, sideOrientation: Mesh.DOUBLESIDE }, scene);
      blur.rotation.x = Math.PI / 2;
      blur.position.set(mx, rotorH + 0.006, mz);
      blur.isPickable = false;
      blur.visibility = 0;
      this.add(blur, blurM);
      this.rotors.push({ spin, blades, blur, dir: cw ? 1 : -1, angle: Math.random() * 6 });
    }
  }

  update(rpm: ArrayLike<number>, armed: boolean, dt: number, health?: ArrayLike<number>) {
    this.rotors.forEach((r, i) => {
      const broken = (health?.[i] ?? 1) < 0.5;
      const w = Math.max(0, rpm[i] ?? 0);
      const rev = Math.min(w / 60, 40);
      r.angle = (r.angle + r.dir * rev * 2 * Math.PI * dt) % (2 * Math.PI);
      r.spin.rotation.y = r.angle;
      const k = broken ? 0 : Math.min(1, Math.max(0, (w - 1500) / 4000));
      for (const b of r.blades) {
        b.visibility = 1 - 0.85 * k;
        b.scaling.x = broken ? 0.3 : 1;
      }
      r.blur.visibility = k * 0.6;
    });
    this.blink += dt;
    const on = this.blink % 0.8 < 0.4;
    for (const l of this.leds) l.mesh.visibility = !armed || !l.front || on ? 1 : 0.25;
  }

  /** 점검 연습용 이상(이 기체에는 없음) */
  setDefect(kind: string | null, rotor = 0) {
    void kind;
    void rotor;
  }

  rotorClockwise(i: number): boolean | null {
    const r = this.rotors[i];
    return r ? r.dir > 0 : null;
  }

  rotorWorld(i: number): Vector3 | null {
    const r = this.rotors[i];
    return r ? r.spin.getAbsolutePosition().clone() : null;
  }

  private add(mesh: Mesh, m: StandardMaterial, parent: TransformNode = this.root) {
    mesh.parent = parent;
    mesh.material = m;
    this.meshes.push(mesh);
  }
}
