// 조종기 스위치·다이얼·버튼(채널 5 이후 축과 버튼)을 기능에 배정한다: 비행 모드(GPS/자세), 짐벌 각도, 줌, 발견 보고, 열화상, 살포.
// 실제 조종기처럼 3단 스위치는 위치가 곧 상태이고(바뀔 때 적용), 다이얼은 돌린 만큼 짐벌 각도가 되며, 버튼은 누를 때마다 바뀐다.
// 배정은 조종기 종류마다 따로 저장한다(브라우저 localStorage).

/** 배정할 수 있는 기능 */
export type AuxFn = "mode" | "gimbal" | "gimbalUp" | "gimbalDown" | "zoom" | "report" | "thermal" | "spray";

/** 스위치·다이얼(축) 또는 버튼 */
export type AuxSource = { kind: "axis"; index: number; invert: boolean } | { kind: "button"; index: number };
export type AuxMap = Partial<Record<AuxFn, AuxSource>>;

export const AUX_FNS: AuxFn[] = ["mode", "gimbal", "gimbalUp", "gimbalDown", "zoom", "report", "thermal", "spray"];

/** 기능 이름·설명(조종기 창), 무엇을 배정하면 좋은지 */
export const AUX_INFO: Record<AuxFn, { name: string; how: string; axisOk: boolean; buttonOk: boolean }> = {
  mode: {
    name: "비행 모드 (GPS ↔ 자세모드·ATTI)",
    how: "2단·3단 스위치: 아래 = 자세모드(ATTI), 가운데·위 = GPS. 버튼이면 누를 때마다 바뀝니다. FPV는 앵글 ↔ 아크로",
    axisOk: true,
    buttonOk: true,
  },
  gimbal: {
    name: "짐벌 각도 (다이얼)",
    how: "다이얼·슬라이더: 돌린 만큼 카메라가 숙여집니다(끝까지 = 바로 아래). 점검은 위로도 봅니다",
    axisOk: true,
    buttonOk: false,
  },
  gimbalUp: {
    name: "짐벌 올리기 (버튼)",
    how: "누를 때마다 10° 위로(누르고 있으면 계속)",
    axisOk: false,
    buttonOk: true,
  },
  gimbalDown: {
    name: "짐벌 내리기 (버튼)",
    how: "누를 때마다 10° 아래로(누르고 있으면 계속)",
    axisOk: false,
    buttonOk: true,
  },
  zoom: {
    name: "카메라 줌",
    how: "3단 스위치: 아래 1× · 가운데 2× · 위 4×. 버튼이면 누를 때마다 다음 배율",
    axisOk: true,
    buttonOk: true,
  },
  report: { name: "발견 보고 (F)", how: "버튼, 또는 스위치를 올릴 때마다 한 번", axisOk: true, buttonOk: true },
  thermal: { name: "열화상", how: "스위치: 위 = 켬. 버튼이면 누를 때마다 켜고 끔", axisOk: true, buttonOk: true },
  spray: {
    name: "살포 (방제)",
    how: "스위치: 위 = 살포 켬. 버튼이면 누를 때마다 켜고 끔",
    axisOk: true,
    buttonOk: true,
  },
};

/**
 * 일반 게임패드(표준 배치)의 기본 배정: A 발견 보고, B 열화상, X 비행 모드, Y 줌, 십자키 위·아래 짐벌, RB 살포.
 * 무선 조종기(SBUS 어댑터·EdgeTX 등)는 스위치가 몇 번 채널에 있는지 조종기마다 달라 기본 배정이 없다(조종기 창에서 배정)
 */
export const GAMEPAD_AUX: AuxMap = {
  report: { kind: "button", index: 0 },
  thermal: { kind: "button", index: 1 },
  mode: { kind: "button", index: 2 },
  zoom: { kind: "button", index: 3 },
  gimbalUp: { kind: "button", index: 12 },
  gimbalDown: { kind: "button", index: 13 },
  spray: { kind: "button", index: 5 },
};

const key = (profileId: string) => `du-drone-sim.gamepad-aux.${profileId}`;
export function loadAux(profileId: string): AuxMap {
  try {
    const v = JSON.parse(localStorage.getItem(key(profileId)) ?? "null");
    if (v && typeof v === "object") return v as AuxMap;
  } catch {
    /* 깨진 값은 기본으로 */
  }
  return profileId === "gamepad" ? { ...GAMEPAD_AUX } : {};
}
export function saveAux(profileId: string, m: AuxMap) {
  localStorage.setItem(key(profileId), JSON.stringify(m));
}

/** 조종기에서 읽은 값(-1..1 축, 버튼 눌림) */
export interface PadState {
  axes: readonly number[];
  buttons: readonly boolean[];
}
export const padState = (gp: Gamepad): PadState => ({
  axes: [...gp.axes],
  buttons: gp.buttons.map((b) => b.pressed || b.value > 0.5),
});

/** 축 값(뒤집기 반영) */
export const auxValue = (s: PadState, src: AuxSource): number =>
  src.kind === "axis" ? (src.invert ? -1 : 1) * (s.axes[src.index] ?? 0) : s.buttons[src.index] ? 1 : -1;
/** 스위치 위치: 0 아래, 1 가운데, 2 위(-1/3·+1/3 경계) */
export const switchPos = (v: number): 0 | 1 | 2 => (v < -0.33 ? 0 : v > 0.33 ? 2 : 1);

/** 조종기 스위치·다이얼·버튼이 일으킨 동작 */
export type AuxAction =
  | { fn: "mode"; gps?: boolean; toggle?: true }
  | { fn: "gimbal"; t: number }
  | { fn: "gimbalStep"; dir: -1 | 1 }
  | { fn: "zoom"; level?: 0 | 1 | 2; cycle?: true }
  | { fn: "report" }
  | { fn: "thermal"; on?: boolean; toggle?: true }
  | { fn: "spray"; on?: boolean; toggle?: true };

/** 버튼을 누르고 있으면 되풀이하는 간격(s) */
const REPEAT_S = 0.25;
/** 다이얼이 이만큼 넘게 움직여야 짐벌을 따라 바꾼다(손 떨림·잡음, 키보드로 바꾼 각을 가만히 있는 다이얼이 덮지 않게) */
const KNOB_MOVE = 0.03;

/**
 * 스위치·다이얼·버튼의 바뀜을 동작으로. 처음 읽은 값은 기준으로만 삼는다
 * (켜자마자 스위치 위치로 모드를 바꾸지 않는다 — 화면에서 바꾼 상태와 다투지 않게, 스위치를 움직일 때만 적용)
 */
export class AuxInput {
  private last: PadState | null = null;
  private knob: number | null = null;
  private held: Partial<Record<AuxFn, number>> = {};

  reset() {
    this.last = null;
    this.knob = null;
    this.held = {};
  }

  poll(s: PadState, map: AuxMap, dtS: number): AuxAction[] {
    const prev = this.last;
    this.last = s;
    const out: AuxAction[] = [];
    if (!prev) {
      if (map.gimbal) this.knob = auxValue(s, map.gimbal);
      return out;
    }
    for (const fn of AUX_FNS) {
      const src = map[fn];
      if (!src) continue;
      if (src.kind === "button") {
        const now = !!s.buttons[src.index];
        const was = !!prev.buttons[src.index];
        const pressed = now && !was;
        if (fn === "gimbalUp" || fn === "gimbalDown") {
          const dir = fn === "gimbalUp" ? -1 : 1;
          if (pressed) {
            out.push({ fn: "gimbalStep", dir });
            this.held[fn] = 0;
          } else if (now) {
            const t = (this.held[fn] ?? 0) + dtS;
            // 누르고 있으면 0.4초 뒤부터 되풀이
            if (t >= 0.4 + REPEAT_S) {
              out.push({ fn: "gimbalStep", dir });
              this.held[fn] = 0.4;
            } else this.held[fn] = t;
          }
          continue;
        }
        if (!pressed) continue;
        if (fn === "mode") out.push({ fn, toggle: true });
        else if (fn === "zoom") out.push({ fn, cycle: true });
        else if (fn === "report") out.push({ fn });
        else if (fn === "thermal" || fn === "spray") out.push({ fn, toggle: true });
        continue;
      }
      const v = auxValue(s, src);
      if (fn === "gimbal") {
        if (this.knob === null || Math.abs(v - this.knob) > KNOB_MOVE) {
          this.knob = v;
          out.push({ fn, t: v });
        }
        continue;
      }
      const p = switchPos(v);
      const was = switchPos(auxValue(prev, src));
      if (p === was) continue;
      if (fn === "mode") out.push({ fn, gps: p > 0 });
      else if (fn === "zoom") out.push({ fn, level: p });
      else if (fn === "report") {
        if (p > was) out.push({ fn });
      } else if (fn === "thermal" || fn === "spray") out.push({ fn, on: p === 2 });
      else if (fn === "gimbalUp" || fn === "gimbalDown") {
        if (p === 2) out.push({ fn: "gimbalStep", dir: fn === "gimbalUp" ? -1 : 1 });
      }
    }
    return out;
  }
}

/**
 * 배정 마법사: 기준 상태에서 무엇이 바뀌었는지 찾는다. 축은 0.5 넘게 움직인 것 중 가장 크게(스틱 축은 빼고),
 * 없으면 새로 눌린 버튼. 다이얼(gimbal)은 "숙이는 쪽"으로 돌리라고 했으므로 값이 줄었으면 뒤집는다(스위치는 축 값 그대로)
 */
export function detectAux(base: PadState, now: PadState, stickAxes: readonly number[], fn: AuxFn): AuxSource | null {
  const info = AUX_INFO[fn];
  if (info.axisOk) {
    let best = -1;
    let bestD = 0.5;
    for (let i = 0; i < now.axes.length; i++) {
      if (stickAxes.includes(i)) continue;
      const d = Math.abs((now.axes[i] ?? 0) - (base.axes[i] ?? 0));
      if (d > bestD) {
        best = i;
        bestD = d;
      }
    }
    // 스위치는 어느 쪽으로 움직였는지로 방향을 정하지 않는다(그냥 축 값 그대로: 아래 = 음수). 다르면 [반대로]
    if (best >= 0)
      return {
        kind: "axis",
        index: best,
        invert: fn === "gimbal" && (now.axes[best] ?? 0) < (base.axes[best] ?? 0),
      };
  }
  if (info.buttonOk) {
    const i = now.buttons.findIndex((b, k) => b && !base.buttons[k]);
    if (i >= 0) return { kind: "button", index: i };
  }
  return null;
}

/** 배정 이름: "채널 5(축 4)" / "버튼 3" */
export const sourceName = (src: AuxSource) =>
  src.kind === "axis"
    ? `채널 ${src.index + 1} (축 ${src.index})${src.invert ? " · 반대로" : ""}`
    : `버튼 ${src.index + 1}`;
