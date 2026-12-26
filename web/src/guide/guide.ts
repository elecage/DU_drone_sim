// 가이드 비행: 시험 코스(또는 기동 하나)를 학생이 직접 비행하는 동안 단계마다 할 일·조종기 조작·구호를 알려 주고,
// 기준 경로와 비교해 "더 올라가세요", "오른쪽으로 벗어났습니다" 같은 교정 안내를 한다.
// 화면·음성과 떨어진 순수 계산이라 테스트하기 쉽게 둔다(말할 내용은 돌려주고, 말하기는 App이 한다).
import rules from "../../../rules/ts-1jong.json";
import type { CourseSegment, StickAxis } from "../sim/protocol";
import type { StickMode } from "../input/input";
import type { ExamVariant } from "../sim/variant";

const TOL = rules.tolerances;
const MANEUVER_NAME: Record<string, string> = Object.fromEntries(rules.maneuvers.map((m) => [m.id, m.name]));
const POINTS = rules.course.points as unknown as Record<string, { xy: [number, number] }>;

/** 구간 경로 모양(crates/sim-core/src/course.rs 의 Path, serde 기본 표기) */
export type GuidePath =
  | "Hold"
  | { Line: { from: [number, number, number]; to: [number, number, number] } }
  | { Arc: { center: [number, number]; radius: number; z: number; phi0_deg: number; phi1_deg: number } }
  | { Yaw: { from_deg: number; to_deg: number } };

/** 가이드용 구간: 화면용 구간에 경로 모양·시작 위치가 붙어 있다 */
export interface GuideSegment extends CourseSegment {
  start: [number, number, number];
  start_heading_deg: number;
  path: GuidePath;
  speed: number;
}

export type StepKind = "arm" | "ground" | "climb" | "land" | "move" | "hold" | "arc" | "yaw" | "stick";

export interface GuideStep {
  index: number;
  maneuver: string;
  kind: StepKind;
  label: string;
  /** 학생이 외칠 시험 구호(없으면 빈 문자열) */
  call: string;
  from: [number, number, number];
  target: [number, number, number];
  /** 이 단계에서 지켜야 할 기수(도) */
  heading: number;
  /** 정지비행으로 버틸 시간(s) */
  holdS: number;
  /** 이 기동의 첫 단계 */
  first: boolean;
  /** 지상에서 비행 모드를 바꾸는 단계: GPS(true)·자세모드(false). 없으면 모드를 따지지 않는다 */
  gps?: boolean;
  /** 이 단계를 날 비행 모드(앞선 모드 전환 단계를 따른다. 처음에는 GPS) */
  needGps: boolean;
  /** 모드를 바꾼 뒤 다시 시동을 거는 단계(자동으로 꺼졌을 수 있다) */
  rearm?: boolean;
  /** 조종면 점검 단계(kind "stick")에서 움직여 볼 스틱 */
  axis?: StickAxis;
  seg: GuideSegment;
}

export type Detail = "full" | "short" | "calls";
export const DETAIL_LABEL: Record<Detail, string> = {
  full: "자세히(조작법까지)",
  short: "간단히(교정만)",
  calls: "구호만(시험처럼)",
};

/** 지금 상태(화면 HUD에서) */
export interface LiveState {
  x: number;
  y: number;
  alt: number;
  /** 도, 0 = 전방(E), 오른쪽 + */
  heading: number;
  onGround: boolean;
  armed: boolean;
  speed: number;
  gpsActive: boolean;
  crashed: boolean;
  /** 바람(흘러가는 방향, m/s, 오른쪽 +x·앞 +y). 없으면 무풍 */
  windX?: number;
  windY?: number;
  /** 지금 스틱(기능별 -1~1, 오른쪽·위 +). 조종면 점검에서 실제로 움직였는지 본다 */
  sticks?: { yaw: number; pitch: number; roll: number };
}

// ── 조종면 점검(이륙 후 정지한 채 축마다 스틱을 살짝 양쪽으로) ──

/** 이만큼 넘게 움직이면 "움직였다"(키보드 감도 낮음의 이동 키 0.15보다 조금 작게, 채점과 같은 값) */
export const STICK_CHECK_MIN = 0.1;
/** 이 안이면 가운데로 놓았다 */
export const STICK_CENTER = 0.05;

/** 조종면 점검 진행: + 쪽(오른쪽·위), - 쪽(왼쪽·아래)으로 움직였는지, 양쪽을 다 한 뒤 가운데로 놓았는지 */
export interface StickCheckProgress {
  pos: boolean;
  neg: boolean;
  done: boolean;
}
export const STICK_CHECK_START: StickCheckProgress = { pos: false, neg: false, done: false };

/** 스틱 값 하나를 보고 진행을 바꾼다 */
export function stickCheckStep(p: StickCheckProgress, v: number): StickCheckProgress {
  const pos = p.pos || v > STICK_CHECK_MIN;
  const neg = p.neg || v < -STICK_CHECK_MIN;
  return { pos, neg, done: p.done || (pos && neg && Math.abs(v) < STICK_CENTER) };
}

/** 조종면 점검: 기능 이름, 움직이는 방향 말, 기체가 따라 하는 모습 */
export const STICK_CHECK_TEXT: Record<StickAxis, { name: string; ways: string; see: string }> = {
  roll: { name: "에일러론", ways: "오른쪽·왼쪽으로", see: "기체가 따라 오른쪽·왼쪽으로 기우는지" },
  pitch: { name: "엘리베이터", ways: "위(앞)·아래(뒤)로", see: "기체가 따라 앞·뒤로 기우는지" },
  yaw: { name: "러더", ways: "오른쪽·왼쪽으로", see: "기수가 따라 오른쪽·왼쪽으로 도는지" },
};

/** 이 세기(m/s) 이상이면 자세모드에서 바람 대응을 안내한다 */
export const WIND_ADVICE_MPS = 1.5;

/** 자세모드에서 바람을 버티는 법(GPS 모드이거나 바람이 약하면 null) */
export function windAdvice(L: LiveState, mode: StickMode, keyboard: boolean): { text: string; how: string } | null {
  const wx = L.windX ?? 0;
  const wy = L.windY ?? 0;
  const v = Math.hypot(wx, wy);
  if (L.gpsActive || v < WIND_ADVICE_MPS) return null;
  return {
    text: `${dirWords(-wx, -wy)}에서 바람이 초속 ${Math.round(v)}미터로 붑니다. 바람 쪽으로 살짝 기울여 버티세요.`,
    how: moveSticks(-wx, -wy, 0, L.heading, mode, keyboard),
  };
}

/** 구호를 알아들었는지: 띄어쓰기·문장부호를 빼고, 들은 말에 구호가 들어 있거나 글자 쌍이 절반 넘게 같으면 */
export function callMatches(call: string, heard: string): boolean {
  const norm = (t: string) => t.replace(/[\s.,!?~·"'“”]/g, "");
  const c = norm(call);
  const h = norm(heard);
  if (!c || !h) return false;
  if (h.includes(c)) return true;
  const pairs = (t: string) => {
    const out: string[] = [];
    for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
    return out.length ? out : [t];
  };
  const a = pairs(c);
  const b = pairs(h);
  const pool = [...b];
  let same = 0;
  for (const x of a) {
    const k = pool.indexOf(x);
    if (k >= 0) {
      same++;
      pool.splice(k, 1);
    }
  }
  return (2 * same) / (a.length + b.length) >= 0.5 || same / a.length >= 0.7;
}

export const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const r1 = (v: number) => Math.round(v * 10) / 10;

export function buildSteps(segments: GuideSegment[]): GuideStep[] {
  const out: GuideStep[] = [];
  let needGps = true;
  segments.forEach((seg, i) => {
    const from = seg.start;
    let target: [number, number, number] = from;
    let kind: StepKind;
    let heading = seg.start_heading_deg;
    const p = seg.path;
    if (p === "Hold") {
      if (from[2] < 0.05) kind = /시동/.test(seg.label) ? "arm" : "ground";
      else kind = seg.stick_check ? "stick" : "hold";
    } else if ("Line" in p) {
      target = p.Line.to;
      const horiz = Math.hypot(target[0] - from[0], target[1] - from[1]);
      kind = horiz < 0.05 ? (target[2] < 0.05 ? "land" : "climb") : "move";
    } else if ("Arc" in p) {
      const a = p.Arc;
      const e = (a.phi1_deg * Math.PI) / 180;
      target = [a.center[0] + a.radius * Math.sin(e), a.center[1] + a.radius * Math.cos(e), a.z];
      kind = "arc";
    } else {
      kind = "yaw";
      heading = p.Yaw.to_deg;
    }
    const holdS =
      kind !== "hold"
        ? 0
        : /3~5초/.test(seg.label)
          ? TOL.e_point_hover_s[0]
          : /5초/.test(seg.label) || seg.duration >= TOL.hover_min_s
            ? TOL.hover_min_s
            : Math.min(2, Math.max(1, seg.duration));
    // 같은 시동 단계가 잇달아 나오면(기동 하나만 날 때 앞에 붙는 시동 + 이륙비행의 시동) 하나로 합친다
    if (kind === "arm" && out.at(-1)?.kind === "arm") return;
    const modeSwitch = kind === "ground" && seg.gps != null;
    if (modeSwitch) needGps = seg.gps!;
    out.push({
      index: i,
      maneuver: seg.maneuver,
      kind,
      label: seg.label,
      call: seg.call ?? "",
      from,
      target,
      heading,
      holdS,
      first: i === 0 || segments[i - 1].maneuver !== seg.maneuver,
      ...(modeSwitch ? { gps: seg.gps! } : {}),
      ...(kind === "stick" ? { axis: seg.stick_check! } : {}),
      needGps,
      seg,
    });
    // 모드를 바꾸는 사이(설명을 듣는 동안) 15초가 지나면 시동이 저절로 꺼진다: 다시 시동을 거는 단계를 둔다
    if (modeSwitch && segments[i + 1] && !/시동/.test(segments[i + 1].label))
      out.push({
        index: i,
        maneuver: seg.maneuver,
        kind: "arm",
        label: "시동 확인(꺼졌으면 다시 걸기)",
        call: "",
        from,
        target: from,
        heading,
        holdS: 0,
        first: false,
        needGps,
        rearm: true,
        seg,
      });
  });
  return out;
}

// ── 말 만들기 ──

/** 가까운 지점 이름(없으면 null) */
export function pointName(x: number, y: number): string | null {
  for (const [k, v] of Object.entries(POINTS)) {
    if (Math.hypot(v.xy[0] - x, v.xy[1] - y) < 0.6) {
      if (k === "H") return "이착륙장(H)";
      if (k.startsWith("F_")) return k === "F_left" ? "왼쪽 비상착륙장" : "오른쪽 비상착륙장";
      if (k === "P") return null;
      return `${k}지점`;
    }
  }
  return null;
}

/** 조종자 시점 방향 말: 오른쪽 +x, 앞 +y */
export function dirWords(dx: number, dy: number): string {
  const m = Math.hypot(dx, dy) || 1;
  const lr = Math.abs(dx) / m > 0.38 ? (dx > 0 ? "오른쪽" : "왼쪽") : "";
  const fb = Math.abs(dy) / m > 0.38 ? (dy > 0 ? "앞" : "뒤") : "";
  return [lr, fb].filter(Boolean).join(" ") || "제자리";
}

/** 방향 말에 "으로/로": "뒤"는 받침이 없어 "뒤로" */
export const toward = (w: string) => (w.endsWith("뒤") ? `${w}로` : `${w}으로`);

const HEADING_NAME = (d: number) => {
  const w = Math.round(wrapDeg(d));
  return w === 0 ? "전방" : w === -90 ? "좌측" : w === 90 ? "우측" : Math.abs(w) === 180 ? "후방" : `${w}°`;
};

type Fn = "throttle" | "yaw" | "pitch" | "roll";
/** 기능이 어느 스틱에 있는지(모드 2: 왼쪽 = 스로틀·러더, 모드 1: 왼쪽 = 엘리베이터·러더) */
export const stickSide = (fn: Fn, mode: StickMode) =>
  fn === "yaw" || (mode === 2 ? fn === "throttle" : fn === "pitch") ? "왼쪽 스틱" : "오른쪽 스틱";

/** 스틱 하나를 말로: 모드·키보드에 맞춘다. dir +1 = 위/오른쪽 */
export function stickWord(fn: Fn, dir: number, mode: StickMode, keyboard: boolean): string {
  const left = stickSide(fn, mode);
  const vertical = fn === "throttle" || fn === "pitch";
  const way = vertical ? (dir > 0 ? "위로" : "아래로") : dir > 0 ? "오른쪽으로" : "왼쪽으로";
  const name = { throttle: "스로틀", yaw: "러더", pitch: "엘리베이터", roll: "에일러론" }[fn];
  let key = "";
  if (keyboard) {
    const k =
      left === "왼쪽 스틱"
        ? vertical
          ? dir > 0
            ? "W"
            : "S"
          : dir > 0
            ? "D"
            : "A"
        : vertical
          ? dir > 0
            ? "↑"
            : "↓"
          : dir > 0
            ? "→"
            : "←";
    key = `, ${k} 키`;
  }
  return `${left}을 ${way}(${name}${key})`;
}

/** 월드 이동(조종자 기준 dx 오른쪽, dy 앞, dz 위)을 기체 기수 기준 스틱 조작으로 */
export function moveSticks(
  dx: number,
  dy: number,
  dz: number,
  headingDeg: number,
  mode: StickMode,
  keyboard: boolean,
): string {
  const h = (headingDeg * Math.PI) / 180;
  const fwd = dx * Math.sin(h) + dy * Math.cos(h);
  const right = dx * Math.cos(h) - dy * Math.sin(h);
  const mag = Math.max(Math.hypot(fwd, right), Math.abs(dz), 1e-6);
  const parts: string[] = [];
  if (Math.abs(fwd) / mag > 0.3) parts.push(stickWord("pitch", Math.sign(fwd), mode, keyboard));
  if (Math.abs(right) / mag > 0.3) parts.push(stickWord("roll", Math.sign(right), mode, keyboard));
  if (Math.abs(dz) / mag > 0.3) parts.push(stickWord("throttle", Math.sign(dz), mode, keyboard));
  return parts.join(" + ");
}

/** 기동 소개(기동의 첫 단계에서) */
export function maneuverIntro(id: string, v: ExamVariant): string {
  switch (id) {
    case "takeoff":
      return "이륙비행: 이착륙장에서 시동을 걸고 기준고도까지 수직으로 상승해 정지합니다. 그 자리에서 에일러론, 엘리베이터, 러더 순서로 스틱을 하나씩 살짝 움직여 기체가 따라 움직이는지 본 뒤, 하나 끝날 때마다 '에일러론 이상 무'처럼 외칩니다.";
    case "hover":
      return "공중 정지비행: A지점 상공에서 정면, 좌측, 우측, 정면 순서로 기수를 돌려 가며 각각 5초 이상 정지합니다.";
    case "straight":
      return "직진 및 후진 수평비행: A지점에서 E지점까지 40미터 전진해 정지한 뒤, 기수를 정면에 둔 채 후진으로 돌아옵니다.";
    case "triangle":
      return `삼각비행: ${v.triangle_right_first ? "D지점, A지점 상공, B지점" : "B지점, A지점 상공, D지점"} 순서로 삼각형을 그립니다. 꼭짓점마다 5초 정지하고, 대각선은 45도로 올라갔다 내려옵니다.`;
    case "circle":
      return `원주비행: 이착륙장 상공에서 A지점을 중심으로 반지름 7.5미터 원을 ${v.circle_ccw ? "반시계 방향, D, C, B 순서로" : "시계 방향, B, C, D 순서로"} 한 바퀴 돕니다. 기수는 늘 진행 방향에 맞춥니다. 이것을 러더턴이라고 합니다.`;
    case "emergency":
      return `비상조작: 이착륙장 상공에서 2미터 상승해 정지했다가, "비상" 구호와 함께 ${v.emergency_left ? "왼쪽" : "오른쪽"} 비상착륙장으로 1.5배 빠르게 직선 하강해 착륙합니다.`;
    case "normal_landing":
      return "정상접근 및 착륙: 자세모드(ATTI)로 비상착륙장에서 이륙해 이착륙장 상공까지 수평으로 접근한 뒤, 정지하고 수직으로 착륙합니다.";
    case "crosswind_landing":
      return `측풍접근 및 착륙: 이착륙장에서 이륙해 ${v.crosswind_left ? "B지점(왼쪽)" : "D지점(오른쪽)"}으로 간 뒤, 기수를 바람 쪽(${v.crosswind_left ? "왼쪽" : "오른쪽"})으로 돌린 채 이착륙장까지 옆으로 접근해 착륙합니다.`;
    default:
      return MANEUVER_NAME[id] ?? id;
  }
}

export interface StepText {
  /** 할 일 */
  what: string;
  /** 조종기 조작 */
  how: string;
}

export function stepText(s: GuideStep, mode: StickMode, keyboard: boolean, last: boolean): StepText {
  const [tx, ty, tz] = s.target;
  const [fx, fy, fz] = s.from;
  const name = pointName(tx, ty);
  switch (s.kind) {
    case "arm":
      if (s.rearm)
        return {
          what: "이륙 전에 시동을 확인하세요. 내려앉은 채 15초가 지나 시동이 꺼졌으면 다시 거세요.",
          how: keyboard
            ? "E 키를 누릅니다(조종기는 두 스틱을 아래 안쪽으로 0.5초)."
            : "두 스틱을 아래 안쪽으로 0.5초 모읍니다(CSC).",
        };
      return {
        what: "시동을 거세요.",
        how: keyboard
          ? "E 키를 누릅니다(조종기는 두 스틱을 아래 안쪽으로 0.5초)."
          : "두 스틱을 아래 안쪽으로 0.5초 모읍니다(CSC).",
      };
    case "ground":
      if (s.gps === false)
        return {
          what: "비상착륙장에 내린 채로 자세모드(ATTI)로 바꾸세요. 정상접근은 GPS가 고장 난 상황을 가정해 자세모드로 합니다. 자세모드에서는 스틱을 놓아도 제자리에 멈추지 않고, 바람에 밀리면 직접 스틱으로 버텨야 합니다.",
          how: keyboard
            ? "G 키를 누릅니다(조종기는 모드 스위치를 ATTI로). 화면 위 모드 표시가 ATTI로 바뀌는지 확인합니다."
            : "모드 스위치를 ATTI로 내립니다(키보드는 G 키). 모드 표시가 ATTI로 바뀌는지 확인합니다.",
        };
      if (s.gps === true)
        return {
          what: "이착륙장에 내린 채로 GPS 모드로 되돌리세요. 측풍접근은 GPS 모드로 합니다. GPS 모드에서는 스틱을 놓으면 기체가 제자리에 멈추고 바람도 스스로 버팁니다.",
          how: keyboard
            ? "G 키를 누릅니다(조종기는 모드 스위치를 GPS로). 모드 표시가 GPS(초록)로 바뀌는지 확인합니다."
            : "모드 스위치를 GPS로 올립니다(키보드는 G 키). 모드 표시가 GPS(초록)로 바뀌는지 확인합니다.",
        };
      return {
        what: last
          ? "착지했습니다. 스로틀을 끝까지 내리고 2초 기다려 시동을 끄세요."
          : "착지했습니다. 잠시 그대로 기다리세요.",
        how: stickWord("throttle", -1, mode, keyboard),
      };
    case "climb":
      return {
        what:
          tz > fz
            ? `스로틀을 천천히 올려 ${r1(tz)}미터 높이까지 수직으로 상승하세요.`
            : `스로틀을 조금 내려 ${r1(tz)}미터 높이까지 내려가세요.`,
        how: stickWord("throttle", Math.sign(tz - fz), mode, keyboard),
      };
    case "land":
      return { what: "스로틀을 천천히 내려 수직으로 착륙하세요.", how: stickWord("throttle", -1, mode, keyboard) };
    case "move": {
      const dx = tx - fx;
      const dy = ty - fy;
      const dz = tz - fz;
      const d = Math.hypot(dx, dy);
      const fast = s.maneuver === "emergency" && dz < 0;
      const vert = Math.abs(dz) > 0.5 ? (dz > 0 ? " 45도로 올라가며" : " 내려가며") : "";
      const where = name ? `${name}${tz > 0.3 ? " 상공" : ""}까지` : "";
      return {
        what: `${fast ? "비상! 1.5배 빠르게 " : ""}${where} ${toward(dirWords(dx, dy))}${vert} ${r1(d)}미터 이동하세요. 기수는 ${HEADING_NAME(s.heading)} 그대로.`.trim(),
        how: moveSticks(dx, dy, dz, s.heading, mode, keyboard),
      };
    }
    case "stick": {
      const axis = s.axis ?? "roll";
      const c = STICK_CHECK_TEXT[axis];
      return {
        what: `${c.name} 점검: ${stickSide(axis, mode)}을 ${c.ways} 살짝 움직였다가 가운데로 놓으세요. ${c.see} 보고, 끝나면 "${c.name} 이상 무"라고 외칩니다.`,
        how: `${stickWord(axis, 1, mode, keyboard)} → ${stickWord(axis, -1, mode, keyboard)} → 가운데. 크게 움직이면 자리를 벗어나니 살짝만`,
      };
    }
    case "hold":
      return {
        what: `${name ?? "그 자리"}${tz > 0.3 ? " 상공" : ""}에서 ${s.holdS}초 정지하세요. 위치·고도·기수를 유지합니다.`,
        how: "스틱을 가운데(중립) 가까이에 두고, 밀리면 반대쪽으로 살짝 수정합니다.",
      };
    case "yaw": {
      const p = s.seg.path as { Yaw: { from_deg: number; to_deg: number } };
      const turn = p.Yaw.to_deg - p.Yaw.from_deg;
      return {
        what: `제자리에서 기수를 ${turn > 0 ? "오른쪽" : "왼쪽"}으로 ${Math.round(Math.abs(turn))}도 돌려 ${HEADING_NAME(s.heading)}을 보게 하세요.`,
        how: stickWord("yaw", Math.sign(turn), mode, keyboard),
      };
    }
    case "arc": {
      const a = (s.seg.path as { Arc: { phi0_deg: number; phi1_deg: number } }).Arc;
      const cw = a.phi1_deg > a.phi0_deg;
      return {
        what: `A지점을 중심으로 반지름 7.5미터 원을 ${cw ? "시계" : "반시계"} 방향으로 한 바퀴 돌아 이착륙장 상공으로 돌아오세요. 기수는 진행 방향.`,
        how: `천천히 전진하면서 러더로 기수를 돌려 원을 그립니다: ${stickWord("pitch", 1, mode, keyboard)} + ${stickWord("yaw", cw ? 1 : -1, mode, keyboard)} 조금. 바깥으로 밀리면 ${stickWord("roll", cw ? 1 : -1, mode, keyboard)}.`,
      };
    }
  }
}

// ── 판정·교정 ──

export interface Deviation {
  /** 수평 편차(m) */
  eh: number;
  /** 고도 편차(m, + = 높음) */
  ev: number;
  /** 기준 위치로 돌아가는 방향(월드, m) */
  back: [number, number];
  /** 기수 오차(도, + = 기준이 오른쪽) */
  eyaw: number;
  /** 이동 단계에서 남은 거리(m) */
  remain: number;
  /** 이 단계에서 기수를 따지는지 */
  checkHeading: boolean;
}

export function deviation(s: GuideStep, L: LiveState): Deviation {
  const [fx, fy, fz] = s.from;
  const [tx, ty, tz] = s.target;
  let rx = tx;
  let ry = ty;
  let rz = tz;
  let refHeading = s.heading;
  let remain = Math.hypot(tx - L.x, ty - L.y);
  if (s.kind === "move") {
    const dx = tx - fx;
    const dy = ty - fy;
    const len2 = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((L.x - fx) * dx + (L.y - fy) * dy) / len2));
    rx = fx + dx * u;
    ry = fy + dy * u;
    rz = fz + (tz - fz) * u;
    remain = Math.sqrt(len2) * (1 - u);
  } else if (s.kind === "arc") {
    const a = (s.seg.path as { Arc: { center: [number, number]; radius: number; phi0_deg: number; phi1_deg: number } })
      .Arc;
    const vx = L.x - a.center[0];
    const vy = L.y - a.center[1];
    const d = Math.hypot(vx, vy) || 1;
    rx = a.center[0] + (vx / d) * a.radius;
    ry = a.center[1] + (vy / d) * a.radius;
    const phi = (Math.atan2(vx, vy) * 180) / Math.PI;
    refHeading = wrapDeg(a.phi1_deg > a.phi0_deg ? phi - 270 : phi - 90);
  } else if (s.kind === "climb" || s.kind === "land") {
    rz = L.alt; // 오르내리는 중에는 고도를 따지지 않는다
  }
  const vertical = s.kind === "climb" || s.kind === "land" || s.kind === "arm" || s.kind === "ground";
  return {
    eh: Math.hypot(rx - L.x, ry - L.y),
    ev: vertical ? 0 : L.alt - rz,
    back: [rx - L.x, ry - L.y],
    eyaw: wrapDeg(refHeading - L.heading),
    remain,
    // 러더 점검은 기수를 일부러 돌려 보는 단계라 기수를 따지지 않는다
    checkHeading: s.kind !== "yaw" && !(s.kind === "stick" && s.axis === "yaw") && !L.onGround,
  };
}

export type Status = "ok" | "warn" | "bad";
export function statusOf(d: Deviation): Status {
  const R = TOL.position_radius_m;
  const B = TOL.altitude_band_m;
  const H = TOL.heading_tolerance_deg;
  if (d.eh > R || Math.abs(d.ev) > B || (d.checkHeading && Math.abs(d.eyaw) > H)) return "bad";
  if (d.eh > R * 0.6 || Math.abs(d.ev) > B * 0.6 || (d.checkHeading && Math.abs(d.eyaw) > H * 0.6)) return "warn";
  return "ok";
}

export interface Correction {
  key: string;
  text: string;
  how: string;
}

/** 가장 급한 교정 하나(없으면 null) */
export function correction(
  s: GuideStep,
  L: LiveState,
  d: Deviation,
  mode: StickMode,
  keyboard: boolean,
): Correction | null {
  if (L.onGround || s.kind === "arm" || s.kind === "ground") return null;
  // 비행 모드: 앞선 모드 전환 단계대로(공중에서 바꾸라고 하지 않는다 — 모드 전환은 지상에서)
  if (!s.needGps && L.gpsActive)
    return {
      key: "atti",
      text: "이 구간은 자세모드로 비행합니다. 내려앉으면 G 키로 자세모드(ATTI)로 바꾸세요.",
      how: "",
    };
  if (s.needGps && !L.gpsActive)
    return { key: "gps", text: "이 구간은 GPS 모드로 비행합니다. 내려앉으면 G 키로 GPS 모드로 되돌리세요.", how: "" };
  const B = TOL.altitude_band_m;
  const lim = s.kind === "hold" || s.kind === "stick" ? TOL.position_radius_m : TOL.path_lateral_m;
  // 높이와 자리가 함께 벗어났으면 허용 범위에 견주어 더 많이 벗어난 쪽부터
  if (Math.abs(d.ev) > B && Math.abs(d.ev) / B >= d.eh / lim)
    return d.ev < 0
      ? { key: "up", text: "조금 더 올라가세요.", how: stickWord("throttle", 1, mode, keyboard) }
      : { key: "down", text: "조금 내려가세요.", how: stickWord("throttle", -1, mode, keyboard) };
  if (d.eh > lim) {
    const off = dirWords(-d.back[0], -d.back[1]);
    const back = dirWords(d.back[0], d.back[1]);
    // 자세모드에서 바람 부는 쪽으로 밀렸으면 바람 탓임을 알려 준다
    const wx = L.windX ?? 0;
    const wy = L.windY ?? 0;
    const wv = Math.hypot(wx, wy);
    const byWind =
      !L.gpsActive &&
      wv >= WIND_ADVICE_MPS &&
      (-d.back[0] * wx + -d.back[1] * wy) / (Math.hypot(...d.back) * wv || 1) > 0.6;
    return {
      key: `pos:${back}`,
      text: byWind
        ? `바람에 ${toward(off)} 밀렸습니다. ${toward(back)} 돌아오고, 바람 쪽으로 조금 더 버티세요.`
        : `${toward(off)} 벗어났습니다. ${toward(back)} 돌아오세요.`,
      how: moveSticks(d.back[0], d.back[1], 0, L.heading, mode, keyboard),
    };
  }
  if (d.checkHeading && Math.abs(d.eyaw) > TOL.heading_tolerance_deg)
    return {
      key: `yaw:${d.eyaw > 0 ? "r" : "l"}`,
      text: `기수를 ${d.eyaw > 0 ? "오른쪽" : "왼쪽"}으로 조금 돌리세요.`,
      how: stickWord("yaw", Math.sign(d.eyaw), mode, keyboard),
    };
  if ((s.kind === "move" || s.kind === "arc") && L.speed > 3.2)
    return { key: "fast", text: "너무 빠릅니다. 천천히 이동하세요.", how: "" };
  return null;
}

/** 단계를 마쳤는지(정지비행은 시간을 따로 센다) */
export function reached(s: GuideStep, L: LiveState, d: Deviation, arcTurned: number): boolean {
  switch (s.kind) {
    case "arm":
      return L.armed;
    case "ground":
      return L.onGround && (s.gps === undefined || L.gpsActive === s.gps);
    case "land":
      return L.onGround;
    case "climb":
      return !L.onGround && Math.abs(L.alt - s.target[2]) < 0.3;
    case "move":
      return Math.hypot(s.target[0] - L.x, s.target[1] - L.y) < 0.8 && Math.abs(L.alt - s.target[2]) < 0.5;
    case "arc":
      return arcTurned >= 330 && Math.hypot(s.target[0] - L.x, s.target[1] - L.y) < 1.2;
    case "yaw":
      return Math.abs(wrapDeg(s.heading - L.heading)) < 8;
    case "hold":
    case "stick":
      return false;
  }
  void d;
}

/** 이 기동을 다시 연습할 회차(약점 추천) */
export const PRACTICE_WEEK: Record<string, number> = {
  takeoff: 2,
  hover: 5,
  straight: 7,
  triangle: 9,
  circle: 10,
  emergency: 11,
  normal_landing: 12,
  crosswind_landing: 13,
};

export interface ManeuverResult {
  maneuver: string;
  name: string;
  maxEh: number;
  maxEv: number;
  /** 정지비행 단계 수, 한 번에 성공한 수 */
  holds: number;
  holdsFirstTry: number;
  /** 교정 안내를 받은 횟수 */
  corrections: number;
  seconds: number;
  skipped: boolean;
  /** 구호 듣기를 켰을 때: [알아들은 구호 수, 구호가 있는 단계 수] */
  calls?: [number, number];
}

export const maneuverName = (id: string) => MANEUVER_NAME[id] ?? id;

/** 기동 결과가 약한지(다시 연습 추천) */
export function weak(r: ManeuverResult): boolean {
  return (
    r.skipped ||
    r.maxEh > TOL.position_radius_m ||
    r.maxEv > TOL.altitude_band_m ||
    (r.holds > 0 && r.holdsFirstTry < r.holds) ||
    r.corrections >= 4
  );
}
