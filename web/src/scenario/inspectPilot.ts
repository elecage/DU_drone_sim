// 시설물 점검 데모 조종사: 결함 자리를 미리 알고 날아가지 않고, 점검 계획(지도의 scan: 부재 순서대로 훑는 줄)을 따라
// 이격 거리를 지키며 짐벌로 면을 훑다가 '지금 카메라로 알아볼 수 있는' 결함이 생기면 멈추고, 기수·짐벌을 결함에 맞춰
// 보고(F)한 뒤 보고 카드 문항에 답하고(짐벌 화면에 보인 대로) 하던 줄을 잇는다. 정한 수를 찾거나 계획을 다 돌면 귀환·착륙.
// 비행은 자동 비행(지금 자리에서 리셋 없이 동작 목록)을 짧은 구간(다리)으로 나눠 맡긴다(수색·정찰 데모 조종사와 같은 방식).
import type { InspectMap } from "../scene/inspectfield";
import { inspectNearest } from "./inspectSites";
import type { InspectStats } from "../sim/protocol";

type Op = Record<string, unknown>;

/** 구조물 바람 구역마다 데모가 보여 주는 대처(structwind.rs WindZone 순서) */
const ZONE_CAPTION: Record<number, string> = {
  1: "🌀 모서리 가속 바람 — 옆으로 밀리니 속도를 줄이고 바람 쪽으로 버팁니다",
  2: "🌀 바람 그늘의 소용돌이 — 좌우로 흔들리니 거리를 넉넉히 둡니다",
  3: "🌀 바닥판 아래 통로 바람 — 빨라지고 거칩니다, 천천히 움직입니다",
  4: "🌀 옥상 위 떠오르는 바람 — 고도가 오를 수 있어 높이를 지켜봅니다",
};
type XYZ = [number, number, number];

export const INSPECT_PILOT_WAIT = "다음 할 일을 정하는 중";
/** 결함을 확인할 때 쓰는 줌 단계 */
const ZOOMS = [1, 2, 4, 8];

interface ScanLeg {
  name: string;
  via: XYZ[];
  from: XYZ;
  to: XYZ;
  heading: number;
  pitch: number;
  speed: number;
}
type ScanPlan = { legs: ScanLeg[]; exit: (number | "x" | "z")[][]; under_entry?: XYZ[] };

export interface InspectPilotInput {
  pos: XYZ;
  heading: number;
  onGround: boolean;
  seg: string | null;
  segs: unknown;
  crashed: boolean;
  stats: InspectStats | null;
  /** 수평 속도(m/s): 밀리는 중에는 보고하지 않는다 */
  speed?: number;
  /** 실제로 GPS로 위치를 잡고 있는지(false = GPS 음영·자세모드) */
  gps?: boolean;
  now: number;
}

export interface InspectPilotIO {
  fly(ops: Op[]): void;
  /** 지금 조준점으로 결함 보고(F) */
  report(): void;
  answer(k: number, q: number, choice: number): void;
  /** 출발점에 내려 배터리 교체 */
  swapBattery(): void;
  caption(text: string, speak?: boolean): void;
  finish(text: string): void;
}

export interface InspectPilotOptions {
  /** 보고할 결함 수(0 = 이격 거리만 보여 줌: 첫 줄 앞에서 정지했다가 귀환) */
  count: number;
  /** under: 교량 바닥판 아래 줄만(짐벌 위로) — GPS 음영 회차 */
  only?: "under";
}

type State =
  | { k: "takeoff" }
  | { k: "leg"; i: number }
  | { k: "hold" }
  | {
      k: "aim";
      d: number;
      tries: number;
      at: number;
      ready?: number;
      reported?: number;
      onAt?: unknown;
      /** 밀림·빗나감을 기다린다고 알렸는지 */
      waitSaid?: boolean;
    }
  | { k: "answer"; d: number; next: number }
  | { k: "return" }
  /** 출발점에 내려 배터리를 바꾸는 중(바꾼 뒤 남은 줄부터 다시 이륙) */
  | { k: "swap"; at: number }
  | { k: "done" };

export class InspectPilot {
  private st: State = { k: "takeoff" };
  private sent = false;
  private sentAt = 0;
  private oldSegs: unknown = null;
  private skip = new Set<number>();
  private legs: ScanLeg[];
  private exit: (number | "x" | "z")[][];
  private legIdx = 0;
  /** 지난 틱에 GPS로 위치를 잡고 있었는지(음영 들어감·나옴을 알린다) */
  private gpsWas: boolean | undefined;
  /** 지난번 알린 구조물 바람 구역(같은 구역을 되풀이해 말하지 않게) */
  private zoneSaid = 0;
  private zoneAt = -1e9;
  /** 배터리를 바꾸러 돌아가는 중인지, 바꾼 횟수(긴 점검은 배터리 2~3개로 나눠 한다) */
  private swapAfter = false;
  private swaps = 0;
  /** 구조물에서 마지막으로 물러난 때(같은 순간에 되풀이하지 않게) */
  private backAt = -1e9;
  /** 배터리를 바꾸고 다시 뜬 뒤: 줄 시작점까지 돌아가는 길(via)부터 */
  private resumeFull = false;

  constructor(
    private map: InspectMap,
    private io: InspectPilotIO,
    private o: InspectPilotOptions,
  ) {
    const scan = (map as InspectMap & { scan?: ScanPlan }).scan;
    this.legs = scan?.legs ?? [];
    if (o.only === "under") {
      this.legs = this.legs.filter((l) => l.pitch <= -45);
      // 출발점에서 바닥판 아래로 들어가는 길(교대를 돌아서)
      if (this.legs[0] && scan?.under_entry)
        this.legs[0] = { ...this.legs[0], via: [...scan.under_entry, ...this.legs[0].via] };
    }
    this.exit = scan?.exit ?? [];
  }

  get state() {
    return this.st.k;
  }
  get flying() {
    return this.sent;
  }

  private send(inp: InspectPilotInput, ops: Op[]) {
    const [x, y, z] = inp.pos;
    this.io.fly([{ op: "start", xy: [x, y], z: inp.onGround ? 0 : z, heading: inp.heading }, ...ops]);
    this.sent = true;
    this.sentAt = inp.now;
    this.oldSegs = inp.segs;
  }
  private legDone(inp: InspectPilotInput) {
    return this.sent && inp.segs !== this.oldSegs && inp.now - this.sentAt > 0.5 && inp.seg === INSPECT_PILOT_WAIT;
  }
  private wait(): Op {
    return { op: "hover", s: 900, label: INSPECT_PILOT_WAIT };
  }

  /** 줄 i를 시작한다. fromHere: 보고하느라 줄 중간에서 멈췄으면 줄 위 가장 가까운 점부터 남은 줄만 */
  private startLeg(inp: InspectPilotInput, i: number, fromHere = false) {
    this.st = { k: "leg", i };
    this.legIdx = i;
    const l = this.legs[i];
    let from = l.from;
    if (fromHere) {
      const d = l.to.map((v, k) => v - l.from[k]) as XYZ;
      const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1;
      const u = Math.max(
        0,
        Math.min(
          1,
          ((inp.pos[0] - l.from[0]) * d[0] + (inp.pos[1] - l.from[1]) * d[1] + (inp.pos[2] - l.from[2]) * d[2]) / len2,
        ),
      );
      from = l.from.map((v, k) => v + d[k] * u) as XYZ;
    }
    this.io.caption(
      `점검 줄 ${i + 1}번째(모두 ${this.legs.length}줄): ${l.name} — 이격 거리를 지키며 훑습니다`,
      !fromHere,
    );
    const ops: Op[] = [{ op: "camera", pitch: l.pitch, zoom: 1, thermal: false }];
    if (!fromHere)
      for (const v of l.via) ops.push({ op: "fly", to: v, speed: 3, label: "돌아가는 길(구조물에서 떨어져)" });
    ops.push({ op: "fly", to: from, speed: fromHere ? 1 : 2.5, label: `${l.name} 시작점으로` });
    ops.push({ op: "yaw", deg: l.heading, label: "기수를 점검 면 쪽으로" });
    ops.push({ op: "hover", s: 1, label: "정지 — 면을 확인" });
    if (this.o.count <= 0) {
      // 이격 거리 회차: 면 쪽으로 1m 더 다가가(약 2.5m) 회차 높이에서 10초 정지
      this.st = { k: "hold" };
      const h = (l.heading * Math.PI) / 180;
      ops.push({
        op: "fly",
        to: [from[0] + Math.sin(h), from[1] + Math.cos(h), Math.max(from[2], 10)],
        speed: 0.8,
        label: "면 쪽으로 천천히 다가감(2.5m)",
        face: false,
      });
      ops.push({ op: "hover", s: 10, label: "외벽 앞 이격 거리를 지키며 10초 정지" });
    } else ops.push({ op: "fly", to: l.to, speed: l.speed, label: `${l.name} 훑기`, face: false });
    ops.push(this.wait());
    this.send(inp, ops);
  }

  private startReturn(inp: InspectPilotInput, why: string) {
    this.st = { k: "return" };
    this.io.caption(why, true);
    let [x, y, z] = inp.pos;
    const ops: Op[] = [{ op: "camera", pitch: 30, zoom: 1, thermal: false }];
    // 나가는 길의 첫 지점까지 곧장 가면 구조물에 닿으면(교량 북쪽 거더·교각 뒤) 먼저 내려가고 옆으로 비켜 간다
    const first = this.exit[0];
    if (first) {
      const fz = first[2] === "z" ? z : (first[2] as number);
      if (fz < z - 0.3) {
        ops.push({ op: "alt", z: fz, label: "구조물 아래 높이로 내려감" });
        z = fz;
      }
      const fy = first[1] as number;
      const clear = (px: number) => this.segmentClear([px, y, z], [px, fy, z]);
      if (first[0] === "x" && !clear(x)) {
        const nx = [4, -4, 8, -8, 12, -12]
          .map((d) => x + d)
          .find((px) => clear(px) && this.segmentClear([x, y, z], [px, y, z]));
        if (nx !== undefined) {
          ops.push({ op: "fly", to: [nx, y, z], speed: 2, label: "구조물을 비켜 옆으로" });
          x = nx;
        }
      }
    }
    for (const p of this.exit) {
      x = p[0] === "x" ? x : (p[0] as number);
      y = p[1] as number;
      z = p[2] === "z" ? z : (p[2] as number);
      ops.push({ op: "fly", to: [x, y, z], speed: 3, label: "구조물에서 빠져나옴" });
    }
    ops.push({
      op: "fly",
      to: [this.map.start[0], this.map.start[1], Math.max(z, 3)],
      speed: 4,
      label: "출발점 상공으로 귀환",
    });
    ops.push({ op: "land", label: "착륙" });
    ops.push(this.wait());
    this.send(inp, ops);
  }

  /** 두 점 사이가 구조물과 1.6m 넘게 떨어져 있는지 */
  private segmentClear(a: XYZ, b: XYZ) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.25));
    for (let k = 0; k <= n; k++) {
      const p = a.map((v, i) => v + ((b[i] - v) * k) / n);
      // 상자와 케이블(현수교·사장교) 모두
      if (inspectNearest(this.map, p[0], p[1], p[2]) < 1.6) return false;
    }
    return true;
  }

  private newlySeen(inp: InspectPilotInput): number | null {
    const st = inp.stats;
    if (!st || this.o.count <= 0) return null;
    // 줄을 훑는 동안만(돌아가는 길·시작점으로 가는 중에는 보고하러 가지 않는다 — 우회로를 건너뛰지 않게)
    if (!inp.seg?.endsWith("훑기")) return null;
    // 줌 1로 훑을 때 가는 균열은 '가는 선'으로만 보인다 — 줌을 올리면 알아볼 수 있는 것까지 멈춰 확인한다
    for (const k of st.noticeable ?? st.visible ?? []) if (!st.defects[k]?.found && !this.skip.has(k)) return k;
    return null;
  }

  /** 결함 정면(면의 바깥 방향으로 지금 이격 거리만큼)으로 옮겨 기수·짐벌을 면과 직각으로 맞추고 보고 — 정면 촬영(15° 안) */
  private aim(inp: InspectPilotInput, d: number, tries: number) {
    const def = inp.stats!.defects[d];
    const [x, y, z] = inp.pos;
    const [tx, ty, tz] = def.pos;
    const [nx, ny, nz] = def.normal;
    // 지금 면까지 거리(2.5~3.5m로). 다른 부재(거더·교각)와도 1.6m 넘게 떨어진 곳까지 물러선다.
    // 다시 시도할 때는 가까이 가지 않고 줌을 올린다(이격 거리를 지키며)
    const dist = Math.hypot(tx - x, ty - y, tz - z);
    let stand = Math.min(3.5, Math.max(2.5, dist));
    const at = (st: number): XYZ => [tx + nx * st, ty + ny * st, tz + nz * st];
    while (stand < 5.5 && !this.segmentClear(at(stand), at(stand))) stand += 0.1;
    const spot = at(stand);
    // 가는 길이 부재에 걸리면 수평 먼저/수직 먼저 중 비어 있는 쪽으로, 둘 다 막히면 이 결함은 건너뛴다
    const viaH: XYZ = [spot[0], spot[1], z];
    const viaV: XYZ = [x, y, spot[2]];
    const via = this.segmentClear(inp.pos, spot)
      ? null
      : this.segmentClear(inp.pos, viaH) && this.segmentClear(viaH, spot)
        ? viaH
        : this.segmentClear(inp.pos, viaV) && this.segmentClear(viaV, spot)
          ? viaV
          : undefined;
    if (via === undefined || !this.segmentClear(spot, spot)) {
      this.skip.add(d);
      this.io.caption("결함으로 보이지만 부재에 너무 가까워 다가가지 않고 점검을 이어 갑니다", true);
      return this.resume(inp);
    }
    // 가는 균열은 이 거리에서 알아볼 수 있는 만큼 줌을 올린다(균열 폭 ÷ 해상도 — sim-core range_of와 같은 식)
    const base = def.kind === "crack" ? Math.min(18, Math.max(0.5, (2 * def.width_mm) / 0.13)) : 18;
    const z0 = Math.max(
      0,
      ZOOMS.findIndex((z) => base * z >= stand + 0.3),
    );
    const vertical = Math.abs(nz) > 0.7;
    // 바닥판 아래면(법선 아래)은 바로 위로, 윗면은 바로 아래로, 벽은 수평으로 법선 반대쪽을 본다
    const pitch = vertical ? (nz < 0 ? -90 : 90) : 0;
    const heading = vertical ? inp.heading : (Math.atan2(-nx, -ny) * 180) / Math.PI;
    this.st = { k: "aim", d, tries, at: inp.now };
    this.io.caption(
      `짐벌 화면에 결함이 보입니다 — 결함 정면 ${stand.toFixed(1)}m로 옮겨 면과 직각으로 맞춥니다(정면 촬영)`,
      true,
    );
    this.send(inp, [
      { op: "hover", s: 1, label: "멈춤 — 결함으로 보이는 것 확인" },
      ...(via ? [{ op: "fly" as const, to: via, speed: 1, label: "부재를 피해 돌아서", face: false }] : []),
      { op: "fly", to: spot, speed: 1, label: "결함 정면으로(이격 거리 유지)", face: false },
      { op: "yaw", deg: Math.round(heading), label: "기수를 면과 직각으로" },
      // 다시 맞출 때 줌을 올린다(GPS 음영에서는 밀리는 동안 화면이 좁아지면 더 못 맞추므로 그대로)
      {
        op: "camera",
        pitch,
        zoom: ZOOMS[Math.min(z0 + (inp.gps === false ? 0 : tries), ZOOMS.length - 1)],
        thermal: false,
      },
      // GPS 음영(자세모드)에서는 밀림이 잦아들 때까지 조금 더 버틴다
      { op: "hover", s: vertical ? 2.5 : 1.5, label: "조준선을 결함에 맞춤" },
      this.wait(),
    ]);
  }

  private enough(st: InspectStats | null) {
    return this.o.count > 0 && (st?.found_n ?? 0) >= Math.min(this.o.count, st?.total ?? this.o.count);
  }

  private resume(inp: InspectPilotInput) {
    if (this.enough(inp.stats)) return this.startReturn(inp, "정한 결함을 모두 찾아 보고했습니다 — 빠져나와 귀환");
    if (this.legIdx < this.legs.length) return this.startLeg(inp, this.legIdx, true);
    return this.startReturn(inp, "점검 계획을 모두 마쳤습니다 — 빠져나와 귀환");
  }

  tick(inp: InspectPilotInput) {
    const s = this.st;
    const st = inp.stats;
    if (inp.crashed && s.k !== "done") {
      this.st = { k: "done" };
      this.io.finish("기체가 부딪혀 데모를 멈춥니다");
      return;
    }
    // GPS 음영: 들어가고 나올 때 무엇이 바뀌는지 알린다(실제로 겪는 일 — 피하는 법을 보여 준다)
    if (inp.gps !== undefined && !inp.onGround && s.k !== "takeoff") {
      if (this.gpsWas === true && !inp.gps)
        this.io.caption(
          "GPS 음영 — 바닥판에 위성이 가려 자세모드로 바뀝니다. 바람에 밀리니 천천히 움직이며 버팁니다",
          true,
        );
      else if (this.gpsWas === false && inp.gps) this.io.caption("GPS를 다시 잡았습니다 — 위치를 붙잡아 둡니다");
    }
    if (inp.gps !== undefined) this.gpsWas = inp.gps;
    // 구조물 주변 바람: 새 구역에 들어서면 무엇을 조심하는지 알린다(같은 구역은 30초에 한 번)
    const zone = st?.wind_zone ?? 0;
    if (zone > 0 && !inp.onGround && (zone !== this.zoneSaid || inp.now - this.zoneAt > 30)) {
      this.zoneSaid = zone;
      this.zoneAt = inp.now;
      this.io.caption(ZONE_CAPTION[zone] ?? "", false);
    } else if (zone === 0) this.zoneSaid = 0;
    if ((s.k === "leg" || s.k === "aim") && st && st.battery_pct < (this.map.reserve_pct ?? 25) + 8) {
      // 남은 점검이 있으면 돌아가 배터리를 바꾸고 이어 간다(실제로도 긴 점검은 배터리 여러 개로 나눠 한다)
      if (this.swaps < 2 && !this.enough(st) && this.legIdx < this.legs.length) {
        this.swapAfter = true;
        return this.startReturn(
          inp,
          "배터리가 귀환 기준에 가까워 출발점으로 돌아가 배터리를 바꿉니다 — 바꾼 뒤 남은 줄부터 이어 갑니다",
        );
      }
      return this.startReturn(inp, "배터리가 귀환 기준에 가까워 점검을 멈추고 돌아갑니다");
    }
    // GPS 음영(자세모드)에서 결함을 맞추거나 답하는 동안 바람에 밀려 구조물에 1.8m보다 다가가면 곧바로 물러난다
    if (
      inp.gps === false &&
      !inp.onGround &&
      (s.k === "aim" || s.k === "answer") &&
      inp.now - this.backAt > 2 &&
      inspectNearest(this.map, inp.pos[0], inp.pos[1], inp.pos[2]) < 1.8
    ) {
      this.backAt = inp.now;
      const def = st?.defects[s.d];
      if (def) {
        const [nx, ny, nz] = def.normal;
        const away: XYZ = [def.pos[0] + nx * 3.2, def.pos[1] + ny * 3.2, def.pos[2] + nz * 3.2];
        this.io.caption("바람에 밀려 구조물에 가까워졌습니다 — 물러나 거리를 다시 둡니다", true);
        this.send(inp, [{ op: "fly", to: away, speed: 1.2, label: "구조물에서 물러남", face: false }, this.wait()]);
      }
    }
    switch (s.k) {
      case "takeoff":
        if (!this.sent) {
          const first = this.legs[0]?.via[0] ?? this.legs[0]?.from;
          const alt = Math.max(3, first?.[2] ?? 5);
          this.io.caption(`이륙 — 점검 계획의 첫 줄 높이(${Math.round(alt)}m)까지`, true);
          this.send(inp, [{ op: "takeoff", alt, label: `수직 상승(고도 ${Math.round(alt)}m)` }, this.wait()]);
        } else if (this.legDone(inp)) {
          // 배터리를 바꾸고 다시 떴으면 돌아가는 길부터(출발점에서 곧장 가면 구조물에 걸린다)
          const full = this.resumeFull;
          this.resumeFull = false;
          if (this.legIdx < this.legs.length) this.startLeg(inp, this.legIdx, !full && this.legIdx > 0);
          else this.startReturn(inp, "출발점으로 귀환");
        }
        return;
      case "hold":
        if (this.legDone(inp)) this.startReturn(inp, "이격 거리를 지키며 정지했습니다 — 물러나 귀환");
        return;
      case "leg": {
        const k = this.newlySeen(inp);
        if (k !== null) return this.aim(inp, k, 0);
        if (this.legDone(inp)) {
          this.legIdx = s.i + 1;
          if (s.i + 1 < this.legs.length) this.startLeg(inp, s.i + 1);
          else this.startReturn(inp, "점검 계획을 모두 마쳤습니다 — 빠져나와 귀환");
        }
        return;
      }
      case "aim": {
        if (!st) return;
        if (st.defects[s.d]?.found) {
          this.st = { k: "answer", d: s.d, next: inp.now + 1.2 };
          this.io.caption("결함 보고 — 짐벌 화면을 확인하며 보고 카드에 차례로 답합니다", true);
          return;
        }
        if (!this.legDone(inp)) return;
        s.ready ??= inp.now;
        const def = st.defects[s.d];
        // 조준점이 결함에 맞았을 때만 보고한다(밀려서 빗나간 채 보고하면 오보).
        // 점검 결과(조준점)는 0.3초마다 오므로, 거의 멈춘 채 두 번 잇달아 결함 위에 있을 때만
        // GPS 음영(자세모드)에서는 바람에 완전히 멈추지 않는다: 밀림이 잦아든 때(초속 0.7m 아래)를 노린다
        const calm = inp.gps === false ? 0.7 : 0.35;
        const onTarget =
          !!st.aim && !!def && Math.hypot(...st.aim.map((v, i) => v - def.pos[i])) <= 0.45 && (inp.speed ?? 0) < calm;
        if (!onTarget) s.onAt = undefined;
        else if (s.onAt === undefined) s.onAt = st;
        const steady = onTarget && s.onAt !== undefined && s.onAt !== st;
        if (s.reported === undefined && steady && (st.visible ?? []).includes(s.d)) {
          s.reported = inp.now;
          this.io.caption("📍 멈춘 채 조준선이 결함 위에 머뭅니다 — 결함 보고(F)");
          this.io.report();
          return;
        }
        // 밀리거나 빗나간 채로는 보고하지 않는다: 왜 기다리는지 한 번 알린다(GPS 음영에서는 말로도)
        if (s.reported === undefined && !s.waitSaid && inp.now - s.ready > 1.2) {
          s.waitSaid = true;
          const v = inp.speed ?? 0;
          if (v >= (inp.gps === false ? 0.7 : 0.35))
            this.io.caption(
              inp.gps === false
                ? `GPS가 없어 기체가 바람에 밀립니다(초속 ${v.toFixed(1)}m) — 지금 보고하면 오보, 멈출 때까지 버티며 기다립니다`
                : `기체가 아직 움직입니다(초속 ${v.toFixed(1)}m) — 멈출 때까지 기다렸다 보고합니다`,
              inp.gps === false,
            );
          else if (!onTarget) this.io.caption("조준선이 결함에서 벗어나 있습니다 — 결함 위에 머물 때까지 맞춥니다");
        }
        // 맞추지 못했거나(4초) 보고가 받아들여지지 않으면(2초): 줌을 올려 다시, 세 번째에는 건너뛴다
        // GPS 음영(자세모드)에서는 바람에 밀려 멈추기까지 오래 걸린다: 더 기다리고 더 여러 번 다시 맞춘다
        const shadow = inp.gps === false;
        const late = s.reported !== undefined ? inp.now - s.reported > 2 : inp.now - s.ready > (shadow ? 14 : 6);
        if (late) {
          if (shadow && s.tries < 4) return this.aim(inp, s.d, s.tries + 1);
          if (s.tries < 2 && (st.noticeable ?? st.visible ?? []).includes(s.d)) return this.aim(inp, s.d, s.tries + 1);
          this.skip.add(s.d);
          this.io.caption("조준선을 맞추지 못해 보고하지 않고 점검을 이어 갑니다", true);
          return this.resume(inp);
        }
        return;
      }
      case "answer": {
        if (!st || inp.now < s.next) return;
        const def = st.defects[s.d];
        const qs = st.questions?.[s.d] ?? [];
        const q = def?.answers.findIndex((a) => a == null) ?? -1;
        if (q < 0 || !qs[q]) return this.resume(inp);
        this.io.caption(`문항 ${q + 1}: ${qs[q].text} → ${qs[q].options[qs[q].answer]}`);
        this.io.answer(s.d, q, qs[q].answer);
        // GPS 음영에서는 밀리기 전에 빨리 답한다
        this.st = { k: "answer", d: s.d, next: inp.now + (inp.gps === false ? 0.5 : 1.6) };
        return;
      }
      case "return":
        if (this.legDone(inp) && inp.onGround && this.swapAfter) {
          this.swapAfter = false;
          this.swaps += 1;
          this.io.swapBattery();
          this.io.caption(
            `시동을 끄고 배터리를 새것으로 바꿉니다(${this.swaps}번째) — 찾은 결함 ${st?.found_n ?? 0}곳, 남은 줄부터 이어 갑니다`,
            true,
          );
          this.st = { k: "swap", at: inp.now };
          return;
        }
        if (this.legDone(inp) && inp.onGround) {
          this.st = { k: "done" };
          this.io.finish(`착륙했습니다 — 데모를 마칩니다(결함 ${st?.total ?? 0}곳 중 ${st?.found_n ?? 0}곳 찾음)`);
        }
        return;
      case "swap":
        // 배터리를 바꾸는 시간(몇 초) 뒤 다시 이륙
        if (inp.now - s.at > 4) {
          this.st = { k: "takeoff" };
          this.sent = false;
          this.resumeFull = true;
        }
        return;
      case "done":
        return;
    }
  }
}
