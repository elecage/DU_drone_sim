// 수색·구조 화면 조각: 짐벌 카메라 보조 화면 틀(조준선·줌·각도), 수색 상태 줄, 수색 결과.
import { SEARCH, type SearchStats } from "../sim/protocol";

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 보조 화면 틀(scene.ts SimScene.PIP와 같은 자리) */
export function GimbalFrame({ pitch, zoom, thermal }: { pitch: number; zoom: number; thermal: boolean }) {
  return (
    <div className="gimbal-frame" aria-label="짐벌 카메라 화면">
      <div className="gimbal-cross" aria-hidden />
      <div className="gimbal-label">
        짐벌 카메라 · {pitch}° 아래 · 줌 {zoom}×{thermal ? " · 열화상" : ""}
      </div>
    </div>
  );
}

/** 수색 상태(화면 위). ss = search_state() */
export function SearchBar({ ss }: { ss: number[] }) {
  return (
    <div className="search-bar" aria-label="수색 상태">
      <span>본 면적 {pct(ss[SEARCH.coverage])}</span>
      <span>
        찾음 {ss[SEARCH.found]}/{ss[SEARCH.total]}
      </span>
      <span className={ss[SEARCH.falseReports] > 0 ? "warn" : ""}>오보 {ss[SEARCH.falseReports]}</span>
      <span className="muted">알아볼 수 있는 거리 {Math.round(ss[SEARCH.detectRange])}m</span>
      <span className={ss[SEARCH.agl] < 3 ? "warn" : "muted"}>지면 위 {ss[SEARCH.agl].toFixed(1)}m</span>
    </div>
  );
}

/** 수색 결과 */
export function SearchResult({
  s,
  revealed,
  onReveal,
  onNew,
  onClose,
}: {
  s: SearchStats;
  revealed: boolean;
  /** 없으면(리플레이) 정답 보기·새 수색 버튼을 숨긴다 */
  onReveal?: () => void;
  onNew?: () => void;
  onClose: () => void;
}) {
  return (
    <div className="panel result search-result" role="dialog" aria-label="수색 결과">
      <div className="row">
        <strong>📋 수색 결과</strong>
        <span className={s.found === s.total ? "ok" : ""}>
          {s.found === s.total ? "✓ 모두 찾음" : `${s.found}/${s.total}명 찾음`}
        </span>
        <button onClick={onClose}>닫기</button>
      </div>
      <table className="list">
        <tbody>
          <tr>
            <td>본 면적(수색 구역 중 알아볼 수 있게 본 곳)</td>
            <td className="num">{pct(s.coverage)}</td>
          </tr>
          <tr>
            <td>오보(사람이 없는 곳을 보고)</td>
            <td className={s.false_reports ? "num warn" : "num"}>{s.false_reports}번</td>
          </tr>
          <tr>
            <td>카메라에 잡혔지만 보고하지 않음</td>
            <td className={s.missed_seen ? "num bad" : "num"}>{s.missed_seen}명</td>
          </tr>
          {s.targets.map((g, i) => (
            <tr key={i}>
              <td>실종자 {i + 1}</td>
              <td className={g.found_at !== null ? "num ok" : "num"}>
                {g.found_at !== null
                  ? `발견 ${g.found_at.toFixed(0)}초 · 위치 오차 ${g.error_m?.toFixed(1)}m`
                  : g.seen
                    ? "화면에 잡혔으나 놓침"
                    : "찾지 못함"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {(onReveal || onNew) && (
        <div className="row">
          {onReveal && <button onClick={onReveal}>{revealed ? "정답 숨기기" : "📍 정답 보기"}</button>}
          {onNew && (
            <button className="on" onClick={onNew}>
              새 수색(다른 자리)
            </button>
          )}
        </div>
      )}
      <div className="muted small">
        실종자를 화면 가운데 조준선에 두고 <kbd>F</kbd>(📍 발견 보고)를 누르면 위치를 보고합니다. 조준점에서 5m 안이면
        발견입니다.
      </div>
    </div>
  );
}
