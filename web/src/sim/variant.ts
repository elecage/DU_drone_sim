import { safeSet } from "../store";
// 시험관이 정하는 코스 방향(삼각비행 시작 쪽, 원주비행 방향, 비상착륙장). crates/sim-core/src/course.rs 의 ExamVariant.
// 시험장·시험관마다 다르므로 연습·데모·모의 평가·채점이 모든 경우를 다룬다.

export interface ExamVariant {
  /** 삼각비행을 오른쪽(D지점)부터 */
  triangle_right_first: boolean;
  /** 원주비행 반시계 방향(D → C → B) */
  circle_ccw: boolean;
  /** 비상착륙을 왼쪽 비상착륙장으로 */
  emergency_left: boolean;
  /** 측풍접근을 왼쪽(B지점)에서, 기수 좌측(바람이 왼쪽에서 불 때) */
  crosswind_left: boolean;
}

export const DEFAULT_VARIANT: ExamVariant = {
  triangle_right_first: false,
  circle_ccw: false,
  emergency_left: false,
  crosswind_left: false,
};

export function randomVariant(rand: () => number = Math.random): ExamVariant {
  return {
    triangle_right_first: rand() < 0.5,
    circle_ccw: rand() < 0.5,
    emergency_left: rand() < 0.5,
    crosswind_left: rand() < 0.5,
  };
}

/**
 * 측풍접근은 바람이 불어오는 쪽에서 한다: 바람이 왼쪽(조종자 기준)에서 불면 왼쪽(B), 오른쪽이면 오른쪽(D).
 * 바람이 없거나 앞뒤에서 불면 null(정하지 않음)
 */
export function crosswindSideFor(wind: { speed: number; fromDeg: number }): boolean | null {
  if (wind.speed <= 0) return null;
  const s = Math.sin((wind.fromDeg * Math.PI) / 180); // + = 오른쪽에서
  if (Math.abs(s) < 0.3) return null;
  return s < 0;
}

export const sameVariant = (a: ExamVariant, b: ExamVariant) =>
  a.triangle_right_first === b.triangle_right_first &&
  a.circle_ccw === b.circle_ccw &&
  a.emergency_left === b.emergency_left &&
  a.crosswind_left === b.crosswind_left;

/** 저장된 값(없거나 깨졌으면 기본) */
export function parseVariant(v: unknown): ExamVariant {
  const o = (v && typeof v === "object" ? v : {}) as Partial<ExamVariant>;
  return {
    triangle_right_first: !!o.triangle_right_first,
    circle_ccw: !!o.circle_ccw,
    emergency_left: !!o.emergency_left,
    crosswind_left: !!o.crosswind_left,
  };
}

const KEY = "du-drone-sim.variant";
export function loadVariant(): ExamVariant {
  try {
    return parseVariant(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return DEFAULT_VARIANT;
  }
}
export function saveVariant(v: ExamVariant) {
  safeSet(KEY, JSON.stringify(v));
}

export const TRIANGLE_TEXT = (v: ExamVariant) => (v.triangle_right_first ? "오른쪽(D)부터" : "왼쪽(B)부터");
export const CIRCLE_TEXT = (v: ExamVariant) => (v.circle_ccw ? "반시계 방향(D → C → B)" : "시계 방향(B → C → D)");
export const EMERGENCY_TEXT = (v: ExamVariant) => (v.emergency_left ? "왼쪽 비상착륙장" : "오른쪽 비상착륙장");
export const CROSSWIND_TEXT = (v: ExamVariant) =>
  v.crosswind_left ? "왼쪽(B지점, 바람이 왼쪽에서)" : "오른쪽(D지점, 바람이 오른쪽에서)";

/** "삼각 왼쪽(B)부터 · 원주 시계 방향(B → C → D) · 비상착륙 오른쪽 비상착륙장" */
export function variantText(v: ExamVariant): string {
  return `삼각비행 ${TRIANGLE_TEXT(v)} · 원주비행 ${CIRCLE_TEXT(v)} · 비상착륙 ${EMERGENCY_TEXT(v)} · 측풍접근 ${v.crosswind_left ? "왼쪽(B)" : "오른쪽(D)"}`;
}

/** 짧게: "삼각 B→ · 원주 시계 · 비상 우" */
export function variantShort(v: ExamVariant): string {
  return `삼각 ${v.triangle_right_first ? "D" : "B"}부터 · 원주 ${v.circle_ccw ? "반시계" : "시계"} · 비상 ${v.emergency_left ? "좌" : "우"} · 측풍 ${v.crosswind_left ? "B" : "D"}`;
}

/** 시험관 지시처럼 읽어 준다 */
export function variantSpeech(v: ExamVariant): string {
  return `삼각비행은 ${v.triangle_right_first ? "오른쪽" : "왼쪽"}부터, 원주비행은 ${v.circle_ccw ? "반시계" : "시계"} 방향, 비상착륙은 ${v.emergency_left ? "왼쪽" : "오른쪽"} 비상착륙장, 측풍접근은 ${v.crosswind_left ? "왼쪽 B지점" : "오른쪽 D지점"}입니다.`;
}
