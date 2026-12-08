// 수색 지형 고르기: 강·해안가·갯벌·산림(우리나라에서 수색이 많은 곳). 지형마다 설명과 주의할 점.
import type { SearchMap } from "../scene/searchfield";

const ICON: Record<string, string> = { forest: "🌲", coast: "🌊", tidal: "🦀", river: "🏞" };

export function SearchMaps({
  maps,
  current,
  onChoose,
  onClose,
}: {
  maps: SearchMap[];
  current: SearchMap;
  onChoose: (m: SearchMap) => void;
  onClose: () => void;
}) {
  return (
    <div className="panel result fpv-courses" role="dialog" aria-label="수색 지형 고르기">
      <div className="row">
        <strong>🗺 수색 지형</strong>
        <span className="muted small">우리나라에서 수색이 많은 곳</span>
        <button onClick={onClose}>닫기</button>
      </div>
      <ul className="fpv-course-list">
        {maps.map((m) => (
          <li key={m.id} className={m.id === current.id ? "fpv-course on" : "fpv-course"}>
            <div className="row">
              <span className="lv lv0">
                {ICON[m.terrain?.kind ?? ""] ?? "🗺"} {m.terrain_name ?? ""}
              </span>
              <strong>{m.title}</strong>
            </div>
            {m.description && <div className="small">{m.description}</div>}
            <div className="row">
              <button className={m.id === current.id ? "on" : ""} onClick={() => onChoose(m)}>
                {m.id === current.id ? "✓ 지금 지형" : "이 지형으로"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
