// 방제 심화(자동 비행) 과정: 4회차 목록, 자동 경로 데모가 살포, 3회차 사람 접근 → 3초 안에 멈추면 통과
import { test, expect, open, takeOff } from "./fixtures";
import type { Page } from "@playwright/test";

async function toCourse(page: Page) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "방제 심화(자동 비행) 시작" })
    .click();
  await expect(page.locator(".panel.hud")).toContainText("약액", { timeout: 20_000 });
  await page.getByRole("dialog", { name: "방제 설정" }).getByRole("button", { name: "닫기" }).click();
}

test("방제 심화: 4회차 과정, 자동 경로 데모가 살포하며 난다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await toCourse(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await expect(cur).toContainText("드론 방제 심화(자동 비행) 과정");
  await expect(cur.locator(".cur-weeks li")).toHaveCount(4);
  await cur.locator(".cur-weeks button", { hasText: "작업 계획과 필지 자동 경로" }).click();
  await cur.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.locator(".panel.hud")).toContainText("💧 살포 중", { timeout: 120_000 });
});

test("방제 심화 3회차: 자동 비행 중 사람이 들어오면 3초 안에 멈춰야 다음 단계", async ({ page, errors }) => {
  void errors;
  test.setTimeout(400_000);
  await open(page);
  await toCourse(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await cur.locator(".cur-weeks button", { hasText: "자동 비행 감시와 수동 개입" }).click();
  await cur.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  const coach = page.locator(".panel.coach");
  await expect(coach).toContainText("이륙", { timeout: 20_000 });
  await takeOff(page);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1200);
  await page.keyboard.up("KeyW");
  await expect(coach).toContainText("자동 비행을 시작", { timeout: 20_000 });
  await page.getByRole("button", { name: "🧭 작업 계획" }).click();
  await page.getByRole("dialog", { name: "작업 계획" }).getByRole("button", { name: "▶ 자동 비행 시작" }).click();
  await expect(coach).toContainText("사람이 들어오면", { timeout: 20_000 });
  // 사람 접근 알림 → 바로 스틱을 움직여 멈춘다
  await expect(page.locator(".toasts")).toContainText("사람이 논으로 들어옵니다", { timeout: 240_000 });
  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(400);
  await page.keyboard.up("ArrowLeft");
  await expect(page.locator(".toasts")).toContainText("잘 멈췄습니다", { timeout: 10_000 });
  await expect(coach).toContainText("재개해 끝까지", { timeout: 10_000 });
});
