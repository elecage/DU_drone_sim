// 고르기 창과 그 창을 여는 단추: 수색 지형·점검 현장·FPV 코스·정찰 지역·방제 연습장을 모두 같은 모양으로 고른다.
// 단추 = "아이콘 무엇: 지금 값 ▾"(누르면 창을 열고 닫음), 창 = 제목·설명·닫기, (있으면) 무작위 체크, 묶음별 카드(꼬리표·이름·설명·고르기 단추).
import type { ReactNode } from "react";

/** 받침이 있으면 "으로"(ㄹ 받침은 "로"), 없으면 "로" */
export function withRo(word: string) {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return `${word}로`;
  const jong = c % 28;
  return jong === 0 || jong === 8 ? `${word}로` : `${word}으로`;
}

/** 고르기 단추: "🗺 지형: 강 ▾". 열려 있으면 켜진 모양 */
export function PickerButton({
  icon,
  noun,
  value,
  open,
  onClick,
  title,
  disabled,
}: {
  icon: string;
  noun: string;
  value: string;
  open: boolean;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button className={open ? "on" : "attn"} onClick={onClick} title={title} disabled={disabled}>
      {icon} {noun}: {value} ▾
    </button>
  );
}

export interface Choice {
  id: string;
  /** 앞 꼬리표(아이콘·난이도) */
  tag: ReactNode;
  /** 꼬리표 색(lv0~lv4) */
  tagClass?: string;
  name: string;
  /** 이름 옆 작은 글씨(게이트 수 등) */
  meta?: string;
  about?: string;
  /** 묶음 이름(groups 순서로 보인다) */
  group?: string;
  /** 고르기 단추 옆 단추(편집·지우기 등) */
  extra?: ReactNode;
}

export interface ChoiceGroup {
  name: string;
  note?: string;
  /** 이 묶음에 고를 것이 없을 때 */
  empty?: string;
}

export function ChoiceDialog({
  icon,
  title,
  noun,
  hint,
  items,
  groups,
  current,
  onChoose,
  onClose,
  random,
  footer,
}: {
  icon: string;
  /** 창 제목(접근 이름 "<제목> 고르기") */
  title: string;
  /** 고르는 것(지형·현장·코스·지역·연습장): 단추 "이 지형으로"·"✓ 지금 지형" */
  noun: string;
  hint?: string;
  items: Choice[];
  groups?: ChoiceGroup[];
  current: string;
  onChoose: (id: string) => void;
  onClose: () => void;
  /** 무작위: 켜면 새로 할 때마다 배치(·지형)가 바뀐다 */
  random?: { on: boolean; label: string; note?: string; onChange: (on: boolean) => void };
  footer?: ReactNode;
}) {
  const card = (c: Choice) => {
    const on = c.id === current;
    return (
      <li key={c.id} className={on ? "fpv-course on" : "fpv-course"}>
        <div className="row">
          <span className={`lv ${c.tagClass ?? "lv0"}`}>{c.tag}</span>
          <strong>{c.name}</strong>
          {c.meta && <span className="muted small">{c.meta}</span>}
        </div>
        {c.about && <div className="small">{c.about}</div>}
        <div className="row">
          <button className={on ? "on" : ""} onClick={() => onChoose(c.id)}>
            {on ? `✓ 지금 ${noun}` : `이 ${withRo(noun)}`}
          </button>
          {c.extra}
        </div>
      </li>
    );
  };
  const named = new Set((groups ?? []).map((g) => g.name));
  const loose = items.filter((c) => !c.group || !named.has(c.group));
  return (
    <div className="panel result fpv-courses" role="dialog" aria-label={`${title} 고르기`}>
      <div className="row">
        <strong>
          {icon} {title}
        </strong>
        {hint && <span className="muted small">{hint}</span>}
        <button onClick={onClose}>닫기</button>
      </div>
      {random && (
        <>
          <label className="choice">
            <input type="checkbox" checked={random.on} onChange={(e) => random.onChange(e.target.checked)} /> 🎲{" "}
            {random.label}
          </label>
          {random.note && <div className="muted small">{random.note}</div>}
        </>
      )}
      {loose.length > 0 && <ul className="fpv-course-list">{loose.map(card)}</ul>}
      {(groups ?? []).map((g) => {
        const list = items.filter((c) => c.group === g.name);
        return (
          <div key={g.name}>
            <div className="small">
              <strong>{g.name}</strong> {g.note && <span className="muted">{g.note}</span>}
            </div>
            {list.length === 0 && g.empty && <div className="muted small">{g.empty}</div>}
            {list.length > 0 && <ul className="fpv-course-list">{list.map(card)}</ul>}
          </div>
        );
      })}
      {footer}
    </div>
  );
}
