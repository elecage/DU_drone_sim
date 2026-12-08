// 정찰·감시: 과정 고르기 → 임무 상태 줄 → 식별 보고(관찰 전에는 답 못 함) → 날면 배터리 감소 → 임무 결과 → 실기시험으로
import { test, expect, open } from "./fixtures";

test("정찰·감시: 경로점·관찰·배터리 상태, 관찰 전 식별 잠김, 임무 결과", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("다음 경로점 1/4", { timeout: 20_000 });
  await expect(bar).toContainText("관찰 0/4");
  await expect(bar).toContainText("🔋 100%");
  await expect(page.getByLabel("짐벌 카메라 화면")).toBeVisible();

  // 식별 보고: 관찰 전에는 답할 수 없다
  await page.keyboard.press("KeyF");
  const id = page.getByRole("dialog", { name: "식별 보고" });
  await expect(id).toContainText("주차장에 있는 빨간 차는 몇 대인가요?");
  await expect(id.getByRole("group", { name: "관심 지점 주차장" }).getByRole("radio").first()).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(id).toHaveCount(0);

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
  await expect(result).toContainText("0/4");
  await expect(result).toContainText("관찰 못 함");

  await page.getByRole("button", { name: /교육 과정: 정찰·감시/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "1종 실기시험 시작" })
    .click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("button", { name: "📝 모의 평가" })).toBeVisible();
});

test("정찰 무작위 임무: 새 임무마다 배치·문제 정답이 바뀌고 문제 4개는 그대로", async ({ page, errors }) => {
  void errors;
  test.slow();
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.recon.random", "1"));
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  await expect(page.getByRole("button", { name: "🎲 무작위 켬" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "🔄 새 임무" }).click();
  await expect(page.locator(".toasts")).toContainText("건물·차량·경로점과 문제 정답이 바뀌었습니다");
  await page.getByRole("button", { name: "📋 임무 결과" }).click();
  const res = page.getByRole("dialog", { name: "임무 결과" });
  await expect(res).toContainText("경로점");
  await expect(res).toContainText("0/4");
  // 끄면 기본 지도
  await page.getByRole("button", { name: "🎲 무작위 켬" }).click();
  await expect(page.locator(".toasts")).toContainText("새 정찰 임무(기본 지도)");
});
