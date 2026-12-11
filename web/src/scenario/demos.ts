// 수색·정찰 데모 동작 만들기(수업 데모 형식, crates/sim-core/src/course.rs DemoOp).
// 회차 데모의 표시({op: "search_demo"}·{op: "recon_demo"})를 지금 지도·실종자 자리로 풀어 쓴다.
import { abLines, autoOps, planFields, type PlanLine } from "../spray/plan";
import { patternPoints } from "../search/pattern";
import type { SearchMap } from "../scene/searchfield";
import { floorAt, type ReconMap } from "../scene/reconfield";

type Op = Record<string, unknown>;
type XY = [number, number];

/** 수색 데모 높이(m): 평지에서는 나무(최고 8m) 위 12m. 지형이 있으면 지면·나무 꼭대기보다 이만큼 위 */
const SEARCH_ALT = 12;
const CLEARANCE = 7;

/** 지형 위 장애물 꼭대기 높이(지면 또는 근처 나무 꼭대기) */
export type TopAt = (x: number, y: number) => number;
/** 평행 탐색 줄 간격(m): 12m 높이에서 70° 숙인 카메라가 알아볼 수 있게 덮는 폭보다 조금 좁게 */
const LEG_SPACING = 20;

export interface SearchDemoOptions {
  /** 지형이 있으면: 지면·나무 꼭대기 높이, 지면(물이면 수면) 높이 */
  top?: TopAt;
  ground?: (x: number, y: number) => number;
  /** 평행 탐색 줄 수(0 = 하지 않음, 큰 수 = 구역 전체) */
  legs: number;
  /** 보고할 실종자 수(앞에서부터) */
  reports: number;
  thermal?: boolean;
  /** 탐색 패턴 안내를 따라 날기(평행 대신): 확장 사각형·섹터 */
  pattern?: "square" | "sector";
  /** 발견 보고한 실종자에게 구조 물품 투하 */
  drop?: boolean;
  /** 바람(ENU 속도 m/s): 투하할 때 바람 위쪽으로 비켜 선다 */
  wind?: XY;
}

/** 구조 물품(1kg)이 높이 h에서 떨어지며 바람에 밀리는 거리(ENU m) — sim-core search.rs drop과 같은 항력(k = 0.015) */
export function kitDrift(h: number, wind: XY): XY {
  const k = 0.015;
  let [x, y, z] = [0, 0, Math.max(0, h)];
  let [vx, vy, vz] = [0, 0, 0];
  const dt = 0.01;
  for (let i = 0; i < 3000 && z > 0; i++) {
    const rx = vx - wind[0];
    const ry = vy - wind[1];
    const rl = Math.hypot(rx, ry, vz);
    vx += -k * rl * rx * dt;
    vy += -k * rl * ry * dt;
    vz += (-9.81 - k * rl * vz) * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
  }
  return [x, y];
}

/** 수색 데모: 이륙 → 평행 탐색(사다리) → 실종자마다 10m 앞에서 짐벌을 맞추고 발견 보고 → 귀환·착륙 */
export function searchDemoOps(map: SearchMap, targets: XY[], o: SearchDemoOptions): Op[] {
  const xs = map.area.map((p) => p[0]);
  const ys = map.area.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // 높이: 지형이 있으면 지나는 길에서 가장 높은 장애물(지면·나무) 위 CLEARANCE m(기압 고도)
  const top = o.top;
  const altOver = (pts: [number, number][]) =>
    top ? Math.max(SEARCH_ALT, ...pts.map(([x, y]) => top(x, y) + CLEARANCE)) : SEARCH_ALT;
  const along = (a: [number, number], b: [number, number]) => {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    return Array.from(
      { length: n + 1 },
      (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n] as [number, number],
    );
  };
  let here: [number, number, number] = [map.start[0], map.start[1], 0];
  const alt0 = altOver(along(map.start, [map.start[0], map.start[1] + 15]));
  const ops: Op[] = [
    { op: "start", xy: map.start, heading: 0 },
    { op: "takeoff", alt: alt0, label: `${top ? "나무·지형" : "나무"} 위 ${Math.round(alt0)}m까지 상승` },
    { op: "camera", pitch: 70, zoom: 1, thermal: !!o.thermal },
  ];
  here = [map.start[0], map.start[1], alt0];
  const fly = (to: [number, number], label: string, speed = 5) => {
    // 오를 곳은 먼저 오르고 가고, 내릴 곳은 가서 내린다(장애물 위로만 지나게)
    const z = altOver(along([here[0], here[1]], to));
    if (z > here[2] + 0.5) ops.push({ op: "alt", z, label: "지형·나무 위로 상승" });
    ops.push({ op: "fly", to: [to[0], to[1], Math.max(z, here[2])], speed, label });
    here = [to[0], to[1], Math.max(z, here[2])];
    const zEnd = altOver(along(to, to));
    if (zEnd < here[2] - 3) {
      ops.push({ op: "alt", z: zEnd, label: "알맞은 높이로" });
      here[2] = zEnd;
    }
  };
  const lines: number[] = [];
  for (let x = x0 + LEG_SPACING / 2; x < x1; x += LEG_SPACING) lines.push(x);
  // 줄은 15m씩 나눠 그 구간 지형·나무 위 일정한 높이로 난다(비탈에서 너무 높이 뜨지 않게: 실제 수색의 지형 추종)
  const legPieces = (a: XY, b: XY, label: string) => {
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 15));
    for (let k = 1; k <= n; k++)
      fly([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], top ? `${label} — 지형을 따라` : label);
  };
  lines.slice(0, Math.max(0, o.legs)).forEach((x, i) => {
    const [a, b] = i % 2 === 0 ? [y0 + 3, y1 - 3] : [y1 - 3, y0 + 3];
    fly([x, a], `${i + 1}번째 줄 시작점으로`);
    legPieces([x, a], [x, b], `${i + 1}번째 줄 탐색(카메라 70° 아래)`);
  });
  // 탐색 패턴(확장 사각형·섹터): 마지막으로 본 자리(첫 실종자 근처)를 시작점으로
  if (o.pattern && targets[0]) {
    const s = 20;
    const c: XY = [targets[0][0] + 15, targets[0][1] - 10];
    const pts = patternPoints(o.pattern, c, { x0, x1, y0, y1 }, s).slice(0, 9);
    pts.forEach((p, i) =>
      i === 0
        ? fly(p, "패턴 시작점(마지막으로 본 자리)으로")
        : legPieces(here as unknown as XY, p, `탐색 패턴 ${i}/${pts.length - 1}`),
    );
  }
  targets.slice(0, Math.max(0, o.reports)).forEach((t, i) => {
    // 실종자 바로 남쪽 위로 가서 기수를 북쪽(실종자)으로, 짐벌을 거의 수직으로(비스듬하면 조준선이 나무 수관에 먼저 걸린다)
    const d = top ? 1.5 : 10;
    fly([t[0], t[1] - d - 1], `${i + 1}번째 실종자 쪽으로`);
    fly([t[0], t[1] - d], "기수를 실종자에게", 1);
    const tz = o.ground ? o.ground(t[0], t[1]) + 0.3 : 0;
    const pitch = Math.round((Math.atan2(here[2] + 0.2 - tz, d) * 180) / Math.PI);
    ops.push({ op: "camera", pitch, zoom: 2, thermal: !!o.thermal });
    ops.push({ op: "hover", s: 2, label: "화면 가운데 조준선에 실종자를 맞춤" });
    ops.push({ op: "report", label: "📍 발견 보고" });
    if (o.drop) {
      // 바람에 밀리는 만큼 바람 위쪽으로 비켜 서서 떨어뜨린다(실종자 머리 위가 아니라 1.5m 옆에 닿게).
      // 그 자리로 옮기면 높이가 바뀔 수 있어 한 번 옮긴 뒤 그 높이로 다시 잰다
      const tz2 = o.ground ? o.ground(t[0], t[1]) : 0;
      const spot = (h: number): XY => {
        const [dx, dy] = kitDrift(h - tz2, o.wind ?? [0, 0]);
        return [t[0] - dx + 1.5, t[1] - dy];
      };
      const probe = spot(here[2]);
      const m = Math.round(Math.hypot(probe[0] - 1.5 - t[0], probe[1] - t[1]) * 10) / 10;
      fly(probe, m >= 1 ? `바람 위쪽 ${m}m로(바람에 밀려 실종자 옆에 떨어지게)` : "실종자 옆 1.5m 위로", 1);
      const fixed = spot(here[2]);
      if (Math.hypot(fixed[0] - probe[0], fixed[1] - probe[1]) > 0.3) fly(fixed, "투하 높이에 맞춰 자리 고침", 1);
      ops.push({ op: "hover", s: 1, label: "멈춰서 투하 지점 확인" });
      ops.push({ op: "drop", label: "📦 구조 물품 투하" });
    }
    ops.push({ op: "camera", pitch: 70, zoom: 1, thermal: !!o.thermal });
  });
  fly([map.start[0], map.start[1]], "출발점 상공으로 귀환");
  ops.push({ op: "land", label: "착륙" });
  return ops;
}

export interface ReconDemoOptions {
  /** 관심 지점을 짐벌·줌으로 관찰할지 */
  observe: boolean;
  /** 열화상으로(야간 정찰) */
  thermal?: boolean;
  /** 선회 감시: 처음 찾은 상황 둘레를 반지름 25m로 한 바퀴 돌며 카메라로 중심을 본다 */
  orbit?: boolean;
  /** 도주 차량 추적: 도주 차량이 도는 길 위로 가서 지나가길 기다렸다가 따라간다 */
  chase?: boolean;
}

/** 정찰 데모: 이륙 → 순찰 경로점 순서대로 → (관찰) 가까운 상황마다 바로 위로 가서 짐벌을 내리고 줌을 맞춰 조준점 보고
 * → 늦게 일어나는 상황은 순찰을 마친 뒤 가 본다 → 귀환·착륙(데모는 상황 자리를 알고 난다) */
export function reconDemoOps(map: ReconMap, o: ReconDemoOptions): Op[] {
  // 선회·추적·귀환은 시가지를 가로질러 날므로 가장 높은 건물 + 10m(경로점 높이는 그 교차로 둘레만 본 것)
  const tallest = Math.max(0, ...map.buildings.map((b) => b[4]));
  const alt = Math.max(map.waypoints[0][2], Math.ceil(tallest + 10));
  const zoomFor = (dist: number) => [1, 2, 4].find((z) => map.detect_range_m * z >= dist * 1.1) ?? 4;
  // 이착륙장 바닥(경찰서 옥상이면 옥상 높이)
  const floor = floorAt(map.buildings, map.start[0], map.start[1], map.footprints);
  const ops: Op[] = [
    { op: "start", xy: map.start, heading: 0, z: floor },
    { op: "takeoff", alt, label: `순찰 고도 ${alt}m까지 상승(건물보다 높이)` },
    { op: "camera", pitch: 45, zoom: 1, thermal: !!o.thermal },
  ];
  const th = !!o.thermal;
  // 선회 감시: 처음부터 있는 첫 상황 둘레를 돈다(실제 선회는 O 키 — 데모는 같은 원을 따라 난다)
  if (o.orbit) {
    const p = map.pois.find((q) => !(q.t_start ?? 0) && !q.path) ?? map.pois[0];
    const R = 25;
    const pitch = Math.round((Math.atan2(alt - (p.h ?? 1), R) * 180) / Math.PI);
    ops.push({ op: "fly", to: [p.pos[0], p.pos[1] - R, alt], speed: 5, label: "상황에서 25m 떨어진 곳으로" });
    ops.push({ op: "camera", pitch, zoom: zoomFor(Math.hypot(alt - (p.h ?? 1), R)), thermal: th });
    for (let k = 1; k <= 12; k++) {
      const a = -Math.PI / 2 + (k * Math.PI * 2) / 12;
      ops.push({
        op: "fly",
        to: [p.pos[0] + Math.cos(a) * R, p.pos[1] + Math.sin(a) * R, alt],
        speed: 3,
        label: `선회(O): 기수·카메라는 중심 — ${k}/12`,
        face: false,
      });
      ops.push({ op: "yaw", deg: (Math.atan2(-Math.cos(a), -Math.sin(a)) * 180) / Math.PI, label: "중심을 봄" });
    }
    ops.push({ op: "report", label: "🎯 발견 보고(F)" });
  }
  // 도주 차량 추적: 차가 도는 길 모퉁이 위에서 기다렸다가 다음 모퉁이로 따라간다
  if (o.chase) {
    const p = map.pois.find((q) => q.path?.length);
    if (p?.path) {
      const path = p.path;
      ops.push({ op: "fly", to: [path[0][0], path[0][1], alt], speed: 5, label: "도주 차량이 도는 길 모퉁이 위로" });
      ops.push({ op: "camera", pitch: 80, zoom: zoomFor(alt), thermal: th });
      ops.push({ op: "hover", s: 4, label: "지나가는 차를 찾음" });
      path.slice(1).forEach((c, i) =>
        ops.push({
          op: "fly",
          to: [c[0], c[1], alt],
          speed: 6,
          label: `길을 따라 쫓아감(${i + 1}/${path.length - 1})`,
        }),
      );
    }
  }
  const visit = (p: ReconMap["pois"][number], from: [number, number, number], label: string) => {
    const dx = p.pos[0] - from[0];
    const dy = p.pos[1] - from[1];
    const d = Math.max(1, Math.hypot(dx, dy));
    // 상황 1m 앞(바로 위)에서 내려다본다: 시가지는 건물이 붙어 있어 비스듬히 보면 가린다
    const back = Math.min(1, d);
    const at: [number, number, number] = [p.pos[0] - (dx / d) * back, p.pos[1] - (dy / d) * back, from[2]];
    ops.push({ op: "fly", to: at, speed: 4, label });
    const h = at[2] + 0.2 - (p.h ?? 1);
    const pitch = Math.round((Math.atan2(h, back) * 180) / Math.PI);
    const zoom = [1, 2, 4].find((z) => map.detect_range_m * z >= Math.hypot(h, back) * 1.1) ?? 4;
    ops.push({ op: "camera", pitch, zoom, thermal: th });
    ops.push({ op: "hover", s: 2, label: `조준점을 상황에 맞춤(짐벌 ${pitch}°·줌 ${zoom}×)` });
    ops.push({ op: "report", label: "🎯 발견 보고(F)" });
    ops.push({ op: "hover", s: 2, label: "보고 카드의 문항을 보고 답함" });
    ops.push({ op: "camera", pitch: 45, zoom: 1, thermal: th });
  };
  // 처음부터 있는 상황은 가장 가까운 순찰 경로점에서 들르고, 늦게 일어나는 상황은 순찰 뒤에
  const near = map.pois.map((p) => {
    let best = 0;
    map.waypoints.forEach((w, i) => {
      const b = map.waypoints[best];
      if (Math.hypot(w[0] - p.pos[0], w[1] - p.pos[1]) < Math.hypot(b[0] - p.pos[0], b[1] - p.pos[1])) best = i;
    });
    return best;
  });
  // 선회·추적 회차는 그 기술만 보여 준다(순찰 경로점은 다른 회차에서)
  const patrol = o.orbit || o.chase ? [] : map.waypoints;
  patrol.forEach((w, i) => {
    ops.push({ op: "fly", to: w, speed: 5, label: `순찰 경로점 ${i + 1}` });
    if (!o.observe) return;
    map.pois.forEach((p, k) => {
      if (near[k] === i && !(p.t_start ?? 0) && !p.path) visit(p, w, "상황 발견 — 바로 위로");
    });
  });
  const last = map.waypoints[map.waypoints.length - 1];
  if (o.observe)
    map.pois.forEach((p) => {
      if ((p.t_start ?? 0) && !p.path) visit(p, last, "순찰 중에 새로 일어난 상황을 확인하러");
    });
  // 귀환: 제자리에서 시가지 건물보다 높이 올라간 뒤 곧장 출발점 상공으로
  ops.push({ op: "alt", z: alt, label: "귀환 고도(가장 높은 건물 + 10m)" });
  ops.push({ op: "fly", to: [map.start[0], map.start[1], alt], speed: 5, label: "출발점 상공으로 귀환" });
  ops.push({ op: "land", label: "출발점에 착륙", z: floor });
  return ops;
}

/** 방제 심화 데모의 논·기본 계획 값 */
export interface AutoDemoCtx {
  field: XY[];
  /** 모든 필지(다랑이는 단마다)와 살포 제외 구역 */
  fields?: XY[][];
  exclude?: XY[][];
  cropH: number;
  pad: XY;
  swath: number;
  height: number;
  speed: number;
  /** 지면 높이(지형이 있으면), 안전 고도 */
  ground?: (x: number, y: number) => number;
  safeAlt?: number;
}

/**
 * 방제 심화 데모의 기본 계획 줄.
 * A-B: 서쪽 줄 양끝(경계에서 살포폭 절반 안쪽)을 A·B로, 오른쪽(동쪽)으로 옮기며 왕복.
 * 필지 자동: 모든 필지(다랑이는 단마다, dir "ew"면 등고선 따라 동서), 살포 제외 구역은 비움.
 */
export function autoDemoLines(op: { kind?: unknown; dir?: unknown; lines?: unknown }, a: AutoDemoCtx): PlanLine[] {
  const b = a.field;
  const xs = b.map((p) => p[0]);
  const ys = b.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const plan = {
    dir: (op.dir === "ew" ? "ew" : "ns") as "ns" | "ew",
    spacing: a.swath,
    margin: 0,
    from: "low" as const,
    speed: a.speed,
    height: a.height,
  };
  return op.kind === "ab"
    ? abLines([x0 + a.swath / 2, y0], [x0 + a.swath / 2, y1], a.swath, Number(op.lines ?? 10), 1)
    : a.fields && a.fields.length > 1
      ? planFields(a.fields, plan, a.exclude ?? [])
      : planFields([b], plan, a.exclude ?? []);
}

/** 회차 데모의 표시를 풀어 쓴다(표시가 없으면 그대로) */
export function expandDemo(
  demo: unknown[],
  ctx: {
    search?: {
      map: SearchMap;
      targets: XY[];
      top?: TopAt;
      ground?: (x: number, y: number) => number;
      /** 바람(ENU 속도 m/s) */
      wind?: XY;
    };
    recon?: ReconMap;
    /** 방제 심화: 기본 계획으로 자동 비행(논, 이착륙장에서 이륙) */
    auto?: AutoDemoCtx;
  },
): unknown[] {
  return demo.flatMap((raw) => {
    const op = raw as Op;
    if (op.op === "search_demo" && ctx.search)
      return searchDemoOps(ctx.search.map, ctx.search.targets, {
        legs: Number(op.legs ?? 0),
        reports: Number(op.reports ?? 0),
        thermal: !!op.thermal,
        pattern: op.pattern === "square" || op.pattern === "sector" ? op.pattern : undefined,
        drop: !!op.drop,
        wind: ctx.search.wind,
        top: ctx.search.top,
        ground: ctx.search.ground,
      });
    // 정찰 이착륙장(경찰서 옥상): {start|land, at: "recon_pad"}, {takeoff, above_pad: m}
    if (ctx.recon && (op.at === "recon_pad" || op.above_pad !== undefined)) {
      const [x, y] = ctx.recon.start;
      const floor = floorAt(ctx.recon.buildings, x, y, ctx.recon.footprints);
      if (op.op === "start") return [{ op: "start", xy: [x, y], heading: op.heading ?? 0, z: floor }];
      if (op.op === "land") return [{ op: "land", label: op.label, z: floor }];
      if (op.op === "takeoff") return [{ op: "takeoff", label: op.label, alt: floor + Number(op.above_pad) }];
    }
    if (op.op === "recon_demo" && ctx.recon)
      return reconDemoOps(ctx.recon, {
        observe: op.observe !== false,
        thermal: !!op.thermal,
        orbit: !!op.orbit,
        chase: !!op.chase,
      });
    if (op.op === "auto_demo" && ctx.auto) {
      const a = ctx.auto;
      const ground = a.ground ?? (() => 0);
      const z = (x: number, y: number) => ground(x, y) + a.cropH + a.height;
      const lines = autoDemoLines(op, a);
      const safe = Math.max(a.safeAlt ?? 0, z(a.pad[0], a.pad[1]));
      return autoOps({ x: a.pad[0], y: a.pad[1], alt: 0, heading: 0 }, lines, a.speed, z, a.pad, safe, a.exclude ?? []);
    }
    return [raw];
  });
}
