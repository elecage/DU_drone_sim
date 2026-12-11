// 에너지 기반 귀환 판단(빙고): "지금 배터리로 집까지 돌아가 예비량을 남길 수 있나"를 화면에 보이는 값만으로 셈한다.
// 고정 % 대신 지금까지 실제로 쓴 배터리 속도(%/초)와 집까지 걸릴 시간으로 돌아가는 데 드는 배터리를 어림한다.
// 데모 조종사(수색·정찰·점검)가 함께 쓰고, 자막으로 "배터리 41%, 돌아가는 데 약 3% — 2줄 더 봅니다"처럼 이유를 말한다.

/** 배터리 쓰는 속도 측정: 이륙 직후는 흔들리므로 처음 30초는 기본값을 쓴다 */
export class BingoMeter {
  private t0: number | null = null;
  private p0 = 0;
  private rate = 0;
  constructor(
    /** 측정 전 기본 소모(%/초): 400mm급 쿼드 제자리 비행 약 18분 → 100/1080 */
    private readonly fallbackRate = 100 / 1080,
    /** 이만큼 지난 뒤부터 잰 값을 쓴다(초) */
    private readonly warmupS = 30,
  ) {}

  /** 비행 중 매 틱: 시각(초)·배터리(%) */
  feed(now: number, pct: number, flying: boolean) {
    if (!flying) {
      this.t0 = null;
      return;
    }
    if (this.t0 === null) {
      this.t0 = now;
      this.p0 = pct;
      return;
    }
    const dt = now - this.t0;
    if (dt >= this.warmupS && pct < this.p0) this.rate = (this.p0 - pct) / dt;
  }

  /** 지금 쓰는 속도(%/초) */
  ratePerS() {
    return this.rate > 0 ? Math.max(this.rate, this.fallbackRate * 0.5) : this.fallbackRate;
  }

  /**
   * 집까지 돌아가는 데 드는 배터리(%): 수평 거리 ÷ 순항 속도 + 높이 ÷ 하강 속도 + 착륙 여유(20초),
   * 바람·우회를 생각해 1.3배
   */
  needPct(o: { distM: number; heightM: number; cruiseMps: number; descentMps?: number }) {
    const t = o.distM / Math.max(0.5, o.cruiseMps) + Math.max(0, o.heightM) / (o.descentMps ?? 1.5) + 20;
    return t * this.ratePerS() * 1.3;
  }

  /** 앞으로 할 일(초)을 하고도 돌아가 예비량을 남길 수 있나 */
  canAfford(pct: number, reservePct: number, needHomePct: number, workS = 0) {
    return pct - workS * this.ratePerS() - needHomePct >= reservePct;
  }
}
