// 드론 만들기(에디터): 시중 부품을 칸마다 골라 조합하면 조립·비행 가능 여부와 성능을 바로 따지고(sim-core build.rs),
// 고른 부품 치수로 지은 3D 기체를 돌려 보며, 저장해 과정(FPV·수색·순찰·점검)에서 그 기체로 날 수 있다.
import { VideoLink } from "./Videos";
import { BUILD_VIDEO, videoUrl } from "../guide/videos";
import { useOverlay } from "./useOverlay";
import { SAVE_FAILED } from "../store";
import { useEffect, useMemo, useRef, useState } from "react";
import { Preview } from "./BuildPreview";
import { Workbench } from "./Workbench";
import { SetupPanel } from "./SetupPanel";
import { MaintPanel } from "./MaintPanel";
import { wiredDirections, type Fault } from "../build/assembly";
import {
  CLASS_NAME,
  EXAMPLE,
  SLOTS,
  catalogJson,
  deleteBuild,
  fitsClass,
  listBuilds,
  loadParts,
  partBrief,
  saveBuild,
  carryRecords,
  sameParts,
  activeBuilds,
  templateJson,
  toVisual,
  type Assessment,
  type BuildSpec,
  type Part,
  type PartClass,
  type SavedBuild,
} from "../build/builds";

const LEVEL_ICON = { error: "⛔", warn: "⚠️", info: "ℹ️" } as const;

export function DroneBuilder({
  assess,
  pidStep,
  onFly,
  onClose,
  startClass = "mid",
  userId,
}: {
  /** sim-core 판정(Worker) */
  assess: (catalog: string, spec: string, template: string) => Promise<string>;
  /** PID 조정: 롤 스텝 응답(Worker) */
  pidStep: (airframe: string) => Promise<string>;
  /** 저장한 기체를 그 급 과정의 기체로(지금 그 과정이면 바로 바꾼다) */
  onFly: (b: SavedBuild) => void;
  onClose: () => void;
  startClass?: PartClass;
  /** 로그인한 사용자(조립 결과를 반 현황에 남긴다) */
  userId?: string;
}) {
  const [parts, setParts] = useState<Part[]>([]);
  const [cls, setCls] = useState<PartClass>(startClass);
  const [spec, setSpec] = useState<BuildSpec>(EXAMPLE[startClass]);
  const [result, setResult] = useState<Assessment | null>(null);
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<SavedBuild[]>(listBuilds);
  const [active, setActive] = useState(activeBuilds);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bench, setBench] = useState<SavedBuild | null>(null);
  const [setup, setSetup] = useState<SavedBuild | null>(null);
  const [maint, setMaint] = useState<SavedBuild | null>(null);
  useEffect(() => {
    void loadParts().then(setParts);
  }, []);
  const root = useOverlay<HTMLDivElement>(onClose);
  const assessRef = useRef(assess);
  assessRef.current = assess;
  // 부품을 바꿀 때마다 판정(sim-core)
  useEffect(() => {
    let live = true;
    void (async () => {
      const [cat, tpl] = await Promise.all([catalogJson(), templateJson(cls)]);
      const json = await assessRef.current(cat, JSON.stringify(spec), tpl);
      if (live) setResult(JSON.parse(json) as Assessment);
    })().catch(() => live && setResult(null));
    return () => {
      live = false;
    };
    // assess는 앱이 그릴 때마다 새 함수라(인라인) 의존성에 넣으면 매 프레임 다시 판정하며 결과를 버린다
  }, [spec, cls]);
  const visual = useMemo(() => (parts.length ? toVisual(parts, spec) : null), [parts, spec]);
  const byCat = (cat: string) => parts.filter((p) => p.category === cat && fitsClass(p, cls));
  const pick = (key: keyof BuildSpec, id: string) => setSpec((s) => ({ ...s, [key]: id || undefined }));
  const switchClass = (c: PartClass) => {
    setCls(c);
    setSpec(EXAMPLE[c]);
    setEditingId(null);
    setName("");
  };
  const status = !result
    ? { cls: "muted", text: "판정 중…" }
    : !result.can_assemble
      ? { cls: "bad", text: "⛔ 조립할 수 없습니다" }
      : !result.can_fly
        ? { cls: "bad", text: "🔥 조립은 되지만 비행할 수 없습니다" }
        : result.issues.some((i) => i.level === "warn")
          ? { cls: "warn", text: "⚠️ 비행할 수 있지만 문제가 있습니다" }
          : { cls: "ok", text: "✓ 비행할 수 있습니다" };
  const p = result?.perf;
  // 부품을 바꾼 채 다시 저장하면 조립·정비 기록이 지워진다: 한 번 더 묻는다
  const old = editingId ? saved.find((x) => x.id === editingId) : undefined;
  const losesRecords = !!old && !!(old.assembly || old.wear || old.maintLog) && !sameParts(old.spec, spec);
  const [askSave, setAskSave] = useState(false);
  const [askDelete, setAskDelete] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  // 앞 창에서 실패한 알림이 새로 연 작업대·정비·설정 창에 남지 않게
  const child = bench?.id ?? maint?.id ?? setup?.id;
  useEffect(() => setSaveError(false), [child]);
  useEffect(() => setAskSave(false), [spec, editingId]);
  /** 저장(실패하면 알리고 false) */
  const store = (b: SavedBuild) => {
    const ok = saveBuild(b);
    setSaveError(!ok);
    setSaved(listBuilds());
    return ok;
  };
  const save = () => {
    if (!result?.airframe || !visual) return;
    if (losesRecords && !askSave) return setAskSave(true);
    setAskSave(false);
    const fresh: SavedBuild = {
      id: editingId ?? `b${Date.now().toString(36)}`,
      name: name.trim() || `${visual.frameName} 조립 기체`,
      class: cls,
      spec,
      canFly: result.can_fly,
      summary: p
        ? `${(p.auw_g / 1000).toFixed(2)}kg · 추력비 ${p.thrust_to_weight.toFixed(1)} · 호버 ${p.hover_time_min.toFixed(0)}분`
        : "",
      // 화면 모양(build)과 기체 종류(style)를 함께 담는다
      airframe: {
        ...result.airframe,
        name: name.trim() || `${visual.frameName} 조립 기체`,
        style: cls === "fpv5" ? "fpv" : "quad",
        build: visual,
      },
      savedAt: new Date().toISOString(),
    };
    const b = carryRecords(fresh, old);
    if (!store(b)) return;
    setEditingId(b.id);
    return b;
  };
  const totalMass = p?.mass_parts.reduce((s, [, m]) => s + m, 0) ?? 0;
  return (
    <div ref={root} className="panel builder" role="dialog" aria-modal="true" aria-label="드론 만들기">
      <div className="row builder-head">
        <strong>🛠 드론 만들기</strong>
        <div className="row" role="tablist">
          {(Object.keys(CLASS_NAME) as PartClass[]).map((c) => (
            <button
              key={c}
              role="tab"
              aria-selected={cls === c}
              className={cls === c ? "on" : ""}
              onClick={() => switchClass(c)}
            >
              {CLASS_NAME[c]}
            </button>
          ))}
        </div>
        <VideoLink href={videoUrl(BUILD_VIDEO)} label="드론 조립 사용법 영상">
          🎬 사용법 영상
        </VideoLink>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="builder-body">
        <div className="builder-slots">
          {SLOTS.map((s) => {
            const opts = byCat(s.category);
            const fcPart = parts.find((x) => x.id === spec.flight_controller);
            if (s.key === "gps" && !opts.length && fcPart?.includes_gps)
              return (
                <div key={s.key} className="builder-slot">
                  <span className="small">{s.label}</span>
                  <span className="muted small">비행제어기 키트에 들어 있습니다({fcPart.model})</span>
                </div>
              );
            if (!opts.length && !spec[s.key]) return null;
            const chosen = parts.find((x) => x.id === spec[s.key]);
            return (
              <label key={s.key} className="builder-slot">
                <span className="small">
                  {s.label}
                  {s.required ? " *" : ""}
                </span>
                <select
                  value={(spec[s.key] as string) ?? ""}
                  onChange={(e) => pick(s.key, e.target.value)}
                  aria-label={s.label}
                >
                  <option value="">{s.required ? "— 고르세요 —" : "— 없음 —"}</option>
                  {opts.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.brand} {o.model}
                    </option>
                  ))}
                </select>
                {chosen && <span className="muted small">{partBrief(chosen)}</span>}
              </label>
            );
          })}
          <label className="builder-slot">
            <span className="small">그 밖에 싣는 짐(g)</span>
            <input
              type="number"
              min={0}
              step={50}
              value={spec.payload_g ?? 0}
              onChange={(e) => setSpec((s) => ({ ...s, payload_g: Math.max(0, Number(e.target.value) || 0) }))}
            />
          </label>
          <button onClick={() => setSpec(EXAMPLE[cls])}>예시 조합으로</button>
        </div>
        <div className="builder-view">
          <Preview visual={visual} airframe={result?.airframe ?? null} covered={!!(bench || maint)} />
          <div className="muted small">
            끌어서 돌리기 · 휠로 확대 · 부품 치수(휠베이스·프롭·모터·배터리)대로 지은 모양
          </div>
        </div>
        <div className="builder-report">
          <div className={`builder-status ${status.cls}`}>{status.text}</div>
          {p && result?.can_assemble && (
            <table className="list small">
              <tbody>
                <tr>
                  <td>이륙 중량</td>
                  <td className="num">{(p.auw_g / 1000).toFixed(2)} kg</td>
                </tr>
                <tr>
                  <td>추력 대 무게비</td>
                  <td className={p.thrust_to_weight < 1.4 ? "num bad" : "num ok"}>{p.thrust_to_weight.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>모터 하나 최대 추력·전류</td>
                  <td className="num">
                    {(p.max_thrust_g / 1000).toFixed(2)} kg · {p.max_current_a.toFixed(0)} A
                  </td>
                </tr>
                <tr>
                  <td>제자리 비행 스로틀·전류</td>
                  <td className="num">
                    {(p.hover_throttle * 100).toFixed(0)}% · {p.hover_current_a.toFixed(1)} A
                  </td>
                </tr>
                <tr>
                  <td>풀스로틀 전류 / 배터리 한계</td>
                  <td className={p.full_current_a > p.battery_max_a ? "num warn" : "num"}>
                    {p.full_current_a.toFixed(0)} / {p.battery_max_a.toFixed(0)} A
                  </td>
                </tr>
                <tr>
                  <td>제자리 비행 시간(배터리 80%)</td>
                  <td className="num">{p.hover_time_min.toFixed(1)} 분</td>
                </tr>
                <tr>
                  <td>배터리 전압</td>
                  <td className="num">{p.voltage_v.toFixed(1)} V</td>
                </tr>
                <tr>
                  <td>추력 자료</td>
                  <td className="num">
                    {p.thrust_source === "table"
                      ? "제조사 추력표"
                      : p.thrust_source === "scaled"
                        ? "추력표(전압 환산)"
                        : "이론식 추정"}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
          {p && totalMass > 0 && (
            <div className="builder-mass" title="부품별 무게">
              {p.mass_parts.map(([label, m], i) => (
                <span
                  key={label}
                  style={{ flexGrow: m, background: `hsl(${(i * 47) % 360} 55% 55%)` }}
                  title={`${label} ${m.toFixed(0)}g`}
                />
              ))}
            </div>
          )}
          <ul className="builder-issues">
            {result?.issues.map((i, k) => (
              <li key={k} className={i.level === "error" ? "bad" : i.level === "warn" ? "warn" : "muted"}>
                {LEVEL_ICON[i.level]} {i.text}
              </li>
            ))}
          </ul>
          <div className="row">
            <input
              value={name}
              placeholder="기체 이름"
              onChange={(e) => setName(e.target.value)}
              aria-label="기체 이름"
            />
            <button className="on" disabled={!result?.can_assemble} onClick={save}>
              {editingId ? "다시 저장" : "저장"}
            </button>
            {/* 조립하기는 저장한 기체로 한다: 찾기 쉽게 저장과 함께 바로 연다 */}
            <button
              disabled={!result?.can_assemble}
              title="이 조합을 저장하고 바로 조립 작업대를 엽니다(부품함·공구로 실제 순서대로 조립)"
              onClick={() => {
                const b = save();
                if (b) setBench(b);
              }}
            >
              🔧 바로 조립하기
            </button>
          </div>
          {askSave && (
            <div className="row warn small" role="alert">
              부품이 바뀌어 다시 조립해야 합니다. 저장하면 이 기체의 조립·비행·정비 기록이 지워집니다 —
              <button onClick={save}>지우고 저장</button>
              <button
                onClick={() => {
                  setEditingId(null);
                  setAskSave(false);
                }}
                title="예전 기체는 그대로 두고, 지금 조합을 새 기체로 저장할 수 있게 합니다"
              >
                새 기체로
              </button>
              <button className="on" onClick={() => setAskSave(false)}>
                취소
              </button>
            </div>
          )}
          {saveError && !bench && !maint && !setup && (
            <div className="bad small" role="alert">
              {SAVE_FAILED}
            </div>
          )}
          {saved.length === 0 && result?.can_assemble && (
            <div className="muted small">저장하면 아래에 기체가 생기고, 조립하기·설정·시험·정비를 할 수 있습니다.</div>
          )}
          {saved.length > 0 && (
            <ul className="builder-saved small">
              {saved.map((b) => (
                <li key={b.id}>
                  <strong>{b.name}</strong> <span className="muted">({CLASS_NAME[b.class]})</span>
                  {active[b.class] === b.id && <span className="ok"> · 사용 중</span>}
                  <div className="muted">{b.canFly ? b.summary : "비행할 수 없는 조합"}</div>
                  {b.wear && (
                    <div className="muted">
                      ✈ 누적 비행 {b.wear.flightMin.toFixed(0)}분 · {b.wear.flights}회
                      {b.maintLog?.length
                        ? ` · 마지막 정비 ${new Date(b.maintLog[0].at).toLocaleDateString("ko-KR")}`
                        : " · 정비 기록 없음"}
                    </div>
                  )}
                  {b.assembly && (
                    <div className={b.assembly.faults.length ? "warn" : "ok"}>
                      🔧 조립함({b.assembly.minutes.toFixed(0)}분) · 결함 {b.assembly.faults.length}곳
                    </div>
                  )}
                  <div className="row">
                    <button
                      onClick={() => {
                        setCls(b.class);
                        setSpec(b.spec);
                        setName(b.name);
                        setEditingId(b.id);
                      }}
                    >
                      수정하기
                    </button>
                    <button
                      className="on"
                      disabled={!b.canFly}
                      title={b.class === "agri" ? "방제 과정에서 이 기체로 비행합니다(살포 장치가 있어야 함)" : ""}
                      onClick={() => {
                        onFly(b);
                        setActive(activeBuilds());
                      }}
                    >
                      이 기체로 비행하기
                    </button>
                    <button onClick={() => setBench(b)} title="실제 순서대로 공구를 골라 조립합니다">
                      🔧 조립하기
                    </button>
                    <button
                      disabled={!b.assembly}
                      onClick={() => setSetup(b)}
                      title="조립한 뒤: 보드 방향·수신기·모터 시험·PID"
                    >
                      ⚙ 설정·시험
                    </button>
                    <button
                      disabled={!b.assembly}
                      onClick={() => setMaint(b)}
                      title="비행을 마친 뒤: 점검·측정·교체·정비 기록"
                    >
                      🧰 정비
                    </button>
                    <button
                      className={askDelete === b.id ? "bad" : ""}
                      onBlur={() => setAskDelete((x) => (x === b.id ? null : x))}
                      title="기체와 조립·정비 기록을 함께 지웁니다(한 번 더 눌러야 지워짐)"
                      onClick={() => {
                        if (askDelete !== b.id) return setAskDelete(b.id);
                        setAskDelete(null);
                        deleteBuild(b.id);
                        setSaved(listBuilds());
                        setActive(activeBuilds());
                        if (editingId === b.id) setEditingId(null);
                      }}
                    >
                      {askDelete === b.id ? "정말 지우기" : "지우기"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="muted small">
            사양은 제조사 공개 자료(public/parts/SOURCES.md)이고, 추력표가 없는 조합은 이론식 추정입니다. 실제 기체와
            다를 수 있습니다.
          </div>
        </div>
      </div>
      {maint && (
        <MaintPanel
          build={maint}
          userId={userId}
          onClose={() => setMaint(null)}
          onSave={(b) => {
            if (store(b)) setMaint(null);
          }}
        />
      )}
      {/* 작업대·정비·설정 창은 이 창을 덮는다: 저장하지 못한 것을 그 위에 알린다 */}
      {saveError && (bench || maint || setup) && (
        <div className="panel save-failed bad" role="alert">
          {SAVE_FAILED}. 창을 닫으면 이번 작업은 남지 않습니다.{" "}
          <button onClick={() => setSaveError(false)}>확인</button>
        </div>
      )}
      {setup && (
        <SetupPanel
          build={setup}
          pidStep={pidStep}
          onClose={() => setSetup(null)}
          onSave={(b) => {
            if (store(b)) setSetup(null);
          }}
        />
      )}
      {bench && (
        <Workbench
          build={bench}
          userId={userId}
          onClose={() => setBench(null)}
          onSave={(faults, minutes, flips) => {
            const rotors = ((bench.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
            // 모터선 순서로 정해진 회전 방향: 기체마다 다르고, 두 가닥을 바꿔 꽂은 모터는 거꾸로
            const base = new Set(wiredDirections(bench.id, rotors).map((f) => ("motor" in f ? f.motor : -1)));
            const dirs = Array.from({ length: rotors }, (_, i) => i)
              .filter((i) => base.has(i) !== flips.includes(i))
              .map((i) => ({ kind: "motor_dir", motor: i }) as Fault);
            const b: SavedBuild = {
              ...bench,
              assembly: { faults, minutes, at: new Date().toISOString() },
              // 결함은 비행 제원에도 담아 시험 비행에서 드러나게(다음 단계)
              airframe: {
                ...bench.airframe,
                faults: [
                  ...faults,
                  // 모터선 순서로 정해진 회전 방향(설정의 모터 시험에서 바로잡는다)
                  ...dirs,
                ],
              },
            };
            if (store(b)) setBench(null);
          }}
        />
      )}
    </div>
  );
}
