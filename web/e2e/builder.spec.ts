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
