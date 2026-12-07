// 가이드 비행 화면: 시작 창(기동·안내 수준 고르기), 비행 중 안내 창(지금 할 일·조작법·구호·편차), 끝나면 기동별 결과.
import { useState } from "react";
import rules from "../../../rules/ts-1jong.json";
import { curriculum } from "../curriculum/curriculum";
import { DETAIL_LABEL, PRACTICE_WEEK, maneuverName, weak, type Detail, type ManeuverResult } from "../guide/guide";
import type { GuideView } from "../guide/run";
import type { StickMode } from "../input/input";
import { variantText, type ExamVariant } from "../sim/variant";
import { LiveSticks, describeSticks, type StickValues } from "./Curriculum";

const TOL = rules.tolerances;
const MANEUVERS = rules.maneuvers.map((m) => m.id);

export function GuideStart({
  variant,
  onStart,
  onCancel,
}: {
  variant: ExamVariant;
  onStart: (maneuver: string, detail: Detail) => void;
  onCancel: () => void;
}) {
  const [maneuver, setManeuver] = useState("");
  const [detail, setDetail] = useState<Detail>("full");
  return (
    <div className="checklist-backdrop">
      <div className="panel exam-confirm guide-start" role="dialog" aria-label="가이드 비행 시작">
        <strong>🧑‍🏫 가이드 비행</strong>
        <div className="small">
          시험 코스를 직접 비행하는 동안 다음 동작, 조종기 조작, 구호를 알려 주고 벗어나면 음성으로 바로잡아 줍니다.
        </div>
        <label className="small">
          비행할 기동{" "}
          <select aria-label="비행할 기동" value={maneuver} onChange={(e) => setManeuver(e.target.value)}>
            <option value="">시험 코스 전체(기록·채점)</option>
            {MANEUVERS.map((id) => (
              <option key={id} value={id}>
                {maneuverName(id)}만
              </option>
            ))}
          </select>
        </label>
        <div className="small">안내 수준</div>
        {(Object.keys(DETAIL_LABEL) as Detail[]).map((d) => (
          <label key={d} className="choice">
            <input type="radio" name="guide-detail" checked={detail === d} onChange={() => setDetail(d)} />{" "}
            {DETAIL_LABEL[d]}
          </label>
        ))}
        <div className="muted small">🧭 코스 방향: {variantText(variant)} (메뉴의 🧭 코스 방향에서 바꿈)</div>
        <div className="row">
          <button className="on" onClick={() => onStart(maneuver, detail)}>
            시작
          </button>
          <button onClick={onCancel}>취소</button>
        </div>
      </div>
    </div>
  );
}

const STATUS_TEXT = { ok: "좋음", warn: "가장자리", bad: "벗어남" } as const;

export function GuidePanel({
  title,
  view,
  results,
  sticks,
  mode,
  onRepeat,
  onRetry,
  onSkip,
  onStop,
  onPractice,
}: {
  title: string;
  view: GuideView;
  results: ManeuverResult[];
  sticks: StickValues | null;
  mode: StickMode;
  onRepeat: () => void;
  onRetry: () => void;
  onSkip: () => void;
  onStop: () => void;
  /** 약한 기동의 회차 연습으로 */
  onPractice: (week: number) => void;
}) {
  const s = view.step;
  const d = view.dev;
  return (
    <div className="panel coach guide-panel" role="region" aria-label="가이드 비행" aria-live="polite">
      <div className="row coach-head">
        <strong>🧑‍🏫 {title}</strong>
        <span className="muted small">{view.done ? "완료" : `${view.index + 1} / ${view.total}`}</span>
      </div>
      <div className="guide-progress" aria-hidden>
        <div style={{ width: `${(view.done ? 1 : view.index / Math.max(1, view.total)) * 100}%` }} />
      </div>
      {view.done ? (
        <GuideSummary results={results} onPractice={onPractice} />
      ) : (
        s && (
          <>
            <div className="muted small">{maneuverName(s.maneuver)}</div>
            <div className="coach-say">{view.what}</div>
            {view.how && <div className="small guide-how">🎮 {view.how}</div>}
            {s.call && <div className="inspect-callout guide-call">📣 “{s.call}”</div>}
            {d && (
              <div className={`small guide-status ${view.status}`}>
                {STATUS_TEXT[view.status]} · 위치 {d.eh.toFixed(1)}m · 고도 {d.ev >= 0 ? "+" : ""}
                {d.ev.toFixed(1)}m{d.checkHeading ? ` · 기수 ${Math.round(Math.abs(d.eyaw))}°` : ""}
                {s.kind === "move" ? ` · 남은 거리 ${d.remain.toFixed(1)}m` : ""}
              </div>
            )}
            {s.kind === "hold" && (
              <div className="coach-hold" title={`${s.holdS}초 유지`}>
                <div style={{ width: `${Math.min(1, view.held / s.holdS) * 100}%` }} />
                <span>
                  {Math.min(view.held, s.holdS).toFixed(1)} / {s.holdS}초 유지 (반경 {TOL.position_radius_m}m · 고도 ±
                  {TOL.altitude_band_m}m)
                </span>
              </div>
            )}
            {view.hint && <div className="small warn">💬 {view.hint}</div>}
          </>
        )
      )}
      {sticks && !view.done && (
        <div className="coach-sticks">
          <LiveSticks sticks={sticks} mode={mode} />
          <span className="muted small">{describeSticks(sticks)}</span>
        </div>
      )}
      <div className="row">
        {!view.done && <button onClick={onRepeat}>🔊 다시 듣기</button>}
        {!view.done && <button onClick={onRetry}>이 기동 다시</button>}
        {!view.done && <button onClick={onSkip}>건너뛰기</button>}
        <button onClick={onStop}>{view.done ? "닫기" : "그만"}</button>
      </div>
    </div>
  );
}

function GuideSummary({ results, onPractice }: { results: ManeuverResult[]; onPractice: (week: number) => void }) {
  const weakOnes = results.filter(weak);
  return (
    <div className="guide-summary">
      <div className="coach-say ok">가이드 비행을 마쳤습니다.</div>
      <table className="list">
        <thead>
          <tr>
            <th>기동</th>
            <th>최대 위치 편차</th>
            <th>최대 고도 편차</th>
            <th>정지 한 번에</th>
            <th>교정</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => (
            <tr key={r.maneuver} className={weak(r) ? "is-bad" : ""}>
              <td>
                {weak(r) ? "△ " : "✓ "}
                {r.name}
                {r.skipped ? " (건너뜀)" : ""}
              </td>
              <td className={r.maxEh > TOL.position_radius_m ? "num bad" : "num"}>{r.maxEh.toFixed(1)}m</td>
              <td className={r.maxEv > TOL.altitude_band_m ? "num bad" : "num"}>{r.maxEv.toFixed(1)}m</td>
              <td className="num">{r.holds ? `${r.holdsFirstTry}/${r.holds}` : "–"}</td>
              <td className="num">{r.corrections}회</td>
            </tr>
          ))}
        </tbody>
      </table>
      {weakOnes.length > 0 ? (
        <div className="small">
          더 연습하면 좋은 기동:
          <div className="row wrap">
            {weakOnes.map((r) => {
              const wk = PRACTICE_WEEK[r.maneuver];
              const w = curriculum.weeks.find((x) => x.week === wk);
              return w ? (
                <button key={r.maneuver} onClick={() => onPractice(wk)} title={w.title}>
                  📚 {wk}회차: {r.name}
                </button>
              ) : null;
            })}
          </div>
        </div>
      ) : (
        <div className="small ok">모든 기동이 허용 범위 안이었습니다. 안내 수준을 낮춰 다시 해 보세요.</div>
      )}
    </div>
  );
}
