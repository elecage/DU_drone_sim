// 반 현황 집계: 학생별 비행 횟수·시간, 모의 평가 결과, 추락 횟수, 최근 비행
import type { FlightRow, MemberRow } from "../data/api";

export interface StudentStat {
  userId: string;
  name: string;
  studentNo: string | null;
  flights: number;
  minutes: number;
  mockExams: number;
  /** 모의 평가 통과(추락 없음, 정지비행 모두 통과, 멈춤·모드 위반 없음) 횟수 */
  mockPassed: number;
  /** 가장 잘한 모의 평가의 정지비행 통과 수 / 전체 */
  bestHover: [number, number] | null;
  crashes: number;
  /** 추락은 아니지만 충돌·파손이 있었던 비행 수 */
  damaged: number;
  last: string | null;
}

/** 채점 결과: 서버가 다시 채점했으면 그것(공식), 아니면 브라우저 채점 */
const examOf = (f: FlightRow) => f.server_score?.exam ?? f.auto_score?.exam;

/** 모의 평가 한 번이 통과했는지: 교수가 확정했으면 그 결과, 아니면 자동 채점 기준 */
export function mockPassed(f: FlightRow): boolean {
  return f.final_score ? f.final_score.pass : autoPassed(f);
}

/** 자동 채점 기준 통과(추락 없음, 정지비행 모두 통과, 멈춤·모드 위반 없음) */
export function autoPassed(f: FlightRow): boolean {
  const a = f.auto_score;
  const e = examOf(f);
  if (!a || !e || a.crashed) return false;
  return e.hover_total > 0 && e.hover_pass === e.hover_total && e.stops === 0 && (e.mode_faults ?? 0) === 0;
}

export function classStats(members: MemberRow[], flights: FlightRow[]): StudentStat[] {
  const by = new Map<string, StudentStat>();
  const ensure = (id: string, name: string, no: string | null) => {
    let s = by.get(id);
    if (!s) {
      s = {
        userId: id,
        name,
        studentNo: no,
        flights: 0,
        minutes: 0,
        mockExams: 0,
        mockPassed: 0,
        bestHover: null,
        crashes: 0,
        damaged: 0,
        last: null,
      };
      by.set(id, s);
    }
    return s;
  };
  for (const m of members)
    if (m.status === "approved") ensure(m.user_id, m.profiles?.display_name ?? "?", m.profiles?.student_no ?? null);
  for (const f of flights) {
    if (f.auto_score?.demo) continue; // 데모 비행 기록은 학생 실력이 아니다
    // 승인된 학생만 센다(교수 본인, 거절·대기 중인 사람의 기록은 빼고)
    const s = by.get(f.user_id);
    if (!s) continue;
    s.flights++;
    s.minutes += f.duration_s / 60;
    if (!s.last || f.started_at > s.last) s.last = f.started_at;
    if (f.auto_score?.crashed) s.crashes++;
    else if (f.auto_score?.damage?.length) s.damaged++;
    if (f.kind === "mock_exam") {
      s.mockExams++;
      if (mockPassed(f)) s.mockPassed++;
      const e = examOf(f);
      if (e && !f.auto_score?.crashed && (!s.bestHover || e.hover_pass > s.bestHover[0]))
        s.bestHover = [e.hover_pass, e.hover_total];
    }
  }
  return [...by.values()].sort((a, b) => (a.studentNo ?? a.name).localeCompare(b.studentNo ?? b.name, "ko"));
}
