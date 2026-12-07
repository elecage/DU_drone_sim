// 구호 듣기: 브라우저 음성 인식(Web Speech API, 한국어)으로 학생이 외친 구호를 받아 적는다.
// 지원하는 브라우저(크롬·엣지 등)에서만, 마이크 허락을 받은 뒤 동작한다. 인식은 브라우저가 처리한다
// (크롬은 음성을 구글 서버로 보내 인식한다).

interface RecResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecEvent {
  resultIndex: number;
  results: ArrayLike<RecResult>;
}
interface Rec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecEvent) => void) | null;
  onspeechstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type RecCtor = new () => Rec;

const Ctor = (): RecCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const listenSupported = () => !!Ctor();

export type ListenState = "on" | "off" | "denied" | "error";

/**
 * 계속 들으며 문장이 끝날 때마다 `onText(글, 말을 시작한 시각 ms)`를 부른다. 끊기면 다시 시작한다.
 * 말을 시작한 시각으로 스피커에서 나온 안내 음성을 학생 구호로 잘못 듣는 것을 거른다(App에서).
 */
export class CallListener {
  private rec: Rec | null = null;
  private active = false;
  private speechAt = 0;

  constructor(
    private onText: (text: string, startedAt: number) => void,
    private onState: (s: ListenState) => void,
  ) {}

  start() {
    const C = Ctor();
    if (!C || this.active) return;
    this.active = true;
    const r = new C();
    r.lang = "ko-KR";
    r.continuous = true;
    r.interimResults = false;
    r.onspeechstart = () => (this.speechAt = performance.now());
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        if (x.isFinal) this.onText(x[0].transcript, this.speechAt || performance.now());
      }
      this.speechAt = 0;
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.active = false;
        this.onState("denied");
      } else if (e.error !== "no-speech" && e.error !== "aborted") this.onState("error");
    };
    r.onend = () => {
      // 조용하면 브라우저가 스스로 끝낸다: 듣는 중이면 다시 시작
      if (this.active) {
        try {
          r.start();
        } catch {
          this.active = false;
          this.onState("off");
        }
      } else this.onState("off");
    };
    this.rec = r;
    try {
      r.start();
      this.onState("on");
    } catch {
      this.active = false;
      this.onState("error");
    }
  }

  stop() {
    this.active = false;
    this.rec?.stop();
    this.rec = null;
  }
}
