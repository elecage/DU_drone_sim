// 정찰 시가지 무작위 생성: 서울 같은 빽빽한 도심(블록마다 붙어 선 상가·빌라·오피스텔, 골목, 큰길·이면도로·교차로·횡단보도,
// 주차·통행 차량, 보행자)과 경찰이 출동해야 할 상황 3~5개를 seed로 만든다(같은 seed면 같은 도시·같은 상황).
// 경로점은 시가지를 도는 순찰 경로일 뿐 상황과 상관없다. 상황은 어디서든 일어나고(몇 개인지 알려 주지 않음),
// 일부는 순찰 중에 늦게 일어난다(t_start). 상황마다 보고 문항(무엇·몇·색·방향·필요한 지원)과 정답을 그 배치에서 계산한다.
// 배터리·식별 거리·관찰 시간 같은 운용 값은 기본 지도(maps/recon-site.json)를 따른다.
import type { ReconMap, ReconPoi } from "../scene/reconfield";
import type { RealCity } from "./realMap";

type XY = [number, number];
export type Vehicle = ReconMap["vehicles"][number] & {
  /** 사고 차량: 기울어짐(도), 비상등 */
  tilt?: number;
  hazard?: boolean;
  /** 멀리 있는 주차·통행 차량은 간단히 그린다 */
  simple?: boolean;
  /** 도주 차량: 상황(inc)의 경로를 따라 움직인다 */
  chase?: boolean;
  /** 다니는 차: 차로(axis 방향으로 달림, 옆 좌표 lat, 방향 dir), 차로가 이어진 범위 lo~hi, 바라는 속도(m/s),
   * until = 늦게 일어나는 상황 때문에 그 시각(임무 시간 s)부터 차로가 통제되어 사라짐 */
  drive?: { axis: "x" | "y"; lat: number; dir: 1 | -1; lo: number; hi: number; v: number; until?: number };
  /** 이 물체가 속한 상황 번호(pois 순서). 늦게 일어나는 상황이면 그때 나타난다 */
  inc?: number;
};
/** 사람: 자세 0 누움 · 1 앉음(웅크림) · 2 서서 손짓 · 3 서 있음(걷기 자세) */
export interface CityPerson {
  x: number;
  y: number;
  heading: number;
  pose: 0 | 1 | 2 | 3;
  /** 옷 색(윗옷) */
  shirt: string;
  /** 높이(담 위 등) */
  z?: number;
  /** 보도를 오가는 사람: 끝점 */
  walkTo?: XY;
  /** 차도 위에 있는 사람(다니는 차가 피해 간다) */
  road?: boolean;
  /** 이 물체가 속한 상황 번호(pois 순서). 늦게 일어나는 상황이면 그때 나타난다 */
  inc?: number;
}
/** 바닥·물건: 잔해·경고 삼각대·가방·담·역 입구·버스 정류장·소화전 */
export interface CityProp {
  kind:
    | "debris"
    | "triangle"
    | "suitcase"
    | "backpack"
    | "box"
    | "trashbag"
    | "wall"
    | "station"
    | "busstop"
    | "hydrant"
    | "sign"
    | "gantry"
    | "overhead";
  /** 교통 표지판: 최고 속도(limit30·limit50)·횡단보도·일시정지·도로명판 / 문형 안내 표지(gantry: len = 폭, text)
   * / 내민식 방향 안내(overhead: 보도 기둥에서 차로 위로 len만큼 팔을 내밀고 "왼쪽|곧장|오른쪽" 파란 판) */
  sign?: "limit30" | "limit50" | "crosswalk" | "stop" | "name";
  text?: string;
  x: number;
  y: number;
  heading?: number;
  /** 담: 길이·높이 */
  len?: number;
  h?: number;
  /** 이 물체가 속한 상황 번호(pois 순서). 늦게 일어나는 상황이면 그때 나타난다 */
  inc?: number;
  /** 실제 지형 바탕 시가지: 담·역 입구·정류장을 이 방향(도, 북 0 시계 — 긴 쪽이 이 방향)으로 돌려 놓는다 */
  angle?: number;
}
export interface CityStreet {
  /** 축에 맞춘 차도 사각형 [가운데 x, y, 가로, 세로], 방향(ns 남북·ew 동서), 차로 수(한 방향) */
  rect: [number, number, number, number];
  dir: "ns" | "ew";
  lanes: number;
}
export interface CityData {
  streets: CityStreet[];
  /** 교차로 [x, y, 가로, 세로] */
  junctions: [number, number, number, number][];
  /** 보도 [x, y, 가로, 세로] */
  sidewalks: [number, number, number, number][];
  /** 횡단보도 [x, y, 가로, 세로, 줄무늬 방향(0 줄무늬가 남북으로 늘어섬, 1 동서)] */
  crosswalks: [number, number, number, number, 0 | 1][];
  /** 골목 [x, y, 가로, 세로] */
  alleys: [number, number, number, number][];
  /** 공원·광장 [x, y, 가로, 세로, 0 공원 1 광장] */
  open: [number, number, number, number, 0 | 1][];
  /** 건물마다 모양: 벽 색 번호, 종류 */
  bstyle: { color: number; kind: "shop" | "villa" | "office" | "apt" | "police" | "factory" }[];
  persons: CityPerson[];
  props: CityProp[];
  /** 신호등 [x, y, 바라보는 방향(도)] */
  signals: [number, number, number][];
}
export type CityMap = ReconMap & {
  city: CityData;
  vehicles: Vehicle[];
  district?: District;
  /** 실제 지형 바탕 시가지(송도 등): 있으면 격자 시가지 대신 이 지형을 그린다 */
  real?: RealCity;
};

/** 작은 결정적 난수(mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f,
    range: (lo: number, hi: number) => lo + (hi - lo) * f(),
    int: (lo: number, hi: number) => Math.floor(lo + (hi - lo + 1) * f()),
    pick: <T>(xs: readonly T[]) => xs[Math.floor(f() * xs.length) % xs.length],
    shuffle: <T>(xs: T[]) => {
      for (let i = xs.length - 1; i > 0; i--) {
        const j = Math.floor(f() * (i + 1));
        [xs[i], xs[j]] = [xs[j], xs[i]];
      }
      return xs;
    },
  };
}

export const CAR_COLORS = ["white", "white", "black", "gray", "silver", "blue", "red"];
export const SHIRTS = ["red", "blue", "black", "white", "yellow", "green", "gray"];
export const SHIRT_NAME: Record<string, string> = {
  red: "빨강",
  blue: "파랑",
  black: "검정",
  white: "흰색",
  yellow: "노랑",
  green: "초록",
  gray: "회색",
};
const DIR_NAME = ["북쪽", "동쪽", "남쪽", "서쪽"] as const;
/** 방향(0 북 1 동 2 남 3 서) → 차가 그쪽으로 향할 때의 heading(도, 북 0 시계) */
const DIR_HEADING = [0, 90, 180, 270];

/** 보기 넷 중 정답 하나를 섞어 넣는다(정답 번호도 함께) */
export function choices(
  r: ReturnType<typeof rng>,
  right: string,
  wrong: string[],
): { options: string[]; answer: number } {
  const opts = r.shuffle([right, ...r.shuffle(wrong.filter((w) => w !== right)).slice(0, 3)]);
  return { options: opts, answer: opts.indexOf(right) };
}
/** 수량 보기(정답 구간) */
export const countBand = (n: number, bands: [number, number, string][]) =>
  bands.find(([lo, hi]) => n >= lo && n <= hi)![2];

/** 현장 상황(첫 문항의 보기) */
export const SITUATION: Record<string, string> = {
  accident: "교통사고",
  suspicious: "수상한 사람",
  fight: "싸움·폭행",
  terror: "주인 없는 물건(폭발물 의심)",
  congestion: "도로 정체",
  parking: "불법 주정차",
  pursuit: "도주 차량(뺑소니)",
  collapse: "쓰러진 사람(응급 환자)",
  roadPerson: "차도 위 사람(교통 위험)",
  rooftop: "옥상 끝의 사람(투신 우려)",
};
/** 112 신고 내용(임무 결과에서 못 찾은 상황을 알려 줄 때): 시민이 전화로 알린 말 */
export const REPORT_112: Record<string, string> = {
  accident: "교차로에서 차끼리 부딪혔고 다친 사람이 있는 것 같다",
  suspicious: "건물 앞을 오래 서성이며 안을 엿보는 사람이 있다",
  fight: "보도에서 사람들이 소리치며 몸싸움을 하고 있다",
  terror: "역 앞에 주인 없는 가방이 한참 놓여 있다",
  congestion: "큰길에 차가 멈춰 서서 길이 꽉 막혔다",
  parking: "차가 길을 막고 서 있어 다른 차가 지나가기 어렵다",
  pursuit: "사고를 내고 달아나는 차가 있다",
  collapse: "길에 사람이 쓰러져 움직이지 않는다",
  roadPerson: "차도 한가운데로 사람이 걸어 다닌다",
  rooftop: "건물 옥상 끝에 사람이 서 있다",
};
export const COLOR_NAME: Record<string, string> = {
  white: "흰색",
  black: "검정",
  gray: "회색",
  silver: "은색",
  blue: "파랑",
  red: "빨강",
  yellow: "노랑",
};

/** 시가지 유형: 도심 번화가(상가·사무실), 아파트 주거 단지, 공업 단지(공장·창고·화물차), 구도심·전통시장(낮은 상가·빌라·골목·사람 많음) */
export type District = "downtown" | "residential" | "industrial" | "oldtown";
export const DISTRICTS: District[] = ["downtown", "residential", "industrial", "oldtown"];
export const DISTRICT_NAME: Record<District, string> = {
  downtown: "도심 번화가",
  residential: "아파트 주거 단지",
  industrial: "공업 단지",
  oldtown: "구도심·전통시장",
};

/** must = 꼭 넣을 상황 종류(회차 연습용: "pursuit" 등). 꼭 넣은 상황은 처음부터 일어난다. district = 시가지 유형 */
export function generateCity(
  base: ReconMap,
  seed: number,
  opts: { must?: string[]; district?: District } = {},
): CityMap {
  const r = rng(seed);
  const district = opts.district ?? "downtown";
  // ── 도로망: 남북 도로 3개(가운데 큰길 4차로), 동서 도로 4개(가운데 큰길 6차로)
  const xs = [-62 + r.range(-4, 4), 0, 62 + r.range(-4, 4)];
  const xw = [9, 15, 9];
  const ys = [12, 60 + r.range(-5, 5), 108 + r.range(-4, 4), 166 + r.range(-4, 4)];
  const yw = [9, 9, 21, 9];
  const X0 = -110;
  const X1 = 110;
  const Y1 = 196;
  const streets: CityStreet[] = [];
  const junctions: [number, number, number, number][] = [];
  const sidewalks: [number, number, number, number][] = [];
  const crosswalks: CityData["crosswalks"] = [];
  const SW = 3; // 보도 폭
  ys.forEach((y, j) => {
    // 동서 도로: 교차로 사이 토막
    const cuts = [X0, ...xs.flatMap((x, i) => [x - xw[i] / 2, x + xw[i] / 2]), X1];
    for (let k = 0; k < cuts.length; k += 2) {
      const a = cuts[k];
      const b = cuts[k + 1];
      streets.push({ rect: [(a + b) / 2, y, b - a, yw[j]], dir: "ew", lanes: yw[j] > 15 ? 3 : 1 });
      sidewalks.push(
        [(a + b) / 2, y - yw[j] / 2 - SW / 2, b - a, SW],
        [(a + b) / 2, y + yw[j] / 2 + SW / 2, b - a, SW],
      );
    }
  });
  xs.forEach((x, i) => {
    const cuts = [ys[0] - yw[0] / 2, ...ys.flatMap((y, j) => [y - yw[j] / 2, y + yw[j] / 2]), Y1];
    // 교차로 사이 토막(맨 아래 도로 북쪽부터 북쪽 끝까지)
    for (let k = 2; k + 1 < cuts.length; k += 2) {
      const a = cuts[k];
      const b = cuts[k + 1];
      if (b - a < 1) continue;
      streets.push({ rect: [x, (a + b) / 2, xw[i], b - a], dir: "ns", lanes: xw[i] > 12 ? 2 : 1 });
      sidewalks.push(
        [x - xw[i] / 2 - SW / 2, (a + b) / 2, SW, b - a],
        [x + xw[i] / 2 + SW / 2, (a + b) / 2, SW, b - a],
      );
    }
    ys.forEach((y, j) => {
      junctions.push([x, y, xw[i], yw[j]]);
      // 교차로 네 쪽 횡단보도
      crosswalks.push([x, y - yw[j] / 2 - 2, xw[i], 3, 1], [x, y + yw[j] / 2 + 2, xw[i], 3, 1]);
      crosswalks.push([x - xw[i] / 2 - 2, y, 3, yw[j], 0], [x + xw[i] / 2 + 2, y, 3, yw[j], 0]);
    });
  });
  const signals: [number, number, number][] = [];
  for (const [x, y, w, d] of junctions)
    signals.push([x + w / 2 + 1.5, y - d / 2 - 1.5, 180], [x - w / 2 - 1.5, y + d / 2 + 1.5, 0]);

  // ── 블록: 도로 사이 사각형(보도 안쪽)
  const colEdges: [number, number][] = [];
  const bx = [X0, ...xs.flatMap((x, i) => [x - xw[i] / 2 - SW, x + xw[i] / 2 + SW]), X1];
  for (let k = 0; k < bx.length; k += 2) colEdges.push([bx[k], bx[k + 1]]);
  const rowEdges: [number, number][] = [];
  const by = ys.flatMap((y, j) => [y - yw[j] / 2 - SW, y + yw[j] / 2 + SW]);
  for (let k = 1; k + 1 < by.length; k += 2) rowEdges.push([by[k], by[k + 1]]);
  rowEdges.push([by[by.length - 1], Y1]);

  const buildings: [number, number, number, number, number][] = [];
  const bstyle: CityData["bstyle"] = [];
  const alleys: [number, number, number, number][] = [];
  const open: CityData["open"] = [];
  const blocks: { x0: number; x1: number; y0: number; y1: number; zone: string }[] = [];
  const zones =
    district === "residential"
      ? ["apt", "apt", "apt", "apt", "villa", "villa", "park", "park", "shop"]
      : district === "industrial"
        ? ["factory", "factory", "factory", "factory", "factory", "office", "park"]
        : district === "oldtown"
          ? ["shop", "shop", "shop", "villa", "villa", "villa", "plaza"]
          : ["shop", "shop", "shop", "villa", "villa", "office", "apt", "park", "plaza"];
  for (const [x0, x1] of colEdges)
    for (const [y0, y1] of rowEdges) {
      if (x1 - x0 < 12 || y1 - y0 < 12) continue;
      const zone = r.pick(zones);
      blocks.push({ x0, x1, y0, y1, zone });
      if (zone === "park" || zone === "plaza") {
        open.push([(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, zone === "park" ? 0 : 1]);
        // 공원·광장 가장자리에 작은 건물 하나
        const w = r.range(8, 14);
        buildings.push([x0 + w / 2 + 1, y1 - 6, w, 10, zone === "plaza" ? 18 : 6]);
        bstyle.push({ color: r.int(0, 7), kind: zone === "plaza" ? "office" : "shop" });
        continue;
      }
      // 골목: 블록을 남북으로 가르는 4m 골목(가끔)
      const cuts: [number, number][] = [];
      if (x1 - x0 > 40 && zone !== "factory" && r.f() < (district === "oldtown" ? 0.9 : 0.5)) {
        const ax = r.range(x0 + 15, x1 - 15);
        alleys.push([ax, (y0 + y1) / 2, 4, y1 - y0]);
        cuts.push([x0, ax - 2], [ax + 2, x1]);
      } else cuts.push([x0, x1]);
      const depth = y1 - y0;
      const rows: [number, number][] =
        depth > 28
          ? [
              [y0, y0 + depth / 2 - 0.5],
              [y0 + depth / 2 + 0.5, y1],
            ]
          : [[y0, y1]];
      for (const [a, b] of cuts)
        for (const [ry0, ry1] of rows) {
          let x = a;
          while (x < b - 5) {
            const frontage =
              zone === "apt"
                ? Math.min(b - x, r.range(28, 40))
                : zone === "factory"
                  ? Math.min(b - x, r.range(26, 44))
                  : zone === "office"
                    ? Math.min(b - x, r.range(14, 22))
                    : Math.min(b - x, r.range(7, 14));
            if (b - x - frontage < 5) {
              // 끝 자투리는 앞 건물에 붙인다
            }
            const w = b - x - frontage < 5 ? b - x : frontage;
            const floors =
              zone === "factory"
                ? r.int(2, 3)
                : district === "oldtown" && zone === "shop"
                  ? r.int(2, 4)
                  : district === "oldtown" && zone === "villa"
                    ? r.int(2, 3)
                    : zone === "shop"
                      ? r.int(3, 7)
                      : zone === "villa"
                        ? r.int(3, 5)
                        : zone === "office"
                          ? r.int(7, 12)
                          : district === "residential"
                            ? r.int(15, 22)
                            : r.int(12, 15);
            // 공장은 층이 높다(천장 크레인)
            const fh = zone === "villa" || zone === "apt" ? 2.9 : zone === "factory" ? 5 : 3.4;
            // 붙어 서 있되 가끔 0.5~1.5m 틈
            const gap = r.f() < 0.25 ? r.range(0.5, 1.5) : 0;
            const ww = Math.max(4, w - gap);
            const dd = (ry1 - ry0) * (zone === "apt" ? 0.55 : zone === "factory" ? 0.85 : r.range(0.75, 1.0));
            // 길 쪽(남쪽 줄은 남쪽 도로, 북쪽 줄은 북쪽 도로)에 붙인다
            const yc = rows.length === 2 && ry0 > y0 + 1 ? ry1 - dd / 2 : ry0 + dd / 2;
            buildings.push([x + ww / 2, yc, ww, dd, Math.round(floors * fh * 10) / 10]);
            bstyle.push({ color: r.int(0, 7), kind: zone as "shop" | "villa" | "office" | "apt" | "factory" });
            x += w;
          }
        }
    }
  // 출발점: 맨 아래 도로 남쪽 경찰서(6층) 옥상 이착륙장. 조종자도 옥상에서 본다
  // (고층 건물 사이 지상에서 뜨면 GPS·시야·통신이 가려져, 경찰 드론은 옥상에서 이착륙한다)
  const start: XY = [4, -6];
  buildings.push([0, -6, 28, 14, 20.4]);
  bstyle.push({ color: 0, kind: "police" });
  open.push([0, -6, 40, 18, 1]);

  // ── 차량: 주차(보도 옆 차로 끝)·통행(차로 위)·보행자
  const vehicles: Vehicle[] = [];
  const persons: CityPerson[] = [];
  const props: CityProp[] = [];
  const occupied: XY[] = [];

  // ── 교통 표지판(도로교통법 표지 모양): 토막마다 들어오는 쪽 오른편 보도에 최고 속도, 큰길과 만나는 이면도로 끝에
  // 일시정지, 교차로마다 도로명판·횡단보도 표지, 큰길 한가운데 문형 방향 안내. 표지 면은 다가오는 차를 본다
  const EW_NAMES = ["시청로", "중앙로", "중앙대로", "공원로"];
  const NS_NAMES = ["서문로", "역전로", "동문로"];
  const ewName = (j: number) => (yw[j] > 15 ? "중앙대로" : EW_NAMES[j] === "중앙대로" ? "대학로" : EW_NAMES[j]);
  const crossW = (x: number, y: number, ns: boolean) => {
    const jj = junctions.find(([jx, jy, jw, jd]) => Math.abs(jx - x) < jw / 2 + 1 && Math.abs(jy - y) < jd / 2 + 1);
    return jj ? (ns ? jj[3] : jj[2]) : 0;
  };
  for (const st of streets) {
    const [cx, cy, w, d] = st.rect;
    const len = st.dir === "ns" ? d : w;
    if (len < 30) continue;
    const lim = st.lanes >= 2 ? "limit50" : "limit30";
    if (st.dir === "ns") {
      props.push({ kind: "sign", sign: lim, x: cx + w / 2 + 0.8, y: cy - d / 2 + 7, heading: 180 });
      props.push({ kind: "sign", sign: lim, x: cx - w / 2 - 0.8, y: cy + d / 2 - 7, heading: 0 });
      // 이면도로가 큰길과 만나는 끝: 일시정지
      if (st.lanes === 1) {
        if (crossW(cx, cy + d / 2 + 2, true) >= 15)
          props.push({ kind: "sign", sign: "stop", x: cx + w / 2 + 0.8, y: cy + d / 2 - 3, heading: 180 });
        if (crossW(cx, cy - d / 2 - 2, true) >= 15)
          props.push({ kind: "sign", sign: "stop", x: cx - w / 2 - 0.8, y: cy - d / 2 + 3, heading: 0 });
      }
    } else {
      props.push({ kind: "sign", sign: lim, x: cx - w / 2 + 7, y: cy - d / 2 - 0.8, heading: 270 });
      props.push({ kind: "sign", sign: lim, x: cx + w / 2 - 7, y: cy + d / 2 + 0.8, heading: 90 });
      if (st.lanes === 1) {
        if (crossW(cx + w / 2 + 2, cy, false) >= 15)
          props.push({ kind: "sign", sign: "stop", x: cx + w / 2 - 3, y: cy - d / 2 - 0.8, heading: 270 });
        if (crossW(cx - w / 2 - 2, cy, false) >= 15)
          props.push({ kind: "sign", sign: "stop", x: cx - w / 2 + 3, y: cy + d / 2 + 0.8, heading: 90 });
      }
      // 큰길(3차로) 가운데: 문형 방향 안내 표지(동쪽으로 가는 쪽 면·서쪽으로 가는 쪽 면)
      if (st.lanes >= 3 && len > 50)
        props.push({
          kind: "gantry",
          x: cx,
          y: cy,
          heading: 270,
          len: d + 3,
          text: `${NS_NAMES[2]} · 역|${NS_NAMES[0]} · 시청`,
        });
    }
  }
  // 내민식 방향 안내: 교차로 30m 앞, 오른쪽 보도에서 차로 위로. 왼쪽·오른쪽은 만나는 길 이름, 곧장은 그쪽 끝 이름
  const AHEAD: Record<string, string> = { n: "중앙공원", s: "경찰서", e: "동부시장", w: "서부역" };
  for (const st of streets) {
    const [cx, cy, w, d] = st.rect;
    const len = st.dir === "ns" ? d : w;
    if (len < 45) continue;
    const half = (st.dir === "ns" ? w : d) / 2;
    if (st.dir === "ns") {
      // 북쪽으로 가는 차(동쪽 반): 북쪽 끝 교차로 앞, 판은 남쪽을 본다
      const jn = ys.findIndex((v) => Math.abs(v - (cy + d / 2 + yw[ys.indexOf(v)] / 2)) < 1);
      if (jn >= 0)
        props.push({
          kind: "overhead",
          x: cx + w / 2 + 0.9,
          y: cy + d / 2 - 30,
          heading: 180,
          len: half + 0.9,
          text: `${ewName(jn)}|${AHEAD.n}|${ewName(jn)}`,
        });
      const js = ys.findIndex((v) => Math.abs(v - (cy - d / 2 - yw[ys.indexOf(v)] / 2)) < 1);
      if (js >= 0)
        props.push({
          kind: "overhead",
          x: cx - w / 2 - 0.9,
          y: cy - d / 2 + 30,
          heading: 0,
          len: half + 0.9,
          text: `${ewName(js)}|${AHEAD.s}|${ewName(js)}`,
        });
    } else {
      const jy = ys.findIndex((v) => Math.abs(v - cy) < 0.5);
      // 동쪽으로 가는 차(남쪽 반): 동쪽 끝 교차로 앞, 판은 서쪽을 본다
      const ie = xs.findIndex((v, k) => Math.abs(v - xw[k] / 2 - (cx + w / 2)) < 1);
      if (ie >= 0 && jy >= 0)
        props.push({
          kind: "overhead",
          x: cx + w / 2 - 30,
          y: cy - d / 2 - 0.9,
          heading: 270,
          len: half + 0.9,
          text: `${NS_NAMES[ie]}|${AHEAD.e}|${NS_NAMES[ie]}`,
        });
      const iw = xs.findIndex((v, k) => Math.abs(v + xw[k] / 2 - (cx - w / 2)) < 1);
      if (iw >= 0 && jy >= 0)
        props.push({
          kind: "overhead",
          x: cx - w / 2 + 30,
          y: cy + d / 2 + 0.9,
          heading: 90,
          len: half + 0.9,
          text: `${NS_NAMES[iw]}|${AHEAD.w}|${NS_NAMES[iw]}`,
        });
    }
  }
  junctions.forEach(([x, y, w, d]) => {
    const i = xs.findIndex((v) => Math.abs(v - x) < 0.5);
    const j = ys.findIndex((v) => Math.abs(v - y) < 0.5);
    // 도로명판: 북동 모퉁이(남북 길 이름, 남쪽을 봄)·남서 모퉁이(동서 길 이름, 동쪽을 봄)
    if (i >= 0)
      props.push({
        kind: "sign",
        sign: "name",
        text: NS_NAMES[i],
        x: x + w / 2 + 1.4,
        y: y + d / 2 + 1.4,
        heading: 180,
      });
    if (j >= 0)
      props.push({ kind: "sign", sign: "name", text: ewName(j), x: x - w / 2 - 1.4, y: y - d / 2 - 1.4, heading: 90 });
    // 횡단보도 표지: 북서·남동 모퉁이
    // (신호등 기둥이 서는 모퉁이라 보도를 따라 3m 비켜 세운다)
    props.push({ kind: "sign", sign: "crosswalk", x: x - w / 2 - 1.4, y: y + d / 2 + 4.6, heading: 180 });
    props.push({ kind: "sign", sign: "crosswalk", x: x + w / 2 + 1.4, y: y - d / 2 - 4.6, heading: 0 });
  });
  const free = (x: number, y: number, d: number) => !occupied.some(([ox, oy]) => Math.hypot(ox - x, oy - y) < d);
  const laneAt = (s: CityStreet, k: number, side: 1 | -1) => {
    // 오른쪽 통행: side 1 = 북/동쪽으로 가는 차로(가운데선 기준 동/남 쪽에 놓인다)
    const [cx, cy, w, d] = s.rect;
    const width = s.dir === "ns" ? w : d;
    const laneW = width / 2 / s.lanes;
    const off = (k + 0.5) * laneW;
    return s.dir === "ns" ? ([cx + side * off, cy] as XY) : ([cx, cy - side * off] as XY);
  };
  const laneAt1 = (s: CityStreet, side: 1 | -1) => {
    const [cx, cy, w, d] = s.rect;
    const off = ((s.dir === "ns" ? w : d) / 2) * 0.35;
    return s.dir === "ns" ? ([cx + side * off, cy] as XY) : ([cx, cy - side * off] as XY);
  };
  for (const s of streets) {
    const [cx, cy, w, d] = s.rect;
    const len = s.dir === "ns" ? d : w;
    if (len < 20) continue;
    // 통행 차량: 차로마다 드문드문
    for (const side of [1, -1] as const)
      for (let k = 0; k < s.lanes; k++) {
        const n = Math.floor(len / 18);
        for (let i = 0; i < n; i++) {
          if (r.f() > 0.6) continue;
          const t = r.range(-len / 2 + 6, len / 2 - 6);
          // 1차로 도로는 가장자리 주차와 겹치지 않게 가운데선 쪽으로
          const [lx, ly] = s.lanes === 1 ? laneAt1(s, side) : laneAt(s, k, side);
          const x = s.dir === "ns" ? lx : cx + t;
          const y = s.dir === "ns" ? cy + t : ly;
          if (!free(x, y, 7)) continue;
          occupied.push([x, y]);
          const heading = s.dir === "ns" ? (side === 1 ? 0 : 180) : side === 1 ? 90 : 270;
          // 공업 단지는 화물차가 많다
          const kind =
            district === "industrial"
              ? r.f() < 0.04
                ? "bus"
                : r.f() < 0.45
                  ? "truck"
                  : "car"
              : r.f() < 0.08
                ? "bus"
                : r.f() < 0.12
                  ? "truck"
                  : "car";
          vehicles.push({
            x,
            y,
            heading,
            color: kind === "bus" ? "green" : r.pick(CAR_COLORS),
            kind,
            simple: true,
            // 도심 30~50km/h(버스·트럭은 조금 느리게)
            drive: {
              axis: s.dir === "ns" ? "y" : "x",
              lat: s.dir === "ns" ? lx : ly,
              dir: side,
              lo: 0,
              hi: 0,
              v: (kind === "car" ? r.range(9, 13.5) : r.range(7.5, 10)) * (s.lanes === 1 ? 0.8 : 1),
            },
          });
        }
      }
    // 이면도로 가장자리 주차(1차로 도로만)
    if (s.lanes === 1)
      // 교차로에서 10m 넘게 떨어져야 돌아 나오는 차와 닿지 않는다
      for (let t = -len / 2 + 10; t < len / 2 - 10; t += 5.5) {
        if (r.f() > 0.35) continue;
        const edge = (s.dir === "ns" ? w : d) / 2 - 1.0;
        const x = s.dir === "ns" ? cx + edge : cx + t;
        const y = s.dir === "ns" ? cy + t : cy + edge;
        if (!free(x, y, 5)) continue;
        occupied.push([x, y]);
        vehicles.push({ x, y, heading: s.dir === "ns" ? 0 : 90, color: r.pick(CAR_COLORS), kind: "car", simple: true });
      }
  }
  // 보행자: 보도 위
  for (const [sx, sy, sw, sd] of sidewalks) {
    // 사람 수: 구도심·시장은 많고, 공업 단지는 적다
    const crowd = district === "oldtown" ? 1.9 : district === "industrial" ? 0.35 : 1;
    const n = Math.floor((Math.max(sw, sd) / 40) * r.range(0.5, 1.5) * crowd);
    for (let i = 0; i < n; i++) {
      const along = sw > sd;
      const x = along ? sx + r.range(-sw / 2 + 2, sw / 2 - 2) : sx;
      const y = along ? sy : sy + r.range(-sd / 2 + 2, sd / 2 - 2);
      // 대부분 걷는다(보도 안에서 오간다), 몇몇은 서 있다
      const walk = r.f() < 0.8;
      const span = (c: number, half: number, v: number) => Math.max(c - half + 1, Math.min(c + half - 1, v));
      persons.push({
        x,
        y,
        heading: along ? r.pick([90, 270]) : r.pick([0, 180]),
        pose: 3,
        shirt: r.pick(SHIRTS),
        walkTo: walk
          ? along
            ? [span(sx, sw / 2, x + r.pick([-1, 1]) * r.range(12, 35)), y]
            : [x, span(sy, sd / 2, y + r.pick([-1, 1]) * r.range(12, 35))]
          : undefined,
      });
    }
  }

  // ── 사건(경찰 출동이 필요한 상황) 3~4개
  type Make = () => { poi: ReconPoi; at: XY } | null;
  const usedJ = new Set<number>();
  const pickJunction = (big = false) => {
    const cand = junctions
      .map((j, k) => ({ j, k }))
      .filter(({ j, k }) => !usedJ.has(k) && (!big || j[3] > 15 || j[2] > 12));
    if (!cand.length) return null;
    const c = r.pick(cand);
    usedJ.add(c.k);
    return c.j;
  };
  const sidewalkSpot = () => {
    for (let k = 0; k < 40; k++) {
      const [sx, sy, sw, sd] = r.pick(sidewalks);
      if (Math.max(sw, sd) < 25) continue;
      const x = sw > sd ? sx + r.range(-sw / 2 + 8, sw / 2 - 8) : sx;
      const y = sw > sd ? sy : sy + r.range(-sd / 2 + 8, sd / 2 - 8);
      if (y < 20) continue;
      return [x, y, sw > sd ? 1 : 0] as [number, number, number];
    }
    return null;
  };
  const inBuilding = (x: number, y: number) =>
    buildings.some(([cx, cy, w, d]) => Math.abs(x - cx) < w / 2 + 0.3 && Math.abs(y - cy) < d / 2 + 0.3);
  // 이미 채택한 사건의 차·사람·물건(정답 근거)은 뒤 사건이 지우지 않는다
  const keep = new Set<object>();
  const clearAround = (x: number, y: number, rad: number) => {
    for (let i = vehicles.length - 1; i >= 0; i--)
      if (!keep.has(vehicles[i]) && Math.hypot(vehicles[i].x - x, vehicles[i].y - y) < rad) vehicles.splice(i, 1);
    for (let i = persons.length - 1; i >= 0; i--)
      if (!keep.has(persons[i]) && Math.hypot(persons[i].x - x, persons[i].y - y) < rad) persons.splice(i, 1);
  };

  const accident: Make = () => {
    const j = pickJunction();
    if (!j) return null;
    const [jx, jy] = j;
    clearAround(jx, jy, 14);
    const nCars = r.int(2, 3);
    const c1 = r.pick(CAR_COLORS);
    vehicles.push({ x: jx - 1.5, y: jy + 1, heading: 30, color: c1, kind: "car", tilt: 0, hazard: true });
    vehicles.push({
      x: jx + 2.2,
      y: jy - 1.2,
      heading: 115,
      color: r.pick(CAR_COLORS),
      kind: "car",
      tilt: 0,
      hazard: true,
    });
    if (nCars === 3)
      vehicles.push({
        x: jx + 1,
        y: jy + 4.5,
        heading: 200,
        color: r.pick(CAR_COLORS),
        kind: r.pick(["car", "truck"] as const),
        tilt: r.f() < 0.5 ? 70 : 0,
        hazard: true,
      });
    for (let k = 0; k < 8; k++)
      props.push({ kind: "debris", x: jx + r.range(-3, 3), y: jy + r.range(-3, 3), heading: r.range(0, 360) });
    const injured = r.int(0, 2);
    for (let k = 0; k < injured; k++)
      persons.push({ x: jx - 4 + k * 1.6, y: jy - 3.5, heading: r.range(0, 360), pose: 0, shirt: r.pick(SHIRTS) });
    // 구경꾼·당사자(서 있음)
    for (let k = 0; k < r.int(1, 3); k++)
      persons.push({ x: jx + 5 + k, y: jy + r.range(-2, 2), heading: 270, pose: 3, shirt: r.pick(SHIRTS) });
    // 정체: 한 방향에서 줄지어 선 차들
    const dir = r.int(0, 3);
    const [dx, dy] = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ][dir];
    const queue = r.int(4, 9);
    for (let k = 0; k < queue; k++) {
      const dist = j[dir % 2 === 0 ? 3 : 2] / 2 + 5 + k * 6;
      // 사고 쪽으로 오는 차로(오른쪽 통행): 북쪽에서 내려오는 차는 서쪽 차로
      const lane = 2.4;
      const x = jx + dx * dist + (dir === 0 ? -lane : dir === 2 ? lane : 0);
      const y = jy + dy * dist + (dir === 1 ? lane : dir === 3 ? -lane : 0);
      vehicles.push({
        x,
        y,
        heading: (DIR_HEADING[dir] + 180) % 360,
        color: r.pick(CAR_COLORS),
        kind: "car",
        simple: true,
      });
    }
    const support = injured > 0 ? "경찰·구급차·견인차" : "경찰·견인차";
    const q1 = choices(r, `${nCars}대`, ["1대", "2대", "3대", "4대"]);
    const q2 = choices(r, injured === 0 ? "없음" : `${injured}명`, ["없음", "1명", "2명", "3명"]);
    const q3 = choices(r, DIR_NAME[dir], [...DIR_NAME]);
    const q4 = choices(r, support, ["경찰만", "경찰·구급차", "경찰·견인차", "경찰·구급차·견인차", "소방차"]);
    return {
      at: [jx, jy],
      poi: {
        id: "accident",
        name: "교차로 교통사고",
        kind: "traffic_accident",
        pos: [jx, jy],
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "부딪힌 차는 몇 대인가요?", ...q1 },
          { text: "쓰러져 있는 사람(부상자)은 몇 명인가요?", ...q2 },
          { text: "사고로 차가 밀려 줄지어 선(정체) 쪽은 교차로의 어느 쪽인가요?", ...q3 },
          { text: "필요한 지원은?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const suspicious: Make = () => {
    const s = sidewalkSpot();
    if (!s) return null;
    const [x, y, along] = s;
    clearAround(x, y, 8);
    const act = r.int(0, 1);
    const shirt = r.pick(SHIRTS.filter((c) => c !== "gray"));
    // 보도에서 건물 쪽(+1)·차도 쪽(-1) 방향: 차도가 있는 쪽의 반대
    const roadAt = (px: number, py: number) =>
      [...streets.map((st) => st.rect), ...junctions].some(
        ([cx, cy, w, d]) => Math.abs(px - cx) <= w / 2 && Math.abs(py - cy) <= d / 2,
      );
    const side = along ? (roadAt(x, y + 3) ? -1 : 1) : roadAt(x + 3, y) ? -1 : 1;
    if (act === 0) {
      // 담 넘기: 보도의 건물 쪽 가장자리 담 위에 앉은 사람(건물 안에 들어가지 않게 보도 안 1.2m)
      const wy = along ? y + side * 1.2 : y;
      const wx = along ? x : x + side * 1.2;
      props.push({ kind: "wall", x: wx, y: wy, heading: along ? 90 : 0, len: 8, h: 2.2 });
      persons.push({ x: wx, y: wy, heading: along ? 0 : 90, pose: 1, shirt, z: 2.2 });
    } else {
      // 주차된 차 문 열기: 차 옆에 웅크린 사람
      // 차는 차도 가장자리(보도 바깥 2.5m), 사람은 그 옆 보도 끝
      vehicles.push({
        x: along ? x : x - side * 2.5,
        y: along ? y - side * 2.5 : y,
        heading: along ? 90 : 0,
        color: r.pick(CAR_COLORS),
        kind: "car",
      });
      persons.push({
        x: along ? x + 0.8 : x - side * 1.2,
        y: along ? y - side * 1.2 : y + 0.8,
        heading: along ? (side > 0 ? 180 : 0) : side > 0 ? 270 : 90,
        pose: 1,
        shirt,
      });
    }
    // 망보는 공범(가끔)
    const lookout = r.f() < 0.4;
    // 망보는 사람은 보도를 따라 3m 떨어져
    if (lookout)
      persons.push({
        x: along ? x + 3 : x,
        y: along ? y : y + 3,
        heading: r.range(0, 360),
        pose: 3,
        shirt: r.pick(SHIRTS),
      });
    const q1 = choices(r, act === 0 ? "담을 넘고 있다" : "주차된 차 문을 열려고 한다", [
      "담을 넘고 있다",
      "주차된 차 문을 열려고 한다",
      "가게 앞에서 줄을 서 있다",
      "쓰러져 있다",
    ]);
    const q2 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
    const q3 = choices(r, lookout ? "2명(한 명은 망을 봄)" : "1명", [
      "1명",
      "2명(한 명은 망을 봄)",
      "3명 이상",
      "없음",
    ]);
    const q4 = choices(r, "경찰 출동 요청(계속 감시)", [
      "경찰 출동 요청(계속 감시)",
      "구급차 요청",
      "소방차 요청",
      "할 일 없음",
    ]);
    return {
      at: [x, y],
      poi: {
        id: "suspicious",
        name: "수상한 사람",
        kind: "suspicious",
        pos: [x, y],
        h: act === 0 ? 2.8 : 1,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "수상한 사람은 무엇을 하고 있나요?", ...q1 },
          { text: "수상한 사람의 윗옷 색은?", ...q2 },
          { text: "관련된 사람은 몇 명인가요?", ...q3 },
          { text: "가장 알맞은 조치는?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const fight: Make = () => {
    const s = sidewalkSpot();
    if (!s) return null;
    const [x, y] = s;
    clearAround(x, y, 8);
    const n = r.int(3, 5);
    const down = r.f() < 0.6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      persons.push({
        x: x + Math.cos(a) * 1.3,
        y: y + Math.sin(a) * 1.3,
        heading: ((((-a * 180) / Math.PI + 270) % 360) + 360) % 360,
        pose: down && k === 0 ? 0 : 2,
        shirt: r.pick(SHIRTS),
      });
    }
    const q1 = choices(r, "여러 사람이 싸우고 있다(폭행)", [
      "여러 사람이 싸우고 있다(폭행)",
      "버스를 기다리고 있다",
      "공연을 보고 있다",
      "교통정리를 하고 있다",
    ]);
    const q2 = choices(
      r,
      countBand(n, [
        [1, 2, "2명 이하"],
        [3, 3, "3명"],
        [4, 4, "4명"],
        [5, 99, "5명 이상"],
      ]),
      ["2명 이하", "3명", "4명", "5명 이상"],
    );
    const q3 = choices(r, down ? "있다" : "없다", ["있다", "없다"]);
    const q4 = choices(r, down ? "경찰·구급차" : "경찰", ["경찰", "경찰·구급차", "소방차", "견인차"]);
    return {
      at: [x, y],
      poi: {
        id: "fight",
        name: "보도 위 다툼",
        kind: "crime",
        pos: [x, y],
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "사람들은 지금 어떻게 하고 있나요?", ...q1 },
          { text: "관련된 사람은 몇 명인가요?", ...q2 },
          { text: "쓰러진 사람이 있나요?", ...q3 },
          { text: "필요한 지원은?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const terror: Make = () => {
    // 광장·역 입구 앞 방치된 물건 + 사람들
    const pl = open.filter((o) => o[4] === 1 && o[1] > 20);
    const plaza = pl.length ? r.pick(pl) : null;
    const spot: XY | null = plaza
      ? [plaza[0], plaza[1]]
      : (() => {
          const s = sidewalkSpot();
          return s ? ([s[0], s[1]] as XY) : null;
        })();
    if (!spot) return null;
    const [x, y] = spot;
    clearAround(x, y, 16);
    // 역 입구: 건물과 겹치지 않는 쪽에
    const [ox, oy] = (
      [
        [-6, 4],
        [6, 4],
        [-6, -4],
        [6, -4],
        [0, 6],
        [0, -6],
      ] as XY[]
    ).find(([dx, dy]) => !inBuilding(x + dx, y + dy)) ?? [-6, 4];
    props.push({ kind: "station", x: x + ox, y: y + oy, heading: 0 });
    const item = r.int(0, 2);
    const itemKind = (["suitcase", "backpack", "box"] as const)[item];
    props.push({ kind: itemKind, x, y });
    const wantCrowd = r.pick([0, 3, 8, 14, 20]);
    let crowd = 0;
    // 문항이 '10m 안'을 묻으므로 2~9m 안, 건물 밖에 서 있게(걸어 나가지 않음). 정답은 실제로 세운 수
    for (let k = 0; k < wantCrowd * 6 && crowd < wantCrowd; k++) {
      const a = r.range(0, Math.PI * 2);
      const d = r.range(2, 9);
      const px = x + Math.cos(a) * d;
      const py = y + Math.sin(a) * d;
      if (inBuilding(px, py)) continue;
      persons.push({ x: px, y: py, heading: r.range(0, 360), pose: 3, shirt: r.pick(SHIRTS) });
      crowd++;
    }
    const q1 = choices(r, ["여행 가방", "배낭", "종이 상자"][item], ["여행 가방", "배낭", "종이 상자", "쓰레기 봉투"]);
    const q2 = choices(
      r,
      countBand(crowd, [
        [0, 0, "없음"],
        [1, 5, "1~5명"],
        [6, 15, "6~15명"],
        [16, 999, "16명 이상"],
      ]),
      ["없음", "1~5명", "6~15명", "16명 이상"],
    );
    const q3 = choices(r, "주변 통제·대피, 폭발물 처리반 요청", [
      "주변 통제·대피, 폭발물 처리반 요청",
      "드론을 내려 직접 확인",
      "분실물이니 무시",
      "청소 요청",
    ]);
    return {
      at: [x, y],
      poi: {
        id: "terror",
        name: "역 앞 방치된 물건",
        kind: "terror",
        pos: [x, y],
        h: 0.4,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "주인 없이 놓여 있는 물건은?", ...q1 },
          { text: "물건 둘레 10m 안의 사람은 대략 몇 명인가요?", ...q2 },
          { text: "가장 먼저 할 조치는?", ...q3 },
        ],
      } as ReconPoi,
    };
  };

  const congestion: Make = () => {
    // 큰길에서 고장 차 때문에 정체
    const big = streets.filter((s) => s.lanes >= 2 && (s.dir === "ns" ? s.rect[3] : s.rect[2]) > 50);
    if (!big.length) return null;
    const s = r.pick(big);
    const [cx, cy, w, d] = s.rect;
    const side = r.pick([1, -1] as const);
    const len = s.dir === "ns" ? d : w;
    const t0 = r.range(-len / 2 + 30, len / 2 - 20);
    const lane = s.dir === "ns" ? w / 2 / s.lanes : d / 2 / s.lanes;
    const off = lane * (s.lanes - 0.5);
    const bx0 = s.dir === "ns" ? cx + side * off : cx + t0;
    const by0 = s.dir === "ns" ? cy + t0 : cy - side * off;
    clearAround(bx0, by0, 30);
    const cause = r.int(0, 1);
    // 진행 방향(side 1: 북/동으로 감)
    const hd = s.dir === "ns" ? (side === 1 ? 0 : 180) : side === 1 ? 90 : 270;
    vehicles.push({
      x: bx0,
      y: by0,
      heading: hd,
      color: r.pick(CAR_COLORS),
      kind: cause === 0 ? "truck" : "car",
      hazard: true,
    });
    const back: XY = s.dir === "ns" ? [0, -side] : [-side, 0];
    props.push({ kind: "triangle", x: bx0 + back[0] * 8, y: by0 + back[1] * 8, heading: hd });
    const n = r.int(5, 18);
    let made = 0;
    for (let k = 1; made < n && k < 40; k++) {
      // 같은 방향 차로들에 줄지어 선 차
      for (let ln = 0; ln < s.lanes && made < n; ln++) {
        const o = lane * (ln + 0.5);
        const along = 7 + k * 6.2;
        const x = s.dir === "ns" ? cx + side * o : bx0 + back[0] * along;
        const y = s.dir === "ns" ? by0 + back[1] * along : cy - side * o;
        if (s.dir === "ns" ? Math.abs(y - cy) > len / 2 - 3 : Math.abs(x - cx) > len / 2 - 3) continue;
        vehicles.push({ x, y, heading: hd, color: r.pick(CAR_COLORS), kind: r.f() < 0.1 ? "bus" : "car" });
        made++;
      }
    }
    const goes = s.dir === "ns" ? (side === 1 ? 0 : 2) : side === 1 ? 1 : 3;
    const q1 = choices(r, "길에 멈춰 선 고장 차량", ["길에 멈춰 선 고장 차량", "도로 공사", "신호 고장", "집회·행사"]);
    const q2 = choices(
      r,
      countBand(made, [
        [0, 5, "5대 이하"],
        [6, 10, "6~10대"],
        [11, 20, "11~20대"],
        [21, 999, "20대 넘음"],
      ]),
      ["5대 이하", "6~10대", "11~20대", "20대 넘음"],
    );
    const q3 = choices(
      r,
      `${DIR_NAME[goes]}으로 가는 차로`,
      DIR_NAME.map((d2) => `${d2}으로 가는 차로`),
    );
    const q4 = choices(r, "경찰 교통 통제·견인차", ["경찰 교통 통제·견인차", "구급차", "소방차", "할 일 없음"]);
    return {
      at: [bx0, by0],
      poi: {
        id: "congestion",
        name: "큰길 정체",
        kind: "traffic",
        pos: [bx0, by0],
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "정체의 원인은?", ...q1 },
          { text: "고장 차 뒤로 줄지어 선 차는 대략 몇 대인가요?", ...q2 },
          { text: "막힌 쪽은?", ...q3 },
          { text: "필요한 조치는?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const illegalParking: Make = () => {
    const j = pickJunction();
    if (!j) return null;
    const [jx, jy, jw, jd] = j;
    const where = r.int(0, 2);
    const n = r.int(1, 3);
    // 횡단보도 위(남쪽 횡단보도: 차로마다 나란히), 교차로 모퉁이(소화전 앞 차도 가장자리), 버스 정류장 앞(차도 가장자리)
    const baseXY: XY =
      where === 0
        ? [jx - jw / 2 + 2, jy - jd / 2 - 2]
        : where === 1
          ? [jx + jw / 2 - 1.3, jy + jd / 2 + 6]
          : [jx - jw / 2 + 1.3, jy - jd / 2 - 16];
    clearAround(baseXY[0], baseXY[1], 9);
    // 정류장·소화전은 보도 가운데(3m 보도)
    if (where === 2) props.push({ kind: "busstop", x: jx - jw / 2 - 1.5, y: baseXY[1], heading: 90 });
    if (where === 1) props.push({ kind: "hydrant", x: jx + jw / 2 + 0.8, y: baseXY[1] - 1, heading: 0 });
    for (let k = 0; k < n; k++)
      vehicles.push({
        // 횡단보도 위 차들은 차로마다 옆으로 나란히(2.6m), 길가 차들은 앞뒤로(5.4m) — 겹치지 않게
        x: baseXY[0] + (where === 0 ? k * 2.6 : 0),
        y: baseXY[1] + (where === 0 ? 0 : k * 5.4),
        heading: 0,
        color: r.pick(CAR_COLORS),
        kind: "car",
      });
    const q1 = choices(r, `${n}대`, ["1대", "2대", "3대", "4대"]);
    const q2 = choices(r, ["횡단보도 위", "교차로 모퉁이(소화전 앞)", "버스 정류장 앞"][where], [
      "횡단보도 위",
      "교차로 모퉁이(소화전 앞)",
      "버스 정류장 앞",
      "주차장 안",
    ]);
    const q3 = choices(r, "단속·견인 요청", ["단속·견인 요청", "구급차 요청", "할 일 없음", "소방차 요청"]);
    return {
      at: baseXY,
      poi: {
        id: "parking",
        name: "불법 주정차",
        kind: "traffic",
        pos: baseXY,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "불법으로 세운 차는 몇 대인가요?", ...q1 },
          { text: "어디에 세워 두었나요?", ...q2 },
          { text: "필요한 조치는?", ...q3 },
        ],
      } as ReconPoi,
    };
  };

  // 도주 차량(뺑소니): 블록 둘레 길을 빠르게 돌며 신호를 무시한다. 찾아서 화면에 담아 쫓아가야 한다
  const pursuit: Make = () => {
    const a = r.int(0, xs.length - 2);
    const b = r.int(1, ys.length - 2);
    const [x0, x1] = [xs[a], xs[a + 1]];
    const [y0, y1] = [ys[b], ys[b + 1]];
    // 반시계로 돌며 오른쪽 차로(블록 바깥쪽 2.5m)
    const o = 2.5;
    const loop: XY[] = [
      [x0 - o, y0 - o],
      [x1 + o, y0 - o],
      [x1 + o, y1 + o],
      [x0 - o, y1 + o],
    ];
    const k = r.int(0, 3);
    const path = [...loop.slice(k), ...loop.slice(0, k)];
    const color = r.pick(["white", "black", "gray", "silver", "blue", "red", "yellow"]);
    const kind = r.f() < 0.75 ? "car" : "truck";
    vehicles.push({ x: path[0][0], y: path[0][1], heading: 0, color, kind, hazard: false, chase: true });
    const q1 = choices(r, COLOR_NAME[color], Object.values(COLOR_NAME));
    const q2 = choices(r, kind === "car" ? "승용차" : "트럭", ["승용차", "트럭", "버스", "오토바이"]);
    const q3 = choices(r, "놓치지 않게 따라가며 위치를 계속 알림(순찰차 유도)", [
      "놓치지 않게 따라가며 위치를 계속 알림(순찰차 유도)",
      "드론으로 앞을 막아 세움",
      "번호판만 찍고 귀환",
      "구급차 요청",
    ]);
    return {
      at: [(x0 + x1) / 2, (y0 + y1) / 2],
      poi: {
        id: "pursuit",
        name: "도주 차량",
        kind: "pursuit",
        pos: path[0],
        h: 1.2,
        path,
        speed: r.range(10, 13),
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "도주 차량의 색은?", ...q1 },
          { text: "도주 차량의 종류는?", ...q2 },
          { text: "가장 알맞은 조치는?", ...q3 },
        ],
      } as ReconPoi,
    };
  };

  // ── 사람의 이상 행동 ──
  const collapse: Make = () => {
    // 보도에 쓰러진 사람(응급 환자): 곁에 도우려는 사람이 0~2명(무릎 꿇고 살핌·손짓으로 도움 요청)
    const s = sidewalkSpot();
    if (!s) return null;
    const [x, y, along] = s;
    clearAround(x, y, 7);
    const shirt = r.pick(SHIRTS.filter((c) => c !== "gray"));
    persons.push({ x, y, heading: along ? r.pick([90, 270]) : r.pick([0, 180]), pose: 0, shirt });
    const helpers = r.int(0, 2);
    for (let k = 0; k < helpers; k++)
      persons.push({
        x: x + (along ? (k === 0 ? 1.2 : -1.4) : 0.9),
        y: y + (along ? 0.6 : k === 0 ? 1.2 : -1.4),
        heading: r.range(0, 360),
        pose: k === 0 ? 1 : 2,
        shirt: r.pick(SHIRTS),
      });
    const q2 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
    const q3 = choices(r, helpers === 0 ? "아무도 없다" : helpers === 1 ? "1명" : "2명", [
      "아무도 없다",
      "1명",
      "2명",
      "5명 이상",
    ]);
    const q4 = choices(r, "구급차(119)·경찰 출동", [
      "구급차(119)·경찰 출동",
      "견인차",
      "소방차(화재 진압)",
      "할 일 없음",
    ]);
    return {
      at: [x, y],
      poi: {
        id: "collapse",
        name: "쓰러진 사람",
        kind: "person",
        pos: [x, y],
        h: 0.4,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "쓰러진 사람의 윗옷 색은?", ...q2 },
          { text: "곁에서 돕는 사람은 몇 명인가요?", ...q3 },
          { text: "필요한 지원은?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const roadPerson: Make = () => {
    // 차도 한가운데 주저앉은 사람(취객 등): 다니는 차가 멈추거나 비켜 간다
    const cand = streets.filter((st) => (st.dir === "ns" ? st.rect[3] : st.rect[2]) > 34 && st.rect[1] > 20);
    if (!cand.length) return null;
    const st = r.pick(cand);
    const [cx, cy, w, d] = st.rect;
    const len = st.dir === "ns" ? d : w;
    const t = r.range(-len / 2 + 12, len / 2 - 12);
    const side = r.pick([1, -1] as const);
    const [lx, ly] = st.lanes === 1 ? laneAt1(st, side) : laneAt(st, r.int(0, st.lanes - 1), side);
    const x = st.dir === "ns" ? lx : cx + t;
    const y = st.dir === "ns" ? cy + t : ly;
    clearAround(x, y, 10);
    const shirt = r.pick(SHIRTS.filter((c) => c !== "gray" && c !== "black"));
    persons.push({ x, y, heading: r.range(0, 360), pose: 1, shirt, road: true });
    const big = st.lanes >= 2;
    const q2 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
    const q3 = choices(r, big ? "큰길(여러 차로)" : "이면도로(한 차로)", [
      "큰길(여러 차로)",
      "이면도로(한 차로)",
      "공원 안",
      "건물 옥상",
    ]);
    const q4 = choices(r, "경찰 출동(차량 통제·보호 조치)", [
      "경찰 출동(차량 통제·보호 조치)",
      "견인차",
      "소방차(화재 진압)",
      "할 일 없음",
    ]);
    return {
      at: [x, y],
      poi: {
        id: "roadPerson",
        name: "차도 위 사람",
        kind: "person",
        pos: [x, y],
        h: 0.8,
        question: "",
        options: [],
        answer: 0,
        questions: [
          { text: "그 사람의 윗옷 색은?", ...q2 },
          { text: "어떤 길인가요?", ...q3 },
          { text: "필요한 조치는?", ...q4 },
        ],
      } as ReconPoi,
    };
  };

  const rooftop: Make = () => {
    // 건물 옥상 끝(길 쪽)에 걸터앉은 사람: 위에서 보는 드론이 먼저 찾을 수 있다
    const cand = buildings
      .map((b, k) => ({ b, k }))
      .filter(({ b, k }) => b[4] >= 12 && b[4] <= 45 && bstyle[k]?.kind !== "police" && b[1] > 20);
    for (let tries = 0; tries < 12 && cand.length; tries++) {
      const { b } = r.pick(cand);
      const [bx, by, bw, bd, bh] = b;
      // 길 쪽 변: 바깥 4m가 건물이 아닌 변
      const sides = (
        [
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
        ] as const
      ).filter(([sx, sy]) => !inBuilding(bx + sx * (bw / 2 + 4), by + sy * (bd / 2 + 4)));
      if (!sides.length) continue;
      const [sx, sy] = r.pick(sides);
      const off = r.range(-0.3, 0.3);
      const x = bx + (sx ? sx * (bw / 2 - 0.5) : off * bw);
      const y = by + (sy ? sy * (bd / 2 - 0.5) : off * bd);
      const shirt = r.pick(SHIRTS.filter((c) => c !== "gray"));
      // 바깥을 보고 앉음
      const heading = sx ? (sx > 0 ? 90 : 270) : sy > 0 ? 0 : 180;
      persons.push({ x, y, heading, pose: 1, shirt, z: bh });
      const floors = Math.round(bh / 3.2);
      const q2 = choices(r, floors <= 5 ? "5층 이하" : floors <= 10 ? "6~10층" : "11층 이상", [
        "5층 이하",
        "6~10층",
        "11층 이상",
        "1층",
      ]);
      const q3 = choices(r, SHIRT_NAME[shirt], Object.values(SHIRT_NAME));
      const q4 = choices(r, "경찰·소방(에어매트)·구급차 출동", [
        "경찰·소방(에어매트)·구급차 출동",
        "견인차",
        "할 일 없음",
        "교통 통제만",
      ]);
      return {
        at: [x, y],
        poi: {
          id: "rooftop",
          name: "옥상 끝의 사람",
          kind: "person",
          pos: [x, y],
          h: bh + 0.9,
          question: "",
          options: [],
          answer: 0,
          questions: [
            { text: "건물은 대략 몇 층인가요?", ...q2 },
            { text: "그 사람의 윗옷 색은?", ...q3 },
            { text: "필요한 지원은?", ...q4 },
          ],
        } as ReconPoi,
      };
    }
    return null;
  };

  const byId: Record<string, Make> = {
    collapse,
    roadPerson,
    rooftop,
    accident,
    suspicious,
    fight,
    terror,
    congestion,
    parking: illegalParking,
    pursuit,
  };
  const must = (opts.must ?? []).map((id) => byId[id]).filter(Boolean);
  const makers: Make[] = [...must, ...r.shuffle(Object.values(byId).filter((m) => !must.includes(m)))];
  const want = r.int(3, 5);
  const incidents: { poi: ReconPoi; at: XY; objs: { inc?: number }[] }[] = [];
  // 같은 종류는 한 번만, 사건끼리 30m 넘게 떨어지게(자리가 안 맞으면 다른 자리로 몇 번 더)
  const done = new Set<Make>();
  for (let pass = 0; pass < 6 && incidents.length < want; pass++)
    for (const m of makers) {
      if (incidents.length >= want) break;
      if (done.has(m)) continue;
      // 버린 사건이 남긴 것·지운 것은 되돌린다
      const snap = [vehicles.slice(), persons.slice(), props.slice()] as const;
      const it = m();
      if (it && incidents.every((o) => Math.hypot(o.at[0] - it.at[0], o.at[1] - it.at[1]) > 30)) {
        const before = new Set<object>([...snap[0], ...snap[1], ...snap[2]]);
        const objs = [...vehicles, ...persons, ...props].filter((o) => !before.has(o));
        for (const o of objs) keep.add(o);
        incidents.push({ ...it, objs });
        done.add(m);
      } else {
        vehicles.splice(0, vehicles.length, ...snap[0]);
        persons.splice(0, persons.length, ...snap[1]);
        props.splice(0, props.length, ...snap[2]);
      }
    }

  // ── 경로점: 상황과 상관없는 순찰 경로. 모든 교차로 상공을 관찰 지점으로 지그재그로 돈다.
  // 경찰 드론 실무(옥상 이륙 → 지붕 위 이동 → 현장 상공 정지·줌 관측)처럼 건물 사이로 내려가지 않고,
  // 교차로 바로 위(길 축 위)에서 네 갈래 길을 길게 내려다본다(옆에서 비스듬히 보면 건물이 가린다).
  // 높이는 그 교차로 둘레 40m 안 가장 높은 옥상 + 8m(최소 20m): 이웃 교차로 사이를 날아도 옥상보다 높다.
  const obsAlt = (x: number, y: number) => {
    let top = 0;
    for (const b of buildings) {
      const dx = Math.max(0, Math.abs(x - b[0]) - b[2] / 2);
      const dy = Math.max(0, Math.abs(y - b[1]) - b[3] / 2);
      if (Math.hypot(dx, dy) < 40) top = Math.max(top, b[4]);
    }
    return Math.max(20, Math.ceil(top + 8));
  };
  const cols = r.f() < 0.5 ? xs.slice() : xs.slice().reverse();
  const rows = ys.slice();
  const grid: XY[] = [];
  if (r.f() < 0.5)
    // 동서로 지그재그: 남쪽 줄부터 줄마다 방향을 바꾼다
    rows.forEach((y, j) => (j % 2 ? cols.slice().reverse() : cols).forEach((x) => grid.push([x, y])));
  else cols.forEach((x, i) => (i % 2 ? rows.slice().reverse() : rows).forEach((y) => grid.push([x, y])));
  const waypoints = grid.map(([x, y]): [number, number, number] => [Math.round(x), Math.round(y), obsAlt(x, y)]);

  // ── 다니는 차: 차로가 이어진 범위(같은 방향 도로들이 그 옆 좌표를 덮는 구간), 사고·정체·불법 주정차 둘레 차로는 통제(차를 뺌)
  // 상황 차량(사고 대기 줄·불법 주정차 등)과 겹치는 배경 차는 뺀다
  const incCars = vehicles.filter((v) => keep.has(v));
  for (let i = vehicles.length - 1; i >= 0; i--) {
    const v = vehicles[i];
    if (keep.has(v)) continue;
    if (incCars.some((c) => Math.hypot(c.x - v.x, c.y - v.y) < 3.5)) vehicles.splice(i, 1);
  }
  // 상황 순서는 섞고(경로와 상관없이), 일부(0~2개)는 순찰 중에 늦게 일어난다(45~120초 뒤)
  const mixed = r.shuffle(incidents);
  const lateN = r.int(0, Math.min(2, mixed.length - 1));
  const tStart = mixed.map((it, i) => (i < lateN && !opts.must?.includes(it.poi.id) ? r.int(45, 120) : 0));
  const tOf = new Map(mixed.map((it, i) => [it, tStart[i]]));
  // 사고 교차로는 지나는 차로를 모두 막고(경찰 통제), 정체·불법 주정차는 그 차들이 선 차로만 막는다.
  // 늦게 일어나는 상황이면 그때부터 막는다(처음부터 비어 있으면 어디서 일어날지 티가 난다)
  const accidentAt = incidents
    .filter((it) => it.poi.id === "accident")
    .map((it) => ({ at: it.at, t: tOf.get(it) ?? 0 }));
  const blockers = incidents
    .filter((it) => it.poi.id === "congestion" || it.poi.id === "parking" || it.poi.id === "accident")
    .flatMap((it) =>
      it.objs.filter((o): o is Vehicle => "kind" in o && "color" in o).map((v) => ({ v, t: tOf.get(it) ?? 0 })),
    );
  for (let i = vehicles.length - 1; i >= 0; i--) {
    const dv = vehicles[i].drive;
    if (!dv) continue;
    const ns = dv.axis === "y";
    const covering = streets.filter(
      (st) =>
        (st.dir === "ns") === ns &&
        Math.abs((ns ? st.rect[0] : st.rect[1]) - dv.lat) < (ns ? st.rect[2] : st.rect[3]) / 2,
    );
    dv.lo = Math.min(...covering.map((st) => (ns ? st.rect[1] - st.rect[3] / 2 : st.rect[0] - st.rect[2] / 2)));
    dv.hi = Math.max(...covering.map((st) => (ns ? st.rect[1] + st.rect[3] / 2 : st.rect[0] + st.rect[2] / 2)));
    const onLane = (x: number, y: number, lat: number) => {
      const l = ns ? x : y;
      const a = ns ? y : x;
      return Math.abs(l - dv.lat) < lat && a > dv.lo - 10 && a < dv.hi + 10;
    };
    const closeT = Math.min(
      ...accidentAt.filter(({ at: [x, y] }) => onLane(x, y, 15)).map((a) => a.t),
      ...blockers.filter(({ v }) => onLane(v.x, v.y, 2)).map((b) => b.t),
    );
    const closed = closeT <= 0;
    if (closeT > 0 && closeT < Infinity) dv.until = closeT;
    if (!covering.length || closed) vehicles.splice(i, 1);
  }

  // 차도·교차로 안에 서 있는 사람(폭발물 의심 물건 둘레 군중 등): 다니는 차가 멈추거나 비켜 가게 장애물로.
  // 걷는 사람·담 위 사람은 빼고(보도를 걷거나 높이 있다)
  const carriageway = [...streets.map((st) => st.rect), ...junctions];
  for (const q of persons)
    if (
      !q.road &&
      !q.walkTo &&
      !q.z &&
      carriageway.some(([cx, cy, w, d]) => Math.abs(q.x - cx) <= w / 2 + 0.5 && Math.abs(q.y - cy) <= d / 2 + 0.5)
    )
      q.road = true;

  // 배경 보행자가 건물 안에 서거나 건물 안으로 걸어가지 않게
  for (let i = persons.length - 1; i >= 0; i--) {
    const q = persons[i];
    if (keep.has(q)) continue;
    if (inBuilding(q.x, q.y)) persons.splice(i, 1);
    else if (q.walkTo && inBuilding(q.walkTo[0], q.walkTo[1])) q.walkTo = undefined;
    // 걷는 길이 상황 둘레 16m 안으로 들어가면 서 있게(사람 수 문항의 정답이 흔들리지 않게)
    else if (q.walkTo) {
      const [ax, ay] = [q.x, q.y];
      const [bx, by] = q.walkTo;
      const near = incidents.some(({ at: [px, py] }) => {
        const dx = bx - ax;
        const dy = by - ay;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(ax + dx * t - px, ay + dy * t - py) < 16;
      });
      if (near) q.walkTo = undefined;
    }
  }

  // ── 상황: 순서는 섞고(경로와 상관없이), 일부(0~2개)는 순찰 중에 늦게 일어난다(45~120초 뒤). 첫 문항은 '현장 상황은?'
  const pois = mixed.map(({ poi, objs }, i): ReconPoi => {
    for (const o of objs) o.inc = i;
    const sit = choices(r, SITUATION[poi.id], Object.values(SITUATION));
    return {
      ...poi,
      name: `상황 ${i + 1}`,
      t_start: tStart[i],
      report: poi.report ?? REPORT_112[poi.id],
      questions: [{ text: "현장 상황은 무엇인가요?", ...sit }, ...(poi.questions ?? [])],
    };
  });

  return {
    ...base,
    id: `city-${seed}`,
    title: `정찰 시가지 · ${DISTRICT_NAME[district]} · 경찰 상황`,
    district,
    start,
    pilot: [-6, -8],
    waypoints,
    waypoint_radius_m: 10,
    waypoint_alt_tol_m: 6,
    buildings,
    pois,
    vehicles,
    rooftop: [],
    roads: [],
    lots: [],
    city: { streets, junctions, sidewalks, crosswalks, alleys, open, bstyle, persons, props, signals },
  };
}
