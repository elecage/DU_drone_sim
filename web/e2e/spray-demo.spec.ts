// 방제 8회차(결과 평가)는 약액 0L로 시작하지만(채우기는 학생 몫), 데모는 약액을 채우고 실제로 뿌리며 난다
import { test, expect, open } from "./fixtures";

test("방제 8회차 데모: 빈 탱크 회차여도 약액을 채우고 살포하며 비행한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  await page.getByRole("dialog", { name: "방제 설정" }).getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-weeks button", { hasText: "실무 결과 평가" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("약액 10.0 / 10 L", { timeout: 20_000 });
  await expect(hud).toContainText("💧 살포 중", { timeout: 60_000 });
  await expect(page.getByText("약액이 떨어졌습니다")).toHaveCount(0);
});
