// 메인 스레드 ↔ 시뮬레이션 Worker 메시지 형식.
// STATE 인덱스는 crates/sim-wasm/src/lib.rs 의 state() 순서와 같아야 한다.

export const STATE = {
  t: 0,
  x: 1,
  y: 2,
  z: 3,
  qx: 4,
  qy: 5,
  qz: 6,
  qw: 7,
  vx: 8,
  vy: 9,
  vz: 10,
  skidAlt: 11,
  headingDeg: 12,
  onGround: 13,
  windX: 14,
  windY: 15,
  windZ: 16,
  armed: 17,
  gps: 18,
  /** 데모 기준 시각(s). 데모가 아니면 -1 */
  demoT: 19,
  demoSegment: 20,
  /** 모터 rpm × MAX_MOTORS (배치 순서는 motorLayout) */
  motorRpm0: 21,
  /** 0 없음 / 1 3D / 2 RTK */
  gpsFix: 29,
  sats: 30,
  hdop: 31,
  /** 홈 지점(NaN = 아직 없음) */
  homeX: 32,
  homeY: 33,
  /** 0 없음 / 1 상승 / 2 귀환 / 3 착륙 */
  rthPhase: 34,
  /** 실제로 GPS 모드로 동작 중 */
  gpsActive: 35,
  gpsSignal: 36,
  rthAborted: 37,
  /** GPS 수신기가 알려 준 위치(오차 포함) */
  gpsX: 38,
  gpsY: 39,
  /** FC에 들어간 스틱 입력(데모 조종사 포함) */
  stickThrottle: 40,
  stickYaw: 41,
  stickPitch: 42,
  stickRoll: 43,
  /** 추락(1) — 모터 정지, 리셋해야 다시 날 수 있다 */
  crashed: 44,
  /** 충돌·파손 사건 수(늘어나면 새 사건) */
  damageCount: 45,
  /** 마지막 사건: 종류(1 경착륙 … 5 추락), 대상(0 지면 … 4 사람), 속도, 프로펠러 번호(-1 없음) */
  lastDamageKind: 46,
  lastDamageWhat: 47,
  lastDamageSpeed: 48,
  lastDamageMotor: 49,
  /** 프로펠러 상태 1 = 정상, 0 = 부러짐 × MAX_MOTORS */
  propHealth0: 50,
  /** 데모 조종사 스틱 중 바람을 버티는 몫(엘리베이터, 에일러론). 데모가 아니면 0 */
  windHoldPitch: 58,
  windHoldRoll: 59,
  /** 조립 기체: 배터리 전압 비율(1 = 공칭), 가장 뜨거운 변속기·모터(0~1, 1이면 탐), 전체 전류(A) */
  supply: 60,
  elecHeat: 61,
  currentA: 62,
  /** 와류 고리 상태(VRS) 정도: 0 없음 ~ 1 가장 심함(자기 하강풍 속으로 곧장 빠르게 내려갈 때) */
  vrs: 63,
  /** 기체 밑 지면(물 위면 수면) 높이(m). skidAlt는 해발 0m 기준이라 지형이 있으면 이것을 뺀다 */
  groundZ: 64,
  /** 로터마다 지금 내는 추력(N) × MAX_MOTORS(VRS 손실·출렁임, 지면 효과, 파손까지). 리플레이에는 없다(0) */
  motorThrust0: 65,
  /** 지금 기체 무게(kg, 방제기는 남은 약제까지). 리플레이에는 없다(0) */
  massKg: 73,
  /** 로터 하강풍의 유도 속도(m/s): 추력을 늦게 따라가며 VRS 판정의 기준이 된다. 리플레이에는 없다(0) */
  wakeV: 74,
  /** 무선 조종기 FPV: 스로틀을 한 번 내리기를 기다리느라 이륙을 막고 있으면 1 */
  waitLow: 75,
} as const;
export const MAX_MOTORS = 8;
export const STATE_LEN = 76;

export type DamageKind = "hard_landing" | "prop_strike" | "collision" | "tip_over" | "crash";
export type ObstacleKind =
  | "ground"
  | "cone"
  | "pole"
  | "windsock"
  | "person"
  | "gate"
  | "tree"
  | "building"
  | "flag"
  | "water"
  | "battery"
  | "wire"
  | "power_pole"
  /** 드론 조립 기체: 변속기가 타서 모터 정지, 모터 과열, 전압 강하로 비행제어기 꺼짐 */
  | "esc"
  | "motor_burn"
  | "brownout";
export interface DamageEvent {
  t: number;
  kind: DamageKind;
  what: ObstacleKind;
  speed: number;
  /** 부러진 프로펠러 번호(0부터, 없으면 -1) */
  motor: number;
}

export interface Sticks {
  throttle: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export type ToWorker =
  | {
      type: "init";
      airframeUrl: string;
      rulesJson: string;
      start: [number, number];
      headingDeg: number;
      variant: import("./variant").ExamVariant;
    }
  /** 방제 교육 켜기(지도·운용 기준, 기체를 start로)·끄기(실기시험장으로, start = H) */
  | { type: "spray"; on: boolean; mapJson?: string; sprayRulesJson?: string; start: [number, number] }
  | { type: "sprayFill"; liters: number }
  | { type: "sprayBattery"; pct: number }
  | { type: "spraySwitch"; on: boolean }
  | { type: "sprayFlow"; lpm: number }
  | { type: "sprayClear" }
  | { type: "sprayLink"; on: boolean; planSpeed: number }
  | { type: "sprayLiquid"; liters: number }
  /** 기체를 바꾼다(FPV 쿼드 ↔ 방제기) */
  /** 기체 바꾸기: 주소(airframes/*.json) 또는 JSON 그대로(조립한 기체) */
  | { type: "airframe"; url: string; json?: string }
  /** 아크로(레이트) 모드 */
  | { type: "acro"; on: boolean }
  | { type: "altAssist"; on: boolean }
  | { type: "centeredThrottle"; on: boolean }
  /** FPV 코스 켜기(게이트 기둥이 장애물)·끄기 */
  | { type: "fpv"; on: boolean; courseJson?: string; start: [number, number]; headingDeg?: number }
  /** FPV 코스 전체 데모: 코스에서 데모 동작을 만들어 수업 데모처럼 난다 */
  | { type: "fpvDemo"; courseJson: string; laps: number; speed: number; racing?: boolean }
  | { type: "fpvLaps" }
  /** 수색·구조 켜기(나무 = 장애물, seed로 대상 자리)·끄기 */
  | { type: "search"; on: boolean; mapJson?: string; seed?: number; terrainSeed?: number; start: [number, number] }
  /** 짐벌 카메라: 아래로 든 각(도), 줌 */
  | { type: "searchCamera"; pitch: number; zoom: number; thermal: boolean }
  /** 수색 환경: 밤·안개·비·탐조등(알아볼 수 있는 거리) */
  | { type: "searchEnv"; night: boolean; fog: number; rain: number; spotlight: boolean }
  /** 수색 지형(높이·물·나무)을 "searchTerrain"으로 */
  | { type: "searchTerrain" }
  | { type: "searchReport" }
  | { type: "searchDrop" }
  | { type: "reconReport" }
  | { type: "inspect"; on: boolean; mapJson?: string; seed?: number; start: [number, number] }
  | { type: "inspectCamera"; pitch: number; zoom: number }
  | { type: "inspectReport" }
  | { type: "inspectAnswer"; k: number; q: number; choice: number }
  /** 출발점에 내려 시동을 끈 채로 배터리 교체 */
  | { type: "inspectSwapBattery" }
  | { type: "inspectStats" }
  | { type: "searchGrid" }
  /** 순찰·감시 켜기(건물 = 장애물)·끄기 */
  | { type: "recon"; on: boolean; mapJson?: string; start: [number, number] }
  | { type: "reconCamera"; pitch: number; zoom: number; thermal: boolean }
  | { type: "reconNight"; on: boolean }
  /** 선회(오빗): 순찰이면 짐벌 조준점 둘레(없으면 x, y) */
  | { type: "orbit"; on: boolean; x: number; y: number }
  | { type: "reconAnswer"; poi: number; q: number; choice: number }
  | { type: "reconStats" }
  | { type: "sprayGrid" }
  /** 가이드 비행 코스(기동 id, 빈 문자열이면 전체)를 만들어 "guide"로 돌려준다 */
  | { type: "guide"; maneuver: string; variant: import("./variant").ExamVariant }
  /** 코스 방향을 바꾼다(기준 경로·데모·채점이 따른다). 바뀐 기준 경로를 "course"로 돌려준다 */
  | { type: "course"; variant: import("./variant").ExamVariant }
  | { type: "wind"; wind: WindSetting }
  | { type: "demo"; on: boolean }
  /** 수업 데모: 커리큘럼 회차의 demo 배열(JSON) */
  | { type: "lessonDemo"; opsJson: string }
  /** 방제 자동 비행(A-B·필지 자동 경로): 지금 자리에서 동작 목록을 날린다(리셋 없음). 데모처럼 "demo"로 알린다 */
  | { type: "autoStart"; opsJson: string }
  /** 자동 비행 일시정지·재개(멈춘 동안 조종자 스틱) */
  | { type: "autoPause"; on: boolean }
  | { type: "sticks"; sticks: Sticks }
  | { type: "gpsSignal"; on: boolean }
  | { type: "rtk"; on: boolean }
  | { type: "rth"; on: boolean }
  | { type: "mode"; gps: boolean }
  /** 시동 켜기·끄기(지상에서만) */
  | { type: "arm"; on: boolean }
  | { type: "reset"; start: [number, number]; headingDeg: number }
  | { type: "pause"; paused: boolean }
  | { type: "record"; on: boolean }
  /** 저장된 비행 기록을 다시 분석(리플레이용) */
  | { type: "analyze"; id: number; data: Float32Array; variant?: import("./variant").ExamVariant }
  /** 드론 조립: 부품 조합을 따진다(결과 JSON은 sim-core build.rs Assessment) */
  | { type: "assessBuild"; id: number; catalog: string; spec: string; template: string }
  /** PID 조정: 롤 스텝 응답(결과 JSON은 sim-core tuning.rs StepResponse) */
  | { type: "pidStep"; id: number; airframe: string };

export type FromWorker =
  | {
      type: "ready";
      airframeName: string;
      provisional: boolean;
      airframe: AirframeInfo;
      /** [x, y, cw] × 모터 수 (기체 좌표: x 오른쪽, y 앞) */
      motorLayout: number[];
      /** 기준 경로 [t, x, y, 스키드 고도, 기수, 구간] × N */
      refPath: Float32Array;
      segments: CourseSegment[];
    }
  /** 가이드 비행 코스: 구간(경로 모양 포함)과 기준 경로 */
  | { type: "guide"; segments: import("../guide/guide").GuideSegment[]; refPath: Float32Array }
  /** 코스 방향이 바뀐 기준 경로·구간 */
  | { type: "course"; refPath: Float32Array; segments: CourseSegment[] }
  /** 충돌·추락·파손 기록이 바뀜(리셋하면 빈 목록) */
  | { type: "damage"; events: DamageEvent[] }
  | {
      type: "demo";
      on: boolean;
      /** 수업 데모의 구간 목록(없으면 시험 코스) */ segments?: CourseSegment[];
      /** 수업 데모의 기준 경로(형식은 ready.refPath) */ refPath?: Float32Array;
    }
  /** spray: 방제 교육 중이면 살포 상태(칸 순서는 SPRAY) */
  | {
      type: "state";
      state: Float64Array;
      spray?: Float64Array;
      fpv?: Float64Array;
      search?: Float64Array;
      recon?: Float64Array;
    }
  | { type: "reconAnswer"; poi: number; result: number }
  | { type: "reconStats"; stats: ReconStats | null }
  /** 발견 보고 결과: 대상 번호, -1 오보, -2 카메라가 땅을 보지 않음, -3 조금 전 본 사람이 지금 가려 확인 못 함(오보 아님) */
  | { type: "searchReport"; result: number }
  /** 구조 물품 투하 결과(남은 물품이 없으면 null) */
  | { type: "searchDrop"; drop: SearchDrop | null }
  /** 순찰 발견 보고: 상황 번호, -1 오보, -2 조준점 없음, -3 멀거나 가려 알아볼 수 없음 */
  | { type: "reconReport"; result: number }
  | { type: "buildAssessed"; id: number; json: string }
  | { type: "inspectReport"; result: number }
  | { type: "inspectStats"; stats: InspectStats | null }
  | { type: "searchGrid"; grid: Uint8Array; info: SearchGridInfo; stats: SearchStats }
  | {
      type: "searchTerrain";
      info: import("../scene/terrainview").TerrainInfo | null;
      heights: Float32Array;
    }
  | {
      type: "airframe";
      airframeName: string;
      provisional: boolean;
      airframe: AirframeInfo;
      motorLayout: number[];
    }
  | { type: "fpvLaps"; laps: FpvLaps | null }
  /** 방제 살포량 격자와 결과 */
  | { type: "sprayGrid"; grid: Float32Array; info: import("../scene/sprayfield").SprayGridInfo; stats: SprayStats }
  | { type: "error"; message: string }
  /** 기록 상태가 바뀜(리셋하면 진행 중 기록은 버려진다) */
  | { type: "recording"; on: boolean }
  /** 기록 종료 결과. data는 f32 평면 배열(칸 순서는 meta.fields), summary는 sim-core 요약 JSON */
  | {
      type: "recorded";
      data: Float32Array;
      summary: FlightSummary;
      meta: LogMeta;
      comparison: Comparison;
      /** [기준 경로 점 번호(-1 = 지상), 수평 편차, 고도 편차] × 표본 수 */
      perSample: Float32Array;
      exam: ExamScore;
      /** 기록을 끝낼 때 켜져 있던 과정 장치의 최종 결과(과정 채점표용) */
      course: CourseFinal;
    }
  | { type: "analyzed"; id: number; data: Float32Array; summary: FlightSummary; analysis: Analysis };

/** 기록 한 개의 분석 결과(비교·채점) */
export interface Analysis {
  comparison: Comparison;
  perSample: Float32Array;
  exam: ExamScore;
}

/** crates/sim-core/src/scoring.rs 의 ExamScore */
export interface HoverCheck {
  segment: number;
  maneuver: string;
  label: string;
  target_heading_deg: number;
  required_s: number;
  attempted: boolean;
  longest_hold_s: number;
  hold_t0: number;
  max_pos_m: number;
  max_alt_m: number;
  max_heading_deg: number;
  pass: boolean;
  faults: string[];
}
export interface MoveCheck {
  segment: number;
  maneuver: string;
  label: string;
  flown: boolean;
  t0: number;
  t1: number;
  max_lateral_m: number;
  max_alt_m: number;
  max_heading_deg: number;
  heading_out_s: number;
  hesitations: number;
  stops: number;
  faults: string[];
}
export type ExamEventKind = "hesitation" | "stop" | "heading" | "hover_fail" | "stick_check";
/** 이륙 후 조종면 점검 한 축(crates/sim-core/src/scoring.rs 의 StickCheckResult) */
export interface StickCheckResult {
  segment: number;
  axis: StickAxis;
  name: string;
  /** 정지한 동안 + 쪽(오른쪽·앞)과 - 쪽으로 가장 크게 움직인 스틱 값 */
  max_pos: number;
  max_neg: number;
  /** 양쪽 모두 움직여 봤는지 */
  done: boolean;
}
export interface ExamEvent {
  t: number;
  duration_s: number;
  kind: ExamEventKind;
  segment: number;
  text: string;
}
export interface ExamScore {
  /** 이 비행의 코스 방향(웹에서 붙임) */
  variant?: import("./variant").ExamVariant;
  hovers: HoverCheck[];
  moves: MoveCheck[];
  events: ExamEvent[];
  hover_pass: number;
  hover_total: number;
  hesitations: number;
  stops: number;
  heading_faults: number;
  /** 자세모드로 해야 하는 기동을 GPS 모드로 한 횟수 */
  mode_faults?: number;
  /** 이륙 후 조종면 점검: 축마다 스틱을 움직여 봤는지(규정팩에 감점 기준이 없어 참고로만) */
  stick_checks?: StickCheckResult[];
  stick_check_misses?: number;
  /** 모의 평가의 비행 전 기체 점검(화면에서 기록, 시뮬레이터 채점과 별개) */
  preflight?: PreflightScore;
  /** 모의 평가: 비행 후 점검(착륙해 시동을 끈 뒤) */
  postflight?: PreflightScore;
}

export interface PreflightScore {
  /** 모든 단계를 확인했는지 */
  done: boolean;
  total: number;
  ok: number;
  /** 불량으로 표시한 단계 */
  bad: string[];
  /** 확인하지 않은 단계 */
  skipped: string[];
  /** 점검을 마치기 전에 시동을 걸었는지 */
  armed_before_done: boolean;
  duration_s: number;
  /** 기체에 심은 이상과 찾았는지(이상이 없었으면 없음) */
  defect?: { text: string; found: boolean; repaired?: boolean };
  /** 비행 후 점검: 평가를 끝낸 순간 기체가 떠 있었는지·시동이 켜져 있었는지 */
  ended_airborne?: boolean;
  ended_armed?: boolean;
}

export interface WindSetting {
  speed: number;
  /** 불어오는 방향(도): 0 = E지점 쪽(전방), 90 = 오른쪽 */
  fromDeg: number;
  gust: number;
}

/** 기준 경로 점 한 개의 칸 수 */
export const REF_STRIDE = 6;

/** crates/sim-core/src/course.rs 의 Segment */
export interface CourseSegment {
  maneuver: string;
  label: string;
  t0: number;
  duration: number;
  scored: boolean;
  /** 구간을 시작할 때 외치는 시험 구호("정지", "기수 정렬" …) */
  call?: string;
  /** 수업 데모에서 회차가 붙인 설명 */
  note?: string;
  /** 수색·순찰 데모: 짐벌 [아래로 숙인 각, 줌, 열화상 1/0] */
  camera?: [number, number, number] | null;
  /** 수색 데모: 구간을 시작할 때 발견 보고 */
  report?: boolean;
  /** 수색 데모: 이 구간을 시작할 때 구조 물품 투하 */
  drop?: boolean;
  /** 1종: 이 구간을 시작할 때 GPS(true) ↔ 자세모드(false)로 바꾼다(비상착륙 뒤 정상접근은 자세모드, 측풍접근 전 GPS로) */
  gps?: boolean | null;
  /** 1종 이륙 후 조종면 점검: 이 구간에서 이 스틱을 살짝 양쪽으로 움직여 본다(그 축의 "이상 무"는 다음 구간을 시작할 때) */
  stick_check?: StickAxis | null;
}

/** 조종면 점검으로 움직여 보는 스틱: 에일러론 · 엘리베이터 · 러더 */
export type StickAxis = "roll" | "pitch" | "yaw";

/** crates/sim-core/src/compare.rs 의 Comparison */
export interface ManeuverStats {
  maneuver: string;
  samples: number;
  mean_h_m: number;
  max_h_m: number;
  mean_v_m: number;
  max_v_m: number;
  within_ratio: number;
}
export interface Comparison {
  airborne_samples: number;
  progress: number;
  maneuvers: ManeuverStats[];
}

/** 화면에 필요한 기체 제원(web/public/airframes/*.json 의 일부) */
export interface AirframeInfo {
  name: string;
  provisional: boolean;
  mass_kg: number;
  skid_height_m: number;
  rotor_height_m: number;
  rotors: {
    count: number;
    arm_length_m: number;
    prop_diameter_m: number;
    blades: number;
    max_thrust_n: number;
    max_rpm: number;
  };
}

export interface LogMeta {
  formatVersion: number;
  sampleHz: number;
  fields: string[];
  airframe: unknown;
}

/** crates/sim-core/src/record.rs 의 FlightSummary */
export interface FlightSummary {
  kind: "summary";
  format_version: number;
  samples: number;
  duration_s: number;
  airborne_s: number;
  max_skid_alt_m: number;
  max_horizontal_speed_mps: number;
  distance_m: number;
  atti_ratio: number;
}

/** WasmSim.recon_state() 칸 순서 */
export const RECON = {
  active: 0,
  nextWp: 1,
  wps: 2,
  battery: 3,
  observed: 4,
  pois: 5,
  aimX: 6,
  aimY: 7,
  aimOk: 8,
  detectRange: 9,
  /** 다음 경로점까지 수평 거리(-1 = 모두 지남), 높이 차(지금 - 목표), 허용 반지름, 허용 높이(±) */
  wpDist: 10,
  wpDz: 11,
  wpRadius: 12,
  wpAltTol: 13,
  /** 임무 시간(s), 오보 수 */
  elapsed: 14,
  falseReports: 15,
  /** 선회 켜짐, 선회 반지름(m), 야간 */
  orbitOn: 16,
  orbitR: 17,
  night: 18,
} as const;

/** crates/sim-core/src/inspect.rs 의 InspectStats(+ 문항·지금 보이는 결함·조준점·GPS 음영) */
export interface InspectStats {
  defects: {
    id: string;
    kind: string;
    pos: [number, number, number];
    normal: [number, number, number];
    width_mm: number;
    member: string;
    found: boolean;
    found_t: number | null;
    dist_m: number | null;
    oblique_deg: number | null;
    /** 보고할 때 줌 배율(예전 기록에는 없다) */
    zoom?: number | null;
    answers: (number | null)[];
    correct_n: number;
    questions_n: number;
  }[];
  found_n: number;
  total: number;
  false_reports: number;
  /** 오보 가운데 밀리는 중(0.5m/s 넘게)·GPS 없이(자세모드) 한 것 */
  false_moving?: number;
  false_no_gps?: number;
  correct_n: number;
  questions_n: number;
  frontal_n: number;
  too_close_s: number;
  shadow_s: number;
  battery_pct: number;
  used_wh: number;
  below_reserve: boolean;
  landed_home: boolean;
  /** 출발점에 내려 배터리를 바꾼 횟수 */
  battery_swaps?: number;
  /** 지금 자리의 구조물 바람: 0 없음, 1 모서리 가속, 2 후류·소용돌이, 3 바닥판 아래, 4 옥상 위 · 받는 풍속(m/s) */
  wind_zone?: number;
  wind_speed?: number;
  elapsed: number;
  questions?: { text: string; options: string[]; answer: number }[][];
  visible?: number[];
  /** 줌을 올리면 알아볼 수 있는(가는 균열 등) 못 찾은 결함 — 데모 조종사가 멈춰 줌으로 확인 */
  noticeable?: number[];
  aim?: [number, number, number] | null;
  shadow?: boolean;
}

/** crates/sim-core/src/recon.rs 의 ReconStats */
export interface ReconStats {
  /** 지금 짐벌 카메라로 알아볼 수 있는 상황 번호(데모 조종사가 '보일 때만' 보고하게) */
  visible?: number[];
  /** 지난 1.5초 안에 화면에 들었던 상황(데모 조종사가 판단 틱 사이에 스친 것을 놓치지 않게) */
  seen_recent?: number[];
  waypoints_done: number;
  waypoints_total: number;
  waypoint_times: number[];
  pois: {
    id: string;
    name: string;
    observed_s: number;
    observed: boolean;
    /** 첫 문항 답(예전 형식) */
    answered: number | null;
    /** 모든 문항을 맞힘 */
    correct: boolean;
    /** 문항별 답 */
    answers?: (number | null)[];
    correct_n?: number;
    questions_n?: number;
    /** 조준해 발견 보고를 했는지, 그 시각(s), 일어난 시각(s) */
    found?: boolean;
    found_t?: number | null;
    t_start?: number;
    /** 임무가 끝날 때까지 일어났는지(아니면 셈에 넣지 않는다) */
    happened?: boolean;
    /** 찾은 뒤 화면에 담아 둔(추적한) 시간(s) */
    track_s?: number;
  }[];
  /** 맞힌 문항 수 / 전체 문항 수 */
  correct_n?: number;
  questions_n?: number;
  /** 발견한 상황 수, 오보 수 */
  found_n?: number;
  /** 임무가 끝날 때까지 일어난 상황 수(발견 비율의 분모) */
  happened_n?: number;
  false_reports?: number;
  /** 선회(오빗)로 난 시간(s), 야간 */
  orbit_s?: number;
  night?: boolean;
  battery_pct: number;
  used_wh: number;
  landed_home: boolean;
  below_reserve: boolean;
  pass: boolean;
}

/** WasmSim.search_state() 칸 순서 */
export const SEARCH = {
  active: 0,
  coverage: 1,
  found: 2,
  total: 3,
  falseReports: 4,
  aimX: 5,
  aimY: 6,
  aimOk: 7,
  detectRange: 8,
  /** 조준점 높이(지형), 지면(물 위면 수면) 위 높이 */
  aimZ: 9,
  agl: 10,
  /** 지형 시각(s): 밀물·걷는 사람(리셋해도 이어짐) */
  time: 11,
  /** 배터리(%), 귀환 기준(%), 날아 있던 시간(s), 쓴 에너지(Wh) */
  battery: 12,
  reservePct: 13,
  flightS: 14,
  usedWh: 15,
} as const;

export interface SearchGridInfo {
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
}

/** crates/sim-core/src/search.rs 의 SearchStats */
export interface SearchStats {
  coverage: number;
  found: number;
  total: number;
  false_reports: number;
  missed_seen: number;
  targets: {
    pos: [number, number];
    /** 0 누움, 1 앉음, 2 서서 손짓, 3 걷기 */
    pose: number;
    walk_to: [number, number] | null;
    walk_mps: number;
    found_at: number | null;
    error_m: number | null;
    seen: boolean;
  }[];
  reports: { t: number; aim: [number, number]; target: number | null }[];
  /** 구조 물품 투하, 남은 물품 수 */
  drops?: SearchDrop[];
  kits_left?: number;
  /** 배터리 남은 양(%), 쓴 에너지(Wh), 귀환 기준 아래로 날았는지, 날아 있던 시간(s) — 이 기능 전 기록에는 없음 */
  battery_pct?: number;
  used_wh?: number;
  below_reserve?: boolean;
  flight_s?: number;
  /** 지금 짐벌 카메라로 알아볼 수 있는 못 찾은 실종자 번호(데모 조종사용, 기록에는 없음) */
  visible?: number[];
}

/** crates/sim-core/src/search.rs 의 Drop */
export interface SearchDrop {
  t: number;
  from: [number, number, number];
  at: [number, number, number];
  fall_s: number;
  target: number | null;
  dist: number;
  ok: boolean;
}

/** WasmSim.fpv_state() 칸 순서 */
export const FPV = {
  active: 0,
  next: 1,
  gates: 2,
  laps: 3,
  target: 4,
  lapTime: 5,
  best: 6,
  finished: 7,
  /** 배터리(4S 1300mAh): 전압(V, 부하), 쓴 용량(mAh), 남은 양(%) */
  volts: 8,
  mah: 9,
  battery: 10,
} as const;

/** WasmSim.fpv_laps() */
export interface FpvLaps {
  laps: number[];
  splits: number[];
  finished: boolean;
  best: number | null;
}

/** WasmSim.spray_state() 칸 순서 */
export const SPRAY = {
  active: 0,
  liquidL: 1,
  tankL: 2,
  switchOn: 3,
  flowing: 4,
  flowLpm: 5,
  heightAboveCrop: 6,
  swathM: 7,
  sprayedL: 8,
  massKg: 9,
  /** 배터리(%)·귀환 기준(%): 배터리를 따지지 않으면 -1 */
  batteryPct: 10,
  reservePct: 11,
} as const;

/** crates/sim-core/src/spray.rs 의 SprayStats */
export interface SprayStats {
  field_area_m2: number;
  target_rate_lpha: number;
  mean_rate_lpha: number;
  cv: number;
  ok_ratio: number;
  under_ratio: number;
  over_ratio: number;
  sprayed_l: number;
  in_field_l: number;
  outside_l: number;
  zones: { id: string; name: string; kind: string; liters: number }[];
  log: {
    spraying_s: number;
    alt_low_s: number;
    alt_high_s: number;
    fast_s: number;
    wind_s: number;
    stop_s: number;
    turn_s: number;
    outside_s: number;
    /** 산림 방제: 조종자에게 가깝게·멀리, 등고선을 가로질러 살포 */
    near_s?: number;
    far_s?: number;
    across_s?: number;
    /** 배터리가 귀환 기준 아래인데 날고 있던 시간(s) */
    low_battery_s?: number;
    /** 살포 제외 구역(전선 아래) 위에서 뿌린 시간, 전선 3m 안으로 날았던 시간(s) */
    nospray_s?: number;
    near_wire_s?: number;
    /** 살포하며 상승한 시간, 민감 시설 위를 난 시간 — 이 기능 전 기록에는 없음 */
    climb_s?: number;
    overfly_s?: number;
  };
  pass: boolean;
}

/** 과정 비행의 최종 결과(기록 끝): 리플레이에서 과정 기준 채점표를 다시 보여 준다 */
export interface CourseFinal {
  spray?: SprayStats;
  search?: SearchStats;
  recon?: ReconStats;
  inspect?: InspectStats;
  fpv?: FpvLaps;
}
