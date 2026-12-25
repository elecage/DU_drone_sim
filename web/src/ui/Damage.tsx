// 추락 안내 창과 기록 결과의 충돌·파손 요약
import type { DamageEvent } from "../sim/protocol";
import { crashAdvice, crashCause, damageLine } from "./damageText";

/** 추락하면 화면 가운데에 원인과 사건 목록, 리셋 버튼을 보여 준다 */
export function CrashPanel({
  events,
  onReset,
  onClose,
}: {
  events: DamageEvent[];
  onReset: () => void;
  onClose: () => void;
}) {
  const cause = crashCause(events) ?? "추락";
  return (
    <div className="panel crash" role="alertdialog" aria-label="추락">
      <strong>💥 추락 — {cause}</strong>
      <div>{crashAdvice(cause)}</div>
      {events.length > 0 && (
        <ol className="small">
          {events.map((e, i) => (
            <li key={i}>
              {e.t.toFixed(1)} s · {damageLine(e)}
            </li>
          ))}
        </ol>
      )}
      <div className="muted small">모터가 멈췄습니다. 파손된 기체는 시동을 걸 수 없습니다.</div>
      <div className="row">
        <button className="on" onClick={onReset}>
          이착륙장으로 리셋
        </button>
        <button onClick={onClose}>닫기</button>
      </div>
    </div>
  );
}

/** 기록 결과 창: 추락이면 실격, 아니면 충돌·파손 건수 */
export function DamageSummary({ events }: { events: DamageEvent[] }) {
  if (!events.length) return null;
  const cause = crashCause(events);
  return (
    <div className={cause ? "bad" : "warn"}>
      {cause ? `실격: 추락 — ${cause}` : `충돌·파손 ${events.length}건`}
      <span className="muted small"> ({events.map(damageLine).join(", ")})</span>
    </div>
  );
}
