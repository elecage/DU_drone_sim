/// <reference lib="webworker" />
// 비행 물리를 화면과 분리된 스레드에서 1kHz로 돌린다. 화면 프레임이 떨어져도 물리는 일정하다.
import init, {
  WasmSim,
  assess_build,
  pid_step,
  compare_log,
  compare_log_samples,
  course_segments,
  guide_reference_path,
  guide_segments,
  lesson_reference_path,
  reference_path,
  score_log,
  summarize_log,
} from "../wasm/sim_wasm.js";
import { STATE, type AirframeInfo, type Analysis, type CourseFinal, type FromWorker, type ToWorker } from "./protocol";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: FromWorker) => ctx.postMessage(m);

/** 켜져 있는 과정 장치의 최종 결과(꺼진 장치는 wasm이 오류를 내므로 건너뛴다) */
function courseFinal(s: WasmSim): CourseFinal {
  const get = <T>(f: () => string): T | undefined => {
    try {
      return (JSON.parse(f()) as T | null) ?? undefined;
    } catch {
      return undefined;
    }
  };
  return {
    spray: get(() => s.spray_stats()),
    search: get(() => s.search_stats()),
    recon: get(() => s.recon_stats()),
    inspect: get(() => s.inspect_stats()),
    fpv: get(() => s.fpv_laps()),
  };
}

/** 한 번에 따라잡을 최대 스텝(ms). 탭이 멈췄다 돌아오면 그 사이는 건너뛴다. */
const MAX_CATCHUP_STEPS = 50;

let sim: WasmSim | null = null;
let airframe: unknown = null;
let rulesJson = "";
/** 지금 코스 방향(JSON). 기준 경로·데모·방금 끝난 기록의 채점이 따른다 */
let variantJson = "";
let demoOn = false;
let damageCount = 0;
let paused = false;
let sprayOn = false;
let fpvOn = false;
let searchOn = false;
let reconOn = false;
let last = 0;
let carry = 0;

function analyze(data: Float32Array, v = variantJson): Analysis {
  return {
    comparison: JSON.parse(compare_log(rulesJson, v, data)),
    perSample: compare_log_samples(rulesJson, v, data),
    exam: JSON.parse(score_log(rulesJson, v, data)),
  };
}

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
    const state = sim.state();
    if (sprayOn) post({ type: "state", state, spray: Float64Array.from(sim.spray_state()) });
    else if (fpvOn) post({ type: "state", state, fpv: Float64Array.from(sim.fpv_state()) });
    else if (searchOn) post({ type: "state", state, search: Float64Array.from(sim.search_state()) });
    else if (reconOn) post({ type: "state", state, recon: Float64Array.from(sim.recon_state()) });
    else post({ type: "state", state });
    const dc = state[STATE.damageCount];
    if (dc !== damageCount) {
      damageCount = dc;
      post({ type: "damage", events: JSON.parse(sim.damage_events()) });
    }
    const d = sim.demo_active();
    if (d !== demoOn) {
      demoOn = d;
      post({ type: "demo", on: d });
    }
  }
}

// 메시지는 받은 순서대로 하나씩 처리한다(기체 바꾸기처럼 기다리는 일 뒤에 온 설정이 먼저 처리되지 않게)
let queue: Promise<void> = Promise.resolve();
ctx.onmessage = (ev: MessageEvent<ToWorker>) => {
  queue = queue.then(() => handle(ev.data));
};

async function handle(msg: ToWorker) {
  try {
    switch (msg.type) {
      case "init": {
        await init();
        const json = await (await fetch(msg.airframeUrl)).text();
        const meta = JSON.parse(json) as AirframeInfo;
        airframe = meta;
        rulesJson = msg.rulesJson;
        variantJson = JSON.stringify(msg.variant);
        sim = new WasmSim(json, msg.start[0], msg.start[1], msg.headingDeg);
        sim.set_field(rulesJson);
        last = performance.now();
        setInterval(tick, 4);
        const refPath = reference_path(rulesJson, variantJson);
        ctx.postMessage(
          {
            type: "ready",
            airframeName: meta.name,
            provisional: meta.provisional,
            airframe: meta,
            motorLayout: Array.from(sim.motor_layout()),
            refPath,
            segments: JSON.parse(course_segments(rulesJson, variantJson)),
          } satisfies FromWorker,
          [refPath.buffer],
        );
        break;
      }
      case "spray": {
        if (!sim) break;
        if (sim.is_recording()) post({ type: "recording", on: false });
        if (msg.on) {
          sim.spray_setup(msg.mapJson ?? "", msg.sprayRulesJson ?? "");
          sprayOn = true;
        } else {
          sim.spray_off();
          sim.set_field(rulesJson);
          sprayOn = false;
        }
        sim.reset(msg.start[0], msg.start[1], 0);
        break;
      }
      case "sprayFill":
        sim?.spray_fill(msg.liters);
        break;
      case "sprayBattery":
        sim?.spray_set_battery(msg.pct);
        break;
      case "spraySwitch":
        sim?.spray_switch(msg.on);
        break;
      case "sprayFlow":
        sim?.spray_set_flow(msg.lpm);
        break;
      case "sprayLink":
        sim?.spray_set_link(msg.on, msg.planSpeed);
        break;
      case "sprayLiquid":
        sim?.spray_set_liquid(msg.liters);
        break;
      case "airframe": {
        if (!sim) break;
        if (sim.is_recording()) post({ type: "recording", on: false });
        const json = msg.json ?? (await (await fetch(msg.url)).text());
        const meta = JSON.parse(json) as AirframeInfo;
        sim.set_airframe(json);
        sprayOn = false;
        airframe = meta;
        post({
          type: "airframe",
          airframeName: meta.name,
          provisional: meta.provisional,
          airframe: meta,
          motorLayout: Array.from(sim.motor_layout()),
        });
        break;
      }
      case "acro":
        sim?.set_acro(msg.on);
        break;
      case "altAssist":
        sim?.set_alt_assist(msg.on);
        break;
      case "centeredThrottle":
        sim?.set_centered_throttle(msg.on);
        break;
      case "fpv": {
        if (!sim) break;
        if (sim.is_recording()) post({ type: "recording", on: false });
        if (msg.on) {
          sim.fpv_setup(msg.courseJson ?? "");
          fpvOn = true;
        } else {
          sim.fpv_off();
          sim.set_field(rulesJson);
          fpvOn = false;
        }
        sim.reset(msg.start[0], msg.start[1], msg.headingDeg ?? 0);
        break;
      }
      case "search": {
        if (!sim) break;
        if (sim.is_recording()) post({ type: "recording", on: false });
        if (msg.on) {
          sim.search_setup(msg.mapJson ?? "", msg.seed ?? 1, msg.terrainSeed ?? 0);
          searchOn = true;
        } else {
          sim.search_off();
          sim.set_field(rulesJson);
          searchOn = false;
        }
        sim.reset(msg.start[0], msg.start[1], 0);
        break;
      }
      case "recon": {
        if (!sim) break;
        if (sim.is_recording()) post({ type: "recording", on: false });
        if (msg.on) {
          sim.recon_setup(msg.mapJson ?? "");
          reconOn = true;
        } else {
          sim.recon_off();
          sim.set_field(rulesJson);
          reconOn = false;
        }
        sim.reset(msg.start[0], msg.start[1], 0);
        break;
      }
      case "inspect": {
        if (!sim) break;
        if (sim.is_recording()) post({ type: "recording", on: false });
        if (msg.on) {
          sim.inspect_setup(msg.mapJson ?? "", msg.seed ?? 0);
        } else {
          sim.inspect_off();
          sim.set_field(rulesJson);
        }
        sim.reset(msg.start[0], msg.start[1], 0);
        break;
      }
      case "inspectCamera":
        sim?.inspect_camera(msg.pitch, msg.zoom);
        break;
      case "inspectReport":
        if (sim) post({ type: "inspectReport", result: sim.inspect_report() });
        break;
      case "inspectAnswer":
        sim?.inspect_answer(msg.k, msg.q, msg.choice);
        if (sim) post({ type: "inspectStats", stats: JSON.parse(sim.inspect_stats()) });
        break;
      case "inspectStats":
        if (sim) post({ type: "inspectStats", stats: JSON.parse(sim.inspect_stats()) });
        break;
      case "inspectSwapBattery":
        sim?.inspect_swap_battery();
        if (sim) post({ type: "inspectStats", stats: JSON.parse(sim.inspect_stats()) });
        break;
      case "reconCamera":
        sim?.recon_camera(msg.pitch, msg.zoom, msg.thermal);
        break;
      case "reconNight":
        sim?.recon_night(msg.on);
        break;
      case "orbit":
        if (msg.on) sim?.orbit_start(msg.x, msg.y);
        else sim?.orbit_stop();
        break;
      case "reconAnswer":
        if (sim) post({ type: "reconAnswer", poi: msg.poi, result: sim.recon_answer(msg.poi, msg.q, msg.choice) });
        break;
      case "reconStats":
        if (sim) post({ type: "reconStats", stats: JSON.parse(sim.recon_stats()) });
        break;
      case "searchCamera":
        sim?.search_camera(msg.pitch, msg.zoom, msg.thermal);
        break;
      case "searchEnv":
        sim?.search_env(msg.night, msg.fog, msg.rain, msg.spotlight);
        break;
      case "searchTerrain": {
        if (!sim) break;
        const heights = sim.search_terrain_heights();
        ctx.postMessage(
          { type: "searchTerrain", info: JSON.parse(sim.search_terrain()), heights } satisfies FromWorker,
          [heights.buffer],
        );
        break;
      }
      case "reconReport":
        if (sim) post({ type: "reconReport", result: sim.recon_report() });
        break;
      case "searchDrop":
        if (sim) {
          const j = sim.search_drop();
          post({ type: "searchDrop", drop: j ? JSON.parse(j) : null });
        }
        break;
      case "searchReport":
        if (sim) post({ type: "searchReport", result: sim.search_report() });
        break;
      case "searchGrid": {
        if (!sim || !searchOn) break;
        const grid = sim.search_grid();
        ctx.postMessage(
          {
            type: "searchGrid",
            grid,
            info: JSON.parse(sim.search_grid_info()),
            stats: JSON.parse(sim.search_stats()),
          } satisfies FromWorker,
          [grid.buffer],
        );
        break;
      }
      case "fpvLaps":
        if (sim) post({ type: "fpvLaps", laps: JSON.parse(sim.fpv_laps()) });
        break;
      case "sprayClear":
        sim?.spray_clear();
        break;
      case "sprayGrid": {
        if (!sim || !sprayOn) break;
        const grid = sim.spray_grid();
        ctx.postMessage(
          {
            type: "sprayGrid",
            grid,
            info: JSON.parse(sim.spray_grid_info()),
            stats: JSON.parse(sim.spray_stats()),
          } satisfies FromWorker,
          [grid.buffer],
        );
        break;
      }
      case "guide": {
        const v = JSON.stringify(msg.variant);
        const refPath = guide_reference_path(rulesJson, msg.maneuver, v);
        ctx.postMessage(
          {
            type: "guide",
            segments: JSON.parse(guide_segments(rulesJson, msg.maneuver, v)),
            refPath,
          } satisfies FromWorker,
          [refPath.buffer],
        );
        break;
      }
      case "course": {
        variantJson = JSON.stringify(msg.variant);
        if (!rulesJson) break;
        const refPath = reference_path(rulesJson, variantJson);
        ctx.postMessage(
          {
            type: "course",
            refPath,
            segments: JSON.parse(course_segments(rulesJson, variantJson)),
          } satisfies FromWorker,
          [refPath.buffer],
        );
        break;
      }
      case "sticks":
        sim?.set_sticks(msg.sticks.throttle, msg.sticks.yaw, msg.sticks.pitch, msg.sticks.roll);
        break;
      case "wind":
        sim?.set_wind(msg.wind.speed, msg.wind.fromDeg, msg.wind.gust);
        break;
      case "demo":
        if (!sim) break;
        if (msg.on) {
          if (sim.is_recording()) post({ type: "recording", on: false });
          sim.start_demo(rulesJson, variantJson);
        } else sim.stop_demo();
        break;
      case "lessonDemo":
      case "fpvDemo": {
        if (!sim) break;
        if (sim.is_recording()) post({ type: "recording", on: false });
        const opsJson =
          msg.type === "fpvDemo"
            ? msg.racing
              ? sim.fpv_racing_ops(msg.courseJson, msg.laps, msg.speed)
              : sim.fpv_demo_ops(msg.courseJson, msg.laps, msg.speed)
            : msg.opsJson;
        // 회차 데모도 지금 코스 방향(🧭)을 따른다
        const segments = JSON.parse(sim.start_lesson_demo(rulesJson, opsJson, variantJson));
        const refPath = lesson_reference_path(rulesJson, opsJson, variantJson);
        demoOn = true;
        ctx.postMessage({ type: "demo", on: true, segments, refPath } satisfies FromWorker, [refPath.buffer]);
        break;
      }
      case "autoStart": {
        if (!sim) break;
        try {
          const segments = JSON.parse(sim.start_auto(rulesJson, msg.opsJson));
          demoOn = true;
          post({ type: "demo", on: true, segments });
        } catch (e) {
          post({ type: "error", message: `자동 비행을 시작하지 못했습니다: ${String(e)}` });
        }
        break;
      }
      case "autoPause":
        sim?.auto_pause(msg.on);
        break;
      case "gpsSignal":
        sim?.set_gps_signal(msg.on);
        break;
      case "rtk":
        sim?.set_rtk(msg.on);
        break;
      case "rth":
        if (msg.on) sim?.start_rth();
        else sim?.cancel_rth();
        break;
      case "mode":
        sim?.set_gps_mode(msg.gps);
        break;
      case "arm":
        sim?.arm(msg.on);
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
          const a = analyze(data);
          ctx.postMessage(
            {
              type: "recorded",
              data,
              course: courseFinal(sim),
              summary: JSON.parse(summarize_log(data)),
              ...a,
              meta: {
                formatVersion: WasmSim.log_format_version(),
                sampleHz: WasmSim.log_sample_hz(),
                fields: WasmSim.log_fields(),
                airframe,
              },
            } satisfies FromWorker,
            [data.buffer, a.perSample.buffer],
          );
        }
        break;
      case "analyze": {
        if (!rulesJson) throw new Error("시뮬레이터 준비 전");
        const a = analyze(msg.data, msg.variant ? JSON.stringify(msg.variant) : variantJson);
        ctx.postMessage(
          {
            type: "analyzed",
            id: msg.id,
            data: msg.data,
            summary: JSON.parse(summarize_log(msg.data)),
            analysis: a,
          } satisfies FromWorker,
          [msg.data.buffer, a.perSample.buffer],
        );
        break;
      }
      case "pidStep":
        post({ type: "buildAssessed", id: msg.id, json: pid_step(msg.airframe) });
        break;
      case "assessBuild":
        post({ type: "buildAssessed", id: msg.id, json: assess_build(msg.catalog, msg.spec, msg.template) });
        break;
      case "pause":
        paused = msg.paused;
        break;
    }
  } catch (e) {
    post({ type: "error", message: e instanceof Error ? e.message : String(e) });
  }
}
