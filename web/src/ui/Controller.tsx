// 조종기 창: 종류 선택(기본 Skydroid T12/H12), 연결 확인(축 값), 보정 마법사.
import { useEffect, useState } from "react";
import {
  BUILTIN_PROFILES,
  detectAxis,
  firstGamepad,
  loadCustomProfile,
  readGamepad,
  saveCustomProfile,
  saveProfileChoice,
  toFunctions,
  type AxisMap,
  type GamepadProfile,
  type StickMode,
} from "../input/input";
import type { Sticks } from "../sim/protocol";
import { LiveSticks } from "./Curriculum";

/** 보정 순서: 중립 → 기능 하나씩 끝까지 */
const STEPS: { key: keyof Sticks | "center"; text: string }[] = [
  { key: "center", text: "두 스틱을 모두 가운데에 두세요(스로틀도 가운데)." },
  { key: "throttle", text: "스로틀을 끝까지 올린 채로 두세요." },
  { key: "yaw", text: "러더를 끝까지 오른쪽으로 민 채로 두세요." },
  { key: "pitch", text: "엘리베이터를 끝까지 앞으로(위로) 민 채로 두세요." },
  { key: "roll", text: "에일러론을 끝까지 오른쪽으로 민 채로 두세요." },
];

const FN_NAME: Record<keyof Sticks, string> = {
  throttle: "스로틀",
  yaw: "러더",
  pitch: "엘리베이터",
  roll: "에일러론",
};

function usePad(): { id: string; axes: number[] } | null {
  const [pad, setPad] = useState<{ id: string; axes: number[] } | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => {
      const gp = firstGamepad();
      setPad(gp ? { id: gp.id, axes: [...gp.axes] } : null);
    }, 100);
    return () => clearInterval(t);
  }, []);
  return pad;
}

export function ControllerPanel({
  profile,
  onChange,
  stickMode,
  onClose,
}: {
  profile: GamepadProfile;
  onChange: (p: GamepadProfile) => void;
  stickMode: StickMode;
  onClose: () => void;
}) {
  const pad = usePad();
  const [custom, setCustom] = useState(loadCustomProfile);
  const [wizard, setWizard] = useState<{
    step: number;
    center: number[];
    axes: Partial<Record<keyof Sticks, AxisMap>>;
  } | null>(null);
  const [msg, setMsg] = useState("");
  const choose = (p: GamepadProfile) => {
    saveProfileChoice(p.id);
    onChange(p);
  };
  const choices = custom ? [...BUILTIN_PROFILES, custom] : BUILTIN_PROFILES;

  const live = pad ? readGamepad(profile) : null;
  const sticks = live ? (live.sticks ?? toFunctions(live.raw!, stickMode)) : null;

  const next = () => {
    if (!wizard || !pad) return;
    const step = STEPS[wizard.step];
    if (step.key === "center") {
      setWizard({ ...wizard, step: 1, center: pad.axes });
      setMsg("");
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
    if (wizard.step + 1 < STEPS.length) {
      setWizard({ ...wizard, step: wizard.step + 1, axes });
      return;
    }
    const p: GamepadProfile = {
      id: "custom",
      name: "내 조종기(보정값)",
      kind: "functions",
      axes: axes as Record<keyof Sticks, AxisMap>,
      deadzone: 0.03,
    };
    saveCustomProfile(p);
    setCustom(p);
    choose(p);
    setWizard(null);
    setMsg("보정을 저장했습니다. 스틱을 움직여 그림이 같은 방향으로 움직이는지 확인하세요.");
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

      <div className="muted small" style={{ marginTop: 8 }}>
        연결
      </div>
      {pad ? (
        <>
          <div className="small">{pad.id}</div>
          <div className="axes">
            {pad.axes.slice(0, 8).map((v, i) => (
              <div key={i} className="axis" title={`축 ${i}: ${v.toFixed(2)}`}>
                <span>{i}</span>
                <div className="bar">
                  <div style={{ left: `${50 + Math.min(0, v) * 50}%`, width: `${Math.abs(v) * 50}%` }} />
                </div>
              </div>
            ))}
          </div>
          {sticks && (
            <div className="demo-sticks">
              <LiveSticks sticks={sticks} mode={stickMode} />
            </div>
          )}
        </>
      ) : (
        <div className="muted small">
          조종기가 보이지 않습니다. 연결한 뒤 스틱을 한 번 움직이세요(브라우저는 입력이 있어야 조종기를 알려 줍니다).
        </div>
      )}

      {wizard ? (
        <div className="wizard">
          <div>
            보정 {wizard.step + 1}/{STEPS.length}: {STEPS[wizard.step].text}
          </div>
          <div className="row">
            <button className="on" onClick={next} disabled={!pad}>
              다음
            </button>
            <button onClick={() => setWizard(null)}>취소</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setWizard({ step: 0, center: [], axes: {} })} disabled={!pad} style={{ marginTop: 8 }}>
          보정 시작
        </button>
      )}
      {msg && <div className="small">{msg}</div>}

      {profile.id === "skydroid" && (
        <details className="small" open>
          <summary>Skydroid T12/H12 연결 방법</summary>
          <ol>
            <li>조종기 자체는 PC 조이스틱으로 잡히지 않습니다. 기체용 R12 수신기를 PC 연결용으로 씁니다.</li>
            <li>조종기의 Device Helper 앱에서 손 모드를 모드 2로, 수신기 출력을 SBUS로 둡니다.</li>
            <li>R12의 SBUS 출력을 SBUS→USB 조이스틱 어댑터에 연결하고, 어댑터를 PC USB에 꽂습니다.</li>
            <li>조종기를 켜고 위 축 막대가 움직이는지 본 뒤, 방향이 다르면 [보정 시작]으로 맞춥니다.</li>
          </ol>
        </details>
      )}
    </div>
  );
}
