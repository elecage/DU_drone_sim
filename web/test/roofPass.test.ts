// 옥상 끝 지나며 보기(roofPass.ts): 카메라 판정이 시뮬레이터와 같은지, 낮은 옥상 옆에서만 짐벌을 드는지
import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraSees, planRoofPass, roofEdgePoints, tauAt, weaveOffset } from "../src/scenario/roofPass.ts";

type XY = [number, number];
const box = (cx: number, cy: number, w: number, d: number): XY[] => [
  [cx - w / 2, cy - d / 2],
  [cx + w / 2, cy - d / 2],
  [cx + w / 2, cy + d / 2],
  [cx - w / 2, cy + d / 2],
];
const range = (z: number) => 25 * z;
const base = {
  poly: [
    [0, 0],
    [0, 200],
  ] as XY[],
  alt: 30,
  range,
  blocked: () => false,
  weave: [40, 10] as [number, number],
  speed: 6,
};

test("카메라 판정: 길을 보는 각(55°·줌 2)으로는 옆 25m 낮은 옥상 끝이 화면 위로 벗어나고, 짐벌을 들면 담긴다", () => {
  // 높이 30m, 북쪽으로 날며 오른쪽 앞 25m·옆 25m, 옥상 15m + 0.9m
  const t: [number, number, number] = [25, 25, 15.9];
  for (const off of [-40, 0, 40]) assert.equal(cameraSees([0, 0, 30], off, 55, 2, t, 50), false);
  assert.equal(cameraSees([0, 0, 30], 45, 25, 2, t, 50), true);
  // 식별 거리 밖(줌 1배 25m)
  assert.equal(cameraSees([0, 0, 30], 45, 25, 1, t, 25), false);
  // 뒤쪽은 안 보인다
  assert.equal(cameraSees([0, 0, 30], 180, 25, 2, t, 50), false);
});

test("옥상 끝 점은 모든 변을 고르게(3m 간격·안쪽 1m) — 어느 변·어느 자리인지 고르지 않는다", () => {
  for (const pts of [box(0, 0, 30, 12), box(0, 0, 30, 12).reverse()]) {
    const e = roofEdgePoints(pts);
    assert.equal(e.length, 10 + 4 + 10 + 4);
    for (const p of e) {
      assert.ok(Math.abs(p[0]) <= 14 + 1e-9 && Math.abs(p[1]) <= 5 + 1e-9, `안쪽: ${p}`);
      assert.ok(Math.abs(Math.abs(p[0]) - 14) < 1e-9 || Math.abs(Math.abs(p[1]) - 5) < 1e-9, `가장자리 1m 안: ${p}`);
    }
  }
});

test("낮은 옥상 옆을 지날 때만 짐벌을 든다(옆보기는 옥상 쪽으로)", () => {
  // 순찰 선 오른쪽 20~40m, 길이 40m, 높이 15m
  const low = { pts: box(30, 100, 20, 40), h: 15 };
  const [w, ...rest] = planRoofPass({ ...base, roofs: [low], mode: "look" });
  assert.equal(rest.length, 0);
  assert.ok(w.look! > 0, "오른쪽을 본다");
  assert.ok(w.pitch < 45, `짐벌을 든다: ${w.pitch}`);
  assert.equal(w.zoom, 2);
  assert.ok(w.from > 40 && w.to < 170 && w.to - w.from < 110, `옥상 옆에서만: ${w.from}..${w.to}`);
  assert.ok(w.pts >= w.total * 0.6, `${w.pts}/${w.total}`);
  // 왼쪽 옥상은 왼쪽을 본다
  const left = planRoofPass({ ...base, roofs: [{ pts: box(-30, 100, 20, 40), h: 15 }], mode: "look" });
  assert.ok(left[0].look! < 0);
  // 짐벌만 드는 방식은 기수를 바꾸지 않는다
  const tilt = planRoofPass({ ...base, roofs: [low], mode: "tilt" });
  assert.equal(tilt.length, 1);
  assert.equal(tilt[0].look, undefined);
  // 높은 건물(순찰 높이 −8m 위), 3층 아래, 순찰 선 바로 옆(지나가며 이미 보임), 식별 거리 밖은 하지 않는다
  for (const r of [
    { pts: box(30, 100, 20, 40), h: 25 },
    { pts: box(30, 100, 20, 40), h: 6 },
    { pts: box(5, 100, 6, 40), h: 15 },
    { pts: box(80, 100, 20, 40), h: 15 },
  ])
    assert.deepEqual(planRoofPass({ ...base, roofs: [r], mode: "look" }), [], JSON.stringify(r));
  // 가리면 하지 않는다
  assert.deepEqual(planRoofPass({ ...base, roofs: [low], mode: "look", blocked: () => true }), []);
});

test("겹치는 옥상은 한 구간으로 묶고, 구간은 겹치지 않게 앞에서부터", () => {
  const roofs = [
    { pts: box(30, 60, 20, 30), h: 15 },
    { pts: box(30, 95, 20, 30), h: 15 },
    { pts: box(-30, 170, 20, 30), h: 15 },
  ];
  const ws = planRoofPass({
    ...base,
    poly: [
      [0, 0],
      [0, 260],
    ],
    roofs,
    mode: "look",
  });
  assert.ok(ws.length >= 1);
  for (let i = 1; i < ws.length; i++) assert.ok(ws[i].from >= ws[i - 1].to, JSON.stringify(ws));
  for (const w of ws) assert.ok(w.from >= 2 && w.to <= 258);
});

test("위빙 기수 셈이 자동 비행(course.rs)과 같다: 사다리꼴 속도·처음 끝 3초 서서히", () => {
  // 200m를 6m/s(가감속 0.6m/s²): 가속 10초·30m, 순항 140m, 감속 10초 → 43.3초
  const { full } = tauAt(200, 200, 6);
  assert.ok(Math.abs(full - (20 + 140 / 6)) < 1e-9);
  assert.ok(Math.abs(tauAt(30, 200, 6).tau - 10) < 1e-9);
  assert.ok(Math.abs(tauAt(100, 200, 6).tau - (10 + 70 / 6)) < 1e-9);
  let prev = -1;
  for (let d = 0; d <= 200; d += 5) {
    const t = tauAt(d, 200, 6).tau;
    assert.ok(t > prev);
    prev = t;
  }
  assert.equal(weaveOffset([40, 10], 0, full), 0);
  assert.ok(Math.abs(weaveOffset([40, 10], full, full)) < 1e-9);
  // 2.5초(사인 최대) 3초 안이라 서서히: 40 × 2.5/3
  assert.ok(Math.abs(weaveOffset([40, 10], 2.5, full) - (40 * 2.5) / 3) < 1e-9);
  assert.ok(Math.abs(weaveOffset([40, 10], 12.5, full) - 40) < 1e-9);
  assert.ok(Math.abs(weaveOffset([40, 10], 17.5, full) + 40) < 1e-9);
});

test("auto: 짐벌만 들어서 위빙으로 담기 어려운(기수를 돌리면 두 배 넘게 담기는) 옥상만 기수도 돌린다", () => {
  let looked = 0;
  for (const cx of [20, 25, 30, 40, 45]) {
    const low = { pts: box(cx, 100, 20, 30), h: 15 };
    const t = planRoofPass({ ...base, roofs: [low], mode: "tilt" });
    const l = planRoofPass({ ...base, roofs: [low], mode: "look" });
    const a = planRoofPass({ ...base, roofs: [low], mode: "auto" });
    const tp = t[0]?.pts ?? 0;
    const lp = l[0]?.pts ?? 0;
    assert.deepEqual(a, lp >= 2 * tp && lp - tp >= 3 ? l : t, `cx ${cx}: ${lp} vs ${tp}`);
    if (a[0]?.look !== undefined) looked++;
  }
  assert.ok(looked > 0);
  // 옆보기 길이 상한
  const long = { pts: box(30, 150, 20, 200), h: 15 };
  const [w] = planRoofPass({
    ...base,
    poly: [
      [0, 0],
      [0, 300],
    ],
    roofs: [long],
    mode: "look",
    maxLen: 40,
  });
  assert.ok(w.to - w.from <= 40 + 2 * 2.5 * 6 * 0.8 + 1e-9, `${w.from}..${w.to}`);
});
