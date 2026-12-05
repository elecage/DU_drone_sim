import { test, expect, open, said } from "./fixtures";

test("회차별 과정이 15회차로 보인다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await expect(page.locator(".cur-weeks > li")).toHaveCount(15);
});

test("측풍 데모는 바람 버팀 조작을 보여 주고 브리핑을 읽는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "측풍" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.locator(".demo-banner")).toContainText("바람 버팀", { timeout: 20_000 });
  expect((await said(page)).join(" ")).toMatch(/바람/);
  await page.getByText("■ 데모 중지").click();
  await expect(page.locator(".demo-banner")).toHaveCount(0);
});
