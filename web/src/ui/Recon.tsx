// 순찰·감시 화면 조각: 순찰 상태 줄(경로점·발견·오보·배터리), 상황 보고 카드(조준해 발견한 상황의 문항, 숫자키로 답),
// 임무 결과(임무가 끝나야 못 찾은 상황을 알려 줌).
import { isPhone, uiText } from "./phone/usePhone";
import { useEffect, useRef, useState } from "react";
import { RECON, type ReconStats } from "../sim/protocol";
import { HideBtn, ShowBtn } from "./Fold";
import { poiQuestions, type ReconMap } from "../scene/reconfield";

type PoiStat = ReconStats["pois"][number];
/** 찾은 상황인지(예전 기록은 '관찰 마침'으로) */
export const isFound = (p: PoiStat) => p.found ?? p.observed;

/** 임무 완수 조건 중 상황 부분(recon.rs stats의 all_ok와 같음): 3/4 이상 발견, 찾은 상황 문항 80% 이상, 오보 3번까지.
 * 예전 기록(발견 필드 없음)은 모두 맞혀야 */
export function reconCoreOk(s: ReconStats): boolean {
  if (s.found_n === undefined) return s.pois.every((q) => q.correct);
  // 일찍 끝낸 임무에서 아직 안 일어난 상황은 분모에 넣지 않는다
  const n = s.happened_n ?? s.pois.length;
  const qn = s.questions_n ?? 0;
  const cn = s.correct_n ?? 0;
  return s.found_n > 0 && s.found_n * 4 >= n * 3 && cn * 5 >= qn * 4 && (s.false_reports ?? 0) <= 3;
}

/** 발견한 순서(1, 2, …). 못 찾았으면 0 */
export function foundOrder(s: ReconStats | null): number[] {
  if (!s) return [];
  const idx = s.pois.map((p, i) => ({ i, t: isFound(p) ? (p.found_t ?? i) : null }));
  const order = idx.filter((x) => x.t !== null).sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  const out = s.pois.map(() => 0);
  order.forEach((x, n) => (out[x.i] = n + 1));
  return out;
}

/** 순찰 상태(화면 왼쪽 위). rs = recon_state(). 상황이 몇 개인지는 보여 주지 않는다 */
export function ReconBar({ rs, reserve }: { rs: number[]; reserve: number }) {
  const b = rs[RECON.battery];
  const done = rs[RECON.nextWp] >= rs[RECON.wps];
  const [hidden, setHidden] = useState(false);
  if (hidden)
    return (
      <div className="search-bar recon-bar folded">
        <ShowBtn label="순찰 상태" onClick={() => setHidden(false)} />
      </div>
    );
  const falseN = rs[RECON.falseReports] ?? 0;
  return (
    <div className="search-bar recon-bar" aria-label="순찰 상태">
      <span>{done ? "순찰 끝 → 귀환" : `순찰 경로점 ${rs[RECON.nextWp] + 1}/${rs[RECON.wps]}`}</span>
      {!done && rs[RECON.wpDist] >= 0 && <WpGap rs={rs} />}
      <span>발견 {rs[RECON.observed]}건</span>
      {(rs[RECON.orbitOn] ?? 0) > 0.5 && <span className="ok">🔄 선회 {Math.round(rs[RECON.orbitR])}m (O 끝)</span>}
      {(rs[RECON.night] ?? 0) > 0.5 && <span className="muted">🌙 야간</span>}
      {falseN > 0 && <span className="warn">오보 {falseN}</span>}
      <span className={b < reserve ? "bad" : b < reserve + 10 ? "warn" : ""}>
        🔋 {b.toFixed(0)}% <span className="muted">(귀환 {reserve}%)</span>
      </span>
      <span className="muted">
        식별 {Math.round(rs[RECON.detectRange])}m{uiText(" · F 조준점 보고")}
      </span>
      <HideBtn label="상태 줄" onClick={() => setHidden(true)} />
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

/** 지금 답할 문항(처음으로 답하지 않은 문항). 모두 답했으면 -1 */
export function nextQuestion(s: ReconStats | null, poi: number) {
  const a = s?.pois[poi]?.answers;
  if (!a) return 0;
  return a.findIndex((x) => x == null);
}

/** 상황 보고 카드: 조준해 발견한 상황 하나의 문항. 숫자키 1~4로 지금 문항에 답한다(메뉴를 열 필요 없음) */
export function ReconCard({
  map,
  stats,
  poi,
  onAnswer,
  onGo,
  onClose,
}: {
  map: ReconMap;
  stats: ReconStats | null;
  poi: number;
  onAnswer: (q: number, choice: number) => void;
  /** 다른 발견 상황으로(-1 앞, +1 뒤) */
  onGo: (dir: -1 | 1) => void;
  onClose: () => void;
}) {
  const p = map.pois[poi];
  const qs = p ? poiQuestions(p) : [];
  const answers = stats?.pois[poi]?.answers ?? qs.map(() => null);
  const cur = answers.findIndex((a) => a == null);
  const list = useRef<HTMLOListElement>(null);
  // 스마트폰은 카드가 낮다: 답하면 다음 문항이 보이게 올린다
  useEffect(() => {
    if (isPhone() && cur > 0) list.current?.lastElementChild?.scrollIntoView({ block: "start" });
  }, [cur]);
  if (!p) return null;
  const order = foundOrder(stats);
  const foundN = order.filter((n) => n > 0).length;
  return (
    <div className="panel recon-card" role="dialog" aria-label="상황 보고">
      <div className="row sticky-head">
        <strong>🚨 발견 {order[poi] || "?"} · 상황 보고</strong>
        {foundN > 1 && (
          <span className="group">
            <button onClick={() => onGo(-1)} title="앞 발견 상황">
              ◀
            </button>
            <button onClick={() => onGo(1)} title="다음 발견 상황">
              ▶
            </button>
          </span>
        )}
        <button onClick={onClose} title="Esc">
          닫기
        </button>
      </div>
      <div className="muted small">
        짐벌 화면을 보며 답하세요.{" "}
        {!isPhone() && (
          <>
            <kbd>1</kbd>~<kbd>4</kbd> 숫자키로 지금 문항에 답합니다.{" "}
          </>
        )}
        한 번 고른 답은 바꿀 수 없습니다.
      </div>
      <ol className="recon-qs" ref={list}>
        {/* 지금 문항까지만 보인다: 뒷 문항(예: '쓰러진 사람의 옷 색은?')이 앞 문항의 답을 알려 주지 않게 */}
        {qs.slice(0, cur < 0 ? qs.length : cur + 1).map((q, qi) => (
          <li key={qi} className={qi === cur ? "cur" : ""} role="radiogroup" aria-label={q.text}>
            <div className="small">{q.text}</div>
            {q.options.map((o, k) => (
              <label key={o} className="choice">
                <input
                  type="radio"
                  name={`poi-${poi}-${qi}`}
                  disabled={answers[qi] != null}
                  checked={answers[qi] === k}
                  onChange={() => onAnswer(qi, k)}
                />{" "}
                {qi === cur ? <kbd>{k + 1}</kbd> : null} {o}
              </label>
            ))}
          </li>
        ))}
      </ol>
      {cur >= 0 && cur + 1 < qs.length && (
        <div className="muted small">남은 문항 {qs.length - cur - 1}개 — 이 문항에 답하면 다음 문항이 나옵니다</div>
      )}
      {p.path && (
        <div className="small">
          🚗 움직이는 대상 — 놓치지 말고 화면에 담아 따라가세요. 추적 {Math.round(stats?.pois[poi]?.track_s ?? 0)}초
        </div>
      )}
      {cur < 0 && <div className="ok small">✓ 이 상황은 보고를 마쳤습니다</div>}
    </div>
  );
}

/** 상황 자리를 말로: 가까운 순찰 경로점과 출발점에서 본 방향·거리 */
export function describeWhere(map: ReconMap, x: number, y: number): string {
  let best = -1;
  let bd = Infinity;
  map.waypoints.forEach((w, i) => {
    const d = Math.hypot(w[0] - x, w[1] - y);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  const dx = x - map.start[0];
  const dy = y - map.start[1];
  const ns = Math.abs(dy) >= 3 ? `${dy > 0 ? "북쪽" : "남쪽"} ${Math.round(Math.abs(dy))}m` : "";
  const ew = Math.abs(dx) >= 3 ? `${dx > 0 ? "동쪽" : "서쪽"} ${Math.round(Math.abs(dx))}m` : "";
  const fromStart = [ns, ew].filter(Boolean).join("·") || "출발점 바로 옆";
  return `${best >= 0 ? `순찰 경로점 ${best + 1}에서 ${Math.round(bd)}m · ` : ""}출발점에서 ${fromStart}`;
}

/** 임무 결과. reveal = 임무가 끝났거나 리플레이(못 찾은 상황을 알려 줌) */
export function ReconResult({
  map,
  s,
  reveal,
  onSpot,
  onRetry,
  onClose,
}: {
  map: ReconMap;
  s: ReconStats;
  reveal: boolean;
  /** 상황 현장을 3D 화면에서 둘러보기(임무를 마친 뒤) */
  onSpot?: (poi: number) => void;
  /** 없으면(리플레이) 다시 하기 버튼을 숨긴다 */
  onRetry?: () => void;
  onClose: () => void;
}) {
  const qn = s.questions_n ?? s.pois.length;
  const cn = s.correct_n ?? s.pois.filter((p) => p.correct).length;
  const order = foundOrder(s);
  const foundN = s.found_n ?? order.filter((n) => n > 0).length;
  const total = s.happened_n ?? s.pois.length;
  const rows = s.pois
    .map((p, i) => ({ p, i, n: order[i] }))
    .filter((r) => r.n > 0 || reveal)
    .sort((a, b) => (a.n || 99) - (b.n || 99));
  return (
    <div className="panel result recon-result" role="dialog" aria-label="임무 결과">
      <div className="row">
        <strong>📋 임무 결과</strong>
        {/* 아직 날고 있으면(착륙 전) 미완이 아니라 진행 중 */}
        <span className={s.pass ? "ok" : reveal || s.landed_home ? "bad" : "muted"}>
          {s.pass ? "✓ 임무 완수" : reveal || s.landed_home ? "✗ 임무 미완" : "진행 중"}
        </span>
        <button onClick={onClose}>닫기</button>
      </div>
      <table className="list">
        <tbody>
          <tr>
            <td>순찰 경로점</td>
            <td className={s.waypoints_done === s.waypoints_total ? "num ok" : "num"}>
              {s.waypoints_done}/{s.waypoints_total}
            </td>
          </tr>
          <tr>
            <td>발견한 상황</td>
            <td className={reveal ? (foundN * 4 >= total * 3 ? "num ok" : "num bad") : "num"}>
              {reveal ? `${foundN} / ${total}건` : `${foundN}건 (모두 몇 건인지는 임무를 마치면 알려 줍니다)`}
            </td>
          </tr>
          {(s.false_reports ?? 0) > 0 && (
            <tr>
              <td>오보(상황이 없는 곳을 보고)</td>
              <td className={(s.false_reports ?? 0) > 3 ? "num bad" : "num warn"}>{s.false_reports}번</td>
            </tr>
          )}
          <tr>
            <td>상황 보고(맞힌 문항 / 발견한 상황의 문항)</td>
            <td className={qn > 0 && cn * 5 >= qn * 4 ? "num ok" : "num"}>
              {cn} / {qn}
            </td>
          </tr>
          {rows.map(({ p, i, n }) => {
            const mp = map.pois[i];
            const qs = poiQuestions(mp);
            const answers = p.answers ?? [p.answered];
            const nAns = answers.filter((a) => a != null).length;
            const kind = mp.questions?.length ? qs[0].options[qs[0].answer] : mp.name;
            // 임무를 일찍 끝내 아직 일어나지 않은 상황: 셈에 넣지 않고 언제 일어날지만 알려 준다
            if (p.happened === false)
              return (
                <tr key={p.id}>
                  <td className="muted">
                    · 아직 안 일어남 <span className="small">({kind})</span>
                  </td>
                  <td className="num muted">{Math.round(p.t_start ?? 0)}초에 일어날 상황 · 셈 안 함</td>
                </tr>
              );
            return (
              <tr key={p.id}>
                <td>
                  · {n > 0 ? `발견 ${n}` : "못 찾음"}
                  {(answers[0] != null || reveal) && <span className="muted small"> ({kind})</span>}
                  {reveal && (
                    <div className="muted small">
                      📍 {describeWhere(map, mp.pos[0], mp.pos[1])}
                      {mp.report ? ` — 112 신고: “${mp.report}”` : ""}
                      {onSpot && (
                        <button className="mini" onClick={() => onSpot(i)} title="3D 화면에서 그 현장을 둘러봅니다">
                          👁 현장 보기
                        </button>
                      )}
                    </div>
                  )}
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
                <td className={n === 0 ? "num bad" : p.correct ? "num ok" : nAns > 0 ? "num bad" : "num muted"}>
                  {n === 0
                    ? (p.t_start ?? 0) > 0
                      ? `${Math.round(p.t_start ?? 0)}초에 일어남`
                      : "놓침"
                    : (nAns === 0
                        ? "답 안 함"
                        : `${p.correct_n ?? (p.correct ? 1 : 0)}/${p.questions_n ?? qs.length} 맞음`) +
                      (mp.path ? ` · 추적 ${Math.round(p.track_s ?? 0)}초` : "")}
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
        완수 조건: 순찰 경로점을 순서대로 모두 지나고, 일어난 상황의 3/4 이상을 찾아(짐벌 조준점을 맞추고{" "}
        {isPhone() ? "[보고]" : "F"}) 그 문항의 80% 이상을 맞히고, 오보는 3번까지, 배터리가 귀환 기준 아래로 내려가기
        전에 출발점에 착륙.
      </div>
    </div>
  );
}
