// 정찰 데모 측정 기록(콘솔 한 줄 "[recon-demo] {...}"): 데모 조종사가 착륙하면 App이 남기고, 측정용 수동 시험
// (e2e/measure/recon.measure.ts)과 빠른 측정 도구(tools/recon-measure)가 같은 형식으로 읽는다.
// 판정 값(일어남·합격)과 상황마다 결과·놓친 까닭은 여기서만 쓴다(데모 조종사는 받지 않는다: reconPilot.ts pilotView).
import type { ReconMap } from "../scene/reconfield";
import type { ReconStats } from "../sim/protocol";
import type { ReconPilotLog, ReconStrategy } from "./reconPilot";
import { songdoPlaceKind, type SongdoArea } from "./songdoGen";

export interface ReconIncidentLog {
  k: number;
  id: string;
  /** 자리 종류(송도: hot 중점 지점·front 건물 둘레·wp 경로점 둘레·band 순찰 선 띠) */
  place: string;
  t0: number;
  /** 화면에 든 시간(s), 찾았는지, 찾은 시각 */
  obs: number;
  found: boolean;
  ft: number | null;
  /** 놓친 까닭: ① 화면에 한 번도 안 듦 ② 화면에 들었으나 보고 못 함 ③ 지나간 뒤 일어남(빠른 측정에서만 가름) */
  cause: string;
  /** 처음 화면에 든 때 하던 일 */
  during: string;
}

export interface ReconDemoLog extends Omit<ReconPilotLog, "strategy"> {
  found: number;
  happened: number;
  pass: boolean;
  maxAlt: number;
  strategy: string;
  incidents: ReconIncidentLog[];
}

/** 전략을 짧게(측정 표에 적기 좋게) */
export function strategyTag(s: ReconStrategy) {
  const on = [
    s.weave && "weave",
    s.looks === "auto" && "ring6",
    s.looks === "mixed" && "ring6+4way",
    s.roofScan && "roof",
    s.carFallback && "car",
    s.sidepass && "side",
    s.exitLooks && "exit",
    s.roofPass !== "off" && `roofpass-${s.roofPass}`,
  ].filter(Boolean);
  return on.length ? on.join("+") : "old";
}

export function reconDemoLog(
  map: ReconMap,
  st: ReconStats | null,
  plog: ReconPilotLog,
  maxAlt: number,
  passedAt?: (k: number) => number | null,
): ReconDemoLog {
  const area = /^songdo-(west|east)-/.exec(map.id)?.[1] as SongdoArea | undefined;
  const incidents = map.pois.map((p, k): ReconIncidentLog => {
    const r = st?.pois[k];
    const t0 = p.t_start ?? 0;
    const at = (p.path?.[0] ?? p.pos) as [number, number];
    const passed = passedAt?.(k) ?? null;
    const cause = r?.found
      ? "-"
      : r && r.happened === false
        ? "일어나지 않음"
        : (r?.observed_s ?? 0) > 0
          ? "②"
          : passed !== null && t0 > passed
            ? "③"
            : "①";
    return {
      k,
      id: p.id,
      place: p.path ? "moving" : area ? songdoPlaceKind(area, at) : "city",
      t0,
      obs: Math.round((r?.observed_s ?? 0) * 10) / 10,
      found: !!r?.found,
      ft: r?.found_t != null ? Math.round(r.found_t) : null,
      cause,
      during: plog.seenDuring[k] ?? "-",
    };
  });
  return {
    ...plog,
    found: st?.found_n ?? incidents.filter((i) => i.found).length,
    happened: st?.happened_n ?? 0,
    pass: !!st?.pass,
    maxAlt: Math.round(maxAlt * 10) / 10,
    strategy: strategyTag(plog.strategy),
    incidents,
  };
}
