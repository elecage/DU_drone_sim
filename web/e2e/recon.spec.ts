// 정찰·감시(시가지 순찰): 과정 고르기 → 순찰 상태 줄(상황 수 비밀) → 조준점 보고·오보 → 날면 배터리 감소 → 임무 결과 → 실기시험으로
import { test, expect, open } from "./fixtures";

test("정찰·감시: 순찰 상태(상황 수는 비밀), 조준점 보고와 오보, 창 숨기기, 임무 결과", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("순찰 경로점 1/12", { timeout: 20_000 });
  await expect(bar).toContainText("발견 0건");
  await expect(bar).toContainText("🔋 100%");
  // 상황이 몇 건인지는 알려 주지 않는다
  await expect(bar).not.toContainText("/3");
  await expect(page.getByLabel("짐벌 카메라 화면")).toBeVisible();

  // 발견 보고(F): 조준점(경찰서 옥상 이착륙장 앞 길)에 상황이 없으면 오보로 센다. 메뉴 없이 키 하나로
  await page.keyboard.press("KeyF");
  await expect(page.locator(".toasts")).toContainText("오보");
  await expect(bar).toContainText("오보 1");
  await expect(page.getByRole("dialog", { name: "상황 보고" })).toHaveCount(0);

  // 창 숨기기: 짐벌 보조 화면·상태 줄을 숨겼다가 같은 자리 버튼으로 다시 보인다
  await page.getByRole("button", { name: "짐벌 카메라 숨기기" }).click();
  await expect(page.getByLabel("짐벌 카메라 화면")).toHaveCount(0);
  await page.getByRole("button", { name: "짐벌 카메라 보이기" }).click();
  await expect(page.getByLabel("짐벌 카메라 화면")).toBeVisible();
  await page.getByRole("button", { name: "상태 줄 숨기기" }).click();
  await expect(page.locator(".recon-bar.folded")).toBeVisible();
  await page.getByRole("button", { name: "정찰 상태 보이기" }).click();
  await expect(bar).toContainText("발견 0건");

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
  // 아직 날고 있으면 미완이 아니라 진행 중
  await expect(result).toContainText("진행 중");
  await expect(result).toContainText("0/12");
  // 임무 중에는 못 찾은 상황이 몇 건인지 알려 주지 않는다
  await expect(result).toContainText("모두 몇 건인지는 임무를 마치면 알려 줍니다");
  await expect(result).toContainText("오보");

  await page.getByRole("button", { name: /교육 과정: 정찰·감시/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "1종 실기시험 시작" })
    .click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("button", { name: "📝 모의 평가" })).toBeVisible();
});

test("정찰 무작위 임무: 새 임무마다 시가지·상황·순찰 경로가 바뀐다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.recon.random", "1"));
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  // 무작위 임무는 지역 고르기 창 안에서 켜고 끈다(수색 무작위 지형과 같은 자리)
  const areaBtn = page.getByRole("button", { name: /🏙 지역:/ });
  const areas = page.getByRole("dialog", { name: "정찰 지역 고르기" });
  const random = areas.getByRole("checkbox", { name: /무작위 임무/ });
  await areaBtn.click({ timeout: 20_000 });
  await expect(random).toBeChecked();
  await areas.getByRole("button", { name: "닫기" }).click();
  await expect(areas).toHaveCount(0);
  await page.getByRole("button", { name: "🔄 새 임무" }).click();
  await expect(page.locator(".toasts")).toContainText("시가지·상황·순찰 경로가 바뀌었습니다");
  await page.getByRole("button", { name: "📋 임무 결과" }).click();
  const res = page.getByRole("dialog", { name: "임무 결과" });
  await expect(res).toContainText("경로점");
  await expect(res).toContainText("0/12");
  // 끄면 기본 지도
  await areaBtn.click();
  await random.uncheck();
  await expect(page.locator(".toasts")).toContainText("새 정찰 임무(기본 시가지)");
});
