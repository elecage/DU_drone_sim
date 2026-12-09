// 차 모양(정찰 시가지): 종류·색마다 하나의 본(합친 메시)을 만들고, 다니는 차는 그 인스턴스로 그린다(그리는 수 절약).
// 차체·유리(앞·옆·뒤 창)·지붕·바퀴 4개(타이어·휠)·전조등·미등·범퍼. 종류: 승용·SUV·택시(주황, 지붕 표시등)·승합·버스·1톤 트럭.
// 차 좌표: 앞 = +z, 위 = +y, 오른쪽 = +x(원점 = 바닥 가운데).
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CAR_DIM, type CarKind } from "./traffic";

export const CAR_PAINT: Record<string, Color3> = {
  red: new Color3(0.72, 0.08, 0.08),
  white: new Color3(0.9, 0.9, 0.9),
  black: new Color3(0.06, 0.06, 0.08),
  gray: new Color3(0.42, 0.43, 0.45),
  silver: new Color3(0.68, 0.69, 0.71),
  blue: new Color3(0.13, 0.27, 0.68),
  green: new Color3(0.1, 0.5, 0.24),
  yellow: new Color3(0.93, 0.76, 0.1),
  orange: new Color3(0.95, 0.5, 0.12),
};

export class CarModels {
  private mats = new Map<string, StandardMaterial>();
  private models = new Map<string, Mesh>();

  constructor(private scene: Scene) {}

  private mat(name: string, c: Color3, emissive = 0, spec = 0) {
    let m = this.mats.get(name);
    if (!m) {
      m = new StandardMaterial(`car-${name}`, this.scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(spec, spec, spec);
      m.emissiveColor = c.scale(emissive);
      this.mats.set(name, m);
    }
    return m;
  }

  /** 종류·색의 본 메시(보이지 않게 두고 인스턴스로 쓴다) */
  model(kind: CarKind, color: string): Mesh {
    const key = `${kind}:${color}`;
    const hit = this.models.get(key);
    if (hit) return hit;
    const s = this.scene;
    const { L, W } = CAR_DIM[kind];
    const paint = this.mat(`paint-${color}`, CAR_PAINT[color] ?? CAR_PAINT.white, 0, 0.35);
    const glass = this.mat("glass", new Color3(0.1, 0.14, 0.2), 0, 0.6);
    const tire = this.mat("tire", new Color3(0.05, 0.05, 0.05));
    const rim = this.mat("rim", new Color3(0.62, 0.63, 0.65), 0, 0.3);
    const dark = this.mat("trim", new Color3(0.12, 0.12, 0.13));
    const head = this.mat("headlight", new Color3(1, 0.97, 0.85), 0.9);
    const tail = this.mat("taillight", new Color3(0.85, 0.05, 0.05), 0.7);
    const parts: Mesh[] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: StandardMaterial) => {
      const b = CreateBox("cp", { width: w, height: h, depth: d }, s);
      b.position.set(x, y, z);
      b.material = m;
      parts.push(b);
      return b;
    };
    const wheel = (x: number, z: number, dia: number, wid: number) => {
      const t = CreateCylinder("ct", { diameter: dia, height: wid, tessellation: 14 }, s);
      t.rotation.z = Math.PI / 2;
      t.position.set(x, dia / 2, z);
      t.material = tire;
      parts.push(t);
      const r = CreateCylinder("cr", { diameter: dia * 0.55, height: wid + 0.02, tessellation: 10 }, s);
      r.rotation.z = Math.PI / 2;
      r.position.set(x, dia / 2, z);
      r.material = rim;
      parts.push(r);
    };
    const wheels = (dia: number, front: number, rear: number) => {
      for (const sx of [-1, 1]) {
        wheel(sx * (W / 2 - 0.13), front, dia, 0.24);
        wheel(sx * (W / 2 - 0.13), rear, dia, 0.24);
      }
    };
    const lights = (y: number, wide: number) => {
      for (const sx of [-1, 1]) {
        box(0.32, 0.14, 0.06, sx * wide, y, L / 2 + 0.01, head);
        box(0.3, 0.14, 0.06, sx * wide, y + 0.05, -L / 2 - 0.01, tail);
      }
    };
    if (kind === "sedan" || kind === "taxi" || kind === "suv") {
      const suv = kind === "suv";
      const lowH = suv ? 0.78 : 0.62;
      const lowY = (suv ? 0.42 : 0.36) + lowH / 2;
      const cabH = suv ? 0.66 : 0.55;
      const cabL = L * (suv ? 0.56 : 0.46);
      const cabZ = suv ? -0.35 : -0.2;
      box(W, lowH, L, 0, lowY, 0, paint); // 차체
      box(W * 0.94, 0.08, L * 0.3, 0, lowY + lowH / 2 + 0.02, L * 0.3, paint); // 보닛
      box(W * 0.86, cabH, cabL, 0, lowY + lowH / 2 + cabH / 2, cabZ, glass); // 유리(앞·옆·뒤 창)
      box(W * 0.86 + 0.02, 0.07, cabL * 0.92, 0, lowY + lowH / 2 + cabH + 0.02, cabZ, paint); // 지붕
      // 문 기둥(B필러)
      box(W * 0.87, cabH * 0.95, 0.12, 0, lowY + lowH / 2 + cabH / 2, cabZ, paint);
      box(W + 0.04, 0.16, 0.12, 0, 0.42, L / 2 + 0.02, dark); // 앞 범퍼
      box(W + 0.04, 0.16, 0.12, 0, 0.42, -L / 2 - 0.02, dark); // 뒤 범퍼
      lights(lowY + 0.1, W / 2 - 0.3);
      wheels(suv ? 0.74 : 0.64, L / 2 - 0.9, -L / 2 + 0.95);
      if (kind === "taxi") {
        // 지붕 택시 표시등
        box(
          0.6,
          0.22,
          0.28,
          0,
          lowY + lowH / 2 + cabH + 0.17,
          cabZ,
          this.mat("taxisign", new Color3(0.98, 0.95, 0.85), 0.5),
        );
      }
    } else if (kind === "van") {
      box(W, 1.55, L, 0, 0.42 + 0.78, 0, paint);
      box(W + 0.02, 0.5, L * 0.72, 0, 1.55, -0.25, glass); // 옆 창 띠
      box(W * 0.9, 0.55, 0.06, 0, 1.45, L / 2 + 0.01, glass); // 앞 유리
      box(W + 0.04, 0.16, 0.12, 0, 0.4, L / 2 + 0.02, dark);
      box(W + 0.04, 0.16, 0.12, 0, 0.4, -L / 2 - 0.02, dark);
      lights(0.85, W / 2 - 0.3);
      wheels(0.66, L / 2 - 0.85, -L / 2 + 1.0);
    } else if (kind === "bus") {
      box(W, 2.55, L, 0, 0.35 + 1.28, 0, paint);
      box(W + 0.02, 0.95, L * 0.86, 0, 2.15, -0.3, glass); // 옆 창 띠
      box(W * 0.92, 1.3, 0.06, 0, 1.95, L / 2 + 0.01, glass); // 앞 유리
      box(W * 0.7, 0.28, 0.06, 0, 2.75, L / 2 + 0.03, this.mat("busSign", new Color3(0.95, 0.6, 0.1), 0.6)); // 행선지 표시
      box(0.06, 1.9, 1.0, W / 2 + 0.01, 1.3, L / 2 - 1.4, glass); // 앞문
      box(0.06, 1.9, 1.0, W / 2 + 0.01, 1.3, -0.4, glass); // 뒷문
      box(W + 0.04, 0.25, 0.14, 0, 0.45, L / 2 + 0.02, dark);
      lights(0.75, W / 2 - 0.35);
      wheels(1.0, L / 2 - 2.3, -L / 2 + 2.6);
    } else {
      // 1톤 트럭: 앞 운전석 + 뒤 적재함
      const cabL = 1.8;
      const cab = this.mat("truckCab", color === "blue" ? CAR_PAINT.blue : CAR_PAINT.white, 0, 0.3);
      box(W, 1.75, cabL, 0, 0.45 + 0.88, L / 2 - cabL / 2, cab);
      box(W * 0.92, 0.7, 0.06, 0, 1.7, L / 2 + 0.01, glass); // 앞 유리
      box(0.06, 0.55, 0.9, W / 2 + 0.01, 1.7, L / 2 - 0.8, glass); // 옆 창
      box(0.06, 0.55, 0.9, -W / 2 - 0.01, 1.7, L / 2 - 0.8, glass);
      const bedL = L - cabL - 0.15;
      const bz = -L / 2 + bedL / 2;
      box(W, 0.18, bedL, 0, 0.82, bz, dark); // 적재함 바닥
      for (const sx of [-1, 1]) box(0.06, 0.45, bedL, sx * (W / 2 - 0.03), 1.13, bz, paint); // 옆판
      box(W, 0.45, 0.06, 0, 1.13, -L / 2 + 0.03, paint); // 뒤판
      box(W + 0.04, 0.16, 0.12, 0, 0.45, L / 2 + 0.02, dark);
      lights(0.85, W / 2 - 0.3);
      wheels(0.62, L / 2 - 0.75, -L / 2 + 1.4);
    }
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, true)!;
    merged.name = `car-${key}`;
    merged.isPickable = false;
    merged.isVisible = false; // 본은 숨기고 인스턴스만 보인다
    this.models.set(key, merged);
    return merged;
  }

  dispose() {
    for (const m of this.models.values()) m.dispose();
    for (const m of this.mats.values()) m.dispose();
    this.models.clear();
    this.mats.clear();
  }
}
