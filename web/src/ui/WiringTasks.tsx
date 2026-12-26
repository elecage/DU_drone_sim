// 조립 작업대의 배선 작업(실제 커넥터대로): 모터 번호대로 변속기 신호선을 출력에(3핀 서보 헤더·패드·4-in-1 8핀 케이블),
// 수신기 방식(CRSF·SBUS·PWM)과 포트·패드, GPS 포트, 비행제어기 전원 경로(전원 모듈·분배 보드·방제기 배터리 두 개).
// 판정은 build/wiring.ts(근거·핀 배치는 그 파일 머리말).
import { useEffect, useState, type MutableRefObject } from "react";
import type { StepLive } from "../scene/builtdrone";
import type { HandEnd } from "../scene/connectors";
import { PX6C_SOCKETS, socketInfo } from "../build/sockets";
import { josa } from "../build/maintbench";
import { useStepLive, type Done } from "./DragTasks";
import { AtSpot, Hands } from "./Stage";
import {
  AGRI_PORTS,
  PIXHAWK_PORTS,
  PAD_V,
  agriCircuit,
  agriVolts,
  judgeAgriPower,
  judgeGpsPads,
  judgeGpsPort,
  judgePdbPower,
  judgePmPort,
  judgeRxPads,
  judgeRxPort,
  judgeSignal,
  motorNo,
  outLabel,
  posAz,
  posName,
  spinsCw,
  type FcPad,
  type Lead,
  type Plan,
  type RxMode,
} from "../build/wiring";

const FPV_PADS: FcPad[] = ["5V", "9V", "VBAT", "G", "T1", "R1", "T2", "R2"];
const WIRE: Record<string, string> = {
  GND: "#5a5e66",
  "5V": "#c8201e",
  TX: "#f1c40f",
  RX: "#f2f2f2",
  SBUS: "#f1c40f",
  SDA: "#3fa3e0",
  SCL: "#9b6bd6",
};

const AGRI_SOCKETS = ["port:PMU", "port:GPS", "port:LED", "port:RCIN"];
const portOf = (slot: string) => (slot.startsWith("out:") ? "OUT" : slot.replace("port:", ""));
const LABEL: Record<string, string> = { RCIN: "RC IN", SBUSOUT: "SBUS OUT" };

/** 소켓 이름(읽어 주기·이름표) */
function sockName(plan: Plan, slot: string): string {
  const out = /^out:(main|aux):(\d+)$/.exec(slot);
  if (out) {
    const k = Number(out[2]);
    if (out[1] === "aux") return `FMU PWM OUT(AUX) ${k + 1}`;
    if (plan.esc === "pads" || plan.fc === "fpv") return `패드 ${outLabel(plan, k)}`;
    return plan.fc === "pixhawk" ? `I/O PWM OUT(MAIN) ${k + 1}` : `출력 M${k + 1}`;
  }
  if (slot.startsWith("pad:")) return `패드 ${slot.slice(4)}`;
  if (slot.startsWith("sock:")) return socketInfo(slot).name;
  const p = portOf(slot);
  return `포트 ${LABEL[p] ?? socketInfo(slot).name}`;
}

/** 이 플러그가 그 소켓에 들어가지 않으면 까닭(모양·핀 수) */
function wontFit(plan: Plan, end: HandEnd, slot: string): string | null {
  const s = socketInfo(slot);
  if (s.shape === "own" ? end.shape === "gh" && plan.fc === "agri" : s.shape === end.shape && s.pins === end.pins)
    return null;
  const what =
    s.shape === "servo"
      ? "3핀 헤더"
      : s.shape === "own"
        ? "전용 커넥터"
        : s.shape === "wire"
          ? "납땜 패드"
          : `${s.shape.toUpperCase()} ${s.pins}핀`;
  const plug = end.shape === "servo" ? "3핀 서보 플러그" : `${end.pins}핀 ${end.shape.toUpperCase()} 플러그`;
  return `${plug}는 ${sockName(plan, slot)}에 들어가지 않습니다(${what})`;
}

/** 비행제어기 윗면 소켓과 출력 헤더 전부: 틀린 곳에도 꽂아 볼 수 있어야 배운다 */
function allSockets(plan: Plan, outs = Math.max(8, plan.rotors)): string[] {
  const main = Array.from({ length: outs }, (_, k) => `out:main:${k}`);
  return plan.fc === "agri"
    ? [...AGRI_SOCKETS, ...main]
    : [...PX6C_SOCKETS, "port:RCIN", ...main, ...Array.from({ length: 8 }, (_, k) => `out:aux:${k}`)];
}

/** 꽂은 포트의 핀 배치(연습 모드 안내) */
function PortNote({ port }: { port: string | null }) {
  const p = [...PIXHAWK_PORTS, ...AGRI_PORTS].find((x) => x.id === port);
  if (!p) return null;
  return (
    <div className="small muted">
      {p.label}: {p.what}
      {p.pinout ? ` — 핀 ${p.pinout.map((x, k) => `${k + 1} ${x}`).join(" · ")}` : ""}
    </div>
  );
}

/** 위에서 본 기체(기수 위): 자리마다 회전 방향·(연습 모드) 모터 번호 */
export function MotorDiagram({
  plan,
  hint,
  pick,
  tag,
  color,
}: {
  plan: Plan;
  hint: boolean;
  pick?: number | null;
  /** 자리마다 덧붙일 글(꽂은 출력 등) */
  tag?: (i: number) => string;
  color?: (i: number) => string | undefined;
}) {
  const n = plan.rotors;
  const R = 56;
  return (
    <svg viewBox="-90 -92 180 184" className="wb-drag wb-motormap" aria-label={`${plan.frameName} 모터 배치`}>
      <path d="M0,-84 l8,12 h-16 z" fill="#e8762b" />
      <text x="0" y="-30" fontSize="8" fill="#9fc" textAnchor="middle">
        앞(기수)
      </text>
      <rect x="-14" y="-18" width="28" height="36" rx="4" fill="#202226" stroke="#666" />
      {Array.from({ length: n }, (_, i) => {
        const a = (posAz(n, i) * Math.PI) / 180;
        const x = R * Math.sin(a);
        const y = -R * Math.cos(a);
        const cw = spinsCw(i, plan.firstCw);
        return (
          <g
            key={i}
            role="button"
            aria-label={`${posName(n, i)} 모터${hint ? ` ${motorNo(plan, i)}번` : ""} ${cw ? "시계" : "반시계"}`}
          >
            <line x1="0" y1="0" x2={x} y2={y} stroke="#2b2d31" strokeWidth="7" />
            <circle
              cx={x}
              cy={y}
              r="17"
              fill={color?.(i) ?? "#33363b"}
              stroke={pick === i ? "#ffd36b" : "#888"}
              strokeWidth={pick === i ? 3 : 1.5}
            />
            {/* 회전 방향 화살표 */}
            <path
              d={
                cw
                  ? `M${x - 10},${y - 13} A15,15 0 0 1 ${x + 13},${y - 8}`
                  : `M${x + 10},${y - 13} A15,15 0 0 0 ${x - 13},${y - 8}`
              }
              stroke="#ffb347"
              strokeWidth="2"
              fill="none"
            />
            <text x={x} y={y + 1} fontSize="9" fill="#fff" textAnchor="middle">
              {hint ? `${motorNo(plan, i)}번` : cw ? "↻" : "↺"}
            </text>
            <text x={x} y={y + 10} fontSize="7" fill="#ffb347" textAnchor="middle">
              {cw ? "↻ 시계" : "↺ 반시계"}
            </text>
            {tag && (
              <text x={x} y={y + (y > 0 ? 27 : -20)} fontSize="7.5" fill="#cde" textAnchor="middle">
                {tag(i)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * 변속기 신호선 → 비행제어기 출력: 암마다 온 변속기 신호선을 3D 화면에서 집어 출력 칸(3핀 헤더·패드)에 꽂는다.
 * 3핀 서보 리드는 방향(신호선 흰색이 S 줄)과, BEC 있는 변속기는 빨강 선을 남길지까지 정한다.
 */
export function MotorOrderTask({ plan, hint, done }: { plan: Plan; hint: boolean; done: Done }) {
  const n = plan.rotors;
  const servo = plan.esc === "servo";
  const [links, setLinks] = useState<Record<number, { out: number; rail: "main" | "aux" }>>({});
  // 리드를 집으면 손에 든 방향(처음에는 아무렇게나 — 신호선 색을 보고 맞춘다)
  const [flips, setFlips] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [i, servo && Math.random() < 0.5])),
  );
  const [reds, setReds] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [i, true])),
  );
  const all = Array.from({ length: n }, (_, i) => i);
  const complete = all.every((i) => links[i] !== undefined);
  const where = (i: number) => {
    const l = links[i];
    if (!l) return "";
    return l.rail === "aux" ? `FMU ${l.out + 1}` : outLabel(plan, l.out);
  };
  const toggleFlip = (i: number) => setFlips((f) => ({ ...f, [i]: !f[i] }));
  // 빨강 선: BEC 있는 변속기만 살아 있다. 없는 변속기는 핀이 비어 있다(회색)
  const ends: HandEnd[] = all.map((i) => ({
    id: `esc${i}`,
    from: `esc${i}`,
    seat: links[i] ? `out:${links[i].rail}:${links[i].out}` : null,
    ...(servo
      ? {
          shape: "servo" as const,
          pins: 3,
          colors: ["#f2f2f2", plan.info.escBec && reds[i] ? "#c8201e" : "#6b6f75", "#26282b"],
          flip: !!flips[i],
        }
      : { shape: "wire" as const, pins: 1, colors: ["#f2f2f2"] }),
  }));
  const at = (end: string) => Number(end.slice(3));
  const finish = () =>
    done(
      judgeSignal(
        plan,
        Object.fromEntries(
          Object.entries(links).map(([i, l]): [string, Lead] => [
            i,
            { ...l, flip: servo && !!flips[Number(i)], red: !!reds[Number(i)] },
          ]),
        ),
      ),
    );
  return (
    <div className="wb-task">
      <Hands
        step="escsig"
        hint={hint}
        ends={ends}
        name={(e) => `${posName(n, at(e))} 변속기 신호선`}
        targets={servo ? allSockets(plan) : [...all.map((k) => `out:main:${k}`), ...FPV_PADS.map((p) => `pad:${p}`)]}
        targetName={(t) => sockName(plan, t)}
        fits={(e, t) => {
          if (!servo)
            return t.startsWith("pad:") ? `${josa(sockName(plan, t), "은는")} 모터 신호 패드가 아닙니다` : null;
          if (t === "port:RCIN") return "RC IN은 수신기 자리입니다 — 변속기 신호선은 PWM OUT 헤더에";
          return wontFit(plan, ends[at(e)], t);
        }}
        put={(e, t) =>
          setLinks((l) => {
            const m = t ? /^out:(main|aux):(\d+)$/.exec(t) : null;
            const x = Object.fromEntries(
              Object.entries(l).filter(
                ([i, v]) => Number(i) !== at(e) && !(m && v.rail === m[1] && v.out === Number(m[2])),
              ),
            ) as typeof l;
            return m ? { ...x, [at(e)]: { rail: m[1] as "main" | "aux", out: Number(m[2]) } } : x;
          })
        }
        flip={
          servo
            ? {
                label: (e) => `${posName(n, at(e))} 리드 뒤집기`,
                can: (e) => !links[at(e)],
                turn: (e) => toggleFlip(at(e)),
              }
            : undefined
        }
      />
      <div className="small muted">
        {plan.fwName} · {plan.frameName} — 암마다 온 변속기 신호선을 3D 화면에서 잡아 출력{servo ? " 헤더" : " 패드"}에
        꽂으세요{hint ? ` — 아래 그림의 모터 번호 = ${outLabel(plan, 0).replace(/\d+$/, "")}번호` : ""}
      </div>
      <MotorDiagram plan={plan} hint={hint} tag={(i) => (links[i] ? `→ ${where(i)}` : "")} />
      {hint && servo && (
        <div className="small muted">
          헤더 줄: S(신호) · +(서보 레일) · −(GND). 흰 선이 S 줄로 가게 — 거꾸로면 플러그 옆 ⇅를 눌러 돌립니다.
        </div>
      )}
      <ul className="small">
        {all.map((i) => (
          <li key={i}>
            {posName(n, i)}({spinsCw(i, plan.firstCw) ? "↻" : "↺"}) 변속기 → {links[i] ? where(i) : "아직 안 꽂음"}
            {servo && links[i] && hint && (flips[i] ? " · ⚠ 뒤집힘" : " · 흰 선 S 줄")}
            {servo && links[i] && (
              <button className="small" onClick={() => toggleFlip(i)} aria-label={`${posName(n, i)} 리드 뒤집기`}>
                ⇅
              </button>
            )}
            {servo && plan.info.escBec && (
              <button
                className="small"
                onClick={() => setReds((f) => ({ ...f, [i]: !f[i] }))}
                aria-label={`${posName(n, i)} 빨강 선`}
              >
                {reds[i] ? "빨강(+) 선 꽂힘 — 빼기" : "빨강 선 뺌 — 다시 꽂기"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {servo && hint && (
        <div className="small muted">
          {plan.info.escBec
            ? "이 변속기는 빨강(+) 선에 BEC 5V가 나옵니다. 서보 레일에는 전원을 하나만 — 여러 BEC를 함께 물리면 서로 다투며 잡음이 생겨 GPS·수신을 방해합니다. 하나만 남기고(또는 모두) 빨강 선을 뺍니다."
            : "이 변속기에는 BEC가 없어 가운데 핀이 비어 있습니다(신호·GND만 씀). 비행제어기도 서보 레일에 전원을 주지 않으니, 서보를 쓸 때만 따로 BEC를 레일에 물립니다."}
        </div>
      )}
      <button className="on" disabled={!complete} onClick={finish}>
        꽂은 대로 끝내기
      </button>
    </div>
  );
}

/** 4-in-1: 8핀 JST-SH 케이블을 비행제어기의 맞는 소켓에(핀 수가 다르면 들어가지 않는다), 모터 번호는 변속기 모서리 패드 */
export function HarnessTask({ plan, hint, done }: { plan: Plan; hint: boolean; done: Done }) {
  const [sock, setSock] = useState<string | null>(null);
  const end: HandEnd = {
    id: "harness",
    shape: "sh",
    pins: 8,
    from: "stack",
    seat: sock,
    colors: ["#c8201e", "#26282b", "#e0b64a", "#3fa3e0", "#f2f2f2", "#f2f2f2", "#f2f2f2", "#f2f2f2"],
  };
  return (
    <div className="wb-task">
      <Hands
        step="escsig"
        hint={hint}
        ends={[end]}
        name={() => "변속기 8핀 케이블"}
        targets={["sock:esc", "sock:vtx"]}
        targetName={(t) => sockName(plan, t)}
        fits={(_, t) => wontFit(plan, end, t)}
        put={(_, t) => setSock(t)}
      />
      <div className="small">
        4-in-1 변속기 케이블: 8핀 JST-SH(1.0mm) — VBAT · GND · 전류 · 텔레메트리 · M1 · M2 · M3 · M4. 비행제어기는 이
        VBAT로 자기 5V·9V를 만듭니다(비행제어기 전원도 이 케이블로).
      </div>
      <MotorDiagram
        plan={plan}
        hint={hint}
        tag={(i) => (hint ? `${outLabel(plan, motorNo(plan, i) - 1)} 모서리` : "")}
      />
      <div className="small muted">
        <div>
          모터 번호는 모터선을 납땜한 변속기 모서리 패드(M1~M4)로 정해졌습니다. Betaflight 기본: M1 뒤 오른쪽 ↻ · M2 앞
          오른쪽 ↺ · M3 뒤 왼쪽 ↺ · M4 앞 왼쪽 ↻.
        </div>
        <div>설정 프로그램의 모터 탭에서 M1부터 하나씩 돌려 그 모서리·방향이 맞는지 봅니다.</div>
        {hint && <div>변속기를 돌려 달아 번호가 어긋났다면 Betaflight에서 모터 순서를 다시 정할 수 있습니다.</div>}
      </div>
      <button className="on" disabled={!sock} onClick={() => done({ faults: [], notes: [] })}>
        케이블을 당겨 보고 끝내기
      </button>
    </div>
  );
}

/** FPV: 장치 선 끝마다 3D 화면의 비행제어기 패드에 댄다 */
function PadHands({
  step,
  plan,
  device,
  from,
  devPins,
  pads,
  links,
  setLinks,
  busy,
  hint,
}: {
  step: string;
  plan: Plan;
  device: string;
  from: string;
  devPins: string[];
  pads: string[];
  links: Record<string, string>;
  setLinks: (f: (l: Record<string, string>) => Record<string, string>) => void;
  /** 이미 다른 장치가 쓰는 패드 */
  busy?: Set<string>;
  hint: boolean;
}) {
  return (
    <>
      <Hands
        step={step}
        hint={hint}
        ends={devPins.map((p) => ({
          id: p,
          shape: "wire",
          pins: 1,
          colors: [WIRE[p] ?? "#cccccc"],
          from,
          seat: links[p] ? `pad:${links[p]}` : null,
        }))}
        name={(p) => `${device} ${p} 선 끝`}
        targets={pads.map((p) => `pad:${p}`)}
        targetName={(t) => sockName(plan, t)}
        fits={(_, t) => (busy?.has(t.slice(4)) ? `${josa(sockName(plan, t), "은는")} 수신기가 쓰는 UART입니다` : null)}
        put={(p, t) =>
          setLinks((l) => {
            const x = Object.fromEntries(Object.entries(l).filter(([k, v]) => k !== p && v !== t?.slice(4)));
            return t ? { ...x, [p]: t.slice(4) } : x;
          })
        }
      />
      <ul className="small">
        {devPins.map((p) => (
          <li key={p}>
            {device} {p} → {links[p] ? `${links[p]} 패드` : "아직 안 댐"}
            {hint && links[p] && PAD_V[links[p] as FcPad] ? `(${PAD_V[links[p] as FcPad]}V)` : ""}
          </li>
        ))}
      </ul>
    </>
  );
}

/** 선 끝(장치 핀)을 집어 패드·케이블 선에 대기: 누르고 누르기 또는 끌어다 놓기 */
function PinWire({
  title,
  devPins,
  pads,
  links,
  setLinks,
  padNote,
  device,
}: {
  title: string;
  devPins: string[];
  pads: string[];
  links: Record<string, string>;
  setLinks: (f: (l: Record<string, string>) => Record<string, string>) => void;
  padNote?: (p: string) => string | undefined;
  device: string;
}) {
  const [sel, setSel] = useState<string | null>(null);
  const connect = (pin: string, pad: string) => {
    if (padNote?.(pad)?.startsWith("사용 중")) return;
    setLinks((l) => {
      const n = Object.fromEntries(Object.entries(l).filter(([, v]) => v !== pad));
      return { ...n, [pin]: pad };
    });
    setSel(null);
  };
  const H = Math.max(devPins.length, pads.length) * 24 + 20;
  const pinAt = (k: number) => ({ x: 80, y: 22 + k * 24 });
  const padAt = (k: number) => ({ x: 220, y: 22 + k * 24 });
  return (
    <svg
      viewBox={`0 0 320 ${H}`}
      className="wb-drag"
      aria-label={title}
      onPointerUp={(e) => {
        if (!sel) return;
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-pad]") as SVGElement | null;
        if (el?.dataset.pad) connect(sel, el.dataset.pad);
      }}
    >
      <rect x="14" y="6" width="66" height={H - 12} rx="5" fill="#1d1d6b" stroke="#0b0b33" />
      <text x="47" y={H - 2} fontSize="9" fill="#ddd" textAnchor="middle">
        {device}
      </text>
      <rect x="220" y="6" width="96" height={H - 12} rx="5" fill="#151515" stroke="#666" pointerEvents="none" />
      {devPins.map((p, k) => {
        const a = pinAt(k);
        const to = links[p];
        const b = to ? padAt(pads.indexOf(to)) : { x: a.x + 30, y: a.y };
        return (
          <g key={p}>
            <text x={a.x - 6} y={a.y + 3} fontSize="9" fill="#eee" textAnchor="end">
              {p}
            </text>
            <path
              d={`M${a.x},${a.y} C${a.x + 50},${a.y} ${b.x - 50},${b.y} ${b.x},${b.y}`}
              stroke={WIRE[p] ?? "#ccc"}
              strokeWidth="3"
              fill="none"
            />
            <circle
              cx={b.x}
              cy={b.y}
              r="7"
              fill={WIRE[p] ?? "#ccc"}
              stroke={sel === p ? "#ffd36b" : "#777"}
              strokeWidth="2"
              role="button"
              aria-label={`${device} ${p} 선 끝`}
              style={{ cursor: "grab" }}
              onPointerDown={(e) => {
                e.preventDefault();
                setSel(p);
              }}
              onClick={() => setSel(p)}
            />
          </g>
        );
      })}
      {pads.map((p, k) => {
        const at = padAt(k);
        const note = padNote?.(p);
        return (
          <g
            key={p}
            data-pad={p}
            role="button"
            aria-label={`패드 ${p}`}
            style={{ cursor: sel ? "pointer" : "default" }}
            onClick={() => sel && connect(sel, p)}
          >
            {/* 패드 줄 전체를 누를 자리로(금색 칸과 글자 사이 틈을 눌러도 이 패드) */}
            <rect x={at.x - 6} y={at.y - 11} width="98" height="22" fill="transparent" />
            <rect x={at.x - 2} y={at.y - 7} width="14" height="14" fill="#d9b44a" stroke={sel ? "#ffd36b" : "none"} />
            <text x={at.x + 16} y={at.y + 3} fontSize="9" fill={note?.startsWith("사용 중") ? "#777" : "#eee"}>
              {p}
              {note ? ` ${note}` : ""}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const MODE_NAME: Record<RxMode, string> = {
  crsf: "CRSF(ELRS) — UART 양방향",
  sbus: "SBUS — 반전된 직렬 한 선",
  pwm: "PWM — 채널마다 3핀 선",
};

/** 수신기 배선: 방식 고르기 → (FPV) 패드에 선 / (Pixhawk·방제기) 포트에 커넥터, 필요하면 반전기·PPM 인코더 */
export function RxTask({
  plan,
  hint,
  done,
  kitLeft,
  takeKit,
  onPads,
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  kitLeft: (id: string) => number;
  takeKit: (id: string) => void;
  /** 수신기가 차지한 패드(GPS가 같은 UART를 못 쓰게) */
  onPads: (pads: string[]) => void;
}) {
  const [mode, setMode] = useState<RxMode | null>(plan.rxModes.length === 1 ? plan.rxModes[0] : null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [inverter, setInverter] = useState(false);
  const [encoder, setEncoder] = useState(false);
  const [chans, setChans] = useState<Record<number, number>>({});
  const [selCh, setSelCh] = useState<number | null>(null);
  const fpv = plan.fc === "fpv";
  const devPins = mode === "crsf" ? ["GND", "5V", "TX", "RX"] : mode === "sbus" ? ["GND", "5V", "SBUS"] : [];
  const ghPins = ["5V(출력)", "TX", "RX", "CTS", "RTS", "GND"];
  const plugName = mode === "crsf" ? "6핀 GH 케이블" : encoder ? "PPM 인코더 출력(3핀)" : "3핀 서보 케이블";
  const [slot, setSlot] = useState<string | null>(null);
  const port = slot && portOf(slot);
  const plug: HandEnd = {
    id: "plug",
    from: "rx",
    seat: slot,
    ...(mode === "crsf"
      ? { shape: "gh" as const, pins: 6 }
      : { shape: "servo" as const, pins: 3, colors: ["#f2f2f2", "#c8201e", "#26282b"] }),
  };
  const nCh = 6;
  const complete = fpv
    ? !!mode && devPins.every((p) => links[p])
    : !!mode &&
      !!port &&
      (mode !== "crsf" || ["GND", "5V", "TX", "RX"].every((p) => links[p])) &&
      (mode !== "pwm" || !encoder || Array.from({ length: 4 }, (_, k) => chans[k] !== undefined).every(Boolean));
  const finish = () => {
    if (fpv) {
      onPads(Object.values(links));
      return done(judgeRxPads(plan, mode!, links as Record<string, FcPad>, inverter));
    }
    const enc = Array.from({ length: 4 }, (_, k) => chans[k] ?? k);
    done(
      judgeRxPort(plan, {
        mode: mode!,
        port: port!,
        pins: links,
        encoder,
        chans: enc,
      }),
    );
  };
  return (
    <div className="wb-task">
      <div className="small muted">
        {plan.info.rxName ?? "수신기"} — 어떤 방식으로 내보낼지 고르고
        {fpv ? " 선 끝을 비행제어기 패드에 대세요" : " 맞는 포트에 꽂으세요"}
      </div>
      <div className="row wrap" role="radiogroup" aria-label="수신기 출력 방식">
        {plan.rxModes.map((m) => (
          <button
            key={m}
            className={mode === m ? "on" : ""}
            onClick={() => {
              setMode(m);
              setLinks({});
              setSlot(null);
            }}
          >
            {MODE_NAME[m]}
          </button>
        ))}
      </div>
      {mode && fpv && (
        <>
          <PadHands
            step="rx"
            plan={plan}
            device="수신기"
            from="rx"
            devPins={devPins}
            pads={[...FPV_PADS, "SDA", "SCL"]}
            links={links}
            setLinks={setLinks}
            hint={hint}
          />
          {mode === "sbus" && kitLeft("inverter") + (inverter ? 1 : 0) > 0 && (
            <button
              className={inverter ? "on" : ""}
              onClick={() => {
                if (!inverter) takeKit("inverter");
                setInverter(true);
              }}
              disabled={inverter}
            >
              🔁 SBUS 반전기를 수신기와 패드 사이에 끼우기{inverter ? " — 끼움" : ""}
            </button>
          )}
          {hint && (
            <div className="small muted">
              {mode === "crsf"
                ? "수신기 TX → R 패드, 수신기 RX → 같은 번호의 T 패드(엇갈림). 5V → 5V, GND → G."
                : `SBUS 한 선 → R 패드. ${plan.f4 ? "F4 보드: 반전기 필요" : "F7·H7 보드: 반전기 없이"}.`}
            </div>
          )}
        </>
      )}
      {mode && !fpv && (
        <>
          {mode === "crsf" && (
            <>
              <div className="small">수신기 4핀 → 6핀 GH 케이블 선(1~6번)에 납땜·크림프</div>
              <PinWire
                title="수신기 ↔ GH 케이블"
                device="수신기"
                devPins={["GND", "5V", "TX", "RX"]}
                pads={ghPins}
                links={links}
                setLinks={setLinks}
              />
            </>
          )}
          {mode === "pwm" && (
            <>
              <div className="small">
                이 수신기는 채널마다 3핀 선(CH1 롤 · CH2 피치 · CH3 스로틀 · CH4 요 · CH5 · CH6)이 나옵니다.
              </div>
              {kitLeft("encoder") + (encoder ? 1 : 0) > 0 && (
                <button
                  className={encoder ? "on" : ""}
                  disabled={encoder}
                  onClick={() => {
                    takeKit("encoder");
                    setEncoder(true);
                  }}
                >
                  🔁 PPM 인코더 쓰기(채널 선을 모아 PPM 한 선으로){encoder ? " — 씀" : ""}
                </button>
              )}
              {encoder && (
                <div className="col">
                  <div className="small">채널 선을 집고 인코더 입력(IN1~)을 누르세요</div>
                  <div className="row wrap" role="group" aria-label="수신기 채널 선">
                    {Array.from({ length: nCh }, (_, c) => (
                      <button key={c} className={selCh === c ? "on" : ""} onClick={() => setSelCh(c)}>
                        CH{c + 1}
                      </button>
                    ))}
                  </div>
                  <div className="row wrap" role="group" aria-label="PPM 인코더 입력">
                    {Array.from({ length: nCh }, (_, k) => {
                      const c = chans[k];
                      return (
                        <button
                          key={k}
                          aria-label={`인코더 IN${k + 1}`}
                          onClick={() => {
                            if (selCh === null) return;
                            setChans((x) => {
                              const y = Object.fromEntries(Object.entries(x).filter(([, v]) => v !== selCh));
                              return { ...y, [k]: selCh };
                            });
                            setSelCh(null);
                          }}
                        >
                          IN{k + 1}
                          {c !== undefined ? ` ← CH${c + 1}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
          <div className="small">
            {josa(plugName, "을를")} 3D 화면의 비행제어기 포트에 꽂으세요
            {mode === "pwm" && !encoder ? " (인코더 없이 CH1 선만 꽂게 됩니다)" : ""}
          </div>
          <Hands
            step="rx"
            hint={hint}
            ends={[plug]}
            name={() => `수신기 ${plugName}`}
            targets={allSockets(plan)}
            targetName={(t) => sockName(plan, t)}
            fits={(_, t) => wontFit(plan, plug, t)}
            put={(_, t) => setSlot(t)}
          />
          {hint && <PortNote port={port} />}
          {hint && (
            <div className="small muted">
              {mode === "crsf"
                ? "CRSF는 온전한 UART(TX·RX)가 필요해 RC IN에는 못 꽂습니다 — TELEM 포트(6핀 GH)에. 수신기 TX → 케이블 RX(3번), 수신기 RX → 케이블 TX(2번)."
                : mode === "sbus"
                  ? "Pixhawk RC IN은 SBUS·PPM을 바로 받습니다(반전기 필요 없음). 출력 헤더(PWM OUT)도 3핀이지만 입력이 아닙니다."
                  : "PWM 수신기 → PPM 인코더(CH1→IN1, CH2→IN2 … 순서대로) → 인코더 출력 3핀을 RC IN에."}
            </div>
          )}
        </>
      )}
      <button className="on" disabled={!complete} onClick={finish}>
        배선 끝
      </button>
    </div>
  );
}

/** GPS: FPV는 패드(UART + I²C), Pixhawk·방제기는 커넥터를 포트에 */
export function GpsTask({ plan, hint, done, taken }: { plan: Plan; hint: boolean; done: Done; taken: string[] }) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const [slot, setSlot] = useState<string | null>(null);
  const port = slot && portOf(slot);
  const compass = plan.info.gpsCompass !== false;
  if (plan.gpsPlug === "pads") {
    const devPins = ["GND", "5V", "TX", "RX", ...(compass ? ["SDA", "SCL"] : [])];
    const pads = [...FPV_PADS, "SDA", "SCL"];
    // 수신기가 쓰는 UART(같은 번호의 T·R)는 쓸 수 없다
    const busy = new Set(taken.flatMap((p) => (/^[TR]\d$/.test(p) ? [`T${p.slice(1)}`, `R${p.slice(1)}`] : [])));
    return (
      <div className="wb-task">
        <div className="small muted">{plan.info.gpsName ?? "GPS"}의 선 끝을 비행제어기 패드에 대세요</div>
        <PadHands
          step="gps"
          plan={plan}
          device="GPS"
          from="gps"
          devPins={devPins}
          pads={pads}
          links={links}
          setLinks={setLinks}
          busy={busy}
          hint={hint}
        />
        {hint && (
          <div className="small muted">
            UART는 엇갈려(GPS TX → R, GPS RX → T), 나침반 I²C는 같은 이름끼리(SDA → SDA, SCL → SCL).
          </div>
        )}
        <button
          className="on"
          disabled={!devPins.every((p) => links[p])}
          onClick={() => done(judgeGpsPads(plan, links as Record<string, FcPad>))}
        >
          배선 끝
        </button>
      </div>
    );
  }
  const agri = plan.fc === "agri";
  const pins = agri ? 5 : plan.gpsPlug === "gh10" ? 10 : plan.gpsPlug === "can" ? 4 : 6;
  const plugName = agri ? "GPS 전용 커넥터" : `${pins}핀 GH${plan.gpsPlug === "can" ? "(CAN)" : ""} 플러그`;
  const plug: HandEnd = { id: "plug", shape: "gh", pins, from: "gps", seat: slot };
  return (
    <div className="wb-task">
      <div className="small muted">
        {plan.info.gpsName ?? "GPS"} — {plugName}를 3D 화면에서 잡아 맞는 포트에 꽂으세요
      </div>
      <Hands
        step="gps"
        hint={hint}
        ends={[plug]}
        name={() => `GPS ${plugName}`}
        targets={allSockets(plan)}
        targetName={(t) => sockName(plan, t)}
        fits={(_, t) => wontFit(plan, plug, t)}
        put={(_, t) => setSlot(t)}
      />
      {hint && <PortNote port={port} />}
      <button
        className="on"
        disabled={!port}
        onClick={() =>
          done(
            agri
              ? port === "GPS"
                ? { faults: [], notes: [] }
                : { faults: [{ kind: "gps_none", why: `GPS를 ${port} 포트에` }], notes: [] }
              : judgeGpsPort(plan, port!),
          )
        }
      >
        꽂은 대로 끝내기
      </button>
    </div>
  );
}

/** 비행제어기 전원: 전원 모듈(Pixhawk) / 분배 보드(FPV 개별 변속기) / 방제기 배터리 두 개 */
export function PowerTask({
  plan,
  hint,
  done,
  buildId,
  cells,
  metering,
  step,
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  buildId: string;
  cells: number;
  metering: boolean;
  step: MutableRefObject<StepLive | null>;
}) {
  if (plan.power === "pm") return <PmTask hint={hint} done={done} plan={plan} />;
  if (plan.power === "pdb") return <PdbTask hint={hint} done={done} plan={plan} />;
  return (
    <AgriPowerTask
      plan={plan}
      hint={hint}
      done={done}
      buildId={buildId}
      cells={cells}
      metering={metering}
      step={step}
    />
  );
}

function PmTask({ plan, hint, done }: { plan: Plan; hint: boolean; done: Done }) {
  const [seat, setSeat] = useState<Record<string, string | null>>({});
  const ends: HandEnd[] = [
    { id: "pm", shape: "gh", pins: 6, from: "pm", seat: seat.pm ?? null },
    {
      id: "bec",
      shape: "servo",
      pins: 3,
      colors: ["#6b6f75", "#c8201e", "#26282b"],
      from: "bec",
      seat: seat.bec ?? null,
    },
  ];
  const port = seat.pm ? portOf(seat.pm) : null;
  return (
    <div className="wb-task">
      <Hands
        step="fcpower"
        hint={hint}
        ends={ends}
        name={(e) => (e === "pm" ? "전원 모듈 6핀 케이블" : "BEC 5V 선(3핀)")}
        targets={allSockets(plan)}
        targetName={(t) => sockName(plan, t)}
        fits={(e, t) =>
          wontFit(
            plan,
            ends.find((x) => x.id === e)!,
            t,
          )
        }
        put={(e, t) =>
          setSeat((s) => ({ ...Object.fromEntries(Object.entries(s).filter(([, v]) => !t || v !== t)), [e]: t }))
        }
      />
      <div className="small muted">
        {plan.info.pmName ?? "전원 모듈"}: 배터리 → 전원 모듈 → 분배 보드. 비행제어기에 전원을 줄 케이블을 3D 화면에서
        잡아 맞는 포트에 꽂으세요
      </div>
      {hint && <PortNote port={port} />}
      {hint && (
        <div className="small muted">
          POWER 포트 핀: 5V · 5V · 전류 · 전압 · GND · GND. TELEM 포트 핀: 5V(출력) · TX · RX · CTS · RTS · GND — 모양은
          같아도 다른 포트입니다. BEC 선은 서보에 전원을 줄 때만 씁니다(비행제어기는 이것으로 켜지지 않습니다).
        </div>
      )}
      <button
        className="on"
        disabled={!seat.pm && !seat.bec}
        onClick={() => done(seat.pm ? judgePmPort(port, null) : judgePmPort(null, "bec"))}
      >
        꽂은 대로 끝내기
      </button>
    </div>
  );
}

function PdbTask({ plan, hint, done }: { plan: Plan; hint: boolean; done: Done }) {
  const [src, setSrc] = useState<"VBAT" | "5V" | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  return (
    <div className="wb-task">
      <div className="small muted">
        분배 보드에서 비행제어기로 전원선 두 가닥(빨강 +, 검정 −)을 잇습니다. 빨강 선을 분배 보드의 어디에서 뽑을지
        고르고, 선 끝을 3D 화면의 비행제어기 패드에 대세요
      </div>
      <div className="row wrap" role="radiogroup" aria-label="빨강 선 시작">
        <span className="small">빨강 선 시작</span>
        <button className={src === "VBAT" ? "on" : ""} onClick={() => setSrc("VBAT")}>
          분배 보드 VBAT(배터리 전압)
        </button>
        {plan.info.pdbBec !== false && (
          <button className={src === "5V" ? "on" : ""} onClick={() => setSrc("5V")}>
            분배 보드 5V(BEC)
          </button>
        )}
      </div>
      <Hands
        step="fcpower"
        hint={hint}
        ends={(["red", "blk"] as const).map((k) => ({
          id: k,
          shape: "wire",
          pins: 1.5,
          colors: [k === "red" ? "#c8201e" : "#26282b"],
          from: "stack",
          seat: links[k] ? `pad:${links[k]}` : null,
        }))}
        name={(e) => (e === "red" ? "빨강(+) 선 끝" : "검정(−) 선 끝")}
        targets={[...FPV_PADS, "SDA", "SCL"].map((p) => `pad:${p}`)}
        targetName={(t) => sockName(plan, t)}
        fits={(e, t) => {
          const ok = e === "red" ? ["VBAT", "5V"] : ["G", "5V"];
          return ok.includes(t.slice(4)) ? null : `${josa(sockName(plan, t), "은는")} 이 전원선을 받는 패드가 아닙니다`;
        }}
        put={(e, t) =>
          setLinks((l) => {
            const x = Object.fromEntries(Object.entries(l).filter(([k, v]) => k !== e && v !== t?.slice(4)));
            return t ? { ...x, [e]: t.slice(4) } : x;
          })
        }
      />
      {hint && (
        <div className="small muted">
          VBAT → VBAT 입력(비행제어기 BEC가 5V를 만듦) 또는 5V(BEC) → 5V 패드. 배터리 전압을 5V 패드에 넣으면 탑니다.
        </div>
      )}
      <button
        className="on"
        disabled={!src || !links.red || !links.blk}
        onClick={() =>
          done(judgePdbPower({ src: src!, dst: links.red as "VBAT" | "5V", gnd: links.blk as "G" | "5V" }))
        }
      >
        납땜하고 끝내기
      </button>
    </div>
  );
}

const AGRI_TARGETS = [
  ...["in:A", "in:B", "link:pp", "link:pn", "link:nn", "tap:A", "tap:B"],
  ...["A", "B"].flatMap((r) => Array.from({ length: 8 }, (_, k) => `mot:${r}${k}`)),
];
const LINK_NAME: Record<string, string> = {
  "link:pp": "A＋와 B＋ 기둥",
  "link:pn": "B＋와 A－ 기둥",
  "link:nn": "A－와 B－ 기둥",
};

/** 전원 판의 자리 이름 */
function agriSpot(t: string): string {
  if (LINK_NAME[t]) return LINK_NAME[t];
  const [kind, at] = t.split(":");
  if (kind === "in") return `배터리 ${at} 입력(계통 ${at})`;
  if (kind === "tap") return `계통 ${at}의 비행제어기 전원(PMU ${at})`;
  if (kind === "cell") return `배터리 ${at[0]} 커넥터 ${at[1] === "+" ? "＋" : "－"} 구멍`;
  return `계통 ${at[0]} 모터 출력 ${Number(at.slice(1)) + 1}번 칸`;
}

/**
 * 방제기 배터리 두 개: 3D 전원 판에 직접 꽂는다. 병렬·두 계통·직렬은 고르는 것이 아니라 구리 막대를 끼운 자리로 정해진다.
 * 꽂기 전에 멀티미터 탐침을 배터리 커넥터 두 구멍에 대어 전압을 재고, 덜 찬 배터리는 바꾼다.
 */
function AgriPowerTask({
  plan,
  hint,
  done,
  buildId,
  cells,
  metering,
  step,
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  buildId: string;
  cells: number;
  /** 멀티미터를 손에 들었나 */
  metering: boolean;
  step: MutableRefObject<StepLive | null>;
}) {
  const n = plan.rotors;
  const [volts, setVolts] = useState<[number, number]>(() => agriVolts(buildId, cells));
  const [read, setRead] = useState<[number | null, number | null]>([null, null]);
  const [swaps, setSwaps] = useState<[number, number]>([0, 0]);
  // 처음에는 모터 전원선이 모두 계통 A에 꽂혀 있다
  const [seat, setSeat] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`mot${i}`, `mot:A${i}`])),
  );
  const ends: HandEnd[] = [
    ...["main0", "main1"].map((id): HandEnd => ({ id, shape: "main", pins: 2, from: id, seat: seat[id] ?? null })),
    ...["bar0", "bar1"].map((id): HandEnd => ({ id, shape: "bar", pins: 0, from: "", seat: seat[id] ?? null })),
    ...["pmu0", "pmu1"].map((id): HandEnd => ({ id, shape: "tap", pins: 2, from: id, seat: seat[id] ?? null })),
    ...Array.from({ length: n }, (_, i): HandEnd => ({
      id: `mot${i}`,
      shape: "mpow",
      pins: 2,
      from: `motlead${i}`,
      seat: seat[`mot${i}`] ?? null,
    })),
    ...(metering
      ? ["red", "blk"].map((id, k): HandEnd => ({
          id,
          shape: "probe",
          pins: 1,
          colors: [k ? "#26282b" : "#c8201e"],
          from: `meter${k}`,
          seat: seat[id] ?? null,
        }))
      : []),
  ];
  const name = (e: string) => {
    const k = Number(/\d+$/.exec(e)?.[0] ?? 0);
    if (e.startsWith("main")) return `배터리 ${k ? "B" : "A"} 커넥터`;
    if (e.startsWith("bar")) return `구리 막대 ${k + 1}`;
    if (e.startsWith("pmu")) return `비행제어기 전원선 ${k + 1}`;
    if (e.startsWith("mot")) return `${posName(n, k)} 모터 전원선(${spinsCw(k, plan.firstCw) ? "↻" : "↺"})`;
    return e === "red" ? "빨강 탐침" : "검정 탐침";
  };
  // 전원 판에 꽂은 배터리의 커넥터에는 탐침을 댈 수 없다
  const cellsFree = metering
    ? ["A", "B"].flatMap((b, i) => (seat[`main${i}`] ? [] : [`cell:${b}+`, `cell:${b}-`]))
    : [];
  /** 두 탐침이 닿은 곳의 전압: 다른 배터리끼리는 이어져 있지 않아 0 */
  const volt = (() => {
    const [r, b] = metering ? [seat.red, seat.blk] : [null, null];
    if (!r || !b) return null;
    if (r[5] !== b[5]) return 0;
    const v = volts[r[5] === "A" ? 0 : 1];
    return r.endsWith("+") ? v : -v;
  })();
  useEffect(() => {
    if (!volt || !seat.red) return;
    const i = seat.red[5] === "A" ? 0 : 1;
    setRead((q) => (q[i] === Math.abs(volt) ? q : (q.map((x, k) => (k === i ? Math.abs(volt) : x)) as typeof q)));
  }, [volt, seat.red]);
  // 한 번 잰 것은 배터리를 바꿔도 잰 것으로 친다
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (read[0] !== null && read[1] !== null) setChecked(true);
  }, [read]);
  useStepLive(step, { kind: "agri", volt: volt === null ? null : volt.toFixed(1), swaps });
  const circuit = agriCircuit(n, seat);
  const swap = (i: number) => {
    // 충전기에서 막 꺼낸 배터리로
    setVolts((v) => v.map((x, k) => (k === i ? Math.round((Math.max(...v) - 0.1) * 10) / 10 : x)) as [number, number]);
    setRead((q) => q.map((x, k) => (k === i ? null : x)) as typeof q);
    setSwaps((s) => s.map((x, k) => (k === i ? x + 1 : x)) as [number, number]);
    const b = i ? "B" : "A";
    setSeat((s) => Object.fromEntries(Object.entries(s).filter(([, t]) => !t?.startsWith(`cell:${b}`))));
  };
  const diff = read[0] !== null && read[1] !== null ? Math.abs(read[0] - read[1]) : 0;
  const show = (v: number | null) => (v === null ? "아직 안 잼" : `${v.toFixed(1)}V`);
  return (
    <div className="wb-task">
      <Hands
        step="fcpower"
        hint={hint}
        ends={ends}
        name={name}
        targets={[...AGRI_TARGETS, ...cellsFree]}
        targetName={agriSpot}
        fits={(e, t) => {
          const shape = ends.find((x) => x.id === e)?.shape;
          if (shape !== socketInfo(t).shape) return `${name(e)} — ${agriSpot(t)}에는 맞지 않습니다`;
          const by = ends.find((x) => x.id !== e && x.seat === t);
          if (by) return `${agriSpot(t)}에는 이미 ${josa(name(by.id), "이가")} 꽂혀 있습니다`;
          // 가운데 두 기둥(B＋·A－)은 막대 하나만 물 수 있다
          const other = seat[e === "bar0" ? "bar1" : "bar0"];
          if (shape === "bar" && other && (t === "link:pn" || other === "link:pn"))
            return "그 기둥에는 이미 다른 막대가 물려 있습니다(함께 끼우면 배터리가 합선됩니다)";
          return null;
        }}
        put={(e, t) =>
          setSeat((s) => {
            const x = { ...s, [e]: t };
            // 배터리를 꽂으면 그 커넥터에 댄 탐침은 빠진다
            if (t && e.startsWith("main"))
              for (const p of ["red", "blk"]) if (x[p]?.[5] === (e === "main0" ? "A" : "B")) x[p] = null;
            return x;
          })
        }
      />
      {[0, 1].map((i) =>
        checked && !seat[`main${i}`] ? (
          <AtSpot key={i} id={`battbox${i}`}>
            <button className="wb-swap small" onClick={() => swap(i)}>
              🔋 배터리 {i ? "B" : "A"} 바꾸기
            </button>
          </AtSpot>
        ) : null,
      )}
      <div className="small muted">
        같은 배터리 두 개({plan.info.battName ?? `${cells}S`})를 3D 전원 판에 꽂으세요. 구리 막대를 어느 기둥에
        끼우느냐로 두 배터리가 이어지는 방식이 정해집니다
      </div>
      <div className="small">
        📟 배터리 A {show(read[0])} · 배터리 B {show(read[1])}
        {hint && diff > 0.3 ? ` — 차이 ${diff.toFixed(1)}V: 한쪽이 덜 충전되었습니다. 바꾸고 다시 측정하세요` : ""}
      </div>
      {!metering && (
        <div className="small muted">
          전압은 공구함의 멀티미터를 들고 두 탐침을 배터리 커넥터의 ＋·－ 구멍에 대어 측정합니다
        </div>
      )}
      {hint && (
        <ul className="small muted">
          <li>병렬: 막대 두 개를 A＋–B＋, A－–B－에. 두 배터리 전압이 거의 같아야 합니다(다르면 꽂는 순간 큰 전류)</li>
          <li>
            두 계통: ＋ 기둥은 잇지 않고 모터 전원선을 계통 A·B에 나눠 꽂습니다. 묶음마다 ↻·↺ 모터가 같은 수여야 하고,
            비행제어기 전원선은 두 계통에 하나씩
          </li>
          <li>직렬: B＋–A－를 이으면 전압이 두 배가 되어 변속기가 탑니다</li>
        </ul>
      )}
      {hint && circuit.missing && <div className="small">⏳ {circuit.missing}</div>}
      <button
        className="on"
        disabled={!!circuit.missing}
        onClick={() => {
          const r = judgeAgriPower(plan, { ...circuit, volts });
          if (!checked) r.notes.push("배터리를 잇기 전에 두 배터리 전압을 측정해 맞는지 확인합니다");
          done(r);
        }}
      >
        꽂은 대로 끝내기
      </button>
      {circuit.topo === "split" && seat.main0 && seat.main1 && (
        <MotorDiagram
          plan={plan}
          hint={hint}
          color={(i) => (circuit.groups[i] === "A" ? "#2f5f9e" : "#9e5f2f")}
          tag={(i) => `배터리 ${circuit.groups[i]}`}
        />
      )}
    </div>
  );
}
