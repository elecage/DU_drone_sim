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

/** 조종기 축 배치. 공식 지원 2종(D6)은 기종별 기본값을 넣고, 그 외는 보정 마법사가 채운다. */
export interface AxisMap {
  index: number;
  invert: boolean;
  /** 보정값: 최소·중립·최대 원시값 */
  min: number;
  center: number;
  max: number;
}
export interface GamepadProfile {
  name: string;
  lx: AxisMap;
  ly: AxisMap;
  rx: AxisMap;
  ry: AxisMap;
  deadzone: number;
}

const axis = (index: number, invert = false): AxisMap => ({ index, invert, min: -1, center: 0, max: 1 });

/** 표준 게임패드 배치. 실제 송신기는 보정 마법사(추후)로 맞춘다. */
export const DEFAULT_PROFILE: GamepadProfile = {
  name: "표준 배치(보정 전)",
  lx: axis(0),
  ly: axis(1, true),
  rx: axis(2),
  ry: axis(3, true),
  deadzone: 0.03,
};

function readAxis(gp: Gamepad, m: AxisMap, deadzone: number): number {
  const v = gp.axes[m.index] ?? 0;
  let n = v >= m.center ? (v - m.center) / (m.max - m.center || 1) : (v - m.center) / (m.center - m.min || 1);
  n = Math.max(-1, Math.min(1, n));
  if (Math.abs(n) < deadzone) n = 0;
  return m.invert ? -n : n;
}

export function readGamepad(profile: GamepadProfile): { raw: RawSticks; id: string } | null {
  const pads = navigator.getGamepads?.() ?? [];
  const gp = pads.find((p): p is Gamepad => !!p && p.connected && p.axes.length >= 4);
  if (!gp) return null;
  const d = profile.deadzone;
  return {
    id: gp.id,
    raw: {
      lx: readAxis(gp, profile.lx, d),
      ly: readAxis(gp, profile.ly, d),
      rx: readAxis(gp, profile.rx, d),
      ry: readAxis(gp, profile.ry, d),
    },
  };
}

/** 키보드 감도: 키를 끝까지 눌렀을 때의 스틱 값(스로틀, 러더, 수평 이동) */
export type KeySensitivity = "low" | "mid" | "high";
export const KEY_SENSITIVITY: Record<KeySensitivity, { label: string; throttle: number; yaw: number; move: number }> = {
  // 기체 한계(수평 7m/s, 상승 3m/s, 회전 90°/s)에 곱해진다.
  low: { label: "낮음", throttle: 0.25, yaw: 0.25, move: 0.15 }, // 약 1.0m/s, 0.75m/s 상승, 23°/s
  mid: { label: "보통", throttle: 0.35, yaw: 0.35, move: 0.25 }, // 약 1.75m/s, 1.05m/s 상승, 32°/s
  high: { label: "높음", throttle: 0.6, yaw: 0.6, move: 0.6 }, // 약 4.2m/s(예전 값)
};
export const loadKeySensitivity = (): KeySensitivity => {
  const v = localStorage.getItem("keySensitivity");
  return v === "low" || v === "mid" || v === "high" ? v : "mid";
};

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
  /** 지상에서는 스로틀 내림 키를 끝까지(-1)로: 착륙 후 시동 끄기(스로틀 최저 2초)를 키보드로도 할 수 있게 */
  onGround = false;

  private onDown = (e: KeyboardEvent) => {
    if (KEYS.has(e.code)) {
      this.down.add(e.code);
      e.preventDefault();
    }
  };
  private onUp = (e: KeyboardEvent) => this.down.delete(e.code);

  attach(target: Window = window) {
    target.addEventListener("keydown", this.onDown);
    target.addEventListener("keyup", this.onUp);
    target.addEventListener("blur", () => this.down.clear());
  }
  detach(target: Window = window) {
    target.removeEventListener("keydown", this.onDown);
    target.removeEventListener("keyup", this.onUp);
  }

  get active() {
    return this.down.size > 0;
  }

  update(dtS: number): RawSticks {
    const dir = (neg: string, pos: string) => (this.down.has(pos) ? 1 : 0) - (this.down.has(neg) ? 1 : 0);
    const k = KEY_SENSITIVITY[this.sensitivity];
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
