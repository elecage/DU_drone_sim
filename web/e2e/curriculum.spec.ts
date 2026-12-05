import { test, expect, open, said } from "./fixtures";

test("회차별 과정이 15회차로 보인다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await expect(page.locator(".cur-weeks > li")).toHaveCount(15);
});

test("측풍 데모는 바람 버팀 조작을 보여 주고 브리핑을 읽는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "측풍" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.locator(".demo-banner")).toContainText("바람 버팀", { timeout: 20_000 });
  expect((await said(page)).join(" ")).toMatch(/바람/);
  await page.getByText("■ 데모 중지").click();
  await expect(page.locator(".demo-banner")).toHaveCount(0);
});

test("데모는 시험 구호를 외친다: 이륙, 정지, 전진, 그리고 초 세기", async ({ page, errors }) => {
  void errors;
  test.setTimeout(90_000);
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "전후좌우 이동" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.locator(".demo-call")).toContainText("전진", { timeout: 40_000 });
  // 데모 창은 구간·조작 글이 바뀌어도 크기가 그대로다(전진 → 정지 → 후진 사이)
  const banner = page.locator(".demo-banner");
  const sizes = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const b = await banner.boundingBox();
    if (b) sizes.add(`${Math.round(b.width)}x${Math.round(b.height)}`);
    await page.waitForTimeout(500);
  }
  expect([...sizes], "데모 창 크기").toHaveLength(1);
  await expect(page.locator(".demo-call")).toContainText(/정지|후진/, { timeout: 20_000 });
  await expect.poll(async () => (await said(page)).join(" / "), { timeout: 10_000 }).toContain("하나");
  const all = (await said(page)).join(" / ");
  for (const w of ["시동", "이륙", "정지", "전진"]) expect(all).toContain(w);
  await page.getByText("■ 데모 중지").click();
});
