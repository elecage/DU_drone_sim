import { useEffect, useMemo, useRef, useState } from "react";
import { SimClient } from "./sim/client";
import {
  FPV,
  MAX_MOTORS,
  RECON,
  SEARCH,
  SPRAY,
  STATE,
  type CourseSegment,
  type DamageEvent,
  type ExamScore,
  type FpvLaps,
  type ReconStats,
  type SearchStats,
  type SprayStats,
  type WindSetting,
} from "./sim/protocol";
import rules from "../../rules/ts-1jong.json";
import {
  CROP_SITES,
  inSiteField,
  insidePoly,
  planSwath,
  setSpraySite,
  site,
  type SprayGoal,
  type SpraySiteId,
} from "./spray/site";
import { SprayHud, SprayPanel, SprayResult, overflyZoneAt, sprayWarnings } from "./ui/Spray";
import { SprayAnalysis, type SprayGridData } from "./ui/SprayAnalysis";
import { Minimap } from "./ui/Minimap";
import { drawPoly, type GridInfo, type TrailPt } from "./map2d/map2d";
import {
  drawFpv,
  drawRecon,
  drawInspect,
  inspectBounds,
  drawSearch,
  drawSearchGuide,
  drawSprayBase,
  drawSprayHeat,
  drawSprayOutlines,
  drawTerrain,
  fpvBounds,
  reconBounds,
  searchBounds,
  sprayBounds,
} from "./map2d/layers";
import { SprayCalc } from "./ui/SprayCalc";
import { SprayPlanPanel } from "./ui/SprayPlan";
import { autoOps, lineAt, resumeLines, type PlanLine } from "./spray/plan";
import type { AutoLive } from "./curriculum/curriculum";
import { CourseAnalysis, type AnalysisMark } from "./ui/CourseAnalysis";
import { MissionEndBanner } from "./ui/MissionEnd";
import { missionEnd, type MissionEnd } from "./scenario/mission";
import { MissionRecorder, finalFor, missionAt, missionTrail, type MissionLog } from "./replay/mission";
import { missionSummary } from "./replay/courseScore";
import { paperSites, readPapers } from "./spray/papers";
import { loadSprayCheck, resetSprayCheckDone, SprayChecklist, type SprayCheckState } from "./ui/SprayChecklist";
import { SprayJudge } from "./ui/SprayJudge";
import { ScenarioPicker } from "./ui/ScenarioPicker";
import { VideosDialog } from "./ui/Videos";
import type { FpvCourse } from "./scene/fpvfield";
import { CamOsd, FpvCameraPanel, FpvOsd, FpvResult } from "./ui/Fpv";
import { TouchSticks, secondFingerTaps } from "./input/touch";
import { PHONE_BAR, PhoneActions, PhoneBar, RotateNotice, VirtualSticks, type PhoneAction } from "./ui/phone/PhoneUi";
import { isPhone, phoneText, uiText, usePhone } from "./ui/phone/usePhone";
import { ASPECT_LABEL, FPV_GAP, fpvScreenRect, type FpvAspect, type ScreenRect } from "./ui/fpvScreen";
import { BUILTIN_COURSES, findCourse, loadSelectedCourse, saveSelectedCourse } from "./fpv/courses";
import { FpvCourses } from "./ui/FpvCourses";
import { FpvEditor } from "./ui/FpvEditor";
import searchForest from "../../maps/search-forest.json";
import searchCoast from "../../maps/search-coast.json";
import searchTidal from "../../maps/search-tidal.json";
import searchRiver from "../../maps/search-river.json";
import searchValley from "../../maps/search-valley.json";
import {
  INSPECT_SITES,
  INSPECT_SITE_NAME,
  INSPECT_SITE_IDS,
  INSPECT_SITE_ABOUT,
  isInspectSite,
  inspectNearest,
  type InspectSiteId,
  weekInspectSite,
} from "./scenario/inspectSites";
import type { InspectMap } from "./scene/inspectfield";
import { InspectBar, InspectCard, InspectResult, InspectSites, inspectWhere } from "./ui/Inspect";
import type { InspectStats } from "./sim/protocol";
import searchReservoir from "../../maps/search-reservoir.json";
import type { SearchMap } from "./scene/searchfield";
import { heightAt, topSampler, type TerrainInfo } from "./scene/terrainview";
import { wireLines } from "./scene/sprayfield";
import { SearchMaps } from "./ui/SearchMaps";
import { ChoiceDialog, PickerButton } from "./ui/ChoiceDialog";
import { SearchEnvPanel, envLabel, visibility, type SearchEnvState } from "./ui/SearchEnv";
import {
  GimbalFrame,
  pipAvoiding,
  POSE_STATUS,
  SearchBar,
  SearchResult,
  SearchStatusCard,
  type PipRect,
} from "./ui/Search";
import { HideBtn } from "./ui/Fold";
import { PATTERN_NAME, PATTERN_REACH_M, patternPoints, patternSpacing, type PatternKind } from "./search/pattern";
import reconMapJson from "../../maps/recon-site.json";
import { pathPos, poiQuestions, type ReconMap } from "./scene/reconfield";
import { describeWhere, foundOrder, isFound, ReconBar, ReconCard, reconCoreOk, ReconResult } from "./ui/Recon";
import {
  isSprayScenario,
  loadScenario,
  saveScenario,
  normScenario,
  scenarioOf,
  spraySiteOf,
  type ScenarioId,
} from "./scenario/scenarios";
import { autoDemoLines, expandDemo } from "./scenario/demos";
import { RECON_STRATEGY_KEY, ReconPilot, pilotView, strategyFrom, type ReconPilotOptions } from "./scenario/reconPilot";
import { SearchPilot, fromStart, witnessSpot, WITNESS_R, type SearchPilotOptions } from "./scenario/searchPilot";
import { InspectPilot, type InspectPilotOptions } from "./scenario/inspectPilot";
import { generateRecon } from "./scenario/reconGen";
import { DISTRICTS, DISTRICT_NAME, generateCity, type District } from "./scenario/cityGen";
import { SONGDO_TITLE, generateSongdo, songdoMission, songdoName, type SongdoArea } from "./scenario/songdoGen";
import { reconDemoLog } from "./scenario/reconMeasure";
import { SimScene, coursePoint, type ViewMode } from "./scene/scene";
import { SOUND_LEVELS, type SoundLevel } from "./scene/sound";
import { AuxInput, loadAux, padState, type AuxAction, type AuxMap, type StateFn } from "./input/aux";
import {
  firstGamepad,
  loadProfile,
  observeCenter,
  type GamepadProfile,
  KEY_SENSITIVITY,
  KeyboardSticks,
  isTyping,
  loadKeySensitivity,
  readGamepad,
  toFunctions,
  type KeySensitivity,
  type StickMode,
} from "./input/input";
import { supabase } from "./supabase";
import {
  downloadFlightLog,
  downloadMission,
  requestServerScore,
  saveFlight,
  type FlightRow,
  type RecordedFlight,
} from "./data/api";
import { SidePanel, useAccount } from "./ui/SidePanel";
import { ComparisonView } from "./ui/Comparison";
import { WindChip, WindControl, WindIndicator, windBriefing, windFromName } from "./ui/Wind";
import { VariantPanel } from "./ui/Variant";
import { GuidePanel, GuideStart } from "./ui/Guide";
import { buildSteps, maneuverName, type Detail, type ManeuverResult } from "./guide/guide";
import { GuideRun, type GuideOptions, type GuideView, type Say } from "./guide/run";
import { CallListener, type ListenState } from "./guide/listen";
import {
  crosswindSideFor,
  loadVariant,
  parseVariant,
  randomVariant,
  sameVariant,
  saveVariant,
  variantShort,
  variantSpeech,
  variantText,
  type ExamVariant,
} from "./sim/variant";
import { GpsControl, GpsStatus, MiniMap, type GpsHud } from "./ui/Gps";
import { Checklist, emptyResult, loadResult, phaseStatus, saveResult, type ChecklistResult } from "./ui/Checklist";
import {
  DONE_CALLOUT,
  InspectionPanel,
  applyToChecklist,
  focusForItem,
  isOk,
  pickDefect,
  preflightScore,
  walkSteps,
  type Defect,
  type StepResult,
  type WalkStep,
} from "./ui/Inspection";
import { ExamView } from "./ui/Exam";
import { ControllerPanel } from "./ui/Controller";
import { CrashPanel, DamageSummary } from "./ui/Damage";
import { crashCause, damageToast, setBuildingWord } from "./ui/damageText";
import { FlowPanel } from "./ui/FlowPanel";
import { DisplayPanel, EXAM_LIKE, PathToggles, loadDisplay, saveDisplay, type DisplaySettings } from "./ui/Display";
import { ReplayBar, sampleSegments } from "./ui/Replay";
import { CurriculumPanel, LessonCoach, LiveSticks, describeSticks, describeWindHold, markDone } from "./ui/Curriculum";
import {
  segmentSpeech,
  countSeconds,
  curriculum,
  KO_COUNT,
  evaluate,
  CURRICULA,
  allWeeks,
  weekForVariant,
  loadVoiceOn,
  setVoice,
  setSpeechRewrite,
  speak,
  stopSpeaking,
  isSpeaking,
  whenQuiet,
  voiceSupported,
  sprayGoalOf,
  objParticle,
  politeKo,
  HELI_YIELD_S,
  type CheckItem,
  type Week,
} from "./curriculum/curriculum";
import { Replay } from "./replay/replay";
import { pushDone, syncProgress } from "./data/progress";
import { SPLIT_VIEWS } from "./scene/scene";
import { APP_NAME, SPLASH_KEY } from "./appInfo";
import { Splash } from "./ui/Splash";
import { DroneBuilder } from "./ui/DroneBuilder";
import {
  activeAirframeJson,
  activeBuildFor,
  setActiveBuild,
  CLASS_NAME,
  type PartClass,
  type SavedBuild,
} from "./build/builds";
import { recordFlight, flightAirframe } from "./build/maintenance";
import { SAVE_FAILED, safeSet } from "./store";

interface Hud {
  t: number;
  /** 와류 고리 상태(VRS) 정도 0~1 */
  vrs: number;
  alt: number;
  heading: number;
  speed: number;
  /** 수직 속도(m/s, 위 +) */
  vz: number;
  onGround: boolean;
  armed: boolean;
  windX: number;
  windY: number;
  demoT: number;
  demoSegment: number;
  x: number;
  y: number;
  gpsX: number;
  gpsY: number;
  gps: GpsHud;
  sticks: { throttle: number; yaw: number; pitch: number; roll: number };
  crashed: boolean;
  /** 데모 조종사가 바람을 버티는 몫 */
  windHold: { pitch: number; roll: number };
  /** 부러진 프로펠러 번호(0부터) */
  brokenProps: number[];
  /** 조립 기체 전기 계통: 배터리 전압 비율, 가장 뜨거운 변속기·모터(0~1), 전체 전류(A) */
  supply: number;
  elecHeat: number;
  currentA: number;
}

interface ReplaySession {
  replay: Replay;
  perSample: Float32Array;
  segOf: Int32Array;
  exam: ExamScore;
  title: string;
  damage: DamageEvent[];
  /** 과정 비행이면 임무 장치 기록(살포·게이트·카메라 상태) */
  mission?: MissionLog;
}

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "warn" | "bad" | "info";
}

/** 스틱이 CSC(양 스틱 안쪽 아래 또는 바깥쪽 아래) 자세인지 */
const isCsc = (k: { throttle: number; yaw: number; pitch: number; roll: number }) =>
  k.throttle < -0.8 &&
  k.pitch < -0.8 &&
  Math.abs(k.yaw) > 0.8 &&
  Math.abs(k.roll) > 0.8 &&
  Math.sign(k.yaw) !== Math.sign(k.roll);

const fmtClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const SPLIT_LABEL: Record<string, string> = {
  pilot: "조종자",
  chase: "추적",
  top: "위(위쪽 = 전방)",
  side: "옆(오른쪽에서)",
};

function hudFrom(s: Float64Array): Hud {
  return {
    t: s[STATE.t],
    vrs: s[STATE.vrs] ?? 0,
    // 넘어진 기체는 스키드가 땅보다 낮게 계산된다
    alt: Math.max(0, s[STATE.skidAlt]),
    heading: Math.round((s[STATE.headingDeg] + 360) % 360) % 360,
    speed: Math.hypot(s[STATE.vx], s[STATE.vy]),
    vz: s[STATE.vz],
    onGround: s[STATE.onGround] > 0.5,
    armed: s[STATE.armed] > 0.5,
    windX: s[STATE.windX],
    windY: s[STATE.windY],
    demoT: s[STATE.demoT],
    demoSegment: s[STATE.demoSegment],
    x: s[STATE.x],
    y: s[STATE.y],
    gpsX: s[STATE.gpsX],
    gpsY: s[STATE.gpsY],
    crashed: s[STATE.crashed] > 0.5,
    windHold: { pitch: s[STATE.windHoldPitch], roll: s[STATE.windHoldRoll] },
    brokenProps: Array.from({ length: MAX_MOTORS }, (_, i) => i).filter((i) => s[STATE.propHealth0 + i] < 0.5),
    supply: s[STATE.supply] || 1,
    elecHeat: s[STATE.elecHeat] ?? 0,
    currentA: s[STATE.currentA] ?? 0,
    sticks: {
      throttle: s[STATE.stickThrottle],
      yaw: s[STATE.stickYaw],
      pitch: s[STATE.stickPitch],
      roll: s[STATE.stickRoll],
    },
    gps: {
      fix: s[STATE.gpsFix],
      sats: s[STATE.sats],
      hdop: s[STATE.hdop],
      homeX: s[STATE.homeX],
      homeY: s[STATE.homeY],
      rthPhase: s[STATE.rthPhase],
      active: s[STATE.gpsActive] > 0.5,
      signal: s[STATE.gpsSignal] > 0.5,
      rthAborted: s[STATE.rthAborted] > 0.5,
    },
  };
}

// 방제 연습장(논·산림)은 spray/site.ts: 지도는 maps/, 기준은 rules/
/** 평지 연습장의 작물 윗면 높이(살포량 지도를 그 높이에 깐다. 산림은 지형을 따라 깐다) */
const sprayCropTop = () => Math.max(...site().map.fields.map((f) => f.crop_height_m));
/** 조종자와 기체의 수평 거리(m) */
const pilotDist = (x: number, y: number) => Math.hypot(x - site().map.pilot[0], y - site().map.pilot[1]);
// 순찰 구역
/** 순찰 기본 지도(무작위 임무를 끄면 이 지도, 켜면 이 지도의 운용 값으로 새 배치를 만든다) */
const RECON_BASE = reconMapJson as unknown as ReconMap;
/** 무작위를 끄면 쓰는 고정 시가지 */
const RECON_FIXED_CITY = 7;
/** 고정 시가지 seed: 데모 측정용 수동 시험(e2e/measure)이 localStorage로 바꿔 같은 시가지를 되풀이해 난다 */
const reconFixedCity = () => Number(localStorage.getItem("du-drone-sim.recon.fixed-seed")) || RECON_FIXED_CITY;
/** 순찰 무작위 임무 켬/끔("0"이면 끔) */
const RECON_RANDOM_KEY = "du-drone-sim.recon.random";
const RECON_DISTRICT_KEY = "du-drone-sim.recon.district";
/** 순찰 지역: 격자 시가지 유형, 섞기, 실제 지형 바탕 송도 센트럴파크 */
type ReconArea = District | "mix" | SongdoReconArea;
/** 송도 순찰 시나리오(같은 지도, 서쪽·동쪽 따로 배터리 하나씩) */
type SongdoReconArea = "songdo-west" | "songdo-east";
const RECON_AREAS: ReconArea[] = [...DISTRICTS, "mix", "songdo-west", "songdo-east"];
const isSongdo = (a: string | null | undefined): a is SongdoReconArea => a === "songdo-west" || a === "songdo-east";
const songdoAreaOf = (a: SongdoReconArea): SongdoArea => (a === "songdo-east" ? "east" : "west");
/** 저장된 값 읽기(예전 "songdo" = 송도 서쪽) */
const reconAreaFrom = (v: string | null | undefined): ReconArea | null =>
  v === "songdo" ? "songdo-west" : (RECON_AREAS as string[]).includes(v ?? "") ? (v as ReconArea) : null;
/** 방제 연습장 고르기 창: 꼬리표·설명 */
const CROP_SITE_ICON: Record<string, string> = { spray: "🌾", terrace: "⛰", upland: "🫘" };
const CROP_SITE_ABOUT: Record<string, string> = {
  spray: "반듯한 평지 논 필지 — 처음 살포 연습하기 좋습니다",
  terrace: "층마다 높이가 다른 계단식 논과 전선 — 논둑을 넘을 때 높이를 맞추고 전선을 피해 뿌립니다",
  upland: "밭작물(콩) — 10a당 살포량이 벼의 두 배라 유량을 다시 맞춥니다",
};
/** 순찰 지역 고르기 창: 꼬리표·설명 */
const RECON_AREA_ICON: Record<ReconArea, string> = {
  downtown: "🏙",
  residential: "🏘",
  industrial: "🏭",
  oldtown: "🏮",
  mix: "🔀",
  "songdo-west": "🌳 서",
  "songdo-east": "🌳 동",
};
const RECON_AREA_ABOUT: Record<District | "mix", string> = {
  downtown: "고층 업무·상가 건물과 넓은 차로, 사람·차가 많은 번화가",
  residential: "아파트 단지와 놀이터·주차장, 단지 사이 길",
  industrial: "넓은 공장 부지와 화물차가 다니는 공단 길, 사람이 적음",
  oldtown: "낮은 건물과 좁은 골목, 전통시장 둘레의 붐비는 길",
  mix: "새 임무마다 네 유형 중 하나를 골라 띄웁니다",
};
const reconAreaName = (a: ReconArea) =>
  a === "mix" ? "지역 섞기" : isSongdo(a) ? `${SONGDO_TITLE} · ${songdoName(songdoAreaOf(a))}` : DISTRICT_NAME[a];

/** 과정별 고른 회차 저장 키(실기시험·방제는 예전 키를 그대로) */
const weekKey = (id: ScenarioId) =>
  id === "exam1" ? "du-drone-sim.curriculum.week" : `du-drone-sim.curriculum.${id}.week`;

// 수색 지형 6가지(우리나라 수색 현장): 강·해안가·갯벌·산림·산악 계곡·저수지
const SEARCH_MAPS = [
  searchRiver,
  searchCoast,
  searchTidal,
  searchForest,
  searchValley,
  searchReservoir,
] as unknown as SearchMap[];
const SEARCH_MAP_KEY = "du-drone-sim.search.map";
// 시설물 점검 현장: 교량·고층건물
const INSPECT_SITE_KEY = "du-drone-sim.inspect.site";
/** 가장 가까운 구조물(상자 [x, y, 가로, 세로, 아래 z, 위 z])까지 거리(m) — sim-core inspect.rs slab_distance와 같게 */
const nearStructure = (m: InspectMap, x: number, y: number, z: number) => inspectNearest(m, x, y, z);
/** 무작위 지형 켬/끔("0"이면 끔) */
const SEARCH_RANDOM_KEY = "du-drone-sim.search.random";
const searchMapById = (id: string | null | undefined) => SEARCH_MAPS.find((m) => m.id === id);
const ZOOMS = [1, 2, 4];

// FPV 기체(코스는 난이도별 기본 코스·내 코스 중에서 고른다: fpv/courses.ts)
const FPV_AIRFRAME_URL = `${import.meta.env.BASE_URL}airframes/fpv-220mm.json`;
const MAIN_AIRFRAME_URL = `${import.meta.env.BASE_URL}airframes/generic-1jong.json`;
/** 수색·순찰: 짐벌 카메라를 단 400mm급 쿼드 */
const QUAD_AIRFRAME_URL = `${import.meta.env.BASE_URL}airframes/quad-400mm.json`;

const MANEUVER_NAME: Record<string, string> = Object.fromEntries(rules.maneuvers.map((m) => [m.id, m.name]));
const RULES_JSON = JSON.stringify(rules);
/** 시험 기동 이름 구호(1종 실기시험에서만 외친다) */
const EXAM_CALL_NAMES = new Set([
  "이륙비행",
  "공중 정지비행",
  "직진 및 후진 수평비행",
  "삼각비행",
  "원주비행",
  "비상조작",
  "정상접근 및 착륙",
  "측풍접근 및 착륙",
]);

/** 스마트폰 화면의 가상 스틱 */
const touchSticks = new TouchSticks();

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "pilot", label: "일반 조종" },
  { id: "fpv", label: "FPV" },
  { id: "examiner", label: "시험감독관" },
];
/** 방제 교육에서는 살포 줄·살포량 지도를 보기 좋게 따라가기·위에서 시점을 더한다 */
const SPRAY_VIEWS: { id: ViewMode; label: string }[] = [
  ...VIEWS,
  { id: "chase", label: "따라가기" },
  { id: "top", label: "위에서" },
];

/** 기체 소리 크기 저장 키("off" | SoundLevel) */
const SOUND_KEY = "du-drone-sim.sound";
type SoundSetting = "off" | SoundLevel;
/** 버튼을 누를 때마다 바뀌는 순서와 표시 */
const SOUND_NEXT: Record<SoundSetting, SoundSetting> = { off: "low", low: "mid", mid: "high", high: "off" };
const SOUND_LABEL: Record<SoundSetting, string> = { off: "끔", low: "작게", mid: "보통", high: "크게" };
function loadSound(): SoundSetting {
  const v = localStorage.getItem(SOUND_KEY);
  if (v === "off" || v === "low" || v === "mid" || v === "high") return v;
  return "mid"; // 처음이거나 예전 값("on")
}

/** 조립 실수로 시동이 걸리지 않는 까닭(sim-core buildfaults arm_block과 같은 순서·판단) */
const ARM_BLOCK: [string, string][] = [
  ["polarity", "배터리를 꽂는 순간 연기 — 극성이 반대라 변속기·비행제어기가 탔습니다"],
  ["batt_series", "배터리를 직렬로 이어 전압이 두 배 — 변속기가 탔습니다"],
  ["fc_burn", "비행제어기 5V 입력에 배터리 전압이 들어가 비행제어기가 탔습니다"],
  ["fc_unpowered", "비행제어기가 켜지지 않습니다 — 전원 입력 포트에 전원이 오지 않습니다"],
  ["rx_burn", "수신기가 탔습니다 — 정격보다 높은 전압 패드에 이었습니다"],
  ["rx_port", "수신기 신호가 없습니다 — 수신기를 맞지 않는 포트·방식으로 이었습니다"],
  ["rx_swap", "수신기 신호가 없습니다 — TX·RX를 같은 것끼리 이었습니다"],
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SimScene | null>(null);
  const simRef = useRef<SimClient | null>(null);
  const [view, setView] = useState<ViewMode>("pilot");
  const [gps, setGps] = useState(false);
  const gpsRef = useRef(gps);
  gpsRef.current = gps;
  const [keySens, setKeySens] = useState<KeySensitivity>(loadKeySensitivity);
  const keySensRef = useRef(keySens);
  keySensRef.current = keySens;
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastRef = useRef<(text: string, tone?: Toast["tone"]) => void>(() => {});
  /** 모의 평가 진행 중이면 시작 시각 */
  const [exam, setExam] = useState<{ startedAt: number; variant: ExamVariant } | null>(null);
  // 코스 방향(삼각비행 시작 쪽·원주 방향·비상착륙장). 연습·데모는 이 설정, 모의 평가는 시작할 때 정한 방향
  const [variant, setVariantState] = useState<ExamVariant>(() => loadVariant());
  const setVariant = (v: ExamVariant) => {
    setVariantState(v);
    saveVariant(v);
  };
  const activeVariant = exam?.variant ?? variant;
  const activeVariantRef = useRef(activeVariant);
  activeVariantRef.current = activeVariant;
  /** 기록을 시작할 때의 코스 방향(채점·저장에 붙인다) */
  const recordVariantRef = useRef<ExamVariant>(activeVariant);
  const [examRandom, setExamRandom] = useState(true);
  // 가이드 비행: 시험 코스(또는 기동 하나)를 직접 날며 단계 안내·조작법·교정 음성을 듣는다
  const [guideStartOpen, setGuideStartOpen] = useState(false);
  const guideRef = useRef<{ run: GuideRun; title: string; full: boolean; recording: boolean } | null>(null);
  const [guideView, setGuideView] = useState<GuideView | null>(null);
  const [guideResults, setGuideResults] = useState<ManeuverResult[]>([]);
  const examRef = useRef(exam);
  examRef.current = exam;
  const [examConfirm, setExamConfirm] = useState(false);
  /** 모의 평가 중단: 기록을 버린다 */
  const discardRef = useRef(false);
  const recordKindRef = useRef<"practice" | "mock_exam">("practice");
  /** 시동 키(E)를 누른 시각: 꺼진 이유 안내용 */
  const armCmdRef = useRef(0);
  const [disarmedHint, setDisarmedHint] = useState(false);
  /** 왼쪽 위 로그인·기록 창이 열렸는지(열리면 왼쪽 아래 상태 창을 숨겨 겹치지 않게) */
  const [sideOpen, setSideOpen] = useState(false);
  /** 추락 안내 창을 닫았는지(리셋하거나 다시 추락하면 다시 보인다) */
  const [crashHidden, setCrashHidden] = useState(false);
  /** 지금 비행(리셋 이후)의 충돌·파손 사건 */
  const [damage, setDamage] = useState<DamageEvent[]>([]);
  /** 기록 중에 일어난 사건(기록 결과·저장용) */
  const recDamageRef = useRef<DamageEvent[]>([]);
  const recordingRef = useRef(false);
  /** 과정 비행 기록 중이면 임무 장치 상태 기록기 */
  const missionRecRef = useRef<MissionRecorder | null>(null);
  /** 리셋·과정 바꾸기로 기록을 끝낼 때 떠 둔 지나온 길·지도(결과가 오기 전에 화면 쪽 값은 지워진다) */
  const recEndRef = useRef<{
    trail: TrailPt[];
    seen: { grid: Uint8Array; info: GridInfo } | null;
    grid: typeof sprayGridRef.current;
    goal: typeof sprayGoalRef.current;
  } | null>(null);
  const endExamRef = useRef<(abort: boolean) => void>(() => {});
  // ── 회차별 과정 ──
  const [showCurriculum, setShowCurriculum] = useState(false);
  /** 과정마다 고른 회차(이 브라우저에 저장) */
  const [weekIds, setWeekIds] = useState(
    () =>
      Object.fromEntries(
        (Object.keys(CURRICULA) as ScenarioId[]).map((id) => [
          id,
          localStorage.getItem(weekKey(id)) ?? CURRICULA[id].weeks[0].id,
        ]),
      ) as Record<ScenarioId, string>,
  );
  const [lesson, setLesson] = useState<{ week: Week; step: number; done: boolean } | null>(null);
  const lessonRef = useRef(lesson);
  lessonRef.current = lesson;
  const lessonRt = useRef({
    origin: [0, 0] as [number, number],
    holdStart: -1,
    lastT: 0,
    counted: 0,
    /** 지난번에 시동이 켜져 있었는지(저절로 꺼진 순간을 알아채려고) */
    wasArmed: false,
  });
  const [coachView, setCoachView] = useState<{ items: CheckItem[]; hold: number }>({ items: [], hold: 0 });
  /** 수업 데모 구간(없으면 시험 코스)과 제목 */
  const [demoSegs, setDemoSegs] = useState<CourseSegment[] | null>(null);
  const demoSegsRef = useRef(demoSegs);
  demoSegsRef.current = demoSegs;
  /**
   * 데모 조종사가 볼 지금 구간 이름: 시뮬레이터 최신 값(화면 그리기와 상관없이)으로, 구간 시각 안일 때만.
   * 새 비행의 구간 목록에 앞 비행의 구간 번호가 붙어 '다 날았음'으로 잘못 읽히지 않게(줄을 건너뛰고 교각을 뚫고 가던 일)
   */
  const demoSegLabel = (segs: CourseSegment[] | null): string | null => {
    const st = simRef.current?.latest;
    if (!demoRef.current || !st || !segs) return null;
    const t = st[STATE.demoT];
    const sg = segs[st[STATE.demoSegment]];
    if (t < 0 || !sg || t < sg.t0 - 0.1 || t > sg.t0 + sg.duration + 0.3) return null;
    return sg.label;
  };
  const [demoTitle, setDemoTitle] = useState<string | null>(null);
  const demoTitleRef = useRef(demoTitle);
  demoTitleRef.current = demoTitle;
  const [voiceOn, setVoiceOn] = useState(loadVoiceOn);
  /** 기체 소리(모터·프로펠러) */
  const [sound, setSound] = useState<SoundSetting>(loadSound);
  const [stickMode, setStickMode] = useState<StickMode>(2);
  const [padProfile, setPadProfile] = useState<GamepadProfile>(loadProfile);
  const padProfileRef = useRef(padProfile);
  padProfileRef.current = padProfile;
  /** 조종기 스위치·다이얼·버튼 배정(조종기 종류마다) */
  const [padAux, setPadAux] = useState<AuxMap>(() => loadAux(padProfile.id));
  const padAuxRef = useRef(padAux);
  padAuxRef.current = padAux;
  const auxActRef = useRef<(acts: AuxAction[]) => void>(() => {});
  /** 스위치와 상태가 다른 채로 지난 시간(s), 마지막으로 알린 시각 */
  const auxHoldState = useRef<Partial<Record<StateFn, number>>>({});
  const auxHoldToastAt = useRef<Partial<Record<StateFn, number>>>({});
  /** 스위치에 배정한 비행 모드·열화상을 스위치 위치대로 붙잡아 둔다(매 프레임, 위치·경과 시간) */
  const auxHoldRef = useRef<(pos: Partial<Record<StateFn, boolean>>, dtS: number) => void>(() => {});
  const [padPanel, setPadPanel] = useState(false);
  const stickModeRef = useRef(stickMode);
  stickModeRef.current = stickMode;
  const [airframe, setAirframe] = useState<{ name: string; provisional: boolean } | null>(null);
  /** 조립 작업대에서 남긴 결함 종류(시동이 안 걸리는 까닭을 알리려고) */
  const airframeFaultsRef = useRef<string[]>([]);
  const [inputSource, setInputSource] = useState("키보드");
  const [hud, setHud] = useState<Hud | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recordStartRef = useRef<Date | null>(null);
  const [recorded, setRecorded] = useState<RecordedFlight | null>(null);
  const [saveState, setSaveState] = useState<{ busy: boolean; msg?: string; ok?: boolean }>({ busy: false });
  const [flightsVersion, setFlightsVersion] = useState(0);
  const [wind, setWind] = useState<WindSetting>({ speed: 0, fromDeg: 90, gust: 0 });
  const windRef = useRef(wind);
  windRef.current = wind;
  // 오른쪽 위 설정 창은 한 번에 하나만 연다
  type PanelId = "wind" | "gps" | "display" | "variant" | "spray" | "fpvcam" | "plan";
  const [openPanel, setOpenPanel] = useState<PanelId | null>(null);
  const togglePanel = (p: PanelId) => setOpenPanel((o) => (o === p ? null : p));
  // 설정 창은 닫기 버튼 말고도 3D 화면을 누르면 닫힌다(Esc는 아래 공통 처리)
  useEffect(() => {
    if (!openPanel) return;
    const close = () => setOpenPanel(null);
    const canvas = document.querySelector("canvas.view");
    canvas?.addEventListener("pointerdown", close);
    return () => canvas?.removeEventListener("pointerdown", close);
  }, [openPanel]);
  const [display, setDisplay] = useState<DisplaySettings>(loadDisplay);
  // 왼쪽 아래 상태 정보 창 접기(다른 창을 가릴 때). 브라우저에 기억한다
  const [hudFolded, setHudFolded] = useState(() => localStorage.getItem("du-drone-sim.hudFolded") === "1");
  // 위쪽 메뉴(툴바) 숨기기: 화면을 넓게 본다(M 키)
  /** 스마트폰(가로보기) 화면인지. 물리·채점·3D는 같고 화면 배치·조작만 다르다 */
  const { phone, portrait } = usePhone();
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  useEffect(() => setSpeechRewrite(phone ? phoneText : (t) => t), [phone]);
  useEffect(() => {
    touchSticks.enabled = phone;
    touchSticks.release();
    if (phone) return secondFingerTaps(document);
  }, [phone]);
  /** 스마트폰: ☰ 서랍, 미니맵(처음에는 끔) */
  const [phoneMenu, setPhoneMenu] = useState(false);
  const [phoneMap, setPhoneMap] = useState(false);
  // 좁은 PC 창(800px 이하)에서는 접은 채 시작하고, 펴면 서랍처럼 위에 뜬다. 넓은 창에서 고른 것만 기억한다
  const [menuFolded, setMenuFolded] = useState(
    () => window.innerWidth <= 800 || localStorage.getItem("du-drone-sim.menuFolded") === "1",
  );
  useEffect(() => {
    if (window.innerWidth > 800) safeSet("du-drone-sim.menuFolded", menuFolded ? "1" : "0");
  }, [menuFolded]);
  const [rtk, setRtk] = useState(false);
  const [gpsSignal, setGpsSignal] = useState(true);
  const [showChecklist, setShowChecklist] = useState(false);
  const [check, setCheck] = useState<ChecklistResult>(() => loadResult("", ""));
  const checkRef = useRef(check);
  checkRef.current = check;
  /** 새 점검표(점검자·기체 이름은 그대로) */
  const resetChecklist = () => setCheck((c) => emptyResult(c.inspector, c.airframe));
  useEffect(() => saveResult(check), [check]);
  // 비행 전 기체 점검(구호): 근접 보기로 부위를 차례로 본다
  // auto: 데모 비행 전에 자동으로 보여 주는 점검(점검표에는 표시하지 않음)
  const [inspect, setInspect] = useState<{
    steps: WalkStep[];
    i: number;
    results: Record<string, StepResult>;
    auto?: boolean;
    /** 모의 평가의 비행 전 점검 */
    exam?: boolean;
    note?: { text: string; tone: "ok" | "bad" };
    /** 회차 연습의 기체 점검(기체 이상이 나올 수 있고, 놓치면 바로 알려 준다) */
    lesson?: boolean;
    /** 모의 평가의 비행 후 점검(착륙해 시동을 끈 뒤) */
    post?: boolean;
  } | null>(null);
  // 모의 평가 비행 후 점검 기록: 착륙해 시동을 끄면 시작한다. flown = 이번 평가에서 떠 본 적이 있는지
  const examPostRef = useRef<{
    startedAt: number;
    doneAt?: number;
    steps: WalkStep[];
    results: Record<string, StepResult>;
  } | null>(null);
  const examFlownRef = useRef(false);
  /** 평가를 시작한 때(performance.now): 시작 직후의 앞 화면 상태(공중 등)로 비행 후 점검을 열지 않게 */
  const examStartedAtRef = useRef(0);
  /** 평가를 끝낸 순간 기체가 떠 있었는지·시동이 켜져 있었는지(착륙·시동 정지 전에 끝내면 감점) */
  const examEndStateRef = useRef<{ airborne: boolean; armed: boolean } | null>(null);
  // 모의 평가 비행 전 점검 기록(평가가 끝나면 채점 결과에 붙인다)
  const examPreRef = useRef<{
    startedAt: number;
    /** 점검을 마친(모든 부위를 확인한) 때, 또는 마치기 전에 시동을 건 때 — 점검 시간은 여기까지 */
    doneAt?: number;
    steps: WalkStep[];
    results: Record<string, StepResult>;
    armedEarly: boolean;
    /** 낮은 확률로 기체에 심은 이상(학생이 찾아 수리해야 함) */
    defect: (Defect & { found?: boolean; repaired?: boolean }) | null;
  } | null>(null);
  // 회차 연습의 기체 점검 기록(창을 닫았다 열어도 이어서, 끝나면 단계 통과)
  const lessonPreRef = useRef<{
    steps: WalkStep[];
    results: Record<string, StepResult>;
    defect: (Defect & { found?: boolean; repaired?: boolean }) | null;
    done: boolean;
  } | null>(null);
  // 점검표에서 누른 항목: 그 부위를 3D 화면에서 가까이 보여 준다
  const [checkFocus, setCheckFocus] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const demoRef = useRef(false);
  const recordedDemoRef = useRef(false);
  const [course, setCourse] = useState<{ refPath: Float32Array; segments: CourseSegment[] } | null>(null);
  const courseRef = useRef(course);
  courseRef.current = course;
  const account = useAccount();
  const airframeInfoRef = useRef<import("./sim/protocol").AirframeInfo | null>(null);
  /** 지금 키보드 보조(FPV 앵글 모드 고도 유지)를 쓰는지 */
  const kbAssistRef = useRef(false);
  /** 지금 게임패드 스로틀(가운데 = 제자리 추력)을 쓰는지 */
  const padCenteredRef = useRef(false);
  /**
   * FPV OSD: 스로틀(-1~1) → 최대 추력 대비 %. 조종기는 실제처럼 아래 끝 = 0, 추력 ∝ 위치^1.5(sim-core controller
   * raw_collective), 키보드 보조(아크로)·게임패드는 가운데 = 제자리 추력(centered_collective)
   */
  const fpvThrust = (t: number, centered: boolean) => {
    const a = airframeInfoRef.current;
    if (!a) return undefined;
    const n = a.rotors.count;
    const max = a.rotors.max_thrust_n * n;
    const hover = a.mass_kg * 9.81;
    const u = Math.min(1, Math.max(0, (t + 1) / 2));
    const thrust = centered ? (t >= 0 ? hover + (max - hover) * t : hover * (1 + 0.95 * t)) : max * u * Math.sqrt(u);
    return { pct: (100 * thrust) / max, hoverPct: (100 * hover) / max };
  };
  // 리플레이: 화면 루프가 읽는 값은 ref, 화면 표시는 state(10Hz로 갱신)
  const [rp, setRp] = useState<ReplaySession | null>(null);
  const rpLive = useRef<{ session: ReplaySession | null; t: number; playing: boolean; speed: number }>({
    session: null,
    t: 0,
    playing: false,
    speed: 1,
  });
  const [rpT, setRpT] = useState(0);
  const [rpPlaying, setRpPlaying] = useState(false);
  const [rpSpeed, setRpSpeed] = useState(1);
  const [rpView, setRpView] = useState<ViewMode | "split">("chase");
  const [showExam, setShowExam] = useState(() => !isPhone()); // 스마트폰: 채점표가 화면을 덮으므로 눌러서 연다
  const closeReplayRef = useRef<() => void>(() => {});
  const togglePathRef = useRef<(k: "refLine" | "zones") => void>(() => {});
  // ── 교육 과정(시나리오): 1종 실기시험, 방제 실무, … (scenario/scenarios.ts) ──
  const [scenario, setScenario] = useState<ScenarioId>("exam1");
  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;
  /** 과정 고르기 창: 처음 열 때("first")와 왼쪽 위 과정 이름을 누를 때 */
  // 타이틀 화면: 이 탭에서 처음 열 때(start), 프로그램 정보로 다시 볼 때(info)
  const [builderOpen, setBuilderOpen] = useState(false);
  const [splash, setSplash] = useState<"start" | "info" | null>(() =>
    sessionStorage.getItem(SPLASH_KEY) === "1" ? null : "start",
  );
  const [videosOpen, setVideosOpen] = useState(false);
  const [picker, setPicker] = useState<"first" | "open" | null>(() => (loadScenario() ? null : "first"));
  const switchScenarioRef = useRef<(id: ScenarioId) => void>(() => {});
  // ── 순찰·감시 ──
  const reconMode = scenario === "recon";
  // 시설물 점검: 현장(교량·건물), 결함 고르는 seed, 결과·보고 카드
  const inspectMode = scenario === "inspect";
  setBuildingWord(inspectMode ? "구조물" : "건물");
  const inspectModeRef = useRef(false);
  const [inspectSite, setInspectSite] = useState<InspectSiteId>(() => {
    const v = localStorage.getItem(INSPECT_SITE_KEY);
    return isInspectSite(v) ? v : "tower";
  });
  const inspectSiteRef = useRef(inspectSite);
  const [inspectSitesOpen, setInspectSitesOpen] = useState(false);
  inspectSiteRef.current = inspectSite;
  const inspectSeedRef = useRef(0);
  const [inspectStats, setInspectStats] = useState<InspectStats | null>(null);
  const inspectStatsRef = useRef(inspectStats);
  inspectStatsRef.current = inspectStats;
  const [inspectCard, setInspectCard] = useState<number | null>(null);
  const [inspectResult, setInspectResult] = useState(false);
  /** 결함 id마다 학생이 사진에서 측정한 균열 폭(mm) */
  const [crackMeasured, setCrackMeasured] = useState<Record<string, number>>({});
  /** 균열을 다시 보고했을 때의 앞 사진(새 상태를 받으면 바뀌었는지 견준다) */
  const crackRetake = useRef<{ id: string; dist: number | null; zoom?: number | null } | null>(null);
  const inspectDefectsKey = useRef("");
  const reconModeRef = useRef(false);
  /** recon_state()(0.1초마다), 순찰이 아니면 null */
  const [reconHud, setReconHud] = useState<number[] | null>(null);
  const [reconStats, setReconStats] = useState<ReconStats | null>(null);
  const reconStatsRef = useRef<ReconStats | null>(null);
  /** 수색 탐색 패턴 안내: 종류, 꺾는 점, 다음 점 번호 */
  const [searchPattern, setSearchPatternState] = useState<{
    kind: PatternKind;
    points: [number, number][];
    next: number;
  } | null>(null);
  const searchPatternRef = useRef<typeof searchPattern>(null);
  const setSearchPattern = (p: typeof searchPattern) => {
    searchPatternRef.current = p;
    setSearchPatternState(p);
    sceneRef.current?.search?.setGuide(p?.points ?? null, p?.next ?? 0);
  };
  /** 숫자키로 보냈지만 아직 결과가 안 온 문항(상황:문항) */
  const pendingAnswers = useRef(new Set<string>());
  /** 지금 순찰 임무 지도(무작위면 seed로 만든 배치)와 그 seed(0 = 기본 지도) */
  const [reconMap, setReconMap] = useState<ReconMap>(RECON_BASE);
  const reconMapRef = useRef<ReconMap>(RECON_BASE);
  reconMapRef.current = reconMap;
  const reconSeedRef = useRef(0);
  /** 시가지(경찰 상황) 임무인지(아니면 예전 순찰 지도 — 예전 기록 재생용) */
  const reconCityRef = useRef(true);
  const [reconRandom, setReconRandomState] = useState(() => localStorage.getItem(RECON_RANDOM_KEY) !== "0");
  const reconRandomRef = useRef(reconRandom);
  /** 순찰 시가지 유형(도심·주거·공단·구도심), "mix" = 새 임무마다 섞어서 */
  const [reconDistrict, setReconDistrictState] = useState<ReconArea>(() => {
    return reconAreaFrom(localStorage.getItem(RECON_DISTRICT_KEY)) ?? "downtown";
  });
  const reconDistrictRef = useRef(reconDistrict);
  reconDistrictRef.current = reconDistrict;
  /** 교육 과정 회차가 정한 순찰 임무인지: 회차는 늘 격자 시가지로(송도를 골라 두었어도 도심 번화가) */
  const reconWeekRef = useRef(false);
  /** 지금 올린 순찰 지역(기록·재생용: 송도면 "songdo-west"·"songdo-east") */
  const reconAreaRef = useRef<ReconArea | null>(null);
  const [reconPanel, setReconPanel] = useState<"result" | null>(null);
  /** 상황 보고 카드: 조준해 발견한 상황 번호(열려 있으면) */
  const [reconCard, setReconCard] = useState<number | null>(null);
  // 순찰 결과에서 고른 상황 현장을 3D로 둘러보는 중(상황 번호)
  const [spotPoi, setSpotPoi] = useState<number | null>(null);
  /** 현장 보기 중: 조종 키(시동·이동)를 받지 않는다 — 임무가 끝나 비행이 채점되지 않으므로 */
  const spotRef = useRef(false);
  const keyboardRef = useRef<KeyboardSticks | null>(null);
  // 수색: 발견 보고 뒤 현장지휘소에 보고할 상태(묻는 실종자 번호), 보고한 상태(실종자 번호 → 자세)
  const [statusAsk, setStatusAsk] = useState<number | null>(null);
  const statusQueue = useRef<number[]>([]);
  const statusTimer = useRef(0);
  // 방제 안전점검 체크리스트(매뉴얼 부록 1)·방제 기록부
  const [sprayCheckOpen, setSprayCheckOpen] = useState(false);
  const [sprayCheck, setSprayCheck] = useState<SprayCheckState>(loadSprayCheck);
  // 수색: 소방헬기 진입(SOP 325 — 즉시 착륙해 비켜 준다). since: 이륙한 시각, at: 알림 시각, landedAt: 내린 시각(s, 벽시계)
  const [heli, setHeli] = useState<"none" | "pending" | "ok" | "late">("none");
  const heliRef = useRef({
    phase: "none" as "none" | "pending" | "ok" | "late",
    since: -1,
    at: 0,
    landedAt: -1,
    clear: false,
  });
  /** 데모(회차 수업이 아닐 때)에서 헬기가 들어오는 시각 */
  const heliDemoAfter = useRef<number | undefined>(undefined);
  const resetHeli = () => {
    heliRef.current = { phase: "none", since: -1, at: 0, landedAt: -1, clear: false };
    setHeli("none");
  };
  const [searchStatus, setSearchStatus] = useState<Record<number, number>>({});
  const reconCardRef = useRef<number | null>(null);
  reconCardRef.current = reconCard;
  const batteryWarned = useRef(0);
  // ── 수색·구조 ──
  const searchMode = scenario === "search";
  const searchModeRef = useRef(false);
  /** search_state()(0.1초마다), 수색이 아니면 null */
  const [searchHud, setSearchHud] = useState<number[] | null>(null);
  /** 지금 수색 지형(지도)과 sim-core가 만든 지형 자료(높이·물·나무) */
  const [searchMap, setSearchMapState] = useState<SearchMap>(
    () => searchMapById(localStorage.getItem(SEARCH_MAP_KEY)) ?? SEARCH_MAPS[0],
  );
  const searchMapRef = useRef(searchMap);
  searchMapRef.current = searchMap;
  const searchTerrainRef = useRef<{ info: TerrainInfo; heights: Float32Array } | null>(null);
  const [searchMapsOpen, setSearchMapsOpen] = useState(false);
  /** 순찰 지역·방제 연습장 고르기 창 */
  const [reconAreasOpen, setReconAreasOpen] = useState(false);
  const [spraySitesOpen, setSpraySitesOpen] = useState(false);
  /** 수색 환경(밤·안개·비·탐조등) */
  const [searchEnv, setSearchEnvState] = useState<SearchEnvState>({ night: false, weather: "clear", spotlight: false });
  const searchEnvRef = useRef(searchEnv);
  const [searchEnvOpen, setSearchEnvOpen] = useState(false);
  /** 비가 오기 전 바람(비가 그치면 되돌린다) */
  const preRainWindRef = useRef<WindSetting | null>(null);
  const [searchStats, setSearchStats] = useState<SearchStats | null>(null);
  const searchStatsRef = useRef(searchStats);
  searchStatsRef.current = searchStats;
  const [searchResult, setSearchResult] = useState(false);
  const [gimbal, setGimbalState] = useState({ pitch: 45, zoom: 1 });
  const gimbalRef = useRef(gimbal);
  /** 짐벌 보조 화면: 숨김, 미니맵이 차지한 자리(겹치면 보조 화면이 피함), 창 크기 */
  const [gimbalHidden, setGimbalHidden] = useState(false);
  const [miniRect, setMiniRect] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);
  // FPV 시점: 실제 FPV처럼 고글·7인치 조종기 화면 크기(16:9) 창에만 영상과 OSD를 그리고, 다른 창은 그 밖에 둔다
  const [fpvScreen, setFpvScreen] = useState<ScreenRect | null>(null);
  /** 시동을 건 자리의 높이: 조종기 OSD의 H는 실제 기체처럼 이륙 지점 기준(옥상·비탈에서 떠도 0부터) */
  const takeoffAltRef = useRef(0);
  const [fpvAspect, setFpvAspectState] = useState<FpvAspect>(() =>
    localStorage.getItem("du-drone-sim.fpvAspect") === "4:3" ? "4:3" : "16:9",
  );
  const toggleFpvAspect = () =>
    setFpvAspectState((a) => {
      const n = a === "16:9" ? "4:3" : "16:9";
      safeSet("du-drone-sim.fpvAspect", n);
      return n;
    });
  const [winSize, setWinSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setWinSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  // 좁은 창: FPV 화면 옆 칸이 상태 정보를 읽기에 너무 좁은지, 그때 화면 아래에 둘 자리가 있는지
  const fpvTight = !!fpvScreen && fpvScreen.left - 2 * FPV_GAP < 180;
  const fpvBelow = fpvTight && winSize.h - (fpvScreen.top + fpvScreen.height + 30) - 12 >= 100;
  // 3D 화면은 창 전체를 채운다
  const pip = useMemo((): PipRect => {
    const W = winSize.w;
    const H = winSize.h;
    // FPV 조종기 화면이 가운데 있으면 짐벌 화면은 오른쪽 칸(미니맵 아래)으로
    if (fpvScreen && W > 0 && H > 0) {
      const side = W - (fpvScreen.left + fpvScreen.width) - 2 * FPV_GAP;
      const pw = Math.max(160, Math.min(0.3 * W, side));
      const top = miniRect ? miniRect.bottom + 8 : 0.1 * H;
      const bottom = H * 0.9;
      const ph = Math.max(100, Math.min(pw * 0.62, bottom - top));
      return [(W - FPV_GAP - pw) / W, 1 - (top + ph) / H, pw / W, ph / H];
    }
    // 스마트폰: 오른쪽 위(상태 줄 아래, 오른쪽 스틱 위)
    if (phone && W > 0 && H > 0) {
      const ph = Math.min(0.42 * H, 190);
      const pw = Math.min(ph * 1.6, 0.34 * W);
      return [(W - pw - 8) / W, 1 - (PHONE_BAR + 4 + ph) / H, pw / W, ph / H];
    }
    return pipAvoiding([0.69, 0.1, 0.3, 0.32], miniRect, { left: 0, top: 0, width: W, height: H });
  }, [miniRect, winSize, fpvScreen, phone]);
  const pipRef = useRef(pip);
  useEffect(() => {
    pipRef.current = pip;
    sceneRef.current?.setGimbalViewport(...pip);
  }, [pip]);
  useEffect(() => {
    sceneRef.current?.setGimbalShown(!gimbalHidden);
  }, [gimbalHidden]);
  const [thermal, setThermalState] = useState(false);
  /** 순찰 야간: 어두운 시가지(열화상이 아니면 식별 거리 절반) */
  const [reconNight, setReconNightState] = useState(false);
  const reconNightRef = useRef(false);
  /** 회차 연습: 꼭 나올 순찰 상황(자유 연습은 없음) */
  const reconMustRef = useRef<string[]>([]);
  /** 지금 시가지를 만든 조건(기록·재생용) */
  const reconPlaceRef = useRef<MissionLog["reconPlace"]>(undefined);
  const setReconNight = (on: boolean) => {
    reconNightRef.current = on;
    setReconNightState(on);
    simRef.current?.reconNight(on);
    sceneRef.current?.setEnvironment({ night: on, fog: 0, rain: 0, spotlight: false });
    const r = sceneRef.current?.recon;
    if (r && "setNight" in r) r.setNight(on);
  };
  const thermalRef = useRef(false);
  /** 열화상: 보조 화면(흑백)과 sim-core 판정(숲에서 잎 사이로 일부 보임)을 함께 */
  const setThermal = (on: boolean) => {
    thermalRef.current = on;
    setThermalState(on);
    sceneRef.current?.setThermal(on);
    if (searchModeRef.current) simRef.current?.searchCamera(gimbalRef.current.pitch, gimbalRef.current.zoom, on);
    if (reconModeRef.current) simRef.current?.reconCamera(gimbalRef.current.pitch, gimbalRef.current.zoom, on);
  };
  const [searchCover, setSearchCover] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const searchSeedRef = useRef(1);
  /** 수색 회차 데모가 쓰는 지도별 실종자 배치 seed(지도에 정해진 지형과 함께).
   * 데모가 날아가 내려다보는 자리에서 앞 3명이 다 보이는 배치(sim-core search.rs demo_seed 테스트가 지킨다) */
  const SEARCH_DEMO_SEEDS: Record<string, number> = {
    "search-river": 4,
    "search-tidal": 1,
    "search-coast": 13,
    "search-forest": 7,
    "search-field": 1,
  };
  /** 무작위 지형 seed(0이면 지도에 정해진 지형). 새 수색마다 실종자 자리와 함께 바꾼다 */
  const searchTerrainSeedRef = useRef(0);
  const [searchRandom, setSearchRandomState] = useState(() => localStorage.getItem(SEARCH_RANDOM_KEY) !== "0");
  const searchRandomRef = useRef(searchRandom);
  const rollSearch = () => {
    searchSeedRef.current = Math.floor(Math.random() * 1e6) + 1;
    searchTerrainSeedRef.current = searchRandomRef.current ? Math.floor(Math.random() * 1e6) + 1 : 0;
  };
  const searchTargetsKey = useRef("");
  const searchKeyRef = useRef<(code: string) => boolean>(() => false);
  // ── FPV 비행 ──
  const fpvMode = scenario === "fpv";
  const fpvModeRef = useRef(false);
  /** fpv_state()(0.1초마다), FPV가 아니면 null */
  const [fpvHud, setFpvHud] = useState<number[] | null>(null);
  const [acro, setAcroState] = useState(false);
  const acroRef = useRef(false);
  const [fpvLaps, setFpvLaps] = useState<FpvLaps | null>(null);
  const [fpvResult, setFpvResult] = useState(false);
  /** FPV 코스(난이도별 기본·내 코스), 코스 고르기 창, 편집기(편집할 코스) */
  const [fpvCourse, setFpvCourseState] = useState<FpvCourse>(
    () => findCourse(loadSelectedCourse()) ?? BUILTIN_COURSES[0],
  );
  const fpvCourseRef = useRef(fpvCourse);
  fpvCourseRef.current = fpvCourse;
  const [fpvCoursesOpen, setFpvCoursesOpen] = useState(false);
  const [fpvEditing, setFpvEditing] = useState<FpvCourse | null>(null);
  const [fpvCam, setFpvCam] = useState({ tilt: 25, fov: 100 });
  // ── 방제 실무 ──
  const sprayMode = isSprayScenario(scenario);
  const sprayModeRef = useRef(false);
  /** spray_state()(0.1초마다), 방제 모드가 아니면 null */
  const [sprayHud, setSprayHud] = useState<number[] | null>(null);
  const [sprayStats, setSprayStats] = useState<SprayStats | null>(null);
  const [sprayResult, setSprayResult] = useState(false);
  // 지금 회차의 살포 기준(회차·데모를 시작하면 정하고, 다른 연습장으로 가거나 회차 밖에서 새 작업을 하면 지운다)
  const [sprayGoal, setSprayGoal] = useState<SprayGoal | null>(null);
  /** 방제 연습장이 바뀌면 화면을 다시 그리게(site()는 모듈 값이라) */
  const [, setSiteVersion] = useState(0);
  /** 다랑이 연습장: 전선 모양(지형을 받으면 계산), 가장 가까운 전선까지 거리 */
  const wireLinesRef = useRef<{ key: unknown; lines: [number, number, number][][] }>({ key: null, lines: [] });
  const wireDistAt = (x: number, y: number, z: number) => {
    const map = site().map;
    if (!map.wires?.length) return undefined;
    const tr = searchTerrainRef.current;
    const key = `${map.id}:${tr ? tr.info.nx : 0}`;
    if (wireLinesRef.current.key !== key) {
      const ground = (gx: number, gy: number) => (tr ? heightAt(tr.info, tr.heights, gx, gy) : 0);
      wireLinesRef.current = { key, lines: wireLines(map, ground) };
    }
    let best = Infinity;
    for (const ln of wireLinesRef.current.lines)
      for (let i = 1; i < ln.length; i++) {
        const [ax, ay, az] = ln[i - 1];
        const [bx, by, bz] = ln[i];
        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        const L2 = dx * dx + dy * dy + dz * dz || 1;
        // 두 가닥: 가운데선에서 수평 직각으로 ±0.8m(sim-core WIRE_SPAN_M)
        const hl = Math.hypot(dx, dy) || 1;
        for (const s of [-0.8, 0.8]) {
          const ox = (-dy / hl) * s;
          const oy = (dx / hl) * s;
          const t = Math.min(1, Math.max(0, ((x - ax - ox) * dx + (y - ay - oy) * dy + (z - az) * dz) / L2));
          best = Math.min(best, Math.hypot(ax + ox + dx * t - x, ay + oy + dy * t - y, az + dz * t - z));
        }
      }
    return best;
  };
  const inNoSpray = (x: number, y: number) => (site().map.no_spray ?? []).some((z) => insidePoly(z.polygon, x, y));
  /** 작업 계획에 넘길 필지·제외 구역(연습장이 바뀔 때만 새로 — 미리 보기 갱신이 되풀이되지 않게) */
  // site()는 연습장마다 같은 객체라, 연습장이 바뀔 때만 다시 만든다
  const curSite = site();
  const planFieldsOfSite = useMemo(
    () => ({
      fields: curSite.map.fields.map((f) => f.polygon),
      exclude: (curSite.map.no_spray ?? []).map((z) => z.polygon),
    }),
    [curSite],
  );
  const sprayGoalRef = useRef<SprayGoal | null>(null);
  sprayGoalRef.current = sprayGoal;
  /** 살포 분석 창과 그 데이터(살포량 격자는 0.5초마다 온다) */
  const [sprayAnalysis, setSprayAnalysis] = useState(false);
  const [sprayGridData, setSprayGridData] = useState<SprayGridData | null>(null);
  /** 마지막 살포량 지도(기록을 끝낼 때 임무 기록에 넣는다) */
  const sprayGridRef = useRef<SprayGridData | null>(null);
  /** 지나온 길(0.1초마다, 과정 연습장에서만): 미니맵·살포 분석 */
  const trailRef = useRef<TrailPt[]>([]);
  const [analysisTrail, setAnalysisTrail] = useState<TrailPt[]>([]);
  /** 방제 작업 계획: 미니맵 미리 보기 줄, 자동 비행 상태(일시정지) */
  const [planPreview, setPlanPreview] = useState<PlanLine[]>([]);
  const autoRef = useRef<{ paused: boolean } | null>(null);
  const [autoState, setAutoState] = useState<{ paused: boolean } | null>(null);
  const setAuto = (v: { paused: boolean } | null) => {
    autoRef.current = v;
    setAutoState(v);
  };
  /** 방제 심화 단계 확인용: 이번 연습의 자동 비행(시작한 종류·끝까지 마침·사람 접근 대응) */
  const NO_AUTO: AutoLive = { started: null, done: false, intrusion: "none" };
  const [autoInfo, setAutoInfoState] = useState<AutoLive>(NO_AUTO);
  const autoInfoRef = useRef<AutoLive>(NO_AUTO);
  const setAutoInfo = (v: AutoLive) => {
    autoInfoRef.current = v;
    setAutoInfoState(v);
  };
  /** 배터리 교체 횟수(회차 단계 확인) */
  const [batterySwaps, setBatterySwaps] = useState(0);
  /** 지금 자동 비행의 계획(중단점에서 이어 할 때 다시 쓴다) */
  const autoPlanRef = useRef<{ lines: PlanLine[]; speed: number; height: number; kind: "auto" | "ab" } | null>(null);
  /** 약액·배터리가 모자라 남긴 중단점(몇 번째 줄의 어디) */
  const [breakPt, setBreakPt] = useState<{
    line: number;
    at: [number, number];
    reason: "liquid" | "battery";
  } | null>(null);
  /** 지금 자동 비행이 중단점을 남기고 돌아오는 비행인지 */
  const returningRef = useRef(false);
  /** 사람 접근 알림 시각(ms, performance.now), 자동 비행 시작 시각(sim s) */
  const intrusionRt = useRef({ at: 0, startT: 0 });
  /**
   * 방제 심화 상황 데모(사람 접근·약액 소진·배터리 부족·GPS 끊김): 실제 자동 비행으로 날며 상황을 일으키고,
   * 데모 조종사가 대응하는 장면(멈춤·귀환·보충·이어 하기·직접 착륙)을 잇는다. 데모를 멈추면 null
   */
  const incidentDemoRef = useRef<{
    gpsAfter?: number;
    intrusion: boolean;
    /** auto: 자동 비행 중, wait: 다음 장면을 기다리는 중, manual: GPS 끊김 뒤 직접 조종해 돌아오는 중 */
    phase: "auto" | "wait" | "manual";
    title: string;
  } | null>(null);
  /** 상황 데모의 다음 장면(렌더마다 최신 상태로 다시 묶는다) */
  const incidentStepRef = useRef<(ev: "returned" | "gps_lost" | "intruder" | "done") => void>(() => {});
  const resumeFromBreakRef = useRef<(ground?: boolean) => boolean>(() => false);
  /**
   * 상황 데모를 끝낸다(데모를 멈추거나 다른 연습·과정으로 갈 때): 남은 장면 타이머가 새 연습에 손대지 않게 하고,
   * 데모가 끊어 둔 GPS 신호를 되돌리고, 자동 비행 기록도 지운다(꺼지는 데모를 "귀환 끝"으로 보지 않게)
   */
  // ── 순찰 데모 조종사: 대본이 아니라 짐벌 카메라에 실제로 보이는 것으로 판단해 날고 보고한다 ──
  const reconPilotRef = useRef<{ pilot: ReconPilot; timer: number } | null>(null);
  const [pilotCaption, setPilotCaption] = useState<string | null>(null);
  // 수색 데모 조종사도 같은 방식(보이는 실종자만 보고)
  const searchPilotRef = useRef<{ pilot: SearchPilot; timer: number } | null>(null);
  const inspectPilotRef = useRef<{ pilot: InspectPilot; timer: number } | null>(null);
  const stopReconPilot = () => {
    // 데모가 띄운 소방헬기 알림도 함께 끝낸다(회차 연습의 헬기는 회차 준비가 정한다)
    if (heliDemoAfter.current !== undefined) {
      heliDemoAfter.current = undefined;
      resetHeli();
    }
    if (statusTimer.current) {
      clearTimeout(statusTimer.current);
      statusTimer.current = 0;
    }
    const p = reconPilotRef.current ?? searchPilotRef.current ?? inspectPilotRef.current;
    if (!p) return;
    if (searchPilotRef.current) sceneRef.current?.search?.setLastSeen(null);
    reconPilotRef.current = null;
    searchPilotRef.current = null;
    inspectPilotRef.current = null;
    clearInterval(p.timer);
    setPilotCaption(null);
  };
  const endIncidentDemo = () => {
    stopReconPilot();
    if (!incidentDemoRef.current) return;
    incidentDemoRef.current = null;
    setGpsSignal(true);
    returningRef.current = false;
    autoRef.current = null;
    setAutoState(null);
  };
  const onAutoPausedRef = useRef<() => void>(() => {});
  /** FPV·수색·순찰 비행 분석 창 */
  const [courseAnalysis, setCourseAnalysis] = useState(false);
  /** 리플레이에서 연 분석 창(기록 끝에 저장한 결과로) */
  const [rpAnalysis, setRpAnalysis] = useState(false);
  const openCourseAnalysis = () => {
    simRef.current?.searchGrid();
    simRef.current?.reconStats();
    simRef.current?.fpvLaps();
    setAnalysisTrail(trailRef.current.slice());
    setCourseAnalysis(true);
  };
  /** 수색: 본 곳 격자(미니맵) */
  const searchSeenRef = useRef<{ grid: Uint8Array; info: GridInfo } | null>(null);
  const [sprayHeat, setSprayHeat] = useState(true);
  /** 속도 연동 유량(방제 설정·회차 준비) */
  const [sprayLink, setSprayLink] = useState(false);
  /** 약량 계산 문제·작업 판단 시나리오를 이번에 모두 맞혔는지(회차 단계 확인) */
  const [sprayQuiz, setSprayQuiz] = useState({ calc: false, judge: false });
  const [sprayTool, setSprayTool] = useState<"calc" | "judge" | null>(null);
  const toggleSprayRef = useRef<() => void>(() => {});
  const setAcroRef = useRef<(on: boolean) => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new SimScene(canvas);
    const sim = new SimClient();
    const keyboard = new KeyboardSticks();
    keyboardRef.current = keyboard;
    sceneRef.current = scene;
    simRef.current = sim;
    // 짐벌 화면 자리는 장면보다 먼저 정해져 있다: 만들자마자 알려 준다(아니면 기본 자리에 그려져 조준 틀과 어긋난다)
    scene.setGimbalViewport(...pipRef.current);

    sim.onReady = (info) => {
      setAirframe({ name: info.airframeName, provisional: info.provisional });
      airframeInfoRef.current = info.airframe;
      scene.setup(info.airframe, info.motorLayout, info.refPath, info.segments);
      setCourse({ refPath: info.refPath, segments: info.segments });
      courseRef.current = { refPath: info.refPath, segments: info.segments };
      sim.setWind(windRef.current);
      // 지난번 과정으로 연다(실기시험이 기본)
      const saved = loadScenario();
      if (saved && saved !== "exam1") switchScenarioRef.current(saved);
    };
    // 코스 방향이 바뀌면 기준 경로·허용 범위를 다시 그린다
    sim.onCourse = (refPath, segments) => {
      scene.overlay?.replaceReference(refPath, segments);
      courseRef.current = { refPath, segments };
      setCourse({ refPath, segments });
      for (const done of courseWaiters.current.splice(0)) done();
    };
    sim.onDemo = (on, segments, refPath) => {
      demoRef.current = on;
      // 순찰 데모 조종사가 날던 자동 비행이 꺼짐(리셋·추락 리셋 등): 조종사도 멈춘다
      if (
        !on &&
        (reconPilotRef.current?.pilot.flying ||
          searchPilotRef.current?.pilot.flying ||
          inspectPilotRef.current?.pilot.flying)
      )
        stopReconPilot();
      setDemo(on);
      // 회차 데모 중에는 그 회차 경로만, 끝나면 시험 코스 경로로
      if (on && refPath && segments) scene.overlay?.showLesson(refPath, segments);
      else if (!refPath) scene.overlay?.clearLesson();
      // 데모 조종사가 바로 읽도록 그 자리에서도 바꾼다(화면이 늦게 그려지면 옛 구간 목록이 남는다)
      if (on) {
        demoSegsRef.current = segments ?? null;
        setDemoSegs(segments ?? null);
      } else {
        setDemoSegs(null);
        setDemoTitle(null);
        if (autoRef.current && returningRef.current) {
          // 중단점을 남기고 돌아오는 비행이 끝남: 작업은 아직
          autoRef.current = null;
          setAutoState(null);
          returningRef.current = false;
          if (incidentDemoRef.current) incidentStepRef.current("returned");
          else
            toastRef.current(
              "이착륙장에 돌아왔습니다 — 시동을 끄고 약액을 채우거나 배터리를 바꾼 뒤, 이륙해 '중단점에서 이어 하기'를 누르세요",
              "info",
            );
        } else if (autoRef.current) {
          autoRef.current = null;
          setAutoState(null);
          setAutoInfo({ ...autoInfoRef.current, done: true });
          setBreakPt(null);
          sceneRef.current?.spray?.showIntruder(null);
          toastRef.current("자동 비행을 마쳤습니다", "ok");
          incidentStepRef.current("done");
        } else if (incidentDemoRef.current) incidentStepRef.current("done");
      }
    };
    sim.onError = setError;
    // 기체를 바꾸면(FPV ↔ 방제기) 화면 모양·이름을 바꾸고 바람·GPS 설정을 다시 보낸다
    sim.onAirframe = (m) => {
      setAirframe({ name: m.airframeName, provisional: m.provisional });
      airframeFaultsRef.current = ((m.airframe as { faults?: { kind: string }[] }).faults ?? []).map((f) => f.kind);
      airframeInfoRef.current = m.airframe;
      scene.setAirframe(m.airframe, m.motorLayout);
      sim.setWind(windRef.current);
      sim.setGps(gpsRef.current);
      sim.acro(acroRef.current);
    };
    sim.onFpvLaps = setFpvLaps;
    // 수색: 본 곳 지도와 결과, 실종자 자리(새 수색마다 바뀜)
    sim.onSearchGrid = (g) => {
      const f = scene.search;
      if (!f || !g.stats) return;
      // 본 곳은 지상 관제 화면(미니맵·결과 지도)에만 그린다. 3D 땅에 칠하면 밤에 길잡이가 되어 버린다
      searchSeenRef.current = { grid: g.grid, info: g.info };
      const key = JSON.stringify(g.stats.targets.map((t) => t.pos));
      if (key !== searchTargetsKey.current) {
        searchTargetsKey.current = key;
        f.setTargets(g.stats.targets);
        // 새 수색(실종자 자리가 바뀜): 상태 보고도 새로
        setStatusAsk(null);
        statusQueue.current = [];
        setSearchStatus({});
      }
      setSearchStats(g.stats);
    };
    sim.onSearchTerrain = (g) => {
      searchTerrainRef.current = g.info ? { info: g.info, heights: g.heights } : null;
      if (g.info) {
        scene.search?.setTerrain(g.info, g.heights);
        scene.spray?.setTerrain(g.info, g.heights);
        // 원경 배경도 지형 가장자리를 이어 받아(산림 산줄기·해안 바다와 섬·강줄기)
        if (scene.search || scene.spray) scene.terrainBackdrop(g.info, g.heights);
      }
    };
    sim.onReconStats = (st) => {
      reconStatsRef.current = st;
      pendingAnswers.current.clear();
      setReconStats(st);
    };
    sim.onReconAnswer = (_poi, result) => {
      if (result === 0) sim.reconStats();
      else if (result === 2) toastRef.current("이미 답한 문항입니다 — 한 번 고른 답은 바꿀 수 없습니다", "warn");
      else toastRef.current("아직 발견 보고하지 않은 상황입니다 — 짐벌 조준점을 맞추고 F", "warn");
    };
    // 순찰 발견 보고(짐벌 조준점): 찾으면 그 상황의 보고 카드를 연다
    sim.onInspectStats = (st) => {
      setInspectStats(st);
      const old = crackRetake.current;
      crackRetake.current = null;
      const shot = old && st?.defects.find((d) => d.id === old.id);
      if (shot && (shot.dist_m !== old.dist || shot.zoom !== old.zoom)) {
        // 앞 사진에서 측정한 값은 새 사진에 맞지 않는다
        setCrackMeasured((m) => Object.fromEntries(Object.entries(m).filter(([id]) => id !== shot.id)));
        toastRef.current("새로 찍은 사진으로 바꿨습니다 — 균열 폭을 다시 측정하세요", "ok");
        speak("새 사진으로 바꿨습니다.", { mode: "interrupt" });
      } else if (shot)
        toastRef.current("앞서 찍은 사진이 더 나아 그대로 둡니다 — 더 가까이, 정면에서 줌을 올려 보고하세요", "warn");
      const f = scene.inspectSite;
      if (!f || !st) return;
      // 점검마다 고른 결함이 바뀌면 자국을 다시 그린다
      const key = st.defects.map((d) => `${d.id}:${d.width_mm}`).join(",");
      if (key !== inspectDefectsKey.current) {
        inspectDefectsKey.current = key;
        f.setDefects(st.defects);
      }
      f.setFound(
        st.defects,
        st.defects.map((d) => d.found),
      );
      f.setAim(st.aim);
    };
    sim.onInspectReport = (r) => {
      const before = inspectStatsRef.current?.defects[r];
      // 균열로 답하고 폭 등급은 아직: 다시 찍은 것이다. 사진이 바뀌었는지는 이 보고 뒤에 오는 상태로 안다
      const retake =
        !!before?.found && before.kind === "crack" && before.answers[0] != null && before.answers[1] == null;
      if (retake) crackRetake.current = { id: before.id, dist: before.dist_m, zoom: before.zoom };
      sim.inspectStats();
      if (retake) {
        setInspectCard(r);
      } else if (r >= 0) {
        toastRef.current("결함 발견! 보고 카드에 종류·폭 등급·부재를 답하세요(숫자키)", "ok");
        speak("결함 발견. 보고 카드에 답하세요.", { mode: "interrupt" });
        setInspectCard(r);
      } else if (r === -1) {
        // 오보의 까닭: 밀리는 중이었거나 GPS 음영(자세모드)에서 조준이 흔들렸는지
        const L = sim.latest;
        const v = L ? Math.hypot(L[STATE.vx], L[STATE.vy]) : 0;
        const noGps = L ? L[STATE.gpsActive] < 0.5 : false;
        const why =
          v > 0.5
            ? ` — 기체가 밀리는 중이었습니다(초속 ${v.toFixed(1)}m${noGps ? ", GPS 없음" : ""}). 멈춘 뒤 조준선이 결함 위에 머물 때 보고하세요`
            : noGps
              ? " — GPS 음영(자세모드)에서는 조준이 흔들립니다. 멈춘 것을 확인하고 보고하세요"
              : "";
        toastRef.current(`조준점 근처에 결함이 없습니다(오보)${why}`, "warn");
        speak(v > 0.5 ? "오보입니다. 밀리는 중에는 보고하지 마세요." : "그곳에는 결함이 없습니다. 오보입니다.", {
          mode: "interrupt",
        });
      } else if (r === -3)
        toastRef.current("결함은 맞지만 너무 멀거나 비스듬해 알아볼 수 없습니다 — 더 가까이, 정면에서", "warn");
      else toastRef.current("짐벌 조준선이 구조물에 닿지 않습니다 — I/K로 짐벌을 맞추세요", "warn");
    };
    sim.onReconReport = (r) => {
      if (r >= 0) {
        sim.reconStats();
        setReconCard(r);
        toastRef.current("상황 발견 — 보고 카드의 문항에 답하세요(숫자키 1~4)", "ok");
        speak("상황 발견. 현장을 보고 답하세요.", { mode: "interrupt" });
      } else if (r === -1) {
        sim.reconStats();
        toastRef.current("조준점 근처에 상황이 없습니다(오보)", "warn");
        speak("그곳에는 상황이 없습니다. 오보입니다.", { mode: "interrupt" });
      } else if (r === -3)
        toastRef.current(
          "무언가 있지만 너무 멀거나 건물에 가려 알아볼 수 없습니다 — 가까이 가거나 줌(Z)을 올리세요",
          "warn",
        );
      else toastRef.current("카메라가 땅을 보고 있지 않습니다 — 짐벌을 아래로(K 키)", "warn");
    };
    // 구조 물품 투하(P): 떨어지는 모습을 보여 주고, 땅에 닿으면 결과를 알린다
    sim.onSearchDrop = (d) => {
      if (!d) {
        toastRef.current("남은 구조 물품이 없습니다(2개)", "warn");
        return;
      }
      scene.search?.addDrop(d.from, d.at, d.fall_s);
      setTimeout(
        () => {
          sim.searchGrid();
          const m = Number.isFinite(d.dist) ? `${d.dist.toFixed(1)}m` : "";
          if (d.ok) {
            toastRef.current(`구조 물품이 실종자 ${m} 옆에 떨어졌습니다 — 전달 성공`, "ok");
            speak("구조 물품 전달 성공.", { mode: "interrupt" });
          } else
            toastRef.current(
              `구조 물품이 가장 가까운 실종자에게서 ${m} 떨어진 곳에 떨어졌습니다(5m 안이어야 전달). 바람에 밀리니 바람이 불어오는 쪽에서 떨어뜨리세요`,
              "warn",
            );
        },
        Math.max(300, d.fall_s * 1000),
      );
    };
    sim.onSearchReport = (r) => {
      sim.searchGrid();
      if (r >= 0) {
        toastRef.current(`실종자 발견! 위치를 보고했습니다 — 이어서 상태를 보고하세요(1~4)`, "ok");
        speak("실종자 발견. 위치를 보고했습니다. 상태를 보고하세요.", { mode: "interrupt" });
        // 앞 실종자 상태를 아직 보고하지 않았으면 그 뒤로 줄을 세운다
        setStatusAsk((a) => (a === null ? r : a));
        statusQueue.current = statusQueue.current.includes(r) ? statusQueue.current : [...statusQueue.current, r];
        // 데모 조종사는 짐벌 화면을 보고 상태를 고른다(카메라에 보인 자세)
        if (searchPilotRef.current)
          statusTimer.current = window.setTimeout(() => {
            statusTimer.current = 0;
            const pose = searchStatsRef.current?.targets[r]?.pose;
            if (pose !== undefined && searchPilotRef.current) answerStatus(r, pose);
          }, 1500);
      } else if (r === -3) {
        toastRef.current(
          "조금 전 본 사람이 지금은 가려 있거나 멀어서 확인할 수 없습니다 — 다시 잘 보이게(가까이) 한 뒤 보고하세요(오보 아님)",
          "info",
        );
        speak("지금은 확인할 수 없습니다. 다시 잘 보이게 하고 보고하세요.", { mode: "interrupt" });
      } else if (r === -4) {
        toastRef.current("이미 발견을 보고한 실종자입니다 — 다른 곳을 찾으세요(오보 아님)", "info");
        speak("이미 보고한 실종자입니다.", { mode: "interrupt" });
      } else if (r === -1) {
        toastRef.current("짐벌 화면에서 실종자를 확인하지 못했습니다(오보)", "warn");
        speak("화면에서 사람을 확인하지 못했습니다. 오보로 기록합니다.", { mode: "interrupt" });
      } else toastRef.current("카메라가 땅을 보고 있지 않습니다 — 짐벌을 아래로(K 키)", "warn");
    };
    sim.onSprayGrid = (g) => {
      // 저장한 과정 비행을 다시 보는 중이면 그 비행의 살포량 지도를 그대로 둔다
      if (rpLive.current.session?.mission?.sprayGrid) return;
      scene.spray?.updateHeat(g.grid, g.info, g.stats.target_rate_lpha, sprayCropTop());
      setSprayStats(g.stats);
      sprayGridRef.current = { grid: g.grid, info: g.info, stats: g.stats };
      setSprayGridData(sprayGridRef.current);
      // 살포 분석의 비행 경로도 살포량 지도와 함께(0.5초마다) 새로 읽는다
      setAnalysisTrail(trailRef.current.slice());
    };
    sim.onRecording = (on) => {
      recordingRef.current = on;
      setRecording(on);
    };
    let seenDamage = 0;
    sim.onDamage = (events) => {
      if (events.length < seenDamage) seenDamage = 0; // 리셋
      const fresh = events.slice(seenDamage);
      seenDamage = events.length;
      setDamage(events);
      if (recordingRef.current) recDamageRef.current.push(...fresh);
      const crashed = fresh.some((e) => e.kind === "crash");
      // 추락이면 함께 일어난 파손은 추락 안내 창에서 보여 주고 알림은 한 줄만
      if (crashed) toastRef.current(`추락 — ${crashCause(events) ?? "기체 파손"}`, "bad");
      else
        for (const e of fresh) {
          const t = damageToast(e);
          if (t) toastRef.current(t.text, t.tone);
        }
      if (crashed) {
        setCrashHidden(false); // 새로 추락하면 닫아 둔 안내 창을 다시 보인다
        const cause = crashCause(events) ?? "추락";
        speak(`추락했습니다. ${cause}`, { mode: "interrupt" });
        if (examRef.current) {
          toastRef.current("모의 평가 실격 — 추락", "bad");
          // 넘어지는 모습을 잠깐 보여 준 뒤 평가를 끝낸다
          setTimeout(() => {
            if (examRef.current) endExamRef.current(false);
          }, 2500);
        }
      } else {
        const strike = fresh.find((e) => e.kind === "prop_strike" || e.kind === "collision");
        if (strike) speak(damageToast(strike)!.text.split(" — ")[0], { mode: "interrupt" });
        else if (fresh.some((e) => e.kind === "hard_landing")) speak("경착륙", { mode: "interrupt" });
      }
    };
    sim.onRecorded = (r) => {
      if (discardRef.current) {
        discardRef.current = false;
        return;
      }
      // 이 비행의 코스 방향을 채점 결과에 붙인다(저장·리플레이가 같은 방향으로 다시 채점)
      r = { ...r, exam: { ...r.exam, variant: recordVariantRef.current } };
      // 모의 평가: 비행 전 기체 점검 결과를 채점 결과에 붙인다
      const pre = recordKindRef.current === "mock_exam" ? examPreRef.current : null;
      examPreRef.current = null;
      // 모의 평가: 비행 후 점검(착륙해 시동을 끈 뒤). 하지 않았으면 모두 확인하지 않은 것으로
      if (recordKindRef.current === "mock_exam") {
        const post = examPostRef.current;
        const sc = sceneRef.current;
        const steps = post?.steps ?? (sc ? walkSteps(sc.rotorCount, (i) => sc.rotorClockwise(i), "post") : []);
        const end = examEndStateRef.current;
        r = {
          ...r,
          exam: {
            ...r.exam,
            postflight: {
              ...preflightScore(
                steps,
                post?.results ?? {},
                false,
                post ? ((post.doneAt ?? performance.now()) - post.startedAt) / 1000 : 0,
                null,
              ),
              ended_airborne: !!end?.airborne,
              ended_armed: !!end?.armed,
            },
          },
        };
      }
      examPostRef.current = null;
      examEndStateRef.current = null;
      if (pre)
        r = {
          ...r,
          exam: {
            ...r.exam,
            preflight: preflightScore(
              pre.steps,
              pre.results,
              pre.armedEarly,
              ((pre.doneAt ?? performance.now()) - pre.startedAt) / 1000,
              pre.defect,
            ),
          },
        };
      // 과정 비행: 임무 장치 기록(방제는 끝날 때의 살포량 지도도)
      const mrec = missionRecRef.current;
      missionRecRef.current = null;
      // 과정을 바꾸며 기록을 끝냈으면, 지나온 길·본 곳을 지우기 전에 떠 둔 것을 쓴다
      const end = recEndRef.current;
      recEndRef.current = null;
      const g = end ? end.grid : sprayGridRef.current;
      const seen = end ? end.seen : searchSeenRef.current;
      // 과정 비행은 장치 기록이 비어 있어도(아주 짧은 비행) 시험장 채점표로 채점하지 않는다
      const mission = mrec
        ? mrec.finish({
            final: finalFor(mrec.ctx.scenario, r.course),
            trail: missionTrail(end ? end.trail : trailRef.current, mrec.startT),
            ...(mrec.ctx.scenario === "search" && seen
              ? {
                  searchSeen: {
                    info: seen.info,
                    grid: Array.from(seen.grid),
                  },
                }
              : {}),
            ...(isSprayScenario(mrec.ctx.scenario)
              ? {
                  sprayGoal: end ? end.goal : sprayGoalRef.current,
                  ...(g
                    ? { sprayGrid: { info: g.info, grid: Array.from(g.grid), targetLpha: g.stats.target_rate_lpha } }
                    : {}),
                }
              : {}),
          })
        : undefined;
      setRecorded({
        ...r,
        mission,
        startedAt: recordStartRef.current ?? new Date(),
        wind: windRef.current,
        demo: recordedDemoRef.current,
        checklist: checkRef.current,
        kind: recordKindRef.current,
        damage: recDamageRef.current,
      });
      setSaveState({ busy: false });
      scene.overlay?.showAnalyzed(
        r.data,
        r.meta.fields.length,
        r.perSample,
        rules.tolerances.position_radius_m,
        rules.tolerances.altitude_band_m,
      );
    };
    sim.init(
      `${import.meta.env.BASE_URL}airframes/generic-1jong.json`,
      RULES_JSON,
      coursePoint("H"),
      0,
      activeVariantRef.current,
    );

    keyboard.attach();
    let lastFrame = performance.now();
    let hudTimer = 0;
    let trailSprayed = 0;
    /** 리플레이에서 마지막으로 맞춘 열화상(바뀔 때만 다시 맞춘다) */
    let rpThermal = false;
    let lastSource = "";
    /** 날다가 조종기가 끊긴 시각(끊기지 않았으면 Infinity), 마지막으로 알린 시각 */
    let padLostAt = Infinity;
    let padLostSaid = -Infinity;
    // 상태 변화 안내용: 직전 시동·모드, 시동 꺼진 채 스로틀을 올린 시간
    let lastArmed: boolean | null = null;
    let lastMode = "";
    // 와류 고리 상태: 이어진 시간(s), 마지막으로 알린 시각
    let vrsHeld = 0;
    // 무선 조종기 FPV: 스로틀을 올렸는데 땅에 머문 시간(s), 마지막으로 알린 때
    let lowHeld = 0;
    let lowWarnedAt = -1e9;
    let vrsWarnedAt = -Infinity;
    // 모드 알림은 0.6초 넘게 이어질 때만(GPS로 바꾸는 순간 한두 프레임 자세모드로 보이는 것을 알리지 않게)
    let seenMode = "";
    let seenAt = 0;
    let throttleWhileOff = 0;
    const auxInput = new AuxInput();
    let sticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
    const obs = scene.scene.onBeforeRenderObservable.add(() => {
      const now = performance.now();
      const dt = (now - lastFrame) / 1000;
      lastFrame = now;

      // 입력: 키보드를 누르고 있으면 키보드 우선, 아니면 조종기
      const kb = keyboard.update(dt);
      const pad = readGamepad(padProfileRef.current, fpvModeRef.current);
      // 조종기 스위치·다이얼·버튼(리플레이 중에는 받지 않는다)
      const gp = firstGamepad();
      if (gp && !rpLive.current.session) {
        // 무선 조종기는 버튼으로 잡힌 스위치도 스위치(켜져 있는 동안 = 켬)로 본다
        const latchDefault = padProfileRef.current.kind === "functions";
        const acts = auxInput.poll(padState(gp), padAuxRef.current, dt, latchDefault);
        if (acts.length) auxActRef.current(acts);
        auxHoldRef.current(auxInput.positions(padAuxRef.current, latchDefault), dt);
      } else auxInput.reset();
      // 스마트폰 화면의 가상 스틱: 키보드·조종기를 쓰지 않을 때. 놓으면 가운데로 돌아오므로 키보드처럼 다룬다(FPV 높이 보조)
      const useTouch = touchSticks.enabled && !keyboard.active && !pad;
      const useKb = keyboard.active || !pad;
      const source = useTouch ? "화면 스틱" : useKb ? "키보드" : `조종기: ${padProfileRef.current.name}`;
      if (source !== lastSource) {
        // 날다가 조종기가 사라졌으면(키보드를 눌러 바뀐 것은 아님) 끊긴 때를 적어 둔다
        const flying = !!sim.latest && sim.latest[STATE.onGround] < 0.5;
        if (!pad && lastSource.startsWith("조종기") && flying && !demoRef.current && !rpLive.current.session)
          padLostAt = now;
        lastSource = source;
        setInputSource(source);
      }
      // 0.5초 넘게 끊겨 있을 때만 알린다(접촉 불량으로 깜빡이면 알림이 쏟아지지 않게, 10초에 한 번)
      if (pad) padLostAt = Infinity;
      else if (now - padLostAt > 500) {
        padLostAt = Infinity;
        if (now - padLostSaid > 10_000) {
          padLostSaid = now;
          toastRef.current("🎮 조종기 연결이 끊겼습니다 — 스틱을 놓은 상태로 바뀌었습니다. 키보드로 조종하세요", "bad");
          speak("조종기 연결이 끊겼습니다.", { mode: "interrupt", force: true });
        }
      }
      keyboard.mode = stickModeRef.current;
      keyboard.sensitivity = keySensRef.current;
      keyboard.fpv = fpvModeRef.current;
      // FPV 앵글 모드는 스로틀이 곧 추력(고도 유지 없음). 키보드로는 추력을 섬세히 못 맞추므로 키보드일 때만
      // 손을 떼면 높이를 유지하게 돕는다(조종기는 실제처럼)
      sim.setAltAssist(useKb && fpvModeRef.current);
      kbAssistRef.current = useKb && fpvModeRef.current;
      // 게임패드는 스로틀 스틱이 가운데로 돌아오므로 FPV에서도 가운데 = 제자리 추력(무선 조종기는 실제처럼 아래 끝 = 0)
      padCenteredRef.current = !useKb && fpvModeRef.current && padProfileRef.current.kind === "sticks";
      sim.setCenteredThrottle(padCenteredRef.current);
      keyboard.onGround = !!sim.latest && sim.latest[STATE.onGround] > 0.5;
      // 조종기 스틱 가운데 자동 맞춤: 땅에서 시동이 꺼진 채 스틱을 놓아 둔 자리를 가운데로(중립 어긋남 보정)
      if (pad?.untrimmed && sim.latest) {
        const idle = sim.latest[STATE.onGround] > 0.5 && sim.latest[STATE.armed] < 0.5;
        observeCenter(padProfileRef.current.id, pad.id, pad.untrimmed, idle, dt);
      }
      // 기능 채널 조종기(Skydroid 등)는 송신기가 이미 모드를 적용했으므로 그대로 쓴다
      sticks = useKb
        ? toFunctions(useTouch ? touchSticks.raw : kb, stickModeRef.current)
        : (pad!.sticks ?? toFunctions(pad!.raw!, stickModeRef.current));
      // 방제 자동 비행 중 스틱을 움직이면 일시정지(수동 개입) — 멈춘 동안은 조종자 스틱으로 난다
      const au = autoRef.current;
      if (
        au &&
        !au.paused &&
        !incidentDemoRef.current &&
        Math.max(Math.abs(sticks.pitch), Math.abs(sticks.roll), Math.abs(sticks.yaw)) > 0.12
      ) {
        sim.autoPause(true);
        autoRef.current = { paused: true };
        setAutoState({ paused: true });
        toastRef.current("수동 개입 — 자동 비행을 멈췄습니다. 재개하면 멈춘 자리로 돌아가 이어 갑니다", "warn");
        speak("수동 개입. 자동 비행을 멈췄습니다.", { mode: "interrupt" });
        onAutoPausedRef.current();
      }
      sim.setSticks(sticks);

      // 리플레이 중이면 기록에서 보간한 상태를, 아니면 시뮬레이터 상태를 그린다
      const live = rpLive.current;
      let s = sim.latest;
      if (live.session) {
        const r = live.session.replay;
        if (live.playing) {
          live.t = Math.min(r.t1, live.t + dt * live.speed);
          if (live.t >= r.t1) {
            live.playing = false;
            setRpPlaying(false);
          }
        }
        s = r.stateAt(live.t);
      }
      scene.sound.setLive(!live.session || live.playing);
      if (s) {
        scene.applyState(s);
        // 과정 장치 상태: 실제 비행이면 시뮬레이터에서, 리플레이면 임무 기록(같은 시각)에서
        const mlog = live.session?.mission;
        const mrow = mlog ? missionAt(mlog, live.t) : null;
        const fromLog = (...kinds: string[]) => (mlog && mrow && kinds.includes(mlog.scenario) ? mrow : null);
        const sp = live.session ? fromLog("spray", "sprayauto", "forest") : sim.latestSpray;
        const ssrRow = live.session ? fromLog("search") : null;
        const rsrRow = live.session ? fromLog("recon") : null;
        // 수색·순찰·점검 기록 끝의 세 칸은 짐벌 [기울기, 줌, 열화상]
        const gimbalRow = ssrRow ?? rsrRow ?? (live.session ? fromLog("inspect") : null);
        if (gimbalRow) {
          const n = gimbalRow.length;
          const th = gimbalRow[n - 1] > 0.5;
          scene.setGimbal(gimbalRow[n - 3], gimbalRow[n - 2]);
          if (th !== rpThermal) {
            rpThermal = th;
            scene.setThermal(th);
          }
        }
        // 기록: 과정 비행이면 장치 상태를 0.2초마다(수색·순찰은 짐벌도)
        const rec = missionRecRef.current;
        if (rec && recordingRef.current && !live.session) {
          const g = gimbalRef.current;
          const cam = [g.pitch, g.zoom, thermalRef.current ? 1 : 0];
          const row =
            sim.latestSpray ??
            sim.latestFpv ??
            (sim.latestSearch ? [...sim.latestSearch, ...cam] : null) ??
            (sim.latestRecon ? [...sim.latestRecon, ...cam] : null) ??
            // 점검은 장치 상태 줄이 없다(결과는 기록 끝에 한 번): 짐벌만
            (rec.ctx.scenario === "inspect" ? cam : null);
          if (row) rec.push(s[STATE.t], row);
        }
        // 방제: 분무 모양(그 자리 작물 높이 = 스키드 고도 - 작물 위 높이)
        if (sp)
          scene.spray?.updateMist(
            s[STATE.x],
            s[STATE.y],
            s[STATE.skidAlt],
            sp[SPRAY.flowing] > 0.5,
            sp[SPRAY.swathM],
            s[STATE.vx],
            s[STATE.vy],
            s[STATE.windX],
            s[STATE.windY],
          );
        else scene.spray?.updateMist(0, 0, 0, false, 0);
        // 수색: 조준점(화면 가운데가 닿는 땅)
        const ssr = live.session ? ssrRow : sim.latestSearch;
        if (scene.search)
          scene.search.setAim(
            ssr && ssr[SEARCH.aimOk] > 0.5 ? [ssr[SEARCH.aimX], ssr[SEARCH.aimY]] : null,
            ssr ? ssr[SEARCH.aimZ] : 0,
          );
        // 밀물: 수면 높이와 물에 뜬 사람, 걷는 사람(sim-core 지형 시각)
        if (ssr) scene.search?.setTime(ssr[SEARCH.time]);
        const rsr = live.session ? rsrRow : sim.latestRecon;
        if (scene.recon && rsr) {
          scene.recon.setAim(rsr[RECON.aimOk] > 0.5 ? [rsr[RECON.aimX], rsr[RECON.aimY]] : null);
          scene.recon.setNext(rsr[RECON.nextWp]);
          scene.recon.setTime(s[STATE.t]);
          // 기록 줄은 끝에 짐벌 값 3개가 붙는다. 예전 기록(임무 시간 없음)은 늦은 상황을 모두 보인다
          const n = live.session ? rsr.length - 3 : rsr.length;
          if ("setMissionTime" in scene.recon)
            scene.recon.setMissionTime(n > RECON.elapsed ? rsr[RECON.elapsed] : Infinity);
        }
        // FPV: 다음 게이트를 초록으로
        const fp = live.session ? fromLog("fpv") : sim.latestFpv;
        if (fp && scene.fpv) {
          scene.fpv.setNext(fp[FPV.finished] > 0.5 ? -1 : fp[FPV.next]);
          scene.fpv.animate(now / 1000);
          // 고스트: 이번 랩을 기록하고(랩을 마치면 최고 기록이면 저장), 저장된 최고 랩을 같은 랩 시간에 맞춰 보인다
          if (!live.session && !demoRef.current) ghostStep(fp, s);
          else ghostPause(fp);
        }
        if (!live.session && !demoRef.current) {
          // 와류 고리 상태: 0.3초 넘게 이어지면 알린다(같은 사건은 한 번, 6초 안에는 다시 알리지 않음)
          vrsHeld = (s[STATE.vrs] ?? 0) > 0.4 ? vrsHeld + dt : 0;
          if (vrsHeld > 0.3 && now - vrsWarnedAt > 6000) {
            vrsWarnedAt = now;
            toastRef.current(
              "와류 고리 상태(VRS) — 수직으로 너무 빨리 내려와 자기 하강풍에 갇혔습니다. 스로틀만 올리지 말고 앞이나 옆으로 빠져나가세요",
              "warn",
            );
            speak("와류 고리 상태. 앞이나 옆으로 빠져나가세요.", { mode: "interrupt" });
          }
          const armed = s[STATE.armed] > 0.5;
          const onGround = s[STATE.onGround] > 0.5;
          // 무선 조종기의 FPV는 스로틀을 한 번 내려야 이륙한다(sim-core controller require_low_throttle).
          // 스로틀을 올려 둔 채 시동을 걸거나 데모를 넘겨받으면 그 방법을 알린다
          const radioFpv = armed && onGround && fpvModeRef.current && !kbAssistRef.current && !padCenteredRef.current;
          const lowText = "시동 켜짐 — 스로틀을 맨 아래로 내린 다음 천천히 올리면 이륙합니다";
          // 스로틀을 내리기를 기다리는데 뜰 만큼 올려 두었으면 알린다(키보드에서 조종기로 바뀐 때 등)
          const th = radioFpv ? fpvThrust(sticks.throttle, false) : undefined;
          const needLow = !!th && th.pct >= th.hoverPct * 0.75; // sim-core controller.rs의 "내렸다" 기준과 같게
          lowHeld = s[STATE.waitLow] > 0.5 && th && th.pct > th.hoverPct * 1.15 ? lowHeld + dt : 0;
          const stuck = lowHeld > 0.7 && now - lowWarnedAt > 5000;
          if ((lastArmed === null && needLow) || stuck) {
            lowWarnedAt = now;
            toastRef.current(lowText, "warn");
          }
          if (lastArmed !== null && armed !== lastArmed) {
            if (s[STATE.crashed] > 0.5) {
              // 추락 알림이 따로 나간다
            } else if (needLow) {
              lowWarnedAt = now;
              toastRef.current(lowText, "warn");
            } else if (armed) toastRef.current("시동 켜짐 — 스로틀을 올리면 이륙합니다", "ok");
            else if (performance.now() - sim.lastResetAt < 1500) {
              // 처음 자리로 되돌리면 시동도 꺼진다(따로 알리지 않음)
            } else if (performance.now() - armCmdRef.current < 1500 || isCsc(sticks))
              toastRef.current("시동 꺼짐", "info");
            else if (sticks.throttle < -0.8)
              toastRef.current("시동 꺼짐 — 스로틀을 2초 동안 최저로 내렸습니다", "info");
            else toastRef.current("시동 꺼짐 — 15초 동안 이륙하지 않아 자동으로 꺼졌습니다", "warn");
          }
          lastArmed = armed;
          // GPS를 골랐는데 위치가 확정된 채 GPS가 꺼져 있으면: 1종 데모가 정상접근 및 착륙을 자세모드로 하는 중
          const mode = gpsRef.current
            ? s[STATE.gpsActive] > 0.5
              ? "gps"
              : s[STATE.gpsFix] > 0 && s[STATE.gpsSignal] > 0.5
                ? "atti-demo"
                : "gps-none"
            : "atti";
          const nowMs = performance.now();
          if (mode !== seenMode) {
            seenMode = mode;
            seenAt = nowMs;
          }
          const stable = nowMs - seenAt >= 600;
          if (lastMode && stable && mode !== lastMode) {
            if (mode === "gps") toastRef.current("GPS 모드 — 스틱을 놓으면 그 자리에 멈춥니다", "ok");
            else if (mode === "atti-demo")
              toastRef.current("GPS를 골랐지만 아직 자세모드(ATTI)로 동작합니다 — 잠시 기다리세요", "info");
            else if (mode === "gps-none")
              toastRef.current(
                s[STATE.gpsSignal] > 0.5
                  ? "GPS 위치 계산 중 — 확정될 때까지 자세모드(ATTI)로 동작합니다"
                  : "GPS 신호 없음 — 자세모드(ATTI)로 동작합니다",
                "bad",
              );
            else toastRef.current("자세모드(ATTI) — 스틱을 놓아도 바람에 밀립니다", "warn");
          }
          if (!lastMode || stable) lastMode = mode;
          // 시동이 꺼진 채 스로틀만 올리고 있으면 시동 방법을 알려 준다
          throttleWhileOff = !armed && onGround && sticks.throttle > 0.2 ? throttleWhileOff + dt : 0;
          if (throttleWhileOff > 0.8) {
            throttleWhileOff = -1e9;
            setDisarmedHint(true);
          }
          if (armed) setDisarmedHint(false);
        } else lastArmed = null;
        hudTimer += dt;
        if (hudTimer > 0.1) {
          hudTimer = 0;
          setHud(hudFrom(s));
          // 지나온 길(과정 연습장): 살포 중인지, 운용 기준을 벗어났는지도 함께
          if (
            !live.session &&
            (sprayModeRef.current ||
              fpvModeRef.current ||
              searchModeRef.current ||
              reconModeRef.current ||
              inspectModeRef.current)
          ) {
            const tr = trailRef.current;
            const x = s[STATE.x];
            const y = s[STATE.y];
            let on = false;
            let warn: string | undefined;
            if (sp) {
              const sprayed = sp[SPRAY.sprayedL];
              // 살포 지도를 지우면(새 작업) 길도 처음부터
              if (sprayed + 1e-6 < trailSprayed) tr.length = 0;
              trailSprayed = sprayed;
              on = sp[SPRAY.flowing] > 0.5;
              if (on && s[STATE.onGround] < 0.5) {
                const w = sprayWarnings(
                  Array.from(sp),
                  Math.hypot(s[STATE.vx], s[STATE.vy]),
                  Math.hypot(s[STATE.windX], s[STATE.windY]),
                  inSiteField(x, y),
                  pilotDist(x, y),
                  { noSpray: inNoSpray(x, y) },
                ).find((k) => k.key !== "empty");
                warn = w?.key;
              }
            }
            const last = tr[tr.length - 1];
            if (!last || Math.hypot(x - last.x, y - last.y) > 0.05 || on !== !!last.on) {
              // 시간 그래프용 값: 수색은 본 면적(%), 순찰은 배터리(%)
              const sv = sim.latestSearch?.[SEARCH.coverage];
              const rv = sim.latestRecon?.[RECON.battery];
              const v = sv !== undefined ? sv * 100 : rv;
              tr.push({ x, y, t: s[STATE.t], on, warn, v });
              if (tr.length > 60_000) tr.splice(0, 10_000);
            }
          }
          // 리플레이 중이면 기록한 상태로 같은 상태 정보를 보여 준다(짐벌 세 칸은 뺀다)
          setSprayHud(sp ? Array.from(sp) : null);
          setFpvHud(fp ? Array.from(fp) : null);
          setSearchHud(ssr ? Array.from(ssr).slice(0, live.session ? -3 : undefined) : null);
          setReconHud(rsr ? Array.from(rsr).slice(0, live.session ? -3 : undefined) : null);
          if (live.session) setRpT(live.t);
        }
      }
    });

    // 스마트폰: 3D 화면을 두 손가락으로 벌리고 오므려 확대·축소
    let pinch = 0;
    const span = (e: TouchEvent) =>
      Math.hypot(
        e.targetTouches[0].clientX - e.targetTouches[1].clientX,
        e.targetTouches[0].clientY - e.targetTouches[1].clientY,
      );
    const onTouch = (e: TouchEvent) => {
      if (e.targetTouches.length !== 2) {
        pinch = 0;
        return;
      }
      const d = span(e);
      if (pinch > 0 && d > 0) scene.zoom(d / pinch, true);
      pinch = d;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      scene.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    const onKey = (e: KeyboardEvent) => {
      const live = rpLive.current;
      if (live.session && !(e.target instanceof HTMLInputElement)) {
        const r = live.session.replay;
        const seekBy = (d: number) => {
          live.t = Math.min(r.t1, Math.max(r.t0, live.t + d));
          setRpT(live.t);
        };
        if (e.code === "Escape") {
          closeReplayRef.current();
          // 뒤이은 Esc 처리(맨 위 창 닫기)까지 가면 결과 창도 닫혀 이 비행을 다시 볼 수 없다
          e.stopImmediatePropagation();
          e.preventDefault();
        }
        if (e.code === "Space") {
          e.preventDefault();
          live.playing = !live.playing;
          if (live.playing && live.t >= r.t1) live.t = r.t0;
          setRpPlaying(live.playing);
        } else if (e.code === "ArrowLeft") seekBy(-5);
        else if (e.code === "ArrowRight") seekBy(5);
        else if (e.code === "Comma") seekBy(-1 / 50);
        else if (e.code === "Period") seekBy(1 / 50);
      }
      const typing = isTyping(e.target, e.code);
      if (spotRef.current && !typing && e.code !== "KeyM" && e.code !== "Escape") return;
      if (
        !live.session &&
        !typing &&
        !e.repeat &&
        (searchModeRef.current || reconModeRef.current || inspectModeRef.current) &&
        searchKeyRef.current(e.code)
      ) {
        e.preventDefault();
        return;
      }
      if (!live.session && !typing && !e.repeat) {
        // 모의 평가 시작 확인 창이 떠 있는 동안에는 시동을 걸지 않는다(점검부터)
        if (e.code === "KeyE") {
          if (!document.querySelector('[role="dialog"][aria-label="모의 평가 시작"]')) toggleArmRef.current();
        } else if (e.code === "KeyG") {
          if (fpvModeRef.current) setAcroRef.current(!acroRef.current);
          else setGps((g) => !g);
        } else if (e.code === "KeyF") toggleSprayRef.current();
      }
      if (!typing && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === "KeyM") setMenuFolded((v) => !v);
      // R: 기준 경로, T: 허용 범위 (비행·리플레이 모두, 모의 평가 중에는 막힘)
      if (!typing && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && (e.code === "KeyR" || e.code === "KeyT")) {
        togglePathRef.current(e.code === "KeyR" ? "refLine" : "zones");
      }
      if (e.code === "Equal" || e.code === "NumpadAdd") scene.zoom(1.1);
      if (e.code === "Minus" || e.code === "NumpadSubtract") scene.zoom(1 / 1.1);
    };
    const onResize = () => scene.resize();
    // 다른 탭·앱으로 가면 그리기 루프가 멈춰 마지막 스틱 값이 물리(Worker)에 남는다: 가운데로 놓고 간다.
    // FPV는 가운데가 곧 추력이라 높이를 유지하게 함께 돕는다(돌아오면 루프가 실제 입력으로 되돌린다)
    const onHide = () => {
      if (!document.hidden) return;
      keyboard.release();
      touchSticks.release();
      sim.setAltAssist(fpvModeRef.current);
      // 땅에서는 스로틀을 올리지 않는다(아래 끝에 둔 스로틀을 가운데로 보내면 '올렸다'로 보고 곧 시동이 꺼진다)
      const ground = !!sim.latest && sim.latest[STATE.onGround] > 0.5;
      sim.setSticks({ throttle: ground ? Math.min(sticks.throttle, 0) : 0, yaw: 0, pitch: 0, roll: 0 });
    };
    document.addEventListener("visibilitychange", onHide);
    // 마우스로 슬라이더를 옮기거나 날면서 목록에서 고른 뒤에는 포커스를 풀어, 조종 키가 다시 기체로 가게 한다
    const unfocus = (e: Event) => {
      // 라디오·슬라이더는 글자(label)를 눌러도 그 칸으로 포커스가 간다
      const el = e.target instanceof Element ? e.target : null;
      const t = el?.closest("label")?.control ?? el;
      const flying = !!sim.latest && sim.latest[STATE.onGround] < 0.5;
      // 키보드로 고른 것(detail 0)은 그대로 둔다
      const byPointer = e.type === "pointerup" || (e.type === "click" && (e as MouseEvent).detail > 0);
      if (t instanceof HTMLInputElement && byPointer && (t.type === "range" || t.type === "radio"))
        setTimeout(() => t.blur());
      else if (t instanceof HTMLSelectElement && e.type === "change" && flying) t.blur();
    };
    window.addEventListener("pointerup", unfocus);
    window.addEventListener("click", unfocus);
    window.addEventListener("change", unfocus);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    for (const t of ["touchstart", "touchmove", "touchend"] as const)
      canvas.addEventListener(t, onTouch, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    scene.run();

    return () => {
      scene.scene.onBeforeRenderObservable.remove(obs);
      canvas.removeEventListener("wheel", onWheel);
      for (const t of ["touchstart", "touchmove", "touchend"] as const) canvas.removeEventListener(t, onTouch);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pointerup", unfocus);
      window.removeEventListener("click", unfocus);
      window.removeEventListener("change", unfocus);
      keyboard.detach();
      sim.dispose();
      scene.dispose();
    };
  }, []);

  useEffect(() => void safeSet("keySensitivity", keySens), [keySens]);
  useEffect(() => {
    safeSet(SOUND_KEY, sound);
    sceneRef.current?.sound.setEnabled(sound !== "off");
    if (sound !== "off") sceneRef.current?.sound.setVolume(SOUND_LEVELS[sound]);
  }, [sound]);
  useEffect(() => sceneRef.current?.setView(view), [view]);
  useEffect(() => {
    if (sceneRef.current) sceneRef.current.covered = builderOpen;
  }, [builderOpen]);
  useEffect(() => simRef.current?.setGps(gps), [gps]);
  useEffect(() => simRef.current?.setWind(wind), [wind]);
  useEffect(() => simRef.current?.rtk(rtk), [rtk]);
  useEffect(() => simRef.current?.gpsSignal(gpsSignal), [gpsSignal]);
  // 점검표 기본값: 로그인 이름·기체 이름
  useEffect(() => {
    setCheck((c) => ({
      ...c,
      inspector: c.inspector || account.profile?.display_name || "",
      airframe: c.airframe || airframe?.name || "",
    }));
  }, [account.profile?.display_name, airframe?.name]);
  // 모의 평가 중에는 실전처럼 보조 표시를 끈다(사용자 설정은 그대로 둔다)
  // 스마트폰: 글 창(상태 정보·도움말)은 위쪽 상태 줄이 대신하고, 미니맵은 🗺 단추로 켤 때만
  const shown = useMemo(() => {
    const pc = exam ? EXAM_LIKE : display;
    return phone ? { ...pc, hud: false, help: false, minimap: phoneMap && !exam } : pc;
  }, [exam, display, phone, phoneMap]);
  const hudRef = useRef(hud);
  hudRef.current = hud;
  /** 순찰 데모 조종사로 데모를 시작한다(옥상 이착륙장에서 이륙 → 순찰 → 보이면 보고·답 → 귀환) */
  const startReconPilot = (title: string, o: ReconPilotOptions) => {
    const sim = simRef.current;
    if (!sim) return;
    stopReconPilot();
    if (demoRef.current) sim.demo(false);
    sim.orbit(false);
    const map = reconMapRef.current;
    setReconCard(null);
    sim.reset(map.start);
    setDemoTitle(title);
    if (o.thermal !== thermalRef.current) setThermal(o.thermal);
    let lastMissionT = 0;
    const pilot = new ReconPilot(
      map,
      {
        fly: (ops) => simRef.current?.autoStart(JSON.stringify(ops)),
        answer: (poi, q, c) => simRef.current?.reconAnswer(poi, q, c),
        caption: (t, sp) => {
          setPilotCaption(t);
          if (sp) speak(t, { mode: "queue" });
        },
        finish: (t) => {
          // 측정용 한 줄 기록: 조종사 기록 + 판정(찾음/일어남·합격)과 상황마다 결과(조종사는 받지 않는 값)
          const st = reconStatsRef.current;
          const plog = pilot.log({ stats: pilotView(st), missionT: lastMissionT });
          console.info(`[recon-demo] ${JSON.stringify(reconDemoLog(map, st, plog, maxAlt))}`);
          stopReconPilot();
          simRef.current?.demo(false);
          toastRef.current(t, "ok");
          speak(t, { mode: "queue" });
          simRef.current?.reconStats();
          setReconPanel("result");
        },
      },
      // 측정용 수동 시험이 옛/새 전략을 고를 수 있다(없으면 새 전략)
      { ...o, strategy: o.strategy ?? strategyFrom(localStorage.getItem(RECON_STRATEGY_KEY)) },
    );
    let lastStats = -1;
    let maxAlt = 0;
    const t0 = performance.now();
    const timer = window.setInterval(() => {
      const h = hudRef.current;
      const now = (performance.now() - t0) / 1000;
      // 지금 보이는 상황(visible)을 자주 받는다
      if (now - lastStats > 0.4) {
        lastStats = now;
        simRef.current?.reconStats();
      }
      // 리셋한 자리(옥상)가 화면 값에 들어올 때까지 잠깐 기다린다
      if (!h || now < 0.8) return;
      const segs = demoSegsRef.current;
      const seg = demoSegLabel(segs);
      const rsr = simRef.current?.latestRecon;
      lastMissionT = rsr && rsr.length > RECON.elapsed ? rsr[RECON.elapsed] : 0;
      // 이륙 1분 뒤부터 가장 높이 오른 높이(측정: 고층 옆에서 높이가 치솟지 않았는지)
      if (lastMissionT > 60) maxAlt = Math.max(maxAlt, h.alt);
      pilot.tick({
        pos: [h.x, h.y, h.alt],
        heading: h.heading,
        onGround: h.onGround,
        crashed: h.crashed,
        seg,
        segs,
        stats: pilotView(reconStatsRef.current),
        card: reconCardRef.current,
        missionT: lastMissionT,
        now,
      });
    }, 200);
    reconPilotRef.current = { pilot, timer };
  };

  /** 현장지휘소에 상태를 보고한다(맞았는지는 결과·회차 확인에서) */
  const answerStatus = (target: number, pose: number) => {
    setSearchStatus((m) => ({ ...m, [target]: pose }));
    // 다음 묻는 실종자(줄 선 차례)
    statusQueue.current = statusQueue.current.filter((k) => k !== target);
    setStatusAsk(statusQueue.current[0] ?? null);
    // 위치는 그 사람을 보고한 조준점으로(SOP 325: 누가·어디·상태)
    const aim = searchStatsRef.current?.reports.filter((r) => r.target === target).pop()?.aim;
    const where = aim ? `, 위치 ${fromStart(searchMapRef.current.start, aim)}` : "";
    const t = `현장지휘소, 여기는 드론 1. 구조대상자 1명 발견${where}, 상태 ${POSE_STATUS[pose]}.`;
    toastRef.current(`📻 ${t}`, "info");
    // 무전 보고는 지금 말하는 것 바로 다음에(뒤에 쌓인 데모 안내보다 먼저)
    speak(t, { mode: "next" });
  };
  /** 점검 데모 조종사로 데모를 시작한다(출발점에서 이륙 → 점검 계획대로 훑기 → 보이는 결함만 보고·답 → 귀환) */
  const startInspectPilot = (title: string, o: InspectPilotOptions) => {
    const sim = simRef.current;
    if (!sim) return;
    stopReconPilot();
    if (demoRef.current) sim.demo(false);
    const map = INSPECT_SITES[inspectSiteRef.current];
    sim.reset(map.start);
    setDemoTitle(title);
    setInspectCard(null);
    const pilot = new InspectPilot(
      map,
      {
        fly: (ops) => simRef.current?.autoStart(JSON.stringify(ops)),
        report: () => simRef.current?.inspectReport(),
        answer: (k, q, c) => simRef.current?.inspectAnswer(k, q, c),
        swapBattery: () => simRef.current?.inspectSwapBattery(),
        caption: (t, sp) => {
          setPilotCaption(t);
          if (sp) speak(t, { mode: "queue" });
        },
        finish: (t) => {
          stopReconPilot();
          simRef.current?.demo(false);
          toastRef.current(t, "ok");
          speak(t, { mode: "queue" });
          simRef.current?.inspectStats();
          setInspectResult(true);
        },
      },
      o,
    );
    const t0 = performance.now();
    const timer = window.setInterval(() => {
      const h = hudRef.current;
      const now = (performance.now() - t0) / 1000;
      if (!h || now < 0.8) return;
      const segs = demoSegsRef.current;
      const seg = demoSegLabel(segs);
      pilot.tick({
        pos: [h.x, h.y, h.alt],
        heading: h.heading,
        onGround: h.onGround,
        crashed: h.crashed,
        seg,
        segs,
        stats: inspectStatsRef.current,
        speed: Math.hypot(simRef.current?.latest?.[STATE.vx] ?? 0, simRef.current?.latest?.[STATE.vy] ?? 0),
        gps: (simRef.current?.latest?.[STATE.gpsActive] ?? 1) > 0.5,
        now,
      });
    }, 200);
    inspectPilotRef.current = { pilot, timer };
  };
  /** 수색 데모 조종사로 데모를 시작한다(출발점에서 이륙 → 탐색 → 카메라에 보이는 실종자만 다가가 보고(·투하) → 귀환) */
  const startSearchPilot = (title: string, o: SearchPilotOptions) => {
    const sim = simRef.current;
    if (!sim) return;
    stopReconPilot();
    if (demoRef.current) sim.demo(false);
    const map = searchMapRef.current;
    sim.reset(map.start);
    setDemoTitle(title);
    if (o.thermal !== thermalRef.current) setThermal(o.thermal);
    sceneRef.current?.search?.setLastSeen(o.lastSeen ?? null, o.lastSeenR ?? 0);
    if (o.lastSeen)
      toastRef.current(
        `신고자 진술: 주황 원 안(반경 약 ${Math.round(o.lastSeenR ?? 0)}m) 어딘가에서 마지막으로 봤다고 합니다 — 정확한 자리는 모릅니다`,
        "info",
      );
    const pilot = new SearchPilot(
      map,
      {
        fly: (ops) => simRef.current?.autoStart(JSON.stringify(ops)),
        caption: (t, sp) => {
          setPilotCaption(t);
          if (sp) speak(t, { mode: "queue" });
        },
        finish: (t) => {
          stopReconPilot();
          simRef.current?.demo(false);
          toastRef.current(t, "ok");
          speak(t, { mode: "queue" });
          simRef.current?.searchGrid();
        },
      },
      o,
    );
    let lastStats = -1;
    const t0 = performance.now();
    const timer = window.setInterval(() => {
      const h = hudRef.current;
      const now = (performance.now() - t0) / 1000;
      // 지금 보이는 실종자(visible)를 자주 받는다
      if (now - lastStats > 0.4) {
        lastStats = now;
        simRef.current?.searchGrid();
      }
      if (!h || now < 0.8) return;
      const segs = demoSegsRef.current;
      const seg = demoSegLabel(segs);
      pilot.tick({
        pos: [h.x, h.y, h.alt],
        heading: h.heading,
        onGround: h.onGround,
        crashed: h.crashed,
        seg,
        segs,
        stats: searchStatsRef.current,
        now,
        time: simRef.current?.latestSearch?.[SEARCH.time] ?? 0,
        heli: heliRef.current.phase === "pending" ? "pending" : heliRef.current.clear ? "clear" : null,
      });
    }, 200);
    searchPilotRef.current = { pilot, timer };
  };

  // ── 수색: 이륙해 정해진 시간을 날면 소방헬기가 들어온다 → 제한 시간 안에 착륙(피양), 내린 뒤 20초면 지나간다 ──
  useEffect(() => {
    if (!hud || !searchMode || rp) return;
    const after = lesson?.week.setup.heli_after_s ?? (searchPilotRef.current ? heliDemoAfter.current : undefined);
    if (after === undefined) return;
    const h = heliRef.current;
    const now = performance.now() / 1000;
    if (h.phase === "none") {
      if (hud.onGround) return;
      if (h.since < 0) h.since = now;
      if (now - h.since >= after) {
        h.phase = "pending";
        h.at = now;
        setHeli("pending");
        toastRef.current(
          `🚁 소방헬기 진입! 수색을 멈추고 ${HELI_YIELD_S}초 안에 안전한 곳에 착륙해 비켜 주세요`,
          "bad",
        );
        speak("소방헬기 진입. 즉시 착륙해 비켜 주세요.", { mode: "interrupt", force: true });
      }
      return;
    }
    if (h.phase === "pending") {
      if (hud.onGround) {
        h.phase = "ok";
        h.landedAt = now;
        setHeli("ok");
        toastRef.current("피양 완료 — 헬기가 지나갈 때까지 내린 채로 기다리세요", "ok");
        speak("피양 완료. 헬기가 지나갈 때까지 기다리세요.", { mode: "interrupt" });
      } else if (now - h.at > HELI_YIELD_S) {
        h.phase = "late";
        setHeli("late");
        toastRef.current("피양이 늦었습니다 — 헬기가 들어오면 하던 일을 멈추고 바로 내립니다", "bad");
      }
      return;
    }
    if (h.landedAt < 0 && hud.onGround) h.landedAt = now;
    if (!h.clear && h.landedAt >= 0 && now - h.landedAt > 20) {
      h.clear = true;
      toastRef.current("🚁 헬기가 지나갔습니다 — 다시 이륙해 수색을 이어 가세요", "info");
      speak("헬기가 지나갔습니다. 다시 이륙해 수색을 이어 가세요.", { mode: "queue" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.t]);

  // 점검 보고 카드: 문항에 모두 답하면 1.5초 뒤 닫는다
  const inspectCardDone = inspectCard !== null && !!inspectStats?.defects[inspectCard]?.answers.every((a) => a != null);
  useEffect(() => {
    if (!inspectCardDone) return;
    const id = window.setTimeout(() => setInspectCard(null), 1500);
    return () => clearTimeout(id);
  }, [inspectCardDone]);

  // ── 시설물 점검: 결과·지금 보이는 결함·조준점을 자주 받는다 ──
  useEffect(() => {
    if (!inspectMode) return;
    const id = setInterval(() => simRef.current?.inspectStats(), 300);
    return () => clearInterval(id);
  }, [inspectMode]);

  // ── 방제: 살포량 지도는 0.5초마다 받아 그리고, 운용 기준을 벗어나면 화면·음성으로 알린다 ──
  useEffect(() => {
    if (!sprayMode) return;
    const id = setInterval(() => simRef.current?.sprayGrid(), 500);
    return () => clearInterval(id);
  }, [sprayMode]);
  useEffect(() => sceneRef.current?.spray?.setHeatVisible(sprayHeat), [sprayHeat, sprayMode]);
  // 풍속 경고는 순간 돌풍이 아니라 평균 바람(약 10초)으로 — sim-core 기록(wind_avg)과 같은 기준
  const windAvgRef = useRef({ x: 0, y: 0, t: -1 });
  if (hud) {
    const wa = windAvgRef.current;
    const dt = wa.t < 0 || hud.t < wa.t ? 1 : Math.min(1, (hud.t - wa.t) / 10);
    if (wa.t !== hud.t) {
      wa.x += (hud.windX - wa.x) * dt;
      wa.y += (hud.windY - wa.y) * dt;
      wa.t = hud.t;
    }
  }
  const sprayWarn =
    sprayHud && hud && !hud.crashed
      ? sprayWarnings(
          sprayHud,
          hud.speed,
          Math.hypot(windAvgRef.current.x, windAvgRef.current.y),
          inSiteField(hud.x, hud.y),
          pilotDist(hud.x, hud.y),
          {
            noSpray: inNoSpray(hud.x, hud.y),
            wireDist: hud.onGround ? undefined : wireDistAt(hud.x, hud.y, hud.alt + 0.5),
            overZone: hud.onGround ? undefined : overflyZoneAt(hud.x, hud.y),
            climb: hud.vz,
          },
        )[0]
      : undefined;
  const sprayWarnRt = useRef({ last: -1e9, said: {} as Record<string, number> });
  useEffect(() => {
    // 리플레이는 그때의 경고를 글로만 보여 준다(말·펌프 끄기 없음)
    if (!sprayWarn || rp) return;
    // 약액이 떨어지면 펌프를 끈다(실기체처럼). 경고는 한 번만 나온다
    if (sprayWarn.key === "empty") simRef.current?.spraySwitch(false);
    // 자동 비행이 약액 소진으로 돌아오는 중이면 따로 말하지 않는다(귀환 안내와 겹치지 않게)
    if (sprayWarn.key === "empty" && (returningRef.current || autoInfoRef.current.broke === "liquid")) return;
    const now = performance.now();
    const r = sprayWarnRt.current;
    // 말이 겹치지 않게 4초에 하나, 같은 경고는 10초에 한 번
    if (now - r.last < 4000 || now - (r.said[sprayWarn.key] ?? -1e9) < 10_000) return;
    r.last = now;
    r.said[sprayWarn.key] = now;
    speak(sprayWarn.say, { mode: "interrupt" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sprayWarn?.key, hud?.t]);
  // 순찰: 결과를 1초마다, 배터리 경고(귀환 기준 +10%, 기준), 출발점에 착륙하면 결과
  useEffect(() => {
    if (!reconMode) return;
    const id = setInterval(() => simRef.current?.reconStats(), 1000);
    return () => clearInterval(id);
  }, [reconMode]);
  const reconBattery = Math.floor(reconHud?.[RECON.battery] ?? 100);
  // 늦게 일어나는 순찰 상황: 일어나는 순간 112 신고가 들어온다(실제 경찰 드론처럼). 위치는 출발점에서 본 대략의 방향·거리만
  const reconLateSaid = useRef<{ map: string; ids: Set<string>; lastT: number }>({
    map: "",
    ids: new Set(),
    lastT: 0,
  });
  const reconElapsed = reconHud && reconHud.length > RECON.elapsed ? reconHud[RECON.elapsed] : -1;
  useEffect(() => {
    if (!reconMode || rp || reconElapsed < 0) return;
    const m = reconMapRef.current;
    const said = reconLateSaid.current;
    // 새 지도이거나 임무 시간이 되돌아갔으면(리셋·같은 지도로 다시) 처음부터 다시 알린다
    if (said.map !== m.id || reconElapsed < said.lastT - 1) {
      said.map = m.id;
      said.ids = new Set();
    }
    said.lastT = reconElapsed;
    for (const p of m.pois) {
      if (!(p.t_start && p.t_start > 0) || reconElapsed < p.t_start || said.ids.has(p.id)) continue;
      said.ids.add(p.id);
      // 이미 지난 상황(리셋 등으로 시간이 앞서 있음)은 알리지 않는다
      if (reconElapsed - p.t_start > 5) continue;
      const dx = p.pos[0] - m.start[0];
      const dy = p.pos[1] - m.start[1];
      const dirs = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
      const dir = dirs[Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) / 45) % 8];
      const dist = Math.max(50, Math.round(Math.hypot(dx, dy) / 50) * 50);
      const what = p.report ? `“${p.report}”` : "현장 확인 요청";
      const t = `📻 112 신고 접수 — 출발점에서 ${dir}쪽 약 ${dist}m 부근: ${what}`;
      toastRef.current(t, "info");
      speak(
        `112 신고 접수. 출발점에서 ${dir}쪽 약 ${dist}미터 부근. ${p.report ? `${p.report}는 신고입니다.` : "현장을 확인하세요."}`,
        {
          mode: "next",
          keep: true,
        },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconMode, rp, Math.floor(reconElapsed)]);
  // FPV 시점(수색·순찰·FPV): 다른 창을 피한 가장 큰 16:9 자리에 조종기 화면을 둔다(1종 시험은 전체 화면)
  // 스마트폰은 화면이 작아 액자 없이 전체 화면으로
  const framedFpv =
    !phone && view === "fpv" && (fpvMode || searchMode || reconMode || inspectMode) && !rp && spotPoi === null;
  useEffect(() => {
    if (!framedFpv) {
      setFpvScreen(null);
      return;
    }
    let last = "";
    const calc = () => {
      const r = fpvScreenRect(winSize.w, winSize.h, fpvAspect);
      const key = `${r.left},${r.top},${r.width},${r.height}`;
      if (key === last) return;
      last = key;
      setFpvScreen(r);
    };
    calc();
    const id = setInterval(calc, 1000);
    return () => clearInterval(id);
  }, [framedFpv, winSize, fpvAspect]);
  useEffect(() => {
    sceneRef.current?.setFpvScreen(fpvScreen, winSize.w, winSize.h);
  }, [fpvScreen, winSize]);
  useEffect(() => {
    if (!reconMode || rp) return;
    const reserve = reconMapRef.current.reserve_pct;
    if (reconBattery < reserve && batteryWarned.current < 2) {
      batteryWarned.current = 2;
      toastRef.current(`배터리 ${reserve}% 아래 — 지금 바로 귀환해 착륙하세요`, "bad");
      speak(`배터리 ${reserve}퍼센트 아래입니다. 지금 바로 귀환하세요.`, { mode: "interrupt" });
    } else if (reconBattery < reserve + 10 && batteryWarned.current < 1) {
      batteryWarned.current = 1;
      toastRef.current(`배터리 ${reconBattery}% — 귀환을 준비하세요`, "warn");
      speak("배터리가 얼마 남지 않았습니다. 귀환을 준비하세요.", { mode: "next" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconBattery]);
  // 방제: 배터리 경고(귀환 기준 +10%, 기준) — 자동 비행이 아니거나 일시정지 중이어도(직접 조종 중) 알린다
  const sprayBattery = Math.floor(sprayHud?.[SPRAY.batteryPct] ?? -1);
  const sprayReserve = sprayHud?.[SPRAY.reservePct] ?? 30;
  const sprayBattWarned = useRef(0);
  useEffect(() => {
    if (!sprayMode || rp || sprayBattery < 0 || !hud || hud.onGround) {
      if (sprayBattery >= sprayReserve + 10) sprayBattWarned.current = 0; // 새 배터리
      return;
    }
    // 자동 비행 중(멈추지 않음)이면 귀환 기준에서 기체가 알아서 돌아오므로 따로 말하지 않는다
    if (autoRef.current && !autoRef.current.paused) return;
    if (sprayBattery < sprayReserve && sprayBattWarned.current < 2) {
      sprayBattWarned.current = 2;
      toastRef.current(`배터리 ${sprayReserve}% 아래 — 지금 바로 돌아와 착륙하세요`, "bad");
      speak(`배터리 ${sprayReserve}퍼센트 아래입니다. 지금 바로 돌아와 착륙하세요.`, { mode: "interrupt" });
    } else if (sprayBattery < sprayReserve + 10 && sprayBattWarned.current < 1) {
      sprayBattWarned.current = 1;
      toastRef.current(`배터리 ${sprayBattery}% — 귀환을 준비하세요`, "warn");
      speak("배터리가 얼마 남지 않았습니다. 귀환을 준비하세요.", { mode: "next" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sprayBattery, hud?.onGround]);
  // 수색: 배터리 경고(귀환 기준 +10%, 기준) — 순찰과 같은 방식
  const searchBattery = Math.floor(searchHud?.[SEARCH.battery] ?? 100);
  const searchReserve = searchHud?.[SEARCH.reservePct] ?? 25;
  const searchBattWarned = useRef(0);
  /** 이번 수색에서 귀환 기준 아래로 날았는지(새 수색에서 지움) */
  const searchBelowRef = useRef(false);
  if (searchMode && !rp && !demo && searchHud && searchHud.length > SEARCH.battery && hud && !hud.onGround)
    if (searchHud[SEARCH.battery] < (searchHud[SEARCH.reservePct] ?? 25)) searchBelowRef.current = true;
  useEffect(() => {
    if (!searchMode || rp || !searchHud || searchHud.length <= SEARCH.battery) return;
    if (searchBattery >= searchReserve + 10)
      searchBattWarned.current = 0; // 새 배터리
    else if (searchBattery < searchReserve && searchBattWarned.current < 2) {
      searchBattWarned.current = 2;
      toastRef.current(`배터리 ${searchReserve}% 아래 — 지금 바로 귀환해 착륙하세요`, "bad");
      speak(`배터리 ${searchReserve}퍼센트 아래입니다. 지금 바로 귀환하세요.`, { mode: "interrupt" });
    } else if (searchBattery < searchReserve + 10 && searchBattWarned.current < 1) {
      searchBattWarned.current = 1;
      toastRef.current(`배터리 ${searchBattery}% — 귀환을 준비하세요`, "warn");
      speak("배터리가 얼마 남지 않았습니다. 귀환을 준비하세요.", { mode: "next" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchBattery]);
  // 발견한 상황만 바깥 화면에 표시
  useEffect(() => {
    const r = sceneRef.current?.recon;
    if (r && "setFound" in r) r.setFound(foundOrder(reconStats));
  }, [reconStats]);
  // 보고 카드: 문항을 다 답하면 잠시 뒤 저절로 닫힌다
  const cardDone =
    reconCard !== null && !!reconStats?.pois[reconCard]?.answers?.length
      ? reconStats.pois[reconCard].answers!.every((a) => a != null)
      : false;
  useEffect(() => {
    if (!cardDone) return;
    const id = setTimeout(() => setReconCard(null), 1500);
    return () => clearTimeout(id);
  }, [cardDone, reconCard]);
  // 선회 중에는 짐벌이 중심을 계속 내려다보게(높이·반지름이 바뀌면 기울기를 맞춤)
  const orbitOn = (reconHud?.[RECON.orbitOn] ?? 0) > 0.5;
  const orbitR = Math.round(reconHud?.[RECON.orbitR] ?? 0);
  const altNow = Math.round(hud?.alt ?? 0);
  useEffect(() => {
    if (!orbitOn || orbitR <= 0) return;
    const want = Math.round((Math.atan2(Math.max(1, altNow - 1), orbitR) * 180) / Math.PI);
    if (Math.abs(want - gimbalRef.current.pitch) >= 3) setGimbal({ ...gimbalRef.current, pitch: want });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orbitOn, orbitR, altNow]);
  const reconLanded = !!reconStats?.landed_home && (reconStats?.waypoints_done ?? 0) > 0;
  useEffect(() => {
    if (reconLanded) setReconPanel("result");
  }, [reconLanded]);

  // 수색 탐색 패턴: 다음 꺾는 점에 다가가면 다음으로(다 지나면 알림)
  const hx = Math.round(hud?.x ?? 0);
  const hy = Math.round(hud?.y ?? 0);
  useEffect(() => {
    const p = searchPatternRef.current;
    if (!p || !hud || hud.onGround || p.next >= p.points.length) return;
    const [px, py] = p.points[p.next];
    if (Math.hypot(hud.x - px, hud.y - py) > PATTERN_REACH_M) return;
    const next = p.next + 1;
    setSearchPattern({ ...p, next });
    if (next >= p.points.length) {
      toastRef.current(`탐색 패턴(${PATTERN_NAME[p.kind]})을 마쳤습니다`, "ok");
      speak("탐색 패턴을 마쳤습니다.", { mode: "next" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hx, hy]);

  // 수색: 본 곳 지도를 1초마다
  useEffect(() => {
    if (!searchMode) return;
    const id = setInterval(() => simRef.current?.searchGrid(), 1000);
    return () => clearInterval(id);
  }, [searchMode]);

  // FPV: 랩을 마칠 때마다 시간을 읽어 주고, 목표 랩을 다 돌면 결과를 연다
  const fpvLapCount = fpvHud?.[FPV.laps] ?? 0;
  const fpvFinished = (fpvHud?.[FPV.finished] ?? 0) > 0.5;
  const fpvSeenLaps = useRef(0);
  useEffect(() => {
    if (rp) return;
    if (fpvLapCount > fpvSeenLaps.current) {
      simRef.current?.fpvLaps();
      const best = fpvHud?.[FPV.best] ?? -1;
      speak(`${fpvLapCount}랩, 최고 ${best.toFixed(1)}초`, { mode: "next" });
    }
    fpvSeenLaps.current = fpvLapCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fpvLapCount]);
  useEffect(() => {
    if (fpvFinished && !rp) {
      speak("완주했습니다.", { mode: "queue" });
      showFpvResult(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fpvFinished]);

  // ── 임무 종료: 과정마다 종료 조건(scenario/mission.ts)이 되면 결과와 이유를 알린다(자유 연습만) ──
  const [mission, setMission] = useState<MissionEnd | null>(null);
  // 점검: 출발점에 내려 시동을 끄면(임무 끝) 결과 보고서를 연다
  const inspectEnded = inspectMode && !!mission && !rp;
  useEffect(() => {
    if (inspectEnded) {
      simRef.current?.inspectStats();
      setInspectResult(true);
    }
  }, [inspectEnded]);
  const missionRef = useRef<MissionEnd | null>(null);
  missionRef.current = mission;
  /** 점검: 결함이 남은 채 출발점에 내렸을 때 — 끝낼지(이 판정으로) 배터리를 바꿔 이어 갈지 */
  const [inspectAsk, setInspectAsk] = useState<MissionEnd | null>(null);
  const missionRt = useRef({ over: false, flew: false, armed: false, takeoffT: -1, lastT: 0, byDemo: false });
  const resetMission = () => {
    missionRt.current = { over: false, flew: false, armed: false, takeoffT: -1, lastT: 0, byDemo: false };
    setMission(null);
    setInspectAsk(null);
  };
  useEffect(() => {
    const m = missionRt.current;
    if (!hud) return;
    if (hud.t < m.lastT - 0.5) {
      // 리셋: 새 임무
      m.over = false;
      m.flew = false;
      m.takeoffT = -1;
      setMission(null);
    }
    m.lastT = hud.t;
    // 다시 시동을 걸면(이어서 점검) 묻던 창을 닫는다
    if (hud.armed && inspectAsk) setInspectAsk(null);
    const justShutDown = m.armed && !hud.armed && hud.onGround;
    m.armed = hud.armed;
    // 데모가 띄운 비행은 학생 임무가 아니다: 데모를 멈춰 기체가 떨어지거나 내려앉아도 임무 종료로 치지 않고,
    // 땅에 내려 시동이 꺼진 뒤부터 다시 센다
    // 데모 조종사(수색·순찰·점검)가 나는 동안도 데모: 점검 데모는 배터리를 바꾸러 출발점에 내리기도 한다
    const pilotOn = !!(reconPilotRef.current || searchPilotRef.current || inspectPilotRef.current);
    if (demo || pilotOn) m.byDemo = true;
    if (m.byDemo) {
      if (!demo && !pilotOn && hud.onGround && !hud.armed) {
        m.byDemo = false;
        m.flew = false;
        m.takeoffT = -1;
      }
      return;
    }
    if (scenario === "exam1" || rp || demo || exam || lesson || guideView) return;
    if (!hud.onGround) {
      m.flew = true;
      if (m.takeoffT < 0) m.takeoffT = hud.t;
    }
    if (m.over) return;
    const pad: [number, number] = sprayMode
      ? site().map.pad
      : fpvMode
        ? fpvCourseRef.current.start
        : searchMode
          ? searchMapRef.current.start
          : inspectMode
            ? INSPECT_SITES[inspectSiteRef.current].start
            : reconMapRef.current.start;
    const padDist = Math.hypot(hud.x - pad[0], hud.y - pad[1]);
    const rs = reconStats;
    const end = missionEnd({
      scenario,
      flew: m.flew,
      justShutDown,
      crashed: hud.crashed,
      crashCause: crashCause(damage) ?? undefined,
      padDist,
      flightS: m.takeoffT >= 0 ? hud.t - m.takeoffT : 0,
      spray:
        sprayMode && sprayHud
          ? {
              liquid: sprayHud[SPRAY.liquidL],
              sprayed: sprayHud[SPRAY.sprayedL],
              okRatio: sprayStats?.ok_ratio ?? 0,
              underRatio: sprayStats?.under_ratio ?? 1,
              pass: !!sprayStats?.pass,
            }
          : undefined,
      fpv:
        fpvMode && fpvHud
          ? {
              finished: fpvHud[FPV.finished] > 0.5,
              laps: fpvHud[FPV.laps],
              target: fpvHud[FPV.target],
              best: fpvHud[FPV.best],
            }
          : undefined,
      search:
        searchMode && searchHud
          ? {
              found: searchHud[SEARCH.found],
              total: searchHud[SEARCH.total],
              coverage: searchHud[SEARCH.coverage],
              falseReports: searchHud[SEARCH.falseReports],
              battery: searchHud.length > SEARCH.battery ? searchHud[SEARCH.battery] : -1,
              reserve: searchHud[SEARCH.reservePct] ?? 25,
              belowReserve: searchBelowRef.current,
            }
          : undefined,
      recon:
        reconMode && reconHud
          ? {
              wps: reconHud[RECON.nextWp],
              wpTotal: reconHud[RECON.wps],
              observed: reconHud[RECON.observed],
              pois: reconHud[RECON.pois],
              battery: reconHud[RECON.battery],
              landedHome: padDist <= 3,
              // 결과(1초마다)는 착륙 직후 아직 안 바뀌었을 수 있어 착륙 여부는 지금 위치로 본다
              pass:
                !!rs && rs.waypoints_done >= rs.waypoints_total && reconCoreOk(rs) && !rs.below_reserve && padDist <= 3,
            }
          : undefined,
      inspect:
        inspectMode && inspectStats
          ? {
              found: inspectStats.found_n,
              total: inspectStats.total,
              correct: inspectStats.correct_n,
              questions: inspectStats.questions_n,
              falseReports: inspectStats.false_reports,
              tooCloseS: inspectStats.too_close_s,
              battery: inspectStats.battery_pct,
              belowReserve: inspectStats.below_reserve,
              landedHome: padDist <= 3,
            }
          : undefined,
    });
    if (!end) return;
    // 점검: 못 찾은 결함이 남은 채 출발점에 내리면 끝낼지·배터리를 바꿔 이어 갈지 묻는다
    // (곧바로 결과를 열면 못 찾은 결함 자리까지 보여 줘 이어 가는 점검이 의미 없어진다)
    if (
      inspectMode &&
      inspectStats &&
      inspectStats.found_n < inspectStats.total &&
      padDist <= 3 &&
      !hud.crashed &&
      !inspectStats.below_reserve
    ) {
      setInspectAsk(end);
      return;
    }
    m.over = true;
    setMission(end);
    if (!hud.crashed)
      speak(
        `임무 종료. ${end.outcome === "done" ? "완수했습니다" : end.outcome === "fail" ? "실패" : "미완"}. ${end.reason}`,
        {
          mode: "queue",
        },
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.t]);

  // 자동 비행 비상: GPS 끊김 → 자동 비행 중지(직접 조종), 약액 소진·배터리 부족 → 중단점을 남기고 귀환
  useEffect(() => {
    // 상태(autoState)는 한 박자 늦을 수 있어 ref로 본다: 귀환을 마치고 내린 직전 화면이 또 귀환을 걸지 않게
    const au = autoRef.current;
    if (!au || au.paused || returningRef.current || !hud || hud.onGround || !sprayHud) return;
    if (!hud.gps.signal) {
      simRef.current?.demo(false);
      setAuto(null);
      setAutoInfo({ ...autoInfoRef.current, gps: "lost" });
      toastRef.current(
        "GPS 끊김 — 자동 비행이 멈췄습니다. 자세모드로 직접 조종해 이착륙장에 내리고 시동을 끄세요",
        "bad",
      );
      speak("GPS 끊김. 자동 비행 중지. 직접 조종해 착륙하세요.", { mode: "interrupt" });
      if (incidentDemoRef.current) incidentStepRef.current("gps_lost");
      return;
    }
    const batt = sprayHud[SPRAY.batteryPct] ?? -1;
    if (batt >= 0 && batt < sprayHud[SPRAY.reservePct]) breakAndReturn("battery");
    else if (sprayHud[SPRAY.liquidL] <= 0.02) breakAndReturn("liquid");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.t]);

  // 회차: 자동 비행을 시작하고 정해진 시간이 지나면 GPS가 끊긴다. 끊긴 뒤 이착륙장에 내려 시동을 끄면 신호가 돌아온다
  useEffect(() => {
    if (!hud || !sprayMode) return;
    const ai = autoInfoRef.current;
    const after = lesson?.week.setup.gps_loss_after_s ?? incidentDemoRef.current?.gpsAfter;
    if (
      after !== undefined &&
      autoState &&
      !autoState.paused &&
      ai.gps !== "lost" &&
      ai.gps !== "landed" &&
      gpsSignal &&
      hud.t - intrusionRt.current.startT > after
    )
      setGpsSignal(false);
    if (ai.gps === "lost" && hud.onGround && !hud.armed) {
      const pad = site().map.pad;
      if (Math.hypot(hud.x - pad[0], hud.y - pad[1]) <= 3) {
        setAutoInfo({ ...ai, gps: "landed" });
        setGpsSignal(true);
        toastRef.current("잘 내렸습니다 — GPS 신호가 돌아왔습니다", "ok");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.t]);

  // 방제 심화: 자동 비행을 시작하고 25초 넘게 지나 살포 중이면 사람이 논으로 들어온다 → 3초 안에 멈춰야
  useEffect(() => {
    const intrusion = lesson?.week.setup.intrusion || incidentDemoRef.current?.intrusion;
    if (!intrusion || !autoState || autoState.paused || !hud || !sprayHud) return;
    const ai = autoInfoRef.current;
    if (ai.intrusion !== "none") {
      // 알림 뒤 3초가 지나도 안 멈추면 늦음
      if (ai.intrusion === "pending" && performance.now() - intrusionRt.current.at > 3000) {
        setAutoInfo({ ...ai, intrusion: "late" });
        toastRef.current("3초 안에 멈추지 못했습니다 — 사람이 다가오면 바로 스틱을 움직이거나 ⏸를 누르세요", "bad");
      }
      return;
    }
    if (sprayHud[SPRAY.flowing] < 0.5 || hud.t - intrusionRt.current.startT < 25) return;
    // 기체 앞 12m, 논 경계 쪽(가까운 쪽 논둑)에 사람이 선다
    const f = site().map.fields[0].polygon;
    const xs = f.map((p) => p[0]);
    const x = Math.min(Math.max(hud.x, Math.min(...xs) + 1), Math.max(...xs) - 1);
    const ys = f.map((p) => p[1]);
    const y = Math.min(...ys) + 2;
    intrusionRt.current.at = performance.now();
    setAutoInfo({ ...ai, intrusion: "pending" });
    sceneRef.current?.spray?.showIntruder([x, y]);
    toastRef.current("⚠ 사람이 논으로 들어옵니다! 즉시 자동 비행을 멈추세요", "bad");
    speak("사람 접근! 즉시 멈추세요.", { mode: "interrupt" });
    if (incidentDemoRef.current) incidentStepRef.current("intruder");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.t]);

  // 시동을 걸 때(땅 위) 높이를 이륙 지점 높이로 기억한다(조종기 OSD의 H 기준)
  useEffect(() => {
    if (hud?.armed && hud.onGround) takeoffAltRef.current = hud.alt;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.armed]);

  // 조립 기체: 시동을 켠 동안의 비행 시간·경착륙·충돌을 그 기체 마모로 남긴다(정비)
  const flightLogRef = useRef<{ t0: number; flew: boolean; dmg0: number } | null>(null);
  useEffect(() => {
    if (!hud) return;
    const cls: PartClass | null = fpvMode
      ? "fpv5"
      : searchMode || reconMode || inspectMode
        ? "mid"
        : sprayMode && sprayBuiltRef.current
          ? "agri"
          : null;
    if (hud.armed) {
      flightLogRef.current ??= { t0: hud.t, flew: false, dmg0: damage.length };
      if (!hud.onGround) flightLogRef.current.flew = true;
      return;
    }
    const f = flightLogRef.current;
    flightLogRef.current = null;
    if (!f?.flew || !cls || rpLive.current.session) return;
    const b = activeBuildFor(cls);
    if (!b) return;
    const ev = damage.slice(f.dmg0);
    recordFlight(
      b.id,
      Math.max(0, hud.t - f.t0) / 60,
      ev.filter((e) => e.kind === "hard_landing").length,
      ev.filter((e) => e.kind === "collision" || e.kind === "prop_strike").length,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.armed, hud?.onGround]);

  // 살포한 뒤 착륙해 시동을 끄면 결과를 보여 준다
  const sprayArmedRef = useRef(false);
  useEffect(() => {
    const was = sprayArmedRef.current;
    sprayArmedRef.current = !!hud?.armed;
    // 상황 데모가 중간에 내려 보충하는 동안은 띄우지 않는다(끝나고 내리면 띄움)
    const midDemo = incidentDemoRef.current?.phase === "wait";
    if (sprayMode && was && hud && !hud.armed && !hud.crashed && !midDemo && (sprayHud?.[SPRAY.sprayedL] ?? 0) > 0.05)
      showSprayResult(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.armed]);

  // 단계 안내: 조건을 정해진 시간 동안 지키면 다음 단계로
  useEffect(() => {
    // 자동 비행(방제 심화)은 데모처럼 날지만 학생 연습이라 단계를 확인한다
    if (!lesson || lesson.done || !hud || rp || (demo && !autoState) || exam) return;
    const st = lesson.week.steps[lesson.step];
    if (!st) return;
    const rt = lessonRt.current;
    if (hud.t < rt.lastT) rt.holdStart = -1; // 리셋됨
    rt.lastT = hud.t;
    const items = evaluate(
      st.check,
      {
        armed: hud.armed,
        airborne: !hud.onGround,
        alt: hud.alt,
        x: hud.x,
        y: hud.y,
        heading: hud.heading > 180 ? hud.heading - 360 : hud.heading,
        gpsActive: hud.gps.active,
        speed: hud.speed,
        checklistDone: phaseStatus(check, "pre").done,
        inspected: !!lessonPreRef.current?.done,
        spray: sprayHud
          ? {
              liquid: sprayHud[SPRAY.liquidL],
              on: sprayHud[SPRAY.switchOn] > 0.5,
              heightAboveCrop: sprayHud[SPRAY.heightAboveCrop],
              inField: inSiteField(hud.x, hud.y),
              sprayed: sprayHud[SPRAY.sprayedL],
              okRatio: sprayStats?.ok_ratio ?? 0,
              underRatio: sprayStats?.under_ratio ?? 1,
              zoneMl: (sprayStats?.zones ?? []).reduce((n, z) => n + z.liters, 0) * 1000,
              nosprayS: sprayStats?.log.nospray_s ?? 0,
              nearWireS: sprayStats?.log.near_wire_s ?? 0,
              calcPassed: sprayQuiz.calc,
              judgePassed: sprayQuiz.judge,
              checklist: { pre: !!sprayCheck.done.pre, during: !!sprayCheck.done.during, post: !!sprayCheck.done.post },
              auto: { ...autoInfo, swaps: batterySwaps },
            }
          : undefined,
        camera:
          searchMode || reconMode || inspectMode ? { pitch: gimbal.pitch, zoom: gimbal.zoom, thermal } : undefined,
        search: searchHud
          ? {
              coverage: searchHud[SEARCH.coverage],
              found: searchHud[SEARCH.found],
              falseReports: searchHud[SEARCH.falseReports],
              pattern: searchPattern?.kind,
              patternDone: searchPattern ? searchPattern.next / Math.max(1, searchPattern.points.length) : 0,
              dropsOk: searchStats?.drops?.filter((d) => d.ok).length ?? 0,
              heli,
              statusOk: Object.entries(searchStatus).filter(([k, v]) => searchStats?.targets[Number(k)]?.pose === v)
                .length,
            }
          : undefined,
        recon: reconHud
          ? {
              wp: reconHud[RECON.nextWp],
              observed: reconHud[RECON.observed],
              correct: reconStats?.correct_n ?? reconStats?.pois.filter((p) => p.correct).length ?? 0,
              orbit: reconStats?.orbit_s ?? 0,
              // 추적 시간은 움직이는 대상(도주 차량)만 센다
              track: Math.max(
                0,
                ...(reconStats?.pois
                  .filter((_, i) => !!reconMapRef.current.pois[i]?.path)
                  .map((p) => p.track_s ?? 0) ?? [0]),
              ),
              thermal,
              battery: reconHud[RECON.battery],
              pass: !!reconStats?.pass,
            }
          : undefined,
        inspect: inspectMode
          ? {
              found: inspectStats?.found_n ?? 0,
              correct: inspectStats?.correct_n ?? 0,
              frontal: inspectStats?.frontal_n ?? 0,
              tooCloseS: inspectStats?.too_close_s ?? 0,
              shadowS: inspectStats?.shadow_s ?? 0,
              falseN: inspectStats?.false_reports ?? 0,
              near: hud ? nearStructure(INSPECT_SITES[inspectSite], hud.x, hud.y, hud.alt) : null,
            }
          : undefined,
        fpv: fpvHud
          ? {
              view,
              acro,
              laps: fpvHud[FPV.laps],
              // 마지막 게이트를 지나면 next가 0(결승 S)으로 돌아가므로, 랩이 시작된 뒤 next 0은 이번 랩 게이트를 모두 지난 것
              gatesPassed:
                fpvHud[FPV.laps] * fpvHud[FPV.gates] +
                (fpvHud[FPV.next] === 0 && fpvHud[FPV.lapTime] >= 0 ? fpvHud[FPV.gates] : fpvHud[FPV.next]),
              battery: fpvHud.length > FPV.battery ? fpvHud[FPV.battery] : 100,
              firstLap: fpvLaps?.laps[0] ?? -1,
              bestLap: fpvLaps?.laps.length ? Math.min(...fpvLaps.laps) : -1,
            }
          : undefined,
      },
      rt.origin,
    );
    // 떠야 하는 단계인데 땅에서 시동이 꺼져 있으면(이륙하지 않고 15초가 지나 저절로 꺼짐 등) 먼저 알려 준다
    if ((st.check as { airborne?: boolean }).airborne === true && hud.onGround && !hud.armed) {
      items.unshift({ label: "시동 켜짐(꺼져 있으면 다시 거세요)", ok: false });
      if (rt.wasArmed)
        speak("시동이 꺼졌습니다. 다시 시동을 걸고 바로 이륙하세요. 15초 안에 뜨지 않으면 저절로 꺼집니다.", {
          mode: "interrupt",
        });
    }
    rt.wasArmed = hud.armed;
    const ok = items.every((i) => i.ok);
    if (ok && rt.holdStart < 0) rt.holdStart = hud.t;
    if (!ok) rt.holdStart = -1;
    const need = st.hold_s ?? 0;
    const held = ok ? hud.t - rt.holdStart : 0;
    // 버텨야 하는 시간이 3초 이상이면 시험처럼 초를 센다(조건이 깨지면 다시 하나부터)
    const sec = need >= 3 && need <= KO_COUNT.length ? Math.min(Math.floor(need), Math.floor(held)) : 0;
    if (sec > rt.counted) speak(KO_COUNT[sec - 1], { mode: "count" });
    rt.counted = sec;
    setCoachView({ items, hold: need > 0 ? Math.min(1, held / need) : ok ? 1 : 0 });
    if (ok && held >= need) lessonGoto(lesson.step + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud]);

  // 데모 해설: 구간이 바뀔 때마다 읽어 준다
  const demoSegList = demoSegs ?? course?.segments ?? null;
  const demoSegIdx = demo && hud && hud.demoT >= 0 ? hud.demoSegment : -1;
  /** 1종 데모가 GPS를 고른 채 자세모드로 바꿔 나는 중(정상접근 및 착륙) */
  const demoAtti = !!(demo && hud && !hud.gps.active && hud.gps.fix > 0 && hud.gps.signal && gps);
  useEffect(() => {
    if (demoSegIdx < 0 || !demoSegList) return;
    const seg = demoSegList[demoSegIdx];
    // 방제 자동 비행(학생·상황 데모)은 시험 구호를 외치지 않는다(자동 비행 안내만)
    if (autoRef.current) return;
    // 수색·순찰 데모 조종사는 자기 해설(판단·할 일)을 따로 말한다: 짧게 나눈 구간 이름("탐색 3/8" 조각마다)을 되풀이해 읽지 않게
    if (reconPilotRef.current || searchPilotRef.current || inspectPilotRef.current) return;
    // 시험 구호("정지", "기수 좌측" …)를 외치고, 정지비행이면 이어서 초를 센다(아래 효과)
    // 1종 실기시험이 아닌 과정의 데모는 시험 기동 이름("이륙비행" 등)을 외치지 않는다
    const call =
      seg && scenarioRef.current !== "exam1"
        ? (seg.call ?? "")
            .split(", ")
            .filter((w) => !EXAM_CALL_NAMES.has(w))
            .join(", ")
        : (seg?.call ?? "");
    const text = seg ? segmentSpeech(call, seg.note, countSeconds(seg.label, seg.duration) > 0) : "";
    // 기동이 바뀌는 첫 구호(기동 이름 복창)는 앞 안내가 길어도 버리지 않고 이어서 읽는다
    const first = !!seg && demoSegList[demoSegIdx - 1]?.maneuver !== seg.maneuver;
    if (text) speak(text, first ? { mode: "queue", keep: true } : {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoSegIdx]);
  // 수색·순찰 데모: 구간에 적힌 대로 짐벌·줌·열화상을 맞추고, 보고 구간이면 발견 보고
  useEffect(() => {
    if (demoSegIdx < 0 || !demoSegList) return;
    const seg = demoSegList[demoSegIdx];
    if (!seg || !(searchModeRef.current || reconModeRef.current || inspectModeRef.current)) return;
    // 데모 조종사가 새 구간 목록을 보내면 잠깐 새 목록에 지난 구간 번호가 짝지어진다: 지금 시각이 그 구간 안일 때만
    const tNow = hudRef.current?.demoT ?? -1;
    if (tNow >= 0 && (tNow < seg.t0 - 0.1 || tNow > seg.t0 + seg.duration + 0.3)) return;
    if (seg.camera) {
      const [pitch, zoom, th] = seg.camera;
      const g = gimbalRef.current;
      if (g.pitch !== pitch || g.zoom !== zoom) setGimbal({ pitch, zoom });
      // 열화상도 구간대로(순찰 야간 데모는 열화상으로 봐야 식별 거리가 줄지 않는다)
      if ((searchModeRef.current || reconModeRef.current) && thermalRef.current !== th > 0.5) {
        setThermal(th > 0.5);
        sceneRef.current?.setThermal(th > 0.5);
      }
    }
    if (seg.report && searchModeRef.current) simRef.current?.searchReport();
    if (seg.report && inspectModeRef.current) simRef.current?.inspectReport();
    if (seg.drop && searchModeRef.current) simRef.current?.searchDrop();
    // 순찰(선회·추적 데모): 카메라에 실제로 보일 때만 보고한다(보이지 않는데 '발견'하지 않게)
    // (데모 조종사는 보일 때만 보고 구간을 보낸다)
    if (seg.report && reconModeRef.current) {
      if (reconPilotRef.current || reconStatsRef.current?.visible?.length) simRef.current?.reconReport();
      else toastRef.current("아직 카메라에 상황이 보이지 않아 보고하지 않습니다", "info");
    }
    // 구간 목록이 바뀌면(데모 조종사가 새 다리를 보냄) 번호가 같아도 새 구간이다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoSegIdx, demoSegList]);
  // 데모 정지비행: 구간 시작부터 1초마다 "하나, 둘, 셋…"
  const countRef = useRef({ seg: -1, n: 0 });
  useEffect(() => {
    if (demoSegIdx < 0 || !demoSegList || !hud) return;
    const seg = demoSegList[demoSegIdx];
    const total = seg ? countSeconds(seg.label, seg.duration) : 0;
    const c = countRef.current;
    if (c.seg !== demoSegIdx) countRef.current = { seg: demoSegIdx, n: 0 };
    if (!total) return;
    const k = Math.min(total, Math.floor(hud.demoT - seg.t0 + 1e-6));
    if (k > countRef.current.n) {
      countRef.current.n = k;
      // 구호("정지") 뒤에 이어서 센다. 말이 밀리면 아직 못 센 앞 숫자 대신 새 숫자를 센다
      speak(KO_COUNT[k - 1], { mode: "count" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud]);
  useEffect(() => saveDisplay(display), [display]);
  // 근접 보기: 기체 점검 단계의 부위, 또는 점검표가 열려 있으면 누른 항목의 부위(지상·시동 꺼짐일 때)를 보여 준다.
  // 시동·데모·평가·리플레이가 시작되면 점검을 끝낸다
  const inspectStep = inspect ? (inspect.steps[inspect.i] ?? null) : null;
  const canInspect = !!hud?.onGround && !hud.armed && !hud.crashed && !demo && !exam && !rp;
  const camFocus = inspect
    ? inspectStep
      ? { part: inspectStep.focus, rotor: inspectStep.rotor }
      : { part: "overview" }
    : showChecklist && canInspect
      ? checkFocus
        ? focusForItem(checkFocus)
        : { part: "overview" }
      : null;
  const camKey = camFocus ? `${camFocus.part}:${camFocus.rotor ?? ""}` : "";
  useEffect(() => {
    sceneRef.current?.inspect(camFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camKey]);
  // 점검하는 동안(점검표·기체 점검)과 가이드 비행 중, 비행 결과 창이 떠 있을 때는 왼쪽 아래 상태 정보 창을 접어 안내 창·기체를 가리지 않게 하고,
  // 끝나면 되돌린다
  const inspectingUi = showChecklist || !!inspect || !!guideView || (!!recorded && !rp);
  const foldBefore = useRef<boolean | null>(null);
  useEffect(() => {
    if (inspectingUi) {
      foldBefore.current = hudFolded;
      setHudFolded(true);
    } else if (foldBefore.current !== null) {
      setHudFolded(foldBefore.current);
      foldBefore.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectingUi]);
  // 점검표가 오른쪽에 붙어 있으면 기체를 그만큼 왼쪽에 보여 준다(점검표 폭 = min(560, 화면 - 24) + 여백 12)
  useEffect(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    const update = () => {
      const vw = window.innerWidth;
      sc.setInspectShift(showChecklist ? (Math.min(560, vw - 24) + 12) / 2 / vw : 0);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [showChecklist]);
  // 점검표·결과 창은 툴바 아래부터 그린다(툴바 줄 수는 창 너비·메뉴 숨김에 따라 바뀐다)
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(".panel.controls");
    const app = el?.closest<HTMLElement>(".app");
    if (!el || !app) return;
    const top = document.querySelector<HTMLElement>(".panel.top");
    const update = () => {
      // 툴바가 왼쪽 위 상태 줄(시동·모드·바람)을 덮지 않게 상태 줄 오른쪽 끝을 알려 준다
      if (top) app.style.setProperty("--top-right", `${Math.round(top.getBoundingClientRect().right)}px`);
      if (el.hidden) return; // 리플레이 중에는 툴바가 숨는다: 마지막 위치를 그대로 쓴다
      // 툴바 아래에 매달린 "숨기기" 탭까지 포함
      const tab = el.querySelector<HTMLElement>(".menu-fold.tab");
      const bottom = Math.max(el.getBoundingClientRect().bottom, tab?.getBoundingClientRect().bottom ?? 0);
      app.style.setProperty("--controls-bottom", `${Math.round(bottom - app.getBoundingClientRect().top)}px`);
    };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (top) ro.observe(top);
    update();
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  /** 리플레이: 그 비행의 코스 방향으로 연습 설정을 맞추고, 새 기준 경로가 올 때까지 기다린다 */
  const courseWaiters = useRef<(() => void)[]>([]);
  const matchVariant = (v: ExamVariant) =>
    new Promise<void>((resolve) => {
      if (sameVariant(v, activeVariantRef.current)) return resolve();
      courseWaiters.current.push(resolve);
      setVariant(v);
      activeVariantRef.current = v;
      simRef.current?.setVariant(v);
      toastRef.current(`이 기록의 코스 방향으로 바꿨습니다: ${variantShort(v)}`);
      setTimeout(resolve, 3000); // 혹시 응답이 없어도 멈추지 않게
    });
  // 코스 방향이 바뀌면 시뮬레이터(기준 경로·데모·채점)에 알린다. 모의 평가가 끝나면 연습 설정으로 돌아간다
  const variantKey = JSON.stringify(activeVariant);
  useEffect(() => {
    simRef.current?.setVariant(JSON.parse(variantKey) as ExamVariant);
  }, [variantKey]);
  // 점검 창을 닫으면 연습용으로 심은 이상 모양을 치운다(평가 중에는 그대로 두고, 연습은 다시 열 때 다시 보여 줌)
  useEffect(() => {
    if (!inspect && !examPreRef.current) sceneRef.current?.setDefect(null);
  }, [inspect]);
  useEffect(() => {
    if (inspect && (hud?.armed || demo || (exam && !inspect.exam) || rp || hud?.crashed)) setInspect(null);
    // 모의 평가에서 점검을 마치기 전에 시동을 걸면 평가에 남긴다
    const pre = examPreRef.current;
    if (hud?.armed && exam && pre && pre.doneAt === undefined) pre.doneAt = performance.now();
    if (hud?.armed && exam && pre && !pre.armedEarly && pre.steps.some((s) => !pre.results[s.key])) {
      pre.armedEarly = true;
      toastRef.current("비행 전 점검을 마치지 않고 시동을 걸었습니다 — 평가에 반영됩니다", "warn");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.armed, demo, exam, rp, hud?.crashed]);
  // 모의 평가: 떠 본 뒤 착륙해 시동을 끄면 비행 후 점검을 시작한다(실제 시험처럼 프로펠러 정지 확인 → 배터리 분리 → 기체 → 기록)
  useEffect(() => {
    // 평가를 막 시작했으면(이착륙장으로 옮기는 중) 앞 화면의 상태는 보지 않는다
    if (!exam || !hud || rp || performance.now() - examStartedAtRef.current < 1500) return;
    if (!hud.onGround) {
      examFlownRef.current = true;
      return;
    }
    // 다시 시동을 걸면(코스 중간 착륙 뒤 이어서 남) 하던 비행 후 점검은 버리고, 다음에 내려 끄면 새로
    if (hud.armed && examPostRef.current) {
      examPostRef.current = null;
      setInspect((v) => (v?.post ? null : v));
      return;
    }
    const sc = sceneRef.current;
    if (!examFlownRef.current || hud.armed || hud.crashed || examPostRef.current || !sc) return;
    const steps = walkSteps(sc.rotorCount, (i) => sc.rotorClockwise(i), "post");
    examPostRef.current = { startedAt: performance.now(), steps, results: {} };
    setInspect({ steps, i: 0, results: {}, exam: true, post: true });
    toastRef.current(
      "시동 정지 — 비행을 마쳤으면 비행 후 점검을 하세요(부위를 가리키며 구호). 이어서 날 거면 다시 시동을 거세요",
      "info",
    );
    speak("시동을 껐습니다. 비행을 마쳤으면 비행 후 점검을 하세요.", { mode: "interrupt" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud?.onGround, hud?.armed, exam]);
  useEffect(() => {
    const o = sceneRef.current?.overlay;
    // 방제 연습장에는 시험 코스 기준 경로·허용 범위가 없다
    o?.setReferenceVisible(shown.refLine && scenario === "exam1");
    // (수색·FPV·방제에는 시험 코스 기준 경로가 없다)
    o?.setZonesVisible(shown.zones && scenario === "exam1");
    o?.setTrailVisible(shown.trail);
    // 바람 보기(모의 평가 중에는 실전처럼 끔)
    sceneRef.current?.setWindVisible(shown.wind);
    sceneRef.current?.setFlowVisible(shown.flow);
  }, [shown, course, scenario]);

  const toastId = useRef(0);
  toastRef.current = (text, tone = "info") => {
    const id = ++toastId.current;
    // 좁은 스마트폰 화면에서는 알림을 하나만
    setToasts((t) => [
      ...t.slice(phoneRef.current ? 0 : -2, phoneRef.current ? 0 : undefined),
      { id, text: uiText(text), tone },
    ]);
    // 화면에 보인 시간으로 3초를 센다: 지형을 새로 만드는 등으로 화면이 멈춘 동안은 한 장면(0.25초)까지만 센다.
    // 시계로만 재면 느린 PC에서는 알림이 보이기도 전에 사라진다
    let shownMs = 0;
    let last = performance.now();
    const tick = (now: number) => {
      shownMs += Math.min(250, Math.max(0, now - last));
      last = now;
      if (shownMs < 3000) requestAnimationFrame(tick);
      else setToasts((t) => t.filter((x) => x.id !== id));
    };
    requestAnimationFrame(tick);
  };

  // 로그인하면 회차 진도를 DB와 맞춘다(다른 PC에서 한 것도 이어지게)
  const progressUid = account.session?.user.id;
  useEffect(() => {
    if (progressUid) void syncProgress(progressUid).catch(() => {});
  }, [progressUid]);

  // 로그인하고 돌아왔을 때: 오류가 있었으면 로그인 창을 열어 이유를 보여 주고, 성공했으면 알린다
  useEffect(() => {
    if (account.notice) {
      setSideOpen(true);
      toastRef.current("로그인 문제가 있습니다 — 왼쪽 위 창에서 이유를 확인하세요", "bad");
    }
  }, [account.notice]);
  useEffect(() => {
    if (account.signedIn) toastRef.current(`로그인했습니다 (${account.signedIn.email})`, "ok");
  }, [account.signedIn]);

  const toggleArm = () => {
    const s = simRef.current?.latest;
    if (!s || demoRef.current || rpLive.current.session) return;
    if (s[STATE.crashed] > 0.5) {
      toastRef.current("기체가 파손되어 시동을 걸 수 없습니다 — 이착륙장으로 리셋하세요", "bad");
      return;
    }
    if (s[STATE.onGround] < 0.5) {
      toastRef.current("비행 중에는 시동을 끌 수 없습니다 — 먼저 착륙하세요", "warn");
      return;
    }
    // 조립 실수로 시동이 걸리지 않는 기체(sim-core buildfaults arm_block과 같은 판단)
    const f = airframeFaultsRef.current;
    const block = s[STATE.armed] < 0.5 ? ARM_BLOCK.find(([k]) => f.includes(k)) : undefined;
    if (block) {
      toastRef.current(`${block[1]}(조립 작업대에서 다시 조립)`, "bad");
      return;
    }
    armCmdRef.current = performance.now();
    simRef.current?.arm(s[STATE.armed] < 0.5);
  };
  const toggleArmRef = useRef(toggleArm);

  /** 회차 연습의 기체 점검을 연다(처음이면 새로, 아니면 이어서). 1회차처럼 이상이 자주 나오게 할 수 있다 */
  const openLessonInspect = (w: Week) => {
    const sc = sceneRef.current;
    if (!sc) return;
    let lp = lessonPreRef.current;
    if (!lp) {
      const steps = walkSteps(sc.rotorCount, (i) => sc.rotorClockwise(i));
      lp = { steps, results: {}, defect: pickDefect(steps, sc.rotorCount, w.defect_chance), done: false };
      lessonPreRef.current = lp;
    }
    if (lp.defect && !lp.defect.repaired) sc.setDefect(lp.defect.kind, lp.defect.rotor);
    const first = lp.steps.findIndex((s) => !lp.results[s.key] || lp.results[s.key] === "bad");
    setOpenPanel(null);
    setInspect({ steps: lp.steps, i: first >= 0 ? first : lp.steps.length, results: { ...lp.results }, lesson: true });
  };
  const startInspect = () => {
    const sc = sceneRef.current;
    if (!sc || !hud?.onGround || armed || demo || briefing || rp || hud.crashed) return;
    setOpenPanel(null);
    // 모의 평가 중이면 평가용 점검을 이어서 한다(착륙한 뒤면 비행 후 점검)
    const post = exam ? examPostRef.current : null;
    if (post) {
      const first = post.steps.findIndex((s) => !post.results[s.key]);
      setInspect({
        steps: post.steps,
        i: first >= 0 ? first : post.steps.length,
        results: { ...post.results },
        exam: true,
        post: true,
      });
      return;
    }
    const pre = exam ? examPreRef.current : null;
    // 회차 연습의 점검 단계면 그 점검을 이어서 한다
    const lessonStep = lesson && !lesson.done ? lesson.week.steps[lesson.step] : undefined;
    if (pre) {
      const first = pre.steps.findIndex((s) => !pre.results[s.key]);
      setInspect({
        steps: pre.steps,
        i: first >= 0 ? first : pre.steps.length,
        results: { ...pre.results },
        exam: true,
      });
    } else if (lesson && (lessonStep?.check.inspect || lessonPreRef.current)) openLessonInspect(lesson.week);
    else setInspect({ steps: walkSteps(sc.rotorCount, (i) => sc.rotorClockwise(i)), i: 0, results: {} });
  };
  /**
   * 점검 단계 결과를 표시한다. "이상 무"·"수리"는 다음 부위로 넘어가고,
   * "불량"은 그 자리에 머물러 수리할지(🔧 수리) 그대로 둘지(다음 ▶) 고르게 한다.
   */
  const setStepResult = (res: StepResult) => {
    if (!inspect) return;
    const step = inspect.steps[inspect.i];
    if (!step) return;
    // 회차 연습: 심어 둔 이상을 이상 무로 넘기려 하면 바로 알려 주고 그 자리에 머문다(배우는 단계)
    const lp = inspect.lesson ? lessonPreRef.current : null;
    const ld = lp?.defect && lp.defect.stepKey === step.key ? lp.defect : null;
    if (ld && res === "ok" && !ld.repaired) {
      speak("잠깐! 다시 자세히 보세요. 이 부위에 이상이 있습니다.", { mode: "interrupt" });
      setInspect({ ...inspect, note: { text: "⚠ 다시 자세히 보세요 — 이 부위에 이상이 있습니다", tone: "bad" } });
      return;
    }
    const results = { ...inspect.results, [step.key]: res };
    setCheck((c) => applyToChecklist(c, inspect.steps, results));
    let i = inspect.i;
    if (res !== "bad") {
      const next = inspect.steps.findIndex((s, k) => k > inspect.i && !results[s.key]);
      i = next >= 0 ? next : inspect.steps.length;
    }
    const allOk = i === inspect.steps.length && inspect.steps.every((s) => isOk(results[s.key]));
    const pre = inspect.exam && !inspect.post ? examPreRef.current : null;
    const post = inspect.post ? examPostRef.current : null;
    if (post) {
      // 비행 후 점검도 학생이 직접 구호를 외친다. 모든 부위를 보면 조금 뒤 평가를 끝내고 채점한다
      post.results = results;
      if (post.doneAt === undefined && post.steps.every((s) => results[s.key])) {
        post.doneAt = performance.now();
        toastRef.current("비행 후 점검을 마쳤습니다 — 곧 채점합니다", "ok");
        setTimeout(() => {
          // 그사이 다시 시동을 걸었거나 떴으면 끝내지 않는다
          const s = simRef.current?.latest;
          const landedOff = !!s && s[STATE.onGround] > 0.5 && s[STATE.armed] < 0.5;
          if (examRef.current && examPostRef.current === post && landedOff) endExamRef.current(false);
        }, 2500);
      }
    }
    if (pre) {
      // 평가에서는 학생이 직접 구호를 외친다(화면은 말하지 않고, 맞았는지도 알려 주지 않음)
      pre.results = results;
      if (pre.doneAt === undefined && pre.steps.every((s) => results[s.key])) pre.doneAt = performance.now();
      if (pre.defect && step.key === pre.defect.stepKey) {
        if (res === "bad") pre.defect.found = true;
        if (res === "fixed") {
          pre.defect.repaired = true;
          sceneRef.current?.setDefect(null); // 고친 모양으로
        }
      }
    } else if (!inspect.exam) {
      if (ld && res === "bad") ld.found = true;
      if (ld && res === "fixed") {
        ld.repaired = true;
        sceneRef.current?.setDefect(null); // 고친 모양으로
      }
      speak(
        res === "ok"
          ? step.callout
          : res === "fixed"
            ? `${ld ? `${ld.fix}, ` : ""}수리 완료. ${step.callout}`
            : `${step.text} 불량!${ld ? ` ${ld.text}.` : ""}`,
        { mode: "interrupt" },
      );
      if (allOk) speak(DONE_CALLOUT, { mode: "queue" });
    }
    if (lp) {
      lp.results = results;
      // 모든 부위를 보고 불량이 남지 않으면 연습 단계 통과
      lp.done = inspect.steps.every((s) => isOk(results[s.key]));
    }
    const note =
      ld && res === "bad"
        ? { text: `✗ 불량: ${ld.text} — ${ld.fix} 후 🔧 수리를 누르세요`, tone: "bad" as const }
        : undefined;
    setInspect({ ...inspect, results, i, note });
  };
  const markInspect = (res: "ok" | "bad") => setStepResult(res);
  const repairInspect = () => {
    const step = inspect?.steps[inspect.i];
    if (step && inspect?.results[step.key] === "bad") setStepResult("fixed");
  };
  // 경로 표시 바로 켜기/끄기(R·T 키, 툴바 버튼)
  /** 창의 숨기기 버튼: 화면 표시 설정에서 끈다(☼ 화면 표시에서 다시 켬) */
  const hideShown = (k: "demoBanner" | "help", name: string) => {
    setDisplay((d) => ({ ...d, [k]: false }));
    toastRef.current(`${name}를 숨겼습니다 — ☼ 화면 표시에서 다시 켤 수 있습니다`, "info");
  };
  const togglePath = (k: "refLine" | "zones") => {
    // 기준 경로·허용 범위는 실기시험장에만 있다
    if (scenario !== "exam1") return;
    if (exam) {
      toastRef.current("모의 평가 중에는 경로 표시를 켤 수 없습니다", "warn");
      return;
    }
    const on = !display[k];
    setDisplay({ ...display, [k]: on });
    toastRef.current(
      `${k === "refLine" ? "기준 경로" : "허용 범위"} ${on ? "보기" : "숨김"} (${k === "refLine" ? "R" : "T"} 키)`,
    );
  };
  togglePathRef.current = togglePath;
  toggleArmRef.current = toggleArm;

  // ── 모의 평가 ──
  const startExam = () => {
    endIncidentDemo();
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    setExamConfirm(false);
    setLesson(null);
    if (demo) simRef.current?.demo(false);
    setOpenPanel(null);
    setRecorded(null);
    setSaveState({ busy: false });
    simRef.current?.rth(false);
    // 시험은 GPS 모드로 시작한다(정상접근 및 착륙 전에 지상에서 자세모드로 바꾼다)
    setGps(true);
    simRef.current?.reset(coursePoint("H"));
    sceneRef.current?.overlay?.clearTrails();
    // 시험관이 정하듯 코스 방향을 정한다(무작위 또는 지금 설정)
    const v = examRandom ? randomVariant() : variant;
    // 측풍접근은 바람이 불어오는 쪽에서(바람이 옆에서 불 때)
    const side = examRandom ? crosswindSideFor(wind) : null;
    if (side !== null) v.crosswind_left = side;
    simRef.current?.setVariant(v);
    recordVariantRef.current = v;
    recordStartRef.current = new Date();
    recordedDemoRef.current = false;
    recordKindRef.current = "mock_exam";
    discardRef.current = false;
    recDamageRef.current = [];
    recordingRef.current = true;
    simRef.current?.record(true);
    setExam({ startedAt: performance.now(), variant: v });
    speak(`모의 평가를 시작합니다. ${variantSpeech(v)}`, { mode: "interrupt", keep: true });
    toastRef.current(`코스: ${variantText(v)}`);
    resetChecklist(); // 평가마다 새 점검표
    // 실제 시험처럼 비행 전 기체 점검부터(구호는 학생이 직접). 결과는 채점 결과에 붙는다
    const sc = sceneRef.current;
    if (sc) {
      const steps = walkSteps(sc.rotorCount, (i) => sc.rotorClockwise(i));
      // 가끔(낮은 확률) 기체 한 곳에 이상이 있다. 학생이 찾아 "불량"으로 표시해야 한다
      const defect = pickDefect(steps, sc.rotorCount);
      sc.setDefect(defect?.kind ?? null, defect?.rotor);
      examPreRef.current = { startedAt: performance.now(), steps, results: {}, armedEarly: false, defect };
      examPostRef.current = null;
      examFlownRef.current = false;
      examEndStateRef.current = null;
      examStartedAtRef.current = performance.now();
      setShowChecklist(false);
      setInspect({ steps, i: 0, results: {}, exam: true });
    }
  };
  const endExam = (abort: boolean) => {
    if (abort && !window.confirm("모의 평가를 중단할까요? 이번 비행 기록은 남지 않습니다.")) return;
    discardRef.current = abort;
    if (abort) {
      examPreRef.current = null;
      examPostRef.current = null;
    }
    const s = simRef.current?.latest;
    examEndStateRef.current = s ? { airborne: s[STATE.onGround] < 0.5, armed: s[STATE.armed] > 0.5 } : null;
    sceneRef.current?.setDefect(null);
    setInspect(null);
    simRef.current?.record(false);
    setExam(null);
  };
  endExamRef.current = endExam;

  /** 안내 음성이 끝나면 데모를 시작한다. 그사이 다른 것을 누르면 취소 */
  const briefingGen = useRef(0);
  const [briefing, setBriefing] = useState(false);
  const startAfterBriefing = (start: () => void) => {
    const gen = ++briefingGen.current;
    setBriefing(true);
    void whenQuiet().then(() => {
      if (gen !== briefingGen.current) return;
      setBriefing(false);
      start();
    });
  };
  const cancelBriefing = () => {
    briefingGen.current++;
    setBriefing(false);
    setInspect((v) => (v?.auto ? null : v)); // 데모 전 자동 점검도 멈춘다
    if (!examPreRef.current) sceneRef.current?.setDefect(null);
  };

  /** 데모 비행 전 자동 기체 점검: 부위를 차례로 가까이 보여 주며 구호를 외친다. 건너뛰면 바로 끝난다 */
  const skipInspectRef = useRef(false);
  const runDemoInspection = async (gen: number, defectChance?: number) => {
    const sc = sceneRef.current;
    const s = simRef.current?.latest;
    // 기체가 이착륙장에 시동 꺼진 채 서 있을 때만(날고 있으면 데모가 기체를 옮긴다)
    if (!sc || !s || s[STATE.onGround] < 0.5 || s[STATE.armed] > 0.5 || s[STATE.crashed] > 0.5) return;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const steps = walkSteps(sc.rotorCount, (i) => sc.rotorClockwise(i));
    const results: Record<string, StepResult> = {};
    // 가끔(낮은 확률, 1회차는 자주) 이상이 있는 기체: 찾아서 수리하는 모습을 보여 준다
    const defect = pickDefect(steps, sc.rotorCount, defectChance);
    sc.setDefect(defect?.kind ?? null, defect?.rotor);
    skipInspectRef.current = false;
    const alive = () => gen === briefingGen.current && !skipInspectRef.current;
    const pause = async () => {
      await whenQuiet(8000);
      await sleep(voiceOn ? 400 : 1600); // 음성이 없으면 읽을 시간을 준다
    };
    speak("비행 전 기체 점검부터 하겠습니다.", { mode: "interrupt" });
    for (let i = 0; i < steps.length && alive(); i++) {
      const step = steps[i];
      setInspect({ steps, i, results: { ...results }, auto: true });
      await sleep(1000); // 카메라가 부위로 가는 동안
      if (!alive()) break;
      if (defect && step.key === defect.stepKey) {
        results[step.key] = "bad";
        setInspect({
          steps,
          i,
          results: { ...results },
          auto: true,
          note: { text: `✗ 불량 발견: ${defect.text}`, tone: "bad" },
        });
        speak(`${step.text} 불량! ${defect.text}.`, { mode: "queue" });
        await pause();
        if (!alive()) break;
        sc.setDefect(null);
        setInspect({
          steps,
          i,
          results: { ...results },
          auto: true,
          note: { text: `🔧 수리 완료: ${defect.fix}`, tone: "ok" },
        });
        speak(`${defect.fix}, 수리 완료. 다시 확인합니다.`, { mode: "queue" });
        await pause();
        if (!alive()) break;
      }
      speak(step.callout, { mode: "queue" });
      await pause();
      results[step.key] = results[step.key] === "bad" ? "fixed" : "ok";
    }
    if (alive()) {
      setInspect({ steps, i: steps.length, results: { ...results }, auto: true });
      speak(DONE_CALLOUT, { mode: "queue" });
      await whenQuiet(6000);
      await sleep(1000);
    }
    if (gen === briefingGen.current) {
      if (skipInspectRef.current) stopSpeaking();
      sc.setDefect(null);
      setInspect(null);
    }
  };

  const toggleDemo = () => {
    if (demo || briefing) {
      endIncidentDemo();
      cancelBriefing();
      simRef.current?.demo(false);
      stopSpeaking();
    } else {
      if (guideRef.current) stopGuide({ discard: true });
      sceneRef.current?.overlay?.clearTrails();
      setRecorded(null);
      setLesson(null);
      setDemoTitle(`시험 코스 전체 · ${variantShort(variant)}`);
      // 시험은 GPS 모드로 시작한다(정상접근 및 착륙만 자세모드로 바꿔 난다)
      setGps(true);
      setShowChecklist(false);
      setInspect(null);
      // 실제 비행처럼 기체 점검부터 하고, 바람 안내를 다 듣고 나서 날기 시작한다(첫 구호가 안내에 묻히지 않게)
      const gen = ++briefingGen.current;
      setBriefing(true);
      void runDemoInspection(gen).then(() => {
        if (gen !== briefingGen.current) return;
        const brief = windBriefing(wind, true);
        speak(`이번 데모는 ${variantSpeech(variant)} ${brief ?? ""}`, { mode: "interrupt" });
        startAfterBriefing(() => simRef.current?.demo(true));
      });
    }
  };

  // ── 회차별 과정 ──
  /** 회차 설정을 맞춘다. fresh: 수색이면 실종자 자리를 새로(연습 시작). 데모는 지금 자리를 그대로 쓴다 */
  const applySetup = (w: Week, opts: { fresh?: boolean; demo?: boolean } = {}) => {
    endIncidentDemo();
    resetHeli();
    heliDemoAfter.current = undefined;
    // GPS 끊김 회차가 끊어 둔 신호는 새 회차에서 되돌린다(끊김은 회차가 다시 정함)
    setGpsSignal(true);
    setGps(w.setup.gps);
    setWind(w.setup.wind);
    // 방제 과정: 탱크 약액·속도 연동 유량을 회차대로 맞추고 살포 지도를 지운다(새 작업)
    if (sprayModeRef.current) {
      // 점검표 완료는 회차마다 새로(같은 날 앞 수업·다른 학생의 완료로 통과하지 않게)
      setSprayCheck(resetSprayCheckDone());
      // 회차가 정한 연습장(다랑이 등)으로, 없으면 과정의 기본 연습장으로
      const want: SpraySiteId = w.setup.site ?? spraySiteOf(scenarioRef.current);
      if (want !== site().id) loadSpraySite(want);
      setAutoInfo(NO_AUTO);
      setBreakPt(null);
      setBatterySwaps(0);
      sceneRef.current?.spray?.showIntruder(null);
      const sim = simRef.current;
      if (w.setup.liquid !== undefined) sim?.sprayLiquid(w.setup.liquid);
      sim?.sprayBattery(w.setup.battery ?? 100);
      const link = !!w.setup.speed_link;
      setSprayLink(link);
      sim?.sprayLink(link, site().planSpeed);
      sim?.sprayClear();
      setSprayResult(false);
      setSprayGoal(sprayGoalOf(w));
    }
    // 시설물 점검 과정: 회차 현장(교량·건물), 결함 새로, 짐벌 수평
    if (inspectModeRef.current) {
      loadInspect(weekInspectSite(w.setup.inspect_site, inspectSiteRef.current), inspectSeedOr());
      setGimbal({ pitch: 0, zoom: 1 });
    }
    // 수색·순찰 과정: 짐벌을 처음(45°·1×·열화상 끔)으로. 수색은 새 실종자 자리, 순찰은 임무를 처음부터
    if (searchModeRef.current || reconModeRef.current) {
      setGimbal({ pitch: 45, zoom: 1 });
      setThermal(false);
      sceneRef.current?.setThermal(false);
      // 수색 과정: 회차 환경(밤·날씨)
      if (searchModeRef.current)
        applySearchEnv(
          { night: !!w.setup.night, weather: w.setup.weather ?? "clear", spotlight: false },
          { quiet: true },
        );
      // 수색 과정: 회차 지형으로 바꾼다(바꾸면 실종자 자리도 새로)
      const tm = searchModeRef.current ? searchMapById(w.setup.terrain) : undefined;
      const mapChanged = !!tm && tm.id !== searchMapRef.current.id;
      if (mapChanged) chooseSearchMap(tm);
      if (searchModeRef.current && ((opts.fresh && !mapChanged) || opts.demo)) {
        if (opts.demo) {
          // 회차 데모는 늘 같은 배치(지도에 정해진 지형 + 고정 실종자 자리)로 난다:
          // 무작위 자리(빽빽한 수관 아래·먼 곳)에 따라 데모가 오보를 내거나 늦게 찾지 않게, 학생 연습 자리도 미리 보여 주지 않게
          // (수동 측정 시험 e2e/measure는 window.__searchDemoSeed로 다른 배치를 고정해 여러 번 잰다)
          searchSeedRef.current =
            (window as unknown as { __searchDemoSeed?: number }).__searchDemoSeed ??
            SEARCH_DEMO_SEEDS[searchMapRef.current.id] ??
            1;
          searchTerrainSeedRef.current = 0;
        } else rollSearch();
        searchTargetsKey.current = "";
        // 지난 자리의 수색 기록은 버린다(데모가 옛 자리로 가지 않게)
        setSearchStats(null);
        searchStatsRef.current = null;
        searchBelowRef.current = false; // 새 수색: 귀환 기준 기록도 처음부터
        simRef.current?.searchOn(
          JSON.stringify(searchMapRef.current),
          searchSeedRef.current,
          searchMapRef.current.start,
          searchTerrainSeedRef.current,
        );
        // 무작위 지형: 새 지형(높이·나무·등산로)을 다시 받는다
        searchTerrainRef.current = null;
        simRef.current?.searchTerrain();
        simRef.current?.searchCamera(45, 1);
        sceneRef.current?.search?.reveal(null);
        setRevealed(false);
        setSearchPattern(null);
        setSearchResult(false);
        setTimeout(() => simRef.current?.searchGrid(), 300);
      }
      if (reconModeRef.current) {
        // 교육 과정 회차는 격자 시가지에서(송도를 골라 두었어도)
        reconWeekRef.current = true;
        // 회차가 정한 상황(도주 차량 등)·밤
        reconMustRef.current = w.setup.must ?? [];
        if (!!w.setup.night !== reconNightRef.current) setReconNight(!!w.setup.night);
        if (!w.setup.night && thermalRef.current) setThermal(false);
      }
      if (reconModeRef.current && opts.fresh) newReconMission({ quiet: true });
      // 송도(실제 지형)를 띄워 둔 채 회차를 고르면 격자 시가지로 바꾼다(회차가 정한 상황은 그대로)
      else if (reconModeRef.current && isSongdo(reconAreaRef.current)) newReconMission({ quiet: true, keepMust: true });
      else if (reconModeRef.current) {
        batteryWarned.current = 0;
        setReconStats(null);
        reconStatsRef.current = null;
        setReconPanel(null);
        if (spotRef.current) showReconSpot(null); // 현장 보기 중이면 끝내고 조종 키를 되살린다
        setReconCard(null);
      }
    }
    // FPV 과정: 회차 코스로 바꾸고 앵글/아크로를 맞춘다
    if (fpvModeRef.current) {
      const c = w.setup.course ? findCourse(w.setup.course) : undefined;
      if (c && c.id !== fpvCourseRef.current.id) chooseFpvCourse(c);
      setAcroRef.current(!!w.setup.acro);
    }
    if (w.setup.display === "all") setDisplay((d) => ({ ...d, hud: true, refLine: true, zones: true, help: true }));
    setOpenPanel(null);
    setRecorded(null);
  };
  const selectWeek = (id: string) => {
    const sc = (Object.keys(CURRICULA) as ScenarioId[]).find((k) => CURRICULA[k].weeks.some((w) => w.id === id));
    if (!sc) return;
    setWeekIds((v) => ({ ...v, [sc]: id }));
    safeSet(weekKey(sc), id);
  };
  /** 회차의 시작 지점("pad" = 방제 연습장 이착륙장, "fpv" = 지금 FPV 코스 출발 패드) */
  const startOf = (w: Week): [number, number] =>
    w.setup.start === "pad"
      ? site().map.pad
      : w.setup.start === "fpv"
        ? fpvCourseRef.current.start
        : w.setup.start === "search"
          ? searchMapRef.current.start
          : w.setup.start === "recon"
            ? reconMapRef.current.start
            : w.setup.start === "inspect"
              ? INSPECT_SITES[weekInspectSite(w.setup.inspect_site, inspectSiteRef.current)].start
              : coursePoint(w.setup.start);
  const lessonDemo = (base: Week) => {
    const w = scenarioRef.current === "exam1" ? weekForVariant(base, variant) : base;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing(); // 앞 데모의 안내·자동 점검(심어 둔 이상 포함)을 멈춘다
    setShowCurriculum(false);
    setLesson(null);
    // 안내를 듣는 동안 앞 데모가 계속 날지 않게 먼저 멈춘다
    if (demo) simRef.current?.demo(false);
    simRef.current?.orbit(false);
    applySetup(w, { demo: true });
    // 순찰: 회차가 꼭 필요로 하는 상황(도주 차량 등)이 지금 시가지에 없으면 새로 만든다
    if (reconModeRef.current && w.setup.must?.length) {
      const has = reconMapRef.current.pois.map((p) => p.id);
      if (!w.setup.must.every((id) => has.includes(id))) newReconMission({ quiet: true });
    }
    incidentDemoRef.current = null;
    // 방제 심화 상황 회차(사람 접근·약액 소진·배터리 부족·GPS 끊김)는 실제 자동 비행으로 상황까지 보여 준다
    const autoOp = (w.demo as { op?: string; kind?: string; dir?: string }[]).find((op) => op.op === "auto_demo");
    const breakOn = w.steps
      .map((st) => (st.check as { auto_break?: string }).auto_break)
      .find((v): v is string => typeof v === "string");
    const incident =
      sprayModeRef.current &&
      !!autoOp &&
      (!!w.setup.intrusion || w.setup.gps_loss_after_s !== undefined || breakOn !== undefined);
    // 방제 데모는 살포를 보여 주므로 약액을 가득 채우고 시작한다(회차 설정이 0L여도 — 채우기는 학생 연습 몫).
    // 약액 소진 회차는 회차 설정(적게 넣음)대로 시작해야 떨어지는 장면이 나온다
    if (
      sprayModeRef.current &&
      breakOn !== "liquid" &&
      (w.demo as { op?: string; on?: boolean }[]).some((op) => (op.op === "spray" && op.on) || op.op === "auto_demo")
    )
      simRef.current?.sprayFill(1000);
    sceneRef.current?.overlay?.clearTrails();
    trailRef.current.length = 0;
    // FPV 과정의 코스 데모: 회차 코스를 자동 조종으로 돈다
    const fpvOp = (w.demo as { op?: string; laps?: number }[]).find((op) => op.op === "fpv_course");
    if (fpvModeRef.current && fpvOp) {
      fpvCourseDemo(fpvOp.laps ?? 1, true);
      return;
    }
    const title = `${w.week}회차 데모 · ${w.title}`;
    setDemoTitle(title);
    // 산림: 조종자 자리에서는 임도~임분 사이 나무에 가려 기체가 안 보인다 → 데모는 따라가기 시점으로
    if (scenarioRef.current === "forest" && view === "pilot") {
      setView("chase");
      toastRef.current("나무에 가려 잘 안 보여 따라가기 시점으로 바꿨습니다(위 시점 버튼으로 바꿀 수 있음)", "info");
    }
    // 수색 데모는 지금 실종자 자리로 보고한다: 안내를 듣는 동안 수색 기록을 새로 받아 둔다
    if (searchModeRef.current) simRef.current?.searchGrid();
    const start = () => {
      speak(
        `${w.week}회차 데모를 시작합니다. ${politeKo(w.summary)} ${windBriefing(w.setup.wind, w.setup.gps) ?? ""}`,
        {
          mode: "interrupt",
        },
      );
      startAfterBriefing(async () => {
        // 지형이 있는 연습장(산림·다랑이)은 지형을 받은 뒤에 경로를 만든다(높이가 지형을 따름)
        for (let k = 0; k < 30 && sprayModeRef.current && site().terrain && !searchTerrainRef.current; k++)
          await new Promise((r) => setTimeout(r, 100));
        // 앞 데모가 끝나며 제목이 지워졌을 수 있다
        setDemoTitle(title);
        if (incident && autoOp) {
          // 앞 데모가 공중에 남겨 둔 자리에서 시작하지 않게 이착륙장에서(새 위치가 올 때까지 잠깐 기다림)
          const gen0 = briefingGen.current;
          simRef.current?.reset(site().map.pad);
          await new Promise((r) => setTimeout(r, 400));
          // 그사이 다른 연습·과정으로 옮겼으면 시작하지 않는다
          if (gen0 !== briefingGen.current || !sprayModeRef.current) return;
          const a = autoDemoCtx();
          const lines = autoDemoLines(autoOp, a);
          incidentDemoRef.current = {
            // 데모는 이륙·첫 줄까지 가는 시간을 더해 살포하는 도중에 끊기게
            gpsAfter: w.setup.gps_loss_after_s === undefined ? undefined : w.setup.gps_loss_after_s + 25,
            intrusion: !!w.setup.intrusion,
            phase: "auto",
            title,
          };
          startAuto(lines, a.speed, a.height, autoOp.kind === "ab" ? "ab" : "auto", { ground: true });
          setDemoTitle(title);
          return;
        }
        // 순찰 데모(선회·추적 제외)는 데모 조종사가 '보이는 것'으로 판단해 난다
        const rop = (
          w.demo as { op?: string; orbit?: boolean; chase?: boolean; observe?: boolean; thermal?: boolean }[]
        ).find((op) => op.op === "recon_demo");
        if (reconModeRef.current && rop && !rop.orbit && !rop.chase) {
          startReconPilot(title, {
            observe: rop.observe !== false,
            thermal: !!rop.thermal,
            night: reconNightRef.current,
          });
          return;
        }
        // 점검 데모: 점검 계획대로 훑으며 카메라에 보이는 결함만 보고
        const iop = (w.demo as { op?: string; count?: number; only?: "under" }[]).find(
          (op) => op.op === "inspect_demo",
        );
        if (inspectModeRef.current && iop) {
          startInspectPilot(title, { count: iop.count ?? 0, only: iop.only });
          return;
        }
        // 수색 데모(탐색·보고)는 데모 조종사가 '카메라에 보이는 실종자'만 보고 판단해 난다
        const sop = (
          w.demo as {
            op?: string;
            legs?: number;
            reports?: number;
            thermal?: boolean;
            pattern?: "square" | "sector";
            drop?: boolean;
          }[]
        ).find((op) => op.op === "search_demo");
        if (searchModeRef.current && sop) {
          const tr = searchTerrainRef.current;
          // 신고받은 '마지막으로 본 자리': 보이는 곳(수관 밖)에 있는 첫 실종자 근처(정확한 자리는 모른다)
          const trees = tr?.info.trees ?? [];
          const ts = [...(searchStatsRef.current?.targets ?? [])].sort(
            (a, b) =>
              Number(trees.some(([x, y, , , r]) => Math.hypot(x - a.pos[0], y - a.pos[1]) < r + 0.8)) -
              Number(trees.some(([x, y, , , r]) => Math.hypot(x - b.pos[0], y - b.pos[1]) < r + 0.8)),
          );
          heliDemoAfter.current = w.setup.heli_after_s;
          // 신고자 진술은 정확하지 않다: 실제 자리에서 seed로 정한 방향으로 20~30m 어긋난 곳을 알려 주고,
          // 화면에는 반경 30m 불확실 원으로 보인다(데모가 정답 자리를 엿보지 않게)
          const lastSeen = ts[0] ? witnessSpot(ts[0].pos, searchSeedRef.current, searchMapRef.current.area) : undefined;
          const env = searchEnvRef.current;
          const thermalOn = !!sop.thermal;
          startSearchPilot(title, {
            legs: sop.legs ?? 0,
            reports: sop.reports ?? 0,
            thermal: thermalOn,
            pattern: sop.pattern,
            drop: !!sop.drop,
            lastSeen,
            lastSeenR: WITNESS_R,
            env: { night: env.night, weather: env.weather },
            detectRange: searchMapRef.current.detect_range_m * visibility(env, thermalOn),
            ...(tr
              ? {
                  top: topSampler(tr.info, tr.heights),
                  // 물 위면 수면(호수·물길 바닥이 아니라)
                  ground: (x: number, y: number) =>
                    Math.max(heightAt(tr.info, tr.heights, x, y), tr.info.water?.max_level ?? -Infinity),
                }
              : {}),
            wind: [
              -Math.sin((w.setup.wind.fromDeg * Math.PI) / 180) * w.setup.wind.speed,
              -Math.cos((w.setup.wind.fromDeg * Math.PI) / 180) * w.setup.wind.speed,
            ],
          });
          return;
        }
        // 수색·순찰 데모 표시는 지금 지도·실종자 자리로 풀어 쓴다
        const wantReports = (w.demo as { op?: string; reports?: number }[]).reduce(
          (n, op) => (op.op === "search_demo" ? Math.max(n, op.reports ?? 0) : n),
          0,
        );
        if (searchModeRef.current && wantReports > (searchStatsRef.current?.targets.length ?? 0))
          toastRef.current(
            "실종자 자리를 아직 받지 못해 발견 보고 장면을 건너뜁니다 — 잠시 뒤 다시 눌러 보세요",
            "warn",
          );
        const ops = expandDemo(w.demo, {
          search: searchModeRef.current
            ? {
                map: searchMapRef.current,
                // 걷는 사람은 데모 중에 자리를 옮기므로 보고 순서에서 뒤로, 나무 수관 밑에 가린 사람도 뒤로
                // (위에서 내려다보는 카메라로는 빽빽한 솔숲 아래가 보이지 않는다 — 데모는 보이는 사람부터 보고)
                targets: [...(searchStatsRef.current?.targets ?? [])]
                  .map((t) => {
                    const trees = searchTerrainRef.current?.info.trees ?? [];
                    const hidden = trees.some(([x, y, , , r]) => Math.hypot(x - t.pos[0], y - t.pos[1]) < r + 0.8);
                    return { t, rank: (t.walk_to ? 1 : 0) + (hidden ? 2 : 0) };
                  })
                  .sort((a, b) => a.rank - b.rank)
                  .map(({ t }) => t.pos),
                // 지형이 있으면 지면·나무 위로 날고, 실종자 높이에 맞춰 짐벌을 숙인다
                ...(searchTerrainRef.current
                  ? {
                      top: topSampler(searchTerrainRef.current.info, searchTerrainRef.current.heights),
                      ground: (x: number, y: number) =>
                        heightAt(searchTerrainRef.current!.info, searchTerrainRef.current!.heights, x, y),
                    }
                  : {}),
                // 회차 바람(ENU 속도): 물품을 바람 위쪽에서 떨어뜨린다 — sim-core wind.rs mean_velocity와 같은 방향
                wind: [
                  -Math.sin((w.setup.wind.fromDeg * Math.PI) / 180) * w.setup.wind.speed,
                  -Math.cos((w.setup.wind.fromDeg * Math.PI) / 180) * w.setup.wind.speed,
                ] as [number, number],
              }
            : undefined,
          recon: reconModeRef.current ? reconMapRef.current : undefined,
          auto: sprayModeRef.current ? autoDemoCtx() : undefined,
        });
        simRef.current?.lessonDemo(JSON.stringify(ops));
      });
    };
    if (!w.demo_inspect) return start();
    // 첫 회차 데모는 비행 전 기체 점검(구호)부터 보여 준다
    setShowChecklist(false);
    setInspect(null);
    const gen = ++briefingGen.current;
    setBriefing(true);
    void runDemoInspection(gen, w.defect_chance).then(() => {
      if (gen === briefingGen.current) start();
    });
  };
  // ── 가이드 비행 ──
  const sayAll = (items: Say[]) => {
    for (const x of items) speak(x.text, { mode: x.mode, keep: x.keep, group: x.group });
  };
  /** 가이드를 끝낸다. 시험 코스 전체를 날던 중 그만두면 기록은 버린다 */
  const stopGuide = (opts: { discard?: boolean } = {}) => {
    const g = guideRef.current;
    guideRef.current = null;
    listenerRef.current?.stop();
    listenerRef.current = null;
    setListenState(null);
    setGuideView(null);
    sceneRef.current?.overlay?.setGuideTarget(null);
    sceneRef.current?.overlay?.clearLesson();
    if (g?.recording && recordingRef.current) {
      if (opts.discard) discardRef.current = true;
      simRef.current?.record(false);
      recordingRef.current = false;
    }
  };
  /** 구호 듣기(마이크): 듣는 중인 인식기와 상태, 안내 음성이 끝난 시각(이전에 시작된 말은 안내 소리로 본다) */
  const listenerRef = useRef<CallListener | null>(null);
  const [listenState, setListenState] = useState<ListenState | null>(null);
  const ttsBusyUntil = useRef(0);
  const startGuide = async (maneuver: string, detail: Detail, gopts: GuideOptions = {}) => {
    setGuideStartOpen(false);
    const sim = simRef.current;
    if (!sim) return;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    if (demo) sim.demo(false);
    setLesson(null);
    setInspect(null);
    setShowChecklist(false);
    setOpenPanel(null);
    finishRecordingFirst(false);
    sim.rth(false);
    sim.reset(coursePoint("H"));
    // 1종 실기는 GPS 모드로 시작한다(비상착륙 뒤 정상접근만 자세모드 — 가이드가 바꾸는 때를 알려 준다)
    setGps(true);
    sceneRef.current?.overlay?.clearTrails();
    setRecorded(null);
    const { segments, refPath } = await sim.guideCourse(maneuver, variant);
    sceneRef.current?.overlay?.showLesson(refPath, segments);
    const run = new GuideRun(buildSteps(segments), detail, variant, stickMode, inputSource === "키보드", gopts);
    if (gopts.listenCalls) {
      const l = new CallListener(
        (text, startedAt) => {
          const g = guideRef.current;
          // 안내 음성이 나오는 중에 시작된 말은 스피커 소리일 수 있어 버린다
          if (!g || startedAt < ttsBusyUntil.current) return;
          sayAll(g.run.hearCall(text, performance.now() / 1000));
          setGuideView(g.run.current);
        },
        (st) => {
          setListenState(st);
          if (st === "denied") toastRef.current("마이크를 쓸 수 없어 구호 듣기를 껐습니다(브라우저 권한 확인)", "warn");
        },
      );
      listenerRef.current = l;
      l.start();
    }
    const full = maneuver === "";
    // 시험 코스 전체는 기록해서 끝나면 자동 채점 결과도 보여 준다
    if (full) {
      recordStartRef.current = new Date();
      recordedDemoRef.current = false;
      recordKindRef.current = "practice";
      recordVariantRef.current = variant;
      discardRef.current = false;
      recDamageRef.current = [];
      recordingRef.current = true;
      sim.record(true);
    }
    const title = `가이드 비행 · ${full ? "시험 코스 전체" : maneuverName(maneuver)}`;
    guideRef.current = { run, title, full, recording: full };
    setGuideResults([]);
    speak(`${title}${objParticle(title)} 시작합니다.`, { mode: "interrupt", keep: true });
    sayAll(run.start(performance.now() / 1000));
    setGuideView(run.current);
  };
  // 상태가 바뀔 때마다 가이드 진행·교정
  useEffect(() => {
    const g = guideRef.current;
    if (!g || !hud || rp) return;
    const run = g.run;
    if (run.finished) return;
    if (hud.crashed) {
      speak("추락했습니다. 가이드 비행을 멈춥니다. 이착륙장으로 리셋한 뒤 다시 시작하세요.", { mode: "interrupt" });
      toastRef.current("추락해서 가이드 비행을 멈췄습니다", "bad");
      stopGuide({ discard: true });
      return;
    }
    run.mode = stickMode;
    run.keyboard = inputSource === "키보드";
    if (isSpeaking()) ttsBusyUntil.current = performance.now() + 500;
    const said = run.update(
      {
        x: hud.x,
        y: hud.y,
        alt: hud.alt,
        heading: hud.heading > 180 ? hud.heading - 360 : hud.heading,
        onGround: hud.onGround,
        armed: hud.armed,
        speed: hud.speed,
        gpsActive: hud.gps.active,
        crashed: hud.crashed,
        windX: hud.windX,
        windY: hud.windY,
        sticks: hud.sticks,
      },
      // 리셋하면 시뮬레이터 시간이 0으로 돌아가므로 벽시계로 센다
      performance.now() / 1000,
      !isSpeaking(),
    );
    sayAll(said);
    const v = run.current;
    setGuideView(v);
    const s = v.step;
    const showTarget = s && !v.done && s.kind !== "arm" && s.kind !== "ground";
    sceneRef.current?.overlay?.setGuideTarget(showTarget ? s.target : null, v.status);
    if (run.finished) {
      setGuideResults(run.summary());
      sceneRef.current?.overlay?.setGuideTarget(null);
      listenerRef.current?.stop();
      listenerRef.current = null;
      setListenState(null);
      if (g.recording && recordingRef.current) {
        simRef.current?.record(false);
        recordingRef.current = false;
        g.recording = false;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud]);

  const startLesson = (base: Week) => {
    // 방향이 있는 회차(삼각·원주·비상·측풍)는 🧭 코스 방향에 맞춘다
    const w = scenarioRef.current === "exam1" ? weekForVariant(base, variant) : base;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    setShowCurriculum(false);
    if (demo) simRef.current?.demo(false);
    applySetup(w, { fresh: true });
    finishRecordingFirst(false);
    simRef.current?.rth(false);
    simRef.current?.reset(startOf(w));
    sceneRef.current?.overlay?.clearTrails();
    const [x, y] = startOf(w);
    lessonRt.current = { origin: [x, y], holdStart: -1, lastT: 0, counted: 0, wasArmed: false };
    lessonPreRef.current = null;
    // 점검이 들어 있는 회차는 점검표를 새로 쓴다(앞 비행의 표시가 남아 단계가 저절로 넘어가지 않게)
    if (w.steps.some((s) => s.check.checklist !== undefined || s.check.inspect)) resetChecklist();
    setLesson({ week: w, step: 0, done: false });
    if (w.steps[0]) speak(`${w.week}회차 연습. ${w.steps[0].say}`, { mode: "interrupt" });
    // 첫 단계가 기체 점검이면 바로 점검 창을 연다
    if (w.steps[0]?.check.inspect) {
      setShowChecklist(false);
      openLessonInspect(w);
    }
  };
  const lessonGoto = (step: number) => {
    if (!lesson) return;
    const h = hudRef.current;
    lessonRt.current = {
      ...lessonRt.current,
      origin: h ? [h.x, h.y] : lessonRt.current.origin,
      holdStart: -1,
      counted: 0,
    };
    setCoachView({ items: [], hold: 0 }); // 앞 단계의 확인 항목이 잠깐 남아 보이지 않게
    if (step >= lesson.week.steps.length) {
      setLesson({ ...lesson, step: lesson.week.steps.length - 1, done: true });
      void pushDone(account.session?.user.id, lesson.week.id, markDone(lesson.week.id));
      speak(`${lesson.week.week}회차 연습의 모든 단계를 마쳤습니다. 잘했습니다.`);
    } else {
      setLesson({ ...lesson, step, done: false });
      speak(lesson.week.steps[step].say);
    }
  };
  const mockExamFromWeek = (w: Week) => {
    setShowCurriculum(false);
    setLesson(null);
    setGps(w.setup.gps);
    setWind(w.setup.wind);
    setExamConfirm(true);
  };

  /**
   * 기록을 끝내고 결과를 남긴다(리셋하면 시뮬레이터가 진행 중 기록을 버리므로 먼저 끝낸다).
   * `ask`면 물어본다. 취소하면 false
   */
  const finishRecordingFirst = (ask: boolean): boolean => {
    if (!recordingRef.current) return true;
    if (
      ask &&
      !window.confirm(
        exam
          ? "모의 평가 중입니다. 평가를 끝내고(채점) 이착륙장으로 옮길까요?"
          : "기록 중입니다. 기록을 끝내고 이착륙장으로 옮길까요? 지금까지의 비행은 결과 창에 남습니다.",
      )
    )
      return false;
    if (missionRecRef.current)
      recEndRef.current = {
        trail: trailRef.current.slice(),
        seen: searchSeenRef.current,
        grid: sprayGridRef.current,
        goal: sprayGoalRef.current,
      };
    if (exam) endExam(false);
    else simRef.current?.record(false);
    recordingRef.current = false;
    return true;
  };

  /** 이착륙장으로 리셋. 추락 안내 창에서 누르면 묻지 않고 기록을 끝낸다 */
  const resetToPad = (opts: { ask?: boolean } = {}) => {
    endIncidentDemo();
    if (!finishRecordingFirst(opts.ask ?? true)) return;
    cancelBriefing();
    simRef.current?.reset(
      sprayModeRef.current
        ? site().map.pad
        : fpvModeRef.current
          ? fpvCourseRef.current.start
          : searchModeRef.current
            ? searchMapRef.current.start
            : reconModeRef.current
              ? reconMapRef.current.start
              : inspectModeRef.current
                ? INSPECT_SITES[inspectSiteRef.current].start
                : coursePoint("H"),
      fpvModeRef.current ? (fpvCourseRef.current.start_heading_deg ?? 0) : 0,
    );
    sceneRef.current?.overlay?.clearTrails();
    // 방제는 살포 지도가 남으므로 길도 남긴다(순간이동 구간은 끊어 그림), 다른 과정은 처음부터
    if (!sprayModeRef.current) trailRef.current.length = 0;
    // 순찰은 리셋하면 임무를 처음부터(배터리 새로): 경고·지난 결과도 처음부터
    if (reconModeRef.current) {
      batteryWarned.current = 0;
      setReconStats(null);
      reconStatsRef.current = null;
      setReconPanel(null);
      if (spotRef.current) showReconSpot(null); // 현장 보기 중이면 끝내고 조종 키를 되살린다
      setReconCard(null);
    }
    // 가이드 비행 중이면 가이드를 끝낸다(기록이 끝났으므로 이어 가면 단계·채점이 맞지 않음)
    const guiding = !!guideRef.current;
    if (guiding) stopGuide();
    toastRef.current(
      `${
        reconModeRef.current || searchModeRef.current
          ? "출발점으로 옮겼습니다 — 시동이 꺼졌고 배터리를 새것으로 바꿨습니다"
          : "이착륙장으로 옮겼습니다 — 시동이 꺼졌습니다"
      }${guiding ? ". 가이드 비행은 처음부터 다시 시작하세요" : ""}`,
      "info",
    );
  };

  /** 방제 과정에서 만든 방제기를 쓰고 있나(나갈 때 기본 기체로 돌린다) */
  const sprayBuiltRef = useRef(false);
  /** 고른 방제기의 비행 제원(살포 장치가 있을 때만) */
  const sprayBuildJson = (): string | undefined => {
    const j = activeAirframeJson("agri");
    if (!j) return undefined;
    return (JSON.parse(j) as { spray?: unknown }).spray ? j : undefined;
  };
  /** 방제 실무(논)·산림 방제로: 하던 연습·데모·가이드를 멈추고 그 연습장으로 옮긴다. 기록 중에 취소하면 false */
  /** 방제 연습장(평지 논·산림·다랑이)을 바꿔 올린다: 시뮬레이터 살포 장치·지도, 장면, 지형(있으면) */
  const loadSpraySite = (id: SpraySiteId) => {
    setSpraySite(id);
    setSiteVersion((v) => v + 1);
    simRef.current?.sprayOn(site().mapJson, site().rulesJson, site().map.pad);
    sceneRef.current?.enterSpray(site().map);
    sceneRef.current?.spray?.setHeatVisible(sprayHeat);
    // 산림·다랑이: 지형을 받아 그린다(onSearchTerrain)
    searchTerrainRef.current = null;
    if (site().terrain) simRef.current?.searchTerrain();
    setSprayStats(null);
    setSprayResult(false);
  };
  const enterSpray = (
    id: SpraySiteId = "spray",
    course: ScenarioId = id === "forest" ? "forest" : "spray",
  ): boolean => {
    if (!finishRecordingFirst(true)) return false;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    if (demo) simRef.current?.demo(false);
    stopSpeaking();
    setLesson(null);
    setSprayGoal(null);
    setInspect(null);
    setRecorded(null);
    setShowCurriculum(false);
    setOpenPanel(null);
    sceneRef.current?.overlay?.clearTrails();
    // 만든 방제기(드론 만들기에서 고른 기체)가 있으면 그 기체로: 살포 장치가 있어야 한다
    const built = sprayBuildJson();
    if (built) simRef.current?.setAirframe(MAIN_AIRFRAME_URL, built);
    sprayBuiltRef.current = !!built;
    loadSpraySite(id);
    sprayModeRef.current = true;
    setScenario(course);
    setSprayStats(null);
    setSprayResult(false);
    // 방제는 보통 GPS 모드로 위치를 잡고 줄을 맞춰 난다
    setGps(true);
    if (!phoneRef.current) setOpenPanel("spray"); // 좁은 화면에서는 ☰에서 연다
    if (id === "forest") {
      toastRef.current(
        "산림 방제 연습장 — 나무보다 높이 올라 임분으로 가서, 등고선을 따라 수관 위 3~5m로 날며 F 키로 살포하세요",
        "ok",
      );
      speak(
        "산림 방제 연습장입니다. 이륙하면 먼저 나무보다 높이 올라가세요. 임분 위에서는 등고선을 따라 수관 위 3에서 5미터로 날며 살포합니다.",
        { mode: "interrupt" },
      );
    } else {
      const crop = site().map.fields[0]?.crop ?? "작물";
      toastRef.current(
        `방제 연습장(${crop}) — 약액을 채우고, 시동 후 작물 위 2~3m로 날며 F 키로 살포를 켜세요. 목표 ${site().q.target_rate_lpha}L/ha`,
        "ok",
      );
      speak(`방제 연습장입니다. 약액을 채우고 시동을 건 뒤, ${crop} 위 2에서 3미터 높이로 날며 살포를 켜세요.`, {
        mode: "interrupt",
      });
    }
    return true;
  };
  /** 실기시험장으로 돌아간다 */
  const exitSpray = () => {
    endIncidentDemo();
    stopSpeaking();
    if (demo) simRef.current?.demo(false);
    setLesson(null);
    setShowCurriculum(false);
    setSprayTool(null);
    simRef.current?.sprayOff(coursePoint("H"));
    // 만든 방제기로 날았으면 기본 기체로 돌려놓는다
    if (sprayBuiltRef.current) simRef.current?.setAirframe(MAIN_AIRFRAME_URL);
    sprayBuiltRef.current = false;
    sceneRef.current?.exitSpray();
    searchTerrainRef.current = null;
    sceneRef.current?.overlay?.clearTrails();
    sprayModeRef.current = false;
    setScenario("exam1");
    if (view === "chase" || view === "top") setView("pilot");
    setSprayHud(null);
    setSprayStats(null);
    setSprayResult(false);
    setOpenPanel(null);
  };
  /** 살포 스위치(F 키) */
  const toggleSpraySwitch = () => {
    const sp = simRef.current?.latestSpray;
    if (!sp) return;
    const on = sp[SPRAY.switchOn] < 0.5;
    if (on && sp[SPRAY.liquidL] <= 0.01) {
      toastRef.current("약액이 비어 있습니다 — 착륙해 시동을 끄고 '방제 설정'에서 채우세요", "warn");
      return;
    }
    simRef.current?.spraySwitch(on);
  };
  toggleSprayRef.current = toggleSpraySwitch;

  /** 방제 심화 데모: 이착륙장에서 이륙해 기본 계획(필지 자동 경로·A-B)으로 자동 비행 */
  const autoDemoCtx = () => {
    const f = site().map.fields[0];
    const swath = sprayCfg ? planSwath(site(), sprayCfg.swath_m, sprayCfg.ref_height_m) : 5;
    const height = (site().ops.alt_above_crop_m[0] + site().ops.alt_above_crop_m[1]) / 2;
    const speed = Math.min(site().planSpeed, Math.round(site().ops.speed_max_mps * 0.9 * 10) / 10);
    const tr = searchTerrainRef.current;
    const ground = (x: number, y: number) => (tr ? heightAt(tr.info, tr.heights, x, y) : 0);
    return {
      field: f.polygon,
      fields: site().map.fields.map((q) => q.polygon),
      exclude: (site().map.no_spray ?? []).map((z) => z.polygon),
      cropH: f.crop_height_m,
      pad: site().map.pad,
      swath,
      height,
      speed,
      ground,
      safeAlt: site().map.safe_alt_m,
    };
  };

  /** 방제 자동 비행 시작(작업 계획의 줄): 지금 자리에서 줄마다 살포하며 날고 이착륙장으로 돌아와 착륙 */
  const startAuto = (
    lines: PlanLine[],
    speed: number,
    height: number,
    kind: "auto" | "ab" = "auto",
    opts: { resume?: boolean; ground?: boolean } = {},
  ) => {
    const sim = simRef.current;
    const s = sim?.latest;
    // 학생은 이륙한 뒤에 시작한다. 상황 데모는 이착륙장에서 바로(자동 이륙)
    if (!sim || !s || (s[STATE.onGround] > 0.5 && !opts.ground)) return false;
    if (!opts.resume) autoPlanRef.current = { lines, speed, height, kind };
    returningRef.current = false;
    const f = site().map.fields[0];
    const tr = searchTerrainRef.current;
    // 지형이 있는 연습장(다랑이·산림)인데 아직 지형을 못 받았으면 땅 높이를 0으로 잘못 계산하므로 시작하지 않는다
    if (site().terrain && !tr) {
      toastRef.current("지형을 불러오는 중입니다 — 잠시 뒤 다시 시작하세요", "warn");
      return false;
    }
    const ground = (x: number, y: number) => (tr ? heightAt(tr.info, tr.heights, x, y) : 0);
    // 비행 고도(스키드) = 지면 + 작물(수관) 높이 + 계획 높이. 경계 밖 속도 붙이는 구간도 같은 높이로
    const z = (x: number, y: number) => ground(x, y) + f.crop_height_m + height;
    const pad = site().map.pad;
    const safe = site().map.safe_alt_m ?? z(pad[0], pad[1]);
    const ops = autoOps(
      { x: s[STATE.x], y: s[STATE.y], alt: s[STATE.skidAlt], heading: s[STATE.headingDeg] },
      lines,
      speed,
      z,
      pad,
      safe,
      (site().map.no_spray ?? []).map((q) => q.polygon),
    );
    // 유량을 이 속도·살포폭에 맞추고 속도 연동으로(느려지면 적게, 멈추면 끔)
    const cfg = sprayCfg;
    if (cfg) {
      const sw = planSwath(site(), cfg.swath_m, cfg.ref_height_m);
      sim.sprayFlow(Math.min(cfg.max_flow_lpm, (site().q.target_rate_lpha * speed * sw * 60) / 10_000));
    }
    setSprayLink(true);
    sim.sprayLink(true, speed);
    sim.spraySwitch(false);
    setOpenPanel(null);
    setDemoTitle(`자동 비행 · ${lines.length}줄`);
    setAuto({ paused: false });
    setAutoInfo(
      opts.resume
        ? { ...autoInfoRef.current, done: false, resumed: true }
        : { started: kind, done: false, intrusion: "none", gps: autoInfoRef.current.gps },
    );
    if (!opts.resume) setBreakPt(null);
    intrusionRt.current = { at: 0, startT: s[STATE.t] };
    sim.autoStart(JSON.stringify(ops));
    speak(
      opts.resume
        ? `중단점에서 이어 합니다. 남은 ${lines.length}줄을 뿌리고 이착륙장으로 돌아옵니다.`
        : `자동 비행을 시작합니다. ${lines.length}줄을 뿌리고 이착륙장으로 돌아옵니다.${incidentDemoRef.current ? "" : " 스틱을 움직이면 멈춥니다."}`,
      { mode: "interrupt" },
    );
    return true;
  };
  /** 비행 고도 함수와 이착륙장·안전 고도(자동 비행 경로용) */
  const autoGeom = (height: number) => {
    const f = site().map.fields[0];
    const tr = searchTerrainRef.current;
    const ground = (x: number, y: number) => (tr ? heightAt(tr.info, tr.heights, x, y) : 0);
    const z = (x: number, y: number) => ground(x, y) + f.crop_height_m + height;
    const pad = site().map.pad;
    return { z, pad, safe: site().map.safe_alt_m ?? z(pad[0], pad[1]) };
  };
  /** 약액이 떨어지거나 배터리가 귀환 기준 아래로: 중단점을 남기고 이착륙장으로 돌아와 착륙(실제 방제 드론처럼) */
  const breakAndReturn = (reason: "liquid" | "battery") => {
    const sim = simRef.current;
    const s = sim?.latest;
    const plan = autoPlanRef.current;
    if (!sim || !s || !plan || !autoRef.current || returningRef.current || s[STATE.onGround] > 0.5) return;
    const at: [number, number] = [s[STATE.x], s[STATE.y]];
    // 이어 하는 비행에서 또 멈추면 원래 계획에서 지금 자리의 줄을 찾는다
    setBreakPt({ line: lineAt(plan.lines, at), at, reason });
    setAutoInfo({ ...autoInfoRef.current, broke: reason });
    const g = autoGeom(plan.height);
    const ops = autoOps(
      { x: at[0], y: at[1], alt: s[STATE.skidAlt], heading: s[STATE.headingDeg] },
      [],
      plan.speed,
      g.z,
      g.pad,
      g.safe,
      (site().map.no_spray ?? []).map((q) => q.polygon),
    );
    returningRef.current = true;
    // 상황 데모: 돌아와 내리는 동안은 다음 장면(보충·이어 하기)을 기다린다
    if (incidentDemoRef.current) incidentDemoRef.current.phase = "wait";
    sim.spraySwitch(false);
    setAuto({ paused: false });
    setDemoTitle(reason === "liquid" ? "귀환 · 약액 소진(중단점 저장)" : "귀환 · 배터리 부족(중단점 저장)");
    sim.autoStart(JSON.stringify(ops));
    const why = reason === "liquid" ? "약액이 떨어졌습니다" : "배터리가 귀환 기준 아래로 내려갔습니다";
    toastRef.current(`${why} — 중단점을 저장하고 이착륙장으로 돌아옵니다`, "warn");
    speak(`${why}. 중단점을 저장하고 돌아옵니다.`, { mode: "interrupt" });
  };
  /** 중단점에서 이어 하기: 이륙한 뒤 남은 줄을 같은 속도·높이로 */
  /** 이어서 날기 시작했으면 true */
  const resumeFromBreak = (ground = false): boolean => {
    const plan = autoPlanRef.current;
    if (!plan || !breakPt) return false;
    const lines = resumeLines(plan.lines, breakPt.line, breakPt.at);
    if (!lines.length) {
      setBreakPt(null);
      toastRef.current("남은 줄이 없습니다 — 작업이 끝났습니다", "info");
      return false;
    }
    return startAuto(lines, plan.speed, plan.height, plan.kind, { resume: true, ground });
  };
  /** 상황 데모의 다음 장면: 실제 조종자가 할 대응을 데모 조종사가 이어서 한다 */
  incidentStepRef.current = (ev) => {
    const cur = incidentDemoRef.current;
    if (!cur) return;
    const later = (ms: number, fn: () => void) =>
      setTimeout(() => {
        // 그사이 데모를 멈췄거나 다른 데모를 시작했으면 하지 않는다
        if (incidentDemoRef.current === cur && sprayModeRef.current) fn();
      }, ms);
    const sim = simRef.current;
    if (ev === "intruder") {
      // 알림을 듣고 1.5초 만에 일시정지 → 사람이 나가면(4초 뒤) 재개
      later(1500, () => {
        pauseAuto(true);
        speak("멈췄습니다. 사람이 나갈 때까지 기다립니다.", { mode: "interrupt" });
        later(6000, () => pauseAuto(false));
      });
      return;
    }
    if (ev === "returned") {
      // 귀환 착륙 → 시동이 꺼지면 보충(약액·배터리) → 자동 이륙해 중단점부터 이어 하기
      cur.phase = "wait";
      const why = autoInfoRef.current.broke;
      later(3000, () => {
        if (why === "battery") {
          sim?.sprayBattery(100);
          setBatterySwaps((n) => n + 1);
          toastRef.current("데모: 시동을 끈 채 배터리를 새것으로 바꿨습니다", "ok");
          speak("시동을 끄고 배터리를 바꿨습니다. 중단점부터 이어 합니다.", { mode: "interrupt" });
        } else {
          sim?.sprayFill(1000);
          toastRef.current("데모: 시동을 끈 채 약액을 채웠습니다", "ok");
          speak("시동을 끄고 약액을 채웠습니다. 중단점부터 이어 합니다.", { mode: "interrupt" });
        }
        later(3000, () => {
          cur.phase = "auto";
          if (resumeFromBreakRef.current(true)) setDemoTitle(`${cur.title} · 중단점에서 이어 하기`);
          else endIncidentDemo(); // 남은 줄이 없거나 시작하지 못함: 데모는 여기까지
        });
      });
      return;
    }
    if (ev === "gps_lost") {
      // 기체가 바람에 밀리는 것을 잠깐 보여 준 뒤, 자세모드로 버티며 이착륙장으로 돌아와 내린다
      cur.phase = "wait";
      later(2500, () => {
        const s = sim?.latest;
        if (!sim || !s || s[STATE.onGround] > 0.5) {
          endIncidentDemo();
          return;
        }
        const pad = site().map.pad;
        const alt = Math.max(s[STATE.skidAlt], 3);
        cur.phase = "manual";
        sim.spraySwitch(false);
        sim.autoStart(
          JSON.stringify([
            { op: "start", xy: [s[STATE.x], s[STATE.y]], z: s[STATE.skidAlt], heading: s[STATE.headingDeg] },
            { op: "spray", on: false },
            {
              op: "fly",
              to: [pad[0], pad[1], alt],
              speed: 2,
              face: false,
              label: "자세모드로 바람을 버티며 이착륙장으로",
            },
            { op: "land", label: "이착륙장에 착륙" },
          ]),
        );
        setDemoTitle(`${cur.title} · 자세모드로 직접 조종해 귀환`);
      });
      return;
    }
    // done: 자동 비행이 끝남(또는 직접 조종 귀환을 마침). 기다리는 장면 사이의 꺼짐은 넘긴다
    if (cur.phase === "wait") return;
    const manual = cur.phase === "manual";
    incidentDemoRef.current = null;
    // 직접 조종 귀환을 마쳤는데 이착륙장 밖에 내려 신호가 안 돌아왔으면 조금 뒤 되돌린다
    if (manual) setTimeout(() => setGpsSignal(true), 3000);
  };
  resumeFromBreakRef.current = resumeFromBreak;
  const pauseAuto = (on: boolean) => {
    simRef.current?.autoPause(on);
    setAuto({ paused: on });
    if (on) onAutoPaused();
    if (!on) toastRef.current("자동 비행 재개 — 멈춘 자리로 돌아가 이어 갑니다", "info");
  };
  /** 자동 비행이 멈췄을 때: 사람 접근 알림 중이었으면 반응 시간을 판정하고 잠시 뒤 사람이 나간다 */
  const onAutoPaused = () => {
    const ai = autoInfoRef.current;
    if (ai.intrusion !== "pending") return;
    const dt = (performance.now() - intrusionRt.current.at) / 1000;
    const ok = dt <= 3;
    setAutoInfo({ ...ai, intrusion: ok ? "ok" : "late" });
    toastRef.current(
      ok ? `잘 멈췄습니다(${dt.toFixed(1)}초) — 사람이 나가면 재개하세요` : `늦게 멈췄습니다(${dt.toFixed(1)}초)`,
      ok ? "ok" : "warn",
    );
    setTimeout(() => {
      sceneRef.current?.spray?.showIntruder(null);
      // 그사이 자동 비행을 그만두었으면 재개하라고 하지 않는다
      if (!autoRef.current?.paused) return;
      toastRef.current("사람이 논 밖으로 나갔습니다 — ▶ 재개하세요", "info");
      speak("사람이 나갔습니다. 재개하세요.", { mode: "interrupt" });
    }, 4000);
  };
  onAutoPausedRef.current = onAutoPaused;
  const stopAuto = () => {
    simRef.current?.demo(false);
    setAuto(null);
    sceneRef.current?.spray?.showIntruder(null);
    toastRef.current("자동 비행을 그만두었습니다 — 직접 조종하세요", "warn");
  };

  /** FPV 비행으로: FPV 쿼드로 바꾸고 게이트 코스로 옮긴다. 기록 중에 취소하면 false */
  const enterFpv = (): boolean => {
    if (!finishRecordingFirst(true)) return false;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    if (demo) simRef.current?.demo(false);
    stopSpeaking();
    setLesson(null);
    setInspect(null);
    setRecorded(null);
    setShowCurriculum(false);
    setOpenPanel(null);
    sceneRef.current?.overlay?.clearTrails();
    const sim = simRef.current;
    sim?.setAirframe(FPV_AIRFRAME_URL, activeAirframeJson("fpv5"));
    const course = fpvCourseRef.current;
    sim?.fpvOn(JSON.stringify(course), course.start, course.start_heading_deg ?? 0);
    sceneRef.current?.enterFpv(course);
    sceneRef.current?.setFpvCamera(fpvCam.tilt, (fpvCam.fov * Math.PI) / 180);
    fpvModeRef.current = true;
    setScenario("fpv");
    setGps(false);
    setAcro(false);
    setFpvLaps(null);
    setFpvResult(false);
    setView("fpv");
    toastRef.current("FPV 코스 — 시동 후 S 게이트부터 번호 순서로 지나가세요. G 키로 앵글 ↔ 아크로", "ok");
    speak("FPV 연습 코스입니다. 시동을 걸고 출발 게이트부터 번호 순서대로 지나가세요.", { mode: "interrupt" });
    return true;
  };
  /** FPV 코스를 바꾼다(FPV 중이면 그 코스 출발점으로 옮기고 기록을 처음부터) */
  const chooseFpvCourse = (c: FpvCourse) => {
    setFpvCourseState(c);
    fpvCourseRef.current = c;
    saveSelectedCourse(c.id);
    if (!fpvModeRef.current) return;
    if (demo || briefing) {
      cancelBriefing();
      simRef.current?.demo(false);
    }
    simRef.current?.fpvOn(JSON.stringify(c), c.start, c.start_heading_deg ?? 0);
    sceneRef.current?.enterFpv(c);
    sceneRef.current?.setFpvCamera(fpvCam.tilt, (fpvCam.fov * Math.PI) / 180);
    sceneRef.current?.overlay?.clearTrails();
    trailRef.current.length = 0;
    setFpvLaps(null);
    setFpvResult(false);
    toastRef.current(`코스: ${c.level ? `${c.level} · ` : ""}${c.title}`, "ok");
  };
  /** FPV 코스 전체 데모: 자동 조종(앵글 모드)이 게이트마다 앞에서 기수를 맞추고 순서대로 지난다 */
  /** 고스트(내 최고 랩): 코스마다 [랩 시간, x, y, z, 기수]를 0.05초마다. localStorage에 둔다 */
  const ghostRec = useRef<{ laps: number; pts: number[][]; paused?: boolean }>({ laps: 0, pts: [] });
  const ghostKey = (id: string) => `du-drone-sim.fpv.ghost.${id}`;
  /** 코스별 고스트(없으면 null) — 코스마다 한 번만 읽고, 바뀌면 여기와 localStorage를 함께 고친다 */
  const ghostCache = useRef(new Map<string, { best: number; pts: number[][] } | null>());
  const ghostFor = (id: string) => {
    const c = ghostCache.current;
    if (!c.has(id)) {
      try {
        c.set(id, JSON.parse(localStorage.getItem(ghostKey(id)) ?? "null"));
      } catch {
        c.set(id, null);
      }
    }
    return c.get(id) ?? null;
  };
  /** 데모·리플레이 중에는 기록하지 않고, 끝난 뒤 지금 랩 수부터 새로 센다(데모가 돈 랩을 내 기록으로 저장하지 않게) */
  const ghostPause = (fp: ArrayLike<number>) => {
    ghostRec.current = { laps: fp[FPV.laps], pts: [], paused: true };
    sceneRef.current?.fpv?.setGhost(null);
  };
  const ghostStep = (fp: ArrayLike<number>, s: ArrayLike<number>) => {
    const course = fpvCourseRef.current;
    const rec = ghostRec.current;
    const lapT = fp[FPV.lapTime];
    const laps = fp[FPV.laps];
    // 데모가 끝난 뒤 첫 프레임: 그때의 랩은 내 랩이 아니다 — 다음 랩 시작부터 기록
    if (rec.paused) {
      if (laps !== rec.laps || lapT < 0.2) ghostRec.current = { laps, pts: [] };
    } else if (laps !== rec.laps) {
      // 랩을 마침: 기록 끝 시각이 그 랩 시간
      const last = rec.pts[rec.pts.length - 1];
      if (laps > rec.laps && last && last[0] > 3) {
        const best = ghostFor(course.id)?.best ?? Infinity;
        if (last[0] < best) {
          ghostCache.current.set(course.id, { best: last[0], pts: rec.pts });
          try {
            safeSet(ghostKey(course.id), JSON.stringify({ best: last[0], pts: rec.pts }));
          } catch {
            /* 저장 공간이 없으면 이번 판만 */
          }
          toastRef.current(
            `👻 고스트 저장 — 이 코스 최고 랩 ${last[0].toFixed(2)}초. 다음 랩부터 함께 비행합니다`,
            "ok",
          );
        }
      }
      rec.laps = laps;
      rec.pts = [];
    }
    if (lapT >= 0 && !ghostRec.current.paused) {
      const recNow = ghostRec.current;
      const lastT = recNow.pts.length ? recNow.pts[recNow.pts.length - 1][0] : -1;
      if (lapT < lastT) recNow.pts = [];
      if (lapT - lastT >= 0.05)
        recNow.pts.push([
          Math.round(lapT * 100) / 100,
          Math.round(s[STATE.x] * 100) / 100,
          Math.round(s[STATE.y] * 100) / 100,
          Math.round(s[STATE.z] * 100) / 100,
          Math.round(s[STATE.headingDeg]),
        ]);
    }
    // 고스트 보이기: 같은 랩 시간의 자리(둘 사이를 이어서)
    const g = ghostFor(course.id);
    if (!g || lapT < 0 || !ghostOnRef.current) {
      sceneRef.current?.fpv?.setGhost(null);
      return;
    }
    const pts = g.pts;
    let i = 0;
    while (i + 1 < pts.length && pts[i + 1][0] < lapT) i++;
    const a = pts[i];
    const b = pts[Math.min(i + 1, pts.length - 1)];
    if (!a || lapT > g.best) {
      sceneRef.current?.fpv?.setGhost(null);
      return;
    }
    const f = b[0] > a[0] ? Math.min(1, Math.max(0, (lapT - a[0]) / (b[0] - a[0]))) : 0;
    sceneRef.current?.fpv?.setGhost({
      x: a[1] + (b[1] - a[1]) * f,
      y: a[2] + (b[2] - a[2]) * f,
      z: a[3] + (b[3] - a[3]) * f,
      heading: a[4],
    });
  };
  const [ghostOn, setGhostOnState] = useState(true);
  const ghostOnRef = useRef(true);
  const setGhostOn = (on: boolean) => {
    ghostOnRef.current = on;
    setGhostOnState(on);
  };
  const clearGhost = () => {
    const id = fpvCourseRef.current.id;
    localStorage.removeItem(ghostKey(id));
    ghostCache.current.set(id, null);
    sceneRef.current?.fpv?.setGhost(null);
    toastRef.current("이 코스의 고스트(최고 랩)를 지웠습니다", "info");
  };
  const fpvCourseDemo = (laps = 1, restart = false) => {
    const c = fpvCourseRef.current;
    if (!restart && (demo || briefing)) {
      cancelBriefing();
      simRef.current?.demo(false);
      stopSpeaking();
      return;
    }
    if (guideRef.current) stopGuide({ discard: true });
    setLesson(null);
    setRecorded(null);
    setFpvCoursesOpen(false);
    setAcroRef.current(false);
    // 출발 패드로 옮기고 기록을 처음부터
    simRef.current?.fpvOn(JSON.stringify(c), c.start, c.start_heading_deg ?? 0);
    sceneRef.current?.overlay?.clearTrails();
    trailRef.current.length = 0;
    setFpvLaps(null);
    const title = `FPV 코스 데모 · ${c.title}`;
    setDemoTitle(title);
    speak(
      `${c.title} 코스 데모입니다. 게이트를 번호 순서대로, 멈추지 않고 매끄러운 레이싱 선으로 지나갑니다. 곡선은 미리 돌기 시작합니다.`,
      {
        mode: "interrupt",
      },
    );
    startAfterBriefing(() => {
      setDemoTitle(title);
      simRef.current?.fpvDemo(JSON.stringify(c), laps, 4.5, true);
    });
  };
  /** FPV에서 나간다: 원래 기체로 */
  const exitFpv = () => {
    stopSpeaking();
    const sim = simRef.current;
    sim?.acro(false);
    sim?.fpvOff(coursePoint("H"));
    sim?.setAirframe(MAIN_AIRFRAME_URL);
    sceneRef.current?.exitFpv();
    sceneRef.current?.overlay?.clearTrails();
    fpvModeRef.current = false;
    setScenario("exam1");
    setAcro(false);
    setFpvHud(null);
    setFpvResult(false);
    setOpenPanel(null);
    setView("pilot");
  };
  const setAcro = (on: boolean) => {
    acroRef.current = on;
    setAcroState(on);
    simRef.current?.acro(on);
  };
  setAcroRef.current = (on) => {
    setAcro(on);
    toastRef.current(
      on ? "아크로 모드 — 스틱을 놓아도 수평으로 돌아오지 않습니다" : "앵글 모드 — 스틱을 놓으면 수평으로 돌아옵니다",
      on ? "warn" : "ok",
    );
  };
  const showFpvResult = (on: boolean) => {
    if (on) simRef.current?.fpvLaps();
    setFpvResult(on);
  };

  /** 수색·구조로: 수색 구역으로 옮기고 짐벌 카메라 보조 화면을 켠다. 기록 중에 취소하면 false */
  const enterSearch = (): boolean => {
    if (!finishRecordingFirst(true)) return false;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    if (demo) simRef.current?.demo(false);
    stopSpeaking();
    setLesson(null);
    setInspect(null);
    setRecorded(null);
    setShowCurriculum(false);
    setOpenPanel(null);
    sceneRef.current?.overlay?.clearTrails();
    rollSearch();
    searchTargetsKey.current = "";
    simRef.current?.setAirframe(QUAD_AIRFRAME_URL, activeAirframeJson("mid"));
    searchBelowRef.current = false; // 새 수색: 귀환 기준 기록도 처음부터
    simRef.current?.searchOn(
      JSON.stringify(searchMapRef.current),
      searchSeedRef.current,
      searchMapRef.current.start,
      searchTerrainSeedRef.current,
    );
    simRef.current?.searchCamera(gimbalRef.current.pitch, gimbalRef.current.zoom, thermalRef.current);
    sceneRef.current?.enterSearch(searchMapRef.current);
    searchTerrainRef.current = null;
    simRef.current?.searchTerrain();
    applySearchEnv(searchEnvRef.current, { quiet: true });
    sceneRef.current?.setGimbal(gimbalRef.current.pitch, gimbalRef.current.zoom);
    sceneRef.current?.setThermal(false);
    searchModeRef.current = true;
    setScenario("search");
    setGps(true);
    setThermal(false);
    setRevealed(false);
    setSearchPattern(null);
    setSearchStats(null);
    setSearchResult(false);
    setView("chase");
    setTimeout(() => simRef.current?.searchGrid(), 300);
    toastRef.current(
      `수색 구역 — 실종자 ${searchMapRef.current.target_count}명. 오른쪽 아래 카메라 화면 가운데에 두고 F 키로 보고`,
      "ok",
    );
    speak(
      `수색 구역입니다. 실종자 ${searchMapRef.current.target_count}명을 찾으세요. 짐벌 카메라 화면 가운데에 실종자를 두고 발견을 보고합니다.`,
      { mode: "interrupt" },
    );
    return true;
  };
  const exitSearch = () => {
    setSearchPattern(null);
    stopSpeaking();
    simRef.current?.searchOff(coursePoint("H"));
    simRef.current?.setAirframe(MAIN_AIRFRAME_URL);
    sceneRef.current?.exitSearch();
    sceneRef.current?.overlay?.clearTrails();
    searchModeRef.current = false;
    setScenario("exam1");
    setSearchHud(null);
    setSearchResult(false);
    setOpenPanel(null);
    setView("pilot");
  };
  const setGimbal = (g: { pitch: number; zoom: number }) => {
    gimbalRef.current = g;
    setGimbalState(g);
    if (inspectModeRef.current) simRef.current?.inspectCamera(g.pitch, g.zoom);
    else if (reconModeRef.current) simRef.current?.reconCamera(g.pitch, g.zoom, thermalRef.current);
    else simRef.current?.searchCamera(g.pitch, g.zoom, thermalRef.current);
    sceneRef.current?.setGimbal(g.pitch, g.zoom);
  };
  /** 수색 환경을 sim-core(알아볼 수 있는 거리)와 화면(어둠·안개·비·탐조등)에 맞춘다. 비가 오면 바람·돌풍도 */
  const applySearchEnv = (e: SearchEnvState, opts: { quiet?: boolean } = {}) => {
    searchEnvRef.current = e;
    setSearchEnvState(e);
    const v = {
      night: e.night,
      fog: e.weather === "fog" ? 1 : 0,
      rain: e.weather === "rain" ? 1 : 0,
      spotlight: e.night && e.spotlight,
    };
    simRef.current?.searchEnv(v);
    sceneRef.current?.setEnvironment(v);
    // 비: 바람·돌풍을 더하고, 비가 그치면 원래 바람으로
    if (e.weather === "rain") {
      if (!preRainWindRef.current) preRainWindRef.current = windRef.current;
      if (windRef.current.speed < 3)
        setWind({ ...windRef.current, speed: 3, gust: Math.max(windRef.current.gust ?? 0, 2) });
    } else if (preRainWindRef.current) {
      setWind(preRainWindRef.current);
      preRainWindRef.current = null;
    }
    if (!opts.quiet) toastRef.current(`수색 환경: ${envLabel(e)}`, "info");
  };
  /** 수색 지형을 바꾼다(수색 중이면 그 지형 출발점으로 옮기고 새 수색) */
  const chooseSearchMap = (m: SearchMap) => {
    setSearchMapState(m);
    searchMapRef.current = m;
    safeSet(SEARCH_MAP_KEY, m.id);
    setSearchMapsOpen(false);
    if (!searchModeRef.current) return;
    if (demo || briefing) {
      cancelBriefing();
      simRef.current?.demo(false);
    }
    rollSearch();
    searchTargetsKey.current = "";
    setSearchStats(null);
    searchStatsRef.current = null;
    searchSeenRef.current = null;
    searchBelowRef.current = false; // 새 수색: 귀환 기준 기록도 처음부터
    simRef.current?.searchOn(JSON.stringify(m), searchSeedRef.current, m.start, searchTerrainSeedRef.current);
    simRef.current?.searchCamera(gimbalRef.current.pitch, gimbalRef.current.zoom, thermalRef.current);
    sceneRef.current?.enterSearch(m);
    sceneRef.current?.setGimbal(gimbalRef.current.pitch, gimbalRef.current.zoom);
    sceneRef.current?.setThermal(thermalRef.current);
    searchTerrainRef.current = null;
    simRef.current?.searchTerrain();
    applySearchEnv(searchEnvRef.current, { quiet: true });
    trailRef.current.length = 0;
    sceneRef.current?.overlay?.clearTrails();
    setRevealed(false);
    setSearchPattern(null);
    setSearchResult(false);
    setTimeout(() => simRef.current?.searchGrid(), 400);
    toastRef.current(`수색 지형: ${m.terrain_name ?? m.title}`, "ok");
  };
  const newSearch = () => {
    resetHeli();
    searchBelowRef.current = false;
    searchBattWarned.current = 0;
    rollSearch();
    searchTargetsKey.current = "";
    simRef.current?.searchOn(
      JSON.stringify(searchMapRef.current),
      searchSeedRef.current,
      searchMapRef.current.start,
      searchTerrainSeedRef.current,
    );
    searchTerrainRef.current = null;
    simRef.current?.searchTerrain();
    simRef.current?.searchCamera(gimbalRef.current.pitch, gimbalRef.current.zoom, thermalRef.current);
    sceneRef.current?.search?.reveal(null);
    setRevealed(false);
    setSearchPattern(null);
    setSearchResult(false);
    resetMission();
    setTimeout(() => simRef.current?.searchGrid(), 300);
    toastRef.current("새 수색 — 지형과 실종자 자리가 바뀌었습니다", "info");
  };
  const showSearchResult = (on: boolean) => {
    if (on) simRef.current?.searchGrid();
    setSearchResult(on);
  };
  // 수색 키: F 발견 보고, I/K 짐벌 위·아래, Z 줌
  /** 탐색 패턴 안내(수색): 끔 → 평행(ㄹ자) → 확대 정방형 → 섹터. 시작점은 지금 기체 자리(날고 있지 않으면 출발점) */
  const cyclePattern = () => {
    const order: (PatternKind | null)[] = [null, "parallel", "square", "sector"];
    const cur = searchPatternRef.current?.kind ?? null;
    const kind = order[(order.indexOf(cur) + 1) % order.length];
    if (!kind) {
      setSearchPattern(null);
      toastRef.current("탐색 패턴 안내를 껐습니다", "info");
      return;
    }
    const m = searchMapRef.current;
    const xs = m.area.map((p) => p[0]);
    const ys = m.area.map((p) => p[1]);
    const area = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const h = hudRef.current;
    const start: [number, number] = h && !h.onGround ? [h.x, h.y] : [m.start[0], m.start[1]];
    const s = patternSpacing(simRef.current?.latestSearch?.[SEARCH.detectRange] ?? m.detect_range_m);
    const points = patternPoints(kind, start, area, s);
    setSearchPattern({ kind, points, next: 0 });
    toastRef.current(
      `탐색 패턴: ${PATTERN_NAME[kind]} — 줄 간격 ${s}m, 꺾는 점 ${points.length}개. 노란 빛기둥으로 가세요`,
      "ok",
    );
  };

  /** 선회(오빗, O 키): 짐벌 조준점을 중심으로 돈다. 다시 누르면 끝 */
  const toggleOrbit = () => {
    if (demoRef.current) {
      toastRef.current("데모 중에는 선회를 켤 수 없습니다", "warn");
      return;
    }
    const rs = simRef.current?.latestRecon;
    if ((rs?.[RECON.orbitOn] ?? 0) > 0.5) {
      simRef.current?.orbit(false);
      toastRef.current("선회 끝", "info");
      return;
    }
    const h = hudRef.current;
    if (!h || h.onGround) {
      toastRef.current("선회는 비행 중일 때만 할 수 있습니다", "warn");
      return;
    }
    if (!h.gps.signal || h.gps.fix <= 0) {
      toastRef.current("선회는 GPS 위치가 있어야 합니다", "warn");
      return;
    }
    if ((rs?.[RECON.aimOk] ?? 0) < 0.5) {
      toastRef.current("짐벌 조준점이 땅을 보고 있지 않습니다 — 돌 중심에 조준점을 맞추세요(K로 짐벌 내리기)", "warn");
      return;
    }
    simRef.current?.orbit(true, h.x, h.y);
    toastRef.current(
      "선회 시작 — 조준점 둘레를 돌며 카메라가 중심을 봅니다. 엘리베이터 = 반지름, 에일러론 = 빠르기·방향, 러더를 크게 또는 O = 끝",
      "ok",
    );
    speak("선회를 시작합니다.", { mode: "interrupt" });
  };
  searchKeyRef.current = (code) => {
    const g = gimbalRef.current;
    const card = reconCardRef.current;
    if (code === "KeyF" && inspectModeRef.current) {
      if (missionRef.current) toastRef.current("점검이 끝났습니다 — 🔄 새 점검이나 출발점으로 리셋", "warn");
      else simRef.current?.inspectReport();
    } else if (code === "KeyF") {
      if (reconModeRef.current) {
        // 임무가 끝나면(착륙해 시동을 끔·추락) 더 보고하지 않는다(결과에 못 찾은 상황이 나온 뒤)
        if (missionRef.current) toastRef.current("임무가 끝났습니다 — 🔄 새 임무나 출발점으로 리셋", "warn");
        else simRef.current?.reconReport();
      } else simRef.current?.searchReport();
    } else if (code === "KeyP" && searchModeRef.current) {
      simRef.current?.searchDrop();
    } else if (reconModeRef.current && card !== null && /^Digit[1-9]$/.test(code)) {
      // 보고 카드: 지금 문항(처음으로 답하지 않은 문항)에 숫자키로 답한다. 결과가 오기 전에 또 누르면 다음 문항으로
      const st = reconStatsRef.current;
      const sent = pendingAnswers.current;
      const answers = st?.pois[card]?.answers ?? [];
      const q = answers.findIndex((a, i) => a == null && !sent.has(`${card}:${i}`));
      const n = poiQuestions(reconMapRef.current.pois[card])[q]?.options.length ?? 0;
      const choice = Number(code.slice(5)) - 1;
      if (q >= 0 && choice < n && !missionRef.current) {
        sent.add(`${card}:${q}`);
        simRef.current?.reconAnswer(card, q, choice);
      }
    } else if (code === "KeyI")
      // 점검 짐벌은 위로도 본다(교량 아래면): -90°(바로 위)까지
      setGimbal({ ...g, pitch: Math.max(inspectModeRef.current ? -90 : 0, g.pitch - 10) });
    else if (code === "KeyK") setGimbal({ ...g, pitch: Math.min(90, g.pitch + 10) });
    else if (code === "KeyZ") setGimbal({ ...g, zoom: ZOOMS[(ZOOMS.indexOf(g.zoom) + 1) % ZOOMS.length] });
    else if (code === "KeyO" && reconModeRef.current) toggleOrbit();
    else return false;
    return true;
  };

  /** 조종기 스위치·다이얼·버튼 동작(키보드 단축키와 같은 일을 한다) */
  auxActRef.current = (acts) => {
    const camMode = searchModeRef.current || reconModeRef.current || inspectModeRef.current;
    for (const a of acts) {
      if (a.fn === "mode") {
        // FPV: 스위치 아래 = 아크로, 위 = 앵글. 그 밖: 아래 = 자세모드(ATTI), 가운데·위 = GPS
        if (fpvModeRef.current) setAcroRef.current(a.toggle ? !acroRef.current : !a.gps);
        else if (a.toggle) setGps((g) => !g);
        else setGps(!!a.gps);
      } else if (a.fn === "spray") {
        if (!sprayModeRef.current) continue;
        const sp = simRef.current?.latestSpray;
        const isOn = !!sp && sp[SPRAY.switchOn] > 0.5;
        if (a.toggle || a.on !== isOn) toggleSprayRef.current();
      } else if (!camMode) continue;
      else if (a.fn === "gimbal") {
        const g = gimbalRef.current;
        // 다이얼 끝(-1) = 앞(0°), 반대 끝(+1) = 바로 아래(90°). 점검은 위(-90°)부터 아래(90°)까지
        const pitch = Math.round(inspectModeRef.current ? a.t * 90 : ((a.t + 1) / 2) * 90);
        if (pitch !== g.pitch) setGimbal({ ...g, pitch });
      } else if (a.fn === "gimbalStep") searchKeyRef.current(a.dir < 0 ? "KeyI" : "KeyK");
      else if (a.fn === "zoom") {
        const g = gimbalRef.current;
        if (a.cycle) searchKeyRef.current("KeyZ");
        else if (a.level !== undefined && ZOOMS[a.level] !== g.zoom) setGimbal({ ...g, zoom: ZOOMS[a.level] });
      } else if (a.fn === "report") searchKeyRef.current("KeyF");
      else if (a.fn === "thermal" && !inspectModeRef.current) setThermal(a.toggle ? !thermalRef.current : !!a.on);
    }
  };

  /**
   * 실제 조종기처럼 스위치가 정한 상태를 붙잡아 둔다: 키보드(G·F)·화면 단추·회차 준비가 비행 모드·열화상·살포를 바꿔도
   * 스위치 위치와 0.3초 넘게 다르면 스위치 쪽으로 되돌리고 알린다. 살포는 약액이 비어 기체가 끈 것은 되돌리지 않는다.
   * 데모·자동 비행 중에는 붙잡지 않는다(데모가 정한 모드로 난다)
   */
  auxHoldRef.current = (pos, dtS) => {
    const hold = auxHoldState.current;
    const autoFlying =
      demoRef.current ||
      !!demoTitleRef.current ||
      !!reconPilotRef.current?.pilot.flying ||
      !!searchPilotRef.current ||
      !!inspectPilotRef.current;
    if (autoFlying) {
      auxHoldState.current = {};
      return;
    }
    const fpv = fpvModeRef.current;
    const camMode = searchModeRef.current || reconModeRef.current || inspectModeRef.current;
    const sp = simRef.current?.latestSpray;
    const sprayOn = !!sp && sp[SPRAY.switchOn] > 0.5;
    const want: { fn: StateFn; differs: boolean }[] = [
      { fn: "mode", differs: pos.mode !== undefined && (fpv ? !acroRef.current : gpsRef.current) !== pos.mode },
      {
        fn: "thermal",
        differs: pos.thermal !== undefined && camMode && !inspectModeRef.current && thermalRef.current !== pos.thermal,
      },
      {
        fn: "spray",
        differs:
          pos.spray !== undefined &&
          sprayModeRef.current &&
          !!sp &&
          sprayOn !== pos.spray &&
          // 약액이 비어 꺼진 것은 스위치를 켜 두어도 다시 켜지 않는다(채우면 다시 켬)
          (!pos.spray || sp[SPRAY.liquidL] > 0.01),
      },
    ];
    for (const { fn, differs } of want) {
      hold[fn] = differs ? (hold[fn] ?? 0) + dtS : 0;
      if ((hold[fn] ?? 0) < 0.3) continue;
      hold[fn] = 0;
      const on = !!pos[fn];
      auxActRef.current([fn === "mode" ? { fn, gps: on } : { fn, on }]);
      const t = performance.now();
      if (t - (auxHoldToastAt.current[fn] ?? -Infinity) > 4000) {
        auxHoldToastAt.current[fn] = t;
        const where =
          fn === "mode" ? (fpv ? (on ? "앵글" : "아크로") : on ? "GPS" : "자세모드(ATTI)") : on ? "켬" : "끔";
        const what = fn === "mode" ? "비행 모드는" : fn === "thermal" ? "열화상은" : "살포는";
        toastRef.current(`${what} 조종기 스위치를 따릅니다 — 스위치가 ${where} 위치입니다`);
      }
    }
  };

  /** 순찰·감시로: 순찰 구역으로 옮기고 짐벌 카메라 보조 화면을 켠다. 기록 중에 취소하면 false */
  const enterRecon = (): boolean => {
    if (!finishRecordingFirst(true)) return false;
    // 자유 연습: 꼭 나올 상황 없음(회차를 고르면 회차 준비가 다시 정한다), 고른 지역(송도 포함) 그대로
    reconMustRef.current = [];
    reconWeekRef.current = false;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    if (demo) simRef.current?.demo(false);
    stopSpeaking();
    setLesson(null);
    setInspect(null);
    setRecorded(null);
    setShowCurriculum(false);
    setOpenPanel(null);
    sceneRef.current?.overlay?.clearTrails();
    simRef.current?.setAirframe(QUAD_AIRFRAME_URL, activeAirframeJson("mid"));
    loadReconMission(reconRandomRef.current ? Math.floor(Math.random() * 1e6) + 1 : 0);
    sceneRef.current?.setGimbal(gimbalRef.current.pitch, gimbalRef.current.zoom);
    reconModeRef.current = true;
    setScenario("recon");
    setGps(true);
    setThermal(false);
    setReconStats(null);
    reconStatsRef.current = null;
    setReconPanel(null);
    if (spotRef.current) showReconSpot(null); // 현장 보기 중이면 끝내고 조종 키를 되살린다
    setReconCard(null);
    batteryWarned.current = 0;
    setView("chase");
    toastRef.current(
      `순찰 임무 — 경로점 ${reconMapRef.current.waypoints.length}개를 돌며 경찰이 필요한 상황을 찾아 짐벌 조준점에 맞추고 보고(F 키) 후 귀환`,
      "ok",
    );
    speak(
      `순찰 임무입니다. 정해진 경로를 돌며 카메라로 시가지를 살피세요. 교통사고나 범죄처럼 경찰이 필요한 상황은 어디서 언제 일어날지 모릅니다. 찾으면 화면 가운데 조준점을 맞추고 F 키로 보고하세요. 배터리 ${reconMapRef.current.reserve_pct}퍼센트 전에 돌아와 착륙하고, 건물보다 높이 비행하세요.`,
      { mode: "interrupt" },
    );
    return true;
  };
  /** 상황 이름: 첫 문항의 정답(무슨 상황인지), 없으면 지도 이름 */
  const spotName = (poi: number) => {
    const p = reconMapRef.current.pois[poi];
    if (!p) return "상황";
    const q = poiQuestions(p)[0];
    return p.questions?.length && q ? q.options[q.answer] : p.name;
  };
  /** 순찰 결과: 상황 현장을 둘러보는 카메라로(null이면 원래 시점) */
  const showReconSpot = (poi: number | null) => {
    setSpotPoi(poi);
    spotRef.current = poi !== null;
    keyboardRef.current?.pause(poi !== null);
    if (poi === null) {
      sceneRef.current?.showSpot(null);
      return;
    }
    const p = reconMapRef.current.pois[poi];
    if (!p) return;
    const rsr = simRef.current?.latestRecon;
    const t = rsr && rsr.length > RECON.elapsed ? rsr[RECON.elapsed] : 0;
    const at = p.path?.length ? pathPos(p.path, p.speed ?? 0, Math.max(0, t - (p.t_start ?? 0))) : null;
    sceneRef.current?.showSpot([at?.x ?? p.pos[0], at?.y ?? p.pos[1], p.h ?? 1]);
  };
  /** 점검 결과에서 결함 자리 보기: 결함 면 앞에서 바라보는 카메라(보는 동안 조종은 멈춤) */
  const showInspectSpot = (k: number) => {
    const d = inspectStatsRef.current?.defects[k];
    if (!d) return;
    setSpotPoi(k);
    spotRef.current = true;
    keyboardRef.current?.pause(true);
    sceneRef.current?.showSpot(d.pos, d.normal);
  };
  /** 순찰 임무 지도를 정해(seed 0 = 기본 지도) 시뮬레이터·화면에 올린다. area = 기록 재생 등에서 지역을 정해 줄 때 */
  const loadReconMission = (seed: number, city = true, area?: ReconArea, citySeed = seed || reconFixedCity()) => {
    showReconSpot(null);
    // 데모 조종사는 지금 지도를 들고 난다: 새 지도로 바뀌면 멈춘다
    stopReconPilot();
    // 교육 과정 회차는 격자 시가지(송도는 지역 고르기로 고른 자유 연습·데모에서만)
    const picked = area ?? reconDistrictRef.current;
    const a: ReconArea = isSongdo(picked) && reconWeekRef.current && !area ? "downtown" : picked;
    const map = !city
      ? seed
        ? generateRecon(RECON_BASE, seed)
        : RECON_BASE
      : isSongdo(a)
        ? generateSongdo(RECON_BASE, citySeed, { must: reconMustRef.current, area: songdoAreaOf(a) })
        : generateCity(RECON_BASE, citySeed, {
            must: reconMustRef.current,
            // 섞기면 임무(seed)마다 유형을 고른다
            district: a === "mix" ? DISTRICTS[citySeed % DISTRICTS.length] : a,
          });
    reconSeedRef.current = seed;
    reconPlaceRef.current = { area: a, must: [...reconMustRef.current], citySeed };
    reconCityRef.current = city;
    reconAreaRef.current = city ? a : null;
    reconMapRef.current = map;
    setReconMap(map);
    simRef.current?.reconOn(JSON.stringify(map), map.start);
    simRef.current?.reconCamera(gimbalRef.current.pitch, gimbalRef.current.zoom, thermalRef.current);
    simRef.current?.reconNight(reconNightRef.current);
    sceneRef.current?.enterRecon(map);
    // 새 시가지에도 밤(창문 불빛)을 다시
    const rf = sceneRef.current?.recon;
    if (rf && "setNight" in rf) rf.setNight(reconNightRef.current);
    sceneRef.current?.setGimbal(gimbalRef.current.pitch, gimbalRef.current.zoom);
    batteryWarned.current = 0;
    setReconStats(null);
    reconStatsRef.current = null;
    setReconPanel(null);
    if (spotRef.current) showReconSpot(null); // 현장 보기 중이면 끝내고 조종 키를 되살린다
    setReconCard(null);
  };
  /** 새 순찰 임무: 무작위면 시가지·상황(자리·종류·일어나는 시각)·순찰 경로가 바뀐다 */
  const newReconMission = (opts: { quiet?: boolean; keepMust?: boolean } = {}) => {
    // 회차 연습이 아니면(자유 연습에서 새 임무) 꼭 나올 상황을 정하지 않는다
    if (!lessonRef.current && !demoRef.current && !opts.keepMust) reconMustRef.current = [];
    loadReconMission(reconRandomRef.current ? Math.floor(Math.random() * 1e6) + 1 : 0);
    resetMission();
    trailRef.current.length = 0;
    sceneRef.current?.overlay?.clearTrails();
    if (!opts.quiet)
      toastRef.current(
        reconRandomRef.current ? "새 순찰 임무 — 시가지·상황·경로가 바뀌었습니다" : "새 순찰 임무(기본 시가지)",
        "info",
      );
  };
  const exitRecon = () => {
    stopSpeaking();
    showReconSpot(null);
    simRef.current?.reconOff(coursePoint("H"));
    simRef.current?.setAirframe(MAIN_AIRFRAME_URL);
    simRef.current?.orbit(false);
    if (reconNightRef.current) setReconNight(false);
    sceneRef.current?.exitRecon();
    sceneRef.current?.overlay?.clearTrails();
    reconModeRef.current = false;
    setScenario("exam1");
    setReconHud(null);
    setReconPanel(null);
    if (spotRef.current) showReconSpot(null); // 현장 보기 중이면 끝내고 조종 키를 되살린다
    setReconCard(null);
    setOpenPanel(null);
    setView("pilot");
  };

  /**
   * 점검 결함 seed: 보통은 무작위. 주소에 `?inspectSeed=숫자`가 있으면 그 값으로 고정한다
   * (데모 조종사 성공률을 같은 결함 배치로 재는 수동 측정 시험 web/e2e/measure/inspect.measure.ts가 쓴다)
   */
  const inspectSeedOr = () => {
    const v = Number(new URLSearchParams(window.location.search).get("inspectSeed"));
    return Number.isInteger(v) && v > 0 ? v : Math.floor(Math.random() * 1e6) + 1;
  };
  /** 점검 현장을 올린다(seed로 결함 몇 곳을 고르고 균열 폭을 정한다) */
  const loadInspect = (siteId: InspectSiteId, seed: number) => {
    const map = INSPECT_SITES[siteId];
    setInspectSite(siteId);
    inspectSiteRef.current = siteId;
    safeSet(INSPECT_SITE_KEY, siteId);
    inspectSeedRef.current = seed;
    inspectDefectsKey.current = "";
    simRef.current?.inspectOn(JSON.stringify(map), seed, map.start);
    simRef.current?.inspectCamera(gimbalRef.current.pitch, gimbalRef.current.zoom);
    sceneRef.current?.enterInspect(map);
    sceneRef.current?.setGimbal(gimbalRef.current.pitch, gimbalRef.current.zoom);
    setInspectStats(null);
    setInspectCard(null);
    setCrackMeasured({});
    setInspectResult(false);
    batteryWarned.current = 0;
    window.setTimeout(() => simRef.current?.inspectStats(), 300);
  };
  /** 시설물 점검으로: 짐벌 보조 화면을 켜고 지금 현장(교량·건물)을 올린다. 기록 중에 취소하면 false */
  const enterInspect = (): boolean => {
    if (!finishRecordingFirst(true)) return false;
    if (guideRef.current) stopGuide({ discard: true });
    cancelBriefing();
    if (demo) simRef.current?.demo(false);
    stopSpeaking();
    setLesson(null);
    setInspect(null);
    setRecorded(null);
    setShowCurriculum(false);
    setOpenPanel(null);
    sceneRef.current?.overlay?.clearTrails();
    simRef.current?.setAirframe(QUAD_AIRFRAME_URL, activeAirframeJson("mid"));
    inspectModeRef.current = true;
    setGimbal({ pitch: 0, zoom: 1 });
    loadInspect(inspectSiteRef.current, inspectSeedOr());
    setScenario("inspect");
    setGps(true);
    setThermal(false);
    setView("chase");
    const name = INSPECT_SITE_NAME[inspectSiteRef.current];
    toastRef.current(
      `${name} 점검 — 구조물에 1.5~3m로 다가가 짐벌(I/K: 위·아래)로 결함을 찾아 조준선에 두고 F로 보고하세요`,
      "ok",
    );
    speak(
      `${name} 점검입니다. 구조물에 1.5에서 3미터로 다가가 짐벌 카메라로 균열, 박리, 철근 노출, 백태, 누수 흔적을 찾으세요. 찾으면 화면 가운데 조준선을 맞추고 F 키로 보고합니다. 교량 아래는 GPS가 끊깁니다.`,
      { mode: "interrupt" },
    );
    return true;
  };
  const exitInspect = () => {
    stopSpeaking();
    stopReconPilot();
    simRef.current?.inspectOff(coursePoint("H"));
    simRef.current?.setAirframe(MAIN_AIRFRAME_URL);
    sceneRef.current?.exitInspect();
    sceneRef.current?.overlay?.clearTrails();
    inspectModeRef.current = false;
    // 위로 든 짐벌(점검 전용)을 다른 과정으로 넘기지 않는다
    setGimbal({ pitch: 45, zoom: 1 });
    setScenario("exam1");
    setInspectStats(null);
    setInspectCard(null);
    setCrackMeasured({});
    setInspectResult(false);
    setOpenPanel(null);
    setView("pilot");
  };
  /** 새 점검: 같은 현장에서 결함 자리·종류·균열 폭을 새로 */
  const newInspection = (siteId: InspectSiteId = inspectSiteRef.current) => {
    showReconSpot(null); // 결함 자리 보기 중이면 끝낸다(결함 번호가 새로 정해진다)
    loadInspect(siteId, inspectSeedOr());
    resetMission();
    trailRef.current.length = 0;
    sceneRef.current?.overlay?.clearTrails();
  };

  /** 교육 과정을 바꾼다: 현재 과정의 연습장을 정리하고 새 과정의 연습장으로 옮긴다 */
  const switchScenario = (raw: ScenarioId) => {
    // 예전 방제 심화(sprayauto)는 방제 실무로
    const id = normScenario(raw);
    if (scenarioOf(id).status !== "ready") return;
    endIncidentDemo();
    setPicker(null);
    if (id === scenario) {
      saveScenario(id);
      return;
    }
    if (!finishRecordingFirst(true)) return;
    if (isSprayScenario(scenario)) exitSpray();
    if (scenario === "fpv") exitFpv();
    if (scenario === "search") exitSearch();
    if (scenario === "recon") exitRecon();
    if (scenario === "inspect") exitInspect();
    trailRef.current.length = 0;
    searchSeenRef.current = null;
    setSprayAnalysis(false);
    setCourseAnalysis(false);
    resetMission();
    const ok = isSprayScenario(id)
      ? enterSpray(spraySiteOf(id), id)
      : id === "fpv"
        ? enterFpv()
        : id === "search"
          ? enterSearch()
          : id === "recon"
            ? enterRecon()
            : id === "inspect"
              ? enterInspect()
              : true;
    if (ok) saveScenario(id);
  };
  switchScenarioRef.current = switchScenario;
  const showSprayResult = (on: boolean) => {
    if (on) simRef.current?.sprayGrid();
    setSprayResult(on);
  };

  const toggleRecord = () => {
    if (recording) {
      simRef.current?.record(false);
    } else {
      recEndRef.current = null;
      recordStartRef.current = new Date();
      recordedDemoRef.current = demoRef.current;
      recordKindRef.current = "practice";
      recordVariantRef.current = activeVariant;
      discardRef.current = false;
      recDamageRef.current = [];
      recordingRef.current = true;
      // 과정 비행: 임무 장치 상태도 함께 기록한다(지도·코스·실종자 자리·환경도)
      const sc = scenarioRef.current;
      missionRecRef.current =
        sc === "exam1"
          ? null
          : new MissionRecorder({
              scenario: sc,
              fpvCourse: sc === "fpv" ? fpvCourseRef.current : undefined,
              searchMap: sc === "search" ? searchMapRef.current.id : undefined,
              searchSeed: sc === "search" ? searchSeedRef.current : undefined,
              searchTerrainSeed: sc === "search" ? searchTerrainSeedRef.current : undefined,
              spraySite: isSprayScenario(sc) ? site().id : undefined,
              reconSeed: sc === "recon" ? reconSeedRef.current : undefined,
              reconCity: sc === "recon" ? reconCityRef.current : undefined,
              reconArea: sc === "recon" && isSongdo(reconAreaRef.current) ? reconAreaRef.current : undefined,
              reconPlace: sc === "recon" ? reconPlaceRef.current : undefined,
              inspectSite: sc === "inspect" ? inspectSiteRef.current : undefined,
              inspectSeed: sc === "inspect" ? inspectSeedRef.current : undefined,
              searchEnv: sc === "search" ? searchEnvRef.current : undefined,
            });
      setRecorded(null);
      sceneRef.current?.overlay?.clearTrails();
      simRef.current?.record(true);
    }
  };

  // Esc: 맨 위에 떠 있는 창부터 하나씩 닫는다(리플레이 중에는 리플레이가 따로 처리)
  const escRef = useRef<() => boolean>(() => false);
  escRef.current = () => {
    if (rp) return false;
    if (examConfirm) setExamConfirm(false);
    else if (picker === "open") setPicker(null);
    else if (sprayTool) setSprayTool(null);
    else if (fpvResult) setFpvResult(false);
    else if (sprayAnalysis) setSprayAnalysis(false);
    else if (courseAnalysis) setCourseAnalysis(false);
    else if (fpvEditing) setFpvEditing(null);
    else if (fpvCoursesOpen) setFpvCoursesOpen(false);
    else if (searchMapsOpen) setSearchMapsOpen(false);
    else if (reconAreasOpen) setReconAreasOpen(false);
    else if (spraySitesOpen) setSpraySitesOpen(false);
    else if (searchEnvOpen) setSearchEnvOpen(false);
    else if (searchResult) setSearchResult(false);
    else if (inspectCard !== null) setInspectCard(null);
    else if (inspectResult) setInspectResult(false);
    else if (reconCard !== null) setReconCard(null);
    else if (reconPanel) setReconPanel(null);
    else if (sprayResult) setSprayResult(false);
    else if (inspect?.auto) toggleDemo();
    else if (inspect) setInspect(null);
    else if (showChecklist) setShowChecklist(false);
    else if (showCurriculum) setShowCurriculum(false);
    else if (padPanel) setPadPanel(false);
    else if (openPanel) setOpenPanel(null);
    else if (sideOpen) setSideOpen(false);
    else if (recorded) setRecorded(null);
    else if (hud?.crashed && !crashHidden) setCrashHidden(true);
    else if (disarmedHint) setDisarmedHint(false);
    else return false;
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && escRef.current()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── 리플레이 ──
  const openReplay = (
    data: Float32Array,
    stride: number,
    perSample: Float32Array,
    exam: ExamScore,
    wind: WindSetting | null,
    title: string,
    damage: DamageEvent[] = [],
    mission?: MissionLog,
  ) => {
    const scene = sceneRef.current;
    // 코스 방향을 막 바꿨으면 state보다 ref가 먼저 새 기준 경로를 갖는다
    const course = courseRef.current;
    if (!scene || !course) return;
    // 데모 안내 중에 리플레이를 열면 데모를 시작하지 않는다
    cancelBriefing();
    if (guideRef.current && !guideRef.current.run.finished) stopGuide({ discard: true });
    const replay = new Replay(data, stride, airframeInfoRef.current, wind, damage);
    // 과정 비행은 시험 코스 구간·채점이 없다
    const segOf = mission ? new Int32Array(replay.n).fill(-1) : sampleSegments(perSample, course.refPath);
    const session: ReplaySession = { replay, perSample, segOf, exam, title, damage, mission };
    simRef.current?.pause(true);
    scene.replayMode = true;
    if (!mission)
      scene.overlay?.showAnalyzed(
        data,
        stride,
        perSample,
        rules.tolerances.position_radius_m,
        rules.tolerances.altitude_band_m,
      );
    // 이륙 1초 전부터
    let first = 0;
    while (first < replay.n && data[first * stride + 8] < 0.05) first++;
    const t0 = Math.max(replay.t0, (first < replay.n ? data[first * stride] : replay.t0) - 1);
    rpLive.current = { session, t: t0, playing: true, speed: rpLive.current.speed };
    setRp(session);
    setRpT(t0);
    setRpPlaying(true);
    setRpSpeed(rpLive.current.speed);
    applyRpView(rpView);
  };

  const closeReplay = () => {
    const scene = sceneRef.current;
    rpLive.current = { ...rpLive.current, session: null, playing: false };
    setRp(null);
    setRpAnalysis(false);
    if (scene) {
      // 리플레이가 바꿔 놓은 짐벌·열화상을 지금 설정으로 되돌린다
      scene.setGimbal(gimbalRef.current.pitch, gimbalRef.current.zoom);
      scene.setThermal(thermalRef.current);
      scene.replayMode = false;
      scene.setSplit(false);
      scene.setView(view);
    }
    simRef.current?.pause(false);
  };

  closeReplayRef.current = closeReplay;

  const applyRpView = (v: ViewMode | "split") => {
    const scene = sceneRef.current;
    setRpView(v);
    if (!scene) return;
    if (v === "split") scene.setSplit(true);
    else {
      scene.setSplit(false);
      scene.setView(v);
    }
  };

  const rpSeek = (t: number) => {
    const r = rpLive.current.session?.replay;
    if (!r) return;
    rpLive.current.t = Math.min(r.t1, Math.max(r.t0, t));
    setRpT(rpLive.current.t);
  };

  /**
   * 저장한 과정 비행을 다시 보기 전에 그 과정·연습장으로 맞춘다: 과정 바꾸기(기체·지형), FPV 코스,
   * 수색 지형·실종자 자리(seed)·환경, 방제 살포량 지도(기록을 끝낼 때의 것)
   */
  const restoreMission = async (m: MissionLog) => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // 방제: 그때의 연습장(다랑이 등). 이 기능 전 기록은 과정의 기본 연습장
    const wantSite = isSprayScenario(m.scenario) ? (m.spraySite ?? spraySiteOf(normScenario(m.scenario))) : null;
    if (scenarioRef.current !== normScenario(m.scenario)) {
      switchScenarioRef.current(m.scenario);
      // 기체 제원·지형을 받을 때까지
      await wait(1500);
    }
    if (m.scenario === "fpv" && m.fpvCourse && JSON.stringify(m.fpvCourse) !== JSON.stringify(fpvCourseRef.current))
      chooseFpvCourse(m.fpvCourse);
    if (wantSite && wantSite !== site().id) {
      loadSpraySite(wantSite);
      await wait(1200);
    }
    // 순찰: 그때의 임무 배치(무작위 전 기록은 기본 지도, 시가지 전 기록은 예전 순찰 지도)
    if (
      m.scenario === "recon" &&
      ((m.reconSeed ?? 0) !== reconSeedRef.current ||
        !!m.reconCity !== reconCityRef.current ||
        (reconAreaFrom(m.reconArea) ?? null) !== (isSongdo(reconAreaRef.current) ? reconAreaRef.current : null) ||
        (!!m.reconPlace && JSON.stringify(m.reconPlace) !== JSON.stringify(reconPlaceRef.current)))
    ) {
      const ra = reconAreaFrom(m.reconPlace?.area ?? m.reconArea);
      const must = reconMustRef.current;
      if (m.reconPlace) reconMustRef.current = m.reconPlace.must;
      loadReconMission(
        m.reconSeed ?? 0,
        !!m.reconCity,
        m.reconPlace && ra ? ra : isSongdo(ra) ? ra : isSongdo(reconDistrictRef.current) ? "downtown" : undefined,
        m.reconPlace?.citySeed,
      );
      // 하던 회차의 꼭 나올 상황은 그대로(다음 새 임무에 쓴다)
      reconMustRef.current = must;
      // 지역 단추도 지금 도시와 맞춘다(고른 지역으로 저장하지는 않는다)
      if (m.reconPlace && ra) {
        reconDistrictRef.current = ra;
        setReconDistrictState(ra);
      }
    }
    if (m.scenario === "search") {
      const map = searchMapById(m.searchMap);
      if (map && map.id !== searchMapRef.current.id) chooseSearchMap(map);
      if (m.searchEnv && JSON.stringify(m.searchEnv) !== JSON.stringify(searchEnvRef.current))
        applySearchEnv(m.searchEnv, { quiet: true });
      // 같은 수색이면 그대로 둔다(다시 만들면 하던 수색의 발견·본 곳이 지워진다)
      if (
        m.searchSeed &&
        (m.searchSeed !== searchSeedRef.current || (m.searchTerrainSeed ?? 0) !== searchTerrainSeedRef.current)
      ) {
        searchSeedRef.current = m.searchSeed;
        // 이 기능 전 기록은 지형 seed가 없다(0 = 지도에 정해진 지형)
        searchTerrainSeedRef.current = m.searchTerrainSeed ?? 0;
        searchTargetsKey.current = "";
        const sm = searchMapRef.current;
        searchTerrainRef.current = null;
        searchBelowRef.current = false; // 새 수색: 귀환 기준 기록도 처음부터
        simRef.current?.searchOn(JSON.stringify(sm), m.searchSeed, sm.start, searchTerrainSeedRef.current);
        simRef.current?.searchTerrain();
        setTimeout(() => simRef.current?.searchGrid(), 300);
      }
      await wait(800);
    }
    // 점검: 그때의 현장·결함
    if (
      m.scenario === "inspect" &&
      m.inspectSite &&
      m.inspectSeed !== undefined &&
      (m.inspectSite !== inspectSiteRef.current || m.inspectSeed !== inspectSeedRef.current)
    ) {
      loadInspect(m.inspectSite, m.inspectSeed);
      await wait(600);
    }
    if (isSprayScenario(m.scenario) && m.sprayGrid) {
      const g = m.sprayGrid;
      sceneRef.current?.spray?.updateHeat(Float32Array.from(g.grid), g.info, g.targetLpha, sprayCropTop());
    }
  };

  /** 리플레이를 열기 전에 그 비행을 한 과정·연습장으로(과정 기록이 없으면 실기시험장) */
  const prepareReplay = async (mission: MissionLog | undefined): Promise<boolean> => {
    if (mission) await restoreMission(mission);
    else if (scenarioRef.current !== "exam1") {
      switchScenarioRef.current("exam1");
      await new Promise((r) => setTimeout(r, 1500));
    }
    // 기록 중이라 과정 바꾸기를 취소했으면 다른 곳에서 재생하지 않는다
    if (scenarioRef.current === (mission ? normScenario(mission.scenario) : "exam1")) return true;
    toastRef.current("과정을 바꾸지 않아 리플레이를 열지 않았습니다", "warn");
    return false;
  };

  const replaySaved = async (row: FlightRow) => {
    if (!row.log_path) throw new Error("이 기록에는 원본 로그가 없습니다");
    if (!simRef.current) return;
    const raw = await downloadFlightLog(row.log_path);
    // 과정 비행: 임무 장치 기록을 받아 그 과정·연습장으로 맞춘다
    const mission = row.auto_score?.mission_path ? await downloadMission(row.auto_score.mission_path) : undefined;
    if (!(await prepareReplay(mission))) return;
    // 이 비행의 코스 방향으로 다시 채점하고 기준 경로도 그 방향으로 보여 준다
    const v = parseVariant(row.auto_score?.exam?.variant);
    await matchVariant(v);
    const { data, analysis } = await simRef.current.analyze(raw, v);
    const who = row.profiles?.display_name ? `${row.profiles.display_name} · ` : "";
    setRecorded(null);
    openReplay(
      data,
      row.auto_score?.fields?.length ?? 15,
      analysis.perSample,
      analysis.exam,
      row.auto_score?.wind ?? null,
      `${who}${new Date(row.started_at).toLocaleString("ko-KR")}`,
      row.auto_score?.damage ?? [],
      mission,
    );
  };

  const save = async () => {
    const uid = account.session?.user.id;
    if (!recorded || !uid) return;
    setSaveState({ busy: true });
    try {
      const id = await saveFlight(uid, account.approvedClassId, recorded);
      setSaveState({ busy: false, ok: true, msg: "저장했습니다" });
      setFlightsVersion((v) => v + 1);
      // 공식 채점: 서버가 원본 로그로 다시 채점한다(함수가 배포되지 않았으면 조용히 넘어감)
      const server = await requestServerScore(id);
      if (server) {
        setSaveState({
          busy: false,
          ok: true,
          msg:
            server.mismatches.length === 0
              ? "저장했습니다 · 서버 채점 확인 ✓"
              : `저장했습니다 · 서버 채점 결과가 화면과 ${server.mismatches.length}곳 다릅니다(서버 결과가 공식)`,
        });
        setFlightsVersion((v) => v + 1);
      }
    } catch (e) {
      setSaveState({ busy: false, ok: false, msg: e instanceof Error ? e.message : String(e) });
    }
  };

  // 과정(1종 실기시험·방제 실무 …)은 왼쪽 위 과정 버튼이, 그 안에서 지금 하는 일은 이 표시가 보여 준다
  const session = rp ? "replay" : exam ? "exam" : demo ? "demo" : lesson ? "lesson" : "practice";
  const SESSION_LABEL = {
    replay: "리플레이",
    exam: "모의 평가",
    demo: demoTitle?.match(/^(\d+회차)/) ? `${demoTitle.match(/^(\d+회차)/)![1]} 데모` : "데모 비행",
    lesson: lesson ? `${lesson.week.week}회차 연습` : "",
    practice: "자유 연습",
  } as const;
  const armed = !!hud?.armed;
  // 점검표·기체 점검에 보여 주는 지금 값
  const checkLive = {
    gps: hud
      ? `${hud.gps.signal ? (["위치 미확정", "3D 확정", "RTK 확정"][hud.gps.fix] ?? "") : "신호 없음"} · 위성 ${hud.gps.sats}개`
      : "",
    wind: hud
      ? `${Math.hypot(hud.windX, hud.windY).toFixed(1)} m/s, ${windFromName(wind.fromDeg)}에서 (돌풍 ±${wind.gust})`
      : "",
    home: hud ? (Number.isFinite(hud.gps.homeX) ? "기록됨" : "아직 없음(시동할 때 기록)") : "",
  };

  const sprayOn = !!sprayHud && sprayHud[SPRAY.switchOn] > 0.5;
  const sprayCfg = (
    airframeInfoRef.current as { spray?: { swath_m: number; max_flow_lpm: number; ref_height_m: number } } | null
  )?.spray;
  /** 산림 방제 감수지 평가: 살포량 격자를 감수지 자리에서 읽는다(산림 연습장만) */
  const forestPapers = () => {
    const g = sprayGridRef.current;
    const stand = site().map.fields[0]?.polygon;
    if (site().id !== "forest" || !g || !stand) return null;
    const flow: [number, number] = [
      -Math.sin((wind.fromDeg * Math.PI) / 180) * wind.speed,
      -Math.cos((wind.fromDeg * Math.PI) / 180) * wind.speed,
    ];
    const um = (airframeInfoRef.current as { spray?: { droplet_um?: number } } | null)?.spray?.droplet_um ?? 200;
    return readPapers(paperSites(stand, flow), g.grid, g.info, um);
  };
  /** 유량·줄 간격을 정할 살포폭(산림은 수관 위 계획 높이의 살포폭) */
  const sprayPlanSwath = sprayCfg ? Number(planSwath(site(), sprayCfg.swath_m, sprayCfg.ref_height_m).toFixed(1)) : 5;
  const keySensGroup = !phone && (
    <div className="group" title="키보드로 조종할 때 스틱을 얼마나 크게 움직일지">
      {(Object.keys(KEY_SENSITIVITY) as KeySensitivity[]).map((k) => (
        <button key={k} className={keySens === k ? "on" : ""} onClick={() => setKeySens(k)}>
          {k === "low" ? "키 감도 " : ""}
          {KEY_SENSITIVITY[k].label}
        </button>
      ))}
    </div>
  );
  const voiceBtn = voiceSupported && (
    <button
      data-stay
      className={voiceOn ? "on" : ""}
      onClick={() => {
        setVoice(!voiceOn);
        setVoiceOn(!voiceOn);
      }}
      title="데모 해설과 단계 안내를 음성으로 읽어 줍니다"
    >
      {voiceOn ? "🔊 음성 켬" : "🔇 음성 끔"}
    </button>
  );
  const soundBtn = (
    <button
      data-stay
      className={sound !== "off" ? "on" : ""}
      onClick={() => setSound(SOUND_NEXT[sound])}
      title="모터·프로펠러 소리 크기(누를 때마다 작게 → 보통 → 크게 → 끔). 기체와 멀어지면 작아지고, 왼쪽·오른쪽에 따라 들리는 쪽이 바뀝니다"
    >
      {sound === "off" ? "🔈" : sound === "high" ? "🔊" : "🔉"} 기체 소리 {SOUND_LABEL[sound]}
    </button>
  );
  const displayBtn = (
    <button
      className={openPanel === "display" ? "on" : ""}
      onClick={() => togglePanel("display")}
      title="보조 창(상태 정보·미니맵 등)과 기준 경로·허용 범위·궤적 표시를 켜고 끕니다"
    >
      ⚙ 화면 표시
    </button>
  );
  const windBtn = (
    <button className={openPanel === "wind" ? "on" : ""} onClick={() => togglePanel("wind")}>
      바람 {wind.speed > 0 ? `${wind.speed}m/s` : "없음"}
    </button>
  );

  // ── 미니맵(과정 연습장): 바탕은 과정마다, 기체·지나온 길은 공용 ──
  const minimapFrame = () => {
    const st = simRef.current?.latest;
    if (!st) return null;
    return { x: st[STATE.x], y: st[STATE.y], heading: st[STATE.headingDeg], trail: trailRef.current };
  };
  const recordedCourse = missionSummary(recorded?.mission);
  /** 리플레이의 분석 창: 방제는 살포 분석, FPV·수색·순찰은 비행 분석(기록 끝의 결과와 지나온 길) */
  const renderReplayAnalysis = (m: MissionLog) => {
    if (isSprayScenario(m.scenario)) {
      const g = m.sprayGrid;
      const st = m.final?.spray;
      return (
        <SprayAnalysis
          map={site().map}
          terrain={site().terrain ? searchTerrainRef.current : null}
          data={g && st ? { grid: Float32Array.from(g.grid), info: g.info, stats: st } : null}
          trail={m.trail ?? []}
          goal={m.sprayGoal}
          onClose={() => setRpAnalysis(false)}
        />
      );
    }
    return renderCourseAnalysis(replayAnalysisSource(m));
  };
  /** 리플레이의 과정 채점표: 기록을 끝낼 때 저장한 그 과정의 결과(시험장 채점표 대신) */
  const renderCourseScore = (m: MissionLog) => {
    const f = m.final;
    const close = () => setShowExam(false);
    if (!f) return null;
    if (f.recon)
      return <ReconResult map={reconMapRef.current} s={f.recon} reveal onSpot={showReconSpot} onClose={close} />;
    if (f.search) return <SearchResult s={f.search} revealed={false} onClose={close} />;
    if (f.fpv) {
      const last = missionAt(m, Infinity);
      return <FpvResult laps={f.fpv} target={last?.[FPV.target] ?? 3} onClose={close} />;
    }
    if (f.spray) return <SprayResult s={f.spray} goal={m.sprayGoal} onClose={close} />;
    if (f.inspect) return <InspectResult s={f.inspect} reveal onClose={close} />;
    return null;
  };
  /** FPV·수색·순찰 비행 분석(지도·시간 그래프·과정별 표) */
  /** 분석 창에 쓸 결과: 비행 중이면 지금 장치 결과, 리플레이면 기록 끝에 저장한 결과 */
  interface AnalysisSource {
    trail: TrailPt[];
    fpv: FpvLaps | null;
    search: SearchStats | null;
    seen: { grid: Uint8Array; info: GridInfo } | null;
    recon: ReconStats | null;
    /** 순찰: 못 찾은 상황까지 보여도 되는지(임무를 마쳤거나 리플레이) */
    reveal?: boolean;
    close: () => void;
  }
  const liveAnalysisSource = (): AnalysisSource => ({
    trail: analysisTrail,
    fpv: fpvLaps,
    search: searchStatsRef.current,
    seen: searchSeenRef.current,
    recon: reconStats,
    reveal: !!mission,
    close: () => setCourseAnalysis(false),
  });
  const replayAnalysisSource = (m: MissionLog): AnalysisSource => ({
    trail: m.trail ?? [],
    fpv: m.final?.fpv ?? null,
    search: m.final?.search ?? null,
    seen: m.searchSeen ? { grid: Uint8Array.from(m.searchSeen.grid), info: m.searchSeen.info } : null,
    recon: m.final?.recon ?? null,
    reveal: true,
    close: () => setRpAnalysis(false),
  });
  const renderCourseAnalysis = (src: AnalysisSource = liveAnalysisSource()) => {
    const close = src.close;
    const tr = src.trail;
    const fpvLaps = src.fpv;
    const seriesOf = (name: string, unit: string, ref?: { v: number; label: string }) => {
      const pts = tr.filter((p) => p.v !== undefined).map((p) => [p.t, p.v!] as [number, number]);
      return pts.length > 1 ? { name, unit, points: pts, refLine: ref } : undefined;
    };
    const fmtS = (v: number) => `${v.toFixed(2)}초`;
    if (fpvMode) {
      const laps = fpvLaps?.laps ?? [];
      const best = laps.length ? Math.min(...laps) : null;
      const speeds = tr.slice(1).map((p, i) => {
        const a = tr[i];
        const dt = p.t - a.t;
        return [p.t, dt > 1e-3 && dt < 2 ? Math.hypot(p.x - a.x, p.y - a.y) / dt : 0] as [number, number];
      });
      return (
        <CourseAnalysis
          title="FPV 비행 분석"
          subtitle="랩 기록과 코스 위 비행 선을 함께 봅니다(빠른 곳 짙은 주황)"
          bounds={fpvBounds(fpvCourse)}
          drawBase={(ctx, v) => drawFpv(ctx, v, fpvCourse, -1)}
          trail={tr}
          series={speeds.length > 1 ? { name: "속도", unit: "m/s", points: speeds } : undefined}
          onClose={close}
        >
          <section>
            <h4>랩</h4>
            {laps.length ? (
              <table className="list">
                <tbody>
                  {laps.map((t, i) => (
                    <tr key={i}>
                      <td>{i + 1}랩</td>
                      <td className={t === best ? "num ok" : "num"}>{fmtS(t)}</td>
                      <td className="num muted">
                        {best !== null && t !== best ? `+${(t - best).toFixed(2)}` : "최고"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="muted small">아직 마친 랩이 없습니다.</div>
            )}
          </section>
          <section>
            <h4>지금 랩 게이트 구간</h4>
            {fpvLaps?.splits.length ? (
              <table className="list">
                <tbody>
                  {fpvLaps.splits.map((t, i) => (
                    <tr key={i}>
                      <td>{i + 1}번 게이트</td>
                      <td className="num">{fmtS(t)}</td>
                      <td className="num muted">{i ? `+${(t - fpvLaps.splits[i - 1]).toFixed(2)}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="muted small">출발 게이트를 지나면 게이트마다 시간이 쌓입니다.</div>
            )}
            <div className="muted small">
              비행 선이 게이트 사이에서 크게 휘거나 느려지는(옅은 색) 곳이 시간을 잃는 곳입니다.
            </div>
          </section>
        </CourseAnalysis>
      );
    }
    if (searchMode) {
      const st = src.search;
      const marks: AnalysisMark[] = [
        ...(st?.targets ?? []).map(
          (t) => ({ x: t.pos[0], y: t.pos[1], kind: t.found_at !== null ? "ok" : "bad" }) as AnalysisMark,
        ),
        ...(st?.reports ?? [])
          .filter((r) => r.target === null)
          .map((r) => ({ x: r.aim[0], y: r.aim[1], kind: "info", label: "오보" }) as AnalysisMark),
      ];
      return (
        <CourseAnalysis
          title="수색 분석"
          subtitle="본 곳(파랑)·놓친 실종자(빨강)·찾은 실종자(초록)·오보(흰 점)와 비행 선을 함께 봅니다"
          bounds={searchBounds(searchMapRef.current)}
          drawBase={(ctx, v) =>
            drawSearch(
              ctx,
              v,
              searchMapRef.current,
              src.seen,
              searchTerrainRef.current,
              simRef.current?.latestSearch?.[SEARCH.time] ?? 0,
            )
          }
          trail={tr}
          marks={marks}
          series={seriesOf("본 면적", "%")}
          onClose={close}
        >
          <section>
            <h4>요약</h4>
            <table className="list">
              <tbody>
                <tr>
                  <td>본 면적</td>
                  <td className="num">{Math.round((st?.coverage ?? 0) * 100)}%</td>
                </tr>
                <tr>
                  <td>찾은 실종자</td>
                  <td className="num">
                    {st?.found ?? 0} / {st?.total ?? 0}
                  </td>
                </tr>
                <tr>
                  <td>오보</td>
                  <td className={st?.false_reports ? "num bad" : "num"}>{st?.false_reports ?? 0}</td>
                </tr>
                <tr>
                  <td>보고도 지나친 실종자</td>
                  <td className={st?.missed_seen ? "num bad" : "num"}>{st?.missed_seen ?? 0}</td>
                </tr>
              </tbody>
            </table>
          </section>
          <section>
            <h4>실종자</h4>
            <table className="list">
              <tbody>
                {(st?.targets ?? []).map((t, i) => (
                  <tr key={i}>
                    <td>
                      {i + 1}. {["누움", "앉음", "서서 손짓", "걷기"][t.pose] ?? ""}
                    </td>
                    <td className={t.found_at !== null ? "num ok" : "num bad"}>
                      {t.found_at !== null ? `${t.found_at.toFixed(0)}초에 발견` : t.seen ? "보고 지나침" : "못 봄"}
                    </td>
                    <td className="num muted">{t.error_m !== null ? `오차 ${t.error_m.toFixed(1)}m` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="muted small">
              빨간 점 둘레에 파란(본 곳) 칸이 없으면 그곳을 보지 않은 것, 파란 칸 안에 있으면 보고도 알아보지 못한
              것입니다.
            </div>
          </section>
        </CourseAnalysis>
      );
    }
    const rs = src.recon;
    const reveal = !!src.reveal;
    return (
      <CourseAnalysis
        title="순찰 분석"
        subtitle="순찰 경로점·발견한 상황과 비행 선, 배터리 변화를 함께 봅니다"
        bounds={reconBounds(reconMapRef.current)}
        drawBase={(ctx, v) => drawRecon(ctx, v, reconMapRef.current, -1, rs?.pois.map(isFound), reveal)}
        trail={tr}
        series={seriesOf("배터리", "%", {
          v: reconMapRef.current.reserve_pct,
          label: `귀환 기준 ${reconMapRef.current.reserve_pct}%`,
        })}
        onClose={close}
      >
        <section>
          <h4>경로점</h4>
          <table className="list">
            <tbody>
              {Array.from({ length: rs?.waypoints_total ?? 0 }, (_, i) => (
                <tr key={i}>
                  <td>{i + 1}번</td>
                  <td className={rs?.waypoint_times[i] !== undefined ? "num ok" : "num muted"}>
                    {rs?.waypoint_times[i] !== undefined ? `${rs.waypoint_times[i].toFixed(0)}초` : "안 지남"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h4>발견한 상황</h4>
          <table className="list">
            <tbody>
              {(rs?.pois ?? []).map((p, i) => {
                const n = (p.answers ?? [p.answered]).filter((a) => a != null).length;
                const no = foundOrder(rs ?? null)[i];
                if (!no && !reveal) return null;
                return (
                  <tr key={p.id}>
                    <td>{no ? `발견 ${no}` : "못 찾음"}</td>
                    <td className="num">{no && p.found_t != null ? `${Math.round(p.found_t)}초에 발견` : "—"}</td>
                    <td className={n === 0 ? "num muted" : p.correct ? "num ok" : "num bad"}>
                      {n === 0
                        ? "답 안 함"
                        : p.questions_n
                          ? `${p.correct_n}/${p.questions_n} 맞음`
                          : p.correct
                            ? "✓ 맞음"
                            : "✗ 틀림"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section>
          <h4>배터리</h4>
          <div className="small">
            남음 {Math.round(rs?.battery_pct ?? 0)}% · 쓴 양 {(rs?.used_wh ?? 0).toFixed(1)} Wh
            {rs?.below_reserve && <span className="bad"> · 귀환 기준 아래로 내려감</span>}
          </div>
        </section>
      </CourseAnalysis>
    );
  };

  const minimap = sprayMode ? (
    <Minimap
      onRect={setMiniRect}
      bounds={sprayBounds(site().map)}
      getFrame={minimapFrame}
      draw={(ctx, v) => {
        const tr = searchTerrainRef.current;
        if (tr) drawTerrain(ctx, v, tr.info, tr.heights, 0);
        drawSprayBase(ctx, v, site().map);
        const g = sprayGridData;
        if (g && sprayHeat) drawSprayHeat(ctx, v, g.grid, g.info, g.stats.target_rate_lpha);
        drawSprayOutlines(ctx, v, site().map);
        // 작업 계획 미리 보기(줄)
        for (const ln of planPreview)
          drawPoly(ctx, v, [ln.a, ln.b], { stroke: "#ffd23f", width: 1.5, dash: [4, 3] }, false);
      }}
      trailStyle={(p) =>
        p.warn
          ? { stroke: "#ff3df2", width: 2.5 }
          : p.on
            ? { stroke: "rgba(255,255,255,0.95)", width: 1.8 }
            : { stroke: "rgba(255,255,255,0.45)", width: 1, dash: [2, 3] }
      }
      legend={
        <>
          {sprayHeat && (
            <span className="muted">
              색 = 목표 살포량 {site().q.target_rate_lpha}L/ha 대비(
              <span style={{ color: "#3cc850" }}>초록 75~125%</span> ·{" "}
              <span style={{ color: "#50c8e6" }}>하늘·파랑 적게·미살포</span> ·{" "}
              <span style={{ color: "#f0c832" }}>노랑·빨강 많이</span>) ·{" "}
            </span>
          )}
          <span className="muted">흰 실선 살포 · 점선 이동 · </span>
          <span style={{ color: "#ff8cf7" }}>분홍 기준 위반</span>
        </>
      }
    />
  ) : scenario === "fpv" ? (
    <Minimap
      onRect={setMiniRect}
      bounds={fpvBounds(fpvCourse)}
      getFrame={minimapFrame}
      radius={30}
      draw={(ctx, v) => drawFpv(ctx, v, fpvCourse, Math.round(simRef.current?.latestFpv?.[FPV.next] ?? 0))}
      legend={<span className="muted">초록 = 다음 게이트 · 노랑 화살표 = 기체</span>}
    />
  ) : scenario === "search" ? (
    <Minimap
      onRect={setMiniRect}
      bounds={searchBounds(searchMapRef.current)}
      getFrame={minimapFrame}
      draw={(ctx, v) => {
        drawSearch(
          ctx,
          v,
          searchMapRef.current,
          searchCover ? searchSeenRef.current : null,
          searchTerrainRef.current,
          simRef.current?.latestSearch?.[SEARCH.time] ?? 0,
        );
        drawSearchGuide(
          ctx,
          v,
          searchPatternRef.current?.points ?? null,
          searchPatternRef.current?.next ?? 0,
          searchStatsRef.current?.drops ?? [],
        );
      }}
      legend={<span className="muted">파랑 = 카메라로 본 곳 · 노랑 = 탐색 패턴 · 주황 = 떨어뜨린 물품</span>}
    />
  ) : scenario === "inspect" ? (
    <Minimap
      onRect={setMiniRect}
      bounds={inspectBounds(INSPECT_SITES[inspectSite])}
      getFrame={minimapFrame}
      draw={(ctx, v) => drawInspect(ctx, v, INSPECT_SITES[inspectSite], inspectStats?.defects ?? [], !!mission)}
      legend={<span className="muted">◆ 찾은 결함 · 옅은 회색 = 교량 바닥판(그 아래 GPS 음영)</span>}
    />
  ) : scenario === "recon" ? (
    <Minimap
      onRect={setMiniRect}
      bounds={reconBounds(reconMapRef.current)}
      getFrame={minimapFrame}
      draw={(ctx, v) =>
        drawRecon(
          ctx,
          v,
          reconMapRef.current,
          Math.round(simRef.current?.latestRecon?.[RECON.nextWp] ?? 0),
          reconStats?.pois.map(isFound),
        )
      }
      legend={<span className="muted">초록 = 다음 경로점 · ◆ 발견한 상황</span>}
    />
  ) : null;

  /** 스마트폰 화면: 위쪽 상태 줄 + 가상 스틱 + 임무 단추 */
  const phoneUi = () => {
    if (rp) return null;
    const cam = searchMode || reconMode || inspectMode;
    const key = (code: string) => () => void searchKeyRef.current(code);
    const actions: PhoneAction[] = [
      ...(cam
        ? [
            { key: "report", label: "📍 보고", title: "조준점 보고", main: true, onClick: key("KeyF") },
            { key: "up", label: "▲", title: "짐벌 위로", onClick: key("KeyI") },
            { key: "down", label: "▼", title: "짐벌 아래로", onClick: key("KeyK") },
            { key: "zoom", label: `🔍 ${gimbal.zoom}×`, title: "짐벌 줌", onClick: key("KeyZ") },
          ]
        : []),
      ...(searchMode ? [{ key: "drop", label: "📦", title: "구조 물품 투하", onClick: key("KeyP") }] : []),
      ...(reconMode
        ? [{ key: "orbit", label: "🔄", title: "선회", on: orbitOn, onClick: () => void toggleOrbit() }]
        : []),
      ...(searchMode || reconMode
        ? [
            {
              key: "thermal",
              label: "🌡",
              title: "열화상",
              on: thermal,
              onClick: () => {
                setThermal(!thermal);
                sceneRef.current?.setThermal(!thermal);
              },
            },
          ]
        : []),
      ...(sprayMode
        ? [
            {
              key: "spray",
              label: "💧 살포",
              title: "살포 켜기/끄기",
              main: true,
              on: !!sprayHud && sprayHud[SPRAY.switchOn] > 0.5,
              onClick: () => toggleSprayRef.current(),
            },
          ]
        : []),
    ];
    const views = scenario !== "exam1" ? SPRAY_VIEWS : VIEWS;
    const battery = searchMode
      ? searchHud?.[SEARCH.battery]
      : reconMode
        ? reconHud?.[RECON.battery]
        : inspectMode
          ? inspectStats?.battery_pct
          : undefined;
    const reserve = searchMode ? searchReserve : reconMode ? reconMapRef.current.reserve_pct : 25;
    return (
      <>
        {(!demo || autoState) && !inspect && spotPoi === null && !portrait && (
          <VirtualSticks sticks={touchSticks} mode={stickMode} />
        )}
        {!demo && !inspect && spotPoi === null && <PhoneActions items={actions} />}
        <PhoneBar
          menuOpen={phoneMenu}
          onMenu={() => setPhoneMenu((v) => !v)}
          scenario={scenarioOf(scenario)}
          onScenario={exam ? undefined : () => setPicker("open")}
          armed={armed}
          canArm={!!hud && hud.onGround && !demo && !hud.crashed}
          onArm={toggleArm}
          flightMode={fpvMode ? (acro ? "아크로" : "앵글") : gps && !demoAtti ? "GPS" : "ATTI"}
          onFlightMode={() => (fpvMode ? setAcroRef.current(!acro) : setGps(!gps))}
          view={views.find((v) => v.id === view)?.label ?? "시점"}
          onView={() => setView(views[(views.findIndex((v) => v.id === view) + 1) % views.length].id)}
          map={exam ? undefined : phoneMap}
          onMap={() => setPhoneMap((v) => !v)}
          recording={recording && !exam}
          onRecordStop={toggleRecord}
          badge={exam ? `평가 ${fmtClock((performance.now() - exam.startedAt) / 1000)}` : undefined}
          read={
            !hud || exam
              ? []
              : [
                  { text: `↕ ${hud.alt.toFixed(1)}m` },
                  { text: `${hud.speed.toFixed(1)}m/s` },
                  { text: `🧭 ${hud.heading.toFixed(0)}°` },
                  ...(battery !== undefined
                    ? [{ text: `🔋 ${Math.max(0, Math.round(battery))}%`, bad: battery < reserve }]
                    : []),
                  ...(sprayHud ? [{ text: `💧 ${sprayHud[SPRAY.liquidL].toFixed(1)}L` }] : []),
                ]
          }
        />
      </>
    );
  };

  // 따로 띄우는 경고. FPV 과정의 기체는 GPS를 쓰지 않으므로 GPS 경고를 내지 않는다
  const gpsAlert = !!hud && !fpvMode && (hud.gps.rthAborted || !hud.gps.signal || hud.gps.rthPhase > 0);
  const tightWarn: string[] = [];
  if (fpvTight && hud) {
    if (hud.vrs > 0.3) tightWarn.push("와류 고리 상태(VRS) — 앞이나 옆으로 빠져나가세요");
    if (hud.brokenProps.length && !hud.crashed)
      tightWarn.push(`${hud.brokenProps.map((i) => i + 1).join("·")}번 로터 멈춤`);
    if (hud.currentA > 0 && hud.elecHeat > 0.35) tightWarn.push("변속기/모터 과열 — 스로틀을 줄이세요");
    if (hud.currentA > 0 && hud.supply < 0.92) tightWarn.push("배터리 전압 떨어짐");
  }

  return (
    <div
      className={`app${fpvScreen ? " fpv-framed" : ""}${fpvTight ? " fpv-tight" : ""}${fpvBelow ? " fpv-below" : ""}${phone ? " phone" : ""}`}
      style={
        fpvScreen
          ? ({
              "--fpv-side": `${fpvScreen.left - 2 * FPV_GAP}px`,
              "--fpv-top": `${fpvScreen.top}px`,
              // 아래 비율 버튼(약 24px) 밑
              "--fpv-bottom": `${fpvScreen.top + fpvScreen.height + 30}px`,
              "--fpv-w": `${fpvScreen.width}px`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <canvas ref={canvasRef} className="view" />
      {fpvScreen && (
        <div
          className="fpv-bezel"
          style={{ left: fpvScreen.left, top: fpvScreen.top, width: fpvScreen.width, height: fpvScreen.height }}
        >
          <button
            onClick={toggleFpvAspect}
            title="화면 비율 바꾸기: 16:9(7인치 조종기·디지털 고글) ↔ 4:3(Fatshark 같은 아날로그 고글)"
          >
            📺 {ASPECT_LABEL[fpvAspect]} ⇄
          </button>
        </div>
      )}
      <div className="panel top">
        <button className="app-info" onClick={() => setSplash("info")} title="프로그램 정보·주의사항">
          {APP_NAME} ⓘ
        </button>
        <button
          disabled={!!exam || !!rp || demo}
          onClick={() => setBuilderOpen(true)}
          title="시중 부품을 골라 드론을 조립하고, 만든 기체로 FPV·수색·순찰·점검 과정에서 비행해 봅니다"
        >
          🛠 드론 만들기
        </button>
        <button
          className="scenario-chip"
          disabled={!!exam || !!rp}
          onClick={() => setPicker("open")}
          title={exam || rp ? "모의 평가·리플레이 중에는 과정을 바꿀 수 없습니다" : "교육 과정 바꾸기"}
          aria-label={`교육 과정: ${scenarioOf(scenario).name} (바꾸기)`}
        >
          {scenarioOf(scenario).icon} {scenarioOf(scenario).name} ▾
        </button>
        <span className={`mode-badge ${session}`}>
          {SESSION_LABEL[session]}
          {exam && hud && ` ${fmtClock((performance.now() - exam.startedAt) / 1000)}`}
        </span>
        {!rp && hud && (
          <>
            <span className={`state-chip ${armed ? "armed" : ""}`}>{armed ? "시동 켜짐" : "시동 꺼짐"}</span>
            {fpvMode ? (
              <span className="state-chip atti">{acro ? "아크로" : "앵글"}</span>
            ) : (
              <span className={`state-chip ${hud.gps.active ? "gps" : "atti"}`}>{hud.gps.active ? "GPS" : "ATTI"}</span>
            )}
            <WindChip wx={hud.windX} wy={hud.windY} />
            {exam && (
              <span className="state-chip variant" title={`시험관 지시: ${variantText(exam.variant)}`}>
                🧭 {variantShort(exam.variant)}
              </span>
            )}
          </>
        )}
      </div>
      {/* 타이틀 화면이 떠 있으면 그것부터(키·포커스를 서로 빼앗지 않게) */}
      {picker && !splash && (
        <ScenarioPicker
          current={scenario}
          first={picker === "first"}
          onPick={switchScenario}
          onClose={() => setPicker(null)}
          onVideos={() => setVideosOpen(true)}
        />
      )}
      {videosOpen && (
        <VideosDialog
          current={picker === "first" ? null : scenario}
          phone={phone}
          onClose={() => setVideosOpen(false)}
        />
      )}
      {toasts.length > 0 && (
        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.tone}`}>
              {t.text}
            </div>
          ))}
        </div>
      )}
      {phone && phoneUi()}
      {phone && disarmedHint && !armed && !rp && !demo && (
        <button className="ph-hint" onClick={() => setDisarmedHint(false)}>
          위쪽 [⏻ 시동]을 누르면 프로펠러가 돕니다. 15초 안에 띄우세요 ✕
        </button>
      )}
      {!phone && disarmedHint && !armed && !rp && !demo && (
        <div className="panel arm-hint">
          <strong>시동이 꺼져 있습니다</strong>
          <div>
            <kbd>E</kbd> 키를 누르거나, 조종기 두 스틱을 아래 안쪽(또는 바깥쪽)으로 0.5초 모으면(CSC) 시동이 걸립니다.
          </div>
          <div className="muted small">
            시동 후 15초 안에 이륙하지 않거나, 착륙 후 스로틀을 2초 내리고 있으면 꺼집니다.
          </div>
          <button className="small" onClick={() => setDisarmedHint(false)}>
            닫기
          </button>
        </div>
      )}
      {hud?.crashed && !rp && !demo && !crashHidden && !recorded && (
        <CrashPanel events={damage} onReset={() => resetToPad({ ask: false })} onClose={() => setCrashHidden(true)} />
      )}
      {padPanel && (
        <ControllerPanel
          fpv={fpvMode}
          profile={padProfile}
          onChange={(p) => {
            setPadProfile(p);
            setPadAux(loadAux(p.id));
          }}
          aux={padAux}
          onAux={setPadAux}
          stickMode={stickMode}
          keyboardSticks={hud?.sticks}
          onClose={() => setPadPanel(false)}
        />
      )}
      {examConfirm && (
        <div className="checklist-backdrop">
          <div className="panel exam-confirm" role="dialog" aria-label="모의 평가 시작">
            <strong>모의 평가를 시작할까요?</strong>
            <ul>
              <li>기체를 이착륙장(H)으로 옮기고 시동을 끈 상태에서 시작합니다.</li>
              <li>실제 시험처럼 기준 경로·허용 범위·궤적·상태 창이 숨겨집니다.</li>
              <li>
                이륙하면 <strong>고도 4m</strong>(3.5~4.5m)까지 올라가 정지하세요. 이 연습의 채점 기준 높이입니다.
              </li>
              <li>비행 기록이 자동으로 시작되고, 끝나면 자동 채점 결과를 보여 줍니다.</li>
              <li>
                착륙해 시동을 끄면 비행 후 점검(프로펠러 정지 확인·배터리 분리·기체·기록)이 이어지고, 마치면 채점합니다.
              </li>
              <li>
                정상접근 및 착륙은 자세모드(ATTI)로 해야 합니다.{" "}
                {phone ? (
                  "위쪽 [GPS/ATTI] 단추로"
                ) : (
                  <>
                    <kbd>G</kbd> 키로
                  </>
                )}{" "}
                바꿀 수 있습니다.
              </li>
              <li>현재 바람: {wind.speed > 0 ? `${wind.speed} m/s, ${windFromName(wind.fromDeg)}에서` : "없음"}</li>
            </ul>
            <div className="small">코스 방향(삼각비행 시작 쪽·원주비행 방향·비상착륙장)</div>
            <label className="choice">
              <input type="radio" checked={examRandom} onChange={() => setExamRandom(true)} /> 시험관 지시처럼 무작위로
              정하기(시작할 때 알려 줌)
            </label>
            <label className="choice">
              <input type="radio" checked={!examRandom} onChange={() => setExamRandom(false)} /> 지금 설정대로:{" "}
              {variantShort(variant)}
            </label>
            <div className="row">
              <button className="on" onClick={startExam}>
                시작
              </button>
              <button onClick={() => setExamConfirm(false)}>취소</button>
            </div>
          </div>
        </div>
      )}
      <div
        className={`panel controls${!phone && menuFolded ? " folded" : ""}`}
        hidden={!!rp || (phone && !phoneMenu)}
        onClick={(e) => {
          // 스마트폰·좁은 창의 서랍: 창을 여는 단추를 누르면 닫는다(고르기 묶음은 여러 번 누르므로 그대로)
          const b = (e.target as HTMLElement).closest("button");
          if (!b || b.closest(".group, .menu-fold")) return;
          if (phone) setPhoneMenu(false);
          // PC에서는 켜고 끄거나 돌려 가며 고르는 단추(data-stay)도 그대로 둔다
          else if (window.innerWidth <= 800 && !b.closest("[data-stay]")) setMenuFolded(true);
        }}
      >
        {phone && (
          <>
            <button disabled={!!exam || demo} onClick={() => setBuilderOpen(true)}>
              🛠 드론 만들기
            </button>
            <button disabled={!!exam} onClick={() => setVideosOpen(true)}>
              🎬 사용법 영상
            </button>
            <button onClick={() => setSideOpen(true)}>👤 로그인 · 기록</button>
            <button onClick={() => setSplash("info")}>ⓘ 프로그램 정보</button>
          </>
        )}
        {!phone && menuFolded ? (
          <button
            className="menu-fold"
            aria-expanded={false}
            aria-label="메뉴 펼치기"
            title="메뉴 펼치기 (M 키)"
            onClick={() => setMenuFolded(false)}
          >
            ☰ 메뉴
          </button>
        ) : (
          <>
            <div className="group">
              {(scenario !== "exam1" ? SPRAY_VIEWS : VIEWS).map((v) => (
                <button key={v.id} className={view === v.id ? "on" : ""} onClick={() => setView(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
            {fpvMode ? (
              <div className="group">
                <button
                  className={!acro ? "on" : ""}
                  onClick={() => setAcroRef.current(false)}
                  title="앵글 모드: 스틱을 놓으면 수평으로 돌아옴(G 키로 전환)"
                >
                  앵글
                </button>
                <button
                  className={acro ? "on" : ""}
                  onClick={() => setAcroRef.current(true)}
                  title="아크로 모드: 스틱 = 회전 속도, 놓아도 그 자세 유지(G 키로 전환)"
                >
                  아크로
                </button>
              </div>
            ) : (
              <div className="group">
                <button className={!gps || demoAtti ? "on" : ""} onClick={() => setGps(false)} title="G 키로 전환">
                  자세모드(ATTI)
                </button>
                <button className={gps && !demoAtti ? "on" : ""} onClick={() => setGps(true)} title="G 키로 전환">
                  GPS
                </button>
              </div>
            )}
            <button
              className={armed ? "on" : ""}
              disabled={!hud || !hud.onGround || demo || hud.crashed}
              onClick={toggleArm}
              title="E 키, 또는 조종기 CSC(두 스틱 아래 안쪽 0.5초)"
            >
              ⏻ {armed ? "시동 끄기" : "시동 걸기"}
            </button>
            <button
              className={padPanel ? "on" : ""}
              onClick={() => setPadPanel((v) => !v)}
              title="조종기 종류 선택·보정"
            >
              🎮 조종기
            </button>
            <div className="group">
              <button className={stickMode === 2 ? "on" : ""} onClick={() => setStickMode(2)}>
                모드 2
              </button>
              <button className={stickMode === 1 ? "on" : ""} onClick={() => setStickMode(1)}>
                모드 1
              </button>
            </div>
            {scenario === "exam1" && <PathToggles value={display} onChange={setDisplay} disabled={!!exam} />}
            {inspectMode ? (
              <>
                {keySensGroup}
                <button
                  onClick={() => resetToPad()}
                  title="출발점으로 옮깁니다(찾은 결함은 그대로 두고 배터리는 새것으로)"
                >
                  출발점으로 리셋
                </button>
                <button onClick={() => newInspection()} title="같은 현장에서 결함 자리·종류·균열 폭만 새로 정합니다">
                  🔄 새 점검
                </button>
                <button
                  disabled={demo}
                  onClick={() => {
                    newInspection();
                    startInspectPilot(`${INSPECT_SITE_NAME[inspectSiteRef.current]} 점검 데모`, { count: 6 });
                  }}
                  title="이 현장의 점검 계획대로 훑으며 카메라에 보이는 결함만 보고하는 데모(케이블·부재와 이격 거리 유지)"
                >
                  ▶ 점검 데모
                </button>
                <button
                  className="attn"
                  onClick={() => {
                    if (missionRef.current)
                      toastRef.current("점검이 끝났습니다 — 🔄 새 점검이나 출발점으로 리셋", "warn");
                    else simRef.current?.inspectReport();
                  }}
                  title="F 키"
                >
                  📍 결함 보고
                </button>
                <button
                  className={inspectResult ? "on" : ""}
                  onClick={() => {
                    simRef.current?.inspectStats();
                    setInspectResult((v) => !v);
                  }}
                >
                  📋 점검 결과
                </button>
                <PickerButton
                  icon="🏗"
                  noun="현장"
                  value={INSPECT_SITE_NAME[inspectSite]}
                  open={inspectSitesOpen}
                  onClick={() => {
                    if (demo) {
                      toastRef.current("데모 중에는 현장을 바꿀 수 없습니다", "warn");
                      return;
                    }
                    setInspectSitesOpen((v) => !v);
                  }}
                  title="점검 현장 고르기: 교량(거더교·현수교·사장교), 건물(아파트·사무용 빌딩·상가)"
                />
                <button
                  className={showCurriculum ? "on" : "attn"}
                  onClick={() => setShowCurriculum(true)}
                  title="시설물 점검 과정: 회차별 설명·데모·단계별 연습"
                >
                  📚 회차별 과정
                </button>
                {windBtn}
                {voiceBtn}
                {soundBtn}
                {displayBtn}
              </>
            ) : reconMode ? (
              <>
                {keySensGroup}
                <button
                  onClick={() => resetToPad()}
                  title="출발점으로 옮기고 임무를 처음부터 시작합니다(배터리는 새것으로)"
                >
                  출발점으로 리셋
                </button>
                <button
                  className="attn"
                  onClick={() => searchKeyRef.current("KeyF")}
                  title="짐벌 화면 가운데 조준점에 상황을 맞추고 보고합니다(F 키)"
                >
                  🎯 발견 보고
                </button>
                <button
                  className={orbitOn ? "on" : ""}
                  onClick={() => toggleOrbit()}
                  title="선회(오빗, O 키): 짐벌 조준점을 중심으로 같은 반지름으로 돌며 카메라가 중심을 봅니다"
                >
                  🔄 선회
                </button>
                <button
                  data-stay
                  className={reconNight ? "on" : ""}
                  onClick={() => setReconNight(!reconNight)}
                  title="야간 순찰: 어두워 일반 카메라는 식별 거리가 절반으로 줄고, 열화상은 사람·엔진 열이 보입니다"
                >
                  🌙 야간
                </button>
                <button
                  className={thermal ? "on" : ""}
                  onClick={() => setThermal(!thermal)}
                  title="열화상: 사람의 열이 하얗게 보입니다(보조 화면). 야간에는 식별 거리가 줄지 않습니다"
                >
                  🌡 열화상
                </button>
                <div className="group" title="짐벌 카메라를 아래로 숙인 각(I·K 키)">
                  <button onClick={() => searchKeyRef.current("KeyI")}>짐벌 ▲</button>
                  <button disabled>{gimbal.pitch}°</button>
                  <button onClick={() => searchKeyRef.current("KeyK")}>짐벌 ▼</button>
                </div>
                <div className="group" title="줌(Z 키)">
                  {ZOOMS.map((z) => (
                    <button
                      key={z}
                      className={gimbal.zoom === z ? "on" : ""}
                      onClick={() => setGimbal({ ...gimbal, zoom: z })}
                    >
                      줌 {z}×
                    </button>
                  ))}
                </div>
                <button
                  className={reconPanel === "result" ? "on" : ""}
                  onClick={() => {
                    simRef.current?.reconStats();
                    setReconPanel((p) => (p === "result" ? null : "result"));
                  }}
                >
                  📋 임무 결과
                </button>
                <button
                  className={pilotCaption ? "on" : ""}
                  onClick={() => {
                    if (reconPilotRef.current) {
                      endIncidentDemo();
                      simRef.current?.demo(false);
                      stopSpeaking();
                      return;
                    }
                    if (demo) {
                      toggleDemo();
                      return;
                    }
                    // 지금 임무 그대로(밤이면 열화상으로) 옥상에서 이륙해 순찰하고, 보이는 상황만 보고한다
                    resetMission();
                    startReconPilot("순찰 데모 비행 · 지금 임무", {
                      observe: true,
                      thermal: reconNightRef.current,
                      night: reconNightRef.current,
                    });
                  }}
                  title="데모 비행: 옥상에서 이륙해 순찰 경로점마다 네 갈래 길을 살피고, 카메라에 보이는 상황만 보고·답한 뒤 귀환합니다"
                >
                  {pilotCaption ? "■ 데모 중지" : "▶ 데모 비행"}
                </button>
                <button
                  onClick={() => newReconMission()}
                  title="새 임무: 무작위면 건물·차량·경로점·문제 정답이 바뀝니다"
                >
                  🔄 새 임무
                </button>
                <button className={courseAnalysis ? "on" : ""} onClick={openCourseAnalysis}>
                  🔬 비행 분석
                </button>
                <PickerButton
                  icon="🏙"
                  noun="지역"
                  value={reconAreaName(reconDistrict)}
                  open={reconAreasOpen}
                  onClick={() => setReconAreasOpen((v) => !v)}
                  title="순찰 지역 고르기: 격자 시가지(도심·주거·공업·구도심, 섞기)와 송도 센트럴파크(실제 지형 바탕) 서쪽·동쪽. 무작위 임무도 여기서 고릅니다"
                />
                <button
                  className={showCurriculum ? "on" : "attn"}
                  onClick={() => setShowCurriculum(true)}
                  title="순찰·감시 과정: 회차별 설명·데모·단계별 연습"
                >
                  📚 회차별 과정
                </button>
                {windBtn}
                {voiceBtn}
                {soundBtn}
                {displayBtn}
              </>
            ) : searchMode ? (
              <>
                {keySensGroup}
                <button onClick={() => resetToPad()}>출발점으로 리셋</button>
                <button className="attn" onClick={() => simRef.current?.searchReport()} title="F 키">
                  📍 발견 보고
                </button>
                <button
                  onClick={() => simRef.current?.searchDrop()}
                  title="구조 물품(구명조끼·구급 키트) 투하(P 키): 실종자 5m 안에 떨어지면 전달. 바람에 밀립니다"
                >
                  📦 투하({searchStats?.kits_left ?? 2})
                </button>
                <button
                  data-stay
                  className={searchPattern ? "on" : ""}
                  onClick={() => cyclePattern()}
                  title="탐색 패턴 안내: 끔 → 평행(ㄹ자) → 확대 정방형 → 섹터. 다음 꺾는 점을 미니맵·화면·상태 줄로 알려 줍니다"
                >
                  🧭 {searchPattern ? PATTERN_NAME[searchPattern.kind] : "패턴"}
                </button>
                <div className="group" title="짐벌 카메라를 아래로 숙인 각(I·K 키)">
                  <button onClick={() => searchKeyRef.current("KeyI")}>짐벌 ▲</button>
                  <button disabled>{gimbal.pitch}°</button>
                  <button onClick={() => searchKeyRef.current("KeyK")}>짐벌 ▼</button>
                </div>
                <div className="group" title="줌(Z 키)">
                  {ZOOMS.map((z) => (
                    <button
                      key={z}
                      className={gimbal.zoom === z ? "on" : ""}
                      onClick={() => setGimbal({ ...gimbal, zoom: z })}
                    >
                      줌 {z}×
                    </button>
                  ))}
                </div>
                <button
                  className={thermal ? "on" : ""}
                  onClick={() => {
                    setThermal(!thermal);
                    sceneRef.current?.setThermal(!thermal);
                  }}
                  title="열화상: 사람의 열만 하얗게 보입니다(보조 화면)"
                >
                  🌡 열화상
                </button>
                <button
                  className={searchCover ? "on" : ""}
                  onClick={() => setSearchCover((v) => !v)}
                  title="카메라로 알아볼 수 있게 본 곳을 미니맵(관제 화면)에 파랗게 표시합니다. 3D 화면에는 그리지 않습니다"
                >
                  🗺 본 곳
                </button>
                <button className={searchResult ? "on" : ""} onClick={() => showSearchResult(!searchResult)}>
                  📋 수색 결과
                </button>
                <button className={courseAnalysis ? "on" : ""} onClick={openCourseAnalysis}>
                  🔬 비행 분석
                </button>
                <button onClick={newSearch}>🔄 새 수색</button>
                <PickerButton
                  icon="🗺"
                  noun="지형"
                  value={searchMap.terrain_name ?? "기본"}
                  open={searchMapsOpen}
                  onClick={() => setSearchMapsOpen((v) => !v)}
                  title="수색 지형 고르기: 강·해안가·갯벌·산림 중에서 고릅니다. 무작위 지형도 여기서 고릅니다"
                />
                <PickerButton
                  icon={searchEnv.night ? "🌙" : "☀"}
                  noun="환경"
                  value={envLabel(searchEnv).replace(/[☀🌙🌫🌧]\uFE0F?\s?/gu, "")}
                  open={searchEnvOpen}
                  onClick={() => setSearchEnvOpen((v) => !v)}
                  title="수색 환경 고르기: 낮·밤, 맑음·안개·비, 탐조등"
                />
                <button
                  className={showCurriculum ? "on" : "attn"}
                  onClick={() => setShowCurriculum(true)}
                  title="수색·구조 과정: 회차별 설명·데모·단계별 연습"
                >
                  📚 회차별 과정
                </button>
                {windBtn}
                {voiceBtn}
                {soundBtn}
                {displayBtn}
              </>
            ) : fpvMode ? (
              <>
                {keySensGroup}
                <button onClick={() => resetToPad()} title="출발 패드로 옮기고 기록을 처음부터 시작합니다">
                  출발점으로 리셋
                </button>
                <button className={courseAnalysis ? "on" : ""} onClick={openCourseAnalysis}>
                  🔬 비행 분석
                </button>
                <button
                  className={demo || briefing ? "on" : ""}
                  onClick={() => fpvCourseDemo(1)}
                  title="자동 조종으로 이 코스를 레이싱 선(멈추지 않는 매끄러운 길)으로 한 바퀴 비행해 보여 줍니다"
                >
                  {demo || briefing ? "■ 데모 멈추기" : "▶ 코스 데모"}
                </button>
                <button
                  data-stay
                  className={ghostOn ? "on" : ""}
                  onClick={() => setGhostOn(!ghostOn)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    clearGhost();
                  }}
                  title="고스트: 이 코스 내 최고 랩을 반투명 기체로 함께 보여 줍니다(랩을 마치면 더 빠를 때 저장). 오른쪽 클릭 = 지우기"
                >
                  👻 고스트
                </button>
                <button className={fpvResult ? "on" : ""} onClick={() => showFpvResult(!fpvResult)}>
                  ⏱ 랩 기록
                </button>
                <PickerButton
                  icon="🏁"
                  noun="코스"
                  value={fpvCourse.level || "내 코스"}
                  open={fpvCoursesOpen}
                  onClick={() => setFpvCoursesOpen((v) => !v)}
                  title="FPV 코스 고르기: 난이도별 코스·내 코스, 코스 편집기"
                />
                <button
                  className={showCurriculum ? "on" : "attn"}
                  onClick={() => setShowCurriculum(true)}
                  title="FPV 비행 과정: 회차별 설명·데모·단계별 연습"
                >
                  📚 회차별 과정
                </button>
                <button className={openPanel === "fpvcam" ? "on" : ""} onClick={() => togglePanel("fpvcam")}>
                  📷 카메라
                </button>
                {windBtn}
                {voiceBtn}
                {soundBtn}
                {displayBtn}
              </>
            ) : sprayMode ? (
              <>
                {keySensGroup}
                <button onClick={() => resetToPad()}>이착륙장으로 리셋</button>
                <button
                  className={sprayOn ? "on" : ""}
                  disabled={!sprayHud}
                  onClick={toggleSpraySwitch}
                  title="살포 스위치(F 키). 켜 두어도 비행 중일 때만 뿌려집니다"
                >
                  💧 {sprayOn ? "살포 끄기" : "살포 켜기"}
                </button>
                <button
                  className={openPanel === "plan" ? "on" : ""}
                  onClick={() => togglePanel("plan")}
                  title="필지 자동 경로·A-B 반자동 작업 계획과 자동 비행"
                >
                  🧭 작업 계획
                </button>
                <button className={openPanel === "spray" ? "on" : ""} onClick={() => togglePanel("spray")}>
                  🛢 방제 설정
                </button>
                <button
                  className={sprayCheckOpen ? "on" : ""}
                  onClick={() => setSprayCheckOpen((v) => !v)}
                  title="무인항공방제 안전점검 체크리스트(살포 전·살포 단계·살포 후)와 방제 기록부 — 농촌진흥청 안전사용 매뉴얼 부록 1"
                >
                  📋 방제 점검표
                </button>
                <button className={sprayResult ? "on" : ""} onClick={() => showSprayResult(!sprayResult)}>
                  📊 살포 결과
                </button>
                <button
                  className={sprayAnalysis ? "on" : ""}
                  onClick={() => {
                    simRef.current?.sprayGrid();
                    setSprayAnalysis((v) => !v);
                  }}
                  title="전체 지도에서 어디에 얼마나 뿌렸는지 분석합니다(단면·필지별·경로·위반 구간)"
                >
                  🔬 살포 분석
                </button>
                <button
                  data-stay
                  className={sprayHeat ? "on" : ""}
                  onClick={() => setSprayHeat((v) => !v)}
                  title="논 위에 뿌려진 양을 색으로 보여 줍니다(파랑 미살포 · 초록 적정 · 빨강 과다)"
                >
                  🗺 살포 지도
                </button>
                {scenario === "spray" && (
                  <PickerButton
                    icon="🌾"
                    noun="연습장"
                    value={CROP_SITES.find((c) => c.id === site().id)?.name ?? "연습장"}
                    open={spraySitesOpen}
                    onClick={() => {
                      if (demo || autoState) {
                        toastRef.current("데모·자동 비행 중에는 연습장을 바꿀 수 없습니다", "warn");
                        return;
                      }
                      setSpraySitesOpen((v) => !v);
                    }}
                    title="방제 연습장 고르기: 평지 논(벼)·다랑이 논(벼)·콩밭. 작물마다 목표 살포량이 다릅니다"
                  />
                )}
                <button
                  className={showCurriculum ? "on" : "attn"}
                  onClick={() => setShowCurriculum(true)}
                  title="방제 실무 과정: 회차별 설명·데모·단계별 연습"
                >
                  📚 회차별 과정
                </button>
                <button className={sprayTool === "calc" ? "on" : ""} onClick={() => setSprayTool("calc")}>
                  🧮 약량 계산기
                </button>
                {windBtn}
                {voiceBtn}
                {soundBtn}
                {displayBtn}
              </>
            ) : exam ? (
              <>
                <button
                  className={inspect ? "on" : ""}
                  disabled={!hud || !hud.onGround || armed || hud.crashed}
                  onClick={() => (inspect ? setInspect(null) : startInspect())}
                  title="비행 전 기체 점검(평가에 반영)"
                >
                  🔍 기체 점검
                </button>
                <button className="rec on" onClick={() => endExam(false)} title="비행을 마치고 채점합니다">
                  ■ 평가 종료
                </button>
                <button onClick={() => endExam(true)}>평가 중단</button>
              </>
            ) : (
              <>
                {keySensGroup}
                <button onClick={() => resetToPad()}>이착륙장으로 리셋</button>
                <button
                  className={demo || briefing ? "on" : ""}
                  onClick={toggleDemo}
                  title="이착륙장에서 시험 코스 전체를 자동으로 비행해 보여 줍니다"
                >
                  {demo || briefing ? "■ 데모 중지" : "▶ 데모 비행"}
                </button>
                <button
                  onClick={() => setExamConfirm(true)}
                  title="실제 시험처럼 보조 표시 없이 코스를 비행하고 채점합니다"
                >
                  📝 모의 평가
                </button>
                <button
                  className={guideView ? "on" : ""}
                  onClick={() => (guideView ? stopGuide({ discard: true }) : setGuideStartOpen(true))}
                  title="시험 코스를 직접 비행하며 다음 동작·조종기 조작·구호를 듣고, 벗어나면 음성으로 바로잡습니다"
                >
                  🧑‍🏫 {guideView ? "가이드 그만" : "가이드 비행"}
                </button>
                <button
                  className={showCurriculum ? "on" : "attn"}
                  onClick={() => setShowCurriculum(true)}
                  title="15회차 과정: 회차별 조종 가이드, 데모, 조종기 조작 안내, 단계별 연습"
                >
                  📚 회차별 과정
                </button>
                {voiceBtn}
                {soundBtn}
                <button
                  className={openPanel === "variant" ? "on" : ""}
                  onClick={() => togglePanel("variant")}
                  title={`코스 방향: ${variantText(variant)}`}
                >
                  🧭 코스 방향
                </button>
                {displayBtn}
                <button className={openPanel === "gps" ? "on" : ""} onClick={() => togglePanel("gps")}>
                  GPS 설정
                </button>
                <button
                  disabled={!hud || hud.onGround || hud.gps.fix === 0 || !Number.isFinite(hud.gps.homeX) || demo}
                  className={hud && hud.gps.rthPhase > 0 ? "on" : ""}
                  onClick={() => simRef.current?.rth(!(hud && hud.gps.rthPhase > 0))}
                  title="귀환 고도까지 상승한 뒤 홈 지점으로 돌아와 착륙합니다(GPS 필요)"
                >
                  {hud && hud.gps.rthPhase > 0 ? "■ 귀환 취소" : "⌂ 자동 귀환"}
                </button>
                <button
                  className={inspect ? "on" : ""}
                  disabled={!hud || !hud.onGround || armed || demo || briefing || hud.crashed}
                  onClick={() => (inspect ? setInspect(null) : startInspect())}
                  title="시동 전에 기체를 가까이 보며 부위별로 점검하고 구호를 외칩니다(결과는 점검표에 표시)"
                >
                  🔍 기체 점검
                </button>
                <button className={phaseStatus(check, "pre").done ? "" : "attn"} onClick={() => setShowChecklist(true)}>
                  점검표 {phaseStatus(check, "pre").done ? "✓" : ""}
                </button>
                {windBtn}
                <button className={recording ? "rec on" : "rec"} onClick={toggleRecord}>
                  {recording ? "■ 기록 종료" : "● 기록 시작"}
                </button>
              </>
            )}
            {scenario !== "exam1" && (
              <button
                className={recording ? "rec on" : "rec"}
                onClick={toggleRecord}
                title="비행과 임무 장치(살포·게이트·카메라) 상태를 기록해 리플레이로 다시 봅니다"
              >
                {recording ? "■ 기록 종료" : "● 기록 시작"}
              </button>
            )}
            <button
              className="menu-fold tab"
              aria-expanded={true}
              aria-label="메뉴 숨기기"
              title="메뉴 숨기기 — 화면을 넓게 봅니다 (M 키)"
              onClick={() => setMenuFolded(true)}
            >
              ▲ 숨기기
            </button>
          </>
        )}
      </div>
      {openPanel === "display" && !rp && (
        <div className="panel wind-panel">
          <DisplayPanel
            value={display}
            onChange={setDisplay}
            onClearTrail={() => sceneRef.current?.overlay?.clearTrails()}
            onClose={() => setOpenPanel(null)}
          />
        </div>
      )}
      {openPanel === "gps" && !rp && (
        <div className="panel wind-panel" role="dialog" aria-label="GPS 설정">
          <GpsControl rtk={rtk} signal={gpsSignal} onRtk={setRtk} onSignal={setGpsSignal} />
          <div className="panel-foot">
            <button onClick={() => setOpenPanel(null)}>닫기</button>
          </div>
        </div>
      )}
      {showChecklist && (
        <Checklist
          value={check}
          onChange={setCheck}
          onClose={() => {
            setShowChecklist(false);
            setCheckFocus(null);
          }}
          live={checkLive}
          focused={canInspect && !inspect ? checkFocus : null}
          onFocusItem={setCheckFocus}
        />
      )}
      {inspect && (
        <InspectionPanel
          steps={inspect.steps}
          index={inspect.i}
          results={inspect.results}
          live={checkLive}
          auto={inspect.auto}
          exam={inspect.exam}
          phase={inspect.post ? "post" : "pre"}
          note={inspect.note}
          onSkip={() => {
            skipInspectRef.current = true;
            stopSpeaking();
          }}
          onStopDemo={toggleDemo}
          onMark={markInspect}
          onRepair={repairInspect}
          onGo={(i) => setInspect({ ...inspect, i: Math.max(0, Math.min(inspect.steps.length, i)) })}
          onOpenChecklist={() => {
            setInspect(null);
            setShowChecklist(true);
          }}
          onClose={() => setInspect(null)}
        />
      )}
      {openPanel === "variant" && !rp && !exam && (
        <div className="panel wind-panel">
          <VariantPanel
            value={variant}
            windSide={crosswindSideFor(wind)}
            onChange={setVariant}
            locked={
              recording
                ? "기록 중에는 바꿀 수 없습니다(기록을 마친 뒤 바꾸세요)"
                : demo || briefing
                  ? "데모 비행 중에는 바꿀 수 없습니다"
                  : guideView && !guideView.done
                    ? "가이드 비행 중에는 바꿀 수 없습니다"
                    : undefined
            }
            onClose={() => setOpenPanel(null)}
          />
        </div>
      )}
      {openPanel === "wind" && !rp && (
        <div className="panel wind-panel" role="dialog" aria-label="바람 설정">
          <WindControl value={wind} onChange={setWind} />
          <div className="panel-foot">
            <button onClick={() => setOpenPanel(null)}>닫기</button>
          </div>
        </div>
      )}
      {openPanel === "plan" && sprayMode && !rp && (
        <div className="panel wind-panel">
          <SprayPlanPanel
            fields={planFieldsOfSite.fields}
            exclude={planFieldsOfSite.exclude}
            defaultDir={site().id === "terrace" ? "ew" : "ns"}
            swath={sprayPlanSwath}
            defaultSpeed={Math.min(site().planSpeed, Math.round(site().ops.speed_max_mps * 0.9 * 10) / 10)}
            speedMax={site().ops.speed_max_mps}
            heightRange={site().ops.alt_above_crop_m}
            crop={site().crop}
            rateLpha={site().q.target_rate_lpha}
            tankL={sprayHud?.[SPRAY.tankL] ?? 10}
            liquidL={sprayHud?.[SPRAY.liquidL] ?? 0}
            airborne={!!hud && !hud.onGround && hud.armed}
            here={[hud?.x ?? 0, hud?.y ?? 0]}
            onPreview={setPlanPreview}
            onStart={startAuto}
            onClose={() => setOpenPanel(null)}
          />
        </div>
      )}
      {openPanel === "spray" && sprayMode && !rp && (
        <div className="panel wind-panel">
          <SprayPanel
            key={site().id}
            swath={sprayPlanSwath}
            maxFlow={sprayCfg?.max_flow_lpm ?? 2}
            flowNow={sprayHud?.[SPRAY.flowLpm] ?? 0}
            tank={sprayHud?.[SPRAY.tankL] ?? 10}
            liquid={sprayHud?.[SPRAY.liquidL] ?? 0}
            canFill={!!hud && hud.onGround && !hud.armed && !hud.crashed}
            onFlow={(lpm, planSpeed) => {
              simRef.current?.sprayFlow(lpm);
              simRef.current?.sprayLink(sprayLink, planSpeed);
              toastRef.current(`유량 ${lpm.toFixed(2)} L/min으로 맞췄습니다`, "ok");
            }}
            link={sprayLink}
            onLink={(on, planSpeed) => {
              setSprayLink(on);
              simRef.current?.sprayLink(on, planSpeed);
            }}
            onEmpty={() => {
              simRef.current?.sprayLiquid(0);
              toastRef.current("탱크를 비웠습니다", "info");
            }}
            battery={(sprayHud?.[SPRAY.batteryPct] ?? -1) >= 0 ? sprayHud![SPRAY.batteryPct] : null}
            onBattery={() => {
              simRef.current?.sprayBattery(100);
              setBatterySwaps((n) => n + 1);
              toastRef.current("배터리를 가득 찬 것으로 바꿨습니다", "ok");
            }}
            onFill={() => {
              simRef.current?.sprayFill(1000);
              toastRef.current("약액을 가득 채웠습니다 — 기체가 그만큼 무거워집니다", "ok");
            }}
            onClear={() => {
              simRef.current?.sprayClear();
              simRef.current?.sprayGrid();
              setSprayResult(false);
              if (!lesson && !demo) setSprayGoal(null);
              toastRef.current("살포 지도를 지웠습니다 — 새 작업을 시작합니다", "info");
            }}
            onClose={() => setOpenPanel(null)}
          />
        </div>
      )}
      {fpvCoursesOpen && fpvMode && !rp && (
        <FpvCourses
          current={fpvCourse}
          onChoose={(c) => {
            chooseFpvCourse(c);
            setFpvCoursesOpen(false);
          }}
          onEdit={(c) => {
            setFpvCoursesOpen(false);
            setFpvEditing(c);
          }}
          onDeleted={(id) => {
            if (fpvCourseRef.current.id === id) chooseFpvCourse(BUILTIN_COURSES[0]);
          }}
          onClose={() => setFpvCoursesOpen(false)}
        />
      )}
      {fpvEditing && fpvMode && !rp && (
        <FpvEditor
          course={fpvEditing}
          onSaved={(c, fly) => {
            setFpvEditing(null);
            // 지금 날고 있는 코스를 고쳤으면 그냥 저장해도 바로 바꾼다
            if (fly || c.id === fpvCourseRef.current.id) chooseFpvCourse(c);
            else toastRef.current(`"${c.title}" 코스를 저장했습니다(🏁 코스에서 고름)`, "ok");
          }}
          onClose={() => setFpvEditing(null)}
        />
      )}
      {openPanel === "fpvcam" && fpvMode && !rp && (
        <div className="panel wind-panel">
          <FpvCameraPanel
            tilt={fpvCam.tilt}
            fov={fpvCam.fov}
            onChange={(c) => {
              setFpvCam(c);
              sceneRef.current?.setFpvCamera(c.tilt, (c.fov * Math.PI) / 180);
            }}
            onClose={() => setOpenPanel(null)}
          />
        </div>
      )}
      {fpvMode && fpvHud && hud && (!rp || rp.mission) && (
        <FpvOsd
          fp={fpvHud}
          speed={hud.speed}
          alt={hud.alt}
          acro={acro}
          thrust={
            kbAssistRef.current && !acro && !demo
              ? undefined
              : fpvThrust(hud.sticks.throttle, (kbAssistRef.current || padCenteredRef.current) && !demo)
          }
          assist={kbAssistRef.current && !acro && !demo}
          frame={fpvScreen}
        />
      )}
      {fpvScreen && (searchMode || reconMode || inspectMode) && hud && (
        <CamOsd
          frame={fpvScreen}
          gpsMode={hud.gps.active}
          sats={hud.gps.sats}
          signal={hud.gps.signal}
          battery={
            searchMode
              ? (searchHud?.[SEARCH.battery] ?? 100)
              : reconMode
                ? (reconHud?.[RECON.battery] ?? 100)
                : (inspectStats?.battery_pct ?? 100)
          }
          reserve={
            searchMode
              ? searchReserve
              : reconMode
                ? reconMapRef.current.reserve_pct
                : (INSPECT_SITES[inspectSite].reserve_pct ?? 25)
          }
          alt={hud.alt - takeoffAltRef.current}
          speed={hud.speed}
          heading={hud.heading}
          homeDist={Math.hypot(hud.gps.homeX - hud.x, hud.gps.homeY - hud.y)}
        />
      )}
      {(searchMode || reconMode || inspectMode) && !rp && spotPoi === null && (
        <GimbalFrame
          pitch={gimbal.pitch}
          zoom={gimbal.zoom}
          thermal={thermal}
          rect={pip}
          hidden={gimbalHidden}
          onHidden={setGimbalHidden}
        />
      )}
      {inspectMode && !rp && (
        <InspectBar
          s={inspectStats}
          siteName={INSPECT_SITE_NAME[inspectSite]}
          near={hud && !hud.onGround ? nearStructure(INSPECT_SITES[inspectSite], hud.x, hud.y, hud.alt) : null}
          onSwap={
            hud && hud.onGround && !hud.armed && !demo
              ? () => {
                  simRef.current?.inspectSwapBattery();
                  toastRef.current("배터리를 새것으로 바꿨습니다 — 남은 점검을 이어 가세요", "ok");
                }
              : undefined
          }
        />
      )}
      {inspectMode && inspectCard !== null && inspectStats && !rp && (
        <InspectCard
          s={inspectStats}
          k={inspectCard}
          measured={crackMeasured[inspectStats.defects[inspectCard]?.id ?? ""]}
          onMeasure={(mm) => {
            const id = inspectStats.defects[inspectCard]?.id;
            if (id) setCrackMeasured((m) => ({ ...m, [id]: mm }));
          }}
          onAnswer={(q, c) => simRef.current?.inspectAnswer(inspectCard, q, c)}
          onClose={() => setInspectCard(null)}
        />
      )}
      {spotPoi !== null && inspectMode && inspectStats && (
        <div className="panel spot-bar" role="status" aria-label="결함 자리 보기">
          👁 결함 {spotPoi + 1} 자리: {inspectWhere(inspectStats.defects[spotPoi])}{" "}
          <span className="muted small">{uiText("(끌어서 돌리기·휠로 거리 · 보는 동안 기체 조종은 멈춤)")}</span>
          <button
            onClick={() => {
              showReconSpot(null);
              setInspectResult(true);
            }}
          >
            결과로 돌아가기
          </button>
        </div>
      )}
      {inspectMode && inspectAsk && !rp && (
        <div className="panel result" role="dialog" aria-label="점검을 마칠까요">
          <strong>
            출발점에 내렸습니다 — 결함 {inspectStats?.found_n ?? 0}/{inspectStats?.total ?? 0}곳 찾음
          </strong>
          <div className="small muted">
            배터리를 바꾸고 남은 점검을 이어 갈 수 있습니다. 점검을 마치면 결과와 못 찾은 결함 자리를 봅니다.
          </div>
          <div className="row">
            <button
              className="on"
              onClick={() => {
                simRef.current?.inspectSwapBattery();
                setInspectAsk(null);
                toastRef.current("배터리를 새것으로 바꿨습니다 — 시동을 걸고 남은 점검을 이어 가세요", "ok");
              }}
            >
              🔋 배터리 바꾸고 이어서 점검
            </button>
            <button
              onClick={() => {
                const end = inspectAsk;
                setInspectAsk(null);
                missionRt.current.over = true;
                setMission(end);
              }}
            >
              점검 마치기(결과 보기)
            </button>
          </div>
        </div>
      )}
      {inspectMode && inspectResult && inspectStats && !rp && spotPoi === null && (
        <InspectResult
          s={inspectStats}
          reveal={!!mission || inspectStats.landed_home}
          passed={mission ? mission.outcome === "done" : undefined}
          measured={crackMeasured}
          onSpot={(k) => {
            setInspectResult(false);
            showInspectSpot(k);
          }}
          onNew={() => newInspection()}
          onClose={() => setInspectResult(false)}
        />
      )}
      {reconMode && reconHud && (!rp || rp.mission) && (
        <ReconBar rs={reconHud} reserve={reconMapRef.current.reserve_pct} />
      )}
      {reconMode && reconMap.attribution && (
        <div className="map-attribution" aria-label="지도 출처">
          {SONGDO_TITLE} · {reconMap.attribution}
        </div>
      )}
      {reconMode && reconCard !== null && !rp && (
        <ReconCard
          map={reconMapRef.current}
          stats={reconStats}
          poi={reconCard}
          onAnswer={(q, choice) => simRef.current?.reconAnswer(reconCard, q, choice)}
          onGo={(d) => {
            const order = foundOrder(reconStats);
            const n = order[reconCard] || 1;
            const total = order.filter((x) => x > 0).length;
            const want = ((n - 1 + d + total) % total) + 1;
            const k = order.indexOf(want);
            if (k >= 0) setReconCard(k);
          }}
          onClose={() => setReconCard(null)}
        />
      )}
      {spotPoi !== null && reconMode && (
        <div className="panel spot-bar" role="status" aria-label="현장 보기">
          👁 현장 보기: {spotName(spotPoi)} —{" "}
          {describeWhere(
            reconMapRef.current,
            reconMapRef.current.pois[spotPoi]?.pos[0] ?? 0,
            reconMapRef.current.pois[spotPoi]?.pos[1] ?? 0,
          )}{" "}
          <span className="muted small">{uiText("(끌어서 돌리기·휠로 거리 · 보는 동안 기체 조종은 멈춤)")}</span>
          <button
            onClick={() => {
              showReconSpot(null);
              setReconPanel("result");
            }}
          >
            결과로 돌아가기
          </button>
        </div>
      )}
      {reconMode && reconPanel === "result" && reconStats && !rp && spotPoi === null && (
        <ReconResult
          map={reconMapRef.current}
          s={reconStats}
          reveal={!!mission}
          onSpot={showReconSpot}
          onRetry={() => resetToPad()}
          onClose={() => setReconPanel(null)}
        />
      )}
      {searchMode && searchHud && (!rp || rp.mission) && (
        <SearchBar
          ss={searchHud}
          kits={searchStats?.kits_left}
          pattern={
            searchPattern
              ? {
                  name: PATTERN_NAME[searchPattern.kind],
                  next: searchPattern.next,
                  total: searchPattern.points.length,
                  dist:
                    hud && searchPattern.next < searchPattern.points.length
                      ? Math.hypot(
                          hud.x - searchPattern.points[searchPattern.next][0],
                          hud.y - searchPattern.points[searchPattern.next][1],
                        )
                      : -1,
                }
              : undefined
          }
        />
      )}
      {searchEnvOpen && searchMode && !rp && (
        <SearchEnvPanel env={searchEnv} onChange={(e) => applySearchEnv(e)} onClose={() => setSearchEnvOpen(false)} />
      )}
      {inspectSitesOpen && inspectMode && !rp && (
        <InspectSites
          sites={INSPECT_SITE_IDS.map((id) => ({
            id,
            name: INSPECT_SITE_NAME[id],
            about: INSPECT_SITE_ABOUT[id],
            bridge: INSPECT_SITES[id].kind === "bridge",
          }))}
          current={inspectSite}
          onChoose={(id) => {
            setInspectSitesOpen(false);
            if (isInspectSite(id) && id !== inspectSite) newInspection(id);
          }}
          onClose={() => setInspectSitesOpen(false)}
        />
      )}
      {reconAreasOpen && reconMode && !rp && (
        <ChoiceDialog
          icon="🏙"
          title="순찰 지역"
          noun="지역"
          hint="지역을 바꾸면 새 임무가 시작됩니다"
          random={{
            on: reconRandom,
            label: "무작위 임무 — 새 임무마다 순찰 구역의 배치(건물·차량·경로)와 상황·문제가 바뀝니다",
            note: "끄면 기본 지도(평가처럼 같은 조건으로 비교할 때).",
            onChange: (on) => {
              safeSet(RECON_RANDOM_KEY, on ? "1" : "0");
              reconRandomRef.current = on;
              setReconRandomState(on);
              newReconMission();
            },
          }}
          groups={[
            { name: "격자 시가지", note: "(경찰 상황 순찰)" },
            { name: "실제 지형 바탕", note: "(송도 센트럴파크 · 지도 자료 © OpenStreetMap 기여자)" },
          ]}
          items={RECON_AREAS.map((a) => ({
            id: a,
            tag: RECON_AREA_ICON[a],
            name: isSongdo(a) ? songdoName(songdoAreaOf(a)) : reconAreaName(a),
            about: isSongdo(a) ? songdoMission(songdoAreaOf(a)).brief : RECON_AREA_ABOUT[a as District | "mix"],
            group: isSongdo(a) ? "실제 지형 바탕" : "격자 시가지",
          }))}
          current={reconDistrict}
          onChoose={(id) => {
            setReconAreasOpen(false);
            const next = id as ReconArea;
            if (next === reconDistrictRef.current) return;
            safeSet(RECON_DISTRICT_KEY, next);
            reconDistrictRef.current = next;
            // 직접 고른 지역은 지금 회차에도 쓴다
            reconWeekRef.current = false;
            setReconDistrictState(next);
            newReconMission();
          }}
          onClose={() => setReconAreasOpen(false)}
        />
      )}
      {spraySitesOpen && scenario === "spray" && !rp && (
        <ChoiceDialog
          icon="🌾"
          title="방제 연습장"
          noun="연습장"
          hint="작물마다 10a당 살포량이 다릅니다(약제 표시사항)"
          items={CROP_SITES.map((c) => ({
            id: c.id,
            tag: CROP_SITE_ICON[c.id] ?? "🌾",
            name: c.name,
            about: CROP_SITE_ABOUT[c.id],
          }))}
          current={site().id}
          onChoose={(id) => {
            setSpraySitesOpen(false);
            const next = CROP_SITES.find((c) => c.id === id);
            if (!next || next.id === site().id) return;
            loadSpraySite(next.id);
            toastRef.current(
              `연습장: ${next.name} — 작물마다 10a당 살포량이 다릅니다(약제 표시사항). 방제 설정에서 유량을 맞추세요`,
              "info",
            );
          }}
          onClose={() => setSpraySitesOpen(false)}
        />
      )}
      {searchMapsOpen && searchMode && !rp && (
        <SearchMaps
          maps={SEARCH_MAPS}
          current={searchMap}
          onChoose={chooseSearchMap}
          random={searchRandom}
          onRandom={(on) => {
            safeSet(SEARCH_RANDOM_KEY, on ? "1" : "0");
            searchRandomRef.current = on;
            setSearchRandomState(on);
            newSearch();
          }}
          onClose={() => setSearchMapsOpen(false)}
        />
      )}
      {sprayCheckOpen && sprayMode && !rp && (
        <SprayChecklist
          record={{
            site: CROP_SITES.find((c) => c.id === site().id)?.name ?? site().map.title,
            crop: site().map.fields[0]?.crop ?? "",
            areaM2: sprayStats?.field_area_m2 ?? 0,
            sprayedL: sprayStats?.sprayed_l ?? 0,
            rateLpha: sprayStats?.field_area_m2 ? (sprayStats.sprayed_l / sprayStats.field_area_m2) * 10000 : null,
            targetLpha: site().q.target_rate_lpha,
            windText: wind.speed > 0 ? `${wind.speed}m/s(${wind.fromDeg}° 쪽에서, 돌풍 ${wind.gust}m/s)` : "바람 없음",
          }}
          onChange={setSprayCheck}
          onClose={() => setSprayCheckOpen(false)}
        />
      )}
      {statusAsk !== null && searchMode && !rp && (
        <SearchStatusCard target={statusAsk} onAnswer={(p) => answerStatus(statusAsk, p)} />
      )}
      {searchResult && searchMode && searchStats && !rp && (
        <SearchResult
          s={searchStats}
          revealed={revealed}
          status={searchStatus}
          onReveal={() => {
            const on = !revealed;
            setRevealed(on);
            sceneRef.current?.search?.reveal(on ? searchStats.targets : null);
          }}
          onNew={newSearch}
          onClose={() => setSearchResult(false)}
        />
      )}
      {fpvResult && fpvMode && !rp && (
        <FpvResult
          laps={fpvLaps}
          target={fpvHud?.[FPV.target] ?? 3}
          onRetry={() => {
            setFpvResult(false);
            resetToPad();
          }}
          onClose={() => setFpvResult(false)}
        />
      )}
      {sprayTool === "calc" && sprayMode && (
        <SprayCalc
          tankL={sprayHud?.[SPRAY.tankL] ?? 10}
          swath={sprayPlanSwath}
          site={spraySiteOf(scenario)}
          rateLpha={site().q.target_rate_lpha}
          fieldM2={sprayStats?.field_area_m2 || undefined}
          passed={sprayQuiz.calc}
          onPassed={() => setSprayQuiz((q) => ({ ...q, calc: true }))}
          onClose={() => setSprayTool(null)}
        />
      )}
      {sprayTool === "judge" && sprayMode && (
        <SprayJudge
          site={spraySiteOf(scenario)}
          passed={sprayQuiz.judge}
          onPassed={() => setSprayQuiz((q) => ({ ...q, judge: true }))}
          onClose={() => setSprayTool(null)}
        />
      )}
      {sprayResult && sprayMode && sprayStats && !rp && !sprayAnalysis && (
        <SprayResult
          s={sprayStats}
          goal={sprayGoal}
          papers={forestPapers()}
          onClose={() => setSprayResult(false)}
          onAnalyze={() => {
            setSprayResult(false);
            setSprayAnalysis(true);
          }}
        />
      )}
      {sprayAnalysis && sprayMode && !rp && (
        <SprayAnalysis
          map={site().map}
          terrain={site().terrain ? searchTerrainRef.current : null}
          data={sprayGridData}
          trail={analysisTrail}
          goal={sprayGoal}
          onClose={() => setSprayAnalysis(false)}
        />
      )}
      {courseAnalysis && !rp && (fpvMode || searchMode || reconMode) && renderCourseAnalysis()}
      {scenario !== "exam1" && !rp && !sprayAnalysis && !courseAnalysis && (!phone || phoneMap) && minimap}
      {mission && scenario !== "exam1" && !rp && spotPoi === null && (
        <MissionEndBanner
          end={mission}
          onResult={
            sprayMode
              ? () => showSprayResult(true)
              : fpvMode
                ? () => showFpvResult(true)
                : searchMode
                  ? () => showSearchResult(true)
                  : reconMode
                    ? () => setReconPanel("result")
                    : inspectMode
                      ? () => setInspectResult(true)
                      : undefined
          }
          onRetry={() => {
            setMission(null);
            resetToPad();
          }}
          onClose={() => setMission(null)}
        />
      )}
      {briefing && !demo && !inspect && (
        <div className="panel demo-banner">
          <div className="muted">{demoTitle ?? "데모 비행"}</div>
          <strong>안내를 마치면 데모 비행을 시작합니다</strong>
        </div>
      )}
      {demo && !rp && shown.demoBanner && hud && hud.demoT >= 0 && demoSegList && (
        <div className="panel demo-banner">
          <HideBtn label="데모 안내" onClick={() => hideShown("demoBanner", "데모 안내")} />
          {/* 창 크기가 구간마다 바뀌지 않게 줄 수·폭을 고정한다(긴 글은 말줄임, 마우스를 올리면 전체) */}
          <div className="muted db-line">
            {demoTitle ?? "데모 비행"}
            {MANEUVER_NAME[demoSegList[hud.demoSegment]?.maneuver] &&
              ` · ${MANEUVER_NAME[demoSegList[hud.demoSegment]?.maneuver]}`}
          </div>
          {/* 순찰 데모 조종사: 지금 판단(보임·조준·답함)을 위에, 지금 동작을 아래에 */}
          {pilotCaption && (
            <strong className="db-line" title={pilotCaption}>
              {pilotCaption}
            </strong>
          )}
          <strong className={pilotCaption ? "db-line muted" : "db-line"} title={demoSegList[hud.demoSegment]?.label}>
            {demoSegList[hud.demoSegment]?.label}
          </strong>
          <div className="demo-call db-line" title={demoSegList[hud.demoSegment]?.call}>
            {demoSegList[hud.demoSegment]?.call ? `구호: “${demoSegList[hud.demoSegment].call}”` : "\u00a0"}
          </div>
          {!pilotCaption && (
            <div className="progress">
              <div
                style={{
                  width: `${(100 * hud.demoT) / (demoSegList.at(-1)!.t0 + demoSegList.at(-1)!.duration)}%`,
                }}
              />
            </div>
          )}
          {/* 실기시험은 도구 막대에 데모 중지가 있다. 다른 과정은 여기서 멈춘다(학생 자동 비행이면 아래 조작) */}
          {(!autoState || incidentDemoRef.current) && scenario !== "exam1" && (
            <div className="row auto-ctl">
              <button onClick={toggleDemo} title="데모를 멈추고 직접 조종합니다">
                ■ 데모 중지
              </button>
            </div>
          )}
          {autoState && !incidentDemoRef.current && (
            <div className="row auto-ctl">
              {autoState.paused ? (
                <>
                  <span className="warn">⏸ 일시정지 — 직접 조종 중</span>
                  <button className="on" onClick={() => pauseAuto(false)}>
                    ▶ 재개
                  </button>
                </>
              ) : (
                <button onClick={() => pauseAuto(true)}>⏸ 일시정지</button>
              )}
              <button onClick={stopAuto}>■ 자동 비행 그만두기</button>
            </div>
          )}
          <div className="demo-sticks">
            <LiveSticks sticks={hud.sticks} mode={stickMode} hold={hud.gps.active ? undefined : hud.windHold} />
            <div className="db-text">
              <div className="muted small">조종기 조작</div>
              <div className="db-action">{describeSticks(hud.sticks, fpvMode ? undefined : hud.gps.active)}</div>
              <div className="db-wind">
                {hud.gps.active
                  ? Math.hypot(hud.windX, hud.windY) > 0.3 && (
                      <span className="muted small">GPS 모드: 바람은 FC가 버팀 — 바람 때문에 스틱을 줄 필요 없음</span>
                    )
                  : describeWindHold(hud.windHold) && (
                      <span className="wind-hold">
                        <span className="hold-ring" aria-hidden /> 바람 버팀: {describeWindHold(hud.windHold)}
                      </span>
                    )}
              </div>
            </div>
          </div>
        </div>
      )}
      {sprayMode && breakPt && !autoState && !rp && (
        <div className="panel break-bar" role="region" aria-label="중단점">
          <span>
            ⏯ 중단점: {breakPt.line + 1}번째 줄({breakPt.reason === "liquid" ? "약액 소진" : "배터리 부족"})
          </span>
          <button
            className="on"
            disabled={!hud || hud.onGround}
            title={hud?.onGround ? "약액을 채우고(배터리를 바꾸고) 이륙한 뒤 누르세요" : undefined}
            onClick={() => resumeFromBreak()}
          >
            중단점에서 이어 하기
          </button>
          <button onClick={() => setBreakPt(null)}>지우기</button>
        </div>
      )}
      {guideStartOpen && (
        <GuideStart
          variant={variant}
          onStart={(m, d, o) => void startGuide(m, d, o)}
          onCancel={() => setGuideStartOpen(false)}
        />
      )}
      {guideView && guideRef.current && !rp && (
        <GuidePanel
          title={guideRef.current.title}
          view={guideView}
          results={guideResults}
          listen={listenState}
          sticks={hud?.sticks ?? null}
          mode={stickMode}
          gpsActive={fpvMode ? undefined : hud?.gps.active}
          onRepeat={() => sayAll(guideRef.current?.run.repeat(performance.now() / 1000) ?? [])}
          onRetry={() => sayAll(guideRef.current?.run.retryManeuver(performance.now() / 1000) ?? [])}
          onSkip={() => sayAll(guideRef.current?.run.skip(performance.now() / 1000) ?? [])}
          onStop={() => {
            const done = guideRef.current?.run.finished;
            stopGuide({ discard: !done });
            if (!done) stopSpeaking();
          }}
          onPractice={(wk) => {
            stopGuide();
            const w = curriculum.weeks.find((x) => x.week === wk);
            if (w) {
              selectWeek(w.id);
              setShowCurriculum(true);
            }
          }}
        />
      )}
      {lesson && !rp && !exam && (!demo || autoState) && !inspect && (
        <LessonCoach
          week={lesson.week}
          step={lesson.step}
          done={lesson.done}
          items={coachView.items}
          hold={coachView.hold}
          sticks={hud?.sticks ?? null}
          mode={stickMode}
          gpsActive={fpvMode ? undefined : hud?.gps.active}
          onRepeat={() => speak(lesson.week.steps[lesson.step]?.say ?? "", { force: true, mode: "interrupt" })}
          onSkip={() => lessonGoto(lesson.step + 1)}
          onRestart={() => startLesson(allWeeks().find((x) => x.id === lesson.week.id) ?? lesson.week)}
          onStop={() => {
            setLesson(null);
            stopSpeaking();
          }}
          onOpen={() => {
            selectWeek(lesson.week.id);
            setShowCurriculum(true);
          }}
        />
      )}
      {showCurriculum && (
        <CurriculumPanel
          course={CURRICULA[scenario]}
          selected={weekIds[scenario]}
          onSelect={selectWeek}
          onTool={(t) => {
            setShowCurriculum(false);
            setSprayTool(t);
          }}
          variant={variant}
          mode={stickMode}
          onDemo={lessonDemo}
          onPractice={startLesson}
          onMockExam={mockExamFromWeek}
          onClose={() => setShowCurriculum(false)}
        />
      )}
      <SidePanel
        account={account}
        flightsVersion={flightsVersion}
        onReplay={course && !exam ? replaySaved : undefined}
        open={sideOpen}
        onOpenChange={setSideOpen}
        onVideos={exam ? undefined : () => setVideosOpen(true)}
      />
      {rp && course && (
        <ReplayBar
          replay={rp.replay}
          t={rpT}
          playing={rpPlaying}
          speed={rpSpeed}
          view={rpView}
          stickMode={stickMode}
          segments={rp.mission ? [] : course.segments}
          segOf={rp.segOf}
          perSample={rp.perSample}
          events={rp.mission ? [] : rp.exam.events}
          examTools={!rp.mission}
          // 점검은 분석 화면이 없다(결과 보고서에 결함마다 나온다)
          onAnalyze={
            rp.mission?.trail && rp.mission.scenario !== "inspect" ? () => setRpAnalysis((v) => !v) : undefined
          }
          analyzing={rpAnalysis}
          scoreSheet={!rp.mission || !!rp.mission.final}
          damage={rp.damage}
          title={rp.title}
          showExam={showExam}
          showDisplay={openPanel === "display"}
          onToggleDisplay={() => togglePanel("display")}
          pathToggles={<PathToggles value={display} onChange={setDisplay} />}
          onPlay={(on) => {
            const live = rpLive.current;
            if (on && live.session && live.t >= live.session.replay.t1) live.t = live.session.replay.t0;
            live.playing = on;
            setRpPlaying(on);
          }}
          onSeek={rpSeek}
          onSpeed={(v) => {
            rpLive.current.speed = v;
            setRpSpeed(v);
          }}
          onView={applyRpView}
          onToggleExam={() => setShowExam((v) => !v)}
          onClose={closeReplay}
        />
      )}
      {rp && openPanel === "display" && (
        <div className="panel display-replay">
          <DisplayPanel value={display} onChange={setDisplay} replay onClose={() => setOpenPanel(null)} />
        </div>
      )}
      {/* 과정 비행 채점표: 그 과정의 기준(순찰 경로점·식별, 수색 발견, FPV 랩, 방제 살포 결과)으로 */}
      {rp && rp.mission?.final && showExam && !rpAnalysis && renderCourseScore(rp.mission)}
      {rp && rp.mission && rpAnalysis && renderReplayAnalysis(rp.mission)}
      {/* 실기시험 채점표: 시험 코스 비행 리플레이에만 */}
      {rp && !rp.mission && showExam && (
        <div className="panel exam-panel">
          {phone ? (
            // 스마트폰에서는 이 창이 리플레이 막대(채점표 단추)를 덮는다
            <div className="row exam-head">
              <strong>자동 채점</strong>
              <button onClick={() => setShowExam(false)}>채점표 닫기</button>
            </div>
          ) : (
            <strong>자동 채점</strong>
          )}
          <ExamView exam={rp.exam} onSeek={rpSeek} />
        </div>
      )}
      {rp && rpView === "split" && (
        <div className="split-labels" aria-hidden>
          {SPLIT_VIEWS.map((v, i) => (
            <span key={v} className={`split-label q${i}`}>
              {SPLIT_LABEL[v]}
            </span>
          ))}
        </div>
      )}
      {recorded && !rp && (
        <div className="panel result" role="dialog" aria-label="비행 기록 결과">
          <div className="panel-head">
            <strong>
              {recorded.kind === "mock_exam" ? "모의 평가 결과" : `비행 기록${recorded.demo ? " (데모)" : ""}`}
            </strong>
            <button className="x" aria-label="닫기" title="닫기 (Esc)" onClick={() => setRecorded(null)}>
              ✕
            </button>
          </div>
          <div>
            시간 {recorded.summary.duration_s.toFixed(1)} s · 최고 고도 {recorded.summary.max_skid_alt_m.toFixed(2)} m
          </div>
          <div>
            이동 거리 {recorded.summary.distance_m.toFixed(1)} m · 최고 속도{" "}
            {recorded.summary.max_horizontal_speed_mps.toFixed(1)} m/s
          </div>
          <DamageSummary events={recorded.damage} />
          <div className="muted">
            표본 {recorded.summary.samples}개 ({recorded.meta.sampleHz}Hz) · 자세모드 비율{" "}
            {(recorded.summary.atti_ratio * 100).toFixed(0)}%
          </div>
          <div className="row">
            {account.session ? (
              <button disabled={saveState.busy || saveState.ok} onClick={save}>
                {saveState.busy ? "저장 중…" : "저장"}
              </button>
            ) : (
              <span className="muted">{supabase ? "로그인하면 저장할 수 있습니다" : "오프라인 모드: 저장 안 됨"}</span>
            )}
            <button
              onClick={async () => {
                // 그 사이 과정·지도를 바꿨으면 이 비행을 한 곳으로 돌아간다
                const ok = await prepareReplay(recorded.mission);
                // 과정을 바꾸면 결과 창이 지워진다: 리플레이를 닫은 뒤 저장할 수 있게 되살린다
                setRecorded(recorded);
                if (!ok) return;
                // 모의 평가가 끝나 연습 방향으로 돌아왔으면, 이 비행의 코스 방향으로 기준 경로를 맞춘 뒤 연다
                await matchVariant(parseVariant(recorded.exam.variant));
                openReplay(
                  recorded.data,
                  recorded.meta.fields.length,
                  recorded.perSample,
                  recorded.exam,
                  recorded.wind,
                  `방금 기록한 비행${recorded.demo ? " (데모)" : ""}`,
                  recorded.damage,
                  recorded.mission,
                );
              }}
            >
              ▶ 리플레이
            </button>
            <button onClick={() => setRecorded(null)}>닫기</button>
          </div>
          {saveState.msg && <div className={saveState.ok ? "ok" : "error"}>{saveState.msg}</div>}
          {!recorded.mission && <ExamView exam={recorded.exam} />}
          {recordedCourse && (
            <div className="course-score">
              {recorded.mission ? scenarioOf(recorded.mission.scenario).name : ""} 채점:{" "}
              <strong className={recordedCourse.pass ? "ok" : "bad"}>{recordedCourse.text}</strong>
            </div>
          )}
          {course && !recorded.mission && (
            <ComparisonView
              data={recorded.data}
              stride={recorded.meta.fields.length}
              perSample={recorded.perSample}
              comparison={recorded.comparison}
              refPath={course.refPath}
            />
          )}
        </div>
      )}
      {heli === "pending" && searchMode && !rp && (
        <div className="panel heli-alert" role="alert">
          🚁 소방헬기 진입 — 수색을 멈추고 {HELI_YIELD_S}초 안에 안전한 곳에 착륙(피양)
        </div>
      )}
      {!rp &&
        // 상태 정보를 껐거나, 좁은 창이라 그 안에서 경고가 잘릴 수 있을 때 따로 띄운다
        (!shown.hud || (fpvTight && !phone)) &&
        hud &&
        (gpsAlert || error || sprayWarn || tightWarn.length > 0) && (
          <div className="panel alerts">
            {tightWarn.map((w) => (
              <div key={w} className="bad">
                {w}
              </div>
            ))}
            {sprayWarn && <div className="bad">⚠ {sprayWarn.text}</div>}
            {gpsAlert && !hud.gps.signal && <div className="bad">GPS 신호 없음 — 자세모드로 동작</div>}
            {gpsAlert && hud.gps.rthPhase > 0 && <div className="warn">⌂ 자동 귀환 중</div>}
            {gpsAlert && hud.gps.rthAborted && (
              <div className="bad">자동 귀환 중단: GPS 위치 없음 — 직접 조종하세요</div>
            )}
            {error && <div className="error">오류: {error}</div>}
          </div>
        )}
      {shown.flow && !sideOpen && <FlowPanel view={() => sceneRef.current?.flowView ?? null} />}
      <div className={`panel hud${hudFolded ? " folded" : ""}`} hidden={!!rp || !shown.hud || sideOpen}>
        <button
          className="hud-fold"
          onClick={() => {
            // 직접 접고 편 것만 저장한다(결과·점검 창이 잠깐 접은 것은 저장하지 않는다)
            safeSet("du-drone-sim.hudFolded", hudFolded ? "0" : "1");
            setHudFolded(!hudFolded);
          }}
          aria-expanded={!hudFolded}
          aria-label={hudFolded ? "상태 정보 펼치기" : "상태 정보 접기"}
          title={hudFolded ? "상태 정보 펼치기" : "상태 정보 접기(다른 창이 가려질 때)"}
        >
          {hudFolded ? "▲" : "▼"}
        </button>
        {hudFolded ? (
          <div className="hud-mini">
            상태 정보{hud?.crashed ? <span className="bad"> · 추락</span> : hud?.armed ? " · 시동 켜짐" : ""}
            {hud && !hud.onGround && ` · 고도 ${hud.alt.toFixed(1)} m`}
            {sprayHud && ` · 약액 ${sprayHud[SPRAY.liquidL].toFixed(1)} L`}
            {sprayWarn && <span className="bad"> · ⚠ {sprayWarn.text}</span>}
          </div>
        ) : hud ? (
          <>
            <div>시간 {hud.t.toFixed(1)} s</div>
            <div>고도(스키드) {hud.alt.toFixed(2)} m</div>
            <div>기수 {hud.heading.toFixed(0)}°</div>
            <div>수평 속도 {hud.speed.toFixed(1)} m/s</div>
            <div>
              {hud.onGround ? "지상" : "비행 중"} · {hud.armed ? "시동 켜짐" : "시동 꺼짐"}
            </div>
            {hud.vrs > 0.3 && (
              <div className="bad" aria-label="와류 고리 상태">
                와류 고리 상태(VRS) {Math.round(hud.vrs * 100)}% — 앞이나 옆으로 빠져나가세요
              </div>
            )}
            <div className={hud.crashed ? "bad" : hud.brokenProps.length ? "warn" : ""}>
              기체 상태{" "}
              {hud.crashed
                ? "추락(파손)"
                : hud.brokenProps.length
                  ? `${hud.brokenProps.map((i) => i + 1).join("·")}번 로터 멈춤(프로펠러 파손·모터 고장)`
                  : "정상"}
            </div>
            {/* 조립 기체: 전류·전압·발열(타기 전에 알린다) */}
            {hud.currentA > 0 && (
              <div
                className={
                  hud.elecHeat > 0.7 || hud.supply < 0.85
                    ? "bad"
                    : hud.elecHeat > 0.35 || hud.supply < 0.92
                      ? "warn"
                      : ""
                }
              >
                전류 {hud.currentA.toFixed(0)} A · 전압 {(hud.supply * 100).toFixed(0)}%
                {hud.elecHeat > 0.35 && ` · 변속기/모터 과열 ${(hud.elecHeat * 100).toFixed(0)}% — 스로틀을 줄이세요`}
                {hud.supply < 0.92 && " · 배터리 전압 떨어짐"}
              </div>
            )}
            <WindIndicator wx={hud.windX} wy={hud.windY} />
            {fpvMode ? (
              <div>
                동작 모드 <b>{acro ? "아크로" : "앵글"}</b>
                <span className="muted small">
                  {" "}
                  — {acro ? "스틱 = 회전 속도, 놓아도 그 자세 유지" : "스틱을 놓으면 수평으로"} · GPS 없음
                </span>
              </div>
            ) : (
              <GpsStatus g={hud.gps} gpsSelected={gps && !demoAtti} x={hud.x} y={hud.y} />
            )}
            {sprayHud && (
              <SprayHud
                sp={sprayHud}
                speed={hud.speed}
                wind={Math.hypot(windAvgRef.current.x, windAvgRef.current.y)}
                warn={sprayWarn}
              />
            )}
            {hud.armed && scenario === "exam1" && !demo && !phaseStatus(check, "pre").done && (
              <div className="warn">비행 전 점검을 마치지 않고 시동을 걸었습니다</div>
            )}
          </>
        ) : (
          <div>시뮬레이터 준비 중…</div>
        )}
        {!hudFolded && (
          <>
            <div className="muted">입력: {inputSource}</div>
            {airframe && (
              <div className="muted">
                기체: {airframe.name}
                {airframe.provisional && " — 임시 제원"}
              </div>
            )}
            <div className="muted">서버: {supabase ? "Supabase 연결 설정됨" : "오프라인(설정 없음)"}</div>
          </>
        )}
        {error && <div className="error">오류: {error}</div>}
      </div>
      {hud && !rp && shown.minimap && scenario === "exam1" && (
        <div className="panel map-panel">
          <MiniMap
            x={hud.x}
            y={hud.y}
            heading={hud.heading}
            gx={hud.gpsX}
            gy={hud.gpsY}
            hasFix={hud.gps.fix > 0}
            homeX={hud.gps.homeX}
            homeY={hud.gps.homeY}
            refPath={course?.refPath ?? null}
          />
          <div className="muted small">흰 화살표 = 기체, 파란 점 = GPS가 알려 준 위치</div>
        </div>
      )}
      <div className="panel help muted" hidden={!!rp || !shown.help}>
        <HideBtn label="조작 안내 줄" onClick={() => hideShown("help", "조작 안내")} />
        왼쪽 스틱 W·A·S·D / 오른쪽 스틱 방향키 · <kbd>E</kbd> 시동(조종기: CSC 0.5초) · 착륙 후 스로틀 2초 내림 = 시동
        끔 · <kbd>G</kbd> {fpvMode ? "앵글/아크로" : "GPS/ATTI"} ·{" "}
        {scenario === "exam1" && (
          <>
            <kbd>R</kbd> 기준 경로 · <kbd>T</kbd> 허용 범위 ·{" "}
          </>
        )}
        <kbd>M</kbd> 메뉴 숨기기 · 화면 확대 휠 또는 +/−
        {inspectMode && (
          <>
            {" · "}
            <kbd>F</kbd> 결함 보고 · <kbd>I</kbd>/<kbd>K</kbd> 짐벌 위·아래 · <kbd>Z</kbd> 짐벌 줌
          </>
        )}
        {sprayMode && (
          <>
            {" · "}
            <kbd>F</kbd> 살포 켜기/끄기
          </>
        )}
        {searchMode && (
          <>
            {" · "}
            <kbd>F</kbd> 발견 보고 · <kbd>I</kbd>/<kbd>K</kbd> 짐벌 · <kbd>Z</kbd> 줌
          </>
        )}
        {reconMode && (
          <>
            {" · "}
            <kbd>F</kbd> 조준점 발견 보고 · <kbd>1</kbd>~<kbd>4</kbd> 보고 카드 답 · <kbd>I</kbd>/<kbd>K</kbd> 짐벌 ·{" "}
            <kbd>Z</kbd> 줌
          </>
        )}
        {demo && " · 데모 중에는 조종 입력이 무시됩니다"}
      </div>
      {builderOpen && (
        <DroneBuilder
          startClass={fpvMode ? "fpv5" : sprayMode ? "agri" : "mid"}
          userId={account.session?.user.id}
          assess={(c, sp, t) => simRef.current!.assessBuild(c, sp, t)}
          pidStep={(a) => simRef.current!.pidStep(a)}
          onClose={() => setBuilderOpen(false)}
          onFly={(b: SavedBuild) => {
            // 과정은 저장된 것을 읽어 기체를 고른다: 저장하지 못했으면 바꿨다고 하지 않는다
            if (!setActiveBuild(b.class, b.id)) {
              toastRef.current(SAVE_FAILED, "warn");
              return;
            }
            // 지금 그 급의 과정이면 바로 기체를 바꾼다(아니면 그 과정에 들어갈 때)
            const now: PartClass | null = fpvMode
              ? "fpv5"
              : searchMode || reconMode || inspectMode
                ? "mid"
                : sprayMode
                  ? "agri"
                  : null;
            const json = JSON.stringify(flightAirframe(b));
            if (b.class === "agri" && !(flightAirframe(b) as { spray?: unknown }).spray) {
              toastRef.current(`「${b.name}」에는 살포 장치(펌프)가 없어 방제 과정에서 쓸 수 없습니다`, "warn");
              return;
            }
            if (now === b.class) {
              if (b.class === "agri") {
                // 기체를 바꾸면 살포 장치를 다시 단다(연습장은 그대로)
                simRef.current?.setAirframe(MAIN_AIRFRAME_URL, json);
                sprayBuiltRef.current = true;
                loadSpraySite(site().id);
              } else simRef.current?.setAirframe(b.class === "fpv5" ? FPV_AIRFRAME_URL : QUAD_AIRFRAME_URL, json);
              toastRef.current(`「${b.name}」으로 바꿨습니다`, "ok");
            } else
              toastRef.current(
                `「${b.name}」을 ${CLASS_NAME[b.class]} 기체로 정했습니다 — ${
                  b.class === "fpv5" ? "FPV" : b.class === "agri" ? "방제" : "수색·순찰·시설물 점검"
                } 과정에서 이 기체로 비행합니다`,
                "ok",
              );
          }}
        />
      )}
      {phone && portrait && <RotateNotice />}
      {splash && (
        <Splash
          again={splash === "info"}
          onStart={() => {
            sessionStorage.setItem(SPLASH_KEY, "1");
            setSplash(null);
          }}
        />
      )}
    </div>
  );
}
