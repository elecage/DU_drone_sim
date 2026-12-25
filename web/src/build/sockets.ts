// 비행제어기 소켓·패드 표(그림 없이): 3D 모델(scene/connectors.ts)과 배선 작업(ui/WiringTasks.tsx)이 함께 쓴다.

/**
 * 플러그·소켓 모양: GH(1.25mm)·SH(1.0mm)·3핀 서보·벗긴 선 끝(패드)·바나나·콘덴서 다리·멀티미터 탐침,
 * 방제기: 배터리 2극 커넥터(main)·모터 전원 2극(mpow)·비행제어기 전원 2핀(tap)·구리 연결 막대(bar)·호스 끝(hose)
 */
export type Shape =
  "gh" | "sh" | "servo" | "wire" | "bullet" | "cap" | "probe" | "main" | "mpow" | "tap" | "bar" | "hose";

/** Pixhawk 6C 윗면 소켓: [id, 이름, 핀 수, x(mm, 오른쪽), z(mm, 앞)] */
export const PX6C: [string, string, number, number, number][] = [
  ["port:POWER1", "POWER1", 6, -13.3, 0],
  ["port:DSM", "DSM", 3, 1.2, 0],
  ["port:USB", "USB", 4, 14.6, 0],
  ["port:POWER2", "POWER2", 6, -13.3, -7.5],
  ["port:GPS2", "GPS2", 6, 1.2, -7.5],
  ["port:CAN1", "CAN1", 4, 14.6, -7.5],
  ["port:GPS1", "GPS1", 10, -10.8, -14.8],
  ["port:SBUSOUT", "SBUS OUT", 3, 3.6, -14.8],
  ["port:CAN2", "CAN2", 4, 14.6, -14.8],
  ["port:TELEM1", "TELEM1", 6, -13.3, -22.2],
  ["port:TELEM2", "TELEM2", 6, -0.1, -22.2],
  ["port:TELEM3", "TELEM3", 6, 13.2, -22.2],
  ["port:RCGH", "PPM/SBUS RC", 5, -6.5, -29.5],
  ["port:I2C", "I2C", 4, 7, -29.5],
  ["port:FMUPWM", "FMU PWM OUT", 10, -10.8, -36.9],
  ["port:IOPWM", "I/O PWM OUT", 10, 10.8, -36.9],
];

/** 이미 케이블이 꽂혀 있는 소켓(분배판·수신기 변환 케이블) */
const BUSY = new Set(["port:FMUPWM", "port:IOPWM", "port:RCGH"]);
/** Pixhawk 6C 윗면 소켓 id 전부(이미 꽂힌 것 빼고) */
export const PX6C_SOCKETS = PX6C.map(([id]) => id).filter((id) => !BUSY.has(id));

/** 소켓·패드의 모양·핀 수(이 플러그가 들어가는지는 모양과 핀 수로 정해진다) */
export function socketInfo(id: string): { shape: Shape | "own"; pins: number; name: string } {
  const px = PX6C.find(([k]) => k === id);
  if (px) return { shape: "gh", pins: px[2], name: px[1] };
  if (id === "port:RCIN") return { shape: "servo", pins: 3, name: "RC IN" };
  if (id === "sock:esc") return { shape: "sh", pins: 8, name: "ESC 소켓(8핀 SH)" };
  if (id === "sock:vtx") return { shape: "sh", pins: 6, name: "HD 영상 송신기 소켓(6핀 SH)" };
  if (/^out:/.test(id)) return { shape: "servo", pins: 3, name: id };
  if (/^bullet/.test(id)) return { shape: "bullet", pins: 1, name: id };
  const agri = AGRI_SPOTS.find(([re]) => re.test(id));
  if (agri) return { shape: agri[1], pins: 1, name: agri[2] };
  if (/^(pad:|batt)/.test(id)) return { shape: "wire", pins: 1, name: id.replace("pad:", "") };
  return { shape: "own", pins: 0, name: id.replace("port:", "") };
}

/** 방제기 전원 판·배터리 커넥터·살포 계통의 꽂는 자리 */
const AGRI_SPOTS: [RegExp, Shape, string][] = [
  [/^in:/, "main", "배터리 입력"],
  [/^mot:/, "mpow", "모터 전원 출력"],
  [/^tap:/, "tap", "비행제어기 전원 출력"],
  [/^link:/, "bar", "연결 기둥"],
  [/^cell:/, "probe", "배터리 커넥터 구멍"],
  [/^hose:/, "hose", "호스 꼭지"],
];
