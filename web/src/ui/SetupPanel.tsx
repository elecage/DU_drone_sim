// 비행제어기 설정(조립 뒤 첫 시험 비행 전): 설정 프로그램처럼
// - 보드 방향: 비행제어기를 돌려 달았으면 그만큼 보정(맞추면 fc_yaw 결함이 풀린다)
// - 수신기: 채널 막대가 스틱을 따라 움직이는지(TX·RX를 잘못 이으면 신호 없음 — 다시 배선해야 한다)
// - 모터 시험: 프롭을 뗀 채 모터를 하나씩 돌려 자리·회전 방향을 확인하고, 거꾸로 도는 모터는 변속기 설정에서 역회전
// - PID: 이득을 바꾸고 시뮬레이터로 롤 스텝 응답(목표·실제 각)을 재서 넘침·흔들림·느림을 본다
import { useOverlay } from "./useOverlay";
import { useEffect, useMemo, useState } from "react";
import type { SavedBuild } from "../build/builds";
import { FAULT_TEXT, type Fault } from "../build/assembly";
import { outLabel, planFor, posName, spinsCw } from "../build/wiring";

type Gains = { angle_p: number; rate_p: number; rate_i: number };
interface StepResponse {
  samples: [number, number, number][];
  overshoot_pct: number;
  rise_s: number;
  settle_s: number | null;
  oscillations: number;
  crashed: boolean;
}

function StepChart({ r }: { r: StepResponse }) {
  const W = 320;
  const H = 150;
  const maxV = Math.max(...r.samples.map((s) => Math.max(s[1], s[2])), 1) * 1.15;
  const minV = Math.min(0, ...r.samples.map((s) => s[2]));
  const tMax = r.samples.at(-1)?.[0] ?? 1.5;
  const x = (t: number) => 30 + (t / tMax) * (W - 40);
  const y = (v: number) => H - 20 - ((v - minV) / (maxV - minV)) * (H - 30);
  const path = (k: 1 | 2) =>
    r.samples.map((s, i) => `${i ? "L" : "M"}${x(s[0]).toFixed(1)},${y(s[k]).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="setup-chart" role="img" aria-label="롤 스텝 응답 그래프">
      <line x1="30" y1={y(0)} x2={W - 10} y2={y(0)} stroke="#555" />
      <path d={path(1)} stroke="#7fb3ff" strokeDasharray="4 3" fill="none" strokeWidth="1.5" />
      <path d={path(2)} stroke="#ffb347" fill="none" strokeWidth="2" />
      <text x="34" y="12" fontSize="10" fill="#7fb3ff">
        목표 각
      </text>
      <text x="90" y="12" fontSize="10" fill="#ffb347">
        실제 각
      </text>
      <text x={W - 10} y={H - 5} fontSize="9" fill="#aaa" textAnchor="end">
        {tMax.toFixed(1)}초
      </text>
    </svg>
  );
}

export function SetupPanel({
  build,
  pidStep,
  onSave,
  onClose,
}: {
  build: SavedBuild;
  /** 시뮬레이터 롤 스텝 응답(Worker) */
  pidStep: (airframeJson: string) => Promise<string>;
  onSave: (b: SavedBuild) => void;
  onClose: () => void;
}) {
  const root = useOverlay<HTMLDivElement>(onClose);
  const rotors = ((build.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
  const plan = useMemo(() => planFor(build), [build]);
  const [faults, setFaults] = useState<Fault[]>(((build.airframe as { faults?: Fault[] }).faults ?? []) as Fault[]);
  const base = (build.airframe as { gains: Gains }).gains;
  const [gains, setGains] = useState<Gains>({ angle_p: base.angle_p, rate_p: base.rate_p, rate_i: base.rate_i });
  const [tab, setTab] = useState<"board" | "rx" | "sensors" | "motors" | "pid">("board");
  const [align, setAlign] = useState(0);
  const [spun, setSpun] = useState<Set<number>>(new Set());
  const [resp, setResp] = useState<StepResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const fcYaw = faults.find((f): f is Extract<Fault, { kind: "fc_yaw" }> => f.kind === "fc_yaw");
  const RX_DEAD = ["rx_swap", "polarity", "rx_port", "rx_burn", "fc_unpowered", "fc_burn", "batt_series"];
  const rxDeadF = faults.find((f) => RX_DEAD.includes(f.kind));
  const rxDead = !!rxDeadF;
  const chmap = faults.find((f): f is Extract<Fault, { kind: "rx_chmap" }> => f.kind === "rx_chmap")?.map ?? null;
  const noSig = (i: number) => faults.some((f) => f.kind === "esc_no_sig" && f.motor === i);
  const gpsF = faults.find((f) => f.kind === "gps_none" || f.kind === "compass_none" || f.kind === "bec_parallel");
  const motorMap = faults.find((f): f is Extract<Fault, { kind: "motor_map" }> => f.kind === "motor_map")?.map ?? null;
  const reversed = (i: number) => faults.some((f) => f.kind === "motor_dir" && f.motor === i);
  const deadMotor = (i: number) => faults.some((f) => (f.kind === "bridge" || f.kind === "pad_lift") && f.motor === i);
  // 수신기 막대: 신호가 있으면 천천히 움직인다(스틱을 움직이는 셈)
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 120);
    return () => window.clearInterval(id);
  }, []);
  const channels = useMemo(
    () =>
      // 스틱 하나씩(롤 → 피치 → 스로틀 → 요) 움직여 본다: 채널 순서가 바뀌었으면 다른 막대가 움직인다
      ["롤", "피치", "스로틀", "요", "모드 스위치", "시동 스위치"].map((n, i) => {
        const moving = Math.floor(tick / 25) % 4;
        const src = chmap && i < 4 ? chmap[i] : i;
        const v = i < 4 ? (src === moving ? Math.sin(tick / 4) * 0.5 + 0.5 : 0.5) : Math.sin(tick / 6 + i) * 0.5 + 0.5;
        return [n, rxDead ? 0 : v] as const;
      }),
    [tick, rxDead, chmap],
  );
  const airframeNow = () => ({
    ...build.airframe,
    faults,
    gains: { ...(build.airframe as { gains: Gains }).gains, ...gains },
  });
  const measure = async () => {
    setBusy(true);
    try {
      setResp(JSON.parse(await pidStep(JSON.stringify(airframeNow()))) as StepResponse);
    } finally {
      setBusy(false);
    }
  };
  const setupLeft = faults.some((f) =>
    ["fc_yaw", "motor_dir", "motor_map", "bridge", "pad_lift", "prop_wrong", "prop_nut", "esc_no_sig"].includes(f.kind),
  );
  const verdict = (r: StepResponse) =>
    r.crashed && setupLeft
      ? "⛔ 뒤집혀 추락 — 이득보다 먼저 보드 방향·모터 방향(모터 시험)을 바로잡으세요"
      : r.crashed
        ? "⛔ 흔들림이 점점 커져 추락 — 이득이 너무 큽니다"
        : r.overshoot_pct > 25 || r.oscillations > 4
          ? "⚠️ 넘치고 흔들립니다 — 각 이득(P)을 줄이거나 각속도 P를 올리세요"
          : r.rise_s > 0.6
            ? "⚠️ 느립니다 — 각 이득(P)을 올리세요"
            : "✓ 빠르고 넘침이 적습니다";
  return (
    <div ref={root} className="panel builder wb" role="dialog" aria-modal="true" aria-label="비행제어기 설정">
      <div className="row builder-head">
        <strong>⚙ 비행제어기 설정 — {build.name}</strong>
        <div className="row" role="tablist">
          {(
            [
              ["board", "보드 방향"],
              ["rx", "수신기"],
              ["sensors", "전원·GPS"],
              ["motors", "모터 시험"],
              ["pid", "PID 조정"],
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
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="setup-body">
        {tab === "board" && (
          <div className="wb-task">
            <div className="small">
              비행제어기를 돌려 달았다면 그 각도만큼 보드 방향(yaw)을 맞춥니다. 시험 비행 전에 3D 미리보기(설정
              프로그램)에서 기체를 손으로 기울여 화면 기체가 같은 쪽으로 기우는지 확인합니다.
            </div>
            <div className="row wrap" role="radiogroup" aria-label="보드 방향 보정">
              {[0, 90, 180, 270].map((d) => (
                <button key={d} className={align === d ? "on" : ""} onClick={() => setAlign(d)}>
                  {d}°
                </button>
              ))}
            </div>
            <button
              className="on"
              onClick={() => {
                const err = ((((fcYaw?.deg ?? 0) - align) % 360) + 360) % 360;
                setFaults((fs) => [
                  ...fs.filter((f) => f.kind !== "fc_yaw"),
                  ...(err ? [{ kind: "fc_yaw", deg: err } as Fault] : []),
                ]);
                setAlign(0);
              }}
            >
              적용하고 기울여 보기
            </button>
            <div className={fcYaw ? "bad small" : "ok small"}>
              {fcYaw
                ? `기체를 오른쪽으로 기울이면 화면 기체가 ${fcYaw.deg}° 돌아간 쪽으로 기웁니다 — 방향이 맞지 않습니다`
                : "✓ 기체를 기울인 쪽으로 화면 기체도 기웁니다"}
            </div>
          </div>
        )}
        {tab === "rx" && (
          <div className="wb-task">
            {channels.map(([n, v]) => (
              <div key={n} className="row small">
                <span style={{ width: 80 }}>{n}</span>
                <div className="wb-meter" style={{ flex: 1 }}>
                  <span className="feed" style={{ width: `${v * 100}%` }} />
                </div>
              </div>
            ))}
            <div className="muted small">롤 → 피치 → 스로틀 → 요 스틱을 차례로 움직여 봅니다.</div>
            <div className={rxDead || chmap ? "bad small" : "ok small"}>
              {rxDeadF
                ? `신호 없음 — ${"why" in rxDeadF && rxDeadF.why ? rxDeadF.why : FAULT_TEXT[rxDeadF.kind]}. 조립 작업대에서 다시 배선하세요`
                : chmap
                  ? "움직인 스틱과 다른 막대가 움직입니다 — 수신기 채널 순서가 바뀌었습니다(PPM 인코더 입력 순서). 다시 배선하거나 송신기·설정에서 채널 순서(채널 맵)를 바꿉니다"
                  : "✓ 스틱을 움직이면 그 채널 막대가 따라 움직입니다. 모드·시동 스위치도 확인했습니다"}
            </div>
            {chmap && (
              <button onClick={() => setFaults((fs) => fs.filter((f) => f.kind !== "rx_chmap"))}>
                설정에서 채널 맵 바로잡기(RCMAP)
              </button>
            )}
          </div>
        )}
        {tab === "sensors" && (
          <div className="wb-task">
            <div className="small">
              비행제어기 전원·배터리 전압 측정, GPS·나침반이 잡히는지 봅니다(설정 프로그램의 상태 화면).
            </div>
            {faults
              .filter((f) =>
                ["fc_unpowered", "fc_burn", "batt_series", "batt_mismatch", "batt_group", "batt_split"].includes(
                  f.kind,
                ),
              )
              .map((f, k) => (
                <div key={k} className="bad small">
                  ⛔ {"why" in f && f.why ? f.why : FAULT_TEXT[f.kind]}
                </div>
              ))}
            <div className={gpsF ? "bad small" : "ok small"}>
              {gpsF
                ? `GPS: ${"why" in gpsF && gpsF.why ? gpsF.why : FAULT_TEXT[gpsF.kind]}`
                : "✓ GPS 위성을 잡고 나침반도 보입니다(GPS가 없는 기체는 자세모드로만 비행합니다)"}
            </div>
          </div>
        )}
        {tab === "motors" && (
          <div className="wb-task">
            <div className="warn small">⚠️ 모터 시험은 반드시 프롭을 뗀 채로 합니다.</div>
            <div className="muted small">
              {plan.fwName} {plan.frameName}: 모터 번호마다 돌아야 할 자리가 정해져 있습니다. 하나씩 돌려 그 자리·방향이
              맞는지 봅니다.
            </div>
            {Array.from({ length: rotors }, (_, k) => {
              // 출력 k 를 돌리면: 비행제어기는 자리 order[k] 모터라고 생각하지만, 실제로는 그 출력에 꽂힌 모터(map)가 돈다
              const j = plan.order[k] ?? k;
              const i = motorMap ? motorMap[j] : j;
              const want = spinsCw(i, plan.firstCw);
              const actual = reversed(i) ? !want : want;
              return (
                <div key={k} className="row small">
                  <span style={{ width: 150 }}>
                    모터 {k + 1}({outLabel(plan, k)}) → {posName(rotors, j)}
                  </span>
                  <button onClick={() => setSpun((s) => new Set(s).add(k))}>돌려 보기</button>
                  {spun.has(k) && (
                    <span className={deadMotor(i) || noSig(i) || i !== j ? "bad" : ""}>
                      {i !== j ? `⚠️ ${posName(rotors, i)} 모터가 돎! · ` : ""}
                      {deadMotor(i)
                        ? "안 돌아감(변속기 채널 고장)"
                        : noSig(i)
                          ? "안 돌아감 — 변속기에 신호가 없음(리드 방향·출력 칸 확인)"
                          : `${actual ? "↻ 시계" : "↺ 반시계"} 방향으로 돎 (맞는 방향 ${want ? "↻" : "↺"})`}
                    </span>
                  )}
                  <button
                    onClick={() =>
                      setFaults((fs) =>
                        reversed(i)
                          ? fs.filter((f) => !(f.kind === "motor_dir" && f.motor === i))
                          : [...fs, { kind: "motor_dir", motor: i } as Fault],
                      )
                    }
                  >
                    방향 뒤집기
                  </button>
                </div>
              );
            })}
            {motorMap && (
              <div className="row small">
                <span className="warn">
                  다른 자리 모터가 돕니다 — 변속기 신호선이 비행제어기 출력에 번호와 다르게 꽂혔습니다
                </span>
                <button onClick={() => setFaults((fs) => fs.filter((f) => f.kind !== "motor_map"))}>
                  출력 순서 다시 정하기(설정에서 바로잡기)
                </button>
              </div>
            )}
            <div className="muted small">
              모터선 3가닥 중 두 가닥의 순서에 따라 방향이 정해집니다. 거꾸로 돌면 두 가닥을 바꿔 꽂거나 변속기 설정에서
              역회전으로 바꿉니다. 다른 자리 모터가 돌면 신호선을 번호대로 다시 꽂거나 설정에서 출력 순서를 바꿉니다.
            </div>
          </div>
        )}
        {tab === "pid" && (
          <div className="wb-task">
            {(
              [
                ["angle_p", "각 이득 P(자세)", 1, 16],
                ["rate_p", "각속도 이득 P", 5, 60],
                ["rate_i", "각속도 이득 I", 0, 12],
              ] as const
            ).map(([k, n, lo, hi]) => (
              <label key={k} className="small">
                {n} {gains[k].toFixed(1)}
                <input
                  type="range"
                  min={lo}
                  max={hi}
                  step={0.5}
                  value={gains[k]}
                  onChange={(e) => setGains((g) => ({ ...g, [k]: Number(e.target.value) }))}
                />
              </label>
            ))}
            <div className="row">
              <button className="on" disabled={busy} onClick={() => void measure()}>
                {busy ? "측정 중…" : "📈 롤 스텝 응답 측정"}
              </button>
              <button onClick={() => setGains({ angle_p: base.angle_p, rate_p: base.rate_p, rate_i: base.rate_i })}>
                기본값
              </button>
            </div>
            {resp && (
              <>
                <StepChart r={resp} />
                <div className="small">
                  넘침 {resp.overshoot_pct.toFixed(0)}% · 오르는 시간 {resp.rise_s.toFixed(2)}초 · 안정{" "}
                  {resp.settle_s !== null ? `${resp.settle_s.toFixed(2)}초` : "못 함"} · 흔들림 {resp.oscillations}번
                </div>
                <div className="small">{verdict(resp)}</div>
              </>
            )}
          </div>
        )}
      </div>
      <div className="row">
        <button className="on" onClick={() => onSave({ ...build, airframe: airframeNow() })}>
          설정 저장(기체에 쓰기)
        </button>
        <span className="muted small">저장하면 그 기체로 비행할 때 이 설정·결함이 그대로 적용됩니다</span>
      </div>
    </div>
  );
}
