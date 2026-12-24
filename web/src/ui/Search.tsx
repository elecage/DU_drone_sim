// 수색·구조 화면 조각: 짐벌 카메라 보조 화면 틀(조준선·줌·각도), 수색 상태 줄, 수색 결과.
import { isPhone, uiText } from "./phone/usePhone";
import { useEffect, useRef, useState } from "react";
import { SEARCH, type SearchStats } from "../sim/protocol";
import { HideBtn, ShowBtn } from "./Fold";

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 보조 화면 자리 [x, y(아래에서), 폭, 높이] — 화면 비율(0~1). scene.ts SimScene.PIP가 기본 */
export type PipRect = [number, number, number, number];

/** 보조 화면 틀(scene.ts 짐벌 카메라 viewport와 같은 자리). 숨기면 같은 자리에 '보이기' 버튼만 */
export function GimbalFrame({
  pitch,
  zoom,
  thermal,
  rect,
  hidden,
  onHidden,
}: {
  pitch: number;
  zoom: number;
  thermal: boolean;
  rect: PipRect;
  hidden: boolean;
  onHidden: (v: boolean) => void;
}) {
  const [x, y, w, h] = rect;
  if (hidden)
    return (
      <div className="gimbal-show" style={{ right: `${(1 - x - w) * 100}%`, bottom: `${y * 100}%` }}>
        <ShowBtn label="짐벌 카메라" onClick={() => onHidden(false)} />
      </div>
    );
  return (
    <div
      className="gimbal-frame"
      aria-label="짐벌 카메라 화면"
      style={{ left: `${x * 100}%`, bottom: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
    >
      <div className="gimbal-cross" aria-hidden />
      <div className="gimbal-label">
        짐벌 카메라 · {pitch < 0 ? `${-pitch}° 위` : pitch === 0 ? "수평" : `${pitch}° 아래`} · 줌 {zoom}×
        {thermal ? " · 열화상" : ""}
      </div>
      <HideBtn label="짐벌 카메라" onClick={() => onHidden(true)} />
    </div>
  );
}

/** 보조 화면이 미니맵과 겹치면 피한다: 먼저 미니맵 아래로 줄이고, 너무 작아지면 미니맵 왼쪽으로 옮긴다 */
export function pipAvoiding(
  base: PipRect,
  mini: { left: number; top: number; right: number; bottom: number } | null,
  view: { left: number; top: number; width: number; height: number },
): PipRect {
  const [x, y, w, h] = base;
  const W = view.width;
  const H = view.height;
  if (!mini || W <= 0 || H <= 0) return base;
  const gl = view.left + x * W;
  const gr = gl + w * W;
  const gt = view.top + (1 - y - h) * H;
  const gb = view.top + (1 - y) * H;
  const overlap = mini.right > gl && mini.left < gr && mini.bottom > gt && mini.top < gb;
  if (!overlap) return base;
  const nh = (gb - (mini.bottom + 8)) / H;
  if (nh >= 0.2) return [x, y, w, nh];
  const nx = (mini.left - 8 - view.left) / W - w;
  return [Math.max(0.01, nx), y, w, h];
}

/** 수색 상태(화면 위). ss = search_state() */
/** 초 → "분:초" */
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function SearchBar({
  ss,
  kits,
  pattern,
}: {
  ss: number[];
  /** 남은 구조 물품 수 */
  kits?: number;
  /** 탐색 패턴 안내: 이름, 다음 점 번호, 점 수, 다음 점까지 거리(m, -1 = 끝) */
  pattern?: { name: string; next: number; total: number; dist: number };
}) {
  const [hidden, setHidden] = useState(false);
  if (hidden)
    return (
      <div className="search-bar folded">
        <ShowBtn label="수색 상태" onClick={() => setHidden(false)} />
      </div>
    );
  return (
    <div className="search-bar" aria-label="수색 상태">
      <span>본 면적 {pct(ss[SEARCH.coverage])}</span>
      <span>
        찾음 {ss[SEARCH.found]}/{ss[SEARCH.total]}
      </span>
      <span className={ss[SEARCH.falseReports] > 0 ? "warn" : ""}>오보 {ss[SEARCH.falseReports]}</span>
      <span className="muted">알아볼 수 있는 거리 {Math.round(ss[SEARCH.detectRange])}m</span>
      <span className={ss[SEARCH.agl] < 3 ? "warn" : "muted"}>지면 위 {ss[SEARCH.agl].toFixed(1)}m</span>
      {pattern && (
        <span className="ok">
          🧭 {pattern.name} {Math.min(pattern.next + 1, pattern.total)}/{pattern.total}
          {pattern.dist >= 0 ? ` · 다음 점 ${Math.round(pattern.dist)}m` : " · 끝"}
        </span>
      )}
      {kits !== undefined && (
        <span className="muted">
          📦 {kits}개{uiText("(P)")}
        </span>
      )}
      {ss.length > SEARCH.battery && (
        <span
          className={
            ss[SEARCH.battery] < ss[SEARCH.reservePct]
              ? "bad"
              : ss[SEARCH.battery] < ss[SEARCH.reservePct] + 10
                ? "warn"
                : ""
          }
          title={`귀환 기준 ${ss[SEARCH.reservePct]}% — 그 아래로 내려가기 전에 돌아오세요`}
        >
          🔋 {Math.round(ss[SEARCH.battery])}% · 비행 {clock(ss[SEARCH.flightS])}
        </span>
      )}
      <HideBtn label="상태 줄" onClick={() => setHidden(true)} />
    </div>
  );
}

/** 수색 결과 */
/** 실종자 자세(sim-core search.rs Target.pose) → 현장지휘소에 보고할 상태 */
export const POSE_STATUS = ["누워 있음(움직임 없음)", "앉아 있음", "서서 손을 흔듦", "걷고 있음"];

/**
 * 발견 보고 뒤 현장지휘소 보고(재난현장 표준작전절차 SOP 325: 위치·상태를 지휘소·구조대에 전달).
 * 위치는 조준점으로 이미 보고했고, 상태는 짐벌 화면을 보고 고른다. 숫자키 1~4
 */
export function SearchStatusCard({ target, onAnswer }: { target: number; onAnswer: (pose: number) => void }) {
  // 답하는 함수는 렌더마다 새로 오므로 ref로 붙잡아 키 처리기를 한 번만 단다
  const answer = useRef(onAnswer);
  answer.current = onAnswer;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // 입력칸에 쓰는 중·키를 누르고 있음·Ctrl/Alt 조합은 보고로 치지 않는다
      const el = e.target as HTMLElement | null;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const k = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code);
      if (k >= 0) {
        e.preventDefault();
        answer.current(k);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="panel search-status" role="dialog" aria-label="현장지휘소 보고">
      <strong>📻 현장지휘소 보고 — 구조대상자 {target + 1}</strong>
      <div className="muted small">{uiText("위치는 보고했습니다. 짐벌 화면을 보고 상태를 고르세요(숫자키 1~4).")}</div>
      <div className="row wrap">
        {POSE_STATUS.map((t, k) => (
          <button key={t} onClick={() => onAnswer(k)}>
            {k + 1}. {t}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SearchResult({
  s,
  revealed,
  status,
  onReveal,
  onNew,
  onClose,
}: {
  s: SearchStats;
  revealed: boolean;
  /** 현장지휘소에 보고한 상태(실종자 번호 → 고른 자세) */
  status?: Record<number, number>;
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
          {s.battery_pct !== undefined && (
            <tr>
              <td>배터리 남음 · 쓴 에너지</td>
              <td className={s.below_reserve ? "num bad" : "num"}>
                {Math.round(s.battery_pct)}% · {(s.used_wh ?? 0).toFixed(0)}Wh
                {s.below_reserve ? " · 귀환 기준 아래로 비행" : ""}
              </td>
            </tr>
          )}
          <tr>
            <td>카메라에 잡혔지만 보고하지 않음</td>
            <td className={s.missed_seen ? "num bad" : "num"}>{s.missed_seen}명</td>
          </tr>
          {!!s.drops?.length && (
            <tr>
              <td>구조 물품 투하(5m 안 = 전달)</td>
              <td className="num">
                {s.drops.map((d, i) => (
                  <span key={i} className={d.ok ? "ok" : "warn"}>
                    {i ? " · " : ""}
                    {Number.isFinite(d.dist) ? `${d.dist.toFixed(1)}m` : "—"}
                    {d.ok ? " ✓" : ""}
                  </span>
                ))}
              </td>
            </tr>
          )}
          {s.targets.map((g, i) => (
            <tr key={i}>
              <td>실종자 {i + 1}</td>
              <td className={g.found_at !== null ? "num ok" : "num"}>
                {g.found_at !== null
                  ? `발견 ${g.found_at.toFixed(0)}초 · 위치 오차 ${g.error_m?.toFixed(1)}m${
                      status && status[i] !== undefined
                        ? status[i] === g.pose
                          ? ` · 상태 보고 ✓(${POSE_STATUS[g.pose]})`
                          : ` · 상태 보고 ✗(${POSE_STATUS[status[i]]} → 실제 ${POSE_STATUS[g.pose]})`
                        : status
                          ? " · 상태 보고 안 함"
                          : ""
                    }`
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
        실종자가 짐벌 화면 안에 보이면{" "}
        {isPhone() ? (
          "[📍 보고]"
        ) : (
          <>
            <kbd>F</kbd>(📍 발견 보고)
          </>
        )}
        를 누르세요. 화면 안에 알아볼 수 있게 보이면 발견입니다. 조준선 가운데에 맞출수록 보고한 위치가
        정확합니다(결과의 위치 오차).
      </div>
    </div>
  );
}
