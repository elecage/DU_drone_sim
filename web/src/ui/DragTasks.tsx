// 조립 작업대의 손으로 하는 작업(끌어서): 비행제어기 돌려 달기, UART 선 끝을 패드에 꽂기,
// 배터리 선(빨강·검정)과 콘덴서를 + · − 패드에 대기. 버튼으로 고르는 대신 실제처럼 끌어서 맞춘다.
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import type { StepLive } from "../scene/builtdrone";
import type { Fault } from "../build/assembly";

export type Done = (r: { faults: Fault[]; notes: string[] }) => void;

/** 3D 미리보기에 이 단계 상태를 알린다(단계가 바뀌면 비운다) */
export function useStepLive(step: MutableRefObject<StepLive | null>, v: StepLive) {
  const key = JSON.stringify(v);
  useEffect(() => {
    step.current = JSON.parse(key) as StepLive;
  }, [step, key]);
  useEffect(
    () => () => {
      step.current = null;
    },
    [step],
  );
}

/** 화면 좌표 → SVG 좌표 */
function svgPoint(svg: SVGSVGElement | null, x: number, y: number) {
  const m = svg?.getScreenCTM();
  if (!svg || !m) return { x: 0, y: 0 };
  const p = new DOMPoint(x, y).matrixTransform(m.inverse());
  return { x: p.x, y: p.y };
}

/** 끄는 동안 포인터를 따라가고, 놓으면 onUp */
function useDrag<T>(
  svg: MutableRefObject<SVGSVGElement | null>,
  onMove: (who: T, p: { x: number; y: number }) => void,
  onUp: (who: T, p: { x: number; y: number }) => void,
) {
  const [who, setWho] = useState<T | null>(null);
  const cb = useRef({ onMove, onUp });
  cb.current = { onMove, onUp };
  useEffect(() => {
    if (who === null) return;
    const move = (e: PointerEvent) => cb.current.onMove(who, svgPoint(svg.current, e.clientX, e.clientY));
    const up = (e: PointerEvent) => {
      cb.current.onUp(who, svgPoint(svg.current, e.clientX, e.clientY));
      setWho(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [who, svg]);
  return {
    dragging: who,
    start: (w: T) => (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setWho(w);
    },
  };
}

/** 비행제어기 방향: 보드를 잡고 돌려(90° 단위로 맞물림) 화살표를 기체 앞으로 */
export function OrientTask({ done, step }: { done: Done; step: MutableRefObject<StepLive | null> }) {
  // 처음에는 엉뚱한 방향으로 놓여 있다(배선 때문에 돌려 둔 보드)
  const [deg, setDeg] = useState(() => [90, 180, 270][Math.floor(Math.random() * 3)]);
  const [free, setFree] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const shown = free ?? deg;
  useStepLive(step, { kind: "orient", deg: (((Math.round(shown / 90) * 90) % 360) + 360) % 360 });
  const angleOf = (p: { x: number; y: number }) => ((Math.atan2(p.x, -p.y) * 180) / Math.PI + 360) % 360;
  const grabAt = useRef(0);
  const { start } = useDrag<"fc">(
    svg,
    (_, p) => setFree((deg + angleOf(p) - grabAt.current + 720) % 360),
    (_, p) => {
      const a = (deg + angleOf(p) - grabAt.current + 720) % 360;
      setDeg((Math.round(a / 90) * 90) % 360);
      setFree(null);
    },
  );
  return (
    <div className="wb-task">
      <div className="small muted">보드를 잡고 돌려 화살표를 맞추세요(90°씩 맞물림)</div>
      <svg
        ref={svg}
        viewBox="-70 -70 140 140"
        className="wb-drag wb-orient"
        tabIndex={0}
        aria-label={`비행제어기 방향 ${deg}도 — 화살표 키로도 돌립니다`}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setDeg((d) => (d + 270) % 360);
          if (e.key === "ArrowRight") setDeg((d) => (d + 90) % 360);
        }}
      >
        {/* 위에서 본 프레임: 앞쪽에 카메라 */}
        <g stroke="#2b2d31" strokeWidth="9" strokeLinecap="round">
          <line x1="-58" y1="-58" x2="58" y2="58" />
          <line x1="58" y1="-58" x2="-58" y2="58" />
        </g>
        <rect x="-10" y="-68" width="20" height="12" rx="2" fill="#1a1a1a" stroke="#666" />
        <circle cx="0" cy="-62" r="4" fill="#0a1330" />
        <text x="0" y="-48" fontSize="8" fill="#9fc" textAnchor="middle">
          카메라(앞)
        </text>
        <g
          transform={`rotate(${shown})`}
          style={{ cursor: "grab" }}
          onPointerDown={(e) => {
            grabAt.current = angleOf(svgPoint(svg.current, e.clientX, e.clientY));
            start("fc")(e);
          }}
        >
          <rect x="-30" y="-30" width="60" height="60" rx="4" fill="#151515" stroke="#777" />
          {[-24, 24].map((x) => [-24, 24].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="3" fill="#d9b44a" />))}
          <path d="M0,-22 L10,0 L3,0 L3,20 L-3,20 L-3,0 L-10,0 Z" fill="#e8762b" />
        </g>
      </svg>
      <button
        className="on"
        disabled={free !== null}
        onClick={() => done({ faults: deg ? [{ kind: "fc_yaw", deg }] : [], notes: [] })}
      >
        이 방향으로 고정
      </button>
    </div>
  );
}

/** UART 배선: 장치 핀에서 나온 선 끝을 비행제어기 패드에 끌어다 꽂는다(핀 순서가 서로 다르다) */
const DEV_PINS = ["GND", "5V", "TX", "RX"] as const;
const FC_PADS = ["5V", "GND", "TX", "RX"] as const;
const FC_LABEL: Record<string, string> = { "5V": "5V", GND: "G", TX: "TX2", RX: "RX2" };
const WIRE_COLOR: Record<string, string> = { GND: "#151515", "5V": "#c8201e", TX: "#f1c40f", RX: "#f2f2f2" };

export function WireTask({
  device,
  done,
  step,
}: {
  device: string;
  done: Done;
  step: MutableRefObject<StepLive | null>;
}) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const [ends, setEnds] = useState<Record<string, { x: number; y: number }>>({});
  const [sel, setSel] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  useStepLive(step, { kind: "wire", device, links });
  const pinAt = (k: number) => ({ x: 86, y: 40 + k * 32 });
  const padAt = (k: number) => ({ x: 222, y: 40 + k * 32 });
  const restAt = (k: number) => ({ x: 112, y: 46 + k * 32 });
  const endOf = (p: string, k: number) => {
    const to = links[p];
    if (to) return padAt(FC_PADS.indexOf(to as (typeof FC_PADS)[number]));
    return ends[p] ?? restAt(k);
  };
  const connect = (pin: string, pad: string | null, at?: { x: number; y: number }) => {
    setLinks((l) => {
      const n = { ...l };
      // 한 패드에는 선 하나
      for (const [k, v] of Object.entries(n)) if (v === pad) delete n[k];
      if (pad) n[pin] = pad;
      else delete n[pin];
      return n;
    });
    if (at) setEnds((e) => ({ ...e, [pin]: at }));
    setSel(null);
  };
  const { dragging, start } = useDrag<string>(
    svg,
    (pin, p) => {
      setLinks((l) => {
        if (!l[pin]) return l;
        const n = { ...l };
        delete n[pin];
        return n;
      });
      setEnds((e) => ({ ...e, [pin]: p }));
    },
    (pin, p) => {
      const k = FC_PADS.findIndex((_, i) => Math.hypot(padAt(i).x - p.x, padAt(i).y - p.y) < 16);
      connect(pin, k >= 0 ? FC_PADS[k] : null, p);
    },
  );
  const complete = DEV_PINS.every((p) => links[p]);
  const check = () => {
    const faults: Fault[] = [];
    const notes: string[] = [];
    if (links.TX === "TX" || links.RX === "RX") faults.push({ kind: "rx_swap" });
    if (links["5V"] !== "5V" || links.GND !== "GND") {
      faults.push({ kind: "polarity" });
      notes.push("전원(5V)과 접지(GND)를 바꿔 이으면 장치가 탑니다");
    }
    done({ faults, notes });
  };
  return (
    <div className="wb-task">
      <div className="small muted">{device}의 선 끝을 끌어 비행제어기 UART 패드에 꽂으세요</div>
      <svg ref={svg} viewBox="0 0 300 170" className="wb-drag" aria-label={`${device} 배선`}>
        <rect x="20" y="20" width="66" height="130" rx="5" fill="#1d1d6b" stroke="#0b0b33" />
        <text x="53" y="16" fontSize="10" fill="#ddd" textAnchor="middle">
          {device}
        </text>
        <rect x="222" y="20" width="62" height="130" rx="5" fill="#151515" stroke="#666" />
        <text x="253" y="16" fontSize="10" fill="#ddd" textAnchor="middle">
          비행제어기
        </text>
        {DEV_PINS.map((p, k) => (
          <g key={p}>
            <rect x={pinAt(k).x - 8} y={pinAt(k).y - 5} width="8" height="10" fill="#d9b44a" />
            <text x={pinAt(k).x - 12} y={pinAt(k).y + 4} fontSize="9" fill="#eee" textAnchor="end">
              {p}
            </text>
          </g>
        ))}
        {FC_PADS.map((p, k) => (
          <g key={p} onClick={() => sel && connect(sel, p)} style={{ cursor: sel ? "pointer" : "default" }}>
            <rect
              x={padAt(k).x}
              y={padAt(k).y - 6}
              width="12"
              height="12"
              fill="#d9b44a"
              stroke={sel ? "#ffd36b" : "none"}
              aria-label={`비행제어기 ${FC_LABEL[p]} 패드`}
            />
            <text x={padAt(k).x + 16} y={padAt(k).y + 4} fontSize="9" fill="#eee">
              {FC_LABEL[p]}
            </text>
          </g>
        ))}
        {DEV_PINS.map((p, k) => {
          const a = pinAt(k);
          const b = endOf(p, k);
          return (
            <g key={p}>
              <path
                d={`M${a.x},${a.y} C${a.x + 40},${a.y} ${b.x - 40},${b.y} ${b.x},${b.y}`}
                stroke={WIRE_COLOR[p]}
                strokeWidth="3.5"
                fill="none"
                opacity={dragging === p ? 0.8 : 1}
              />
              <circle
                cx={b.x}
                cy={b.y}
                r="7"
                fill={WIRE_COLOR[p]}
                stroke={sel === p ? "#ffd36b" : "#777"}
                strokeWidth="2"
                style={{ cursor: "grab" }}
                aria-label={`${device} ${p} 선 끝`}
                onPointerDown={start(p)}
                onClick={() => setSel(p)}
              />
            </g>
          );
        })}
      </svg>
      <button className="on" disabled={!complete} onClick={check}>
        배선 끝
      </button>
    </div>
  );
}

/** 배터리 선 극성: 빨강·검정 선 끝과 콘덴서를 + · − 패드에 대고 납땜 */
export function PolarityTask({ done, step }: { done: Done; step: MutableRefObject<StepLive | null> }) {
  // 보드마다 + · − 패드 순서가 다르다
  const [plusLeft] = useState(() => Math.random() < 0.5);
  const pads = plusLeft ? (["+", "-"] as const) : (["-", "+"] as const);
  const padX = (s: "+" | "-") => (pads[0] === s ? 170 : 230);
  const [red, setRed] = useState<"+" | "-" | null>(null);
  const [blk, setBlk] = useState<"+" | "-" | null>(null);
  const [cap, setCap] = useState<"+" | "-" | null>(null);
  // 콘덴서: 띠(−) 쪽이 왼쪽/오른쪽, 놓인 자리
  const [capFlip, setCapFlip] = useState(false);
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({});
  const svg = useRef<SVGSVGElement | null>(null);
  useStepLive(step, { kind: "polarity", red, cap });
  const near = (p: { x: number; y: number }) => {
    if (Math.abs(p.y - 50) > 28) return null;
    const d0 = Math.abs(p.x - 170);
    const d1 = Math.abs(p.x - 230);
    if (Math.min(d0, d1) > 26) return null;
    return d0 < d1 ? pads[0] : pads[1];
  };
  const { dragging, start } = useDrag<"red" | "blk" | "cap">(
    svg,
    (w, p) => {
      setPos((q) => ({ ...q, [w]: p }));
      if (w === "red") setRed(null);
      if (w === "blk") setBlk(null);
      if (w === "cap") setCap(null);
    },
    (w, p) => {
      if (w === "cap") {
        // 콘덴서는 두 패드에 걸쳐 놓는다: 띠 쪽 다리가 닿는 패드가 −
        if (Math.abs(p.y - 50) < 40 && p.x > 150 && p.x < 250) setCap(capFlip ? pads[1] : pads[0]);
        else setPos((q) => ({ ...q, cap: p }));
        return;
      }
      const s = near(p);
      if (w === "red") setRed(s);
      else setBlk(s);
      if (!s) setPos((q) => ({ ...q, [w]: p }));
    },
  );
  const wireEnd = (w: "red" | "blk", at: "+" | "-" | null, rest: { x: number; y: number }) =>
    at ? { x: padX(at), y: 56 } : (pos[w] ?? rest);
  const r = wireEnd("red", red, { x: 90, y: 120 });
  const b = wireEnd("blk", blk, { x: 120, y: 130 });
  const capAt = cap ? { x: 200, y: 36 } : (pos.cap ?? { x: 240, y: 135 });
  const same = red && blk && red === blk;
  return (
    <div className="wb-task">
      <div className="small muted">빨강·검정 선 끝과 콘덴서를 보드 뒤 패드에 끌어다 대세요(콘덴서는 눌러 뒤집기)</div>
      <svg ref={svg} viewBox="0 0 300 170" className="wb-drag" aria-label="배터리 선 극성">
        <rect x="130" y="10" width="140" height="62" rx="4" fill="#16351f" stroke="#222" />
        {pads.map((s) => (
          <g key={s}>
            <rect
              x={padX(s) - 12}
              y="44"
              width="24"
              height="18"
              fill="#d9b44a"
              aria-label={`${s === "+" ? "+" : "−"} 패드`}
            />
            <text x={padX(s)} y="32" fontSize="14" fill={s === "+" ? "#ff6b6b" : "#eee"} textAnchor="middle">
              {s === "+" ? "+" : "−"}
            </text>
          </g>
        ))}
        {/* XT 커넥터와 선 */}
        <rect x="14" y="118" width="34" height="30" rx="3" fill="#e7c21a" stroke="#8a7310" />
        <path
          d={`M48,126 C70,126 ${r.x - 30},${r.y + 20} ${r.x},${r.y}`}
          stroke="#c8201e"
          strokeWidth="6"
          fill="none"
        />
        <path
          d={`M48,140 C80,140 ${b.x - 30},${b.y + 20} ${b.x},${b.y}`}
          stroke="#151515"
          strokeWidth="6"
          fill="none"
        />
        {(["red", "blk"] as const).map((w) => {
          const e = w === "red" ? r : b;
          return (
            <circle
              key={w}
              cx={e.x}
              cy={e.y}
              r="8"
              fill={w === "red" ? "#c8201e" : "#151515"}
              stroke={dragging === w ? "#ffd36b" : "#aaa"}
              strokeWidth="2"
              style={{ cursor: "grab" }}
              aria-label={w === "red" ? "빨강 선 끝" : "검정 선 끝"}
              onPointerDown={start(w)}
            />
          );
        })}
        {/* 콘덴서: 몸통에 띠(−), 다리 둘 */}
        <g
          transform={`translate(${capAt.x},${capAt.y})`}
          style={{ cursor: "grab" }}
          aria-label="콘덴서"
          onPointerDown={start("cap")}
          onDoubleClick={() => {
            setCapFlip((f) => !f);
            setCap((c) => (c ? (c === "+" ? "-" : "+") : c));
          }}
        >
          <line x1="-30" y1="14" x2="-30" y2="0" stroke="#bbb" strokeWidth="2" />
          <line x1="30" y1="14" x2="30" y2="0" stroke="#bbb" strokeWidth="2" />
          <rect x="-26" y="-12" width="52" height="20" rx="8" fill="#2a2a33" />
          <rect x={capFlip ? 12 : -26} y="-12" width="14" height="20" rx="4" fill="#b9bcc2" />
          <text x={capFlip ? 19 : -19} y="3" fontSize="10" fill="#222" textAnchor="middle">
            −
          </text>
        </g>
      </svg>
      <div className="row">
        <button
          onClick={() => {
            setCapFlip((f) => !f);
            setCap((c) => (c ? (c === "+" ? "-" : "+") : c));
          }}
        >
          ⇄ 콘덴서 뒤집기
        </button>
        <button
          className="on"
          disabled={!red || !blk || !cap || !!same}
          onClick={() => done({ faults: red !== "+" || cap !== "-" ? [{ kind: "polarity" }] : [], notes: [] })}
        >
          납땜하고 수축 튜브 씌우기
        </button>
      </div>
      {same && <span className="warn small">두 선을 한 패드에 댈 수 없습니다</span>}
    </div>
  );
}
