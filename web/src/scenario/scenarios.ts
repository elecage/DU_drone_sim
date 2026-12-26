import { safeSet } from "../store";
// 교육 시나리오(과정) 목록. 시뮬레이터는 비행 물리·조종기·기체를 함께 쓰고, 시나리오마다 연습장(지도)·장치·채점·과정이 다르다.
// 새 시나리오를 더하는 방법은 docs/scenarios.md.

/** "sprayauto"(예전 방제 심화)는 방제 실무에 합쳐졌다: 예전 기록·저장된 선택을 읽을 때만 쓰고 고르기 목록에는 없다 */
export type ScenarioId = "exam1" | "spray" | "sprayauto" | "forest" | "fpv" | "search" | "recon" | "inspect";
/** 예전 과정 id를 지금 과정으로 */
export const normScenario = (id: ScenarioId): ScenarioId => (id === "sprayauto" ? "spray" : id);

/** 살포 장치를 쓰는 과정(방제 실무·방제 심화·산림 방제) */
export const isSprayScenario = (id: ScenarioId) => id === "spray" || id === "sprayauto" || id === "forest";
/** 과정이 쓰는 방제 연습장(방제 심화는 방제 실무와 같은 논) */
export const spraySiteOf = (id: ScenarioId): "spray" | "forest" => (id === "forest" ? "forest" : "spray");

export interface Scenario {
  id: ScenarioId;
  icon: string;
  /** 짧은 이름(상태 줄) */
  name: string;
  /** 무엇을 연습하는지 한 줄 */
  summary: string;
  /** 할 수 있는 것(카드에 목록으로) */
  features: string[];
  /** 연습장 */
  field: string;
  /** ready: 지금 쓸 수 있음, soon: 준비 중(카드만 보임) */
  status: "ready" | "soon";
}

export const SCENARIOS: Scenario[] = [
  {
    id: "exam1",
    icon: "🎓",
    name: "1종 실기시험",
    summary: "무인멀티콥터 1종 실기시험 코스를 익히고 모의 평가를 봅니다.",
    features: ["15회차 과정·데모", "가이드 비행(음성 교정)", "비행 전 기체 점검", "모의 평가·자동 채점·리플레이"],
    field: "실기시험장(TS 표준 코스)",
    status: "ready",
  },
  {
    id: "spray",
    icon: "🌾",
    name: "방제 실무",
    summary:
      "논 위에서 약제를 고르게 뿌리는 방제 비행을 연습하고(1~8회차), 작업 계획·자동 비행·비상 대처(9~15회차), 다랑이·전선 같은 경사지·장애물(16~18회차)을 배웁니다.",
    features: [
      "약액·무게·유량 계산, 살포량 지도",
      "바람과 비산·민감 구역, 운용 기준 경고",
      "작업 계획·필지 자동 경로·A-B 반자동",
      "자동 비행 감시·개입, 약액·배터리 소진 귀환, GPS 끊김",
      "다랑이(계단식 논)·전선·전봇대·살포 제외 구역",
    ],
    field: "방제 연습장(논 0.3ha·시설하우스), 다랑이(계단식 논·전선)",
    status: "ready",
  },

  {
    id: "forest",
    icon: "🌲",
    name: "산림 방제",
    summary: "산비탈 소나무림(재선충병 피해지)에 등고선을 따라 수관 위 3~5m로 약제를 뿌립니다(8회차).",
    features: [
      "산비탈 지형·임분(수관 높이)",
      "등고선 비행(아래쪽부터)·지형 따라 고도",
      "민감지역 30m 완충구역·비산",
      "조종자 거리 20~150m·운용 기준 채점",
    ],
    field: "산림 방제 연습장(산비탈 소나무림 0.7ha)",
    status: "ready",
  },
  {
    id: "fpv",
    icon: "🥽",
    name: "FPV 비행",
    summary: "고글 시점(1인칭)으로 게이트 코스를 번호 순서대로 통과하며 랩 시간을 측정합니다(10회차).",
    features: [
      "220mm급 FPV 쿼드(앵글·아크로 모드)·배터리(전압·용량)",
      "난이도별 코스 4개·코스 편집기",
      "레이싱 선 데모·고스트(최고 기록과 겨루기)",
      "랩 시간·최고 기록, 기둥 충돌",
    ],
    field: "FPV 연습 코스(입문~고급)",
    status: "ready",
  },
  {
    id: "search",
    icon: "🔍",
    name: "수색·구조",
    summary:
      "강·해안가·갯벌·산림·산악 계곡·저수지에서 짐벌 카메라로 실종자를 찾아 위치를 보고하고 구조 물품을 떨어뜨립니다. 현장지휘소 상태 보고·소방헬기 피양까지(11회차).",
    features: [
      "짐벌 카메라 보조 화면(기울기·줌·열화상)",
      "탐색 패턴(평행·확장 사각·섹터) 안내, 본 곳 지도",
      "야간·안개·비, 구조 물품 투하",
      "발견 보고·오보·위치 오차 채점, 새 수색마다 다른 자리",
    ],
    field: "수색 현장 6곳(강·해안가·갯벌·산림·산악 계곡·저수지)",
    status: "ready",
  },
  {
    id: "recon",
    icon: "🛰",
    name: "순찰·감시",
    summary:
      "빽빽한 시가지를 순찰하며 어디서 일어날지 모르는 상황(사고·도주 차량 등)을 찾아 보고하고, 배터리가 남아 있을 때 귀환합니다(11회차).",
    features: [
      "순찰 경로점, 위치·개수를 알려 주지 않는 상황",
      "조준점 발견 보고·보고 카드(종류·수·색 식별)",
      "다니는 차·보행자·신호등, 선회 감시(오빗), 야간 열화상",
      "추력으로 계산한 배터리·귀환 기준, 임무 완수 판정",
    ],
    field: "순찰 시가지(도로·건물·교차로)",
    status: "ready",
  },
  {
    id: "inspect",
    icon: "🏗",
    name: "시설물 점검",
    summary:
      "교량(거더교·현수교·사장교)과 건물 외벽(아파트·사무용 빌딩·상가)에 가까이 붙어 짐벌 카메라(위·아래)로 균열·박리·부식·실런트 열화 등을 찾고, 폭 등급·부재를 보고합니다(8회차).",
    features: [
      "교량 3종(PSC 거더교·현수교·사장교: 케이블에 부딪히지 않게)과 건물 3종(아파트·유리 커튼월 빌딩·간판 많은 상가)",
      "위로도 보는 짐벌, 이격 거리(1.5m)·정면 촬영(15°) 채점",
      "교량 아래 GPS 음영(자세모드로 버티기), 빌딩풍",
      "균열 폭 등급(A~E)·부재·층 보고 카드, 점검마다 다른 결함",
    ],
    field: "점검 현장 6곳(교량 3·건물 3)",
    status: "ready",
  },
];

export const scenarioOf = (id: ScenarioId) => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];

/** 마지막으로 고른 시나리오(처음이면 null → 고르기 화면을 띄운다) */
export const SCENARIO_KEY = "du-drone-sim.scenario";
export function loadScenario(): ScenarioId | null {
  const raw = localStorage.getItem(SCENARIO_KEY);
  const v = raw === "sprayauto" ? "spray" : raw;
  return SCENARIOS.some((s) => s.id === v && s.status === "ready") ? (v as ScenarioId) : null;
}
export function saveScenario(id: ScenarioId) {
  safeSet(SCENARIO_KEY, id);
}
