// 화면 표시 설정: 보조 창(상태 정보·미니맵·도움말·데모 안내)과 경로 표시(기준 경로·허용 범위·궤적)를 켜고 끈다.
// 연습 단계에 맞게 고르고, "실전처럼"은 실제 시험처럼 보조 표시를 모두 끈다. 설정은 브라우저에 저장된다.
import { useEffect, useState } from "react";
import { COLORS } from "../scene/paths";
import { koVoice, koVoices, loadVoiceName, saveVoiceName, speakTest, voiceSupported } from "../curriculum/curriculum";
import { safeSet } from "../store";
import { isPhone } from "./phone/usePhone";

export interface DisplaySettings {
  hud: boolean;
  minimap: boolean;
  help: boolean;
  demoBanner: boolean;
  refLine: boolean;
  zones: boolean;
  trail: boolean;
  /** 바람 보기: 기체 둘레 바람 줄기·하강풍, 기체 위 바람 화살표 */
  wind: boolean;
  /** 로터 흐름 단면: 공기 속도 벡터장·유선, 로터마다 추력 화살표(3D 실제 크기 + 확대 창) */
  flow: boolean;
}

export const ALL_ON: DisplaySettings = {
  hud: true,
  minimap: true,
  help: true,
  demoBanner: true,
  refLine: true,
  zones: true,
  trail: true,
  wind: true,
  flow: true,
};

/** 실제 시험처럼: 화면에 보조 표시 없이 기체만 보고 조종 */
export const EXAM_LIKE: DisplaySettings = {
  hud: false,
  minimap: false,
  help: false,
  demoBanner: true,
  refLine: false,
  zones: false,
  trail: false,
  wind: false,
  flow: false,
};

const STORAGE_KEY = "du-drone-sim.display";

export function loadDisplay(): DisplaySettings {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<DisplaySettings> | null;
    // 바람 보기·로터 흐름은 처음에는 끔(켜 둔 사람만 이어서)
    return { ...ALL_ON, wind: false, flow: false, ...(v ?? {}) };
  } catch {
    return { ...ALL_ON, wind: false, flow: false };
  }
}

export function saveDisplay(d: DisplaySettings) {
  safeSet(STORAGE_KEY, JSON.stringify(d));
}

type Key = keyof DisplaySettings;

const WINDOWS: { key: Key; label: string; hint: string }[] = [
  { key: "hud", label: "상태 정보", hint: "시간·고도·기수·속도·바람·GPS (왼쪽 아래)" },
  { key: "minimap", label: "미니맵", hint: "위에서 본 기체 위치 (오른쪽 아래)" },
  { key: "help", label: "조작 도움말", hint: "키보드 조작 안내" },
  { key: "demoBanner", label: "데모 안내", hint: "데모 비행 중 현재 기동·진행률" },
];
const AIR: { key: Key; label: string; hint: string }[] = [
  {
    key: "wind",
    label: "바람",
    hint: "기체 둘레 바람 줄기(길이·색 = 세기, 흰 → 빨강)·로터 하강풍, 기체 위 바람 화살표",
  },
  {
    key: "flow",
    label: "로터 흐름",
    hint: "기체를 자른 단면의 공기 속도 벡터장·유선, 로터마다 추력 화살표 — 와류 고리 상태(VRS)를 볼 때",
  },
];
const PATHS: { key: Key; label: string; hint: string; color?: string }[] = [
  { key: "refLine", label: "기준 경로", hint: "따라가야 할 경로 선 (R 키)", color: COLORS.reference },
  { key: "zones", label: "허용 범위", hint: "수평 1m 띠, 정지비행 원통(고도 ±0.5m) (T 키)", color: COLORS.reference },
  { key: "trail", label: "내 궤적", hint: "지나온 길(기록 후에는 편차 색)", color: COLORS.mine },
];

export function DisplayPanel({
  value,
  onChange,
  onClearTrail,
  replay,
  onClose,
}: {
  value: DisplaySettings;
  onChange: (d: DisplaySettings) => void;
  onClearTrail?: () => void;
  /** 리플레이 중에는 경로 표시만 */
  replay?: boolean;
  onClose: () => void;
}) {
  const set = (k: Key, v: boolean) => onChange({ ...value, [k]: v });
  const row = (o: { key: Key; label: string; hint: string; color?: string }) => (
    <label key={o.key} className="disp-row">
      <input type="checkbox" checked={value[o.key]} onChange={(e) => set(o.key, e.target.checked)} />
      <span>
        {o.color && <span style={{ color: o.color }}>■ </span>}
        {o.label}
        <span className="muted small"> {o.hint}</span>
      </span>
    </label>
  );
  return (
    <div className="wind-ctl" role="dialog" aria-label="화면 표시 설정">
      <div className="row">
        <strong>화면 표시</strong>
        <button onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      {!replay && (
        <>
          <div className="group">
            <button onClick={() => onChange(ALL_ON)}>모두 보기</button>
            <button onClick={() => onChange(EXAM_LIKE)} title="보조 창과 경로 표시를 모두 끕니다">
              실전처럼
            </button>
          </div>
          <div className="muted small">보조 창</div>
          {(isPhone() ? WINDOWS.filter((w) => w.key === "demoBanner") : WINDOWS).map(row)}
        </>
      )}
      <div className="muted small">경로</div>
      {PATHS.map(row)}
      {onClearTrail && (
        <button className="small-btn" onClick={onClearTrail}>
          궤적 지우기
        </button>
      )}
      <div className="muted small">공기 흐름</div>
      {AIR.map(row)}
      {!replay && <VoicePicker />}
      {!replay && !value.hud && (
        <div className="muted small">
          상태 정보를 숨겨도 GPS 끊김·자동 귀환 중단 같은 경고는 화면 위쪽에 표시됩니다.
        </div>
      )}
    </div>
  );
}

/** 음성 고르기와 들어 보기(윈도우에서 말이 끊기거나 어색하면 다른 음성을 골라 본다) */
function VoicePicker() {
  const [voices, setVoices] = useState(() => koVoices());
  const [name, setName] = useState(() => loadVoiceName() ?? "");
  useEffect(() => {
    if (!voiceSupported) return;
    const update = () => setVoices(koVoices());
    speechSynthesis.addEventListener("voiceschanged", update);
    return () => speechSynthesis.removeEventListener("voiceschanged", update);
  }, []);
  if (!voiceSupported) return null;
  const auto = koVoice();
  return (
    <>
      <div className="muted small">음성</div>
      <div className="row">
        <select
          aria-label="음성 고르기"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            saveVoiceName(e.target.value || null);
          }}
        >
          <option value="">자동{!name && auto ? ` (${auto.name})` : ""}</option>
          {voices.map((v) => (
            <option key={v.name} value={v.name}>
              {v.name}
              {v.localService ? "" : " · 온라인"}
            </option>
          ))}
        </select>
        <button onClick={speakTest} title="시험 구호와 초 세기를 들어 봅니다">
          🔊 들어 보기
        </button>
      </div>
      <div className="muted small">
        윈도우에서 말이 끊기거나 어색하면 다른 음성을 골라 들어 보세요. 엣지(Edge) 브라우저의 “Natural” 음성이 가장
        매끄럽습니다.
      </div>
    </>
  );
}

/** 툴바에 바로 보이는 경로 표시 켜기/끄기 버튼(R·T 키와 같다) */
export function PathToggles({
  value,
  onChange,
  disabled,
}: {
  value: DisplaySettings;
  onChange: (d: DisplaySettings) => void;
  disabled?: boolean;
}) {
  const btn = (key: "refLine" | "zones", label: string, shortcut: string) => (
    <button
      className={value[key] && !disabled ? "on" : ""}
      aria-pressed={value[key] && !disabled}
      disabled={disabled}
      onClick={() => onChange({ ...value, [key]: !value[key] })}
      title={disabled ? "모의 평가 중에는 경로 표시를 켤 수 없습니다" : `${label} 표시 켜기/끄기 (${shortcut} 키)`}
    >
      <span style={{ color: COLORS.reference }}>■</span> {label}
    </button>
  );
  return (
    <div className="group" role="group" aria-label="경로 표시">
      {btn("refLine", "기준 경로", "R")}
      {btn("zones", "허용 범위", "T")}
    </div>
  );
}
