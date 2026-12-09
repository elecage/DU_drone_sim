import { test, expect, open } from "./fixtures";

test("드론 만들기: 예시 조합은 날 수 있고, 맞지 않는 배터리는 잡아내며, 저장해 수색 과정 기체로 쓴다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  const status = dlg.locator(".builder-status");
  await expect(status).toContainText("날 수 있습니다", { timeout: 30_000 });
  await expect(dlg).toContainText("제자리 비행 시간");
  // 4S 전용 모터·변속기에 6S 배터리: 탄다
  await dlg.getByLabel("배터리").selectOption("batt-tattu-10000-6s-25c");
  await expect(status).toContainText("날 수 없습니다");
  await expect(dlg.locator(".builder-issues")).toContainText("변속기는 3~4S용");
  // 예시 조합으로 되돌려 저장하고 수색·정찰·점검 기체로 정한다
  await dlg.getByRole("button", { name: "예시 조합으로" }).click();
  await expect(status).toContainText("날 수 있습니다");
  await dlg.getByLabel("기체 이름").fill("우리 반 X500");
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg.locator(".builder-saved")).toContainText("우리 반 X500");
  await dlg.getByRole("button", { name: "이 기체로 날기" }).click();
  await expect(dlg.locator(".builder-saved")).toContainText("사용 중");
  await dlg.getByRole("button", { name: "닫기" }).click();
  await expect(dlg).toBeHidden();
  const active = await page.evaluate(() => localStorage.getItem("du-drone-sim.build.active"));
  expect(active).toContain('"mid"');
});

test("조립 작업대: 저장한 기체를 순서대로 조립한다(공구·고정제·토크), 고정제를 빠뜨리면 결함으로 남는다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(150_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("실습기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await expect(wb.locator(".builder-status")).toContainText("프레임 조립");
  // 공구 없이는 조일 수 없다
  const hold = wb.getByRole("button", { name: "꾹 눌러 조이기" });
  await expect(hold).toBeDisabled();
  await wb.getByRole("button", { name: "육각렌치 2.5mm" }).click();
  // 고정제를 빠뜨리고 8개를 조인다(꾹 눌렀다 놓기)
  for (let i = 0; i < 8; i++) {
    const box = (await hold.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 10);
    await page.mouse.down();
    await page.waitForTimeout(1800);
    await page.mouse.up();
    await wb.getByRole("button", { name: "다음 나사로" }).click();
  }
  await expect(wb.locator(".builder-status")).toContainText("모터 1 장착");
  await expect(wb.locator(".builder-head")).toContainText("실수 1");
  await wb.getByRole("button", { name: "닫기" }).click();
  await expect(wb).toBeHidden();
  await expect(dlg).toBeVisible();
});
