// 시설물 점검 현장: 교량(PSC 거더교·현수교·사장교)과 건물(아파트·사무용 빌딩·상가). 지도는 maps/inspect-*.json
import type { InspectMap } from "../scene/inspectfield";
import inspectBridge from "../../../maps/inspect-bridge.json";
import inspectSuspension from "../../../maps/inspect-suspension.json";
import inspectCableStayed from "../../../maps/inspect-cablestayed.json";
import inspectTower from "../../../maps/inspect-tower.json";
import inspectOffice from "../../../maps/inspect-office.json";
import inspectShop from "../../../maps/inspect-shop.json";

export const INSPECT_SITE_IDS = ["bridge", "suspension", "cablestayed", "tower", "office", "shop"] as const;
export type InspectSiteId = (typeof INSPECT_SITE_IDS)[number];

export const INSPECT_SITES = {
  bridge: inspectBridge,
  suspension: inspectSuspension,
  cablestayed: inspectCableStayed,
  tower: inspectTower,
  office: inspectOffice,
  shop: inspectShop,
} as unknown as Record<InspectSiteId, InspectMap>;

/** 짧은 이름(상태 줄·버튼) */
export const INSPECT_SITE_NAME: Record<InspectSiteId, string> = {
  bridge: "교량(거더교)",
  suspension: "현수교",
  cablestayed: "사장교",
  tower: "고층건물(아파트)",
  office: "사무용 빌딩",
  shop: "상가 건물",
};

/** 고르기 창 설명: 무엇을 보는 현장인지 */
export const INSPECT_SITE_ABOUT: Record<InspectSiteId, string> = {
  bridge: "PSC I형 거더 5줄·벽식 교각·교대 — 바닥판 아래(GPS 음영)·거더·교각",
  suspension: "주탑 2개·주케이블·행어·강상자 보강거더·앵커리지 — 케이블에 부딪히지 않게",
  cablestayed: "H형 주탑 하나에 부채꼴 사장 케이블 — 주탑·거더 아래면·교각",
  tower: "20층 아파트 — 층 콘크리트 띠·창·실외기실, 측벽",
  office: "20층 유리 커튼월 빌딩 — 실런트 열화·멀리언 부식·누수, 콘크리트 코어 벽",
  shop: "5층 상가 — 간판·돌출 간판(장애물)·외장 마감 탈락·균열",
};

export const isInspectSite = (v: string | null | undefined): v is InspectSiteId =>
  !!v && (INSPECT_SITE_IDS as readonly string[]).includes(v);

/** 점에서 가장 가까운 구조물(상자·케이블)까지 거리(m) — sim-core InspectMap::nearest와 같게 */
export function inspectNearest(m: InspectMap, x: number, y: number, z: number): number {
  let best = Infinity;
  for (const [cx, cy, w, d, z0, z1] of m.structures) {
    const dx = Math.max(0, Math.abs(x - cx) - w / 2);
    const dy = Math.max(0, Math.abs(y - cy) - d / 2);
    const dz = Math.max(0, z0 - z, z - z1);
    best = Math.min(best, Math.hypot(dx, dy, dz));
  }
  for (const [x0, y0, z0, x1, y1, z1, r] of m.cables ?? []) {
    const [ax, ay, az] = [x1 - x0, y1 - y0, z1 - z0];
    const l2 = ax * ax + ay * ay + az * az;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((x - x0) * ax + (y - y0) * ay + (z - z0) * az) / l2));
    best = Math.min(best, Math.max(0, Math.hypot(x - (x0 + ax * t), y - (y0 + ay * t), z - (z0 + az * t)) - r));
  }
  return best;
}

/** 점이 GPS 음영(공중에 뜬 상자 — 바닥판·거더 — 아래, 상자 밖 1m까지)인지 — sim-core inspect::under_slab와 같게 */
export function inspectShadow(m: InspectMap, x: number, y: number, z: number): boolean {
  return m.structures.some(
    ([cx, cy, w, d, z0]) => z0 > 0.05 && Math.abs(x - cx) <= w / 2 + 1 && Math.abs(y - cy) <= d / 2 + 1 && z < z0,
  );
}

/**
 * 회차가 정한 현장 종류(교량·건물)를 지키되, 학생이 고른 현장이 같은 종류면 그대로 쓴다
 * (교량 회차에 현수교를 골랐으면 현수교에서, 건물 회차에 상가를 골랐으면 상가에서)
 */
export function weekInspectSite(want: InspectSiteId | undefined, current: InspectSiteId): InspectSiteId {
  if (!want) return current;
  const bridges: InspectSiteId[] = ["bridge", "suspension", "cablestayed"];
  const family = bridges.includes(want) ? bridges : (["tower", "office", "shop"] as InspectSiteId[]);
  return family.includes(current) ? current : want;
}
