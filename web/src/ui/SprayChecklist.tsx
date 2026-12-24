// 방제 안전점검 체크리스트(농촌진흥청 안전사용 매뉴얼 부록 1: 살포 전·살포 단계·살포 후)와 방제 기록부.
// 항목은 rules/checklist-spray.json 에서 읽는다(교수가 고치면 화면이 함께 바뀜). 점검 결과는 오늘 날짜로 브라우저에 남는다.
import { useState } from "react";
import checklist from "../../../rules/checklist-spray.json";
import { safeSet } from "../store";

type PhaseId = "pre" | "during" | "post";
interface Phase {
  id: PhaseId;
  name: string;
  sections: { name: string; items: { id: string; text: string }[] }[];
}
const PHASES = checklist.phases as unknown as Phase[];
const KEY = "du-drone-sim.spray-checklist";
const today = () => new Date().toISOString().slice(0, 10);

export interface SprayCheckState {
  date: string;
  version: string;
  checked: Record<string, boolean>;
  /** 단계별 완료 시각(ISO) */
  done: Partial<Record<PhaseId, string>>;
  /** 방제 기록부에 손으로 적는 칸 */
  log: { pilot: string; chem: string; dilution: string; temp: string; note: string };
}

const empty = (): SprayCheckState => ({
  date: today(),
  version: checklist.version,
  checked: {},
  done: {},
  log: { pilot: "", chem: "", dilution: "", temp: "", note: "" },
});

/** 오늘 작성하던 점검표(새로고침해도 유지, 날짜·양식 버전이 바뀌면 새로) */
export function loadSprayCheck(): SprayCheckState {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? "null") as SprayCheckState | null;
    if (r && r.date === today() && r.version === checklist.version) return { ...empty(), ...r };
  } catch {
    /* 깨졌으면 새로 */
  }
  return empty();
}

const save = (s: SprayCheckState) => safeSet(KEY, JSON.stringify(s));

/** 회차를 새로 시작할 때: 확인 표시·완료를 지운다(방제 기록부에 적은 것은 남긴다) */
export function resetSprayCheckDone(): SprayCheckState {
  const s = { ...loadSprayCheck(), checked: {}, done: {} };
  save(s);
  return s;
}

/** 방제 기록부에 자동으로 채우는 값(지금 연습장·살포 결과) */
export interface SprayRecord {
  site: string;
  crop: string;
  areaM2: number;
  sprayedL: number;
  rateLpha: number | null;
  targetLpha: number;
  windText: string;
}

export function SprayChecklist({
  record,
  onChange,
  onClose,
}: {
  record: SprayRecord;
  onChange: (s: SprayCheckState) => void;
  onClose: () => void;
}) {
  const [st, setSt] = useState(loadSprayCheck);
  const [tab, setTab] = useState<PhaseId>(() => (st.done.pre ? (st.done.during ? "post" : "during") : "pre"));
  const update = (s: SprayCheckState) => {
    setSt(s);
    save(s);
    onChange(s);
  };
  const phase = PHASES.find((p) => p.id === tab)!;
  const items = phase.sections.flatMap((s) => s.items);
  const allChecked = items.every((i) => st.checked[i.id]);
  const logField = (k: keyof SprayCheckState["log"], label: string, ph: string) => (
    <label className="small">
      {label}{" "}
      <input
        value={st.log[k]}
        placeholder={ph}
        onChange={(e) => update({ ...st, log: { ...st.log, [k]: e.target.value } })}
      />
    </label>
  );
  return (
    <div className="checklist-backdrop" onClick={onClose}>
      <div
        className="panel spray-checklist"
        role="dialog"
        aria-label="방제 안전점검"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row">
          <strong>📋 {checklist.title}</strong>
          <button className="x" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="muted small">농촌진흥청 안전사용 매뉴얼 부록 1 · {today()}</div>
        <div className="row" role="tablist">
          {PHASES.map((p) => (
            <button
              key={p.id}
              role="tab"
              aria-selected={tab === p.id}
              className={tab === p.id ? "on" : ""}
              onClick={() => setTab(p.id)}
            >
              {p.name}
              {st.done[p.id] ? " ✓" : ""}
            </button>
          ))}
        </div>
        {phase.sections.map((sec) => (
          <fieldset key={sec.name}>
            <legend>{sec.name}</legend>
            {sec.items.map((it) => (
              <label key={it.id} className="choice">
                <input
                  type="checkbox"
                  checked={!!st.checked[it.id]}
                  onChange={(e) => update({ ...st, checked: { ...st.checked, [it.id]: e.target.checked } })}
                />{" "}
                {it.text}
              </label>
            ))}
          </fieldset>
        ))}
        {tab === "post" && (
          <fieldset className="spray-log">
            <legend>방제 기록부</legend>
            <table className="list small">
              <tbody>
                <tr>
                  <td>일시 · 장소</td>
                  <td>
                    {new Date().toLocaleString("ko-KR")} · {record.site}
                  </td>
                </tr>
                <tr>
                  <td>작물 · 면적</td>
                  <td>
                    {record.crop} · {(record.areaM2 / 10000).toFixed(2)}ha
                  </td>
                </tr>
                <tr>
                  <td>뿌린 양 · 살포량</td>
                  <td>
                    {record.sprayedL.toFixed(1)}L ·{" "}
                    {record.rateLpha === null ? "—" : `${record.rateLpha.toFixed(1)}L/ha`} (목표 {record.targetLpha}
                    L/ha)
                  </td>
                </tr>
                <tr>
                  <td>바람</td>
                  <td>{record.windText}</td>
                </tr>
              </tbody>
            </table>
            {logField("pilot", "조종자", "이름")}
            {logField("chem", "약제(상표명·제형)", "예: ○○ 액상수화제")}
            {logField("dilution", "희석 배수", "예: 16배")}
            {logField("temp", "기온·습도", "예: 22℃ · 60%")}
            {logField("note", "특이 사항", "작업 중 있었던 일")}
          </fieldset>
        )}
        <div className="row">
          <button
            className="on"
            disabled={!allChecked}
            onClick={() => update({ ...st, done: { ...st.done, [tab]: new Date().toISOString() } })}
            title={allChecked ? "" : "모든 항목을 확인해야 마칠 수 있습니다"}
          >
            {phase.name} 점검 완료
          </button>
          {tab === "post" && <button onClick={() => window.print()}>🖨 인쇄</button>}
          {st.done[tab] && <span className="ok">완료 ✓</span>}
        </div>
      </div>
    </div>
  );
}
