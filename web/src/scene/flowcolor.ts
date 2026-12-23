// 공기 속도(m/s) → 색(0~1): 멈춤 흰색 → 4 노랑 → 8 주황 → 12 이상 빨강. 바람 줄기·로터 흐름 단면이 함께 쓴다.
const STOPS: [number, number, number, number][] = [
  [0, 0.85, 0.92, 1.0],
  [4, 1.0, 0.92, 0.35],
  [8, 1.0, 0.55, 0.15],
  [12, 0.95, 0.15, 0.1],
];

export function speedColor(v: number, out: { r: number; g: number; b: number }) {
  let i = 0;
  while (i < STOPS.length - 2 && v > STOPS[i + 1][0]) i++;
  const [v0, r0, g0, b0] = STOPS[i];
  const [v1, r1, g1, b1] = STOPS[i + 1];
  const t = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
  out.r = r0 + (r1 - r0) * t;
  out.g = g0 + (g1 - g0) * t;
  out.b = b0 + (b1 - b0) * t;
}
