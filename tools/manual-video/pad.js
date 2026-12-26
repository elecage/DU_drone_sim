// 조종기 편에서 쓰는 가상 조종기: 앱이 실제 조종기(Skydroid 수신기, 채널 1~4 = 에일러론·엘리베이터·스로틀·러더)로 읽는다.
// 모드 2. 스틱은 손으로 미는 것처럼 서서히 움직이고, 화면 아래에 스틱·스위치 그림을 보인다.
(() => {
  const st = { roll: 0, pitch: 0, throttle: 0, yaw: 0 };
  const to = { ...st };
  // 스위치·다이얼 축 번호(앱의 조종기 창에서 배정한 것과 같게)
  const AUX = { mode: 4, gimbal: 5, zoom: 6, thermal: 7, spray: 8 };
  const aux = { mode: 1, gimbal: 0, zoom: -1, thermal: -1, spray: -1 };
  // 앱이 무시하는 스틱 가운데 폭
  const DZ = 0.03;
  let button = false;
  let hover = null;
  const axes = () => {
    // 자세를 놓아도 기체는 조금씩 흐른다(앱의 수평 오차). 떠 있는 동안 오른쪽 스틱을 그만큼 흐름과 반대로 둔다
    const trim = (v, t) => (hover === null || v ? v : t);
    const a = [
      trim(st.roll, DZ + 0.007),
      -trim(st.pitch, -DZ - 0.006),
      st.throttle,
      st.yaw,
    ];
    for (const k in AUX) a[AUX[k]] = aux[k];
    return a;
  };
  navigator.getGamepads = () => [
    {
      id: "SBUS adapter",
      index: 0,
      connected: true,
      mapping: "",
      timestamp: performance.now(),
      axes: axes(),
      buttons: [{ pressed: button, touched: button, value: +button }],
    },
  ];
  /** 상태 정보에 나온 고도(m) */
  const alt = () =>
    Number(
      /고도(?:\(스키드\))? (-?[\d.]+)/.exec(
        document.querySelector(".panel.hud")?.textContent ?? "",
      )?.[1] ?? NaN,
    );
  let last = performance.now();
  let h0 = null;
  let vh = 0;
  let seen = 0;
  let sum = 0;
  setInterval(() => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (hover !== null) {
      // FPV는 높이 유지가 없다: 사람처럼 스로틀을 조금씩 수정해 높이를 맞춘다
      // 땅에서는 고도가 나오지 않을 수 있다
      const h = Number.isFinite(alt()) ? alt() : 0;
      if (Number.isFinite(h)) {
        if (h0 === null) h0 = h;
        if (h !== h0 || now - seen > 250) {
          vh =
            0.5 * vh + (0.5 * (h - h0)) / Math.max(0.02, (now - seen) / 1000);
          h0 = h;
          seen = now;
        }
        // 상승 속도를 정해 놓고 스로틀로 맞춘다. 제자리 추력은 아래에서 3분의 1쯤(-0.36)이다
        const want = Math.max(-0.6, Math.min(0.8, 0.6 * (hover - h)));
        const err = want - vh;
        sum = Math.max(-0.1, Math.min(0.1, sum + err * dt * 0.03));
        to.throttle = Math.max(-0.6, Math.min(-0.1, -0.36 + sum + 0.07 * err));
      }
    }
    for (const k in st) {
      const d = to[k] - st[k];
      const m = 2.5 * dt;
      st[k] += Math.abs(d) < m ? d : Math.sign(d) * m;
    }
    draw();
  }, 20);
  let shown = false;
  let note = "";
  let part = "";
  const box = () => {
    let b = document.querySelector("#mv .rc");
    if (b || !document.querySelector("#mv")) return b;
    const css = document.createElement("style");
    css.textContent = `
    #mv .rc{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);display:none;gap:16px;align-items:center;background:#101820e8;border:2px solid #ffffff44;border-radius:16px;padding:10px 18px;color:#fff}
    #mv .rc .s{text-align:center;font-size:14px;color:#c9d6e0}
    #mv .rc .g{position:relative;width:84px;height:84px;border-radius:50%;background:#263442;border:2px solid #6d8194;margin:0 auto 4px}
    #mv .rc .g:before,#mv .rc .g:after{content:"";position:absolute;background:#6d819477}
    #mv .rc .g:before{left:50%;top:6px;bottom:6px;width:2px;margin-left:-1px}
    #mv .rc .g:after{top:50%;left:6px;right:6px;height:2px;margin-top:-1px}
    #mv .rc i{position:absolute;z-index:1;left:50%;top:50%;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:#ffd23f;border:2px solid #111}
    #mv .rc .n{min-width:150px;text-align:center;font-size:21px;font-weight:700}
    #mv .rc .p{display:block;font-size:15px;font-weight:600;color:#ffd23f;margin-bottom:4px}
    #mv .rc .w{position:relative;height:18px;border-radius:9px;background:#263442;border:2px solid #6d8194;margin-top:8px}
    #mv .rc .w u{position:absolute;top:-3px;width:20px;height:20px;border-radius:50%;background:#ffd23f}`;
    document.head.append(css);
    b = document.createElement("div");
    b.className = "rc";
    b.innerHTML = `<div class="s"><div class="g"><i></i></div>왼쪽 스틱</div><div class="n"></div><div class="s"><div class="g"><i></i></div>오른쪽 스틱</div>`;
    document.querySelector("#mv").append(b);
    return b;
  };
  const draw = () => {
    const b = box();
    if (!b) return;
    b.style.display = shown ? "flex" : "none";
    if (!shown) return;
    const [l, r] = b.querySelectorAll("i");
    l.style.transform = `translate(${st.yaw * 30}px,${-st.throttle * 30}px)`;
    r.style.transform = `translate(${st.roll * 30}px,${-st.pitch * 30}px)`;
    const f = {
      "비행 모드 스위치": "mode",
      "짐벌 다이얼": "gimbal",
      "줌 스위치": "zoom",
      "열화상 스위치": "thermal",
      "살포 스위치": "spray",
    }[part];
    const html =
      `<span class="p">${part}</span>${note}` +
      (f
        ? `<div class="w"><u style="left:calc(${((aux[f] + 1) / 2) * 100}% - ${((aux[f] + 1) / 2) * 20}px)"></u></div>`
        : "");
    const n = b.querySelector(".n");
    if (n.innerHTML !== html) n.innerHTML = html;
  };
  window.__pad = {
    to: (x) => Object.assign(to, x),
    /** 바로 그 자리에 둔다(화면 밖에서 준비할 때) */
    put: (x) => Object.assign(st, Object.assign(to, x)),
    hover: (h) => {
      hover = h;
      h0 = null;
      vh = 0;
      sum = 0;
    },
    aux: (k, v) => (aux[k] = v),
    get: (k) => aux[k],
    press: (v) => (button = v),
    show: (p, n) => {
      shown = p !== null;
      part = p ?? "";
      note = n ?? "";
    },
  };
})();
