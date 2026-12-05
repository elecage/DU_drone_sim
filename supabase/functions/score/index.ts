// 공식 채점 Edge Function (Deno). 아직 뼈대만 있다.
//
// 계획:
// 1. 요청의 JWT로 사용자 확인, flights 행과 Storage의 원본 로그를 읽는다.
// 2. 브라우저와 같은 sim-core WASM(채점 함수)으로 다시 채점한다. 학생 PC 결과를 믿지 않기 위해서다.
// 3. auto_score를 기록한다. 연습(practice)은 final_score까지 바로 확정, 모의시험은 교수 확정 대기(D9).
//
// 배포: supabase functions deploy score

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  return Response.json(
    { error: "not_implemented", message: "공식 채점은 2단계에서 구현합니다." },
    { status: 501 },
  );
});
