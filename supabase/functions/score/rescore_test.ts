// deno test --allow-read supabase/functions/score/rescore_test.ts
// (먼저 WASM을 deno 대상으로 빌드: wasm-pack build crates/sim-wasm --release --target deno
//  --out-dir ../../supabase/functions/score/wasm --out-name sim_wasm --no-pack)
// 데모 조종사가 시험 코스를 비행한 기록을 만들어, 서버 재채점이 정지비행을 모두 통과로 보는지·브라우저 값과 비교하는지 확인한다.
import * as wasm from "./wasm/sim_wasm.js";
import { gunzipLog, rescore } from "./rescore.ts";

const root = new URL("../../../", import.meta.url);
const rulesJson = await Deno.readTextFile(new URL("rules/ts-1jong.json", root));
const airframe = await Deno.readTextFile(new URL("web/public/airframes/generic-1jong.json", root));

function demoLog(variant: Record<string, boolean>): Float32Array {
  const sim = new wasm.WasmSim(airframe, 0, -7.5, 0);
  sim.set_field(rulesJson);
  sim.start_demo(rulesJson, JSON.stringify(variant));
  sim.start_recording();
  // 데모가 끝날 때까지(최대 15분) 1ms 스텝으로
  for (let i = 0; i < 900 && sim.demo_active(); i++) sim.step(1000);
  const data = sim.stop_recording();
  sim.free();
  return data;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

Deno.test("데모 비행 기록을 다시 채점하면 정지비행을 모두 통과하고, 브라우저 값과 같으면 불일치가 없다", () => {
  const data = demoLog({});
  const s = rescore(wasm, rulesJson, data, null);
  assert(s.exam.hover_total > 5, `정지비행 수 ${s.exam.hover_total}`);
  assert(s.exam.hover_pass === s.exam.hover_total, `통과 ${s.exam.hover_pass}/${s.exam.hover_total}`);
  assert(s.auto_pass, "자동 통과");
  assert(s.rules.version.includes("draft"), "규정팩 버전");
  const same = rescore(wasm, rulesJson, data, { ...s.exam, variant: {} });
  assert(same.mismatches.length === 0, JSON.stringify(same.mismatches));
  // 브라우저가 점수를 부풀려 올리면 잡아낸다
  const forged = rescore(wasm, rulesJson, data, { ...s.exam, stops: 0, hesitations: 0, hover_pass: 99 });
  assert(
    forged.mismatches.some((m) => m.field === "hover_pass" && m.client === 99),
    JSON.stringify(forged.mismatches),
  );
});

Deno.test("코스 방향(variant)대로 채점한다: 반대 방향으로 채점하면 통과하지 못한다", () => {
  const v = { triangle_right_first: true, circle_ccw: true, emergency_left: true };
  const data = demoLog(v);
  const right = rescore(wasm, rulesJson, data, { variant: v });
  assert(right.auto_pass, `맞는 방향 ${right.exam.hover_pass}/${right.exam.hover_total}`);
  const wrong = rescore(wasm, rulesJson, data, { variant: {} });
  assert(!wrong.auto_pass, "다른 방향으로는 통과하지 않아야 함");
});

Deno.test("gzip 로그를 푼다", async () => {
  const src = new Float32Array([1, 2.5, -3]);
  const gz = await new Response(
    new Blob([src.buffer]).stream().pipeThrough(new CompressionStream("gzip")),
  ).blob();
  const out = await gunzipLog(gz);
  assert(out.length === 3 && out[1] === 2.5, String(out));
});
