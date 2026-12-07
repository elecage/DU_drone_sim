// 코스 방향 설정: 삼각비행 시작 쪽, 원주비행 방향, 비상착륙장. 기준 경로·데모 비행·연습 채점이 따른다.
import { CIRCLE_TEXT, EMERGENCY_TEXT, TRIANGLE_TEXT, randomVariant, type ExamVariant } from "../sim/variant";

export function VariantPanel({
  value,
  onChange,
  locked,
  onClose,
}: {
  value: ExamVariant;
  onChange: (v: ExamVariant) => void;
  /** 기록·데모 중에는 바꿀 수 없다(그 비행의 채점 기준이 바뀌므로) */
  locked?: string;
  onClose: () => void;
}) {
  const pair = (key: keyof ExamVariant, name: string, text: (v: ExamVariant) => string) => (
    <fieldset className="variant-row" disabled={!!locked}>
      <legend>{name}</legend>
      {[false, true].map((on) => {
        const v = { ...value, [key]: on };
        return (
          <label key={String(on)} className="choice">
            <input type="radio" name={key} checked={value[key] === on} onChange={() => onChange(v)} /> {text(v)}
          </label>
        );
      })}
    </fieldset>
  );
  return (
    <div className="wind-ctl" role="dialog" aria-label="코스 방향">
      <div className="row">
        <strong>🧭 코스 방향</strong>
        <button onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="muted small">
        시험관이 정하는 방향입니다. 기준 경로·데모 비행·연습 채점이 이 방향을 따르고, 모의 평가는 시작할 때 무작위로
        정할 수 있습니다.
      </div>
      {pair("triangle_right_first", "삼각비행", TRIANGLE_TEXT)}
      {pair("circle_ccw", "원주비행", CIRCLE_TEXT)}
      {pair("emergency_left", "비상착륙", EMERGENCY_TEXT)}
      <div className="row">
        <button disabled={!!locked} onClick={() => onChange(randomVariant())}>
          🎲 무작위
        </button>
      </div>
      {locked && <div className="small warn">{locked}</div>}
    </div>
  );
}
