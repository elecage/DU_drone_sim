// 회차별 커리큘럼(rules/curriculum-1jong.json): 형식, 연습 단계 확인, 음성 안내.
import data from "../../../rules/curriculum-1jong.json";
import { coursePoint } from "../scene/scene";
import type { WindSetting } from "../sim/protocol";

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
}

export interface LessonStep {
  say: string;
  check: StepCheck;
  hold_s?: number;
}

export interface Week {
  week: number;
  id: string;
  title: string;
  summary: string;
  goals: string[];
  setup: { gps: boolean; wind: WindSetting; display: "all" | "exam"; start: string };
  guide: string[];
  sticks: StickGuideItem[];
  tips: string[];
  mistakes: string[];
  demo: unknown[];
  steps: LessonStep[];
  pass: string;
  mock_exam?: boolean;
}

export const curriculum = data as unknown as { title: string; version: string; status: string; weeks: Week[] };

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
  if (c.checklist !== undefined) out.push({ label: "비행 전 점검 완료", ok: s.checklistDone === c.checklist });
  if (c.mode) {
    const now = s.gpsActive ? "GPS" : "자세모드";
    out.push({ label: `${c.mode === "gps" ? "GPS" : "자세모드(ATTI)"} (지금 ${now})`, ok: (c.mode === "gps") === s.gpsActive });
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
  return out;
}

// ── 음성 안내(브라우저 음성 합성, 한국어) ──
const VOICE_KEY = "du-drone-sim.voice";
export const voiceSupported = typeof window !== "undefined" && "speechSynthesis" in window;

export function loadVoiceOn(): boolean {
  return voiceSupported && localStorage.getItem(VOICE_KEY) !== "off";
}
export function saveVoiceOn(on: boolean) {
  localStorage.setItem(VOICE_KEY, on ? "on" : "off");
  if (!on && voiceSupported) speechSynthesis.cancel();
}

let voiceOn = loadVoiceOn();
export function setVoice(on: boolean) {
  voiceOn = on;
  saveVoiceOn(on);
}

/** 읽어 준다. 기본은 앞의 안내를 끊고 바로 말한다 */
export function speak(text: string, opts: { queue?: boolean; force?: boolean } = {}) {
  if (!voiceSupported || (!voiceOn && !opts.force)) return;
  if (!opts.queue) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ko-KR";
  u.rate = 1.05;
  const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith("ko"));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (voiceSupported) speechSynthesis.cancel();
}
