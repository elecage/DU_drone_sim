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
  {
    win: "비행 전 기체 점검",
    openIt: (p) => () => p.getByRole("button", { name: "🔍 기체 점검" }).click(),
    close: "닫기",
  },
  { win: "조종기", openIt: (p) => () => p.getByRole("button", { name: "🎮 조종기" }).click(), close: "닫기" },
  {
    win: "모의 평가 시작",
    openIt: (p) => () => p.getByRole("button", { name: "📝 모의 평가" }).click(),
    close: "취소",
  },
  { win: "사용법 영상", openIt: (p) => () => p.getByRole("button", { name: "🎬 사용법 영상" }).click(), close: "닫기" },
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

test("로그인·기록 창을 열면 왼쪽 아래 상태 창이 숨어 겹치지 않고, Esc로 닫힌다", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page);
  const hud = page.locator(".panel.hud");
  await expect(hud).toBeVisible();
  await page.locator(".side-toggle").click();
  const side = page.getByRole("dialog", { name: "로그인 · 기록" });
  await expect(side).toBeVisible();
  await expect(hud).toBeHidden();
  const box = await side.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(720);
  await page.keyboard.press("Escape");
  await expect(side).toHaveCount(0);
  await expect(hud).toBeVisible();
});

test("글 입력 칸에서는 W·A·S·D가 글자로 들어가고 기체를 움직이지 않는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.locator(".panel.controls button", { hasText: "점검표" }).click();
  const name = page.getByRole("dialog", { name: "기체 점검표" }).getByPlaceholder("이름");
  await name.click();
  await name.fill("");
  await page.keyboard.type("wasd");
  await expect(name).toHaveValue("wasd");
  // 시동도 걸리지 않는다(E도 글자)
  await page.keyboard.type("e");
  await expect(name).toHaveValue("wasde");
  // 점검표를 여는 동안 상태 정보 창은 접혀 있으므로 시동 버튼으로 확인한다
  await page.waitForTimeout(500);
  await expect(page.getByRole("button", { name: "⏻ 시동 걸기" })).toBeVisible();
});

test("사용법 영상 창은 지금 과정을 맨 위에 두고, 과정마다 유튜브 영상을 새 탭으로 연다", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.scenario", "recon"));
  await page.goto("/");
  await page.getByRole("button", { name: "🎬 사용법 영상" }).click();
  const w = page.getByRole("dialog", { name: "사용법 영상" });
  await expect(w.locator("li").first()).toContainText("순찰·감시");
  await expect(w.locator("li").first()).toContainText("현재 과정");
  // 7과정 × 2편 + 드론 조립: 모두 다른 영상
  const hrefs = await w.locator("li a").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  expect(new Set(hrefs).size).toBe(15);
  for (const h of hrefs) expect(h).toMatch(/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/);
  const link = w.getByRole("link", { name: /순찰·감시 조종기 편/ });
  await expect(link).toHaveAttribute("href", /fu6ZrEbd9q4$/);
  await expect(link).toHaveAttribute("target", "_blank");
});

test("처음 여는 과정 고르기 창에서도 사용법 영상을 열고, Esc는 영상 창만 닫는다", async ({ page }) => {
  await page.goto("/");
  const picker = page.getByRole("dialog", { name: "교육 과정 고르기" });
  await picker.getByRole("button", { name: /사용법 영상/ }).click();
  const w = page.getByRole("dialog", { name: "사용법 영상" });
  await expect(w).toBeVisible();
  await expect(w.getByText("현재 과정")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(w).toHaveCount(0);
  await expect(picker).toBeVisible();
});
