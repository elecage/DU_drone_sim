// 수동 측정(CI 제외: *.spec.ts가 아니다): 수색 회차 데모를 고정 seed 여러 개로 끝까지 돌려 한 줄씩 결과를 찍는다.
// 회차·seed마다 찾음/전체, 비행 시간(분), 끝 배터리, 오보, 보류 이유(디브리핑 문장에서)를 남긴다.
// 실행 예(저장소에 넣지 않는 설정 파일로, 포트 4191):
//   npx playwright test -c pw.measure.local.ts --reporter=line
// 설정 파일 예: { ...base, testDir: "e2e/measure", testMatch: /\.measure\.ts$/, timeout: 40 * 60_000,
//   projects: [{ name: "m", use: { baseURL: "http://localhost:4191/" } }], webServer: [{ command: "npx vite preview --port 4191 ..." }] }
// 회차를 고르려면 SEARCH_WEEKS="4,8", seed를 고르려면 SEARCH_SEEDS="7,13,42" 환경 변수를 쓴다.
import { test, expect, open, said } from "../fixtures";

/** 회차 번호 → 회차 단추에 보이는 제목(curriculum-search.json) */
const WEEKS: Record<number, string> = {
  4: "발견 보고",
  5: "야간 열화상 수색",
  7: "비 오는 날 수색",
  8: "평가: 야간 산림 수색",
  9: "탐색 패턴(확대 정방형)",
  10: "구조 물품 투하",
};
const weeks = (process.env.SEARCH_WEEKS ?? "4,7,8").split(",").map(Number);
const seeds = (process.env.SEARCH_SEEDS ?? "7,13,42").split(",").map(Number);
/** 한 번 돌리는 데 기다리는 최대 시간(실시간, 분) */
const CAP_MIN = Number(process.env.SEARCH_CAP_MIN ?? 25);

for (const week of weeks)
  for (const seed of seeds)
    test(`수색 ${week}회차 seed ${seed}`, async ({ page, errors }) => {
      void errors;
      test.setTimeout((CAP_MIN + 3) * 60_000);
      await page.addInitScript((s) => {
        (window as unknown as { __searchDemoSeed?: number }).__searchDemoSeed = s;
      }, seed);
      await open(page);
      await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
      await page
        .getByRole("dialog", { name: "교육 과정 고르기" })
        .getByRole("button", { name: "수색·구조 시작" })
        .click();
      const bar = page.getByLabel("수색 상태");
      await expect(bar).toContainText("찾음 0/", { timeout: 20_000 });
      await page.getByRole("button", { name: "📚 회차별 과정" }).click();
      await page.locator(".cur-weeks button", { hasText: WEEKS[week] }).first().click();
      await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
      const t0 = Date.now();
      const done = (s: string[]) => s.find((x) => /데모를 마칩니다|데모를 멈춥니다|디브리핑/.test(x));
      let end: string | undefined;
      while (Date.now() - t0 < CAP_MIN * 60_000) {
        end = done(await said(page));
        if (end) break;
        await page.waitForTimeout(2000);
      }
      // 디브리핑은 문장마다 나눠 말하므로 끝까지 말한 뒤 이어 붙인다
      await page.waitForTimeout(5000);
      if (end) {
        const all = await said(page);
        end = all.slice(all.indexOf(end)).join(" ");
      }
      const text = (await bar.textContent()) ?? "";
      const found = /찾음 (\d+)\/(\d+)/.exec(text);
      const falseN = /오보 (\d+)/.exec(text)?.[1] ?? "?";
      const batt = /🔋 (\d+)%/.exec(text)?.[1] ?? "?";
      const flight = /비행 (\d+):(\d+)/.exec(text);
      const minutes = flight ? (Number(flight[1]) + Number(flight[2]) / 60).toFixed(1) : "?";
      const lines = await said(page);
      // 보류 이유: 디브리핑의 "보류" 문장, 없으면 '보류' 자막
      const holds =
        /보류 \d+명[^.]*\./.exec(end ?? "")?.[0] ??
        lines
          .filter((x) => x.includes("보류"))
          .slice(-2)
          .join(" / ");
      const line = [
        `week ${week}`,
        `seed ${seed}`,
        `found ${found ? `${found[1]}/${found[2]}` : "?"}`,
        `min ${minutes}`,
        `battery ${batt}%`,
        `false ${falseN}`,
        `end ${end ? "ok" : "timeout"}`,
        `holds ${holds || "-"}`,
        `missed-seen ${/보고하지 못한 사람 (\d+)명/.exec(end ?? "")?.[1] ?? "0"}`,
      ].join(" | ");
      console.log(`[measure] ${line}`);
    });
