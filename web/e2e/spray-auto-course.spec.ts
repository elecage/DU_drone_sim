// 방제 실무 심화(자동 비행) 9~15회차: 회차 목록, 자동 경로 데모가 살포, 11회차 사람 접근 → 3초 안에 멈추면 통과,
// 12회차 약액 소진 → 중단점 저장·귀환, 14회차 GPS 끊김 → 자동 비행 중지
import { test, expect, open, takeOff } from "./fixtures";
import type { Page } from "@playwright/test";

async function toCourse(page: Page) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  await expect(page.locator(".panel.hud")).toContainText("약액", { timeout: 20_000 });
  await page.getByRole("dialog", { name: "방제 설정" }).getByRole("button", { name: "닫기" }).click();
}

test("방제 심화(9~15회차): 자동 경로 데모가 살포하며 비행한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await toCourse(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await expect(cur).toContainText("드론 방제 실무 과정");
  await expect(cur.locator(".cur-weeks li")).toHaveCount(18);
  await cur.locator(".cur-weeks button", { hasText: "작업 계획과 필지 자동 경로" }).click();
  await cur.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.locator(".panel.hud")).toContainText("💧 살포 중", { timeout: 120_000 });
});

test("방제 11회차(심화): 자동 비행 중 사람이 들어오면 3초 안에 멈춰야 다음 단계", async ({ page, errors }) => {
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

async function startAutoLesson(page: Page, title: string) {
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await cur.locator(".cur-weeks button", { hasText: title }).click();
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
  return coach;
}

test("방제 12회차(심화): 약액이 떨어지면 중단점을 저장하고 돌아온다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(400_000);
  await open(page);
  await toCourse(page);
  const coach = await startAutoLesson(page, "약액 소진과 중단점 이어 하기");
  await expect(page.locator(".toasts")).toContainText("약액이 떨어졌습니다", { timeout: 240_000 });
  await expect(coach).toContainText("이착륙장에 내려 시동을 끄세요", { timeout: 10_000 });
  // 돌아와 내리면 중단점 막대가 나온다. 땅에서는 이어 하기를 누를 수 없다(약액을 채우고 이륙한 뒤에)
  const bar = page.getByRole("region", { name: "중단점" });
  await expect(bar).toContainText("약액 소진", { timeout: 120_000 });
  await expect(bar.getByRole("button", { name: "중단점에서 이어 하기" })).toBeDisabled();
  // 약액을 채우고 이륙해 중단점에서 이어 한다
  await expect(coach).toContainText("약액을 채우세요", { timeout: 30_000 });
  await page.getByRole("button", { name: "🛢 방제 설정" }).click();
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await settings.getByRole("button", { name: "닫기" }).click();
  await expect(coach).toContainText("중단점에서 이어 하기", { timeout: 20_000 });
  await takeOff(page);
  await bar.getByRole("button", { name: "중단점에서 이어 하기" }).click();
  await expect(page.locator(".auto-ctl")).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("방제 14회차(심화): 자동 비행 중 GPS가 끊기면 자동 비행이 멈춘다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(300_000);
  await open(page);
  await toCourse(page);
  await startAutoLesson(page, "자동 비행 중 GPS 끊김");
  await expect(page.locator(".toasts")).toContainText("GPS 끊김", { timeout: 120_000 });
  await expect(page.locator(".auto-ctl")).toHaveCount(0);
  await expect(page.locator(".panel.hud")).toContainText("동작 모드 자세(ATTI)");
});

test("방제 14회차 데모: 자동 비행 중 GPS가 끊기면 데모 조종사가 자세모드로 돌아와 내린다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(300_000);
  await open(page);
  await toCourse(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await cur.locator(".cur-weeks button", { hasText: "자동 비행 중 GPS 끊김" }).click();
  await cur.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  // 실제 자동 비행으로 날다가(학생 연습과 같은 화면) 20초 뒤 GPS가 끊긴다
  await expect(page.locator(".toasts")).toContainText("GPS 끊김", { timeout: 150_000 });
  await expect(page.getByText("자세모드로 직접 조종해 귀환")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".toasts")).toContainText("GPS 신호가 돌아왔습니다", { timeout: 120_000 });
});
