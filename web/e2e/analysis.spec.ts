// 살포 분석·미니맵: 살포 비행 → 미니맵 → 🔬 살포 분석(요약·분포·필지별·약액 수지·위반, 칸 값, 색 바꾸기) → FPV 미니맵
import { test, expect, open } from "./fixtures";

test("살포 분석: 전체 지도·칸 값·단면·필지별·약액 수지, 미니맵 전체/주변·닫기", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await settings.getByRole("button", { name: "유량 적용" }).click();
  await settings.getByRole("button", { name: "닫기" }).click();

  // 미니맵: 과정 연습장에서 보이고 전체·주변을 바꾸고 닫았다 열 수 있다
  const mini = page.getByLabel("연습장 미니맵");
  await expect(mini).toBeVisible();
  await mini.getByRole("button", { name: "주변" }).click();
  await expect(mini.getByRole("button", { name: "주변" })).toHaveClass(/on/);
  await page.getByRole("button", { name: "미니맵 닫기" }).click();
  await expect(mini).toHaveCount(0);
  await page.getByRole("button", { name: "🗺 미니맵" }).click();
  await expect(page.getByLabel("연습장 미니맵")).toBeVisible();

  // 이륙 → 살포하며 앞으로
  const hud = page.locator(".panel.hud");
  await page.keyboard.press("KeyE");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(2500);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyF");
  await page.keyboard.down("ArrowUp");
  await expect(hud).toContainText("💧 살포 중", { timeout: 10_000 });
  await page.waitForTimeout(5000);
  await page.keyboard.up("ArrowUp");

  await page.getByRole("button", { name: "🔬 살포 분석" }).click();
  const an = page.getByRole("dialog", { name: "살포 분석" });
  await expect(an).toContainText("적정 면적");
  await expect(an).toContainText("살포량 분포");
  await expect(an).toContainText("연습 논");
  await expect(an).toContainText("필요한 양");
  // 이착륙장(필지 밖)에서 켰으니 '필지 밖 살포' 시간이 있다
  await expect(an).toContainText("필지 밖 살포");
  await expect(an.getByLabel("단면 살포량 그래프")).toBeVisible();
  // 마우스를 올리면 그 칸의 살포량
  const map = an.getByLabel("살포량 지도");
  const bb = await map.boundingBox();
  if (!bb) throw new Error("지도 없음");
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await expect(an.locator(".analysis-tip")).toContainText("L/ha");
  // 색 바꾸기: 범례가 바뀐다
  await expect(an.getByLabel("범례")).toContainText("미살포");
  await an.getByRole("button", { name: "목표 대비 색" }).click();
  await expect(an.getByLabel("범례")).toContainText("목표보다 적으면 파랑");
  // 끌어서 단면을 새로 긋는다
  await page.mouse.move(bb.x + 40, bb.y + 40);
  await page.mouse.down();
  await page.mouse.move(bb.x + bb.width - 40, bb.y + bb.height - 40, { steps: 5 });
  await page.mouse.up();
  await expect(an).toContainText("단면 A→B");
  await page.keyboard.press("Escape");
  await expect(an).toHaveCount(0);

  // FPV에도 미니맵(게이트)
  await page.getByRole("button", { name: /교육 과정: 방제 실무/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "FPV 비행 시작" }).click();
  await expect(page.getByLabel("연습장 미니맵")).toContainText("다음 게이트");
  // 실기시험에는 미니맵이 없다
  await page.getByRole("button", { name: /교육 과정: FPV 비행/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "1종 실기시험 시작" })
    .click();
  await expect(page.getByLabel("연습장 미니맵")).toHaveCount(0);
});
