// 정찰 임무 무작위 생성: seed로 건물·주차장·차량·옥상 시설·도로 차량·경로점을 새로 배치하고,
// 관심 지점 4곳(주차장·트럭·옥상·도로)의 식별 문제와 정답을 그 배치에서 계산한다(결정적: 같은 seed면 같은 임무).
// 배터리·식별 거리·관찰 시간 같은 운용 값은 기본 지도(maps/recon-site.json)를 따른다.
import type { ReconMap, ReconPoi } from "../scene/reconfield";

type Veh = ReconMap["vehicles"][number];
type Box = [number, number, number, number, number];

/** 작은 결정적 난수(mulberry32) */
function rng(seed: number) {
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
  };
}

const overlap = (a: [number, number, number, number], b: [number, number, number, number], gap: number) =>
  Math.abs(a[0] - b[0]) * 2 < a[2] + b[2] + 2 * gap && Math.abs(a[1] - b[1]) * 2 < a[3] + b[3] + 2 * gap;

/** 옥상 시설(식별 문제 보기 순서와 같게) */
export const ROOFTOP_KINDS = ["antenna", "tank", "solar", "helipad"] as const;
const ROOFTOP_NAME = ["안테나", "물탱크", "태양광 패널", "헬기 착륙장"];
const BED_COLORS = ["blue", "green", "yellow", "white"] as const;
const BED_NAME = ["파랑", "초록", "노랑", "흰색"];
const ROAD_KINDS = ["car", "truck", "bus"] as const;
const ROAD_NAME = ["승용차", "트럭", "버스", "오토바이"];

export function generateRecon(base: ReconMap, seed: number): ReconMap {
  const r = rng(seed);
  // 도로: 출발점에서 북쪽으로 곧게, 북쪽 끝에서 동서로 가로지르는 도로
  const roadY = Math.round(r.range(92, 110));
  const roads: [number, number][][] = [
    [
      [-60, roadY],
      [60, roadY],
    ],
    [
      [0, -5],
      [0, roadY],
    ],
  ];
  // 주차장: 도로 왼쪽 또는 오른쪽(16×12)
  const lotSide = r.f() < 0.5 ? -1 : 1;
  const lot: [number, number, number, number] = [
    Math.round(lotSide * r.range(13, 24)),
    Math.round(r.range(38, 58)),
    16,
    12,
  ];
  // 건물 3~4채: 도로(±7m)·주차장·출발점과 떨어지게
  const n = r.int(3, 4);
  const buildings: Box[] = [];
  for (let tries = 0; buildings.length < n && tries < 400; tries++) {
    const w = Math.round(r.range(8, 20));
    const d = Math.round(r.range(8, 13));
    const x = Math.round(r.range(-50, 50));
    const y = Math.round(r.range(35, roadY - 12));
    const rect: [number, number, number, number] = [x, y, w, d];
    if (Math.abs(x) * 2 < w + 14) continue;
    if (overlap(rect, lot, 5)) continue;
    if (buildings.some((b) => overlap(rect, [b[0], b[1], b[2], b[3]], 6))) continue;
    buildings.push([x, y, w, d, Math.round(r.range(5, 13))]);
  }
  // 가장 큰 건물은 창고(트럭이 앞에), 다른 한 채는 옥상 시설
  const byArea = [...buildings].sort((a, b) => b[2] * b[3] - a[2] * a[3]);
  const store = byArea[0];
  const roofB = byArea.find((b) => b !== store) ?? store;
  // 주차장 차량: 두 줄 4칸 중 5~7칸, 빨간 차는 0~3대
  const vehicles: Veh[] = [];
  const slots: [number, number, number][] = [];
  for (const [row, hd] of [
    [-3, 0],
    [3, 180],
  ] as const)
    for (let k = 0; k < 4; k++) slots.push([lot[0] - 4.5 + k * 3, lot[1] + row, hd]);
  const filled = slots.filter(() => r.f() < 0.75);
  const reds = Math.min(3, r.int(0, 3), filled.length);
  const others = ["white", "black", "blue"];
  filled.forEach(([x, y, heading], i) =>
    vehicles.push({ x, y, heading, kind: "car", color: i < reds ? "red" : r.pick(others) }),
  );
  // 빨간 차가 앞쪽에만 몰리지 않게 섞는다(색만)
  for (let i = vehicles.length - 1; i > 0; i--) {
    const j = Math.floor(r.f() * (i + 1));
    [vehicles[i].color, vehicles[j].color] = [vehicles[j].color, vehicles[i].color];
  }
  // 창고 앞 트럭(짐칸 색이 정답)
  const bed = r.int(0, 3);
  const truck: Veh = {
    x: store[0] + Math.round(r.range(-store[2] / 4, store[2] / 4)),
    y: store[1] - store[3] / 2 - 3,
    heading: 90,
    kind: "truck",
    color: BED_COLORS[bed],
  };
  vehicles.push(truck);
  // 도로 차량(종류가 정답, 오토바이는 보기만)
  const roadKind = r.int(0, 2);
  const rx = Math.round(lotSide * -1 * r.range(18, 45));
  vehicles.push({
    x: rx,
    y: roadY,
    heading: 90,
    kind: ROAD_KINDS[roadKind],
    color: r.pick(["yellow", "white", "blue"]),
  });
  // 다른 차 한 대(방해)
  vehicles.push({ x: -rx * 0.6, y: roadY + 2, heading: 270, kind: "car", color: r.pick(["red", "white", "black"]) });
  // 옥상 시설
  const roof = r.int(0, 3);
  const rooftop = [{ x: roofB[0], y: roofB[1], kind: ROOFTOP_KINDS[roof] }];
  const pois: ReconPoi[] = [
    {
      id: "parking",
      name: "주차장",
      pos: [lot[0], lot[1]],
      question: "주차장에 있는 빨간 차는 몇 대인가요?",
      options: ["없음", "1대", "2대", "3대"],
      answer: reds,
    },
    {
      id: "truck",
      name: "창고 앞 트럭",
      pos: [truck.x, truck.y],
      question: "창고 앞 트럭의 짐칸은 무슨 색인가요?",
      options: BED_NAME,
      answer: bed,
    },
    {
      id: "roof",
      name: "옥상",
      pos: [roofB[0], roofB[1]],
      question: "이 건물 옥상에 있는 것은 무엇인가요?",
      options: ROOFTOP_NAME,
      answer: roof,
    },
    {
      id: "road",
      name: "북쪽 도로",
      pos: [rx, roadY],
      question: "북쪽 도로에 서 있는 차량은 무엇인가요?",
      options: ROAD_NAME,
      answer: roadKind,
    },
  ];
  // 경로점: 관심 지점마다 하나(출발점 쪽으로 12m), 출발점에서 가까운 것부터 한 바퀴 돌게 각도 순
  const cx = pois.reduce((s, p) => s + p.pos[0], 0) / pois.length;
  const cy = pois.reduce((s, p) => s + p.pos[1], 0) / pois.length;
  const ang = (p: ReconPoi) => Math.atan2(p.pos[1] - cy, p.pos[0] - cx);
  const order = [...pois].sort((a, b) => ang(a) - ang(b));
  const first = order.reduce(
    (bi, p, i) => (Math.hypot(p.pos[0], p.pos[1]) < Math.hypot(order[bi].pos[0], order[bi].pos[1]) ? i : bi),
    0,
  );
  const loop = [...order.slice(first), ...order.slice(0, first)];
  const tallest = Math.max(...buildings.map((b) => b[4]));
  const waypoints = loop.map((p): [number, number, number] => {
    const d = Math.hypot(p.pos[0], p.pos[1] + 2) || 1;
    const k = Math.max(0, d - 12) / d;
    return [Math.round(p.pos[0] * k), Math.round((p.pos[1] + 2) * k - 2), Math.max(20, tallest + 10)];
  });
  return {
    ...base,
    id: `${base.id}-${seed}`,
    title: `${base.title} · 무작위 임무`,
    waypoints,
    buildings,
    pois,
    vehicles,
    rooftop,
    roads,
    lots: [lot],
  };
}
