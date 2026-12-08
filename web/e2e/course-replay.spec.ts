// 과정 비행 기록·리플레이: 방제·FPV·정찰에서 기록하고 다시 보면 과정 장치 상태(약액·살포, 게이트)가 그때처럼 나오고,
// 채점표는 시험장 채점표가 아니라 그 과정의 기준(살포 결과·랩 기록·임무 결과)으로 나온다
import { test, expect, open, takeOff } from "./fixtures";
import type { Page } from "@playwright/test";

async function pick(page: Page, name: string) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: `${name} 시작` })
    .click();
}

test("방제: 기록하고 리플레이하면 살포 상태(약액·살포 중)가 그때처럼 나온다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "방제 실무");
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await settings.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "● 기록 시작" }).click();
  await takeOff(page);
  await page.keyboard.press("KeyF");
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("💧 살포 중", { timeout: 10_000 });
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(3000);
  await page.keyboard.up("ArrowUp");
  await page.keyboard.press("KeyF");
  await expect(hud).toContainText("살포 꺼짐");
  await page.getByRole("button", { name: "■ 기록 종료" }).click();
  const rec = page.getByRole("dialog", { name: "비행 기록 결과" });
  await expect(rec).toBeVisible();
  await rec.getByRole("button", { name: "▶ 리플레이" }).click();
  const bar = page.getByRole("region", { name: "리플레이" });
  await expect(bar).toBeVisible();
  // 채점표는 시험장 채점표가 아니라 방제 기준(살포 결과)이고, 채점표 버튼으로 숨긴다
  await expect(page.locator(".exam-panel")).toHaveCount(0);
  const sheet = page.getByRole("dialog", { name: "살포 결과" });
  await expect(sheet).toBeVisible();
  await bar.getByRole("button", { name: "채점표" }).click();
  await expect(sheet).toHaveCount(0);
  // 다시 보는 동안 상태 정보에 그때의 약액·살포가 나온다
  await expect(hud).toContainText("약액", { timeout: 10_000 });
  await expect(hud).toContainText("💧 살포 중", { timeout: 30_000 });
  // 리플레이에서 살포 분석(기록 끝의 살포량 지도·지나온 길)
  await bar.getByRole("button", { name: "🔬 분석" }).click();
  const ana = page.getByRole("dialog", { name: "살포 분석" });
  await expect(ana).toContainText("적정 면적");
  await ana.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(ana).toHaveCount(0);
  await bar.getByRole("button", { name: /닫기/ }).click();
  await expect(bar).toHaveCount(0);
});

test("FPV: 기록하고 리플레이하면 FPV 상태(다음 게이트)가 나온다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "FPV 비행");
  await expect(page.locator(".fpv-osd")).toContainText("다음 게이트", { timeout: 20_000 });
  await page.getByRole("button", { name: "● 기록 시작" }).click();
  await takeOff(page);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "■ 기록 종료" }).click();
  const rec = page.getByRole("dialog", { name: "비행 기록 결과" });
  await rec.getByRole("button", { name: "▶ 리플레이" }).click();
  await expect(page.getByRole("region", { name: "리플레이" })).toBeVisible();
  await expect(page.locator(".fpv-osd")).toContainText("다음 게이트");
  await expect(page.getByRole("dialog", { name: "랩 기록" })).toBeVisible();
});

test("정찰: 리플레이 채점표는 정찰 기준(경로점·식별)이고 숨길 수 있다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await pick(page, "정찰·감시");
  await page.getByRole("button", { name: "● 기록 시작" }).click();
  await takeOff(page);
  // 앞으로 조금 날아 지나온 길·배터리 그래프가 생기게
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(2500);
  await page.keyboard.up("ArrowUp");
  await page.getByRole("button", { name: "■ 기록 종료" }).click();
  const rec = page.getByRole("dialog", { name: "비행 기록 결과" });
  // 기록 결과 창에도 시험장 채점(정지비행) 대신 정찰 기준 요약
  await expect(rec).toContainText("정찰·감시 채점: 임무 미완 · 경로점");
  await expect(rec).not.toContainText("정지비행");
  await rec.getByRole("button", { name: "▶ 리플레이" }).click();
  const bar = page.getByRole("region", { name: "리플레이" });
  await expect(bar).toBeVisible();
  await expect(page.locator(".exam-panel")).toHaveCount(0);
  const sheet = page.getByRole("dialog", { name: "임무 결과" });
  await expect(sheet).toContainText("경로점");
  // 리플레이에서는 다시 하기 버튼이 없다
  await expect(sheet.getByRole("button", { name: "출발점에서 다시" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "닫기" }).click();
  await expect(sheet).toHaveCount(0);
  await bar.getByRole("button", { name: "채점표" }).click();
  await expect(sheet).toBeVisible();
  // 리플레이에서도 비행 분석(지나온 길·배터리 그래프)을 연다
  await bar.getByRole("button", { name: "🔬 분석" }).click();
  const ana = page.getByRole("dialog", { name: "정찰 분석" });
  await expect(ana).toBeVisible();
  await expect(ana.getByRole("figure", { name: "배터리 시간 그래프" })).toBeVisible();
  // 분석 창은 리플레이 막대를 덮으므로 창의 닫기로 닫는다
  await ana.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(ana).toHaveCount(0);
});
