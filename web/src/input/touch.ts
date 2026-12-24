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

/** 누른 채 이만큼(px) 넘게 움직였으면 누름이 아니라 밀기 */
const TAP_SLOP = 12;

/**
 * 스틱을 쥔 채 다른 손가락으로 단추를 누를 수 있게 한다: 브라우저는 두 손가락이 겹쳐 닿으면 탭으로 click을 만들지 않는다.
 * 같은 단추 안에서 거의 움직이지 않고 뗀 것만 누름으로 친다. 정리 함수를 돌려준다
 */
export function secondFingerTaps(root: Document): () => void {
  /** 지금 닿아 있는 손가락. multi: 닿아 있는 동안 다른 손가락도 닿았는지 */
  const touches = new Map<number, { el: HTMLElement | null; x: number; y: number; multi: boolean }>();
  let last: { el: HTMLElement; at: number } | null = null;
  const button = (t: EventTarget | null) =>
    t instanceof Element ? t.closest<HTMLElement>("button, summary, label, input[type=checkbox], [role=button]") : null;
  const down = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    // 첫 손가락이면 남은 기록이 있을 수 없다(놓친 뗌 정리)
    if (e.isPrimary) touches.clear();
    touches.set(e.pointerId, { el: button(e.target), x: e.clientX, y: e.clientY, multi: false });
    if (touches.size > 1) for (const t of touches.values()) t.multi = true;
  };
  const up = (e: PointerEvent) => {
    const t = touches.get(e.pointerId);
    touches.delete(e.pointerId);
    if (!t?.el || !t.multi || Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_SLOP) return;
    if (button(root.elementFromPoint(e.clientX, e.clientY)) !== t.el) return;
    t.el.click();
    last = { el: t.el, at: performance.now() };
  };
  const cancel = (e: PointerEvent) => touches.delete(e.pointerId);
  // 두 번째 손가락에도 click을 보내는 브라우저라면 같은 누름이 두 번 되지 않게 한다
  const click = (e: MouseEvent) => {
    if (e.isTrusted && last && button(e.target) === last.el && performance.now() - last.at < 500) {
      e.preventDefault();
      e.stopPropagation();
      last = null;
    }
  };
  root.addEventListener("pointerdown", down, true);
  root.addEventListener("pointerup", up, true);
  root.addEventListener("pointercancel", cancel, true);
  root.addEventListener("click", click, true);
  return () => {
    root.removeEventListener("pointerdown", down, true);
    root.removeEventListener("pointerup", up, true);
    root.removeEventListener("pointercancel", cancel, true);
    root.removeEventListener("click", click, true);
  };
}
