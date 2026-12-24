// 기체 점검표: 비행 전·후 점검 항목을 양호/불량/해당없음으로 표시하고 메모를 남긴다.
// 항목은 rules/checklist-1jong.json 에서 읽는다(교수가 고치면 화면·인쇄 양식이 함께 바뀜).
// 인쇄 버튼은 브라우저 인쇄(PDF 저장 포함)로 종이 양식을 만든다. 결과는 비행 기록과 함께 저장된다.
import { useEffect, useState } from "react";
import checklist from "../../../rules/checklist-1jong.json";
import { safeSet } from "../store";

export type Mark = "ok" | "bad" | "na";

export interface ChecklistResult {
  checklist_id: string;
  checklist_version: string;
  inspector: string;
  airframe: string;
  date: string;
  marks: Record<string, Mark>;
  notes: Record<string, string>;
  /** 단계별 완료 시각(ISO) */
  completed: { pre?: string; post?: string };
}

interface Item {
  id: string;
  text: string;
  detail: string;
  live?: string;
  /** 이 항목을 누르면 3D 화면에서 가까이 볼 부위(없으면 기체 점검 순서에서 찾는다) */
  focus?: string;
}
interface Section {
  name: string;
  items: Item[];
}
interface Phase {
  id: "pre" | "post";
  name: string;
  sections: Section[];
}
const PHASES = checklist.phases as unknown as Phase[];

const STORAGE_KEY = "du-drone-sim.checklist";
const today = () => new Date().toISOString().slice(0, 10);

export function emptyResult(inspector: string, airframe: string): ChecklistResult {
  return {
    checklist_id: checklist.id,
    checklist_version: checklist.version,
    inspector,
    airframe,
    date: today(),
    marks: {},
    notes: {},
    completed: {},
  };
}

/** 오늘 작성하던 점검표를 불러온다(새로고침해도 유지) */
export function loadResult(inspector: string, airframe: string): ChecklistResult {
  try {
    const r = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as ChecklistResult | null;
    if (r && r.date === today() && r.checklist_version === checklist.version) return r;
  } catch {
    /* 저장된 값이 깨졌으면 새로 시작 */
  }
  return emptyResult(inspector, airframe);
}

/** 점검표를 브라우저에 저장한다(점검표 창을 열지 않고 바꿀 때도) */
export function saveResult(r: ChecklistResult) {
  safeSet(STORAGE_KEY, JSON.stringify(r));
}

export function phaseStatus(r: ChecklistResult, phase: "pre" | "post") {
  const items = PHASES.find((p) => p.id === phase)!.sections.flatMap((s) => s.items);
  const marked = items.filter((i) => r.marks[i.id]).length;
  const bad = items.filter((i) => r.marks[i.id] === "bad").length;
  return { total: items.length, marked, bad, done: marked === items.length && !!r.completed[phase] };
}

export function Checklist({
  value,
  onChange,
  onClose,
  live,
  focused,
  onFocusItem,
}: {
  value: ChecklistResult;
  onChange: (r: ChecklistResult) => void;
  onClose: () => void;
  live: Record<string, string>;
  /** 지금 3D 화면에서 가까이 보고 있는 항목 */
  focused?: string | null;
  onFocusItem?: (id: string) => void;
}) {
  const [tab, setTab] = useState<"pre" | "post">(value.completed.pre ? "post" : "pre");
  const [blank, setBlank] = useState(false);
  const r = value;
  const phase = PHASES.find((p) => p.id === tab)!;
  const st = phaseStatus(r, tab);

  useEffect(() => {
    saveResult(r);
  }, [r]);

  const set = (id: string, m: Mark) => {
    const marks = { ...r.marks, [id]: m };
    const completed = { ...r.completed };
    delete completed[tab]; // 고치면 다시 완료 확인
    onChange({ ...r, marks, completed });
  };
  const allOk = (s: Section) => {
    const marks = { ...r.marks };
    for (const i of s.items) if (!marks[i.id]) marks[i.id] = "ok";
    onChange({ ...r, marks });
  };
  const complete = () => onChange({ ...r, completed: { ...r.completed, [tab]: new Date().toISOString() } });
  const print = (asBlank: boolean) => {
    setBlank(asBlank);
    // 상태가 화면에 반영된 뒤 인쇄
    setTimeout(() => {
      window.print();
      setBlank(false);
    }, 50);
  };

  return (
    <div className="checklist-dock">
      <div className="panel checklist print-area" role="dialog" aria-label="기체 점검표">
        <div className="cl-head">
          <div>
            <h3>{checklist.title}</h3>
            <div className="muted small no-print">초안 {checklist.version} · 항목은 교수 검수 후 확정됩니다</div>
          </div>
          <div className="row no-print">
            <button
              onClick={() => {
                if (window.confirm("점검표를 비우고 새로 작성할까요? 표시한 내용과 메모가 지워집니다.")) {
                  setTab("pre");
                  onChange(emptyResult(r.inspector, r.airframe));
                }
              }}
              title="표시와 메모를 모두 지우고 새 점검표로(점검자·기체 이름은 그대로)"
            >
              새 점검표
            </button>
            <button onClick={() => print(false)}>인쇄·PDF</button>
            <button onClick={() => print(true)}>빈 양식 인쇄</button>
            <button onClick={onClose}>닫기</button>
          </div>
        </div>
        <div className="cl-meta">
          <label>
            점검일 <input value={r.date} onChange={(e) => onChange({ ...r, date: e.target.value })} />
          </label>
          <label>
            점검자{" "}
            <input
              value={blank ? "" : r.inspector}
              placeholder="이름"
              onChange={(e) => onChange({ ...r, inspector: e.target.value })}
            />
          </label>
          <label className="wide">
            기체 <input value={r.airframe} onChange={(e) => onChange({ ...r, airframe: e.target.value })} />
          </label>
        </div>
        <div className="group no-print">
          {PHASES.map((p) => {
            const s = phaseStatus(r, p.id);
            return (
              <button key={p.id} className={tab === p.id ? "on" : ""} onClick={() => setTab(p.id)}>
                {p.name} {s.done ? "✓" : `${s.marked}/${s.total}`}
              </button>
            );
          })}
        </div>
        {/* 인쇄할 때는 두 단계를 모두 싣는다 */}
        {PHASES.map((p) => (
          <div key={p.id} className={p.id === tab ? "cl-phase" : "cl-phase print-only"}>
            <h4 className="print-only">{p.name}</h4>
            <table className="cl-table">
              <thead>
                <tr>
                  <th>점검 항목</th>
                  <th className="cl-detail-col">확인 내용</th>
                  <th className="mark">양호</th>
                  <th className="mark">불량</th>
                  <th className="mark">해당없음</th>
                  <th>메모</th>
                </tr>
              </thead>
              <tbody>
                {p.sections.map((s) => (
                  <SectionRows
                    key={s.name}
                    s={s}
                    r={r}
                    blank={blank}
                    live={live}
                    onMark={set}
                    onNote={(id, v) => onChange({ ...r, notes: { ...r.notes, [id]: v } })}
                    onAllOk={() => allOk(s)}
                    focused={focused}
                    onFocusItem={onFocusItem}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <div className="cl-foot no-print">
          {st.bad > 0 ? (
            <span className="bad">불량 {st.bad}건: 정비 후 다시 점검하세요. 불량 상태로는 비행하지 않습니다.</span>
          ) : st.marked < st.total ? (
            <span className="muted">{st.total - st.marked}개 항목이 남았습니다</span>
          ) : st.done ? (
            <span className="ok">✓ {phase.name} 완료</span>
          ) : (
            <span>모든 항목을 확인했습니다.</span>
          )}
          <button disabled={st.marked < st.total || st.bad > 0 || st.done} onClick={complete}>
            {phase.name} 완료
          </button>
        </div>
        <div className="print-only cl-sign">
          점검자 서명: ____________________ &nbsp;&nbsp; 교관 확인: ____________________
        </div>
      </div>
    </div>
  );
}

function SectionRows({
  s,
  r,
  blank,
  live,
  onMark,
  onNote,
  onAllOk,
  focused,
  onFocusItem,
}: {
  s: Section;
  r: ChecklistResult;
  blank: boolean;
  live: Record<string, string>;
  onMark: (id: string, m: Mark) => void;
  onNote: (id: string, v: string) => void;
  onAllOk: () => void;
  focused?: string | null;
  onFocusItem?: (id: string) => void;
}) {
  return (
    <>
      <tr className="cl-section">
        <td colSpan={6}>
          {s.name}
          <button className="link no-print" onClick={onAllOk}>
            남은 항목 모두 양호
          </button>
        </td>
      </tr>
      {s.items.map((i) => {
        const m = blank ? undefined : r.marks[i.id];
        return (
          <tr
            key={i.id}
            className={`${m === "bad" ? "is-bad" : ""}${focused === i.id ? " focused" : ""}`}
            onClick={() => onFocusItem?.(i.id)}
            title={onFocusItem ? "누르면 이 부위를 가까이 보여 줍니다" : undefined}
          >
            <td>
              {i.text}
              {/* 화면에서는 좁은 창에 맞게 항목 아래에, 인쇄할 때는 따로 칸에 */}
              <div className="cl-detail no-print">{i.detail}</div>
              {i.live && live[i.live] && <div className="live no-print">현재: {live[i.live]}</div>}
            </td>
            <td className="cl-detail-col">{i.detail}</td>
            {(["ok", "bad", "na"] as Mark[]).map((k) => (
              <td key={k} className="mark">
                <button
                  className={`mark-btn ${m === k ? `on ${k}` : ""}`}
                  aria-label={k}
                  aria-pressed={m === k}
                  onClick={() => onMark(i.id, k)}
                >
                  {m === k ? (k === "ok" ? "✓" : k === "bad" ? "✗" : "–") : "○"}
                </button>
              </td>
            ))}
            <td>
              <input
                className="note"
                value={blank ? "" : (r.notes[i.id] ?? "")}
                onChange={(e) => onNote(i.id, e.target.value)}
              />
            </td>
          </tr>
        );
      })}
    </>
  );
}
