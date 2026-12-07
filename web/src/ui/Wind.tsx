// 바람 설정(풍속·풍향·돌풍)과 화면 속 풍향 표시.
import type { WindSetting } from "../sim/protocol";

/** 조종자 기준 풍향 이름(불어오는 쪽). 0 = 전방(E지점 쪽) */
export function windFromName(deg: number): string {
  const names = ["정면", "오른쪽 앞", "오른쪽", "오른쪽 뒤", "뒤", "왼쪽 뒤", "왼쪽", "왼쪽 앞"];
  return names[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/**
 * 데모 시작 때 읽어 줄 바람 안내(기수 = 전방 기준). 바람이 거의 없으면 null.
 * 자세모드는 불어오는 쪽으로 스틱을 밀어 버티고, GPS 모드는 FC가 버틴다
 */
export function windBriefing(w: WindSetting, gps: boolean): string | null {
  if (w.speed < 0.5) return null;
  const from = windFromName(w.fromDeg);
  const head = `바람이 ${from}에서 초속 ${w.speed}미터로 붑니다.`;
  if (gps) return `${head} GPS 모드에서는 기체가 스스로 바람을 버티므로, 바람 때문에 스틱을 줄 필요는 없습니다.`;
  const a = (w.fromDeg * Math.PI) / 180;
  const sticks = [
    Math.abs(Math.cos(a)) > 0.38 ? `엘리베이터 ${Math.cos(a) > 0 ? "앞" : "뒤"}` : "",
    Math.abs(Math.sin(a)) > 0.38 ? `에일러론 ${Math.sin(a) > 0 ? "오른쪽" : "왼쪽"}` : "",
  ].filter(Boolean);
  return `${head} 자세모드에서는 바람이 불어오는 쪽으로 ${sticks.join("과 ")}을 살짝 밀고 버텨야 합니다. 화면의 주황 고리가 바람을 버티는 만큼입니다. 기수를 돌리면 버티는 스틱 방향도 바뀝니다.`;
}

const PRESETS: { label: string; w: Omit<WindSetting, "fromDeg"> }[] = [
  { label: "무풍", w: { speed: 0, gust: 0 } },
  { label: "약풍", w: { speed: 2, gust: 0.4 } },
  { label: "보통", w: { speed: 4, gust: 0.8 } },
  { label: "강풍", w: { speed: 6, gust: 1.2 } },
];

export function WindControl({ value, onChange }: { value: WindSetting; onChange: (w: WindSetting) => void }) {
  return (
    <div className="wind-ctl">
      <div className="row">
        <strong>바람</strong>
        <div className="group">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              className={value.speed === p.w.speed && value.gust === p.w.gust ? "on" : ""}
              onClick={() => onChange({ ...p.w, fromDeg: value.fromDeg })}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <label>
        풍속 {value.speed.toFixed(1)} m/s
        <input
          type="range"
          min={0}
          max={10}
          step={0.5}
          value={value.speed}
          onChange={(e) => onChange({ ...value, speed: Number(e.target.value) })}
        />
      </label>
      <label>
        불어오는 방향: {windFromName(value.fromDeg)} ({value.fromDeg}°)
        <input
          type="range"
          min={0}
          max={345}
          step={15}
          value={value.fromDeg}
          onChange={(e) => onChange({ ...value, fromDeg: Number(e.target.value) })}
        />
      </label>
      {value.speed + 2 * value.gust > 9 && (
        <div className="warn small">
          순간 풍속이 기체 한계(약 9~10m/s)에 가깝습니다. 데모도 경로를 벗어날 수 있습니다.
        </div>
      )}
      <label>
        돌풍 ±{value.gust.toFixed(1)} m/s
        <input
          type="range"
          min={0}
          max={3}
          step={0.1}
          value={value.gust}
          onChange={(e) => onChange({ ...value, gust: Number(e.target.value) })}
        />
      </label>
    </div>
  );
}

/**
 * 위쪽 상태 줄의 작은 풍향·풍속 표시(상태 정보 창을 접거나 모의 평가에서도 보인다 — 실제 시험장의 풍향계처럼).
 * 화살표는 바람이 흘러가는 방향, 위 = 전방(E지점).
 */
export function WindChip({ wx, wy }: { wx: number; wy: number }) {
  const speed = Math.hypot(wx, wy);
  const deg = (Math.atan2(wx, wy) * 180) / Math.PI;
  const from = ((Math.atan2(-wx, -wy) * 180) / Math.PI + 360) % 360;
  const calm = speed < 0.1;
  return (
    <span
      className="state-chip wind"
      title={`풍향·풍속: ${calm ? "무풍" : `${windFromName(from)}에서 ${speed.toFixed(1)} m/s`} (화살표는 바람이 흘러가는 방향, 위 = 전방 E지점)`}
      aria-label={`바람 ${calm ? "무풍" : `${windFromName(from)}에서 ${speed.toFixed(1)} m/s`}`}
    >
      {calm ? (
        "바람 없음"
      ) : (
        <>
          <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden style={{ transform: `rotate(${deg}deg)` }}>
            <line x1="0" y1="5" x2="0" y2="-3" stroke="currentColor" strokeWidth="1.6" />
            <polygon points="0,-6 3.2,-1.5 -3.2,-1.5" fill="currentColor" />
          </svg>{" "}
          {speed.toFixed(1)} m/s
        </>
      )}
    </span>
  );
}

/** 풍향 나침반: 위 = 전방(E지점). 화살표는 바람이 흘러가는 방향. */
export function WindIndicator({ wx, wy }: { wx: number; wy: number }) {
  const speed = Math.hypot(wx, wy);
  // 흘러가는 방향(화면: 오른쪽 +x, 위 +y)
  const ang = Math.atan2(wx, wy);
  const from = ((Math.atan2(-wx, -wy) * 180) / Math.PI + 360) % 360;
  const len = Math.min(1, speed / 8) * 15 + 6;
  const dx = Math.sin(ang) * len;
  const dy = -Math.cos(ang) * len;
  return (
    <div className="wind-ind" title="위쪽이 전방(E지점). 화살표는 바람이 흘러가는 방향">
      <svg width="56" height="56" viewBox="-28 -28 56 56" aria-label="풍향">
        <circle r="25" fill="none" stroke="#5b646b" strokeWidth="1.5" />
        <text x="0" y="-16" textAnchor="middle" fontSize="9" fill="#b7c0c7">
          E
        </text>
        {speed > 0.1 && (
          <>
            <line x1={-dx} y1={-dy} x2={dx} y2={dy} stroke="#e8f1ff" strokeWidth="3" strokeLinecap="round" />
            <polygon
              points="0,-6 4.5,3 -4.5,3"
              fill="#e8f1ff"
              transform={`translate(${dx},${dy}) rotate(${(ang * 180) / Math.PI})`}
            />
          </>
        )}
      </svg>
      <div>
        <div>바람 {speed.toFixed(1)} m/s</div>
        <div className="muted">{speed > 0.1 ? `${windFromName(from)}에서` : "무풍"}</div>
      </div>
    </div>
  );
}
