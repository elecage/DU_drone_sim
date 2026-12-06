import { defineConfig, loadEnv, type UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import { secretKeyReason } from "./src/keyCheck.ts";

type Info = { isEntry: boolean; importers: readonly string[] } | null;
const reached = new Map<string, boolean>();
/** 시작 스크립트에서 정적 import만으로 닿는 모듈인가(동적 import로만 쓰이는 것은 제외) */
function reachedStatically(id: string, ctx: { getModuleInfo(id: string): Info }): boolean {
  const known = reached.get(id);
  if (known !== undefined) return known;
  reached.set(id, false); // 순환 import 대비
  const info = ctx.getModuleInfo(id);
  const yes = !!info && (info.isEntry || info.importers.some((i) => reachedStatically(i, ctx)));
  reached.set(id, yes);
  return yes;
}

// GitHub Pages 프로젝트 사이트는 https://<계정>.github.io/<저장소>/ 경로에서 열린다.
// 배포 워크플로가 VITE_BASE=/<저장소>/ 를 넘긴다. 로컬 개발은 "/".
export default defineConfig(({ mode }) => {
  // 비밀 키가 공개 사이트에 실려 나가지 않게 빌드를 멈춘다(VITE_로 시작하는 값은 모두 브라우저 코드에 들어간다)
  const key = loadEnv(mode, process.cwd(), "VITE_").VITE_SUPABASE_ANON_KEY;
  const bad = secretKeyReason(key);
  if (bad) throw new Error(`VITE_SUPABASE_ANON_KEY가 ${bad}. 이 키는 공개되면 안 되므로 빌드를 멈춥니다.`);
  return config;
});

const config = {
  base: process.env.VITE_BASE ?? "/",
  plugins: [react()],
  worker: { format: "es" },
  server: {
    // 저장소 루트의 rules/ 규정팩 JSON을 import 하기 위해 상위 폴더 접근 허용
    fs: { allow: [".."] },
  },
  build: {
    target: "es2022",
    // 바뀌는 일이 드문 라이브러리는 따로 묶어, 앱만 고쳐 다시 배포해도 브라우저 캐시를 그대로 쓰게 한다.
    // (Babylon 3D 엔진이 약 1.2MB로 가장 크다. 첫 화면에 필요하므로 지연 로딩은 하지 않는다.)
    chunkSizeWarningLimit: 1400,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name(id, ctx) {
                // Babylon이 필요할 때만 불러오는 셰이더·텍스처 로더는 지금처럼 따로 둔다
                if (!reachedStatically(id, ctx)) return null;
                if (/node_modules[\\/]@babylonjs[\\/]/.test(id)) return "babylon";
                if (/node_modules[\\/]@supabase[\\/]/.test(id)) return "supabase";
                if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "react";
                return null;
              },
            },
          ],
        },
      },
    },
  },
} satisfies UserConfig;
