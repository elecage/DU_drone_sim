// 방제 작업 계획(2단계): 필지 자동 경로·A-B 반자동. 방향·줄 간격·경계 여유·속도·높이를 정하면 줄 수·거리·예상 시간·
// 필요한 약액·탱크 횟수를 보여 주고(미니맵에 미리 보기), 자동 비행을 시작한다. 자동 비행 중 스틱을 움직이면 일시정지된다.
import { useEffect, useMemo, useState } from "react";
import { abLines, clipLines, planFields, summarize, type AutoPlan, type PlanLine } from "../spray/plan";

const fmtT = (s: number) => `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초`;

export function SprayPlanPanel({
  fields,
  exclude = [],
  defaultDir = "ns",
  swath,
  defaultSpeed,
  speedMax,
  heightRange,
  crop,
  rateLpha,
  tankL,
  liquidL,
  airborne,
  here,
  onPreview,
  onStart,
  onClose,
}: {
  /** 필지(방제구역) 다각형들(다랑이는 단마다 한 필지) */
  fields: [number, number][][];
  /** 살포 제외 구역(전선 아래 등): 줄을 여기서 끊는다 */
  exclude?: [number, number][][];
  /** 처음 줄 방향(다랑이·경사지는 등고선을 따라 동서) */
  defaultDir?: "ns" | "ew";
  /** 계획 높이의 살포폭(m) */
  swath: number;
  defaultSpeed: number;
  speedMax: number;
  /** 작물(수관) 위 높이 기준 [최소, 최대] */
  heightRange: number[];
  /** "작물" / "수관" */
  crop: string;
  rateLpha: number;
  tankL: number;
  liquidL: number;
  /** 날고 있어야 자동 비행을 시작할 수 있다 */
  airborne: boolean;
  /** 지금 기체 위치(A·B 지정) */
  here: [number, number];
  onPreview: (lines: PlanLine[]) => void;
  onStart: (lines: PlanLine[], speed: number, height: number, kind: "auto" | "ab") => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"auto" | "ab">("auto");
  const [plan, setPlan] = useState<AutoPlan>({
    dir: defaultDir,
    spacing: Math.round(swath * 10) / 10,
    margin: 0,
    from: "low",
    speed: defaultSpeed,
    height: (heightRange[0] + heightRange[1]) / 2,
  });
  const [a, setA] = useState<[number, number] | null>(null);
  const [b, setB] = useState<[number, number] | null>(null);
  const [abCount, setAbCount] = useState(6);
  const [abSide, setAbSide] = useState<1 | -1>(1);

  const lines = useMemo(
    () =>
      tab === "auto"
        ? planFields(fields, plan, exclude)
        : a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 3
          ? clipLines(abLines(a, b, plan.spacing, abCount, abSide), exclude)
          : [],
    [tab, fields, exclude, plan, a, b, abCount, abSide],
  );
  const sum = useMemo(() => summarize(lines, plan.speed), [lines, plan.speed]);
  // 필요한 약액 ≈ 살포 거리 × 줄 간격 × 목표 살포량
  const needL = (sum.sprayDist * plan.spacing * rateLpha) / 10_000;
  const tanks = Math.ceil(needL / Math.max(0.1, tankL) - 1e-9);
  useEffect(() => onPreview(lines), [lines, onPreview]);
  const overlap = Math.max(0, 1 - plan.spacing / swath);
  const set = (k: keyof AutoPlan, v: number | string) => setPlan((p) => ({ ...p, [k]: v }));

  return (
    <div className="wind-ctl spray-plan" role="dialog" aria-label="작업 계획">
      <div className="row">
        <strong>🧭 작업 계획</strong>
        <button onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="group">
        <button className={tab === "auto" ? "on" : ""} onClick={() => setTab("auto")}>
          필지 자동 경로
        </button>
        <button className={tab === "ab" ? "on" : ""} onClick={() => setTab("ab")}>
          A-B 반자동
        </button>
      </div>
      {tab === "auto" ? (
        <>
          <label>
            줄 방향
            <select value={plan.dir} onChange={(e) => set("dir", e.target.value)}>
              <option value="ns">남북(세로)</option>
              <option value="ew">동서(가로)</option>
            </select>
          </label>
          <label>
            시작 쪽
            <select value={plan.from} onChange={(e) => set("from", e.target.value)}>
              <option value="low">{plan.dir === "ns" ? "서쪽" : "남쪽(아래)"}부터</option>
              <option value="high">{plan.dir === "ns" ? "동쪽" : "북쪽(위)"}부터</option>
            </select>
          </label>
          <label>
            경계 여유 {plan.margin > 0 ? `${plan.margin} m` : "자동(줄 간격의 절반)"}
            <input
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={plan.margin}
              onChange={(e) => set("margin", Number(e.target.value))}
            />
          </label>
        </>
      ) : (
        <>
          <div className="small">
            A·B는 줄 양끝입니다. 기체를 줄 시작점 위로 옮겨 <b>A 지정</b>, 끝점 위로 옮겨 <b>B 지정</b>을 누르세요.
          </div>
          <div className="row">
            <button onClick={() => setA(here)}>A 지정</button>
            <span className="muted small">{a ? `(${a[0].toFixed(1)}, ${a[1].toFixed(1)})` : "-"}</span>
            <button onClick={() => setB(here)}>B 지정</button>
            <span className="muted small">{b ? `(${b[0].toFixed(1)}, ${b[1].toFixed(1)})` : "-"}</span>
          </div>
          <label>
            줄 수 {abCount}
            <input type="range" min={1} max={20} value={abCount} onChange={(e) => setAbCount(Number(e.target.value))} />
          </label>
          <label>
            옆 줄로 옮기는 쪽
            <select value={abSide} onChange={(e) => setAbSide(Number(e.target.value) as 1 | -1)}>
              <option value={1}>A→B 진행 방향의 오른쪽</option>
              <option value={-1}>A→B 진행 방향의 왼쪽</option>
            </select>
          </label>
        </>
      )}
      <label>
        줄 간격 {plan.spacing.toFixed(1)} m (살포폭 {swath.toFixed(1)} m, 겹침 {Math.round(overlap * 100)}%)
        <input
          type="range"
          min={Math.max(1, swath * 0.5)}
          max={swath * 1.3}
          step={0.1}
          value={plan.spacing}
          onChange={(e) => set("spacing", Number(e.target.value))}
        />
      </label>
      <label>
        속도 {plan.speed.toFixed(1)} m/s ({(plan.speed * 3.6).toFixed(0)} km/h, 기준 {speedMax} m/s 이하)
        <input
          type="range"
          min={1}
          max={Math.max(speedMax, 6)}
          step={0.1}
          value={plan.speed}
          onChange={(e) => set("speed", Number(e.target.value))}
        />
      </label>
      <label>
        {crop} 위 높이 {plan.height.toFixed(1)} m (기준 {heightRange[0]}~{heightRange[1]} m)
        <input
          type="range"
          min={1}
          max={heightRange[1] + 2}
          step={0.1}
          value={plan.height}
          onChange={(e) => set("height", Number(e.target.value))}
        />
      </label>
      <table className="list">
        <tbody>
          <tr>
            <td>줄 수 · 살포 거리</td>
            <td className="num">
              {lines.length}줄 · {Math.round(sum.sprayDist)} m
            </td>
          </tr>
          <tr>
            <td>예상 시간(이동 포함)</td>
            <td className="num">{fmtT(sum.timeS)}</td>
          </tr>
          <tr>
            <td>필요한 약액 · 탱크({tankL} L)</td>
            <td className={needL > liquidL ? "num warn" : "num"}>
              {needL.toFixed(1)} L · {tanks}번
            </td>
          </tr>
        </tbody>
      </table>
      {plan.speed > speedMax && <div className="bad small">속도가 운용 기준({speedMax} m/s)을 넘습니다.</div>}
      {(plan.height < heightRange[0] || plan.height > heightRange[1]) && (
        <div className="bad small">높이가 운용 기준을 벗어납니다.</div>
      )}
      {needL > liquidL && (
        <div className="warn small">
          지금 약액({liquidL.toFixed(1)} L)으로는 모자랍니다 — 중간에 약액이 떨어지면 살포가 멈춥니다.
        </div>
      )}
      <div className="muted small">
        미니맵에 계획한 줄이 점선으로 보입니다. 자동 비행 중 스틱을 움직이면 바로 일시정지되고(수동 개입), 재개하면 멈춘
        자리로 돌아가 이어 갑니다.
      </div>
      <button
        className="on"
        disabled={!airborne || lines.length === 0}
        onClick={() => onStart(lines, plan.speed, plan.height, tab)}
        title={airborne ? "" : "이륙해 공중에 있을 때 시작합니다"}
      >
        ▶ 자동 비행 시작
      </button>
      {!airborne && <div className="muted small">이륙한 뒤 시작할 수 있습니다.</div>}
    </div>
  );
}
