// 정찰 데모 조종사: 받는 정찰 상태에 숨은 정보가 없는지, 측정용 전략 스위치(옛/새)를 읽는지
import { test } from "node:test";
import assert from "node:assert/strict";
import { NEW_STRATEGY, OLD_STRATEGY, pilotView, strategyFrom, type PilotStats } from "../src/scenario/reconStrategy.ts";
import type { ReconStats } from "../src/sim/protocol.ts";

const stats: ReconStats = {
  visible: [1],
  seen_recent: [0, 1],
  waypoints_done: 2,
  waypoints_total: 8,
  waypoint_times: [10, 20],
  pois: [
    {
      id: "terror",
      name: "상황 1",
      observed_s: 0.6,
      observed: false,
      answered: null,
      correct: false,
      answers: [null, null],
      found: false,
      found_t: null,
      t_start: 120,
      happened: false,
      track_s: 0,
    },
    {
      id: "fight",
      name: "상황 2",
      observed_s: 4,
      observed: true,
      answered: 0,
      correct: true,
      answers: [0, 1],
      found: true,
      found_t: 50,
      t_start: 0,
      happened: true,
      track_s: 3,
    },
  ],
  found_n: 1,
  happened_n: 1,
  false_reports: 1,
  battery_pct: 63.5,
  used_wh: 27,
  landed_home: false,
  below_reserve: false,
  pass: false,
};

test("조종사가 받는 상태: 화면에 보이는 것만(못 찾은 상황이 언제 일어나는지·관찰 시간·합격 판정은 없음)", () => {
  const v = pilotView(stats) as PilotStats & Record<string, unknown>;
  assert.deepEqual(v.visible, [1]);
  assert.deepEqual(v.seen_recent, [0, 1]);
  assert.equal(v.battery_pct, 63.5);
  assert.equal(v.false_reports, 1);
  assert.deepEqual(v.pois, [
    { found: false, answers: [null, null] },
    { found: true, answers: [0, 1] },
  ]);
  for (const hidden of ["pass", "happened_n", "found_n", "correct_n", "questions_n", "waypoint_times"])
    assert.equal(hidden in v, false, hidden);
  for (const p of v.pois)
    for (const hidden of ["t_start", "happened", "observed_s", "observed", "found_t", "correct", "id", "name"])
      assert.equal(hidden in p, false, hidden);
  // 예전 기록(seen_recent 없음)도 읽는다
  assert.deepEqual(pilotView({ ...stats, seen_recent: undefined, visible: undefined })?.seen_recent, []);
  assert.equal(pilotView(null), null);
});

test("측정용 전략 스위치: old·new·일부만 바꾼 JSON, 잘못된 값은 새 전략", () => {
  assert.deepEqual(strategyFrom("old"), OLD_STRATEGY);
  assert.deepEqual(strategyFrom("new"), NEW_STRATEGY);
  assert.deepEqual(strategyFrom(null), NEW_STRATEGY);
  assert.deepEqual(strategyFrom('{"weave":false}'), { ...NEW_STRATEGY, weave: false });
  assert.deepEqual(strategyFrom('{"base":"old","roofScan":true}'), { ...OLD_STRATEGY, roofScan: true });
  assert.deepEqual(strategyFrom("{깨진"), NEW_STRATEGY);
  // 측정으로 받아들인 것은 위빙(docs/demo-strategies.md "정찰 2차(송도)")과 옥상 옆 지나며 보기("정찰 3차")뿐
  assert.deepEqual(NEW_STRATEGY, { ...OLD_STRATEGY, weave: true, roofPass: "look" });
});
