import { test, expect, open, takeOff, crash, said } from "./fixtures";

test("앱이 뜨고 이륙할 수 있다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await expect(page.locator("canvas.view")).toBeVisible();
  await takeOff(page);
});

test("추락하면 시동이 막히고, 리셋하면 다시 날 수 있다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await takeOff(page);
  await crash(page);
  const panel = page.locator(".panel.crash");
  await expect(panel).toBeVisible();
  await page.keyboard.press("KeyE");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐");
  expect((await said(page)).join(" ")).toContain("추락");
  // 안내 창은 닫을 수 있고, 리셋은 오른쪽 위 조작 버튼으로도 된다
  await panel.getByRole("button", { name: "닫기" }).click();
  await expect(panel).toHaveCount(0);
  await page.locator(".panel.controls").getByRole("button", { name: "이착륙장으로 리셋" }).click();
  await takeOff(page);
});

test("모의 평가 중 추락하면 자동으로 끝나고 실격으로 채점된다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  await takeOff(page);
  await crash(page);
  const result = page.locator(".panel.result");
  await expect(result).toContainText("모의 평가 결과", { timeout: 15_000 });
  await expect(result).toContainText("실격: 추락");
});

test("바람 설정 창은 닫기 버튼, Esc, 3D 화면 클릭으로 닫힌다", async ({ page, errors }) => {
  void errors;
  await open(page);
  const toggle = page.locator(".panel.controls button", { hasText: /^바람/ });
  const panel = page.getByRole("dialog", { name: "바람 설정" });
  await toggle.click();
  await panel.locator(".group button").nth(1).click(); // 바람 프리셋 하나 고르기
  await expect(toggle).not.toHaveText("바람 없음");
  await panel.getByRole("button", { name: "닫기" }).click();
  await expect(panel).toHaveCount(0);
  await toggle.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await toggle.click();
  await page.locator("canvas.view").click({ position: { x: 300, y: 400 } });
  await expect(panel).toHaveCount(0);
});
