// 회차별 커리큘럼(rules/curriculum-1jong.json): 형식, 연습 단계 확인, 음성 안내.
import data from "../../../rules/curriculum-1jong.json";
import sprayData from "../../../rules/curriculum-spray.json";
import forestData from "../../../rules/curriculum-forest.json";
import { euro, site, type SprayGoal, type SpraySiteId } from "../spray/site";
import fpvData from "../../../rules/curriculum-fpv.json";
import searchData from "../../../rules/curriculum-search.json";
import reconData from "../../../rules/curriculum-recon.json";
import inspectData from "../../../rules/curriculum-inspect.json";
import type { ScenarioId } from "../scenario/scenarios";
import { coursePoint } from "../scene/scene";
import type { WindSetting } from "../sim/protocol";
import type { ExamVariant } from "../sim/variant";
import { safeSet } from "../store";
import { sayEmergency } from "./emergency";

export type StickFn = "throttle" | "yaw" | "pitch" | "roll" | "csc" | "all";

export interface StickGuideItem {
  fn: StickFn;
  /** 1 = 위·오른쪽·앞, -1 = 아래·왼쪽·뒤, 0 = 양쪽·가운데 */
  dir: number;
  text: string;
}

export interface StepCheck {
  armed?: boolean;
  airborne?: boolean;
  alt_min?: number;
  alt_max?: number;
  /** 규정팩 지점 이름 */
  at?: string;
  /** 단계 시작 위치 기준 이동량 [오른쪽, 앞] m */
  offset?: [number, number];
  r?: number;
  heading?: number;
  heading_tol?: number;
  mode?: "gps" | "atti";
  speed_max?: number;
  checklist?: boolean;
  /** 비행 전 기체 점검(구호)을 모든 부위 마치고, 불량은 수리했다 */
  inspect?: boolean;
  // ── 방제 과정(방제 연습장 좌표·살포 상태) ──
  /** 이 좌표(방제 연습장 ENU m)에서 r 안 */
  xy?: [number, number];
  /** xy 지점 이름(없으면 "목표 지점") */
  xy_label?: string;
  /** 탱크 약액(L) 이상 */
  liquid_min?: number;
  /** 살포 스위치 켜짐/꺼짐 */
  spray_on?: boolean;
  /** 작물 위 높이 범위(m) */
  crop_h?: [number, number];
  /** 논(필지) 위 */
  in_field?: boolean;
  /** 이번 작업에서 뿌린 양(L) 이상 */
  sprayed_min?: number;
  /** 적정 살포 면적 비율 이상, 미살포 비율 이하 */
  ok_area_min?: number;
  under_max?: number;
  /** 민감 구역(시설하우스 등)으로 날아간 양(mL) 이하 */
  zone_max_ml?: number;
  /** 약량 계산 문제·작업 판단 시나리오를 모두 맞혔다 */
  calc?: boolean;
  judge?: boolean;
  /** 방제: 안전점검 체크리스트의 이 단계(살포 전·살포 단계·살포 후)를 마침 */
  spray_checklist?: "pre" | "during" | "post";
  // ── 방제 심화(자동 비행) ──
  /** 이 종류의 자동 비행(필지 자동 경로·A-B)을 시작했다 */
  auto_started?: "auto" | "ab";
  /** 자동 비행이 끝까지 마쳤다(그만두지 않고) */
  auto_done?: boolean;
  /** 사람 접근 알림에 정해진 시간(3초) 안에 자동 비행을 멈췄다 */
  intrusion_ok?: boolean;
  /** 살포 제외 구역(전선 아래) 위 살포 시간이 이 값(초) 이하 */
  nospray_max_s?: number;
  /** 전선 3m 안으로 날았던 시간이 이 값(초) 이하 */
  near_wire_max_s?: number;
  /** 약액이 떨어져(liquid)·배터리가 귀환 기준 아래로(battery) 중단점을 남기고 돌아왔다 */
  auto_break?: "liquid" | "battery";
  /** 중단점에서 이어 하기로 자동 비행을 끝까지 마쳤다 */
  auto_resumed?: boolean;
  /** 배터리를 바꿨다 */
  battery_swapped?: boolean;
  /** 자동 비행 중 GPS가 끊긴 뒤 직접 조종해 이착륙장에 내려 시동을 껐다 */
  gps_loss_landed?: boolean;
  // ── FPV 과정 ──
  /** 시점(FPV 고글 화면) */
  view?: "fpv";
  /** 아크로 모드 켜짐/꺼짐 */
  acro?: boolean;
  /** 이번 비행에서 순서대로 지난 게이트 수(출발 게이트 포함) 이상 */
  fpv_gates_min?: number;
  /** 마친 랩 수 이상 */
  fpv_laps_min?: number;
  /** FPV: 배터리 남은 양(%) 이상, 최고 랩이 첫 랩보다 이만큼(s) 이상 빠르게 */
  fpv_battery_min?: number;
  fpv_improve_s?: number;
  // ── 수색·순찰(짐벌 카메라) ──
  /** 짐벌을 아래로 숙인 각(도) 이상, 줌 배율 이상, 열화상 켜짐 */
  pitch_min?: number;
  zoom_min?: number;
  thermal?: boolean;
  /** 수색: 본 면적 비율 이상, 찾은 실종자 수 이상, 오보 수 이하 */
  coverage_min?: number;
  found_min?: number;
  false_max?: number;
  /** 수색: 현장지휘소에 상태(누움·앉음·손짓·걷기)를 맞게 보고한 수 이상 */
  status_ok_min?: number;
  /** 수색: 소방헬기가 들어오면 제한 시간 안에 착륙(피양) */
  heli_yield?: boolean;
  /** 수색: 탐색 패턴(종류)을 켜고 꺾는 점의 이 비율(0~1) 이상 지나기, 구조 물품을 실종자 5m 안에 떨어뜨린 횟수 */
  pattern?: "parallel" | "square" | "sector";
  pattern_min?: number;
  drop_ok_min?: number;
  /** 순찰: 지난 경로점 수, 발견 보고한 상황 수(observed_min), 맞힌 문항 수, 남은 배터리(%) 이상, 임무 완수 */
  /** 시설물 점검: 발견한 결함 수, 맞힌 문항 수, 정면(15° 안) 보고 수 이상, 구조물 1.5m 안 시간(s) 이하,
   *  GPS 음영(교량 아래) 비행 시간(s) 이상, 가장 가까운 구조물까지 거리(m) 이하, 짐벌 각(도) 이하(음수 = 위로) */
  insp_found_min?: number;
  insp_correct_min?: number;
  insp_frontal_min?: number;
  insp_close_max_s?: number;
  insp_shadow_min_s?: number;
  /** 시설물 점검: 오보 횟수 이하 */
  insp_false_max?: number;
  near_max?: number;
  pitch_max?: number;
  wp_min?: number;
  observed_min?: number;
  correct_min?: number;
  /** 순찰: 선회(오빗)로 난 시간(s), 움직이는 대상을 찾은 뒤 화면에 담아 쫓은 시간(s), 열화상을 켬 */
  orbit_min?: number;
  track_min?: number;
  thermal_on?: boolean;
  battery_min?: number;
  mission_pass?: boolean;
}

/** 회차·단계가 따르는 코스 방향 종류(🧭) */
export type VariantKind = "triangle" | "circle" | "emergency" | "crosswind";

export interface LessonStep {
  say: string;
  check: StepCheck;
  hold_s?: number;
  /** 이 단계가 따르는 코스 방향(없으면 회차의 variant) */
  variant?: VariantKind;
}

/** 회차의 살포 기준: 적정 면적을 따지는 첫 단계의 기준(없으면 null) */
export function sprayGoalOf(w: Week | null | undefined): SprayGoal | null {
  const c = w?.steps.find((st) => st.check.ok_area_min !== undefined)?.check;
  if (!c) return null;
  // 제외 구역·전선 기준은 다른 단계에 있을 수도 있다
  const find = <K extends "nospray_max_s" | "near_wire_max_s">(k: K) =>
    w?.steps.map((st) => st.check[k]).find((v) => v !== undefined);
  return {
    ok: c.ok_area_min,
    under: c.under_max,
    zoneMl: c.zone_max_ml,
    nosprayMaxS: find("nospray_max_s"),
    nearWireMaxS: find("near_wire_max_s"),
  };
}

/** 방제 과정 단계 확인에 쓰는 살포 상태 */
export interface SprayLive {
  liquid: number;
  on: boolean;
  heightAboveCrop: number;
  inField: boolean;
  sprayed: number;
  okRatio: number;
  underRatio: number;
  zoneMl: number;
  /** 살포 제외 구역(전선 아래) 위에서 뿌린 시간, 전선 3m 안으로 날았던 시간(s) */
  nosprayS?: number;
  nearWireS?: number;
  calcPassed: boolean;
  judgePassed: boolean;
  /** 안전점검 체크리스트에서 마친 단계 */
  checklist?: { pre?: boolean; during?: boolean; post?: boolean };
  /** 방제 심화: 이번 연습의 자동 비행(시작한 종류·끝까지 마침·사람 접근 대응) */
  auto?: AutoLive;
}

export interface AutoLive {
  started: "auto" | "ab" | null;
  done: boolean;
  /** none 아직, pending 알림 중, ok 3초 안에 멈춤, late 늦음 */
  intrusion: "none" | "pending" | "ok" | "late";
  /** 약액·배터리가 모자라 자동으로 중단점을 남기고 돌아온 이유(없으면 null) */
  broke?: "liquid" | "battery" | null;
  /** 중단점에서 이어 한 자동 비행 */
  resumed?: boolean;
  /** 자동 비행 중 GPS가 끊겼고(lost), 직접 조종해 이착륙장에 내려 시동을 껐다(landed) */
  gps?: "none" | "lost" | "landed";
  /** 이번 연습에서 배터리를 바꾼 횟수 */
  swaps?: number;
}

/** 수색·순찰 단계 확인에 쓰는 상태(짐벌·수색 기록·순찰 기록) */
export interface CameraLive {
  pitch: number;
  zoom: number;
  thermal: boolean;
}
/** 소방헬기 진입 뒤 착륙(피양)까지 허용 시간(s) — SOP 325는 "즉시"라고만 해 교육용으로 정한 값(교수 검수) */
export const HELI_YIELD_S = 60;

export interface SearchLive {
  coverage: number;
  found: number;
  falseReports: number;
  /** 탐색 패턴(종류·지난 비율), 구조 물품 전달 성공 수 */
  pattern?: string;
  patternDone?: number;
  dropsOk?: number;
  /** 현장지휘소에 상태를 맞게 보고한 수 */
  statusOk?: number;
  /** 소방헬기 진입: 없음·알림(아직 안 내림)·제때 피양·늦음 */
  heli?: "none" | "pending" | "ok" | "late";
}
export interface InspectLive {
  found: number;
  correct: number;
  frontal: number;
  tooCloseS: number;
  shadowS: number;
  falseN: number;
  /** 가장 가까운 구조물까지 거리(m), 모르면 null */
  near: number | null;
}
export interface ReconLive {
  wp: number;
  observed: number;
  correct: number;
  battery: number;
  pass: boolean;
  orbit?: number;
  track?: number;
  thermal?: boolean;
}

/** FPV 과정 단계 확인에 쓰는 상태 */
export interface FpvLive {
  view: string;
  acro: boolean;
  laps: number;
  gatesPassed: number;
  /** 배터리 남은 양(%), 첫 랩·최고 랩 시간(s, 없으면 -1) */
  battery?: number;
  firstLap?: number;
  bestLap?: number;
}

export interface Week {
  week: number;
  id: string;
  title: string;
  summary: string;
  goals: string[];
  setup: {
    gps: boolean;
    wind: WindSetting;
    display: "all" | "exam";
    /** 시작 지점: 규정팩 지점 이름, 방제 과정은 "pad"(방제 연습장 이착륙장) */
    start: string;
    /** 방제: 시작할 때 탱크 약액(L), 속도 연동 유량 */
    liquid?: number;
    speed_link?: boolean;
    /** FPV: 코스 id(fpv/courses.ts), 아크로로 시작 */
    course?: string;
    acro?: boolean;
    /** 수색: 지형(maps/search-*.json id) */
    terrain?: string;
    /** 방제 심화: 자동 비행 중 사람이 논으로 들어온다(알림 → 3초 안에 멈춰야) */
    intrusion?: boolean;
    /** 방제: 연습장(평지 논 spray·산림 forest·다랑이 terrace). 없으면 과정의 기본 연습장 */
    site?: SpraySiteId;
    /** 방제: 시작 배터리(%) — 낮게 주면 작업 중 귀환 기준 아래로 내려간다 */
    battery?: number;
    /** 방제 심화: 자동 비행을 시작하고 이 시간(s)이 지나면 GPS가 끊긴다 */
    gps_loss_after_s?: number;
    /** 시설물 점검: 점검 현장(교량·고층건물) */
    inspect_site?: import("../scenario/inspectSites").InspectSiteId;
    /** 수색: 이륙해 이 시간(s)을 날면 소방헬기가 비행 공역에 들어온다 → 즉시 착륙(피양) */
    heli_after_s?: number;
    /** 수색·순찰: 밤, 날씨 */
    night?: boolean;
    /** 순찰: 이 회차에 꼭 나오는 상황(pursuit 도주 차량 등) */
    must?: string[];
    weather?: "clear" | "fog" | "rain";
  };
  /** 회차 창에 여는 도구: 약량 계산기, 작업 판단 시나리오 */
  tool?: "calc" | "judge";
  guide: string[];
  sticks: StickGuideItem[];
  tips: string[];
  mistakes: string[];
  demo: unknown[];
  steps: LessonStep[];
  pass: string;
  mock_exam?: boolean;
  /** 데모 전에 비행 전 기체 점검(구호)을 먼저 보여 준다 */
  demo_inspect?: boolean;
  /** 이 회차의 데모·연습 점검에서 기체 이상이 나올 확률(없으면 rules 기본값) */
  defect_chance?: number;
  /** 이 회차가 따르는 코스 방향(🧭): 반대 방향이면 단계의 지점·기수·말을 좌우로 바꾼다 */
  variant?: VariantKind;
}

const VARIANT_FLAG: Record<VariantKind, keyof ExamVariant> = {
  triangle: "triangle_right_first",
  circle: "circle_ccw",
  emergency: "emergency_left",
  crosswind: "crosswind_left",
};
/** 반대 방향일 때 바꾸는 지점 */
const SWAP_POINT: Record<VariantKind, Record<string, string>> = {
  triangle: { B: "D", D: "B" },
  circle: { B: "D", D: "B" },
  emergency: { F_right: "F_left", F_left: "F_right" },
  crosswind: { B: "D", D: "B" },
};
const TEXT_SWAP: Record<string, string> = {
  B: "D",
  D: "B",
  "시계 방향": "반시계 방향",
  "반시계 방향": "시계 방향",
  왼쪽: "오른쪽",
  오른쪽: "왼쪽",
  좌측: "우측",
  우측: "좌측",
};

/** 이 종류가 지금 코스 방향에서 반대(기본과 좌우가 바뀜)인지 */
const flipped = (k: VariantKind | undefined, v: ExamVariant): k is VariantKind => !!k && v[VARIANT_FLAG[k]];

/** 좌우를 바꾼 말: B↔D(지점 이름), 왼쪽↔오른쪽, 좌측↔우측, 시계↔반시계(비상착륙은 좌우 말만) */
function mirrorText(t: string, k: VariantKind): string {
  const re =
    k === "emergency"
      ? /왼쪽|오른쪽|좌측|우측/g
      : /반시계 방향|시계 방향|왼쪽|오른쪽|좌측|우측|(?<![A-Za-z0-9])[BD](?![A-Za-z0-9])/g;
  return t.replace(re, (m) => TEXT_SWAP[m] ?? m);
}

function mirrorStep(st: LessonStep, k: VariantKind): LessonStep {
  const c = { ...st.check };
  if (c.at) c.at = SWAP_POINT[k][c.at] ?? c.at;
  // 원주비행·측풍접근은 기수도 반대쪽(왼쪽 90° ↔ 오른쪽 90°)
  if ((k === "circle" || k === "crosswind") && c.heading) c.heading = -c.heading;
  if (c.offset) c.offset = [-c.offset[0], c.offset[1]];
  return { ...st, check: c, say: mirrorText(st.say, k) };
}

/**
 * 회차를 지금 코스 방향(🧭)에 맞춘다: 반대 방향인 단계는 지점(B↔D, F_right↔F_left)·기수·말을 바꾸고,
 * 회차 전체가 한 기동이면 시작 지점·안내 글·측풍 방향도 바꾼다. 기본 방향이면 그대로 돌려준다.
 * (회차 데모는 sim-core lesson_course가 같은 방향으로 난다)
 */
export function weekForVariant(w: Week, v: ExamVariant): Week {
  const steps = w.steps.map((st) => {
    const k = st.variant ?? w.variant;
    return flipped(k, v) ? mirrorStep(st, k) : st;
  });
  if (!flipped(w.variant, v)) return steps.some((st, i) => st !== w.steps[i]) ? { ...w, steps } : w;
  const k = w.variant;
  const wind = k === "crosswind" ? { ...w.setup.wind, fromDeg: (360 - w.setup.wind.fromDeg) % 360 } : w.setup.wind;
  return {
    ...w,
    steps,
    summary: mirrorText(w.summary, k),
    guide: w.guide.map((g) => mirrorText(g, k)),
    tips: w.tips.map((g) => mirrorText(g, k)),
    setup: { ...w.setup, start: SWAP_POINT[k][w.setup.start] ?? w.setup.start, wind },
  };
}

export interface Course {
  title: string;
  version: string;
  status: string;
  /** 진도를 저장할 때 쓰는 과정 id(lesson_progress.course) */
  course: string;
  weeks: Week[];
}

export const curriculum = { course: "ts-1jong", ...(data as unknown as Omit<Course, "course">) } as Course;
/** 방제 실무 과정(rules/curriculum-spray.json): 실무 1~8회차 뒤에 심화(자동 비행) 9~15회차 */
export const sprayCurriculum = sprayData as unknown as Course;
/** 산림 방제 과정(rules/curriculum-forest.json) */
export const forestCurriculum = forestData as unknown as Course;
/** FPV 비행 과정(rules/curriculum-fpv.json) */
export const fpvCurriculum = fpvData as unknown as Course;
/** 수색·구조 과정, 순찰·감시 과정 */
export const searchCurriculum = searchData as unknown as Course;
export const reconCurriculum = reconData as unknown as Course;
/** 교육 과정(시나리오)마다 회차별 과정. 새 과정을 더하면 여기에도 과정을 더해야 한다(빠지면 타입 오류) */
export const CURRICULA: Record<ScenarioId, Course> = {
  exam1: curriculum,
  spray: sprayCurriculum,
  // 예전 방제 심화 과정: 방제 실무에 합쳐졌다(예전 기록·선택이 열리도록 같은 과정)
  sprayauto: sprayCurriculum,
  forest: forestCurriculum,
  fpv: fpvCurriculum,
  search: searchCurriculum,
  recon: reconCurriculum,
  inspect: inspectData as unknown as Course,
};
/** 모든 과정의 회차 */
export const allWeeks = () => [...new Set(Object.values(CURRICULA))].flatMap((c) => c.weeks);
/** 회차 id → 과정 id(진도 저장용) */
export const courseOfWeek = (weekId: string) =>
  (Object.values(CURRICULA).find((c) => c.weeks.some((w) => w.id === weekId)) ?? curriculum).course;

/** 단계 확인에 쓰는 지금 상태 */
export interface LiveState {
  armed: boolean;
  airborne: boolean;
  alt: number;
  x: number;
  y: number;
  heading: number;
  gpsActive: boolean;
  speed: number;
  checklistDone: boolean;
  /** 이번 연습의 기체 점검을 마쳤다(불량 수리 포함) */
  inspected: boolean;
  /** 방제 과정이면 살포 상태 */
  spray?: SprayLive;
  /** FPV 과정이면 시점·모드·게이트·랩 */
  fpv?: FpvLive;
  /** 수색·순찰이면 짐벌 카메라, 수색 기록, 순찰 기록 */
  camera?: CameraLive;
  search?: SearchLive;
  recon?: ReconLive;
  inspect?: InspectLive;
}

export interface CheckItem {
  label: string;
  ok: boolean;
}

const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const headingName = (d: number) =>
  d === 0 ? "전방" : d === -90 ? "왼쪽 90°" : d === 90 ? "오른쪽 90°" : Math.abs(d) === 180 ? "후방" : `${d}°`;
const pointName = (p: string) => (p === "H" ? "이착륙장" : p.startsWith("F_") ? "비상착륙장" : `${p}지점`);

/** 단계 조건을 하나씩 확인해 화면에 보여 줄 목록으로 */
export function evaluate(c: StepCheck, s: LiveState, origin: [number, number]): CheckItem[] {
  const out: CheckItem[] = [];
  const sp = s.spray;
  if (c.calc) out.push({ label: "약량 계산 문제 모두 정답", ok: !!sp?.calcPassed });
  if (c.judge) out.push({ label: "작업 판단 시나리오 모두 정답", ok: !!sp?.judgePassed });
  if (c.spray_checklist)
    out.push({
      label: `📋 방제 점검표 ${{ pre: "살포 전", during: "살포 단계", post: "살포 후" }[c.spray_checklist]} 점검 완료`,
      ok: !!sp?.checklist?.[c.spray_checklist],
    });
  const au = sp?.auto;
  if (c.auto_started)
    out.push({
      label: c.auto_started === "ab" ? "A-B 반자동 비행 시작" : "필지 자동 경로 비행 시작",
      ok: au?.started === c.auto_started,
    });
  if (c.auto_done) out.push({ label: "자동 비행을 끝까지 마침", ok: !!au?.done });
  if (c.auto_break)
    out.push({
      label:
        c.auto_break === "liquid"
          ? "약액이 떨어져 중단점을 남기고 이착륙장으로 돌아옴"
          : "배터리가 귀환 기준 아래로 내려가 중단점을 남기고 돌아옴",
      ok: au?.broke === c.auto_break,
    });
  if (c.battery_swapped) out.push({ label: "배터리 교체", ok: (au?.swaps ?? 0) > 0 });
  if (c.auto_resumed) out.push({ label: "중단점에서 이어 해 끝까지 마침", ok: !!au?.resumed && !!au?.done });
  if (c.gps_loss_landed)
    out.push({ label: "GPS가 끊긴 뒤 직접 조종해 이착륙장에 착륙·시동 끔", ok: au?.gps === "landed" });
  if (c.intrusion_ok)
    out.push({
      label:
        au?.intrusion === "late"
          ? "사람 접근에 3초 안에 멈추기 — 늦었습니다(다시 연습)"
          : "사람 접근 알림에 3초 안에 멈추기",
      ok: au?.intrusion === "ok",
    });
  if (c.liquid_min !== undefined)
    out.push({
      label: `약액 ${c.liquid_min}L 이상 (지금 ${(sp?.liquid ?? 0).toFixed(1)}L)`,
      ok: (sp?.liquid ?? 0) >= c.liquid_min - 1e-6,
    });
  if (c.inspect) out.push({ label: "기체 점검(구호) 마침 · 불량은 수리", ok: s.inspected });
  if (c.checklist !== undefined) out.push({ label: "비행 전 점검 완료", ok: s.checklistDone === c.checklist });
  if (c.mode) {
    const now = s.gpsActive ? "GPS" : "자세모드";
    out.push({
      label: `${c.mode === "gps" ? "GPS" : "자세모드(ATTI)"} (지금 ${now})`,
      ok: (c.mode === "gps") === s.gpsActive,
    });
  }
  if (c.armed !== undefined) out.push({ label: c.armed ? "시동 켜짐" : "시동 꺼짐", ok: s.armed === c.armed });
  if (c.airborne !== undefined) out.push({ label: c.airborne ? "비행 중" : "착지", ok: s.airborne === c.airborne });
  if (c.alt_min !== undefined || c.alt_max !== undefined) {
    const lo = c.alt_min ?? -Infinity;
    const hi = c.alt_max ?? Infinity;
    const range =
      c.alt_min !== undefined && c.alt_max !== undefined
        ? `${c.alt_min}~${c.alt_max}m`
        : c.alt_min !== undefined
          ? `${c.alt_min}m 이상`
          : `${c.alt_max}m 이하`;
    out.push({ label: `고도 ${range} (지금 ${s.alt.toFixed(1)}m)`, ok: s.alt >= lo && s.alt <= hi });
  }
  const r = c.r ?? 1;
  if (c.at) {
    const [px, py] = coursePoint(c.at);
    const d = Math.hypot(s.x - px, s.y - py);
    out.push({ label: `${pointName(c.at)} ${r}m 안 (지금 ${d.toFixed(1)}m)`, ok: d <= r });
  }
  if (c.offset) {
    const tx = origin[0] + c.offset[0];
    const ty = origin[1] + c.offset[1];
    const d = Math.hypot(s.x - tx, s.y - ty);
    out.push({ label: `목표 위치 ${r}m 안 (지금 ${d.toFixed(1)}m)`, ok: d <= r });
  }
  if (c.heading !== undefined) {
    const tol = c.heading_tol ?? 15;
    const d = angleDiff(s.heading, c.heading);
    out.push({ label: `기수 ${headingName(c.heading)} ±${tol}° (차이 ${d.toFixed(0)}°)`, ok: d <= tol });
  }
  if (c.speed_max !== undefined)
    out.push({ label: `속도 ${c.speed_max}m/s 이하 (지금 ${s.speed.toFixed(1)})`, ok: s.speed <= c.speed_max });
  if (c.xy) {
    const d = Math.hypot(s.x - c.xy[0], s.y - c.xy[1]);
    const name = c.xy_label ?? "목표 지점";
    out.push({ label: `${name} ${r}m 안 (지금 ${d.toFixed(1)}m)`, ok: d <= r });
  }
  if (c.in_field) out.push({ label: site().id === "forest" ? "방제구역(임분) 위" : "논(필지) 위", ok: !!sp?.inField });
  if (c.crop_h) {
    const h = sp?.heightAboveCrop ?? 0;
    out.push({
      label: `${site().crop} 위 ${c.crop_h[0]}~${c.crop_h[1]}m (지금 ${h.toFixed(1)}m)`,
      ok: h >= c.crop_h[0] && h <= c.crop_h[1] && s.airborne,
    });
  }
  if (c.spray_on !== undefined)
    out.push({ label: c.spray_on ? "살포 켜짐" : "살포 꺼짐", ok: !!sp && sp.on === c.spray_on });
  if (c.sprayed_min !== undefined)
    out.push({
      label: `뿌린 양 ${c.sprayed_min}L 이상 (지금 ${(sp?.sprayed ?? 0).toFixed(2)}L)`,
      ok: (sp?.sprayed ?? 0) >= c.sprayed_min,
    });
  if (c.ok_area_min !== undefined)
    out.push({
      label: `적정 살포 면적 ${Math.round(c.ok_area_min * 100)}% 이상 (지금 ${Math.round((sp?.okRatio ?? 0) * 100)}%)`,
      ok: (sp?.okRatio ?? 0) >= c.ok_area_min,
    });
  if (c.under_max !== undefined)
    out.push({
      label: `미살포 ${Math.round(c.under_max * 100)}% 이하 (지금 ${Math.round((sp?.underRatio ?? 1) * 100)}%)`,
      ok: (sp?.underRatio ?? 1) <= c.under_max,
    });
  if (c.nospray_max_s !== undefined)
    out.push({
      label: `살포 제외 구역(전선 아래) 살포 ${c.nospray_max_s}초 이하 (지금 ${(sp?.nosprayS ?? 0).toFixed(1)}초)`,
      ok: (sp?.nosprayS ?? 0) <= c.nospray_max_s,
    });
  if (c.near_wire_max_s !== undefined)
    out.push({
      label: `전선 3m 안으로 접근 ${c.near_wire_max_s}초 이하 (지금 ${(sp?.nearWireS ?? 0).toFixed(1)}초)`,
      ok: (sp?.nearWireS ?? 0) <= c.near_wire_max_s,
    });
  if (c.zone_max_ml !== undefined)
    out.push({
      label: `${euro(site().zone)} 날아간 양 ${c.zone_max_ml}mL 이하 (지금 ${Math.round(sp?.zoneMl ?? 0)}mL)`,
      ok: (sp?.zoneMl ?? 0) <= c.zone_max_ml,
    });
  const fp = s.fpv;
  if (c.view === "fpv") out.push({ label: "FPV(고글) 시점", ok: fp?.view === "fpv" });
  if (c.acro !== undefined) out.push({ label: c.acro ? "아크로 모드" : "앵글 모드", ok: !!fp && fp.acro === c.acro });
  if (c.fpv_gates_min !== undefined)
    out.push({
      label: `게이트 ${c.fpv_gates_min}개 순서대로 통과 (지금 ${fp?.gatesPassed ?? 0})`,
      ok: (fp?.gatesPassed ?? 0) >= c.fpv_gates_min,
    });
  const cam = s.camera;
  if (c.pitch_min !== undefined)
    out.push({
      label: `짐벌 ${c.pitch_min}° 이상 아래로 (지금 ${cam?.pitch ?? 0}°)`,
      ok: (cam?.pitch ?? 0) >= c.pitch_min,
    });
  if (c.zoom_min !== undefined)
    out.push({ label: `줌 ${c.zoom_min}× 이상 (지금 ${cam?.zoom ?? 1}×)`, ok: (cam?.zoom ?? 1) >= c.zoom_min });
  if (c.thermal !== undefined)
    out.push({ label: c.thermal ? "열화상 켜짐" : "열화상 꺼짐", ok: !!cam && cam.thermal === c.thermal });
  const se = s.search;
  if (c.coverage_min !== undefined)
    out.push({
      label: `본 면적 ${Math.round(c.coverage_min * 100)}% 이상 (지금 ${Math.round((se?.coverage ?? 0) * 100)}%)`,
      ok: (se?.coverage ?? 0) >= c.coverage_min,
    });
  if (c.found_min !== undefined)
    out.push({
      label: `실종자 ${c.found_min}명 발견 보고 (지금 ${se?.found ?? 0}명)`,
      ok: (se?.found ?? 0) >= c.found_min,
    });
  if (c.pattern !== undefined || c.pattern_min !== undefined) {
    const name = { parallel: "평행(ㄹ자)", square: "확대 정방형", sector: "섹터" }[c.pattern ?? "parallel"];
    const want = c.pattern_min ?? 1;
    out.push({
      label: `🧭 ${name} 패턴 꺾는 점 ${Math.round(want * 100)}% 지나기 (지금 ${Math.round((se?.pattern === (c.pattern ?? se?.pattern) ? (se?.patternDone ?? 0) : 0) * 100)}%)`,
      ok: (!c.pattern || se?.pattern === c.pattern) && (se?.patternDone ?? 0) >= want,
    });
  }
  if (c.heli_yield)
    out.push({
      label: `소방헬기 진입 시 ${HELI_YIELD_S}초 안에 착륙(피양) (지금 ${
        { none: "헬기 아직 없음", pending: "헬기 진입 — 착륙하세요", ok: "피양 완료", late: "늦음" }[se?.heli ?? "none"]
      })`,
      ok: se?.heli === "ok",
    });
  if (c.status_ok_min !== undefined)
    out.push({
      label: `현장지휘소에 상태 ${c.status_ok_min}명 맞게 보고 (지금 ${se?.statusOk ?? 0}명)`,
      ok: (se?.statusOk ?? 0) >= c.status_ok_min,
    });
  if (c.drop_ok_min !== undefined)
    out.push({
      label: `구조 물품을 실종자 5m 안에 ${c.drop_ok_min}번 떨어뜨리기(P) (지금 ${se?.dropsOk ?? 0}번)`,
      ok: (se?.dropsOk ?? 0) >= c.drop_ok_min,
    });
  if (c.false_max !== undefined)
    out.push({
      label: `오보 ${c.false_max}번 이하 (지금 ${se?.falseReports ?? 0}번)`,
      ok: (se?.falseReports ?? 0) <= c.false_max,
    });
  const ins = s.inspect;
  if (c.near_max !== undefined)
    out.push({
      label: `구조물까지 ${c.near_max}m 안 (지금 ${ins?.near == null ? "—" : `${ins.near.toFixed(1)}m`})`,
      ok: ins?.near != null && ins.near <= c.near_max,
    });
  if (c.pitch_max !== undefined)
    out.push({
      label:
        c.pitch_max < 0
          ? `짐벌 위로 ${-c.pitch_max}° 넘게 (지금 ${cam ? (cam.pitch < 0 ? `위로 ${-cam.pitch}°` : `아래로 ${cam.pitch}°`) : "—"})`
          : `짐벌 거의 수평(아래로 ${c.pitch_max}° 안) (지금 ${cam ? (cam.pitch < 0 ? `위로 ${-cam.pitch}°` : `아래로 ${cam.pitch}°`) : "—"})`,
      ok: !!cam && cam.pitch <= c.pitch_max,
    });
  if (c.insp_found_min !== undefined)
    out.push({
      label: `결함 ${c.insp_found_min}곳 발견 보고 (지금 ${ins?.found ?? 0}곳)`,
      ok: (ins?.found ?? 0) >= c.insp_found_min,
    });
  if (c.insp_frontal_min !== undefined)
    out.push({
      label: `정면(15° 안)에서 ${c.insp_frontal_min}곳 보고 (지금 ${ins?.frontal ?? 0}곳)`,
      ok: (ins?.frontal ?? 0) >= c.insp_frontal_min,
    });
  if (c.insp_correct_min !== undefined)
    out.push({
      label: `보고 문항 ${c.insp_correct_min}개 정답 (지금 ${ins?.correct ?? 0}개)`,
      ok: (ins?.correct ?? 0) >= c.insp_correct_min,
    });
  if (c.insp_shadow_min_s !== undefined)
    out.push({
      label: `교량 아래(GPS 음영) ${c.insp_shadow_min_s}초 (지금 ${Math.floor(ins?.shadowS ?? 0)}초)`,
      ok: (ins?.shadowS ?? 0) >= c.insp_shadow_min_s,
    });
  if (c.insp_false_max !== undefined)
    out.push({
      label: `오보 ${c.insp_false_max}번 이하 (지금 ${ins?.falseN ?? 0}번)`,
      ok: (ins?.falseN ?? 0) <= c.insp_false_max,
    });
  if (c.insp_close_max_s !== undefined)
    out.push({
      label: `구조물 1.5m 안 ${c.insp_close_max_s}초 이하 (지금 ${(ins?.tooCloseS ?? 0).toFixed(1)}초)`,
      ok: (ins?.tooCloseS ?? 0) <= c.insp_close_max_s,
    });
  const rc = s.recon;
  if (c.wp_min !== undefined)
    out.push({ label: `경로점 ${c.wp_min}개 통과 (지금 ${rc?.wp ?? 0}개)`, ok: (rc?.wp ?? 0) >= c.wp_min });
  if (c.observed_min !== undefined)
    out.push({
      label: `상황 ${c.observed_min}건 발견 보고 (지금 ${rc?.observed ?? 0}건)`,
      ok: (rc?.observed ?? 0) >= c.observed_min,
    });
  if (c.correct_min !== undefined)
    out.push({
      label: `상황 보고 ${c.correct_min}문항 맞힘 (지금 ${rc?.correct ?? 0}문항)`,
      ok: (rc?.correct ?? 0) >= c.correct_min,
    });
  if (c.orbit_min !== undefined)
    out.push({
      label: `선회(O)로 ${c.orbit_min}초 돌기 (지금 ${Math.floor(rc?.orbit ?? 0)}초)`,
      ok: (rc?.orbit ?? 0) >= c.orbit_min,
    });
  if (c.track_min !== undefined)
    out.push({
      label: `도주 차량을 찾아 ${c.track_min}초 넘게 화면에 담아 쫓기 (지금 ${Math.floor(rc?.track ?? 0)}초)`,
      ok: (rc?.track ?? 0) >= c.track_min,
    });
  if (c.thermal_on) out.push({ label: "🌡 열화상 켜기", ok: !!rc?.thermal });
  if (c.battery_min !== undefined)
    out.push({
      label: `배터리 ${c.battery_min}% 이상 (지금 ${Math.floor(rc?.battery ?? 0)}%)`,
      ok: (rc?.battery ?? 0) >= c.battery_min,
    });
  if (c.mission_pass) out.push({ label: "순찰 임무 완수", ok: !!rc?.pass });
  if (c.fpv_laps_min !== undefined)
    out.push({
      label: `${c.fpv_laps_min}랩 완주 (지금 ${fp?.laps ?? 0}랩)`,
      ok: (fp?.laps ?? 0) >= c.fpv_laps_min,
    });
  if (c.fpv_battery_min !== undefined)
    out.push({
      label: `배터리 ${c.fpv_battery_min}% 넘게 남기고 (지금 ${Math.floor(fp?.battery ?? 100)}%)`,
      ok: (fp?.battery ?? 100) >= c.fpv_battery_min,
    });
  if (c.fpv_improve_s !== undefined) {
    const first = fp?.firstLap ?? -1;
    const best = fp?.bestLap ?? -1;
    out.push({
      label: `최고 랩을 첫 랩보다 ${c.fpv_improve_s}초 빠르게 (첫 ${first > 0 ? first.toFixed(1) : "--"}초 · 최고 ${best > 0 ? best.toFixed(1) : "--"}초)`,
      ok: first > 0 && best > 0 && best <= first - c.fpv_improve_s,
    });
  }
  return out;
}

/** 초 세기: 시험에서 정지비행 시간을 소리 내어 센다 */
export const KO_COUNT = ["하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];

/**
 * 데모 구간을 초 세기로 읽을지: 이름에 "N초"가 있는 정지 구간이면 셀 숫자(N), 아니면 0.
 * "E지점 호버링 3~5초"처럼 범위면 구간 길이 안에서 가장 큰 수까지 센다
 */
export function countSeconds(label: string, duration: number): number {
  const m = label.match(/(\d+)(?:\s*~\s*(\d+))?\s*초/);
  if (!m) return 0;
  const nums = [m[1], m[2]].filter(Boolean).map(Number);
  const fit = nums.filter((n) => n <= Math.floor(duration + 1e-6));
  const n = fit.length ? Math.max(...fit) : 0;
  return n >= 3 && n <= KO_COUNT.length ? n : 0;
}

/**
 * 데모 구간 이름을 시험 구호로: 괄호 속 설명·경로(A → E, B → C → D…)는 화면에만 보이고 읽지 않는다.
 * "후진 비행 (E → A)" → "후진 비행", "에일러론 오른쪽 + 스로틀 내림: A 상공 → D" → "에일러론 오른쪽, 스로틀 내림"
 */
export function callout(label: string): string {
  return label
    .replace(/\([^)]*\)/g, "")
    .replace(/[:\s]*(?:[A-Z](?:\s*지점)?(?:\s*상공)?|이륙지점|착륙장)\s*→.*$/, "")
    .replace(/\s*\+\s*/g, ", ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * 데모 구간을 시작할 때 읽을 말: 시험 구호 + 회차 설명.
 * 설명이 같은 말을 이미 담고 있으면 그 구호는 빼고("A지점 이동" + "A지점 상공으로 이동"),
 * 초를 세는 정지비행에서는 구호만 읽는다(설명은 화면에 보인다).
 */
export function segmentSpeech(call: string | undefined, note: string | undefined, counting: boolean): string {
  const n = counting || !note ? "" : callout(note);
  const kept = (call ?? "")
    .split(", ")
    .filter(Boolean)
    .filter((part) => !n || !part.split(" ").every((w) => n.includes(w)));
  return [...kept, n].filter(Boolean).join(", ");
}

// ── 음성 안내(브라우저 음성 합성, 한국어) ──
const VOICE_KEY = "du-drone-sim.voice";
export const voiceSupported = typeof window !== "undefined" && "speechSynthesis" in window;

export function loadVoiceOn(): boolean {
  return voiceSupported && localStorage.getItem(VOICE_KEY) !== "off";
}
export function saveVoiceOn(on: boolean) {
  safeSet(VOICE_KEY, on ? "on" : "off");
  if (!on) stopSpeaking();
}

let voiceOn = loadVoiceOn();
export function setVoice(on: boolean) {
  voiceOn = on;
  saveVoiceOn(on);
}

/**
 * 말하는 방식
 * - `interrupt`: 지금 말을 끊고 바로 말한다(사용자가 누른 버튼, 추락 같은 긴급 안내).
 *   끝까지 읽으며, 그동안 들어온 자동 안내는 그 뒤에 말한다
 * - `next`: 지금 말하는 문장은 끝까지 듣고, 아직 말하지 않은 앞 안내는 버린 뒤 말한다(자동 안내의 기본)
 * - `queue`: 앞 안내를 모두 말한 뒤 이어서 말한다
 * - `idle`: 아무 말도 하고 있지 않을 때만 말한다
 * - `count`: 초 세기("하나, 둘 …"). 하던 말은 끊지 않고 그 뒤에 차례로 말한다(숫자를 빠뜨리지 않음).
 *   아주 많이 밀려 숫자가 셋 이상 쌓이면 가장 오래된 것부터 버린다
 */
export type SpeakMode = "interrupt" | "next" | "queue" | "idle" | "count";

/** 브라우저에 한 번에 한 문장씩만 넘긴다. 긴 글을 한 번에 넘기면 크롬은 15초쯤에서 끊는다 */
/** sticky: 뒤에 온 자동 안내(`next`)가 버리지 못하는 문장(버튼으로 들은 설명, 긴급 안내) */
/** group: 같은 묶음의 새 말이 오면 아직 못 한 앞 말을 버린다(가이드 단계 안내: 학생이 이미 다음 단계로 갔으면 지난 단계 설명은 늦은 말) */
const pending: { text: string; sticky: boolean; count?: boolean; group?: string }[] = [];
let current: SpeechSynthesisUtterance | null = null;
let generation = 0;
let watchdog = 0;
// 크롬(특히 윈도우)은 cancel() 직후 바로 speak()하면 새 문장이 잘리거나 사라지기도 한다: 잠깐 쉬고 말한다
let cancelledAt = 0;
let pumpTimer = 0;
const AFTER_CANCEL_MS = 150;
// 윈도우 크롬은 소리가 다 나오기 전에 "끝"을 알려, 곧바로 다음 문장을 넘기면 앞 말의 끝이 잘린다: 조금 쉬고 넘긴다
let endedAt = 0;
const AFTER_END_MS = 250;
let keepAlive = 0;

const SINO = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
const sino = (n: number) =>
  n === 0
    ? "영"
    : n >= 100
      ? String(n)
      : `${n >= 20 ? SINO[Math.floor(n / 10)] : ""}${n >= 10 ? "십" : ""}${SINO[n % 10]}`;
/** 앞 낱말 끝 글자에 받침이 있으면 "을", 없으면 "를"(숫자·영문은 읽는 소리로 어림) */
export function objParticle(word: string): "을" | "를" {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 ? "을" : "를";
  // 숫자: 영(0)·일·삼·육·칠·팔·십은 받침
  if (/[013678]/.test(ch)) return "을";
  return "를";
}

/** 앞 글자 받침에 맞춘 "은"/"는"(숫자는 읽는 소리로 어림) */
function topicParticle(ch: string): "은" | "는" {
  return objParticle(ch) === "을" ? "은" : "는";
}

/** "1번째" → "첫째"처럼 열째까지는 순우리말 서수로(TTS가 "일번째"로 읽지 않게) */
const ORDINAL = ["첫째", "둘째", "셋째", "넷째", "다섯째", "여섯째", "일곱째", "여덟째", "아홉째", "열째"];

/**
 * 기호·단위를 말로: 괄호·줄표·가운뎃점·화살표는 쉼으로, 그림 문자(✓·⚠·이모지)는 빼고,
 * 숫자 뒤 단위(m/s·m·L·mL·ha·kg·°)와 범위(2~3)는 읽는 말로 바꾼다(음성이 "괄호", "엠 슬래시 에스"로 읽지 않게)
 */
export function speechSymbols(t: string): string {
  // 단위는 숫자 바로 뒤(띄어 쓴 "모드 2 L 스틱" 같은 글은 그대로)
  const unit = (re: string, word: string) => (x: string) => x.replace(new RegExp(`(\\d)${re}`, "g"), `$1${word}`);
  const steps: ((x: string) => string)[] = [
    // 화살표 키 이름은 말로("↑ 키" → "위쪽 화살표 키"), 스틱 조작을 잇는 " + "는 "그리고"
    (x) =>
      x.replace(
        /([↑↓←→])\s?키/g,
        (_, a: string) => `${{ "↑": "위쪽", "↓": "아래쪽", "←": "왼쪽", "→": "오른쪽" }[a]} 화살표 키`,
      ),
    (x) => x.replace(/\s\+\s/g, ", 그리고 "),
    (x) => x.replace(/\s*[↔→←↑↓]\s*/g, ", "),
    // 괄호 속 키 글자("(F)", "(P)")는 읽지 않는다, "=" "≈"는 말로
    (x) => x.replace(/\s*\(([A-Z0-9])\)/g, ""),
    // "A = B" → "A는 B"(받침이 있으면 "은")
    (x) => x.replace(/([^\s=])\s*=\s*/g, (_, ch: string) => `${ch}${topicParticle(ch)} `).replace(/\s*≈\s*/g, " 약 "),
    (x) => x.replace(/(?<!\d)(10|[1-9])\s?번째/g, (_, n: string) => ORDINAL[Number(n) - 1]),
    // 낱말 사이 물결표("임도~임분")는 "에서"로
    (x) => x.replace(/([가-힣])\s*~\s*([가-힣])/g, "$1에서 $2"),
    (x) => x.replace(/\p{Extended_Pictographic}\uFE0F?|[✓✗✔✘△▶■⏸↻]/gu, ""),
    // 속도·유량: "12.6 m/s" → "초속 12.6미터", "1.5 L/min" → "분당 1.5리터"
    (x) =>
      x.replace(/(\d+(?:\.\d+)?)(?:\s*~\s*(\d+(?:\.\d+)?))?\s?m\/s/g, (_, a: string, b?: string) =>
        b ? `초속 ${a}에서 ${b}미터` : `초속 ${a}미터`,
      ),
    (x) => x.replace(/(\d+(?:\.\d+)?)\s?L\/min/g, "분당 $1리터"),
    // 배율·오차: "줌 2×" → "줌 2배", "높이 ±6미터" → "높이 위아래 6미터"
    (x) => x.replace(/(\d)\s?[×x](?![A-Za-z0-9])/g, "$1배"),
    (x) => x.replace(/(높이|고도)\s*±\s*/g, "$1 위아래 ").replace(/±\s*/g, "플러스마이너스 "),
    unit("\\s?L\\/ha", "리터 퍼 헥타르"),
    unit("m²", "제곱미터"),
    unit("mL(?![A-Za-z])", "밀리리터"),
    unit("\\s?kg(?![A-Za-z])", "킬로그램"),
    unit("ha(?![A-Za-z])", "헥타르"),
    unit("m(?![A-Za-z/²])", "미터"),
    unit("L(?![A-Za-z/])", "리터"),
    unit("\\s?°", "도"),
    // "1 / 10줄" → "10줄 중 1" (나누기 표시를 읽지 않게)
    (x) =>
      x.replace(/(\d+)\s*\/\s*(\d+)([가-힣]*)/g, (_, a: string, b: string, u: string) =>
        u ? `${b}${u} 중 ${a}` : `${b}분의 ${a}`,
      ),
    // 범위: "2~3미터", "2미터 ~ 3미터"
    (x) => x.replace(/(\d[가-힣]*)\s*~\s*(\d)/g, "$1에서 $2"),
    // 닫는 괄호 바로 뒤에 조사가 붙으면("(동쪽) 쪽", "(지상 3.3m)까지") 쉬지 않고 이어 읽는다
    (x) => x.replace(/[)\]}」』](?=[가-힣])/g, ""),
    (x) => x.replace(/[()[\]{}「」『』]/g, ", "),
    (x) => x.replace(/\s*[—–]\s*|\s*·\s*/g, ", "),
    (x) => x.replace(/\s*,(\s*,)+/g, ","),
    (x) => x.replace(/\s+,/g, ","),
    (x) => x.replace(/,\s*([.!?])/g, "$1"),
    (x) => x.replace(/([.!?])\s*,\s*/g, "$1 "),
    (x) => x.replace(/^\s*,\s*/, "").replace(/\s*,\s*$/, ""),
    (x) => x.replace(/\s{2,}/g, " ").trim(),
  ];
  return steps.reduce((x, f) => f(x), t);
}

/**
 * 화면 글을 읽기 좋게 고친다. 윈도우 한국어 음성은 "1번"을 "하나번"으로 읽으므로 "일번"처럼 한자어 수로 바꾼다
 * ("첫 번째"의 "번째"는 그대로).
 */
/**
 * 글말 끝("뿌린다.", "않는다.")을 말로 읽을 높임말("뿌립니다.", "않습니다.")로: 회차 소개를 소리 내어 읽을 때.
 * 받침 ㄴ + "다"는 받침을 ㅂ으로 바꿔 "니다", 받침 있는 줄기 + "는다"는 "습니다"
 */
export function politeKo(t: string): string {
  const H0 = 0xac00;
  const fin = (ch: string) => (ch.charCodeAt(0) - H0) % 28;
  const setFin = (ch: string, f: number) => String.fromCharCode(ch.charCodeAt(0) - fin(ch) + f);
  return t
    .replace(/([가-힣])는다(?=[.!?]|$)/g, (m, c: string) => (fin(c) ? `${c}습니다` : m))
    .replace(/([가-힣])다(?=[.!?]|$)/g, (m, c: string) => (fin(c) === 4 ? `${setFin(c, 17)}니다` : m));
}

const NATIVE_COUNT = ["한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
/** 말하기 전에 문구를 바꾸는 함수(스마트폰 화면: 키 이름 → 화면 단추 이름) */
let rewrite = (t: string) => t;
export function setSpeechRewrite(f: (t: string) => string) {
  rewrite = f;
}

export function speechText(t: string): string {
  const s = sayEmergency(speechSymbols(rewrite(t)))
    // 붙여 쓰면 "재선 충병"으로 끊어 읽는다
    .replace(/재선충병/g, "재선충 병")
    // 횟수("오보 3번까지", "2번 이상")는 고유어 수로: "세 번까지"
    .replace(
      /(?<!\d)(10|[1-9])\s?번(?=\s?(까지|이상|이하|넘게|넘으면|안에|이내|만에|더|씩))/g,
      (_, d: string) => `${NATIVE_COUNT[Number(d) - 1]} 번`,
    )
    .replace(/(?<!\d)(\d{1,2})(\s?)번(?!째)/g, (_, d: string, sp: string) => `${sino(Number(d))}${sp}번`);
  // 문장 끝 부호가 없으면 마침표를 붙인다: 윈도우 음성은 끝 부호가 없으면 끝 쉼 없이 끝나 마지막 0.2초쯤이 잘려 들린다
  return /[.!?。…]$/.test(s.trim()) ? s : `${s.trim()}.`;
}

/** 문장(마침표·물음표·느낌표·줄바꿈) 단위로 자르고, 너무 긴 문장은 쉼표에서 한 번 더 자른다 */
export function splitSentences(text: string, max = 80): string[] {
  const out: string[] = [];
  for (const raw of text.split(/(?<=[.!?。])\s+|\n+/)) {
    let t = raw.trim();
    while (t.length > max) {
      const cut = Math.max(t.lastIndexOf(", ", max), t.lastIndexOf(" ", max));
      const at = cut > max / 3 ? cut + 1 : max;
      out.push(t.slice(0, at).trim());
      t = t.slice(at).trim();
    }
    if (t) out.push(t);
  }
  return out;
}

/** 이 브라우저의 한국어 음성들 */
export function koVoices(): SpeechSynthesisVoice[] {
  if (!voiceSupported) return [];
  return speechSynthesis.getVoices().filter((x) => x.lang.toLowerCase().replace("_", "-").startsWith("ko"));
}

const VOICE_NAME_KEY = "du-drone-sim.voiceName";
/** 고른 음성 이름(없으면 자동) */
export function loadVoiceName(): string | null {
  return localStorage.getItem(VOICE_NAME_KEY);
}
export function saveVoiceName(name: string | null) {
  if (name) safeSet(VOICE_NAME_KEY, name);
  else localStorage.removeItem(VOICE_NAME_KEY);
}

/**
 * 쓸 한국어 음성. 고른 음성이 있으면 그것, 없으면 자동:
 * 1) 엣지의 자연스러운 음성(이름에 Natural·Online) — 윈도우에서 가장 매끄럽다
 * 2) 크롬의 구글 음성("Google 한국의") — 윈도우 크롬에서 깔린 음성(Heami 등)보다 끊김 없이 잘 들린다(교수 확인).
 *    한 번에 넘기는 문장을 짧게 나눠서 온라인 음성의 15초 잘림도 걸리지 않는다
 * 3) 컴퓨터에 깔린 음성(localService)
 */
export function koVoice(): SpeechSynthesisVoice | undefined {
  const ko = koVoices();
  const want = loadVoiceName();
  return (
    (want ? ko.find((v) => v.name === want) : undefined) ??
    ko.find((v) => /natural|online/i.test(v.name)) ??
    ko.find((v) => /google/i.test(v.name)) ??
    ko.find((v) => v.localService) ??
    ko[0]
  );
}

/** 음성 시험: 시험 구호와 1초마다 초 세기(정지비행과 같은 방식) */
export function speakTest() {
  speak("이륙비행, 시동.", { mode: "interrupt", force: true });
  void whenQuiet(6000).then(() => {
    // 앞 숫자를 보낸 뒤에 다음 숫자를 건다: 한꺼번에 걸어 두면 느린 PC에서 몰려 밀린 숫자가 버려진다
    const count = (k: number) => {
      speak(KO_COUNT[k], { mode: "count", force: true });
      if (k < 4) window.setTimeout(() => count(k + 1), 1000);
    };
    window.setTimeout(() => count(0), 400);
  });
}

function pump() {
  if (current || pending.length === 0) return;
  const wait = Math.max(cancelledAt + AFTER_CANCEL_MS, endedAt + AFTER_END_MS) - performance.now();
  if (wait > 0) {
    if (!pumpTimer)
      pumpTimer = window.setTimeout(() => {
        pumpTimer = 0;
        pump();
      }, wait);
    return;
  }
  const { text, count } = pending.shift()!;
  const u = new SpeechSynthesisUtterance(speechText(text));
  u.lang = "ko-KR";
  u.rate = count ? 1.3 : 1.05; // 초 세기는 1초 안에 끝나게 조금 빠르게
  const v = koVoice();
  if (v) u.voice = v;
  const gen = generation;
  const sentAt = performance.now();
  let startedAt = sentAt;
  u.onstart = () => {
    startedAt = performance.now();
  };
  // 어림한 소리 길이(실제보다 짧게 잡음): 끝 알림이 소리보다 아주 일찍 와도(윈도우) 다음 말이 앞 말을 자르지 않게
  // 이만큼은 기다린다. 끝 알림이 제때 오는 브라우저(맥 등)에서는 거의 걸리지 않는다
  const estMs = 80 + (u.text.length * 60) / u.rate;
  const done = () => {
    // 취소된 뒤 늦게 온 끝 알림은 무시한다
    if (gen !== generation || current !== u) return;
    clearTimeout(watchdog);
    current = null;
    endedAt = Math.max(performance.now(), startedAt + estMs);
    pump();
  };
  u.onend = done;
  u.onerror = done;
  // 참조를 잡아 두지 않으면 일부 브라우저에서 끝 알림이 오지 않는다(가비지 수집)
  current = u;
  speechSynthesis.speak(u);
  // 크롬이 말하는 도중 저절로 멈춰 버리는 경우가 있어, 말하는 동안 멈춰 있으면 다시 이어 간다
  if (!keepAlive)
    keepAlive = window.setInterval(() => {
      if (!current) {
        clearInterval(keepAlive);
        keepAlive = 0;
      } else if (speechSynthesis.paused) speechSynthesis.resume();
    }, 1000);
  // 끝 알림이 끝내 오지 않으면 문장 길이로 어림한 시간 뒤 다음으로
  clearTimeout(watchdog);
  watchdog = window.setTimeout(done, 4000 + text.length * 180);
}

/** 읽어 준다. 기본(`next`)은 지금 말하는 문장을 끊지 않는다 */
/** `keep`: 뒤에 오는 `next` 안내가 이 말을 버리지 않는다 */
export function speak(text: string, opts: { mode?: SpeakMode; force?: boolean; keep?: boolean; group?: string } = {}) {
  if (!voiceSupported || (!voiceOn && !opts.force)) return;
  const mode = opts.mode ?? "next";
  if (mode === "idle" && (current || pending.length)) return;
  if (mode === "count") {
    // 숫자는 차례로 센다. 너무 밀려 셋 이상 쌓이면 가장 오래된 숫자를 버린다
    pending.push({ text, sticky: false, count: true });
    const waiting = pending.filter((p) => p.count);
    if (waiting.length > 2) pending.splice(pending.indexOf(waiting[0]), 1);
    pump();
    return;
  }
  if (mode === "interrupt") stopSpeaking();
  else if (mode === "next") {
    // 아직 말하지 못한 초 세기(많아야 둘)는 버리지 않는다: 정지비행이 끝나며 다음 구호가 와도 숫자가 빠지지 않게
    // 새 단계 안내(group "step")가 오면 밀린 초 세기는 마지막 숫자 하나만 남긴다(새 단계 뒤까지 숫자가 이어지지 않게)
    const counts = pending.filter((p) => p.count);
    const keepCounts = opts.group === "step" ? counts.slice(-1) : counts;
    // 같은 묶음(group)과 그 딸린 묶음(group-…, 예: 단계 안내 뒤 설명)은 버린다
    const sameGroup = (g?: string) => !!opts.group && !!g && (g === opts.group || g.startsWith(`${opts.group}-`));
    const keep = pending.filter((p) => (p.sticky && !sameGroup(p.group)) || keepCounts.includes(p));
    pending.length = 0;
    pending.push(...keep);
  }
  const sticky = mode === "interrupt" || !!opts.keep;
  pending.push(...splitSentences(text).map((t) => ({ text: t, sticky, group: opts.group })));
  pump();
}

/** 말하고 있거나 말할 것이 남았는지 */
export function isSpeaking(): boolean {
  return voiceSupported && (!!current || pending.length > 0);
}

/** 지금 말하는 것과 대기 중인 말을 모두 마치면(또는 최대 `maxMs` 뒤) 풀린다 */
export function whenQuiet(maxMs = 20000): Promise<void> {
  const until = Date.now() + maxMs;
  return new Promise((resolve) => {
    const check = () => {
      if (!voiceSupported || (!current && !pending.length) || Date.now() > until) resolve();
      else window.setTimeout(check, 100);
    };
    check();
  });
}

export function stopSpeaking() {
  if (!voiceSupported) return;
  generation++;
  pending.length = 0;
  current = null;
  clearTimeout(watchdog);
  clearTimeout(pumpTimer);
  pumpTimer = 0;
  cancelledAt = performance.now();
  speechSynthesis.cancel();
}
