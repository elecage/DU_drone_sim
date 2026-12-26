// 조립 배선의 실제 모습: 펌웨어마다 정해진 모터 번호(출력 채널)·회전 방향, 커넥터(3핀 서보 헤더·JST-GH·JST-SH·패드),
// 수신기 방식(CRSF·SBUS·PWM)과 포트, GPS 포트, 비행제어기 전원 경로(4-in-1 케이블·PDB·전원 모듈·방제기 배터리 두 개).
// 판정은 결함(Fault)으로 남아 시험 비행(sim-core buildfaults)에서 드러난다.
//
// 근거(설계 메모 docs/wiring-sources.md):
// - 모터 순서·회전: ArduPilot AP_MotorsMatrix.cpp(QUAD X·HEXA X·OCTA X·BF_X), PX4 airframes 4001_quad_x·6001_hexa_x
//   (CA_ROTORn_KM 양수 = 반시계), Betaflight mixer_init.c mixerQuadX(REAR_R·FRONT_R·REAR_L·FRONT_L)와 Mixer.md(YAW 1 = 반시계)
// - Pixhawk 6C: 전원은 POWER1·POWER2(JST-GH 6핀)·USB로만, I/O PWM OUT에는 모터 신호·GND, 서보 레일 전원은 비행제어기가 주지 않음
// - 수신기: ArduPilot common-rc-systems(CRSF·ELRS는 온전한 UART, PPM·SBUS는 RCIN, F4 UART의 SBUS는 외부 반전기),
//   PX4 quick start(PWM 수신기는 PPM 인코더를 거쳐 PPM/SBUS 포트로), Betaflight Rx.md(SBUS는 반전 필요)
// - 서보 레일 BEC: ArduPilot common-powering-the-pixhawk("두 BEC를 병렬로 물리지 말 것 — 잡음이 GPS·RC 수신을 방해")
import type { Fault } from "./assembly";
import type { SavedBuild } from "./builds";

export type Firmware = "betaflight" | "ardupilot" | "agri";
/** 변속기 신호를 비행제어기에 잇는 방법: 4-in-1 8핀 케이블 / 비행제어기 패드에 납땜 / 3핀 서보 리드를 헤더에 */
export type EscLink = "harness" | "pads" | "servo";
export type RxMode = "crsf" | "sbus" | "pwm";
export type GpsPlug = "gh10" | "gh6" | "can" | "pads";
export type PowerPath = "harness" | "pdb" | "pm" | "agri";

/** 저장할 때 부품 카탈로그에서 뽑아 두는 배선 정보(BuildVisual.wiring) */
export interface WiringInfo {
  fcName?: string;
  fcMcu?: string;
  rxName?: string;
  rxModes?: RxMode[];
  /** 수신기가 견디는 최대 전압(V) */
  rxMaxV?: number;
  gpsName?: string;
  gpsPlug?: GpsPlug;
  gpsCompass?: boolean;
  /** 변속기 신호선 빨강(+) 선에 BEC 5V가 나온다 */
  escBec?: boolean;
  pmName?: string;
  /** 분배 보드에 5V BEC가 있다 */
  pdbBec?: boolean;
  battName?: string;
}

export interface Plan {
  rotors: number;
  fw: Firmware;
  fwName: string;
  frameName: string;
  /** 출력 k(0부터) → 기체 자리 i(앞 오른쪽부터 시계 방향, 시뮬레이터 모터 번호) */
  order: number[];
  /** 자리 0(앞 오른쪽)이 시계 방향으로 도는가(기체 airframe.rotors.first_motor_cw) */
  firstCw: boolean;
  esc: EscLink;
  fc: "fpv" | "pixhawk" | "agri";
  /** STM32F4 보드: UART에서 SBUS 반전을 못 한다 */
  f4: boolean;
  power: PowerPath;
  info: WiringInfo;
  rxModes: RxMode[];
  gpsPlug: GpsPlug;
}

/** 출력 번호 → 자리 각도(기수에서 시계 방향 °) */
const ORDER_AZ: Record<"betaflight" | "ardupilot", Record<number, number[]>> = {
  // ArduPilot QUAD X: 1 앞오른쪽(45°) CCW · 2 뒤왼쪽(−135°) CCW · 3 앞왼쪽(−45°) CW · 4 뒤오른쪽(135°) CW (PX4 4001_quad_x도 같음)
  // HEXA X: 1 오른쪽(90°) CW · 2 왼쪽 CCW · 3 앞왼쪽(−30°) CW · 4 뒤오른쪽(150°) CCW · 5 앞오른쪽(30°) CCW · 6 뒤왼쪽 CW (PX4 6001_hexa_x도 같음)
  ardupilot: {
    4: [45, 225, 315, 135],
    6: [90, 270, 330, 150, 30, 210],
    8: [22.5, 202.5, 67.5, 157.5, 337.5, 247.5, 292.5, 112.5],
  },
  // Betaflight QUADX: M1 뒤오른쪽 CW · M2 앞오른쪽 CCW · M3 뒤왼쪽 CCW · M4 앞왼쪽 CW (기본 = props in)
  // HEX6X: M1 뒤오른쪽 · M2 앞오른쪽 · M3 뒤왼쪽 · M4 앞왼쪽 · M5 오른쪽 · M6 왼쪽
  betaflight: {
    4: [135, 45, 225, 315],
    6: [150, 30, 210, 330, 90, 270],
  },
};

const POS_NAMES: Record<number, string[]> = {
  4: ["앞 오른쪽", "뒤 오른쪽", "뒤 왼쪽", "앞 왼쪽"],
  6: ["앞 오른쪽", "오른쪽", "뒤 오른쪽", "뒤 왼쪽", "왼쪽", "앞 왼쪽"],
  8: ["앞 오른쪽", "오른쪽 앞", "오른쪽 뒤", "뒤 오른쪽", "뒤 왼쪽", "왼쪽 뒤", "왼쪽 앞", "앞 왼쪽"],
};

/** 자리 i 의 이름(앞 오른쪽 등) */
export function posName(rotors: number, i: number): string {
  return POS_NAMES[rotors]?.[i] ?? `${i + 1}번 자리`;
}

/** 자리 i 의 각도(기수에서 시계 방향 °): 시뮬레이터 motor_layout과 같은 규칙 */
export function posAz(rotors: number, i: number): number {
  return 180 / rotors + (360 * i) / rotors;
}

/** 출력 순서(출력 k → 자리 i) */
export function motorOrder(fw: Firmware, rotors: number): number[] {
  const table = ORDER_AZ[fw === "betaflight" ? "betaflight" : "ardupilot"][rotors] ?? ORDER_AZ.ardupilot[rotors];
  if (!table) return Array.from({ length: rotors }, (_, k) => k);
  return table.map((az) => {
    const i = Math.round((((az - 180 / rotors) % 360) + 360) / (360 / rotors)) % rotors;
    return i;
  });
}

/** 자리 i 가 시계 방향으로 도는가 */
export function spinsCw(i: number, firstCw: boolean) {
  return i % 2 === 0 ? firstCw : !firstCw;
}

export function infoOf(b: SavedBuild): WiringInfo {
  return ((b.airframe as { build?: { wiring?: WiringInfo } }).build?.wiring ?? {}) as WiringInfo;
}

export function firstCwOf(b: SavedBuild): boolean {
  return ((b.airframe as { rotors?: { first_motor_cw?: boolean } }).rotors?.first_motor_cw ?? true) as boolean;
}

export function planFor(b: SavedBuild): Plan {
  const v =
    (b.airframe as { build?: { escType?: string; fcBoard?: string; pdb?: string | null; gps?: boolean } }).build ?? {};
  const rotors = ((b.airframe as { rotors?: { count?: number } }).rotors?.count ?? 4) as number;
  const info = infoOf(b);
  const single = v.escType ? v.escType === "single" : b.class === "mid";
  const fcBoard = v.fcBoard ?? (b.class === "fpv5" ? "stack" : b.class === "agri" ? "box" : "pixhawk");
  const fc: Plan["fc"] = b.class === "fpv5" || fcBoard === "stack" ? "fpv" : fcBoard === "box" ? "agri" : "pixhawk";
  const fw: Firmware = b.class === "fpv5" ? "betaflight" : fc === "agri" ? "agri" : "ardupilot";
  const esc: EscLink = b.class === "fpv5" && !single ? "harness" : fc === "fpv" ? "pads" : "servo";
  const power: PowerPath =
    b.class === "agri" ? "agri" : esc === "harness" ? "harness" : fc === "pixhawk" ? "pm" : "pdb";
  const f4 = fc === "fpv" && /F4/i.test(info.fcMcu ?? "") && !/H7|F7/i.test(info.fcMcu ?? "");
  const frameName = rotors === 4 ? "쿼드 X" : rotors === 6 ? "헥사 X" : rotors === 8 ? "옥토 X" : `${rotors}발`;
  const rxModes: RxMode[] = info.rxModes?.length ? info.rxModes : fc === "agri" ? ["sbus"] : ["crsf", "sbus"];
  // FPV형 비행제어기는 GPS도 패드에 납땜(중형에 FPV형 비행제어기를 쓴 기체 포함)
  const gpsPlug: GpsPlug = fc === "fpv" ? "pads" : (info.gpsPlug ?? "gh10");
  return {
    rotors,
    fw,
    fwName:
      fw === "betaflight"
        ? "Betaflight"
        : fw === "ardupilot"
          ? "ArduPilot(PX4도 같은 순서)"
          : "농업용 비행제어기(JIYI K++)",
    frameName,
    order: motorOrder(fw, rotors),
    firstCw: firstCwOf(b),
    esc,
    fc,
    f4,
    power,
    info,
    rxModes,
    gpsPlug,
  };
}

/** 출력 k(0부터)의 보드 표기 */
export function outLabel(p: Plan, k: number): string {
  if (p.fc === "pixhawk") return `MAIN ${k + 1}`;
  if (p.fw === "ardupilot") return `S${k + 1}`;
  return `M${k + 1}`;
}

/** 자리 i 에 이어야 할 출력(0부터)과 모터 번호(1부터) */
export function outputOf(p: Plan, i: number): number {
  return p.order.indexOf(i);
}
export function motorNo(p: Plan, i: number): number {
  return outputOf(p, i) + 1;
}
/** 모터 이름: "모터 2(앞 오른쪽)" — 번호는 그 펌웨어의 모터 번호 */
export function motorLabel(p: Plan, i: number): string {
  return `모터 ${motorNo(p, i)}(${posName(p.rotors, i)})`;
}

// ── 변속기 신호선 → 비행제어기 출력 ──

/** 리드 하나: 어느 출력에(rail: 모터용 MAIN/I/O 또는 보조 FMU), 뒤집혔나, 빨강(+) 선을 남겼나 */
export interface Lead {
  out: number;
  rail?: "main" | "aux";
  flip?: boolean;
  red?: boolean;
}

export function judgeSignal(p: Plan, links: Record<number, Lead>): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  const n = p.rotors;
  // 비행제어기는 출력 k 를 자리 order[k] 모터라고 생각한다: 실제로 그 출력에 꽂힌 모터 = map[order[k]]
  const map = Array.from({ length: n }, () => -1);
  const used = new Set<number>();
  const wrong: string[] = [];
  for (let i = 0; i < n; i++) {
    const l = links[i];
    if (!l) continue;
    if (l.rail === "aux") {
      faults.push({
        kind: "esc_no_sig",
        motor: i,
        why: `${posName(n, i)} 변속기를 FMU PWM OUT(보조 출력)에 꽂음 — 모터 출력으로 설정되지 않아 신호가 없음`,
      });
      continue;
    }
    const want = p.order[l.out];
    if (want === undefined) {
      faults.push({
        kind: "esc_no_sig",
        motor: i,
        why: `${outLabel(p, l.out)} 칸은 이 기체에서 모터 출력이 아님`,
      });
      continue;
    }
    map[want] = i;
    used.add(i);
    if (want !== i)
      wrong.push(
        `${posName(n, i)} 모터를 ${outLabel(p, l.out)}에(그 출력은 ${posName(n, want)} 모터 자리 — 맞는 출력은 ${outLabel(p, outputOf(p, i))})`,
      );
    if (l.flip)
      faults.push({
        kind: "esc_no_sig",
        motor: i,
        why: `${posName(n, i)} 서보 리드를 뒤집어 꽂음 — 신호선이 GND 줄에 닿아 신호가 없음`,
      });
  }
  // 신호가 없는 모터(보조 출력)는 남은 자리에 채운다(어차피 돌지 않는다)
  const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !used.has(i));
  for (let k = 0; k < n; k++) if (map[k] < 0) map[k] = rest.shift() ?? k;
  if (wrong.length) faults.push({ kind: "motor_map", map, why: wrong.join(" · ") });
  if (p.info.escBec) {
    const reds = Object.values(links).filter((l) => l.red && l.rail !== "aux").length;
    if (reds > 1)
      faults.push({
        kind: "bec_parallel",
        why: `변속기 BEC ${reds}개의 빨강 선이 서보 레일에 함께 — 하나만 남기고 빼야 합니다`,
      });
  }
  return { faults, notes };
}

// ── 패드 배선(FPV 비행제어기: 선을 패드에 납땜) ──

export type FcPad = "5V" | "9V" | "VBAT" | "G" | "T1" | "R1" | "T2" | "R2" | "SDA" | "SCL";
/** 패드 전압(V): 전원 패드만 */
export const PAD_V: Partial<Record<FcPad, number>> = { "5V": 5, "9V": 9, VBAT: 25 };

/** 수신기 배선 판정(FPV: 패드) — mode: 수신기 출력 방식, pins: 수신기 핀 → 패드, inverter: SBUS 반전기를 끼움 */
export function judgeRxPads(
  p: Plan,
  mode: RxMode,
  pins: Record<string, FcPad>,
  inverter: boolean,
): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  const maxV = p.info.rxMaxV ?? 5.5;
  const pw = power(pins, maxV, "수신기");
  faults.push(...pw.faults);
  notes.push(...pw.notes);
  if (mode === "crsf") {
    const tx = pins.TX;
    const rx = pins.RX;
    if (tx?.startsWith("T") || rx?.startsWith("R")) faults.push({ kind: "rx_swap", device: "수신기" });
    else if (!tx?.startsWith("R"))
      faults.push({ kind: "rx_port", why: "수신기 TX(조종 신호가 나오는 핀)가 UART RX 패드에 닿지 않음" });
    else if (rx && tx.slice(1) !== rx.slice(1))
      notes.push("CRSF는 같은 UART의 TX·RX를 함께 씁니다(텔레메트리) — 다른 UART에 나눠 이으면 텔레메트리가 안 됩니다");
  } else if (mode === "sbus") {
    const s = pins.SBUS;
    if (!s?.startsWith("R"))
      faults.push({
        kind: "rx_port",
        why: "SBUS는 수신기에서 나오는 신호 — 비행제어기 UART의 RX(R) 패드로 들어가야 합니다",
      });
    else if (p.f4 && !inverter)
      faults.push({
        kind: "rx_port",
        why: "F4 비행제어기는 UART에서 SBUS(반전된 신호)를 뒤집지 못합니다 — 반전기(인버터)가 필요합니다",
      });
    else if (!p.f4 && inverter)
      faults.push({
        kind: "rx_port",
        why: "F7·H7은 UART가 스스로 SBUS를 뒤집습니다 — 반전기를 또 끼우면 두 번 뒤집혀 기본 설정으로는 읽지 못합니다",
      });
  }
  return { faults, notes };
}

/** 전원 핀(5V·GND) 판정 */
function power(pins: Record<string, FcPad>, maxV: number, device: string): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  const v = pins["5V"];
  const g = pins.GND;
  if (v === "G" && g && PAD_V[g]) {
    faults.push({ kind: "polarity", where: `${device} 5V·GND` });
    notes.push("전원(5V)과 접지(GND)를 바꿔 이으면 장치가 탑니다");
  } else if (v && (PAD_V[v] ?? 0) > maxV)
    faults.push(
      device === "GPS"
        ? { kind: "gps_none", why: `GPS 전원을 ${v} 패드(${PAD_V[v]}V)에 — 5V용 GPS가 탐` }
        : { kind: "rx_burn", why: `수신기 전원을 ${v} 패드(${PAD_V[v]}V)에 — 수신기 정격 ${maxV}V보다 높음` },
    );
  else if (!v || !PAD_V[v] || g !== "G")
    faults.push(
      device === "GPS"
        ? { kind: "gps_none", why: "GPS 5V·GND가 전원 패드에 닿지 않아 켜지지 않음" }
        : { kind: "rx_port", why: "수신기 5V·GND가 전원 패드에 닿지 않아 켜지지 않음" },
    );
  return { faults, notes };
}

/** GPS 배선 판정(FPV: 패드) */
export function judgeGpsPads(p: Plan, pins: Record<string, FcPad>): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  const pw = power(pins, 5.5, "GPS");
  faults.push(...pw.faults);
  notes.push(...pw.notes);
  if (pins.TX?.startsWith("T") || pins.RX?.startsWith("R"))
    faults.push({ kind: "gps_none", why: "GPS TX·RX를 같은 것끼리 이음 — 위치를 받지 못함" });
  else if (!pins.TX?.startsWith("R") || !pins.RX?.startsWith("T"))
    faults.push({ kind: "gps_none", why: "GPS TX·RX가 UART 패드에 닿지 않음" });
  if (p.info.gpsCompass !== false && (pins.SDA !== "SDA" || pins.SCL !== "SCL"))
    faults.push({
      kind: "compass_none",
      why: "나침반(I²C)은 SDA → SDA, SCL → SCL(같은 이름끼리) — 엇갈리면 나침반이 잡히지 않음",
    });
  return { faults, notes };
}

// ── 커넥터 포트(Pixhawk·농업용 FC) ──

export interface Port {
  id: string;
  label: string;
  /** 커넥터 모양: GH(1.25mm)·SH(1.0mm)·3핀 서보·전용 */
  conn: "gh" | "sh" | "servo3" | "own";
  pins: number;
  /** 핀 배치(1번부터) */
  pinout?: string[];
  what: string;
}

/** Pixhawk 6C급 포트(PX4 문서의 핀 배치) */
export const PIXHAWK_PORTS: Port[] = [
  {
    id: "POWER1",
    label: "POWER1",
    conn: "gh",
    pins: 6,
    pinout: ["5V", "5V", "전류", "전압", "GND", "GND"],
    what: "전원 모듈 입력",
  },
  {
    id: "POWER2",
    label: "POWER2",
    conn: "gh",
    pins: 6,
    pinout: ["5V", "5V", "전류", "전압", "GND", "GND"],
    what: "두 번째 전원 모듈 입력",
  },
  {
    id: "TELEM1",
    label: "TELEM1",
    conn: "gh",
    pins: 6,
    pinout: ["5V(출력)", "TX", "RX", "CTS", "RTS", "GND"],
    what: "직렬 통신(텔레메트리 무선기)",
  },
  {
    id: "TELEM2",
    label: "TELEM2",
    conn: "gh",
    pins: 6,
    pinout: ["5V(출력)", "TX", "RX", "CTS", "RTS", "GND"],
    what: "직렬 통신(SERIAL2)",
  },
  {
    id: "GPS1",
    label: "GPS1",
    conn: "gh",
    pins: 10,
    pinout: ["5V", "TX", "RX", "SCL", "SDA", "안전 스위치", "스위치 LED", "3.3V", "부저", "GND"],
    what: "GPS + 나침반 + 안전 스위치·부저",
  },
  {
    id: "GPS2",
    label: "GPS2",
    conn: "gh",
    pins: 6,
    pinout: ["5V", "TX", "RX", "SCL", "SDA", "GND"],
    what: "두 번째 GPS(기본)",
  },
  { id: "I2C", label: "I2C", conn: "gh", pins: 4, pinout: ["5V", "SCL", "SDA", "GND"], what: "I²C 센서" },
  { id: "CAN1", label: "CAN1", conn: "gh", pins: 4, pinout: ["5V", "CAN_H", "CAN_L", "GND"], what: "DroneCAN 장치" },
  {
    id: "TELEM3",
    label: "TELEM3",
    conn: "gh",
    pins: 6,
    pinout: ["5V(출력)", "TX", "RX", "CTS", "RTS", "GND"],
    what: "직렬 통신(TELEM3)",
  },
  { id: "CAN2", label: "CAN2", conn: "gh", pins: 4, pinout: ["5V", "CAN_H", "CAN_L", "GND"], what: "두 번째 DroneCAN" },
  { id: "RCIN", label: "RC IN", conn: "servo3", pins: 3, pinout: ["신호", "+5V", "GND"], what: "PPM·SBUS 수신기 입력" },
];

/** 농업용 비행제어기 상자(JIYI K++ 키트 등): 키트 부품마다 전용 커넥터 */
export const AGRI_PORTS: Port[] = [
  { id: "PMU", label: "PMU", conn: "own", pins: 0, what: "전원 관리 장치(PMU) — 배터리 전압으로 FC 전원·전압 감시" },
  { id: "GPS", label: "GPS", conn: "own", pins: 0, what: "GPS·나침반" },
  { id: "LED", label: "LED", conn: "own", pins: 0, what: "상태 LED" },
  { id: "RCIN", label: "RC", conn: "servo3", pins: 3, pinout: ["신호", "+5V", "GND"], what: "수신기(SBUS·PPM)" },
];

/** 전원 모듈(JST-GH 6핀)을 꽂은 포트 판정 */
export function judgePmPort(port: string | null, alt: "bec" | null): { faults: Fault[]; notes: string[] } {
  if (alt === "bec")
    return {
      faults: [
        {
          kind: "fc_unpowered",
          why: "Pixhawk 6C는 서보 레일로 켜지지 않습니다(전원 입력은 POWER1·POWER2·USB) — 전원 모듈 없이 BEC만 레일에 물림",
        },
      ],
      notes: ["전원 모듈이 없으면 배터리 전압·전류도 재지 못해 배터리 경고가 동작하지 않습니다"],
    };
  if (port === "POWER1" || port === "POWER2") return { faults: [], notes: [] };
  return {
    faults: [
      {
        kind: "fc_unpowered",
        why: `전원 모듈 케이블을 ${port ?? "?"}에 꽂음 — 같은 6핀 GH라 들어가지만 전원 입력이 아님(비행제어기가 켜지지 않음)`,
      },
    ],
    notes: [`${port}의 2·3번은 통신 핀 — 전원 모듈의 5V가 그 핀에 들어가 포트가 상할 수 있습니다`],
  };
}

/** GPS 플러그 판정(Pixhawk) */
export function judgeGpsPort(p: Plan, port: string): { faults: Fault[]; notes: string[] } {
  if (p.gpsPlug === "gh10") return port === "GPS1" ? ok() : bad("GPS1(10핀)이 아닌 곳");
  if (p.gpsPlug === "can") {
    if (port === "CAN2")
      return {
        faults: [],
        notes: ["CAN2는 설정에서 따로 켜야 합니다(ArduPilot CAN_P2_DRIVER) — 보통 CAN1에 꽂습니다"],
      };
    return port === "CAN1" ? ok() : bad("CAN이 아닌 포트");
  }
  if (port === "GPS2" || port === "GPS1") return ok();
  if (port.startsWith("TELEM"))
    return {
      faults: [
        {
          kind: "gps_none",
          why: `GPS를 ${port}에 — 같은 6핀 GH라 들어가지만 4·5번 핀이 CTS·RTS라 나침반(I²C)이 없고, GPS로 설정되지 않은 포트라 위치를 받지 못함`,
        },
      ],
      notes: [],
    };
  return bad(port);
  function ok() {
    return { faults: [] as Fault[], notes: [] as string[] };
  }
  function bad(where: string) {
    return { faults: [{ kind: "gps_none", why: `GPS를 ${where}에 꽂음` } as Fault], notes: [] as string[] };
  }
}

/**
 * 수신기 판정(Pixhawk·농업용: 포트)
 * - crsf: 6핀 GH 케이블로 TELEM에(TX·RX 엇갈림), RC IN에는 안 됨(온전한 UART가 필요)
 * - sbus: 3핀으로 RC IN에(Pixhawk RC IN은 SBUS·PPM을 바로 받는다)
 * - pwm: 채널마다 3핀 — PPM 인코더(채널 순서대로)를 거쳐 RC IN에. 인코더 없이 RC IN에는 채널 하나만 들어감
 */
export function judgeRxPort(
  _p: Plan,
  r: { mode: RxMode; port: string; pins?: Record<string, string>; encoder?: boolean; chans?: number[] },
): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  if (r.mode === "crsf") {
    if (!r.port.startsWith("TELEM") && r.port !== "GPS2")
      faults.push({
        kind: "rx_port",
        why: `CRSF·ELRS는 TX·RX가 모두 있는 온전한 UART가 필요합니다 — ${r.port === "RCIN" ? "RC IN" : r.port}로는 조종 신호가 들어가지 않음`,
      });
    else {
      const pins = r.pins ?? {};
      if (pins.TX === "TX" || pins.RX === "RX") faults.push({ kind: "rx_swap", device: "수신기" });
      else if (pins.TX !== "RX" || pins.RX !== "TX")
        faults.push({ kind: "rx_port", why: "수신기 TX·RX가 케이블의 RX·TX 선에 닿지 않음" });
      if (pins["5V"] !== "5V(출력)" || pins.GND !== "GND")
        faults.push({ kind: "rx_port", why: "수신기 5V·GND가 케이블의 5V·GND 선에 닿지 않아 켜지지 않음" });
      // (그 포트는 설정에서 RC 입력으로: ArduPilot SERIALx_PROTOCOL = 23 — 안내문에)
    }
  } else if (r.mode === "sbus") {
    if (r.port !== "RCIN")
      faults.push({
        kind: "rx_port",
        why: "SBUS 수신기는 RC IN에 — 다른 포트는 RC 입력으로 설정되지 않아 신호를 읽지 않음",
      });
  } else {
    if (r.port !== "RCIN") faults.push({ kind: "rx_port", why: "PWM 수신기 신호가 RC IN에 들어가지 않음" });
    else if (!r.encoder)
      faults.push({
        kind: "rx_port",
        why: "PWM 수신기는 채널마다 선이 하나 — RC IN에는 한 채널만 들어가 조종할 수 없습니다. PPM 인코더가 필요합니다",
      });
    else {
      const ch = r.chans ?? [];
      const map = [0, 1, 2, 3].map((k) => ch[k] ?? k);
      if (map.some((c, k) => c !== k))
        faults.push({
          kind: "rx_chmap",
          map,
          why: `PPM 인코더 입력 순서가 채널 순서와 다름 (${map.map((c, k) => `IN${k + 1}←CH${c + 1}`).join(", ")})`,
        });
    }
  }
  return { faults, notes };
}

// ── 방제기 전원: 배터리 두 개 ──

export type AgriTopo = "parallel" | "split" | "series";
export type FcFeed = "A" | "B" | "both";

/**
 * 방제기 전원 판정
 * - parallel: 두 배터리를 전원 보드에서 합친다(전압이 거의 같아야 — 다르면 높은 쪽에서 낮은 쪽으로 큰 전류)
 * - split: 배터리마다 모터 묶음을 따로(한쪽이 먼저 다 되면 그 묶음이 멈춘다 — 묶음마다 시계·반시계가 같은 수여야 요가 버틴다,
 *   비행제어기(PMU)는 두 배터리에서 함께 받아야 한쪽이 다 되어도 꺼지지 않는다)
 * - series: 전압이 두 배 → 변속기가 탄다
 */
export function judgeAgriPower(
  p: Plan,
  r: { topo: AgriTopo; groups: Record<number, "A" | "B">; feed: FcFeed; volts: [number, number] },
): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  const diff = Math.abs(r.volts[0] - r.volts[1]);
  const low: "A" | "B" = r.volts[0] < r.volts[1] ? "A" : "B";
  if (r.topo === "series") {
    faults.push({ kind: "batt_series" });
    return { faults, notes };
  }
  if (r.topo === "parallel") {
    if (diff > 0.3)
      faults.push({
        kind: "batt_mismatch",
        why: `두 배터리 전압 차 ${diff.toFixed(1)}V — 병렬로 잇는 순간 높은 쪽에서 낮은 쪽으로 큰 전류가 흘러 불꽃이 튀고 커넥터가 상함`,
      });
    return { faults, notes };
  }
  const n = p.rotors;
  const groupOf = (g: "A" | "B") => Array.from({ length: n }, (_, i) => i).filter((i) => (r.groups[i] ?? "A") === g);
  for (const g of ["A", "B"] as const) {
    const ms = groupOf(g);
    const cw = ms.filter((i) => spinsCw(i, p.firstCw)).length;
    if (ms.length && cw * 2 !== ms.length)
      faults.push({
        kind: "batt_split",
        motors: ms,
        why: `배터리 ${g} 묶음(${ms.map((i) => posName(n, i)).join("·")})의 시계·반시계 모터 수가 다름 — 배터리가 처지면 한 방향 힘만 줄어 기수가 돕니다`,
      });
  }
  if (groupOf("A").length !== groupOf("B").length)
    notes.push("두 배터리가 맡은 모터 수가 다르면 한쪽이 먼저 바닥납니다 — 같은 수로 나눕니다");
  if (diff > 0.3) {
    faults.push({
      kind: "batt_group",
      motors: groupOf(low),
      after_s: 90,
      fc: r.feed === low,
      why: `배터리 ${low}가 덜 충전된 채(전압 차 ${diff.toFixed(1)}V) — 먼저 바닥나 그 묶음 모터가 멈춤${r.feed === low ? ", 비행제어기도 그 배터리에서만 받아 꺼짐" : ""}`,
    });
  } else if (r.feed !== "both")
    notes.push(
      `비행제어기(PMU) 전원을 배터리 ${r.feed}에서만 받으면 그 배터리가 먼저 다 되었을 때 비행제어기가 꺼집니다 — 두 배터리에서 함께(다이오드로 묶어) 받습니다`,
    );
  return { faults, notes };
}

/**
 * 전원 판에 꽂은 대로 읽은 회로. seat: 선 끝 id → 꽂은 자리(없으면 null)
 * - main0·main1(배터리 A·B 커넥터) → in:A·in:B, mot{i}(모터 전원선) → mot:A0…·mot:B0…, pmu0·pmu1 → tap:A·tap:B
 * - bar0·bar1(구리 막대) → link:pp(A＋와 B＋)·link:nn(A－와 B－)·link:pn(B＋와 A－)
 * missing: 아직 이어지지 않아 끝낼 수 없는 까닭
 */
export function agriCircuit(
  n: number,
  seat: Record<string, string | null | undefined>,
): { topo: AgriTopo; groups: Record<number, "A" | "B">; feed: FcFeed; missing: string | null } {
  const at = (id: string) => seat[id] ?? null;
  const bars = [at("bar0"), at("bar1")];
  const topo: AgriTopo = bars.includes("link:pn") ? "series" : bars.includes("link:pp") ? "parallel" : "split";
  // 계통(판의 왼쪽·오른쪽)에 어느 배터리를 꽂았나
  const batt = (rail: string): "A" | "B" => (at("main0") === `in:${rail}` ? "A" : "B");
  const motors = Array.from({ length: n }, (_, i) => i);
  const groups = Object.fromEntries(motors.map((i) => [i, batt(at(`mot${i}`)?.[4] ?? "A")])) as Record<
    number,
    "A" | "B"
  >;
  const taps = [at("pmu0"), at("pmu1")].filter((x): x is string => !!x).map((x) => batt(x[4]));
  // 병렬이면 두 계통이 한 덩어리라 어느 쪽에서 받아도 두 배터리에서 받는 셈
  const feed: FcFeed = topo === "parallel" || taps.length !== 1 ? "both" : taps[0];
  const missing =
    !at("main0") || !at("main1")
      ? "두 배터리 커넥터를 모두 배터리 입력에 꽂으세요"
      : motors.some((i) => !at(`mot${i}`))
        ? "빠져 있는 모터 전원선이 있습니다"
        : topo === "parallel" && !bars.includes("link:nn")
          ? "＋ 끼리만 이어졌습니다 — 구리 막대 하나를 － 끼리에도 끼우세요"
          : topo !== "series" && !taps.length
            ? "비행제어기 전원선(PMU)이 아직 꽂히지 않았습니다"
            : null;
  return { topo, groups, feed, missing };
}

// ── 방제기 살포 호스 ──

/** 호스가 닿는 자리: 약통 출구 T, 펌프 왼쪽·오른쪽 P1·P2, 유량계 왼쪽·오른쪽 F1·F2, 노즐 분배관 B */
export type HosePort = "T" | "P1" | "P2" | "F1" | "F2" | "B";

/**
 * 살포 호스 판정. flip: 몸체 화살표가 오른쪽 → 왼쪽이면 true(그때는 오른쪽 구멍이 입구)
 * links: 호스마다 이은 두 자리, clamps: 이음마다 클램프를 조였나
 */
export function judgePlumb(
  flip: { pump: boolean; flow: boolean },
  links: [HosePort, HosePort][],
  clamps: boolean[],
): { faults: Fault[]; notes: string[] } {
  const faults: Fault[] = [];
  const notes: string[] = [];
  const linked = (a: HosePort, b: HosePort) => links.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const [pumpIn, pumpOut]: HosePort[] = flip.pump ? ["P2", "P1"] : ["P1", "P2"];
  const [flowIn, flowOut]: HosePort[] = flip.flow ? ["F2", "F1"] : ["F1", "F2"];
  if (!linked("T", pumpIn)) {
    faults.push({ kind: "pump_reversed" });
    if (!linked("T", pumpOut)) notes.push("약통 출구는 펌프 입구로 — 펌프를 거치지 않으면 약이 나오지 않습니다");
  }
  // 유량계: 펌프 쪽(어느 구멍이든)에서 들어와 노즐 분배관으로 나가면 바르다(펌프 방향과 따로 본다)
  const fromPump = (p: HosePort) => linked("P1", p) || linked("P2", p);
  if (!(fromPump(flowIn) && linked(flowOut, "B"))) {
    if (fromPump(flowOut) && linked(flowIn, "B"))
      notes.push("유량계를 거꾸로 이으면 유량을 잘못 측정합니다(살포량 표시가 틀림)");
    else notes.push("유량계를 거치지 않으면 살포량을 측정할 수 없습니다");
  }
  if (clamps.some((c) => !c)) faults.push({ kind: "hose_leak" });
  return { faults, notes };
}

/** 표준 배터리 두 개의 전압(V): 기체마다 정해진 대로(약 절반은 한쪽이 덜 충전) */
export function agriVolts(id: string, cells: number): [number, number] {
  let h = 2166136261;
  for (const c of `${id}:batt`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const full = Math.round(cells * 4.15 * 10) / 10;
  const low = (h >>> 0) % 2 === 0;
  return [full, low ? Math.round((full - cells * 0.25) * 10) / 10 : full - 0.1];
}

/** 분배 보드 → 비행제어기 전원 판정(FPV 개별 변속기): 빨강 선 src(VBAT·5V) → dst(VBAT 입력·5V 패드), 검정 선 → G */
export function judgePdbPower(r: { src: "VBAT" | "5V"; dst: "VBAT" | "5V"; gnd: "G" | "5V" }): {
  faults: Fault[];
  notes: string[];
} {
  if (r.gnd !== "G")
    return {
      faults: [
        { kind: "fc_unpowered", why: "검정(−) 선을 G가 아닌 패드에 — 전원이 돌지 않아 비행제어기가 켜지지 않음" },
      ],
      notes: [],
    };
  if (r.src === "VBAT" && r.dst === "5V")
    return {
      faults: [{ kind: "fc_burn", why: "분배 보드 VBAT(배터리 전압)를 비행제어기 5V 패드에" }],
      notes: [],
    };
  if (r.src === "5V" && r.dst === "VBAT")
    return {
      faults: [
        {
          kind: "fc_unpowered",
          why: "5V를 VBAT 입력에 — 비행제어기의 BEC는 배터리 전압(3~6S)을 받아 5V를 만드는데 5V로는 모자라 켜지지 않음",
        },
      ],
      notes: [],
    };
  return { faults: [], notes: [] };
}
