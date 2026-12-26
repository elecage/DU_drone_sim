// 스마트폰(가로보기) 화면 조각: 위쪽 얇은 상태 줄, 가상 스틱 두 개, 임무 단추, 세로일 때 돌리기 안내.
// 자주 쓰지 않는 것(과정별 도구·설정)은 PC와 같은 메뉴를 ☰ 서랍으로 연다.
import { useEffect, useRef, useState } from "react";
import { dragToStick, type TouchSticks } from "../../input/touch";
import type { StickMode } from "../../input/input";

/** 위쪽 상태 줄 높이(px, style.css .ph-bar와 같게) */
export const PHONE_BAR = 40;

/** 손가락을 이만큼(px) 밀면 스틱 끝 */
const RADIUS = 52;

/** 스틱 방향 이름 [위, 아래, 왼쪽, 오른쪽] */
const NAMES: Record<StickMode, { left: string[]; right: string[] }> = {
  2: { left: ["상승", "하강", "좌회전", "우회전"], right: ["전진", "후진", "왼쪽", "오른쪽"] },
  1: { left: ["전진", "후진", "좌회전", "우회전"], right: ["상승", "하강", "왼쪽", "오른쪽"] },
};

function Stick({ side, sticks, names }: { side: "left" | "right"; sticks: TouchSticks; names: string[] }) {
  const knob = useRef<HTMLDivElement>(null);
  const grab = useRef<{ id: number; x: number; y: number } | null>(null);
  const [used, setUsed] = useState(false);
  const [on, setOn] = useState(false);
  const move = (x: number, y: number) => {
    sticks.set(side, { x, y });
    // 60Hz로 움직이므로 React를 거치지 않는다
    if (knob.current) knob.current.style.transform = `translate(${x * RADIUS}px, ${-y * RADIUS}px)`;
  };
  const end = (e: React.PointerEvent) => {
    if (grab.current?.id !== e.pointerId) return;
    grab.current = null;
    setOn(false);
    move(0, 0);
  };
  useEffect(() => () => sticks.set(side, { x: 0, y: 0 }), [side, sticks]);
  return (
    <div
      className={`vstick ${side}${on ? " on" : ""}${used ? " used" : ""}`}
      role="application"
      aria-label={`${side === "left" ? "왼쪽" : "오른쪽"} 스틱: 위 ${names[0]}, 아래 ${names[1]}, 좌 ${names[2]}, 우 ${names[3]}`}
      onPointerDown={(e) => {
        if (grab.current) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        // 닿은 곳이 가운데가 된다: 스틱을 보지 않고 잡아도 기체가 튀지 않는다
        grab.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        setOn(true);
      }}
      onPointerMove={(e) => {
        const g = grab.current;
        if (g?.id !== e.pointerId) return;
        const p = dragToStick(e.clientX - g.x, e.clientY - g.y, RADIUS);
        move(p.x, p.y);
        if (!used && Math.hypot(p.x, p.y) > 0.6) setUsed(true);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="vstick-base">
        {names.map((n, i) => (
          <span key={n} className={`vstick-name n${i}`} aria-hidden>
            {n}
          </span>
        ))}
        <div ref={knob} className="vstick-knob" />
      </div>
    </div>
  );
}

export function VirtualSticks({ sticks, mode }: { sticks: TouchSticks; mode: StickMode }) {
  return (
    <>
      <Stick key={`l${mode}`} side="left" sticks={sticks} names={NAMES[mode].left} />
      <Stick key={`r${mode}`} side="right" sticks={sticks} names={NAMES[mode].right} />
    </>
  );
}

export interface PhoneAction {
  key: string;
  label: string;
  title: string;
  on?: boolean;
  main?: boolean;
  onClick: () => void;
}

/** 오른쪽 스틱 왼편의 임무 단추(보고·살포·짐벌 등). 엄지로 누르기 쉽게 44px 이상 */
export function PhoneActions({ items }: { items: PhoneAction[] }) {
  if (!items.length) return null;
  return (
    <div className="ph-actions" role="toolbar" aria-label="임무 단추">
      {items.map((a) => (
        <button
          key={a.key}
          className={`${a.main ? "main" : ""}${a.on ? " on" : ""}`}
          aria-label={a.title}
          onClick={a.onClick}
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}

/** 전체 화면으로 바꾸고 가로로 고정한다(아이폰 사파리는 지원하지 않아 조용히 넘어간다) */
export async function goFullscreen() {
  try {
    if (document.fullscreenElement) return await document.exitFullscreen();
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape");
  } catch {
    // 지원하지 않는 브라우저: 그대로 쓴다
  }
}
export const canFullscreen = () => typeof document.documentElement.requestFullscreen === "function";

export function PhoneBar({
  menuOpen,
  onMenu,
  scenario,
  onScenario,
  armed,
  canArm,
  onArm,
  flightMode,
  onFlightMode,
  view,
  onView,
  map,
  onMap,
  recording,
  onRecordStop,
  badge,
  read,
}: {
  menuOpen: boolean;
  onMenu: () => void;
  scenario: { icon: string; name: string };
  /** 과정 바꾸기(모의 평가 중에는 없음) */
  onScenario?: () => void;
  armed: boolean;
  canArm: boolean;
  onArm: () => void;
  flightMode: string;
  onFlightMode: () => void;
  view: string;
  onView: () => void;
  map?: boolean;
  onMap: () => void;
  recording: boolean;
  onRecordStop: () => void;
  /** 모의 평가 시간 등 */
  badge?: string;
  /** 고도·속도·배터리 */
  read: { text: string; bad?: boolean }[];
}) {
  return (
    <div className="ph-bar" role="toolbar" aria-label="스마트폰 상태 줄">
      <button aria-label={menuOpen ? "메뉴 닫기" : "메뉴 열기"} aria-expanded={menuOpen} onClick={onMenu}>
        {menuOpen ? "✕" : "☰"}
      </button>
      <button disabled={!onScenario} onClick={onScenario} aria-label={`교육 과정: ${scenario.name} (바꾸기)`}>
        {scenario.icon}
      </button>
      <button className={armed ? "on" : "attn"} disabled={!canArm} onClick={onArm}>
        ⏻ {armed ? "시동 켜짐" : "시동"}
      </button>
      <button onClick={onFlightMode} aria-label={`비행 모드: ${flightMode} (바꾸기)`}>
        {flightMode}
      </button>
      <span className="ph-read">
        {badge && <b>{badge}</b>}
        {read.map((r) => (
          <span key={r.text} className={r.bad ? "bad" : ""}>
            {r.text}
          </span>
        ))}
      </span>
      {recording && (
        <button className="rec" onClick={onRecordStop} aria-label="기록 종료">
          ■ 기록
        </button>
      )}
      <button onClick={onView} aria-label={`시점: ${view} (바꾸기)`}>
        👁 {view}
      </button>
      {map !== undefined && (
        <button className={map ? "on" : ""} aria-pressed={map} onClick={onMap} aria-label="미니맵">
          🗺
        </button>
      )}
      {canFullscreen() && (
        <button onClick={() => void goFullscreen()} aria-label="전체 화면">
          ⛶
        </button>
      )}
    </div>
  );
}

export function RotateNotice() {
  return (
    <div className="ph-rotate" role="alertdialog" aria-label="가로보기 안내">
      <div className="ph-rotate-icon" aria-hidden>
        📱
      </div>
      <strong>휴대폰을 가로로 돌려 주세요</strong>
      <div>두 엄지로 스틱을 잡고 조종합니다. 돌아가지 않으면 휴대폰의 화면 회전 잠금을 풀어 주세요.</div>
      {canFullscreen() && <button onClick={() => void goFullscreen()}>전체 화면 가로보기로</button>}
    </div>
  );
}
