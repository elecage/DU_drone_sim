// 균열 폭 측정: 보고한 자리에서 찍은 사진(픽셀 격자)을 만들고, 눈금 폭(픽셀)을 mm로 바꾼다.
// 실제 점검처럼 폭 = 균열이 차지한 픽셀 수 × 픽셀 하나의 크기다. 멀수록 픽셀이 커져 가는 균열은 흐린 한 칸으로만 보인다.

/** 줌 1배로 1m 떨어져 찍었을 때 픽셀 하나의 크기(mm). sim-core inspect.rs GSD_MM_PER_M과 같게 */
export const GSD_MM_PER_M = 0.13;

/** 사진에서 픽셀 하나의 크기(mm) */
export const pixelMm = (distM: number, zoom: number) => (GSD_MM_PER_M * Math.max(0.1, distM)) / Math.max(1, zoom);

/** 사진에 찍힌 균열 폭(픽셀). 비스듬히 찍으면 그만큼 좁게 찍힌다(폭 방향으로 기운 경우로 본다) */
export const crackPx = (widthMm: number, distM: number, zoom: number, obliqueDeg: number) =>
  (widthMm * Math.cos((Math.min(80, Math.abs(obliqueDeg)) * Math.PI) / 180)) / pixelMm(distM, zoom);

/** 사진 가로 픽셀 수: 균열이 화면의 60%를 넘으면 넓힌다 */
export function photoCols(px: number): number {
  let cols = 48;
  while (px > cols * 0.6 && cols < 768) cols *= 2;
  return cols;
}

/** 픽셀 i(0부터)가 구간 [a, b]에 덮인 비율 0~1 */
export const coverage = (i: number, a: number, b: number) => Math.max(0, Math.min(i + 1, b) - Math.max(i, a));

/** 줄 r의 균열 가운데 자리(픽셀). 재는 줄(mid)에서는 center를 지난다 */
export const crackCenter = (r: number, mid: number, center: number) =>
  center + 1.4 * Math.sin((r - mid) * 0.45) * Math.min(1, Math.abs(r - mid) / 3);
