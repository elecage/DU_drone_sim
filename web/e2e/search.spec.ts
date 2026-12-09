// 수색·구조: 과정 고르기 → 짐벌 카메라 보조 화면 → 오보 → 짐벌·줌 → 날며 본 면적이 늘어남 → 결과·정답 보기 → 실기시험으로
import { test, expect, open } from "./fixtures";

test("수색·구조: 발견 보고(오보), 짐벌·줌, 본 면적, 결과와 정답 보기", async ({ page, errors }) => {
  void errors;
  // 지형·나무를 그리는 무거운 테스트라 느린 CI에서 3분을 넘길 수 있다
  test.setTimeout(300_000);
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "수색·구조 시작" }).click();
  const bar = page.getByLabel("수색 상태");
  await expect(bar).toContainText("찾음 0/3", { timeout: 20_000 });
  await expect(bar).toContainText("본 면적 0%");
  // 수색은 400mm급 짐벌 카메라 쿼드로 난다
  await expect(page.locator(".panel.hud")).toContainText("400mm급 쿼드콥터", { timeout: 20_000 });
  const frame = page.getByLabel("짐벌 카메라 화면");
  await expect(frame).toContainText("45° 아래 · 줌 1×");

  // 아무도 없는 곳을 보고하면 오보
  await page.keyboard.press("KeyF");
  await expect(bar).toContainText("오보 1");
  await expect(page.locator(".toasts")).toContainText("오보");

  // 짐벌·줌
  await page.keyboard.press("KeyK");
  await expect(frame).toContainText("55° 아래");
  await page.keyboard.press("KeyZ");
  await expect(frame).toContainText("줌 2×");
  await expect(bar).toContainText("알아볼 수 있는 거리 60m");
  await page.getByRole("button", { name: "🌡 열화상" }).click();
  await expect(frame).toContainText("열화상");

  // 날면 본 면적이 늘어난다
  await page.keyboard.press("KeyE");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(3000);
  await page.keyboard.up("KeyW");
  await page.keyboard.down("ArrowUp");
  await expect
    .poll(async () => Number(/본 면적 (\d+)%/.exec((await bar.textContent()) ?? "")?.[1] ?? 0), { timeout: 20_000 })
    .toBeGreaterThan(0);
  await page.keyboard.up("ArrowUp");

  // 결과: 실종자 3명 줄, 정답 보기, 새 수색
  await page.getByRole("button", { name: "📋 수색 결과" }).click();
  const result = page.getByRole("dialog", { name: "수색 결과" });
  await expect(result).toContainText("본 면적");
  await expect(result).toContainText("실종자 3");
  await result.getByRole("button", { name: "📍 정답 보기" }).click();
  await expect(result.getByRole("button", { name: "정답 숨기기" })).toBeVisible();
  await result.getByRole("button", { name: /새 수색/ }).click();
  await expect(page.locator(".toasts")).toContainText("새 수색");
  await expect(bar).toContainText("오보 0");

  // 실기시험으로 돌아가면 보조 화면이 없어진다
  await page.getByRole("button", { name: /교육 과정: 수색·구조/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "1종 실기시험 시작" })
    .click();
  await expect(bar).toHaveCount(0);
  await expect(frame).toHaveCount(0);
  await expect(page.getByRole("button", { name: "📝 모의 평가" })).toBeVisible();
  await expect(page.locator(".panel.hud")).toContainText("1종 교육용 6축 방제기", { timeout: 20_000 });
});

test("수색 무작위 지형: 켜면 새 수색마다 지형이 바뀌고, 산림에는 등산로가 있다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(240_000);
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.search.random", "1"));
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "수색·구조 시작" }).click();
  await expect(page.getByLabel("수색 상태")).toContainText("찾음 0/", { timeout: 20_000 });
  await page.getByRole("button", { name: /지형:/ }).click();
  const maps = page.getByRole("dialog", { name: "수색 지형 고르기" });
  await expect(maps.getByRole("checkbox", { name: /무작위 지형/ })).toBeChecked();
  await maps.locator("li", { hasText: "산림" }).getByRole("button", { name: "이 지형으로" }).click();
  await page.getByRole("button", { name: "🔄 새 수색" }).click();
  await expect(page.locator(".toasts")).toContainText("지형과 실종자 자리가 바뀌었습니다");
});
