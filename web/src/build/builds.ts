// 드론 조립: 부품 카탈로그(public/parts/catalog.json) 읽기, 고른 부품(BuildSpec), 판정 결과(sim-core build.rs Assessment),
// 만든 기체 저장(브라우저)·과정마다 쓸 기체 고르기, 3D 모양 치수(BuildVisual) 뽑기.
import type { BuildVisual } from "../scene/builtdrone";
import { flightAirframe } from "./maintenance";
import type { GpsPlug, RxMode, WiringInfo } from "./wiring";
import { safeSet } from "../store";

export type PartClass = "fpv5" | "mid" | "agri";

export interface Part {
  id: string;
  category: string;
  brand: string;
  model: string;
  class: PartClass;
  mass_g: number | null;
  dimensions_mm?: string | null;
  notes?: string;
  also_fits?: PartClass[];
  [k: string]: unknown;
}

export interface BuildSpec {
  frame?: string;
  motor?: string;
  propeller?: string;
  esc?: string;
  flight_controller?: string;
  battery?: string;
  gps?: string;
  bec_pdb?: string;
  /** 분배 보드(PDB): 개별 변속기에 전원을 나눠 준다 */
  pdb?: string;
  gimbal_camera?: string;
  fpv_camera?: string;
  vtx?: string;
  receiver?: string;
  spray_system?: string;
  payload_g?: number;
}

export interface Issue {
  level: "error" | "warn" | "info";
  code: string;
  text: string;
}

export interface Assessment {
  can_assemble: boolean;
  can_fly: boolean;
  issues: Issue[];
  perf: {
    auw_g: number;
    mass_parts: [string, number][];
    rotors: number;
    voltage_v: number;
    max_thrust_g: number;
    max_current_a: number;
    thrust_to_weight: number;
    hover_throttle: number;
    hover_current_a: number;
    full_current_a: number;
    battery_max_a: number;
    hover_time_min: number;
    thrust_source: string;
  };
  airframe: Record<string, unknown> | null;
}

export interface SavedBuild {
  id: string;
  name: string;
  class: PartClass;
  spec: BuildSpec;
  /** 저장할 때의 판정(목록에 보여 줌) */
  canFly: boolean;
  summary: string;
  /** 시뮬레이터 비행 제원 + 3D 모양 치수(build) */
  airframe: Record<string, unknown>;
  savedAt: string;
  /** 조립 작업대 결과(없으면 아직 조립 안 함): 결함·걸린 시간 */
  assembly?: { faults: import("./assembly").Fault[]; minutes: number; at: string };
  /** 정비: 마모 상태와 정비 기록 */
  wear?: import("./maintenance").Wear;
  maintLog?: import("./maintenance").MaintLog[];
}

/** 부품이 모두 같은지(짐 무게는 부품이 아니다) */
export function sameParts(a: BuildSpec, b: BuildSpec): boolean {
  return SLOTS.every(({ key }) => (a[key] || undefined) === (b[key] || undefined));
}

/**
 * 고친 기체에 예전 조립·설정·마모·정비 기록을 잇는다: 부품이 그대로일 때만(이름·짐만 바꾼 경우).
 * 부품을 바꿨으면 다시 조립해야 하므로 기록 없이 새로 시작한다
 */
export function carryRecords(next: SavedBuild, old: SavedBuild | undefined): SavedBuild {
  if (!old || old.class !== next.class || !sameParts(old.spec, next.spec)) return next;
  const { faults, gains } = old.airframe;
  return {
    ...next,
    ...(old.assembly ? { assembly: old.assembly } : {}),
    ...(old.wear ? { wear: old.wear } : {}),
    ...(old.maintLog ? { maintLog: old.maintLog } : {}),
    airframe: { ...next.airframe, ...(faults ? { faults } : {}), ...(gains ? { gains } : {}) },
  };
}

/** 부품 칸(에디터 왼쪽 목록 순서) */
export const SLOTS: { key: keyof BuildSpec; category: string; label: string; required?: boolean }[] = [
  { key: "frame", category: "frame", label: "프레임", required: true },
  { key: "motor", category: "motor", label: "모터", required: true },
  { key: "propeller", category: "propeller", label: "프로펠러", required: true },
  { key: "esc", category: "esc", label: "변속기(ESC)", required: true },
  { key: "flight_controller", category: "flight_controller", label: "비행제어기(FC)", required: true },
  { key: "battery", category: "battery", label: "배터리", required: true },
  { key: "bec_pdb", category: "bec_pdb", label: "전원 모듈·BEC" },
  { key: "pdb", category: "pdb", label: "분배 보드(PDB)" },
  { key: "gps", category: "gps", label: "GPS" },
  { key: "receiver", category: "receiver", label: "수신기" },
  { key: "gimbal_camera", category: "gimbal_camera", label: "짐벌 카메라" },
  { key: "fpv_camera", category: "fpv_camera", label: "FPV 카메라" },
  { key: "vtx", category: "vtx", label: "영상 송신기(VTX)" },
  { key: "spray_system", category: "spray_system", label: "살포 장치" },
];

export const CLASS_NAME: Record<PartClass, string> = {
  fpv5: "FPV 5인치급",
  mid: "촬영·점검 450~650mm급",
  agri: "방제(농업용) 대형",
};

const BASE = import.meta.env.BASE_URL;
export const TEMPLATE_URL: Record<PartClass, string> = {
  fpv5: `${BASE}airframes/fpv-220mm.json`,
  mid: `${BASE}airframes/quad-400mm.json`,
  agri: `${BASE}airframes/generic-1jong.json`,
};

let catalogText: Promise<string> | null = null;
/** 카탈로그(문자열 그대로, 한 번만 받는다) */
export function catalogJson(): Promise<string> {
  catalogText ??= fetch(`${BASE}parts/catalog.json`).then((r) => r.text());
  return catalogText;
}
export async function loadParts(): Promise<Part[]> {
  return (JSON.parse(await catalogJson()) as { parts: Part[] }).parts;
}
const templates = new Map<PartClass, Promise<string>>();
export function templateJson(c: PartClass): Promise<string> {
  if (!templates.has(c))
    templates.set(
      c,
      fetch(TEMPLATE_URL[c]).then((r) => r.text()),
    );
  return templates.get(c)!;
}

/** 부품이 그 급에 맞는지(급이 같거나 also_fits에 있음) */
export function fitsClass(p: Part, c: PartClass): boolean {
  return p.class === c || (p.also_fits ?? []).includes(c);
}

/** 목록에 한 줄로 보여 줄 핵심 사양 */
export function partBrief(p: Part): string {
  const n = (k: string) => (typeof p[k] === "number" ? (p[k] as number) : null);
  const s = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : null);
  const bits: unknown[] = [];
  switch (p.category) {
    case "frame":
      bits.push(n("wheelbase_mm") && `${n("wheelbase_mm")}mm`, n("max_prop_in") && `프롭 ≤${n("max_prop_in")}″`);
      break;
    case "motor":
      bits.push(
        s("stator"),
        n("kv") && `${n("kv")}KV`,
        Array.isArray(p.cell_range) ? `${(p.cell_range as number[]).join("~")}S` : null,
      );
      break;
    case "propeller":
      bits.push(`${n("diameter_in")}×${n("pitch_in")}″`, n("blades") && `${n("blades")}엽`);
      break;
    case "esc":
      bits.push(s("type") === "4in1" ? "4in1" : "단일", n("continuous_a") && `${n("continuous_a")}A`);
      break;
    case "battery":
      bits.push(
        n("cells_s") && `${n("cells_s")}S`,
        n("capacity_mah") && `${n("capacity_mah")}mAh`,
        n("c_rating_continuous") && `${n("c_rating_continuous")}C`,
      );
      break;
    case "flight_controller":
      bits.push(s("mcu"), Array.isArray(p.firmware_support) ? (p.firmware_support as string[]).join("/") : null);
      break;
  }
  if (p.mass_g) bits.push(`${p.mass_g}g`);
  return bits.filter((b): b is string => typeof b === "string" && b.length > 0).join(" · ");
}

/** 3D 모양 치수: 고른 부품에서 뽑는다 */
export function toVisual(parts: Part[], spec: BuildSpec): BuildVisual | null {
  const get = (id?: string) => parts.find((p) => p.id === id);
  const frame = get(spec.frame);
  if (!frame) return null;
  const motor = get(spec.motor);
  const prop = get(spec.propeller);
  const batt = get(spec.battery);
  const fc = get(spec.flight_controller);
  const num = (p: Part | undefined, k: string) => (p && typeof p[k] === "number" ? (p[k] as number) : undefined);
  const dims = (p?: Part) => {
    const m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/.exec(String(p?.dimensions_mm ?? ""));
    return m
      ? ([Number(m[1]), Number(m[2]), Number(m[3])].sort((a, b) => b - a) as [number, number, number])
      : undefined;
  };
  const fcName = `${fc?.model ?? ""}`.toLowerCase();
  const esc = get(spec.esc);
  const escType: BuildVisual["escType"] = motor?.integrated_esc
    ? "integrated"
    : esc?.type === "single"
      ? "single"
      : "4in1";
  return {
    class: frame.class,
    frameName: frame.model,
    wheelbaseMm: num(frame, "wheelbase_mm") ?? 450,
    armMm: num(frame, "arm_thickness_mm"),
    stator: typeof motor?.stator === "string" ? motor.stator : undefined,
    motorKv: num(motor, "kv"),
    propD: num(prop, "diameter_in") ?? 5,
    propPitch: num(prop, "pitch_in") ?? 4,
    propBlades: num(prop, "blades") ?? 2,
    battMm: dims(batt),
    battCells: num(batt, "cells_s") ?? 4,
    battMah: num(batt, "capacity_mah") ?? 0,
    escType,
    pdb:
      escType !== "single"
        ? null
        : frame.pdb_integrated
          ? "frame"
          : spec.pdb || typeof get(spec.bec_pdb)?.pdb_outputs === "number"
            ? "board"
            : null,
    fcBoard:
      fcName.includes("pixhawk") || fcName.includes("cube") ? "pixhawk" : frame.class === "agri" ? "box" : "stack",
    // 비행제어기 키트에 GPS가 들어 있으면(농업용 K++ 등) 따로 고르지 않아도 GPS가 달린다
    gps: !!spec.gps || !!fc?.includes_gps,
    gimbal: !!spec.gimbal_camera,
    fpvCam:
      !!spec.fpv_camera ||
      !!get(spec.vtx)
        ?.model?.toString()
        .match(/O3|O4|Avatar/),
    vtx: !!spec.vtx,
    tankL: num(get(spec.spray_system), "tank_l") ?? num(frame, "tank_l"),
    wiring: wiringInfo(get, spec, frame.class, fcName.includes("pixhawk") || fcName.includes("cube")),
  };
}

/** 배선 작업(커넥터·포트·전원 경로)에 쓰는 부품 정보 */
function wiringInfo(
  get: (id?: string) => Part | undefined,
  spec: BuildSpec,
  cls: PartClass,
  pixhawk: boolean,
): WiringInfo {
  const str = (p: Part | undefined, k: string) => (p && typeof p[k] === "string" ? (p[k] as string) : "");
  const fc = get(spec.flight_controller);
  const rx = get(spec.receiver);
  const gps = get(spec.gps);
  const esc = get(spec.esc);
  const pm = get(spec.bec_pdb);
  const pdb = get(spec.pdb) ?? (typeof pm?.pdb_outputs === "number" ? pm : undefined);
  const proto = str(rx, "protocol");
  const rxModes: RxMode[] = [];
  // CRSF(ExpressLRS·Crossfire) 수신기는 SBUS로도 내보낼 수 있다(ArduPilot RC 시스템 표: CRSF·ELRS → SBUS/CRSF)
  if (/CRSF|ExpressLRS|Crossfire/i.test(proto)) rxModes.push("crsf", "sbus");
  else if (/SBUS/i.test(proto)) rxModes.push("sbus");
  if (/PWM/i.test(proto)) rxModes.push("pwm");
  const pv = rx?.power_v;
  const rxMaxV = Array.isArray(pv) ? Math.max(...(pv as number[])) : typeof pv === "number" ? pv * 1.1 : undefined;
  const conn = `${str(gps, "connector")} ${str(gps, "interface")}`;
  const gpsPlug: GpsPlug | undefined = !gps
    ? undefined
    : !pixhawk && cls === "fpv5"
      ? "pads"
      : /CAN/i.test(conn)
        ? "can"
        : /6-pin/i.test(conn)
          ? "gh6"
          : "gh10";
  const outs = (p?: Part) => (Array.isArray(p?.outputs) ? (p.outputs as { v: number }[]) : []);
  return {
    fcName: fc ? `${fc.brand} ${fc.model}` : undefined,
    fcMcu: str(fc, "mcu") || undefined,
    rxName: rx ? `${rx.brand} ${rx.model}` : undefined,
    rxModes: rxModes.length ? rxModes : undefined,
    rxMaxV,
    gpsName: gps ? `${gps.brand} ${gps.model}` : undefined,
    gpsPlug,
    gpsCompass: gps ? gps.has_compass !== false : undefined,
    // 개별 변속기 신호선의 빨강 선에 BEC 출력이 있다(카탈로그 bec_outputs)
    escBec: esc?.type === "single" && Array.isArray(esc.bec_outputs) && esc.bec_outputs.length > 0,
    pmName: pm ? `${pm.brand} ${pm.model}` : undefined,
    pdbBec: outs(pdb).some((o) => o.v >= 4.5 && o.v <= 5.5),
  };
}

// ── 저장(브라우저) ──
const KEY = "du-drone-sim.builds";
const ACTIVE_KEY = "du-drone-sim.build.active";

export function listBuilds(): SavedBuild[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? (v as SavedBuild[]) : [];
  } catch {
    return [];
  }
}
/** 저장했으면 true(저장 공간이 없으면 false) */
export function saveBuild(b: SavedBuild): boolean {
  const all = listBuilds().filter((x) => x.id !== b.id);
  all.unshift(b);
  return safeSet(KEY, JSON.stringify(all.slice(0, 40)));
}
export function deleteBuild(id: string) {
  safeSet(KEY, JSON.stringify(listBuilds().filter((x) => x.id !== id)));
  const act = activeBuilds();
  for (const c of Object.keys(act) as PartClass[]) if (act[c] === id) setActiveBuild(c, null);
}
/** 급마다 지금 쓰는 조립 기체(id). 없으면 기본 기체 */
export function activeBuilds(): Partial<Record<PartClass, string>> {
  try {
    return (JSON.parse(localStorage.getItem(ACTIVE_KEY) ?? "{}") ?? {}) as Partial<Record<PartClass, string>>;
  } catch {
    return {};
  }
}
/** 저장하지 못하면 false */
export function setActiveBuild(c: PartClass, id: string | null): boolean {
  const act = activeBuilds();
  if (id) act[c] = id;
  else delete act[c];
  return safeSet(ACTIVE_KEY, JSON.stringify(act));
}
/** 그 급에 지금 쓰는 조립 기체(날 수 있는 것만) */
export function activeBuildFor(c: PartClass): SavedBuild | null {
  const id = activeBuilds()[c];
  const b = id ? listBuilds().find((x) => x.id === id) : undefined;
  return b && b.canFly ? b : null;
}

/** 그 급 과정에서 쓸 조립 기체의 비행 제원(JSON). 고른 게 없으면 undefined(기본 기체) */
export function activeAirframeJson(c: PartClass): string | undefined {
  const b = activeBuildFor(c);
  // 마모(정비)·배터리 상태를 함께 싣는다
  return b ? JSON.stringify(flightAirframe(b)) : undefined;
}

/** 급마다 예시 조합(처음 열 때·"예시 조합") */
export const EXAMPLE: Record<PartClass, BuildSpec> = {
  fpv5: {
    frame: "frame-geprc-mark5",
    motor: "motor-tmotor-f60-pro-v-1950kv",
    propeller: "prop-tmotor-t5147",
    esc: "esc-tmotor-f55a-pro-ii-4in1",
    flight_controller: "fc-holybro-kakute-h7-v2",
    battery: "batt-tattu-rline-v5-1200-6s",
    receiver: "rx-betafpv-elrs-nano",
    vtx: "vtx-dji-o3-air-unit",
  },
  mid: {
    frame: "frame-holybro-x500-v2",
    motor: "motor-holybro-2216-kv920",
    propeller: "prop-holybro-1045",
    esc: "esc-holybro-blheli-s-20a",
    flight_controller: "fc-holybro-pixhawk-6c",
    battery: "batt-tattu-5200-4s-35c",
    gps: "gps-holybro-m10-standard",
    bec_pdb: "pm-holybro-pm02-v3",
    pdb: "pdb-holybro-60a",
    receiver: "rx-radiomaster-er6",
    gimbal_camera: "gimbal-siyi-a8-mini",
  },
  // K++ V2 키트 입력이 3~12S(판매처 자료)라 12S 일체형 추진계(X8)·12S 배터리로 맞춘다
  agri: {
    frame: "frame-eft-e416p",
    motor: "motor-hobbywing-x8-100kv",
    propeller: "prop-hobbywing-3090",
    flight_controller: "fc-jiyi-kpp-v2",
    battery: "batt-tattu-plus-12s-16000-15c",
    spray_system: "spray-hobbywing-pump-5l",
  },
};
