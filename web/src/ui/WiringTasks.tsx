// 조립 작업대의 배선 작업(실제 커넥터대로): 모터 번호대로 변속기 신호선을 출력에(3핀 서보 헤더·패드·4-in-1 8핀 케이블),
// 수신기 방식(CRSF·SBUS·PWM)과 포트·패드, GPS 포트, 비행제어기 전원 경로(전원 모듈·분배 보드·방제기 배터리 두 개).
// 판정은 build/wiring.ts(근거·핀 배치는 그 파일 머리말).
import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import type { StepLive } from "../scene/builtdrone";
import { useStepLive, type Done } from "./DragTasks";
import {
  AGRI_PORTS,
  PIXHAWK_PORTS,
  PAD_V,
  agriVolts,
  fits,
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
  type AgriTopo,
  type FcFeed,
  type FcPad,
  type Lead,
  type Plan,
  type Port,
  type RxMode,
} from "../build/wiring";

const WIRE: Record<string, string> = {
  GND: "#5a5e66",
  "5V": "#c8201e",
  TX: "#f1c40f",
  RX: "#f2f2f2",
  SBUS: "#f1c40f",
  SDA: "#3fa3e0",
  SCL: "#9b6bd6",
};

/** 위에서 본 기체(기수 위): 자리마다 회전 방향·(연습 모드) 모터 번호 */
export function MotorDiagram({
  plan,
  hint,
  pick,
  onPick,
  tag,
  color,
}: {
  plan: Plan;
  hint: boolean;
  pick?: number | null;
  onPick?: (i: number) => void;
  /** 자리마다 덧붙일 글(꽂은 출력 등) */
  tag?: (i: number) => string;
  color?: (i: number) => string | undefined;
}) {
  const n = plan.rotors;
  const R = 56;
  return (
    <svg viewBox="-90 -92 180 184" className="wb-drag wb-motormap" aria-label={`${plan.frameName} 모터 배치`}>
      <path d="M0,-84 l8,12 h-16 z" fill="#e8762b" />
      <text x="0" y="-62" fontSize="8" fill="#9fc" textAnchor="middle">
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
            style={{ cursor: onPick ? "pointer" : "default" }}
            onClick={() => onPick?.(i)}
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
              <text x={x} y={y + (y > 0 ? 27 : -21)} fontSize="7.5" fill="#cde" textAnchor="middle">
                {tag(i)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** 3핀 서보 헤더(세 줄: S 신호·+·−). 꽂힌 리드는 흰(신호)·빨강·검정 선으로 그린다 */
function ServoHeader({
  title,
  cols,
  label,
  leads,
  onCol,
  rail,
}: {
  title: string;
  cols: number;
  label: (k: number) => string;
  /** 칸 k 에 꽂힌 리드: 자리·뒤집힘·빨강 선 */
  leads: Map<number, { pos: number; flip: boolean; red: boolean; name: string }>;
  onCol: (k: number) => void;
  rail: string;
}) {
  const W = 22;
  return (
    <svg viewBox={`0 0 ${40 + cols * W} 78`} className="wb-drag wb-header" aria-label={title}>
      <text x="4" y="10" fontSize="8" fill="#ddd">
        {title}
      </text>
      {["S", "+", "−"].map((r, k) => (
        <text key={r} x="10" y={30 + k * 14} fontSize="8" fill="#aaa" textAnchor="middle">
          {r}
        </text>
      ))}
      {Array.from({ length: cols }, (_, k) => {
        const x = 30 + k * W;
        const l = leads.get(k);
        const rows = l
          ? l.flip
            ? ["#151515", l.red ? "#c8201e" : "none", "#f2f2f2"]
            : ["#f2f2f2", l.red ? "#c8201e" : "none", "#151515"]
          : null;
        return (
          <g
            key={k}
            data-out={`${rail}:${k}`}
            role="button"
            aria-label={`${title} ${label(k)}${l ? ` — ${l.name} 꽂힘` : ""}`}
            style={{ cursor: "pointer" }}
            onClick={() => onCol(k)}
          >
            <rect x={x - 8} y="18" width="16" height="44" rx="2" fill="#1a1a1a" stroke="#555" />
            {[0, 1, 2].map((r) =>
              rows && rows[r] !== "none" ? (
                <rect key={r} x={x - 5} y={23 + r * 14} width="10" height="8" fill={rows[r]} stroke="#777" />
              ) : (
                <circle key={r} cx={x} cy={27 + r * 14} r="2" fill="#d9b44a" />
              ),
            )}
            <text x={x} y="74" fontSize="7.5" fill="#eee" textAnchor="middle">
              {label(k)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * 변속기 신호선 → 비행제어기 출력: 자리마다 변속기 리드를 집어(기체 그림의 모터) 출력 칸(헤더·패드)에 꽂는다.
 * 3핀 서보 리드는 방향(신호선 흰색이 S 줄)과, BEC 있는 변속기는 빨강 선을 남길지까지 정한다.
 */
export function MotorOrderTask({
  plan,
  hint,
  done,
  step,
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  step: MutableRefObject<StepLive | null>;
}) {
  const n = plan.rotors;
  const servo = plan.esc === "servo";
  const [links, setLinks] = useState<Record<number, Lead>>({});
  const [sel, setSel] = useState<number | null>(null);
  // 리드를 집으면 손에 든 방향(처음에는 아무렇게나 — 신호선 색을 보고 맞춘다)
  const [flips, setFlips] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [i, servo && Math.random() < 0.5])),
  );
  const [reds, setReds] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [i, true])),
  );
  useStepLive(step, {
    kind: "signal",
    links: Object.fromEntries(
      Object.entries(links)
        .filter(([, l]) => l.rail !== "aux" && l.out < n)
        .map(([i, l]) => [i, l.out]),
    ),
  });
  const cols = Math.max(8, n);
  const plug = (rail: "main" | "aux", k: number) => {
    if (sel === null) return;
    setLinks((l) => {
      const x = Object.fromEntries(
        Object.entries(l).filter(([, v]) => !(v.out === k && (v.rail ?? "main") === rail)),
      ) as Record<number, Lead>;
      return { ...x, [sel]: { out: k, rail, flip: !!flips[sel], red: !!reds[sel] } };
    });
    setSel(null);
  };
  const leadsOn = (rail: "main" | "aux") =>
    new Map(
      Object.entries(links)
        .filter(([, l]) => (l.rail ?? "main") === rail)
        .map(([i, l]) => [
          l.out,
          {
            pos: Number(i),
            flip: !!l.flip,
            red: !!l.red && !!plan.info.escBec,
            name: `${posName(n, Number(i))} 변속기`,
          },
        ]),
    );
  const complete = Array.from({ length: n }, (_, i) => links[i] !== undefined).every(Boolean);
  const where = (i: number) => {
    const l = links[i];
    if (!l) return "";
    return l.rail === "aux" ? `FMU ${l.out + 1}` : outLabel(plan, l.out);
  };
  const toggleFlip = (i: number) => {
    setFlips((f) => ({ ...f, [i]: !f[i] }));
    setLinks((l) => (l[i] ? { ...l, [i]: { ...l[i], flip: !l[i].flip } } : l));
  };
  const toggleRed = (i: number) => {
    setReds((f) => ({ ...f, [i]: !f[i] }));
    setLinks((l) => (l[i] ? { ...l, [i]: { ...l[i], red: !l[i].red } } : l));
  };
  return (
    <div className="wb-task">
      <div className="small muted">
        {plan.fwName} · {plan.frameName} — 기체 그림에서 모터(그 자리 변속기의 신호선)를 누르고, 오른쪽 출력 칸을 눌러
        꽂으세요
        {hint ? ` — 모터 안의 번호 = ${outLabel(plan, 0).replace(/\d+$/, "")}번호` : ""}
      </div>
      <div className="row wrap">
        <MotorDiagram
          plan={plan}
          hint={hint}
          pick={sel}
          onPick={(i) => setSel(sel === i ? null : i)}
          tag={(i) => (links[i] ? `→ ${where(i)}` : "")}
        />
        <div className="col">
          {servo ? (
            <>
              <ServoHeader
                title={plan.fc === "pixhawk" ? "I/O PWM OUT(MAIN)" : "비행제어기 출력(M)"}
                rail="main"
                cols={cols}
                label={(k) => String(k + 1)}
                leads={leadsOn("main")}
                onCol={(k) => plug("main", k)}
              />
              {plan.fc === "pixhawk" && (
                <ServoHeader
                  title="FMU PWM OUT(AUX)"
                  rail="aux"
                  cols={8}
                  label={(k) => String(k + 1)}
                  leads={leadsOn("aux")}
                  onCol={(k) => plug("aux", k)}
                />
              )}
            </>
          ) : (
            <div className="row wrap" role="group" aria-label="비행제어기 모터 패드">
              {Array.from({ length: n }, (_, k) => {
                const who = Object.entries(links).find(([, l]) => l.out === k)?.[0];
                return (
                  <button
                    key={k}
                    data-out={`main:${k}`}
                    className={who !== undefined ? "on" : ""}
                    aria-label={`패드 ${outLabel(plan, k)}`}
                    onClick={() => plug("main", k)}
                  >
                    {outLabel(plan, k)}
                    {who !== undefined ? ` ← ${posName(n, Number(who))}` : ""}
                  </button>
                );
              })}
            </div>
          )}
          {sel !== null && (
            <div className="small ok">
              {posName(n, sel)} 변속기 신호선을 집었습니다 — 꽂을 출력 칸을 누르세요
              {servo && (
                <>
                  {" "}
                  · 지금 방향: {flips[sel] ? "신호선(흰)이 아래(− 줄)" : "신호선(흰)이 위(S 줄)"}{" "}
                  <button onClick={() => toggleFlip(sel)}>⇅ 커넥터 뒤집기</button>
                </>
              )}
            </div>
          )}
          {hint && servo && (
            <div className="small muted">
              헤더 줄: 위 S(신호) · 가운데 +(서보 레일) · 아래 −(GND). 흰 선이 S 줄로 가게 꽂습니다.
            </div>
          )}
        </div>
      </div>
      <ul className="small">
        {Array.from({ length: n }, (_, i) => (
          <li key={i}>
            {posName(n, i)}({spinsCw(i, plan.firstCw) ? "↻" : "↺"}) 변속기 → {links[i] ? where(i) : "아직 안 꽂음"}
            {servo && links[i] && (links[i].flip ? " · ⚠ 뒤집힘" : " · 흰 선 S 줄")}
            {servo && links[i] && (
              <button className="small" onClick={() => toggleFlip(i)} aria-label={`${posName(n, i)} 리드 뒤집기`}>
                ⇅
              </button>
            )}
            {servo && plan.info.escBec && (
              <button className="small" onClick={() => toggleRed(i)} aria-label={`${posName(n, i)} 빨강 선`}>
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
            : "이 변속기에는 BEC가 없어 빨강 선이 비어 있습니다(신호·GND만 씀). 비행제어기도 서보 레일에 전원을 주지 않으니, 서보를 쓸 때만 따로 BEC를 레일에 물립니다."}
        </div>
      )}
      <button className="on" disabled={!complete} onClick={() => done(judgeSignal(plan, links))}>
        꽂은 대로 끝내기
      </button>
    </div>
  );
}

/** 4-in-1: 8핀 JST-SH 케이블을 비행제어기의 맞는 소켓에(핀 수가 다르면 들어가지 않는다), 모터 번호는 변속기 모서리 패드 */
export function HarnessTask({ plan, hint, done }: { plan: Plan; hint: boolean; done: Done }) {
  const [sock, setSock] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const SOCKETS = [
    { id: "esc", label: "ESC 소켓(8핀 SH)", pins: 8 },
    { id: "vtx", label: "HD 영상 송신기 소켓(6핀 SH)", pins: 6 },
  ];
  return (
    <div className="wb-task">
      <div className="small">
        4-in-1 변속기 케이블: 8핀 JST-SH(1.0mm) — VBAT · GND · 전류 · 텔레메트리 · M1 · M2 · M3 · M4. 비행제어기는 이
        VBAT로 자기 5V·9V를 만듭니다(비행제어기 전원도 이 케이블로).
      </div>
      <div className="row wrap" role="group" aria-label="비행제어기 소켓">
        {SOCKETS.map((s) => (
          <button
            key={s.id}
            className={sock === s.id ? "on" : ""}
            onClick={() => {
              if (s.pins !== 8) return setMsg(`✗ ${s.label}은 ${s.pins}핀 — 8핀 플러그가 들어가지 않습니다`);
              setSock(s.id);
              setMsg("✓ 딸깍 — 끝까지 들어갔습니다(SH 커넥터는 한 방향으로만 들어갑니다)");
            }}
          >
            🔌 {s.label}
          </button>
        ))}
      </div>
      {msg && <div className={`small ${msg.startsWith("✓") ? "ok" : "warn"}`}>{msg}</div>}
      <div className="row wrap">
        <MotorDiagram
          plan={plan}
          hint={hint}
          tag={(i) => (hint ? `변속기 ${outLabel(plan, motorNo(plan, i) - 1)} 모서리` : "")}
        />
        <div className="small muted col" style={{ maxWidth: 260 }}>
          <div>
            모터 번호는 모터선을 납땜한 변속기 모서리 패드(M1~M4)로 정해졌습니다. Betaflight 기본: M1 뒤 오른쪽 ↻ · M2
            앞 오른쪽 ↺ · M3 뒤 왼쪽 ↺ · M4 앞 왼쪽 ↻.
          </div>
          <div>설정 프로그램의 모터 탭에서 M1부터 하나씩 돌려 그 모서리·방향이 맞는지 봅니다.</div>
          {hint && <div>변속기를 돌려 달아 번호가 어긋났다면 Betaflight에서 모터 순서를 다시 정할 수 있습니다.</div>}
        </div>
      </div>
      <button className="on" disabled={!sock} onClick={() => done({ faults: [], notes: [] })}>
        케이블을 당겨 보고 끝내기
      </button>
    </div>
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

const FPV_PADS: FcPad[] = ["5V", "9V", "VBAT", "G", "T1", "R1", "T2", "R2"];
const MODE_NAME: Record<RxMode, string> = {
  crsf: "CRSF(ELRS) — UART 양방향",
  sbus: "SBUS — 반전된 직렬 한 선",
  pwm: "PWM — 채널마다 3핀 선",
};

/** 3D 미리보기용: 패드 이름을 미리보기가 아는 이름으로 */
function liveLinks(l: Record<string, string>) {
  const m = (v: string) => (/^R|^RX/.test(v) ? "RX" : /^T|^TX/.test(v) ? "TX" : v === "G" || v === "GND" ? "GND" : v);
  return Object.fromEntries(Object.entries(l).map(([k, v]) => [k === "SBUS" ? "TX" : k, m(v)]));
}

/** 포트 고르기(커넥터 모양·핀 수가 맞아야 들어간다) */
function PortPick({
  ports,
  plug,
  port,
  setPort,
  hint,
}: {
  ports: Port[];
  plug: { conn: Port["conn"]; pins: number; name: string };
  port: string | null;
  setPort: (p: string) => void;
  hint: boolean;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div>
      <div className="row wrap" role="group" aria-label="비행제어기 포트">
        {ports.map((p) => (
          <button
            key={p.id}
            className={port === p.id ? "on" : ""}
            aria-label={`포트 ${p.label}`}
            title={p.pinout ? p.pinout.map((x, k) => `${k + 1} ${x}`).join(" · ") : p.what}
            onClick={() => {
              if (!fits(plug, p)) {
                setMsg(
                  `✗ ${plug.name}는 ${p.label}에 들어가지 않습니다(${p.conn === "servo3" ? "3핀 헤더" : p.conn === "own" ? "전용 커넥터" : `${p.pins}핀`})`,
                );
                return;
              }
              setMsg(null);
              setPort(p.id);
            }}
          >
            {p.label}
            {p.conn === "gh" ? ` · GH ${p.pins}핀` : p.conn === "servo3" ? " · 3핀" : ""}
          </button>
        ))}
      </div>
      {msg && <div className="small warn">{msg}</div>}
      {hint && port && (
        <div className="small muted">
          {(() => {
            const p = ports.find((x) => x.id === port)!;
            return `${p.label}: ${p.what}${p.pinout ? ` — 핀 ${p.pinout.map((x, k) => `${k + 1} ${x}`).join(" · ")}` : ""}`;
          })()}
        </div>
      )}
    </div>
  );
}

/** 수신기 배선: 방식 고르기 → (FPV) 패드에 선 / (Pixhawk·방제기) 포트에 커넥터, 필요하면 반전기·PPM 인코더 */
export function RxTask({
  plan,
  hint,
  done,
  step,
  kitLeft,
  takeKit,
  onPads,
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  step: MutableRefObject<StepLive | null>;
  kitLeft: (id: string) => number;
  takeKit: (id: string) => void;
  /** 수신기가 차지한 패드(GPS가 같은 UART를 못 쓰게) */
  onPads: (pads: string[]) => void;
}) {
  const [mode, setMode] = useState<RxMode | null>(plan.rxModes.length === 1 ? plan.rxModes[0] : null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [inverter, setInverter] = useState(false);
  const [encoder, setEncoder] = useState(false);
  const [port, setPort] = useState<string | null>(null);
  const [chans, setChans] = useState<Record<number, number>>({});
  const [selCh, setSelCh] = useState<number | null>(null);
  useStepLive(step, { kind: "wire", device: "수신기", links: liveLinks(links) });
  const fpv = plan.fc === "fpv";
  const devPins = mode === "crsf" ? ["GND", "5V", "TX", "RX"] : mode === "sbus" ? ["GND", "5V", "SBUS"] : [];
  const ghPins = ["5V(출력)", "TX", "RX", "CTS", "RTS", "GND"];
  const ports =
    plan.fc === "agri"
      ? [...AGRI_PORTS, outPort("M8", "출력 M8(모터·서보 출력)")]
      : [...PIXHAWK_PORTS, outPort("MAIN8", "I/O PWM OUT 8(출력)")];
  const plug =
    mode === "crsf"
      ? { conn: "gh" as const, pins: 6, name: "6핀 GH 케이블" }
      : { conn: "servo3" as const, pins: 3, name: encoder ? "PPM 인코더 출력(3핀)" : "3핀 서보 케이블" };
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
              setPort(null);
            }}
          >
            {MODE_NAME[m]}
          </button>
        ))}
      </div>
      {mode && fpv && (
        <>
          <PinWire
            title="수신기 배선"
            device="수신기"
            devPins={devPins}
            pads={FPV_PADS}
            links={links}
            setLinks={setLinks}
            padNote={(p) => (PAD_V[p as FcPad] ? `(${PAD_V[p as FcPad]}V)` : undefined)}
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
            {plug.name}를 꽂을 포트{mode === "pwm" && !encoder ? " (인코더 없이 CH1 선만 꽂게 됩니다)" : ""}
          </div>
          <PortPick ports={ports} plug={plug} port={port} setPort={setPort} hint={hint} />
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

function outPort(id: string, label: string): Port {
  return {
    id,
    label,
    conn: "servo3",
    pins: 3,
    pinout: ["신호", "+(서보 레일)", "GND"],
    what: "출력 헤더 — 입력이 아님",
  };
}

/** GPS: FPV는 패드(UART + I²C), Pixhawk·방제기는 커넥터를 포트에 */
export function GpsTask({
  plan,
  hint,
  done,
  step,
  taken,
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  step: MutableRefObject<StepLive | null>;
  taken: string[];
}) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const [port, setPort] = useState<string | null>(null);
  useStepLive(step, { kind: "wire", device: "GPS", links: liveLinks(links) });
  const compass = plan.info.gpsCompass !== false;
  if (plan.gpsPlug === "pads") {
    const devPins = ["GND", "5V", "TX", "RX", ...(compass ? ["SDA", "SCL"] : [])];
    const pads = [...FPV_PADS, ...(compass ? ["SDA", "SCL"] : [])];
    // 수신기가 쓰는 UART(같은 번호의 T·R)는 쓸 수 없다
    const busy = new Set(taken.flatMap((p) => (/^[TR]\d$/.test(p) ? [`T${p.slice(1)}`, `R${p.slice(1)}`] : [])));
    return (
      <div className="wb-task">
        <div className="small muted">{plan.info.gpsName ?? "GPS"}의 선 끝을 비행제어기 패드에 대세요</div>
        <PinWire
          title="GPS 배선"
          device="GPS"
          devPins={devPins}
          pads={pads}
          links={links}
          setLinks={setLinks}
          padNote={(p) => (busy.has(p) ? "사용 중(수신기)" : PAD_V[p as FcPad] ? `(${PAD_V[p as FcPad]}V)` : undefined)}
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
  const plug = agri
    ? { conn: "own" as const, pins: 0, name: "GPS 전용 커넥터" }
    : plan.gpsPlug === "gh10"
      ? { conn: "gh" as const, pins: 10, name: "10핀 GH 플러그" }
      : plan.gpsPlug === "can"
        ? { conn: "gh" as const, pins: 4, name: "4핀 GH(CAN) 플러그" }
        : { conn: "gh" as const, pins: 6, name: "6핀 GH 플러그" };
  return (
    <div className="wb-task">
      <div className="small muted">
        {plan.info.gpsName ?? "GPS"} — {plug.name}를 맞는 포트에 꽂으세요
      </div>
      <PortPick ports={agri ? AGRI_PORTS : PIXHAWK_PORTS} plug={plug} port={port} setPort={setPort} hint={hint} />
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
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  buildId: string;
  cells: number;
}) {
  if (plan.power === "pm") return <PmTask hint={hint} done={done} plan={plan} />;
  if (plan.power === "pdb") return <PdbTask hint={hint} done={done} plan={plan} />;
  return <AgriPowerTask plan={plan} hint={hint} done={done} buildId={buildId} cells={cells} />;
}

function PmTask({ plan, hint, done }: { plan: Plan; hint: boolean; done: Done }) {
  const [port, setPort] = useState<string | null>(null);
  return (
    <div className="wb-task">
      <div className="small muted">
        {plan.info.pmName ?? "전원 모듈"}: 배터리 → 전원 모듈 → 분배 보드. 전원 모듈의 6핀 GH 케이블을 비행제어기 포트에
        꽂으세요
      </div>
      <PortPick
        ports={PIXHAWK_PORTS}
        plug={{ conn: "gh", pins: 6, name: "전원 모듈 6핀 GH" }}
        port={port}
        setPort={setPort}
        hint={hint}
      />
      {hint && (
        <div className="small muted">
          POWER 포트 핀: 5V · 5V · 전류 · 전압 · GND · GND. TELEM 포트 핀: 5V(출력) · TX · RX · CTS · RTS · GND — 모양은
          같아도 다른 포트입니다.
        </div>
      )}
      <div className="row wrap">
        <button className="on" disabled={!port} onClick={() => done(judgePmPort(port, null))}>
          꽂은 대로 끝내기
        </button>
        <button onClick={() => done(judgePmPort(null, "bec"))}>전원 모듈 대신 BEC를 서보 레일(+·−)에 물리기</button>
      </div>
    </div>
  );
}

function PdbTask({ plan, hint, done }: { plan: Plan; hint: boolean; done: Done }) {
  const [src, setSrc] = useState<"VBAT" | "5V" | null>(null);
  const [dst, setDst] = useState<"VBAT" | "5V" | null>(null);
  const [gnd, setGnd] = useState<"G" | "5V" | null>(null);
  const opt = <T extends string>(cur: T | null, set: (v: T) => void, vals: [T, string][], label: string) => (
    <div className="row wrap" role="radiogroup" aria-label={label}>
      <span className="small">{label}</span>
      {vals.map(([v, n]) => (
        <button key={v} className={cur === v ? "on" : ""} onClick={() => set(v)}>
          {n}
        </button>
      ))}
    </div>
  );
  return (
    <div className="wb-task">
      <div className="small muted">분배 보드에서 비행제어기로 전원선 두 가닥(빨강 +, 검정 −)을 납땜합니다</div>
      {opt(
        src,
        setSrc,
        [
          ["VBAT", "분배 보드 VBAT(배터리 전압)"],
          ...(plan.info.pdbBec !== false ? ([["5V", "분배 보드 5V(BEC)"]] as ["5V", string][]) : []),
        ],
        "빨강 선 시작",
      )}
      {opt(
        dst,
        setDst,
        [
          ["VBAT", "비행제어기 VBAT 입력 패드"],
          ["5V", "비행제어기 5V 패드"],
        ],
        "빨강 선 끝",
      )}
      {opt(
        gnd,
        setGnd,
        [
          ["G", "비행제어기 G 패드"],
          ["5V", "비행제어기 5V 패드"],
        ],
        "검정 선 끝",
      )}
      {hint && (
        <div className="small muted">
          VBAT → VBAT 입력(비행제어기 BEC가 5V를 만듦) 또는 5V(BEC) → 5V 패드. 배터리 전압을 5V 패드에 넣으면 탑니다.
        </div>
      )}
      <button
        className="on"
        disabled={!src || !dst || !gnd}
        onClick={() => done(judgePdbPower({ src: src!, dst: dst!, gnd: gnd! }))}
      >
        납땜하고 끝내기
      </button>
    </div>
  );
}

function AgriPowerTask({
  plan,
  hint,
  done,
  buildId,
  cells,
}: {
  plan: Plan;
  hint: boolean;
  done: Done;
  buildId: string;
  cells: number;
}) {
  const n = plan.rotors;
  const initial = useMemo(() => agriVolts(buildId, cells), [buildId, cells]);
  const [volts, setVolts] = useState<[number, number]>(initial);
  const [measured, setMeasured] = useState(false);
  const [topo, setTopo] = useState<AgriTopo | null>(null);
  const [feed, setFeed] = useState<FcFeed | null>(null);
  const [groups, setGroups] = useState<Record<number, "A" | "B">>(() =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [i, "A"])),
  );
  useEffect(() => setVolts(initial), [initial]);
  const diff = Math.abs(volts[0] - volts[1]);
  return (
    <div className="wb-task">
      <div className="small muted">
        같은 배터리 두 개({plan.info.battName ?? `${cells}S`})를 어떻게 이을지 고르고, 비행제어기(PMU) 전원을 정하세요
      </div>
      <div className="row wrap">
        <button onClick={() => setMeasured(true)}>📟 두 배터리 전압 재기</button>
        {measured && (
          <span className="small">
            배터리 A {volts[0].toFixed(1)}V · 배터리 B {volts[1].toFixed(1)}V
            {hint && diff > 0.3 ? ` — 차이 ${diff.toFixed(1)}V: 한쪽이 덜 충전되었습니다` : ""}
          </span>
        )}
        {measured && diff > 0.3 && (
          <button
            onClick={() => {
              const hi = Math.max(...volts);
              setVolts([hi, Math.round((hi - 0.1) * 10) / 10]);
            }}
          >
            🔋 덜 찬 배터리를 충전된 것으로 바꾸기
          </button>
        )}
      </div>
      <div className="row wrap" role="radiogroup" aria-label="배터리 연결">
        {(
          [
            ["parallel", "병렬 — 전원 보드에서 + 끼리 · − 끼리"],
            ["split", "두 계통 — 배터리마다 모터 묶음"],
            ["series", "직렬 — + 를 다른 배터리 − 에"],
          ] as [AgriTopo, string][]
        ).map(([k, t]) => (
          <button key={k} className={topo === k ? "on" : ""} onClick={() => setTopo(k)}>
            {t}
          </button>
        ))}
      </div>
      {topo === "split" && (
        <div className="row wrap">
          <MotorDiagram
            plan={plan}
            hint={hint}
            onPick={(i) => setGroups((g) => ({ ...g, [i]: g[i] === "A" ? "B" : "A" }))}
            color={(i) => (groups[i] === "A" ? "#2f5f9e" : "#9e5f2f")}
            tag={(i) => `배터리 ${groups[i]}`}
          />
          <div className="small muted col" style={{ maxWidth: 240 }}>
            <div>모터를 눌러 배터리 A(파랑)·B(갈색)를 바꿉니다.</div>
            {hint && (
              <div>
                묶음마다 ↻ 시계와 ↺ 반시계 모터가 같은 수여야 한쪽 배터리가 처져도 기수가 돌지 않습니다(이웃한 모터끼리
                묶음).
              </div>
            )}
          </div>
        </div>
      )}
      {topo && topo !== "series" && (
        <div className="row wrap" role="radiogroup" aria-label="비행제어기 전원">
          <span className="small">비행제어기(PMU) 전원</span>
          {(
            [
              ["both", topo === "parallel" ? "합친 전원 버스에서" : "두 배터리에서 함께(다이오드로)"],
              ["A", "배터리 A에서만"],
              ["B", "배터리 B에서만"],
            ] as [FcFeed, string][]
          ).map(([k, t]) => (
            <button key={k} className={feed === k ? "on" : ""} onClick={() => setFeed(k)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {hint && (
        <div className="small muted">
          병렬은 두 배터리 전압이 거의 같아야 합니다(다르면 꽂는 순간 큰 전류). 두 계통은 한쪽이 먼저 다 되면 그 묶음
          모터가 멈추므로 똑같이 충전한 배터리를 쓰고, 두 배터리 전압을 모두 감시합니다. 직렬은 전압이 두 배가 됩니다.
        </div>
      )}
      <button
        className="on"
        disabled={!topo || (topo !== "series" && !feed)}
        onClick={() => {
          const r = judgeAgriPower(plan, { topo: topo!, groups, feed: feed ?? "both", volts });
          if (!measured) r.notes.push("배터리를 잇기 전에 두 배터리 전압을 재서 맞는지 확인합니다");
          done(r);
        }}
      >
        이어서 끝내기
      </button>
    </div>
  );
}
