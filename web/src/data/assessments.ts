// 조립 작업대 결과(연습·평가)를 DB(build_assessments, 0012)에 남기고, 교수 반 현황에서 학생별로 본다.
// 로그인하지 않았거나 표가 아직 없으면(0012 전) 아무것도 하지 않는다(작업대는 그대로 쓸 수 있다).
import { supabase } from "../supabase";
import type { Fault } from "../build/assembly";
import type { Mistake } from "../build/kit";

export type AssessmentKind = "assembly" | "maintenance";

export interface BuildAssessment {
  /** 조립 작업대 / 정비 작업대 */
  kind: AssessmentKind;
  mode: "practice" | "eval";
  build_class: string;
  frame: string | null;
  score: number;
  passed: boolean;
  minutes: number;
  faults: Fault[];
  mistakes: Mistake[];
}

/** 조립을 끝냈을 때 한 번 남긴다. 성공하면 true */
export async function pushAssessment(userId: string | undefined, a: BuildAssessment): Promise<boolean> {
  if (!supabase || !userId) return false;
  const r = await supabase.from("build_assessments").insert({ ...a, user_id: userId });
  return !r.error;
}

/** 반 학생별 조립·정비 평가 요약: 평가 모드 응시 수·합격 수·최고 점수 */
export interface BuildSummary {
  tries: number;
  passed: number;
  best: number;
}

export async function classBuildAssessments(
  userIds: string[],
  kind: AssessmentKind = "assembly",
): Promise<Map<string, BuildSummary>> {
  const out = new Map<string, BuildSummary>();
  if (!supabase || userIds.length === 0) return out;
  const r = await supabase
    .from("build_assessments")
    .select("user_id, score, passed")
    .eq("mode", "eval")
    .eq("kind", kind)
    .in("user_id", userIds);
  if (r.error) return out;
  for (const x of r.data ?? []) {
    const id = x.user_id as string;
    const s = out.get(id) ?? { tries: 0, passed: 0, best: 0 };
    s.tries += 1;
    if (x.passed) s.passed += 1;
    s.best = Math.max(s.best, Number(x.score));
    out.set(id, s);
  }
  return out;
}
