// 과정 비행 분석(FPV·수색·정찰): 날고 나서 🔬 비행 분석을 열면 전체 지도·시간 그래프·과정별 표가 나온다
import { test, expect, open, takeOff } from "./fixtures";
import type { Page } from "@playwright/test";

async function pick(page: Page, name: string) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: `${name} 시작` })
    .click();
}

test("수색 분석: 본 면적·실종자 표와 시간 그래프", async ({ page, errors }) => {
  void errors;
  test.setTimeout(300_000);
  await open(page);
  await pick(page, "수색·구조");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 20_000 });
  await takeOff(page);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(2500);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(3000);
  await page.keyboard.up("ArrowUp");
  await page.getByRole("button", { name: "🔬 비행 분석" }).click();
  const ana = page.getByRole("dialog", { name: "수색 분석" });
  await expect(ana).toContainText("찾은 실종자");
  await expect(ana).toContainText("본 면적");
  await expect(ana.getByRole("figure", { name: "본 면적 시간 그래프" })).toBeVisible();
  await expect(ana.locator(".analysis-side tr")).not.toHaveCount(0);
  await ana.getByRole("button", { name: "닫기" }).click();
  await expect(ana).toHaveCount(0);
});

test("정찰 분석: 경로점·신고 지점·배터리 그래프(귀환 기준선)", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "정찰·감시");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 20_000 });
  await takeOff(page);
  await page.waitForTimeout(2000);
  await page.getByRole("button", { name: "🔬 비행 분석" }).click();
  const ana = page.getByRole("dialog", { name: "정찰 분석" });
  await expect(ana).toContainText("경로점");
  await expect(ana).toContainText("신고(관심) 지점");
  await expect(ana.getByRole("figure", { name: "배터리 시간 그래프" })).toContainText("귀환 기준");
});

test("FPV 분석: 랩 표와 속도 그래프", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "FPV 비행");
  await expect(page.locator(".fpv-osd")).toContainText("다음 게이트", { timeout: 20_000 });
  await takeOff(page);
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(2000);
  await page.keyboard.up("ArrowUp");
  await page.getByRole("button", { name: "🔬 비행 분석" }).click();
  const ana = page.getByRole("dialog", { name: "FPV 비행 분석" });
  await expect(ana).toContainText("랩");
  await expect(ana.getByRole("figure", { name: "속도 시간 그래프" })).toBeVisible();
});
