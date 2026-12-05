// 충돌·추락 효과: 프로펠러 파편과 흙먼지. 파편은 떨어져 땅에 남고, 리셋하면 치운다.
import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";

interface Piece {
  mesh: Mesh;
  v: Vector3;
  spin: Vector3;
  resting: boolean;
}
interface Puff {
  mesh: Mesh;
  age: number;
  life: number;
  grow: number;
}

const G = 9.8;

export class Debris {
  private pieces: Piece[] = [];
  private puffs: Puff[] = [];
  private shardMat: StandardMaterial;
  private bodyMat: StandardMaterial;
  private dustMat: StandardMaterial;

  constructor(private scene: Scene) {
    this.shardMat = this.mat("shardMat", new Color3(0.07, 0.07, 0.08));
    this.bodyMat = this.mat("shardBodyMat", new Color3(0.95, 0.45, 0.08));
    this.dustMat = this.mat("dustMat", new Color3(0.55, 0.48, 0.38));
    this.dustMat.alpha = 0.5;
    this.dustMat.disableLighting = true;
    this.dustMat.emissiveColor = new Color3(0.55, 0.48, 0.38);
  }

  private mat(name: string, c: Color3) {
    const m = new StandardMaterial(name, this.scene);
    m.diffuseColor = c;
    m.specularColor = Color3.Black();
    return m;
  }

  /**
   * 파편을 흩뿌린다. `at`: Babylon 좌표, `vel`: 기체 속도(Babylon), `count`: 조각 수,
   * `heavy`: 추락이면 몸체 조각과 큰 먼지를 더한다
   */
  burst(at: Vector3, vel: Vector3, count: number, heavy: boolean) {
    for (let i = 0; i < count; i++) {
      const body = heavy && i % 4 === 0;
      const m = CreateBox(
        "shard",
        body
          ? { width: 0.12, height: 0.04, depth: 0.08 }
          : { width: 0.16 + Math.random() * 0.12, height: 0.01, depth: 0.035 },
        this.scene,
      );
      m.material = body ? this.bodyMat : this.shardMat;
      m.position.copyFrom(at);
      m.isPickable = false;
      const a = Math.random() * Math.PI * 2;
      const s = 1.5 + Math.random() * (heavy ? 4 : 3);
      this.pieces.push({
        mesh: m,
        v: new Vector3(Math.cos(a) * s + vel.x * 0.5, 1 + Math.random() * 3, Math.sin(a) * s + vel.z * 0.5),
        spin: new Vector3(Math.random() * 20 - 10, Math.random() * 20 - 10, Math.random() * 20 - 10),
        resting: false,
      });
    }
    if (at.y < 1.5 || heavy) {
      const n = heavy ? 7 : 3;
      for (let i = 0; i < n; i++) {
        const p = CreateSphere("dust", { diameter: 0.5, segments: 6 }, this.scene);
        p.material = this.dustMat;
        p.position.set(at.x + (Math.random() - 0.5) * 0.8, 0.2, at.z + (Math.random() - 0.5) * 0.8);
        p.isPickable = false;
        this.puffs.push({ mesh: p, age: 0, life: 1.4 + Math.random(), grow: heavy ? 2.5 : 1.4 });
      }
    }
  }

  update(dt: number) {
    for (const p of this.pieces) {
      if (p.resting) continue;
      p.v.y -= G * dt;
      p.mesh.position.addInPlace(p.v.scale(dt));
      p.mesh.rotation.addInPlace(p.spin.scale(dt));
      if (p.mesh.position.y < 0.015) {
        p.mesh.position.y = 0.015;
        if (Math.abs(p.v.y) < 1) {
          p.resting = true;
          p.mesh.rotation.x = 0;
          p.mesh.rotation.z = 0;
        } else {
          p.v.y = -p.v.y * 0.3;
          p.v.x *= 0.5;
          p.v.z *= 0.5;
          p.spin.scaleInPlace(0.5);
        }
      }
    }
    this.puffs = this.puffs.filter((d) => {
      d.age += dt;
      const k = d.age / d.life;
      if (k >= 1) {
        d.mesh.dispose();
        return false;
      }
      d.mesh.scaling.setAll(1 + d.grow * k);
      d.mesh.position.y += 0.4 * dt;
      d.mesh.visibility = 0.6 * (1 - k);
      return true;
    });
  }

  clear() {
    for (const p of this.pieces) p.mesh.dispose();
    for (const d of this.puffs) d.mesh.dispose();
    this.pieces = [];
    this.puffs = [];
  }
}
