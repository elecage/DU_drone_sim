// 스마트폰 화면 조종기(가상 스틱 두 개). 키보드·조종기와 같은 스틱 값(-1..1)을 만들어 같은 입력 경로로 보낸다.

/** 스틱 하나: 오른쪽·위가 +. 놓으면 0 */
export interface StickPos {
  x: number;
  y: number;
}

/** 손가락 떨림을 무시하는 가운데 폭, 가운데를 무디게 하는 정도(0 = 직선) */
const DEAD = 0.08;
const EXPO = 0.45;

/** 민 거리(-1..1)를 스틱 값으로: 가운데는 섬세하게, 끝은 ±1 그대로 */
export function shapeAxis(v: number): number {
  const a = Math.min(1, Math.abs(v));
  if (a <= DEAD) return 0;
  const n = (a - DEAD) / (1 - DEAD);
  return Math.sign(v) * ((1 - EXPO) * n + EXPO * n ** 3);
}

/** 손가락이 처음 닿은 곳에서 움직인 거리(px)를 스틱 자리(-1..1)로. 화면은 아래가 +이므로 뒤집는다 */
export function dragToStick(dx: number, dy: number, radius: number): StickPos {
  const c = (v: number) => Math.max(-1, Math.min(1, v));
  return { x: c(dx / radius), y: c(-dy / radius) };
}

export class TouchSticks {
  /** 스마트폰 화면이면 true: 키보드·조종기 입력이 없을 때 이 값을 쓴다 */
  enabled = false;
  private left: StickPos = { x: 0, y: 0 };
  private right: StickPos = { x: 0, y: 0 };

  set(side: "left" | "right", p: StickPos) {
    this[side] = p;
  }
  /** 두 스틱을 놓은 상태로 */
  release() {
    this.left = { x: 0, y: 0 };
    this.right = { x: 0, y: 0 };
  }
  /** 스틱 값(RawSticks와 같은 모양) */
  get raw() {
    return {
      lx: shapeAxis(this.left.x),
      ly: shapeAxis(this.left.y),
      rx: shapeAxis(this.right.x),
      ry: shapeAxis(this.right.y),
    };
  }
}
