// 스마트폰 화면을 쓸지 고른다. 비행 물리·채점·3D 장면은 PC와 같고 화면 배치·조작만 다르다.
// 자동: 손가락으로 누르는 기기이면서 짧은 쪽이 540px 이하(태블릿·터치 노트북은 PC 화면).
// 주소 뒤에 ?ui=phone 또는 ?ui=pc 를 붙이면 그대로 고정한다(이 탭 동안 기억).
import { useEffect, useState } from "react";

const KEY = "du-drone-sim.ui";

function forced(): "phone" | "pc" | null {
  try {
    const q = new URLSearchParams(location.search).get("ui");
    if (q === "phone" || q === "pc") sessionStorage.setItem(KEY, q);
    const v = q ?? sessionStorage.getItem(KEY);
    return v === "phone" || v === "pc" ? v : null;
  } catch {
    return null;
  }
}

function detect(): boolean {
  const f = forced();
  if (f) return f === "phone";
  return window.matchMedia("(pointer: coarse)").matches && Math.min(window.innerWidth, window.innerHeight) <= 540;
}

let phoneNow = false;
export const isPhone = () => phoneNow;
/** 스마트폰 화면이면 키 이름을 단추 이름으로 바꾼 글, PC면 그대로 */
export const uiText = (t: string) => (phoneNow ? phoneText(t) : t);

function read() {
  phoneNow = detect();
  return { phone: phoneNow, portrait: window.innerHeight > window.innerWidth };
}

export function usePhone(): { phone: boolean; portrait: boolean } {
  const [s, set] = useState(read);
  useEffect(() => {
    const on = () => {
      // 글을 입력하느라 화면 키보드가 올라오면 높이가 줄 뿐이다: 그동안은 바꾸지 않는다
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement) return;
      if (el instanceof HTMLInputElement && !/^(checkbox|radio|range|button)$/.test(el.type)) return;
      const n = read();
      set((o) => (o.phone === n.phone && o.portrait === n.portrait ? o : n));
    };
    // 입력을 마치면 그사이 돌린 것을 다시 본다(화면 키보드가 내려간 뒤에)
    let timer = 0;
    const later = () => {
      clearTimeout(timer);
      timer = window.setTimeout(on, 400);
    };
    window.addEventListener("resize", on);
    window.addEventListener("focusout", later);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", on);
      window.removeEventListener("focusout", later);
    };
  }, []);
  return s;
}

/** 안내 글의 키보드 말을 화면 단추 말로 바꾼다("F 키로 보고" → "[보고] 단추로 보고") */
const KEY_BUTTON: Record<string, string> = {
  I: "▲ 단추",
  K: "▼ 단추",
  Z: "🔍 단추",
  O: "🔄 단추",
  P: "📦 단추",
};
export function phoneText(t: string): string {
  return t
    .replace(/F ?키로 살포/g, "[살포] 단추로 살포")
    .replace(/F(?: 키)?로 보고/g, "[보고] 단추로 보고")
    .replace(/G 키/g, "비행 모드 단추")
    .replace(/E 키/g, "[시동] 단추")
    .replace(/([IKZOP]) 키/g, (_, k: string) => KEY_BUTTON[k])
    .replace(/I\/K: 위·아래/g, "▲▼ 단추")
    .replace(/ ?\([FRTM] 키\)/g, "")
    .replace(/\(K로 /g, "(▼ 단추로 ")
    .replace(/맞추고 F/g, "맞추고 [보고]")
    .replace(/I\/K로/g, "▲▼ 단추로")
    .replace(/ ?\((?:숫자키(?: 1~4)?|1~4)\)|\(P\)$| · F 조준점 보고/g, "")
    .replace(/휠(·\+\/−)?로/g, "두 손가락으로")
    .replace(/모읍니다\(CSC\)\./g, "모으거나(CSC) 위쪽 [⏻ 시동]을 누릅니다.")
    .replace(/키보드로 조종/g, "화면 스틱으로 조종");
}
