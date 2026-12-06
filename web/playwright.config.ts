// 웹 E2E: 빌드된 앱(vite preview)을 헤드리스 Chromium으로 띄워 주요 흐름을 확인한다.
// 먼저 `npm run build`로 dist를 만든 뒤 `npm run e2e`.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://localhost:4173/",
    viewport: { width: 1400, height: 850 },
    trace: "off",
    // WebGL을 GPU 없이 그린다(CI·컨테이너)
    launchOptions: { args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  projects: [
    { name: "app", testIgnore: /account\.spec\.ts/ },
    // 로그인·회원 관리: 가짜 Supabase 주소로 띄운 개발 서버에서, 요청은 테스트가 가로채 대신 답한다
    { name: "account", testMatch: /account\.spec\.ts/, use: { baseURL: "http://localhost:4174/" } },
  ],
  webServer: [
    {
      command: "npx vite preview --port 4173 --strictPort",
      url: "http://localhost:4173/",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: "npx vite --port 4174 --strictPort --bypass-lock",
      url: "http://localhost:4174/",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { VITE_SUPABASE_URL: "http://supabase.e2e.test", VITE_SUPABASE_ANON_KEY: "e2e-anon-key" },
    },
  ],
});
