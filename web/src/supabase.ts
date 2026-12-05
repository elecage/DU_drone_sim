import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// anon(publishable) 키는 공개해도 되는 값이다. 데이터 보호는 DB의 행 수준 보안(RLS)이 맡는다.
/**
 * 프로젝트 주소만 쓴다(https://<프로젝트>.supabase.co). 대시보드의 REST 주소(…/rest/v1)를 넣어도 동작하도록 뒤쪽 경로를 떼어 낸다.
 * 경로가 붙어 있으면 로그인 주소가 …/rest/v1/auth/v1/authorize 가 되어 "No API key found" 오류가 난다.
 */
export function projectUrl(raw: string | undefined): string | undefined {
  const u = raw?.trim().replace(/\/+$/, "");
  return u?.replace(/\/(rest|auth|storage)\/v1$/, "");
}

const url = projectUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** 설정이 없으면 null: 로그인·기록 저장 없이 오프라인 연습만 된다. */
export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;
