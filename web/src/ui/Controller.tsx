// 조종기 창: 종류 선택(기본 Skydroid T12/H12), 스틱 동작 막대, 원시 축 막대, 보정 마법사.
import { useEffect, useState } from "react";
import {
  BUILTIN_PROFILES,
  detectAxis,
  firstGamepad,
  autoChosen,
  getTrim,
  setTrim,
  THROTTLE_CENTER_DZ,
  loadCustomProfile,
  rangeReached,
  readGamepad,
  saveCustomProfile,
  saveProfileChoice,
  toFunctions,
  withRange,
  type AxisMap,
  type GamepadProfile,
  type RawSticks,
  type StickMode,
} from "../input/input";
import type { Sticks } from "../sim/protocol";
import { LiveSticks } from "./Curriculum";
import { ControllerAux } from "./ControllerAux";
import type { AuxMap } from "../input/aux";

type Fn = keyof Sticks;
const FNS: Fn[] = ["throttle", "yaw", "pitch", "roll"];
const FN_NAME: Record<Fn, string> = { throttle: "스로틀", yaw: "러더", pitch: "엘리베이터", roll: "에일러론" };
/** 막대 양 끝 뜻 */
const FN_ENDS: Record<Fn, [string, string]> = {
  throttle: ["내림", "올림"],
  yaw: ["왼쪽", "오른쪽"],
  pitch: ["뒤", "앞"],
  roll: ["왼쪽", "오른쪽"],
};
const RAW_NAME: Record<keyof RawSticks, string> = {
  lx: "왼쪽 스틱 좌우",
  ly: "왼쪽 스틱 상하",
  rx: "오른쪽 스틱 좌우",
  ry: "오른쪽 스틱 상하",
};

/** 보정 순서: 중립 → 기능 하나씩 끝까지 → 끝점(범위) */
const STEPS: { key: Fn | "center" | "range"; text: string }[] = [
  { key: "center", text: "두 스틱을 모두 가운데에 두세요(스로틀도 가운데)." },
  { key: "throttle", text: "스로틀을 끝까지 올린 채로 두세요." },
  { key: "yaw", text: "러더를 끝까지 오른쪽으로 민 채로 두세요." },
  { key: "pitch", text: "엘리베이터를 끝까지 앞으로(위로) 민 채로 두세요." },
  { key: "roll", text: "에일러론을 끝까지 오른쪽으로 민 채로 두세요." },
  {
    key: "range",
    text: "두 스틱을 끝까지 크게 여러 번 돌리세요(아래·왼쪽·뒤 끝까지). 앞 단계는 올림·오른쪽·앞만 보았으므로, 여기서 기능마다 양쪽 끝이 모두 ✓가 되어야 [완료]를 누를 수 있습니다.",
  },
];

interface Wizard {
  step: number;
  center: number[];
  axes: Partial<Record<Fn, AxisMap>>;
  /** 범위 단계에서 본 축별 최소·최대 */
  lo: number[];
  hi: number[];
}

function usePad(): { id: string; axes: number[] } | null {
  const [pad, setPad] = useState<{ id: string; axes: number[] } | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => {
      const gp = firstGamepad();
      setPad(gp ? { id: gp.id, axes: [...gp.axes] } : null);
    }, 50);
    return () => clearInterval(t);
  }, []);
  return pad;
}

const pct = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`;
/** -1..1 → 막대 안 위치(%) */
const pos = (v: number) => 50 + Math.max(-1, Math.min(1, v)) * 50;

/** 가운데에서 양쪽으로 차는 막대 */
function CenterBar({
  value,
  deadzone = 0,
  marks,
  hot,
}: {
  value: number;
  deadzone?: number;
  /** 보정 중 본 최소·최대(-1..1) */
  marks?: [number, number];
  hot?: boolean;
}) {
  const v = Math.max(-1, Math.min(1, value));
  return (
    <div className={`cbar${hot ? " hot" : ""}`}>
      {deadzone > 0 && (
        <div className="dz" style={{ left: `${pos(-deadzone)}%`, width: `${deadzone * 100}%` }} title="데드존" />
      )}
      <div className="fill" style={{ left: `${pos(Math.min(0, v))}%`, width: `${Math.abs(v) * 50}%` }} />
      <div className="mid" />
      {marks && (
        <>
          <div className="mark" style={{ left: `${pos(marks[0])}%` }} />
          <div className="mark" style={{ left: `${pos(marks[1])}%` }} />
        </>
      )}
    </div>
  );
}

export function ControllerPanel({
  profile,
  onChange,
  stickMode,
  fpv,
  keyboardSticks,
  aux,
  onAux,
  onClose,
}: {
  profile: GamepadProfile;
  onChange: (p: GamepadProfile) => void;
  /** 스위치·다이얼·버튼 배정 */
  aux: AuxMap;
  onAux: (m: AuxMap) => void;
  stickMode: StickMode;
  /** FPV: 스로틀이 곧 추력이라 가운데 여유 폭을 쓰지 않는다 */
  fpv: boolean;
  /** 조종기가 없을 때 보여 줄 지금 스틱 값(키보드) */
  keyboardSticks?: Sticks;
  onClose: () => void;
}) {
  const pad = usePad();
  const [custom, setCustom] = useState(loadCustomProfile);
  const [wizard, setWizard] = useState<Wizard | null>(null);
  const [msg, setMsg] = useState("");
  const choose = (p: GamepadProfile) => {
    saveProfileChoice(p.id);
    onChange(p);
  };
  const choices = custom ? [...BUILTIN_PROFILES, custom] : BUILTIN_PROFILES;
  const step = wizard ? STEPS[wizard.step] : null;

  // 범위 단계: 축마다 본 최소·최대를 모은다
  useEffect(() => {
    if (!pad || !wizard || step?.key !== "range") return;
    const lo = pad.axes.map((v, i) => Math.min(v, wizard.lo[i] ?? v));
    const hi = pad.axes.map((v, i) => Math.max(v, wizard.hi[i] ?? v));
    if (lo.some((v, i) => v !== wizard.lo[i]) || hi.some((v, i) => v !== wizard.hi[i]))
      setWizard({ ...wizard, lo, hi });
  }, [pad, wizard, step]);

  const live = pad ? readGamepad(profile, fpv) : null;
  const sticks: Sticks | null = live ? (live.sticks ?? toFunctions(live.raw!, stickMode)) : (keyboardSticks ?? null);

  // 원시 축마다 무슨 기능(또는 스틱)인지
  const axisRole = new Map<number, string>();
  const axisInvert = new Map<number, boolean>();
  if (wizard) {
    for (const f of FNS) {
      const a = wizard.axes[f];
      if (a) {
        axisRole.set(a.index, FN_NAME[f]);
        axisInvert.set(a.index, a.invert);
      }
    }
  } else if (profile.kind === "functions") {
    for (const f of FNS) {
      const i = (pad && autoChosen(profile.id, pad.id, f)) ?? profile.axes[f].index;
      axisRole.set(i, FN_NAME[f]);
      axisInvert.set(i, profile.axes[f].invert);
    }
  } else {
    for (const k of Object.keys(RAW_NAME) as (keyof RawSticks)[]) {
      axisRole.set(profile.axes[k].index, RAW_NAME[k]);
      axisInvert.set(profile.axes[k].index, profile.axes[k].invert);
    }
  }
  // 기능 단계에서 지금 가장 많이 움직인 축(아직 안 쓴 축 중)
  let moving = -1;
  if (pad && wizard && step && step.key !== "center" && step.key !== "range") {
    const used = Object.values(wizard.axes).map((a) => a!.index);
    moving = detectAxis(wizard.center, pad.axes, used)?.index ?? -1;
  }
  // 끝까지 돌리기 단계: 기능마다 양쪽 끝(내림·올림, 왼쪽·오른쪽, 뒤·앞)까지 가 보았는지 — 모두 가야 [완료]
  const reach =
    wizard && step?.key === "range"
      ? (Object.fromEntries(
          FNS.map((f) => {
            const a = wizard.axes[f]!;
            return [f, rangeReached(a, wizard.lo[a.index] ?? a.center, wizard.hi[a.index] ?? a.center)];
          }),
        ) as Record<Fn, { low: boolean; high: boolean }>)
      : null;
  const reachAll = !!reach && FNS.every((f) => reach[f].low && reach[f].high);
  const fnAxis = (f: Fn): AxisMap | null => (profile.kind === "functions" ? profile.axes[f] : null);

  const next = () => {
    if (!wizard || !pad || !step) return;
    if (step.key === "center") {
      setWizard({ ...wizard, step: 1, center: pad.axes });
      setMsg("");
      return;
    }
    if (step.key === "range") {
      if (!reachAll) {
        setMsg("아직 끝까지 가 보지 않은 쪽(○)이 있습니다. 스틱을 아래·왼쪽·뒤 끝까지도 돌려 주세요.");
        return;
      }
      const axes = Object.fromEntries(
        FNS.map((f) => {
          const a = wizard.axes[f]!;
          return [f, withRange(a, wizard.lo[a.index] ?? a.min, wizard.hi[a.index] ?? a.max)];
        }),
      ) as Record<Fn, AxisMap>;
      const p: GamepadProfile = { id: "custom", name: "내 조종기(보정값)", kind: "functions", axes, deadzone: 0.03 };
      saveCustomProfile(p);
      setCustom(p);
      choose(p);
      setWizard(null);
      setMsg("보정을 저장했습니다. 스틱을 움직여 막대가 같은 방향으로 끝까지(±100%) 가는지 확인하세요.");
      return;
    }
    const used = Object.values(wizard.axes).map((a) => a!.index);
    const found = detectAxis(wizard.center, pad.axes, used);
    if (!found) {
      setMsg(`${FN_NAME[step.key]} 축을 찾지 못했습니다. 끝까지 민 채로 다시 눌러 주세요.`);
      return;
    }
    setMsg("");
    const axes = { ...wizard.axes, [step.key]: found };
    const isLast = wizard.step + 1 === STEPS.length - 1;
    setWizard({
      ...wizard,
      step: wizard.step + 1,
      axes,
      // 범위 단계는 중립값에서 시작
      lo: isLast ? [...wizard.center] : wizard.lo,
      hi: isLast ? [...wizard.center] : wizard.hi,
    });
  };

  return (
    <div className="panel controller" role="dialog" aria-label="조종기">
      <div className="row">
        <strong>조종기</strong>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="muted small">종류</div>
      {choices.map((p) => (
        <label key={p.id} className="choice">
          <input type="radio" checked={profile.id === p.id} onChange={() => choose(p)} /> {p.name}
          {p.id === "skydroid" && <span className="muted small"> (기본)</span>}
        </label>
      ))}

      <div className="section-title">
        스틱 동작 <span className="muted small">{pad ? "(조종기, 보정 적용 후)" : sticks ? "(키보드)" : ""}</span>
      </div>
      {sticks ? (
        <div className="fn-bars" aria-label="스틱 동작">
          {FNS.map((f) => {
            const a = fnAxis(f);
            return (
              <div key={f} className="fn-row" data-fn={f}>
                <span className="fn-name">{FN_NAME[f]}</span>
                <span className="end muted small">{FN_ENDS[f][0]}</span>
                <CenterBar value={sticks[f]} deadzone={pad ? profile.deadzone : 0} />
                <span className="end muted small">{FN_ENDS[f][1]}</span>
                <span className="fn-val">{pct(sticks[f])}</span>
                {pad && a && (
                  <span className="muted small fn-axis">
                    축 {autoChosen(profile.id, pad.id, f) ?? a.index}
                    {autoChosen(profile.id, pad.id, f) !== undefined ? " (알아서 찾음)" : ""}
                    {a.invert ? " 반전" : ""}
                  </span>
                )}
              </div>
            );
          })}
          <div className="demo-sticks">
            <LiveSticks sticks={sticks} mode={stickMode} />
          </div>
        </div>
      ) : (
        <div className="muted small">조종기도 키보드 입력도 아직 없습니다.</div>
      )}

      <div className="section-title">
        원시 축 값 <span className="muted small">(보정용, 어댑터가 보내는 값 그대로)</span>
      </div>
      {pad ? (
        <>
          <div className="small">{pad.id}</div>
          <div className="raw-bars" aria-label="원시 축 값">
            {pad.axes.slice(0, 8).map((v, i) => {
              const marks: [number, number] | undefined =
                step?.key === "range" ? [wizard!.lo[i] ?? v, wizard!.hi[i] ?? v] : undefined;
              return (
                <div key={i} className={`raw-row${i === moving ? " moving" : ""}`}>
                  <span className="ax">축 {i}</span>
                  <CenterBar value={v} marks={marks} hot={i === moving} />
                  <span className="raw-val">{v.toFixed(2)}</span>
                  <span className="muted small role">
                    {axisRole.get(i) ?? ""}
                    {axisInvert.get(i) ? " (반전)" : ""}
                    {i === moving ? " ← 지금 움직이는 축" : ""}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="muted small">
          조종기가 보이지 않습니다. 연결한 뒤 스틱을 한 번 움직이세요(브라우저는 입력이 있어야 조종기를 알려 줍니다).
        </div>
      )}

      {wizard && step ? (
        <div className="wizard">
          <div>
            보정 {wizard.step + 1}/{STEPS.length}: {step.text}
          </div>
          {reach && (
            <ul className="range-check small" aria-label="끝까지 확인">
              {FNS.map((f) => (
                <li key={f} data-fn={f}>
                  {FN_NAME[f]}: {reach[f].low ? "✓" : "○"} {FN_ENDS[f][0]} · {reach[f].high ? "✓" : "○"} {FN_ENDS[f][1]}
                </li>
              ))}
            </ul>
          )}
          <div className="row">
            <button className="on" onClick={next} disabled={!pad || (!!reach && !reachAll)}>
              {step.key === "range" ? "완료" : "다음"}
            </button>
            <button onClick={() => setWizard(null)}>취소</button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setWizard({ step: 0, center: [], axes: {}, lo: [], hi: [] })}
          disabled={!pad}
          style={{ marginTop: 8 }}
        >
          보정 시작
        </button>
      )}
      {msg && <div className="small">{msg}</div>}

      {pad && profile.kind === "functions" && (
        <div className="small" aria-label="스틱 가운데 맞춤">
          <div className="section-title">
            스틱 가운데 맞춤 <span className="muted small">(자동)</span>
          </div>
          <div className="muted small">
            조종기·어댑터는 스틱을 놓아도 값이 딱 0이 아닐 때가 많아, 그대로 두면 이륙하자마자 기체가 앞뒤·좌우로
            흐릅니다. 기체가 땅에 있고 시동이 꺼진 동안 스틱을 놓아 두면 1.5초 뒤 그 자리를 가운데로
            잡습니다(러더·엘리베이터·에일러론). 스로틀은 스프링이 없는 조종기가 많아 맞추지 않고, 가운데 ±
            {Math.round(THROTTLE_CENTER_DZ * 50)}%를 "그 높이에서 정지"로 넓게 봅니다(실기체 비행제어기와 같은 방식).
            FPV는 스로틀이 곧 추력이라 이 폭을 쓰지 않습니다.
          </div>
          <div>
            스틱을 놓았을 때 값(이만큼 빼서 씀):{" "}
            {(["yaw", "pitch", "roll"] as const)
              .map((f) => `${FN_NAME[f]} ${pct(getTrim(profile.id, pad.id)[f] ?? 0)}`)
              .join(" · ")}{" "}
            <button onClick={() => setTrim(profile.id, pad.id, {})}>지우기</button>
          </div>
        </div>
      )}

      <ControllerAux profile={profile} aux={aux} onAux={onAux} />

      {profile.id === "skydroid" && (
        <details className="small">
          <summary>Skydroid T12/H12 연결 방법</summary>
          <ol>
            <li>조종기 자체는 PC 조이스틱으로 잡히지 않습니다. 기체용 R12 수신기를 PC 연결용으로 씁니다.</li>
            <li>조종기의 Device Helper 앱에서 손 모드를 모드 2로, 수신기 출력을 SBUS로 둡니다.</li>
            <li>R12의 SBUS 출력을 SBUS→USB 조이스틱 어댑터에 연결하고, 어댑터를 PC USB에 꽂습니다.</li>
            <li>조종기를 켜고 막대가 움직이는지 본 뒤, 방향이나 끝 값이 다르면 [보정 시작]으로 맞춥니다.</li>
          </ol>
        </details>
      )}
      {profile.id === "flysky-i6" && (
        <details className="small">
          <summary>Flysky FS-i6 연결 방법</summary>
          <ol>
            <li>
              FS-i6에는 USB 단자가 없습니다. 뒤쪽 트레이너 포트에 시뮬레이터 동글(FS-SM100 등)을 꽂고, 동글을 PC USB에
              꽂습니다.
            </li>
            <li>조종기를 켜고, 설정(SYSTEM)에서 손 모드가 모드 2인지 확인합니다.</li>
            <li>막대가 움직이는지 본 뒤, 축 순서나 방향이 다르면 [보정 시작]으로 맞춥니다(동글마다 다를 수 있음).</li>
          </ol>
        </details>
      )}
    </div>
  );
}
