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
  | { type: "pause"; paused: boolean };

export type FromWorker =
  | { type: "ready"; airframeName: string; provisional: boolean }
  | { type: "state"; state: Float64Array }
  | { type: "error"; message: string };
