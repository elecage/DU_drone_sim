// 방제기의 전원 판(배터리 두 개 → 두 계통 → 모터·비행제어기)과 살포 계통(펌프·유량계·노즐 분배관)의 3D.
// 특정 제품이 아니라 하는 일대로 그린 연습용 모양이다(근거와 가정은 docs/wiring-sources.md).
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Boards } from "./connectors";
import type { Kit, Parts } from "./parts";

export type MakePart = (name: string, p: Vector3, fn: (k: Kit) => void, share?: string, parent?: TransformNode) => Mesh;

/** 전원 판의 배치(m): x 오른쪽, z 위(판 가운데 기준, 뒤에서 본 모습) */
export const PANEL = { w: 0.33, h: 0.072, t: 0.004 };
const RAIL_X = 0.095;
const IN_Z = 0.019;
const POST_Z = 0.008;
const TAP = { x: 0.034, z: -0.024 };
/** 배터리 입력 커넥터(xt60 모양의 배율)·판에서 나온 길이 */
export const INPUT = { scale: 2.1, center: 0.019, mouth: 0.039 };
const postX = (k: number) => (k - 1.5) * 0.024;
/** 레일마다 모터 출력 8칸(위 4·아래 4) */
const outAt = (side: number, k: number) => ({
  x: side * RAIL_X + ((k % 4) - 1.5) * 0.022,
  z: k < 4 ? -0.008 : -0.0245,
});

/**
 * 기체 뒤에 세운 전원 판(뒤쪽 −z를 봄): 왼쪽이 계통 A, 오른쪽이 계통 B.
 * 가운데 기둥 네 개(A＋ B＋ A－ B－)를 구리 막대로 어떻게 잇느냐에 따라 병렬·두 계통·직렬이 된다.
 */
export function powerPanel(
  scene: Scene,
  root: TransformNode,
  at: Vector3,
  part: MakePart,
  parts: Parts,
  boards: Boards,
) {
  const node = new TransformNode("builtXtPanelNode", scene);
  node.parent = root;
  node.position.copyFrom(at);
  // 판 기준 +y = 기체 뒤(−z), +z = 위
  node.rotation.x = -Math.PI / 2;
  const top = PANEL.t / 2;
  const board = part(
    "builtXtPanel",
    Vector3.Zero(),
    (k) => {
      k.slab("pcb", PANEL.w, PANEL.t, PANEL.h, {}, 0.005, 0.0005);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 8; i++) {
          const o = outAt(s, i);
          k.slab("yellow", 0.0155, 0.008, 0.0082, { x: o.x, y: top + 0.004, z: o.z }, 0.0012, 0.0004);
          for (const q of [-1, 1]) k.rod("gold", 0.0019, 0.0006, { x: o.x + q * 0.004, y: top + 0.0081, z: o.z }, 12);
        }
        k.slab("white", 0.0112, 0.007, 0.0082, { x: s * TAP.x, y: top + 0.0035, z: TAP.z }, 0.0008, 0.0004);
        for (const q of [-1, 1])
          k.rod("gold", 0.0007, 0.0006, { x: s * TAP.x + q * 0.0021, y: top + 0.0071, z: TAP.z }, 8);
        // 쓰지 않는 막대를 끼워 두는 자리
        for (const q of [-1, 1])
          k.rod("nylon", 0.0024, 0.006, { x: s * 0.02 + q * 0.012, y: top + 0.003, z: 0.03 }, 12);
        // 판 모서리 나사
        for (const z of [-1, 1]) k.rod("steel", 0.0035, 0.002, { x: s * 0.159, y: top + 0.001, z: z * 0.03 }, 6);
      }
      for (let i = 0; i < 4; i++) {
        k.rod("nylon", 0.0062, 0.006, { x: postX(i), y: top + 0.003, z: POST_Z }, 20);
        k.rod("gold", 0.0034, 0.0125, { x: postX(i), y: top + 0.0062, z: POST_Z }, 16);
      }
      // 비행제어기 전원 장치(PMU): 두 입력을 다이오드로 묶어 받는다
      k.slab("plastic", 0.036, 0.012, 0.014, { y: top + 0.006, z: -0.0115 }, 0.002, 0.0008);
    },
    undefined,
    node,
  );
  parts.label("builtXtPanelText", board, PANEL.w - 0.004, PANEL.h - 0.004, 1956, { y: top + 0.0002 }, (g, W, H) => {
    const s = W / ((PANEL.w - 0.004) * 1000); // 1mm 당 픽셀
    g.fillStyle = "#15191d";
    g.fillRect(0, 0, W, H);
    g.translate(W / 2, H / 2);
    const text = (t: string, x: number, z: number, size: number, c = "#e8ecef") => {
      g.fillStyle = c;
      g.font = `700 ${size * s}px sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(t, x * s, -z * s);
    };
    (["A", "B"] as const).forEach((r, i) => {
      const q = i ? 1 : -1;
      g.fillStyle = i ? "#6e431f" : "#234a7c";
      g.fillRect((q * 95 - 52) * s, -33 * s, 104 * s, 66 * s);
      text(`계통 ${r}`, q * 95 - 37, 23, 7.4, "#ffffff");
      text("배터리 입력", q * 95 + 35.5, 23, 5.4, "#ffffff");
      text("＋      －", q * 95, 6, 5.4, "#ffd36b");
      text("모터 출력", q * 95 - 35.5, 6, 5.4, "#ffffff");
      text(`PMU ${r}`, q * 34, -31.5, 4.2);
    });
    ["A＋", "B＋", "A－", "B－"].forEach((t, i) => text(t, postX(i) * 1000, 17.6, 6, i < 2 ? "#ff8d80" : "#cfd6db"));
  });
  parts.label("builtXtPmuText", board, 0.032, 0.0105, 320, { y: top + 0.0122, z: -0.0115 }, (g, W, H) => {
    g.fillStyle = "#26292d";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#f4f6f7";
    g.font = `700 ${H * 0.55}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("PMU 전원", W / 2, H / 2);
  });
  (["A", "B"] as const).forEach((r, i) => {
    const q = i ? 1 : -1;
    boards.site(`in:${r}`, node, new Vector3(q * RAIL_X, INPUT.mouth, IN_Z), 0.036, 0.018);
    for (let k = 0; k < 8; k++) {
      const o = outAt(q, k);
      boards.site(`mot:${r}${k}`, node, new Vector3(o.x, top + 0.008, o.z), 0.0155, 0.0095);
    }
    boards.site(`tap:${r}`, node, new Vector3(q * TAP.x, top + 0.007, TAP.z), 0.0115, 0.009);
  });
  // 막대 자리: 이웃한 두 기둥 사이(A＋B＋ / B＋A－ / A－B－)
  (["link:pp", "link:pn", "link:nn"] as const).forEach((id, k) =>
    boards.site(id, node, new Vector3((postX(k) + postX(k + 1)) / 2, top + 0.0062, POST_Z), 0.022, 0.014),
  );
  /** 판 기준 자리(x 오른쪽, z 위, 판에서 나온 y) → 기체 기준 */
  return (x: number, up: number, out: number) => at.add(new Vector3(x, up, -out));
}

/** 배터리 입력 커넥터 자리(기체 기준) */
export const inputAt = (at: Vector3, i: number) => at.add(new Vector3((i ? 1 : -1) * RAIL_X, IN_Z, -INPUT.center));

/** 살포 계통 자리(기체 기준). 옆(+x)에서 보아 왼쪽(−z)부터 펌프 → 유량계, 그 위가 노즐 분배관 */
export function sprayAt(tr: number, tankY: number) {
  const pump = new Vector3(tr + 0.07, tankY - tr * 0.8, 0);
  return {
    pump,
    flow: pump.add(new Vector3(0.03, 0, 0.26)),
    mani: pump.add(new Vector3(0.01, 0.1, 0.22)),
    tank: new Vector3(0.034, tankY - tr * 1.4 - 0.012, 0),
  };
}

/** 약통 옆 받침대에 단 펌프·유량계·노즐 분배관, 몸체의 흐름 화살표. 돌려주는 값: 화살표 두 개(돌리면 반대 방향) */
export function sprayParts(
  scene: Scene,
  root: TransformNode,
  part: MakePart,
  parts: Parts,
  boards: Boards,
  tr: number,
  tankY: number,
  n: number,
) {
  const at = sprayAt(tr, tankY);
  const nip = (k: Kit, a: Parameters<Kit["pipe"]>[4]) => {
    k.pipe("white", 0.0056, 0.0036, 0.022, a, 18);
  };
  const pump = part("builtPump", at.pump, (k) => {
    // 브러시리스 다이어프램 펌프: 머리(볼트 네 개) + 모터 통 + 받침, 들고나는 꼭지
    k.slab("plastic", 0.07, 0.056, 0.036, { z: 0.034 }, 0.008, 0.004);
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        k.rod("steel", 0.0035, 0.004, { x: x * 0.028, y: y * 0.022, z: 0.053, rx: Math.PI / 2 }, 6);
    k.rod("aluBlack", 0.025, 0.066, { z: -0.018, rx: Math.PI / 2 }, 32);
    for (let i = 0; i < 6; i++)
      k.pipe("aluBlack", 0.0265, 0.024, 0.003, { z: -0.044 + i * 0.009, rx: Math.PI / 2 }, 32);
    // 받침대: 약통 옆면에서 나온 판 위에 펌프·유량계가 함께 앉는다
    k.slab("alu", 0.44, 0.004, 0.05, { x: -0.12, y: -0.032, z: 0.012 }, 0.004, 0.001);
    for (const x of [0.06, -0.06]) k.slab("alu", 0.018, 0.004, 0.075, { x, y: -0.032, z: -0.045 }, 0.002, 0.001);
    for (const q of [-1, 1]) nip(k, { x: q * 0.045, z: 0.03, rz: Math.PI / 2 });
  });
  // 머리가 바깥(+x), 꼭지가 앞뒤(±z)를 본다
  pump.rotation.y = Math.PI / 2;
  const flow = part("builtFlow", at.flow, (k) => {
    k.lathe(
      "#2a5fa0",
      [
        [0.0036, -0.032],
        [0.0056, -0.032],
        [0.0056, -0.013],
        [0.0175, -0.01],
        [0.0175, 0.01],
        [0.0056, 0.013],
        [0.0056, 0.032],
        [0.0036, 0.032],
      ],
      28,
    );
    k.slab("plastic", 0.012, 0.036, 0.026, { x: 0.018 }, 0.002, 0.001);
    k.slab("plastic", 0.02, 0.016, 0.014, { z: 0.0235 }, 0.002, 0.001);
  });
  flow.rotation.x = Math.PI / 2;
  part("builtHoseMani", at.mani, (k) => {
    const L = n * 0.02 + 0.012;
    k.rod("aluBlack", 0.011, L, { rx: Math.PI / 2 }, 24);
    for (let i = 0; i < n; i++) k.pipe("white", 0.0056, 0.0036, 0.02, { y: 0.018, z: (i - (n - 1) / 2) * 0.02 }, 16);
    nip(k, { z: L / 2 + 0.009, rx: Math.PI / 2 });
    // 받침대에서 올라온 다리
    k.slab("alu", 0.004, 0.13, 0.016, { x: -0.013, y: -0.066 }, 0.001, 0.0005);
  });
  part("builtTankOut", at.tank.subtract(new Vector3(0.034, 0, 0)), (k) => {
    k.rod("plastic", 0.012, 0.02, { y: 0.006 }, 20);
    k.pipe("white", 0.0056, 0.0036, 0.034, { x: 0.017, rz: Math.PI / 2 }, 18);
  });
  // 꼭지: 호스 끝(원점)이 몸체에 닿는 자리
  boards.site("hose:P1", root, at.pump.add(new Vector3(0.03, 0, -0.036)), 0.02, 0.02, "back");
  boards.site("hose:P2", root, at.pump.add(new Vector3(0.03, 0, 0.036)), 0.02, 0.02, "front");
  boards.site("hose:F1", root, at.flow.add(new Vector3(0, 0, -0.014)), 0.02, 0.02, "back");
  boards.site("hose:F2", root, at.flow.add(new Vector3(0, 0, 0.014)), 0.02, 0.02, "front");
  // 흐름 화살표(기본: 왼쪽 → 오른쪽)
  const arrow = (name: string, host: Mesh, p: Vector3, w: number, d: number, bg: string) => {
    const face = new TransformNode(`${name}Node`, scene);
    face.parent = root;
    face.position.copyFrom(p);
    // 겉면이 +x, 그림의 오른쪽이 +z, 위가 +y
    face.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(
      new Vector3(0, 0, 1),
      new Vector3(1, 0, 0),
      new Vector3(0, 1, 0),
    );
    face.setParent(host);
    return parts.label(name, face, w, d, 256, {}, (g, W, H) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#ffd36b";
      g.beginPath();
      g.moveTo(W * 0.1, H * 0.38);
      g.lineTo(W * 0.56, H * 0.38);
      g.lineTo(W * 0.56, H * 0.12);
      g.lineTo(W * 0.92, H * 0.5);
      g.lineTo(W * 0.56, H * 0.88);
      g.lineTo(W * 0.56, H * 0.62);
      g.lineTo(W * 0.1, H * 0.62);
      g.fill();
    });
  };
  const arrows = {
    pump: arrow("builtPumpArrow", pump, at.pump.add(new Vector3(0.0524, 0, 0)), 0.044, 0.024, "#2b2d30"),
    flow: arrow("builtFlowArrow", flow, at.flow.add(new Vector3(0.0242, 0, 0)), 0.033, 0.0225, "#2b2d30"),
  };
  /** 노즐 호스가 나가는 자리 */
  const outlet = (i: number) => at.mani.add(new Vector3(0, 0.026, (i - (n - 1) / 2) * 0.02));
  const inlet = at.mani.add(new Vector3(0, 0, (n * 0.02 + 0.012) / 2));
  return { at, arrows, outlet, inlet };
}
