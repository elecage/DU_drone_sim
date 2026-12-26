// 과정 임무 기록(리플레이용): 비행 로그(sim-core record.rs, 서버 채점용)는 그대로 두고, 과정 장치의 상태
// (spray_state·fpv_state·search_state·recon_state 그대로 + 수색·순찰은 짐벌 [기울기, 줌, 열화상])를 0.2초마다
// 따로 기록한다. 저장할 때는 비행 로그 옆에 별도 파일로 올리고, 리플레이할 때 같은 sim 시각 t로 맞춰
// 실제 비행 때와 같은 화면(상태 정보·분무·다음 게이트·조준점·짐벌 화면)을 다시 그린다.
import type { ScenarioId } from "../scenario/scenarios";
import type { FpvCourse } from "../scene/fpvfield";
import type { SearchEnvState } from "../ui/SearchEnv";
import type { SprayGridInfo } from "../scene/sprayfield";
import type { CourseFinal } from "../sim/protocol";
import type { GridInfo, TrailPt } from "../map2d/map2d";
import type { SprayGoal, SpraySiteId } from "../spray/site";

export type MissionScenario = Exclude<ScenarioId, "exam1">;

/** 과정 상태를 되살리는 데 필요한 것(지도·코스·실종자 자리·환경·살포량 지도) */
export interface MissionContext {
  scenario: MissionScenario;
  /** FPV: 코스 전체(내 코스는 다른 컴퓨터에 없을 수 있어 통째로) */
  fpvCourse?: FpvCourse;
  /** 수색: 지도 id, 실종자 자리 seed, 환경 */
  searchMap?: string;
  searchSeed?: number;
  /** 수색: 무작위 지형 seed(없거나 0이면 지도에 정해진 지형) */
  searchTerrainSeed?: number;
  /** 방제: 연습장(평지 논·산림·다랑이). 없으면 과정의 기본 연습장 */
  spraySite?: SpraySiteId;
  /** 순찰: 무작위 임무 seed(없거나 0이면 기본 지도) */
  reconSeed?: number;
  /** 시가지(경찰 상황) 순찰 임무 */
  reconCity?: boolean;
  /** 순찰 지역: 실제 지형 바탕 송도 센트럴파크 순찰 시나리오(서쪽·동쪽, 예전 "songdo" = 서쪽). 없으면 격자 시가지 */
  reconArea?: "songdo-west" | "songdo-east" | "songdo";
  /** 순찰: 시가지를 만든 조건(유형·섞기, 꼭 나올 상황, seed 0일 때 쓴 도시). 없는 예전 기록은 지금 설정으로 만든다 */
  reconPlace?: { area: string; must: string[]; citySeed: number };
  /** 시설물 점검: 현장(교량·고층건물)과 결함을 고른 seed */
  inspectSite?: import("../scenario/inspectSites").InspectSiteId;
  inspectSeed?: number;
  searchEnv?: SearchEnvState;
  /** 방제·산림: 기록을 끝낼 때의 살포량 지도(칸마다 L) */
  sprayGrid?: { info: SprayGridInfo; grid: number[]; targetLpha: number };
  /** 기록을 끝낼 때의 과정 결과(리플레이 채점표: 순찰은 경로점·식별, 수색은 발견, FPV는 랩, 방제는 살포 결과) */
  final?: CourseFinal;
  /** 방제: 그때 회차의 살포 기준(있으면 채점표가 그 기준으로 판단) */
  sprayGoal?: SprayGoal | null;
  /** 분석 창용 지나온 길(살포 중·운용 기준 위반·그래프 값, 기록 시간 안만, 줄여서) */
  trail?: TrailPt[];
  /** 수색: 기록 끝의 본 곳 격자(분석 지도) */
  searchSeen?: { info: GridInfo; grid: number[] };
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

  /** 기록한 첫 행의 시각(없으면 -Infinity) */
  get startT() {
    return this.rows.length ? this.rows[0] : -Infinity;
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

/** 분석 창용 지나온 길: 기록 시간(startT 이후)만, 점이 많으면 고르게 줄인다(살포 켬/끔·위반이 바뀌는 점은 남긴다) */
export function missionTrail(trail: readonly TrailPt[], startT: number, max = 6000): TrailPt[] {
  const pts = trail.filter((p) => p.t >= startT - 1e-6);
  if (pts.length <= max) return pts.map((p) => ({ ...p }));
  const step = pts.length / max;
  const out: TrailPt[] = [];
  let next = 0;
  pts.forEach((p, i) => {
    const prev = pts[i - 1];
    const change = !!prev && (!!prev.on !== !!p.on || prev.warn !== p.warn);
    if (i >= next || change || i === pts.length - 1) {
      out.push({ ...p });
      if (i >= next) next += step;
    }
  });
  return out;
}

/** 기록한 과정에 맞는 결과만 남긴다(다른 과정 장치가 켜져 있었더라도 섞이지 않게) */
export function finalFor(scenario: MissionScenario, f: CourseFinal): CourseFinal {
  switch (scenario) {
    case "spray":
    case "sprayauto":
    case "forest":
      return { spray: f.spray };
    case "search":
      return { search: f.search };
    case "recon":
      return { recon: f.recon };
    case "fpv":
      return { fpv: f.fpv };
    case "inspect":
      return { inspect: f.inspect };
  }
}
