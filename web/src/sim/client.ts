import type { Analysis, FlightSummary, FromWorker, Sticks, ToWorker, WindSetting } from "./protocol";

type Msg<T extends FromWorker["type"]> = Extract<FromWorker, { type: T }>;

export class SimClient {
  private worker: Worker;
  latest: Float64Array | null = null;
  /** 방제 교육 중이면 살포 상태(칸 순서는 SPRAY), 아니면 null */
  latestSpray: Float64Array | null = null;
  /** FPV 코스 기록(FPV 칸 순서), FPV가 아니면 null */
  latestFpv: Float64Array | null = null;
  /** 수색 상태(SEARCH 칸 순서), 수색이 아니면 null */
  latestSearch: Float64Array | null = null;
  onSearchReport?: (result: number) => void;
  onSearchDrop?: (d: import("./protocol").SearchDrop | null) => void;
  /** 순찰 상태(RECON 칸 순서), 순찰이 아니면 null */
  latestRecon: Float64Array | null = null;
  /** result: 0 받음, 1 아직 관찰 못 함, 2 이미 답함 */
  onReconAnswer?: (poi: number, result: number) => void;
  onReconReport?: (result: number) => void;
  onInspectReport?: (result: number) => void;
  onInspectStats?: (stats: import("./protocol").InspectStats | null) => void;
  onReconStats?: (stats: import("./protocol").ReconStats | null) => void;
  onSearchGrid?: (g: Extract<FromWorker, { type: "searchGrid" }>) => void;
  onSearchTerrain?: (g: Extract<FromWorker, { type: "searchTerrain" }>) => void;
  onAirframe?: (m: Extract<FromWorker, { type: "airframe" }>) => void;
  onFpvLaps?: (laps: import("./protocol").FpvLaps | null) => void;
  onSprayGrid?: (g: Extract<FromWorker, { type: "sprayGrid" }>) => void;
  onReady?: (info: Msg<"ready">) => void;
  onError?: (message: string) => void;
  onRecording?: (on: boolean) => void;
  onRecorded?: (r: Msg<"recorded">) => void;
  onDamage?: (events: import("./protocol").DamageEvent[]) => void;
  onDemo?: (on: boolean, segments?: import("./protocol").CourseSegment[], refPath?: Float32Array) => void;
  private guideWaiter:
    ((g: { segments: import("../guide/guide").GuideSegment[]; refPath: Float32Array }) => void) | null = null;
  /** 코스 방향이 바뀌어 기준 경로가 새로 왔다 */
  onCourse?: (refPath: Float32Array, segments: import("./protocol").CourseSegment[]) => void;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (r: { data: Float32Array; summary: FlightSummary; analysis: Analysis }) => void;
      reject: (e: Error) => void;
    }
  >();

  constructor() {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      const m = ev.data;
      if (m.type === "state") {
        this.latest = m.state;
        this.latestSpray = m.spray ?? null;
        this.latestFpv = m.fpv ?? null;
        this.latestSearch = m.search ?? null;
        this.latestRecon = m.recon ?? null;
      } else if (m.type === "sprayGrid") this.onSprayGrid?.(m);
      else if (m.type === "airframe") this.onAirframe?.(m);
      else if (m.type === "fpvLaps") this.onFpvLaps?.(m.laps);
      else if (m.type === "searchReport") this.onSearchReport?.(m.result);
      else if (m.type === "searchDrop") this.onSearchDrop?.(m.drop);
      else if (m.type === "reconAnswer") this.onReconAnswer?.(m.poi, m.result);
      else if (m.type === "reconReport") this.onReconReport?.(m.result);
      else if (m.type === "buildAssessed") {
        this.buildWaiters.get(m.id)?.resolve(m.json);
        this.buildWaiters.delete(m.id);
      } else if (m.type === "inspectReport") this.onInspectReport?.(m.result);
      else if (m.type === "inspectStats") this.onInspectStats?.(m.stats);
      else if (m.type === "reconStats") this.onReconStats?.(m.stats);
      else if (m.type === "searchGrid") this.onSearchGrid?.(m);
      else if (m.type === "searchTerrain") this.onSearchTerrain?.(m);
      else if (m.type === "ready") this.onReady?.(m);
      else if (m.type === "error") {
        // 분석 중 오류면 기다리던 요청을 끝낸다
        for (const p of this.pending.values()) p.reject(new Error(m.message));
        this.pending.clear();
        for (const p of this.buildWaiters.values()) p.reject(new Error(m.message));
        this.buildWaiters.clear();
        this.onError?.(m.message);
      } else if (m.type === "recording") this.onRecording?.(m.on);
      else if (m.type === "recorded") this.onRecorded?.(m);
      else if (m.type === "damage") this.onDamage?.(m.events);
      else if (m.type === "demo") this.onDemo?.(m.on, m.segments, m.refPath);
      else if (m.type === "course") this.onCourse?.(m.refPath, m.segments);
      else if (m.type === "guide") {
        this.guideWaiter?.({ segments: m.segments, refPath: m.refPath });
        this.guideWaiter = null;
      } else if (m.type === "analyzed") {
        this.pending.get(m.id)?.resolve(m);
        this.pending.delete(m.id);
      }
    };
  }

  private send(m: ToWorker) {
    this.worker.postMessage(m);
  }

  init(
    airframeUrl: string,
    rulesJson: string,
    start: [number, number],
    headingDeg: number,
    variant: import("./variant").ExamVariant,
  ) {
    this.send({ type: "init", airframeUrl, rulesJson, start, headingDeg, variant });
  }
  // ── 방제 교육 ──
  sprayOn(mapJson: string, sprayRulesJson: string, start: [number, number]) {
    this.send({ type: "spray", on: true, mapJson, sprayRulesJson, start });
  }
  sprayOff(start: [number, number]) {
    this.latestSpray = null;
    this.send({ type: "spray", on: false, start });
  }
  sprayFill(liters: number) {
    this.send({ type: "sprayFill", liters });
  }
  /** 방제 배터리를 이 남은 양(%)으로(교체 100) */
  sprayBattery(pct: number) {
    this.send({ type: "sprayBattery", pct });
  }
  spraySwitch(on: boolean) {
    this.send({ type: "spraySwitch", on });
  }
  sprayFlow(lpm: number) {
    this.send({ type: "sprayFlow", lpm });
  }
  /** 속도 연동 유량 켜기·끄기(유량을 정한 계획 속도와 함께) */
  sprayLink(on: boolean, planSpeed: number) {
    this.send({ type: "sprayLink", on, planSpeed });
  }
  /** 탱크 약액을 이 양으로(비우기·일부만 채우기) */
  sprayLiquid(liters: number) {
    this.send({ type: "sprayLiquid", liters });
  }
  /** 기체를 바꾼다(airframes/*.json 주소, 또는 조립한 기체의 JSON). 끝나면 onAirframe */
  setAirframe(url: string, json?: string) {
    this.send({ type: "airframe", url, json });
  }
  /** 드론 조립: 부품 조합 판정(JSON 문자열로 돌려준다) */
  assessBuild(catalog: string, spec: string, template: string): Promise<string> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.buildWaiters.set(id, { resolve, reject });
      this.send({ type: "assessBuild", id, catalog, spec, template });
    });
  }
  /** PID 조정: 롤 스텝 응답(JSON 문자열) */
  pidStep(airframe: string): Promise<string> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.buildWaiters.set(id, { resolve, reject });
      this.send({ type: "pidStep", id, airframe });
    });
  }
  private buildWaiters = new Map<number, { resolve: (json: string) => void; reject: (e: Error) => void }>();
  acro(on: boolean) {
    this.send({ type: "acro", on });
  }
  /** 키보드 보조(FPV 앵글 모드에서 스로틀 가운데 = 고도 유지). 바뀔 때만 보낸다 */
  private altAssist: boolean | null = null;
  setAltAssist(on: boolean) {
    if (this.altAssist === on) return;
    this.altAssist = on;
    this.send({ type: "altAssist", on });
  }
  /** 게임패드 스로틀(가운데로 돌아옴): FPV에서 스로틀 가운데 = 제자리 추력. 바뀔 때만 보낸다 */
  private centeredThrottle: boolean | null = null;
  setCenteredThrottle(on: boolean) {
    if (this.centeredThrottle === on) return;
    this.centeredThrottle = on;
    this.send({ type: "centeredThrottle", on });
  }
  fpvOn(courseJson: string, start: [number, number], headingDeg = 0) {
    this.send({ type: "fpv", on: true, courseJson, start, headingDeg });
  }
  fpvOff(start: [number, number]) {
    this.latestFpv = null;
    this.send({ type: "fpv", on: false, start });
  }
  reconOn(mapJson: string, start: [number, number]) {
    this.send({ type: "recon", on: true, mapJson, start });
  }
  reconOff(start: [number, number]) {
    this.latestRecon = null;
    this.send({ type: "recon", on: false, start });
  }
  reconCamera(pitch: number, zoom: number, thermal = false) {
    this.send({ type: "reconCamera", pitch, zoom, thermal });
  }
  reconNight(on: boolean) {
    this.send({ type: "reconNight", on });
  }
  /** 선회(오빗) 켜기·끄기 */
  orbit(on: boolean, x = 0, y = 0) {
    this.send({ type: "orbit", on, x, y });
  }
  reconAnswer(poi: number, q: number, choice: number) {
    this.send({ type: "reconAnswer", poi, q, choice });
  }
  reconStats() {
    this.send({ type: "reconStats" });
  }
  /** 수색·구조 켜기(seed로 대상 자리를 고른다) */
  /** 수색 켜기: seed로 실종자 자리·자세, terrainSeed(0이 아니면)로 무작위 지형 */
  searchOn(mapJson: string, seed: number, start: [number, number], terrainSeed = 0) {
    this.send({ type: "search", on: true, mapJson, seed, start, terrainSeed });
  }
  searchOff(start: [number, number]) {
    this.latestSearch = null;
    this.send({ type: "search", on: false, start });
  }
  searchCamera(pitch: number, zoom: number, thermal = false) {
    this.send({ type: "searchCamera", pitch, zoom, thermal });
  }
  /** 수색 환경(밤·안개·비·탐조등) */
  searchEnv(e: { night: boolean; fog: number; rain: number; spotlight: boolean }) {
    this.send({ type: "searchEnv", ...e });
  }
  /** 수색 지형(onSearchTerrain으로 온다) */
  searchTerrain() {
    this.send({ type: "searchTerrain" });
  }
  /** 발견 보고(onSearchReport로 결과) */
  /** 순찰 발견 보고(짐벌 조준점) */
  /** 시설물 점검 켜기(지도 JSON, 결함 고르는 seed)·끄기 */
  inspectOn(mapJson: string, seed: number, start: [number, number]) {
    this.send({ type: "inspect", on: true, mapJson, seed, start });
  }
  inspectOff(start: [number, number]) {
    this.send({ type: "inspect", on: false, start });
  }
  inspectCamera(pitch: number, zoom: number) {
    this.send({ type: "inspectCamera", pitch, zoom });
  }
  inspectReport() {
    this.send({ type: "inspectReport" });
  }
  inspectAnswer(k: number, q: number, choice: number) {
    this.send({ type: "inspectAnswer", k, q, choice });
  }
  /** 출발점에 내려 시동을 끈 채로 배터리 교체(점검) */
  inspectSwapBattery() {
    this.send({ type: "inspectSwapBattery" });
  }
  inspectStats() {
    this.send({ type: "inspectStats" });
  }
  reconReport() {
    this.send({ type: "reconReport" });
  }
  /** 구조 물품 투하(P) */
  searchDrop() {
    this.send({ type: "searchDrop" });
  }
  searchReport() {
    this.send({ type: "searchReport" });
  }
  /** 본 칸 격자·결과(onSearchGrid로 온다) */
  searchGrid() {
    this.send({ type: "searchGrid" });
  }
  /** FPV 코스 전체 데모(자동 조종, laps바퀴, speed m/s) */
  /** FPV 코스 데모: racing이면 게이트를 매끄럽게 이은 레이싱 선(멈추지 않음) */
  fpvDemo(courseJson: string, laps: number, speed: number, racing = false) {
    this.send({ type: "fpvDemo", courseJson, laps, speed, racing });
  }
  /** 랩 기록을 요청한다(onFpvLaps로 온다) */
  fpvLaps() {
    this.send({ type: "fpvLaps" });
  }
  sprayClear() {
    this.send({ type: "sprayClear" });
  }
  /** 살포량 격자·결과를 요청한다(onSprayGrid로 온다) */
  sprayGrid() {
    this.send({ type: "sprayGrid" });
  }
  /** 가이드 비행 코스(기동 id, 빈 문자열이면 전체) */
  guideCourse(
    maneuver: string,
    variant: import("./variant").ExamVariant,
  ): Promise<{ segments: import("../guide/guide").GuideSegment[]; refPath: Float32Array }> {
    return new Promise((resolve) => {
      this.guideWaiter = resolve;
      this.send({ type: "guide", maneuver, variant });
    });
  }
  /** 코스 방향(삼각·원주·비상착륙장)을 바꾼다 */
  setVariant(variant: import("./variant").ExamVariant) {
    this.send({ type: "course", variant });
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
  /** 커리큘럼 회차 데모(데모 동작 배열 JSON) */
  /** 방제 자동 비행(A-B·필지 자동 경로) 시작 */
  autoStart(opsJson: string) {
    this.send({ type: "autoStart", opsJson });
  }
  /** 자동 비행 일시정지·재개 */
  autoPause(on: boolean) {
    this.send({ type: "autoPause", on });
  }
  lessonDemo(opsJson: string) {
    this.send({ type: "lessonDemo", opsJson });
  }
  setSticks(sticks: Sticks) {
    this.send({ type: "sticks", sticks });
  }
  setGps(gps: boolean) {
    this.send({ type: "mode", gps });
  }
  /** 시동 켜기·끄기(지상에서만 받아들여진다) */
  arm(on: boolean) {
    this.send({ type: "arm", on });
  }
  /** 마지막으로 처음 자리로 되돌린 때(performance.now): 되돌려 꺼진 시동을 "자동 꺼짐"으로 알리지 않게 */
  lastResetAt = -Infinity;
  reset(start: [number, number], headingDeg = 0) {
    this.lastResetAt = performance.now();
    this.send({ type: "reset", start, headingDeg });
  }
  /** 물리 계산 멈춤(리플레이 중) */
  pause(paused: boolean) {
    this.send({ type: "pause", paused });
  }
  record(on: boolean) {
    this.send({ type: "record", on });
  }
  /** 저장된 기록을 비교·채점한다(배열은 Worker로 넘어갔다가 돌아온다) */
  analyze(
    data: Float32Array,
    variant?: import("./variant").ExamVariant,
  ): Promise<{ data: Float32Array; summary: FlightSummary; analysis: Analysis }> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ type: "analyze", id, data, variant } satisfies ToWorker, [data.buffer]);
    });
  }
  dispose() {
    this.worker.terminate();
  }
}
