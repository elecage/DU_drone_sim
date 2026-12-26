// 조립 작업대: 저장한 조립 기체로 실제 조립 순서를 만든다(프레임 → 모터 → 스택 → 납땜 → 배선 → 단락 검사 → 프롭).
// 단계마다 알맞은 공구·나사·토크·온도가 있고, 틀리면 기체 결함(Fault)으로 남아 시험 비행에서 드러난다(4b).
import type { PartGroup } from "../scene/builtdrone";
import type { PartClass, SavedBuild } from "./builds";
import { motorLabel, motorNo, outLabel, planFor, posName, type Plan } from "./wiring";

export type Tool =
  | "hex15"
  | "hex20"
  | "hex25"
  | "hex30"
  | "torque"
  | "iron"
  | "flux"
  | "solder"
  | "threadlock"
  | "multimeter"
  | "propwrench"
  | "zip"
  /** 정비: 손끝·눈(프롭 훑기·모터 손으로 돌리기·커넥터 보기) */
  | "hand"
  /** 정비: 셀 체커(셀마다 전압·내부 저항) */
  | "cellcheck"
  /** 정비: 밸런스 충전기 */
  | "charger"
  /** 납 제거: 솔더 윅(구리 브레이드) — 인두로 윅 위를 눌러 녹은 납을 빨아들인다 */
  | "wick"
  /** 납 제거: 납 흡입기(솔더 석션) — 인두로 녹인 납을 버튼 한 번에 빨아낸다 */
  | "sucker";

export const TOOL_NAME: Record<Tool, string> = {
  hex15: "육각렌치 1.5mm",
  hex20: "육각렌치 2.0mm",
  hex25: "육각렌치 2.5mm",
  hex30: "육각렌치 3.0mm",
  torque: "토크 드라이버",
  iron: "인두",
  flux: "플럭스",
  solder: "실납(유연)",
  threadlock: "나사 고정제(청색)",
  multimeter: "멀티미터",
  propwrench: "프롭 렌치",
  zip: "케이블 타이",
  hand: "손끝·눈",
  cellcheck: "셀 체커",
  charger: "밸런스 충전기",
  wick: "솔더 윅(납 제거)",
  sucker: "납 흡입기",
};

/** 조립 실수가 남긴 결함(시험 비행에서 드러난다) */
export type Fault =
  /** why: 왜 풀리는지(고정제 빠짐·토크 모자람·나사 짧음) */
  | { kind: "loose_bolt"; where: string; motor?: number; why?: string }
  | { kind: "stripped"; where: string; why?: string }
  | { kind: "long_screw"; motor: number }
  | { kind: "cold_joint"; motor: number }
  | { kind: "bridge"; motor: number }
  | { kind: "pad_lift"; motor: number }
  /** where: 어디의 극성인지(배터리 선·콘덴서·수신기 5V/GND) — 없으면 배터리 선 */
  | { kind: "polarity"; where?: string }
  | { kind: "fc_yaw"; deg: number }
  /** device: TX·RX를 같은 것끼리 이은 장치(수신기·GPS) */
  | { kind: "rx_swap"; device?: string }
  | { kind: "prop_wrong"; motor: number }
  /** 모터선 순서로 정해진 회전 방향이 반대(실수 아님 — 설정의 모터 시험에서 역회전으로 바꾼다) */
  | { kind: "motor_dir"; motor: number }
  /** 정비: 이 빠진 프롭·닳은 베어링(날수록 생긴다) */
  | { kind: "prop_chip"; motor: number }
  | { kind: "bearing"; motor: number }
  /** 비행제어기를 방진 고무·받침 없이 달았다 */
  | { kind: "no_damper" }
  /** 방제기: 접이식 암 잠금 슬리브를 끝까지 돌리지 않았다 */
  | { kind: "arm_unlocked"; motor: number }
  /** 방제기: 펌프 입구·출구를 반대로 이었다 */
  | { kind: "pump_reversed" }
  /** 방제기: 호스 클램프를 덜 조였다 */
  | { kind: "hose_leak" }
  /** 방제기: 노즐을 덜 달았다 */
  | { kind: "nozzle_missing"; missing: number; total: number }
  /** 변속기 신호선을 비행제어기 출력(M1~)에 엇갈려 꽂음: 비행제어기가 자리 j 모터라고 보는 출력에 실제로 꽂힌 모터 = map[j]. why: 모터마다 어디에 꽂았는지 */
  | { kind: "motor_map"; map: number[]; why?: string }
  /** 모터 회전 방향과 나사 방향이 다른 모터를 그 자리에 달았다(셀프 타이트닝 너트가 풀린다) */
  | { kind: "prop_nut"; motor: number }
  // ── 배선(커넥터·포트·전원 경로) ──
  /** 수신기를 맞지 않는 포트·방식으로 이었다(조종 신호 없음) */
  | { kind: "rx_port"; why?: string }
  /** 수신기에 정격보다 높은 전압 */
  | { kind: "rx_burn"; why?: string }
  /** 비행제어기 전원 입력에 전원이 오지 않는다 */
  | { kind: "fc_unpowered"; why?: string }
  /** 비행제어기 5V 입력에 배터리 전압 */
  | { kind: "fc_burn"; why?: string }
  /** 방제기: 배터리 두 개를 직렬로 */
  | { kind: "batt_series" }
  /** 방제기: 전압이 다른 배터리를 병렬로 */
  | { kind: "batt_mismatch"; why?: string }
  /** 서보 리드를 뒤집거나 모터가 아닌 출력에 꽂아 그 모터에 신호가 없다 */
  | { kind: "esc_no_sig"; motor: number; why?: string }
  /** GPS 위치를 받지 못한다 */
  | { kind: "gps_none"; why?: string }
  /** 외부 나침반이 잡히지 않는다 */
  | { kind: "compass_none"; why?: string }
  /** 변속기 BEC 여러 개를 서보 레일에 함께 */
  | { kind: "bec_parallel"; why?: string }
  /** 수신기 채널 순서가 바뀜(PPM 인코더 입력 순서): 축 k(0 롤·1 피치·2 스로틀·3 요)에 채널 map[k] */
  | { kind: "rx_chmap"; map: number[]; why?: string }
  /** 방제기: 배터리 한 계통이 먼저 바닥남(after_s초 뒤 motors 멈춤, fc면 비행제어기도 꺼짐) */
  | { kind: "batt_group"; motors: number[]; after_s: number; fc: boolean; why?: string }
  /** 방제기: 같은 방향 모터끼리 한 배터리에 묶음 */
  | { kind: "batt_split"; motors: number[]; why?: string };

export const FAULT_TEXT: Record<Fault["kind"], string> = {
  loose_bolt: "볼트가 덜 조였거나 고정제가 없어 진동에 풀립니다 — 비행 중 떨림이 커지고 부품이 흔들립니다",
  stripped: "너무 세게 조여 나사산이 뭉개졌습니다 — 고정력이 없습니다",
  long_screw: "모터 나사가 너무 길어 권선에 닿습니다 — 합선으로 모터가 탑니다",
  cold_joint: "냉납(덜 녹은 납땜) — 진동에 접촉이 끊겼다 붙었다 해 모터가 순간순간 멈춥니다",
  bridge: "납이 이웃 패드에 붙었습니다(합선) — 전원을 넣는 순간 변속기가 탑니다",
  pad_lift: "너무 뜨겁게·오래 지져 패드가 들떴습니다 — 그 채널을 쓸 수 없습니다",
  polarity: "배터리 선 극성이 반대입니다 — 전원을 넣는 순간 변속기·비행제어기가 탑니다",
  fc_yaw: "비행제어기 화살표가 앞을 보지 않습니다 — 설정에서 보정하지 않으면 이륙하자마자 뒤집힙니다",
  rx_swap: "수신기 TX·RX를 엇갈리지 않고 같은 것끼리 이었습니다 — 조종 신호가 들어가지 않습니다",
  prop_wrong: "모터 회전 방향과 다른 프롭을 달았습니다 — 그 로터가 힘을 못 내 이륙 순간 뒤집힙니다",
  motor_dir: "모터가 거꾸로 돕니다 — 설정의 모터 시험에서 확인하고 역회전으로 바꾸세요",
  prop_chip: "프롭에 이가 빠졌습니다 — 불균형 진동, 교체하세요",
  bearing: "모터 베어링이 닳았습니다 — 진동·소음, 교체하세요",
  no_damper:
    "비행제어기를 방진 고무(받침) 없이 달았습니다 — 모터 진동이 자이로에 그대로 들어가 기체가 떨고 제어가 흔들립니다",
  arm_unlocked: "접이식 암을 끝까지 잠그지 않았습니다 — 비행 중 암이 처져 힘이 모자라고 기체가 흔들립니다",
  pump_reversed: "펌프 입구·출구를 반대로 이었습니다 — 약을 빨아올리지 못해 거의 뿌려지지 않습니다",
  hose_leak: "호스 클램프를 덜 조였습니다 — 약이 새어 살포량이 줄고 기체·사람에 약이 묻습니다",
  nozzle_missing: "노즐을 덜 달았습니다 — 살포폭이 줄고 줄무늬(안 뿌려진 띠)가 생깁니다",
  motor_map:
    "변속기 신호선을 비행제어기 출력(M1~)에 번호와 다르게 꽂았습니다 — 비행제어기 명령이 다른 모터로 가서 이륙하자마자 뒤집힙니다(설정의 모터 시험에서 드러납니다)",
  prop_nut: "회전 방향이 다른 모터(너트 색)를 달았습니다 — 돌수록 프롭 너트가 풀려 비행 중 프롭이 헛돕니다",
  rx_port:
    "수신기를 맞지 않는 포트·방식으로 이었습니다 — 조종 신호가 비행제어기에 들어가지 않아 시동이 걸리지 않습니다",
  rx_burn: "수신기에 정격보다 높은 전압을 넣었습니다 — 수신기가 타서 조종 신호가 없습니다",
  fc_unpowered: "비행제어기 전원 입력에 전원이 오지 않습니다 — 비행제어기가 켜지지 않습니다",
  fc_burn: "비행제어기 5V 입력에 배터리 전압을 넣었습니다 — 전원을 넣는 순간 비행제어기가 탑니다",
  batt_series: "배터리 두 개를 직렬로 이어 전압이 두 배가 되었습니다 — 전원을 넣는 순간 변속기가 탑니다",
  batt_mismatch: "전압이 다른 배터리를 병렬로 이었습니다 — 꽂는 순간 큰 전류가 흘러 불꽃이 튀고 커넥터가 상합니다",
  esc_no_sig:
    "변속기에 신호가 들어가지 않습니다 — 그 모터가 돌지 않아 이륙하자마자 뒤집힙니다(모터 시험에서 드러납니다)",
  gps_none: "GPS 위치가 비행제어기에 들어가지 않습니다 — GPS 모드·자동 귀환을 쓸 수 없고 자세모드로만 비행합니다",
  compass_none: "외부 나침반이 잡히지 않습니다 — 기수 방향을 몰라 GPS 모드를 쓸 수 없습니다",
  bec_parallel:
    "변속기 BEC 여러 개를 서보 레일에 함께 물렸습니다 — 서로 다투며 생기는 잡음이 GPS·수신을 방해해 GPS가 가끔 끊깁니다",
  rx_chmap: "수신기 채널 순서가 바뀌었습니다 — 스틱이 다른 축을 움직입니다(설정의 수신기 화면에서 드러납니다)",
  batt_group: "배터리 한쪽이 먼저 바닥나 그 배터리가 맡은 모터가 멈춥니다 — 비행 중 추락합니다",
  batt_split: "같은 방향으로 도는 모터끼리 한 배터리에 묶었습니다 — 배터리가 처지면 한 방향 힘만 줄어 기수가 돕니다",
};

/** 결함이 어느 자리 일인지(작업대·설정 화면 목록 머리말) */
export function faultWhere(f: Fault, p: Plan): string {
  if ("where" in f && f.where) return `${f.where}: `;
  if ("motor" in f && f.motor !== undefined) return `${motorLabel(p, f.motor)}: `;
  return "";
}

export interface BoltSpec {
  /** 나사 규격·머리 육각 크기 */
  screw: string;
  hex: Tool;
  count: number;
  /** 알맞은 조임 토크(N·m) */
  torque: [number, number];
  /** 금속끼리(모터·암 금속 부품)는 나사 고정제를 바른다. 나일론 너트·플라스틱은 바르지 않는다 */
  threadlock: boolean;
  /** 나사 길이를 고르는 단계(모터): 고를 길이(mm)와 알맞은 범위 */
  lengths?: { options: number[]; good: [number, number] };
}

export interface SolderSpec {
  /** 납땜 자리 이름(예: 모터 1 선 3가닥) */
  joints: string[];
  /** 알맞은 인두 온도(°C)·가열 시간(s) */
  temp: [number, number];
  heat: [number, number];
}

export type Step =
  | { id: string; title: string; group: PartGroup; kind: "bolt"; bolt: BoltSpec; motor?: number; tip: string }
  | { id: string; title: string; group: PartGroup; kind: "solder"; solder: SolderSpec; motor?: number; tip: string }
  | { id: string; title: string; group: PartGroup; kind: "orient"; tip: string }
  | { id: string; title: string; group: PartGroup; kind: "wire"; device: string; tip: string }
  | { id: string; title: string; group: PartGroup; kind: "polarity"; tip: string }
  | { id: string; title: string; group: PartGroup; kind: "short"; tip: string }
  | { id: string; title: string; group: PartGroup; kind: "props"; tip: string }
  /** 방제기: 접이식 암 펴고 잠그기 */
  | { id: string; title: string; group: PartGroup; kind: "lock"; motor: number; tip: string }
  /** 방제기: 약통 → 펌프 → 유량계 → 노즐 호스 잇기 */
  | { id: string; title: string; group: PartGroup; kind: "plumb"; tip: string }
  /** 방제기: 노즐을 모터 아래마다 */
  | { id: string; title: string; group: PartGroup; kind: "nozzles"; tip: string }
  /** 중형: 모터선 3가닥을 변속기 바나나 커넥터에 꽂기(아무 순서나 돌지만, 두 가닥을 바꾸면 반대로 돈다) */
  | { id: string; title: string; group: PartGroup; kind: "plug"; motor: number; tip: string }
  /** 변속기 신호선 → 비행제어기 출력 M1~(harness: 4-in-1 변속기는 8핀 케이블 하나) */
  | { id: string; title: string; group: PartGroup; kind: "signal"; harness: boolean; tip: string }
  /** 비행제어기 전원 경로(전원 모듈·분배 보드 BEC·방제기 배터리 두 개) */
  | { id: string; title: string; group: PartGroup; kind: "power"; tip: string };

/** 급별 나사·공구(일반적인 규격) */
const HARDWARE: Record<PartClass, { arm: BoltSpec; motor: BoltSpec; stack: BoltSpec; armMm: number }> = {
  fpv5: {
    arm: { screw: "M3 접시머리", hex: "hex20", count: 8, torque: [0.6, 0.9], threadlock: true },
    motor: {
      screw: "M3 육각 소켓",
      hex: "hex20",
      count: 4,
      torque: [0.4, 0.7],
      threadlock: true,
      lengths: { options: [6, 8, 10, 12], good: [7, 9] },
    },
    stack: { screw: "M3 나일론 너트·방진 고무", hex: "hex20", count: 4, torque: [0.15, 0.3], threadlock: false },
    armMm: 5,
  },
  mid: {
    arm: { screw: "M3 육각 소켓", hex: "hex25", count: 8, torque: [0.8, 1.2], threadlock: true },
    motor: {
      screw: "M3 육각 소켓",
      hex: "hex25",
      count: 4,
      torque: [0.5, 0.8],
      threadlock: true,
      lengths: { options: [5, 6, 8, 10], good: [5.5, 7] },
    },
    stack: { screw: "M3 나일론 볼트·방진 패드", hex: "hex25", count: 4, torque: [0.15, 0.3], threadlock: false },
    armMm: 3,
  },
  agri: {
    arm: { screw: "M4 육각 소켓(접이식 관절)", hex: "hex30", count: 16, torque: [1.8, 2.6], threadlock: true },
    motor: {
      screw: "M4 육각 소켓",
      hex: "hex30",
      count: 4,
      torque: [1.5, 2.2],
      threadlock: true,
      lengths: { options: [8, 10, 12, 16], good: [9, 11] },
    },
    stack: { screw: "M3 볼트·방진 마운트", hex: "hex25", count: 4, torque: [0.3, 0.5], threadlock: false },
    armMm: 6,
  },
};

const MOTOR_SOLDER: SolderSpec = { joints: ["A", "B", "C"], temp: [330, 380], heat: [1.5, 3.5] };
export const POWER_SOLDER: SolderSpec = { joints: ["+", "−"], temp: [360, 410], heat: [2.5, 5.0] };

/** 저장한 기체로 조립 순서를 만든다 */
export function assemblySteps(b: SavedBuild): Step[] {
  const hw = HARDWARE[b.class];
  const visual =
    (
      b.airframe as {
        build?: {
          gps?: boolean;
          vtx?: boolean;
          fpvCam?: boolean;
          gimbal?: boolean;
          escType?: string;
          pdb?: string | null;
        };
      }
    ).build ?? {};
  // 예전에 저장한 기체(escType 없음): FPV는 4-in-1, 중형은 개별 변속기 + 분배 보드
  const single = visual.escType ? visual.escType === "single" : b.class === "mid";
  const framePdb = visual.pdb === "frame";
  const rotors = ((b.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
  const plan = planFor(b);
  const mNo = (i: number) => motorNo(plan, i);
  const pos = (i: number) => posName(rotors, i);
  const steps: Step[] = [];
  steps.push({
    id: "frame",
    title: "아래판·암 조립 — 암을 아래판에 고정",
    group: "frame",
    kind: "bolt",
    bolt: hw.arm,
    tip: "암은 금속 볼트·카본 판이라 진동에 풀리기 쉽습니다. 나사산 끝에 청색 고정제를 조금 바르고 정해진 토크로 조입니다.",
  });
  // 스탠드오프(두 판 사이 기둥): 아래판에 세운다. 윗판은 안쪽 작업(납땜·배선)을 모두 마친 뒤에 덮는다
  const m3 = b.class === "fpv5" ? "hex20" : "hex25";
  steps.push({
    id: "standoff",
    title: "스탠드오프 세우기 — 아래판에",
    group: "frame",
    kind: "bolt",
    bolt: { screw: "M3 육각 소켓(아래에서)", hex: m3, count: 4, torque: [0.4, 0.7], threadlock: true },
    tip: "알루미늄 스탠드오프를 아래판에 아래쪽에서 나사로 고정합니다. 금속끼리라 고정제를 바릅니다.",
  });
  steps.push({
    id: "top",
    title: "윗판 덮기 — 안쪽 작업을 마친 뒤",
    group: "frame",
    kind: "bolt",
    bolt: { screw: "M3 육각 소켓(위에서)", hex: m3, count: 4, torque: [0.4, 0.7], threadlock: true },
    tip:
      b.class === "fpv5"
        ? "스택·납땜·수신기 배선을 모두 마친 뒤 윗판을 덮습니다. 덮고 나면 안쪽 보드에 인두가 들어가지 않습니다."
        : "분배 보드·변속기 납땜을 마친 뒤 윗판을 덮습니다. 비행제어기는 윗판 위에 방진 받침으로 답니다.",
  });
  for (let i = 0; i < rotors; i++)
    steps.push({
      id: `motor${i}`,
      title: `모터 ${mNo(i)} 장착 · ${pos(i)} — 나사 길이 확인`,
      group: "motors",
      kind: "bolt",
      bolt: hw.motor,
      motor: i,
      tip: `나사 길이 = 암 두께(${hw.armMm}mm) + 모터에 물리는 깊이(2.5~4mm). 길면 권선에 닿아 합선, 짧으면 풀립니다.`,
    });
  steps.push({
    id: "stack",
    title:
      b.class === "fpv5" && single
        ? "비행제어기·분배 보드(PDB) 스택 장착 — 방진 고무"
        : b.class === "fpv5"
          ? "비행제어기·변속기 스택 장착 — 방진 고무"
          : "비행제어기 장착 — 방진 받침",
    group: "stack",
    kind: "bolt",
    bolt: hw.stack,
    tip: "스택은 방진 고무가 진동을 걸러야 하므로 손으로 살짝 조이는 정도(나일론 너트)입니다. 세게 조이면 고무가 눌려 진동이 그대로 들어갑니다.",
  });
  steps.push({
    id: "orient",
    title: "비행제어기 방향 — 화살표를 앞으로",
    group: "stack",
    kind: "orient",
    tip: "비행제어기 위 화살표가 기체 앞을 봐야 합니다. 배선 때문에 돌려 달았다면 설정에서 보드 방향을 꼭 맞춥니다.",
  });
  const ORDER_TIP = `${plan.fwName}의 ${plan.frameName} 순서: ${plan.order.map((i, k) => `${outLabel(plan, k)} = ${pos(i)}`).join(", ")}. 비행제어기는 '${outLabel(plan, 0)}에는 ${pos(plan.order[0])} 모터가 있다'고 믿고 그 모서리를 올리거나 내립니다 — 다른 모터를 꽂으면 엉뚱한 모서리를 밀어 이륙하자마자 뒤집힙니다.`;
  const AGRI_NOTE =
    plan.fw === "agri"
      ? " 농업용 비행제어기(JIYI 등)는 회사마다 모터 순서가 다를 수 있습니다 — 반드시 그 FC 설명서·설정 프로그램의 기체 그림을 보고 꽂습니다. 이 연습 기체는 ArduPilot과 같은 순서로 설정되어 있다고 봅니다."
      : "";
  steps.push({
    id: "escsig",
    title:
      plan.esc === "harness"
        ? "4-in-1 변속기 ↔ 비행제어기 8핀 케이블(JST-SH)"
        : plan.esc === "servo"
          ? `변속기 신호선(3핀) → ${plan.fc === "pixhawk" ? "I/O PWM OUT" : "비행제어기 출력"} — 모터 번호대로`
          : `변속기 신호선 → 비행제어기 ${outLabel(plan, 0)}~${outLabel(plan, rotors - 1)} 패드 — 모터 번호대로`,
    group: "stack",
    kind: "signal",
    harness: plan.esc === "harness",
    tip:
      plan.esc === "harness"
        ? `4-in-1 변속기와 비행제어기는 8핀 JST-SH(1.0mm) 케이블 하나로 잇습니다 — 배터리 전압(VBAT)·GND·전류 센서·텔레메트리·모터 신호 M1~M4가 한 케이블에. 비행제어기는 이 VBAT로 자기 5V·9V(BEC)를 만듭니다. 모터 번호는 모터선을 납땜한 변속기 모서리 패드(M1~M4)로 정해집니다. ${ORDER_TIP} 변속기를 돌려 달아 번호가 어긋나면 Betaflight 모터 탭에서 순서를 다시 정할 수 있지만, 처음에는 기본 순서대로 납땜합니다.`
        : plan.esc === "servo"
          ? `변속기마다 나온 3핀 서보 리드(신호 흰·노랑 / + 빨강 / − 검정·갈색)를 출력 헤더에 꽂습니다. 헤더는 세 줄(위 S 신호·가운데 + ·아래 −)이고, 신호선(흰색)이 S 줄로 가야 합니다(뒤집으면 신호가 GND 줄에 닿아 그 모터가 안 돕니다). ${ORDER_TIP} 꽂은 뒤 설정의 모터 시험에서 출력을 하나씩 돌려 맞는 모서리·방향인지 확인합니다.${AGRI_NOTE}`
          : `개별 변속기 신호선(+ GND)을 비행제어기의 모터 패드(${outLabel(plan, 0)}~)에 납땜합니다. 보드에 인쇄된 패드 이름을 보고 모터 번호대로. ${ORDER_TIP} 설정 프로그램의 모터 탭에서 모터를 하나씩 돌려 맞는 모서리·방향인지 확인합니다.`,
  });
  const SOLDER_TIP =
    "패드에 플럭스 → 인두로 패드와 선을 함께 2~3초 데운 뒤 납을 녹여 넣습니다. 덜 데우면 냉납(회색·울퉁불퉁), 오래 데우면 패드가 들뜹니다.";
  if (b.class === "fpv5")
    for (let i = 0; i < rotors; i++) {
      steps.push({
        id: `solder${i}`,
        title: single
          ? `모터 ${mNo(i)} 선 3가닥 → 변속기 ${mNo(i)} 납땜 · ${pos(i)}`
          : `모터 ${mNo(i)} 선 3가닥 → 4-in-1 ${outLabel(plan, mNo(i) - 1)} 패드 납땜 · ${pos(i)}`,
        group: "wiring",
        kind: "solder",
        solder: MOTOR_SOLDER,
        motor: i,
        tip: single
          ? `개별 변속기는 암 위에 케이블 타이로 고정하고, 모터선 3가닥을 변속기 바깥 끝 패드에 납땜합니다. ${SOLDER_TIP}`
          : `4-in-1 변속기의 양옆 가장자리에 모터마다 패드가 3개씩 있고, 가까운 모서리에 M1~M4가 인쇄되어 있습니다. 변속기 화살표를 앞으로 두면 ${pos(i)} 모서리가 ${outLabel(plan, mNo(i) - 1)} — Betaflight가 모터 ${mNo(i)}이라고 보는 자리입니다(비행제어기는 납땜 뒤에 올립니다). ${SOLDER_TIP}`,
      });
      if (single)
        steps.push({
          id: `power${i}`,
          title: `변속기 ${mNo(i)} 전원선(+·−) → 분배 보드 납땜 · ${pos(i)}`,
          group: "wiring",
          kind: "solder",
          solder: POWER_SOLDER,
          motor: i,
          tip: "굵은 전원선은 열을 많이 빼앗아 온도를 더 올리고 오래 데웁니다. 빨강은 +, 검정은 − 패드 — 분배 보드(PDB)가 배터리 전원을 변속기 넷에 나눠 줍니다.",
        });
    }
  else if (b.class === "mid")
    for (let i = 0; i < rotors; i++)
      steps.push({
        id: `solder${i}`,
        title: framePdb
          ? `변속기 ${mNo(i)} 전원선 → 프레임 아래판(PDB) 패드 납땜 · ${pos(i)}`
          : `변속기 ${mNo(i)} 전원선 납땜(분배 보드) · ${pos(i)}`,
        group: "wiring",
        kind: "solder",
        solder: POWER_SOLDER,
        motor: i,
        tip: framePdb
          ? `이 프레임은 아래판이 분배 보드(PDB)입니다. 아래판 패드에 + · − 를 납땜하고, 끝나면 납땜 자리를 모두 절연(액상 절연제·실리콘)한 뒤 단락을 검사합니다. ${SOLDER_TIP}`
          : `모터와 변속기는 바나나 커넥터로 잇고, 변속기 전원선만 분배 보드에 납땜합니다. ${SOLDER_TIP}`,
      });
  if (b.class === "mid")
    for (let i = 0; i < rotors; i++)
      steps.push({
        id: `plug${i}`,
        title: `모터 ${mNo(i)} 선 3가닥 ↔ 변속기 ${mNo(i)} 바나나 커넥터 · ${pos(i)}`,
        group: "wiring",
        kind: "plug",
        motor: i,
        tip: "모터선 3가닥을 변속기 끝의 바나나 커넥터 3개에 끝까지 꽂습니다. 순서는 아무렇게나 꽂아도 돌지만, 어느 두 가닥을 바꾸느냐에 따라 회전 방향이 반대가 됩니다 — 설정의 모터 시험에서 확인하고 두 가닥을 바꾸거나 설정에서 역회전으로 바꿉니다.",
      });
  steps.push({
    id: "battlead",
    title: "배터리 선·커넥터 극성",
    group: "wiring",
    kind: "polarity",
    tip: "빨강(+)은 + 패드, 검정(−)은 − 패드. 반대로 달면 전원을 넣는 순간 변속기가 탑니다. 콘덴서도 띠(−)를 − 쪽으로.",
  });
  // 비행제어기 전원 경로: 4-in-1은 8핀 케이블에 포함, 그 밖에는 따로 한 단계
  if (plan.power !== "harness")
    steps.push({
      id: "fcpower",
      title:
        plan.power === "pm"
          ? "비행제어기 전원 — 전원 모듈(PM) 6핀 케이블"
          : plan.power === "pdb"
            ? "비행제어기 전원 — 분배 보드에서"
            : "배터리 두 개 배선 — 병렬·두 계통, 비행제어기(PMU) 전원",
      group: "wiring",
      kind: "power",
      tip:
        plan.power === "pm"
          ? "Pixhawk는 배터리 전압을 바로 받지 못합니다(5V 입력). 배터리 → 전원 모듈(PM) → 분배 보드로 잇고, 전원 모듈의 6핀 JST-GH 케이블을 POWER1(또는 POWER2)에 꽂습니다. 이 케이블로 5V 전원과 배터리 전압·전류 측정값이 함께 들어갑니다. TELEM·GPS2도 같은 6핀 GH라 꽂히지만 전원 입력이 아닙니다. 서보 레일(출력 헤더의 + 줄)은 비행제어기가 전원을 주지도, 받지도 않습니다(Pixhawk 6C)."
          : plan.power === "pdb"
            ? "개별 변속기 기체는 분배 보드(PDB)에서 비행제어기 전원을 받습니다. 배터리 전압(VBAT) 패드 → 비행제어기 VBAT 입력(비행제어기의 BEC가 5V를 만듦) 또는 분배 보드 5V(BEC) → 비행제어기 5V 패드. 배터리 전압을 5V 패드에 넣으면 비행제어기가 탑니다."
            : "방제기는 큰 전류를 위해 배터리 두 개를 자주 씁니다. ① 병렬: 전원 판의 기둥을 구리 막대로 + 끼리 − 끼리 이음 — 두 배터리 전압이 거의 같아야 합니다. ② 두 계통: 배터리마다 모터 묶음을 따로 — 묶음마다 시계·반시계 모터 수가 같아야 하고, 비행제어기(PMU)는 두 배터리에서 함께 받아야 한쪽이 먼저 다 되어도 꺼지지 않습니다. 직렬로 이으면 전압이 두 배가 되어 변속기가 탑니다. 꽂기 전에 두 배터리 전압을 측정해 맞춥니다.",
    });
  const rxTip =
    plan.fc === "fpv"
      ? `수신기 선을 비행제어기 패드에 납땜합니다. CRSF(ELRS): 수신기 TX → UART의 R(RX) 패드, 수신기 RX → 같은 UART의 T(TX) 패드(보내는 쪽 → 받는 쪽, 엇갈림), 5V → 5V 패드, GND → G. SBUS: 수신기 SBUS 출력 → UART의 R 패드 하나. SBUS는 신호가 뒤집혀(반전) 나오는데, ${plan.f4 ? "이 비행제어기(F4)는 UART에서 뒤집지 못해 반전기(인버터)를 사이에 끼워야 합니다" : "이 비행제어기(F7·H7)는 UART가 스스로 뒤집어 반전기가 필요 없습니다"}. 9V·VBAT 패드에 수신기를 물리면 수신기가 탑니다. 설정 프로그램의 Ports 탭에서 그 UART를 Serial RX로 켜고 방식(CRSF·SBUS)을 고릅니다.`
      : `수신기 방식에 따라 포트가 다릅니다. SBUS·PPM: 3핀(신호·+5V·GND)으로 RC IN에 — RC IN은 SBUS·PPM을 바로 읽습니다. CRSF(ELRS): 온전한 UART가 필요해 6핀 GH 케이블로 TELEM 포트에(수신기 TX → 케이블 RX, 수신기 RX → 케이블 TX), 그 포트를 RC 입력으로 설정합니다(SERIALx_PROTOCOL = 23). 채널마다 선이 따로 나오는 PWM 수신기는 그대로는 RC IN에 들어가지 않아 PPM 인코더(CH1 → IN1 … 순서대로)를 거칩니다.`;
  steps.push({
    id: "rx",
    title: plan.fc === "fpv" ? "수신기 배선 — 방식(CRSF·SBUS)과 패드" : "수신기 배선 — 방식(SBUS·CRSF·PWM)과 포트",
    group: "electronics",
    kind: "wire",
    device: "수신기",
    tip: rxTip,
  });
  if (visual.gps)
    steps.push({
      id: "gps",
      title:
        plan.gpsPlug === "pads"
          ? "GPS 배선 — UART(TX·RX 엇갈림)·나침반 I²C"
          : plan.gpsPlug === "gh10"
            ? "GPS 연결 — 10핀 JST-GH를 GPS1에"
            : plan.gpsPlug === "can"
              ? "GPS 연결 — DroneCAN 케이블을 CAN 포트에"
              : "GPS 연결 — 6핀 JST-GH를 GPS 포트에",
      group: "electronics",
      kind: "wire",
      device: "GPS",
      tip:
        plan.gpsPlug === "pads"
          ? "GPS TX → 비어 있는 UART의 R 패드, GPS RX → 같은 UART의 T 패드(엇갈림), 5V·GND. 나침반(I²C)은 SDA → SDA, SCL → SCL(같은 이름끼리 — UART와 반대). 수신기가 쓰는 UART는 쓸 수 없습니다."
          : plan.fc === "agri"
            ? "농업용 비행제어기 키트의 GPS는 전용 커넥터로 FC 상자의 GPS 포트에 꽂습니다. GPS 받침의 화살표가 기체 앞을 보게 세웁니다."
            : plan.gpsPlug === "gh10"
              ? "10핀 GPS 케이블에는 GPS(UART)·나침반(I²C)·안전 스위치·부저가 모두 들어 있어 GPS1에만 맞습니다. 6핀 GPS는 GPS2에 — TELEM도 6핀이라 꽂히지만 4·5번 핀이 CTS·RTS라 나침반이 잡히지 않습니다."
              : plan.gpsPlug === "can"
                ? "DroneCAN GPS는 4핀 GH 케이블로 CAN1에 꽂습니다(I2C도 4핀이라 꽂히지만 CAN이 아닙니다)."
                : "6핀 GPS는 GPS2에 꽂습니다(GPS1은 10핀). TELEM도 6핀이라 꽂히지만 4·5번 핀이 CTS·RTS라 나침반이 잡히지 않고 GPS로 설정된 포트가 아닙니다.",
    });
  // 영상 송신기·카메라(FPV) / 짐벌 카메라(중형): 배선을 마친 뒤 단다
  if (b.class === "fpv5" && visual.vtx)
    steps.push({
      id: "vtx",
      title: "영상 송신기·FPV 카메라 장착 — 안테나 먼저",
      group: "electronics",
      kind: "bolt",
      bolt: { screw: "M2 육각 소켓", hex: "hex15", count: 2, torque: [0.1, 0.2], threadlock: false },
      tip: "영상 송신기는 안테나를 먼저 꽂은 뒤에 전원을 넣습니다(안테나 없이 켜면 송신 회로가 탑니다). M2 나사는 가늘어 세게 조이면 바로 뭉개집니다. 카메라는 기울기(약 25~35°)를 맞춥니다.",
    });
  if (b.class === "mid" && visual.gimbal)
    steps.push({
      id: "gimbal",
      title: "짐벌 카메라 장착 — 방진 댐퍼",
      group: "electronics",
      kind: "bolt",
      bolt: { screw: "M2.5 육각 소켓", hex: "hex20", count: 4, torque: [0.2, 0.35], threadlock: true },
      tip: "짐벌은 방진 댐퍼(고무 볼)에 매달려 있어야 진동이 영상에 들어가지 않습니다. 받침 나사에 고정제를 바르고, 댐퍼가 눌리지 않게 조입니다.",
    });
  // 방제기 살포 계통: 약통(프레임 아래) → 펌프 → 호스·유량계 → 노즐, 그리고 접이식 암 잠금
  if (b.class === "agri") {
    steps.push({
      id: "tank",
      title: "약통 달기 — 착륙 다리 사이 받침에",
      group: "battery",
      kind: "bolt",
      bolt: { screw: "M4 육각 소켓", hex: "hex30", count: 4, torque: [1.2, 1.8], threadlock: true },
      tip: "약통은 가득 차면 10kg이 넘습니다. 받침 볼트 4개에 고정제를 바르고 정해진 토크로 조여야 비행 중 흔들리지 않습니다.",
    });
    steps.push({
      id: "pump",
      title: "살포 펌프 달기 — 약통 출구 옆",
      group: "battery",
      kind: "bolt",
      bolt: { screw: "M3 육각 소켓", hex: "hex25", count: 2, torque: [0.5, 0.8], threadlock: true },
      tip: "펌프는 약통 출구보다 낮게, 몸체의 화살표(흐름 방향)가 보이게 답니다. 펌프는 빨아올리는 힘이 약해 약통보다 높으면 공기를 먹습니다.",
    });
    steps.push({
      id: "plumb",
      title: "호스 잇기 — 약통 → 펌프 → 유량계 → 노즐",
      group: "battery",
      kind: "plumb",
      tip: "펌프·유량계 몸체의 화살표가 약이 흐르는 방향입니다. 약통 출구는 펌프 입구(화살표 꼬리)에, 펌프 출구는 유량계 입구에, 유량계 출구는 노즐 분배관에. 이음마다 클램프를 조입니다.",
    });
    steps.push({
      id: "nozzles",
      title: "노즐 달기 — 모터마다 아래에",
      group: "battery",
      kind: "nozzles",
      tip: "노즐은 프롭 하강풍이 약을 아래로 눌러 주도록 모터 바로 아래에 답니다. 하나라도 빠지면 그 줄은 약이 안 뿌려집니다.",
    });
    for (let i = 0; i < rotors; i++)
      steps.push({
        id: `armlock${i}`,
        title: `암 ${mNo(i)} 펴고 잠그기 · ${pos(i)} — 잠금 슬리브`,
        group: "frame",
        kind: "lock",
        motor: i,
        tip: "접이식 암을 끝까지 펴고 잠금 슬리브(관절 나사통)를 '딸깍' 할 때까지 손으로 돌려 잠급니다. 덜 잠그면 비행 중 암이 처집니다. 잠근 뒤 암을 잡고 흔들어 확인합니다.",
      });
  }
  steps.push({
    id: "short",
    title: "전원 넣기 전 단락 검사(멀티미터)",
    group: "battery",
    kind: "short",
    tip: "배터리를 꽂기 전에 멀티미터를 통전(삐) 모드로 두고 + · − 사이를 측정합니다. 삐 소리가 나면 합선 — 납땜을 다시 봅니다. 처음에는 스모크 스토퍼(퓨즈)로 전원을 넣습니다.",
  });
  steps.push({
    id: "props",
    title: "프롭 장착 — 회전 방향에 맞게",
    group: "props",
    kind: "props",
    tip: `프롭은 설정·모터 시험을 모두 마친 뒤 마지막에 답니다. 이 기체(${plan.fwName} ${plan.frameName})는 앞 오른쪽 모터가 ${plan.firstCw ? "시계(↻)" : "반시계(↺)"}이고, 그 옆으로 번갈아 ${plan.firstCw ? "반시계(↺)·시계…" : "시계(↻)·반시계…"} 입니다. 모터 자리의 ↻·↺ 표시와 같은 프롭(날개 두꺼운 앞전이 회전 방향)을 모터 위에 놓고, 공구함의 프롭 렌치로 너트를 조입니다.`,
  });
  // 실제로 하는 순서로 정렬(연습 모드 목록에 쓰인다. 실제 순서 제약은 kit.ts)
  const rank = (id: string) => {
    const fpv = b.class === "fpv5";
    const order = fpv
      ? [
          "frame",
          "standoff",
          "motor",
          "solder",
          "power",
          "battlead",
          "stack",
          "orient",
          "fcpower",
          "escsig",
          "rx",
          "top",
          "gps",
          "vtx",
          "short",
          "props",
        ]
      : [
          "frame",
          "standoff",
          "motor",
          "solder",
          "plug",
          "power",
          "battlead",
          "gimbal",
          "top",
          "stack",
          "orient",
          "fcpower",
          "escsig",
          "rx",
          "gps",
          "vtx",
          "tank",
          "pump",
          "plumb",
          "nozzles",
          "short",
          "armlock",
          "props",
        ];
    const k = order.indexOf(id.replace(/\d+$/, ""));
    return (k < 0 ? 99 : k) * 100 + Number(/\d+$/.exec(id)?.[0] ?? 0);
  };
  return steps.sort((a, c) => rank(a.id) - rank(c.id));
}

/** 볼트 단계 판정: 공구·나사 길이·고정제·토크 → 결함 */
export function judgeBolt(
  s: { bolt: BoltSpec; motor?: number; title: string },
  pick: { tool: Tool | null; length?: number; threadlock: boolean; torque: number },
): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  const where = s.title.split(" — ")[0];
  // 토크 드라이버는 맞는 비트를 끼워 쓴다(정해진 토크로 조이기 가장 좋음)
  if (pick.tool !== s.bolt.hex && pick.tool !== "torque")
    notes.push(`맞는 공구는 ${TOOL_NAME[s.bolt.hex]}입니다 — 맞지 않는 렌치는 나사 머리를 뭉갭니다`);
  if (s.bolt.lengths && pick.length !== undefined && s.motor !== undefined) {
    const [lo, hi] = s.bolt.lengths.good;
    if (pick.length > hi + 0.01) faults.push({ kind: "long_screw", motor: s.motor });
    else if (pick.length < lo - 0.01)
      faults.push({ kind: "loose_bolt", where, motor: s.motor, why: `나사가 짧음(${pick.length}mm < ${lo}mm)` });
  }
  if (s.bolt.threadlock && !pick.threadlock)
    faults.push({ kind: "loose_bolt", where, motor: s.motor, why: "토크는 맞지만 고정제(청색)를 바르지 않음" });
  if (!s.bolt.threadlock && pick.threadlock)
    notes.push("나일론 너트·방진 고무에는 고정제를 쓰지 않습니다(플라스틱이 상합니다)");
  const [tlo, thi] = s.bolt.torque;
  if (pick.torque > thi * 1.25)
    faults.push({ kind: "stripped", where, why: `${pick.torque.toFixed(2)} N·m — 알맞은 범위 ${tlo}~${thi}보다 셈` });
  else if (pick.torque < tlo * 0.85 && !faults.some((f) => f.kind === "loose_bolt"))
    faults.push({
      kind: "loose_bolt",
      where,
      motor: s.motor,
      why: `${pick.torque.toFixed(2)} N·m — 알맞은 범위 ${tlo}~${thi}보다 약함`,
    });
  return { faults, notes };
}

/** 이 온도·플럭스에서 납이 녹기까지 데울 시간(s): 온도가 낮으면 더 오래, 플럭스가 없으면 젖음이 나빠 더 */
export function solderNeed(spec: SolderSpec, temp: number, flux: boolean) {
  return spec.heat[0] * (spec.temp[0] / Math.max(200, temp)) ** 2 * (flux ? 1 : 1.6);
}

/** 납땜 판정: 온도·가열 시간·납 양 */
export function judgeSolder(
  spec: SolderSpec,
  motor: number,
  pick: { temp: number; heat: number; flux: boolean; solderAmount: number },
): { faults: Fault[]; quality: "good" | "cold" | "bridge" | "lifted" } {
  const [t0, t1] = spec.temp;
  const h1 = spec.heat[1];
  const need = solderNeed(spec, pick.temp, pick.flux);
  if (pick.temp > t1 + 40 || pick.heat > h1 * 1.6) return { faults: [{ kind: "pad_lift", motor }], quality: "lifted" };
  if (pick.solderAmount > 1.35) return { faults: [{ kind: "bridge", motor }], quality: "bridge" };
  if (pick.heat < need || pick.solderAmount < 0.6 || pick.temp < t0 - 40)
    return { faults: [{ kind: "cold_joint", motor }], quality: "cold" };
  return { faults: [], quality: "good" };
}

/**
 * 프롭 방향: 시뮬레이터 배치(앞 오른쪽 자리 0부터 시계 방향으로 번호), 자리 0이 시계로 도는지는 기체마다(firstCw).
 * 새로 저장한 기체는 펌웨어 기본 배치를 따라 앞 오른쪽이 반시계(firstCw = false), 예전 기체는 시계(true)
 */
export function motorSpinsCw(i: number, firstCw = true) {
  return i % 2 === 0 ? firstCw : !firstCw;
}

/** 납땜한 모터선 순서로 정해지는 회전 방향(기체마다 다르게, 약 40%는 반대): 설정의 모터 시험에서 바로잡는다 */
export function wiredDirections(id: string, rotors: number): Fault[] {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out: Fault[] = [];
  for (let i = 0; i < rotors; i++) {
    h = Math.imul(h ^ (i + 1), 16777619);
    if ((h >>> 0) % 10 < 4) out.push({ kind: "motor_dir", motor: i });
  }
  return out;
}
