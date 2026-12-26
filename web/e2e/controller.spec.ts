import { test, expect, open } from "./fixtures";

declare global {
  interface Window {
    __axes: number[];
    __buttons: boolean[];
  }
}

// 가짜 조종기(SBUS→USB 어댑터처럼 축 4개, 시험에 따라 스위치 축·버튼을 더 둔다)
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__axes = [0, 0, 0, 0];
    window.__buttons = [];
    const pad = { id: "SBUS adapter (test)", index: 0, connected: true, mapping: "", timestamp: 0 };
    Object.defineProperty(pad, "axes", { get: () => window.__axes });
    Object.defineProperty(pad, "buttons", {
      get: () => window.__buttons.map((b) => ({ pressed: b, touched: b, value: b ? 1 : 0 })),
    });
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

test("FPV: 스로틀이 가운데인 채 시동을 걸면 뜨지 않고 내리라고 알리며, 내렸다 약 1/3을 넘기면 이륙한다", async ({
  page,
  errors,
}) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "FPV 비행 시작" }).click();
  await expect(page.getByRole("button", { name: /🏁 코스: 입문/ })).toBeVisible({ timeout: 20_000 });
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("Skydroid T12/H12");
  await page.keyboard.press("KeyE");
  await expect(page.locator(".toasts")).toContainText("스로틀을 맨 아래로 내린 다음", { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await expect(hud).toContainText("시동 켜짐");
  await expect(hud).not.toContainText("비행 중");
  await setAxes(page, [0, 0, -1, 0]);
  await page.waitForTimeout(3000); // 안내대로 내린 것이라 오래 머물러도 시동이 꺼지지 않는다
  await expect(hud).toContainText("시동 켜짐");
  await setAxes(page, [0, 0, -0.3, 0]);
  await expect(hud).toContainText("비행 중", { timeout: 15_000 });
});

test("보정 마법사로 다른 축 배치를 맞출 수 있다", async ({ page, errors }) => {
  // 뒤에서 3D 장면이 계속 그려져 GPU 없는 CI에서는 페이지가 초당 2~3프레임이다(프레임 하나에 0.3~0.4초, 그동안 페이지가
  // 다른 일을 못 함). 클릭 한 번에 프레임 10개쯤(약 4초)이 들어 클릭 8번이 시간의 절반을 쓰고, CI에서 36~55초 걸려 기본
  // 60초를 가끔 넘겼다. 마지막 클릭인 [완료]에서 시간이 떨어져 "stable 기다리는 중"으로 보였지만 버튼은 움직이지 않는다
  // (프레임마다 위치가 같음). 그래서 시간 여유를 주고, 기다림은 한 번에 묶어 프레임을 덜 쓴다
  test.slow();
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
  // 화면이 새 축 값을 읽은 뒤에 [다음](느린 CI에서는 읽기 전에 누르면 앞 값으로 축을 찾는다)
  const raw = panel.locator(".raw-val");
  for (const a of steps) {
    await setAxes(page, a);
    await expect(raw).toHaveText(a.map((v) => v.toFixed(2)));
    await panel.getByRole("button", { name: "다음" }).click();
  }
  // 범위: 앞 단계는 올림·오른쪽·앞만 보았으므로, 아래·왼쪽·뒤 끝까지 돌리기 전에는 [완료]를 누를 수 없다
  const check = panel.getByLabel("끝까지 확인");
  await setAxes(page, [1, 1, 1, 1]);
  await expect(check.locator('[data-fn="throttle"]')).toContainText("○ 내림");
  await expect(panel.getByRole("button", { name: "완료" })).toBeDisabled();
  // 이 어댑터의 스로틀(축 0)은 아래로 -0.8까지만 내려간다. 화면이 끝 값을 읽을 때까지(✓) 기다렸다 다음으로(느린 CI)
  await expect(check.locator('[data-fn="throttle"]')).toContainText("✓ 올림");
  await setAxes(page, [-0.8, -1, -1, -1]);
  await expect(check).not.toContainText("○");
  await setAxes(page, [0, 0, 0, 0]);
  await expect(panel.getByRole("button", { name: "완료" })).toBeEnabled();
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

test("Flysky FS-i6: 러더가 축 4로 오는 동글(축 3은 비어 있음)이면 러더를 축 4로 알아서 찾는다", async ({
  page,
  errors,
}) => {
  void errors;
  await page.addInitScript(() => (window.__axes = [0, 0, 0, 0, 0]));
  await open(page);
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  const panel = page.getByRole("dialog", { name: "조종기" });
  await panel.getByRole("radio", { name: /Flysky FS-i6/ }).check();
  const bars = panel.getByLabel("스틱 동작");
  // 러더 스틱을 천천히 끝까지 돌린다(축 4만 움직임)
  for (const v of [0.2, 0.4, 0.6, 0.8, 1, 0.5, 0, -0.5, -1]) {
    await setAxes(page, [0, 0, 0, 0, v]);
    await page.waitForTimeout(80);
  }
  await setAxes(page, [0, 0, 0, 0, 1]);
  await expect(bars.locator('[data-fn="yaw"] .fn-val')).toHaveText("+100%");
  await expect(bars.locator('[data-fn="yaw"] .fn-axis')).toContainText("축 4 (알아서 찾음)");
});

test("시동 직후 스로틀이 아래 끝(실제 조종기)이어도 2초 만에 꺼지지 않는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("Skydroid T12/H12");
  await setAxes(page, [0, 0, -1, 0]); // 스로틀(채널 3) 아래 끝: 실제 조종기는 놓아도 가운데로 돌아오지 않는다
  // 앱이 새 스틱 값을 읽은 뒤에 시동: 느린 프레임에서 앞 값(가운데)으로 시동이 걸리면, 곧이어 읽은 아래 끝이
  // "올렸다가 끝까지 내림"이 되어 2초 뒤 꺼진다
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.keyboard.press("KeyE");
  await expect(hud).toContainText("시동 켜짐");
  await page.waitForTimeout(3500);
  await expect(hud).toContainText("시동 켜짐");
  // 스로틀을 올려 이륙하면 그대로 난다
  await setAxes(page, [0, 0, 0.6, 0]);
  await expect(hud).toContainText("비행 중", { timeout: 10_000 });
});

test("조종기 스위치를 비행 모드에 배정하면 스위치로 GPS ↔ 자세모드를 바꾼다", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => (window.__axes = [0, 0, 0, 0, 1, 0]));
  await open(page);
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  const panel = page.getByRole("dialog", { name: "조종기" });
  const table = panel.getByRole("table", { name: "스위치·다이얼·버튼 배정" });
  const row = table.locator('tr[data-fn="mode"]');
  await row.getByRole("button", { name: "배정" }).click();
  await expect(row).toContainText("움직이거나 누르세요");
  await setAxes(page, [0, 0, 0, 0, -1, 0]); // 채널 5 스위치를 아래로
  await expect(row).toContainText("채널 5 (축 4)");
  const live = row.locator("td").nth(2);
  await expect(live).toHaveText("자세모드");
  await setAxes(page, [0, 0, 0, 0, 1, 0]);
  await expect(live).toHaveText("GPS");
  await panel.getByRole("button", { name: "닫기" }).first().click();
  const atti = page.getByRole("button", { name: "자세모드(ATTI)" });
  const gps = page.getByRole("button", { name: "GPS", exact: true });
  // 스위치 아래 = 자세모드, 위 = GPS
  await setAxes(page, [0, 0, 0, 0, -1, 0]);
  await expect(atti).toHaveClass(/on/);
  await setAxes(page, [0, 0, 0, 0, 1, 0]);
  await expect(gps).toHaveClass(/on/);
  await expect(atti).not.toHaveClass(/on/);
  // 스위치가 GPS에 있으면 키보드(G)로 바꿔도 스위치 위치로 되돌아온다
  await page.keyboard.press("KeyG");
  await expect(page.getByText("비행 모드는 조종기 스위치를 따릅니다")).toBeVisible();
  await expect(gps).toHaveClass(/on/);
});

test("버튼으로 잡힌 조종기 스위치: 켜면 GPS, 끄면 자세모드(누를 때마다 바뀌지 않는다)", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => (window.__buttons = [false, false, false, false]));
  await open(page);
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  const panel = page.getByRole("dialog", { name: "조종기" });
  const row = panel.getByRole("table", { name: "스위치·다이얼·버튼 배정" }).locator('tr[data-fn="mode"]');
  await row.getByRole("button", { name: "배정" }).click();
  await page.evaluate(() => (window.__buttons = [false, false, true, false])); // 버튼 3으로 잡히는 스위치를 켬
  await expect(row).toContainText("버튼 3");
  // 무선 조종기(Skydroid)는 버튼도 스위치로 본다
  await expect(row.getByRole("button", { name: "스위치" })).toBeVisible();
  const live = row.locator("td").nth(2);
  await expect(live).toHaveText("GPS");
  await panel.getByRole("button", { name: "닫기" }).first().click();
  const atti = page.getByRole("button", { name: "자세모드(ATTI)" });
  const gps = page.getByRole("button", { name: "GPS", exact: true });
  await expect(gps).toHaveClass(/on/);
  // 스위치를 끄면 자세모드, 다시 켜면 GPS(끌 때 그대로 있지 않는다)
  await page.evaluate(() => (window.__buttons = [false, false, false, false]));
  await expect(atti).toHaveClass(/on/);
  await page.evaluate(() => (window.__buttons = [false, false, true, false]));
  await expect(gps).toHaveClass(/on/);
  await page.evaluate(() => (window.__buttons = [false, false, false, false]));
  await expect(atti).toHaveClass(/on/);
});

test("스틱 가운데 자동 맞춤: 놓아도 0이 아닌 조종기는 땅에서 시동이 꺼진 동안 가운데를 잡고, 스로틀 가운데 ±0.2는 정지", async ({
  page,
  errors,
}) => {
  void errors;
  // 스틱을 놓아도 에일러론 +0.06·엘리베이터 축 -0.05·러더 +0.04로 어긋나 있는 조종기(Skydroid 기본 배치)
  await page.addInitScript(() => (window.__axes = [0.06, -0.05, 0.15, 0.04]));
  await open(page);
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  const panel = page.getByRole("dialog", { name: "조종기" });
  const bars = panel.getByLabel("스틱 동작");
  // 1.5초 가만히 → 가운데로 잡힘
  for (const f of ["yaw", "pitch", "roll"]) await expect(bars.locator(`[data-fn="${f}"] .fn-val`)).toHaveText("0%");
  await expect(panel.getByLabel("스틱 가운데 맞춤")).toContainText("에일러론 +6%");
  // 스로틀 0.15는 가운데 폭(±0.2) 안이라 정지, 0.6이면 +50%
  await expect(bars.locator('[data-fn="throttle"] .fn-val')).toHaveText("0%");
  await setAxes(page, [0.06, -0.05, 0.6, 0.04]);
  await expect(bars.locator('[data-fn="throttle"] .fn-val')).toHaveText("+50%");
  // 맞춘 뒤에도 스틱을 끝까지 밀면 ±100%
  await setAxes(page, [1, -0.05, 0.6, 0.04]);
  await expect(bars.locator('[data-fn="roll"] .fn-val')).toHaveText("+100%");
});

test("FPV: 스로틀 가운데 여유 폭 없이 스틱 위치 그대로(다른 기체는 ±0.2가 정지)", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => (window.__axes = [0, 0, 0.15, 0]));
  await open(page);
  const thr = page.getByRole("dialog", { name: "조종기" }).locator('[data-fn="throttle"] .fn-val');
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  await expect(thr).toHaveText("0%");
  await page.getByRole("dialog", { name: "조종기" }).getByRole("button", { name: "닫기" }).first().click();
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "FPV 비행 시작" }).click();
  await expect(page.locator(".panel.hud")).toContainText("FPV 220mm급", { timeout: 20_000 });
  await page.getByRole("button", { name: "🎮 조종기" }).click();
  await expect(thr).toHaveText("+15%");
  await setAxes(page, [0, 0, -0.15, 0]);
  await expect(thr).toHaveText("-15%");
});
