import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages 프로젝트 사이트는 https://<계정>.github.io/<저장소>/ 경로에서 열린다.
// 배포 워크플로가 VITE_BASE=/<저장소>/ 를 넘긴다. 로컬 개발은 "/".
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react()],
  worker: { format: "es" },
  server: {
    // 저장소 루트의 rules/ 규정팩 JSON을 import 하기 위해 상위 폴더 접근 허용
    fs: { allow: [".."] },
  },
  build: { target: "es2022" },
});
