// 공식 채점 Edge Function (Deno).
//
// POST { flight_id } — 호출한 사람의 로그인(JWT)으로 비행 기록 행과 Storage의 원본 로그를 읽고
// (본인 기록·교수는 반 학생 기록만 읽힘: 행 수준 보안), 브라우저와 같은 sim-core WASM으로 다시 채점해
// flights.server_score 에 기록한다. server_score는 서버(service_role)만 쓸 수 있다(0009 트리거).
// 학생 PC가 올린 auto_score를 믿지 않기 위해서다. 모의 평가의 최종 점수(final_score)는 교수가 확정한다(D9).
//
// 배포: .github/workflows/functions.yml (WASM을 deno 대상으로 빌드한 뒤 supabase functions deploy score)
// 환경 변수 SUPABASE_URL·SUPABASE_ANON_KEY·SUPABASE_SERVICE_ROLE_KEY 는 Supabase가 함수에 자동으로 넣어 준다
// (저장소에는 키를 두지 않는다).
import { createClient } from "npm:@supabase/supabase-js@2";
import * as wasm from "./wasm/sim_wasm.js";
import { gunzipLog, rescore, type ClientExam } from "./rescore.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("Authorization");
  if (!auth) return reply({ error: "unauthorized", message: "로그인이 필요합니다" }, 401);
  let flightId: string;
  try {
    flightId = String((await req.json()).flight_id ?? "");
  } catch {
    return reply({ error: "bad_request" }, 400);
  }
  if (!/^[0-9a-f-]{36}$/i.test(flightId)) return reply({ error: "bad_request", message: "flight_id가 없습니다" }, 400);

  const url = Deno.env.get("SUPABASE_URL")!;
  // 읽기는 호출한 사람 권한으로(남의 기록은 행 수준 보안이 막는다)
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: flight, error } = await user
    .from("flights")
    .select("id, kind, rules_id, rules_version, log_path, auto_score")
    .eq("id", flightId)
    .maybeSingle();
  if (error) return reply({ error: "db", message: error.message }, 500);
  if (!flight) return reply({ error: "not_found", message: "기록이 없거나 볼 권한이 없습니다" }, 404);
  if (!flight.log_path) return reply({ error: "no_log", message: "원본 로그가 없습니다" }, 422);

  const { data: pack, error: pe } = await user
    .from("rules_packs")
    .select("body")
    .eq("id", flight.rules_id)
    .eq("version", flight.rules_version)
    .single();
  if (pe || !pack) return reply({ error: "rules", message: pe?.message ?? "규정팩이 없습니다" }, 500);

  const dl = await user.storage.from("flight-logs").download(flight.log_path);
  if (dl.error || !dl.data) return reply({ error: "log", message: dl.error?.message ?? "로그를 받지 못했습니다" }, 500);

  let score;
  try {
    const data = await gunzipLog(dl.data);
    const client = (flight.auto_score as { exam?: ClientExam } | null)?.exam;
    score = rescore(wasm, JSON.stringify(pack.body), data, client);
  } catch (e) {
    return reply({ error: "score", message: e instanceof Error ? e.message : String(e) }, 422);
  }

  // 쓰기는 서버 권한으로(server_score는 학생·교수가 쓸 수 없다)
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { error: ue } = await admin
    .from("flights")
    .update({ server_score: score, server_scored_at: new Date().toISOString() })
    .eq("id", flightId);
  if (ue) return reply({ error: "db", message: ue.message }, 500);
  return reply(score);
});
