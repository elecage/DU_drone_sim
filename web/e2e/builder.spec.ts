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

test("정비: 날며 닳은 기체를 점검해 이 빠진 프롭을 찾아 교체하고, 정비 기록부에 남긴다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  let dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("정비 실습기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "닫기" }).click();
  // 조립을 마치고 40분 날아 2번 프롭이 깨진 기체로 만든다
  await page.evaluate(() => {
    const k = "du-drone-sim.builds";
    const all = JSON.parse(localStorage.getItem(k)!);
    all[0].assembly = { faults: [], minutes: 10, at: "" };
    all[0].wear = {
      flightMin: 40,
      flights: 6,
      props: [0, 0.8, 0, 0],
      bearings: [0.1, 0.1, 0.1, 0.1],
      battCycles: 6,
      battIr: 1.02,
      cellDiff: 12,
      sinceBoltCheck: 40,
      connector: 0.05,
    };
    localStorage.setItem(k, JSON.stringify(all));
  });
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-saved")).toContainText("누적 비행 40분");
  await dlg.getByRole("button", { name: "🧰 정비" }).click();
  const mp = page.getByRole("dialog", { name: "정비" });
  const prop2 = mp.locator("li", { hasText: "프롭 2 육안" });
  await prop2.getByRole("button", { name: "🔍 점검·측정" }).click();
  await expect(prop2).toContainText("이가 빠지고");
  await prop2.getByRole("button", { name: /새 프롭으로 교체/ }).click();
  await expect(prop2).toContainText("교체 완료");
  await expect(mp.locator(".builder-head")).toContainText("남은 문제 0");
  await mp.getByRole("button", { name: "정비 마치고 기록부에 남기기" }).click();
  await expect(mp).toBeHidden();
  await expect(dlg.locator(".builder-saved")).toContainText("마지막 정비");
});
