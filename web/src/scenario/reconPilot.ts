// 정찰 데모 조종사: 정해진 대본이 아니라 '지금 짐벌 카메라에 실제로 보이는 것'으로 판단해 난다.
//  - 경찰서 옥상에서 이륙 → 순찰 경로점(교차로 상공 관찰 지점)마다 가서 네 갈래 길을 차례로 내려다본다.
//  - 순찰·관찰 중에 카메라가 알아볼 수 있는(화면 안·식별 거리 안·건물에 가리지 않은) 상황이 생기면 그 자리에서 멈추고,
//    기수·짐벌·줌을 맞춰 조준점을 올린 뒤 발견 보고(F) → 보고 카드의 문항에 모두 답한 다음에야 순찰을 이어 간다.
//  - 보이지 않는 상황은 보고하지 않는다(야간에 열화상을 끄면 식별 거리가 반으로 줄어 더 가까이 가야 보인다).
//  - 순찰을 마치면(또는 배터리가 귀환 기준에 가까우면) 출발점 상공으로 돌아와 옥상 이착륙장에 내려앉는다.
// 비행은 시뮬레이터의 자동 비행(지금 자리에서 리셋 없이 동작 목록)을 짧은 구간(다리)으로 나눠 맡긴다.
// 다리 끝에는 오래 정지비행하는 대기 구간을 붙여 두어, 다음 다리를 정하는 동안 데모가 끝나지 않게 한다.
import { floorAt, pathPos, poiQuestions, type ReconMap } from "../scene/reconfield";
import type { ReconStats } from "../sim/protocol";

type Op = Record<string, unknown>;
type XYZ = [number, number, number];

/** 다리 끝 대기 구간 이름(이 구간에 들어서면 그 다리를 마친 것) */
export const RECON_PILOT_WAIT = "다음 할 일을 정하는 중";
const ZOOMS = [1, 2, 4];

export interface ReconPilotInput {
  /** 기체 위치(ENU, z = 스키드 고도), 기수(도, 북 0 시계) */
  pos: XYZ;
  heading: number;
  onGround: boolean;
  /** 자동 비행 중 지금 구간 이름(없으면 null)과 구간 목록(새 다리가 들어왔는지 알아보는 데만 쓴다) */
  seg: string | null;
  segs: unknown;
  crashed: boolean;
  stats: ReconStats | null;
  /** 열려 있는 보고 카드(상황 번호) */
  card: number | null;
  /** 임무 시간(s): 움직이는 대상 자리 */
  missionT: number;
  /** 지금 시각(s, 실시간): 답하는 사이 간격 */
  now: number;
}

export interface ReconPilotIO {
  /** 지금 자리에서 자동 비행(첫 동작 start는 조종사가 붙인다) */
  fly(ops: Op[]): void;
  answer(poi: number, q: number, choice: number): void;
  /** 화면 안내(데모 안내 창)와 음성 */
  caption(text: string, speak?: boolean): void;
  /** 데모를 마침 */
  finish(text: string): void;
}

export interface ReconPilotOptions {
  /** 상황을 찾아 보고할지(경로만 나는 회차는 false) */
  observe: boolean;
  thermal: boolean;
  /** 야간(열화상이 아니면 식별 거리 반) */
  night: boolean;
  /** 순찰할 경로점 수(앞에서부터, 없으면 모두) */
  legs?: number;
}

type State =
  | { k: "takeoff" }
  | { k: "leg"; i: number }
  | { k: "aim"; poi: number; tries: number; at: number }
  | { k: "answer"; poi: number; next: number }
  | { k: "return" }
  | { k: "done" };

export class ReconPilot {
  private st: State = { k: "takeoff" };
  /** 다리를 보냈는지, 보낸 시각, 보낼 때 화면에 있던 구간 목록(앞 다리의 대기 구간을 새 다리의 끝으로 보지 않게) */
  private sent = false;
  private sentAt = 0;
  private oldSegs: unknown = null;
  /** 보고했지만 알아볼 수 없다고 나온 상황(같은 자리에서 다시 시도하지 않게) */
  private skip = new Set<number>();
  private floor: number;
  private wps: XYZ[];
  /** 마지막으로 하던 다리(-1 = 귀환 중, null = 아직 없음) */
  private legIdx: number | null = null;

  constructor(
    private map: ReconMap,
    private io: ReconPilotIO,
    private o: ReconPilotOptions,
  ) {
    this.floor = floorAt(map.buildings, map.start[0], map.start[1]);
    this.wps = map.waypoints.slice(0, o.legs ?? map.waypoints.length) as XYZ[];
  }

  get state() {
    return this.st.k;
  }

  /** 한 번이라도 자동 비행을 보냈는지(그 뒤에 데모가 꺼지면 데모가 끝난 것) */
  get flying() {
    return this.sent;
  }

  /** a → b 직선 위(양옆 15m) 가장 높은 옥상 + 10m: 건물 사이 대각선으로 날 때 부딪히지 않는 높이 */
  private safeAlt(a: [number, number], b: [number, number]) {
    const [ax, ay] = a;
    const dx = b[0] - ax;
    const dy = b[1] - ay;
    const l2 = Math.max(1e-9, dx * dx + dy * dy);
    let top = 0;
    for (const [cx, cy, w, d, h] of this.map.buildings) {
      const u = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2));
      const qx = ax + dx * u;
      const qy = ay + dy * u;
      const ex = Math.max(0, Math.abs(qx - cx) - w / 2);
      const ey = Math.max(0, Math.abs(qy - cy) - d / 2);
      if (Math.hypot(ex, ey) < 15) top = Math.max(top, h);
    }
    return top > 0 ? Math.ceil(top + 10) : 0;
  }

  /** 식별 거리(m): 줌만큼 늘고, 야간에 열화상이 아니면 반 */
  private range(zoom: number) {
    return this.map.detect_range_m * zoom * (this.o.night && !this.o.thermal ? 0.5 : 1);
  }

  private send(inp: ReconPilotInput, ops: Op[]) {
    const [x, y, z] = inp.pos;
    this.io.fly([{ op: "start", xy: [x, y], z: inp.onGround ? this.floor : z, heading: inp.heading }, ...ops]);
    this.sent = true;
    this.sentAt = inp.now;
    this.oldSegs = inp.segs;
  }

  /** 보낸 다리의 끝(대기 구간)에 왔는지. 새 다리를 보낸 직후 앞 다리의 대기 구간을 끝으로 보지 않게 잠깐 기다린다 */
  private legDone(inp: ReconPilotInput) {
    return this.sent && inp.segs !== this.oldSegs && inp.now - this.sentAt > 0.5 && inp.seg === RECON_PILOT_WAIT;
  }

  private wait(): Op {
    return { op: "hover", s: 900, label: RECON_PILOT_WAIT };
  }

  /** 관찰 지점에서 네 갈래 길(북·동·남·서)을 차례로 내려다보는 동작: 길 따라 35m 앞 바닥을 화면 가운데에 */
  private scan(alt: number): Op[] {
    const ahead = 35;
    const pitch = Math.round((Math.atan2(alt - 0.5, ahead) * 180) / Math.PI);
    const d = Math.hypot(alt, ahead);
    const zoom = ZOOMS.find((z) => this.range(z) >= d * 1.15) ?? 4;
    const names = ["북쪽", "동쪽", "남쪽", "서쪽"];
    return [0, 90, 180, 270].flatMap((deg, k) => [
      { op: "yaw", deg, label: `${names[k]} 길로 기수를 돌림` },
      { op: "camera", pitch, zoom, thermal: this.o.thermal },
      { op: "hover", s: 2.5, label: `${names[k]} 길을 살핌(짐벌 ${pitch}°·줌 ${zoom}×)` },
    ]);
  }

  private startLeg(inp: ReconPilotInput, i: number) {
    const w = this.wps[i];
    this.st = { k: "leg", i };
    this.legIdx = i;
    this.io.caption(`순찰 경로점 ${i + 1}/${this.wps.length}로 — 가는 길에도 아래를 살핍니다`);
    // 가는 길 위 건물보다 높이 날고(필요하면 먼저 제자리 상승), 경로점 위에서 관찰 높이로 내려간다
    const [x, y, z] = inp.pos;
    const cruise = Math.max(w[2], this.safeAlt([x, y], [w[0], w[1]]));
    this.send(inp, [
      { op: "camera", pitch: 35, zoom: 2, thermal: this.o.thermal },
      ...(cruise > z + 0.5 ? [{ op: "alt", z: cruise, label: "가는 길의 건물보다 높이 상승" }] : []),
      {
        op: "fly",
        to: [w[0], w[1], Math.max(cruise, Math.min(z, cruise + 15))],
        speed: 5,
        label: `순찰 경로점 ${i + 1}(교차로 상공 관찰 지점)으로`,
      },
      { op: "alt", z: w[2], label: `관찰 높이 ${w[2]}m(둘레 옥상보다 8m 위)` },
      ...(this.o.observe ? this.scan(w[2]) : [{ op: "hover", s: 1, label: "경로점 통과" }]),
      this.wait(),
    ]);
  }

  private startReturn(inp: ReconPilotInput, why: string) {
    this.st = { k: "return" };
    this.legIdx = -1;
    const [x, y] = this.map.start;
    // 귀환 높이: 지금 높이, 옥상 위 15m, 돌아가는 길 위 건물 + 10m 중 가장 높게
    const alt = Math.max(inp.pos[2], this.floor + 15, this.safeAlt([inp.pos[0], inp.pos[1]], [x, y]));
    this.io.caption(why, true);
    this.send(inp, [
      { op: "camera", pitch: 0, zoom: 1, thermal: this.o.thermal },
      { op: "alt", z: alt, label: "귀환 고도" },
      { op: "fly", to: [x, y, alt], speed: 6, label: "출발점(경찰서 옥상) 상공으로 귀환" },
      { op: "land", label: "옥상 이착륙장에 착륙", z: this.floor },
      this.wait(),
    ]);
  }

  /** 지금 자리에서 보이는, 아직 보고하지 않은 상황 */
  private newlySeen(inp: ReconPilotInput): number | null {
    const st = inp.stats;
    if (!st || !this.o.observe) return null;
    for (const k of st.visible ?? []) if (!st.pois[k]?.found && !this.skip.has(k)) return k;
    return null;
  }

  /** 상황 자리(움직이는 대상은 지금 + 2초 앞) */
  private poiAt(k: number, missionT: number): [number, number, number] {
    const p = this.map.pois[k];
    if (p.path?.length) {
      const at = pathPos(p.path, p.speed ?? 0, Math.max(0, missionT + 2 - (p.t_start ?? 0)));
      if (at) return [at.x, at.y, p.h ?? 1];
    }
    return [p.pos[0], p.pos[1], p.h ?? 1];
  }

  private aim(inp: ReconPilotInput, poi: number, tries: number) {
    const [tx, ty, th] = this.poiAt(poi, inp.missionT);
    const [x, y, z] = inp.pos;
    const dh = Math.hypot(tx - x, ty - y);
    const dz = Math.max(0.5, z - th);
    const deg = dh < 2 ? inp.heading : (Math.atan2(tx - x, ty - y) * 180) / Math.PI;
    const pitch = Math.round(Math.min(90, (Math.atan2(dz, Math.max(dh, 0.01)) * 180) / Math.PI));
    const dist = Math.hypot(dh, dz);
    const zoom = tries > 0 ? 4 : (ZOOMS.find((zz) => this.range(zz) >= dist * 1.1) ?? 4);
    this.st = { k: "aim", poi, tries, at: inp.now };
    this.io.caption(`카메라에 상황이 보입니다 — 멈춰서 조준점을 맞춥니다(짐벌 ${pitch}°·줌 ${zoom}×)`, true);
    this.send(inp, [
      { op: "yaw", deg: Math.round(deg), label: "기수를 상황 쪽으로" },
      { op: "camera", pitch, zoom, thermal: this.o.thermal },
      { op: "hover", s: 2, label: "조준점을 상황에 맞춤" },
      { op: "report", label: "🎯 발견 보고(F)" },
      this.wait(),
    ]);
  }

  tick(inp: ReconPilotInput) {
    const s = this.st;
    const stats = inp.stats;
    if (inp.crashed && s.k !== "done") {
      this.st = { k: "done" };
      this.io.finish("기체가 부딪혀 데모를 멈춥니다");
      return;
    }
    // 배터리가 귀환 기준에 가까우면(관찰·조준 중이어도) 돌아간다
    if ((s.k === "leg" || s.k === "aim") && stats && stats.battery_pct < this.map.reserve_pct + 8)
      return this.startReturn(inp, "배터리가 귀환 기준에 가까워 순찰을 멈추고 돌아갑니다");
    switch (s.k) {
      case "takeoff":
        if (!this.sent) {
          // 첫 경로점 높이까지, 옥상 위 15m보다는 높게(옥상 가장자리·옆 건물과 거리를 둔다)
          const alt = Math.max(this.wps[0]?.[2] ?? 0, this.floor + 15);
          this.io.caption("경찰서 옥상 이착륙장에서 이륙 — 둘레 건물보다 높이 올라갑니다", true);
          this.send(inp, [
            { op: "takeoff", alt, label: `옥상에서 수직 상승(고도 ${Math.round(alt)}m)` },
            { op: "camera", pitch: 35, zoom: 2, thermal: this.o.thermal },
            this.wait(),
          ]);
        } else if (this.legDone(inp)) this.startLeg(inp, 0);
        return;
      case "leg": {
        const k = this.newlySeen(inp);
        if (k !== null) return this.aim(inp, k, 0);
        if (this.legDone(inp)) {
          if (s.i + 1 < this.wps.length) this.startLeg(inp, s.i + 1);
          else this.startReturn(inp, "순찰 경로점을 모두 돌았습니다 — 출발점으로 귀환");
        }
        return;
      }
      case "aim": {
        if (!stats) return;
        if (stats.pois[s.poi]?.found) {
          this.st = { k: "answer", poi: s.poi, next: inp.now + 1.5 };
          this.io.caption("발견 보고 — 짐벌 화면을 보고 보고 카드의 문항에 차례로 답합니다", true);
          return;
        }
        // 보고했는데 찾은 것으로 안 나오면(움직였거나 가림) 줌을 올려 한 번 더, 그래도 안 되면 넘어간다
        if (this.legDone(inp) && inp.now - s.at > 4) {
          if (s.tries < 1 && (stats.visible ?? []).includes(s.poi)) return this.aim(inp, s.poi, s.tries + 1);
          this.skip.add(s.poi);
          this.io.caption("알아볼 수 없어 보고하지 않고 순찰을 이어 갑니다");
          return this.resume(inp);
        }
        return;
      }
      case "answer": {
        if (!stats || inp.now < s.next) return;
        const answers = stats.pois[s.poi]?.answers ?? [];
        const q = answers.findIndex((a) => a == null);
        if (q < 0) {
          // 모두 답함: 이 상황의 카드가 닫히면(다른 카드를 열어 두었어도) 순찰을 이어 간다
          if (inp.card !== s.poi) return this.resume(inp);
          return;
        }
        const qs = poiQuestions(this.map.pois[s.poi]);
        const right = qs[q]?.answer ?? 0;
        this.io.caption(`문항 ${q + 1}: ${qs[q]?.text} → ${qs[q]?.options[right] ?? ""}`);
        this.io.answer(s.poi, q, right);
        this.st = { k: "answer", poi: s.poi, next: inp.now + 1.8 };
        return;
      }
      case "return": {
        const k = this.newlySeen(inp);
        if (k !== null && !inp.onGround && inp.pos[2] > this.floor + 5) return this.aim(inp, k, 0);
        if (this.legDone(inp) && inp.onGround) {
          this.st = { k: "done" };
          this.io.finish("옥상 이착륙장에 착륙했습니다 — 데모를 마칩니다");
        }
        return;
      }
      case "done":
        return;
    }
  }

  /** 보고를 마친 뒤: 하던 다리를 처음부터 다시(가던 경로점으로 가서 둘러보기) */
  private resume(inp: ReconPilotInput) {
    const last = this.legIdx;
    if (last === null) return this.startLeg(inp, 0);
    if (last === -1) return this.startReturn(inp, "출발점으로 귀환");
    this.startLeg(inp, last);
  }
}
