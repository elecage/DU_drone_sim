// 실기시험 자동 채점표: 정지비행(위치·고도·기수·시간)과 이동 구간(머뭇거림·멈춤·기수 이탈).
// 행을 누르면 리플레이가 그 시각으로 이동한다.
import rules from "../../../rules/ts-1jong.json";
import type { ExamScore, PreflightScore, StickCheckResult } from "../sim/protocol";
import { variantText } from "../sim/variant";

const MANEUVER_NAME: Record<string, string> = Object.fromEntries(rules.maneuvers.map((m) => [m.id, m.name]));
const tol = rules.tolerances;

export function ExamView({ exam, onSeek }: { exam: ExamScore; onSeek?: (t: number) => void }) {
  const faultsMoves = exam.moves.filter((m) => m.faults.length > 0);
  const allPass = exam.hover_pass === exam.hover_total;
  return (
    <div className="exam">
      <div className="exam-sum">
        <span className={allPass ? "ok" : "bad"}>
          {allPass ? "✓" : "✗"} 정지비행 {exam.hover_pass}/{exam.hover_total} 통과
        </span>
        <span className={exam.hesitations ? "warn" : "muted"}>머뭇거림 {exam.hesitations}</span>
        <span className={exam.stops ? "bad" : "muted"}>멈춤 {exam.stops}</span>
        <span className={exam.heading_faults ? "warn" : "muted"}>기수 이탈 {exam.heading_faults}</span>
        <span className={exam.mode_faults ? "bad" : "muted"} title="자세모드(ATTI)로 해야 하는 기동을 GPS 모드로 비행">
          모드 위반 {exam.mode_faults ?? 0}
        </span>
      </div>
      {exam.variant && <div className="small">🧭 코스: {variantText(exam.variant)}</div>}
      {exam.preflight && <PreflightLine p={exam.preflight} />}
      {exam.postflight && <PostflightLine p={exam.postflight} />}
      {exam.stick_checks && exam.stick_checks.length > 0 && <StickCheckLine checks={exam.stick_checks} />}
      <div className="muted small">
        기준: 위치 {tol.position_radius_m}m 이내 · 고도는 코스 높이(이륙 후 정지 4m)에서 ±{tol.altitude_band_m}m · 기수
        ±{tol.heading_tolerance_deg}° · {tol.hover_min_s}초(E지점 {tol.e_point_hover_s[0]}초) 이상 연속. 이동 중{" "}
        {tol.stop_speed_mps}m/s 미만으로 {tol.hesitation_min_s}초 이상 느려지면 머뭇거림, {tol.stop_fault_s}초 이상이면
        멈춤.
      </div>
      <table className="list exam-table">
        <thead>
          <tr>
            <th>정지비행</th>
            <th>버틴 시간</th>
            <th>위치</th>
            <th>고도</th>
            <th>기수</th>
            <th>판정</th>
          </tr>
        </thead>
        <tbody>
          {exam.hovers.map((h) => (
            <tr
              key={h.segment}
              className={onSeek ? "clickable" : ""}
              onClick={() => onSeek?.(h.hold_t0)}
              title={h.faults.join(", ")}
            >
              <td>
                <span className="muted small">{MANEUVER_NAME[h.maneuver]}</span>
                <br />
                {h.label}
              </td>
              <td className="num">
                {h.longest_hold_s.toFixed(1)} / {h.required_s.toFixed(0)}s
              </td>
              <td className={`num ${h.max_pos_m > tol.position_radius_m ? "warn" : ""}`}>
                {h.longest_hold_s > 0 ? `${h.max_pos_m.toFixed(2)}m` : "-"}
              </td>
              <td className={`num ${h.max_alt_m > tol.altitude_band_m ? "warn" : ""}`}>
                {h.longest_hold_s > 0 ? `±${h.max_alt_m.toFixed(2)}m` : "-"}
              </td>
              <td className={`num ${h.max_heading_deg > tol.heading_tolerance_deg ? "warn" : ""}`}>
                {h.longest_hold_s > 0 ? `${h.max_heading_deg.toFixed(0)}°` : "-"}
              </td>
              <td className={`nowrap ${h.pass ? "ok" : "bad"}`}>
                {h.pass ? "✓ 통과" : h.attempted ? "✗ 미달" : "✗ 안 함"}
                {h.pass && h.faults.length > 0 && <span className="warn"> · 이탈</span>}
                {!h.pass && h.faults.length > 0 && <div className="muted small hover-why">{h.faults.join(", ")}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {faultsMoves.length > 0 ? (
        <table className="list exam-table">
          <thead>
            <tr>
              <th>이동 구간</th>
              <th>감점 사유</th>
            </tr>
          </thead>
          <tbody>
            {faultsMoves.map((m) => (
              <tr key={m.segment} className={onSeek ? "clickable" : ""} onClick={() => onSeek?.(m.t0)}>
                <td>
                  <span className="muted small">{MANEUVER_NAME[m.maneuver]}</span>
                  <br />
                  {m.label}
                </td>
                <td className="warn">{m.faults.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="ok small">✓ 이동 구간: 머뭇거림·멈춤·기수 이탈 없음</div>
      )}
      <div className="muted small">
        자동 채점은 참고용이며, 최종 판정은 교수가 확인합니다. 기준값은 규정팩 초안({rules.version})입니다.
      </div>
    </div>
  );
}

/** 이륙 후 조종면 점검: 축마다 스틱을 실제로 움직여 본 뒤 "○○ 이상 무"를 외쳤는지(참고, 감점 기준 없음) */
export function StickCheckLine({ checks }: { checks: StickCheckResult[] }) {
  const all = checks.every((c) => c.done);
  return (
    <div className="exam-pre stick-check">
      <span className={all ? "ok" : "warn"}>{all ? "✓" : "△"} 조종면 점검</span>
      {checks.map((c) => (
        <span key={c.axis} className={c.done ? "ok" : "warn"}>
          {" "}
          · {c.name} {c.done ? "✓" : "✗ 움직여 보지 않음"}
        </span>
      ))}
      {!all && (
        <div className="muted small">
          이상 무를 외치기 전에 그 스틱을 양쪽으로 살짝 움직여 기체가 따라 움직이는지 보세요. 규정팩에 감점 기준이 없어
          참고로만 보여 줍니다.
        </div>
      )}
    </div>
  );
}

/** 모의 평가의 비행 전 기체 점검 결과 한 줄 */
/** 비행 후 점검: 착륙·시동 정지 뒤 부위 확인, 기록 */
export function PostflightLine({ p }: { p: PreflightScore }) {
  const stopped = !p.ended_airborne && !p.ended_armed;
  const good = stopped && p.done;
  return (
    <div className="exam-pre">
      <span className={good ? "ok" : stopped && p.total - p.skipped.length > 0 ? "warn" : "bad"}>
        {good ? "✓" : "✗"} 비행 후 점검 {p.total - p.skipped.length}/{p.total}곳 확인
        {p.duration_s > 0 ? ` · ${p.duration_s}초` : ""}
      </span>
      {p.ended_airborne ? (
        <span className="bad"> · 착륙하기 전에 평가 종료</span>
      ) : p.ended_armed ? (
        <span className="bad"> · 시동을 끄기 전에 평가 종료</span>
      ) : null}
      {p.bad.length > 0 && <span className="warn"> · 불량 표시: {p.bad.join(", ")}</span>}
      {p.skipped.length > 0 && p.skipped.length < p.total && (
        <div className="muted small">확인하지 않은 곳: {p.skipped.join(", ")}</div>
      )}
    </div>
  );
}

export function PreflightLine({ p }: { p: PreflightScore }) {
  const missed = p.defect && !(p.defect.found && p.defect.repaired);
  const good = p.done && !p.armed_before_done && p.bad.length === 0 && !missed;
  return (
    <div className="exam-pre">
      <span className={good ? "ok" : p.done && !p.armed_before_done && !missed ? "warn" : "bad"}>
        {good ? "✓" : "✗"} 비행 전 점검 {p.total - p.skipped.length}/{p.total}곳 확인
        {p.duration_s > 0 ? ` · ${p.duration_s}초` : ""}
      </span>
      {p.armed_before_done && <span className="bad"> · 점검을 마치기 전에 시동</span>}
      {p.defect && (
        <span className={!p.defect.found ? "bad" : p.defect.repaired ? "ok" : "warn"}>
          {" "}
          · {!p.defect.found ? "✗ 이상 놓침" : p.defect.repaired ? "✓ 이상 발견·수리" : "△ 이상 발견, 수리 안 함"}:{" "}
          {p.defect.text}
        </span>
      )}
      {p.bad.length > 0 && <span className="warn"> · 불량 표시: {p.bad.join(", ")}</span>}
      {p.skipped.length > 0 && <div className="muted small">확인하지 않은 곳: {p.skipped.join(", ")}</div>}
    </div>
  );
}
