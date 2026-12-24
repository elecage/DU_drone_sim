// 조종기 스위치·다이얼·버튼(채널 5 이후 축과 버튼)을 기능에 배정한다: 비행 모드(GPS/자세), 짐벌 각도, 줌, 발견 보고, 열화상, 살포.
// 실제 조종기처럼 스위치는 위치가 곧 상태다: 비행 모드 스위치를 켜면(위) GPS, 끄면(아래) 자세모드(ATTI), 열화상·살포 스위치는
// 켜면 켬·끄면 끔. 조종기에 따라 2단 스위치가 축이 아니라 "버튼"으로 잡히는데(켜져 있는 동안 눌림), 무선 조종기는 이것도 스위치로 본다.
// 다이얼은 돌린 만큼 짐벌 각도가 되고, 게임패드 버튼(누름 버튼)은 누를 때마다 바뀐다.
// 배정은 조종기 종류마다 따로 저장한다(브라우저 localStorage).

/** 배정할 수 있는 기능 */
export type AuxFn = "mode" | "gimbal" | "gimbalUp" | "gimbalDown" | "zoom" | "report" | "thermal" | "spray";

/**
 * 스위치·다이얼(축) 또는 버튼.
 * 버튼의 `latch`: true = 스위치(켜져 있는 동안 눌림 = 켬), false = 누름 버튼(누를 때마다 바뀜),
 * 정하지 않으면 조종기 종류를 따른다(무선 조종기 = 스위치, 게임패드 = 누름 버튼). `invert`: 켜짐·꺼짐을 반대로
 */
export type AuxSource =
  | { kind: "axis"; index: number; invert: boolean }
  | { kind: "button"; index: number; latch?: boolean; invert?: boolean };
export type AuxMap = Partial<Record<AuxFn, AuxSource>>;

export const AUX_FNS: AuxFn[] = ["mode", "gimbal", "gimbalUp", "gimbalDown", "zoom", "report", "thermal", "spray"];

/** 켜짐·꺼짐 상태가 있는 기능: 스위치에 배정하면 스위치 위치가 곧 상태 */
export type StateFn = "mode" | "thermal" | "spray";
export const STATE_FNS: StateFn[] = ["mode", "thermal", "spray"];
export const isStateFn = (fn: AuxFn): fn is StateFn => fn === "mode" || fn === "thermal" || fn === "spray";

/** 버튼을 스위치로 보는지(정하지 않았으면 조종기 종류의 기본값) */
export const isLatch = (src: AuxSource, latchDefault: boolean): boolean =>
  src.kind === "button" && (src.latch ?? latchDefault);
/** 이 배정이 스위치 위치로 상태를 정하는지(축 스위치, 또는 스위치로 보는 버튼) */
export const isPositional = (fn: AuxFn, src: AuxSource, latchDefault: boolean): boolean =>
  isStateFn(fn) && (src.kind === "axis" || isLatch(src, latchDefault));

/** 기능 이름·설명(조종기 창), 무엇을 배정하면 좋은지 */
export const AUX_INFO: Record<AuxFn, { name: string; how: string; axisOk: boolean; buttonOk: boolean }> = {
  mode: {
    name: "비행 모드 (GPS ↔ 자세모드·ATTI)",
    how: "스위치: 켜면(위) GPS, 끄면(아래) 자세모드(ATTI), 3단 스위치 가운데도 GPS. 스위치가 정한 모드를 따르며 키보드·화면으로는 바꾸지 않습니다. 게임패드 버튼은 누를 때마다 바뀝니다. FPV는 켜면 앵글, 끄면 아크로",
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
  thermal: {
    name: "열화상",
    how: "스위치: 켜면(위) 열화상, 끄면 일반 카메라. 게임패드 버튼은 누를 때마다 켜고 끔",
    axisOk: true,
    buttonOk: true,
  },
  spray: {
    name: "살포 (방제)",
    how: "스위치: 켜면(위) 살포, 끄면 멈춤(약액이 비면 스위치를 켜 두어도 멈춤). 게임패드 버튼은 누를 때마다 켜고 끔",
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
  try {
    localStorage.setItem(key(profileId), JSON.stringify(m));
  } catch {
    /* 저장 공간이 없으면 이번에 켜 둔 동안만 쓴다 */
  }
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

/** 축 값(뒤집기 반영). 버튼은 눌림 = +1(위·켬), 뗌 = -1(아래·끔) */
export const auxValue = (s: PadState, src: AuxSource): number =>
  (src.invert ? -1 : 1) * (src.kind === "axis" ? (s.axes[src.index] ?? 0) : s.buttons[src.index] ? 1 : -1);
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

/** 스위치 위치 → 상태: 비행 모드는 가운데·위 = GPS(true), 열화상·살포는 위 = 켬(true) */
export const stateOf = (fn: StateFn, v: number): boolean => (fn === "mode" ? switchPos(v) > 0 : switchPos(v) === 2);

/** 버튼을 누르고 있으면 되풀이하는 간격(s) */
const REPEAT_S = 0.25;
/** 다이얼이 이만큼 넘게 움직여야 짐벌을 따라 바꾼다(손 떨림·잡음, 키보드로 바꾼 각을 가만히 있는 다이얼이 덮지 않게) */
const KNOB_MOVE = 0.03;

const stateAction = (fn: StateFn, on: boolean): AuxAction => (fn === "mode" ? { fn, gps: on } : { fn, on });

/**
 * 스위치·다이얼·버튼의 바뀜을 동작으로.
 * 상태 기능(비행 모드·열화상·살포)을 스위치에 배정했으면 스위치 위치가 곧 상태다: 처음 읽을 때(조종기를 꽂거나 배정을 바꿀 때)
 * 지금 위치를 바로 적용하고, 움직이면 그 위치를 적용한다. 화면·키보드로 바꾼 상태를 스위치 쪽으로 되돌리는 일은
 * [AuxInput.positions]로 부르는 쪽이 한다. 다이얼·누름 버튼은 처음 읽은 값을 기준으로만 삼는다
 */
export class AuxInput {
  private last: PadState | null = null;
  private lastMap: AuxMap | null = null;
  private knob: number | null = null;
  private held: Partial<Record<AuxFn, number>> = {};

  reset() {
    this.last = null;
    this.lastMap = null;
    this.knob = null;
    this.held = {};
  }

  /**
   * 스위치에 배정한 상태 기능의 지금 스위치 위치(켬 = true). 비행 모드는 GPS = true.
   * 누름 버튼에 배정했거나 배정이 없거나 아직 조종기를 읽지 않았으면 들어 있지 않다
   */
  positions(map: AuxMap, latchDefault = false): Partial<Record<StateFn, boolean>> {
    const out: Partial<Record<StateFn, boolean>> = {};
    if (!this.last) return out;
    for (const fn of STATE_FNS) {
      const src = map[fn];
      if (src && isPositional(fn, src, latchDefault)) out[fn] = stateOf(fn, auxValue(this.last, src));
    }
    return out;
  }

  /** `latchDefault`: 버튼 배정에 스위치/누름 버튼을 정하지 않았을 때 스위치로 볼지(무선 조종기 = true) */
  poll(s: PadState, map: AuxMap, dtS: number, latchDefault = false): AuxAction[] {
    const prev = this.last;
    const mapChanged = this.lastMap !== map;
    this.last = s;
    this.lastMap = map;
    const out: AuxAction[] = [];
    if (!prev || mapChanged) {
      // 처음 읽거나 배정이 바뀌면: 스위치 위치를 곧바로 상태로(스위치가 정한 대로 시작)
      for (const fn of STATE_FNS) {
        const src = map[fn];
        if (src && isPositional(fn, src, latchDefault)) out.push(stateAction(fn, stateOf(fn, auxValue(s, src))));
      }
      if (!prev) {
        if (map.gimbal) this.knob = auxValue(s, map.gimbal);
        return out;
      }
    }
    for (const fn of AUX_FNS) {
      const src = map[fn];
      if (!src) continue;
      if (src.kind === "button" && !isPositional(fn, src, latchDefault)) {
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
      if (isStateFn(fn)) {
        // 같은 스위치 위치라도 상태가 바뀔 때만(3단 스위치 위 ↔ 가운데는 GPS 그대로). 처음 읽을 때는 위에서 냈다
        if (mapChanged) continue;
        const on = stateOf(fn, v);
        if (on !== stateOf(fn, auxValue(prev, src))) out.push(stateAction(fn, on));
        continue;
      }
      const p = switchPos(v);
      const was = switchPos(auxValue(prev, src));
      if (p === was) continue;
      if (fn === "zoom") out.push({ fn, level: p });
      else if (fn === "report") {
        if (p > was) out.push({ fn });
      } else if (fn === "gimbalUp" || fn === "gimbalDown") {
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
    : `버튼 ${src.index + 1}${src.invert ? " · 반대로" : ""}`;
