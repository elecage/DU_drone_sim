// FPV 화면 조각: 화면 위 OSD(랩·시간·다음 게이트·속도·고도·모드), 카메라 설정(위로 든 각·시야각), 랩 기록.
import { FPV, type FpvLaps } from "../sim/protocol";
import type { ScreenRect } from "./fpvScreen";

const sec = (v: number) => (v < 0 ? "--.-" : v.toFixed(1));

/** 화면 위 OSD. fp = fpv_state() */
export function FpvOsd({
  fp,
  speed,
  alt,
  acro,
  thrust,
  assist,
  frame,
}: {
  fp: number[];
  speed: number;
  alt: number;
  acro: boolean;
  /** 스로틀이 내는 추력(최대 대비 %)과 제자리 비행 추력(%) — 없으면 안 보임 */
  thrust?: { pct: number; hoverPct: number };
  /** 키보드 보조 중(손을 떼면 높이 유지 — 실제 FPV에는 없음) */
  assist?: boolean;
  /** 조종기·고글 크기 화면(픽셀). 있으면 OSD를 그 안에만 그린다 */
  frame?: ScreenRect | null;
}) {
  const gates = fp[FPV.gates];
  const next = fp[FPV.next];
  const laps = fp[FPV.laps];
  const target = fp[FPV.target];
  const started = fp[FPV.lapTime] >= 0;
  const finished = fp[FPV.finished] > 0.5;
  return (
    <div
      className={frame ? "fpv-osd framed" : "fpv-osd"}
      style={frame ? { left: frame.left, top: frame.top, width: frame.width, height: frame.height } : undefined}
      aria-label="FPV 화면 정보"
    >
      <div className="osd-top">
        <span>{finished ? "🏁 완주" : started ? `랩 ${Math.min(laps + 1, target)}/${target}` : "출발 전"}</span>
        <span className="osd-time">{sec(fp[FPV.lapTime])}s</span>
        <span>최고 {sec(fp[FPV.best])}s</span>
      </div>
      {fp.length > FPV.volts && fp[FPV.volts] > 0 && fp[FPV.volts] / 4 < 3.5 && (
        <div className="osd-next osd-volt osd-warn">⚠ 전압 낮음 {(fp[FPV.volts] / 4).toFixed(2)}V/셀 — 착륙하세요</div>
      )}
      {!finished && (
        <div className="osd-next">
          다음 게이트 {next === 0 ? (started ? "S(결승)" : "S(출발)") : next} / {gates - 1}
        </div>
      )}
      <div className="osd-bottom">
        {fp.length > FPV.volts && (
          <span className={fp[FPV.volts] / 4 < 3.5 ? "osd-warn" : ""}>
            {fp[FPV.volts].toFixed(1)}V {Math.round(fp[FPV.mah])}mAh
          </span>
        )}
        <span>{acro ? "ACRO" : "ANGLE"}</span>
        {assist && (
          <span title="키보드로 비행할 때만: 손을 떼면 높이를 유지합니다(조종기는 실제처럼 스로틀 = 추력)">
            ALT 보조
          </span>
        )}
        {thrust && (
          <span title={`제자리 비행 추력 약 ${Math.round(thrust.hoverPct)}%`}>THR {Math.round(thrust.pct)}%</span>
        )}
        <span>{(speed * 3.6).toFixed(0)} km/h</span>
        <span>{alt.toFixed(1)} m</span>
      </div>
    </div>
  );
}

/** 수색·순찰 기체의 조종기 화면 OSD: 비행 모드·위성·배터리·높이·홈 거리·속도·기수 */
export function CamOsd({
  frame,
  gpsMode,
  sats,
  signal,
  battery,
  reserve,
  alt,
  speed,
  heading,
  homeDist,
}: {
  frame: ScreenRect;
  gpsMode: boolean;
  sats: number;
  signal: boolean;
  battery: number;
  reserve: number;
  alt: number;
  speed: number;
  heading: number;
  homeDist: number;
}) {
  const low = battery < reserve;
  return (
    <div
      className="fpv-osd framed cam"
      style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
      aria-label="조종기 화면 정보"
    >
      <div className="osd-corner tl">
        <span className={gpsMode ? "" : "osd-warn"}>{gpsMode ? "GPS" : "ATTI"}</span>
        <span className={signal && sats >= 6 ? "" : "osd-warn"}>🛰 {signal ? sats : 0}</span>
      </div>
      <div className="osd-corner tr">
        <span className={low ? "osd-warn" : ""}>🔋 {Math.max(0, Math.round(battery))}%</span>
      </div>
      <div className="osd-cross" aria-hidden="true">
        +
      </div>
      <div className="osd-bottom">
        <span title="이륙 지점 기준 높이">H {alt.toFixed(1)}m</span>
        <span>D {Number.isFinite(homeDist) ? `${Math.round(homeDist)}m` : "—"}</span>
        <span>{(speed * 3.6).toFixed(0)} km/h</span>
        <span>{String(heading).padStart(3, "0")}°</span>
      </div>
    </div>
  );
}

/** FPV 카메라: 위로 든 각과 시야각 */
export function FpvCameraPanel({
  tilt,
  fov,
  onChange,
  onClose,
}: {
  tilt: number;
  fov: number;
  onChange: (c: { tilt: number; fov: number }) => void;
  onClose: () => void;
}) {
  return (
    <div className="wind-ctl" role="dialog" aria-label="FPV 카메라">
      <div className="row">
        <strong>📷 FPV 카메라</strong>
        <button onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <label>
        카메라 각도(위로) {tilt}°
        <input
          type="range"
          min={0}
          max={50}
          step={5}
          value={tilt}
          onChange={(e) => onChange({ tilt: Number(e.target.value), fov })}
        />
      </label>
      <div className="muted small">
        빨리 비행할수록 기체가 많이 숙여지므로 카메라를 위로 더 듭니다(처음 20~30°). 0°면 정지비행 때 앞이 수평으로
        보입니다.
      </div>
      <label>
        시야각 {fov}°
        <input
          type="range"
          min={70}
          max={140}
          step={5}
          value={fov}
          onChange={(e) => onChange({ tilt, fov: Number(e.target.value) })}
        />
      </label>
    </div>
  );
}

/** 랩 기록 */
export function FpvResult({
  laps,
  target,
  onRetry,
  onClose,
}: {
  laps: FpvLaps | null;
  target: number;
  /** 없으면(리플레이) 다시 하기 버튼을 숨긴다 */
  onRetry?: () => void;
  onClose: () => void;
}) {
  const list = laps?.laps ?? [];
  const best = laps?.best ?? null;
  return (
    <div className="panel result fpv-result" role="dialog" aria-label="랩 기록">
      <div className="row">
        <strong>⏱ 랩 기록</strong>
        {laps?.finished && <span className="ok">🏁 {target}랩 완주</span>}
        <button onClick={onClose}>닫기</button>
      </div>
      {list.length === 0 ? (
        <div className="muted">
          아직 마친 랩이 없습니다. S 게이트부터 번호 순서로 지나 다시 S 게이트로 돌아오면 한 랩입니다.
        </div>
      ) : (
        <table className="list">
          <tbody>
            {list.map((t, i) => (
              <tr key={i}>
                <td>{i + 1}랩</td>
                <td className={t === best ? "num ok" : "num"}>
                  {t.toFixed(2)}초{t === best ? " (최고)" : ""}
                </td>
              </tr>
            ))}
            {list.length > 1 && (
              <tr>
                <td>합계</td>
                <td className="num">{list.reduce((a, b) => a + b, 0).toFixed(2)}초</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {onRetry && (
        <div className="row">
          <button className="on" onClick={onRetry}>
            출발점에서 다시
          </button>
        </div>
      )}
      <div className="muted small">
        게이트 기둥에 부딪히면 튕기고, 세게 부딪히면 추락합니다. 게이트는 번호 순서대로만 셉니다.
      </div>
    </div>
  );
}
