// 화면을 덮는 창(드론 만들기·작업대·정비·설정·과정 고르기) 공통 키보드 처리.
// - 여러 개 겹치면 맨 위 창만 키를 받는다(Esc도 맨 위 창 하나만 닫는다)
// - 열면 포커스가 창으로 가고, Tab은 창 안에서만 돌고, 닫으면 창을 연 단추로 돌아간다
// - 떠 있는 동안 조종 키(시동 E, W·A·S·D 등)는 기체로 가지 않는다
import { useEffect, useRef } from "react";
import { isTyping } from "../input/input";

const stack: HTMLElement[] = [];

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

/** 창 안에서 Tab으로 갈 수 있는 것(꺼졌거나 보이지 않는 것은 뺀다) */
const focusables = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0 && el.getClientRects().length > 0,
  );

export function useOverlay<T extends HTMLElement>(onEscape?: () => void) {
  const ref = useRef<T>(null);
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const opener = document.activeElement as HTMLElement | null;
    stack.push(root);
    root.tabIndex = -1;
    if (!root.contains(opener)) root.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== root) return;
      const inside = root.contains(e.target as Node | null);
      if (e.code === "Escape") {
        // 글 입력 칸에서는 창을 닫지 않는다(쓰던 이름이 날아가지 않게)
        if (isTyping(e.target)) return;
        e.stopImmediatePropagation();
        escape.current?.();
      } else if (e.code === "Tab") {
        const list = focusables(root);
        if (!list.length) return e.preventDefault();
        const first = list[0];
        const last = list[list.length - 1];
        const at = document.activeElement;
        if (!inside || at === root || at === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      } else if (!inside) e.stopImmediatePropagation();
    };
    // 창 안에서 난 키는 창 안의 단추(스페이스로 꾹 누르기 등)까지만 가고, 창 전체 단축키로는 가지 않게
    const stay = (e: KeyboardEvent) => {
      if (root.contains(e.target as Node | null)) e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("keydown", stay);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("keydown", stay);
      const i = stack.indexOf(root);
      if (i >= 0) stack.splice(i, 1);
      if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}

/** 하던 작업이 있을 때 새로고침·탭 닫기를 브라우저가 한 번 더 묻게 한다 */
export function useWarnUnload(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [on]);
}
