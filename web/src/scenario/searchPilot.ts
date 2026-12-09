// 수색 데모 조종사: 실종자 자리를 미리 알고 곧장 날아가는 대본이 아니라, '지금 짐벌 카메라에 실제로 보이는 것'으로 판단해 난다.
//  - 이륙 → 탐색(평행 줄 또는 마지막으로 본 자리에서 확장 사각형·섹터) — 지형·나무 위 일정한 높이로
//  - 탐색 중 카메라로 알아볼 수 있는(화면 안·식별 거리 안·나무 수관에 가리지 않은) 실종자가 생기면 그 자리에서 멈추고,
//    실종자 쪽으로 다가가 기수·짐벌·줌을 맞춘 뒤 발견 보고 → (투하 회차) 바람 위쪽에서 구조 물품 투하 → 탐색을 이어 간다.
//  - 보이지 않는 실종자는 보고하지 않는다(수관 밑·식별 거리 밖). 목표 수를 찾거나 구역을 다 돌거나 배터리가 귀환 기준에
//    가까우면 출발점으로 돌아와 착륙한다.
// 비행은 자동 비행(지금 자리에서 리셋 없이 동작 목록)을 짧은 구간(다리)으로 나눠 맡긴다(정찰 데모 조종사와 같은 방식).
import { kitDrift, type TopAt } from "./demos";
import { patternPoints } from "../search/pattern";
import { targetAt, type SearchMap } from "../scene/searchfield";
import type { SearchStats } from "../sim/protocol";

type Op = Record<string, unknown>;
type XY = [number, number];
type XYZ = [number, number, number];

/** 다리 끝 대기 구간 이름(이 구간에 들어서면 그 다리를 마친 것) */
export const SEARCH_PILOT_WAIT = "다음 할 일을 정하는 중";
/** 평지 높이(m)와 지형·나무 위 여유(m) — demos.ts searchDemoOps와 같게 */
const SEARCH_ALT = 12;
const CLEARANCE = 7;
/** 평행 탐색 줄 간격(m) */
const LEG_SPACING = 20;
/** 배터리 귀환 기준(%) — sim-core search.rs default_reserve_pct */
const RESERVE_PCT = 30;

export interface SearchPilotInput {
  /** 기체 위치(ENU, z = 스키드 고도), 기수(도, 북 0 시계) */
  pos: XYZ;
  heading: number;
  onGround: boolean;
  seg: string | null;
  segs: unknown;
  crashed: boolean;
  stats: SearchStats | null;
  /** 지금 시각(s, 실시간) */
  now: number;
  /** 수색 시각(s): 걷는 실종자의 지금 자리 */
  time?: number;
  /** 소방헬기: 진입(내려야 함)·지나감(다시 떠도 됨) */
  heli?: "pending" | "clear" | null;
}

export interface SearchPilotIO {
  fly(ops: Op[]): void;
  caption(text: string, speak?: boolean): void;
  finish(text: string): void;
}

export interface SearchPilotOptions {
  /** 평행 탐색 줄 수(0 = 패턴 탐색, 큰 수 = 구역 전체) */
  legs: number;
  /** 발견 보고할 실종자 수(0 = 탐색만 보여 줌: 보여도 보고하지 않는다) */
  reports: number;
  thermal: boolean;
  /** 마지막으로 본 자리에서 탐색 패턴(legs가 0이면 확장 사각형) */
  pattern?: "square" | "sector";
  /** 발견한 실종자에게 구조 물품 투하 */
  drop?: boolean;
  /** 바람(ENU 속도 m/s): 투하할 때 바람 위쪽으로 비켜 선다 */
  wind?: XY;
  /** 지형이 있으면: 지면·나무 꼭대기 높이, 지면(물이면 수면) 높이 */
  top?: TopAt;
  ground?: (x: number, y: number) => number;
  /** 마지막으로 본 자리(신고 내용). 패턴 탐색의 시작점 */
  lastSeen?: XY;
}

type State =
  | { k: "takeoff" }
  | { k: "leg"; i: number }
  | { k: "aim"; target: number; tries: number; at: number }
  | { k: "drop"; target: number; at: number }
  | { k: "return" }
  /** 소방헬기 진입: 출발점으로 가서 내려앉아 기다린다(헬기가 지나가면 resumeAfterYield) */
  | { k: "yield" }
  | { k: "done" };

export class SearchPilot {
  private st: State = { k: "takeoff" };
  private sent = false;
  private sentAt = 0;
  private oldSegs: unknown = null;
  /** 보고했지만 찾은 것으로 나오지 않은 실종자(같은 자리에서 다시 시도하지 않게) */
  private skip = new Set<number>();
  private dropped = new Set<number>();
  /** 헬기 피양 직전 자리(다시 뜨면 거기서 하던 줄을 잇는다) */
  private resumePos: XYZ | null = null;
  /** 탐색 다리(꺾는 점 사이 직선)들 */
  private legs: [XY, XY][] = [];
  private legIdx = 0;

  constructor(
    private map: SearchMap,
    private io: SearchPilotIO,
    private o: SearchPilotOptions,
  ) {
    const xs = map.area.map((p) => p[0]);
    const ys = map.area.map((p) => p[1]);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const lines: [XY, XY][] = [];
    let k = 0;
    for (let x = box.x0 + LEG_SPACING / 2; x < box.x1; x += LEG_SPACING, k++)
      lines.push(
        k % 2 === 0
          ? [
              [x, box.y0 + 3],
              [x, box.y1 - 3],
            ]
          : [
              [x, box.y1 - 3],
              [x, box.y0 + 3],
            ],
      );
    const pattern = o.pattern ?? (o.legs > 0 ? null : "square");
    if (pattern && o.lastSeen) {
      // 마지막으로 본 자리에서 패턴 → 그래도 못 찾으면 평행 탐색으로 구역 전체
      const pts = patternPoints(pattern, o.lastSeen, box, LEG_SPACING);
      for (let i = 1; i < pts.length; i++) this.legs.push([pts[i - 1], pts[i]]);
      this.legs.push(...lines);
    } else this.legs = o.reports > 0 ? lines : lines.slice(0, Math.max(0, o.legs));
  }

  get state() {
    return this.st.k;
  }

  get flying() {
    return this.sent;
  }

  private altOver(pts: XY[]) {
    const top = this.o.top;
    return top ? Math.max(SEARCH_ALT, ...pts.map(([x, y]) => top(x, y) + CLEARANCE)) : SEARCH_ALT;
  }

  private along(a: XY, b: XY): XY[] {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    return Array.from({ length: n + 1 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }

  /** a → b를 15m 조각으로 나눠 각 조각 지형·나무 위 일정한 높이로(오를 곳은 먼저 오르고, 내릴 곳은 가서 내린다) */
  private route(from: XYZ, to: XY, label: string, speed = 5): Op[] {
    const ops: Op[] = [];
    let z = from[2];
    const n = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 15));
    let here: XY = [from[0], from[1]];
    for (let k = 1; k <= n; k++) {
      const p: XY = [from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n];
      const need = this.altOver(this.along(here, p));
      if (need > z + 0.5) {
        ops.push({ op: "alt", z: need, label: "지형·나무 위로 상승" });
        z = need;
      }
      ops.push({ op: "fly", to: [p[0], p[1], z], speed, label });
      const end = this.altOver(this.along(p, p));
      if (end < z - 3) {
        ops.push({ op: "alt", z: end, label: "알맞은 높이로" });
        z = end;
      }
      here = p;
    }
    return ops;
  }

  private send(inp: SearchPilotInput, ops: Op[]) {
    const [x, y, z] = inp.pos;
    this.io.fly([{ op: "start", xy: [x, y], z: inp.onGround ? 0 : z, heading: inp.heading }, ...ops]);
    this.sent = true;
    this.sentAt = inp.now;
    this.oldSegs = inp.segs;
  }

  private legDone(inp: SearchPilotInput) {
    return this.sent && inp.segs !== this.oldSegs && inp.now - this.sentAt > 0.5 && inp.seg === SEARCH_PILOT_WAIT;
  }

  private wait(): Op {
    return { op: "hover", s: 900, label: SEARCH_PILOT_WAIT };
  }

  private cam(pitch = 70, zoom = 1): Op {
    return { op: "camera", pitch, zoom, thermal: this.o.thermal };
  }

  /** fromHere: 보고하느라 다리 중간에서 벗어났으면 줄 위 가장 가까운 점으로 돌아가 남은 줄만 난다 */
  private startLeg(inp: SearchPilotInput, i: number, fromHere = false) {
    this.st = { k: "leg", i };
    this.legIdx = i;
    const [a0, b] = this.legs[i];
    let a = a0;
    // 헬기 피양 뒤면 비키기 직전 자리를 줄 위로 옮겨 잇는다(출발점을 투영하면 줄을 통째로 건너뛸 수 있다)
    const ref = fromHere && this.resumePos ? this.resumePos : inp.pos;
    this.resumePos = null;
    if (fromHere) {
      const [dx, dy] = [b[0] - a0[0], b[1] - a0[1]];
      const u = Math.max(
        0,
        Math.min(1, ((ref[0] - a0[0]) * dx + (ref[1] - a0[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy)),
      );
      a = [a0[0] + dx * u, a0[1] + dy * u];
    }
    const name = `탐색 ${i + 1}/${this.legs.length}`;
    this.io.caption(`${name} — 짐벌 70° 아래를 보며 지나갑니다`);
    const here = inp.pos;
    const toStart = Math.hypot(a[0] - here[0], a[1] - here[1]) > 3 ? this.route(here, a, `${name} 시작점으로`) : [];
    // 시작점에 닿은 높이(조각마다 바뀌므로 다시 잰다)
    const zA = Math.max(here[2], this.altOver(this.along(a, a)));
    this.send(inp, [this.cam(), ...toStart, ...this.route([a[0], a[1], zA], b, name, 4), this.wait()]);
  }

  /** 소방헬기가 비행 공역에 들어옴(SOP 325: 즉시 착륙해 비켜 준다): 하던 일을 멈추고 출발점(안전한 이착륙장)에 내린다 */
  yieldNow(inp: SearchPilotInput) {
    if (this.st.k === "done" || this.st.k === "yield" || this.st.k === "return") return;
    this.st = { k: "yield" };
    this.resumePos = [...inp.pos];
    const [x, y] = this.map.start;
    this.io.caption("소방헬기 진입 — 수색을 멈추고 이착륙장에 바로 내려 비켜 줍니다", true);
    this.send(inp, [
      this.cam(45, 1),
      ...this.route(inp.pos, [x, y], "헬기 피양: 이착륙장으로", 7),
      { op: "land", label: "착륙(피양)" },
      this.wait(),
    ]);
  }

  /** 헬기가 지나감: 다시 이륙해 하던 탐색 줄부터 잇는다 */
  resumeAfterYield() {
    if (this.st.k !== "yield") return;
    this.st = { k: "takeoff" };
    this.sent = false;
    this.io.caption("헬기가 지나갔습니다 — 다시 이륙해 수색을 이어 갑니다", true);
  }

  private startReturn(inp: SearchPilotInput, why: string) {
    this.st = { k: "return" };
    const [x, y] = this.map.start;
    this.io.caption(why, true);
    this.send(inp, [
      this.cam(45, 1),
      ...this.route(inp.pos, [x, y], "출발점 상공으로 귀환", 6),
      { op: "land", label: "착륙" },
      this.wait(),
    ]);
  }

  /** 지금 보이는, 아직 보고하지 않은 실종자 */
  private newlySeen(inp: SearchPilotInput): number | null {
    const st = inp.stats;
    if (!st || this.o.reports <= 0) return null;
    for (const k of st.visible ?? []) if (st.targets[k]?.found_at == null && !this.skip.has(k)) return k;
    return null;
  }

  /** 실종자 지금 자리(걷는 사람은 수색 시각으로) */
  private targetAt(inp: SearchPilotInput, k: number): XY {
    const t = inp.stats?.targets[k];
    if (!t) return [inp.pos[0], inp.pos[1]];
    const [x, y] = targetAt(t, inp.time ?? 0);
    return [x, y];
  }

  /** 실종자 쪽으로 다가가(숲이면 바로 위, 평지면 10m 앞) 기수·짐벌·줌을 맞추고 보고 */
  private aim(inp: SearchPilotInput, target: number, tries: number) {
    const t = this.targetAt(inp, target);
    const [x, y, z] = inp.pos;
    const d = this.o.top ? 1.5 : 10;
    const dh = Math.hypot(t[0] - x, t[1] - y);
    // 실종자 → 기체 방향으로 d만큼 떨어진 자리(기체가 이미 가까우면 그 자리)
    const ux = dh > 0.5 ? (x - t[0]) / dh : 0;
    const uy = dh > 0.5 ? (y - t[1]) / dh : -1;
    const spot: XY = dh > d + 1 ? [t[0] + ux * d, t[1] + uy * d] : [x, y];
    const ops: Op[] = dh > d + 1 ? this.route(inp.pos, spot, "실종자 쪽으로 다가감", 3) : [];
    const zSpot = Math.max(z, this.altOver(this.along(spot, spot)));
    const tz = this.o.ground ? this.o.ground(t[0], t[1]) + 0.3 : 0;
    const dist = Math.hypot(t[0] - spot[0], t[1] - spot[1]);
    const deg = dist < 0.5 ? inp.heading : (Math.atan2(t[0] - spot[0], t[1] - spot[1]) * 180) / Math.PI;
    const pitch = Math.round(Math.min(90, (Math.atan2(zSpot + 0.2 - tz, Math.max(dist, 0.01)) * 180) / Math.PI));
    const zoom = tries > 0 ? 4 : 2;
    this.st = { k: "aim", target, tries, at: inp.now };
    this.io.caption(`카메라에 사람이 보입니다 — 멈추고 다가가 조준선을 맞춥니다(짐벌 ${pitch}°·줌 ${zoom}배)`, true);
    this.send(inp, [
      { op: "hover", s: 1, label: "멈춤 — 사람으로 보이는 것 확인" },
      ...ops,
      { op: "yaw", deg: Math.round(deg), label: "기수를 실종자 쪽으로" },
      this.cam(pitch, zoom),
      { op: "hover", s: 2, label: "화면 가운데 조준선에 실종자를 맞춤" },
      { op: "report", label: "📍 발견 보고" },
      this.wait(),
    ]);
  }

  private startDrop(inp: SearchPilotInput, target: number) {
    const t = this.targetAt(inp, target);
    const tz = this.o.ground ? this.o.ground(t[0], t[1]) : 0;
    const z = inp.pos[2];
    const [dx, dy] = kitDrift(z - tz, this.o.wind ?? [0, 0]);
    const spot: XY = [t[0] - dx + 1.5, t[1] - dy];
    const m = Math.round(Math.hypot(dx, dy) * 10) / 10;
    this.st = { k: "drop", target, at: inp.now };
    this.dropped.add(target);
    this.io.caption(
      m >= 1 ? `바람에 ${m}m 밀리므로 바람 위쪽에서 구조 물품을 떨어뜨립니다` : "실종자 옆 1.5m 위에서 구조 물품 투하",
      true,
    );
    this.send(inp, [
      { op: "fly", to: [spot[0], spot[1], z], speed: 1, label: "투하 지점으로(바람 위쪽)" },
      { op: "hover", s: 1, label: "멈춰서 투하 지점 확인" },
      { op: "drop", label: "📦 구조 물품 투하" },
      { op: "hover", s: 1, label: "투하 확인" },
      this.wait(),
    ]);
  }

  private enough(stats: SearchStats | null) {
    return this.o.reports > 0 && (stats?.found ?? 0) >= Math.min(this.o.reports, stats?.total ?? this.o.reports);
  }

  /** 보고·투하를 마친 뒤: 목표를 채웠으면 귀환, 아니면 하던 탐색 다리를 이어서 */
  private resume(inp: SearchPilotInput) {
    if (this.enough(inp.stats)) {
      const goal = this.o.reports;
      const total = inp.stats?.total ?? goal;
      return this.startReturn(
        inp,
        goal < total
          ? `이번 회차 목표(${goal}명)를 찾았습니다 — 출발점으로 귀환`
          : "찾을 실종자를 모두 찾았습니다 — 출발점으로 귀환",
      );
    }
    if (this.legIdx < this.legs.length) return this.startLeg(inp, this.legIdx, true);
    return this.startReturn(inp, "탐색 구역을 모두 돌았습니다 — 출발점으로 귀환");
  }

  tick(inp: SearchPilotInput) {
    const s = this.st;
    const stats = inp.stats;
    if (inp.crashed && s.k !== "done") {
      this.st = { k: "done" };
      this.io.finish("기체가 부딪혀 데모를 멈춥니다");
      return;
    }
    if (inp.heli === "pending" && s.k !== "yield") return this.yieldNow(inp);
    if (inp.heli === "clear" && s.k === "yield" && inp.onGround && this.legDone(inp)) return this.resumeAfterYield();
    if ((s.k === "leg" || s.k === "aim") && stats?.battery_pct != null && stats.battery_pct < RESERVE_PCT + 8)
      return this.startReturn(inp, "배터리가 귀환 기준에 가까워 탐색을 멈추고 돌아갑니다");
    switch (s.k) {
      case "takeoff":
        if (!this.sent) {
          const alt = this.altOver(this.along(this.map.start, [this.map.start[0], this.map.start[1] + 15]));
          this.io.caption(`이륙 — ${this.o.top ? "나무·지형" : "나무"} 위 ${Math.round(alt)}m까지 올라갑니다`, true);
          this.send(inp, [
            { op: "takeoff", alt, label: `수직 상승(고도 ${Math.round(alt)}m)` },
            this.cam(),
            this.wait(),
          ]);
        } else if (this.legDone(inp)) {
          if (this.legIdx < this.legs.length)
            this.startLeg(inp, this.legIdx, this.legIdx > 0 || this.resumePos !== null);
          else this.startReturn(inp, "출발점으로 귀환");
        }
        return;
      case "leg": {
        const k = this.newlySeen(inp);
        if (k !== null) return this.aim(inp, k, 0);
        if (this.legDone(inp)) {
          this.legIdx = s.i + 1;
          if (s.i + 1 < this.legs.length) this.startLeg(inp, s.i + 1);
          else this.startReturn(inp, "탐색 구역을 모두 돌았습니다 — 출발점으로 귀환");
        }
        return;
      }
      case "aim": {
        if (!stats) return;
        if (stats.targets[s.target]?.found_at != null) {
          this.io.caption(`📍 발견 보고 — 지금까지 ${stats.found}명 찾음`, true);
          if (this.o.drop && !this.dropped.has(s.target) && (stats.kits_left ?? 0) > 0)
            return this.startDrop(inp, s.target);
          return this.resume(inp);
        }
        // 보고했는데 찾은 것으로 안 나오면(걸어갔거나 가림) 줌을 올려 한 번 더, 그래도 안 되면 넘어간다
        if (this.legDone(inp) && inp.now - s.at > 3) {
          if (s.tries < 1 && (stats.visible ?? []).includes(s.target)) return this.aim(inp, s.target, s.tries + 1);
          this.skip.add(s.target);
          this.io.caption("사람인지 알아볼 수 없어 보고하지 않고 탐색을 이어 갑니다");
          return this.resume(inp);
        }
        return;
      }
      case "drop":
        if (this.legDone(inp) && inp.now - s.at > 1) this.resume(inp);
        return;
      case "return":
        if (this.legDone(inp) && inp.onGround) {
          this.st = { k: "done" };
          this.io.finish(`착륙했습니다 — 데모를 마칩니다(찾은 실종자 ${stats?.found ?? 0}/${stats?.total ?? 0}명)`);
        }
        return;
      case "yield":
      case "done":
        return;
    }
  }
}
