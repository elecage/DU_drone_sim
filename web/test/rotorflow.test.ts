// 로터 흐름 모델(rotorflow.ts): 운동량 이론·질량 보존·땅·와류 고리의 되돌이 흐름을 지키는지
import { test } from "node:test";
import assert from "node:assert/strict";
import { RotorFlow, faceOn, inducedRatio, type RotorFlowInput } from "../src/scene/rotorflow.ts";

/** FPV 쿼드(0.65kg, 5인치): 로터 4개, 유도 속도 약 7.2m/s */
const fpv = (o: Partial<RotorFlowInput> = {}): RotorFlowInput => ({
  rotors: [45, 135, 225, 315].map((d) => ({
    x: 0.11 * Math.sin((d * Math.PI) / 180),
    y: 0.11 * Math.cos((d * Math.PI) / 180),
    thrust: (0.65 * 9.80665) / 4,
  })),
  propR: 0.0635,
  ringR: 0.1735,
  rel: [0, 0, 0],
  vrs: 0,
  height: 50,
  ...o,
});
const one = (o: Partial<RotorFlowInput> = {}) => fpv({ rotors: [{ x: 0, y: 0, thrust: 1.6 }], ...o });
const flow = (q: RotorFlowInput) => {
  const f = new RotorFlow();
  f.set(q);
  return f;
};

test("유도 속도 비: 제자리 1, 상승하면 줄고, 하강하면 늘었다가 풍차 상태에서 이어진다", () => {
  assert.equal(inducedRatio(0), 1);
  assert.ok(inducedRatio(1) < 0.7);
  assert.ok(inducedRatio(-1) > 1.7 && inducedRatio(-1) < 1.9);
  assert.ok(Math.abs(inducedRatio(-1.999) - inducedRatio(-2.001)) < 0.1, "경계에서 이어짐");
});

test("제자리 비행: 로터면 가운데에서 v_i, 멀리 아래에서 2v_i, 후류 밖은 거의 멈춤", () => {
  const f = flow(one());
  const at0 = -f.at(0, 0, 0)[2];
  assert.ok(Math.abs(at0 / f.vh - 1) < 0.02, `로터면 ${(at0 / f.vh).toFixed(2)}`);
  const far = -f.at(0, 0, -0.4)[2];
  assert.ok(Math.abs(far / f.vh - 2) < 0.06, `멀리 아래 ${(far / f.vh).toFixed(2)}`);
  assert.ok(Math.hypot(...f.at(0.25, 0, -0.3)) < 0.1 * f.vh);
});

test("질량 보존: 나가고 들어오는 공기가 같다(발산 ≈ 0)", () => {
  for (const q of [one(), one({ vrs: 1, rel: [0, 0, 8] }), one({ height: 0.25 })]) {
    const f = flow(q);
    const e = 0.0127;
    for (const [x, z] of [
      [0.02, -0.05],
      [0.03, 0.06],
      [0.13, -0.1],
    ]) {
      const div =
        (f.at(x + e, 0, z)[0] - f.at(x - e, 0, z)[0]) / (2 * e) +
        (f.at(x, e, z)[1] - f.at(x, -e, z)[1]) / (2 * e) +
        (f.at(x, 0, z + e)[2] - f.at(x, 0, z - e)[2]) / (2 * e);
      const scale = f.vh / q.propR;
      assert.ok(Math.abs(div) < 0.12 * scale, `발산 ${(div / scale).toFixed(3)} @ ${x},${z}`);
    }
  }
});

test("땅: 땅을 뚫는 흐름이 없고, 땅 가까이에서는 바깥으로 퍼진다", () => {
  const h = 0.2;
  const f = flow(one({ height: h }));
  for (const x of [0, 0.05, 0.1, 0.2]) assert.ok(Math.abs(f.at(x, 0, -h)[2]) < 0.03 * f.vh, `x=${x}`);
  assert.ok(f.at(0.09, 0, -h)[0] > 0.2 * f.vh, "바깥으로");
});

test("와류 고리 상태: 날개 끝 바깥으로 올라온 공기가 로터로 되돌아온다(제자리 비행에서는 아님)", () => {
  const vd = 7.2; // 유도 속도만큼 하강 → 바깥 공기가 위로 분다
  const f = flow(fpv({ vrs: 1, rel: [0, 0, vd] }));
  assert.ok(f.at(0, 0, 0)[2] < -1, "로터 안쪽은 아래로");
  assert.ok(f.at(0.26, 0, 0)[2] > vd, "바깥은 바깥 공기보다 빠르게 위로");
  // 로터 안쪽에서 놓은 알갱이를 따라가면 바깥으로 나가 올라왔다가 로터면을 다시 위에서 지난다
  const loops = (g: RotorFlow, x0: number) => {
    let [x, z] = [x0, 0];
    let below = false;
    let outside = false;
    for (let i = 0; i < 4000; i++) {
      const v = g.at(x, 0, z);
      const s = 0.002 / Math.max(1e-6, Math.hypot(v[0], v[2]));
      const m = g.at(x + (v[0] * s) / 2, 0, z + (v[2] * s) / 2);
      const z1 = z + m[2] * s;
      if (z1 < -0.01) below = true;
      if (below && x > 0.17 && z < 0 && z1 >= 0) outside = true;
      if (outside && z > 0 && z1 <= 0 && x < 0.17) return true;
      x += m[0] * s;
      z = z1;
      if (Math.hypot(x, z) > 1.2) return false;
    }
    return false;
  };
  assert.ok(loops(f, 0.12), "고리를 돈다");
  assert.ok(!loops(flow(fpv()), 0.08), "제자리 비행: 아래로 빠져나감");
});

test("풍차 상태: 아주 빠르게 내려가면 공기가 로터를 아래에서 위로 지나간다", () => {
  const f = flow(one({ rel: [0, 0, 25] }));
  assert.ok(f.at(0, 0, 0)[2] > 0);
  assert.ok(f.at(0, 0, 0.3)[2] < f.at(0, 0, -0.3)[2], "로터 위(후류)가 더 느림");
});

test("추력이 없으면 바깥 공기 그대로", () => {
  const f = flow(one({ rotors: [{ x: 0, y: 0, thrust: 0 }], rel: [1, 2, 3], vrs: 1 }));
  assert.deepEqual(
    f.at(0.05, 0, -0.1).map((v) => Math.round(v * 1e6) / 1e6),
    [1, 2, 3],
  );
});

test("하강풍은 시뮬레이터의 값(wakeV)을 따른다: VRS 판정과 같은 기준", () => {
  const now = flow(fpv()).vh;
  const f = flow(fpv({ wakeV: 0.5 * now }));
  assert.ok(Math.abs(f.vh / now - 0.5) < 1e-9);
  assert.ok(Math.abs(f.at(0.078, 0.078, 0)[2] / flow(fpv()).at(0.078, 0.078, 0)[2] - 0.5) < 0.05);
  // 멈춘 로터는 평균에서 빠진다
  const q = fpv();
  q.rotors[0].thrust = 0;
  assert.ok(Math.abs(flow(q).vh / now - 1) < 1e-9);
});

test("단면 방위: 카메라 쪽에서 +쪽이 화면 오른쪽이고, 비슷하면 지금 것을 지킨다", () => {
  const az = [0, 90, 180, 270].map((d) => (d * Math.PI) / 180);
  const deg = (r: number) => Math.round((((r * 180) / Math.PI) % 360) + 360) % 360;
  assert.equal(deg(faceOn(az, NaN, 0, -1)), 90); // 뒤에서 앞을 봄: 오른쪽 = 기체 오른쪽
  assert.equal(deg(faceOn(az, NaN, 0, 1)), 270); // 앞에서 마주 봄: 오른쪽 = 기체 왼쪽
  assert.equal(deg(faceOn(az, NaN, 1, 0)), 0); // 오른쪽에서 봄: 오른쪽 = 앞
  const c = Math.SQRT1_2;
  assert.equal(deg(faceOn(az, az[0], c, -c)), 0);
  assert.equal(deg(faceOn(az, az[1], c, -c)), 90);
});
