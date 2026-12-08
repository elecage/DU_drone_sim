// 모든 교육 과정에 회차별 과정·데모가 있다. 수색 데모는 실종자를 찾아 보고하고, 정찰 데모는 순찰하며 상황을 찾아 보고한다
import { test, expect, open } from "./fixtures";

const pick = async (page: import("@playwright/test").Page, from: RegExp, name: string) => {
  await page.getByRole("button", { name: from }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: `${name} 시작` })
    .click();
};

test("수색·구조 과정: 10회차, 4회차 데모가 실종자 1명을 찾아 보고한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, /교육 과정: 1종 실기시험/, "수색·구조");
  const bar = page.getByLabel("수색 상태");
  await expect(bar).toContainText("찾음 0/3", { timeout: 20_000 });
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(10);
  await page.locator(".cur-weeks button", { hasText: "발견 보고" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.getByText("4회차 데모 · 발견 보고")).toBeVisible({ timeout: 20_000 });
  await expect(bar).toContainText("찾음 1/3", { timeout: 100_000 });
  await expect(bar).toContainText("오보 0");
});

test("정찰·감시 과정: 11회차, 3회차 데모가 상황을 찾아 보고하고(보고 카드·숫자키), 단계별 연습은 발견을 확인한다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(340_000);
  await open(page);
  await pick(page, /교육 과정: 1종 실기시험/, "정찰·감시");
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("발견 0건", { timeout: 20_000 });
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(11);
  await page.locator(".cur-weeks button", { hasText: "짐벌로 상황 찾기" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(bar).toContainText(/발견 [1-5]건/, { timeout: 240_000 });
  // 찾으면 보고 카드가 열리고 숫자키로 지금 문항에 답한다(메뉴를 열 필요 없음)
  const card = page.getByRole("dialog", { name: "상황 보고" });
  await expect(card).toContainText("현장 상황은 무엇인가요?");
  await page.keyboard.press("Digit1");
  await expect(card.getByRole("radiogroup").first().getByRole("radio").first()).toBeChecked();
  // 단계별 연습: 발견 조건이 보인다
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  await expect(page.locator(".panel.coach")).toContainText("상황 1건 발견 보고");
});
