// 수색 지형 고르기: 강·해안가·갯벌·산림·산악 계곡·저수지(우리나라에서 수색이 많은 곳). 지형마다 설명과 주의할 점.
import type { SearchMap } from "../scene/searchfield";

const ICON: Record<string, string> = { forest: "🌲", coast: "🌊", tidal: "🦀", river: "🏞" };

export function SearchMaps({
  maps,
  current,
  onChoose,
  random,
  onRandom,
  onClose,
}: {
  maps: SearchMap[];
  current: SearchMap;
  onChoose: (m: SearchMap) => void;
  /** 무작위 지형: 새 수색마다 지형(산 높이·능선·강/절벽 쪽·나무·등산로)도 바뀐다 */
  random: boolean;
  onRandom: (on: boolean) => void;
  onClose: () => void;
}) {
  return (
    <div className="panel result fpv-courses" role="dialog" aria-label="수색 지형 고르기">
      <div className="row">
        <strong>🗺 수색 지형</strong>
        <span className="muted small">우리나라에서 수색이 많은 곳</span>
        <button onClick={onClose}>닫기</button>
      </div>
      <label className="choice">
        <input type="checkbox" checked={random} onChange={(e) => onRandom(e.target.checked)} /> 🎲 무작위 지형 — 새
        수색마다 지형(산 높이·능선·강과 절벽 쪽·나무·등산로)과 실종자 자리가 바뀝니다
      </label>
      <div className="muted small">
        끄면 지형마다 정해진 땅에서 실종자 자리만 바뀝니다(평가처럼 같은 조건으로 비교할 때).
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
