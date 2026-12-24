# 작업 규칙

- 사용자에게는 한국어로 답한다. 화면 문구도 학생이 바로 알아듣도록 쉬운 한국어로 쓴다.
- Supabase 비밀 키(`sb_secret_…`)·service_role 키·DB 비밀번호는 저장소·채팅 어디에도 넣지 않는다.
  공개 저장소이고 `VITE_` 값은 사이트 코드에 그대로 실리므로, 브라우저에는 공개 키(Publishable/anon)만 넣는다.
- 머지는 사용자가 요청할 때만 한다. `main`에 들어가면 학생이 쓰는 사이트가 바로 배포되기 때문이다.
- 운영 Supabase의 데이터·스키마를 바꾸는 일도 되돌리기 어려우므로 먼저 사용자에게 확인한다.

## 확인 방법

바꾼 부분에 맞는 검사를 돌리고, 돌리지 못했거나 실패한 검사는 결과와 함께 그대로 알린다.
테스트를 건너뛰거나 기대값만 맞춰 통과시키지 않는다. 요청대로 할 수 없으면 우회하지 말고 이유를 말한다.

- Rust(저장소 루트): `cargo test --workspace`, 하나만: `cargo test -p sim-core <테스트 이름>`
- 웹(`web/`): `npm run lint`, `npm run format:check`, `npm run test:unit`, `npm run build`(타입 검사 포함)
- E2E(`web/`, 빌드 후): `npx playwright test e2e/<파일>.spec.ts`. 전체는 25분쯤 걸리므로 CI에 맡긴다.

## 머지 전 코드 리뷰

1. CI의 `build`와 `e2e (1/6)`~`(6/6)`이 모두 통과해야 한다.
2. `review` 검사(`.github/workflows/claude-review.yml`)는 인증 Secret이 없으면 리뷰를 건너뛰고도 초록색(성공)이 된다.
   색만 보지 말고 PR에 Claude의 요약 댓글이 있는지 확인한다.
3. 댓글이 없으면 직접 `/code-review`를 한다. 있으면 요약과 인라인 댓글을 읽는다.
4. 맞는 지적은 고쳐서 올리고 다시 리뷰한다. PR에 달린 지적이 틀렸으면 이유를 PR 댓글로 남긴다.
