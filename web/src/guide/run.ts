// 가이드 비행 한 번의 진행 상태: 지금 단계, 정지비행 시간, 원주비행 진행 각, 교정 안내 간격, 기동별 결과.
import { KO_COUNT, type SpeakMode } from "../curriculum/curriculum";
import type { StickMode } from "../input/input";
import type { ExamVariant } from "../sim/variant";
import {
  correction,
  deviation,
  maneuverIntro,
  maneuverName,
  reached,
  statusOf,
  stepText,
  wrapDeg,
  type Deviation,
  type Detail,
  type GuideStep,
  type LiveState,
  type ManeuverResult,
  type Status,
} from "./guide";

export interface Say {
  text: string;
  mode: SpeakMode;
  keep?: boolean;
}

export interface GuideView {
  step: GuideStep | null;
  index: number;
  total: number;
  what: string;
  how: string;
  status: Status;
  dev: Deviation | null;
  /** 정지비행으로 버틴 시간(s) */
  held: number;
  /** 가장 최근 교정 안내 */
  hint: string;
  done: boolean;
}

/** 교정 안내 사이 최소 간격(s), 같은 안내를 다시 할 때까지(s), 벗어난 상태가 이어져야 하는 시간(s) */
const GAP_S = 3.5;
const SAME_S = 7;
const PERSIST_S = 0.8;

export class GuideRun {
  i = 0;
  private enteredAt = 0;
  private holdStart = -1;
  private counted = 0;
  private everInTol = false;
  private arcTurned = 0;
  private lastPhi: number | null = null;
  private lastSaidAt = -1e9;
  private lastKey = "";
  private lastKeyAt = -1e9;
  private pendingKey = "";
  private pendingSince = 0;
  private hint = "";
  private lastView: GuideView;
  private results = new Map<string, ManeuverResult & { start: number; failedHold: boolean }>();
  finished = false;

  constructor(
    readonly steps: GuideStep[],
    public detail: Detail,
    readonly variant: ExamVariant,
    public mode: StickMode,
    public keyboard: boolean,
  ) {
    this.lastView = this.emptyView();
  }

  private emptyView(): GuideView {
    return {
      step: this.steps[this.i] ?? null,
      index: this.i,
      total: this.steps.length,
      what: "",
      how: "",
      status: "ok",
      dev: null,
      held: 0,
      hint: "",
      done: this.finished,
    };
  }

  get step(): GuideStep | null {
    return this.steps[this.i] ?? null;
  }

  private result(id: string, now: number) {
    let r = this.results.get(id);
    if (!r) {
      r = {
        maneuver: id,
        name: maneuverName(id),
        maxEh: 0,
        maxEv: 0,
        holds: 0,
        holdsFirstTry: 0,
        corrections: 0,
        seconds: 0,
        skipped: false,
        start: now,
        failedHold: false,
      };
      this.results.set(id, r);
    }
    return r;
  }

  /** 단계에 들어갈 때 할 말 */
  private announce(now: number, withIntro: boolean): Say[] {
    const s = this.step;
    if (!s) return [];
    this.enteredAt = now;
    this.holdStart = -1;
    this.counted = 0;
    this.everInTol = false;
    this.arcTurned = 0;
    this.lastPhi = null;
    this.hint = "";
    this.result(s.maneuver, now);
    const t = stepText(s, this.mode, this.keyboard, this.i === this.steps.length - 1);
    const call = s.call ? `구호: ${s.call}.` : "";
    if (this.detail === "calls") return s.call ? [{ text: s.call, mode: "next", keep: true }] : [];
    const intro = withIntro && s.first ? `다음은 ${maneuverIntro(s.maneuver, this.variant)} ` : "";
    const how = t.how ? (/[.!?]$/.test(t.how) ? t.how : `${t.how}.`) : "";
    const text = this.detail === "full" ? `${intro}${t.what} ${how} ${call}` : `${intro}${t.what} ${call}`;
    return [{ text: text.replace(/\s+/g, " ").trim(), mode: "next", keep: true }];
  }

  start(now: number): Say[] {
    return this.announce(now, true);
  }

  /** 지금 단계를 다시 듣기 */
  repeat(now: number): Say[] {
    return this.announce(now, true).map((x) => ({ ...x, mode: "interrupt" as const }));
  }

  /** 이 기동을 처음부터 다시 */
  retryManeuver(now: number): Say[] {
    const s = this.step;
    if (!s) return [];
    let k = this.i;
    while (k > 0 && this.steps[k - 1].maneuver === s.maneuver) k--;
    this.i = k;
    return this.announce(now, true).map((x) => ({ ...x, mode: "interrupt" as const }));
  }

  /** 이 단계를 건너뛴다(결과에 건너뜀으로 남김) */
  skip(now: number): Say[] {
    const s = this.step;
    if (!s) return [];
    this.result(s.maneuver, now).skipped = true;
    return this.advance(now, "interrupt");
  }

  private advance(now: number, mode: SpeakMode = "next"): Say[] {
    const prev = this.step;
    this.i++;
    if (prev) {
      const r = this.result(prev.maneuver, now);
      r.seconds = Math.round(now - r.start);
    }
    if (this.i >= this.steps.length) {
      this.finished = true;
      return [
        {
          text: "가이드 비행을 마쳤습니다. 수고했습니다. 아래에서 기동별 결과를 확인하세요.",
          mode: "queue",
          keep: true,
        },
      ];
    }
    const out = this.announce(now, true);
    return mode === "next" ? out : out.map((x) => ({ ...x, mode }));
  }

  /** 상태가 바뀔 때마다(약 10Hz) 부른다. 할 말을 돌려준다. `quiet`: 지금 아무 말도 하고 있지 않은지(교정은 조용할 때만) */
  update(L: LiveState, now: number, quiet = true): Say[] {
    const s = this.step;
    if (!s || this.finished) {
      this.lastView = { ...this.emptyView(), done: true };
      return [];
    }
    const say: Say[] = [];
    const d = deviation(s, L);
    const status = statusOf(d);
    const r = this.result(s.maneuver, now);
    const scoredPhase = !L.onGround && s.kind !== "climb" && s.kind !== "land" && s.kind !== "arm";
    if (scoredPhase && now - this.enteredAt > 1.5) {
      r.maxEh = Math.max(r.maxEh, d.eh);
      r.maxEv = Math.max(r.maxEv, Math.abs(d.ev));
    }
    // 원주비행: 중심에서 본 방위가 돈 각을 모은다
    if (s.kind === "arc") {
      const a = (s.seg.path as { Arc: { center: [number, number]; phi0_deg: number; phi1_deg: number } }).Arc;
      const phi = (Math.atan2(L.x - a.center[0], L.y - a.center[1]) * 180) / Math.PI;
      if (this.lastPhi !== null) this.arcTurned += wrapDeg(phi - this.lastPhi) * Math.sign(a.phi1_deg - a.phi0_deg);
      this.lastPhi = phi;
    }

    // 정지비행: 허용 범위 안에서 이어서 버틴 시간을 센다
    let held = 0;
    if (s.kind === "hold") {
      const ok = status !== "bad" && !L.onGround;
      if (ok) {
        if (this.holdStart < 0) {
          this.holdStart = now;
          if (!this.everInTol && this.detail === "full")
            say.push({ text: "좋습니다. 그대로 유지하세요.", mode: "idle" });
          this.everInTol = true;
        }
        held = now - this.holdStart;
        const sec = Math.min(Math.floor(held), s.holdS);
        if (sec > this.counted && this.detail !== "calls" && sec <= KO_COUNT.length)
          say.push({ text: KO_COUNT[sec - 1], mode: "count" });
        this.counted = Math.max(this.counted, sec);
        if (held >= s.holdS) {
          r.holds++;
          if (!r.failedHold) r.holdsFirstTry++;
          r.failedHold = false;
          this.lastView = this.view(s, d, status, held);
          return [...say, ...this.advance(now)];
        }
      } else if (this.holdStart >= 0) {
        // 범위를 벗어남: 처음부터 다시 센다
        if (this.counted >= 1) {
          r.failedHold = true;
          if (this.detail !== "calls") say.push({ text: "범위를 벗어났습니다. 다시 하나부터.", mode: "next" });
        }
        this.holdStart = -1;
        this.counted = 0;
      }
    } else if (reached(s, L, d, this.arcTurned) && now - this.enteredAt > 0.3) {
      this.lastView = this.view(s, d, status, 0);
      return [...say, ...this.advance(now)];
    }

    // 교정 안내: 벗어난 상태가 잠깐 이어지고, 앞 안내와 간격이 있을 때만
    if (this.detail !== "calls") {
      const c = correction(s, L, d, this.mode, this.keyboard);
      if (!c) {
        this.pendingKey = "";
        this.hint = "";
      } else {
        if (c.key !== this.pendingKey) {
          this.pendingKey = c.key;
          this.pendingSince = now;
          this.hint = "";
        }
        const persisted = now - this.pendingSince >= PERSIST_S;
        // 화면에는 바로 보여 주고, 말은 안내를 다 읽은 뒤 조용할 때 한다(말하지 못했으면 간격을 세지 않는다)
        if (persisted) this.hint = c.how ? `${c.text} — ${c.how}` : c.text;
        const ready =
          persisted &&
          quiet &&
          now - this.lastSaidAt >= GAP_S &&
          (c.key !== this.lastKey || now - this.lastKeyAt >= SAME_S);
        if (ready) {
          const text = this.detail === "full" && c.how ? `${c.text} ${c.how}.` : c.text;
          say.push({ text, mode: "next" });
          this.lastSaidAt = now;
          this.lastKey = c.key;
          this.lastKeyAt = now;
          r.corrections++;
        }
      }
    }
    this.lastView = this.view(s, d, status, held);
    return say;
  }

  private view(s: GuideStep, d: Deviation, status: Status, held: number): GuideView {
    const t = stepText(s, this.mode, this.keyboard, this.i === this.steps.length - 1);
    return {
      step: s,
      index: this.i,
      total: this.steps.length,
      what: t.what,
      how: t.how,
      status,
      dev: d,
      held,
      hint: this.hint,
      done: this.finished,
    };
  }

  get current(): GuideView {
    // 마지막 단계를 마치는 순간에도 끝난 화면(결과)으로
    return this.finished
      ? { ...this.lastView, step: null, index: this.steps.length, done: true, hint: "" }
      : this.lastView;
  }

  /** 기동별 결과(지나간 기동만) */
  summary(): ManeuverResult[] {
    return [...this.results.values()].map(({ start, failedHold, ...r }) => {
      void start;
      void failedHold;
      return r;
    });
  }
}
