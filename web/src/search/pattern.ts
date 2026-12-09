// 수색 탐색 패턴(국제 항공·해상 수색 구조 매뉴얼 IAMSAR의 기본 패턴을 드론 수색에 맞게 줄인 것.
// 소방 재난현장 표준작전절차 SOP 325 2.2: 대략 위치를 알면 확대 정방형(ESS), 트인 곳은 평행(ㄹ자, PSS)):
// 평행(ㄹ자), 확대 정방형(확장 사각형), 섹터. 꺾는 점들을 만들고, 기체가 다음 점에 다가가면 다음으로 넘어간다.

export type XY = [number, number];
export type PatternKind = "parallel" | "square" | "sector";

export const PATTERN_NAME: Record<PatternKind, string> = {
  parallel: "평행(ㄹ자)",
  square: "확대 정방형",
  sector: "섹터",
};

/** 다음 점에 왔다고 보는 수평 거리(m) */
export const PATTERN_REACH_M = 8;

/** 줄 간격(m): 알아볼 수 있는 거리의 두 배보다 조금 좁게(겹쳐 빈틈이 없게) */
export const patternSpacing = (detectRange: number) => Math.max(8, Math.round((detectRange * 1.6) / 5) * 5);

/**
 * 탐색 패턴의 꺾는 점들.
 * - 평행: 구역(사각형 범위)을 남북 줄로 왕복, 줄 간격 s
 * - 확장 사각형: 시작점(마지막으로 본 자리)에서 북·동·남·서로 s, s, 2s, 2s, 3s, 3s … 넓혀 감(구역 밖으로 나가면 멈춤)
 * - 섹터: 시작점을 지나는 삼각형 세 개(120° 돌기)를 30°씩 돌려 가며, 반지름 r
 */
export function patternPoints(
  kind: PatternKind,
  start: XY,
  area: { x0: number; x1: number; y0: number; y1: number },
  s: number,
): XY[] {
  const inside = ([x, y]: XY) => x >= area.x0 - s && x <= area.x1 + s && y >= area.y0 - s && y <= area.y1 + s;
  if (kind === "parallel") {
    const pts: XY[] = [];
    let k = 0;
    for (let x = area.x0 + s / 2; x < area.x1; x += s, k++) {
      const [a, b] = k % 2 === 0 ? [area.y0 + 3, area.y1 - 3] : [area.y1 - 3, area.y0 + 3];
      pts.push([x, a], [x, b]);
    }
    return pts;
  }
  if (kind === "square") {
    const dirs: XY[] = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ];
    const pts: XY[] = [start];
    let [x, y] = start;
    for (let leg = 0; leg < 24; leg++) {
      const len = s * (Math.floor(leg / 2) + 1);
      const [dx, dy] = dirs[leg % 4];
      x += dx * len;
      y += dy * len;
      if (!inside([x, y])) break;
      pts.push([x, y]);
    }
    return pts;
  }
  // 섹터: 반지름은 줄 간격의 세 배(작은 구역에서 바로 둘러보기)
  const r = s * 3;
  const pts: XY[] = [start];
  for (let k = 0; k < 3; k++) {
    const b0 = (k * 30 * Math.PI) / 180;
    for (const b of [b0, b0 + (2 * Math.PI) / 3]) pts.push([start[0] + Math.sin(b) * r, start[1] + Math.cos(b) * r]);
    pts.push(start);
  }
  return pts;
}
