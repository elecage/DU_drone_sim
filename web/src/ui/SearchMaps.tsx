// 수색 지형 고르기: 강·해안가·갯벌·산림·산악 계곡·저수지(우리나라에서 수색이 많은 곳). 지형마다 설명과 주의할 점.
import type { SearchMap } from "../scene/searchfield";
import { ChoiceDialog } from "./ChoiceDialog";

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
    <ChoiceDialog
      icon="🗺"
      title="수색 지형"
      noun="지형"
      hint="우리나라에서 수색이 많은 곳"
      random={{
        on: random,
        label: "무작위 지형 — 새 수색마다 지형(산 높이·능선·강과 절벽 쪽·나무·등산로)과 실종자 자리가 바뀝니다",
        note: "끄면 지형마다 정해진 땅에서 실종자 자리만 바뀝니다(평가처럼 같은 조건으로 비교할 때).",
        onChange: onRandom,
      }}
      items={maps.map((m) => ({
        id: m.id,
        tag: `${ICON[m.terrain?.kind ?? ""] ?? "🗺"} ${m.terrain_name ?? ""}`,
        name: m.title,
        about: m.description,
      }))}
      current={current.id}
      onChoose={(id) => {
        const m = maps.find((q) => q.id === id);
        if (m) onChoose(m);
      }}
      onClose={onClose}
    />
  );
}
