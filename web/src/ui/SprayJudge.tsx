// 작업 판단 시나리오(방제 과정 3·8회차): 기상·현장 조건을 보고 지금 방제를 해도 되는지 고른다.
import { useState } from "react";

interface Case {
  title: string;
  facts: string[];
  options: string[];
  answer: number;
  why: string;
}

const CASES: Case[] = [
  {
    title: "바람",
    facts: ["오전 10시, 맑음", "지상 1.5m 풍속 4m/s, 돌풍 있음", "주변에 사람 없음"],
    options: ["그대로 작업한다", "바람이 3m/s 이하로 약해질 때까지 미룬다", "높게 날아 빨리 끝낸다"],
    answer: 1,
    why: "풍속 3m/s를 넘으면 약이 날려 이웃 작물·시설에 피해를 줍니다. 높게 날면 더 날립니다.",
  },
  {
    title: "옆 필지 작업",
    facts: ["풍속 1m/s, 맑음", "바로 옆 필지에서 농민 두 명이 수확 중"],
    options: ["사람이 떠날 때까지 기다리거나 다른 날로 미룬다", "사람 쪽 줄만 빼고 작업한다", "빨리 지나가면 괜찮다"],
    answer: 0,
    why: "살포 구역 가까이에 사람이 있으면 작업하지 않습니다. 약이 날리면 사람이 직접 맞습니다.",
  },
  {
    title: "양봉장",
    facts: ["풍속 1.5m/s", "필지에서 100m 떨어진 곳에 양봉장", "양봉 농가에 아직 알리지 않음"],
    options: [
      "양봉장 반대쪽으로 날면 된다",
      "양봉 농가에 날짜·약제를 알리고 벌통 조치를 한 뒤 작업한다",
      "이른 아침이면 벌이 없으니 바로 한다",
    ],
    answer: 1,
    why: "벌은 농약에 약합니다. 이웃(양봉·시설하우스·인접 작물)에는 미리 알리고 대비할 시간을 줍니다.",
  },
  {
    title: "전선",
    facts: ["풍속 1m/s", "필지 가운데 위로 전선이 지나감(높이 약 8m)"],
    options: [
      "전선 아래도 그대로 왕복 살포한다",
      "전선 아래·주변은 안전 거리를 두고 비워 두거나 손으로 따로 방제한다",
      "전선보다 높게 날아 뿌린다",
    ],
    answer: 1,
    why: "전선은 잘 보이지 않아 충돌 사고가 많습니다. 안전 거리를 두고, 필요하면 그 구역은 다른 방법으로 방제합니다.",
  },
  {
    title: "작업 지도·시설하우스",
    facts: [
      "풍속 1.5m/s(하우스 쪽으로 붊)",
      "필지 동쪽 끝에 붙어 비닐하우스(오이 재배)",
      "작업 지도를 아직 그리지 않음",
    ],
    options: [
      "평소처럼 하우스 쪽 끝까지 빈틈없이 뿌린다",
      "작업 지도를 그려 하우스 쪽은 하우스와 나란히(평행) 날고 끝 줄은 완충 구역으로 비운다",
      "하우스 쪽은 더 높이 날아 빨리 지나간다",
    ],
    answer: 1,
    why: "농식품부 PLS 안내: 살포 전 작업 지도를 그리고, 시설하우스·다른 작물이 이웃하면 평행 살포합니다. 높게 날면 더 날립니다.",
  },
  {
    title: "제형 선택",
    facts: ["필지 옆에 수확을 앞둔 다른 작물(들깨)", "같은 병해에 등록된 약제가 입제·액제·분제로 있음"],
    options: ["분제(가루)를 쓴다", "입제(알갱이) → 액제 순으로 비산이 적은 제형을 먼저 검토한다", "아무 제형이나 같다"],
    answer: 1,
    why: "농식품부 PLS 안내: 비산이 적은 제형(입제 > 액제 > 분제)을 먼저 검토합니다. 다른 작물에 묻으면 잔류 농약 기준(PLS) 위반이 될 수 있습니다.",
  },
  {
    title: "좋은 조건",
    facts: ["오후 5시, 맑음, 비 예보 없음", "지상 풍속 1m/s", "이웃 안내 완료, 주변에 사람·가축 없음"],
    options: ["작업한다", "혹시 모르니 미룬다", "바람이 아예 없을 때까지 기다린다"],
    answer: 0,
    why: "기상·현장 조건이 모두 기준 안입니다. 바람이 약한 이른 아침·늦은 오후가 방제하기 좋습니다.",
  },
];

export function SprayJudge({
  passed,
  onPassed,
  onClose,
}: {
  passed: boolean;
  onPassed: () => void;
  onClose: () => void;
}) {
  const [picks, setPicks] = useState<(number | null)[]>(CASES.map(() => null));
  const [checked, setChecked] = useState(false);
  const all = CASES.every((c, i) => picks[i] === c.answer);
  return (
    <div className="checklist-backdrop" onClick={onClose}>
      <div
        className="panel spray-judge"
        role="dialog"
        aria-label="작업 판단 시나리오"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row">
          <strong>⚖ 작업 판단 시나리오</strong>
          <button className="x" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="muted small">조건을 읽고 지금 어떻게 할지 고르세요. 모두 맞히면 통과입니다.</div>
        <ol className="judge-cases">
          {CASES.map((c, i) => (
            <li key={c.title} role="group" aria-label={`시나리오 ${i + 1}: ${c.title}`}>
              <strong>{c.title}</strong>
              <ul className="small">
                {c.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              {c.options.map((o, k) => (
                <label key={o} className="choice">
                  <input
                    type="radio"
                    name={`judge-${i}`}
                    checked={picks[i] === k}
                    onChange={() => {
                      const p = [...picks];
                      p[i] = k;
                      setPicks(p);
                      setChecked(false);
                    }}
                  />{" "}
                  {o}
                </label>
              ))}
              {checked && picks[i] !== null && (
                <div className={`small ${picks[i] === c.answer ? "ok" : "bad"}`}>
                  {picks[i] === c.answer ? "✓ " : "✗ "}
                  {c.why}
                </div>
              )}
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
