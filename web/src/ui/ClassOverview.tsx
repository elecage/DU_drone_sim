// 교수용 반 현황: 학생별 비행 횟수·시간, 모의 평가 결과, 추락 횟수, 최근 비행.
// 반 비행 기록(flights)만으로 계산한다(원본 로그는 받지 않는다).
import type { FlightRow, MemberRow } from "../data/api";
import { classStats } from "./classStats";
import { curriculum } from "../curriculum/curriculum";
import type { BuildSummary } from "../data/assessments";

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });

export function ClassOverview({
  members,
  flights,
  progress,
  builds,
  maint,
}: {
  members: MemberRow[];
  flights: FlightRow[];
  /** 학생별 마친 회차 수(lesson_progress) */
  progress?: Map<string, number>;
  /** 학생별 조립 평가(build_assessments, 평가 모드) */
  builds?: Map<string, BuildSummary>;
  /** 학생별 정비 평가(build_assessments kind=maintenance, 평가 모드) */
  maint?: Map<string, BuildSummary>;
}) {
  const cell = (m: Map<string, BuildSummary> | undefined, id: string) => {
    const b = m?.get(id);
    return <td className={(b?.passed ?? 0) > 0 ? "ok" : ""}>{b ? `${b.passed}/${b.tries} · ${b.best}점` : "-"}</td>;
  };
  const weeks = curriculum.weeks.length;
  const stats = classStats(members, flights);
  if (stats.length === 0) return <div className="muted">아직 승인된 학생이 없습니다.</div>;
  const total = stats.reduce((n, s) => n + s.flights, 0);
  const crashes = stats.reduce((n, s) => n + s.crashes, 0);
  return (
    <>
      <div className="muted small">
        학생 {stats.length}명 · 비행 {total}회 · 추락 {crashes}회 (데모 기록 제외, 최근 {flights.length}건 기준)
      </div>
      <table className="list class-overview">
        <thead>
          <tr>
            <th>학생</th>
            <th title="비행 횟수 · 총 비행 시간">비행</th>
            <th title={`회차 연습을 끝까지 마친 회차 수 / ${weeks}회차`}>회차</th>
            <th title="모의 평가 통과 / 응시 (교수님이 확정한 점수, 확정 전이면 자동 채점 기준: 추락 없음, 정지비행 모두 통과, 멈춤·모드 위반 없음)">
              모의 평가
            </th>
            <th title="가장 잘한 모의 평가의 정지비행 통과 수">정지비행</th>
            <th title="추락한 비행 수 (충돌·파손만 있었던 비행 수)">추락</th>
            <th title="드론 조립 평가 모드: 합격 / 응시 · 최고 점수(70점 이상이고 치명 결함이 없으면 합격)">
              조립 평가
            </th>
            <th title="정비 작업대 평가 모드: 합격 / 응시 · 최고 점수(숨겨 둔 고장을 찾아 수리하기)">정비 평가</th>
            <th>최근</th>
          </tr>
        </thead>
        <tbody>
          {stats.map((s) => (
            <tr key={s.userId}>
              <td>
                {s.name}
                {s.studentNo && <span className="muted small"> {s.studentNo}</span>}
              </td>
              <td>
                {s.flights}회 · {Math.round(s.minutes)}분
              </td>
              <td className={(progress?.get(s.userId) ?? 0) >= weeks ? "ok" : ""}>
                {progress?.get(s.userId) ?? 0}/{weeks}
              </td>
              <td className={s.mockPassed ? "ok" : ""}>{s.mockExams ? `${s.mockPassed}/${s.mockExams}` : "-"}</td>
              <td>{s.bestHover ? `${s.bestHover[0]}/${s.bestHover[1]}` : "-"}</td>
              <td className={s.crashes ? "bad" : ""}>
                {s.crashes}
                {s.damaged > 0 && <span className="muted small"> ({s.damaged})</span>}
              </td>
              {cell(builds, s.userId)}
              {cell(maint, s.userId)}
              <td>{s.last ? fmtDate(s.last) : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
