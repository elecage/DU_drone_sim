// 충돌·파손 사건을 사람이 읽는 문장으로 바꾼다(알림·음성·추락 안내·결과 창 공용)
import type { DamageEvent, ObstacleKind } from "../sim/protocol";

export const OBSTACLE_NAME: Record<ObstacleKind, string> = {
  ground: "지면",
  cone: "콘",
  pole: "콘 술 막대",
  windsock: "풍향계 기둥",
  person: "사람",
  gate: "게이트 기둥",
  tree: "나무",
  building: "건물",
  flag: "깃발 기둥",
  water: "물",
  battery: "배터리",
  wire: "전선",
  power_pole: "전봇대",
  esc: "변속기",
  motor_burn: "모터",
  brownout: "배터리 전압",
};

/** 시설물 점검에서는 상자가 건물이 아니라 교량·외벽 구조물이다 */
export function setBuildingWord(w: string) {
  OBSTACLE_NAME.building = w;
}

/** 받침(을/를, 과/와)을 고른다 */
const josa = (word: string, withBatchim: string, without: string) => {
  const c = word.charCodeAt(word.length - 1);
  const has = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return word + (has ? withBatchim : without);
};

/** 알림 한 줄과 색. 추락은 따로 crashCause로 설명한다 */
export function damageToast(e: DamageEvent): { text: string; tone: "warn" | "bad" } | null {
  const what = OBSTACLE_NAME[e.what];
  switch (e.kind) {
    case "hard_landing":
      return { text: `경착륙 — 하강 속도 ${e.speed.toFixed(1)} m/s. 착륙 직전에는 천천히 내리세요`, tone: "warn" };
    case "prop_strike":
      if (e.what === "esc")
        return { text: `${e.motor + 1}번 모터 정지 — 변속기가 과열(한계 전류 초과)로 탔습니다`, tone: "bad" };
      if (e.what === "motor_burn")
        return { text: `${e.motor + 1}번 모터 정지 — 모터가 과열(정격 전류 초과)로 탔습니다`, tone: "bad" };
      return {
        text: `${e.motor + 1}번 프로펠러 파손 — ${e.what === "ground" ? "땅" : what}에 닿았습니다`,
        tone: "bad",
      };
    case "collision":
      return { text: `${josa(what, "과", "와")} 충돌 (초속 ${e.speed.toFixed(1)}m)`, tone: "bad" };
    case "tip_over":
      return { text: "전복 — 기울어지거나 옆으로 움직이며 착륙했습니다", tone: "bad" };
    case "crash":
      return null;
  }
}

/** 추락 원인: 마지막 추락 사건과 그 앞의 사건으로 판단한다 */
export function crashCause(events: DamageEvent[]): string | null {
  const crash = [...events].reverse().find((e) => e.kind === "crash");
  if (!crash) return null;
  const same = events.filter((e) => Math.abs(e.t - crash.t) < 1e-6);
  if (crash.what === "person") return "사람과 충돌 — 인명 사고";
  if (crash.what === "battery") return "배터리 방전 — 모터가 멈춰 추락";
  if (crash.what === "wire") return "전선에 프로펠러가 걸려 추락";
  if (crash.what === "brownout") return "배터리 전압이 무너져 비행제어기가 꺼짐 — 추락";
  if (crash.what !== "ground")
    return `${josa(OBSTACLE_NAME[crash.what], "과", "와")} 세게 충돌 (초속 ${crash.speed.toFixed(1)}m)`;
  if (same.some((e) => e.kind === "tip_over")) return "착륙하다 전복";
  const burnt = events.find((e) => e.kind === "prop_strike" && (e.what === "esc" || e.what === "motor_burn"));
  if (burnt) return `${burnt.motor + 1}번 ${burnt.what === "esc" ? "변속기" : "모터"}가 타서 모터가 멈춤 — 추락`;
  const before = events.filter((e) => e.kind === "prop_strike" && e.t < crash.t - 1e-6).length;
  if (before >= 2 && !same.some((e) => e.kind === "prop_strike"))
    return `프로펠러 ${events.filter((e) => e.kind === "prop_strike").length}개 파손 — 비행 불가`;
  return `지면에 세게 충돌 (${crash.speed.toFixed(1)} m/s)`;
}

/** 사건 한 줄(목록용) */
export function damageLine(e: DamageEvent): string {
  if (e.kind === "crash") return `추락 (${OBSTACLE_NAME[e.what]}, ${e.speed.toFixed(1)} m/s)`;
  return damageToast(e)?.text.split(" — ")[0] ?? e.kind;
}

/** 추락 원인 문장 끝에 붙일 조언 */
export function crashAdvice(cause: string): string {
  if (cause.startsWith("전선"))
    return "전선은 가늘어 잘 안 보입니다. 전봇대를 보고 전선이 어디로 지나는지 먼저 확인하고, 전선 아래·옆 5m 안으로는 비행하지 마세요.";
  if (cause.startsWith("배터리"))
    return "배터리가 귀환 기준(30%) 아래로 내려가면 작업을 멈추고 바로 이착륙장으로 돌아와 배터리를 바꾸세요.";
  if (cause.includes("변속기가 타서") || cause.includes("모터가 타서"))
    return "부품 한계보다 큰 전류를 오래 흘렸습니다. 드론 만들기에서 변속기·모터 전류 여유를 두고(풀스로틀 전류보다 큰 연속 한계), 풀스로틀은 짧게 쓰세요.";
  if (cause.includes("전압이 무너져"))
    return "배터리 방전율(C)이 모자랍니다. 드론 만들기에서 풀스로틀 전류보다 큰 연속 방전 한계(용량 × C)의 배터리를 고르세요.";
  if (cause.startsWith("사람")) return "조종자·감독관 쪽으로는 절대 비행하지 않습니다. 시험에서는 즉시 실격입니다.";
  if (cause.includes("전복")) return "착륙 직전에는 수평 이동을 멈추고 기체를 수평으로 맞춘 뒤 천천히 내리세요.";
  if (cause.includes("프로펠러"))
    return "콘·막대와 프로펠러 반경(약 0.4 m)만큼 거리를 두고, 낮게 비행할 때는 기울기를 작게 하세요.";
  if (cause.includes("지면"))
    return "고도를 낮출 때는 스로틀을 조금씩 내리고, 지면 가까이에서는 1 m/s 이하로 내리세요.";
  return "장애물 주변에서는 속도를 줄이고 거리를 충분히 두세요.";
}
