// 브라우저에 넣으면 안 되는 Supabase 키(비밀 키·service_role)를 알아본다.
// 빌드(vite.config.ts)와 앱(supabase.ts)이 함께 쓴다. 키 값은 어디에도 출력하지 않는다.

/** 공개하면 안 되는 키이면 그 이유, 괜찮으면 null */
export function secretKeyReason(key: string | undefined): string | null {
  const k = key?.trim();
  if (!k) return null;
  if (k.startsWith("sb_secret_"))
    return "비밀 키(sb_secret_…)입니다. 공개 키(Publishable key, sb_publishable_…)를 넣어야 합니다";
  const parts = k.split(".");
  if (parts.length === 3 && parts[0].startsWith("eyJ")) {
    try {
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as { role?: string };
      if (claims.role === "service_role")
        return "service_role 키입니다. 공개 키(anon 또는 Publishable key)를 넣어야 합니다";
    } catch {
      // JWT가 아니면 판단하지 않는다
    }
  }
  return null;
}
