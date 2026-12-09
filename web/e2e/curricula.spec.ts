// 모든 교육 과정에 회차별 과정·데모가 있다. 수색 데모는 실종자를 찾아 보고하고, 정찰 데모는 순찰하며 상황을 찾아 보고한다
import { test, expect, open, said, takeOff } from "./fixtures";

const pick = async (page: import("@playwright/test").Page, from: RegExp, name: string) => {
  await page.getByRole("button", { name: from }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: `${name} 시작` })
    .click();
};

test("수색·구조 과정: 11회차, 4회차 데모가 실종자 1명을 찾아 보고한다", async ({ page, errors }) => {
  void errors;
  // 빽빽한 솔숲 위로 돌아 실종자까지 가는 데모라 느린 CI에서는 2분 넘게 걸린다
  test.setTimeout(330_000);
  await open(page);
  await pick(page, /교육 과정: 1종 실기시험/, "수색·구조");
  const bar = page.getByLabel("수색 상태");
  await expect(bar).toContainText("찾음 0/3", { timeout: 20_000 });
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(11);
  await page.locator(".cur-weeks button", { hasText: "발견 보고" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.getByText("4회차 데모 · 발견 보고")).toBeVisible({ timeout: 20_000 });
  await expect(bar).toContainText("찾음 1/3", { timeout: 240_000 });
  await expect(bar).toContainText("오보 0");
  // 발견 뒤 현장지휘소에 상태를 보고한다(데모 조종사는 짐벌 화면에 보인 자세로)
  await expect
    .poll(() => said(page), { timeout: 20_000 })
    .toContainEqual(expect.stringContaining("현장지휘소, 여기는 드론 1"));
});

test("수색 11회차: 이륙해 날다가 소방헬기가 들어오면 착륙(피양)해야 단계가 넘어간다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(180_000);
  await open(page);
  await pick(page, /교육 과정: 1종 실기시험/, "수색·구조");
  await expect(page.getByLabel("수색 상태")).toContainText("찾음 0/3", { timeout: 20_000 });
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-weeks button", { hasText: "소방헬기 진입과 피양" }).click();
  await page.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  const coach = page.locator(".panel.coach");
  await expect(coach).toContainText("본 면적", { timeout: 20_000 });
  await takeOff(page);
  // 40초를 날면 헬기가 들어온다
  await expect(page.getByRole("alert").filter({ hasText: "소방헬기 진입" })).toBeVisible({ timeout: 70_000 });
  await expect.poll(() => said(page)).toContainEqual(expect.stringContaining("소방헬기 진입"));
  // 내려앉으면 피양 완료
  await page.keyboard.down("KeyS");
  await expect(page.locator(".heli-alert")).toHaveCount(0, { timeout: 40_000 });
  await page.keyboard.up("KeyS");
  await expect.poll(() => said(page)).toContainEqual(expect.stringContaining("피양 완료"));
});

test("정찰·감시 과정: 11회차, 3회차 데모가 상황을 찾아 보고하고(보고 카드·숫자키), 단계별 연습은 발견을 확인한다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(340_000);
  await open(page);
  await pick(page, /교육 과정: 1종 실기시험/, "정찰·감시");
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("발견 0건", { timeout: 20_000 });
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(11);
  await page.locator(".cur-weeks button", { hasText: "짐벌로 상황 찾기" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(bar).toContainText(/발견 [1-5]건/, { timeout: 240_000 });
  // 데모 조종사는 카메라에 보일 때만 보고한다: 보고 카드가 열리고, 뒷 문항은 앞 문항에 답해야 보인다(답을 흘리지 않게)
  const card = page.getByRole("dialog", { name: "상황 보고" });
  await expect(card).toContainText("현장 상황은 무엇인가요?");
  // 숫자키로 지금 문항에 답할 수 있다(데모 조종사가 먼저 답했으면 다음 문항에) — 첫 문항은 곧 답이 찬다
  await page.keyboard.press("Digit1");
  await expect(card.getByRole("radiogroup").first().getByRole("radio", { checked: true })).toHaveCount(1);
  // 데모 조종사가 남은 문항에 차례로 답하고, 다 답해야 순찰을 이어 간다(카드가 닫힘)
  await expect(page.locator(".panel.demo-banner")).toContainText(/문항 \d:/, { timeout: 15_000 });
  await expect(card).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator(".panel.demo-banner")).toContainText("순찰 경로점", { timeout: 20_000 });
  // 단계별 연습: 발견 조건이 보인다
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  await expect(page.locator(".panel.coach")).toContainText("상황 1건 발견 보고");
});
