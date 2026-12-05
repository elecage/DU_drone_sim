// 떠 있는 창은 모두 닫을 수 있어야 한다(닫기 버튼과 Esc 키).
import { test, expect, open, type Page } from "./fixtures";

/** 창을 열고 Esc로 닫은 뒤, 다시 열어 닫기 버튼으로 닫는다 */
async function closesBoth(page: Page, openIt: () => Promise<unknown>, win: string, closeName: RegExp | string) {
  const w = page.getByRole("dialog", { name: win });
  await openIt();
  await expect(w).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(w).toHaveCount(0);
  await openIt();
  await expect(w).toBeVisible();
  await w.getByRole("button", { name: closeName }).first().click();
  await expect(w).toHaveCount(0);
}

test("모든 창은 Esc와 닫기 버튼으로 닫힌다", async ({ page, errors }) => {
  void errors;
  await open(page);
  const controls = page.locator(".panel.controls");

  await closesBoth(page, () => controls.getByRole("button", { name: /점검표/ }).click(), "기체 점검표", /닫기/);
  await closesBoth(page, () => page.getByText("📚 회차별 과정").click(), "회차별 과정", /닫기/);
  await closesBoth(page, () => page.getByRole("button", { name: "🎮 조종기" }).click(), "조종기", "닫기");
  await closesBoth(page, () => page.getByRole("button", { name: "📝 모의 평가" }).click(), "모의 평가 시작", "취소");

  // 비행 기록 결과 창
  const record = async () => {
    await page.getByText("● 기록 시작").click();
    await page.waitForTimeout(800);
    await page.getByText("■ 기록 종료").click();
  };
  await closesBoth(page, record, "비행 기록 결과", "닫기");
});

test("비행 기록 결과 창은 오른쪽 위 조작 버튼을 가리지 않는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("● 기록 시작").click();
  await page.waitForTimeout(800);
  await page.getByText("■ 기록 종료").click();
  const result = await page.getByRole("dialog", { name: "비행 기록 결과" }).boundingBox();
  const controls = await page.locator(".panel.controls").boundingBox();
  expect(result && controls).toBeTruthy();
  expect(result!.y).toBeGreaterThanOrEqual(controls!.y + controls!.height);
});
