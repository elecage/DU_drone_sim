// 시설물 점검(교량·고층건물): 과정 고르기 → 점검 상태 줄 → 회차 8개 → 3회차 데모가 결함을 정면에서 찾아 보고하고 문항에 답한다
import { test, expect, open } from "./fixtures";

test("시설물 점검: 8회차, 3회차 데모가 외벽 결함을 찾아 보고하고 보고 카드 문항에 답한 뒤 귀환한다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(330_000);
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "시설물 점검 시작" })
    .click();
  const bar = page.getByLabel("점검 상태");
  await expect(bar).toContainText("찾음 0/6", { timeout: 20_000 });
  // 현장 고르기: 교량(거더교·현수교·사장교)·건물(아파트·사무용 빌딩·상가) 6곳
  const siteBtn = page.getByRole("button", { name: /🏗 / });
  await siteBtn.click();
  const sites = page.getByRole("dialog", { name: "점검 현장 고르기" });
  await expect(sites.locator(".fpv-course")).toHaveCount(6);
  await sites.locator(".fpv-course", { hasText: "현수교" }).getByRole("button", { name: "이 현장으로" }).click();
  await expect(bar).toContainText("현수교", { timeout: 20_000 });
  await expect(siteBtn).toContainText("현수교");
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(8);
  await page.locator(".cur-weeks button", { hasText: "정면 촬영과 결함 발견" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  // 회차 준비가 고층건물로 옮긴다
  await expect(bar).toContainText("고층건물", { timeout: 20_000 });
  await expect(bar).toContainText("찾음 1/6", { timeout: 240_000 });
  await expect(bar).toContainText("오보 0");
  // 데모가 결함 정면에서 보고하고 문항에 모두 맞게 답한 뒤 귀환해 결과를 연다
  const result = page.getByRole("dialog", { name: "점검 결과" });
  await expect(result).toBeVisible({ timeout: 90_000 });
  await expect(result).toContainText("정면(15° 안)에서 보고1/1");
  await expect(result).toContainText(/문항 [23]\/[23]/);
});
