// 임무 종료 조건: 과정(시나리오)마다 언제 임무가 끝나는지와 결과(완수·미완·실패)를 정한다.
// 자유 연습에서 쓰고(데모·회차 연습·리플레이·모의 평가 제외), 리셋하면 새 임무가 시작된다.
import type { ScenarioId } from "./scenarios";

export type MissionOutcome = "done" | "partial" | "fail";

export interface MissionEnd {
  outcome: MissionOutcome;
  /** 무엇 때문에 끝났는지(쉬운 말 한 줄) */
  reason: string;
  /** 결과 요약(한두 줄) */
  detail?: string;
}

/** 임무 판정에 쓰는 지금 상태 */
export interface MissionState {
  scenario: ScenarioId;
  /** 이번 임무에서 날았다(이륙한 적 있음) */
  flew: boolean;
  /** 방금 착륙해 시동을 껐다(시동 켜짐 → 꺼짐, 지상) */
  justShutDown: boolean;
  crashed: boolean;
  crashCause?: string;
  /** 이착륙장까지 수평 거리(m) */
  padDist: number;
  /** 이륙 뒤 지난 비행 시간(s) */
  flightS: number;
  spray?: { liquid: number; sprayed: number; okRatio: number; underRatio: number; pass: boolean };
  fpv?: { finished: boolean; laps: number; target: number; best: number };
  search?: {
    found: number;
    total: number;
    coverage: number;
    falseReports: number;
    /** 배터리(%)·귀환 기준(%), 기준 아래로 날았는지(-1 = 배터리 정보 없음) */
    battery: number;
    reserve: number;
    belowReserve: boolean;
  };
  recon?: {
    wps: number;
    wpTotal: number;
    observed: number;
    pois: number;
    battery: number;
    pass: boolean;
    landedHome: boolean;
  };
  inspect?: {
    found: number;
    total: number;
    correct: number;
    questions: number;
    falseReports: number;
    tooCloseS: number;
    battery: number;
    belowReserve: boolean;
    landedHome: boolean;
  };
}

/** 이착륙장으로 친다(m) */
export const PAD_RADIUS_M = 3;

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 임무가 끝났으면 결과를, 아니면 null */
export function missionEnd(s: MissionState): MissionEnd | null {
  if (s.scenario === "exam1") return null;
  if (s.crashed)
    return {
      outcome: "fail",
      reason: `추락 — ${s.crashCause ?? "기체 파손"}`,
      detail: "기체를 잃어 임무를 이어갈 수 없습니다.",
    };
  switch (s.scenario) {
    case "spray":
    case "sprayauto":
    case "forest": {
      const sp = s.spray;
      if (!sp || !s.justShutDown || !s.flew || sp.sprayed < 0.05) return null;
      // 약액이 떨어져 내려온 것은 보급(채우고 이어서 뿌림)이지 임무 종료가 아니다
      if (sp.liquid < 0.3 && !sp.pass) return null;
      const detail = `적정 ${pct(sp.okRatio)} · 미살포 ${pct(sp.underRatio)} · 뿌린 양 ${sp.sprayed.toFixed(2)}L`;
      return sp.pass
        ? { outcome: "done", reason: "방제 완료 — 착륙해 시동을 껐습니다", detail }
        : { outcome: "partial", reason: "착륙해 시동을 껐지만 살포 기준에 못 미칩니다", detail };
    }
    case "fpv": {
      const f = s.fpv;
      if (f?.finished)
        return {
          outcome: "done",
          reason: `완주 — 목표 ${f.target}랩`,
          detail: f.best > 0 ? `최고 랩 ${f.best.toFixed(2)}초` : undefined,
        };
      if (f && s.justShutDown && s.flew && s.padDist <= PAD_RADIUS_M)
        return { outcome: "partial", reason: "완주 전에 착륙해 시동을 껐습니다", detail: `${f.laps} / ${f.target}랩` };
      return null;
    }
    case "search": {
      const r = s.search;
      if (!r) return null;
      const batt = r.battery >= 0 ? ` · 배터리 ${Math.round(r.battery)}% 남음` : "";
      const detail = `발견 ${r.found} / ${r.total}명 · 본 면적 ${pct(r.coverage)} · 오보 ${r.falseReports}${batt}`;
      // 비행 시간은 배터리가 정한다(다 쓰면 추락 — 위에서 실패). 귀환 기준 아래로 날았으면 완수가 아니다
      if (!s.justShutDown || !s.flew || s.padDist > PAD_RADIUS_M) return null;
      if (r.belowReserve)
        return {
          outcome: "partial",
          reason: `배터리 귀환 기준(${Math.round(r.reserve)}%) 아래로 비행했습니다 — 기준 전에 돌아와야 합니다`,
          detail,
        };
      return r.found >= r.total && r.total > 0
        ? { outcome: "done", reason: "모두 찾고 이착륙장에 돌아왔습니다", detail }
        : { outcome: "partial", reason: "다 찾지 못하고 귀환했습니다", detail };
    }
    case "recon": {
      const r = s.recon;
      if (!r) return null;
      const detail = `순찰 경로점 ${r.wps} / ${r.wpTotal} · 발견 ${r.observed} / ${r.pois}건 · 배터리 ${Math.round(r.battery)}%`;
      if (s.flew && !s.justShutDown && r.battery <= 0)
        return { outcome: "fail", reason: "배터리 소진 — 실제라면 강제로 착륙하거나 추락합니다", detail };
      if (!s.justShutDown || !s.flew) return null;
      if (!r.landedHome) return { outcome: "partial", reason: "출발 지점이 아닌 곳에 내렸습니다", detail };
      return r.pass
        ? { outcome: "done", reason: "순찰 완료 — 귀환해 착륙했습니다", detail }
        : { outcome: "partial", reason: "귀환했지만 순찰 기준에 못 미칩니다", detail };
    }
    case "inspect": {
      const r = s.inspect;
      if (!r) return null;
      const detail = `결함 ${r.found} / ${r.total}곳 · 보고 문항 ${r.correct} / ${r.questions} · 오보 ${r.falseReports} · 너무 가까이 ${r.tooCloseS.toFixed(1)}초 · 배터리 ${Math.round(r.battery)}%`;
      if (!s.justShutDown || !s.flew) return null;
      if (!r.landedHome) return { outcome: "partial", reason: "출발 지점이 아닌 곳에 내렸습니다", detail };
      if (r.belowReserve)
        return {
          outcome: "partial",
          reason: "배터리 귀환 기준 아래로 비행했습니다 — 기준 전에 돌아와야 합니다",
          detail,
        };
      const ok = r.found >= r.total && r.total > 0 && r.correct >= r.questions * 0.8 && r.tooCloseS < 1;
      return ok
        ? { outcome: "done", reason: "점검 완료 — 결함을 모두 찾아 보고하고 귀환했습니다", detail }
        : { outcome: "partial", reason: "귀환했지만 점검 기준(모두 발견·문항 80%·이격 거리)에 못 미칩니다", detail };
    }
  }
}

export const OUTCOME_NAME: Record<MissionOutcome, string> = { done: "완수", partial: "미완", fail: "실패" };
