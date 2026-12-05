// 메인 스레드 ↔ 시뮬레이션 Worker 메시지 형식.
// STATE 인덱스는 crates/sim-wasm/src/lib.rs 의 state() 순서와 같아야 한다.

export const STATE = {
  t: 0,
  x: 1,
  y: 2,
  z: 3,
  qx: 4,
  qy: 5,
  qz: 6,
  qw: 7,
  vx: 8,
  vy: 9,
  vz: 10,
  skidAlt: 11,
  headingDeg: 12,
  onGround: 13,
} as const;
export const STATE_LEN = 14;

export interface Sticks {
  throttle: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export type ToWorker =
  | { type: "init"; airframeUrl: string; start: [number, number]; headingDeg: number }
  | { type: "sticks"; sticks: Sticks }
  | { type: "mode"; gps: boolean }
  | { type: "reset"; start: [number, number]; headingDeg: number }
  | { type: "pause"; paused: boolean }
  | { type: "record"; on: boolean };

export type FromWorker =
  | { type: "ready"; airframeName: string; provisional: boolean }
  | { type: "state"; state: Float64Array }
  | { type: "error"; message: string }
  /** 기록 상태가 바뀜(리셋하면 진행 중 기록은 버려진다) */
  | { type: "recording"; on: boolean }
  /** 기록 종료 결과. data는 f32 평면 배열(칸 순서는 meta.fields), summary는 sim-core 요약 JSON */
  | { type: "recorded"; data: Float32Array; summary: FlightSummary; meta: LogMeta };

export interface LogMeta {
  formatVersion: number;
  sampleHz: number;
  fields: string[];
  airframe: unknown;
}

/** crates/sim-core/src/record.rs 의 FlightSummary */
export interface FlightSummary {
  kind: "summary";
  format_version: number;
  samples: number;
  duration_s: number;
  airborne_s: number;
  max_skid_alt_m: number;
  max_horizontal_speed_mps: number;
  distance_m: number;
  atti_ratio: number;
}
