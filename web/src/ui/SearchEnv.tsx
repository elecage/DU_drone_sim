// 수색 환경: 낮·밤, 맑음·안개·비, 탐조등. 환경마다 가시광 카메라와 열화상이 알아볼 수 있는 거리가 다르다.
export interface SearchEnvState {
  night: boolean;
  weather: "clear" | "fog" | "rain";
  spotlight: boolean;
}

export const envLabel = (e: SearchEnvState) =>
  `${e.night ? "🌙 밤" : "☀ 낮"}·${e.weather === "fog" ? "🌫 안개" : e.weather === "rain" ? "🌧 비" : "맑음"}`;

/** sim-core SearchEnv::visibility와 같은 배율(화면 안내용) */
export function visibility(e: SearchEnvState, thermal: boolean) {
  const fog = e.weather === "fog" ? 1 : 0;
  const rain = e.weather === "rain" ? 1 : 0;
  if (thermal) return (e.night ? 1 : 0.8) * (1 - 0.4 * fog) * (1 - 0.5 * rain);
  return (e.night ? (e.spotlight ? 0.5 : 0.25) : 1) * (1 - 0.65 * fog) * (1 - 0.4 * rain);
}

export function SearchEnvPanel({
  env,
  onChange,
  onClose,
}: {
  env: SearchEnvState;
  onChange: (e: SearchEnvState) => void;
  onClose: () => void;
}) {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="panel wind-panel search-env" role="dialog" aria-label="수색 환경">
      <div className="row">
        <strong>🌙 수색 환경</strong>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="row">
        <div className="group">
          <button className={!env.night ? "on" : ""} onClick={() => onChange({ ...env, night: false })}>
            ☀ 낮
          </button>
          <button className={env.night ? "on" : ""} onClick={() => onChange({ ...env, night: true })}>
            🌙 밤
          </button>
        </div>
        <div className="group">
          {(
            [
              ["clear", "맑음"],
              ["fog", "🌫 안개"],
              ["rain", "🌧 비"],
            ] as const
          ).map(([k, t]) => (
            <button key={k} className={env.weather === k ? "on" : ""} onClick={() => onChange({ ...env, weather: k })}>
              {t}
            </button>
          ))}
        </div>
      </div>
      {env.night && (
        <button className={env.spotlight ? "on" : ""} onClick={() => onChange({ ...env, spotlight: !env.spotlight })}>
          🔦 탐조등 {env.spotlight ? "켜짐" : "꺼짐"}
        </button>
      )}
      <table className="list small">
        <tbody>
          <tr>
            <td>가시광 카메라가 알아볼 수 있는 거리</td>
            <td className="num">{pct(visibility(env, false))}</td>
          </tr>
          <tr>
            <td>열화상이 알아볼 수 있는 거리</td>
            <td className="num">{pct(visibility(env, true))}</td>
          </tr>
        </tbody>
      </table>
      <div className="muted small">
        밤·안개에는 열화상이 훨씬 멀리 봅니다. 비가 오면 열화상도 짧아지고(빗물이 열을 식힘) 바람·돌풍이 함께 붑니다.
        한낮에는 땅이 데워져 열화상 대비가 떨어집니다(교육용 어림값).
      </div>
    </div>
  );
}
