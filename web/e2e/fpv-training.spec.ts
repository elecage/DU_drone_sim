// FPV 교육: 난이도별 코스 고르기 → 코스 데모 → 코스 편집기(게이트 놓기·저장하고 날기) → 회차별 과정(게이트 통과 단계)
import { test, expect, open } from "./fixtures";

test("FPV: 난이도별 코스·코스 데모·편집기·회차별 과정", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "FPV 비행 시작" }).click();
  await expect(page.getByRole("button", { name: /🏁 코스: 입문/ })).toBeVisible({ timeout: 20_000 });

  // 코스 고르기: 4단계 기본 코스, 중급으로
  await page.getByRole("button", { name: /🏁 코스/ }).click();
  const picker = page.getByRole("dialog", { name: "FPV 코스 고르기" });
  for (const lv of ["입문", "초급", "중급", "고급"])
    await expect(picker.locator(".fpv-course", { hasText: lv })).toHaveCount(1);
  await picker.locator(".fpv-course", { hasText: "중급" }).getByRole("button", { name: "이 코스로" }).click();
  await expect(page.getByRole("button", { name: /🏁 코스: 중급/ })).toBeVisible();
  await expect(page.locator(".fpv-osd")).toContainText("/ 6");

  // 코스 데모: 자동 조종이 출발 게이트를 지나면 랩이 시작된다
  await page.getByRole("button", { name: "▶ 코스 데모" }).click();
  await expect(page.getByText("FPV 코스 데모 · 중급")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".fpv-osd")).toContainText("다음 게이트 1", { timeout: 60_000 });
  await page.getByRole("button", { name: /데모 멈추기/ }).click();

  // 편집기: 새 코스 → 게이트 하나 더 → 저장하고 날기
  await page.getByRole("button", { name: /🏁 코스/ }).click();
  await picker.getByRole("button", { name: "＋ 새 코스 만들기" }).click();
  const ed = page.getByRole("dialog", { name: "코스 편집기" });
  await expect(ed).toContainText("게이트 3개");
  await ed.getByLabel("코스 이름").fill("시험 코스 A");
  await ed.getByRole("button", { name: "＋ 게이트" }).click();
  const map = ed.getByLabel("코스 지도");
  const bb = await map.boundingBox();
  if (!bb) throw new Error("지도 없음");
  await page.mouse.click(bb.x + bb.width * 0.3, bb.y + bb.height * 0.3);
  await expect(ed).toContainText("게이트 4개");
  await expect(ed).toContainText("3번 게이트");
  await ed.getByRole("button", { name: "💾 저장하고 비행하기" }).click();
  await expect(ed).toHaveCount(0);
  await expect(page.getByRole("button", { name: /🏁 코스: 내 코스/ })).toBeVisible();
  // 내 코스는 다시 열어도 목록에 있다
  await page.getByRole("button", { name: /🏁 코스/ }).click();
  await expect(picker.locator(".fpv-course", { hasText: "시험 코스 A" })).toContainText("✓ 지금 코스");
  await picker.getByRole("button", { name: "닫기" }).click();

  // 회차별 과정: FPV 과정 8회차, 3회차 연습은 입문 코스로 바꾸고 게이트 통과를 확인한다
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await expect(page.locator(".cur-weeks button")).toHaveCount(10);
  await page.locator(".cur-weeks button", { hasText: "첫 게이트 통과" }).click();
  await page.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  await expect(page.getByRole("button", { name: /🏁 코스: 입문/ })).toBeVisible();
  await expect(page.locator(".panel.coach")).toContainText("게이트 1개 순서대로 통과 (지금 0)");
});
