// 가이드 비행 한 번의 진행 상태: 지금 단계, 정지비행 시간, 원주비행 진행 각, 교정 안내 간격, 기동별 결과.
import { KO_COUNT, type SpeakMode } from "../curriculum/curriculum";
import type { StickMode } from "../input/input";
import type { ExamVariant } from "../sim/variant";
import {
  callMatches,
  correction,
  deviation,
  maneuverIntro,
  maneuverName,
  reached,
  statusOf,
  STICK_CHECK_START,
  stickCheckStep,
  stepText,
  windAdvice,
  wrapDeg,
  type Deviation,
  type Detail,
  type GuideStep,
  type LiveState,
  type ManeuverResult,
  type Status,
  type StickCheckProgress,
} from "./guide";

export interface Say {
  text: string;
  mode: SpeakMode;
  keep?: boolean;
  /** 같은 묶음의 새 말이 오면 아직 못 한 앞 말을 버린다 */
  group?: string;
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
  /** 잘하고 있어 조작법 설명을 줄인 상태 */
  reduced: boolean;
  /** 이 단계의 구호를 알아들었는지(구호 듣기를 켰을 때) */
  callHeard: boolean;
  /** 자세모드 바람 대응 안내(바람이 약하거나 GPS 모드면 빈 글) */
  wind: string;
  /** 조종면 점검 단계: 스틱을 양쪽으로 움직였는지·가운데로 놓았는지(다른 단계면 없음) */
  stick?: StickCheckProgress;
}

/** 안내를 줄이는 조건: 교정 없이 연달아 마친 단계 수 */
const CLEAN_TO_REDUCE = 3;
/** 바람 안내를 다시 할 때까지(s) */
const WIND_AGAIN_S = 25;

export interface GuideOptions {
  /** 잘하면 조작법 설명을 줄이고, 다시 흔들리면 되돌린다(안내 수준 "자세히"일 때) */
  adaptive?: boolean;
  /** 구호를 마이크로 듣고 확인한다 */
  listenCalls?: boolean;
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
  /** 지난번에 시동이 켜져 있었는지(꺼진 순간을 알아채려고) */
  private wasArmed = false;
  private lastView: GuideView;
  private results = new Map<string, ManeuverResult & { start: number; failedHold: boolean }>();
  finished = false;
  /** 교정 없이 연달아 마친 단계 수, 이 단계에서 받은 교정·정지 실패 */
  private cleanStreak = 0;
  private stepCorrections = 0;
  private stepFailedHold = false;
  /** 이 단계에서 잠깐이 아니라 이어서 벗어난 적이 있는지(말로 고쳐 주지 못했어도) */
  private stepOff = false;
  /** 잘하고 있어 조작법 설명을 줄였는지 */
  reduced = false;
  private callHeard = false;
  /** 조종면 점검 단계의 진행 */
  private stick: StickCheckProgress = STICK_CHECK_START;
  private lastL: LiveState | null = null;
  private lastWindAt = -1e9;
  readonly adaptive: boolean;
  readonly listenCalls: boolean;

  constructor(
    readonly steps: GuideStep[],
    public detail: Detail,
    readonly variant: ExamVariant,
    public mode: StickMode,
    public keyboard: boolean,
    opts: GuideOptions = {},
  ) {
    this.adaptive = opts.adaptive ?? true;
    this.listenCalls = opts.listenCalls ?? false;
    this.lastView = this.emptyView();
  }

  /** 지금 실제로 쓰는 안내 수준(잘하고 있으면 "자세히"를 "간단히"로) */
  get effectiveDetail(): Detail {
    return this.detail === "full" && this.reduced ? "short" : this.detail;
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
      reduced: this.reduced,
      callHeard: false,
      wind: "",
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
    this.pendingKey = "";
    this.stepCorrections = 0;
    this.stepOff = false;
    this.stepFailedHold = false;
    this.callHeard = false;
    this.stick = STICK_CHECK_START;
    const r = this.result(s.maneuver, now);
    if (this.listenCalls && s.call) {
      r.calls ??= [0, 0];
      r.calls[1]++;
    }
    const t = stepText(s, this.mode, this.keyboard, this.i === this.steps.length - 1);
    const detail = this.effectiveDetail;
    // 구호 듣기를 켜면 구호는 학생이 외치도록 읽어 주지 않는다(스피커 소리를 학생 구호로 잘못 듣지 않게)
    const call = s.call && !this.listenCalls ? `구호: ${s.call}.` : s.call ? "구호를 외치세요." : "";
    // 단계 안내는 한 묶음: 학생이 먼저 다음 단계로 가면 지난 단계의 남은 설명은 버리고 지금 단계를 말한다
    if (detail === "calls")
      return s.call && !this.listenCalls ? [{ text: s.call, mode: "next", keep: true, group: "step" }] : [];
    // 기동 소개: 이름만 먼저 짧게("다음은 비상조작."), 긴 설명은 할 일 뒤에(학생이 먼저 해내면 버려진다)
    const full = withIntro && s.first ? maneuverIntro(s.maneuver, this.variant) : "";
    const colon = full.indexOf(":");
    const head = full ? `다음은 ${colon > 0 ? full.slice(0, colon) : full}.` : "";
    const about = full && colon > 0 && detail === "full" ? full.slice(colon + 1).trim() : "";
    const how = t.how ? (/[.!?]$/.test(t.how) ? t.how : `${t.how}.`) : "";
    // 정지·상승·기수 돌리기처럼 바람에 밀리기 쉬운 단계에 들어가면 바람 버티는 법(25초에 한 번)
    const w =
      this.lastL && (s.kind === "hold" || s.kind === "climb" || s.first) && now - this.lastWindAt >= WIND_AGAIN_S
        ? windAdvice(this.lastL, this.mode, this.keyboard)
        : null;
    if (w) this.lastWindAt = now;
    const wind = w ? (detail === "full" && w.how ? `${w.text} ${w.how}.` : w.text) : "";
    // 구호는 동작보다 먼저(시험관은 외친 뒤 움직이기를 본다), 할 일과 조작법, 그다음 기동 설명·바람
    const main = detail === "full" ? `${head} ${call} ${t.what} ${how}` : `${head} ${call} ${t.what}`;
    const tail = `${about} ${wind}`.trim();
    const norm = (x: string) => x.replace(/\s+/g, " ").trim();
    return [
      { text: norm(main), mode: "next", keep: true, group: "step" },
      // 설명은 할 일 뒤에 이어서(앞 문장을 지우지 않게 queue), 다음 단계 안내가 오면 함께 버려진다(group step-…)
      ...(tail ? [{ text: norm(tail), mode: "queue" as const, keep: true, group: "step-tail" }] : []),
    ];
  }

  start(now: number): Say[] {
    return this.announce(now, true);
  }

  /** 지금 단계를 다시 듣기 */
  repeat(now: number): Say[] {
    return this.announce(now, true).map((x, k) => (k === 0 ? { ...x, mode: "interrupt" as const } : x));
  }

  /** 이 기동을 처음부터 다시 */
  retryManeuver(now: number): Say[] {
    const s = this.step;
    if (!s) return [];
    let k = this.i;
    while (k > 0 && this.steps[k - 1].maneuver === s.maneuver) k--;
    this.i = k;
    return this.announce(now, true).map((x, k) => (k === 0 ? { ...x, mode: "interrupt" as const } : x));
  }

  /** 이 단계를 건너뛴다(결과에 건너뜀으로 남김) */
  skip(now: number): Say[] {
    const s = this.step;
    if (!s) return [];
    this.result(s.maneuver, now).skipped = true;
    this.stepCorrections = Math.max(this.stepCorrections, 1); // 건너뛴 단계는 잘한 것으로 세지 않는다
    return this.advance(now, "interrupt");
  }

  /** 단계를 마칠 때: 교정 없이 잘했는지 세어 안내를 줄이거나 되돌린다 */
  private judgeStep(prev: GuideStep): Say[] {
    if (!this.adaptive || this.detail !== "full" || prev.kind === "arm" || prev.kind === "ground") return [];
    const clean = this.stepCorrections === 0 && !this.stepFailedHold && !this.stepOff;
    if (clean) {
      this.cleanStreak++;
      if (!this.reduced && this.cleanStreak >= CLEAN_TO_REDUCE) {
        this.reduced = true;
        return [{ text: "잘하고 있습니다. 이제 조작법 설명은 줄이겠습니다.", mode: "next", keep: true }];
      }
      return [];
    }
    this.cleanStreak = 0;
    if (this.reduced && (this.stepCorrections >= 2 || this.stepFailedHold)) {
      this.reduced = false;
      return [{ text: "조작법을 다시 자세히 알려 드리겠습니다.", mode: "next", keep: true }];
    }
    return [];
  }

  /** 들은 말(음성 인식 결과)이 지금 단계의 구호인지 본다. 맞으면 칭찬 한마디 */
  hearCall(text: string, now: number): Say[] {
    const s = this.step;
    if (!this.listenCalls || !s?.call || this.callHeard || this.finished) return [];
    if (!callMatches(s.call, text)) return [];
    this.callHeard = true;
    const r = this.result(s.maneuver, now);
    if (r.calls) r.calls[0]++;
    this.lastView = { ...this.lastView, callHeard: true };
    return [{ text: "구호 좋습니다.", mode: "idle" }];
  }

  private advance(now: number, mode: SpeakMode = "next"): Say[] {
    const prev = this.step;
    this.i++;
    const judged = prev ? this.judgeStep(prev) : [];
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
    const out = [...judged, ...this.announce(now, true)];
    // 첫 말만 끊고 들어가고, 뒤따르는 설명은 차례대로
    return mode === "next" ? out : out.map((x, k) => (k === 0 || x.mode === "next" ? { ...x, mode } : x));
  }

  /** 상태가 바뀔 때마다(약 10Hz) 부른다. 할 말을 돌려준다. `quiet`: 지금 아무 말도 하고 있지 않은지(교정은 조용할 때만) */
  update(L: LiveState, now: number, quiet = true): Say[] {
    const s = this.step;
    if (!s || this.finished) {
      this.lastView = { ...this.emptyView(), done: true };
      return [];
    }
    const say: Say[] = [];
    this.lastL = L;
    // 이륙하지 않고 15초가 지나 시동이 저절로 꺼짐(또는 학생이 껐음): 이 기동의 시동 단계로 되돌린다
    if (L.onGround && !L.armed && this.wasArmed && s.kind !== "arm" && s.kind !== "ground" && s.kind !== "land") {
      this.wasArmed = false;
      let k = this.i;
      while (k > 0 && this.steps[k].kind !== "arm" && this.steps[k - 1].maneuver === s.maneuver) k--;
      if (this.steps[k].kind === "arm") this.i = k;
      const back = this.announce(now, false);
      this.lastView = this.view(this.step!, deviation(this.step!, L), "ok", 0);
      return [
        {
          // 하던 안내(바람 등)를 끊지 않고 이어서 말한다
          text: "시동이 꺼졌습니다. 시동을 걸면 바로 이륙하세요. 15초 안에 뜨지 않으면 저절로 꺼집니다.",
          mode: "queue",
        },
        ...back.map((x) => ({ ...x, mode: "queue" as const })),
      ];
    }
    this.wasArmed = L.armed;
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
          const out = this.advance(now);
          this.viewNext(L);
          return [...say, ...out];
        }
      } else if (this.holdStart >= 0) {
        // 범위를 벗어남: 처음부터 다시 센다
        if (this.counted >= 1) {
          r.failedHold = true;
          this.stepFailedHold = true;
          if (this.detail !== "calls") say.push({ text: "범위를 벗어났습니다. 다시 하나부터 셉니다.", mode: "next" });
        }
        this.holdStart = -1;
        this.counted = 0;
      }
    } else if (s.kind === "stick") {
      // 조종면 점검: 그 스틱을 실제로 양쪽으로 움직였다가 가운데로 놓아야 넘어간다(그다음 단계에서 "○○ 이상 무")
      this.stick = stickCheckStep(this.stick, L.sticks?.[s.axis ?? "roll"] ?? 0);
      if (this.stick.done && !L.onGround && now - this.enteredAt > 0.3) {
        const out = this.advance(now);
        this.viewNext(L);
        return [...say, ...out];
      }
    } else if (reached(s, L, d, this.arcTurned) && now - this.enteredAt > 0.3) {
      const out = this.advance(now);
      this.viewNext(L);
      return [...say, ...out];
    }

    // 교정 안내: 벗어난 상태가 잠깐 이어지고, 앞 안내와 간격이 있을 때만
    if (this.detail !== "calls") {
      const c = correction(s, L, d, this.mode, this.keyboard);
      if (!c) {
        this.pendingKey = "";
        this.hint = "";
      } else {
        if (c.key !== this.pendingKey) {
          // 높이와 자리가 비슷하게 벗어나면 고칠 것이 번갈아 바뀐다: 이미 벗어나 있던 시간은 이어서 센다
          if (!this.pendingKey) this.pendingSince = now;
          this.pendingKey = c.key;
        }
        const persisted = now - this.pendingSince >= PERSIST_S;
        // 화면에는 바로 보여 주고, 말은 안내를 다 읽은 뒤 조용할 때 한다(말하지 못했으면 간격을 세지 않는다)
        if (persisted) this.stepOff = true;
        if (persisted) this.hint = c.how ? `${c.text} — ${c.how}` : c.text;
        const ready =
          persisted &&
          quiet &&
          now - this.lastSaidAt >= GAP_S &&
          (c.key !== this.lastKey || now - this.lastKeyAt >= SAME_S);
        if (ready) {
          const text = this.effectiveDetail === "full" && c.how ? `${c.text} ${c.how}.` : c.text;
          say.push({ text, mode: "next" });
          this.lastSaidAt = now;
          this.lastKey = c.key;
          this.lastKeyAt = now;
          r.corrections++;
          this.stepCorrections++;
        }
      }
    }
    this.lastView = this.view(s, d, status, held);
    return say;
  }

  /** 단계를 넘긴 바로 그때 화면도 새 단계로(말과 화면이 어긋나지 않게) */
  private viewNext(L: LiveState) {
    const n = this.step;
    if (n && !this.finished) this.lastView = this.view(n, deviation(n, L), "ok", 0);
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
      reduced: this.reduced,
      callHeard: this.callHeard,
      wind: this.lastL ? (windAdvice(this.lastL, this.mode, this.keyboard)?.text ?? "") : "",
      ...(s.kind === "stick" ? { stick: this.stick } : {}),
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
