// 감수지(물에 닿으면 색이 바뀌는 종이) 평가 — 「드론을 이용한 산림병해충 방제사업 매뉴얼」 5.2·5.3:
//  - 방제 구역 안에 감수지를 놓아 약액이 고르게 떨어졌는지(입자 밀도 지수) 보고,
//  - 구역 밖 바람이 불어 가는 쪽 20m·30m에 놓아 약이 날아갔는지(비산) 본다.
// 시뮬레이터는 살포량 격자(칸마다 L, 수관 위에 쌓인 양)를 감수지 자리에서 읽어 1cm²에 떨어진 물방울 수로 바꾼다
// (물방울 하나 = 지름 droplet_um의 구. 종이에 번져 커지는 것은 넣지 않은 단순 모델 — 교수 검수).
import type { SprayGridInfo } from "../scene/sprayfield";

type XY = [number, number];

export interface PaperSite {
  name: string;
  xy: XY;
  /** stand: 방제 구역 안(고르게 떨어졌나), drift: 구역 밖(날아갔나) */
  kind: "stand" | "drift";
}

export interface PaperRow extends PaperSite {
  lpha: number;
  /** 1cm²에 떨어진 물방울 수 */
  drops: number;
  /** 입자 밀도 지수 0~8(A급 0.2mm: 2·4·8·…·256개/cm²마다 1씩) */
  index: number;
}

/** 감수지 자리: 구역 안 3곳(아래·가운데·위, 곳마다 2장), 바람이 불어 가는 쪽 구역 밖 20m·30m(바람이 없으면 동쪽) */
export function paperSites(stand: XY[], windFlow: XY): PaperSite[] {
  const xs = stand.map((p) => p[0]);
  const ys = stand.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const cx = (x0 + x1) / 2;
  const out: PaperSite[] = [];
  (
    [
      ["아래", 0.25],
      ["가운데", 0.5],
      ["위", 0.75],
    ] as const
  ).forEach(([name, f]) => {
    const y = y0 + (y1 - y0) * f;
    out.push({ name: `구역 ${name} ①`, xy: [cx - 2.5, y], kind: "stand" });
    out.push({ name: `구역 ${name} ②`, xy: [cx + 2.5, y], kind: "stand" });
  });
  const wl = Math.hypot(windFlow[0], windFlow[1]);
  const [ux, uy] = wl > 0.2 ? [windFlow[0] / wl, windFlow[1] / wl] : [1, 0];
  // 가운데에서 바람 방향으로 구역 경계까지 거리
  const cy = (y0 + y1) / 2;
  const tx = Math.abs(ux) > 1e-6 ? (ux > 0 ? x1 - cx : cx - x0) / Math.abs(ux) : Infinity;
  const ty = Math.abs(uy) > 1e-6 ? (uy > 0 ? y1 - cy : cy - y0) / Math.abs(uy) : Infinity;
  const edge = Math.min(tx, ty);
  for (const d of [20, 30])
    out.push({ name: `구역 밖 ${d}m(풍하)`, xy: [cx + ux * (edge + d), cy + uy * (edge + d)], kind: "drift" });
  return out;
}

/** A급(0.2mm) 입자 밀도 지수: 2개/cm² 이상이면 1, 개수가 두 배가 될 때마다 1씩(256개 이상 8) */
export const dropIndex = (drops: number) => (drops < 2 ? 0 : Math.min(8, Math.floor(Math.log2(drops))));

/** 감수지 자리에서 살포량을 읽는다(격자 밖이면 0) */
export function readPapers(
  sites: PaperSite[],
  grid: ArrayLike<number>,
  info: SprayGridInfo,
  dropletUm: number,
): PaperRow[] {
  const cellHa = (info.cell * info.cell) / 10000;
  const dropM3 = (Math.PI / 6) * (dropletUm * 1e-6) ** 3;
  return sites.map((s) => {
    const i = Math.floor((s.xy[0] - info.x0) / info.cell);
    const j = Math.floor((s.xy[1] - info.y0) / info.cell);
    const l = i >= 0 && j >= 0 && i < info.nx && j < info.ny ? grid[j * info.nx + i] : 0;
    const lpha = l / cellHa;
    // 1 L/ha = 1e-3 m³ / 1e8 cm² = 1e-11 m³/cm²
    const drops = (lpha * 1e-11) / dropM3;
    return { ...s, lpha, drops, index: dropIndex(drops) };
  });
}
