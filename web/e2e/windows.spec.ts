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

const record = (page: Page) => async () => {
  await page.getByText("● 기록 시작").click();
  await page.waitForTimeout(800);
  await page.getByText("■ 기록 종료").click();
};

// 창마다 따로 돌린다(한 테스트에 몰면 느린 CI에서 시간 제한을 넘는다)
type Win = { win: string; openIt: (page: Page) => () => Promise<unknown>; close: RegExp | string };
const windows: Win[] = [
  {
    win: "기체 점검표",
    openIt: (p) => () => p.locator(".panel.controls button", { hasText: "점검표" }).click(),
    close: /닫기/,
  },
  { win: "회차별 과정", openIt: (p) => () => p.getByText("📚 회차별 과정").click(), close: /닫기/ },
  { win: "조종기", openIt: (p) => () => p.getByRole("button", { name: "🎮 조종기" }).click(), close: "닫기" },
  {
    win: "모의 평가 시작",
    openIt: (p) => () => p.getByRole("button", { name: "📝 모의 평가" }).click(),
    close: "취소",
  },
  { win: "비행 기록 결과", openIt: record, close: "닫기" },
];

for (const { win, openIt, close } of windows) {
  test(`${win} 창은 Esc와 닫기 버튼으로 닫힌다`, async ({ page, errors }) => {
    void errors;
    await open(page);
    await closesBoth(page, openIt(page), win, close);
  });
}

test("비행 기록 결과 창은 오른쪽 위 조작 버튼을 가리지 않는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await record(page)();
  const result = await page.getByRole("dialog", { name: "비행 기록 결과" }).boundingBox();
  const controls = await page.locator(".panel.controls").boundingBox();
  expect(result && controls).toBeTruthy();
  expect(result!.y).toBeGreaterThanOrEqual(controls!.y + controls!.height);
});
