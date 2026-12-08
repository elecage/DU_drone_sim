// FPV 220mm급(5인치 프로펠러) 쿼드콥터 모양(airframe.style === "fpv"): 카본 X 프레임, 배터리, 앞쪽 카메라, 모터·3엽 프로펠러.
// DroneModel(방제기)과 같은 쓰임새(update·rotorWorld 등)로 scene.ts가 바꿔 끼운다.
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
import type { AirframeInfo } from "../sim/protocol";

interface Rotor {
  spin: TransformNode;
  blades: Mesh[];
  blur: Mesh;
  dir: number;
  angle: number;
}

export class FpvDroneModel {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[] = [];
  private rotors: Rotor[] = [];
  private leds: Mesh[] = [];
  private blink = 0;

  constructor(scene: Scene, a: AirframeInfo, layout: number[]) {
    this.root = new TransformNode("drone", scene);
    const mat = (name: string, c: Color3, emissive = false) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(0.15, 0.15, 0.15);
      if (emissive) {
        m.emissiveColor = c;
        m.disableLighting = true;
      }
      return m;
    };
    const carbon = mat("fpvCarbon", new Color3(0.08, 0.08, 0.09));
    const battery = mat("fpvBatt", new Color3(0.95, 0.75, 0.1));
    const dark = mat("fpvDark", new Color3(0.15, 0.15, 0.17));
    const motorM = mat("fpvMotor", new Color3(0.75, 0.2, 0.15));
    const propM = mat("fpvProp", new Color3(0.2, 0.55, 0.95));
    const blurM = mat("fpvBlur", new Color3(0.3, 0.5, 0.8));
    blurM.alpha = 0.25;
    blurM.backFaceCulling = false;
    const rotorH = a.rotor_height_m;
    const propR = a.rotors.prop_diameter_m / 2;

    // 몸체: 아래·위 판, 배터리(위), 카메라(앞, 위로 기울임), 안테나
    const bottom = CreateBox("fpvPlate", { width: 0.05, height: 0.004, depth: 0.15 }, scene);
    this.add(bottom, carbon);
    const top = CreateBox("fpvTop", { width: 0.045, height: 0.003, depth: 0.1 }, scene);
    top.position.y = 0.03;
    this.add(top, carbon);
    const batt = CreateBox("fpvBattery", { width: 0.035, height: 0.028, depth: 0.075 }, scene);
    batt.position.set(0, 0.047, -0.005);
    this.add(batt, battery);
    const cam = CreateBox("fpvCam", { width: 0.02, height: 0.02, depth: 0.018 }, scene);
    cam.position.set(0, 0.016, 0.065);
    cam.rotation.x = (-25 * Math.PI) / 180;
    this.add(cam, dark);
    const lens = CreateCylinder("fpvLens", { diameter: 0.012, height: 0.008 }, scene);
    lens.rotation.x = Math.PI / 2 - (25 * Math.PI) / 180;
    lens.position.set(0, 0.02, 0.076);
    this.add(lens, mat("fpvLensMat", new Color3(0.05, 0.08, 0.15)));
    const ant = CreateCylinder("fpvAntenna", { diameter: 0.004, height: 0.05 }, scene);
    ant.rotation.x = -0.6;
    ant.position.set(0, 0.04, -0.075);
    this.add(ant, dark);

    const n = layout.length / 3;
    for (let i = 0; i < n; i++) {
      const mx = layout[i * 3];
      const mz = layout[i * 3 + 1];
      const cw = layout[i * 3 + 2] > 0.5;
      const r = Math.hypot(mx, mz);
      const az = Math.atan2(mx, mz);
      // 팔: 가운데에서 모터까지 납작한 카본 막대
      const arm = CreateBox(`arm${i}`, { width: 0.016, height: 0.005, depth: r }, scene);
      arm.rotation.y = az;
      arm.position.set(mx / 2, 0, mz / 2);
      this.add(arm, carbon);
      const motor = CreateCylinder(`motorBase${i}`, { diameter: 0.028, height: 0.02, tessellation: 16 }, scene);
      motor.position.set(mx, 0.012, mz);
      this.add(motor, motorM);

      const spin = new TransformNode(`spin${i}`, scene);
      spin.parent = this.root;
      spin.position.set(mx, rotorH + 0.005, mz);
      const blades: Mesh[] = [];
      for (let b = 0; b < a.rotors.blades; b++) {
        const blade = CreateBox(`blade${i}-${b}`, { width: propR * 0.92, height: 0.002, depth: 0.016 }, scene);
        blade.setPivotPoint(new Vector3(-propR * 0.46, 0, 0));
        blade.position.x = propR * 0.46;
        blade.rotation.y = (b * 2 * Math.PI) / a.rotors.blades;
        this.add(blade, propM, spin);
        blades.push(blade);
      }
      const blur = CreateDisc(`blur${i}`, { radius: propR, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene);
      blur.rotation.x = Math.PI / 2;
      blur.position.set(mx, rotorH + 0.006, mz);
      blur.isPickable = false;
      blur.visibility = 0;
      this.add(blur, blurM);
      this.rotors.push({ spin, blades, blur, dir: cw ? 1 : -1, angle: Math.random() * 6 });
    }
    // 뒤쪽 LED(시동하면 깜빡임)
    const led = CreateBox("fpvLed", { width: 0.03, height: 0.006, depth: 0.006 }, scene);
    led.position.set(0, 0.006, -0.078);
    this.add(led, mat("fpvLedMat", new Color3(0.2, 1, 0.6), true));
    this.leds.push(led);
  }

  update(rpm: ArrayLike<number>, armed: boolean, dt: number, health?: ArrayLike<number>) {
    this.rotors.forEach((r, i) => {
      const broken = (health?.[i] ?? 1) < 0.5;
      const w = Math.max(0, rpm[i] ?? 0);
      const rev = Math.min(w / 60, 40);
      r.angle = (r.angle + r.dir * rev * 2 * Math.PI * dt) % (2 * Math.PI);
      r.spin.rotation.y = r.angle;
      const k = broken ? 0 : Math.min(1, Math.max(0, (w - 2000) / 8000));
      for (const b of r.blades) {
        b.visibility = 1 - 0.85 * k;
        b.scaling.x = broken ? 0.3 : 1;
      }
      r.blur.visibility = k * 0.6;
    });
    this.blink += dt;
    const on = !armed || this.blink % 0.5 < 0.25;
    for (const l of this.leds) l.visibility = on ? 1 : 0.2;
  }

  /** 점검 연습용 이상(FPV 기체에는 없음) */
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
