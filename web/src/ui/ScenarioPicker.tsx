// 교육 과정(시나리오) 고르기: 처음 열 때와 왼쪽 위 과정 이름을 누를 때 보인다.
import { SCENARIOS, type ScenarioId } from "../scenario/scenarios";
import { useOverlay } from "./useOverlay";

export function ScenarioPicker({
  current,
  first,
  onPick,
  onClose,
  onVideos,
}: {
  current: ScenarioId;
  /** 처음 열었을 때(닫기 대신 "현재 과정으로 시작") */
  first: boolean;
  onPick: (id: ScenarioId) => void;
  onClose: () => void;
  /** 사용법 영상 창 열기 */
  onVideos: () => void;
}) {
  const root = useOverlay<HTMLDivElement>(first ? undefined : onClose);
  return (
    <div className="scenario-backdrop" onClick={first ? undefined : onClose}>
      <div
        ref={root}
        className="panel scenario-picker"
        role="dialog"
        aria-modal="true"
        aria-label="교육 과정 고르기"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row">
          <div>
            <h3>{first ? "무엇을 연습할까요?" : "교육 과정 바꾸기"}</h3>
            <div className="muted small">
              같은 기체·조종기로 여러 임무를 연습합니다. 왼쪽 위 과정 이름을 누르면 언제든 바꿀 수 있습니다.
            </div>
          </div>
          <button className="to-videos" onClick={onVideos}>
            🎬 사용법 영상
          </button>
          {!first && (
            <button className="x" aria-label="닫기" title="닫기 (Esc)" onClick={onClose}>
              ✕
            </button>
          )}
        </div>
        <div className="scenario-grid">
          {SCENARIOS.map((s) => {
            const ready = s.status === "ready";
            // 처음 열 때는 아직 고른 과정이 없다
            const now = !first && s.id === current;
            return (
              <div
                key={s.id}
                className={`scenario-card${ready ? "" : " soon"}${now ? " now" : ""}`}
                aria-label={`${s.name}${ready ? "" : " (준비 중)"}`}
                role="group"
              >
                <div className="sc-head">
                  <span className="sc-icon" aria-hidden>
                    {s.icon}
                  </span>
                  <strong>{s.name}</strong>
                  {!ready && <span className="sc-badge">준비 중</span>}
                  {now && ready && <span className="sc-badge now">현재 과정</span>}
                </div>
                <div className="small">{s.summary}</div>
                <ul className="small">
                  {s.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
                <div className="muted small">연습장: {s.field}</div>
                <button
                  className={ready ? "on" : ""}
                  disabled={!ready}
                  onClick={() => onPick(s.id)}
                  aria-label={`${s.name} ${now ? "계속" : "시작"}`}
                >
                  {!ready ? "준비 중" : now ? "계속하기" : "시작"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
