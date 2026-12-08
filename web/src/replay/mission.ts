// 과정 임무 기록(리플레이용): 비행 로그(sim-core record.rs, 서버 채점용)는 그대로 두고, 과정 장치의 상태
// (spray_state·fpv_state·search_state·recon_state 그대로 + 수색·정찰은 짐벌 [기울기, 줌, 열화상])를 0.2초마다
// 따로 기록한다. 저장할 때는 비행 로그 옆에 별도 파일로 올리고, 리플레이할 때 같은 sim 시각 t로 맞춰
// 실제 비행 때와 같은 화면(상태 정보·분무·다음 게이트·조준점·짐벌 화면)을 다시 그린다.
import type { ScenarioId } from "../scenario/scenarios";
import type { FpvCourse } from "../scene/fpvfield";
import type { SearchEnvState } from "../ui/SearchEnv";
import type { SprayGridInfo } from "../scene/sprayfield";

export type MissionScenario = Exclude<ScenarioId, "exam1">;

/** 과정 상태를 되살리는 데 필요한 것(지도·코스·실종자 자리·환경·살포량 지도) */
export interface MissionContext {
  scenario: MissionScenario;
  /** FPV: 코스 전체(내 코스는 다른 컴퓨터에 없을 수 있어 통째로) */
  fpvCourse?: FpvCourse;
  /** 수색: 지도 id, 실종자 자리 seed, 환경 */
  searchMap?: string;
  searchSeed?: number;
  searchEnv?: SearchEnvState;
  /** 방제·산림: 기록을 끝낼 때의 살포량 지도(칸마다 L) */
  sprayGrid?: { info: SprayGridInfo; grid: number[]; targetLpha: number };
}

export interface MissionLog extends MissionContext {
  version: 2;
  /** 한 행의 값 개수(시각 t 제외) */
  width: number;
  /** 행 우선 평면 배열: [t, 값 × width] × 행 */
  rows: number[];
}

export class MissionRecorder {
  private width = -1;
  readonly rows: number[] = [];
  private lastT = -1e9;

  constructor(readonly ctx: MissionContext) {}

  /** 0.2초마다 한 행. 리셋으로 시각이 되돌아가면 처음부터 */
  push(t: number, values: ArrayLike<number>) {
    if (t < this.lastT) {
      this.rows.length = 0;
      this.lastT = -1e9;
    }
    if (t - this.lastT < 0.2 - 1e-6) return;
    if (this.width < 0) this.width = values.length;
    if (values.length !== this.width) return;
    this.lastT = t;
    this.rows.push(t);
    for (let i = 0; i < values.length; i++) this.rows.push(values[i]);
  }

  get count() {
    return this.width > 0 ? this.rows.length / (this.width + 1) : 0;
  }

  finish(extra: Partial<MissionContext> = {}): MissionLog {
    return { version: 2, ...this.ctx, ...extra, width: Math.max(0, this.width), rows: this.rows.slice() };
  }
}

/** 시각 t의 값(그 시각 이전 가장 가까운 행). 기록이 없으면 null */
export function missionAt(m: MissionLog, t: number): number[] | null {
  const w = m.width + 1;
  const n = w > 1 ? Math.floor(m.rows.length / w) : 0;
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
  return m.rows.slice(k + 1, k + w);
}
