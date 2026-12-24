// 타이틀 화면: 프로그램 이름·만든 사람·개발 도구·주의사항. 처음 열 때 보이고, 프로그램 정보로 다시 볼 수 있다.
import { useEffect, useRef } from "react";
import { APP_BUILT_WITH, APP_MAKER, APP_NAME, APP_NAME_EN, APP_TAGLINE, NOTICES } from "../appInfo";

/** 위에서 본 쿼드콥터(프로펠러가 천천히 돈다) */
function DroneMark() {
  const arms = [45, 135, 225, 315];
  return (
    <svg className="splash-drone" viewBox="-60 -60 120 120" aria-hidden="true">
      {arms.map((a) => {
        const r = (a * Math.PI) / 180;
        const x = Math.cos(r) * 34;
        const y = Math.sin(r) * 34;
        return (
          <g key={a}>
            <line x1={0} y1={0} x2={x} y2={y} className="arm" />
            <circle cx={x} cy={y} r={19} className="disc" />
            <g transform={`translate(${x} ${y})`}>
              <g className={a === 45 || a === 225 ? "prop cw" : "prop ccw"}>
                <ellipse rx={18} ry={2.6} />
                <ellipse rx={2.6} ry={18} opacity={0.25} />
              </g>
              <circle r={4.5} className="hub" />
            </g>
          </g>
        );
      })}
      <rect x={-13} y={-13} width={26} height={26} rx={6} className="body" />
      <circle cx={0} cy={-6} r={2.2} className="led" />
    </svg>
  );
}

export function Splash({
  onStart,
  again,
}: {
  onStart: () => void;
  /** 프로그램 정보로 다시 연 것인지 */ again?: boolean;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    btn.current?.focus({ preventScroll: true });
    // 타이틀 화면이 떠 있는 동안 조종 키(시동 E 등)가 기체에 가지 않게 먼저 받는다. Enter·Esc로 시작
    const key = (e: KeyboardEvent) => {
      if (e.code === "Tab") return;
      e.stopImmediatePropagation();
      if (e.code === "Enter" || e.code === "NumpadEnter" || (again && e.code === "Escape")) {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onStart, again]);
  return (
    <div className="splash" role="dialog" aria-modal="true" aria-label="프로그램 정보">
      <div className="splash-card">
        <div className="splash-head">
          <DroneMark />
          <div>
            <div className="splash-school">동서울대학교</div>
            <h1 className="splash-name">{APP_NAME}</h1>
            <div className="splash-en">{APP_NAME_EN}</div>
            <div className="splash-tag">{APP_TAGLINE}</div>
          </div>
        </div>
        <div className="splash-credit">
          <div>
            제작자 <strong>{APP_MAKER}</strong>
          </div>
          <div className="muted">{APP_BUILT_WITH}</div>
        </div>
        <div className="splash-notice-title">⚠ 주의사항</div>
        <ul className="splash-notices">
          {NOTICES.map((n) => (
            <li key={n.title}>
              <strong>{n.title}</strong> — {n.text}
            </li>
          ))}
        </ul>
        <div className="splash-foot">
          <span className="muted small">
            {again ? "Esc·Enter로 닫기" : "시작하면 위 주의사항을 읽고 이해한 것으로 봅니다 · Enter로 시작"}
          </span>
          <button ref={btn} className="on splash-start" onClick={onStart}>
            {again ? "닫기" : "확인하고 시작하기 ▶"}
          </button>
        </div>
      </div>
    </div>
  );
}
