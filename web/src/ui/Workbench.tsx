// 조립 작업대(제작 시뮬레이터): 저장한 조립 기체를 실제 순서대로 조립한다.
// 공구를 골라 볼트를 정해진 토크로 조이고(꾹 눌러 조이다 놓기), 인두 온도·가열 시간·납 양을 맞춰 납땜하고,
// 비행제어기 방향·UART 배선(TX↔RX)·배터리 극성을 맞추고, 멀티미터로 단락을 검사한 뒤 프롭을 회전 방향에 맞게 단다.
// 실수는 결함으로 남아(Fault) 시험 비행에서 드러난다.
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Preview } from "./BuildPreview";
import type { BoltLive, BuildVisual, PartGroup, SolderLive, SolderQuality, StepLive } from "../scene/builtdrone";
import type { SavedBuild } from "../build/builds";
import {
  FAULT_TEXT,
  TOOL_NAME,
  assemblySteps,
  judgeBolt,
  judgeSolder,
  solderNeed,
  motorSpinsCw,
  type Fault,
  type Step,
  type Tool,
} from "../build/assembly";

const ORDER: PartGroup[] = ["frame", "motors", "stack", "wiring", "electronics", "battery", "props"];

/** 꾹 누르고 있는 동안 값이 오른다(토크·가열·납 양) */
function useHold(rate: number, max: number) {
  const [v, setV] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!held) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setV((x) => Math.min(max, x + rate * dt));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [held, rate, max]);
  const bind = {
    onPointerDown: (e: React.PointerEvent) => {
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      setHeld(true);
    },
    onPointerUp: () => setHeld(false),
    onPointerLeave: () => setHeld(false),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setHeld(true);
      }
    },
    onKeyUp: (e: React.KeyboardEvent) => e.code === "Space" && setHeld(false),
  };
  return { v, held, bind, reset: () => setV(0) };
}

/** 바늘 게이지(0~max, 초록 띠 = 알맞은 범위) */
function Gauge({ v, max, band, unit }: { v: number; max: number; band: [number, number]; unit: string }) {
  const ang = (x: number) => -120 + (240 * Math.min(x, max)) / max;
  const arc = (a0: number, a1: number, r: number) => {
    const p = (a: number) => [50 + r * Math.sin((a * Math.PI) / 180), 55 - r * Math.cos((a * Math.PI) / 180)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1},${y1}`;
  };
  const a = ang(v);
  return (
    <svg viewBox="0 0 100 70" className="wb-gauge" aria-label={`${v.toFixed(2)} ${unit}`}>
      <path d={arc(-120, 120, 40)} stroke="#555" strokeWidth="6" fill="none" />
      <path d={arc(ang(band[0]), ang(band[1]), 40)} stroke="#3fbf6f" strokeWidth="6" fill="none" />
      <line
        x1="50"
        y1="55"
        x2={50 + 36 * Math.sin((a * Math.PI) / 180)}
        y2={55 - 36 * Math.cos((a * Math.PI) / 180)}
        stroke="#ffb347"
        strokeWidth="2.5"
      />
      <text x="50" y="68" textAnchor="middle" fontSize="10" fill="#ddd">
        {v.toFixed(2)} {unit}
      </text>
    </svg>
  );
}

type Done = (r: { faults: Fault[]; notes: string[] }) => void;

function BoltTask({
  step,
  tool,
  done,
  live,
}: {
  step: Extract<Step, { kind: "bolt" }>;
  tool: Tool | null;
  done: Done;
  /** 3D 미리보기에 지금 나사(몇 번째·토크)를 알린다 */
  live: MutableRefObject<BoltLive | null>;
}) {
  const b = step.bolt;
  const [length, setLength] = useState<number | undefined>(undefined);
  const [lock, setLock] = useState(false);
  const max = b.torque[1] * 1.6;
  const hold = useHold(max / 3, max);
  const [n, setN] = useState(0);
  useEffect(() => {
    live.current = {
      step: step.id,
      n,
      torque: hold.v,
      band: b.torque,
      lengthMm: length,
      tool,
      hex: b.hex,
      lock,
    };
  }, [live, step.id, n, hold.v, b.torque, length, tool, b.hex, b.threadlock, lock]);
  useEffect(
    () => () => {
      live.current = null;
    },
    [live],
  );
  const [acc, setAcc] = useState<{ faults: Fault[]; notes: string[] }>({ faults: [], notes: [] });
  const needLen = !!b.lengths && length === undefined;
  const finishOne = () => {
    if (hold.v <= 0) return;
    const r = judgeBolt(step, { tool, length, threadlock: lock, torque: hold.v });
    const next = { faults: [...acc.faults, ...r.faults], notes: [...acc.notes, ...r.notes] };
    hold.reset();
    if (n + 1 >= b.count) {
      // 같은 결함은 한 번만
      const seen = new Set<string>();
      done({
        faults: next.faults.filter((f) => !seen.has(JSON.stringify(f)) && !!seen.add(JSON.stringify(f))),
        notes: [...new Set(next.notes)],
      });
    } else {
      setAcc(next);
      setN(n + 1);
    }
  };
  return (
    <div className="wb-task">
      <div className="small">
        나사 <b>{b.screw}</b> × {b.count}개 · 알맞은 토크 {b.torque[0]}~{b.torque[1]} N·m
      </div>
      {b.lengths && (
        <div className="row wrap" role="radiogroup" aria-label="나사 길이">
          <span className="small">나사 길이</span>
          {b.lengths.options.map((l) => (
            <button key={l} className={length === l ? "on" : ""} onClick={() => setLength(l)}>
              {l} mm
            </button>
          ))}
        </div>
      )}
      <label className="choice small">
        <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> 나사산에 고정제(청색)
        바르기
      </label>
      <div className="row">
        <Gauge v={hold.v} max={max} band={b.torque} unit="N·m" />
        <div className="col">
          <div className="small">
            {n + 1}/{b.count}번째 나사 · 들고 있는 공구: <b>{tool ? TOOL_NAME[tool] : "없음"}</b>
          </div>
          <button className="wb-hold" disabled={!tool || needLen} {...hold.bind} aria-label="꾹 눌러 조이기">
            🔩 꾹 눌러 조이기 (스페이스)
          </button>
          <button disabled={hold.v <= 0 || hold.held} onClick={finishOne}>
            다음 나사로
          </button>
          {!tool && <span className="warn small">아래 공구함에서 공구를 고르세요</span>}
          {needLen && <span className="warn small">나사 길이를 먼저 고르세요</span>}
        </div>
      </div>
    </div>
  );
}

function SolderTask({
  step,
  tool,
  done,
  live,
  results,
}: {
  step: Extract<Step, { kind: "solder" }>;
  tool: Tool | null;
  done: Done;
  /** 3D 미리보기에 지금 납땜(온도·가열·납 양)을 알린다 */
  live: MutableRefObject<SolderLive | null>;
  /** 패드마다 납땜 결과(미리보기가 결과 모양으로 그린다) */
  results: MutableRefObject<Map<string, SolderQuality[]>>;
}) {
  const sp = step.solder;
  const [temp, setTemp] = useState(300);
  const [flux, setFlux] = useState(false);
  const heat = useHold(1, 12);
  const feed = useHold(0.8, 3);
  const [joint, setJoint] = useState(0);
  const [faults, setFaults] = useState<Fault[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const canWork = tool === "iron";
  const need = solderNeed(sp, temp, flux);
  useEffect(() => {
    // 다시 하는 단계(단락 검사에서 돌아옴)는 결과를 처음부터
    if (joint === 0) results.current.set(step.id, []);
  }, [results, step.id, joint]);
  useEffect(() => {
    live.current = {
      step: step.id,
      joint,
      temp,
      heat: heat.v,
      heating: heat.held,
      feed: feed.v,
      feeding: feed.held,
      flux,
      iron: canWork,
      need,
      temps: sp.temp,
      heats: sp.heat,
    };
  }, [live, step.id, joint, temp, heat.v, heat.held, feed.v, feed.held, flux, canWork, need, sp.temp, sp.heat]);
  useEffect(
    () => () => {
      live.current = null;
    },
    [live],
  );
  // 지금 이음 상태(눈으로 보는 것과 같은 말)
  const state =
    heat.v <= 0
      ? null
      : heat.v > sp.heat[1] * 1.6 || temp > sp.temp[1] + 40
        ? "🔥 너무 오래·뜨겁게 — 패드가 타서 들뜹니다"
        : heat.v < need || temp < sp.temp[0] - 40
          ? "패드가 아직 덜 데워졌습니다 — 납을 대도 녹지 않고 뭉칩니다"
          : feed.v > 1.35
            ? "납이 넘칩니다 — 이웃 패드로 흘러 붙습니다"
            : feed.v >= 0.6
              ? "납이 패드와 선을 감싸며 퍼졌습니다 — 인두를 뗄 때입니다"
              : "녹을 만큼 데워졌습니다 — 납을 넣으세요";
  const lift = () => {
    const r = judgeSolder(sp, step.motor ?? 0, { temp, heat: heat.v, flux, solderAmount: feed.v });
    results.current.set(step.id, [...(results.current.get(step.id) ?? []).slice(0, joint), r.quality]);
    setLast(
      r.quality === "good"
        ? "✓ 매끈하고 반짝이는 원뿔 — 잘 됐습니다"
        : r.quality === "cold"
          ? "✗ 회색·울퉁불퉁 — 덜 데웠거나 납이 모자란 냉납"
          : r.quality === "bridge"
            ? "✗ 납이 넘쳐 이웃 패드에 붙었습니다(브릿지)"
            : "✗ 패드가 들떴습니다(너무 뜨겁거나 오래)",
    );
    const all = [...faults, ...r.faults];
    heat.reset();
    feed.reset();
    setFlux(false);
    if (joint + 1 >= sp.joints.length) {
      const seen = new Set<string>();
      done({ faults: all.filter((f) => !seen.has(f.kind) && !!seen.add(f.kind)), notes: [] });
    } else {
      setFaults(all);
      setJoint(joint + 1);
    }
  };
  return (
    <div className="wb-task">
      <div className="small">
        납땜 자리: <b>{sp.joints[joint]}</b> ({joint + 1}/{sp.joints.length}) · 알맞은 인두 {sp.temp[0]}~{sp.temp[1]}°C
        · 가열 {sp.heat[0]}~{sp.heat[1]}초
      </div>
      <label className="small">
        인두 온도 {temp}°C
        <input
          type="range"
          min={250}
          max={460}
          step={5}
          value={temp}
          onChange={(e) => setTemp(Number(e.target.value))}
        />
      </label>
      <div className="row wrap">
        <button className={flux ? "on" : ""} disabled={tool !== "flux" && !flux} onClick={() => setFlux(true)}>
          🧴 플럭스 바르기{tool !== "flux" && !flux ? "(플럭스를 드세요)" : ""}
        </button>
        <button className="wb-hold" disabled={!canWork} {...heat.bind}>
          🔥 인두 대고 데우기 (꾹) {heat.v.toFixed(1)}초
        </button>
        <button className="wb-hold" disabled={!canWork || heat.v < 0.5} {...feed.bind}>
          🧵 납 넣기 (꾹) {Math.round(feed.v * 100)}%
        </button>
        <button disabled={heat.v <= 0} onClick={lift}>
          인두 떼기
        </button>
      </div>
      {!canWork && <span className="warn small">공구함에서 인두를 드세요(플럭스는 먼저 바릅니다)</span>}
      <div className="wb-meter">
        <span style={{ width: `${Math.min(100, (heat.v / (sp.heat[1] * 1.6)) * 100)}%` }} className="heat" />
      </div>
      <div className="wb-meter">
        <span style={{ width: `${Math.min(100, (feed.v / 1.6) * 100)}%` }} className="feed" />
      </div>
      {state && <div className="small wb-live">{state}</div>}
      {last && <div className="small">{last}</div>}
    </div>
  );
}

/** 3D 미리보기에 이 단계 상태를 알린다(단계가 바뀌면 비운다) */
function useStepLive(step: MutableRefObject<StepLive | null>, v: StepLive) {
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

function OrientTask({ done, step }: { done: Done; step: MutableRefObject<StepLive | null> }) {
  const [deg, setDeg] = useState(90);
  useStepLive(step, { kind: "orient", deg });
  return (
    <div className="wb-task">
      <svg viewBox="-60 -60 120 120" className="wb-fc" aria-label={`비행제어기 화살표 ${deg}도`}>
        <text x="0" y="-50" textAnchor="middle" fontSize="9" fill="#9fc">
          ▲ 기체 앞
        </text>
        <g transform={`rotate(${deg})`}>
          <rect x="-30" y="-30" width="60" height="60" rx="4" fill="#151515" stroke="#666" />
          <path d="M0,-22 L10,0 L3,0 L3,20 L-3,20 L-3,0 L-10,0 Z" fill="#e8762b" />
        </g>
      </svg>
      <div className="row">
        <button onClick={() => setDeg((d) => (d + 270) % 360)}>⟲ 90° 돌리기</button>
        <button onClick={() => setDeg((d) => (d + 90) % 360)}>⟳ 90° 돌리기</button>
        <button className="on" onClick={() => done({ faults: deg ? [{ kind: "fc_yaw", deg }] : [], notes: [] })}>
          이 방향으로 고정
        </button>
      </div>
    </div>
  );
}

const PINS = ["TX", "RX", "5V", "GND"] as const;
function WireTask({ device, done, step }: { device: string; done: Done; step: MutableRefObject<StepLive | null> }) {
  const [from, setFrom] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  useStepLive(step, { kind: "wire", device, links });
  const complete = PINS.every((p) => links[p]);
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
      <div className="small">{device} 핀을 누른 뒤 비행제어기 UART 핀을 누르세요</div>
      <div className="wb-wire">
        <div className="col">
          <b className="small">{device}</b>
          {PINS.map((p) => (
            <button key={p} className={from === p ? "on" : links[p] ? "ok" : ""} onClick={() => setFrom(p)}>
              {p} {links[p] ? `→ ${links[p]}` : ""}
            </button>
          ))}
        </div>
        <div className="col">
          <b className="small">비행제어기 UART2</b>
          {PINS.map((p) => (
            <button
              key={p}
              disabled={!from}
              onClick={() => {
                if (!from) return;
                setLinks((l) => ({ ...l, [from]: p }));
                setFrom(null);
              }}
            >
              {p === "TX" ? "TX2" : p === "RX" ? "RX2" : p}
            </button>
          ))}
        </div>
      </div>
      <button className="on" disabled={!complete} onClick={check}>
        배선 끝
      </button>
    </div>
  );
}

function PolarityTask({ done, step }: { done: Done; step: MutableRefObject<StepLive | null> }) {
  const [red, setRed] = useState<"+" | "-" | null>(null);
  const [cap, setCap] = useState<"+" | "-" | null>(null);
  useStepLive(step, { kind: "polarity", red, cap });
  return (
    <div className="wb-task">
      <div className="row wrap">
        <span className="small">빨강 선을</span>
        {(["+", "-"] as const).map((p) => (
          <button key={p} className={red === p ? "on" : ""} onClick={() => setRed(p)}>
            {p === "+" ? "+ 패드" : "− 패드"}
          </button>
        ))}
      </div>
      <div className="row wrap">
        <span className="small">콘덴서 띠(−) 쪽을</span>
        {(["+", "-"] as const).map((p) => (
          <button key={p} className={cap === p ? "on" : ""} onClick={() => setCap(p)}>
            {p === "+" ? "+ 패드" : "− 패드"}
          </button>
        ))}
      </div>
      <button
        className="on"
        disabled={!red || !cap}
        onClick={() => done({ faults: red !== "+" || cap !== "-" ? [{ kind: "polarity" }] : [], notes: [] })}
      >
        납땜하고 수축 튜브 씌우기
      </button>
    </div>
  );
}

function ShortTask({
  tool,
  faults,
  rework,
  done,
  step,
}: {
  tool: Tool | null;
  faults: Fault[];
  rework: (f: Fault) => void;
  done: Done;
  step: MutableRefObject<StepLive | null>;
}) {
  const [result, setResult] = useState<string | null>(null);
  const bad = faults.find((f) => f.kind === "bridge" || f.kind === "polarity");
  useStepLive(step, { kind: "short", probing: !!result, beep: !!bad });
  return (
    <div className="wb-task">
      <button
        disabled={tool !== "multimeter"}
        onClick={() =>
          setResult(
            bad
              ? bad.kind === "bridge"
                ? `🔊 삐— 합선! 모터 ${bad.motor + 1} 납땜 자리의 브릿지`
                : "🔊 극성이 뒤바뀐 자리가 있습니다(빨강이 − 패드)"
              : "조용함 — 단락 없음. 스모크 스토퍼로 전원을 넣어도 됩니다",
          )
        }
      >
        📟 + · − 사이 통전 검사
      </button>
      {tool !== "multimeter" && <span className="warn small">공구함에서 멀티미터를 드세요</span>}
      {result && <div className="small">{result}</div>}
      <div className="row">
        {bad && result && (
          <button className="on" onClick={() => rework(bad)}>
            🔧 그 자리를 다시 작업
          </button>
        )}
        <button disabled={!result} onClick={() => done({ faults: [], notes: [] })}>
          {bad && result ? "그냥 진행(위험)" : "다음"}
        </button>
      </div>
    </div>
  );
}

function PropsTask({ rotors, done, step }: { rotors: number; done: Done; step: MutableRefObject<StepLive | null> }) {
  const [pick, setPick] = useState<Record<number, "cw" | "ccw">>({});
  const [last, setLast] = useState<number | null>(null);
  useStepLive(step, { kind: "props", picks: pick, last });
  const all = Array.from({ length: rotors }, (_, i) => i);
  const pos = (i: number) => {
    const az = ((180 / rotors + (i * 360) / rotors) * Math.PI) / 180;
    return [Math.sin(az) * 38, -Math.cos(az) * 38];
  };
  return (
    <div className="wb-task">
      <svg viewBox="-60 -60 120 120" className="wb-fc" aria-label="위에서 본 모터 배치와 회전 방향">
        <text x="0" y="-52" textAnchor="middle" fontSize="8" fill="#9fc">
          ▲ 앞
        </text>
        {all.map((i) => {
          const [x, y] = pos(i);
          const cw = motorSpinsCw(i);
          return (
            <g key={i} transform={`translate(${x},${y})`}>
              <circle r="13" fill="#222" stroke="#777" />
              <text y="4" textAnchor="middle" fontSize="10" fill="#fff">
                {i + 1}
              </text>
              <text y="-15" textAnchor="middle" fontSize="9" fill="#ffb347">
                {cw ? "↻" : "↺"}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="small muted">모터 시험에서 본 회전 방향(↻ 시계 · ↺ 반시계)에 맞는 프롭을 고르세요</div>
      {all.map((i) => (
        <div key={i} className="row">
          <span className="small">모터 {i + 1}</span>
          {(["cw", "ccw"] as const).map((d) => (
            <button
              key={d}
              className={pick[i] === d ? "on" : ""}
              onClick={() => {
                setPick((p) => ({ ...p, [i]: d }));
                setLast(i);
              }}
            >
              {d === "cw" ? "↻ 시계용 프롭" : "↺ 반시계용 프롭"}
            </button>
          ))}
        </div>
      ))}
      <button
        className="on"
        disabled={all.some((i) => !pick[i])}
        onClick={() =>
          done({
            faults: all
              .filter((i) => (pick[i] === "cw") !== motorSpinsCw(i))
              .map((i) => ({ kind: "prop_wrong", motor: i }) as Fault),
            notes: [],
          })
        }
      >
        프롭 너트 조이기
      </button>
    </div>
  );
}

const TOOLS: Tool[] = ["hex15", "hex20", "hex25", "hex30", "torque", "iron", "flux", "multimeter", "propwrench"];

export function Workbench({
  build,
  onSave,
  onClose,
}: {
  build: SavedBuild;
  /** 조립 결과(결함)를 기체에 남긴다 */
  onSave: (faults: Fault[], minutes: number) => void;
  onClose: () => void;
}) {
  const steps = useMemo(() => assemblySteps(build), [build]);
  const [idx, setIdx] = useState(0);
  const [faults, setFaults] = useState<Fault[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool | null>(null);
  const t0 = useRef(performance.now());
  const live = useRef<BoltLive | null>(null);
  const solderLive = useRef<SolderLive | null>(null);
  const solderResults = useRef(new Map<string, SolderQuality[]>());
  const stepLive = useRef<StepLive | null>(null);
  // 결함이 어느 단계에서 났는지(단락 검사에서 그 단계로 돌아가려고)
  const faultStep = useRef(new WeakMap<Fault, string>());
  const [follow, setFollow] = useState(true);
  const step = steps[idx] as Step | undefined;
  const finished = idx >= steps.length;
  const visual = (build.airframe as { build?: BuildVisual }).build ?? null;
  const rotors = ((build.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
  const visible = useMemo(() => {
    const set = new Set<PartGroup>();
    steps.slice(0, idx).forEach((s) => set.add(s.group));
    if (finished) ORDER.forEach((g) => set.add(g));
    return set;
  }, [steps, idx, finished]);
  const allIds = useMemo(() => new Set(steps.map((s) => s.id)), [steps]);
  const doneIds = useMemo(
    () => new Set((finished ? steps : steps.slice(0, idx)).map((s) => s.id)),
    [steps, idx, finished],
  );
  const done: Done = (r) => {
    if (step) for (const f of r.faults) faultStep.current.set(f, step.id);
    setFaults((f) => [...f, ...r.faults]);
    setNotes((n) => [...n, ...r.notes]);
    setIdx((i) => i + 1);
    setTool(null);
  };
  // 단락 검사에서 찾은 브릿지·극성: 그 단계로 돌아가 다시 작업(그 결함은 지운다)
  const rework = (f: Fault) => {
    const id = faultStep.current.get(f) ?? (f.kind === "bridge" ? `solder${f.motor}` : "battlead");
    const at = steps.findIndex((s) => s.id === id);
    setFaults((all) => all.filter((x) => x !== f));
    // 그 단계를 지금 자리(단락 검사 바로 앞)로 옮겨 다시 하고, 끝나면 단락 검사를 다시 한다
    const back = steps.splice(at, 1)[0];
    steps.splice(idx - 1, 0, back);
    setIdx(idx - 1);
    setTool(null);
  };
  // 에디터처럼: 떠 있는 동안 조종 키가 기체에 가지 않게(스페이스는 조이기·데우기)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape") return onClose();
      // 작업대 안의 버튼(스페이스로 꾹 누르기)에는 키가 가게 두고, 밖(조종 키)으로는 막는다
      const el = e.target as HTMLElement | null;
      if (el?.closest('[aria-label="조립 작업대"]')) return;
      if (e.code !== "Tab") e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  const minutes = (performance.now() - t0.current) / 60000;
  return (
    <div
      className="panel builder wb"
      role="dialog"
      aria-label="조립 작업대"
      // 작업대 안에서 누른 키는 여기서 멈춰 조종 키(창 전체 단축키)로 가지 않게
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <div className="row builder-head">
        <strong>🔧 조립 작업대 — {build.name}</strong>
        <span className="muted small">
          {Math.min(idx, steps.length)}/{steps.length}단계 · 실수 {faults.length}
        </span>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="builder-body">
        <ol className="wb-steps small">
          {steps.map((s, i) => (
            <li key={s.id + i} className={i < idx ? "ok" : i === idx ? "on" : "muted"}>
              {i < idx ? "✓ " : ""}
              {s.title}
            </li>
          ))}
        </ol>
        <div className="builder-view">
          <Preview
            visual={visual}
            airframe={build.airframe}
            assembly={{
              visible,
              highlight: step?.group ?? null,
              done: doneIds,
              steps: allIds,
              current: finished ? null : (step?.id ?? null),
              live,
              solder: solderLive,
              solderResults: solderResults.current,
              step: stepLive,
              follow,
            }}
          />
          <div className="row small muted">
            <span>끌어서 돌리기 · 휠로 확대</span>
            <button className={follow ? "on" : ""} aria-pressed={follow} onClick={() => setFollow((f) => !f)}>
              🎯 작업 자리 따라 보기
            </button>
          </div>
          <div className="wb-tools" role="toolbar" aria-label="공구함">
            {TOOLS.map((t) => (
              <button key={t} className={tool === t ? "on" : ""} onClick={() => setTool(t)}>
                {TOOL_NAME[t]}
              </button>
            ))}
          </div>
        </div>
        <div className="builder-report">
          {!finished && step ? (
            <>
              <div className="builder-status">{step.title}</div>
              <div className="muted small">💡 {step.tip}</div>
              {step.kind === "bolt" && <BoltTask key={step.id + idx} step={step} tool={tool} done={done} live={live} />}
              {step.kind === "solder" && (
                <SolderTask
                  key={step.id + idx}
                  step={step}
                  tool={tool}
                  done={done}
                  live={solderLive}
                  results={solderResults}
                />
              )}
              {step.kind === "orient" && <OrientTask key={step.id + idx} done={done} step={stepLive} />}
              {step.kind === "wire" && (
                <WireTask key={step.id + idx} device={step.device} done={done} step={stepLive} />
              )}
              {step.kind === "polarity" && <PolarityTask key={step.id + idx} done={done} step={stepLive} />}
              {step.kind === "short" && (
                <ShortTask
                  key={step.id + idx}
                  tool={tool}
                  faults={faults}
                  rework={rework}
                  done={done}
                  step={stepLive}
                />
              )}
              {step.kind === "props" && <PropsTask key={step.id + idx} rotors={rotors} done={done} step={stepLive} />}
            </>
          ) : (
            <>
              <div className={`builder-status ${faults.length ? "warn" : "ok"}`}>
                {faults.length ? `⚠️ 조립 끝 — 결함 ${faults.length}곳` : "✓ 조립 끝 — 결함 없음"}
              </div>
              <div className="small">걸린 시간 {minutes.toFixed(1)}분</div>
              <ul className="builder-issues">
                {faults.map((f, i) => (
                  <li key={i} className="bad">
                    ⛔ {"motor" in f && f.motor !== undefined ? `모터 ${f.motor + 1}: ` : ""}
                    {FAULT_TEXT[f.kind]}
                  </li>
                ))}
                {[...new Set(notes)].map((n) => (
                  <li key={n} className="warn">
                    ⚠️ {n}
                  </li>
                ))}
              </ul>
              <div className="row">
                <button className="on" onClick={() => onSave(faults, minutes)}>
                  이 상태로 기체에 남기기
                </button>
                <button
                  onClick={() => {
                    setIdx(0);
                    setFaults([]);
                    setNotes([]);
                    t0.current = performance.now();
                  }}
                >
                  처음부터 다시 조립
                </button>
              </div>
              <div className="muted small">
                남긴 결함은 시험 비행에서 그대로 드러납니다(다음 단계: 설정·모터 시험·PID·첫 비행).
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
