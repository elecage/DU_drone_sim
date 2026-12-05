// GPS 상태 표시·설정, 자동 귀환(RTH) 버튼, 위에서 본 미니맵(조종기 화면처럼).
import { useEffect, useRef } from "react";
import rules from "../../../rules/ts-1jong.json";
import { REF_STRIDE } from "../sim/protocol";
import { coursePoint } from "../scene/course";
import { COLORS } from "../scene/paths";

export interface GpsHud {
  fix: number;
  sats: number;
  hdop: number;
  homeX: number;
  homeY: number;
  rthPhase: number;
  active: boolean;
  signal: boolean;
  rthAborted: boolean;
}

const FIX_LABEL = ["위치 미확정", "3D 확정", "RTK 확정"];
const RTH_LABEL = ["", "귀환 고도로 상승", "홈으로 귀환", "홈에 착륙"];
const MIN_SATS = 6;

export function GpsStatus({ g, gpsSelected, x, y }: { g: GpsHud; gpsSelected: boolean; x: number; y: number }) {
  const hasHome = Number.isFinite(g.homeX);
  const dist = hasHome ? Math.hypot(g.homeX - x, g.homeY - y) : NaN;
  return (
    <div className="gps-status">
      <div>
        GPS{" "}
        {!g.signal ? (
          <b className="bad">신호 없음</b>
        ) : g.fix === 0 ? (
          <span className="warn">{g.sats < MIN_SATS ? `위성 찾는 중 (${g.sats}/${MIN_SATS})` : "위치 계산 중"}</span>
        ) : (
          <span className={g.fix === 2 ? "ok" : ""}>{FIX_LABEL[g.fix]}</span>
        )}{" "}
        · 위성 {g.sats}
        {g.fix > 0 && ` · HDOP ${g.hdop.toFixed(1)}`}
      </div>
      <div>
        동작 모드 <b>{g.active ? "GPS" : "자세(ATTI)"}</b>
        {gpsSelected && !g.active && <span className="warn"> — GPS 위치가 없어 자세모드로 동작 중</span>}
      </div>
      <div className="muted">홈 {hasHome ? `${dist.toFixed(1)} m` : "기록 전(시동할 때 GPS 위치로 기록)"}</div>
      {g.rthPhase > 0 && <div className="warn">⌂ 자동 귀환: {RTH_LABEL[g.rthPhase]}</div>}
      {g.rthAborted && <div className="bad">자동 귀환 중단: GPS 위치 없음 — 직접 조종하세요</div>}
    </div>
  );
}

export function GpsControl({
  rtk,
  signal,
  onRtk,
  onSignal,
}: {
  rtk: boolean;
  signal: boolean;
  onRtk: (v: boolean) => void;
  onSignal: (v: boolean) => void;
}) {
  return (
    <div className="wind-ctl">
      <strong>GPS 설정</strong>
      <div className="row">
        <span>수신기</span>
        <div className="group">
          <button className={!rtk ? "on" : ""} onClick={() => onRtk(false)}>
            일반 GPS
          </button>
          <button className={rtk ? "on" : ""} onClick={() => onRtk(true)}>
            RTK
          </button>
        </div>
      </div>
      <div className="muted small">
        일반 GPS는 위치 오차(약 ±0.5~1m)로 정지비행 중에도 조금씩 흐릅니다. RTK는 수 cm입니다.
      </div>
      <div className="row">
        <span>신호(교관 훈련용)</span>
        <div className="group">
          <button className={signal ? "on" : ""} onClick={() => onSignal(true)}>
            정상
          </button>
          <button className={!signal ? "on bad-bg" : ""} onClick={() => onSignal(false)}>
            끊김
          </button>
        </div>
      </div>
      <div className="muted small">
        신호가 끊기면 GPS 모드와 자동 귀환이 자세모드로 바뀝니다. 다시 연결되면 위성을 잡는 데 몇 초 걸립니다.
      </div>
    </div>
  );
}

/** 미니맵: 위 = 전방(E지점). 기체(흰 화살표), GPS가 알려 준 위치(파란 점), 홈(H), 기준 경로 */
export function MiniMap({
  x,
  y,
  heading,
  gx,
  gy,
  hasFix,
  homeX,
  homeY,
  refPath,
}: {
  x: number;
  y: number;
  heading: number;
  gx: number;
  gy: number;
  hasFix: boolean;
  homeX: number;
  homeY: number;
  refPath: Float32Array | null;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = 170;
  const H = 200;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#191919";
    ctx.fillRect(0, 0, W, H);
    // 시험장 전체(가로 35m, 세로 -30~50m)가 들어가게
    const s = Math.min((W - 10) / 36, (H - 10) / 82);
    const px = (v: number) => W / 2 + v * s;
    const py = (v: number) => H - 6 - (v + 31) * s;
    const [fw, fl] = rules.course.field_m;
    const [, pY] = coursePoint("P");
    ctx.strokeStyle = "#303030";
    ctx.strokeRect(px(-fw / 2), py(pY - 7.5 + fl), fw * s, fl * s);
    if (refPath) {
      ctx.strokeStyle = COLORS.reference + "99";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < refPath.length; i += REF_STRIDE) {
        const X = px(refPath[i + 1]);
        const Y = py(refPath[i + 2]);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    }
    ctx.fillStyle = "#9c9c9c";
    ctx.font = "9px system-ui, sans-serif";
    for (const n of ["A", "B", "C", "D", "E", "P"]) {
      const [cx, cy] = coursePoint(n);
      ctx.fillRect(px(cx) - 1.5, py(cy) - 1.5, 3, 3);
      ctx.fillText(n, px(cx) + 3, py(cy) - 2);
    }
    if (Number.isFinite(homeX)) {
      ctx.strokeStyle = "#0aac23";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px(homeX) - 4, py(homeY) - 4, 8, 8);
      ctx.fillStyle = "#0aac23";
      ctx.fillText("홈", px(homeX) + 6, py(homeY) + 3);
    }
    if (hasFix) {
      ctx.fillStyle = COLORS.mine;
      ctx.beginPath();
      ctx.arc(px(gx), py(gy), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // 기체: 기수 방향 화살표
    const h = (heading * Math.PI) / 180;
    ctx.save();
    ctx.translate(px(x), py(y));
    ctx.rotate(h);
    ctx.fillStyle = "#efefef";
    ctx.strokeStyle = "#191919";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "#9c9c9c";
    ctx.fillText("↑ 전방(E)", 4, 11);
  }, [x, y, heading, gx, gy, hasFix, homeX, homeY, refPath]);
  return <canvas ref={ref} className="minimap" style={{ width: W, height: H }} aria-label="미니맵" />;
}
