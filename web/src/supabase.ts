import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { secretKeyReason } from "./keyCheck";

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

/**
 * 로그인 오류를 알기 쉬운 말로. Supabase가 돌려준 원문도 함께 보여 준다(설정 문제를 찾을 수 있게).
 */
export function explainAuthError(code: string | null, desc: string | null): string {
  const raw = [code, desc].filter(Boolean).join(": ");
  const d = (desc ?? "").toLowerCase();
  let hint = "로그인하지 못했습니다.";
  if (code === "access_denied" || d.includes("denied")) hint = "Google 로그인이 취소되었거나 거부되었습니다.";
  else if (d.includes("database error saving new user"))
    hint = "가입 처리 중 DB 오류입니다. 관리자가 supabase/migrations의 SQL을 순서대로 모두 실행했는지 확인해야 합니다.";
  else if (d.includes("api key") || d.includes("apikey"))
    hint =
      "Supabase 키 설정 오류입니다. GitHub 저장소 변수 SUPABASE_ANON_KEY에 이 프로젝트의 공개 키(Publishable key)를 넣어야 합니다(비밀 키 금지).";
  else if (d.includes("exchange external code") || d.includes("client"))
    hint =
      "Google 연동 설정 오류입니다. Supabase의 Google Client ID·Secret과 Google Cloud의 리디렉션 URI를 확인해야 합니다.";
  else if (d.includes("not enabled") || d.includes("unsupported provider"))
    hint = "Supabase에서 Google 로그인이 켜져 있지 않습니다.";
  else if (d.includes("signups not allowed") || d.includes("signup"))
    hint = "새 가입이 막혀 있습니다(Supabase Authentication 설정에서 가입 허용 필요).";
  return raw ? `${hint} (${raw})` : hint;
}

/**
 * 로그인하고 돌아온 주소(#error_description=… 또는 ?error_description=…)에 실려 온 오류를 꺼낸다.
 * Supabase 클라이언트는 이 오류를 조용히 삼켜 "아무 반응 없음"처럼 보이므로, 클라이언트를 만들기 전에 읽어 두고
 * 주소에서는 지운다(새로고침해도 같은 오류가 다시 뜨지 않게).
 */
function takeAuthRedirectError(): string | null {
  if (typeof window === "undefined") return null;
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const get = (k: string) => hash.get(k) ?? query.get(k);
  const code = get("error_code") ?? get("error");
  const desc = get("error_description");
  if (!code && !desc) return null;
  for (const k of ["error", "error_code", "error_description"]) {
    hash.delete(k);
    query.delete(k);
  }
  const q = query.toString();
  const h = hash.toString();
  window.history.replaceState(null, "", window.location.pathname + (q ? `?${q}` : "") + (h ? `#${h}` : ""));
  return explainAuthError(code, desc);
}

/** 배포 설정 문제(비밀 키를 넣음 등). 있으면 서버에 연결하지 않고 이유를 보여 준다 */
const keyProblem = secretKeyReason(anonKey);
export const configError = keyProblem
  ? `배포 설정 오류: VITE_SUPABASE_ANON_KEY(GitHub 저장소 변수 SUPABASE_ANON_KEY)가 ${keyProblem}. 관리자는 Supabase에서 그 키를 폐기하고 공개 키로 바꿔야 합니다.`
  : null;
const ready = !!(url && anonKey && !keyProblem);

/** 이번에 로그인하고 돌아왔을 때 생긴 오류(없으면 null) */
export const authRedirectError = ready ? takeAuthRedirectError() : null;

/** 설정이 없으면 null: 로그인·기록 저장 없이 오프라인 연습만 된다. */
export const supabase: SupabaseClient | null = ready ? createClient(url!, anonKey!) : null;
