// 조립 평가: 부품함(정답 부품 + 이 기체에 맞지 않는 부품)·공구 벽, 부품·공구를 기체의 어느 자리에 놓으면
// 어떤 작업이 시작되는지(놓을 자리·먼저 끝나야 할 작업), 실수 기록과 채점.
// 단계 목록을 따라 누르는 대신, 무엇을 어디에 어떤 순서로 다는지를 학생이 스스로 고르게 한다.
import type { PartClass, SavedBuild } from "./builds";
import { motorSpinsCw, type Fault, type Step, type Tool } from "./assembly";
import { planFor } from "./wiring";

export type IconKey =
  | "frame"
  | "motor"
  | "esc4in1"
  | "pdb"
  | "fc"
  | "pixhawk"
  | "esc"
  | "pigtail"
  | "rx"
  | "gps"
  | "vtx"
  | "gimbal"
  | "prop_cw"
  | "prop_ccw"
  | "prop_big"
  | "battery"
  | "damper"
  | "standoff"
  | "topplate"
  | "tank"
  | "pump"
  | "flowmeter"
  | "nozzle"
  | "pm"
  | "inverter"
  | "encoder";

export interface KitItem {
  id: string;
  name: string;
  icon: IconKey;
  count: number;
  /** 이 기체에 맞지 않는 부품(왜 틀렸는지) */
  decoy?: string;
}

/** 부품·공구를 자리에 놓으면 시작되는 작업 */
export interface Action {
  step: string;
  /** 부품 id 또는 공구 */
  by: { item: string } | { tool: Tool };
  slot: string;
  /** 먼저 끝나 있어야 하는 작업 */
  needs: string[];
}

export interface Mistake {
  /** wrong_tool·unneeded: 정비(맞지 않는 공구로 점검, 멀쩡한 부품 교체) */
  kind: "wrong_part" | "wrong_slot" | "order" | "wrong_tool" | "unneeded";
  text: string;
}

const PROP_NAME: Record<PartClass, string> = { fpv5: "5인치", mid: "10인치", agri: "대형" };

/** 이 기체의 부품함과 놓기 규칙 */
export function kitFor(b: SavedBuild, steps: Step[]): { items: KitItem[]; actions: Action[] } {
  const ids = new Set(steps.map((s) => s.id));
  const v = (b.airframe as { build?: { escType?: string; pdb?: string | null; fcBoard?: string } }).build ?? {};
  const rotors = ((b.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
  const single = v.escType ? v.escType === "single" : b.class === "mid";
  const fpv = b.class === "fpv5";
  const plan = planFor(b);
  const spinsCw = (i: number) => motorSpinsCw(i, plan.firstCw);
  // 스택 아래 판(4-in-1 변속기 또는 분배 보드): 비행제어기보다 먼저
  const board: KitItem | null =
    fpv && !single
      ? { id: "board", name: "4-in-1 변속기", icon: "esc4in1", count: 1 }
      : single && v.pdb !== "frame" && b.class !== "agri"
        ? { id: "board", name: "분배 보드(PDB)", icon: "pdb", count: 1 }
        : null;
  const items: KitItem[] = [
    { id: "frame", name: "아래판·암", icon: "frame", count: 1 },
    { id: "standoff", name: "스탠드오프 4개", icon: "standoff", count: 1 },
    { id: "top", name: "윗판", icon: "topplate", count: 1 },
  ];
  // 중형·방제기 모터는 회전 방향별로 나온다(셀프 타이트닝 프롭 너트의 나사 방향이 다름): 너트 색으로 구분
  // FPV 모터는 하나로 같고 회전 방향은 변속기 설정으로 정한다
  const cwCount = Array.from({ length: rotors }, (_, i) => i).filter(spinsCw).length;
  if (fpv) items.push({ id: "motor", name: "모터", icon: "motor", count: rotors });
  else {
    items.push({ id: "motor_cw", name: "모터 ↻ 시계용(검은 너트)", icon: "motor", count: cwCount });
    items.push({ id: "motor_ccw", name: "모터 ↺ 반시계용(은색 너트)", icon: "motor", count: rotors - cwCount });
  }
  if (board) items.push(board);
  // 비행제어기 방진(FPV: 고무 그로밋, 중형·방제기: 방진 받침)
  items.push({ id: "damper", name: fpv ? "방진 고무(그로밋) 4개" : "방진 받침(댐퍼)", icon: "damper", count: 1 });
  items.push({
    id: "fc",
    name: "비행제어기",
    icon: v.fcBoard === "stack" || fpv ? "fc" : "pixhawk",
    count: 1,
  });
  if (single && b.class !== "agri")
    items.push({ id: "esc", name: "변속기(모터마다 하나)", icon: "esc", count: rotors });
  items.push({ id: "pigtail", name: "배터리 선(XT 커넥터)", icon: "pigtail", count: 1 });
  // 전원 경로: Pixhawk는 전원 모듈, 방제기는 같은 배터리 두 개
  if (ids.has("fcpower") && plan.power === "pm")
    items.push({
      id: "pm",
      name: `전원 모듈(${plan.info.pmName?.replace(/^Holybro /, "") ?? "PM"})`,
      icon: "pm",
      count: 1,
    });
  if (ids.has("fcpower") && plan.power === "agri")
    items.push({ id: "battery", name: "배터리 2개(같은 종류)", icon: "battery", count: 1 });
  // 수신기 연결 부품: F4 비행제어기에 SBUS를 쓸 때 반전기, PWM 수신기를 RC IN에 쓸 때 PPM 인코더
  if (ids.has("rx") && plan.fc === "fpv" && plan.rxModes.includes("sbus"))
    items.push({ id: "inverter", name: "SBUS 반전기(인버터)", icon: "inverter", count: 1 });
  if (ids.has("rx") && plan.fc !== "fpv" && plan.rxModes.includes("pwm"))
    items.push({ id: "encoder", name: "PPM 인코더(PWM → PPM)", icon: "encoder", count: 1 });
  if (ids.has("rx")) items.push({ id: "rx", name: "수신기", icon: "rx", count: 1 });
  if (ids.has("gps")) items.push({ id: "gps", name: "GPS", icon: "gps", count: 1 });
  if (ids.has("vtx")) items.push({ id: "vtx", name: "영상 송신기·카메라", icon: "vtx", count: 1 });
  if (ids.has("gimbal")) items.push({ id: "gimbal", name: "짐벌 카메라", icon: "gimbal", count: 1 });
  if (ids.has("tank")) {
    items.push({ id: "tank", name: "약통", icon: "tank", count: 1 });
    items.push({ id: "pump", name: "살포 펌프", icon: "pump", count: 1 });
    items.push({ id: "flowmeter", name: "호스·유량계 묶음", icon: "flowmeter", count: 1 });
    items.push({ id: "nozzle", name: "노즐", icon: "nozzle", count: rotors });
  }
  const half = Math.ceil(rotors / 2);
  items.push({ id: "prop_cw", name: `${PROP_NAME[b.class]} 프롭 ↻ 시계용`, icon: "prop_cw", count: half });
  items.push({ id: "prop_ccw", name: `${PROP_NAME[b.class]} 프롭 ↺ 반시계용`, icon: "prop_ccw", count: rotors - half });
  // 이 기체에 맞지 않는 부품(골라 달면 실수)
  if (fpv) {
    items.push({
      id: "decoy_prop",
      name: "6인치 프롭",
      icon: "prop_big",
      count: 2,
      decoy: "이 프레임은 5인치까지 — 6인치는 암·몸체에 닿습니다",
    });
    items.push({
      id: "decoy_esc",
      name: "4S 전용 변속기",
      icon: "esc",
      count: 1,
      decoy: "배터리가 6S라 4S 전용 변속기는 전원을 넣는 순간 탑니다",
    });
  } else if (b.class === "mid") {
    items.push({
      id: "decoy_prop",
      name: "5인치 레이싱 프롭",
      icon: "prop_cw",
      count: 2,
      decoy: "이 모터·기체에는 10인치급 프롭이 맞습니다 — 5인치는 힘이 모자랍니다",
    });
    items.push({
      id: "decoy_fc",
      name: "FPV용 비행제어기(30.5mm)",
      icon: "fc",
      count: 1,
      decoy: "이 기체의 비행제어기는 픽스호크입니다 — GPS 임무 비행을 못 합니다",
    });
  } else {
    items.push({
      id: "decoy_prop",
      name: "10인치 프롭",
      icon: "prop_cw",
      count: 2,
      decoy: "방제기에는 기체에 맞는 대형 프롭을 씁니다",
    });
  }

  const actions: Action[] = [];
  const add = (step: string, by: Action["by"], slot: string, needs: string[]) => {
    if (ids.has(step) || step === "board" || step === "damper")
      actions.push({
        step,
        by,
        slot,
        needs: needs.filter((n) => (n === "board" ? !!board : n === "damper" || ids.has(n))),
      });
  };
  // 안쪽 보드에 하는 납땜·배터리 선(윗판·비행제어기를 덮기 전에 끝낸다)
  const wiring = steps.filter((s) => /^(solder|power)\d|^battlead$/.test(s.id)).map((s) => s.id);
  const boardWork = steps
    .filter((s) => /^(solder|power)\d|^battlead$/.test(s.id) && (fpv || b.class === "mid"))
    .map((s) => s.id);
  add("frame", { item: "frame" }, "frame", []);
  add("standoff", { item: "standoff" }, "standoff", ["frame"]);
  const motorItem = (i: number) => (fpv ? "motor" : spinsCw(i) ? "motor_cw" : "motor_ccw");
  for (let i = 0; i < rotors; i++) add(`motor${i}`, { item: motorItem(i) }, `motor${i}`, ["frame"]);
  if (board) add("board", { item: "board" }, "board", ["standoff"]);
  for (let i = 0; i < rotors; i++) {
    // 4-in-1: 비행제어기를 올리기 전에 변속기 모서리 패드에 모터선 납땜
    if (fpv && !single) add(`solder${i}`, { tool: "iron" }, `pads:solder${i}`, [`motor${i}`, "board"]);
    else if (fpv) {
      add(`solder${i}`, { item: "esc" }, `esc${i}`, [`motor${i}`]);
      add(`power${i}`, { tool: "iron" }, `pads:power${i}`, [`solder${i}`, "board"]);
    } else if (b.class === "mid") add(`solder${i}`, { item: "esc" }, `esc${i}`, [`motor${i}`, "board"]);
  }
  // 중형: 모터선 ↔ 변속기 바나나 커넥터(손으로 꽂는다)
  for (let i = 0; i < rotors; i++) add(`plug${i}`, { tool: "hand" }, `plug${i}`, [`motor${i}`, `solder${i}`]);
  add("battlead", { item: "pigtail" }, "xt", [board ? "board" : "standoff"]);
  if (fpv) {
    // FPV: 변속기 판 → 납땜 → 방진 고무 → 비행제어기 → 수신기 → 윗판
    add("damper", { item: "damper" }, "stack", ["board", ...boardWork]);
    add("stack", { item: "fc" }, "stack", ["board", "damper", ...boardWork]);
    // 개별 변속기: 비행제어기 전원(분배 보드) → 신호선
    add("fcpower", { tool: "hand" }, "stack", ["stack", "orient"]);
    add("escsig", { tool: "hand" }, "fcout", ["stack", "orient", ...(ids.has("fcpower") ? ["fcpower"] : [])]);
    add("rx", { item: "rx" }, "rx", ["stack", "orient"]);
    add("top", { item: "top" }, "top", ["standoff", "stack", "orient", "rx", "escsig"]);
    add("vtx", { item: "vtx" }, "vtx", ["top"]);
    add("gps", { item: "gps" }, "gps", ["top"]);
  } else {
    // 중형·방제기: 분배 보드·변속기 납땜 → 윗판 → 방진 받침 → 비행제어기(윗판 위) → 수신기·GPS
    // 방제기는 배터리 선(전원 배선)까지 마친 뒤 윗판을 덮는다
    // 짐벌 받침 나사는 아래판 위에서 조이므로 윗판을 덮기 전에 단다
    add("top", { item: "top" }, "top", ["standoff", ...boardWork, ...(b.class === "agri" ? ["battlead"] : ["gimbal"])]);
    add("damper", { item: "damper" }, "stack", ["top"]);
    add("stack", { item: "fc" }, "stack", ["top", "damper"]);
    // 전원: 전원 모듈(Pixhawk)·배터리 두 개(방제기)를 배터리 선 자리에
    if (plan.power === "pdb") add("fcpower", { tool: "hand" }, "stack", ["stack", "orient"]);
    else add("fcpower", { item: plan.power === "agri" ? "battery" : "pm" }, "xt", ["stack", "battlead"]);
    add("escsig", { tool: "hand" }, "fcout", [
      "stack",
      "orient",
      ...steps.filter((x) => /^plug\d/.test(x.id)).map((x) => x.id),
    ]);
    add("rx", { item: "rx" }, "rx", ["stack"]);
    add("gps", { item: "gps" }, "gps", ["stack"]);
  }
  add("gimbal", { item: "gimbal" }, "gimbal", ["frame"]);
  // 방제기: 약통 → 펌프 → 호스·유량계 → 노즐(모터마다), 접이식 암은 손으로 펴고 잠근다
  add("tank", { item: "tank" }, "tank", ["frame"]);
  add("pump", { item: "pump" }, "pump", ["tank"]);
  add("plumb", { item: "flowmeter" }, "pump", ["pump"]);
  for (let i = 0; i < rotors; i++) {
    add("nozzles", { item: "nozzle" }, `nozzle${i}`, ["plumb", `motor${i}`]);
    add(`armlock${i}`, { tool: "hand" }, `arm${i}`, [`motor${i}`]);
  }
  // 단락 검사는 납땜·배터리 선을 모두 마친 뒤, 프롭은 단락 검사(와 설정) 뒤에
  add("short", { tool: "multimeter" }, "xt", wiring);
  // 프롭은 맨 마지막: 다른 작업(비행제어기·윗판·영상·짐벌·방제기 암 잠금 등)을 모두 마친 뒤
  const allButProps = [...ids].filter((x) => x !== "props");
  for (let i = 0; i < rotors; i++) {
    add("props", { item: "prop_cw" }, `props${i}`, allButProps);
    add("props", { item: "prop_ccw" }, `props${i}`, allButProps);
  }
  return { items, actions };
}

/** 결함마다 감점, 치명 결함(비행 전에 기체가 타거나 뒤집히는 것)은 불합격 */
const CRITICAL: Fault["kind"][] = [
  "polarity",
  "bridge",
  "prop_wrong",
  "fc_yaw",
  "rx_swap",
  "long_screw",
  // 방제기: 약이 안 나감·비행 중 암이 처짐
  "pump_reversed",
  "arm_unlocked",
  "motor_map",
  // 배선: 시동이 걸리지 않거나·타거나·이륙하자마자 뒤집힘·비행 중 추락
  "rx_port",
  "rx_burn",
  "fc_unpowered",
  "fc_burn",
  "batt_series",
  "batt_mismatch",
  "esc_no_sig",
  "rx_chmap",
  "batt_group",
];

export interface Report {
  score: number;
  pass: boolean;
  lines: { text: string; points: number }[];
}

export function scoreAssembly(faults: Fault[], mistakes: Mistake[], notes: string[]): Report {
  const lines: { text: string; points: number }[] = [];
  const count = (k: Mistake["kind"]) => mistakes.filter((m) => m.kind === k).length;
  const wp = count("wrong_part");
  const ws = count("wrong_slot");
  const od = count("order");
  if (wp) lines.push({ text: `맞지 않는 부품을 고름 ${wp}번`, points: -5 * wp });
  if (ws) lines.push({ text: `부품을 엉뚱한 자리에 놓음 ${ws}번`, points: -3 * ws });
  if (od) lines.push({ text: `순서를 어김 ${od}번`, points: -5 * od });
  const crit = faults.filter((f) => CRITICAL.includes(f.kind)).length;
  const minor = faults.length - crit;
  if (crit) lines.push({ text: `치명 결함 ${crit}곳(비행 전에 타거나 뒤집힘)`, points: -20 * crit });
  if (minor) lines.push({ text: `결함 ${minor}곳(풀림·냉납·뭉갬 등)`, points: -10 * minor });
  const n = new Set(notes).size;
  if (n) lines.push({ text: `공구·작업 습관 지적 ${n}건`, points: -2 * n });
  const score = Math.max(0, 100 + lines.reduce((a, l) => a + l.points, 0));
  return { score, pass: score >= 70 && crit === 0, lines };
}
