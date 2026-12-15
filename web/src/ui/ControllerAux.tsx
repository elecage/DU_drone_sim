// 조종기 창의 "스위치·다이얼·버튼" 칸: 비행 모드·짐벌·줌·발견 보고·열화상·살포를 조종기 스위치·다이얼·버튼에 배정한다.
// [배정]을 누르고 그 스위치를 움직이거나 버튼을 누르면 찾아 저장한다(조종기 종류마다 따로).
import { useEffect, useState } from "react";
import {
  AUX_FNS,
  AUX_INFO,
  auxValue,
  detectAux,
  isLatch,
  isPositional,
  isStateFn,
  padState,
  saveAux,
  sourceName,
  stateOf,
  switchPos,
  type AuxFn,
  type AuxMap,
  type PadState,
} from "../input/aux";
import { autoChosen, firstGamepad, type GamepadProfile } from "../input/input";

/** 배정을 기다리는 시간(s) */
const LEARN_S = 10;

function usePadState(): { id: string; s: PadState } | null {
  const [st, setSt] = useState<{ id: string; s: PadState } | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => {
      const gp = firstGamepad();
      setSt(gp ? { id: gp.id, s: padState(gp) } : null);
    }, 50);
    return () => clearInterval(t);
  }, []);
  return st;
}

const POS_NAME = ["아래", "가운데", "위"];

export function ControllerAux({
  profile,
  aux,
  onAux,
}: {
  profile: GamepadProfile;
  aux: AuxMap;
  onAux: (m: AuxMap) => void;
}) {
  const pad = usePadState();
  const [learn, setLearn] = useState<{ fn: AuxFn; base: PadState; t0: number } | null>(null);
  const [msg, setMsg] = useState("");
  // 스틱 축(자동으로 바꾼 축 포함)은 배정에서 뺀다
  const stickAxes = Object.entries(profile.axes).map(
    ([fn, a]) => (pad && autoChosen(profile.id, pad.id, fn)) ?? a.index,
  );
  const set = (m: AuxMap) => {
    saveAux(profile.id, m);
    onAux(m);
  };

  // 배정 기다리는 중: 기준에서 바뀐 스위치·다이얼·버튼을 찾는다
  useEffect(() => {
    if (!learn || !pad) return;
    const found = detectAux(learn.base, pad.s, stickAxes, learn.fn);
    if (found) {
      // 같은 스위치·버튼을 쓰던 다른 기능은 풀어 준다(하나에 하나)
      const m: AuxMap = {};
      for (const f of AUX_FNS) {
        const src = aux[f];
        if (src && f !== learn.fn && !(src.kind === found.kind && src.index === found.index)) m[f] = src;
      }
      m[learn.fn] = found;
      set(m);
      setMsg(`${AUX_INFO[learn.fn].name} ← ${sourceName(found)}`);
      setLearn(null);
    } else if (performance.now() - learn.t0 > LEARN_S * 1000) {
      setMsg("움직인 스위치·다이얼이나 누른 버튼을 찾지 못했습니다. 다시 [배정]을 누르고 크게 움직여 보세요.");
      setLearn(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pad, learn]);

  // 무선 조종기는 버튼으로 잡힌 스위치도 스위치로 본다(게임패드는 누름 버튼)
  const latchDefault = profile.kind === "functions";
  const live = (fn: AuxFn): string => {
    const src = aux[fn];
    if (!src || !pad) return "";
    if (isStateFn(fn) && isPositional(fn, src, latchDefault)) {
      const on = stateOf(fn, auxValue(pad.s, src));
      return fn === "mode" ? (on ? "GPS" : "자세모드") : on ? "켬" : "끔";
    }
    if (src.kind === "button") return pad.s.buttons[src.index] ? "눌림" : "";
    const v = auxValue(pad.s, src);
    return fn === "gimbal" ? `${Math.round(((v + 1) / 2) * 100)}%` : POS_NAME[switchPos(v)];
  };
  const pressed = pad ? pad.s.buttons.flatMap((b, i) => (b ? [i + 1] : [])) : [];

  return (
    <>
      <div className="section-title">
        스위치·다이얼·버튼{" "}
        <span className="muted small">(비행 모드·짐벌·줌 등을 실제 조종기처럼 조종기에서 바꿉니다)</span>
      </div>
      <div className="muted small">
        [배정]을 누르고 {LEARN_S}초 안에 쓸 스위치를 움직이거나 버튼을 누르세요. 짐벌 다이얼은 카메라를 숙이는 쪽으로
        돌리세요. 비행 모드·열화상·살포를 스위치에 배정하면 스위치 위치가 곧 상태입니다(켜면 GPS·켬, 끄면 자세모드·끔).
        조종기에 따라 스위치가 버튼으로 잡히는데, 무선 조종기는 이것도 스위치로 봅니다. 무선 조종기는 스위치·다이얼이
        수신기 채널 5번 이후로 나오도록 조종기에서 채널을 정해 두어야 합니다
        {profile.id === "skydroid" ? "(Skydroid: Device Helper 앱의 채널 설정)" : ""}. SBUS 어댑터는 보통 채널 5~8을 축
        4~7로 보냅니다.
      </div>
      {pad && (
        <div className="muted small" aria-label="버튼 상태">
          버튼 {pad.s.buttons.length}개 · 축 {pad.s.axes.length}개
          {pressed.length ? ` · 지금 눌린 버튼: ${pressed.join(", ")}` : ""}
        </div>
      )}
      <table className="aux-table" aria-label="스위치·다이얼·버튼 배정">
        <tbody>
          {AUX_FNS.map((fn) => {
            const src = aux[fn];
            const waiting = learn?.fn === fn;
            return (
              <tr key={fn} data-fn={fn} className={waiting ? "hot" : ""}>
                <td title={AUX_INFO[fn].how}>{AUX_INFO[fn].name}</td>
                <td className="muted small">{waiting ? "움직이거나 누르세요…" : src ? sourceName(src) : "없음"}</td>
                <td className="small">{live(fn)}</td>
                <td>
                  <button
                    className={waiting ? "on" : ""}
                    disabled={!pad}
                    onClick={() => {
                      setMsg("");
                      setLearn(waiting || !pad ? null : { fn, base: pad.s, t0: performance.now() });
                    }}
                  >
                    {waiting ? "취소" : "배정"}
                  </button>
                  {src?.kind === "button" && isStateFn(fn) && (
                    <button
                      className={isLatch(src, latchDefault) ? "on" : ""}
                      onClick={() =>
                        // 누름 버튼으로 바꾸면 [반대로]는 쓰지 않으므로 지운다
                        set({ ...aux, [fn]: { ...src, latch: !isLatch(src, latchDefault), invert: undefined } })
                      }
                      title="스위치: 켜져 있는 동안 켬(조종기 스위치) · 누름 버튼: 누를 때마다 켜고 끔(게임패드 버튼)"
                    >
                      {isLatch(src, latchDefault) ? "스위치" : "누름 버튼"}
                    </button>
                  )}
                  {src && (src.kind === "axis" || (isStateFn(fn) && isLatch(src, latchDefault))) && (
                    <button
                      onClick={() => set({ ...aux, [fn]: { ...src, invert: !src.invert } })}
                      title="스위치·다이얼 방향을 반대로(켬 ↔ 끔)"
                    >
                      반대로
                    </button>
                  )}
                  {src && (
                    <button
                      onClick={() => {
                        const m = { ...aux };
                        delete m[fn];
                        set(m);
                      }}
                    >
                      지우기
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {msg && <div className="small">{msg}</div>}
    </>
  );
}
