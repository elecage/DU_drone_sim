// 산림 방제 과정: 산비탈 연습장(지형·미니맵), 8회차 목록, 산림 약량 계산·판단 시나리오, 등고선 전면 방제 데모
import { test, expect, open } from "./fixtures";
import type { Page } from "@playwright/test";

async function toForest(page: Page) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "산림 방제 시작" }).click();
  await expect(page.locator(".panel.hud")).toContainText("수관 위", { timeout: 20_000 });
  await page.getByRole("dialog", { name: "방제 설정" }).getByRole("button", { name: "닫기" }).click();
}

test("산림 방제: 8회차 과정, 산림 약량 계산·판단 시나리오를 맞히면 통과한다", async ({ page, errors }) => {
  void errors;
  // 지형·나무를 그리는 무거운 테스트라 느린 CI에서 3분을 넘길 수 있다
  test.setTimeout(300_000);
  await open(page);
  await toForest(page);
  await expect(page.locator(".scn-map")).toBeVisible();
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await expect(cur).toContainText("드론 산림병해충 방제 과정");
  await expect(cur.locator(".cur-weeks li")).toHaveCount(8);

  await cur.getByRole("button", { name: /3회 약제·희석배수와 약량 계산/ }).click();
  await cur.getByRole("button", { name: "🧮 약량 계산기" }).click();
  const calc = page.getByRole("dialog", { name: "약량 계산기" });
  // 기본값: 7,000m², 10L/ha, 20배 → 약액 7L, 약제 350mL
  await expect(calc).toContainText("7 L");
  await expect(calc).toContainText("350 mL");
  for (const [i, v] of ["7", "500", "50", "1.92", "24"].entries())
    await calc.getByRole("textbox", { name: `문제 ${i + 1} 답` }).fill(v);
  await calc.getByRole("button", { name: "채점" }).click();
  await expect(calc).toContainText("모두 맞혔습니다");
  await calc.getByRole("button", { name: "닫기" }).click();

  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await cur.getByRole("button", { name: /2회 작업 전 준비/ }).click();
  await cur.getByRole("button", { name: "⚖ 작업 판단 시나리오" }).click();
  const judge = page.getByRole("dialog", { name: "작업 판단 시나리오" });
  await expect(judge.locator(".judge-cases > li")).toHaveCount(7);
  const picks = [
    /양쪽 100m 안은/,
    /최소 30m 완충구역/,
    /양봉 농가·양봉협회/,
    /다음 날 일출 후/,
    /고소작업차·제방/,
    /200m 이상/,
    "작업한다",
  ];
  for (const [i, re] of picks.entries())
    await judge
      .getByRole("group", { name: new RegExp(`시나리오 ${i + 1}`) })
      .getByLabel(re, { exact: typeof re === "string" })
      .check();
  await judge.getByRole("button", { name: "채점" }).click();
  await expect(judge).toContainText("모두 맞혔습니다");
});

test("산림 방제 7회차 데모: 나무 위로 올라 등고선을 따라 수관 위에서 살포한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await toForest(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-weeks button", { hasText: "등고선 왕복" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  const hud = page.locator(".panel.hud");
  await expect(page.locator(".demo-banner")).toContainText("나무보다 높이", { timeout: 30_000 });
  await expect(hud).toContainText("💧 살포 중", { timeout: 90_000 });
  // 살포 중에는 수관 위 3~5m(초록) — 낮거나 높으면 빨강
  await expect(hud.locator(".spray-hud .ok", { hasText: "수관 위" })).toBeVisible();
  // 살포 결과에 감수지 평가(구역 안 3곳 × 2장, 구역 밖 풍하 20·30m)
  await page.getByRole("button", { name: "📊 살포 결과" }).click();
  const papers = page.getByRole("table", { name: "감수지 평가" });
  await expect(papers.locator("tr")).toHaveCount(8);
  await expect(papers).toContainText("구역 밖 20m(풍하)");
  await expect(papers).toContainText("개/cm²");
});
