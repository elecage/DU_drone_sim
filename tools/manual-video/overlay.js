// 영상에만 보이는 것: 마우스 모양·누른 표시, 누른 키, 강조 테두리, 빠르게 보기 표시. 앱 화면의 창이 아니다.
(() => {
  // 앱의 음성 안내는 녹화되지 않는다. 말하는 데 걸릴 만큼 기다렸다가 끝났다고 알려 데모 흐름을 실제와 맞춘다
  if (window.speechSynthesis)
    window.speechSynthesis.speak = (u) => {
      setTimeout(() => u.onstart?.(new Event("start")), 10);
      setTimeout(
        () => u.onend?.(new Event("end")),
        200 + (u.text.length * 95) / (u.rate || 1),
      );
    };
  const boot = () => {
    const css = document.createElement("style");
    css.textContent = `
    #mv{position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:Pretendard,sans-serif}
    #mv .cur{position:absolute;left:0;top:0;width:30px;height:30px;margin:-2px 0 0 -4px;opacity:0;filter:drop-shadow(0 2px 3px #000a)}
    #mv .dot{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:4px solid #ffd23f;opacity:0}
    #mv .ring{position:absolute;border:4px solid #ffd23f;border-radius:12px;box-shadow:0 0 0 9999px #0004,0 0 18px #ffd23f;opacity:0}
    #mv .keys{position:absolute;left:50%;bottom:92px;transform:translateX(-50%);display:flex;gap:10px}
    #mv .keys b{background:#fff;color:#111;border-radius:10px;padding:8px 18px;font-size:26px;border-bottom:6px solid #9aa}
    #mv .keys span{color:#fff;background:#111d;border-radius:10px;padding:10px 16px;font-size:22px;font-weight:600}
    #mv .fast{position:absolute;right:24px;bottom:24px;background:#d33;color:#fff;font-size:22px;font-weight:700;border-radius:8px;padding:6px 14px;opacity:0}`;
    document.head.append(css);
    const r = document.createElement("div");
    r.id = "mv";
    r.innerHTML = `<div class="ring"></div><div class="dot"></div><div class="keys"></div><div class="fast"></div>
    <svg class="cur" viewBox="0 0 24 24"><path d="M3 1l17 12-7.4 1.2L17 22l-3.6 1.6-4-8L3 20z" fill="#fff" stroke="#111" stroke-width="1.4"/></svg>`;
    document.body.append(r);
    const q = (s) => r.querySelector(s);
    // 앱이 집을 때 mouse 이벤트를 막으므로 pointer 이벤트로 듣는다
    addEventListener(
      "pointermove",
      (e) =>
        (q(".cur").style.transform =
          `translate(${e.clientX}px,${e.clientY}px)`),
      true,
    );
    const dot = (e, on) =>
      Object.assign(q(".dot").style, {
        left: e.clientX + "px",
        top: e.clientY + "px",
        opacity: on ? 1 : 0,
      });
    addEventListener("pointerdown", (e) => dot(e, true), true);
    addEventListener(
      "pointerup",
      () => setTimeout(() => (q(".dot").style.opacity = 0), 180),
      true,
    );
    const mv = (window.__mv = {
      cursor: (on) => (q(".cur").style.opacity = on ? 1 : 0),
      /** 대상을 따라다니는 테두리(null이면 지운다) */
      track(el) {
        mv.el = el;
        const step = () => {
          if (mv.el !== el) return;
          mv.ring(el && el.isConnected ? el.getBoundingClientRect() : null);
          if (el) requestAnimationFrame(step);
        };
        step();
      },
      ring: (b) =>
        Object.assign(
          q(".ring").style,
          b
            ? {
                opacity: 1,
                left: b.x - 6 + "px",
                top: b.y - 6 + "px",
                width: b.width + 4 + "px",
                height: b.height + 4 + "px",
              }
            : { opacity: 0 },
        ),
      keys: (list, text) => {
        q(".keys").replaceChildren(
          ...(list ?? []).map((k) =>
            Object.assign(document.createElement("b"), { textContent: k }),
          ),
          ...(text
            ? [
                Object.assign(document.createElement("span"), {
                  textContent: text,
                }),
              ]
            : []),
        );
      },
      fast: (n) =>
        Object.assign(q(".fast").style, { opacity: n > 1 ? 1 : 0 }) &&
        (q(".fast").textContent = `▶▶ ${n}배속`),
    });
  };
  if (document.body) boot();
  else addEventListener("DOMContentLoaded", boot);
})();
