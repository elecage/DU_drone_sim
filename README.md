# 동서울대학교 드론 1종 교육 시뮬레이터

무인멀티콥터 1종 실기시험 대비 웹 3D 비행 시뮬레이터입니다. 비행 물리와 렌더링은 학생 PC에서 돌고, 웹 앱은 GitHub Pages로 배포하며, 계정·기록·채점 데이터는 Supabase가 맡습니다.

> 현재 상태: **개발 뼈대 v0.1**. 이륙·호버링·기본 기동과 세 가지 시점을 확인할 수 있고, 채점은 호버링 판정 하나만 구현되어 있습니다.

## 구성

| 경로 | 내용 |
|---|---|
| `crates/sim-core` | Rust 비행 물리(1kHz, 결정적), 비행제어기 모델(자세모드·GPS), 규정팩, 자동 채점 |
| `crates/sim-wasm` | sim-core를 브라우저 Web Worker에서 쓰기 위한 WASM 래퍼 |
| `web` | Vite + React + TypeScript + Babylon.js 화면, 키보드·USB 조종기 입력 |
| `web/public/airframes` | 기체 제원 JSON. 지금은 **임시 1종 방제기 값**(D8 확정 전) |
| `rules/ts-1jong.json` | TS 실기시험표준서 기반 규정팩 초안(코스 좌표·허용오차) |
| `supabase/migrations` | DB 스키마와 행 수준 보안(RLS) 정책 |
| `supabase/functions/score` | 공식 채점 Edge Function(뼈대) |

좌표계는 ENU입니다. 원점은 A지점 지면이고 +y가 E지점 방향, +x가 조종자 기준 오른쪽, +z가 위입니다.

## 로컬 실행

준비물: Rust(stable), `wasm32-unknown-unknown` 타깃, wasm-pack, Node.js 22

```bash
rustup target add wasm32-unknown-unknown
```

```bash
cargo install wasm-pack
```

```bash
cargo test --workspace
```

```bash
cd web && npm install && npm run dev
```

Supabase 없이도 오프라인 연습은 됩니다. 연결하려면 `web/.env.example`을 `web/.env.local`로 복사해 값을 채웁니다.

## 조작

- 키보드: 왼쪽 스틱 = W·A·S·D, 오른쪽 스틱 = 방향키. 기본은 모드 2(왼쪽 스틱이 스로틀·러더).
- USB 조종기: 연결하면 자동 인식(표준 배치). 기종별 보정 마법사는 1단계에서 추가합니다.
- 줌: 마우스 휠 또는 `+`/`-`. 시점: 일반 조종 / FPV / 시험감독관.

## 훈련 기능

- **데모 비행**: 이착륙장(H)에서 1종 실기 코스 전체(이륙·호버링·직진/후진·삼각·원주·비상착륙·정상착륙·측풍착륙)를
  자동 조종으로 비행합니다. 데모 조종사도 사람처럼 스틱 입력만 쓰므로, 같은 모드·같은 바람에서 어떻게 조작해야 하는지 보여줍니다.
  화면 위쪽에 현재 기동과 진행률, 노란 공으로 지금 있어야 할 위치가 표시됩니다.
- **기준 경로와 비교**: 노란 선이 기준 경로, 반투명 띠·원통이 허용 범위(수평 1m, 고도 ±0.5m)입니다.
  기록을 끝내면 궤적을 편차 색(초록 = 허용 범위 안, 노랑 = 1~2m, 빨강 = 2m 넘음)으로 다시 그리고,
  위에서 본 경로·시간별 고도 그래프·기동별 편차 표를 보여줍니다. 학생이 자기 속도로 날아도 되도록 시간이 아니라 위치로 맞춰 비교합니다.
- **바람**: 풍속·불어오는 방향·돌풍 세기를 정합니다. 콘 꼭대기의 술과 풍향계, 화면 왼쪽 아래 나침반으로 바람이 보입니다.
  순간 풍속이 약 9~10m/s를 넘으면 기체 최대 기울기(25°)로도 버티기 어렵습니다(임시 제원 기준).
- **로터 하강풍**: 기체가 가까이 오면 콘의 술과 풍향계가 하강풍·지면 유출류에 날립니다(운동량 이론 기반 간이 모델).
- **GPS**: 전원을 켜면 위성을 잡아 위치가 확정되기까지 약 12초 걸리고, 그 전에는 GPS 모드를 골라도 자세모드로 동작합니다.
  GPS 모드는 실제 위치가 아니라 수신기가 알려 준 위치(일반 GPS ±0.5~1m 오차, RTK 수 cm)로 제어합니다.
  시동할 때 홈 지점을 기록하고, **자동 귀환**(귀환 고도 6m까지 상승 → 홈으로 이동 → 착륙)을 쓸 수 있습니다.
  교관은 **GPS 신호 끊김**을 걸어 자세모드 전환 대응을 연습시킬 수 있습니다. 오른쪽 아래 미니맵에 기체·GPS 위치·홈이 보입니다.
- **기체 점검표**: 비행 전·후 점검 항목(`rules/checklist-1jong.json`, 교수 검수 전 초안)을 양호/불량/해당없음으로 표시합니다.
  GPS·바람 항목에는 시뮬레이터의 현재 값이 함께 보입니다. 인쇄·PDF와 빈 양식 인쇄를 지원하고, 점검 결과는 비행 기록과 함께 저장됩니다.
- **자동 채점**: 기록을 끝내면 시험 코스 기준으로 채점합니다(`crates/sim-core/src/scoring.rs`).
  - 정지비행: 정해진 지점에서 위치 1m 이내, 고도 ±0.5m, 기수 ±15°를 **동시에** 지킨 채 5초(E지점 3초) 이상 연속으로 버텼는지
  - 이동 구간: 속도가 0.3m/s 미만으로 떨어진 시간이 0.5초 이상이면 **머뭇거림**, 3초 이상이면 **멈춤**(시작·끝 지점 1m 안은 가감속 구간이라 제외).
    기수가 ±15°를 벗어난 구간, 경로·고도 이탈도 기록합니다.
  - 기준값은 `rules/ts-1jong.json`의 `tolerances`(초안 draft.2)에 있고 교수 검수 후 확정합니다.
- **리플레이**: 방금 기록한 비행은 결과 창의 **▶ 리플레이**, 저장된 비행은 왼쪽 패널 기록 목록의 **▶**로 다시 봅니다(교수는 반 학생 기록도).
  - 시점: 조종자·감독관·추적(기체 뒤)·위(위쪽 = 전방)·옆(고도 변화)·FPV, 그리고 조종자·추적·위·옆 **4분할**
  - 속도 0.25×~8×, 타임라인을 눌러 이동, 한 프레임씩 앞뒤로(키보드: 스페이스 재생/정지, ←/→ 5초, `,`/`.` 한 프레임)
  - 타임라인에 기동 구간과 감점 사건(노랑 = 머뭇거림·기수 이탈, 빨강 = 멈춤·정지비행 미달)이 표시되고, 채점표 행을 누르면 그 시각으로 이동합니다.
  - 기록된 조종 스틱 위치가 선택한 모드(1·2)대로 보입니다.
- **비행 모델**: 모터 6개를 각각 계산합니다(회전수 응답 지연, 추력 ∝ rpm², 지면 효과, 반토크와 모터 기울임에 의한 요 제어,
  기체·로터 항력, 각속도 감쇠). 프로펠러는 모터별 rpm·회전 방향대로 돌고, 빠르게 돌면 회전 원판(잔상)으로 보입니다.
  제원은 `web/public/airframes/*.json`에 있으며, 학교 주력 기체 제원을 받으면 이 파일만 바꿉니다(D8).

## 배포

`main`에 푸시하면 `.github/workflows/deploy.yml`이 GitHub Pages로 배포합니다.

1. 저장소 Settings > Pages > Source를 **GitHub Actions**로 설정
2. Settings > Secrets and variables > Actions > **Variables**에 `SUPABASE_URL`, `SUPABASE_ANON_KEY` 등록
   - `SUPABASE_URL`은 프로젝트 주소 `https://<프로젝트>.supabase.co`입니다(뒤에 `/rest/v1` 없이).
3. `service_role` 키는 저장소 어디에도 넣지 않습니다. Supabase 대시보드의 Edge Function 비밀값으로만 둡니다.

## 로그인·기록 저장 설정 (Supabase)

1. Supabase SQL Editor에서 `supabase/migrations/`의 SQL을 번호 순서대로 한 번씩 실행합니다.
   규정팩이 새 버전으로 바뀌면(예: `0003_rules_draft2.sql`) 그 파일도 실행해야 새 기록이 저장됩니다.
2. **Authentication → URL Configuration**
   - Site URL: `https://elecage.github.io/DU_drone_sim/`
   - Redirect URLs에 위 주소와 로컬 개발 주소 `http://localhost:5173/` 추가
3. **Google 로그인**: Google Cloud Console에서 OAuth 클라이언트(웹 애플리케이션)를 만들고, 승인된 리디렉션 URI에 `https://<프로젝트>.supabase.co/auth/v1/callback`을 넣습니다. 받은 Client ID와 Secret을 Supabase **Authentication → Sign In / Providers → Google**에 입력합니다.
4. 처음 로그인하면 모두 학생 역할입니다. 교수 계정은 SQL Editor에서 지정합니다.

```sql
update public.profiles set role = 'professor'
where id = (select id from auth.users where email = '교수 이메일');
```

비행 기록 원본은 `flight-logs` 버킷에 `{사용자 id}/{비행 id}.f32.gz`로 저장됩니다. 50Hz, 15칸(f32) 평면 배열이며 칸 순서는 `crates/sim-core/src/record.rs`의 `FIELDS`입니다.

## 개발 중 확정 예외

요구사항 정의서에 따라 D6(공식 지원 조종기)과 D8(기준 기체)은 개발 중에 확정합니다.

- 학교 주력 기체 제원을 받으면 `web/public/airframes/`에 새 JSON을 추가하고 `provisional: false`로 둡니다.
- 1차 버전 완료는 실제 제원 반영 후 교관의 비행 모델 검증을 통과해야 인정합니다.
- `rules/ts-1jong.json`의 코스 좌표 중 `verified: false`는 도면 판독값이므로 교수 검수가 필요합니다.

## 라이선스

[MIT](LICENSE)
