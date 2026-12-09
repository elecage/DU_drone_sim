// 방제 연습장(사이트): 논 방제(평지 논)와 산림 방제(산비탈 소나무림)가 같은 살포 장치·화면을 쓰고,
// 지도·운용 기준·말(작물/수관)만 다르다. 지금 연습장은 setSpraySite로 바꾸고 site()로 읽는다.
import paddyMapJson from "../../../maps/practice-paddy.json";
import paddyRulesJson from "../../../rules/spray-basic.json";
import forestMapJson from "../../../maps/forest-pest.json";
import forestRulesJson from "../../../rules/forest-pest.json";
import terraceMapJson from "../../../maps/terrace-paddy.json";
import uplandMapJson from "../../../maps/practice-upland.json";
import uplandRulesJson from "../../../rules/spray-upland.json";
import type { SprayMap } from "../scene/sprayfield";
import type { SprayStats } from "../sim/protocol";

/** spray: 평지 논, forest: 산림(산비탈 임분), terrace: 다랑이(계단식 논)·전선, upland: 밭작물(콩밭) */
export type SpraySiteId = "spray" | "forest" | "terrace" | "upland";

export interface SprayOps {
  wind_max_mps: number;
  alt_above_crop_m: number[];
  speed_max_mps: number;
  stop_speed_mps: number;
  turn_rate_dps: number;
  plan_speed_mps?: number;
  plan_height_m?: number;
  pilot_range_m?: number[];
  contour_tol_deg?: number;
}
export interface SprayQuality {
  target_rate_lpha: number;
  ok_band: number;
  under_ratio: number;
  over_ratio: number;
  pass_ok_area: number;
  pass_under_area: number;
}

/** 회차가 정한 살포 기준(적정 면적 이상·미살포 이하·민감 구역 비산 이하) */
export interface SprayGoal {
  ok?: number;
  under?: number;
  zoneMl?: number;
  /** 살포 제외 구역(전선 아래) 살포 시간 상한(s) */
  nosprayMaxS?: number;
  /** 전선 3m 안 접근 시간 상한(s) */
  nearWireMaxS?: number;
}

export interface SpraySite {
  id: SpraySiteId;
  map: SprayMap;
  mapJson: string;
  rulesJson: string;
  ops: SprayOps;
  q: SprayQuality;
  /** 고도 기준이 되는 것: "작물"(논) / "수관"(나무 꼭대기) */
  crop: string;
  /** 필지 이름: "필지"(논) / "방제구역"(임분) */
  field: string;
  /** 비산을 따지는 민감 구역을 부르는 말 */
  zone: string;
  /** 지형(산비탈)이 있다 */
  terrain: boolean;
  /** 유량을 정한 계획 속도(m/s): sim-core Spray::new와 같게 */
  planSpeed: number;
}

const make = (
  id: SpraySiteId,
  map: unknown,
  rules: { operation: SprayOps; quality: SprayQuality },
  crop: string,
  field: string,
  zone: string,
): SpraySite => {
  const m = map as SprayMap & { terrain?: unknown };
  return {
    id,
    map: m,
    mapJson: JSON.stringify(map),
    rulesJson: JSON.stringify(rules),
    ops: rules.operation,
    q: rules.quality,
    crop,
    field,
    zone,
    terrain: !!m.terrain,
    planSpeed: rules.operation.plan_speed_mps ?? rules.operation.speed_max_mps * 0.95,
  };
};

export const SPRAY_SITES: Record<SpraySiteId, SpraySite> = {
  spray: make("spray", paddyMapJson, paddyRulesJson as never, "작물", "필지", "시설하우스"),
  forest: make("forest", forestMapJson, forestRulesJson as never, "수관", "방제구역", "민감 구역"),
  terrace: make("terrace", terraceMapJson, paddyRulesJson as never, "작물", "필지", "수로"),
  // 작물마다 10a당 살포량이 다르다: 콩 등 밭작물 1.6L(16L/ha) — 벼(0.8L)의 두 배
  upland: make("upland", uplandMapJson, uplandRulesJson as never, "작물", "필지", "다른 작물"),
};

/** 자유 연습에서 고를 수 있는 농작물 연습장(산림 방제는 따로) */
export const CROP_SITES: { id: SpraySiteId; name: string }[] = [
  { id: "spray", name: "평지 논(벼 8L/ha)" },
  { id: "terrace", name: "다랑이 논(벼 8L/ha)" },
  { id: "upland", name: "콩밭(16L/ha)" },
];

let current: SpraySite = SPRAY_SITES.spray;
export const site = () => current;
export function setSpraySite(id: SpraySiteId) {
  current = SPRAY_SITES[id];
}

/** 작물(수관) 위 높이(m)에서의 살포폭: sim-core Spray::swath_at과 같게 */
export function swathAt(swathM: number, refHeightM: number, h: number) {
  const nozzle = Math.max(0.2, h + 0.3);
  return swathM * Math.min(1.6, Math.max(0.5, nozzle / refHeightM));
}

/** 유량을 정할 살포폭: 계획 높이가 있으면 그 높이의 살포폭(sim-core plan_swath_m) */
export function planSwath(s: SpraySite, swathM: number, refHeightM: number) {
  return s.ops.plan_height_m !== undefined ? swathAt(swathM, refHeightM, s.ops.plan_height_m) : swathM;
}

export const inSiteField = (x: number, y: number) => current.map.fields.some((f) => insidePoly(f.polygon, x, y));

/** 점이 다각형 안에 있는지(짝홀 규칙) */
export function insidePoly(poly: [number, number][], x: number, y: number) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** 받침에 맞는 조사 '(으)로': 시설하우스로, 민감 구역으로 */
export function euro(word: string) {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return `${word}(으)로`;
  const jong = c % 28;
  return word + (jong === 0 || jong === 8 ? "로" : "으로");
}

/** 회차 기준(goal)이 있으면 그 기준으로, 없으면 연습장 기준(s.pass)으로 통과를 판단한다 */
export function sprayPass(s: SprayStats, goal?: SprayGoal | null) {
  if (!goal) return s.pass;
  const zoneMl = s.zones.reduce((a, z) => a + z.liters * 1000, 0);
  return (
    (goal.ok === undefined || s.ok_ratio >= goal.ok) &&
    (goal.under === undefined || s.under_ratio <= goal.under) &&
    (goal.zoneMl === undefined || zoneMl <= goal.zoneMl) &&
    (goal.nosprayMaxS === undefined || (s.log.nospray_s ?? 0) <= goal.nosprayMaxS) &&
    (goal.nearWireMaxS === undefined || (s.log.near_wire_s ?? 0) <= goal.nearWireMaxS)
  );
}
