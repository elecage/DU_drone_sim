// 과정 비행 기록·리플레이: 방제·FPV에서 기록하고 다시 보면 과정 장치 상태(약액·살포, 게이트)가 그때처럼 나오고, 시험 채점표는 없다
import { test, expect, open, takeOff } from "./fixtures";
import type { Page } from "@playwright/test";

async function pick(page: Page, name: string) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: `${name} 시작` })
    .click();
}

test("방제: 기록하고 리플레이하면 살포 상태(약액·살포 중)가 그때처럼 나온다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "방제 실무");
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await settings.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "● 기록 시작" }).click();
  await takeOff(page);
  await page.keyboard.press("KeyF");
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("💧 살포 중", { timeout: 10_000 });
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(3000);
  await page.keyboard.up("ArrowUp");
  await page.keyboard.press("KeyF");
  await expect(hud).toContainText("살포 꺼짐");
  await page.getByRole("button", { name: "■ 기록 종료" }).click();
  const rec = page.getByRole("dialog", { name: "비행 기록 결과" });
  await expect(rec).toBeVisible();
  await rec.getByRole("button", { name: "▶ 리플레이" }).click();
  const bar = page.getByRole("region", { name: "리플레이" });
  await expect(bar).toBeVisible();
  // 과정 비행은 시험 채점표가 없다
  await expect(bar.getByRole("button", { name: "채점표" })).toHaveCount(0);
  // 과정 비행에는 실기시험 채점표가 없다: 숨길 버튼이 없으니 패널도 나오지 않아야 한다
  await expect(page.locator(".exam-panel")).toHaveCount(0);
  // 다시 보는 동안 상태 정보에 그때의 약액·살포가 나온다
  await expect(hud).toContainText("약액", { timeout: 10_000 });
  await expect(hud).toContainText("💧 살포 중", { timeout: 30_000 });
  await bar.getByRole("button", { name: /닫기/ }).click();
  await expect(bar).toHaveCount(0);
});

test("FPV: 기록하고 리플레이하면 FPV 상태(다음 게이트)가 나온다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "FPV 비행");
  await expect(page.locator(".fpv-osd")).toContainText("다음 게이트", { timeout: 20_000 });
  await page.getByRole("button", { name: "● 기록 시작" }).click();
  await takeOff(page);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "■ 기록 종료" }).click();
  const rec = page.getByRole("dialog", { name: "비행 기록 결과" });
  await rec.getByRole("button", { name: "▶ 리플레이" }).click();
  await expect(page.getByRole("region", { name: "리플레이" })).toBeVisible();
  await expect(page.locator(".fpv-osd")).toContainText("다음 게이트");
});
