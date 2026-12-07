import { test, expect, open } from "./fixtures";

declare global {
  interface Window {
    __axes: number[];
  }
}

// 가짜 조종기(SBUS→USB 어댑터처럼 축 4개)
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__axes = [0, 0, 0, 0];
    const pad = { id: "SBUS adapter (test)", index: 0, connected: true, buttons: [], mapping: "", timestamp: 0 };
    Object.defineProperty(pad, "axes", { get: () => window.__axes });
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
});

const setAxes = (page: import("@playwright/test").Page, axes: number[]) =>
  page.evaluate((a) => (window.__axes = a), axes);

test("기본 조종기는 Skydroid T12/H12이고, 스로틀을 올리면 이륙한다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await expect(page.locator(".panel.hud")).toContainText("Skydroid T12/H12");
  await page.keyboard.press("KeyE");
  await expect(page.locator(".panel.hud")).toContainText("시동 켜짐");
  await setAxes(page, [0, 0, 0.6, 0]); // 채널 3 = 스로틀
  await expect(page.locator(".panel.hud")).toContainText("비행 중", { timeout: 10_000 });
});

test("보정 마법사로 다른 축 배치를 맞출 수 있다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  const panel = page.getByRole("dialog", { name: "조종기" });
  await expect(panel).toContainText("SBUS adapter (test)");
  await panel.getByRole("button", { name: "보정 시작" }).click();
  // 이 어댑터는 TAER 순서, 엘리베이터가 뒤집혀 있다고 하자
  const steps: number[][] = [
    [0, 0, 0, 0], // 중립
    [1, 0, 0, 0], // 스로틀 위 → 축 0
    [0, 0, 0, 1], // 러더 오른쪽 → 축 3
    [0, 0, -1, 0], // 엘리베이터 앞 → 축 2 (뒤집힘)
    [0, 1, 0, 0], // 에일러론 오른쪽 → 축 1
  ];
  for (const a of steps) {
    await setAxes(page, a);
    await panel.getByRole("button", { name: "다음" }).click();
  }
  // 범위: 이 어댑터의 스로틀(축 0)은 아래로 -0.8까지만 내려간다
  for (const a of [
    [1, 1, 1, 1],
    [-0.8, -1, -1, -1],
    [0, 0, 0, 0],
  ]) {
    await setAxes(page, a);
    await page.waitForTimeout(200);
  }
  await panel.getByRole("button", { name: "완료" }).click();
  await expect(panel).toContainText("보정을 저장했습니다");
  await expect(panel.getByLabel("내 조종기(보정값)")).toBeChecked();
  // 막대: 스로틀을 끝까지 내리면(-0.8) -100%, 엘리베이터 앞(축 2 = -1)은 +100%
  await setAxes(page, [-0.8, 0, -1, 0]);
  const bars = panel.getByLabel("스틱 동작");
  await expect(bars.locator('[data-fn="throttle"] .fn-val')).toHaveText("-100%");
  await expect(bars.locator('[data-fn="pitch"] .fn-val')).toHaveText("+100%");
  await expect(bars.locator('[data-fn="roll"] .fn-val')).toHaveText("0%");
  // 저장되어 새로 열어도 유지된다
  await page.reload();
  await expect(page.locator(".panel.hud")).toContainText("내 조종기(보정값)", { timeout: 30_000 });
});

test("Flysky FS-i6를 고르면 엘리베이터(채널 2)가 반대로 읽힌다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  const panel = page.getByRole("dialog", { name: "조종기" });
  await panel.getByRole("radio", { name: /Flysky FS-i6/ }).check();
  await expect(panel).toContainText("Flysky FS-i6 연결 방법");
  const bars = panel.getByLabel("스틱 동작");
  await setAxes(page, [0, -1, 0, 0]); // 엘리베이터 스틱을 밀면 채널 2 값이 작아진다
  await expect(bars.locator('[data-fn="pitch"] .fn-val')).toHaveText("+100%");
  await page.reload();
  await expect(page.locator(".panel.hud")).toContainText("Flysky FS-i6");
});
