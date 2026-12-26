# 교육 시나리오(과정) 구조와 추가 방법

시뮬레이터는 **공통 비행 기반**(sim-core 비행 물리·비행제어기·조종기 입력·기체 제원·3D 화면·음성·기록·리플레이·계정) 위에
**시나리오**(교육 과정)를 얹는 구조입니다. 시나리오마다 연습장(지도)·임무 장치·채점·과정 자료가 다릅니다.

| 시나리오 | 상태 | 연습장 | 임무 장치·채점 | 과정 자료 |
|---|---|---|---|---|
| 🎓 1종 실기시험 (`exam1`) | 사용 중 | 실기시험장(`rules/ts-1jong.json` 코스) | 코스 기준 경로·정지비행·기수·모드 채점(`course.rs`, `scoring.rs`) | `rules/curriculum-1jong.json` 15회차 |
| 🌾 방제 실무 (`spray`) | 사용 중 | 방제 연습장(`maps/practice-paddy.json`) | 살포 장치·살포량 격자·비산(`spray.rs`), 운용 기준(`rules/spray-basic.json`) | `rules/curriculum-spray.json` 18회차: 실무 1~8(`docs/spraying-curriculum.md`) + 심화 9~15(작업 계획·자동 비행(`spray/plan.ts`, wasm `start_auto`·`auto_pause`)·사람 접근 개입·배터리·약액 소진 중단점 귀환·GPS 끊김) + 경사지·장애물 16~18(다랑이·전선 `maps/terrace-paddy.json`) |
| 🌲 산림 방제 (`forest`) | 사용 중 | 산비탈 소나무림(`maps/forest-pest.json`, 지형·임분·피해목은 `terrain.rs`의 `pest`) | 방제와 같은 살포 장치(`spray.rs`)에 수관 높이 = 지면 + 임분 높이, 조종자 거리·등고선 가로지름 판정, 운용 기준(`rules/forest-pest.json`) | `rules/curriculum-forest.json` 8회차(`docs/forest-pest.md`) |
| 🥽 FPV 비행 (`fpv`) | 사용 중 | 난이도별 코스 4개(`maps/fpv-1-intro` ~ `fpv-4-adv.json`) + 편집기로 만든 내 코스 | 220mm급 FPV 쿼드(`fpv-220mm.json`, 앵글·아크로), 카메라 기울기·시야각, 게이트 통과·랩 시간·깃발 기둥·코스 데모(`fpv.rs`) | `rules/curriculum-fpv.json` 8회차 |
| 🔍 수색·구조 (`search`) | 사용 중 | 수색 지형 6가지(`maps/search-river`·`coast`·`tidal`·`forest`·`valley`·`reservoir.json`, 높이·물·밀물·나무는 `terrain.rs`가 생성) | 400mm급 쿼드(`quad-400mm.json`), 짐벌 카메라 시야·본 곳 격자·숨은 대상·발견 보고(`search.rs`), 보조 화면·열화상 | `rules/curriculum-search.json` 8회차 |
| 🛰 순찰·감시 (`recon`) | 사용 중 | 무작위 도심 시가지(`web/src/scenario/cityGen.ts`, 붙은 건물·큰길·골목·차량·보행자), 실제 지형 바탕 송도 센트럴파크(OpenStreetMap, [recon-songdo.md](recon-songdo.md)) | 순찰 경로점 통과, 어디서·언제 일어날지 모르는 상황을 조준점으로 발견 보고(오보·건물 가림)·상황 보고 문항, 건물 충돌, 다니는 차·보행자, 추력 기반 배터리 소모·예비량·귀환 착륙(`recon.rs`), 짐벌 보조 화면 | `rules/curriculum-recon.json` 8회차 |
| 🏗 시설물 점검 (`inspect`) | 사용 중 | 교량(`maps/inspect-bridge.json`: 바닥판·거더·교각·교대)·20층 건물(`maps/inspect-tower.json`) | 400mm급 쿼드, 위로도 보는 짐벌, 구조물 상자(공중 바닥판은 `Sim.slabs`: 충돌·아래 GPS 음영), 결함(균열·박리·철근 노출·백태·누수) 조준 보고·균열 폭으로 정한 식별 거리·정면 각·이격 거리 1.5m(`inspect.rs`), 보고 카드(종류·폭 등급·부재, 균열 폭은 확대 사진에 눈금을 맞춰 픽셀 수 × 픽셀 크기로 측정: `web/src/ui/CrackMeasure.tsx`), 점검 계획(scan)을 따라 보이는 결함만 보고하는 데모 조종사(`web/src/scenario/inspectPilot.ts`) | `rules/curriculum-inspect.json` 8회차 |

## 화면

- 처음 열면 **교육 과정 고르기**(`web/src/ui/ScenarioPicker.tsx`)가 나오고, 고른 과정은 다음에 열 때 이어집니다(`localStorage`).
- 왼쪽 위 상태 줄의 **과정 버튼**(예: `🌾 방제 실무 ▾`)으로 언제든 바꿉니다(모의 평가·리플레이 중에는 잠김).
  그 옆 표시(자유 연습·데모·회차 연습·모의 평가)는 과정 안에서 지금 하는 일입니다.
- 툴바는 **공통**(시점·ATTI/GPS·시동·조종기·모드·음성·기체 소리·화면 표시·바람)과 **과정 전용**(실기시험: 데모·모의 평가·가이드·회차 과정·코스 방향·점검…,
  방제: 살포·방제 설정·살포 결과·살포 지도…)으로 나뉩니다.

## 새 시나리오를 더하는 순서

1. **목록**: `web/src/scenario/scenarios.ts`의 `SCENARIOS`에 항목을 넣습니다(처음에는 `status: "soon"`으로 카드만).
2. **연습장 지도**: `maps/<id>.json`(조종자·이착륙장·구역·대상 위치). 3D는 `web/src/scene/`에 연습장 클래스를 만들고
   `SimScene`에 들어가기/나가기(방제의 `enterSpray`/`exitSpray`처럼: 시험장 숨기기, 조종자 시점 옮기기)를 둡니다.
3. **임무 장치·판정**: 물리·판정은 `crates/sim-core/src/<id>.rs`(결정적, 테스트 가능)에 두고 `Sim`에 `Option<…>`으로 붙입니다.
   WASM 래퍼(`crates/sim-wasm`)에 설정·상태·결과 함수를 더하고, `worker.ts`·`client.ts`·`protocol.ts`에 메시지를 더합니다.
4. **기준값**: 운용·채점 기준은 `rules/<id>-*.json`(초안 표시, 교수 검수 후 확정).
5. **화면**: 과정 전용 툴바·상태 정보(HUD)·설정·결과 창을 `web/src/ui/<Id>.tsx`로 만들고 `App.tsx`의 과정별 툴바에 넣습니다.
   `switchScenario`에 들어가기/나가기를 연결하고 `status: "ready"`로 바꿉니다.
6. **과정 자료(필수)**: 모든 과정은 회차별 과정과 데모 비행을 갖습니다. `rules/curriculum-<id>.json`(1종 과정과 같은 모양: 설명·데모·단계 확인)을 만들고
   `web/src/curriculum/curriculum.ts`의 `CURRICULA`에 넣습니다(`Record<ScenarioId, Course>`라 빠지면 타입 오류). 과정 툴바에 **📚 회차별 과정** 버튼을 둡니다.
   - 데모 동작: 시험 기동·이동·고도·기수·착륙 외에 `fly`(3D 좌표로 곧장, 진행 방향 기수), `spray`(살포 스위치), `camera`(짐벌 각·줌·열화상), `report`(발견 보고).
   - 지도·임무에 따라 달라지는 데모는 표시(`{"op": "fpv_course"}`, `{"op": "search_demo", "legs", "reports"}`, `{"op": "recon_demo", "observe"}`)로 두고
     `web/src/scenario/demos.ts`·`FpvCourse::demo_ops`가 지금 지도·실종자 자리로 풀어 씁니다.
   - 단계 확인 조건은 `StepCheck`(공통: 시동·비행·고도·위치·기수·속도, 방제: 약액·살포·적정 면적, FPV: 시점·아크로·게이트·랩, 수색: 짐벌·줌·열화상·본 면적·발견·오보, 순찰: 경로점·관찰·상황 보고 문항 수·배터리·임무 완수).
7. **테스트**: sim-core 단위 테스트 + `web/e2e/<id>.spec.ts`(과정 고르기 → 임무 → 결과 → 다른 과정으로).

## 시나리오별 메모(준비 중)

- **FPV 비행(2차 완료)**: 난이도별 코스·코스 데모·편집기·8회차 과정까지. 다음은 매끄러운 레이싱 선 데모(멈추지 않고), 실내·숲 코스, 배터리 소모, 고스트(최고 랩 따라 비행하기), 아크로 기동 데모.
- **수색·구조(2차 완료)**: 우리나라 지형 4가지(강·해안가·갯벌·산림), 높이·물·밀물, 나무 가림·열화상. 다음은 실제 지형 자료(DEM·정밀도로지도), 수색 패턴 안내선(확장 사각), 구조 물품 투하, 야간.
- **순찰·감시(2차 완료: 도심 시가지·경찰 상황)**: 다음은 지점 선회(오빗) 자동 비행·연습, 움직이는 대상(도주 차량) 추적, 야간(열화상) 순찰.

공통으로 필요한 것: 카메라 짐벌 모델과 보조 화면(PIP), 배터리 소모 모델, 실제 지형 지도(공공 데이터, `docs/spraying-sim-plan.md`의 지도 파이프라인).
