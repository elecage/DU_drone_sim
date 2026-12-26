// 정비 시뮬레이터: 조립 기체가 날수록 닳는다(프롭 이 빠짐·모터 베어링·배터리 내부 저항·볼트 풀림·커넥터 그을음).
// 닳은 정도는 결함(Fault)이 되어 비행에서 진동·힘 부족으로 드러나고, 정비 화면에서 점검·측정해 찾아 교체·재조임한다.
import type { Fault } from "./assembly";
import { listBuilds, saveBuild, type SavedBuild } from "./builds";

export interface Wear {
  /** 누적 비행 시간(분)·비행 횟수 */
  flightMin: number;
  flights: number;
  /** 프롭마다 손상(0~1: 0.5 넘으면 이 빠짐·금) */
  props: number[];
  /** 모터마다 베어링 마모(0~1: 0.7 넘으면 소음·진동) */
  bearings: number[];
  /** 배터리 충방전 횟수와 내부 저항 배율(새것 1) */
  battCycles: number;
  battIr: number;
  /** 셀 전압 차이(mV): 30 넘으면 밸런스 충전, 100 넘으면 교체 */
  cellDiff: number;
  /** 마지막 볼트 점검 뒤 비행 시간(분): 300분 넘으면 풀리기 시작 */
  sinceBoltCheck: number;
  /** 커넥터 그을음(0~1) */
  connector: number;
}

export interface MaintLog {
  at: string;
  flightMin: number;
  /** 한 일(점검·측정·교체·재조임)과 찾은 것 */
  items: string[];
}

const rotorsOf = (b: SavedBuild) => ((b.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;

export function wearOf(b: SavedBuild): Wear {
  const n = rotorsOf(b);
  return (
    b.wear ?? {
      flightMin: 0,
      flights: 0,
      props: Array(n).fill(0),
      bearings: Array(n).fill(0),
      battCycles: 0,
      battIr: 1,
      cellDiff: 5,
      sinceBoltCheck: 0,
      connector: 0,
    }
  );
}

/** 결정적 난수(기체 id·비행 횟수로) */
function rand(seed: string, k: number) {
  let h = 2166136261 ^ k;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** 비행 한 번이 남긴 마모: 시간·경착륙·충돌·풀스로틀 비율 */
export function accrue(b: SavedBuild, minutes: number, hardLandings: number, collisions: number): Wear {
  const w = structuredClone(wearOf(b));
  const n = w.props.length;
  w.flights += 1;
  w.flightMin += minutes;
  w.sinceBoltCheck += minutes;
  w.battCycles += 1;
  w.battIr *= 1.004;
  w.cellDiff += 1.5 + rand(b.id, w.flights) * 3;
  w.connector = Math.min(1, w.connector + minutes / 900);
  for (let i = 0; i < n; i++) {
    // 베어링: 약 10시간이면 닳는다(모터마다 조금씩 다르게)
    w.bearings[i] = Math.min(1, w.bearings[i] + (minutes / 600) * (0.7 + 0.6 * rand(b.id, 100 + i)));
    // 프롭: 경착륙·충돌 때 이가 빠질 수 있고, 시간에 따라 조금씩
    const hits = hardLandings * 0.35 + collisions * 0.8;
    if (rand(b.id, w.flights * 10 + i) < hits) w.props[i] = Math.min(1, w.props[i] + 0.6);
    w.props[i] = Math.min(1, w.props[i] + minutes / 3000);
  }
  return w;
}

/** 마모를 결함으로(비행에 실린다) */
export function wearFaults(w: Wear): Fault[] {
  const out: Fault[] = [];
  w.props.forEach((d, i) => d > 0.5 && out.push({ kind: "prop_chip", motor: i }));
  w.bearings.forEach((d, i) => d > 0.7 && out.push({ kind: "bearing", motor: i }));
  if (w.sinceBoltCheck > 300) out.push({ kind: "loose_bolt", where: "암·모터 볼트(점검 주기 지남)" });
  return out;
}

/** 배터리 상태로 전기 한계를 낮춘다(내부 저항이 오르면 낼 수 있는 전류가 준다) */
export function wearElectrical(airframe: Record<string, unknown>, w: Wear) {
  const e = airframe.electrical as { battery_max_a?: number } | undefined;
  if (!e?.battery_max_a) return airframe;
  return {
    ...airframe,
    electrical: { ...e, battery_max_a: e.battery_max_a / w.battIr / (w.cellDiff > 100 ? 1.4 : 1) },
  };
}

/** 정비 화면 점검 항목: 무엇을 보고·재고, 정상 기준과 지금 값 */
export interface Check {
  id: string;
  title: string;
  how: string;
  /** 점검해서 알게 되는 것(지금 상태) */
  finding: (w: Wear) => { ok: boolean; text: string };
  /** 고치는 법(교체·재조임 등) */
  fix?: { label: string; apply: (w: Wear) => Wear };
}

export function checks(rotors: number): Check[] {
  const list: Check[] = [];
  for (let i = 0; i < rotors; i++)
    list.push({
      id: `prop${i}`,
      title: `프롭 ${i + 1} 육안·손끝 점검`,
      how: "앞전(두꺼운 쪽)·끝을 손끝으로 훑어 이 빠짐·금·휨을 봅니다",
      finding: (w) =>
        w.props[i] > 0.5
          ? { ok: false, text: "앞전에 이가 빠지고 끝에 실금 — 불균형 진동, 비행 중 날개가 떨어져 나갈 수 있습니다" }
          : w.props[i] > 0.25
            ? { ok: true, text: "자잘한 흠집(사용 가능, 다음 점검 때 다시 보기)" }
            : { ok: true, text: "이상 없음" },
      fix: {
        label: "새 프롭으로 교체",
        apply: (w) => {
          const x = structuredClone(w);
          x.props[i] = 0;
          return x;
        },
      },
    });
  for (let i = 0; i < rotors; i++)
    list.push({
      id: `motor${i}`,
      title: `모터 ${i + 1} 손으로 돌려 보기·소리`,
      how: "프롭을 떼고 벨을 손으로 천천히 돌려 걸림·덜컹거림을, 저속으로 돌려 소리를 듣습니다",
      finding: (w) =>
        w.bearings[i] > 0.7
          ? { ok: false, text: "드르륵 걸리는 느낌과 쇳소리 — 베어링 마모(진동·발열)" }
          : w.bearings[i] > 0.45
            ? { ok: true, text: "조금 거칠지만 쓸 만함(곧 교체 시기)" }
            : { ok: true, text: "부드럽게 돌고 조용함" },
      fix: {
        label: "베어링(또는 모터) 교체",
        apply: (w) => {
          const x = structuredClone(w);
          x.bearings[i] = 0;
          return x;
        },
      },
    });
  list.push({
    id: "bolts",
    title: "암·모터 볼트 토크 확인",
    how: "토크 드라이버로 정해진 토크까지 다시 조여 보며 돌아가는 볼트가 있는지 봅니다",
    finding: (w) =>
      w.sinceBoltCheck > 300
        ? { ok: false, text: `지난 점검 뒤 ${Math.round(w.sinceBoltCheck)}분 비행 — 볼트 여러 개가 돌아갑니다(풀림)` }
        : { ok: true, text: `지난 점검 뒤 ${Math.round(w.sinceBoltCheck)}분 — 돌아가는 볼트 없음` },
    fix: {
      label: "고정제 바르고 다시 조이기",
      apply: (w) => ({ ...w, sinceBoltCheck: 0 }),
    },
  });
  list.push({
    id: "battery",
    title: "배터리 셀 전압·내부 저항 측정",
    how: "셀 체커로 셀마다 전압을, 배터리 측정기로 내부 저항을 측정합니다. 부풂(배부름)도 봅니다",
    finding: (w) => {
      const ir = (w.battIr - 1) * 100;
      const bad = w.cellDiff > 100 || w.battIr > 1.35;
      return {
        ok: !bad && w.cellDiff <= 30,
        text: `충방전 ${w.battCycles}회 · 셀 차이 ${Math.round(w.cellDiff)}mV · 내부 저항 +${ir.toFixed(0)}%${
          bad ? " — 교체하세요(전압이 크게 떨어집니다)" : w.cellDiff > 30 ? " — 밸런스 충전이 필요합니다" : ""
        }`,
      };
    },
    fix: {
      label: "밸런스 충전(셀 차이가 크면 배터리 교체)",
      apply: (w) =>
        w.cellDiff > 100 || w.battIr > 1.35 ? { ...w, battCycles: 0, battIr: 1, cellDiff: 5 } : { ...w, cellDiff: 5 },
    },
  });
  list.push({
    id: "connector",
    title: "전원 커넥터·전선 피복",
    how: "XT 커넥터 핀의 그을음·헐거움, 전선 피복 갈라짐·녹음을 봅니다",
    finding: (w) =>
      w.connector > 0.6
        ? { ok: false, text: "핀이 그을리고 헐거움 — 접촉 저항으로 발열, 비행 중 전원이 끊길 수 있습니다" }
        : { ok: true, text: "깨끗하고 단단히 물림" },
    fix: { label: "커넥터 새로 납땜", apply: (w) => ({ ...w, connector: 0 }) },
  });
  return list;
}

/** 지금 이 급에 쓰는 기체의 비행 기록을 남긴다(날고 착륙해 시동을 껐을 때) */
export function recordFlight(id: string, minutes: number, hardLandings: number, collisions: number) {
  const b = listBuilds().find((x) => x.id === id);
  if (!b || minutes < 0.1) return;
  const wear = accrue(b, minutes, hardLandings, collisions);
  saveBuild({ ...b, wear });
}

/** 비행에 실을 비행 제원: 조립·설정 결함 + 마모 결함 + 배터리 상태 */
export function flightAirframe(b: SavedBuild): Record<string, unknown> {
  const w = wearOf(b);
  const base = (b.airframe as { faults?: Fault[] }).faults ?? [];
  const wearF = wearFaults(w).filter((f) => !base.some((g) => JSON.stringify(g) === JSON.stringify(f)));
  return wearElectrical({ ...b.airframe, faults: [...base, ...wearF] }, w);
}
