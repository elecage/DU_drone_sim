// 정비 작업대(실습형): 공구함의 공구를 기체의 자리(점)에 대어 점검하고(손끝·셀 체커·토크 드라이버),
// 프롭 렌치·육각렌치·인두로 떼어 낸 뒤 부품함의 새 부품을 달아 정해진 토크로 조이고 납땜한다.
// 연습: 이 기체가 날며 닳은 그대로(멀쩡하면 연습용 고장을 넣는다). 평가: 시작할 때마다 다른 고장 3가지를 숨겨 두고 채점.
import { useEffect, useMemo, useRef, useState } from "react";
import { Preview, type PreviewApi } from "./BuildPreview";
import { KitIcon, ToolIcon } from "./KitIcons";
import { BoltTask, SolderTask } from "./Workbench";
import { StageCtx, type StageCtxValue } from "./Stage";
import type { HandsLive } from "../scene/connectors";
import type { Done } from "./DragTasks";
import type { BoltLive, BuildVisual, PartGroup, SolderLive, SolderQuality, StepLive } from "../scene/builtdrone";
import type { SavedBuild } from "../build/builds";
import {
  FAULT_TEXT,
  POWER_SOLDER,
  TOOL_NAME,
  assemblySteps,
  motorSpinsCw,
  type Fault,
  type Step,
  type Tool,
} from "../build/assembly";
import type { IconKey, Mistake, Report } from "../build/kit";
import { wearOf, type MaintLog, type Wear } from "../build/maintenance";
import { firstCwOf } from "../build/wiring";
import {
  batteryDead,
  inspectTool,
  josa,
  mulberry,
  problemsOf,
  scoreMaint,
  targetName,
  withProblems,
  type Target,
} from "../build/maintbench";
import { pushAssessment } from "../data/assessments";

const ALL_GROUPS: PartGroup[] = ["frame", "motors", "stack", "wiring", "electronics", "battery", "props"];
const TOOLS: Tool[] = [
  "hand",
  "cellcheck",
  "charger",
  "torque",
  "hex15",
  "hex20",
  "hex25",
  "hex30",
  "propwrench",
  "iron",
  "flux",
];

/** 점검 안내 글(조사까지) */
const INSPECT_BY: Partial<Record<Tool, string>> = {
  hand: "손끝·눈으로",
  cellcheck: "셀 체커로",
  torque: "토크 드라이버로",
};

/** 부품함(새 부품·떼어 낸 부품·맞지 않는 부품) */
interface TrayItem {
  id: string;
  name: string;
  icon: IconKey;
  count: number;
  decoy?: string;
}

type Held = { kind: "item"; id: string } | { kind: "tool"; id: Tool };

/** 점검해서 본 것: 평가 모드에서는 관찰(text)만, 연습 모드는 판단(ok·advice)도 */
interface Seen {
  ok: boolean;
  text: string;
  advice?: string;
}

function cellVolts(w: Wear, cells: number, seed: string): number[] {
  const r = mulberry([...seed].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const base = 4.16 - Math.min(0.08, (w.battIr - 1) * 0.2);
  const low = Math.floor(r() * cells);
  return Array.from({ length: cells }, (_, k) =>
    k === low ? base - w.cellDiff / 1000 : base - (r() * Math.min(w.cellDiff, 12)) / 1000,
  );
}

/** 자리에 맞는 공구로 점검했을 때 보이는 것 */
function observe(t: Target, w: Wear, cells: number, seed: string): Seen {
  let m: RegExpExecArray | null;
  if ((m = /^props(\d+)$/.exec(t))) {
    const d = w.props[Number(m[1])];
    return d > 0.5
      ? { ok: false, text: "앞전에 이가 빠지고 끝에 실금이 있습니다", advice: "불균형 진동 — 새 프롭으로 교체" }
      : d > 0.25
        ? { ok: true, text: "자잘한 흠집이 있습니다", advice: "쓸 만함 — 다음 점검 때 다시 보기" }
        : { ok: true, text: "매끈하고 휜 곳이 없습니다" };
  }
  if ((m = /^motor(\d+)$/.exec(t))) {
    const d = w.bearings[Number(m[1])];
    return d > 0.7
      ? { ok: false, text: "드르륵 걸리는 느낌과 쇳소리가 납니다", advice: "베어링 마모 — 모터 교체" }
      : d > 0.45
        ? { ok: true, text: "조금 거칠게 돕니다", advice: "쓸 만함 — 곧 교체 시기" }
        : { ok: true, text: "부드럽게 돌고 조용합니다" };
  }
  if (t === "arms")
    return w.sinceBoltCheck > 300
      ? {
          ok: false,
          text: `지난 점검 뒤 ${Math.round(w.sinceBoltCheck)}분 비행 — 토크를 걸자 볼트 여러 개가 돌아갑니다`,
          advice: "풀림 — 고정제를 바르고 정해진 토크로 다시 조이기",
        }
      : { ok: true, text: `지난 점검 뒤 ${Math.round(w.sinceBoltCheck)}분 — 돌아가는 볼트가 없습니다` };
  if (t === "battery") {
    const v = cellVolts(w, cells, seed);
    const ir = Math.round((w.battIr - 1) * 100);
    const text = `셀 ${v.map((x) => x.toFixed(2)).join(" / ")} V · 내부 저항 +${ir}% · 충방전 ${w.battCycles}회`;
    if (batteryDead(w)) {
      // 실제로 넘은 기준만 말한다
      const why = [w.cellDiff > 100 ? "셀 차이 100mV 넘음" : "", w.battIr > 1.35 ? "내부 저항 +35% 넘음" : ""]
        .filter(Boolean)
        .join("·");
      return { ok: false, text, advice: `${why} — 배터리 교체(충전해도 다시 벌어짐)` };
    }
    return w.cellDiff > 30
      ? { ok: false, text, advice: "셀 차이 30mV 넘음 — 밸런스 충전" }
      : { ok: true, text, advice: "셀 차이 30mV 이하 — 정상" };
  }
  if (t === "xt")
    return w.connector > 0.6
      ? { ok: false, text: "핀이 그을리고 헐겁게 물립니다", advice: "접촉 저항으로 발열 — 커넥터 새로 납땜" }
      : w.connector > 0.3
        ? { ok: true, text: "핀이 조금 변색됐지만 단단히 물립니다", advice: "쓸 만함" }
        : { ok: true, text: "깨끗하고 단단히 물립니다" };
  return { ok: true, text: "" };
}

type Task =
  | { kind: "bolt"; step: Extract<Step, { kind: "bolt" }>; then?: Task; motor?: number; arms?: boolean }
  | { kind: "solder"; step: Extract<Step, { kind: "solder" }>; motor?: number; xt?: boolean };

export function MaintBench({
  build,
  userId,
  onSave,
  onDirty,
  dropHeld,
}: {
  build: SavedBuild;
  userId?: string;
  /** 연습(이 기체의 실제 마모)으로 정비를 마치면 기체에 남긴다 */
  onSave: (b: SavedBuild) => void;
  /** 닫으면 사라질 작업이 있는지 */
  onDirty: (d: boolean) => void;
  /** Esc: 든 것이 있으면 내려놓고 true */
  dropHeld: React.RefObject<() => boolean>;
}) {
  const steps = useMemo(() => assemblySteps(build), [build]);
  const byId = useMemo(() => new Map(steps.map((s) => [s.id, s])), [steps]);
  const rotors = ((build.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
  const visual = (build.airframe as { build?: BuildVisual }).build ?? null;
  const cells = visual?.battCells ?? 6;
  const fpv = build.class === "fpv5";
  const motorStep = (i: number) => byId.get(`motor${i}`) as Extract<Step, { kind: "bolt" }> | undefined;
  // FPV는 모터선을 변속기에 납땜(떼고 다시 납땜), 중형·방제기는 총알 커넥터(손으로 뽑고 꽂기)
  const motorSolder = (i: number) => {
    const s = byId.get(`solder${i}`);
    return fpv && s?.kind === "solder" ? s : undefined;
  };
  const frameStep = byId.get("frame") as Extract<Step, { kind: "bolt" }> | undefined;
  const targets = useMemo(
    () => [
      ...Array.from({ length: rotors }, (_, i) => `props${i}`),
      ...Array.from({ length: rotors }, (_, i) => `motor${i}`),
      "arms",
      "battery",
      "xt",
    ],
    [rotors],
  );

  const [mode, setMode] = useState<"practice" | "eval" | null>(null);
  const hint = mode !== "eval";
  /** 연습용 고장을 넣었나(넣었으면 기체에는 남기지 않는다) */
  const [injected, setInjected] = useState(false);
  const [wear, setWear] = useState<Wear>(() => wearOf(build));
  const [seen, setSeen] = useState<Record<Target, Seen>>({});
  const [props, setProps] = useState<Record<number, "cw" | "ccw">>({});
  /** 모터: 달림 / 선 뗌 / 떼어 냄 */
  const [motors, setMotors] = useState<("on" | "wires_off" | "off")[]>([]);
  const [xtOn, setXtOn] = useState<"on" | "off" | "new">("on");
  const [tray, setTray] = useState<TrayItem[]>([]);
  /** 떼어 낸 부품(떼어 낼 때마다 따로): 마모·방향 — 다시 달면 그대로 */
  const removed = useRef(new Map<string, { wear: number; dir?: "cw" | "ccw" }>());
  const seq = useRef(0);
  /** 시작할 때 자리마다 달려 있던 부품의 마모(불필요한 교체 판정: 원래 멀쩡했는데 새것으로 바꿈) */
  const orig = useRef<{ props: number[]; bearings: number[]; connector: number }>({
    props: [],
    bearings: [],
    connector: 0,
  });
  /** 새 부품을 이미 단 자리(같은 자리를 바로잡느라 두 번 바꿔도 한 번만 따진다) */
  const newUsed = useRef(new Set<string>());
  /** 정비 기록부: 점검에서 찾은 이상과 한 일 */
  const findings = useRef(new Map<string, string>());
  const actions = useRef<string[]>([]);
  const act = (t: string) => {
    if (!actions.current.includes(t)) actions.current.push(t);
  };
  const [faults, setFaults] = useState<Fault[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  /** 다시 단 모터·다시 조인 암(조립 결함 중 그 자리 것은 새로 한 결과로 바뀐다) */
  const redone = useRef(new Set<string>());
  const [task, setTask] = useState<Task | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; moved: boolean } | null>(null);
  const [dots, setDots] = useState<{ ids: string[]; x: number; y: number }[]>([]);
  const [tags, setTags] = useState<{ id: string; x: number; y: number }[]>([]);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [report, setReport] = useState<(Report & { remaining: string[]; minutes: number }) | null>(null);
  const [saved, setSaved] = useState<"no" | "ok" | "fail" | null>(null);
  const [follow, setFollow] = useState(true);
  const t0 = useRef(performance.now());
  const api = useRef<PreviewApi | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const live = useRef<BoltLive | null>(null);
  const solderLive = useRef<SolderLive | null>(null);
  const solderResults = useRef(new Map<string, SolderQuality[]>());
  const stepLive = useRef<StepLive | null>(null);
  const hands = useRef<HandsLive | null>(null);
  const dropHand = useRef<(() => boolean) | null>(null);
  const [stageCtx] = useState<StageCtxValue>(() => ({ box: stage, api, hands, drop: dropHand }));
  const seedRef = useRef("0");
  const tagKey = useRef("");
  const say = (text: string, bad = false) => setMsg({ text, bad });
  const mistake = (kind: Mistake["kind"], text: string) => setMistakes((m) => [...m, { kind, text }]);

  dropHeld.current = () => {
    if (!held) return false;
    setHeld(null);
    setDrag(null);
    return true;
  };
  // 자리에 공구·부품을 한 번이라도 대서 안내가 나왔으면 하던 정비가 있는 것이다
  const dirty = !!mode && !report && msg !== null;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const natural = (i: number): "cw" | "ccw" => (motorSpinsCw(i, firstCwOf(build)) ? "cw" : "ccw");
  const start = (m: "practice" | "eval") => {
    const base = wearOf(build);
    const seed = (Math.random() * 2 ** 32) >>> 0;
    seedRef.current = String(seed);
    let w = base;
    let inj = false;
    if (m === "eval") {
      w = withProblems(base, seed, 3);
      inj = true;
    } else if (problemsOf(base).length === 0) {
      w = withProblems(base, seed, 2);
      inj = true;
    }
    const pk: Record<number, "cw" | "ccw"> = {};
    for (let i = 0; i < rotors; i++) pk[i] = natural(i);
    setWear(w);
    setInjected(inj);
    setProps(pk);
    setMotors(Array(rotors).fill("on"));
    setXtOn("on");
    setSeen({});
    setFaults([]);
    setNotes([]);
    setMistakes([]);
    setTask(null);
    setTool(null);
    setHeld(null);
    setReport(null);
    setSaved(null);
    setMsg(null);
    removed.current = new Map();
    seq.current = 0;
    orig.current = { props: [...w.props], bearings: [...w.bearings], connector: w.connector };
    newUsed.current = new Set();
    findings.current = new Map();
    actions.current = [];
    redone.current = new Set();
    checked.current = new Set();
    solderResults.current = new Map();
    const half = Math.ceil(rotors / 2);
    const big = build.class === "fpv5" ? "6인치 프롭" : build.class === "mid" ? "5인치 레이싱 프롭" : "10인치 프롭";
    setTray([
      { id: "new_prop_cw", name: "새 프롭 ↻ 시계용", icon: "prop_cw", count: half },
      { id: "new_prop_ccw", name: "새 프롭 ↺ 반시계용", icon: "prop_ccw", count: rotors - half },
      { id: "new_motor", name: "새 모터(같은 모델)", icon: "motor", count: 1 },
      { id: "new_battery", name: "새 배터리", icon: "battery", count: 1 },
      { id: "new_xt", name: "새 XT 커넥터", icon: "pigtail", count: 1 },
      {
        id: "decoy_prop",
        name: big,
        icon: "prop_big",
        count: 2,
        decoy: "이 기체의 프롭과 크기가 다릅니다 — 같은 크기·피치로 바꿉니다",
      },
      {
        id: "decoy_motor",
        name: "KV가 다른 모터",
        icon: "motor",
        count: 1,
        decoy: "KV가 다르면 이 모터만 더 빨리(느리게) 돌아 기체가 기웁니다 — 같은 모델로 바꿉니다",
      },
    ]);
    stepLive.current = { kind: "props", picks: pk, last: null };
    t0.current = performance.now();
    setMode(m);
  };
  useEffect(() => {
    stepLive.current = { kind: "props", picks: props, last: null };
  }, [props]);

  const take = (id: string) => setTray((t) => t.map((x) => (x.id === id ? { ...x, count: x.count - 1 } : x)));
  const put = (it: TrayItem) =>
    setTray((t) => {
      const e = t.find((x) => x.id === it.id);
      return e ? t.map((x) => (x.id === it.id ? { ...x, count: x.count + 1 } : x)) : [...t, it];
    });
  /** 한 번이라도 점검한 자리(채점: 점검하지 않고 넘어간 자리) */
  const checked = useRef(new Set<Target>());
  const look = (t: Target) => {
    checked.current.add(t);
    const o = observe(t, wear, cells, seedRef.current);
    if (!o.ok && !findings.current.has(t)) findings.current.set(t, `${targetName(t)}: ${o.text}`);
    setSeen((s) => ({ ...s, [t]: o }));
  };
  /** 겹친 자리(프롭·모터는 같은 곳): 든 것에 맞는 자리로 */
  const pickSlot = (h: Held, ids: string[]) => {
    if (ids.length === 1) return ids[0];
    const motorFirst =
      h.kind === "item"
        ? /motor/.test(h.id)
        : h.id === "hand"
          ? ids.some((id) => /^props(\d+)$/.test(id) && !props[Number(id.slice(5))])
          : /^hex/.test(h.id) || h.id === "torque" || h.id === "iron";
    return ids.find((id) => (motorFirst ? /^motor/.test(id) : /^props/.test(id))) ?? ids[0];
  };

  /** 공구·부품을 자리에 댔다 */
  const drop = (h: Held, slots: string[]) => {
    setHeld(null);
    setDrag(null);
    if (task) return say("지금 하는 작업을 먼저 끝내세요", true);
    const t = pickSlot(h, slots);
    let m: RegExpExecArray | null;
    if (h.kind === "tool") {
      const tl = h.id;
      setTool(tl);
      // 프롭
      if ((m = /^props(\d+)$/.exec(t))) {
        const i = Number(m[1]);
        if (!props[i]) return say("이 모터에는 프롭이 없습니다 — 부품함에서 프롭을 끌어다 다세요", true);
        if (tl === "hand") {
          look(t);
          return say(`${targetName(t)}: 손끝으로 앞전·끝을 훑었습니다`);
        }
        if (tl === "propwrench") {
          const dir = props[i];
          setProps((p) => {
            const n = { ...p };
            delete n[i];
            return n;
          });
          const id = `old_prop${i}_${++seq.current}`;
          removed.current.set(id, { wear: wear.props[i], dir });
          put({
            id,
            name: `떼어 낸 프롭 ${i + 1} ${dir === "cw" ? "↻" : "↺"}`,
            icon: dir === "cw" ? "prop_cw" : "prop_ccw",
            count: 1,
          });
          return say(`${josa(targetName(t), "을를")} 떼어 부품함에 두었습니다`);
        }
        mistake("wrong_tool", `${targetName(t)}에 ${TOOL_NAME[tl]}`);
        return say(hint ? `✗ 프롭은 손끝으로 점검하고 프롭 렌치로 뗍니다` : "✗ 맞지 않는 공구입니다", true);
      }
      // 모터
      if ((m = /^motor(\d+)$/.exec(t))) {
        const i = Number(m[1]);
        const st = motors[i];
        const hex = motorStep(i)?.bolt.hex;
        if (st === "off") return say("모터를 떼어 냈습니다 — 부품함에서 모터를 끌어다 다세요", true);
        if (tl === "hand") {
          if (props[i])
            return say(
              hint ? "프롭을 떼야 모터를 손으로 돌려 볼 수 있습니다(프롭 렌치)" : "프롭이 달려 있습니다",
              true,
            );
          look(t);
          return say(`${targetName(t)}: 손으로 천천히 돌려 보았습니다`);
        }
        if (tl === "iron" && motorSolder(i)) {
          if (props[i]) {
            mistake("order", `${targetName(t)} 선 떼기 — 먼저 프롭을 떼야 함`);
            return say(
              hint ? "✗ 프롭을 먼저 떼세요(전원 작업 중 프롭은 늘 뗀다)" : "✗ 아직 그 작업을 할 순서가 아닙니다",
              true,
            );
          }
          if (st === "wires_off") return say("모터선은 이미 뗐습니다");
          setMotors((x) => x.map((v, k) => (k === i ? "wires_off" : v)));
          return say(`${targetName(t)} 선 3가닥을 인두로 녹여 뗐습니다 — 이제 모터 볼트를 풉니다`);
        }
        if (tl === "torque") {
          // 토크 드라이버는 조임 확인(떼는 것은 맞는 육각렌치로)
          return say(
            `${targetName(t)} 볼트에 토크를 걸어 보았습니다 — 돌아가는 볼트가 없습니다${hint ? "(모터를 떼려면 맞는 육각렌치로 풉니다)" : ""}`,
          );
        }
        if (tl === hex) {
          if (props[i]) {
            mistake("order", `${targetName(t)} 떼기 — 먼저 프롭을 떼야 함`);
            return say(hint ? "✗ 프롭을 먼저 떼세요" : "✗ 아직 그 작업을 할 순서가 아닙니다", true);
          }
          if (motorSolder(i) && st === "on") {
            mistake("order", `${targetName(t)} 떼기 — 먼저 모터선을 떼야 함`);
            return say(hint ? "✗ 모터선(납땜)을 먼저 인두로 떼세요" : "✗ 아직 그 작업을 할 순서가 아닙니다", true);
          }
          setMotors((x) => x.map((v, k) => (k === i ? "off" : v)));
          const id = `old_motor${i}_${++seq.current}`;
          removed.current.set(id, { wear: wear.bearings[i] });
          put({ id, name: `떼어 낸 모터 ${i + 1}`, icon: "motor", count: 1 });
          return say(
            `${targetName(t)} 볼트를 풀어 떼어 냈습니다${motorSolder(i) ? "" : "(총알 커넥터도 뽑음)"} — 부품함에 두었습니다`,
          );
        }
        if (/^hex/.test(tl)) {
          mistake("wrong_tool", `${targetName(t)} 볼트에 ${TOOL_NAME[tl]}`);
          return say(hint ? `✗ 렌치 크기가 맞지 않습니다 — 나사 머리가 뭉개집니다` : "✗ 맞지 않는 공구입니다", true);
        }
        mistake("wrong_tool", `${targetName(t)}에 ${TOOL_NAME[tl]}`);
        return say(hint ? "✗ 모터는 프롭을 떼고 손으로 돌려 점검합니다" : "✗ 맞지 않는 공구입니다", true);
      }
      if (t === "arms") {
        if (tl !== "torque" && tl !== frameStep?.bolt.hex) {
          mistake("wrong_tool", `암 볼트에 ${TOOL_NAME[tl]}`);
          return say(hint ? "✗ 볼트는 토크 드라이버로 토크를 걸어 봅니다" : "✗ 맞지 않는 공구입니다", true);
        }
        const o = observe(t, wear, cells, seedRef.current);
        checked.current.add(t);
        setSeen((s) => ({ ...s, [t]: o }));
        if (!o.ok && frameStep) {
          setTask({ kind: "bolt", step: { ...frameStep, title: "암·모터 볼트 다시 조이기" }, arms: true });
          return say("풀린 볼트를 다시 조입니다");
        }
        // 이상이 없어도 확인했으면 점검 주기를 새로 센다
        setWear((w) => ({ ...w, sinceBoltCheck: 0 }));
        act("암·모터 볼트: 토크 확인(이상 없음)");
        return say("암·모터 볼트에 토크를 걸어 보았습니다 — 돌아가는 볼트가 없습니다");
      }
      if (t === "battery") {
        if (tl === "cellcheck") {
          look(t);
          return say("셀 체커를 밸런스 단자에 꽂았습니다");
        }
        if (tl === "charger") {
          if (batteryDead(wear)) {
            // 수명이 끝난 배터리는 충전해도 셀 차이가 금방 다시 벌어진다(그대로)
            setSeen((s) => {
              const n = { ...s };
              delete n.battery;
              return n;
            });
            return say(hint ? "충전했지만 셀 차이가 금방 다시 벌어집니다 — 다시 측정해 보세요" : "밸런스 충전했습니다");
          }
          setWear((w) => ({ ...w, cellDiff: 5 }));
          setSeen((s) => {
            const n = { ...s };
            delete n.battery;
            return n;
          });
          act("배터리: 밸런스 충전");
          return say("밸런스 충전으로 셀 전압을 맞췄습니다 — 다시 측정해 보세요");
        }
        mistake("wrong_tool", `배터리에 ${TOOL_NAME[tl]}`);
        return say(hint ? "✗ 배터리는 셀 체커로 측정하고 밸런스 충전기로 맞춥니다" : "✗ 맞지 않는 공구입니다", true);
      }
      if (t === "xt") {
        if (xtOn === "on" && tl === "hand") {
          look(t);
          return say("커넥터 핀과 전선 피복을 보았습니다");
        }
        if (xtOn === "on" && tl === "iron") {
          setXtOn("off");
          const id = `old_xt_${++seq.current}`;
          removed.current.set(id, { wear: wear.connector });
          put({ id, name: "떼어 낸 XT 커넥터", icon: "pigtail", count: 1 });
          return say("인두로 커넥터를 뗐습니다 — 새 커넥터를 끌어다 놓고 납땜합니다");
        }
        if (xtOn === "new" && tl === "iron") {
          setTask({
            kind: "solder",
            xt: true,
            step: {
              id: "xtsolder",
              title: "XT 커넥터 납땜(+ · −)",
              group: "wiring",
              kind: "solder",
              solder: POWER_SOLDER,
              tip: "굵은 전원선은 인두를 충분히 데워 컵에 납을 채우고 선을 꽂습니다. 빨강 +, 검정 −. 끝나면 수축 튜브.",
            },
          });
          return;
        }
        mistake("wrong_tool", `커넥터에 ${TOOL_NAME[tl]}`);
        return say(hint ? "✗ 커넥터는 눈·손으로 보고, 바꿀 때는 인두로 뗍니다" : "✗ 맞지 않는 공구입니다", true);
      }
      return;
    }
    // 부품
    const it = tray.find((x) => x.id === h.id);
    if (!it || it.count <= 0) return;
    if (it.decoy) {
      mistake("wrong_part", `${it.name}: ${it.decoy}`);
      return say(hint ? `✗ ${it.name} — ${it.decoy}` : "✗ 이 기체에 맞지 않는 부품입니다", true);
    }
    if ((m = /^props(\d+)$/.exec(t)) && /prop/.test(it.id)) {
      const i = Number(m[1]);
      if (props[i]) return say("이 모터에는 이미 프롭이 달려 있습니다", true);
      if (motors[i] !== "on") return say("모터를 먼저 달고 선을 이으세요", true);
      const dir: "cw" | "ccw" = it.icon === "prop_cw" ? "cw" : "ccw";
      const isNew = it.id.startsWith("new_");
      // 원래 멀쩡했던 프롭을 새것으로(같은 자리를 바로잡느라 다시 바꾸는 것은 한 번만 따진다)
      if (isNew && !newUsed.current.has(t) && (orig.current.props[i] ?? 0) <= 0.5)
        mistake("unneeded", `${targetName(t)}: 멀쩡한 프롭을 바꿈`);
      if (isNew) newUsed.current.add(t);
      if (hint && dir !== natural(i))
        say(
          `⚠ ${josa(targetName(t), "은는")} ${natural(i) === "cw" ? "시계" : "반시계"} 방향 — 반대 프롭입니다(다시 떼고 바꾸세요)`,
          true,
        );
      take(it.id);
      redone.current.add(`props${i}`);
      setProps((p) => ({ ...p, [i]: dir }));
      setWear((w) => {
        const x = structuredClone(w);
        x.props[i] = isNew ? 0 : (removed.current.get(it.id)?.wear ?? x.props[i]);
        return x;
      });
      setSeen((s) => {
        const n = { ...s };
        delete n[t];
        return n;
      });
      act(isNew ? `${targetName(t)}: 새 프롭으로 교체` : `${targetName(t)}: 떼었다가 다시 닮`);
      if (hint && dir !== natural(i)) return;
      return say(`${targetName(t)}에 ${josa(it.name.replace(/ [↻↺].*$/, ""), "을를")} 프롭 렌치로 조여 달았습니다`);
    }
    if ((m = /^motor(\d+)$/.exec(t)) && /motor/.test(it.id)) {
      const i = Number(m[1]);
      if (motors[i] !== "off") return say("모터가 아직 달려 있습니다 — 먼저 떼어 내세요", true);
      const isNew = it.id === "new_motor";
      if (isNew && !newUsed.current.has(t) && (orig.current.bearings[i] ?? 0) <= 0.7)
        mistake("unneeded", `${targetName(t)}: 멀쩡한 모터를 바꿈`);
      if (isNew) newUsed.current.add(t);
      take(it.id);
      act(isNew ? `${targetName(t)}: 새 모터로 교체` : `${targetName(t)}: 떼었다가 다시 닮`);
      setWear((w) => {
        const x = structuredClone(w);
        x.bearings[i] = isNew ? 0 : (removed.current.get(it.id)?.wear ?? x.bearings[i]);
        return x;
      });
      setSeen((s) => {
        const n = { ...s };
        delete n[t];
        return n;
      });
      const ms = motorStep(i);
      const sd = motorSolder(i);
      if (!ms) {
        setMotors((x) => x.map((v, k) => (k === i ? "on" : v)));
        return;
      }
      redone.current.add(`motor${i}`);
      setTask({
        kind: "bolt",
        step: ms,
        motor: i,
        then: sd
          ? {
              kind: "solder",
              step: {
                ...sd,
                title: `${targetName(t)} 선 3가닥 다시 납땜`,
                tip: "떼어 낸 순서대로 3가닥을 다시 납땜합니다(순서가 바뀌면 모터가 반대로 돌아 설정에서 바로잡아야 합니다). 패드에 플럭스 → 인두로 2~3초 데운 뒤 납.",
              },
              motor: i,
            }
          : undefined,
      });
      return say(`${josa(it.name, "을를")} 암에 올렸습니다 — 볼트를 정해진 토크로 조이세요`);
    }
    if (t === "battery" && it.id === "new_battery") {
      if (!batteryDead(wear)) mistake("unneeded", "배터리: 충전으로 맞출 수 있는(또는 멀쩡한) 배터리를 바꿈");
      take(it.id);
      setWear((w) => ({ ...w, battCycles: 0, battIr: 1, cellDiff: 5 }));
      setSeen((s) => {
        const n = { ...s };
        delete n.battery;
        return n;
      });
      act("배터리: 새것으로 교체");
      return say("새 배터리로 바꿨습니다");
    }
    if (t === "xt" && /xt/.test(it.id)) {
      if (xtOn !== "off") return say("커넥터가 아직 달려 있습니다 — 인두로 먼저 떼세요", true);
      if (it.id === "new_xt" && !newUsed.current.has("xt") && orig.current.connector <= 0.6)
        mistake("unneeded", "전원 커넥터: 멀쩡한 커넥터를 바꿈");
      if (it.id === "new_xt") newUsed.current.add("xt");
      take(it.id);
      setXtOn("new");
      setWear((w) => ({
        ...w,
        connector: it.id === "new_xt" ? 0 : (removed.current.get(it.id)?.wear ?? w.connector),
      }));
      return say("커넥터를 선 끝에 대었습니다 — 인두로 납땜하세요");
    }
    mistake("wrong_slot", `${josa(it.name, "을를")} ${targetName(t)}에 놓음`);
    return say(hint ? `✗ ${josa(it.name, "은는")} 그 자리에 달지 않습니다` : "✗ 그 자리가 아닙니다", true);
  };

  /** 볼트·납땜 과제를 끝냈다 */
  const taskDone: Done = (r) => {
    const tk = task;
    if (!tk) return;
    setFaults((f) => [...f, ...r.faults]);
    setNotes((n) => [...n, ...r.notes]);
    setTool(null);
    if (tk.kind === "bolt" && tk.arms) {
      redone.current.add("arms");
      setWear((w) => ({ ...w, sinceBoltCheck: 0 }));
      setSeen((s) => ({
        ...s,
        arms: { ok: true, text: "고정제를 바르고 다시 조였습니다", advice: "다음 점검 주기까지 정상" },
      }));
      setTask(null);
      act("암·모터 볼트: 고정제 바르고 다시 조임");
      return say("암·모터 볼트를 다시 조였습니다");
    }
    if (tk.kind === "bolt" && tk.then) {
      setTask(tk.then);
      return say("이제 모터선 3가닥을 변속기 패드에 납땜합니다");
    }
    if (tk.motor !== undefined) {
      const i = tk.motor;
      setMotors((x) => x.map((v, k) => (k === i ? "on" : v)));
      setTask(null);
      return say(
        `${josa(targetName(`motor${i}`), "을를")} 달았습니다${fpv ? "" : "(총알 커넥터를 꽂음)"} — 프롭을 다시 다세요`,
      );
    }
    if (tk.kind === "solder" && tk.xt) {
      setXtOn("on");
      setTask(null);
      redone.current.add("xt");
      setSeen((s) => {
        const n = { ...s };
        delete n.xt;
        return n;
      });
      act("전원 커넥터: 새로 납땜");
      return say("커넥터를 납땜했습니다 — 다시 점검해 보세요");
    }
    setTask(null);
  };

  // 3D 미리보기에 보일 것: 떼어 낸 모터·뗀 모터선은 숨기고, 지금 작업하는 단계를 보여 준다
  const done = useMemo(() => {
    const d = new Set<string>([...steps.map((s) => s.id), "damper", "board"]);
    motors.forEach((st, i) => {
      if (st === "off") d.delete(`motor${i}`);
      if (st !== "on" && fpv && byId.get(`solder${i}`)?.kind === "solder") d.delete(`solder${i}`);
    });
    if (xtOn !== "on") d.delete("battlead");
    return d;
  }, [steps, motors, xtOn, fpv, byId]);
  const allIds = useMemo(() => new Set([...steps.map((s) => s.id), "damper", "board"]), [steps]);
  const visible = useMemo(() => new Set(ALL_GROUPS), []);
  const current = task ? (task.step.id === "frame" ? "frame" : task.step.id) : null;

  // 놓을 자리(점)와 점검 결과 표(자리 옆 글)
  useEffect(() => {
    if (!mode || report) return;
    let raf = 0;
    const tick = () => {
      const box = stage.current?.getBoundingClientRect();
      const pts = (api.current?.project(targets) ?? []).filter(
        (p) => !box || (p.x > 6 && p.y > 6 && p.x < box.width - 6 && p.y < box.height - 6),
      );
      // 화면에서 움직였을 때만 다시 그린다(매 프레임 그리면 작업대 전체가 느려진다)
      const key = pts.map((p) => `${p.id}:${Math.round(p.x)},${Math.round(p.y)}`).join("|");
      if (key !== tagKey.current) {
        tagKey.current = key;
        setTags(pts);
      }
      if (held) {
        const merged: { ids: string[]; x: number; y: number }[] = [];
        // 같은 모터의 프롭·모터만 한 점으로(다른 자리 — 커넥터 등 — 는 겹쳐 보여도 따로)
        const rotorOf = (id: string) => /^(?:props|motor)(\d+)$/.exec(id)?.[1];
        for (const p of pts) {
          const r = rotorOf(p.id);
          const q =
            r !== undefined
              ? merged.find((x) => rotorOf(x.ids[0]) === r && Math.hypot(x.x - p.x, x.y - p.y) < 14)
              : undefined;
          if (q) q.ids.push(p.id);
          else merged.push({ ids: [p.id], x: p.x, y: p.y });
        }
        setDots(merged);
      } else setDots([]);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [held, mode, report, targets]);
  useEffect(() => {
    if (!drag || !held) return;
    const move = (e: PointerEvent) => setDrag((d) => (d ? { x: e.clientX, y: e.clientY, moved: true } : d));
    const up = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const dot = el?.closest("[data-slot]") as HTMLElement | null;
      if (dot) return drop(held, dot.dataset.slot!.split(","));
      const r = stage.current?.getBoundingClientRect();
      if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        let best: { ids: string[]; d: number } | null = null;
        for (const p of dots) {
          const d = Math.hypot(p.x + r.left - e.clientX, p.y + r.top - e.clientY);
          if (d < 50 && (!best || d < best.d)) best = { ids: p.ids, d };
        }
        if (best) return drop(held, best.ids);
      }
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    // 손가락으로 목록을 민 것: 든 것이 아니다
    const cancel = () => {
      setDrag(null);
      setHeld(null);
    };
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  });
  const grab = (h: Held, e: React.PointerEvent) => {
    e.preventDefault();
    setHeld(h);
    setDrag({ x: e.clientX, y: e.clientY, moved: false });
  };

  const finish = () => {
    const missing: string[] = [];
    for (let i = 0; i < rotors; i++) {
      if (motors[i] !== "on") missing.push(targetName(`motor${i}`));
      else if (!props[i]) missing.push(targetName(`props${i}`));
    }
    if (xtOn !== "on") missing.push("전원 커넥터");
    const pf: Fault[] = Object.entries(props)
      .filter(([k, v]) => v !== natural(Number(k)))
      .map(([k]) => ({ kind: "prop_wrong", motor: Number(k) }));
    const all = [...faults, ...pf];
    const remaining = problemsOf(wear);
    const unchecked = targets.filter((t) => !checked.current.has(t)).length;
    const r = scoreMaint({ remaining, faults: all, mistakes, notes, unchecked, missing });
    const minutes = (performance.now() - t0.current) / 60000;
    setReport({ ...r, remaining: remaining.map((p) => p.text), minutes });
    setFaults(all);
    setTask(null);
    setHeld(null);
    if (!userId) setSaved("no");
    else
      void pushAssessment(userId, {
        kind: "maintenance",
        mode: mode!,
        build_class: build.class,
        frame: (build.airframe as { build?: { frameName?: string } }).build?.frameName ?? null,
        score: r.score,
        passed: r.pass,
        minutes: Math.round(minutes * 10) / 10,
        faults: all,
        mistakes: [...mistakes, ...remaining.map((p) => ({ kind: "order" as const, text: `놓침: ${p.text}` }))],
      }).then((ok) => setSaved(ok ? "ok" : "fail"));
  };
  /** 연습(실제 마모)이면 기체에 남긴다: 마모·정비 기록부·다시 한 자리의 조립 결함 */
  const saveToBuild = () => {
    const base = ((build.airframe as { faults?: Fault[] }).faults ?? []).filter((f) => {
      if (f.kind === "prop_wrong") return !redone.current.has(`props${f.motor}`);
      if ("motor" in f && f.motor !== undefined && redone.current.has(`motor${f.motor}`)) return false;
      if (f.kind === "loose_bolt" && f.motor === undefined && redone.current.has("arms")) return false;
      return true;
    });
    const entry: MaintLog = {
      at: new Date().toISOString(),
      flightMin: wear.flightMin,
      items: [
        ...[...findings.current.values()].map((t) => `찾음 · ${t}`),
        ...actions.current.map((t) => `한 일 · ${t}`),
        ...(report ? [`정비 점수 ${report.score}점`] : []),
      ],
    };
    onSave({
      ...build,
      airframe: { ...build.airframe, faults: [...base, ...faults] },
      wear,
      maintLog: [entry, ...(build.maintLog ?? [])].slice(0, 30),
    });
  };

  if (!mode)
    return (
      <div className="wb-start">
        <p>
          공구함의 공구를 <b>기체의 자리(점)에 끌어다 대어</b> 점검합니다 — 프롭은 손끝으로, 모터는 프롭을 떼고 손으로
          돌려, 배터리는 셀 체커로, 볼트는 토크 드라이버로. 문제가 있으면 공구로 떼어 내고 부품함의 새 부품을 달아 다시
          조이고 납땜합니다. 멀쩡한 부품까지 바꾸면 감점입니다.
        </p>
        <div className="row">
          <button className="on" onClick={() => start("practice")}>
            📘 연습 — 이 기체가 날며 닳은 그대로
          </button>
          <button onClick={() => start("eval")}>📝 평가 — 숨겨 둔 고장 3가지(할 때마다 다름)</button>
        </div>
      </div>
    );

  const heldName = held
    ? held.kind === "tool"
      ? TOOL_NAME[held.id]
      : (tray.find((x) => x.id === held.id)?.name ?? "")
    : "";
  return (
    <StageCtx.Provider value={stageCtx}>
      <div className="builder-body wb-body">
        <div className="wb-tray" role="list" aria-label="부품함">
          <b className="small">부품함</b>
          {tray.map((it) => (
            <button
              key={it.id}
              role="listitem"
              className={`wb-card ${held?.kind === "item" && held.id === it.id ? "on" : ""}`}
              disabled={it.count <= 0 || !!report}
              aria-label={`${it.name} ${it.count}개`}
              onPointerDown={(e) => it.count > 0 && grab({ kind: "item", id: it.id }, e)}
              onClick={() => it.count > 0 && setHeld({ kind: "item", id: it.id })}
            >
              <KitIcon icon={it.icon} />
              <span className="small">{it.name}</span>
              <span className="wb-count">×{it.count}</span>
            </button>
          ))}
        </div>
        <div className="builder-view">
          <div className="wb-stage" ref={stage}>
            <Preview
              visual={visual}
              airframe={build.airframe}
              api={api}
              assembly={{
                visible,
                highlight: null,
                done,
                steps: allIds,
                current,
                live,
                solder: solderLive,
                solderResults: solderResults.current,
                step: stepLive,
                follow,
              }}
            />
            {!held &&
              !report &&
              !task &&
              tags.map((p) => {
                const s = seen[p.id];
                if (!s) return null;
                return (
                  <span
                    key={p.id}
                    className={`mb-tag small ${hint ? (s.ok ? "ok" : "bad") : ""}`}
                    // 모터 표시는 프롭 표시 아래에(같은 자리라 겹치지 않게)
                    style={{ left: p.x, top: p.y + (/^motor/.test(p.id) ? 18 : 0) }}
                    aria-hidden
                  >
                    {hint ? (s.ok ? "✓" : "✗") : "🔍"}
                  </span>
                );
              })}
            {dots.map((d, k) => (
              <button
                key={d.ids.join(",")}
                className="wb-dot"
                data-slot={d.ids.join(",")}
                aria-label={`${d.ids.map(targetName).join("·")} 자리 ${k + 1}`}
                style={{ left: d.x, top: d.y }}
                onClick={() => held && drop(held, d.ids)}
              />
            ))}
            {held && (
              <div className="wb-heldtag small">
                손에 든 것: <b>{heldName}</b> — 기체의 자리(점)에 대세요 ·{" "}
                <button onClick={() => setHeld(null)}>내려놓기</button>
              </div>
            )}
          </div>
          <div className="row small muted">
            <span>끌어서 돌리기 · 휠로 확대</span>
            <button className={follow ? "on" : ""} aria-pressed={follow} onClick={() => setFollow((f) => !f)}>
              🎯 작업 자리 따라 보기
            </button>
          </div>
          <div className="wb-tools" role="toolbar" aria-label="공구함">
            {TOOLS.map((t) => (
              <button
                key={t}
                className={`wb-toolcard ${tool === t ? "on" : ""}`}
                aria-label={TOOL_NAME[t]}
                disabled={!!report}
                onPointerDown={(e) => !task && grab({ kind: "tool", id: t }, e)}
                onClick={() => {
                  setTool(t);
                  if (!task) setHeld({ kind: "tool", id: t });
                }}
              >
                <ToolIcon tool={t} />
                <span className="small">{TOOL_NAME[t]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="builder-report">
          {msg && !report && <div className={`small ${msg.bad ? "warn" : "ok"}`}>{msg.text}</div>}
          {report ? (
            <>
              <div className={`builder-status ${report.pass ? "ok" : "warn"}`}>
                {mode === "eval" ? "📝 " : ""}정비 {report.score}점 — {report.pass ? "합격" : "불합격"}
              </div>
              <div className="small">걸린 시간 {report.minutes.toFixed(1)}분</div>
              {saved && (
                <div className={`small ${saved === "ok" ? "ok" : "muted"}`}>
                  {saved === "ok"
                    ? "✓ 결과를 반 현황에 남겼습니다(교수님이 볼 수 있습니다)"
                    : saved === "no"
                      ? "로그인하면 결과가 반 현황에 남습니다"
                      : "반 현황에 남기지 못했습니다(연결을 확인하세요)"}
                </div>
              )}
              <table className="wb-score small">
                <tbody>
                  {report.lines.map((l) => (
                    <tr key={l.text}>
                      <td>{l.text}</td>
                      <td>{l.points}</td>
                    </tr>
                  ))}
                  {!report.lines.length && (
                    <tr>
                      <td>실수 없음</td>
                      <td>0</td>
                    </tr>
                  )}
                </tbody>
              </table>
              <ul className="builder-issues">
                {report.remaining.map((t) => (
                  <li key={t} className="bad">
                    ⛔ 놓침: {t}
                  </li>
                ))}
                {mistakes.map((m, i) => (
                  <li key={`m${i}`} className="warn">
                    {m.kind === "wrong_tool"
                      ? "🔧 공구: "
                      : m.kind === "unneeded"
                        ? "💸 불필요한 교체: "
                        : m.kind === "order"
                          ? "⏱ 순서: "
                          : m.kind === "wrong_part"
                            ? "🧩 부품: "
                            : "📍 자리: "}
                    {m.text}
                  </li>
                ))}
                {faults.map((f, i) => (
                  <li key={i} className="bad">
                    ⛔{" "}
                    {"where" in f
                      ? `${f.where}: `
                      : "motor" in f && f.motor !== undefined
                        ? `모터 ${f.motor + 1}: `
                        : ""}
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
                {!injected && (
                  <button className="on" onClick={saveToBuild}>
                    이 상태로 기체에 남기기(정비 기록부)
                  </button>
                )}
                <button onClick={() => start(mode)}>다시 하기</button>
              </div>
              {injected && (
                <div className="muted small">
                  {mode === "eval" ? "평가" : "연습"}용 고장을 넣은 기체라 결과는 기체에 남기지 않습니다(실제 마모는
                  그대로).
                </div>
              )}
            </>
          ) : task ? (
            <>
              <div className="builder-status">{task.step.title}</div>
              {hint && <div className="muted small">💡 {task.step.tip}</div>}
              {task.kind === "bolt" ? (
                <BoltTask
                  key={task.step.id + "m"}
                  step={task.step}
                  tool={tool}
                  done={taskDone}
                  live={live}
                  hint={hint}
                />
              ) : (
                <SolderTask
                  key={task.step.id + "m"}
                  step={task.step}
                  tool={tool}
                  done={taskDone}
                  live={solderLive}
                  results={solderResults}
                  hint={hint}
                />
              )}
            </>
          ) : (
            <>
              <div className="builder-status">공구를 기체의 자리에 대어 점검하세요</div>
              {injected && mode === "practice" && (
                <div className="small muted">이 기체는 아직 멀쩡해서 연습용 고장 2가지를 넣었습니다.</div>
              )}
              <ul className="mb-list small" aria-label="점검 자리">
                {targets.map((t) => {
                  const s = seen[t];
                  const i = Number(/\d+$/.exec(t)?.[0] ?? -1);
                  const state =
                    /^props/.test(t) && !props[i]
                      ? " (뗌)"
                      : /^motor/.test(t) && motors[i] !== "on"
                        ? motors[i] === "off"
                          ? " (뗌)"
                          : " (선 뗌)"
                        : t === "xt" && xtOn !== "on"
                          ? " (뗌)"
                          : "";
                  return (
                    <li key={t} className={s ? (hint ? (s.ok ? "ok" : "bad") : "") : "muted"}>
                      <b>{targetName(t)}</b>
                      {state}
                      {hint && !s && <span> — {INSPECT_BY[inspectTool(t)] ?? TOOL_NAME[inspectTool(t)]} 점검</span>}
                      {s && (
                        <>
                          {" — "}
                          {s.text}
                          {hint && s.advice && <span className="muted"> ({s.advice})</span>}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
              {hint && (
                <div className="muted small">
                  남은 문제 {problemsOf(wear).length} · 순서: 프롭 떼기(프롭 렌치) → {fpv ? "모터선 떼기(인두) → " : ""}
                  모터 볼트 풀기(육각렌치) → 새 모터 → 토크로 조이기{fpv ? " → 납땜" : ""} → 프롭 달기
                </div>
              )}
              <button className="on" onClick={finish}>
                정비 마치고 채점
              </button>
            </>
          )}
        </div>
        {drag?.moved && held && (
          <div className="wb-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
            {held.kind === "tool" ? (
              <ToolIcon tool={held.id} />
            ) : (
              <KitIcon icon={tray.find((x) => x.id === held.id)?.icon ?? "motor"} />
            )}
          </div>
        )}
      </div>
    </StageCtx.Provider>
  );
}
