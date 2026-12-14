// 조종기 보정 끝까지 돌리기 확인 단위 시험: node --experimental-strip-types --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeReached, withRange } from "../src/input/input.ts";

const axis = (invert: boolean) => ({ index: 0, invert, min: -1, center: 0, max: 1 });

test("끝까지 돌리기: 기능의 아래·왼쪽·뒤 끝(low)과 올림·오른쪽·앞 끝(high)을 따로 확인", () => {
  assert.deepEqual(rangeReached(axis(false), 0, 1), { low: false, high: true }, "올림만 해 봄");
  assert.deepEqual(rangeReached(axis(false), -0.8, 1), { low: true, high: true });
  // 뒤집힌 축(엘리베이터 앞 = 원시 값 -1): 기능의 앞 끝은 원시 값의 작은 쪽
  assert.deepEqual(rangeReached(axis(true), -1, 0), { low: false, high: true });
  assert.deepEqual(rangeReached(axis(true), -1, 0.9), { low: true, high: true });
  // 0.5보다 덜 가면 아직
  assert.deepEqual(rangeReached(axis(false), -0.4, 1), { low: false, high: true });
});

test("범위: 양쪽 끝을 따로 잡는다(아래로 -0.8까지만 가는 어댑터)", () => {
  const m = withRange(axis(false), -0.8, 1);
  assert.equal(m.min, -0.8);
  assert.equal(m.max, 1);
});

import { autoAxis } from "../src/input/input.ts";

test("FS-i6 러더: 축 3이 비어 있고(늘 0) 축 4가 스틱처럼 움직이면 축 4로 바꾼다", () => {
  const yaw = { index: 3, invert: false, min: -1, center: 0, max: 1, alt: [4] };
  const axes = [0, 0, 0, 0, 0];
  let m = autoAxis("flysky-i6", "pad-a", "yaw", yaw, axes);
  assert.equal(m.index, 3, "처음엔 축 3");
  for (const v of [0.1, 0.3, 0.5, 0.7, 0.9, -0.2, -0.6]) {
    axes[4] = v;
    m = autoAxis("flysky-i6", "pad-a", "yaw", yaw, axes);
  }
  assert.equal(m.index, 4, "축 4로 바뀜");
});

test("FS-i6 러더: 축 4가 스위치처럼(값 2~3개) 움직이거나, 축 3이 한 번이라도 움직였으면 바꾸지 않는다", () => {
  const yaw = { index: 3, invert: false, min: -1, center: 0, max: 1, alt: [4] };
  const axes = [0, 0, 0, 0, -1];
  for (let k = 0; k < 10; k++) {
    axes[4] = k % 2 ? 1 : -1;
    assert.equal(autoAxis("flysky-i6", "pad-b", "yaw", yaw, axes).index, 3, "스위치는 아님");
  }
  const live = [0, 0, 0, 0.3, 0];
  autoAxis("flysky-i6", "pad-c", "yaw", yaw, live);
  for (const v of [0.1, 0.3, 0.5, 0.7, 0.9, -0.6]) {
    live[4] = v;
    assert.equal(autoAxis("flysky-i6", "pad-c", "yaw", yaw, live).index, 3, "축 3이 살아 있으면 그대로");
  }
});

import { applyDeadzone, getTrim, observeCenter, THROTTLE_CENTER_DZ } from "../src/input/input.ts";

test("데드존: 가운데 ±dz는 0, 그 밖은 다시 펴서 끝은 ±1 그대로", () => {
  assert.equal(applyDeadzone(0.15, THROTTLE_CENTER_DZ), 0, "스로틀 가운데 ±0.2는 정지");
  assert.equal(applyDeadzone(1, THROTTLE_CENTER_DZ), 1);
  assert.equal(applyDeadzone(-1, THROTTLE_CENTER_DZ), -1);
  assert.ok(Math.abs(applyDeadzone(0.6, THROTTLE_CENTER_DZ) - 0.5) < 1e-9);
  assert.ok(Math.abs(applyDeadzone(0.04, 0.03) - 0.01 / 0.97) < 1e-9, "데드존 끝에서 튀지 않음");
});

test("스틱 가운데 자동 맞춤: 땅에서 시동이 꺼진 채 1.5초 가만히 → 그 자리를 가운데로, 움직이거나 날고 있으면 안 함", () => {
  const rest = { yaw: 0.04, pitch: -0.05, roll: 0.06 };
  for (let i = 0; i < 50; i++) observeCenter("p", "pad-x", rest, false, 0.05);
  assert.deepEqual(getTrim("p", "pad-x"), {}, "날고 있으면(idle 아님) 안 맞춤");
  let set = false;
  for (let i = 0; i < 40; i++) set = observeCenter("p", "pad-x", rest, true, 0.05) || set;
  assert.ok(set);
  assert.deepEqual(getTrim("p", "pad-x"), rest);
  // 스틱을 크게 잡고 있으면(±0.2 밖) 맞추지 않음
  for (let i = 0; i < 60; i++) observeCenter("p", "pad-y", { yaw: 0, pitch: 0.5, roll: 0 }, true, 0.05);
  assert.deepEqual(getTrim("p", "pad-y"), {});
});
