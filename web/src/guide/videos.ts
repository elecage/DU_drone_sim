// 사용법 영상(유튜브): 과정마다 키보드 편·조종기 편이 하나씩 있고, 드론 조립은 하나다.
// 영상을 새로 올려 주소가 바뀌면 여기만 고친다.
import type { ScenarioId } from "../scenario/scenarios";

type VideoScenario = Exclude<ScenarioId, "sprayauto">;

/** 과정별 영상 id */
export const COURSE_VIDEOS: Record<VideoScenario, { keyboard: string; controller: string }> = {
  exam1: { keyboard: "V4rTqJbBo1o", controller: "wp62oQQmKfI" },
  spray: { keyboard: "u2c2i4LKhcg", controller: "3la-_xS3gvQ" },
  forest: { keyboard: "p8X9dU5JSuk", controller: "q9nXL7vNG3c" },
  fpv: { keyboard: "wTGDvqwVXT0", controller: "KvUuiWF1-ws" },
  search: { keyboard: "NqmauDEa7Bw", controller: "gOMmNinOnUk" },
  recon: { keyboard: "Vn96rmvw10w", controller: "fu6ZrEbd9q4" },
  inspect: { keyboard: "yB9asnz1jQU", controller: "KWrtyT41sUA" },
};
export const BUILD_VIDEO = "yFLZ2qiGFpU";

export const videoUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const PLAYLIST_URL = "https://www.youtube.com/playlist?list=PLTlycLK6a9fE";
