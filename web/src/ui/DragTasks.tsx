// 조립 작업대의 손으로 하는 작업(끌어서): 비행제어기 돌려 달기(3D에서), 접이식 암 잠그기, 호스 잇기(3D에서).
// 배선(커넥터·포트·전원)은 WiringTasks.tsx. 버튼으로 고르는 대신 실제처럼 끌어서 맞춘다.
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import type { StepLive } from "../scene/builtdrone";
import { AtSpot, Hands, OnStage, useSpots } from "./Stage";
import type { Fault } from "../build/assembly";
import { judgePlumb, type HosePort } from "../build/wiring";

export type Done = (r: { faults: Fault[]; notes: string[] }) => void;

/** 3D 미리보기에 이 단계 상태를 알린다(단계가 바뀌면 비운다) */
export function useStepLive(step: MutableRefObject<StepLive | null>, v: StepLive) {
  const key = JSON.stringify(v);
  useEffect(() => {
    step.current = JSON.parse(key) as StepLive;
  }, [step, key]);
  useEffect(
    () => () => {
      step.current = null;
    },
    [step],
  );
}

/** 비행제어기 방향: 3D 화면에서 보드를 잡고 돌려(90° 단위로 맞물림) 화살표를 기체 앞으로 */
export function OrientTask({ done, step }: { done: Done; step: MutableRefObject<StepLive | null> }) {
  // 처음에는 엉뚱한 방향으로 놓여 있다(배선 때문에 돌려 둔 보드)
  const [deg, setDeg] = useState(() => [90, 180, 270][Math.floor(Math.random() * 3)]);
  const [free, setFree] = useState<number | null>(null);
  const grabAt = useRef<number | null>(null);
  useStepLive(step, { kind: "orient", deg: Math.round(free ?? deg) });
  const angleOf = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
  };
  const turn = (e: React.PointerEvent) => (deg + angleOf(e) - grabAt.current! + 720) % 360;
  const drop = (e: React.PointerEvent) => {
    if (grabAt.current === null) return;
    setDeg((Math.round(turn(e) / 90) * 90) % 360);
    setFree(null);
    grabAt.current = null;
  };
  return (
    <div className="wb-task">
      <AtSpot id="stack">
        <button
          className="wb-turn"
          aria-label={`비행제어기 돌리기 — 지금 ${deg}도(왼쪽·오른쪽 화살표 키로도 돌립니다)`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            grabAt.current = angleOf(e);
          }}
          onPointerMove={(e) => grabAt.current !== null && setFree(turn(e))}
          onPointerUp={drop}
          onPointerCancel={drop}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setDeg((d) => (d + 270) % 360);
            if (e.key === "ArrowRight") setDeg((d) => (d + 90) % 360);
          }}
        >
          <span aria-hidden>↻</span>
        </button>
      </AtSpot>
      <div className="small">
        3D 화면에서 비행제어기를 잡고 돌려 화살표가 기체 앞(화면 위쪽)을 보게 맞추세요. 90°마다 나사 구멍에 맞물립니다
      </div>
      <button
        className="on"
        disabled={free !== null}
        onClick={() => done({ faults: deg ? [{ kind: "fc_yaw", deg }] : [], notes: [] })}
      >
        이 방향으로 고정
      </button>
    </div>
  );
}

/**
 * 방제기 접이식 암: 암을 펴고 잠금 슬리브를 손으로 돌려 잠근다(꾹 누르는 동안 돈다).
 * 1바퀴 반쯤에서 '딸깍' — 그 전에 멈추면 덜 잠겨 비행 중 암이 처진다.
 */
export function LockTask({ motor, done, hint = true }: { motor: number; done: Done; hint?: boolean }) {
  const LOCK = 540;
  const [deg, setDeg] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!held) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      // 잠긴 뒤에는 더 돌지 않는다(손으로 돌리는 슬리브)
      setDeg((d) => Math.min(LOCK + 30, d + 240 * dt));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [held]);
  const locked = deg >= LOCK;
  const a = (deg * Math.PI) / 180;
  return (
    <div className="wb-task">
      <div className="small muted">
        암 {motor + 1}
        {[1, 3, 6, 7, 8].includes((motor + 1) % 10) ? "을" : "를"} 끝까지 편 뒤 잠금 슬리브를 돌려 잠그세요
        {hint ? " — '딸깍' 할 때까지(약 1바퀴 반)" : ""}
      </div>
      <div className="row">
        <svg viewBox="0 0 100 100" className="wb-gauge" aria-label={`잠금 슬리브 ${Math.round(deg)}도`}>
          <circle cx="50" cy="50" r="34" fill={locked ? "#2f7d4f" : "#8c2b28"} stroke="#ccc" strokeWidth="3" />
          <line
            x1="50"
            y1="50"
            x2={50 + 30 * Math.sin(a)}
            y2={50 - 30 * Math.cos(a)}
            stroke="#fff"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <text x="50" y="96" fontSize="10" fill="#ddd" textAnchor="middle">
            {(deg / 360).toFixed(1)}바퀴
          </text>
        </svg>
        <div className="col">
          <AtSpot id={`arm${motor}`}>
            <button
              className="wb-ring wb-hold"
              aria-label="꾹 눌러 슬리브 돌리기"
              style={
                {
                  "--fill": `conic-gradient(#ffb347 0 ${Math.min(360, (deg / LOCK) * 360)}deg, transparent 0)`,
                } as React.CSSProperties
              }
              onPointerDown={(e) => {
                (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                setHeld(true);
              }}
              onPointerUp={() => setHeld(false)}
              onPointerLeave={() => setHeld(false)}
              onKeyDown={(e) => {
                if (e.code !== "Space" || e.repeat) return;
                e.preventDefault();
                setHeld(true);
              }}
              onKeyUp={(e) => e.code === "Space" && setHeld(false)}
            />
            <span className="wb-ringtext small" aria-hidden>
              {locked ? "🔒 잠김" : "슬리브를 꾹 눌러 돌리기"}
            </span>
          </AtSpot>
          <div className="small muted">3D 화면의 암 관절에 있는 슬리브를 꾹 누르면 돌아갑니다</div>
          {locked && <b className="ok small">딸깍! 잠겼습니다</b>}
          <button
            disabled={deg <= 0 || held}
            onClick={() =>
              done({
                faults: locked ? [] : [{ kind: "arm_unlocked", motor }],
                notes: [],
              })
            }
          >
            암을 흔들어 확인하고 끝내기
          </button>
        </div>
      </div>
    </div>
  );
}

type HoseEnd = "tank" | "mid1" | "mid2" | "mani";
const HOSE_NAME: Record<HoseEnd, string> = {
  tank: "약통에서 온 호스 끝",
  mid1: "짧은 호스 한쪽 끝",
  mid2: "짧은 호스 다른 쪽 끝",
  mani: "노즐 분배관에서 온 호스 끝",
};
const HOSE_FROM: Record<HoseEnd, string> = { tank: "tankout", mid1: "end:mid2", mid2: "none", mani: "mani" };
const HOSE_ENDS = Object.keys(HOSE_NAME) as HoseEnd[];
const PORT_NAME: Record<string, string> = {
  "hose:P1": "펌프 왼쪽 구멍",
  "hose:P2": "펌프 오른쪽 구멍",
  "hose:F1": "유량계 왼쪽 구멍",
  "hose:F2": "유량계 오른쪽 구멍",
};

/** 호스 끝마다 붙는 클램프: 이음 위의 고리를 누르면 조이고, 다시 누르면 푼다 */
function Clamps({ ends, tight, turn }: { ends: HoseEnd[]; tight: Set<HoseEnd>; turn: (e: HoseEnd) => void }) {
  const spots = useSpots(ends.map((e) => `clamp:plumb/${e}`));
  return (
    <OnStage>
      {ends.map((e) => {
        const s = spots.get(`clamp:plumb/${e}`);
        const on = tight.has(e);
        return s ? (
          <button
            key={e}
            className={`wb-clamp ${on ? "on" : ""}`}
            data-clamp={e}
            aria-pressed={on}
            aria-label={`${HOSE_NAME[e]} 클램프 ${on ? "풀기" : "조이기"}`}
            title={on ? "클램프 풀기" : "클램프 조이기"}
            style={{ left: s.x, top: s.y }}
            onClick={() => turn(e)}
          >
            {on ? "✓" : "🔩"}
          </button>
        ) : null;
      })}
    </OnStage>
  );
}

/**
 * 방제기 호스 잇기: 호스 끝을 잡아 펌프·유량계 꼭지에 밀어 넣고, 이음마다 클램프를 조인다(약통 → 펌프 → 유량계 → 노즐 분배관).
 * 펌프·유량계 몸체의 화살표가 흐름 방향(기체마다 다는 방향이 달라 화살표를 봐야 한다).
 */
export function PlumbTask({
  done,
  hint = true,
  step,
}: {
  done: Done;
  hint?: boolean;
  step: MutableRefObject<StepLive | null>;
}) {
  const [flip] = useState(() => ({ pump: Math.random() < 0.5, flow: Math.random() < 0.5 }));
  const [seat, setSeat] = useState<Partial<Record<HoseEnd, string>>>({});
  const [tight, setTight] = useState<Set<HoseEnd>>(new Set());
  useStepLive(step, { kind: "plumb", ...flip });
  const on = HOSE_ENDS.filter((e) => seat[e]);
  const port = (e: HoseEnd) => (seat[e]?.slice(5) ?? "T") as HosePort;
  const loosen = (e: HoseEnd) =>
    setTight((t) => {
      const x = new Set(t);
      x.delete(e);
      return x;
    });
  return (
    <div className="wb-task">
      <Hands
        step="plumb"
        hint={hint}
        ends={HOSE_ENDS.map((e) => ({
          id: e,
          shape: "hose",
          pins: 1,
          colors: ["#e8e2c8"],
          from: HOSE_FROM[e],
          seat: seat[e] ?? null,
          tight: tight.has(e),
        }))}
        name={(e) => HOSE_NAME[e as HoseEnd]}
        targets={Object.keys(PORT_NAME)}
        targetName={(t) => PORT_NAME[t]}
        fits={(e, t) => {
          const by = HOSE_ENDS.find((x) => x !== e && seat[x] === t);
          return by ? `${PORT_NAME[t]}에는 이미 ${HOSE_NAME[by]}이 끼워져 있습니다` : null;
        }}
        put={(e, t) => {
          // 다시 뽑거나 옮긴 호스는 클램프도 풀린다
          if (seat[e as HoseEnd] !== t) loosen(e as HoseEnd);
          setSeat((s) => ({ ...s, [e]: t ?? undefined }));
        }}
      />
      <Clamps ends={on} tight={tight} turn={(e) => (tight.has(e) ? loosen(e) : setTight((t) => new Set(t).add(e)))} />
      <div className="small muted">
        3D 화면에서 호스 끝을 잡아 펌프·유량계 구멍에 끼우고, 이음마다 🔩를 눌러 클램프를 조이세요
        {hint ? " — 몸체의 노란 화살표가 약이 흐르는 방향(화살표 꼬리 쪽이 입구)" : ""}
      </div>
      <div className="row">
        <span className="small muted">
          끼운 호스 끝 {on.length}/4{hint ? ` · 조인 클램프 ${on.filter((e) => tight.has(e)).length}/4` : ""}
        </span>
        <button
          className="on"
          disabled={on.length < 4}
          onClick={() =>
            done(
              judgePlumb(
                flip,
                [
                  ["T", port("tank")],
                  [port("mid1"), port("mid2")],
                  [port("mani"), "B"],
                ],
                HOSE_ENDS.map((e) => tight.has(e)),
              ),
            )
          }
        >
          호스 잇기 끝내기
        </button>
      </div>
    </div>
  );
}
