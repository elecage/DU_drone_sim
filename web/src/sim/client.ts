import type { FromWorker, Sticks, ToWorker, WindSetting } from "./protocol";

type Msg<T extends FromWorker["type"]> = Extract<FromWorker, { type: T }>;

export class SimClient {
  private worker: Worker;
  latest: Float64Array | null = null;
  onReady?: (info: Msg<"ready">) => void;
  onError?: (message: string) => void;
  onRecording?: (on: boolean) => void;
  onRecorded?: (r: Msg<"recorded">) => void;
  onDemo?: (on: boolean) => void;

  constructor() {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      const m = ev.data;
      if (m.type === "state") this.latest = m.state;
      else if (m.type === "ready") this.onReady?.(m);
      else if (m.type === "error") this.onError?.(m.message);
      else if (m.type === "recording") this.onRecording?.(m.on);
      else if (m.type === "recorded") this.onRecorded?.(m);
      else if (m.type === "demo") this.onDemo?.(m.on);
    };
  }

  private send(m: ToWorker) {
    this.worker.postMessage(m);
  }

  init(airframeUrl: string, rulesJson: string, start: [number, number], headingDeg = 0) {
    this.send({ type: "init", airframeUrl, rulesJson, start, headingDeg });
  }
  setWind(wind: WindSetting) {
    this.send({ type: "wind", wind });
  }
  gpsSignal(on: boolean) {
    this.send({ type: "gpsSignal", on });
  }
  rtk(on: boolean) {
    this.send({ type: "rtk", on });
  }
  rth(on: boolean) {
    this.send({ type: "rth", on });
  }
  demo(on: boolean) {
    this.send({ type: "demo", on });
  }
  setSticks(sticks: Sticks) {
    this.send({ type: "sticks", sticks });
  }
  setGps(gps: boolean) {
    this.send({ type: "mode", gps });
  }
  reset(start: [number, number], headingDeg = 0) {
    this.send({ type: "reset", start, headingDeg });
  }
  record(on: boolean) {
    this.send({ type: "record", on });
  }
  dispose() {
    this.worker.terminate();
  }
}
