// 이착륙장(H): 흰 바탕에 검은 H, 둘레 노란 테두리. 모든 과정 연습장이 같은 모양을 쓴다.
import type { Scene } from "@babylonjs/core/scene";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { enu } from "./course";

/** (x, y) 지면 높이 z에 한 변 `size` m 이착륙장을 깐다. lift는 지면 위로 띄우는 높이(m) */
export function makePad(scene: Scene, parent: TransformNode, x: number, y: number, z = 0, size = 2, lift = 0.1): Mesh {
  const tex = new DynamicTexture("padTex", { width: 128, height: 128 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#f2c230";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = "#ededed";
  ctx.fillRect(8, 8, 112, 112);
  ctx.fillStyle = "#333";
  ctx.font = "bold 84px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("H", 64, 70);
  tex.update();
  const m = new StandardMaterial("padMat", scene);
  m.diffuseTexture = tex;
  m.specularColor = Color3.Black();
  const pad = CreateGround("landingPad", { width: size, height: size }, scene);
  // 지형 위 길(임도 0.05m)·지면 메시보다 위에 보이게 띄운다(기본 0.1m).
  // 평평한 바닥에서는 낮게 깔아야 FPV처럼 낮은 기체가 판에 묻히지 않는다.
  pad.position = enu(x, y, z + lift);
  pad.material = m;
  pad.receiveShadows = true;
  pad.isPickable = false;
  pad.parent = parent;
  return pad;
}
