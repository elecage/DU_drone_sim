import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// anon 키는 공개해도 되는 값이다. 데이터 보호는 DB의 행 수준 보안(RLS)이 맡는다.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** 설정이 없으면 null: 로그인·기록 저장 없이 오프라인 연습만 된다. */
export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;

/** 소셜 로그인(요구사항 D12). Supabase 대시보드에서 Google 제공자를 켜야 한다. */
export async function signInWithGoogle() {
  if (!supabase) throw new Error("Supabase 설정이 없습니다");
  return supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: window.location.href },
  });
}
