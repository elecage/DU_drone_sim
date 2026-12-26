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
  g.setTimeout = (f, ms, ...a) => st(f, (ms || 0) * K, ...a);
  const live = new Map();
  let next = 1e9;
  g.setInterval = (f, ms, ...a) => {
    const id = next++;
    const run = () => {
      live.set(id, st(run, (ms || 0) * K));
      f(...a);
    };
    live.set(id, st(run, (ms || 0) * K));
    return id;
  };
  const clear = (id) => {
    if (live.has(id)) {
      ct(live.get(id));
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
  };
  const ch = new BroadcastChannel("manual-video-clock");
  ch.onmessage = (e) => set(e.data);
  g.__setSlow = (k) => {
    set(k);
    ch.postMessage(k);
  };
  g.__realTimeout = st;
})();
