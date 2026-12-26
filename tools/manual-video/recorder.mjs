// 매뉴얼 동영상 녹화기: 대본(scripts/*.mjs)을 따라 실제 앱을 조작하며 화면과 자막 시간표를 남긴다.
// 영상 시간 1초 = 실제 SLOW초. 빨리 감는 구간(n배속)은 시계를 SLOW/n배만 늦춘다.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(HERE, "../../web/package.json"))(
  "playwright",
);
export const W = 1440;
export const H = 741; // 아래 자막 띠(92px)를 더해 1920×1080이 된다
const DPR = 4 / 3;

/** 조종기 편: 앱의 조종기 창에서 스위치·다이얼을 배정해 둔 상태(축 번호는 pad.js와 같다) */
const ax = (index) => ({ kind: "axis", index, invert: false });
const RC_STORAGE = {
  "du-drone-sim.gamepad-aux.skydroid": JSON.stringify({
    mode: ax(4),
    gimbal: ax(5),
    zoom: ax(6),
    thermal: ax(7),
    spray: ax(8),
    report: { kind: "button", index: 0 },
  }),
};
/** 키마다 스틱을 어디로 미는지. 키보드 "보통" 감도와 같은 빠르기가 되는 만큼만 민다 */
const STICK = {
  KeyW: { throttle: 0.48 },
  KeyS: { throttle: -0.48 },
  KeyA: { yaw: -0.37 },
  KeyD: { yaw: 0.37 },
  ArrowUp: { pitch: 0.27 },
  ArrowDown: { pitch: -0.27 },
  ArrowLeft: { roll: -0.27 },
  ArrowRight: { roll: 0.27 },
};

/** 읽는 데 걸리는 시간(초): 만들어 둔 음성이 있으면 그 길이, 없으면 글자 수로 어림 */
function readTime(text, voices) {
  if (Object.keys(voices).length && !voices[text])
    throw new Error(`음성이 없는 문장(voice.py를 다시 돌리세요): ${text}`);
  return (
    voices[text]?.seconds ??
    Math.max(2, text.replace(/\s/g, "").length * 0.155 + 0.6)
  );
}

export async function record(
  script,
  {
    out,
    slow = 6,
    url = "http://localhost:4180/",
    dry = false,
    voices = {},
    rc = false,
  },
) {
  const SLOW = dry ? 1 : slow;
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, "f"), { recursive: true });
  const src = (f) => fs.readFileSync(path.join(HERE, f), "utf8");
  const browser = await chromium.launch({
    args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: DPR,
  });
  await ctx.route(/worker-.*\.js/, async (r) => {
    const x = await r.fetch();
    await r.fulfill({ response: x, body: src("clock.js") + (await x.text()) });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60_000);
  await page.addInitScript(src("clock.js"));
  await page.addInitScript(src("overlay.js"));
  if (rc) await page.addInitScript(src("pad.js"));
  await page.addInitScript(
    (ls) => {
      window.__defect = "none";
      if (sessionStorage.getItem("mv")) return;
      sessionStorage.setItem("mv", "1");
      sessionStorage.setItem("du-drone-sim.splash", "1");
      for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v);
    },
    { ...script.storage, ...(rc ? RC_STORAGE : {}) },
  );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Animation.enable");

  const real = () => Date.now() / 1000;
  const sleepReal = (s) =>
    new Promise((r) => setTimeout(r, Math.max(0, s) * 1000));
  // 켜 둔 동안만 영상에 들어간다: [실제 시작, 실제 끝, 영상 시작]
  const spans = [];
  let on = null;
  let done = 0;
  const outNow = () => done + (on === null ? 0 : (real() - on) / SLOW);
  const frames = [];
  const cues = [];
  let speed = 1;
  const setClock = async (n) => {
    const k = Math.max(1, (on === null ? 1 : SLOW) / n);
    await page.evaluate((k) => window.__setSlow(k), k);
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 / k });
  };
  if (!dry) {
    let n = 0;
    cdp.on("Page.screencastFrame", (e) => {
      void cdp
        .send("Page.screencastFrameAck", { sessionId: e.sessionId })
        .catch(() => {});
      const t = e.metadata.timestamp;
      frames.idle = e.data; // 끊었다 이을 때 첫 장면으로 쓸 마지막 화면
      if (on === null || t < on) return;
      const f = `f/${String(n++).padStart(6, "0")}.jpg`;
      fs.writeFileSync(path.join(out, f), Buffer.from(e.data, "base64"));
      frames.push([done + (t - on) / SLOW, f]);
    });
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 90,
      maxWidth: 1920,
      maxHeight: 1080,
    });
  }
  let shots = 0;
  const api = {
    page,
    dry,
    rc,
    /** 키보드 편과 조종기 편에서 다르게 하는 말 */
    tx: (keyboard, controller) => (rc ? controller : keyboard),
    /** 여기부터 영상에 넣는다 */
    async roll() {
      if (on !== null) return;
      on = real();
      if (!dry && frames.idle) {
        const f = `f/roll${spans.length}.jpg`;
        fs.writeFileSync(path.join(out, f), Buffer.from(frames.idle, "base64"));
        frames.push([done, f]);
      }
      await setClock(speed);
    },
    /** 여기부터는 영상에 넣지 않는다(불러오기·긴 이동) */
    async cut() {
      if (on === null) return;
      const t = real();
      spans.push([on, t, done]);
      done += (t - on) / SLOW;
      on = null;
      await setClock(1);
    },
    /** n배속으로 보여 준다(1 = 원래 속도) */
    async fast(n) {
      speed = n;
      await page.evaluate((n) => window.__mv.fast(n), n);
      await setClock(n);
    },
    /** 영상 시간으로 s초 기다린다 */
    wait: (s) => sleepReal(s * (on === null ? 1 : SLOW)),
    /** 자막·음성 한 마디. 함께 할 동작을 주면 말하는 동안 하고, 말이 끝나고 동작도 끝나야 넘어간다 */
    async say(text, act) {
      const len = readTime(text, voices);
      const cue = { at: outNow(), len, text };
      cues.push(cue);
      const end = real() + (len + 0.35) * SLOW;
      if (act) await act();
      if (dry) {
        const f = path.join(out, `shot${String(shots++).padStart(2, "0")}.jpg`);
        await page.screenshot({ path: f, type: "jpeg", quality: 80 });
        fs.writeFileSync(f + ".txt", text);
      }
      await sleepReal(dry ? Math.min(0.3, end - real()) : end - real());
      cue.end = outNow();
      if (await page.getByText("💥 추락").count())
        throw new Error(`연습 비행이 추락함: ${text}`);
    },
    async at(l) {
      await l.scrollIntoViewIfNeeded().catch(() => {});
      let b = await l.boundingBox();
      for (let i = 0; i < 20; i++) {
        await sleepReal(0.15);
        const c = await l.boundingBox();
        if (b && c && Math.hypot(c.x - b.x, c.y - b.y) < 0.5) return c;
        b = c;
      }
      return b;
    },
    pos: { x: W / 2, y: H / 2 },
    async moveTo(x, y, s = 0.55) {
      const a = { ...api.pos };
      const n = dry ? 2 : 14;
      const t0 = real();
      for (let i = 1; i <= n; i++) {
        const u = i / n;
        const e = u * u * (3 - 2 * u);
        await page.mouse.move(a.x + (x - a.x) * e, a.y + (y - a.y) * e);
        if (!dry) await sleepReal(t0 + u * s * SLOW - real());
      }
      api.pos = { x, y };
    },
    /** 마우스를 옮겨 누른다 */
    async click(l, hold = 0.12) {
      const b = await api.at(l);
      await page.evaluate(() => window.__mv.cursor(true));
      await api.moveTo(b.x + b.width / 2, b.y + b.height / 2);
      await api.wait(0.15);
      await page.mouse.down();
      await api.wait(hold);
      await page.mouse.up();
      await api.wait(0.25);
    },
    /** 끌어다 놓기: 놓을 자리는 집어 든 뒤에야 나타날 수 있어, 집어서 조금 움직인 다음 찾는다 */
    async drag(from, to) {
      const a = await api.at(from);
      await page.evaluate(() => window.__mv.cursor(true));
      await api.moveTo(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await api.wait(0.2);
      await api.moveTo(a.x + a.width / 2 + 30, a.y + a.height / 2 - 12, 0.2);
      await to.waitFor();
      const c = await api.at(to);
      await api.moveTo(c.x + c.width / 2, c.y + c.height / 2, 0.9);
      await api.wait(0.15);
      await page.mouse.up();
      await api.wait(0.25);
    },
    /** 테두리로 가리킨다(없으면 지운다) */
    async ring(l) {
      if (l) await l.evaluate((el) => window.__mv.track(el));
      else await page.evaluate(() => window.__mv.track(null));
    },
    /** 테두리로 가리키며 말한다 */
    async point(l, text) {
      await api.ring(l);
      await api.say(text);
      await api.ring(null);
    },
    /** 키를 s초 누른다(화면에 키 이름을 보인다). 시간은 시뮬레이터 시간. 조종기 편에서는 같은 일을 스틱·스위치로 한다 */
    async key(code, label, s = 0.12, note = "") {
      if (rc) return api.stick(code, s, note);
      await page.evaluate(([a, b]) => window.__mv.keys(a, b), [[label], note]);
      await page.keyboard.down(code);
      await api.wait(s);
      await page.keyboard.up(code);
      await api.wait(0.35);
      await page.evaluate(() => window.__mv.keys());
    },
    /** 앞으로 미는 스틱을 놓지 않고 다른 조작을 할 때: 누르기·떼기 */
    async forward(on, note = "") {
      if (rc) {
        await api.pad("to", { pitch: on ? STICK.ArrowUp.pitch : 0 });
        await api.pad("show", on ? "오른쪽 스틱" : null, note);
      } else {
        await page.keyboard[on ? "down" : "up"]("ArrowUp");
        await page.evaluate(
          ([k, t]) => window.__mv.keys(k, t),
          on ? [["↑"], note] : [[], ""],
        );
      }
    },
    pad: (f, ...a) => page.evaluate(([f, a]) => window.__pad[f](...a), [f, a]),
    async stick(code, s, note) {
      const aux = async (name, k, v) => {
        await api.pad("show", name, note);
        await api.wait(0.4);
        await api.pad("aux", k, v);
      };
      const get = (k) => api.pad("get", k);
      if (code === "KeyE") {
        // 시동: 두 스틱을 아래 안쪽으로 0.5초
        await api.pad("show", "두 스틱", note);
        await api.pad("to", { throttle: -1, yaw: 1, pitch: -1, roll: -1 });
        await api.wait(1);
        // 화면이 느리면 0.5초를 늦게 알아본다: 시동이 걸릴 때까지 유지한다
        await api.until(
          () => page.getByText("시동 켜짐").first().isVisible(),
          60,
        );
        await api.pad("to", {
          throttle: script.id === "fpv" ? -1 : 0,
          yaw: 0,
          pitch: 0,
          roll: 0,
        });
        await api.wait(0.4);
      } else if (code === "KeyG") {
        await aux("비행 모드 스위치", "mode", -(await get("mode")));
        await api.wait(0.6);
      } else if (code === "KeyZ") {
        const z = await get("zoom");
        await aux("줌 스위치", "zoom", z >= 1 ? -1 : z + 1);
        await api.wait(0.6);
      } else if (code === "KeyI" || code === "KeyK") {
        const g = await get("gimbal");
        const step = code === "KeyK" ? 0.06 : -0.06;
        await api.pad("show", "짐벌 다이얼", note);
        for (let i = 1; i <= 8; i++) {
          await api.pad("aux", "gimbal", g + step * i);
          await api.wait(s / 8);
        }
        await api.wait(0.3);
      } else if (code === "KeyF" && script.id === "spray") {
        await aux("살포 스위치", "spray", -(await get("spray")));
        await api.wait(0.4);
      } else if (code === "KeyF") {
        await api.pad("show", "발견 보고 버튼", note);
        await api.pad("press", true);
        await api.wait(0.3);
        await api.pad("press", false);
      } else {
        const d = STICK[code];
        if (!d) throw new Error("조종기로 할 수 없는 조작: " + code);
        const left = "throttle" in d || "yaw" in d;
        await api.pad("show", left ? "왼쪽 스틱" : "오른쪽 스틱", note);
        await api.pad("to", d);
        await api.wait(s);
        await api.pad(
          "to",
          Object.fromEntries(Object.keys(d).map((k) => [k, 0])),
        );
        await api.wait(0.35);
      }
      await api.pad("show", null);
    },
    /** 열화상을 켠다: 키보드 편은 화면 단추, 조종기 편은 스위치 */
    async thermal() {
      if (!rc) return api.click(api.btn("🌡 열화상"));
      await api.pad("show", "열화상 스위치", "켜기");
      await api.wait(0.4);
      await api.pad("aux", "thermal", 1);
      await api.wait(0.8);
      await api.pad("show", null);
    },
    cursor: (v) => page.evaluate((v) => window.__mv.cursor(v), v),
    btn: (name, exact = false) => page.getByRole("button", { name, exact }),
    dlg: (name) => page.getByRole("dialog", { name }),
    /** 과정 고르기 창에서 고르고, 처음 뜨는 창을 닫는다 */
    async pick(name) {
      await api
        .dlg("교육 과정 고르기")
        .getByRole("button", { name: `${name} 시작` })
        .click();
      await sleepReal(5);
    },
    async week(title) {
      await api.click(api.btn("📚 회차별 과정"));
      await api.click(page.locator(".cur-weeks button", { hasText: title }));
    },
    /** 조건이 될 때까지(실제 s초까지) */
    async until(f, s = 240) {
      const t = real() + s;
      while (real() < t) {
        if (await f().catch(() => false)) return true;
        await sleepReal(0.4);
      }
      throw new Error("기다린 화면이 나오지 않음: " + f);
    },
    text: async (sel) =>
      (
        (await page.locator(sel).first().textContent({ timeout: 3000 })) ?? ""
      ).replace(/\s+/g, " "),
  };
  let fail = null;
  try {
    await page.goto(url);
    await api.dlg("교육 과정 고르기").waitFor();
    await sleepReal(3);
    // FPV는 스로틀이 곧 추력이라 맨 아래에서 시작한다
    if (rc && script.id === "fpv") await api.pad("put", { throttle: -1 });
    await script.run(api);
  } catch (e) {
    fail = e;
    await page
      .screenshot({ path: path.join(out, "fail.jpg"), type: "jpeg" })
      .catch(() => {});
  }
  await api.cut().catch(() => {});
  if (!dry) await cdp.send("Page.stopScreencast").catch(() => {});
  await browser.close();
  fs.writeFileSync(
    path.join(out, "timeline.json"),
    JSON.stringify(
      {
        id: script.id + (rc ? "-rc" : ""),
        title: script.title,
        subtitle: script.subtitle + (rc ? " · 조종기 편" : ""),
        total: done,
        cues,
        frames: [...frames],
        errors,
      },
      null,
      1,
    ),
  );
  if (fail) throw fail;
  return {
    seconds: Math.round(done),
    cues: cues.length,
    frames: frames.length,
    errors,
  };
}
