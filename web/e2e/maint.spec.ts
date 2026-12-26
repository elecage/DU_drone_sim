// 드론 만들기 › 정비(점검·부품 교체·정비 기록부). 무거운 조립 시험이 한 조각(shard)에 몰리지 않게 파일을 나눴다
import { test, expect, open } from "./fixtures";

test("정비: 날며 닳은 기체를 점검해 이 빠진 프롭을 찾아 교체하고, 정비 기록부에 남긴다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(300_000); // CI 러너는 로컬보다 몇 배 느릴 때가 있다
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  let dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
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
  await mp.getByRole("button", { name: /연습 — 이 기체가 날며 닳은 그대로/ }).click();
  const tools = mp.getByRole("toolbar", { name: "공구함" });
  const tray = mp.getByRole("list", { name: "부품함" });
  const list = mp.getByRole("list", { name: "점검 자리" });
  // 손끝으로 2번 프롭을 훑는다(프롭과 모터는 같은 자리: 손끝은 프롭이 달려 있으면 프롭을 본다)
  await tools.getByRole("button", { name: "손끝·눈" }).click();
  await mp.locator('[data-slot*="props1"]').click();
  await expect(list.locator("li", { hasText: "프롭 2" })).toContainText("이가 빠지고");
  // 맞지 않는 공구(셀 체커)로 프롭을 대면 실수
  await tools.getByRole("button", { name: "셀 체커" }).click();
  await mp.locator('[data-slot*="props0"]').click();
  await expect(mp.getByText("프롭은 손끝으로 점검하고 프롭 렌치로 뗍니다")).toBeVisible();
  // 프롭 렌치로 떼고, 반시계용 새 프롭을 단다(2번 모터는 반시계)
  await tools.getByRole("button", { name: "프롭 렌치" }).click();
  await mp.locator('[data-slot*="props1"]').click();
  await expect(tray).toContainText("떼어 낸 프롭 2");
  await expect(list.locator("li", { hasText: "프롭 2" })).toContainText("(뗌)");
  await tray.getByRole("listitem", { name: /새 프롭 ↺/ }).click();
  await mp.locator('[data-slot*="props1"]').click();
  await expect(mp.locator(".builder-report")).toContainText("남은 문제 0");
  await mp.getByRole("button", { name: "정비 마치고 채점" }).click();
  await expect(mp.locator(".builder-status")).toContainText("합격");
  await expect(mp.locator(".wb-score")).toContainText("맞지 않는 공구 1번");
  await mp.getByRole("button", { name: /이 상태로 기체에 남기기/ }).click({ timeout: 60_000 });
  await expect(mp).toBeHidden({ timeout: 30_000 });
  await expect(dlg.locator(".builder-saved")).toContainText("마지막 정비");
});

test("정비 평가: 숨겨 둔 고장을 찾지 않고 끝내면 놓친 고장으로 불합격", async ({ page, errors }) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("정비 평가기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "닫기" }).click();
  await page.evaluate(() => {
    const k = "du-drone-sim.builds";
    const all = JSON.parse(localStorage.getItem(k)!);
    all[0].assembly = { faults: [], minutes: 10, at: "" };
    localStorage.setItem(k, JSON.stringify(all));
  });
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  await dlg.getByRole("button", { name: "🧰 정비" }).click();
  const mp = page.getByRole("dialog", { name: "정비" });
  await mp.getByRole("button", { name: /평가 — 숨겨 둔 고장/ }).click();
  // 평가는 점검 공구 안내가 없다
  await expect(mp.getByRole("list", { name: "점검 자리" })).not.toContainText("로 점검");
  await mp.getByRole("button", { name: "정비 마치고 채점" }).click();
  await expect(mp.locator(".builder-status")).toContainText("불합격");
  await expect(mp.locator(".builder-issues")).toContainText("놓침:");
  await expect(mp.getByText(/평가용 고장을 넣은 기체라/)).toBeVisible();
});
