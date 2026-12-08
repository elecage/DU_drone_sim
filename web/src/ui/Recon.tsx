// 정찰·감시 화면 조각: 임무 상태 줄(경로점·관찰·배터리), 식별 문제(관찰을 마친 지점만 답할 수 있음), 임무 결과.
import { useState } from "react";
import { RECON, type ReconStats } from "../sim/protocol";
import { HideBtn, ShowBtn } from "./Fold";
import { poiQuestions, type ReconMap } from "../scene/reconfield";

/** 임무 상태(화면 위). rs = recon_state() */
export function ReconBar({ rs, reserve }: { rs: number[]; reserve: number }) {
  const b = rs[RECON.battery];
  const done = rs[RECON.nextWp] >= rs[RECON.wps];
  const [hidden, setHidden] = useState(false);
  if (hidden)
    return (
      <div className="search-bar recon-bar folded">
        <ShowBtn label="정찰 상태" onClick={() => setHidden(false)} />
      </div>
    );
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
      <HideBtn label="정찰 상태 줄" onClick={() => setHidden(true)} />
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

/** 상황 보고: 신고 지점을 3초 이상 식별 거리 안에서 화면에 담아야 답할 수 있다. 지점마다 여러 문항 */
export function ReconIdentify({
  map,
  stats,
  onAnswer,
  onClose,
}: {
  map: ReconMap;
  stats: ReconStats | null;
  onAnswer: (poi: number, q: number, choice: number) => void;
  onClose: () => void;
}) {
  return (
    <div className="panel result recon-identify" role="dialog" aria-label="식별 보고">
      <div className="row sticky-head">
        <strong>🎯 상황 보고</strong>
        <span className="muted small">F 키·Esc로도 닫힘</span>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="muted small">
        신고 지점을 짐벌 카메라로 식별 거리 안에서 {map.observe_s}초 넘게 담으면 답할 수 있습니다. 줌을 쓰면 더 멀리서
        식별합니다. 한 번 고른 답은 바꿀 수 없습니다.
      </div>
      <ol className="judge-cases">
        {map.pois.map((p, i) => {
          const r = stats?.pois[i];
          const observed = !!r?.observed;
          const qs = poiQuestions(p);
          const answers = r?.answers ?? [r?.answered ?? null];
          const nAns = answers.filter((a) => a != null).length;
          return (
            <li key={p.id} role="group" aria-label={`관심 지점 ${p.name}`}>
              <strong>{p.name}</strong>{" "}
              <span className={observed ? "ok small" : "muted small"}>
                {nAns >= qs.length
                  ? "✓ 보고함"
                  : observed
                    ? `✓ 관찰함 · 답 ${nAns}/${qs.length}`
                    : `관찰 ${(r?.observed_s ?? 0).toFixed(1)} / ${map.observe_s}초`}
              </span>
              {p.report && <div className="small muted">📞 {p.report}</div>}
              {qs.map((q, qi) => (
                <div key={qi} className="recon-q" role="radiogroup" aria-label={q.text}>
                  <div className="small">
                    {qs.length > 1 ? `${qi + 1}. ` : ""}
                    {q.text}
                  </div>
                  {q.options.map((o, k) => (
                    <label key={o} className="choice">
                      <input
                        type="radio"
                        name={`poi-${i}-${qi}`}
                        disabled={!observed || answers[qi] != null}
                        checked={answers[qi] === k}
                        onChange={() => onAnswer(i, qi, k)}
                      />{" "}
                      {o}
                    </label>
                  ))}
                </div>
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
  const qn = s.questions_n ?? s.pois.length;
  const cn = s.correct_n ?? s.pois.filter((p) => p.correct).length;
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
            <td>상황 보고(맞힌 문항 / 전체)</td>
            <td className={cn * 5 >= qn * 4 ? "num ok" : "num"}>
              {cn} / {qn}
            </td>
          </tr>
          {s.pois.map((p, i) => {
            const mp = map.pois[i];
            const qs = poiQuestions(mp);
            const answers = p.answers ?? [p.answered];
            const nAns = answers.filter((a) => a != null).length;
            return (
              <tr key={p.id}>
                <td>
                  · {p.name}
                  {mp.questions?.length && answers[0] != null ? (
                    <span className="muted small"> ({qs[0].options[qs[0].answer]})</span>
                  ) : null}
                  {nAns > 0 && (
                    <ul className="recon-answers small">
                      {qs.map((q, qi) => {
                        const a = answers[qi];
                        if (a == null)
                          return (
                            <li key={qi} className="muted">
                              {q.text} — 답 안 함
                            </li>
                          );
                        const ok = a === q.answer;
                        return (
                          <li key={qi} className={ok ? "ok" : "bad"}>
                            {q.text} {ok ? "✓" : `✗ (정답: ${q.options[q.answer]})`}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </td>
                <td className={p.correct ? "num ok" : nAns > 0 ? "num bad" : "num muted"}>
                  {nAns === 0
                    ? p.observed
                      ? "관찰함, 답 안 함"
                      : "관찰 못 함"
                    : `${p.correct_n ?? (p.correct ? 1 : 0)}/${p.questions_n ?? qs.length} 맞음`}
                </td>
              </tr>
            );
          })}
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
        완수 조건: 경로점을 순서대로 모두 지나고, 모든 신고 지점을 관찰해 문항의 80% 이상을 맞히고, 배터리가 귀환 기준
        아래로 내려가기 전에 출발점에 착륙.
      </div>
    </div>
  );
}
