// 정찰 데모 조종사의 전략 스위치와, 조종사에게 넘기는 정찰 상태(화면에 보이는 것만).
// 측정용 수동 시험이 같은 빌드로 옛/새 전략을 견줄 수 있게 따로 둔다(브라우저·Node 단위 시험 모두에서 불러온다).
import type { ReconStats } from "../sim/protocol";

/**
 * 데모 조종사 전략(측정으로 고른다: docs/demo-strategies.md "정찰 2차(송도)").
 * weave: 60m 넘는 이동에서 기수를 ±40°·10초로 흔들어 길 양쪽 보도·건물 앞까지 훑기(길은 그대로)
 * looks: 경로점에서 볼 것 — "4way" 길 네 갈래, "auto" 순찰 선이 있는 지도는 중점 경로점에서만 6방향 둘러보기(나머지는 지나감),
 *   "mixed" 중점 경로점은 6방향 둘러보기·나머지는 네 갈래(격자 시가지는 둘 다 네 갈래)
 * roofScan: 순찰 띠에 걸친 낮은 옥상(순찰 높이 −8m 이하) 가장자리를 12m 간격으로 겨눠 보기
 * carFallback: 움직이는 차를 앞질러 겨눌 수 없으면(교차로 근처) 기수로 따라가며 다시 겨누기
 * sidepass: 순찰 선이 정한 건물 앞 구간은 기수를 건물 쪽에 둔 옆걸음
 * exitLooks: 경로점에서 30~60m 떨어진 역 출구·건물 정문을 줌으로 겨눠 보기
 * roofPass: 낮은 옥상(순찰 높이 −8m 이하) 옆을 지나는 동안만 짐벌을 들어 옥상 끝 띠를 보기(멈추지 않음) —
 *   "tilt" 짐벌만(기수는 위빙 그대로), "look" 짐벌을 들고 기수도 옥상 쪽으로 잠깐 돌림,
 *   "auto" 짐벌만 들고 위빙이 닿지 않는 먼 옥상 끝만 기수도 돌림, "off" 하지 않음
 */
export interface ReconStrategy {
  weave: boolean;
  looks: "4way" | "auto" | "mixed";
  roofScan: boolean;
  carFallback: boolean;
  sidepass: boolean;
  exitLooks: boolean;
  roofPass: "off" | "tilt" | "look" | "auto";
}
/** 옛 전략(2차 전): 앞 20m 훑기, 모든 경로점에서 네 갈래 보기 */
export const OLD_STRATEGY: ReconStrategy = {
  weave: false,
  looks: "4way",
  roofScan: false,
  carFallback: false,
  sidepass: false,
  exitLooks: false,
  roofPass: "off",
};
/**
 * 측정으로 고른 전략(docs/demo-strategies.md의 전/후 표): 좌우로 나눠 훑기(위빙, 정찰 2차)와
 * 낮은 옥상 옆을 지나며 짐벌을 들고 기수를 옥상 쪽으로 돌려 보기(옥상 지나며 보기 "look", 정찰 3차)를 받아들였다.
 * 나머지(중점 경로점 둘러보기·옥상 끝 따로 보기·움직이는 차 따라가기·옆걸음·출구 겨눠 보기·짐벌만 들기)는 같은 seed 측정에서
 * 찾음이 늘지 않았거나(또는 덜 늘었거나) 착륙 배터리 기준(28%)을 못 지켜 끄고 둔다(측정용으로는 켤 수 있다)
 */
export const NEW_STRATEGY: ReconStrategy = {
  weave: true,
  looks: "4way",
  roofScan: false,
  carFallback: false,
  sidepass: false,
  exitLooks: false,
  roofPass: "look",
};
/** 측정용 전략 고르기(localStorage "du-drone-sim.recon.strategy"): "old" | "new" | 일부만 바꾼 JSON(새 전략 위에) */
export const RECON_STRATEGY_KEY = "du-drone-sim.recon.strategy";
export function strategyFrom(flag: string | null | undefined): ReconStrategy {
  if (!flag || flag === "new") return NEW_STRATEGY;
  if (flag === "old") return OLD_STRATEGY;
  try {
    const { base, ...o } = JSON.parse(flag) as Partial<ReconStrategy> & { base?: "old" | "new" };
    return { ...(base === "old" ? OLD_STRATEGY : NEW_STRATEGY), ...o };
  } catch {
    return NEW_STRATEGY;
  }
}

/**
 * 조종사가 받는 정찰 상태: 화면·상태 줄에 보이는 것만. 못 찾은 상황이 언제 일어나는지(t_start)·일어났는지(happened)·
 * 관찰 시간(observed_s)·합격 판정은 넘기지 않는다(숨은 정보로 판단하지 않게)
 */
export interface PilotStats {
  /** 지금 짐벌 화면에서 알아볼 수 있는 상황 */
  visible: number[];
  /** 지난 1.5초 안에 화면에 들었던 상황(판단 틱 사이에 스친 것: 사람이 영상을 계속 볼 때와 같은 정보) */
  seen_recent: number[];
  battery_pct: number;
  false_reports: number;
  waypoints_done: number;
  waypoints_total: number;
  landed_home: boolean;
  below_reserve: boolean;
  /** 상황마다: 내가 발견 보고를 했는지, 보고 카드에 낸 답 */
  pois: { found: boolean; answers: (number | null)[] }[];
}
export function pilotView(s: ReconStats | null): PilotStats | null {
  if (!s) return null;
  return {
    visible: s.visible ?? [],
    seen_recent: s.seen_recent ?? [],
    battery_pct: s.battery_pct,
    false_reports: s.false_reports ?? 0,
    waypoints_done: s.waypoints_done,
    waypoints_total: s.waypoints_total,
    landed_home: s.landed_home,
    below_reserve: s.below_reserve,
    pois: s.pois.map((p) => ({ found: !!p.found, answers: p.answers ?? [] })),
  };
}
