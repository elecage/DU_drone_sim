// 방제 교육 화면 조각: 방제 상태(약액·유량·살포·작물 위 고도·속도·풍속), 방제 설정(목표 살포량·계획 속도 → 유량,
// 약액 채우기, 새 작업), 살포 결과(적정·미살포·과다·균일도·비산·운용 기준 위반).
import type { PaperRow } from "../spray/papers";
import { useState } from "react";
import { SPRAY, type SprayStats } from "../sim/protocol";
import { rateColor } from "../scene/sprayfield";
import { insidePoly, site, sprayPass, type SprayGoal } from "../spray/site";

/** 전선 접근 위반 거리(m) — sim-core spray.rs WIRE_NEAR_M과 같다 */
export const WIRE_NEAR_M = 3;

/** 목표 살포량(L/ha)·속도(m/s)·살포폭(m) → 유량(L/min) */
export const flowFor = (rateLpha: number, speed: number, swath: number) => (rateLpha * speed * swath * 60) / 10_000;

/** 점이 다각형 안에 있는지(짝홀 규칙) */
export const inside = insidePoly;

/** 날면 안 되는 민감 시설(양봉장·집·물) 위인지: 그 이름(아니면 undefined) — sim-core NO_OVERFLY_KINDS와 같다 */
export function overflyZoneAt(x: number, y: number): string | undefined {
  const z = (site().map.zones ?? []).find(
    (q) => ["apiary", "house", "water"].includes(q.kind) && insidePoly(q.polygon, x, y),
  );
  return z?.name;
}

export interface SprayWarn {
  key: string;
  /** 화면 문구 */
  text: string;
  /** 음성 문구 */
  say: string;
}

/** 살포 중 운용 기준을 벗어난 것(급한 것부터). sp = spray_state() */
export function sprayWarnings(
  sp: number[],
  speed: number,
  wind: number,
  inField: boolean,
  pilotDist?: number,
  /** 다랑이 연습장: 살포 제외 구역(전선 아래) 위인지, 가장 가까운 전선까지 거리(m) */
  extra: { noSpray?: boolean; wireDist?: number; overZone?: string; climb?: number } = {},
): SprayWarn[] {
  const { ops: OPS, crop, field } = site();
  const out: SprayWarn[] = [];
  const on = sp[SPRAY.switchOn] > 0.5;
  // 전선: 살포와 상관없이 5m 안이면 미리 경고, 3m(WIRE_NEAR_M) 안은 위반으로 기록된다(로터가 걸리면 추락)
  if (extra.wireDist !== undefined && extra.wireDist < 5)
    out.push({
      key: "wire",
      text:
        extra.wireDist < WIRE_NEAR_M
          ? `전선까지 ${extra.wireDist.toFixed(1)} m — ${WIRE_NEAR_M}m 안은 위반입니다. 바로 멀어지세요(로터가 걸리면 추락)`
          : `전선까지 ${extra.wireDist.toFixed(1)} m — ${WIRE_NEAR_M}m 안으로 들어가면 위반입니다. 멀어지세요`,
      say: "전선이 가깝습니다. 멀어지세요.",
    });
  // 민감 시설(양봉장·집·물) 위 비행: 살포와 상관없이 위반으로 기록된다(sim-core spray.rs overfly_s)
  if (extra.overZone)
    out.push({
      key: "overfly",
      text: `${extra.overZone} 위를 비행 중입니다 — 민감 시설 위 비행은 위반입니다. 바로 벗어나세요`,
      say: `${extra.overZone} 위입니다. 벗어나세요.`,
    });
  if (on && sp[SPRAY.liquidL] <= 0.01)
    out.push({
      key: "empty",
      text: "약액이 떨어졌습니다 — 돌아와 착륙하세요",
      say: "약액이 떨어졌습니다. 돌아와 착륙하세요.",
    });
  if (sp[SPRAY.flowing] < 0.5) return out;
  if ((extra.climb ?? 0) > 0.8)
    out.push({
      key: "climb",
      text: "살포하며 상승 중 — 높이를 바꿀 때는 살포를 멈추세요(비산·과다 살포)",
      say: "살포하며 올라가고 있습니다. 높이를 바꿀 때는 살포를 멈추세요.",
    });
  const h = sp[SPRAY.heightAboveCrop];
  const [lo, hi] = OPS.alt_above_crop_m;
  if (wind > OPS.wind_max_mps)
    out.push({
      key: "wind",
      text: `풍속 ${wind.toFixed(1)} m/s — ${OPS.wind_max_mps} m/s를 넘으면 살포를 멈춥니다`,
      say: "바람이 너무 셉니다. 살포를 멈추세요.",
    });
  if (extra.noSpray)
    out.push({
      key: "nospray",
      text: "살포 제외 구역(전선 아래)입니다 — 살포를 끄세요",
      say: "살포 제외 구역입니다. 살포를 끄세요.",
    });
  else if (!inField)
    out.push({
      key: "out",
      text: `${field} 밖에서 뿌리고 있습니다 — 살포를 끄세요`,
      say: `${field} 밖입니다. 살포를 끄세요.`,
    });
  if (speed < OPS.stop_speed_mps)
    out.push({
      key: "stop",
      text: "멈춘 채 뿌리고 있습니다 — 한곳에 너무 많이 뿌려집니다",
      say: "멈춘 채 뿌리고 있습니다. 살포를 끄거나 움직이세요.",
    });
  if (h < lo)
    out.push({
      key: "low",
      text: `${crop} 위 ${h.toFixed(1)} m — 더 올라가세요`,
      say: "너무 낮습니다. 조금 올라가세요.",
    });
  else if (h > hi)
    out.push({
      key: "high",
      text: `${crop} 위 ${h.toFixed(1)} m — 내려가세요(바람에 날림)`,
      say: "너무 높습니다. 조금 내려가세요.",
    });
  if (speed > OPS.speed_max_mps)
    out.push({ key: "fast", text: `속도 ${speed.toFixed(1)} m/s — 천천히`, say: "너무 빠릅니다. 속도를 줄이세요." });
  const pr = OPS.pilot_range_m;
  if (pr && pilotDist !== undefined) {
    if (pilotDist < pr[0])
      out.push({
        key: "near",
        text: `조종자와 ${pilotDist.toFixed(0)} m — ${pr[0]} m 넘게 떨어져 뿌립니다`,
        say: "조종자에게 너무 가깝습니다.",
      });
    else if (pilotDist > pr[1])
      out.push({
        key: "far",
        text: `조종자와 ${pilotDist.toFixed(0)} m — ${pr[1]} m 안에서 비행합니다`,
        say: "너무 멀리 갔습니다. 가까이 오세요.",
      });
  }
  return out;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const css = (rgb: [number, number, number]) => `rgb(${rgb.join(",")})`;

/** 방제 상태(상태 정보 창 안). sp = spray_state(), speed·wind = 지금 수평 속도·풍속 */
export function SprayHud({ sp, speed, wind, warn }: { sp: number[]; speed: number; wind: number; warn?: SprayWarn }) {
  const liquid = sp[SPRAY.liquidL];
  const tank = sp[SPRAY.tankL];
  const h = sp[SPRAY.heightAboveCrop];
  const flowing = sp[SPRAY.flowing] > 0.5;
  const on = sp[SPRAY.switchOn] > 0.5;
  const { ops: OPS, crop } = site();
  const [lo, hi] = OPS.alt_above_crop_m;
  return (
    <div className="spray-hud">
      <div className="row">
        <span>
          약액 {liquid.toFixed(1)} / {tank} L
        </span>
        <span className={flowing ? "ok" : on ? "warn" : "muted"}>
          {flowing ? "💧 살포 중" : on ? "살포 켜짐(대기)" : "살포 꺼짐"}
        </span>
      </div>
      <div className="spray-tank" aria-hidden>
        <div style={{ width: `${(liquid / Math.max(1, tank)) * 100}%` }} />
      </div>
      {(sp[SPRAY.batteryPct] ?? -1) >= 0 && (
        <div className="small">
          <span
            className={sp[SPRAY.batteryPct] < sp[SPRAY.reservePct] ? "bad" : sp[SPRAY.batteryPct] < 50 ? "warn" : ""}
          >
            🔋 배터리 {Math.round(sp[SPRAY.batteryPct])}%
          </span>{" "}
          <span className="muted">(귀환 기준 {sp[SPRAY.reservePct]}%)</span>
        </div>
      )}
      <div className="small">
        유량 {sp[SPRAY.flowLpm].toFixed(2)} L/min · 살포폭 {sp[SPRAY.swathM].toFixed(1)} m · 뿌린 양{" "}
        {sp[SPRAY.sprayedL].toFixed(2)} L · 기체 {sp[SPRAY.massKg].toFixed(1)} kg
      </div>
      <div className="small">
        {/* 높이·속도 기준은 뿌리는 동안의 기준: 살포하지 않을 때(이동·이착륙)는 색을 쓰지 않는다 */}
        <span className={!flowing ? "" : h < lo || h > hi ? "bad" : "ok"}>
          {crop} 위 {h.toFixed(1)} m ({lo}~{hi})
        </span>{" "}
        · <span className={flowing && speed > OPS.speed_max_mps ? "bad" : ""}>속도 {speed.toFixed(1)} m/s</span> ·{" "}
        <span className={wind > OPS.wind_max_mps ? "bad" : ""}>풍속 {wind.toFixed(1)} m/s</span>
      </div>
      {warn && <div className="bad spray-warn">⚠ {warn.text}</div>}
    </div>
  );
}

/** 방제 설정: 목표 살포량·계획 속도로 유량을 정하고, 약액을 채우고, 새 작업을 시작한다 */
export function SprayPanel({
  swath,
  maxFlow,
  flowNow,
  tank,
  liquid,
  canFill,
  onFlow,
  link,
  onLink,
  onEmpty,
  onFill,
  battery,
  onBattery,
  onClear,
  onClose,
}: {
  swath: number;
  /** 펌프 최대 유량(L/min) */
  maxFlow: number;
  /** 지금 맞춰진 유량 */
  flowNow: number;
  tank: number;
  liquid: number;
  /** 지상·시동 꺼짐일 때만 채운다 */
  canFill: boolean;
  onFlow: (lpm: number, planSpeed: number) => void;
  /** 속도 연동 유량 */
  link: boolean;
  onLink: (on: boolean, planSpeed: number) => void;
  onEmpty: () => void;
  onFill: () => void;
  /** 배터리 남은 양(%), 배터리를 따지지 않으면 null */
  battery?: number | null;
  /** 배터리 교체(가득 찬 배터리로) */
  onBattery?: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { ops: OPS, q: Q } = site();
  const [rate, setRate] = useState(Q.target_rate_lpha);
  const [speed, setSpeed] = useState(4);
  const flow = flowFor(rate, speed, swath);
  return (
    <div className="wind-ctl" role="dialog" aria-label="방제 설정">
      <div className="row">
        <strong>💧 방제 설정</strong>
        <button onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <label>
        목표 살포량 {rate} L/ha
        <input type="range" min={4} max={20} step={1} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
      </label>
      <label>
        계획 속도 {speed.toFixed(1)} m/s ({(speed * 3.6).toFixed(0)} km/h, 기준 {OPS.speed_max_mps} m/s 이하)
        <input
          type="range"
          min={1}
          max={6}
          step={0.5}
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
        />
      </label>
      <div className="small">
        유량 = 살포량 × 속도 × 살포폭({swath} m) × 60 ÷ 10,000 = <strong>{flow.toFixed(2)} L/min</strong>
        <span className="muted"> (지금 {flowNow.toFixed(2)})</span>
      </div>
      {flow > maxFlow && (
        <div className="bad small">
          펌프 최대 유량({maxFlow} L/min)을 넘습니다 — 속도를 낮추거나 두 번 나눠 뿌리세요
        </div>
      )}
      <div className="muted small">
        같은 유량이면 계획보다 빨리 비행하면 적게, 느리게 비행하면 많이 뿌려집니다. 줄 간격은 살포폭({swath} m)에
        맞춥니다.
        {OPS.plan_height_m !== undefined && ` 살포폭은 ${site().crop} 위 ${OPS.plan_height_m} m에서의 값입니다.`}
      </div>
      <div className="row">
        <button className="on" onClick={() => onFlow(Math.min(flow, maxFlow), speed)}>
          유량 적용
        </button>
        <button disabled={!canFill || liquid >= tank} onClick={onFill} title="이착륙장에 시동을 끈 채 있을 때">
          🛢 약액 채우기({tank} L)
        </button>
        {battery != null && onBattery && (
          <button
            disabled={!canFill || battery >= 99.5}
            onClick={onBattery}
            title="이착륙장에 시동을 끈 채 있을 때 가득 찬 배터리로 바꿉니다"
          >
            🔋 배터리 교체({Math.round(battery)}%)
          </button>
        )}
      </div>
      {!canFill && <div className="muted small">약액·배터리는 착륙해 시동을 끈 뒤 채우고 바꿀 수 있습니다.</div>}
      <label className="choice">
        <input type="checkbox" checked={link} onChange={(e) => onLink(e.target.checked, speed)} /> 속도 연동
        유량(느려지면 적게, 멈추면 끔)
      </label>
      <div className="muted small">
        요즘 방제 드론 대부분에 있는 기능입니다. 끄면 유량이 일정해, 계획보다 느리게 비행하면 진하게 뿌려집니다.
      </div>
      <button disabled={!canFill || liquid <= 0} onClick={onEmpty}>
        탱크 비우기
      </button>
      <button onClick={onClear} title="살포량 지도와 기록을 지우고 새로 시작합니다">
        새 작업(살포 지도 지우기)
      </button>
    </div>
  );
}

/**
 * 운용 기준 위반 시간 목록(살포 결과·살포 분석이 같은 기록을 쓴다): [항목, 위반 시간(초), 넘으면 ✗인 시간].
 * 전선 접근은 조금이라도 있으면 ✗(회차 기준 0초)
 */
export function sprayViolations(lg: SprayStats["log"]): [string, number, number][] {
  const { ops: OPS, crop, field } = site();
  const viol: [string, number, number][] = [
    [`${crop} 위 ${OPS.alt_above_crop_m[0]}m보다 낮게`, lg.alt_low_s, 0.5],
    [`${crop} 위 ${OPS.alt_above_crop_m[1]}m보다 높게`, lg.alt_high_s, 0.5],
    [`속도 ${OPS.speed_max_mps}m/s 초과`, lg.fast_s, 0.5],
    [`풍속 ${OPS.wind_max_mps}m/s 초과 중 살포`, lg.wind_s, 0.5],
    ["정지 중 살포", lg.stop_s, 0.5],
    ["선회 중 살포", lg.turn_s, 0.5],
    [`${field} 밖 살포`, lg.outside_s, 0.5],
  ];
  if (OPS.pilot_range_m) {
    viol.push([`조종자와 ${OPS.pilot_range_m[0]}m 안에서 살포`, lg.near_s ?? 0, 0.5]);
    viol.push([`조종자와 ${OPS.pilot_range_m[1]}m 넘게 떨어져 살포`, lg.far_s ?? 0, 0.5]);
  }
  if (OPS.contour_tol_deg !== undefined) viol.push(["등고선을 가로질러(비탈 위아래로) 살포", lg.across_s ?? 0, 0.5]);
  if (site().map.no_spray?.length) viol.push(["살포 제외 구역(전선 아래) 살포", lg.nospray_s ?? 0, 0.5]);
  if (site().map.wires?.length)
    viol.push([`전선 ${WIRE_NEAR_M}m 안으로 접근(살포와 상관없이)`, lg.near_wire_s ?? 0, 0]);
  // 농촌진흥청 안전사용 매뉴얼: 들어 올릴 때는 살포를 끄고, 저수지·수로·양봉장·주택 위로는 날지 않는다
  viol.push(["살포하며 상승(들어 올릴 때는 살포 끔)", lg.climb_s ?? 0, 0.5]);
  const sens = (site().map.zones ?? []).filter((z) => NO_OVERFLY_KINDS.includes(z.kind)).map((z) => z.name);
  if (sens.length) viol.push([`민감 시설(${sens.join("·")}) 위 비행`, lg.overfly_s ?? 0, 0.5]);
  return viol;
}

/** 감수지 통과 기준(교육용): 구역 안 입자 밀도 지수 이상, 구역 밖 비산 지수 이하 */
const PAPER_STAND_MIN = 3;
const PAPER_DRIFT_MAX = 1;

/** 위로 날면 안 되는 민감 구역 종류 — sim-core spray.rs NO_OVERFLY_KINDS와 같게 */
const NO_OVERFLY_KINDS = ["apiary", "house", "water"];

/** 살포 결과 */
export function SprayResult({
  s,
  goal,
  papers,
  onClose,
  onAnalyze,
}: {
  s: SprayStats;
  /** 산림 방제: 감수지 평가(구역 안 입자 밀도·구역 밖 비산) */
  papers?: PaperRow[] | null;
  /** 지금 회차의 살포 기준(있으면 이것으로 통과 판단) */
  goal?: SprayGoal | null;
  onClose: () => void;
  onAnalyze?: () => void;
}) {
  const lg = s.log;
  const { q: Q, field } = site();
  const pass = sprayPass(s, goal);
  const okMin = goal?.ok ?? Q.pass_ok_area;
  const underMax = goal ? goal.under : Q.pass_under_area;
  const by = goal ? "이번 회차 기준" : "기준";
  const sec = (v: number) => `${v.toFixed(1)}초`;
  const viol = sprayViolations(lg);
  return (
    <div className="panel result spray-result" role="dialog" aria-label="살포 결과">
      <div className="row">
        <strong>📊 살포 결과</strong>
        <span className={pass ? "ok" : "bad"}>{pass ? `✓ ${by} 통과` : `✗ ${by} 미달`}</span>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="spray-bars" aria-label="면적 비율">
        <div style={{ width: pct(s.under_ratio), background: css(rateColor(0.3)) }} title="미살포" />
        <div
          style={{
            width: pct(Math.max(0, 1 - s.under_ratio - s.ok_ratio - s.over_ratio)),
            background: css(rateColor(0.6)),
          }}
          title="부족·많음"
        />
        <div style={{ width: pct(s.ok_ratio), background: css(rateColor(1)) }} title="적정" />
        <div style={{ width: pct(s.over_ratio), background: css(rateColor(2)) }} title="과다" />
      </div>
      <table className="list">
        <tbody>
          <tr>
            <td>적정(목표 ±{pct(Q.ok_band)})</td>
            <td className={s.ok_ratio >= okMin ? "num ok" : "num bad"}>
              {pct(s.ok_ratio)}{" "}
              <span className="muted">
                ({by} {pct(okMin)} 이상)
              </span>
            </td>
          </tr>
          <tr>
            <td>미살포(목표의 {pct(Q.under_ratio)} 미만)</td>
            {/* 회차 기준에 미살포가 없으면(그 회차는 적정 면적만 본다) 기준을 붙이지 않는다 */}
            <td className={underMax === undefined || s.under_ratio <= underMax ? "num" : "num bad"}>
              {pct(s.under_ratio)}{" "}
              {underMax !== undefined && (
                <span className="muted">
                  ({by} {pct(underMax)} 이하)
                </span>
              )}
            </td>
          </tr>
          <tr>
            <td>과다(목표의 {pct(Q.over_ratio)} 초과)</td>
            <td className="num">{pct(s.over_ratio)}</td>
          </tr>
          <tr>
            <td>평균 살포량 · 균일도(변동계수)</td>
            <td className="num">
              {s.mean_rate_lpha.toFixed(1)} / {s.target_rate_lpha} L/ha · {s.cv.toFixed(2)}
            </td>
          </tr>
          <tr>
            <td>
              뿌린 양 · {field} 안 · {field} 밖(비산)
            </td>
            <td className="num">
              {s.sprayed_l.toFixed(2)} · {s.in_field_l.toFixed(2)} ·{" "}
              <span className={s.outside_l > 0.05 * Math.max(0.01, s.sprayed_l) ? "warn" : ""}>
                {s.outside_l.toFixed(2)} L
              </span>
            </td>
          </tr>
          {s.zones.map((z) => (
            <tr key={z.id}>
              <td>민감 구역 · {z.name}에 날아간 양</td>
              <td className={z.liters > 0.005 ? "num bad" : "num ok"}>{(z.liters * 1000).toFixed(0)} mL</td>
            </tr>
          ))}
          {goal?.zoneMl !== undefined && (
            <tr>
              <td>민감 구역으로 날아간 양 합계</td>
              <td className={s.zones.reduce((a, z) => a + z.liters * 1000, 0) <= goal.zoneMl ? "num ok" : "num bad"}>
                {s.zones.reduce((a, z) => a + z.liters * 1000, 0).toFixed(0)} mL{" "}
                <span className="muted">
                  ({by} {goal.zoneMl}mL 이하)
                </span>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {papers && papers.length > 0 && (
        <>
          <div className="small">
            🧻 감수지 평가(산림병해충 방제사업 매뉴얼 5.2·5.3 — 구역 안은 고르게, 구역 밖 풍하 20·30m는 날아가지 않게)
          </div>
          <table className="list small" aria-label="감수지 평가">
            <tbody>
              {papers.map((p) => {
                const ok = p.kind === "stand" ? p.index >= PAPER_STAND_MIN : p.index <= PAPER_DRIFT_MAX;
                return (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td className={ok ? "num ok" : "num bad"}>
                      {p.drops.toFixed(0)}개/cm² · 지수 {p.index}
                      {p.kind === "stand"
                        ? ok
                          ? " ✓"
                          : ` ✗ 부족(지수 ${PAPER_STAND_MIN} 이상)`
                        : ok
                          ? " ✓ 비산 적음"
                          : " ✗ 비산"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="muted small">
            지수는 0.2mm 물방울 기준(2·4·8…256개/cm²마다 1씩). 통과 기준(구역 안 {PAPER_STAND_MIN} 이상, 밖{" "}
            {PAPER_DRIFT_MAX} 이하)은 교육용 값입니다.
          </div>
        </>
      )}
      <div className="small">
        운용 기준 위반(살포하는 동안 · 민감 시설 위 비행은 살포와 상관없이, 총 살포 {sec(lg.spraying_s)})
      </div>
      <ul className="spray-viol">
        {viol.map(([t, v, lim]) => (
          <li key={t} className={v > lim ? "bad" : "ok"}>
            {v > lim ? "✗" : "✓"} {t}: {sec(v)}
          </li>
        ))}
      </ul>
      <div className="muted small">
        기준값은 초안입니다(교수 검수 후 확정). 살포량 지도: 파랑 미살포 · 초록 적정 · 빨강 과다.
      </div>
      {onAnalyze && (
        <button className="on" onClick={onAnalyze}>
          🔬 전체 지도로 자세히 분석
        </button>
      )}
    </div>
  );
}
