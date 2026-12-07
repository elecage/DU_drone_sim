// 약량 계산기와 계산 문제(방제 과정 2·8회차): 면적·살포량·희석배수로 약액·약제·물·탱크 횟수, 목표 살포량에 맞는 유량.
import { useState } from "react";
import { flowFor } from "./Spray";

const fmt = (v: number, d = 2) => (Number.isFinite(v) ? Number(v.toFixed(d)).toLocaleString("ko-KR") : "-");

/** 약액 총량·약제·물·탱크 횟수 */
export function doseOf(areaHa: number, rateLpha: number, dilution: number, tankL: number) {
  const total = areaHa * rateLpha;
  const productL = dilution > 0 ? total / dilution : 0;
  const tanks = tankL > 0 ? Math.ceil(total / tankL - 1e-9) : 0;
  return { total, productMl: productL * 1000, waterL: total - productL, tanks };
}

interface Problem {
  q: string;
  unit: string;
  answer: number;
  hint: string;
}

const PROBLEMS: Problem[] = [
  {
    q: "0.3ha 논에 ha당 8L로 뿌리려면 약액은 모두 몇 L가 필요한가요?",
    unit: "L",
    answer: 2.4,
    hint: "약액 = 면적(ha) × 살포량(L/ha)",
  },
  {
    q: "약액 2.4L를 희석배수 16배로 만들려면 약제는 몇 mL를 넣나요?",
    unit: "mL",
    answer: 150,
    hint: "약제 = 약액 ÷ 희석배수 (1L = 1,000mL)",
  },
  {
    q: "1.5ha를 ha당 8L로 뿌릴 때, 10L 탱크를 몇 번 채워야 하나요?",
    unit: "번",
    answer: 2,
    hint: "약액 12L ÷ 탱크 10L → 올림",
  },
  {
    q: "살포폭 5m, 속도 4m/s로 ha당 8L를 뿌리려면 유량은 몇 L/min인가요?",
    unit: "L/min",
    answer: 0.96,
    hint: "유량 = 살포량 × 속도 × 살포폭 × 60 ÷ 10,000",
  },
];

export function SprayCalc({
  tankL,
  swath,
  passed,
  onPassed,
  onClose,
}: {
  tankL: number;
  swath: number;
  passed: boolean;
  onPassed: () => void;
  onClose: () => void;
}) {
  const [areaM2, setAreaM2] = useState(3000);
  const [rate, setRate] = useState(8);
  const [dilution, setDilution] = useState(16);
  const [speed, setSpeed] = useState(4);
  const [answers, setAnswers] = useState<string[]>(PROBLEMS.map(() => ""));
  const [checked, setChecked] = useState(false);
  const d = doseOf(areaM2 / 10_000, rate, dilution, tankL);
  const correct = PROBLEMS.map((p, i) => {
    const v = Number(answers[i].replace(/,/g, ""));
    return answers[i].trim() !== "" && Math.abs(v - p.answer) <= Math.max(0.01, Math.abs(p.answer) * 0.02);
  });
  const all = correct.every(Boolean);
  return (
    <div className="checklist-backdrop" onClick={onClose}>
      <div className="panel spray-calc" role="dialog" aria-label="약량 계산기" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <strong>🧮 약량 계산기</strong>
          <button className="x" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="calc-grid">
          <label>
            면적(m²)
            <input type="number" min={0} value={areaM2} onChange={(e) => setAreaM2(Number(e.target.value))} />
            <span className="muted small">= {fmt(areaM2 / 10_000, 3)} ha (1ha = 10,000m²)</span>
          </label>
          <label>
            살포량(L/ha)
            <input type="number" min={0} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
          </label>
          <label>
            희석배수(배)
            <input type="number" min={1} value={dilution} onChange={(e) => setDilution(Number(e.target.value))} />
          </label>
          <label>
            계획 속도(m/s)
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            />
          </label>
        </div>
        <table className="list">
          <tbody>
            <tr>
              <td>약액 총량 = 면적 × 살포량</td>
              <td className="num">{fmt(d.total)} L</td>
            </tr>
            <tr>
              <td>약제 = 약액 ÷ 희석배수</td>
              <td className="num">{fmt(d.productMl, 0)} mL</td>
            </tr>
            <tr>
              <td>물 = 약액 − 약제</td>
              <td className="num">{fmt(d.waterL)} L</td>
            </tr>
            <tr>
              <td>탱크({tankL}L) 채우는 횟수</td>
              <td className="num">{d.tanks}번</td>
            </tr>
            <tr>
              <td>유량 = 살포량 × 속도 × 살포폭({swath}m) × 60 ÷ 10,000</td>
              <td className="num">{fmt(flowFor(rate, speed, swath))} L/min</td>
            </tr>
          </tbody>
        </table>
        <h4>계산 문제</h4>
        <ol className="calc-quiz">
          {PROBLEMS.map((p, i) => (
            <li key={p.q}>
              <div>{p.q}</div>
              <div className="row">
                <input
                  aria-label={`문제 ${i + 1} 답`}
                  inputMode="decimal"
                  value={answers[i]}
                  onChange={(e) => {
                    const a = [...answers];
                    a[i] = e.target.value;
                    setAnswers(a);
                    setChecked(false);
                  }}
                />
                <span>{p.unit}</span>
                {checked && <span className={correct[i] ? "ok" : "bad"}>{correct[i] ? "✓ 정답" : `✗ ${p.hint}`}</span>}
              </div>
            </li>
          ))}
        </ol>
        <div className="row">
          <button
            className="on"
            onClick={() => {
              setChecked(true);
              if (all) onPassed();
            }}
          >
            채점
          </button>
          {(passed || (checked && all)) && <span className="ok">모두 맞혔습니다 ✓</span>}
        </div>
      </div>
    </div>
  );
}
