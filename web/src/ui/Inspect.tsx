// 시설물 점검 화면 조각: 점검 상태 줄(찾음·오보·이격 거리·GPS 음영·배터리), 결함 보고 카드(종류·폭 등급·부재), 점검 결과.
import { isPhone } from "./phone/usePhone";
import { useEffect, useMemo, useRef } from "react";
import { CrackMeasure } from "./CrackMeasure";
import { ChoiceDialog } from "./ChoiceDialog";
import type { InspectStats } from "../sim/protocol";
import { inspectPass } from "../replay/courseScore";

export const DEFECT_NAME: Record<string, string> = {
  crack: "균열",
  spall: "박리·박락",
  rebar: "철근 노출",
  efflor: "백태(백화)",
  leak: "누수 흔적",
  corrosion: "부식(녹·도장 손상)",
  sealant: "실런트 열화",
  sheath: "케이블 보호관 손상",
  clamp: "밴드·정착구 볼트 풀림",
};

/** 결함이 붙은 면: 아래면·윗면이거나 바라보는 방위(북쪽 = +y) */
function faceName(n: [number, number, number]): string {
  if (n[2] < -0.7) return "아래면";
  if (n[2] > 0.7) return "윗면";
  const a = ((Math.atan2(n[0], n[1]) * 180) / Math.PI + 360) % 360;
  return `${["북", "북동", "동", "남동", "남", "남서", "서", "북서"][Math.round(a / 45) % 8]}쪽 면`;
}

/** 결함 자리 설명: 부재 · 면 · 높이 */
export function inspectWhere(d: InspectStats["defects"][number] | undefined): string {
  if (!d) return "";
  return `${d.member} · ${faceName(d.normal)} · 높이 ${d.pos[2].toFixed(1)}m`;
}

/** 구조물 주변 바람 구역(sim-core structwind.rs WindZone 순서) */
export const WIND_ZONE_NAME = [
  "",
  "모서리 가속 바람",
  "바람 그늘·소용돌이",
  "바닥판 아래 통로 바람",
  "옥상 위 떠오르는 바람",
];
const WIND_ZONE_TIP = [
  "",
  "건물 옆면을 돌아 나가는 바람이 빨라집니다. 모서리 가까이에서는 기체가 옆으로 밀리니 거리를 더 둡니다.",
  "건물·교각 뒤쪽은 바람이 약하지만 좌우로 번갈아 흔드는 소용돌이가 생깁니다. 갑자기 밀릴 수 있습니다.",
  "바닥판 아래로 바람이 몰려 빨라지고 거칩니다. GPS도 없으니 천천히 버팁니다.",
  "옥상 앞 모서리에서 바람이 떠오릅니다. 고도가 갑자기 오를 수 있습니다.",
];

/** 구조물에 이 거리(m)보다 가까우면 상태 줄에 경고 */
export const STANDOFF_WARN_M = 1.5;

export function InspectBar({
  s,
  siteName,
  near,
  onSwap,
}: {
  s: InspectStats | null;
  siteName: string;
  /** 가장 가까운 구조물까지 거리(m) */
  near: number | null;
  /** 출발점에 내려 시동을 껐을 때만: 배터리 교체(없으면 버튼을 숨김) */
  onSwap?: () => void;
}) {
  return (
    <div className="panel search-bar" role="status" aria-label="점검 상태">
      <span>🏗 {siteName}</span>
      <span>
        찾음 {s?.found_n ?? 0}/{s?.total ?? 0}
      </span>
      <span className={s?.false_reports ? "warn" : ""}>오보 {s?.false_reports ?? 0}</span>
      {near !== null && (
        <span className={near < STANDOFF_WARN_M ? "bad" : near < 3 ? "ok" : ""}>
          구조물까지 {near.toFixed(1)}m{near < STANDOFF_WARN_M ? " ⚠ 너무 가까움" : ""}
        </span>
      )}
      {s?.shadow && <span className="bad">📡 GPS 음영(교량 아래) — 자세모드로 버티기</span>}
      {s && (s.wind_zone ?? 0) > 0 && (
        <span className="warn" title={WIND_ZONE_TIP[s.wind_zone ?? 0]}>
          🌀 {WIND_ZONE_NAME[s.wind_zone ?? 0]} · 초속 {(s.wind_speed ?? 0).toFixed(1)}m
        </span>
      )}
      {s && <span className={s.battery_pct < 30 ? "warn" : ""}>🔋 {Math.round(s.battery_pct)}%</span>}
      {s && onSwap && s.landed_home && s.battery_pct < 95 && (
        <button
          onClick={onSwap}
          title="출발점에 내려 시동을 끈 채로 배터리를 새것으로 바꿉니다(긴 점검은 배터리 여러 개로 나눠 합니다)"
        >
          🔋 배터리 교체
        </button>
      )}
      {!!s?.battery_swaps && <span className="muted">배터리 {s.battery_swaps + 1}개째</span>}
    </div>
  );
}

/**
 * 결함 보고 카드: 문항에 차례로 답한다(숫자키 1~5). 균열은 확대한 사진에 눈금을 맞춰 폭을 측정한다.
 * 뒷 문항은 앞 문항에 답해야 보인다
 */
export function InspectCard({
  s,
  k,
  measured,
  onMeasure,
  onAnswer,
  onClose,
}: {
  s: InspectStats;
  k: number;
  /** 학생이 눈금으로 측정한 균열 폭(mm). 아직이면 없음 */
  measured?: number;
  onMeasure: (mm: number) => void;
  onAnswer: (q: number, choice: number) => void;
  onClose: () => void;
}) {
  const d = s.defects[k];
  const qs = useMemo(() => s.questions?.[k] ?? [], [s.questions, k]);
  const q = d ? d.answers.findIndex((a) => a == null) : -1;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // 키를 누르고 있음·Ctrl/Alt 조합·입력칸은 답으로 치지 않는다
      const el = e.target as HTMLElement | null;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const n = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5"].indexOf(e.code);
      if (n >= 0 && q >= 0 && n < (qs[q]?.options.length ?? 0)) {
        e.preventDefault();
        onAnswer(q, n);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [q, qs, onAnswer]);
  const list = useRef<HTMLOListElement>(null);
  // 스마트폰은 카드가 낮다: 답하면 다음 문항이 보이게 올린다
  useEffect(() => {
    if (isPhone() && q > 0) list.current?.lastElementChild?.scrollIntoView({ block: "start" });
  }, [q]);
  if (!d) return null;
  return (
    <div className="panel recon-card" role="dialog" aria-label="결함 보고">
      <div className="row">
        <strong>📋 결함 보고 {k + 1}</strong>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="muted small">
        보고 거리 {d.dist_m?.toFixed(1) ?? "—"}m · 정면에서 {d.oblique_deg?.toFixed(0) ?? "—"}°
        {d.oblique_deg !== null && d.oblique_deg <= 15 ? " ✓ 정면 촬영" : " (15° 안이 좋습니다)"}
      </div>
      <ol className="recon-qs" ref={list}>
        {qs.map((qq, i) =>
          i > (q < 0 ? qs.length : q) ? null : (
            <li key={qq.text}>
              <div>{qq.text}</div>
              {d.kind === "crack" && i === 1 && (
                <CrackMeasure d={d} seed={k} value={measured} onChange={onMeasure} done={d.answers[1] != null} />
              )}
              <div className="row wrap" role="radiogroup" aria-label={qq.text}>
                {qq.options.map((o, c) => (
                  <label key={o} className="choice">
                    <input
                      type="radio"
                      name={`insp-${k}-${i}`}
                      checked={d.answers[i] === c}
                      disabled={d.answers[i] != null}
                      onChange={() => onAnswer(i, c)}
                    />{" "}
                    {c + 1}. {o}
                  </label>
                ))}
              </div>
              {d.answers[i] != null && (
                <div className={d.answers[i] === qq.answer ? "small ok" : "small bad"}>
                  {d.answers[i] === qq.answer ? "✓ 맞음" : `✗ 정답: ${qq.options[qq.answer]}`}
                </div>
              )}
            </li>
          ),
        )}
      </ol>
    </div>
  );
}

export function InspectResult({
  s,
  reveal,
  passed,
  measured,
  onSpot,
  onNew,
  onClose,
}: {
  s: InspectStats;
  /** 못 찾은 결함과 그 자리·정답도 보여 줄지(점검을 마쳤으면) */
  reveal: boolean;
  /** 임무 판정(완수인지). 없으면 같은 기준으로 여기서 판정 */
  passed?: boolean;
  /** 결함 id마다 학생이 측정한 균열 폭(mm) */
  measured?: Record<string, number>;
  /** 결함 자리를 3D 화면에서 보기(점검을 마친 뒤) */
  onSpot?: (k: number) => void;
  onNew?: () => void;
  onClose: () => void;
}) {
  // 찾은 결함을 먼저(찾은 차례대로), 점검을 마쳤으면 못 찾은 결함도 뒤에
  const rows = s.defects
    .map((d, k) => ({ d, k }))
    .filter((r) => r.d.found || reveal)
    .sort((a, b) => (a.d.found_t ?? 1e9) - (b.d.found_t ?? 1e9));
  const allFound = s.found_n === s.total && s.total > 0;
  // 임무 판정이 없으면(데모 등) 임무 종료와 같은 기준으로: 모두 발견·문항 80%·이격 거리·배터리·출발점 착륙
  const ok = passed ?? inspectPass(s);
  return (
    <div className="panel result recon-result" role="dialog" aria-label="점검 결과">
      <div className="row">
        <strong>📋 점검 결과 보고서</strong>
        <span className={ok ? "ok" : reveal ? "bad" : "muted"}>
          {ok ? "✓ 점검 완료" : reveal ? (allFound ? "✗ 기준 미달" : "✗ 점검 미완") : "점검 중"}
        </span>
        <button onClick={onClose}>닫기</button>
      </div>
      <table className="list">
        <tbody>
          <tr>
            <td>찾은 결함</td>
            <td className={allFound ? "num ok" : reveal ? "num bad" : "num"}>
              {s.found_n} / {s.total}곳
            </td>
          </tr>
          <tr>
            <td>보고 문항(종류·폭 등급·부재) 맞힘</td>
            <td className={s.questions_n > 0 && s.correct_n * 5 >= s.questions_n * 4 ? "num ok" : "num"}>
              {s.correct_n} / {s.questions_n}
            </td>
          </tr>
          <tr>
            <td>정면(15° 안)에서 보고</td>
            <td className="num">
              {s.frontal_n}/{s.found_n}
            </td>
          </tr>
          <tr>
            <td>오보(결함이 없는 곳을 보고)</td>
            <td className={s.false_reports ? "num warn" : "num ok"}>{s.false_reports}번</td>
          </tr>
          {s.false_reports > 0 && ((s.false_moving ?? 0) > 0 || (s.false_no_gps ?? 0) > 0) && (
            <tr>
              <td colSpan={2} className="note">
                오보 {s.false_reports}번 가운데 밀리는 중 {s.false_moving ?? 0}번 · GPS 음영(자세모드){" "}
                {s.false_no_gps ?? 0}번 — 기체가 멈추고 조준선이 결함 위에 머문 것을 확인한 뒤 보고하세요
              </td>
            </tr>
          )}
          {rows.map(({ d, k }) => {
            const qs = s.questions?.[k] ?? [];
            const nAns = d.answers.filter((a) => a != null).length;
            return (
              <tr key={d.id}>
                <td>
                  · 결함 {k + 1}: {d.found ? "발견" : "못 찾음"}{" "}
                  <span className="muted small">
                    ({DEFECT_NAME[d.kind] ?? d.kind}
                    {d.kind === "crack" && (reveal || d.answers[1] != null)
                      ? ` ${d.width_mm.toFixed(2)}mm${measured?.[d.id] !== undefined ? ` · 내 측정 ${measured[d.id].toFixed(2)}mm` : ""}`
                      : ""}
                    )
                  </span>
                  {reveal && (
                    <div className="muted small">
                      📍 {inspectWhere(d)}
                      {onSpot && (
                        <button className="mini" onClick={() => onSpot(k)} title="3D 화면에서 결함 자리를 봅니다">
                          👁 결함 보기
                        </button>
                      )}
                    </div>
                  )}
                  {d.found && (
                    <ul className="recon-answers small">
                      {qs.map((q, qi) => {
                        const a = d.answers[qi];
                        if (a == null)
                          return (
                            <li key={qi} className="muted">
                              {q.text} — 답 안 함{reveal ? ` (정답: ${q.options[q.answer]})` : ""}
                            </li>
                          );
                        const ok = a === q.answer;
                        return (
                          <li key={qi} className={ok ? "ok" : "bad"}>
                            {q.text} {q.options[a]} {ok ? "✓" : `✗ (정답: ${q.options[q.answer]})`}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </td>
                <td
                  className={
                    !d.found ? "num bad" : d.correct_n === d.questions_n ? "num ok" : nAns ? "num bad" : "num muted"
                  }
                >
                  {d.found
                    ? `${d.found_t?.toFixed(0)}초 · ${d.dist_m?.toFixed(1)}m · ${d.oblique_deg?.toFixed(0)}° · ${nAns ? `문항 ${d.correct_n}/${d.questions_n} 맞음` : "답 안 함"}`
                    : "놓침"}
                </td>
              </tr>
            );
          })}
          <tr>
            <td>구조물에 {STANDOFF_WARN_M}m보다 가까이 난 시간</td>
            <td className={s.too_close_s > 1 ? "num bad" : "num ok"}>{s.too_close_s.toFixed(1)}초</td>
          </tr>
          <tr>
            <td>GPS 음영(교량 아래)에서 난 시간</td>
            <td className="num">{s.shadow_s.toFixed(0)}초</td>
          </tr>
          <tr>
            <td>배터리 남음</td>
            <td className={s.below_reserve ? "num bad" : "num"}>
              {Math.round(s.battery_pct)}% · {s.used_wh.toFixed(0)}Wh 씀
              {s.below_reserve ? " · 귀환 기준 아래로 비행" : ""}
            </td>
          </tr>
          <tr>
            <td>출발점 착륙</td>
            <td className={s.landed_home ? "num ok" : "num"}>{s.landed_home ? "✓" : "아직"}</td>
          </tr>
        </tbody>
      </table>
      {onNew && (
        <div className="row">
          <button className="on" onClick={onNew}>
            새 점검(다른 결함)
          </button>
        </div>
      )}
      <div className="muted small">
        결함을 짐벌 화면 가운데 조준선에 두고 {isPhone() ? "[보고] 단추" : <kbd>F</kbd>}로 보고합니다. 균열은 폭이
        좁을수록 가까이(0.3mm면 약 4.6m, 줌 2×면 9m) 가야 보이고, 면을 정면에서 60° 넘게 비스듬히 보면 알아볼 수
        없습니다.{" "}
        {isPhone() ? (
          "▲▼ 단추"
        ) : (
          <>
            <kbd>I</kbd>/<kbd>K</kbd>
          </>
        )}
        로 짐벌을 위·아래로(교량 아래면은 위로).
      </div>
    </div>
  );
}

/** 점검 현장 고르기: 교량(거더교·현수교·사장교)·건물(아파트·사무용 빌딩·상가) */
export function InspectSites({
  sites,
  current,
  onChoose,
  onClose,
}: {
  sites: { id: string; name: string; about: string; bridge: boolean }[];
  current: string;
  onChoose: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <ChoiceDialog
      icon="🏗"
      title="점검 현장"
      noun="현장"
      hint="현장을 바꾸면 결함 자리·종류가 새로 정해집니다"
      groups={[{ name: "교량" }, { name: "건물 외벽" }]}
      items={sites.map((s) => ({
        id: s.id,
        tag: s.bridge ? "🌉" : "🏢",
        name: s.name,
        about: s.about,
        group: s.bridge ? "교량" : "건물 외벽",
      }))}
      current={current}
      onChoose={onChoose}
      onClose={onClose}
    />
  );
}
