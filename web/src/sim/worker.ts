/// <reference lib="webworker" />
// 비행 물리를 화면과 분리된 스레드에서 1kHz로 돌린다. 화면 프레임이 떨어져도 물리는 일정하다.
import init, { WasmSim, summarize_log } from "../wasm/sim_wasm.js";
import type { FromWorker, ToWorker } from "./protocol";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: FromWorker) => ctx.postMessage(m);

/** 한 번에 따라잡을 최대 스텝(ms). 탭이 멈췄다 돌아오면 그 사이는 건너뛴다. */
const MAX_CATCHUP_STEPS = 50;

let sim: WasmSim | null = null;
let airframe: unknown = null;
let paused = false;
let last = 0;
let carry = 0;

function tick() {
  const now = performance.now();
  const elapsed = now - last;
  last = now;
  if (!sim || paused) return;
  carry += elapsed;
  let steps = Math.floor(carry); // dt = 1ms
  carry -= steps;
  if (steps > MAX_CATCHUP_STEPS) {
    steps = MAX_CATCHUP_STEPS;
    carry = 0;
  }
  if (steps > 0) {
    sim.step(steps);
    post({ type: "state", state: sim.state() });
  }
}

ctx.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  try {
    switch (msg.type) {
      case "init": {
        await init();
        const json = await (await fetch(msg.airframeUrl)).text();
        const meta = JSON.parse(json) as { name: string; provisional: boolean };
        airframe = meta;
        sim = new WasmSim(json, msg.start[0], msg.start[1], msg.headingDeg);
        last = performance.now();
        setInterval(tick, 4);
        post({ type: "ready", airframeName: meta.name, provisional: meta.provisional });
        break;
      }
      case "sticks":
        sim?.set_sticks(msg.sticks.throttle, msg.sticks.yaw, msg.sticks.pitch, msg.sticks.roll);
        break;
      case "mode":
        sim?.set_gps_mode(msg.gps);
        break;
      case "reset":
        if (sim?.is_recording()) post({ type: "recording", on: false });
        sim?.reset(msg.start[0], msg.start[1], msg.headingDeg);
        break;
      case "record":
        if (!sim) break;
        if (msg.on) {
          sim.start_recording();
          post({ type: "recording", on: true });
        } else if (sim.is_recording()) {
          const data = sim.stop_recording();
          post({ type: "recording", on: false });
          ctx.postMessage(
            {
              type: "recorded",
              data,
              summary: JSON.parse(summarize_log(data)),
              meta: {
                formatVersion: WasmSim.log_format_version(),
                sampleHz: WasmSim.log_sample_hz(),
                fields: WasmSim.log_fields(),
                airframe,
              },
            } satisfies FromWorker,
            [data.buffer],
          );
        }
        break;
      case "pause":
        paused = msg.paused;
        break;
    }
  } catch (e) {
    post({ type: "error", message: e instanceof Error ? e.message : String(e) });
  }
};
