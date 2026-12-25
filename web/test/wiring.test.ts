// 배선 판정 단위 시험: node --experimental-strip-types --test test/
// (펌웨어별 모터 순서는 ArduPilot AP_MotorsMatrix·PX4 airframes·Betaflight mixer_init 표와 같아야 한다)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  judgeAgriPower,
  judgeGpsPort,
  judgePdbPower,
  judgePmPort,
  judgeRxPads,
  judgeRxPort,
  judgeSignal,
  motorOrder,
  planFor,
  posName,
  spinsCw,
  type Plan,
  agriCircuit,
  judgePlumb,
  type HosePort,
} from "../src/build/wiring.ts";

const build = (cls: "fpv5" | "mid" | "agri", over: Record<string, unknown> = {}, rotors = 4) =>
  ({
    id: "t",
    name: "t",
    class: cls,
    spec: {},
    canFly: true,
    summary: "",
    savedAt: "",
    airframe: {
      rotors: { count: rotors, first_motor_cw: false },
      build: {
        escType: cls === "fpv5" ? "4in1" : cls === "agri" ? "integrated" : "single",
        fcBoard: cls === "fpv5" ? "stack" : cls === "agri" ? "box" : "pixhawk",
        ...over,
      },
    },
  }) as unknown as Parameters<typeof planFor>[0];

const names = (p: Plan) => p.order.map((i) => posName(p.rotors, i));

test("ArduPilot·PX4 쿼드 X: 1 앞오른쪽 2 뒤왼쪽 3 앞왼쪽 4 뒤오른쪽, 앞오른쪽 반시계", () => {
  const p = planFor(build("mid"));
  assert.equal(p.fw, "ardupilot");
  assert.deepEqual(names(p), ["앞 오른쪽", "뒤 왼쪽", "앞 왼쪽", "뒤 오른쪽"]);
  // CCW · CCW · CW · CW
  assert.deepEqual(
    p.order.map((i) => spinsCw(i, p.firstCw)),
    [false, false, true, true],
  );
});

test("Betaflight 쿼드 X: M1 뒤오른쪽(시계) M2 앞오른쪽 M3 뒤왼쪽 M4 앞왼쪽", () => {
  const p = planFor(build("fpv5"));
  assert.equal(p.fw, "betaflight");
  assert.deepEqual(names(p), ["뒤 오른쪽", "앞 오른쪽", "뒤 왼쪽", "앞 왼쪽"]);
  assert.deepEqual(
    p.order.map((i) => spinsCw(i, p.firstCw)),
    [true, false, false, true],
  );
});

test("ArduPilot 헥사 X: 1 오른쪽 CW · 2 왼쪽 CCW · 3 앞왼쪽 CW · 4 뒤오른쪽 CCW · 5 앞오른쪽 CCW · 6 뒤왼쪽 CW", () => {
  const order = motorOrder("ardupilot", 6);
  assert.deepEqual(
    order.map((i) => posName(6, i)),
    ["오른쪽", "왼쪽", "앞 왼쪽", "뒤 오른쪽", "앞 오른쪽", "뒤 왼쪽"],
  );
  assert.deepEqual(
    order.map((i) => spinsCw(i, false)),
    [true, false, true, false, false, true],
  );
});

test("신호선: 번호대로면 결함 없음, 엇갈리면 motor_map(어느 모터가 어디에), 뒤집으면 그 모터 신호 없음", () => {
  const p = planFor(build("mid"));
  const right = Object.fromEntries(p.order.map((i, k) => [i, { out: k }]));
  assert.deepEqual(judgeSignal(p, right).faults, []);
  // 뒤 왼쪽(자리 2)을 MAIN 4에, 뒤 오른쪽(자리 1)을 MAIN 2에
  const swapped = { ...right, 2: { out: 3 }, 1: { out: 1 } };
  const f = judgeSignal(p, swapped).faults;
  assert.equal(f.length, 1);
  assert.equal(f[0].kind, "motor_map");
  if (f[0].kind === "motor_map") {
    // 비행제어기가 뒤 오른쪽(자리 1)이라 보는 MAIN 4에는 뒤 왼쪽(자리 2)이
    assert.equal(f[0].map[1], 2);
    assert.equal(f[0].map[2], 1);
    assert.match(f[0].why ?? "", /뒤 왼쪽 모터를 MAIN 4에/);
  }
  const flipped = judgeSignal(p, { ...right, 0: { out: 0, flip: true } }).faults;
  assert.deepEqual(
    flipped.map((x) => x.kind),
    ["esc_no_sig"],
  );
  const aux = judgeSignal(p, { ...right, 3: { out: 2, rail: "aux" } }).faults;
  assert.ok(aux.some((x) => x.kind === "esc_no_sig"));
});

test("BEC 있는 변속기: 빨강 선을 둘 이상 남기면 bec_parallel", () => {
  const p = planFor(build("mid", { wiring: { escBec: true } }));
  const leads = Object.fromEntries(p.order.map((i, k) => [i, { out: k, red: k < 2 }]));
  assert.ok(judgeSignal(p, leads).faults.some((f) => f.kind === "bec_parallel"));
  const one = Object.fromEntries(p.order.map((i, k) => [i, { out: k, red: k === 0 }]));
  assert.ok(!judgeSignal(p, one).faults.some((f) => f.kind === "bec_parallel"));
});

test("FPV 수신기: CRSF는 TX→R, SBUS는 F4면 반전기 필요, H7이면 필요 없음, 9V는 탐", () => {
  const h7 = planFor(build("fpv5", { wiring: { fcMcu: "STM32H743", rxMaxV: 5.5 } }));
  const f4 = planFor(build("fpv5", { wiring: { fcMcu: "STM32F405", rxMaxV: 5.5 } }));
  const ok = { GND: "G", "5V": "5V", TX: "R2", RX: "T2" } as const;
  assert.deepEqual(judgeRxPads(h7, "crsf", ok, false).faults, []);
  assert.equal(judgeRxPads(h7, "crsf", { ...ok, TX: "T2", RX: "R2" }, false).faults[0].kind, "rx_swap");
  assert.equal(judgeRxPads(h7, "crsf", { ...ok, "5V": "9V" }, false).faults[0].kind, "rx_burn");
  const sbus = { GND: "G", "5V": "5V", SBUS: "R1" } as const;
  assert.deepEqual(judgeRxPads(h7, "sbus", sbus, false).faults, []);
  assert.equal(judgeRxPads(f4, "sbus", sbus, false).faults[0].kind, "rx_port");
  assert.deepEqual(judgeRxPads(f4, "sbus", sbus, true).faults, []);
});

test("Pixhawk 수신기: SBUS는 RC IN, CRSF는 TELEM(RC IN 안 됨), PWM은 PPM 인코더 순서대로", () => {
  const p = planFor(build("mid"));
  assert.deepEqual(judgeRxPort(p, { mode: "sbus", port: "RCIN" }).faults, []);
  assert.equal(judgeRxPort(p, { mode: "crsf", port: "RCIN" }).faults[0].kind, "rx_port");
  const pins = { GND: "GND", "5V": "5V(출력)", TX: "RX", RX: "TX" };
  assert.deepEqual(judgeRxPort(p, { mode: "crsf", port: "TELEM2", pins }).faults, []);
  assert.equal(judgeRxPort(p, { mode: "pwm", port: "RCIN", encoder: false }).faults[0].kind, "rx_port");
  assert.deepEqual(judgeRxPort(p, { mode: "pwm", port: "RCIN", encoder: true, chans: [0, 1, 2, 3] }).faults, []);
  assert.equal(
    judgeRxPort(p, { mode: "pwm", port: "RCIN", encoder: true, chans: [1, 0, 2, 3] }).faults[0].kind,
    "rx_chmap",
  );
});

test("Pixhawk 전원·GPS 포트: POWER1만 전원, TELEM은 꽂혀도 아님, 10핀은 GPS1", () => {
  assert.deepEqual(judgePmPort("POWER1", null).faults, []);
  assert.equal(judgePmPort("TELEM1", null).faults[0].kind, "fc_unpowered");
  assert.equal(judgePmPort(null, "bec").faults[0].kind, "fc_unpowered");
  const p = planFor(build("mid", { wiring: { gpsPlug: "gh6" } }));
  assert.deepEqual(judgeGpsPort(p, "GPS2").faults, []);
  assert.equal(judgeGpsPort(p, "TELEM1").faults[0].kind, "gps_none");
  assert.deepEqual(judgePdbPower({ src: "VBAT", dst: "VBAT", gnd: "G" }).faults, []);
  assert.equal(judgePdbPower({ src: "VBAT", dst: "5V", gnd: "G" }).faults[0].kind, "fc_burn");
});

test("방제기 배터리 두 개: 직렬은 탐, 전압 차 병렬은 불꽃, 두 계통은 묶음마다 시계·반시계 같은 수", () => {
  const p = planFor(build("agri"));
  const v: [number, number] = [49.8, 49.7];
  const groups = (a: number[]) =>
    Object.fromEntries([0, 1, 2, 3].map((i) => [i, a.includes(i) ? "A" : "B"])) as Record<number, "A" | "B">;
  assert.equal(judgeAgriPower(p, { topo: "series", groups: {}, feed: "both", volts: v }).faults[0].kind, "batt_series");
  assert.deepEqual(judgeAgriPower(p, { topo: "parallel", groups: {}, feed: "both", volts: v }).faults, []);
  assert.equal(
    judgeAgriPower(p, { topo: "parallel", groups: {}, feed: "both", volts: [49.8, 46.8] }).faults[0].kind,
    "batt_mismatch",
  );
  // 이웃한 앞오른쪽(0)·뒤오른쪽(1)은 방향이 달라 괜찮다, 대각선 0·2는 같은 방향
  assert.deepEqual(judgeAgriPower(p, { topo: "split", groups: groups([0, 1]), feed: "both", volts: v }).faults, []);
  assert.ok(
    judgeAgriPower(p, { topo: "split", groups: groups([0, 2]), feed: "both", volts: v }).faults.some(
      (f) => f.kind === "batt_split",
    ),
  );
  const low = judgeAgriPower(p, { topo: "split", groups: groups([0, 1]), feed: "B", volts: [49.8, 46.8] }).faults;
  const g = low.find((f) => f.kind === "batt_group");
  assert.ok(g && g.kind === "batt_group" && g.fc && g.motors.join() === "2,3");
});

test("Pixhawk 6C 소켓: 핀 수·모양이 같은 곳에만 들어가고, 안내하는 포트는 모두 3D 보드에 있다", async () => {
  const { PX6C_SOCKETS, socketInfo } = await import("../src/build/sockets.ts");
  const { PIXHAWK_PORTS } = await import("../src/build/wiring.ts");
  for (const p of PIXHAWK_PORTS) {
    const s = socketInfo(`port:${p.id}`);
    assert.equal(s.shape, p.conn === "servo3" ? "servo" : p.conn, p.id);
    assert.equal(s.pins, p.pins, p.id);
    if (p.conn === "gh") assert.ok(PX6C_SOCKETS.includes(`port:${p.id}`), p.id);
  }
  // 이미 케이블이 꽂힌 소켓은 고를 수 없다
  assert.ok(!PX6C_SOCKETS.includes("port:IOPWM"));
});

test("방제기 전원 판: 꽂은 자리가 곧 회로 — 막대 자리로 병렬·두 계통·직렬, 계통에 꽂은 배터리로 모터 묶음", () => {
  const mots = (rail: string) => Object.fromEntries([...rail].map((r, i) => [`mot${i}`, `mot:${r}${i}`]));
  const mains = { main0: "in:A", main1: "in:B" };
  const plus = { bar0: "link:pp", bar1: "link:nn" };
  const par = agriCircuit(4, { ...mains, ...plus, ...mots("AAAA"), pmu0: "tap:A" });
  assert.deepEqual([par.topo, par.feed, par.missing], ["parallel", "both", null]);
  // 한쪽 막대만: ＋ 끼리만이면 덜 이은 것, － 끼리만이면 접지를 함께 쓰는 두 계통
  assert.match(agriCircuit(4, { ...mains, bar0: "link:pp", ...mots("AAAA"), pmu0: "tap:A" }).missing!, /－ 끼리/);
  const two = agriCircuit(4, { ...mains, bar0: "link:nn", ...mots("AABB"), pmu0: "tap:B" });
  assert.deepEqual([two.topo, two.feed, two.missing], ["split", "B", null]);
  assert.deepEqual(two.groups, { 0: "A", 1: "A", 2: "B", 3: "B" });
  // 배터리를 반대쪽 입력에 꽂으면 계통 A의 모터는 배터리 B가 돌린다
  const cross = agriCircuit(4, { main0: "in:B", main1: "in:A", ...mots("AABB"), pmu0: "tap:B" });
  assert.deepEqual([cross.groups, cross.feed], [{ 0: "B", 1: "B", 2: "A", 3: "A" }, "A"]);
  // 직렬은 비행제어기 전원선이 없어도 이미 탄다
  const ser = agriCircuit(4, { ...mains, bar1: "link:pn", ...mots("AAAA") });
  assert.deepEqual([ser.topo, ser.missing], ["series", null]);
  // 빠뜨린 것
  assert.match(agriCircuit(4, { main0: "in:A", ...mots("AAAA") }).missing!, /두 배터리/);
  assert.match(agriCircuit(4, { ...mains, ...mots("AAA"), pmu0: "tap:A" }).missing!, /모터 전원선/);
  assert.match(agriCircuit(4, { ...mains, ...mots("AAAA") }).missing!, /PMU/);
});

test("살포 호스: 화살표 꼬리가 입구 — 펌프 거꾸로·유량계 거꾸로·빠뜨린 유량계·덜 조인 클램프", () => {
  const ok = [true, true, true, true];
  const right: [HosePort, HosePort][] = [
    ["T", "P1"],
    ["P2", "F1"],
    ["F2", "B"],
  ];
  const fwd = { pump: false, flow: false };
  assert.deepEqual(judgePlumb(fwd, right, ok), { faults: [], notes: [] });
  assert.deepEqual(judgePlumb(fwd, right, [true, false, true, true]).faults, [{ kind: "hose_leak" }]);
  // 화살표가 반대인 펌프에 그대로 이으면 거꾸로
  const rev = judgePlumb({ pump: true, flow: false }, right, ok);
  assert.deepEqual([rev.faults, rev.notes], [[{ kind: "pump_reversed" }], []]);
  assert.match(judgePlumb({ pump: false, flow: true }, right, ok).notes[0], /유량계를 거꾸로/);
  // 약통 → 유량계 → 펌프: 펌프 입구로 바로 들어가지 않는다
  const odd = judgePlumb(
    fwd,
    [
      ["T", "F1"],
      ["F2", "P1"],
      ["P2", "B"],
    ],
    ok,
  );
  assert.equal(odd.faults[0].kind, "pump_reversed");
  assert.equal(odd.notes.length, 2);
});
