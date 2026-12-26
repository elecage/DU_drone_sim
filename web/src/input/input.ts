// 조종 입력 계층. 키보드와 USB 조종기(Gamepad API)를 "왼쪽/오른쪽 스틱" 네 축으로 모은 뒤,
// 조종 모드(1/2)에 따라 스로틀·러더·엘리베이터·에일러론으로 바꾼다. 기본값은 모드 2(요구사항 D7).
import type { Sticks } from "../sim/protocol";

export type StickMode = 1 | 2;

/** 물리적 스틱 위치. -1..1, 위·오른쪽이 + */
export interface RawSticks {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

export function toFunctions(raw: RawSticks, mode: StickMode): Sticks {
  // 모드 2: 왼쪽 = 스로틀(상하)·러더(좌우), 오른쪽 = 엘리베이터·에일러론
  // 모드 1: 왼쪽 = 엘리베이터·러더,        오른쪽 = 스로틀·에일러론
  return mode === 2
    ? { throttle: raw.ly, yaw: raw.lx, pitch: raw.ry, roll: raw.rx }
    : { throttle: raw.ry, yaw: raw.lx, pitch: raw.ly, roll: raw.rx };
}

/** 조종기 축 하나. 보정값(최소·중립·최대)은 Gamepad API 원시값(-1..1) 기준 */
export interface AxisMap {
  index: number;
  invert: boolean;
  min: number;
  center: number;
  max: number;
  /**
   * 어댑터에 따라 이 기능이 나올 수 있는 다른 축 번호. 기본 축이 한 번도 움직이지 않는데 다른 축이 스틱처럼(여러 값으로 넓게)
   * 움직이면 그 축으로 바꾼다(autoAxis). 브라우저(Chrome·Windows)는 축 번호를 HID 축 종류(X=0·Y=1·Z=2·Rx=3·Ry=4·Rz=5…)로 매겨,
   * 같은 채널 4(러더)라도 어댑터가 Rx로 보내면 축 3, Ry로 보내면 축 4가 된다
   */
  alt?: number[];
}

/**
 * 조종기 프로필.
 * - `sticks`: 축이 물리 스틱 위치(게임패드). 조종 모드(1/2)에 따라 기능으로 바꾼다.
 * - `functions`: 축이 이미 기능 채널(송신기·수신기가 모드를 적용한 AETR 채널). 모드와 관계없이 그대로 쓴다.
 */
export type GamepadProfile =
  | { id: string; name: string; kind: "sticks"; axes: Record<keyof RawSticks, AxisMap>; deadzone: number }
  | { id: string; name: string; kind: "functions"; axes: Record<keyof Sticks, AxisMap>; deadzone: number };

const axis = (index: number, invert = false): AxisMap => ({ index, invert, min: -1, center: 0, max: 1 });

/**
 * Skydroid T12/H12: 조종기 자체는 PC 조이스틱으로 잡히지 않는다. R12 수신기의 SBUS 출력을
 * SBUS→USB 조이스틱 어댑터로 PC에 꽂으면 채널 1~4(에일러론·엘리베이터·스로틀·러더)가 축 0~3이 된다.
 * Skydroid 기본 채널 방향(ArduPilot 기준)은 엘리베이터를 밀면 값이 작아지므로 엘리베이터만 뒤집는다.
 * 어댑터마다 축 순서·방향이 다를 수 있어 보정 마법사로 확인한다.
 */
export const SKYDROID_PROFILE: GamepadProfile = {
  id: "skydroid",
  name: "Skydroid T12/H12 (R12 수신기 SBUS→USB)",
  kind: "functions",
  axes: { roll: axis(0), pitch: axis(1, true), throttle: axis(2), yaw: axis(3) },
  deadzone: 0.03,
};

/**
 * Flysky FS-i6: USB 단자가 없어, 뒤쪽 트레이너 포트에 시뮬레이터 동글(FS-SM100 등)을 꽂으면 PC 조이스틱으로 잡힌다.
 * 채널 1~4(에일러론·엘리베이터·스로틀·러더)가 축 0~3. 다만 동글에 따라 채널 4(러더)를 HID Ry로 보내 브라우저에서 축 4가 되는
 * 것이 있어(축 3은 비어 늘 0), 러더는 축 3이 한 번도 움직이지 않고 축 4가 스틱처럼 움직이면 축 4로 알아서 바꾼다.
 * 플라이스카이 기본 방향은 엘리베이터를 밀면 값이 작아지므로 엘리베이터만 뒤집는다. 그래도 다르면 보정 마법사로 맞춘다.
 */
export const FLYSKY_I6_PROFILE: GamepadProfile = {
  id: "flysky-i6",
  name: "Flysky FS-i6 (트레이너 포트 시뮬레이터 동글)",
  kind: "functions",
  axes: { roll: axis(0), pitch: axis(1, true), throttle: axis(2), yaw: { ...axis(3), alt: [4] } },
  deadzone: 0.03,
};

/** EdgeTX/OpenTX 송신기의 USB 조이스틱 모드(기본 채널 순서 AETR) */
export const EDGETX_PROFILE: GamepadProfile = {
  id: "edgetx",
  name: "EdgeTX·OpenTX 송신기 (USB 조이스틱, AETR)",
  kind: "functions",
  axes: { roll: axis(0), pitch: axis(1), throttle: axis(2), yaw: axis(3) },
  deadzone: 0.03,
};

/** 일반 게임패드(엑스박스 배치): 축이 물리 스틱 */
export const GAMEPAD_PROFILE: GamepadProfile = {
  id: "gamepad",
  name: "일반 게임패드",
  kind: "sticks",
  axes: { lx: axis(0), ly: axis(1, true), rx: axis(2), ry: axis(3, true) },
  deadzone: 0.05,
};

export const BUILTIN_PROFILES = [SKYDROID_PROFILE, FLYSKY_I6_PROFILE, EDGETX_PROFILE, GAMEPAD_PROFILE];
/** 기본 조종기: 학교 실습 조종기(Skydroid T12/H12) */
export const DEFAULT_PROFILE = SKYDROID_PROFILE;

const PROFILE_KEY = "du-drone-sim.gamepad-profile";
const CUSTOM_KEY = "du-drone-sim.gamepad-custom";

export function loadCustomProfile(): GamepadProfile | null {
  try {
    const p = JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? "null");
    return p && p.kind === "functions" && p.axes?.throttle ? (p as GamepadProfile) : null;
  } catch {
    return null;
  }
}
export function saveCustomProfile(p: GamepadProfile) {
  put(CUSTOM_KEY, JSON.stringify(p));
}
export function loadProfile(): GamepadProfile {
  const id = localStorage.getItem(PROFILE_KEY);
  const custom = loadCustomProfile();
  if (id === "custom" && custom) return custom;
  return BUILTIN_PROFILES.find((p) => p.id === id) ?? DEFAULT_PROFILE;
}
export function saveProfileChoice(id: string) {
  put(PROFILE_KEY, id);
}

/** 축 값(-1..1, 보정·뒤집기 적용, 데드존 전) */
export function axisValue(gp: Gamepad, m: AxisMap): number {
  const v = gp.axes[m.index] ?? 0;
  let n = v >= m.center ? (v - m.center) / (m.max - m.center || 1) : (v - m.center) / (m.center - m.min || 1);
  n = Math.max(-1, Math.min(1, n));
  return m.invert ? -n : n;
}

/** 데드존: 가운데 ±dz는 0, 그 밖은 끝까지 다시 펴서 ±1까지 그대로 쓴다(데드존 끝에서 값이 튀지 않게) */
export function applyDeadzone(n: number, dz: number): number {
  const a = Math.abs(n);
  if (a <= dz) return 0;
  return (Math.sign(n) * (a - dz)) / (1 - dz || 1);
}

export function readAxis(gp: Gamepad, m: AxisMap, deadzone: number): number {
  return applyDeadzone(axisValue(gp, m), deadzone);
}

/**
 * 스로틀 가운데 폭(±): 고도 유지 모드(GPS·자세모드)는 스로틀 가운데 = 그 높이에서 정지, 위 = 상승, 아래 = 하강이다
 * (ArduPilot AltHold·Loiter, DJI와 같은 방식). 스프링이 없는 스로틀(FS-i6 등)로는 딱 가운데에 두기 어려워
 * 실기체도 가운데 둘레를 넓게 잡는다(ArduPilot THR_DZ 기본 100µs = 전체 폭의 10% = ±0.2).
 * 스로틀이 곧 추력인 FPV에는 쓰지 않는다(readGamepad의 rawThrottle): 가운데 둘레에서 추력이 무게의 약 2배로 멈춰 있고
 * 나머지 구간은 그만큼 예민해진다
 */
export const THROTTLE_CENTER_DZ = 0.2;

/** 스틱 가운데 자동 맞춤으로 잡을 수 있는 최대 어긋남(이보다 크면 스틱을 잡고 있는 것으로 본다) */
export const TRIM_MAX = 0.2;
/** 기체가 땅에서 시동이 꺼진 채 스틱이 이 시간(s) 넘게 가만히 있으면 그 자리를 가운데로 잡는다 */
const TRIM_STILL_S = 1.5;
const TRIM_STILL_EPS = 0.006;
type TrimFn = "yaw" | "pitch" | "roll";
export type StickTrim = Partial<Record<TrimFn, number>>;
const trimKey = (profileId: string, padId: string) => `du-drone-sim.stick-trim.${profileId}.${padId}`;
const trims = new Map<string, StickTrim>();
const trimWatch = new Map<string, { last: StickTrim; still: number }>();

/** 이 조종기의 스틱 가운데 어긋남(러더·엘리베이터·에일러론) */
export function getTrim(profileId: string, padId: string): StickTrim {
  const k = trimKey(profileId, padId);
  let t = trims.get(k);
  if (!t) {
    try {
      t = JSON.parse(store()?.getItem(k) ?? "{}") as StickTrim;
    } catch {
      t = {};
    }
    trims.set(k, t);
  }
  return t;
}
export function setTrim(profileId: string, padId: string, t: StickTrim) {
  const k = trimKey(profileId, padId);
  trims.set(k, t);
  put(k, JSON.stringify(t));
}

/**
 * 스틱 가운데 자동 맞춤: 기체가 땅에 있고 시동이 꺼진 동안(idle) 스프링 스틱(러더·엘리베이터·에일러론)이
 * 가운데 근처(±TRIM_MAX)에서 1.5초 넘게 가만히 있으면, 그 자리를 가운데로 잡는다(조종기·어댑터의 중립 어긋남 보정).
 * raw = 가운데 맞춤 전 값
 */
export function observeCenter(
  profileId: string,
  padId: string,
  raw: Pick<Sticks, TrimFn>,
  idle: boolean,
  dt: number,
): boolean {
  const k = trimKey(profileId, padId);
  const fns: TrimFn[] = ["yaw", "pitch", "roll"];
  const w = trimWatch.get(k) ?? { last: {}, still: 0 };
  const near = fns.every((f) => Math.abs(raw[f]) <= TRIM_MAX);
  const still = fns.every((f) => Math.abs(raw[f] - (w.last[f] ?? 99)) < TRIM_STILL_EPS);
  w.still = idle && near && still ? w.still + dt : 0;
  if (!still) w.last = { yaw: raw.yaw, pitch: raw.pitch, roll: raw.roll };
  trimWatch.set(k, w);
  if (w.still < TRIM_STILL_S) return false;
  const cur = getTrim(profileId, padId);
  if (fns.every((f) => Math.abs((cur[f] ?? 0) - raw[f]) < TRIM_STILL_EPS)) return false;
  setTrim(profileId, padId, { yaw: raw.yaw, pitch: raw.pitch, roll: raw.roll });
  return true;
}

/** 기본 축이 움직였다고 보는 값(비어 있는 축은 늘 정확히 0) */
const ALIVE = 0.02;
/** 다른 축이 스틱처럼 움직였다고 보는 조건: 서로 다른 값(0.05 단위) 개수, 움직인 폭 — 2·3단 스위치는 값이 2~3개뿐이라 안 걸린다 */
const STICK_VALUES = 5;
const STICK_SPAN = 0.6;
interface AutoTrack {
  primaryAlive: boolean;
  seen: Map<number, { vals: Set<number>; lo: number; hi: number }>;
  chosen?: number;
}
const autoTracks = new Map<string, AutoTrack>();
const autoKey = (profileId: string, padId: string, fn: string) => `du-drone-sim.autoaxis.${profileId}.${padId}.${fn}`;
const store = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);
/** 그리기 루프에서 부르므로 저장 공간이 가득 차도 예외를 내지 않는다(이번에 켜 둔 동안만 기억) */
const put = (k: string, v: string) => {
  try {
    store()?.setItem(k, v);
  } catch {
    // 저장하지 못해도 비행은 계속한다
  }
};

/** 자동으로 바꾼 축 번호(없으면 undefined): 조종기 창 표시용 */
export function autoChosen(profileId: string, padId: string, fn: string): number | undefined {
  const k = autoKey(profileId, padId, fn);
  const t = autoTracks.get(k);
  if (t?.chosen !== undefined) return t.chosen;
  const v = store()?.getItem(k);
  return v == null ? undefined : Number(v);
}

/**
 * 기능 축 고르기: alt가 있으면, 기본 축이 한 번도 움직이지 않는 동안 alt 축이 스틱처럼 움직이면 그 축으로 바꾼다
 * (한 번 바꾸면 이 조종기·종류에 저장). 기본 축이 한 번이라도 움직였으면 바꾸지 않는다
 */
export function autoAxis(profileId: string, padId: string, fn: string, m: AxisMap, axes: readonly number[]): AxisMap {
  if (!m.alt?.length) return m;
  const k = autoKey(profileId, padId, fn);
  let t = autoTracks.get(k);
  if (!t) {
    const saved = store()?.getItem(k);
    t = { primaryAlive: false, seen: new Map(), chosen: saved == null ? undefined : Number(saved) };
    autoTracks.set(k, t);
  }
  if (t.chosen !== undefined) return { ...m, index: t.chosen };
  if (Math.abs((axes[m.index] ?? 0) - m.center) > ALIVE) t.primaryAlive = true;
  if (t.primaryAlive) return m;
  for (const i of m.alt) {
    const v = axes[i];
    if (v === undefined) continue;
    let s = t.seen.get(i);
    if (!s) t.seen.set(i, (s = { vals: new Set(), lo: v, hi: v }));
    s.vals.add(Math.round(v * 20));
    s.lo = Math.min(s.lo, v);
    s.hi = Math.max(s.hi, v);
    if (s.vals.size >= STICK_VALUES && s.hi - s.lo > STICK_SPAN) {
      t.chosen = i;
      put(k, String(i));
      return { ...m, index: i };
    }
  }
  return m;
}

/** 연결된 첫 조종기(축 4개 이상) */
export function firstGamepad(): Gamepad | null {
  const pads = navigator.getGamepads?.() ?? [];
  return pads.find((p): p is Gamepad => !!p && p.connected && p.axes.length >= 4) ?? null;
}

/**
 * 조종기 입력. 축이 물리 스틱이면 `raw`, 기능 채널이면 `sticks`를 준다.
 * `rawThrottle`: 스로틀이 곧 추력인 FPV — 가운데 여유 폭 없이 스틱 위치 그대로(무선 조종기만)
 */
export function readGamepad(
  profile: GamepadProfile,
  rawThrottle = false,
):
  | { id: string; raw: RawSticks; sticks?: undefined; untrimmed?: undefined }
  | { id: string; sticks: Sticks; raw?: undefined; untrimmed: Sticks }
  | null {
  const gp = firstGamepad();
  if (!gp) return null;
  const d = profile.deadzone;
  if (profile.kind === "functions") {
    const a = profile.axes;
    const ax = (fn: keyof Sticks) => axisValue(gp, autoAxis(profile.id, gp.id, fn, a[fn], gp.axes));
    const untrimmed: Sticks = { throttle: ax("throttle"), yaw: ax("yaw"), pitch: ax("pitch"), roll: ax("roll") };
    const t = getTrim(profile.id, gp.id);
    // 놓았을 때 자리(t)를 가운데로 옮기고 양쪽 끝까지 다시 펴서, 끝까지 밀면 ±1 그대로
    const trimmed = (f: TrimFn) => {
      const n = untrimmed[f];
      const c = t[f] ?? 0;
      return Math.max(-1, Math.min(1, n >= c ? (n - c) / (1 - c || 1) : (n - c) / (1 + c || 1)));
    };
    return {
      id: gp.id,
      untrimmed,
      sticks: {
        throttle: rawThrottle ? untrimmed.throttle : applyDeadzone(untrimmed.throttle, Math.max(d, THROTTLE_CENTER_DZ)),
        yaw: applyDeadzone(trimmed("yaw"), d),
        pitch: applyDeadzone(trimmed("pitch"), d),
        roll: applyDeadzone(trimmed("roll"), d),
      },
    };
  }
  const a = profile.axes;
  return {
    id: gp.id,
    raw: { lx: readAxis(gp, a.lx, d), ly: readAxis(gp, a.ly, d), rx: readAxis(gp, a.rx, d), ry: readAxis(gp, a.ry, d) },
  };
}

/**
 * 보정: 중립에서 잰 축 값과, 한 기능을 끝까지(스로틀 위·러더 오른쪽·엘리베이터 앞·에일러론 오른쪽) 민 축 값으로
 * 그 기능의 축 번호·방향·범위를 찾는다. 이미 쓴 축은 건너뛴다.
 */
export function detectAxis(
  center: readonly number[],
  pushed: readonly number[],
  used: readonly number[],
): AxisMap | null {
  let best = -1;
  let bestD = 0.3; // 이보다 작게 움직였으면 못 찾은 것
  for (let i = 0; i < pushed.length; i++) {
    if (used.includes(i)) continue;
    const d = Math.abs(pushed[i] - (center[i] ?? 0));
    if (d > bestD) {
      best = i;
      bestD = d;
    }
  }
  if (best < 0) return null;
  const c = center[best] ?? 0;
  const span = Math.abs(pushed[best] - c);
  return { index: best, invert: pushed[best] < c, min: c - span, center: c, max: c + span };
}

/** 키보드 감도: 키를 끝까지 눌렀을 때의 스틱 값(스로틀, 러더, 수평 이동) */
export type KeySensitivity = "low" | "mid" | "high";
export const KEY_SENSITIVITY: Record<KeySensitivity, { label: string; throttle: number; yaw: number; move: number }> = {
  // 기체 한계(수평 7m/s, 상승 3m/s, 회전 90°/s)에 곱해진다.
  low: { label: "낮음", throttle: 0.25, yaw: 0.25, move: 0.15 }, // 약 1.0m/s, 0.75m/s 상승, 23°/s
  mid: { label: "보통", throttle: 0.35, yaw: 0.35, move: 0.25 }, // 약 1.75m/s, 1.05m/s 상승, 32°/s
  high: { label: "높음", throttle: 0.6, yaw: 0.6, move: 0.6 }, // 약 4.2m/s(예전 값)
};
/** FPV(앵글 모드, 기울기 최대 약 55°·빠른 회전): 같은 감도라도 더 크게 — 방제기 값으로는 게이트를 지날 만큼 기울일 수 없다 */
// 키보드는 고도 보조(앵글: 상승 속도 명령, 아크로: 가운데 = 제자리 추력)를 쓴다. 아크로에서 스로틀은 곧 추력이라
// 크게 주면 순식간에 솟구친다: 0.2 ≈ 무게의 약 1.9배 추력
export const KEY_SENSITIVITY_FPV: Record<KeySensitivity, { throttle: number; yaw: number; move: number }> = {
  // 기수: 회전이 빨라(최대 300°/초) 게이트를 맞추기 어렵다 → 보통 약 105°/초
  low: { throttle: 0.16, yaw: 0.22, move: 0.35 },
  mid: { throttle: 0.2, yaw: 0.35, move: 0.55 },
  high: { throttle: 0.35, yaw: 0.55, move: 0.85 },
};
export const loadKeySensitivity = (): KeySensitivity => {
  const v = localStorage.getItem("keySensitivity");
  return v === "low" || v === "mid" || v === "high" ? v : "mid";
};

/** 글을 쓰지 않는 입력 칸: 마우스로 누른 뒤에도 포커스가 남지만 조종 키를 막으면 안 된다 */
const NOT_TEXT = new Set(["checkbox", "radio", "range", "button", "submit", "color", "file"]);

/** 글 입력 칸(입력·여러 줄·선택 상자·편집 가능 영역)에서 난 키 입력인지 */
export function isTyping(target: EventTarget | null, code = "") {
  if (target instanceof HTMLInputElement && NOT_TEXT.has(target.type))
    // 라디오·슬라이더는 값을 고르는 키(방향키 등)만 그 칸의 것이다
    return (target.type === "radio" || target.type === "range") && /^(Arrow|Home|End|Page)/.test(code);
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * 키보드: 왼쪽 스틱 = W/A/S/D, 오른쪽 스틱 = 방향키.
 * 키를 누르면 스틱이 서서히 움직이고(급조작 방지), 떼면 중립으로 돌아온다.
 */
export class KeyboardSticks {
  private down = new Set<string>();
  private value: RawSticks = { lx: 0, ly: 0, rx: 0, ry: 0 };
  /** 초당 스틱 이동량(감도 대비 비율: 약 0.4초에 끝까지) */
  rate = 2.5;
  /** 스틱 모드(감도를 스로틀·러더·이동 축에 맞게 나눠 주려고) */
  mode: StickMode = 2;
  sensitivity: KeySensitivity = "mid";
  /** FPV 비행 중이면 FPV 감도 표(KEY_SENSITIVITY_FPV)를 쓴다 */
  fpv = false;
  /** 지상에서는 스로틀 내림 키를 끝까지(-1)로: 착륙 후 시동 끄기(스로틀 최저 2초)를 키보드로도 할 수 있게 */
  onGround = false;

  /** 잠시 조종 키를 받지 않는다(순찰 결과 현장 보기처럼 기체를 날리지 않는 화면) */
  paused = false;
  pause(on: boolean) {
    this.paused = on;
    if (on) this.down.clear();
  }

  private onDown = (e: KeyboardEvent) => {
    // 로그인 칸 등에 글을 쓰는 중이면 조종 키로 쓰지 않는다(글자가 막히고 기체가 움직이지 않게)
    if (isTyping(e.target, e.code) || this.paused) return;
    if (KEYS.has(e.code)) {
      this.down.add(e.code);
      e.preventDefault();
      // 방금 누른 단추에 포커스가 남아 있으면 날다가 Space를 쳤을 때 그 단추(리셋 등)가 또 눌린다: 조종을 시작하면 푼다
      if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) e.target.blur();
    }
  };
  private onUp = (e: KeyboardEvent) => this.down.delete(e.code);
  private onBlur = () => this.down.clear();
  /** 눌린 키를 모두 놓고 스틱을 바로 가운데로 */
  release() {
    this.down.clear();
    this.value = { lx: 0, ly: 0, rx: 0, ry: 0 };
  }

  attach(target: Window = window) {
    target.addEventListener("keydown", this.onDown);
    target.addEventListener("keyup", this.onUp);
    target.addEventListener("blur", this.onBlur);
  }
  detach(target: Window = window) {
    target.removeEventListener("keydown", this.onDown);
    target.removeEventListener("keyup", this.onUp);
    target.removeEventListener("blur", this.onBlur);
  }

  get active() {
    return this.down.size > 0;
  }

  update(dtS: number): RawSticks {
    const dir = (neg: string, pos: string) => (this.down.has(pos) ? 1 : 0) - (this.down.has(neg) ? 1 : 0);
    const k = (this.fpv ? KEY_SENSITIVITY_FPV : KEY_SENSITIVITY)[this.sensitivity];
    // 모드 2: 왼쪽 상하 = 스로틀, 모드 1: 오른쪽 상하 = 스로틀. 좌우 왼쪽 = 러더.
    const thr = (neg: string, pos: string) => {
      const d = dir(neg, pos);
      return d < 0 && this.onGround ? -1 : d * k.throttle;
    };
    const target: RawSticks = {
      lx: dir("KeyA", "KeyD") * k.yaw,
      ly: this.mode === 2 ? thr("KeyS", "KeyW") : dir("KeyS", "KeyW") * k.move,
      rx: dir("ArrowLeft", "ArrowRight") * k.move,
      ry: this.mode === 1 ? thr("ArrowDown", "ArrowUp") : dir("ArrowDown", "ArrowUp") * k.move,
    };
    const step = this.rate * (this.onGround ? 1 : Math.max(k.throttle, k.yaw, k.move)) * dtS;
    const approach = (v: number, t: number) => (Math.abs(t - v) <= step ? t : v + Math.sign(t - v) * step);
    this.value = {
      lx: approach(this.value.lx, target.lx),
      ly: approach(this.value.ly, target.ly),
      rx: approach(this.value.rx, target.rx),
      ry: approach(this.value.ry, target.ry),
    };
    return this.value;
  }
}

const KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** 보정 끝까지 돌리기 단계에서 한쪽 끝까지 갔다고 보는 거리(원시 축 값, 중립에서) */
export const RANGE_REACH = 0.5;
/**
 * 끝까지 돌리기 단계에서 이 기능의 양쪽 끝(내림·왼쪽·뒤 = low, 올림·오른쪽·앞 = high)까지 가 보았는지.
 * 축이 뒤집혀 있으면 기능의 아래 끝은 원시 값의 큰 쪽이다
 */
export function rangeReached(m: AxisMap, lo: number, hi: number): { low: boolean; high: boolean } {
  const up = hi - m.center >= RANGE_REACH;
  const down = m.center - lo >= RANGE_REACH;
  return m.invert ? { low: up, high: down } : { low: down, high: up };
}

/**
 * 보정 마지막 단계: 스틱을 끝까지 돌리며 본 축 값의 최소·최대로 양쪽 끝을 따로 잡는다.
 * (어댑터는 중립에서 위아래 폭이 다를 수 있다.) 한쪽을 거의 안 움직였으면 그쪽은 반대쪽 폭으로 둔다.
 */
export function withRange(m: AxisMap, lo: number, hi: number): AxisMap {
  const c = m.center;
  const up = hi - c;
  const down = c - lo;
  const fallback = Math.max(m.max - c, c - m.min, up, down);
  return { ...m, min: down > 0.3 ? lo : c - fallback, max: up > 0.3 ? hi : c + fallback };
}
