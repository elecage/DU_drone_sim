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
