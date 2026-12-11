// 되돌리기 의존 관계·납 제거 단위 시험: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { BARE, blockersOf, needsMap, overheated, solderLeft, suckOnce, wickStep } from "../src/build/undo.ts";

// FPV 4-in-1 스택을 줄인 것: 판 → 납땜 → 방진 고무 → 비행제어기 → 신호선 → 윗판, 프롭은 모두 뒤에
const actions = [
  { step: "frame", needs: [] },
  { step: "board", needs: ["frame"] },
  { step: "solder0", needs: ["board"] },
  { step: "damper", needs: ["board", "solder0"] },
  { step: "stack", needs: ["board", "damper", "solder0"] },
  { step: "escsig", needs: ["stack", "orient"] },
  { step: "top", needs: ["stack", "orient", "escsig"] },
  { step: "short", needs: ["solder0"] },
  { step: "props", needs: ["frame", "board", "solder0", "stack", "orient", "escsig", "top", "short"] },
  { step: "props", needs: ["frame"] },
];

test("되돌리기: 위에 얹힌 끝낸 작업이 먼저(비행제어기 방향은 스택에 딸림)", () => {
  const needs = needsMap(actions);
  assert.ok(needs.get("orient")?.has("stack"));
  const all = new Set(["frame", "board", "solder0", "damper", "stack", "orient", "escsig", "top", "short", "props"]);
  // 윅으로 다시 할 납땜 자리: 방진 고무·비행제어기·방향·신호선·윗판·단락 검사·프롭을 먼저
  const b = blockersOf(needs, all, "solder0");
  assert.deepEqual(new Set(b), new Set(["damper", "stack", "orient", "escsig", "top", "short", "props"]));
  // 바깥(나중) 작업이 앞에: 프롭이 맨 앞쪽, 방진 고무가 비행제어기보다 뒤
  assert.ok(b.indexOf("props") < b.indexOf("stack"));
  // 아직 안 한 작업은 막지 않는다
  assert.deepEqual(blockersOf(needs, new Set(["frame", "board", "solder0"]), "solder0"), []);
  // 프롭은 아무것도 막지 않는다
  assert.deepEqual(blockersOf(needs, all, "props"), []);
});

test("납 제거: 녹아야 윅이 빨고, 플럭스가 빠르며, 흡입기는 녹았을 때만, 오래 대면 패드가 들뜬다", () => {
  assert.equal(solderLeft("bridge") > solderLeft("good"), true);
  assert.equal(solderLeft("bare"), 0);
  // 덜 데움: 그대로
  assert.equal(wickStep(1, 1, 2, true, 0.5).left, 1);
  // 녹은 뒤: 플럭스가 있으면 더 많이 준다
  const withFlux = wickStep(1, 3, 2, true, 0.5).left;
  const noFlux = wickStep(1, 3, 2, false, 0.5).left;
  assert.ok(withFlux < noFlux && noFlux < 1);
  assert.equal(suckOnce(1, false), 1);
  assert.ok(suckOnce(1, true) < 0.3 && suckOnce(suckOnce(1, true), true) < BARE);
  const spec = { temp: [330, 380] as [number, number], heat: [1.5, 3.5] as [number, number] };
  assert.equal(overheated(3, 350, spec), false);
  assert.equal(overheated(6, 350, spec), true);
  assert.equal(overheated(1, 440, spec), true);
});
