// FPV 조종기·고글 화면 자리: 창 정가운데에 두고, 위·옆의 고정 창(상태 줄·메뉴·지도·도움말)에 닿지 않는 만큼만 크게.
// 상태 정보(HUD)와 짐벌 보조 화면은 이 화면 바깥(옆 칸)으로 비켜난다(App에서 --fpv-side·pip으로).

export type ScreenRect = { left: number; top: number; width: number; height: number };

/** 화면 비율: 16:9 = 7인치 조종기·디지털 고글, 4:3 = Fatshark 같은 아날로그 고글 */
export type FpvAspect = "16:9" | "4:3";
export const ASPECT_RATIO: Record<FpvAspect, number> = { "16:9": 16 / 9, "4:3": 4 / 3 };
export const ASPECT_LABEL: Record<FpvAspect, string> = {
  "16:9": "7인치 조종기·디지털 고글(16:9)",
  "4:3": "아날로그 고글(Fatshark 등, 4:3)",
};

/** 피할 창: 늘 떠 있고 옮기지 않는 창만. 비켜나는 창(HUD·짐벌 화면·데모 안내·알림)과 잠깐 뜨는 창
 * (설정 대화상자·추락 알림·결과·보고 카드)은 빼서, 비행 중에 화면 크기가 들썩이지 않게 한다 */
const AVOID = [
  ".panel:not([role=dialog]):not(.toast):not(.demo-banner):not(.hud):not(.alerts):not(.heli-alert)",
  ":not(.crash):not(.result):not(.recon-card):not(.search-status):not(.spot-bar)",
  ", .search-bar",
].join("");
export const FPV_GAP = 10;
/** 아래 이름표 자리 */
const LABEL = 24;
const MIN_W = 400;
const MAX_W = 1100;

export function fpvScreenRect(w: number, h: number, aspect: FpvAspect, root: ParentNode = document): ScreenRect {
  const ar = ASPECT_RATIO[aspect];
  const cx = w / 2;
  const cy = h / 2;
  // 반폭: 창의 절반 폭까지(옆 칸에 HUD·지도가 들어갈 자리를 남긴다)
  let hw = Math.min(MAX_W, w * 0.5) / 2;
  hw = Math.min(hw, (cy - FPV_GAP - LABEL) * ar);
  root.querySelectorAll<HTMLElement>(AVOID).forEach((el) => {
    if (el.closest(".fpv-osd, .fpv-bezel")) return;
    const o = el.getBoundingClientRect();
    if (o.width <= 0 || o.height <= 0) return;
    // 가로로 비키거나(반폭을 줄여) 세로로 비키는(반높이를 줄여) 것 중 더 큰 쪽
    const byX = o.right <= cx ? cx - o.right - FPV_GAP : o.left >= cx ? o.left - cx - FPV_GAP : 0;
    const byY = (o.bottom <= cy ? cy - o.bottom - FPV_GAP : o.top >= cy ? o.top - cy - FPV_GAP - LABEL : 0) * ar;
    hw = Math.min(hw, Math.max(byX, byY));
  });
  // 너무 작아지면(좁은 창) 겹치더라도 최소 크기로 가운데에
  const width = Math.round(Math.max(hw * 2, Math.min(MIN_W, w - 2 * FPV_GAP)));
  const height = Math.round(width / ar);
  return { left: Math.round(cx - width / 2), top: Math.round(cy - height / 2), width, height };
}
