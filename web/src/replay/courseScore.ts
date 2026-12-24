// 과정 비행의 채점 요약: 기록을 끝낼 때의 과정 결과로 그 과정의 기준(시험장 채점표가 아님)을 한 줄로 쓴다.
// 기록 결과 창·교수 기록 목록·리플레이 채점표가 같은 말을 쓴다.
import { FPV, type CourseFinal, type InspectStats } from "../sim/protocol";
import { missionAt, type MissionLog } from "./mission";
import { sprayPass, type SprayGoal } from "../spray/site";

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 점검 완료 기준: 모두 발견·문항 80%·이격 거리·배터리·출발점 착륙(임무 종료와 같다) */
export const inspectPass = (s: InspectStats) =>
  s.total > 0 &&
  s.found_n === s.total &&
  s.correct_n >= s.questions_n * 0.8 &&
  s.too_close_s < 1 &&
  !s.below_reserve &&
  s.landed_home;

export interface CourseSummary {
  /** 그 과정 기준 통과(완수) 여부 */
  pass: boolean;
  text: string;
}

export function courseSummary(
  f: CourseFinal | undefined,
  opts: { sprayGoal?: SprayGoal | null; fpvTarget?: number } = {},
): CourseSummary | null {
  if (!f) return null;
  if (f.recon) {
    const r = f.recon;
    const ok = r.correct_n ?? r.pois.filter((p) => p.correct).length;
    const all = r.questions_n ?? r.pois.length;
    return {
      pass: r.pass,
      text: `${r.pass ? "임무 완수" : "임무 미완"} · 경로점 ${r.waypoints_done}/${r.waypoints_total} · 상황 보고 ${ok}/${all}문항 · 출발점 착륙 ${r.landed_home ? "✓" : "✗"}`,
    };
  }
  if (f.inspect) {
    const s = f.inspect;
    const pass = inspectPass(s);
    return {
      pass,
      text: `${pass ? "점검 완료" : "점검 미완"} · 결함 ${s.found_n}/${s.total}곳 · 보고 ${s.correct_n}/${s.questions_n}문항 · 오보 ${s.false_reports}`,
    };
  }
  if (f.search) {
    const s = f.search;
    return {
      pass: s.total > 0 && s.found === s.total,
      text: `발견 ${s.found}/${s.total}명 · 본 면적 ${pct(s.coverage)} · 오보 ${s.false_reports}`,
    };
  }
  if (f.fpv) {
    const l = f.fpv;
    const target = opts.fpvTarget ?? 0;
    return {
      pass: l.finished,
      text: `${l.finished ? `${target ? `${target}랩 ` : ""}완주` : "완주 전"} · 마친 랩 ${l.laps.length}${l.best !== null ? ` · 최고 ${l.best.toFixed(2)}초` : ""}`,
    };
  }
  if (f.spray) {
    const s = f.spray;
    const pass = sprayPass(s, opts.sprayGoal);
    return {
      pass,
      text: `${pass ? "기준 통과" : "기준 미달"}${opts.sprayGoal ? "(회차 기준)" : ""} · 적정 ${pct(s.ok_ratio)} · 미살포 ${pct(s.under_ratio)} · 뿌린 양 ${s.sprayed_l.toFixed(2)}L`,
    };
  }
  return null;
}

/** 과정 기록(임무 장치 기록) 하나의 채점 요약 */
export function missionSummary(m: MissionLog | undefined): CourseSummary | null {
  if (!m?.final) return null;
  const last = m.final.fpv ? missionAt(m, Infinity) : null;
  return courseSummary(m.final, { sprayGoal: m.sprayGoal, fpvTarget: last?.[FPV.target] });
}
