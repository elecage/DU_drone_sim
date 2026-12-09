// FPV 비행: 과정 고르기 → FPV 쿼드로 바뀜 → 출발 게이트를 지나면 랩 시계 시작 → 아크로 전환 → 랩 기록 → 실기시험으로 돌아오면 방제기
import { test, expect, open } from "./fixtures";

test("FPV 비행: 출발 게이트를 지나면 랩이 시작되고, 앵글↔아크로를 바꾸며, 실기시험으로 돌아오면 원래 기체", async ({
  page,
  errors,
}) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "FPV 비행 시작" }).click();
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("FPV 220mm급 쿼드콥터", { timeout: 20_000 });
  const osd = page.getByLabel("FPV 화면 정보");
  await expect(osd).toContainText("출발 전");
  await expect(osd).toContainText("다음 게이트 S(출발)");
  await expect(osd).toContainText("ANGLE");
  await expect(page.getByRole("button", { name: "FPV", exact: true })).toHaveClass(/on/);

  // 시동 → 조금 떠서 앞으로: 출발 게이트(S)를 지나면 랩 1
  await page.keyboard.press("KeyE");
  await expect(hud).toContainText("시동 켜짐");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(800);
  await page.keyboard.down("ArrowUp");
  // 기본 코스는 입문(큰 문 4개, 2랩)
  await expect(osd).toContainText("랩 1/2", { timeout: 15_000 });
  await page.keyboard.up("ArrowUp");
  await expect(osd).toContainText("다음 게이트 1");

  // G 키로 아크로
  await page.keyboard.press("KeyG");
  await expect(osd).toContainText("ACRO");
  await expect(page.getByRole("button", { name: "아크로" })).toHaveClass(/on/);
  await page.keyboard.press("KeyG");
  await expect(osd).toContainText("ANGLE");

  // 랩 기록(아직 마친 랩 없음)
  await page.getByRole("button", { name: "⏱ 랩 기록" }).click();
  await expect(page.getByRole("dialog", { name: "랩 기록" })).toContainText("아직 마친 랩이 없습니다");
  await page.keyboard.press("Escape");

  // 실기시험으로: 원래 기체, OSD 없음
  await page.getByRole("button", { name: /교육 과정: FPV 비행/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "1종 실기시험 시작" })
    .click();
  await expect(hud).toContainText("1종 교육용 6축 방제기", { timeout: 20_000 });
  await expect(osd).toHaveCount(0);
  await expect(page.getByRole("button", { name: "📝 모의 평가" })).toBeVisible();
});
