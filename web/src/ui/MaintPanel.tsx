// 정비 화면: 정비 작업대(공구로 점검·분해·교체·조립, 연습·평가), 증상으로 원인 찾기(고장 진단), 정비 기록부.
import { useOverlay, useWarnUnload } from "./useOverlay";
import { useRef, useState } from "react";
import type { SavedBuild } from "../build/builds";
import { wearOf } from "../build/maintenance";
import { MaintBench } from "./MaintBench";

/** 고장 진단 문제: 증상 → 가장 그럴듯한 원인 */
const SYMPTOMS: { symptom: string; answer: string; options: string[]; why: string }[] = [
  {
    symptom: "호버링 중 기체가 덜덜 떨고, 영상이 젤리처럼 일렁입니다",
    answer: "프롭 손상·모터 베어링(진동)",
    options: ["프롭 손상·모터 베어링(진동)", "GPS 수신 불량", "배터리 용량 부족", "수신기 안테나"],
    why: "회전체(프롭·모터)의 불균형이 진동을 만듭니다. 프롭을 손끝으로 훑고, 모터를 손으로 돌려 봅니다.",
  },
  {
    symptom: "풀스로틀을 하면 순간 힘이 빠지고 배터리 경고가 일찍 뜹니다",
    answer: "배터리 내부 저항 증가(노후)",
    options: ["배터리 내부 저항 증가(노후)", "비행제어기 방향", "프롭 방향", "GPS 나침반"],
    why: "노후 배터리는 큰 전류에서 전압이 크게 떨어집니다. 셀 전압 차이·내부 저항을 측정합니다.",
  },
  {
    symptom: "한 모터만 유난히 뜨겁고, 내릴 때 그쪽으로 조금 기웁니다",
    answer: "그 모터의 베어링·권선 이상",
    options: ["그 모터의 베어링·권선 이상", "수신기 TX·RX", "배터리 극성", "프레임 크기"],
    why: "베어링이 닳으면 마찰 때문에 전류를 더 많이 쓰고 뜨거워지며, 힘이 조금 모자라 그쪽으로 기웁니다.",
  },
  {
    symptom: "비행할수록 덜컹거리는 소리가 나고 암이 흔들립니다",
    answer: "암·모터 볼트 풀림",
    options: ["암·모터 볼트 풀림", "PID 이득 과다", "GPS 음영", "프롭 피치"],
    why: "진동에 볼트가 조금씩 풀립니다. 정해진 주기마다 토크 드라이버로 다시 조이고 고정제를 바릅니다.",
  },
  {
    symptom: "비행 중 영상·조종이 잠깐 끊겼다가 돌아오고 커넥터가 따뜻합니다",
    answer: "전원 커넥터 그을음·헐거움",
    options: ["전원 커넥터 그을음·헐거움", "모터 방향", "프롭 손상", "바람"],
    why: "그을린 커넥터는 접촉 저항이 커서 뜨거워지고 전원이 순간 끊깁니다. 핀을 보고 새로 납땜합니다.",
  },
];

export function MaintPanel({
  build,
  onSave,
  onClose,
  userId,
}: {
  build: SavedBuild;
  /** 로그인했으면 정비 결과를 반 현황(build_assessments)에 남긴다 */
  userId?: string;
  onSave: (b: SavedBuild) => void;
  onClose: () => void;
}) {
  const wear = wearOf(build);
  // 정비 도중에 닫으면 한 일이 모두 사라진다: 한 번 더 묻는다(조립 작업대와 같게)
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const askClose = () => {
    if (!dirty || confirmClose) return onClose();
    setConfirmClose(true);
  };
  // 공구·부품을 들고 있으면 Esc는 내려놓기부터
  const dropHeld = useRef<() => boolean>(() => false);
  const root = useOverlay<HTMLDivElement>(() => {
    if (!dropHeld.current()) askClose();
  });
  useWarnUnload(dirty);
  const [tab, setTab] = useState<"check" | "diag" | "log">("check");
  const [qi, setQi] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const q = SYMPTOMS[qi % SYMPTOMS.length];
  return (
    <div ref={root} className="panel builder wb" role="dialog" aria-modal="true" aria-label="정비">
      <div className="row builder-head">
        <strong>🧰 정비 — {build.name}</strong>
        <span className="muted small" style={{ marginLeft: 8 }}>
          누적 비행 {wear.flightMin.toFixed(0)}분 · {wear.flights}회
        </span>
        <div className="row" role="tablist">
          {(
            [
              ["check", "🔧 정비 작업대"],
              ["diag", "증상으로 원인 찾기"],
              ["log", "정비 기록부"],
            ] as const
          ).map(([k, n]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? "on" : ""}
              onClick={() => setTab(k)}
            >
              {n}
            </button>
          ))}
        </div>
        {confirmClose ? (
          <span className="row warn small" role="alert">
            정비한 것이 모두 사라집니다 — <button onClick={onClose}>그래도 닫기</button>
            <button className="on" onClick={() => setConfirmClose(false)}>
              계속 정비
            </button>
          </span>
        ) : (
          <button onClick={askClose}>닫기</button>
        )}
      </div>
      {/* 다른 탭을 보고 와도 하던 정비가 남게 작업대는 숨기기만 한다 */}
      <div style={{ display: tab === "check" ? "contents" : "none" }}>
        <MaintBench build={build} userId={userId} onSave={onSave} onDirty={setDirty} dropHeld={dropHeld} />
      </div>
      {tab !== "check" && (
        <div className="builder-body">
          <div className="builder-report" style={{ gridColumn: "1 / -1" }}>
            {tab === "diag" && (
              <div className="wb-task">
                <div className="builder-status">증상: {q.symptom}</div>
                <div className="row wrap">
                  {q.options.map((o) => (
                    <button
                      key={o}
                      className={pick === o ? (o === q.answer ? "on" : "bad") : ""}
                      disabled={pick !== null}
                      onClick={() => {
                        setPick(o);
                        if (o === q.answer) setScore((s) => s + 1);
                      }}
                    >
                      {o}
                    </button>
                  ))}
                </div>
                {pick && (
                  <div className={pick === q.answer ? "ok small" : "bad small"}>
                    {pick === q.answer ? "✓ 맞습니다. " : `✗ 정답: ${q.answer}. `}
                    {q.why}
                  </div>
                )}
                <div className="row">
                  <button
                    disabled={!pick}
                    onClick={() => {
                      setQi((i) => i + 1);
                      setPick(null);
                    }}
                  >
                    다음 증상
                  </button>
                  <span className="muted small">
                    맞힌 수 {score}/{qi + (pick ? 1 : 0)}
                  </span>
                </div>
              </div>
            )}
            {tab === "log" && (
              <ul className="builder-saved small">
                {(build.maintLog ?? []).length === 0 && <li className="muted">아직 정비 기록이 없습니다</li>}
                {(build.maintLog ?? []).map((l) => (
                  <li key={l.at}>
                    <strong>{new Date(l.at).toLocaleString("ko-KR")}</strong> · 누적 {l.flightMin.toFixed(0)}분
                    <ul>
                      {l.items.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
