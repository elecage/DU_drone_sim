// 화면과 시뮬레이터 작업자의 시계를 함께 K배 느리게 한다. 느리게 돌며 찍은 화면을 되감으면 GPU 없이도 부드럽다.
// K는 BroadcastChannel로 도중에 바꾼다(빨리 감는 구간은 덜 느리게).
(() => {
  const g = self;
  let K = 1;
  const p = performance;
  const realNow = p.now.bind(p);
  const RealDate = Date;
  let r0 = realNow();
  let v0 = r0;
  const d0 = RealDate.now() - r0;
  const now = () => v0 + (realNow() - r0) / K;
  p.now = now;
  g.Date = class extends RealDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(Math.round(d0 + now()));
    }
    static now() {
      return Math.round(d0 + now());
    }
  };
  const st = g.setTimeout.bind(g);
  const ct = g.clearTimeout.bind(g);
  // 기다리는 타이머: 느린 시계로 언제 울릴지 적어 두고, 배속이 바뀌면 다시 맞춘다
  const live = new Map();
  let next = 1e9;
  const arm = (id, t) => {
    t.h = st(
      () => {
        if (t.every === null) live.delete(id);
        else {
          t.due = now() + t.every;
          arm(id, t);
        }
        t.f(...t.a);
      },
      Math.max(0, t.due - now()) * K,
    );
  };
  const add = (f, ms, a, repeat) => {
    const id = next++;
    const d = Number(ms) || 0;
    const t = { f, a, due: now() + d, every: repeat ? d : null };
    live.set(id, t);
    arm(id, t);
    return id;
  };
  g.setTimeout = (f, ms, ...a) => add(f, ms, a, false);
  g.setInterval = (f, ms, ...a) => add(f, ms, a, true);
  const clear = (id) => {
    const t = live.get(id);
    if (t) {
      ct(t.h);
      live.delete(id);
    } else ct(id);
  };
  g.clearInterval = clear;
  g.clearTimeout = clear;
  if (g.requestAnimationFrame) {
    const raf = g.requestAnimationFrame.bind(g);
    g.requestAnimationFrame = (f) => raf(() => f(now()));
  }
  const set = (k) => {
    v0 = now();
    r0 = realNow();
    K = k;
    for (const [id, t] of live) {
      ct(t.h);
      arm(id, t);
    }
  };
  const ch = new BroadcastChannel("manual-video-clock");
  ch.onmessage = (e) => set(e.data);
  g.__setSlow = (k) => {
    set(k);
    ch.postMessage(k);
  };
  g.__realTimeout = st;
})();
