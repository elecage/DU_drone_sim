// 모든 교육 과정에 회차별 과정·데모가 있다. 수색 데모는 실종자를 찾아 보고하고, 정찰 데모는 신고 지점을 관찰한다
import { test, expect, open } from "./fixtures";

const pick = async (page: import("@playwright/test").Page, from: RegExp, name: string) => {
  await page.getByRole("button", { name: from }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: `${name} 시작` })
    .click();
};

test("수색·구조 과정: 8회차, 4회차 데모가 실종자 1명을 찾아 보고한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, /교육 과정: 1종 실기시험/, "수색·구조");
  const bar = page.getByLabel("수색 상태");
  await expect(bar).toContainText("찾음 0/3", { timeout: 20_000 });
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(8);
  await page.locator(".cur-weeks button", { hasText: "발견 보고" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.getByText("4회차 데모 · 발견 보고")).toBeVisible({ timeout: 20_000 });
  await expect(bar).toContainText("찾음 1/3", { timeout: 100_000 });
  await expect(bar).toContainText("오보 0");
});

test("정찰·감시 과정: 8회차, 3회차 데모가 신고 지점을 관찰하고, 단계별 연습은 관찰을 확인한다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(260_000);
  await open(page);
  await pick(page, /교육 과정: 1종 실기시험/, "정찰·감시");
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("관찰 0/3", { timeout: 20_000 });
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(8);
  await page.locator(".cur-weeks button", { hasText: "짐벌로 신고 지점 관찰" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(bar).toContainText(/관찰 [1-3]\/3/, { timeout: 160_000 });
  // 단계별 연습: 관찰 조건이 보인다
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  await expect(page.locator(".panel.coach")).toContainText("신고 지점 1곳 관찰");
});
