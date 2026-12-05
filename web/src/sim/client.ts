import type { FromWorker, Sticks, ToWorker } from "./protocol";

export class SimClient {
  private worker: Worker;
  latest: Float64Array | null = null;
  onReady?: (info: { airframeName: string; provisional: boolean }) => void;
  onError?: (message: string) => void;

  constructor() {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      const m = ev.data;
      if (m.type === "state") this.latest = m.state;
      else if (m.type === "ready") this.onReady?.(m);
      else if (m.type === "error") this.onError?.(m.message);
    };
  }

  private send(m: ToWorker) {
    this.worker.postMessage(m);
  }

  init(airframeUrl: string, start: [number, number], headingDeg = 0) {
    this.send({ type: "init", airframeUrl, start, headingDeg });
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
  dispose() {
    this.worker.terminate();
  }
}
