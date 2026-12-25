// 조립 작업대의 3D 화면 위에서 바로 하는 손작업: 플러그·선 끝을 집어 소켓에 꽂기, 나사·패드를 직접 누르기.
// 화면 위 단추는 3D 속 물건 자리에 겹쳐 놓은 투명한 단추라, 끌기뿐 아니라 누르고 누르기·키보드(Tab·Enter)로도 된다.
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { PreviewApi } from "./BuildPreview";
import type { HandEnd, HandsLive } from "../scene/connectors";

export interface StageCtxValue {
  /** 3D 화면을 감싼 칸(단추를 여기에 얹는다) */
  box: RefObject<HTMLDivElement | null>;
  api: MutableRefObject<PreviewApi | null>;
  /** 3D에 알리는 선 끝·손에 든 것 */
  hands: MutableRefObject<HandsLive | null>;
  /** Esc: 손에 든 것이 있으면 내려놓고 true */
  drop: MutableRefObject<(() => boolean) | null>;
}
export const StageCtx = createContext<StageCtxValue | null>(null);

export interface Spot {
  x: number;
  y: number;
  /** 물건의 화면 크기(px) — 모르면 0 */
  w: number;
  h: number;
}

/** 3D 속 자리들의 화면 위치(움직였을 때만 다시 그린다). 화면 밖 자리는 가장자리에 붙인다 */
export function useSpots(ids: string[]): Map<string, Spot> {
  const ctx = useContext(StageCtx);
  const [spots, setSpots] = useState<Map<string, Spot>>(new Map());
  const list = ids.join("|");
  useEffect(() => {
    if (!ctx) return;
    let raf = 0;
    let last = "";
    const want = list ? list.split("|") : [];
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = ctx.box.current;
      if (!el || !ctx.api.current) return;
      const W = el.clientWidth;
      const H = el.clientHeight;
      const m = new Map<string, Spot>();
      for (const p of ctx.api.current.project(want))
        m.set(p.id, {
          x: Math.max(16, Math.min(W - 16, p.x)),
          y: Math.max(16, Math.min(H - 16, p.y)),
          w: p.w ?? 0,
          h: p.h ?? 0,
        });
      const key = [...m].map(([id, s]) => `${id}:${s.x.toFixed(1)},${s.y.toFixed(1)},${s.w.toFixed(0)}`).join("|");
      if (key === last) return;
      last = key;
      setSpots(m);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [ctx, list]);
  return spots;
}

/** 3D 화면 위에 그린다 */
export function OnStage({ children }: { children: ReactNode }) {
  const ctx = useContext(StageCtx);
  return ctx?.box.current ? createPortal(children, ctx.box.current) : null;
}

/** 3D 속 자리 id에 붙여 그린다(자리를 모르면 화면 아래 가운데) */
export function AtSpot({ id, children }: { id: string; children: ReactNode }) {
  const s = useSpots([id]).get(id);
  return (
    <OnStage>
      <div className="wb-at" style={s ? { left: s.x, top: s.y } : { left: "50%", top: "70%" }}>
        {children}
      </div>
    </OnStage>
  );
}

const gripSize = (s: Spot | undefined): CSSProperties => {
  const w = Math.max(8, Math.min(26, s?.w || 22));
  return { width: w, marginLeft: -w / 2 };
};

/**
 * 플러그·선 끝을 손으로 옮기는 작업 하나.
 * 집기: 끌거나, 한 번 눌러 손에 든다. 놓기: 소켓 위에서 놓거나 소켓을 누른다. 빈 곳에 놓으면 뽑힌 채 둔다.
 */
export function Hands({
  step,
  ends,
  name,
  targets,
  targetName,
  fits,
  put,
  flip,
  hint,
}: {
  step: string;
  ends: HandEnd[];
  /** 선 끝 이름(읽어 주기·이름표) */
  name: (end: string) => string;
  /** 꽂아 볼 수 있는 소켓·패드 id */
  targets: string[];
  targetName: (slot: string) => string;
  /** 들어가지 않으면 그 까닭 */
  fits?: (end: string, slot: string) => string | null;
  /** 꽂기(null = 뽑아서 내려놓기) */
  put: (end: string, slot: string | null) => void;
  /** 뒤집어 꽂을 수 있는 커넥터(3핀 서보)·콘덴서 */
  flip?: { label: (end: string) => string; can: (end: string) => boolean; turn: (end: string) => void };
  hint: boolean;
}) {
  const ctx = useContext(StageCtx);
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const at = useRef({ x: 0, y: 0 });
  const down = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const spots = useSpots([...ends.map((e) => `end:${step}/${e.id}`), ...targets]);

  const seated = (slot: string) => ends.find((e) => e.seat === slot);
  /** 화면 점에서 가장 가까운 소켓(살짝 빗나가도 된다) */
  const near = (x: number, y: number) => {
    let best: string | null = null;
    let bd = 12;
    for (const t of targets) {
      const s = spots.get(t);
      if (!s) continue;
      const d = Math.hypot(Math.max(0, Math.abs(x - s.x) - s.w / 2), Math.max(0, Math.abs(y - s.y) - s.h / 2));
      // 안에 든 자리가 여럿이면 가운데가 가까운 것
      const k = d + Math.hypot(x - s.x, y - s.y) * 0.05;
      if (k < bd) {
        bd = k;
        best = t;
      }
    }
    return best;
  };
  const rel = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = ctx!.box.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const place = (end: string, slot: string) => {
    const no = fits?.(end, slot) ?? null;
    setOver(null);
    if (no) {
      // 들어가지 않으면 손에 든 채로
      setSaid({ text: `✗ ${no}`, bad: true });
      if (down.current?.moved) setHeld(null);
      return;
    }
    put(end, slot);
    setHeld(null);
    setSaid({ text: `✓ 딸깍 — ${name(end)} → ${targetName(slot)}`, bad: false });
  };
  // 3D에 알린다(렌더마다: 꽂은 곳·든 것이 바뀌면)
  const local = useRef({ step, ends, held, over, fits });
  local.current = { step, ends, held, over, fits };
  useEffect(() => {
    if (!ctx) return;
    const l = local.current;
    const okOver = l.held && l.over && !l.fits?.(l.held, l.over) ? l.over : null;
    ctx.hands.current = {
      step: l.step,
      ends: l.ends,
      held: l.held ? { id: l.held, x: at.current.x, y: at.current.y, over: okOver } : null,
    };
  });
  useEffect(() => {
    if (!ctx) return;
    const hands = ctx.hands;
    return () => {
      hands.current = null;
    };
  }, [ctx]);
  useEffect(() => {
    if (!ctx) return;
    const d = ctx.drop;
    d.current = () => {
      if (!held) return false;
      setHeld(null);
      setOver(null);
      return true;
    };
    return () => {
      d.current = null;
    };
  }, [ctx, held]);

  const take = (id: string, x?: number, y?: number) => {
    const s = spots.get(`end:${step}/${id}`);
    at.current = { x: x ?? s?.x ?? 0, y: y ?? s?.y ?? 0 };
    setHeld(id);
    setSaid(null);
  };
  const act = useRef({ near, place, put, rel });
  act.current = { near, place, put, rel };
  useEffect(() => {
    if (!held || !ctx) return;
    const move = (e: PointerEvent) => {
      const [px, py] = act.current.rel(e);
      const p = { x: px, y: py };
      at.current = p;
      if (down.current && Math.hypot(p.x - down.current.x, p.y - down.current.y) > 5) down.current.moved = true;
      const h = ctx.hands.current?.held;
      if (h) {
        h.x = p.x;
        h.y = p.y;
      }
      setOver(act.current.near(p.x, p.y));
    };
    const up = (e: PointerEvent) => {
      const d = down.current;
      if (!d) return;
      if (d.moved) {
        const t = act.current.near(...act.current.rel(e));
        if (t) act.current.place(held, t);
        else {
          act.current.put(held, null);
          setHeld(null);
          setOver(null);
        }
      }
      down.current = null;
    };
    const cancel = () => {
      down.current = null;
      setHeld(null);
      setOver(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [held, ctx]);

  const label = over ?? null;
  const ls = label ? spots.get(label) : null;
  return (
    <OnStage>
      <div className="wb-hands">
        {targets.map((t) => {
          const s = spots.get(t);
          if (!s) return null;
          const w = Math.max(18, s.w);
          const h = Math.max(18, s.h);
          return (
            <button
              key={t}
              className={`wb-sock ${held ? "live" : ""} ${over === t ? "over" : ""} ${hint ? "hint" : ""}`}
              data-socket={t}
              aria-label={`${targetName(t)}${seated(t) ? ` — ${name(seated(t)!.id)} 꽂힘` : ""}`}
              style={{ left: s.x - w / 2, top: s.y - h / 2, width: w, height: h }}
              tabIndex={held ? 0 : -1}
              // 좁은 헤더 칸은 서로 겹친다: 가운데가 가장 가까운 칸으로
              onPointerMove={(ev) => !held && setOver(near(...rel(ev)))}
              onPointerLeave={() => setOver(null)}
              onClick={(ev) => {
                if (held) place(held, (ev.detail && near(...rel(ev))) || t);
                else if (!seated(t)) setSaid({ text: `${targetName(t)} — 먼저 꽂을 선 끝을 집으세요`, bad: false });
              }}
            />
          );
        })}
        {ends.map((e) => {
          const s = spots.get(`end:${step}/${e.id}`);
          if (!s) return null;
          const on = held === e.id;
          return (
            <button
              key={e.id}
              className={`wb-grip ${on ? "on" : ""} ${e.seat ? "in" : ""}`}
              data-end={e.id}
              aria-label={name(e.id)}
              aria-pressed={on}
              style={{
                left: s.x,
                top: s.y,
                pointerEvents: held ? "none" : undefined,
                // 꽂힌 플러그는 이웃 칸을 덮지 않게 소켓만큼만
                ...(e.seat ? gripSize(spots.get(e.seat)) : {}),
              }}
              onPointerDown={(ev) => {
                ev.preventDefault();
                (ev.currentTarget as HTMLElement).focus({ preventScroll: true });
                const [x, y] = rel(ev);
                down.current = { x, y, moved: false };
                take(e.id, x, y);
              }}
              // 키보드·보조기기로 누름(포인터로 누른 것은 위에서 이미 집었다)
              onClick={(ev) => ev.detail === 0 && (on ? setHeld(null) : take(e.id))}
            />
          );
        })}
        {flip &&
          ends.map((e) => {
            const s = spots.get(`end:${step}/${e.id}`);
            if (!s || held || !flip.can(e.id)) return null;
            return (
              <button
                key={`f${e.id}`}
                className="wb-flip"
                style={{ left: s.x + 18, top: s.y - 26 }}
                aria-label={flip.label(e.id)}
                title={flip.label(e.id)}
                onClick={() => flip.turn(e.id)}
              >
                ⇅
              </button>
            );
          })}
        {/* 연습 모드: 아직 꽂지 않은 끝 이름표 */}
        {hint &&
          !held &&
          ends
            .filter((e) => !e.seat)
            .map((e, i, rest) => {
              const s = spots.get(`end:${step}/${e.id}`);
              // 끝이 다닥다닥 붙어 있으면 이름표를 층층이 내려 겹치지 않게
              const near = rest.slice(0, i).filter((o) => {
                const q = spots.get(`end:${step}/${o.id}`);
                return s && q && Math.abs(q.x - s.x) < 90 && Math.abs(q.y - s.y) < 18;
              }).length;
              return s ? (
                <span
                  key={`n${e.id}`}
                  className="wb-endname"
                  style={{ left: s.x, top: s.y + 16 + near * 18 }}
                  aria-hidden
                >
                  {name(e.id)}
                </span>
              ) : null;
            })}
        {label && ls && (
          <span className="wb-socklabel" style={{ left: ls.x, top: ls.y - Math.max(9, ls.h / 2) - 4 }} aria-hidden>
            {targetName(label)}
          </span>
        )}
        <div className={`wb-handsay small ${said?.bad ? "warn" : said ? "ok" : ""}`} role="status">
          {said?.text ??
            (held
              ? `✋ ${name(held)} — 꽂을 자리에 놓으세요(빈 곳에 놓으면 내려놓기)`
              : ends.some((e) => !e.seat)
                ? "✋ 플러그·선 끝을 잡아 끌어다 꽂으세요"
                : "모두 꽂았습니다 — 다시 끌면 뽑을 수 있습니다")}
        </div>
      </div>
    </OnStage>
  );
}
