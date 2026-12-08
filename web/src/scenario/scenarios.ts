// 교육 시나리오(과정) 목록. 시뮬레이터는 비행 물리·조종기·기체를 함께 쓰고, 시나리오마다 연습장(지도)·장치·채점·과정이 다르다.
// 새 시나리오를 더하는 방법은 docs/scenarios.md.

export type ScenarioId = "exam1" | "spray" | "fpv" | "search" | "recon";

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
    summary: "논 위에서 약제를 고르게 뿌리는 방제 비행을 연습합니다.",
    features: [
      "약액·무게·유량 계산",
      "살포량 지도(적정·미살포·과다)",
      "바람과 비산·민감 구역",
      "운용 기준 경고·결과 채점",
    ],
    field: "방제 연습장(논 0.3ha·시설하우스)",
    status: "ready",
  },
  {
    id: "fpv",
    icon: "🥽",
    name: "FPV 비행",
    summary: "고글 시점(1인칭)으로 게이트 코스를 번호 순서대로 통과하며 랩 시간을 잽니다.",
    features: [
      "5인치 FPV 쿼드(앵글·아크로 모드)",
      "카메라 각도·시야각 설정",
      "게이트 6개 코스·통과 판정",
      "랩 시간·최고 기록, 기둥 충돌",
    ],
    field: "FPV 연습 코스(게이트 6개)",
    status: "ready",
  },
  {
    id: "search",
    icon: "🔍",
    name: "수색·구조",
    summary: "숲이 있는 넓은 구역에서 짐벌 카메라로 실종자를 찾아 위치를 보고합니다.",
    features: [
      "짐벌 카메라 보조 화면(기울기·줌·열화상)",
      "본 곳 지도(수색 커버리지)",
      "발견 보고·오보·위치 오차 채점",
      "새 수색마다 다른 자리",
    ],
    field: "수색 연습 구역(100m × 90m, 나무 20그루)",
    status: "ready",
  },
  {
    id: "recon",
    icon: "🛰",
    name: "정찰·감시",
    summary: "지정 구역을 정찰하고 목표를 찾아 감시합니다.",
    features: ["경로 비행·지점 선회", "짐벌·줌으로 목표 식별", "장시간 감시와 배터리 관리"],
    field: "시설·도로 구역",
    status: "soon",
  },
];

export const scenarioOf = (id: ScenarioId) => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];

/** 마지막으로 고른 시나리오(처음이면 null → 고르기 화면을 띄운다) */
export const SCENARIO_KEY = "du-drone-sim.scenario";
export function loadScenario(): ScenarioId | null {
  const v = localStorage.getItem(SCENARIO_KEY);
  return SCENARIOS.some((s) => s.id === v && s.status === "ready") ? (v as ScenarioId) : null;
}
export function saveScenario(id: ScenarioId) {
  localStorage.setItem(SCENARIO_KEY, id);
}
