// 스마트폰 가상 스틱 단위 시험
import { test } from "node:test";
import assert from "node:assert/strict";
import { TouchSticks, dragToStick, shapeAxis } from "../src/input/touch.ts";
import { toFunctions } from "../src/input/input.ts";
import { phoneText } from "../src/ui/phone/usePhone.ts";

test("가상 스틱: 가운데는 무디고 끝은 ±1, 화면 위쪽이 +", () => {
  assert.equal(shapeAxis(0.05), 0);
  assert.equal(shapeAxis(1), 1);
  assert.equal(shapeAxis(-1), -1);
  assert.ok(shapeAxis(0.5) > 0.15 && shapeAxis(0.5) < 0.5);
  assert.deepEqual(dragToStick(26, -52, 52), { x: 0.5, y: 1 });
  assert.deepEqual(dragToStick(-500, 500, 52), { x: -1, y: -1 }, "벗어나도 끝 값까지만");
});

test("가상 스틱: 조종기와 같은 스틱 모드 규칙을 쓰고, 놓으면 0", () => {
  const t = new TouchSticks();
  t.set("left", { x: 0, y: 1 });
  t.set("right", { x: 1, y: 0 });
  assert.deepEqual(toFunctions(t.raw, 2), { throttle: 1, yaw: 0, pitch: 0, roll: 1 });
  assert.deepEqual(toFunctions(t.raw, 1), { throttle: 0, yaw: 0, pitch: 1, roll: 1 });
  t.release();
  assert.deepEqual(t.raw, { lx: 0, ly: 0, rx: 0, ry: 0 });
});

test("스마트폰 안내 글에는 숫자키·F·I/K 같은 키 이름이 남지 않는다", () => {
  for (const [from, to] of [
    ["보고 카드에 답하세요(숫자키)", "보고 카드에 답하세요"],
    ["보고 카드의 문항에 답하세요(숫자키 1~4)", "보고 카드의 문항에 답하세요"],
    ["이어서 상태를 보고하세요(1~4)", "이어서 상태를 보고하세요"],
    ["짐벌 조준점을 맞추고 F", "짐벌 조준점을 맞추고 [보고]"],
    ["짐벌 조준점에 맞추고 보고(F 키) 후 귀환", "짐벌 조준점에 맞추고 보고 후 귀환"],
    ["조준점을 맞추세요(K로 짐벌 내리기)", "조준점을 맞추세요(▼ 단추로 짐벌 내리기)"],
    ["I/K로 짐벌을 맞추세요", "▲▼ 단추로 짐벌을 맞추세요"],
  ])
    assert.equal(phoneText(from), to);
});
