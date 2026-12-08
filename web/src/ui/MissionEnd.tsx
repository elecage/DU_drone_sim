// 임무 종료 알림: 종료 조건이 되면 화면 아래 가운데에 결과(완수·미완·실패)와 이유를 보여 준다.
import { OUTCOME_NAME, type MissionEnd } from "../scenario/mission";

export function MissionEndBanner({
  end,
  onResult,
  onRetry,
  onClose,
}: {
  end: MissionEnd;
  onResult?: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const icon = end.outcome === "done" ? "🏁" : end.outcome === "partial" ? "⏹" : "✖";
  return (
    <div className={`panel mission-end ${end.outcome}`} role="dialog" aria-label="임무 종료">
      <div className="row">
        <strong>
          {icon} 임무 종료 · {OUTCOME_NAME[end.outcome]}
        </strong>
        <button className="x" aria-label="닫기" onClick={onClose}>
          ✕
        </button>
      </div>
      <div>{end.reason}</div>
      {end.detail && <div className="muted small">{end.detail}</div>}
      <div className="row">
        {onResult && (
          <button className="on" onClick={onResult}>
            결과 보기
          </button>
        )}
        <button onClick={onRetry}>↺ 새 임무(이착륙장으로)</button>
      </div>
    </div>
  );
}
