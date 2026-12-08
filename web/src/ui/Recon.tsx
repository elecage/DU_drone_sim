// 정찰·감시 화면 조각: 임무 상태 줄(경로점·관찰·배터리), 식별 문제(관찰을 마친 지점만 답할 수 있음), 임무 결과.
import { RECON, type ReconStats } from "../sim/protocol";
import type { ReconMap } from "../scene/reconfield";

/** 임무 상태(화면 위). rs = recon_state() */
export function ReconBar({ rs, reserve }: { rs: number[]; reserve: number }) {
  const b = rs[RECON.battery];
  const done = rs[RECON.nextWp] >= rs[RECON.wps];
  return (
    <div className="search-bar recon-bar" aria-label="정찰 상태">
      <span>{done ? "경로점 모두 지남 → 귀환" : `다음 경로점 ${rs[RECON.nextWp] + 1}/${rs[RECON.wps]}`}</span>
      {!done && rs[RECON.wpDist] >= 0 && <WpGap rs={rs} />}
      <span>
        관찰 {rs[RECON.observed]}/{rs[RECON.pois]}
      </span>
      <span className={b < reserve ? "bad" : b < reserve + 10 ? "warn" : ""}>
        🔋 {b.toFixed(0)}% <span className="muted">(귀환 기준 {reserve}%)</span>
      </span>
      <span className="muted">식별 거리 {Math.round(rs[RECON.detectRange])}m</span>
    </div>
  );
}

/** 다음 경로점까지: 수평 거리·높이 차. 위에 왔는데 높이가 안 맞으면 높이를 맞추라고 알린다 */
function WpGap({ rs }: { rs: number[] }) {
  const d = rs[RECON.wpDist];
  const dz = rs[RECON.wpDz];
  const inR = d <= rs[RECON.wpRadius];
  const altOk = Math.abs(dz) <= rs[RECON.wpAltTol];
  const dzTxt = `${dz > 0 ? "+" : ""}${dz.toFixed(0)}m`;
  if (inR && !altOk)
    return (
      <span
        className="warn"
        title={`경로점 위에 왔지만 높이가 ${dzTxt} 다릅니다(±${rs[RECON.wpAltTol]}m 안이어야 지남)`}
      >
        ⚠ 높이 {dzTxt} 맞추기
      </span>
    );
  return (
    <span className={altOk ? "muted" : "warn"}>
      {Math.round(d)}m · 높이 {dzTxt}
    </span>
  );
}

/** 식별 문제: 관심 지점을 3초 이상 식별 거리 안에서 화면에 담아야 답할 수 있다 */
export function ReconIdentify({
  map,
  stats,
  onAnswer,
  onClose,
}: {
  map: ReconMap;
  stats: ReconStats | null;
  onAnswer: (poi: number, choice: number) => void;
  onClose: () => void;
}) {
  return (
    <div className="panel result recon-identify" role="dialog" aria-label="식별 보고">
      <div className="row">
        <strong>🎯 식별 보고</strong>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="muted small">
        관심 지점을 짐벌 카메라로 식별 거리 안에서 {map.observe_s}초 넘게 담으면 답할 수 있습니다. 줌을 쓰면 더 멀리서
        식별합니다. 한 번 고른 답은 바꿀 수 없습니다.
      </div>
      <ol className="judge-cases">
        {map.pois.map((p, i) => {
          const r = stats?.pois[i];
          const observed = !!r?.observed;
          const answered = r?.answered != null;
          return (
            <li key={p.id} role="group" aria-label={`관심 지점 ${p.name}`}>
              <strong>{p.name}</strong>{" "}
              <span className={observed ? "ok small" : "muted small"}>
                {answered
                  ? "✓ 답함"
                  : observed
                    ? "✓ 관찰함"
                    : `관찰 ${(r?.observed_s ?? 0).toFixed(1)} / ${map.observe_s}초`}
              </span>
              <div className="small">{p.question}</div>
              {p.options.map((o, k) => (
                <label key={o} className="choice">
                  <input
                    type="radio"
                    name={`poi-${i}`}
                    disabled={!observed || answered}
                    checked={r?.answered === k}
                    onChange={() => onAnswer(i, k)}
                  />{" "}
                  {o}
                </label>
              ))}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 임무 결과 */
export function ReconResult({
  map,
  s,
  onRetry,
  onClose,
}: {
  map: ReconMap;
  s: ReconStats;
  /** 없으면(리플레이) 다시 하기 버튼을 숨긴다 */
  onRetry?: () => void;
  onClose: () => void;
}) {
  const answered = s.pois.filter((p) => p.answered !== null).length;
  const correct = s.pois.filter((p) => p.correct).length;
  return (
    <div className="panel result recon-result" role="dialog" aria-label="임무 결과">
      <div className="row">
        <strong>📋 임무 결과</strong>
        <span className={s.pass ? "ok" : "bad"}>{s.pass ? "✓ 임무 완수" : "✗ 미완"}</span>
        <button onClick={onClose}>닫기</button>
      </div>
      <table className="list">
        <tbody>
          <tr>
            <td>경로점</td>
            <td className={s.waypoints_done === s.waypoints_total ? "num ok" : "num"}>
              {s.waypoints_done}/{s.waypoints_total}
            </td>
          </tr>
          <tr>
            <td>식별(맞힘 / 답함 / 지점)</td>
            <td className={correct === s.pois.length ? "num ok" : "num"}>
              {correct} / {answered} / {s.pois.length}
            </td>
          </tr>
          {s.pois.map((p, i) => (
            <tr key={p.id}>
              <td>· {p.name}</td>
              <td className={p.correct ? "num ok" : p.answered !== null ? "num bad" : "num muted"}>
                {p.answered === null
                  ? p.observed
                    ? "관찰함, 답 안 함"
                    : "관찰 못 함"
                  : p.correct
                    ? "✓ 맞음"
                    : `✗ (정답: ${map.pois[i].options[map.pois[i].answer]})`}
              </td>
            </tr>
          ))}
          <tr>
            <td>배터리 남음(귀환 기준 {map.reserve_pct}%)</td>
            <td className={s.below_reserve ? "num bad" : "num ok"}>
              {s.battery_pct.toFixed(0)}% · {s.used_wh.toFixed(0)}Wh 씀{s.below_reserve ? " · 기준 아래로 내려감" : ""}
            </td>
          </tr>
          <tr>
            <td>출발점 착륙</td>
            <td className={s.landed_home ? "num ok" : "num"}>{s.landed_home ? "✓" : "아직"}</td>
          </tr>
        </tbody>
      </table>
      {onRetry && (
        <div className="row">
          <button className="on" onClick={onRetry}>
            출발점에서 다시
          </button>
        </div>
      )}
      <div className="muted small">
        완수 조건: 경로점을 순서대로 모두 지나고, 모든 관심 지점을 식별해 맞히고, 배터리가 귀환 기준 아래로 내려가기
        전에 출발점에 착륙.
      </div>
    </div>
  );
}
