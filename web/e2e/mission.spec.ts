// 임무 종료 조건: 방제는 착륙해 시동을 끄면(기준 미달이면 미완), 수색은 추락하면 실패로 임무가 끝나고 "새 임무"로 다시 시작한다
import { test, expect, open, takeOff, crash } from "./fixtures";
import type { Page } from "@playwright/test";

async function pick(page: Page, name: string) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: `${name} 시작` })
    .click();
}

test("방제: 살포하고 착륙해 시동을 끄면 임무 종료(미완), 새 임무로 다시", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "방제 실무");
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await settings.getByRole("button", { name: "닫기" }).click();
  await takeOff(page);
  await page.keyboard.press("KeyF");
  await expect(page.locator(".panel.hud")).toContainText("💧 살포 중", { timeout: 10_000 });
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(2500);
  await page.keyboard.up("ArrowUp");
  await page.keyboard.press("KeyF");
  const end = page.getByRole("dialog", { name: "임무 종료" });
  await expect(end).toHaveCount(0);
  // 내려와 스로틀을 계속 내리면 시동이 꺼진다
  await page.keyboard.down("KeyS");
  await expect(end).toBeVisible({ timeout: 30_000 });
  await page.keyboard.up("KeyS");
  await expect(end).toContainText("임무 종료 · 미완");
  await expect(end).toContainText("적정");
  await end.getByRole("button", { name: /새 임무/ }).click();
  await expect(end).toHaveCount(0);
});

test("수색: 추락하면 임무 종료(실패)", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "수색·구조");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 20_000 });
  await takeOff(page);
  await crash(page);
  const end = page.getByRole("dialog", { name: "임무 종료" });
  await expect(end).toContainText("임무 종료 · 실패", { timeout: 15_000 });
  await expect(end).toContainText("추락");
});
