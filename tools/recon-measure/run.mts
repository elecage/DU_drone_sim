// 빠른 정찰 데모 측정: 화면 없이 wasm 시뮬레이터와 데모 조종사(web/src/scenario/reconPilot.ts)를 시뮬레이터 시간으로 끝까지 날린다.
// App.tsx startReconPilot과 같은 순서로 잇는다: 자동 비행 구간이 바뀌면 그 구간의 카메라·발견 보고, 0.4초마다 정찰 상태,
// 판단 틱(기본 0.8초 = 헤드리스 브라우저에서 잰 간격), 보고 카드는 답을 다 하면 1.5초 뒤 닫힘. 실시간 브라우저 측정
// (web/e2e/measure/recon.measure.ts)보다 수십 배 빠르고 결정적이다(같은 설정이면 같은 결과).
// 먼저 wasm을 빌드한다(npm --prefix web run wasm). 사용(저장소 맨 위에서):
//   node --experimental-transform-types --no-warnings --import ./tools/recon-measure/reg.mjs tools/recon-measure/run.mts \
//     songdo-west 7 [틱초=0.8] [전략=new|old|JSON]
// 지역: songdo-west·songdo-east·downtown·residential·industrial·oldtown. 결과는 "RESULT {...}" 한 줄(App의 [recon-demo] 기록과 같은 형식 +
// 상황마다 가장 가까이 지난 거리). CAPS=1이면 자막도 찍는다.
import { readFileSync } from "node:fs";
const ROOT = new URL("../../", import.meta.url);
const at = (p: string) => new URL(p, ROOT);
const { initSync, WasmSim } = await import(at("web/src/wasm/sim_wasm.js").href);
initSync({ module: readFileSync(at("web/src/wasm/sim_wasm_bg.wasm")) });
const rules = readFileSync(at("rules/ts-1jong.json"), "utf8");
const base = JSON.parse(readFileSync(at("maps/recon-site.json"), "utf8"));
const airframe = readFileSync(at("web/public/airframes/quad-400mm.json"), "utf8");
const rp = await import(at("web/src/scenario/reconPilot.ts").href);
const sg = await import(at("web/src/scenario/songdoGen.ts").href);
const cg = await import(at("web/src/scenario/cityGen.ts").href);
const rm = await import(at("web/src/scenario/reconMeasure.ts").href);

const [area = "songdo-west", seedS = "7", tickS = "0.8", stratS = "new"] = process.argv.slice(2);
const seed = Number(seedS);
const TICK = Number(tickS);
const map = area.startsWith("songdo")
  ? sg.generateSongdo(base, seed, { must: [], area: area.split("-")[1] ?? "west" })
  : cg.generateCity(base, seed, { must: [], district: area });
// sim/protocol.ts STATE·RECON 번호
const S = { x: 1, y: 2, vx: 8, vy: 9, skidAlt: 11, headingDeg: 12, onGround: 13, demoT: 19, demoSegment: 20, crashed: 44 };
const ELAPSED = 14;
const sim = new WasmSim(airframe, map.start[0], map.start[1], 0);
sim.set_field(rules);
sim.recon_setup(JSON.stringify(map));
sim.reset(map.start[0], map.start[1], 0);
sim.recon_camera(35, 2, false);
sim.recon_night(false);

type Seg = { t0: number; duration: number; label: string; camera?: [number, number, number]; report?: boolean };
let segs: Seg[] | null = null;
let segIdx = -1;
let card: number | null = null;
let cardCloseAt = Infinity;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let stats: any = null;
let done = false;
let finishText = "";
let t = 0;
const captions: string[] = [];
const refresh = () => (stats = JSON.parse(sim.recon_stats()));
const pilot = new rp.ReconPilot(
  map,
  {
    fly: (ops: unknown[]) => {
      segs = JSON.parse(sim.start_auto(rules, JSON.stringify(ops)));
      segIdx = -1;
    },
    answer: (poi: number, q: number, c: number) => {
      if (sim.recon_answer(poi, q, c) === 0) refresh();
    },
    caption: (s: string) => captions.push(`${t.toFixed(1)} ${s}`),
    finish: (s: string) => {
      done = true;
      finishText = s;
    },
  },
  { observe: true, thermal: false, night: false, strategy: rp.strategyFrom(stratS) },
);
const STEP = 0.05;
let lastStats = -1;
let nextTick = 0.8;
let maxAlt = 0;
// 측정: 상황마다 드론이 가장 가까이 지난 거리와 그 임무 시각(놓친 까닭 ③ 가르기)
const nearest = new Map<number, { d: number; t: number }>();
const segAt = (st: Float64Array) => {
  if (!sim.demo_active() || !segs) return null;
  const g = segs[st[S.demoSegment]];
  const dt = st[S.demoT];
  return g && dt >= 0 && dt >= g.t0 - 0.1 && dt <= g.t0 + g.duration + 0.3 ? g : null;
};
while (!done && t < 40 * 60) {
  sim.step(Math.round(STEP * 1000));
  t += STEP;
  const st: Float64Array = sim.state();
  // 구간이 바뀌면 그 구간의 짐벌·줌·열화상, 보고 구간이면 발견 보고(App.tsx 구간 효과)
  const g = segAt(st);
  if (g && st[S.demoSegment] !== segIdx) {
    segIdx = st[S.demoSegment];
    if (g.camera) sim.recon_camera(g.camera[0], g.camera[1], g.camera[2] > 0.5);
    if (g.report) {
      const r = sim.recon_report();
      refresh();
      if (r >= 0) {
        card = r;
        cardCloseAt = Infinity;
      }
    }
  }
  // 보고 카드: 답을 다 하면 1.5초 뒤 닫힘
  if (card !== null && stats) {
    const a: unknown[] = stats.pois[card]?.answers ?? [];
    if (a.length && a.every((x) => x != null) && cardCloseAt === Infinity) cardCloseAt = t + 1.5;
    if (t >= cardCloseAt) {
      card = null;
      cardCloseAt = Infinity;
    }
  }
  const alt = Math.max(0, st[S.skidAlt]);
  const missionT = sim.recon_state()[ELAPSED];
  if (missionT > 60) maxAlt = Math.max(maxAlt, alt);
  if (t - lastStats > 0.4) {
    lastStats = t;
    refresh();
    map.pois.forEach((p: { pos: [number, number] }, k: number) => {
      const d = Math.hypot(p.pos[0] - st[S.x], p.pos[1] - st[S.y]);
      const m = nearest.get(k);
      if (!m || d < m.d) nearest.set(k, { d, t: missionT });
    });
  }
  if (t >= nextTick) {
    nextTick += TICK;
    pilot.tick({
      pos: [st[S.x], st[S.y], alt],
      heading: Math.round((st[S.headingDeg] + 360) % 360) % 360,
      onGround: st[S.onGround] > 0.5,
      crashed: st[S.crashed] > 0.5,
      seg: g?.label ?? null,
      segs,
      stats: rp.pilotView(stats),
      card,
      missionT,
      now: t,
    });
  }
}
refresh();
const plog = pilot.log({ stats: rp.pilotView(stats), missionT: sim.recon_state()[ELAPSED] });
const L = rm.reconDemoLog(map, stats, plog, maxAlt, (k: number) => nearest.get(k)?.t ?? null);
console.log(
  "RESULT " +
    JSON.stringify({
      area,
      seed,
      found: L.found,
      happened: L.happened,
      wp: L.waypoints,
      min: L.minutes,
      battery: L.battery,
      false: L.falseReports,
      landed: L.landed,
      below: L.belowReserve,
      pass: L.pass,
      maxAlt: L.maxAlt,
      crashed: finishText.includes("부딪혀"),
      done,
      tick: [L.tickMed, L.tickP90],
      strategy: L.strategy,
      inc: L.incidents.map((i: { k: number }) => ({ ...i, near: Math.round(nearest.get(i.k)?.d ?? -1) })),
    }),
);
if (process.env.CAPS) console.log(captions.join("\n"));
