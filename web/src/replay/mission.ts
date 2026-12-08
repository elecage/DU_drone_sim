// 과정 임무 기록(리플레이용): 비행 로그(sim-core record.rs, 서버 채점용)는 그대로 두고, 과정마다 필요한 상태를
// 0.2초마다 따로 기록한다. 저장할 때는 비행 로그 옆에 별도 파일로 올리고, 리플레이할 때 같은 시각(sim 시각 t)으로 맞춘다.
import type { ScenarioId } from "../scenario/scenarios";
import type { FpvCourse } from "../scene/fpvfield";
import type { SearchTarget } from "../scene/searchfield";
import type { SearchEnvState } from "../ui/SearchEnv";
import type { SprayGridInfo } from "../scene/sprayfield";

/** 과정마다 기록하는 칸(행 = [t, ...칸]) */
export const MISSION_KEYS: Record<Exclude<ScenarioId, "exam1">, string[]> = {
  spray: ["t", "flowing", "liquid", "sprayed", "heightAboveCrop", "swath"],
  fpv: ["t", "next", "gates", "laps", "target", "lapTime", "best", "finished"],
  search: ["t", "pitch", "zoom", "thermal", "coverage", "found", "total", "falseReports", "aimX", "aimY", "aimOk", "aimZ", "detect", "agl", "terrainT"],
  recon: ["t", "pitch", "zoom", "nextWp", "wps", "battery", "observed", "pois", "aimX", "aimY", "aimOk", "detect"],
};

/** 과정 상태를 되살리는 데 필요한 것(지도·코스·지형·환경·실종자 자리) */
export interface MissionContext {
  scenario: Exclude<ScenarioId, "exam1">;
  /** FPV: 코스 전체(내 코스는 다른 컴퓨터에 없을 수 있어 통째로) */
  fpvCourse?: FpvCourse;
  /** 수색: 지도 id, 실종자 자리 seed, 환경, 실종자(자세·걷기) */
  searchMap?: string;
  searchSeed?: number;
  searchEnv?: SearchEnvState;
  searchTargets?: SearchTarget[];
  /** 방제: 기록을 끝낼 때의 살포량 지도(칸마다 L) */
  sprayGrid?: { info: SprayGridInfo; grid: number[]; targetLpha: number };
}

export interface MissionLog extends MissionContext {
  version: 1;
  keys: string[];
  /** 행 우선 평면 배열 */
  rows: number[];
}

export class MissionRecorder {
  readonly keys: string[];
  readonly rows: number[] = [];
  private lastT = -1e9;

  constructor(readonly ctx: MissionContext) {
    this.keys = MISSION_KEYS[ctx.scenario];
  }

  /** 0.2초마다 한 행(값 개수는 keys와 같아야 한다) */
  push(t: number, values: number[]) {
    if (t - this.lastT < 0.2 - 1e-6) return;
    if (t < this.lastT) this.rows.length = 0; // 리셋으로 시각이 되돌아가면 처음부터
    this.lastT = t;
    this.rows.push(t, ...values);
  }

  finish(extra: Partial<MissionContext> = {}): MissionLog {
    return { version: 1, ...this.ctx, ...extra, keys: this.keys, rows: this.rows.slice() };
  }
}

/** 시각 t의 행(그 시각 이전 가장 가까운 행). 칸 이름으로 값을 꺼낸다 */
export function missionAt(m: MissionLog, t: number): Record<string, number> | null {
  const w = m.keys.length;
  const n = Math.floor(m.rows.length / w);
  if (!n) return null;
  let lo = 0;
  let hi = n - 1;
  if (t <= m.rows[0]) hi = 0;
  else
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (m.rows[mid * w] <= t) lo = mid;
      else hi = mid - 1;
    }
  const k = Math.max(0, Math.min(lo, hi)) * w;
  const out: Record<string, number> = {};
  m.keys.forEach((key, i) => (out[key] = m.rows[k + i]));
  return out;
}
