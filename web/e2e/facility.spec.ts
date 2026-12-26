// 시설물 점검(교량·고층건물): 과정 고르기 → 점검 상태 줄 → 회차 8개 → 3회차 데모가 결함을 정면에서 찾아 보고하고 문항에 답한다
import { test, expect, open } from "./fixtures";

test("시설물 점검: 8회차, 3회차 데모가 외벽 결함을 찾아 보고하고 보고 카드 문항에 답한 뒤 귀환한다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(330_000);
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "시설물 점검 시작" })
    .click();
  const bar = page.getByLabel("점검 상태");
  await expect(bar).toContainText("찾음 0/6", { timeout: 20_000 });
  // 현장 고르기: 교량(거더교·현수교·사장교)·건물(아파트·사무용 빌딩·상가) 6곳
  const siteBtn = page.getByRole("button", { name: /🏗 / });
  await siteBtn.click();
  const sites = page.getByRole("dialog", { name: "점검 현장 고르기" });
  await expect(sites.locator(".fpv-course")).toHaveCount(6);
  await sites.locator(".fpv-course", { hasText: "현수교" }).getByRole("button", { name: "이 현장으로" }).click();
  await expect(bar).toContainText("현수교", { timeout: 20_000 });
  await expect(siteBtn).toContainText("현수교");
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(8);
  await page.locator(".cur-weeks button", { hasText: "정면 촬영과 결함 발견" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  // 회차 준비가 고층건물로 옮긴다
  await expect(bar).toContainText("고층건물", { timeout: 20_000 });
  await expect(bar).toContainText("찾음 1/6", { timeout: 240_000 });
  await expect(bar).toContainText("오보 0");
  // 데모가 결함 정면에서 보고하고 문항에 모두 맞게 답한 뒤 귀환해 결과를 연다
  const result = page.getByRole("dialog", { name: "점검 결과" });
  await expect(result).toBeVisible({ timeout: 90_000 });
  await expect(result).toContainText("정면(15° 안)에서 보고1/1");
  await expect(result).toContainText(/문항 [23]\/[23]/);
});

test("시설물 점검: 균열은 확대 사진에 눈금을 맞춰 폭을 측정하고, 등급을 답하면 실제 폭과 견준다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(330_000);
  await page.addInitScript(() => {
    history.replaceState(null, "", "?inspectSeed=28");
    // 데모가 찾아 보고 카드를 여는 순간 멈춘다(밖에서 누르면 느린 컴퓨터에서 데모가 먼저 답해 버린다)
    const timer = window.setInterval(() => {
      if (!document.querySelector('[role="dialog"][aria-label="결함 보고"]')) return;
      const stop = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("데모 중지"));
      window.clearInterval(timer);
      stop?.click();
    }, 50);
  });
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "시설물 점검 시작" })
    .click();
  await expect(page.getByLabel("점검 상태")).toContainText("찾음 0/6", { timeout: 20_000 });
  // 데모가 균열을 찾아 카드를 열면(위에서 멈춤) 학생이 이어서 답한다
  await page.getByRole("button", { name: "▶ 점검 데모" }).click();
  const card = page.getByRole("dialog", { name: "결함 보고" });
  await expect(card).toBeVisible({ timeout: 240_000 });
  await expect(page.getByRole("button", { name: "■ 데모 중지" })).toHaveCount(0);
  await expect(card.getByLabel("균열 폭 측정")).toHaveCount(0);
  await card.getByRole("radio", { name: /균열/ }).click();
  const tool = card.getByLabel("균열 폭 측정");
  await expect(tool).toBeVisible();
  // 답하기 전에는 실제 폭을 알려 주지 않는다
  await expect(card).not.toContainText("실제 폭");
  await expect(tool.locator("strong")).toHaveCount(0);
  const slider = tool.getByLabel("눈금 폭(픽셀)");
  await slider.fill("4");
  await expect(tool).toContainText(/4\.0픽셀 × 0\.\d{3}mm = \d\.\d{2}mm/);
  await tool.getByRole("button", { name: "눈금 넓게" }).click();
  await expect(tool).toContainText("4.1픽셀");
  // 사진 위에서 끌어도 맞춰진다: 가운데에서 사진 폭의 1/8 → 48칸의 1/4 = 12픽셀
  const box = (await tool.locator("canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 10, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.625, box.y + 30);
  await page.mouse.up();
  await expect(tool).toContainText(/1[12]\.\d픽셀/);
  // 줌을 올려 다시 보고하면 새 사진으로 바뀌고 앞 사진의 측정값은 지워진다
  await expect(tool).toContainText("줌 1배");
  await page.keyboard.press("KeyZ");
  await page.keyboard.press("KeyF");
  await expect(tool).toContainText("줌 2배");
  await expect(tool.locator("strong")).toHaveCount(0);
  await slider.fill("3");
  await card.getByRole("radio", { name: /D\(0\.5/ }).click();
  await expect(tool).toContainText(/실제 폭 0\.70mm · 차이 \d\.\d{2}mm/);
  await expect(slider).toHaveCount(0);
});
