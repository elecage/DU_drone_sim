// 사용법 영상 고르기: 지금 과정의 영상을 맨 위에 두고, 누르면 유튜브가 새 탭으로 열린다.
import { BUILD_VIDEO, COURSE_VIDEOS, PLAYLIST_URL, videoUrl } from "../guide/videos";
import { normScenario, SCENARIOS, type ScenarioId } from "../scenario/scenarios";
import { useOverlay } from "./useOverlay";

/** 새 탭으로 여는 유튜브 링크(단추 모양) */
export function VideoLink({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <a className="video-link" href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} (새 탭)`}>
      {children}
    </a>
  );
}

export function VideosDialog({
  current,
  phone,
  onClose,
}: {
  /** 지금 과정(아직 고르기 전이면 null) */
  current: ScenarioId | null;
  phone: boolean;
  onClose: () => void;
}) {
  const root = useOverlay<HTMLDivElement>(onClose);
  const now = current && normScenario(current);
  const list = [...SCENARIOS].sort((a, b) => Number(b.id === now) - Number(a.id === now));
  return (
    <div className="scenario-backdrop" onClick={onClose}>
      <div
        ref={root}
        className="panel videos"
        role="dialog"
        aria-modal="true"
        aria-label="사용법 영상"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row">
          <div>
            <h3>🎬 사용법 영상</h3>
            <div className="muted small">
              누르면 유튜브가 새 탭으로 열립니다.
              {phone ? " 화면 스틱은 조종기와 조작이 같으니 조종기 편을 보세요." : " 조종기 편은 모드 2 기준입니다."}
            </div>
          </div>
          <button className="x" aria-label="닫기" title="닫기 (Esc)" onClick={onClose}>
            ✕
          </button>
        </div>
        <ul>
          {list.map((s) => {
            const v = COURSE_VIDEOS[normScenario(s.id) as keyof typeof COURSE_VIDEOS];
            return (
              <li key={s.id} className={s.id === now ? "now" : ""}>
                <span className="name">
                  {s.icon} {s.name}
                  {s.id === now && <span className="sc-badge now">현재 과정</span>}
                </span>
                <VideoLink href={videoUrl(v.keyboard)} label={`${s.name} 키보드 편`}>
                  키보드 편
                </VideoLink>
                <VideoLink href={videoUrl(v.controller)} label={`${s.name} 조종기 편`}>
                  조종기 편
                </VideoLink>
              </li>
            );
          })}
          <li>
            <span className="name">🛠 드론 조립</span>
            <VideoLink href={videoUrl(BUILD_VIDEO)} label="드론 조립 영상">
              ▶ 영상 보기
            </VideoLink>
          </li>
        </ul>
        <VideoLink href={PLAYLIST_URL} label="전체 재생목록">
          전체 재생목록 열기
        </VideoLink>
      </div>
    </div>
  );
}
