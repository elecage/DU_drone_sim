// 작업 판단 시나리오(방제 과정 3·8회차, 산림 방제 2·8회차): 기상·현장 조건을 보고 지금 방제를 해도 되는지 고른다.
import { useState } from "react";

interface Case {
  title: string;
  facts: string[];
  options: string[];
  answer: number;
  why: string;
}

const PADDY_CASES: Case[] = [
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

/** 산림 방제(드론을 이용한 산림병해충 방제사업 매뉴얼): 대상지 제외·완충구역·시간·시야·동시 비행 */
const FOREST_CASES: Case[] = [
  {
    title: "고압송전선",
    facts: ["방제구역 안쪽 60m에 고압송전선이 지남", "RTK(실시간 이동측위) 기체 아님", "풍속 1m/s"],
    options: [
      "송전선 위로 높이 날아 그대로 뿌린다",
      "송전선 양쪽 100m 안은 드론 방제 대상지에서 빼고 다른 방법을 검토한다",
      "송전선 밑으로 낮게 지나가며 뿌린다",
    ],
    answer: 1,
    why: "매뉴얼: 고압송전선 등으로부터 양쪽 100m 이내는 드론 방제 대상지에서 제외합니다(RTK 방식은 미적용 검토 가능). 사고 대부분이 전선·전주·입목 접촉입니다.",
  },
  {
    title: "임연부 농작물",
    facts: ["임분 가장자리(임연부)에서 20m 거리에 수확을 앞둔 감자밭", "풍속 1.5m/s(밭 쪽으로 붊)"],
    options: [
      "평소처럼 경계 끝까지 뿌린다",
      "비산 피해 우려지에서 최소 30m 완충구역을 두고 그 안쪽만 뿌리며, 밭과 나란히(평행) 난다",
      "밭 쪽 줄은 빠르게 지나간다",
    ],
    answer: 1,
    why: "매뉴얼: 민감지역은 비산 피해우려지로부터 최소 30m 이상 떨어뜨려 완충구역을 두거나 대상지에서 제외합니다. 작물 쪽은 평행 살포, 바람이 약할 때 우선 살포합니다.",
  },
  {
    title: "양봉장",
    facts: ["방제구역 경계 밖 1km에 양봉장", "주민·양봉 농가에 아직 알리지 않음", "내일 오전 방제 예정"],
    options: [
      "그냥 방제하고 끝난 뒤 알린다",
      "방제 전에 양봉 농가·양봉협회에 일시·약제·보호조치를 알리고 협의한 뒤 한다",
      "양봉장 쪽은 더 높이 날아 뿌린다",
    ],
    answer: 1,
    why: "매뉴얼: 예정지 경계 밖 2km 안 주민·이해관계인에게 방제일시·지역·약제·ha당 약량·양봉 보호조치 등을 미리 알리고(설명회·방송·현수막), 양봉협회와 협의합니다.",
  },
  {
    title: "해 질 무렵",
    facts: ["해 지기까지 30분", "남은 면적 0.3ha(혼자서 40분쯤 걸림)", "바람 약함"],
    options: [
      "어두워져도 조명을 켜고 마저 끝낸다",
      "해 지기 전에 끝낼 수 있는 만큼만 하고, 나머지는 다음 날 일출 후에 한다",
      "속도를 2배로 올려 30분 안에 끝낸다",
    ],
    answer: 1,
    why: "매뉴얼: 일몰부터 일출까지 야간 비행은 금지입니다. 분출량을 늘려 기준보다 빨리 뿌리는 것도 절대 하지 않습니다.",
  },
  {
    title: "시야가 가린 높은 숲",
    facts: ["조종 위치에서 임분 위쪽 소나무 꼭대기가 보이지 않음", "기체가 능선 너머로 가끔 사라짐"],
    options: [
      "감으로 조종해 계속한다",
      "고소작업차·제방 등 꼭대기가 보이는 곳으로 조종 위치를 옮기고, 부조종자도 기체가 보이는 곳에 선다",
      "고도를 30m로 올려 보이게 한다",
    ],
    answer: 1,
    why: "매뉴얼: 소나무림처럼 높은 숲은 꼭대기가 보이는 장소(고소작업차·제방)에서 시야를 확보한 뒤 살포합니다. 비행고도는 수관 위 3~5m를 넘기지 않습니다.",
  },
  {
    title: "옆 구역 드론",
    facts: ["옆 구역에서 다른 방제 드론이 작업 중", "두 기체 거리 약 120m", "같은 주파수 사용"],
    options: [
      "그대로 동시에 작업한다",
      "주파수를 서로 다르게 하고 기체 간격을 200m 이상 둔다",
      "서로 무전으로만 알린다",
    ],
    answer: 1,
    why: "매뉴얼: 2대 이상 동시 비행은 전파 간섭에 의한 GPS 오류를 막기 위해 같은 주파수를 쓰지 않고, 기체 간격을 200m 이상 둡니다.",
  },
  {
    title: "좋은 조건",
    facts: [
      "오전 7시(일출 후), 맑음, 지상 1.5m 풍속 1m/s",
      "주민 계도·경계 깃발(흰색)·위험지역 깃발(빨간색) 설치 완료",
      "등산로 입구 통제, 조종자·부조종자 안전장비 착용",
    ],
    options: ["작업한다", "바람이 아예 없을 때까지 기다린다", "다음 주로 미룬다"],
    answer: 0,
    why: "기상·현장 조건이 모두 기준 안입니다. 기류가 안정된 이른 아침이 방제하기 좋습니다.",
  },
];

export function SprayJudge({
  site = "spray",
  passed,
  onPassed,
  onClose,
}: {
  /** 논 방제·산림 방제 */
  site?: "spray" | "forest";
  passed: boolean;
  onPassed: () => void;
  onClose: () => void;
}) {
  const CASES = site === "forest" ? FOREST_CASES : PADDY_CASES;
  const [picks, setPicks] = useState<(number | null)[]>(CASES.map(() => null));
  const [checked, setChecked] = useState(false);
  // 보기 순서는 열 때마다 섞는다(정답 자리로 외우지 않게). 고른 값은 원래 보기 번호
  const [orders] = useState(() =>
    CASES.map((c) => {
      const o = c.options.map((_, k) => k);
      for (let k = o.length - 1; k > 0; k--) {
        const j = Math.floor(Math.random() * (k + 1));
        [o[k], o[j]] = [o[j], o[k]];
      }
      return o;
    }),
  );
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
              {orders[i].map((k) => {
                const o = c.options[k];
                return (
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
                );
              })}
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
