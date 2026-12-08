// 정찰·감시(시가지·112 신고): 과정 고르기 → 임무 상태 줄 → 상황 보고(관찰 전에는 답 못 함) → 날면 배터리 감소 → 임무 결과 → 실기시험으로
import { test, expect, open } from "./fixtures";

test("정찰·감시: 경로점·관찰·배터리 상태, 관찰 전 상황 보고 잠김, 임무 결과", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("다음 경로점 1/3", { timeout: 20_000 });
  await expect(bar).toContainText("관찰 0/3");
  await expect(bar).toContainText("🔋 100%");
  await expect(page.getByLabel("짐벌 카메라 화면")).toBeVisible();

  // 상황 보고: 112 신고 내용과 여러 문항, 관찰 전에는 답할 수 없다
  await page.keyboard.press("KeyF");
  const id = page.getByRole("dialog", { name: "식별 보고" });
  await expect(id).toContainText("상황 보고");
  const g1 = id.getByRole("group", { name: "관심 지점 신고 1" });
  await expect(g1).toContainText("📞");
  await expect(g1).toContainText("현장 상황은 무엇인가요?");
  expect(await g1.getByRole("radiogroup").count()).toBeGreaterThanOrEqual(3);
  await expect(g1.getByRole("radio").first()).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(id).toHaveCount(0);

  // 창 숨기기: 짐벌 보조 화면·상태 줄을 숨겼다가 같은 자리 버튼으로 다시 보인다
  await page.getByRole("button", { name: "짐벌 카메라 숨기기" }).click();
  await expect(page.getByLabel("짐벌 카메라 화면")).toHaveCount(0);
  await page.getByRole("button", { name: "짐벌 카메라 보이기" }).click();
  await expect(page.getByLabel("짐벌 카메라 화면")).toBeVisible();
  await page.getByRole("button", { name: "상태 줄 숨기기" }).click();
  await expect(page.locator(".recon-bar.folded")).toBeVisible();
  await page.getByRole("button", { name: "정찰 상태 보이기" }).click();
  await expect(bar).toContainText("관찰 0/3");

  // 날면 배터리가 준다(추력으로 계산)
  await page.keyboard.press("KeyE");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(3000);
  await page.keyboard.up("KeyW");
  await expect
    .poll(async () => Number(/🔋 (\d+)%/.exec((await bar.textContent()) ?? "")?.[1] ?? 100), { timeout: 45_000 })
    .toBeLessThan(100);
  // (400mm급 쿼드는 제자리 약 200W, 74Wh라 1%가 줄려면 십여 초 걸린다)

  await page.getByRole("button", { name: "📋 임무 결과" }).click();
  const result = page.getByRole("dialog", { name: "임무 결과" });
  await expect(result).toContainText("✗ 미완");
  await expect(result).toContainText("0/3");
  await expect(result).toContainText("상황 보고");
  await expect(result).toContainText("관찰 못 함");

  await page.getByRole("button", { name: /교육 과정: 정찰·감시/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "1종 실기시험 시작" })
    .click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("button", { name: "📝 모의 평가" })).toBeVisible();
});

test("정찰 무작위 임무: 새 임무마다 시가지·신고 상황·경로점이 바뀐다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.recon.random", "1"));
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  await expect(page.getByRole("button", { name: "🎲 무작위 켬" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "🔄 새 임무" }).click();
  await expect(page.locator(".toasts")).toContainText("시가지·신고 상황·경로점이 바뀌었습니다");
  await page.getByRole("button", { name: "📋 임무 결과" }).click();
  const res = page.getByRole("dialog", { name: "임무 결과" });
  await expect(res).toContainText("경로점");
  await expect(res).toContainText(/0\/[34]/);
  // 끄면 기본 지도
  await page.getByRole("button", { name: "🎲 무작위 켬" }).click();
  await expect(page.locator(".toasts")).toContainText("새 정찰 임무(기본 시가지)");
});
