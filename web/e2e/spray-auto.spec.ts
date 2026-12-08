// 방제 2단계 자동 비행: 작업 계획(필지 자동 경로) → 자동 비행이 줄마다 살포 → 스틱을 움직이면 일시정지(수동 개입) → 재개 → 그만두기
import { test, expect, open, takeOff } from "./fixtures";

test("방제 자동 비행: 계획 → 자동 살포 → 수동 개입 일시정지 → 재개", async ({ page, errors }) => {
  void errors;
  test.setTimeout(300_000);
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await settings.getByRole("button", { name: "닫기" }).click();

  await page.getByRole("button", { name: "🧭 작업 계획" }).click();
  const plan = page.getByRole("dialog", { name: "작업 계획" });
  // 0.3ha 논, 남북 줄, 줄 간격 = 살포폭 5m → 10줄
  await expect(plan).toContainText("10줄");
  await expect(plan.getByRole("button", { name: "▶ 자동 비행 시작" })).toBeDisabled();
  await plan.getByRole("button", { name: "A-B 반자동" }).click();
  await expect(plan.getByRole("button", { name: "A 지정" })).toBeVisible();
  await plan.getByRole("button", { name: "필지 자동 경로" }).click();

  await takeOff(page);
  await expect(plan.getByRole("button", { name: "▶ 자동 비행 시작" })).toBeEnabled({ timeout: 10_000 });
  await plan.getByRole("button", { name: "▶ 자동 비행 시작" }).click();
  const banner = page.locator(".demo-banner");
  await expect(banner).toContainText("자동 비행", { timeout: 15_000 });
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("💧 살포 중", { timeout: 90_000 });

  // 스틱을 움직이면 일시정지
  await page.keyboard.down("ArrowRight");
  await expect(banner).toContainText("직접 조종 중", { timeout: 10_000 });
  await page.keyboard.up("ArrowRight");
  await expect(hud).not.toContainText("💧 살포 중", { timeout: 10_000 });
  await banner.getByRole("button", { name: "▶ 재개" }).click();
  await expect(banner).not.toContainText("직접 조종 중");
  await banner.getByRole("button", { name: "■ 자동 비행 그만두기" }).click();
  await expect(banner).toHaveCount(0);
});
