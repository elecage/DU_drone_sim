// 조종기 스위치·다이얼·버튼 배정 단위 시험: node --experimental-strip-types --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { AuxInput, detectAux, switchPos, type AuxMap, type PadState } from "../src/input/aux.ts";

const pad = (axes: number[], buttons: boolean[] = []): PadState => ({ axes, buttons });

test("스위치 위치: 아래·가운데·위", () => {
  assert.equal(switchPos(-1), 0);
  assert.equal(switchPos(0), 1);
  assert.equal(switchPos(0.9), 2);
});

test("비행 모드 스위치: 처음 읽은 위치를 곧바로 적용하고, 움직이면 아래 = 자세모드·가운데/위 = GPS", () => {
  const map: AuxMap = { mode: { kind: "axis", index: 4, invert: false } };
  const a = new AuxInput();
  assert.deepEqual(a.poll(pad([0, 0, -1, 0, 1]), map, 0.02), [{ fn: "mode", gps: true }], "켜자마자 스위치 위치대로");
  assert.deepEqual(a.poll(pad([0, 0, -1, 0, 1]), map, 0.02), [], "그대로면 아무 일 없음");
  assert.deepEqual(a.poll(pad([0, 0, -1, 0, -1]), map, 0.02), [{ fn: "mode", gps: false }]);
  assert.deepEqual(a.poll(pad([0, 0, -1, 0, 0]), map, 0.02), [{ fn: "mode", gps: true }]);
  assert.deepEqual(a.poll(pad([0, 0, -1, 0, 1]), map, 0.02), [], "가운데 → 위는 GPS 그대로");
  // 뒤집으면 반대
  const inv: AuxMap = { mode: { kind: "axis", index: 4, invert: true } };
  const b = new AuxInput();
  assert.deepEqual(b.poll(pad([0, 0, 0, 0, -1]), inv, 0.02), [{ fn: "mode", gps: true }]);
  assert.deepEqual(b.poll(pad([0, 0, 0, 0, 1]), inv, 0.02), [{ fn: "mode", gps: false }]);
});

test("버튼으로 잡힌 스위치(무선 조종기): 켜져 있는 동안 = GPS·열화상·살포 켬, 끄면 자세모드·끔", () => {
  const map: AuxMap = {
    mode: { kind: "button", index: 0 },
    thermal: { kind: "button", index: 1 },
    spray: { kind: "button", index: 2 },
  };
  const btn = (...on: number[]) => Array.from({ length: 8 }, (_, i) => on.includes(i));
  const a = new AuxInput();
  // 무선 조종기(latchDefault = true): 처음 읽은 위치를 곧바로
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(0)), map, 0.02, true), [
    { fn: "mode", gps: true },
    { fn: "thermal", on: false },
    { fn: "spray", on: false },
  ]);
  // 스위치를 끄면 자세모드(누를 때마다 바뀌는 것이 아니라 위치대로)
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn()), map, 0.02, true), [{ fn: "mode", gps: false }]);
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(0, 1, 2)), map, 0.02, true), [
    { fn: "mode", gps: true },
    { fn: "thermal", on: true },
    { fn: "spray", on: true },
  ]);
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(0, 1, 2)), map, 0.02, true), [], "켜 둔 채로는 그대로");
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(0)), map, 0.02, true), [
    { fn: "thermal", on: false },
    { fn: "spray", on: false },
  ]);
  assert.deepEqual(a.positions(map, true), { mode: true, thermal: false, spray: false });
  // 반대로: 눌림 = 끔
  const inv: AuxMap = { mode: { kind: "button", index: 0, invert: true } };
  const b = new AuxInput();
  assert.deepEqual(b.poll(pad([0, 0, 0, 0], btn(0)), inv, 0.02, true), [{ fn: "mode", gps: false }]);
});

test("게임패드 버튼(누름 버튼)은 누를 때마다 바뀌고, 배정에서 스위치로 바꿀 수 있다", () => {
  const btn = (...on: number[]) => Array.from({ length: 8 }, (_, i) => on.includes(i));
  const map: AuxMap = { mode: { kind: "button", index: 2 } };
  const a = new AuxInput();
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn()), map, 0.02, false), [], "처음 읽은 값은 기준만");
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(2)), map, 0.02, false), [{ fn: "mode", toggle: true }]);
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn()), map, 0.02, false), [], "뗄 때는 그대로");
  assert.deepEqual(a.positions(map, false), {}, "누름 버튼은 붙잡지 않음");
  // 게임패드라도 배정을 스위치로 바꾸면 위치대로(배정이 바뀌면 곧바로 지금 위치를 적용)
  const sw: AuxMap = { mode: { kind: "button", index: 2, latch: true } };
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn()), sw, 0.02, false), [{ fn: "mode", gps: false }]);
  // 무선 조종기라도 누름 버튼으로 정하면 누를 때마다
  const mo: AuxMap = { thermal: { kind: "button", index: 1, latch: false } };
  const b = new AuxInput();
  b.poll(pad([0, 0, 0, 0], btn()), mo, 0.02, true);
  assert.deepEqual(b.poll(pad([0, 0, 0, 0], btn(1)), mo, 0.02, true), [{ fn: "thermal", toggle: true }]);
});

test("배정을 바꾸면 그 스위치의 지금 위치를 곧바로 적용", () => {
  const a = new AuxInput();
  a.poll(pad([0, 0, 0, 0, -1, 1]), {}, 0.02);
  assert.deepEqual(a.poll(pad([0, 0, 0, 0, -1, 1]), { thermal: { kind: "axis", index: 5, invert: false } }, 0.02), [
    { fn: "thermal", on: true },
  ]);
});

test("짐벌 다이얼: 돌린 만큼 각도, 잡음(0.03 이하)은 무시", () => {
  const map: AuxMap = { gimbal: { kind: "axis", index: 5, invert: false } };
  const a = new AuxInput();
  a.poll(pad([0, 0, 0, 0, 0, -1]), map, 0.02);
  assert.deepEqual(a.poll(pad([0, 0, 0, 0, 0, -0.98]), map, 0.02), [], "잡음");
  assert.deepEqual(a.poll(pad([0, 0, 0, 0, 0, 0.5]), map, 0.02), [{ fn: "gimbal", t: 0.5 }]);
});

test("버튼: 누를 때 한 번(줌·보고·열화상), 짐벌 버튼은 누르고 있으면 되풀이", () => {
  const map: AuxMap = {
    zoom: { kind: "button", index: 3 },
    report: { kind: "button", index: 0 },
    gimbalDown: { kind: "button", index: 13 },
  };
  const btn = (...on: number[]) => Array.from({ length: 16 }, (_, i) => on.includes(i));
  const a = new AuxInput();
  a.poll(pad([0, 0, 0, 0], btn()), map, 0.02);
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(3, 0)), map, 0.02), [{ fn: "zoom", cycle: true }, { fn: "report" }]);
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(3, 0)), map, 0.02), [], "누르고 있어도 한 번");
  assert.deepEqual(a.poll(pad([0, 0, 0, 0], btn(13)), map, 0.02), [{ fn: "gimbalStep", dir: 1 }]);
  let n = 0;
  for (let k = 0; k < 50; k++) n += a.poll(pad([0, 0, 0, 0], btn(13)), map, 0.02).length; // 1초 더
  assert.ok(n >= 2 && n <= 3, `누르고 있으면 0.4초 뒤부터 0.25초마다: ${n}`);
});

test("배정 마법사: 스틱 축은 빼고 크게 움직인 축, 짐벌은 숙이는 쪽으로 돌렸을 때 값이 줄면 뒤집음, 축이 없으면 버튼", () => {
  const base = pad([0, 0, -1, 0, -1, 0], [false, false]);
  // 스틱(축 2)도 움직였지만 스틱 축은 빼고 축 4
  assert.deepEqual(detectAux(base, pad([0, 0, 1, 0, 1, 0], [false, false]), [0, 1, 2, 3], "mode"), {
    kind: "axis",
    index: 4,
    invert: false,
  });
  assert.deepEqual(detectAux(base, pad([0, 0, -1, 0, -1, -0.9], [false, false]), [0, 1, 2, 3], "gimbal"), {
    kind: "axis",
    index: 5,
    invert: true,
  });
  assert.deepEqual(detectAux(base, pad([0, 0, -1, 0, -1, 0], [false, true]), [0, 1, 2, 3], "zoom"), {
    kind: "button",
    index: 1,
  });
  // 짐벌 다이얼은 버튼으로 배정하지 않는다
  assert.equal(detectAux(base, pad([0, 0, -1, 0, -1, 0], [false, true]), [0, 1, 2, 3], "gimbal"), null);
});
