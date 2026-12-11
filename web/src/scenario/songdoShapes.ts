// 송도 건물 겉모양(덩어리): OSM에는 3D 태그(building:part·roof:shape)가 거의 없어, 이름·OSM 번호로 대표 건물을
// 손으로 만든 모양(포스코타워 가늘어지는 유리탑, G타워 비스듬한 꼭대기·전망층, 트라이볼 그릇 셋, 컨벤시아 톱날 지붕)으로,
// 나머지는 종류(아파트·업무·호텔·상가·대형마트·학교)에 맞는 모양으로 바닥 윤곽 위에 세운다(모두 근사).
// 화면(realcity.ts)과 충돌·시야 가림(songdoGen.ts → 지도 footprints)이 같은 덩어리를 쓴다:
// 위로 갈수록 좁아지는 건물은 층마다 줄인 윤곽 기둥을 땅부터 겹쳐 쌓아(계단 모양) 보이는 덩어리를 감싼다.
import { centroid, insetPolygon, orientedBox, polygonArea, scalePolygon, type RealBuilding, type XY } from "./realMap";

/** 벽 무늬(재질) 종류 */
export type Facade =
  | "apt"
  | "aptAlt"
  | "aptWarm"
  | "office"
  | "officeDark"
  | "hotel"
  | "shop"
  | "storefront"
  | "bigbox"
  | "school"
  | "civic"
  | "low"
  | "crown"
  | "posco"
  | "gtower"
  | "convensia";

/** 세로로 쌓는 기둥 한 칸: 윤곽, 아래·위 높이(m), 벽 무늬, 한 층 높이(창 무늬 반복), 지붕 덮개를 그릴지 */
export interface Tier {
  pts: XY[];
  z0: number;
  z1: number;
  facade: Facade;
  floorH: number;
  cap: boolean;
}
/** 대표 건물 */
export type Landmark = "posco" | "gtower" | "tribowl" | "convensia";
export interface Mass {
  tiers: Tier[];
  /** 대표 건물(화면이 따로 꾸민다) */
  landmark?: Landmark;
  /** 옥상 기계실 등 작은 덩어리(상자): [가운데 x, y, 가로, 세로, 회전(라디안), 아래 z, 위 z] */
  boxes: [number, number, number, number, number, number, number][];
  /** 충돌·시야 가림용 윤곽 × 높이(땅부터) */
  collide: { pts: XY[]; h: number }[];
}

/** 이름으로 고른 대표 건물(같은 이름의 다른 동은 OSM 번호로) */
const LANDMARK_BY_NAME: Record<string, Landmark> = {
  "포스코타워-송도": "posco",
  G타워: "gtower",
  트라이볼: "tribowl",
  송도컨벤시아: "convensia",
};
const BIGBOX = /롯데마트|costco|코스트코|이마트|홈플러스|롯데몰/i;

/** 포스코타워: 땅 윤곽에서 꼭대기(줄기 끝)까지 이만큼으로 가늘어진다 */
export const POSCO_TOP_SCALE = 0.62;
/** 포스코타워 줄기 높이 비율(그 위는 비스듬한 유리 왕관) */
export const POSCO_SHAFT = 0.94;

/** 결정적 작은 수(OSM 번호로 색·모양을 고른다) */
const pick = (id: number, n: number) => Math.abs(Math.imul(id ^ 0x5bd1e995, 2654435761) >>> 0) % n;

export function landmarkOf(b: RealBuilding): Landmark | undefined {
  return b.name ? LANDMARK_BY_NAME[b.name] : undefined;
}

export function massOf(b: RealBuilding): Mass {
  const h = b.h;
  const pts = b.pts;
  const area = Math.abs(polygonArea(pts));
  const lm = landmarkOf(b);
  const tiers: Tier[] = [];
  const boxes: Mass["boxes"] = [];
  const collide: Mass["collide"] = [];
  const full = (facade: Facade, floorH: number, z1 = h): Tier => ({ pts, z0: 0, z1, facade, floorH, cap: true });

  if (lm === "posco") {
    // 가늘어지는 유리탑: 화면은 매끈하게(realcity), 충돌은 계단(아래 칸 윤곽 = 그 칸 아래 높이의 크기)
    const shaft = h * POSCO_SHAFT;
    const c = centroid(pts);
    const scaleAt = (z: number) => 1 - (1 - POSCO_TOP_SCALE) * Math.min(1, z / shaft);
    const steps = [0, 0.3, 0.55, 0.75, 0.9].map((f) => f * h);
    steps.forEach((z0, i) => {
      const z1 = i + 1 < steps.length ? steps[i + 1] : h;
      collide.push({ pts: scalePolygon(pts, scaleAt(z0), c), h: z1 });
    });
    return { tiers, landmark: lm, boxes, collide };
  }
  if (lm === "gtower") {
    // 유리 업무동: 줄기는 윤곽 그대로, 꼭대기는 비스듬한 유리 지붕과 전망층(realcity)
    collide.push({ pts, h });
    return { tiers, landmark: lm, boxes, collide };
  }
  if (lm === "tribowl" || lm === "convensia") {
    collide.push({ pts, h });
    return { tiers, landmark: lm, boxes, collide };
  }

  const kind = b.kind;
  const big = area > 2500 && h <= 25;
  if (b.name && BIGBOX.test(b.name)) {
    // 대형마트: 낮고 넓은 상자, 창 없는 벽과 간판 띠, 옥상 실외기
    tiers.push(full("bigbox", Math.max(4, h)));
    roofUnits(b, pts, h, boxes, 6);
  } else if ((kind === "office" || kind === "hotel") && h >= 50) {
    // 고층 업무·호텔: 줄기 → 82%에서 들여 쌓기 → 꼭대기 왕관 띠, 옥상 기계실
    const set = Math.round(h * 0.82);
    const inner = insetPolygon(pts, Math.min(3, Math.sqrt(area) * 0.06));
    const fac: Facade = kind === "hotel" ? "hotel" : pick(b.id, 2) ? "office" : "officeDark";
    tiers.push({ pts, z0: 0, z1: set, facade: fac, floorH: 3.8, cap: true });
    tiers.push({ pts: inner, z0: set, z1: h - 4, facade: fac, floorH: 3.8, cap: false });
    tiers.push({ pts: inner, z0: h - 4, z1: h, facade: "crown", floorH: 4, cap: true });
    collide.push({ pts, h: set }, { pts: inner, h });
    roofUnits(b, inner, h, boxes, 1);
    return { tiers, boxes, collide };
  } else if (kind === "apt" && h >= 30) {
    // 고층 아파트: 발코니 띠 무늬, 꼭대기 장식 띠, 옥상 승강기 기계실
    const fac: Facade = (["apt", "aptAlt", "aptWarm"] as const)[pick(b.id, 3)];
    tiers.push({ pts, z0: 0, z1: h - 3, facade: fac, floorH: 3, cap: false });
    tiers.push({ pts, z0: h - 3, z1: h, facade: "crown", floorH: 3, cap: true });
    const ob = orientedBox(pts);
    const bw = Math.min(8, ob.len * 0.3);
    const bd = Math.min(6, ob.wid * 0.5);
    collide.push({ pts, h });
    if (pointInside(pts, ob.c)) {
      boxes.push([ob.c[0], ob.c[1], bw, bd, Math.atan2(ob.u[0], ob.u[1]), h, h + 4]);
      collide.push({ pts: boxPts(ob.c, ob.u, bw, bd), h: h + 4 });
    }
    return { tiers, boxes, collide };
  } else if (kind === "apt") {
    tiers.push(full((["apt", "aptAlt", "aptWarm"] as const)[pick(b.id, 3)], 3));
  } else if (kind === "office" || kind === "hotel") {
    tiers.push(full(kind === "hotel" ? "hotel" : "office", 3.8));
    roofUnits(b, pts, h, boxes, 1);
  } else if (kind === "shop" || kind === "retail" || (kind === "low" && b.type === "commercial")) {
    // 저층 상가: 1층 가게 유리·간판 띠, 위층 창
    if (h > 6) {
      tiers.push({ pts, z0: 0, z1: 4.5, facade: "storefront", floorH: 4.5, cap: false });
      tiers.push({ pts, z0: 4.5, z1: h, facade: big ? "bigbox" : "shop", floorH: 3.6, cap: true });
    } else tiers.push(full("storefront", Math.max(3, h)));
    roofUnits(b, pts, h, boxes, big ? 4 : 1);
  } else if (kind === "school") tiers.push(full("school", 3.6));
  else if (kind === "civic") tiers.push(full("civic", 4));
  else tiers.push(full("low", 3.2));
  collide.push({ pts, h });
  return { tiers, boxes, collide };
}

/** 윤곽 안의 작은 옥상 실외기·기계실(n개) */
function roofUnits(b: RealBuilding, pts: XY[], h: number, boxes: Mass["boxes"], n: number) {
  const ob = orientedBox(pts);
  if (ob.wid < 8) return;
  const rot = Math.atan2(ob.u[0], ob.u[1]);
  for (let k = 0; k < n; k++) {
    const f = n === 1 ? 0 : (k / (n - 1) - 0.5) * 0.6;
    const c: XY = [ob.c[0] + ob.u[0] * ob.len * f, ob.c[1] + ob.u[1] * ob.len * f];
    if (!pointInside(pts, c)) continue;
    const s = 2.5 + pick(b.id + k, 3);
    boxes.push([c[0], c[1], s, s * 0.7, rot, h, h + 1.6 + (k % 2) * 0.6]);
  }
}

function pointInside(pts: XY[], p: XY) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const q = pts[j];
    if (a[1] > p[1] !== q[1] > p[1] && p[0] < ((q[0] - a[0]) * (p[1] - a[1])) / (q[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** 가운데 c, 긴 축 u(단위), 가로(긴 축)·세로 → 네 꼭짓점(반시계) */
export function boxPts(c: XY, u: XY, len: number, wid: number): XY[] {
  const v: XY = [-u[1], u[0]];
  const hl = len / 2;
  const hw = wid / 2;
  return [
    [c[0] - u[0] * hl - v[0] * hw, c[1] - u[1] * hl - v[1] * hw],
    [c[0] + u[0] * hl - v[0] * hw, c[1] + u[1] * hl - v[1] * hw],
    [c[0] + u[0] * hl + v[0] * hw, c[1] + u[1] * hl + v[1] * hw],
    [c[0] - u[0] * hl + v[0] * hw, c[1] - u[1] * hl + v[1] * hw],
  ];
}
