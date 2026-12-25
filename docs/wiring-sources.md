# 조립 작업대 배선 — 설계 메모와 근거

조립 작업대의 배선 단계(변속기 신호선·수신기·GPS·비행제어기 전원·방제기 배터리)를 실제 커넥터·포트·전원 경로대로 만든 근거.
코드: `web/src/build/wiring.ts`(판정), `web/src/build/sockets.ts`·`web/src/scene/connectors.ts`(소켓 자리·커넥터 3D), `web/src/ui/WiringTasks.tsx`(작업 화면), `crates/sim-core/src/buildfaults.rs`(비행 결과).

## 기체 종류별 배선

| 기체                                   | 변속기 신호                                      | 비행제어기 전원                                        | 수신기                                                                | GPS                                            |
| -------------------------------------- | ------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------- | ---------------------------------------------- |
| FPV 4-in-1 스택(Betaflight)            | 8핀 JST-SH 케이블(VBAT·GND·전류·TLM·M1~M4)       | 같은 케이블의 VBAT → FC 자체 BEC(5V·9V)                | 패드: CRSF는 UART TX↔RX 엇갈림, SBUS는 R 패드(F4는 반전기)            | 패드: UART 엇갈림 + I²C SDA·SCL 같은 이름끼리  |
| FPV 개별 변속기 + PDB(Betaflight)      | 신호선을 FC 패드 M1~M4에 납땜(모터 번호대로)     | PDB VBAT → FC VBAT 입력, 또는 PDB 5V(BEC) → FC 5V 패드 | 위와 같음                                                             | 위와 같음                                      |
| 중형 Pixhawk + 개별 변속기 + PDB + PM  | 3핀 서보 리드 → I/O PWM OUT(MAIN) 1~, 흰 선 S 줄 | 전원 모듈 6핀 JST-GH → POWER1(또는 POWER2)             | SBUS·PPM → RC IN, CRSF → TELEM(온전한 UART), PWM → PPM 인코더 → RC IN | 10핀 GH → GPS1, 6핀 GH → GPS2, DroneCAN → CAN1 |
| 방제기(농업용 FC 상자 + 일체형 추진계) | 신호선 → FC 출력 M1~(모터 번호대로)              | 배터리 두 개: 병렬 / 두 계통, PMU는 두 배터리에서 함께 | SBUS → RC                                                             | 키트 GPS 전용 커넥터 → GPS 포트                |

## 모터 번호·회전 방향(펌웨어 기본)

- ArduPilot 쿼드 X: 1 앞오른쪽 CCW · 2 뒤왼쪽 CCW · 3 앞왼쪽 CW · 4 뒤오른쪽 CW.
  헥사 X: 1 오른쪽 CW · 2 왼쪽 CCW · 3 앞왼쪽 CW · 4 뒤오른쪽 CCW · 5 앞오른쪽 CCW · 6 뒤왼쪽 CW.
  출처: ArduPilot `libraries/AP_Motors/AP_MotorsMatrix.cpp`(MOTOR_FRAME_TYPE_X, YAW_FACTOR_CCW = 1), 위키 `copter/source/docs/connect-escs-and-motors.rst`.
- PX4: `ROMFS/px4fmu_common/init.d/airframes/4001_quad_x`, `6001_hexa_x`의 `CA_ROTORn_PX/PY/KM`(KM 양수 = 반시계, `control_allocator/module.yaml`) — 쿼드 X·헥사 X 모두 ArduPilot과 같은 번호·방향.
- Betaflight 쿼드 X(기본 props in): M1 뒤오른쪽 CW · M2 앞오른쪽 CCW · M3 뒤왼쪽 CCW · M4 앞왼쪽 CW.
  출처: `src/main/flight/mixer_init.c` mixerQuadX(REAR_R·FRONT_R·REAR_L·FRONT_L), `docs/Mixer.md`(YAW 1.0 = CCW), ArduPilot의 BF_X 정의도 같음.
- 그래서 새로 저장하는 조립 기체는 앞오른쪽 모터가 반시계(`first_motor_cw = false`, 옥토 X만 true). 예전에 저장한 기체는 그대로 둔다.
- 농업용 FC(JIYI K++)의 모터 순서는 확인할 수 있는 자료를 찾지 못했다 — 화면에 "설명서의 기체 그림을 따를 것, 이 연습 기체는 ArduPilot 순서로 설정되었다고 봄"이라고 밝힌다.

## Pixhawk 6C 포트·전원

- 전원 입력은 POWER1·POWER2(JST-GH 6핀: 5V·5V·전류·전압·GND·GND)와 USB뿐. 서보 레일(VDD_SERVO)은 FC 전원이 아니다. 출처: PX4 `flight_controller/pixhawk6c.md`(Voltage Ratings), `assembly/quick_start_pixhawk6c.md`(핀 배치, I/O PWM Out = 모터 신호·GND).
- TELEM(6핀: 5V·TX·RX·CTS·RTS·GND)·GPS2(6핀: 5V·TX·RX·SCL·SDA·GND)·GPS1(10핀, 안전 스위치·부저 포함). 같은 6핀이라 꽂히지만 기능이 다르다.
- X500 V2 + 6C 조립: PM02 → POWER1, 텔레메트리 → TELEM1, GPS → GPS1, ESC 커넥터는 흰 선이 위로(PX4 `frames_multicopter/holybro_x500v2_pixhawk6c.md`).
- 서보 레일 전원: Pixhawk는 레일에 전원을 주지 않는다, 레일에는 전원을 하나만 — 두 ESC BEC를 병렬로 물리면 서로 다투고 스위칭 잡음이 GPS·RC 수신을 방해할 수 있어 하나만 남기고 빨강 선을 뺀다(ArduPilot `common-powering-the-pixhawk.rst`).

## 비행제어기·커넥터 모양(3D)

- Pixhawk 6C: 겉 크기 84.8 × 44 × 12.4mm, 소켓 자리·이름은 PX4 문서(`flight_controller/pixhawk6c.md`)의 사진·장착 방향 도면에서 잰 값(±0.5mm쯤).
- 변속기 신호선은 본체가 아니라 I/O PWM OUT·FMU PWM OUT(10핀 GH)에서 나온 분배판의 3핀 헤더에, SBUS·PPM 수신기는 PPM/SBUS RC 소켓의 변환 케이블 끝 3핀(RC IN)에 꽂는다. 분배판·변환 케이블을 놓은 자리는 연습용으로 정했다.
- FPV 비행제어기는 특정 제품이 아니라 흔한 배치(36mm, 구멍 30.5mm, 뒤 8핀 SH, 옆 USB-C, 양옆 패드)로 그렸다. 패드 순서는 제품마다 다르니 화면에서도 글자를 읽고 잇게 한다.
- 농업용 상자의 커넥터 배치는 실물 도면을 찾지 못해 단순하게 그렸다.
- 플러그는 모양(GH 1.25mm·SH 1.0mm·3핀)과 핀 수가 같은 소켓에만 들어간다.

## 수신기(검증한 것)

- CRSF·ELRS·SRXL2는 온전한 UART(TX·RX)가 필요 — Pixhawk 6C의 RCIN으로는 안 되고 TELEM 등 직렬 포트에(SERIALx_PROTOCOL = 23). 출처: ArduPilot `common-rc-systems.rst`, `common-holybro-pixhawk6C.rst`.
- PPM·SBUS·i-BUS는 RCIN(Pixhawk의 PPM/SBUS 입력)에 바로. 출처: 같은 문서, PX4 quick start("PPM or SBUS receivers connect to the PPM/SBUS input").
- 채널마다 선이 하나인 PWM 수신기는 PPM 인코더를 거쳐야 한다(PX4 quick start, ArduPilot `common-ppm-encoders-new.rst`). Betaflight 문서도 병렬 PWM 수신기는 피하라고 한다(`docs/Rx.md`).
- SBUS는 반전된 신호: F4 보드의 UART는 반전을 고를 수 없어 외부 반전기가 필요, F7·H7은 UART가 스스로 뒤집는다(ArduPilot `common-rc-systems.rst`, `common-sbus-out.rst`; Betaflight `docs/Rx.md`).
- "SBUS를 쓰려면 PPM→PWM 변환기가 필요하다"는 말은 비행제어기에 이을 때는 맞지 않는다. 변환기가 필요한 경우는 두 가지:
  ① PWM 출력만 있는 수신기를 비행제어기 하나의 RC 입력에 이을 때 → PWM→PPM 인코더(또는 PWM→SBUS 변환기),
  ② 비행제어기 없이 SBUS로 서보·변속기를 바로 움직일 때 → SBUS→PWM 디코더(ArduPilot `common-sbus-out.rst`).
  비행제어기의 SBUS 입력에는 SBUS를 바로 잇고, F4 보드 UART만 반전기가 필요하다. 작업대는 이대로 만들었다(반전기·PPM 인코더를 부품함에 둠).
- 카탈로그의 ELRS·Crossfire 수신기는 CRSF와 SBUS 출력을 고를 수 있게 했다(ArduPilot RC 시스템 표: CRSF·ELRS → SBUS/CRSF). RadioMaster ER6은 PWM + CRSF. i-BUS(FlySky) 수신기는 카탈로그에 없어 고를 수 없다.

## 방제기 배터리 두 개

방제용 기체는 배터리를 두 개 쓰는 경우가 많고(용량·전류), 잇는 방법에 따라 위험이 다르다. 이 판단은 일반 전기 원리(병렬 연결 시 전압 차에 의한 평형 전류, 직렬 연결 시 전압 합)와 사용자가 알려 준 현장 구성을 따른 것으로, 특정 기체의 제조사 설명서로 확인하지 못했다.

- 병렬(전원 보드에서 합침): 전압이 거의 같아야 한다 — 다르면 잇는 순간 큰 전류(작업대 기준 0.3V 넘게 차이 나면 결함으로 본다, 이 값은 연습용 가정).
- 두 계통(배터리마다 모터 묶음): 묶음마다 시계·반시계 모터 수가 같아야 한쪽 배터리가 처져도 요가 버틴다. 비행제어기(PMU)는 두 배터리에서 함께(다이오드 OR) 받아야 한쪽이 먼저 다 되어도 꺼지지 않는다. 덜 충전된 배터리를 그대로 쓰면 그 묶음이 먼저 멈춘다(시뮬레이터: 90초 뒤).
- 직렬: 전압이 두 배(12S 두 개 → 24S) — 변속기가 탄다.
- 3D 전원 판(`web/src/scene/agri.ts`)은 특정 제품이 아니라 하는 일대로 그린 연습용 모양이다. 병렬·두 계통·직렬을 버튼으로 고르지 않고, 기둥 네 개(A＋ B＋ A－ B－)를 구리 막대로 어떻게 잇느냐로 정해지게 했다. － 끼리만 이으면 접지를 함께 쓰는 두 계통으로 본다.
- 배터리 커넥터는 노란 2극 XT 모양으로 그렸다. 실제 방제기 배터리는 AS150U처럼 신호선이 함께 든 커넥터를 쓰기도 한다.

## 방제기 살포 호스

- 펌프·유량계는 몸체 화살표(흐름 방향)를 보고 잇는다. 펌프·유량계·노즐 분배관의 모양과 놓인 자리는 연습용으로 정했다(제품 도면으로 확인하지 못함).
- 약통 쪽과 노즐 분배관 쪽 호스는 한쪽이 이미 이어진 채 나오고, 학생은 나머지 끝 네 개를 끼우고 클램프를 조인다.

## 결함과 비행 결과(sim-core)

| 결함                    | 비행·설정에서                                                          |
| ----------------------- | ---------------------------------------------------------------------- |
| motor_map(엇갈린 출력)  | 비행제어기 명령이 다른 모터로 → 이륙 순간 뒤집힘, 모터 시험에서 드러남 |
| esc_no_sig              | 그 모터가 돌지 않음(뒤집은 서보 리드·보조 출력)                        |
| rx_port·rx_burn·rx_swap | 수신 신호 없음 → 시동 불가                                             |
| fc_unpowered·fc_burn    | 비행제어기가 켜지지 않음/탐 → 시동 불가                                |
| gps_none·compass_none   | GPS 위치 없음 → GPS 모드·귀환 불가(자세모드)                           |
| bec_parallel            | 15초마다 약 2초 GPS 끊김(잡음)                                         |
| rx_chmap                | 스틱이 다른 축을 움직임                                                |
| batt_series             | 시동 불가(변속기 탐)                                                   |
| batt_mismatch           | 작업대 기록만(불꽃·커넥터 손상)                                        |
| batt_group              | 정한 시간 뒤 그 묶음 모터 정지(FC를 그쪽에서만 받았으면 전원 꺼짐)     |
| batt_split              | 30초 뒤 같은 방향 모터 묶음만 힘이 줄어 기수가 돎                      |
