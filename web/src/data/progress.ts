// 회차 진도: 브라우저(localStorage)와 DB(lesson_progress, 0011)를 맞춘다.
// 로그인하면 두 곳을 합쳐(먼저 마친 날짜를 남김) 양쪽에 같게 두고, 회차를 마칠 때마다 DB에도 쓴다.
// 표가 아직 없거나(0011 전) 오프라인이면 브라우저에만 남긴다.
import { supabase } from "../supabase";
import { loadDone, saveDone } from "../ui/Curriculum";
import { courseOfWeek } from "../curriculum/curriculum";

/** 반 현황에 세는 과정(1종 실기시험) */
const COURSE = "ts-1jong";

type Done = Record<string, string>;

/** 두 진도를 합친다: 회차마다 먼저 마친 날짜 */
export function mergeDone(a: Done, b: Done): Done {
  const out: Done = { ...a };
  for (const [k, v] of Object.entries(b)) if (!out[k] || v < out[k]) out[k] = v;
  return out;
}

/** 로그인했을 때: DB 진도를 받아 브라우저 진도와 합치고, DB에 없는 것은 올린다. 합친 결과를 돌려준다 */
export async function syncProgress(userId: string): Promise<Done> {
  const local = loadDone();
  if (!supabase) return local;
  const r = await supabase.from("lesson_progress").select("week_id, done_at").eq("user_id", userId);
  if (r.error) return local; // 0011 전이거나 연결 문제: 브라우저 진도만
  const server: Done = Object.fromEntries((r.data ?? []).map((x) => [x.week_id as string, x.done_at as string]));
  const merged = mergeDone(local, server);
  saveDone(merged);
  const up = Object.entries(merged)
    .filter(([k, v]) => server[k] !== v)
    .map(([week_id, done_at]) => ({ user_id: userId, course: courseOfWeek(week_id), week_id, done_at }));
  if (up.length) await supabase.from("lesson_progress").upsert(up);
  return merged;
}

/** 회차를 마쳤을 때 DB에도 쓴다(로그인했을 때만, 실패해도 브라우저에는 남아 있다) */
export async function pushDone(userId: string | undefined, weekId: string, at: string) {
  if (!supabase || !userId) return;
  await supabase
    .from("lesson_progress")
    .upsert(
      { user_id: userId, course: courseOfWeek(weekId), week_id: weekId, done_at: at },
      { ignoreDuplicates: true },
    );
}

/** 반 학생들의 마친 회차 수(교수 반 현황). 표가 없으면 빈 결과 */
export async function classProgress(userIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!supabase || userIds.length === 0) return out;
  const r = await supabase
    .from("lesson_progress")
    .select("user_id, week_id")
    .eq("course", COURSE)
    .in("user_id", userIds);
  if (r.error) return out;
  for (const x of r.data ?? []) out.set(x.user_id as string, (out.get(x.user_id as string) ?? 0) + 1);
  return out;
}
