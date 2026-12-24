// 브라우저 저장(localStorage) 쓰기. 저장 공간이 가득 차면 setItem이 예외를 던져, 그리기 루프나 화면 그리기 도중이면
// 앱이 통째로 멈춘다. 여기서는 실패를 false로 알려 주기만 한다(설정은 그 자리에서만 쓰이고 저장되지 않는다)
let warned = false;

export function safeSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    if (!warned) console.warn("브라우저 저장 공간에 쓰지 못했습니다", e);
    warned = true;
    return false;
  }
}

export const SAVE_FAILED = "저장하지 못했습니다 — 브라우저 저장 공간이 가득 찼거나 막혀 있습니다";
