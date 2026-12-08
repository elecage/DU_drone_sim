// 실종자(사람) 모델: 머리·목·몸통·골반·위팔·아래팔·손·허벅지·정강이·발을 관절(TransformNode)로 이어 만든다.
// 자세: 0 쓰러져 누움, 1 앉아 있음, 2 서서 손짓(구조 요청), 3 걷기(팔다리 흔들기).
// 열화상: 같은 몸 부위를 조금 크게 복제해 하얗게(드러난 피부 = 머리·손은 더 밝게) 그리고 열화상 카메라에만 보이게 한다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";

export const POSE_NAME = ["쓰러져 누움", "앉아 있음", "서서 손짓", "걷기"];

export interface PersonLook {
  top: Color3;
  pants: Color3;
  skin: Color3;
  hair: Color3;
}

const LOOKS: PersonLook[] = [
  {
    top: new Color3(0.82, 0.16, 0.12),
    pants: new Color3(0.15, 0.18, 0.3),
    skin: new Color3(0.86, 0.68, 0.55),
    hair: new Color3(0.08, 0.06, 0.05),
  },
  {
    top: new Color3(0.14, 0.34, 0.78),
    pants: new Color3(0.32, 0.27, 0.2),
    skin: new Color3(0.78, 0.6, 0.47),
    hair: new Color3(0.2, 0.15, 0.1),
  },
  {
    top: new Color3(0.92, 0.76, 0.12),
    pants: new Color3(0.2, 0.2, 0.22),
    skin: new Color3(0.9, 0.74, 0.62),
    hair: new Color3(0.12, 0.1, 0.08),
  },
  {
    top: new Color3(0.3, 0.42, 0.25),
    pants: new Color3(0.25, 0.25, 0.27),
    skin: new Color3(0.8, 0.62, 0.5),
    hair: new Color3(0.35, 0.35, 0.36),
  },
];

interface Joint {
  node: TransformNode;
}

export class Person {
  readonly root: TransformNode;
  /** 몸을 세우거나 눕히는 마디(골반 위치) */
  private body: TransformNode;
  private j: Record<string, Joint> = {};
  private phase = Math.random() * 6;

  constructor(
    scene: Scene,
    name: string,
    readonly pose: number,
    look: PersonLook,
    heatLayer: number,
    shadowCasters?: (m: Mesh) => void,
  ) {
    this.root = new TransformNode(name, scene);
    const mat = (n: string, c: Color3) => {
      const m = new StandardMaterial(`${name}-${n}`, scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(0.05, 0.05, 0.05);
      return m;
    };
    const top = mat("top", look.top);
    const pants = mat("pants", look.pants);
    const skin = mat("skin", look.skin);
    const hair = mat("hair", look.hair);
    const shoe = mat("shoe", new Color3(0.1, 0.09, 0.08));
    // 열화상: 옷 위는 0.8, 드러난 피부는 1.0(가장 밝음)
    const heat = (n: string, v: number) => {
      const m = new StandardMaterial(`${name}-heat-${n}`, scene);
      m.emissiveColor = new Color3(v, v, v);
      m.disableLighting = true;
      return m;
    };
    const hotSkin = heat("skin", 1);
    const warmCloth = heat("cloth", 0.82);
    const coolShoe = heat("shoe", 0.55);

    const node = (n: string, parent: TransformNode, x: number, y: number, z: number) => {
      const t = new TransformNode(`${name}-${n}`, scene);
      t.parent = parent;
      t.position.set(x, y, z);
      this.j[n] = { node: t };
      return t;
    };
    /** 마디 아래로 늘어진 팔다리 마디 하나(캡슐) */
    const limb = (
      n: string,
      parent: TransformNode,
      len: number,
      r: number,
      m: StandardMaterial,
      hm: StandardMaterial,
    ) => {
      const c = CreateCapsule(`${name}-${n}`, { height: len, radius: r, tessellation: 10, subdivisions: 1 }, scene);
      c.parent = parent;
      c.position.y = -len / 2;
      c.material = m;
      shadowCasters?.(c);
      const h = c.clone(`${name}-${n}-heat`, parent);
      h.material = hm;
      h.scaling.setAll(1.08);
      h.layerMask = heatLayer;
      h.isPickable = false;
      return c;
    };
    const blob = (n: string, parent: TransformNode, mesh: Mesh, m: StandardMaterial, hm: StandardMaterial) => {
      mesh.parent = parent;
      mesh.material = m;
      shadowCasters?.(mesh);
      const h = mesh.clone(`${n}-heat`, parent);
      h.material = hm;
      h.scaling.scaleInPlace(1.08);
      h.layerMask = heatLayer;
      h.isPickable = false;
      return mesh;
    };

    // 골반(서 있을 때 지면 위 0.95m)
    this.body = node("pelvis", this.root, 0, 0.95, 0);
    blob(
      "hip",
      this.body,
      CreateBox(`${name}-hip`, { width: 0.34, height: 0.18, depth: 0.2 }, scene),
      pants,
      warmCloth,
    );
    // 몸통(골반 위로), 가슴은 조금 넓게
    const spine = node("spine", this.body, 0, 0.08, 0);
    const torso = CreateCapsule(`${name}-torso`, { height: 0.62, radius: 0.17, tessellation: 12 }, scene);
    torso.position.y = 0.3;
    torso.scaling.set(1.15, 1, 0.75);
    blob(`${name}-torso`, spine, torso, top, warmCloth);
    const neck = node("neck", spine, 0, 0.62, 0);
    const neckM = CreateCapsule(`${name}-neckm`, { height: 0.12, radius: 0.05 }, scene);
    neckM.position.y = 0.05;
    blob(`${name}-neckm`, neck, neckM, skin, hotSkin);
    const head = CreateSphere(`${name}-head`, { diameter: 0.22, segments: 12 }, scene);
    head.position.y = 0.2;
    head.scaling.set(0.9, 1.08, 1);
    blob(`${name}-head`, neck, head, skin, hotSkin);
    const hairM = CreateSphere(`${name}-hair`, { diameter: 0.23, segments: 10, slice: 0.55 }, scene);
    hairM.position.y = 0.23;
    hairM.parent = neck;
    hairM.material = hair;
    // 팔: 어깨 → 팔꿈치 → 손
    for (const s of [-1, 1]) {
      const side = s < 0 ? "L" : "R";
      const sh = node(`shoulder${side}`, spine, s * 0.22, 0.52, 0);
      limb(`upperArm${side}`, sh, 0.3, 0.05, top, warmCloth);
      const el = node(`elbow${side}`, sh, 0, -0.3, 0);
      limb(`foreArm${side}`, el, 0.27, 0.042, top, warmCloth);
      const hand = CreateSphere(`${name}-hand${side}`, { diameter: 0.09, segments: 8 }, scene);
      hand.position.y = -0.3;
      blob(`${name}-hand${side}`, el, hand, skin, hotSkin);
      // 다리: 엉덩이 → 무릎 → 발
      const hipJ = node(`hip${side}`, this.body, s * 0.1, -0.06, 0);
      limb(`thigh${side}`, hipJ, 0.44, 0.075, pants, warmCloth);
      const kn = node(`knee${side}`, hipJ, 0, -0.44, 0);
      limb(`shin${side}`, kn, 0.42, 0.06, pants, warmCloth);
      const foot = CreateBox(`${name}-foot${side}`, { width: 0.1, height: 0.07, depth: 0.25 }, scene);
      foot.position.set(0, -0.43, 0.06);
      blob(`${name}-foot${side}`, kn, foot, shoe, coolShoe);
    }
    this.applyPose(0);
  }

  private rot(n: string, x: number, y = 0, z = 0) {
    const t = this.j[n]?.node;
    if (t) t.rotation.set(x, y, z);
  }

  /** 자세(+ 걷기·손짓 동작). t: 초 */
  applyPose(t: number) {
    const p = this.pose;
    const ph = t * 2 * Math.PI * 0.9 + this.phase;
    // 기본: 선 자세
    this.body.position.y = 0.95;
    this.body.rotation.set(0, 0, 0);
    for (const n of Object.keys(this.j)) if (n !== "pelvis") this.rot(n, 0);
    if (p === 0) {
      // 쓰러져 누움: 몸을 앞으로 90° 눕히고(엎드림), 팔은 옆으로, 한쪽 무릎 살짝
      this.body.rotation.x = Math.PI / 2;
      this.body.position.y = 0.14;
      this.rot("shoulderL", 0, 0, -1.1);
      this.rot("shoulderR", -0.4, 0, 0.9);
      this.rot("hipR", -0.25);
      this.rot("kneeR", 0.6);
    } else if (p === 1) {
      // 앉아 있음: 허벅지를 앞으로 90°, 무릎을 굽힘, 팔은 무릎 위
      this.body.position.y = 0.42;
      this.rot("hipL", -1.45);
      this.rot("hipR", -1.35, 0, 0.08);
      this.rot("kneeL", 1.5);
      this.rot("kneeR", 1.35);
      this.rot("shoulderL", -0.7, 0, -0.15);
      this.rot("shoulderR", -0.7, 0, 0.15);
      this.rot("elbowL", -0.6);
      this.rot("elbowR", -0.6);
      this.rot("spine", 0.15);
    } else if (p === 2) {
      // 서서 손짓: 한 팔(또는 두 팔)을 머리 위로 흔든다
      const wave = Math.sin(ph * 1.6) * 0.45;
      this.rot("shoulderR", 0, 0, 2.7 + wave);
      this.rot("elbowR", 0, 0, 0.3);
      this.rot("shoulderL", 0, 0, -2.6 - wave * 0.8);
      this.rot("elbowL", 0, 0, -0.3);
    } else {
      // 걷기: 다리·팔을 엇갈려 흔들고 몸이 살짝 오르내린다
      const s = Math.sin(ph);
      this.rot("hipL", s * 0.5);
      this.rot("hipR", -s * 0.5);
      this.rot("kneeL", Math.max(0, -Math.cos(ph)) * 0.7);
      this.rot("kneeR", Math.max(0, Math.cos(ph)) * 0.7);
      this.rot("shoulderL", -s * 0.45);
      this.rot("shoulderR", s * 0.45);
      this.rot("elbowL", -0.3);
      this.rot("elbowR", -0.3);
      this.body.position.y = 0.95 + Math.abs(Math.cos(ph)) * 0.03;
    }
  }

  dispose() {
    this.root.dispose(false, true);
  }
}

export const lookOf = (i: number) => LOOKS[i % LOOKS.length];
