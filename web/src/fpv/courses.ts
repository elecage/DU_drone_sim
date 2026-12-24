// FPV 코스 목록: 난이도별 기본 코스(maps/fpv-*.json) + 편집기로 만든 "내 코스"(이 브라우저에 저장).
import intro from "../../../maps/fpv-1-intro.json";
import basic from "../../../maps/fpv-2-basic.json";
import mid from "../../../maps/fpv-3-mid.json";
import adv from "../../../maps/fpv-4-adv.json";
import type { FpvCourse } from "../scene/fpvfield";
import { safeSet } from "../store";

export const BUILTIN_COURSES = [intro, basic, mid, adv] as unknown as FpvCourse[];
export const DEFAULT_COURSE_ID = BUILTIN_COURSES[0].id;

const CUSTOM_KEY = "du-drone-sim.fpv.custom";
const SELECTED_KEY = "du-drone-sim.fpv.course";

export function loadCustomCourses(): FpvCourse[] {
  try {
    const v = JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? (v.filter((c) => !checkCourse(c)) as FpvCourse[]) : [];
  } catch {
    return [];
  }
}
export function saveCustomCourses(list: FpvCourse[]): boolean {
  return safeSet(CUSTOM_KEY, JSON.stringify(list));
}
export const allCourses = () => [...BUILTIN_COURSES, ...loadCustomCourses()];
export const findCourse = (id: string) => allCourses().find((c) => c.id === id);
export const loadSelectedCourse = () => localStorage.getItem(SELECTED_KEY) ?? DEFAULT_COURSE_ID;
export const saveSelectedCourse = (id: string) => safeSet(SELECTED_KEY, id);
export const isBuiltin = (id: string) => BUILTIN_COURSES.some((c) => c.id === id);

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every(num);

/** 코스 JSON이 쓸 수 있는지(불러오기·저장 전에). 문제가 있으면 쉬운 말로 이유, 없으면 null */
export function checkCourse(c: unknown): string | null {
  if (!c || typeof c !== "object") return "코스 파일이 아닙니다";
  const o = c as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id) return "코스 id가 없습니다";
  if (typeof o.title !== "string") return "코스 이름이 없습니다";
  if (!nums(o.pilot, 2) || !nums(o.start, 2)) return "조종자·출발 위치가 없습니다";
  if (!Array.isArray(o.gates) || o.gates.length < 2) return "게이트가 2개 이상 있어야 합니다";
  for (const g of o.gates as Record<string, unknown>[]) {
    if (!g || !nums(g.center, 3) || !num(g.heading_deg) || !num(g.width) || !num(g.height))
      return "게이트 모양이 잘못되었습니다";
    // 1m보다 좁으면 기체(220mm급·프로펠러 포함 약 0.35m)가 지나기 어렵고 데모도 기둥을 피해 돌아간다
    if ((g.width as number) < 1 || (g.height as number) < 0.8) return "게이트가 너무 작습니다(폭 1m·높이 0.8m 이상)";
  }
  if (o.poles !== undefined && (!Array.isArray(o.poles) || !o.poles.every((p) => nums(p, 4))))
    return "깃발 기둥 모양이 잘못되었습니다";
  return null;
}
