// 균열 폭 측정 사진: 픽셀 크기·찍힌 폭·덮인 비율이 맞는지, 눈금을 맞추면 실제 폭이 나오는지
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coverage, crackCenter, crackPx, GSD_MM_PER_M, photoCols, pixelMm } from "../src/scenario/crackPhoto.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("픽셀 크기: 거리에 비례하고 줌만큼 작아진다", () => {
  near(pixelMm(3, 1), 0.39);
  near(pixelMm(3, 4), 0.0975);
});

test("해상도 기준이 시뮬레이터와 같다", () => {
  const rs = readFileSync(new URL("../../crates/sim-core/src/inspect.rs", import.meta.url), "utf8");
  assert.equal(Number(/GSD_MM_PER_M: f64 = ([\d.]+)/.exec(rs)?.[1]), GSD_MM_PER_M);
});

test("정면에서 픽셀 수 × 픽셀 크기 = 실제 폭, 비스듬하면 좁게 나온다", () => {
  for (const w of [0.08, 0.35, 1.2]) near(crackPx(w, 2, 4, 0) * pixelMm(2, 4), w);
  near(crackPx(0.4, 2, 2, 60) * pixelMm(2, 2), 0.2);
});

test("픽셀이 덮인 비율을 모두 더하면 균열 폭이고, 재는 줄에서는 가운데를 지난다", () => {
  for (const px of [0.4, 1.5, 7.3]) {
    const c = crackCenter(6, 6, 24.2);
    near(c, 24.2);
    let sum = 0;
    for (let i = 0; i < 48; i++) sum += coverage(i, c - px / 2, c + px / 2);
    near(sum, px);
  }
});

test("굵은 균열은 사진을 넓혀 화면 안에 들어온다", () => {
  assert.equal(photoCols(3), 48);
  assert.ok(photoCols(75) * 0.6 >= 75);
});
