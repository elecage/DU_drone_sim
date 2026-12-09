// 방제 실무 과정: 회차 목록, 약량 계산기 문제, 작업 판단 시나리오, 회차 연습 단계 확인, 살포 데모
import { test, expect, open } from "./fixtures";
import type { Page } from "@playwright/test";

async function toSpray(page: Page) {
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  await expect(page.locator(".panel.hud")).toContainText("약액", { timeout: 20_000 });
  await page.keyboard.press("Escape"); // 방제 설정 창 닫기
}

test("방제 과정: 8회차 목록, 약량 계산 문제를 맞히고 약액을 채우면 2회차 연습을 마친다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await toSpray(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await expect(cur).toContainText("드론 방제 실무 과정");
  // 실무 1~8회차 + 심화(자동 비행) 9~15회차 + 경사지·장애물 16~18회차
  await expect(cur.locator(".cur-weeks li")).toHaveCount(18);
  await cur.getByRole("button", { name: /2회 농약과 약량 계산/ }).click();
  // 데모가 없는 회차는 데모 버튼 대신 도구 버튼
  await expect(cur.getByRole("button", { name: "▶ 데모 보기" })).toHaveCount(0);
  await cur.getByRole("button", { name: "🧮 약량 계산기" }).click();

  const calc = page.getByRole("dialog", { name: "약량 계산기" });
  // 기본값: 3,000m², 8L/ha, 16배 → 약액 2.4L, 약제 150mL
  await expect(calc).toContainText("2.4 L");
  await expect(calc).toContainText("150 mL");
  await calc.getByRole("textbox", { name: "문제 1 답" }).fill("2.4");
  await calc.getByRole("textbox", { name: "문제 2 답" }).fill("100");
  await calc.getByRole("textbox", { name: "문제 3 답" }).fill("2");
  await calc.getByRole("textbox", { name: "문제 4 답" }).fill("0.96");
  await calc.getByRole("button", { name: "채점" }).click();
  await expect(calc).toContainText("✗ 약제 = 약액 ÷ 희석배수");
  await calc.getByRole("textbox", { name: "문제 2 답" }).fill("150");
  await calc.getByRole("button", { name: "채점" }).click();
  await expect(calc).toContainText("모두 맞혔습니다");
  await calc.getByRole("button", { name: "닫기" }).click();

  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await cur.getByRole("button", { name: "✈ 단계별 연습 시작" }).click();
  const coach = page.locator(".panel.coach");
  // 계산 단계는 이미 맞혔으므로 바로 넘어가고, 약액 채우기 단계
  await expect(coach).toContainText("약액 2.4L 이상", { timeout: 15_000 });
  await page.getByRole("button", { name: "🛢 방제 설정" }).click();
  await page
    .getByRole("dialog", { name: "방제 설정" })
    .getByRole("button", { name: /약액 채우기/ })
    .click();
  await expect(coach).toContainText("모든 단계를 마쳤습니다", { timeout: 15_000 });
});

test("방제 과정: 작업 판단 시나리오를 모두 맞혀야 통과한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await toSpray(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await cur.getByRole("button", { name: /3회 작업 전 준비와 작업 판단/ }).click();
  await cur.getByRole("button", { name: "⚖ 작업 판단 시나리오" }).click();
  const judge = page.getByRole("dialog", { name: "작업 판단 시나리오" });
  const pick = (n: number, text: RegExp) =>
    judge
      .getByRole("group", { name: new RegExp(`시나리오 ${n}:`) })
      .getByRole("radio", { name: text })
      .check();
  await pick(1, /그대로 작업한다/);
  await pick(2, /기다리거나 다른 날로/);
  await pick(3, /알리고 벌통/);
  await pick(4, /안전 거리를 두고/);
  // 농식품부 PLS 안내: 작업 지도·평행 살포, 비산이 적은 제형
  await pick(5, /작업 지도를 그려/);
  await pick(6, /입제\(알갱이\)/);
  await pick(7, /^작업한다/);
  // 농촌진흥청 안전사용 매뉴얼: 안개·비, 두 대 200m, 추락·조종 불능 대처
  await pick(8, /안개가 걷히고/);
  await pick(9, /200m 넘게/);
  await pick(10, /모터 정지\)/);
  await pick(11, /사람이 없는 곳 위에서/);
  await judge.getByRole("button", { name: "채점" }).click();
  await expect(judge.getByRole("group", { name: /시나리오 1:/ })).toContainText("✗");
  await expect(judge).not.toContainText("모두 맞혔습니다");
  await pick(1, /3m\/s 이하로 약해질 때까지/);
  await judge.getByRole("button", { name: "채점" }).click();
  await expect(judge).toContainText("모두 맞혔습니다");
  await page.keyboard.press("Escape");
  await expect(judge).toHaveCount(0);
});

test("방제 과정: 5회차 데모는 논 위에서 살포하며 날고, 살포 지도에 쌓인다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await toSpray(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  const cur = page.getByRole("dialog", { name: "회차별 과정" });
  await cur.getByRole("button", { name: /5회 한 줄 살포/ }).click();
  await expect(cur).toContainText("약액 10L");
  await cur.getByRole("button", { name: "▶ 데모 보기" }).click();
  // 데모가 약액을 채우고 날다가 논 위에서 살포를 켠다
  await expect(page.locator(".panel.hud")).toContainText("💧 살포 중", { timeout: 60_000 });
  await expect
    .poll(
      async () => {
        const t = (await page.locator(".panel.hud").textContent()) ?? "";
        return Number(/뿌린 양\s*([\d.]+)/.exec(t)?.[1] ?? 0);
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0.05);
  // 착륙해 시동이 꺼지면 살포 결과가 열린다
  await expect(page.getByRole("dialog", { name: "살포 결과" })).toBeVisible({ timeout: 90_000 });
});

test("방제 17회차: 다랑이 연습장으로 바뀌고, 전선 아래 살포 제외·전선 접근을 결과에서 센다", async ({
  page,
  errors,
}) => {
  void errors;
  test.slow();
  await open(page);
  await toSpray(page);
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-weeks button", { hasText: "전선·전봇대 주변 살포" }).click();
  await page.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  const coach = page.locator(".panel.coach");
  await expect(coach).toContainText("이륙", { timeout: 20_000 });
  // 미니맵에 다랑이(필지 5개)·전선이 그려진다: 결과 창에 전선 항목이 생긴다
  await page.getByRole("button", { name: "📊 살포 결과" }).click();
  const res = page.getByRole("dialog", { name: "살포 결과" });
  await expect(res).toContainText("살포 제외 구역(전선 아래) 살포");
  await expect(res).toContainText("전선 3m 안으로 접근");
  // 평지 논으로 돌아오는 회차를 고르면 전선 항목이 사라진다
  await res.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "📚 회차별 과정" }).click();
  await page.locator(".cur-weeks button", { hasText: "평행 왕복 살포" }).click();
  await page.locator(".cur-actions button", { hasText: "단계별 연습 시작" }).click();
  await expect(coach).toContainText("첫 줄 시작점", { timeout: 20_000 });
  await page.getByRole("button", { name: "📊 살포 결과" }).click();
  await expect(page.getByRole("dialog", { name: "살포 결과" })).not.toContainText("전선 3m");
});

test("방제 점검표: 살포 전 항목을 모두 확인해야 완료되고, 살포 후에는 방제 기록부가 자동으로 채워진다", async ({
  page,
  errors,
}) => {
  void errors;
  // 방제 연습장(살포 장면)을 그리는 동안 느린 CI에서는 한 번 누르는 데도 오래 걸린다
  test.setTimeout(150_000);
  await open(page);
  await toSpray(page);
  await page.getByRole("button", { name: "📋 방제 점검표" }).click();
  const dlg = page.getByRole("dialog", { name: "방제 안전점검" });
  await expect(dlg).toContainText("살포 전");
  const done = dlg.getByRole("button", { name: "살포 전 점검 완료" });
  await expect(done).toBeDisabled();
  // 느린 CI에서는 '움직이지 않음' 확인이 끝나지 않아 DOM에서 바로 누른다
  const boxes = dlg.locator('input[type="checkbox"]');
  const n = await boxes.count();
  for (let i = 0; i < n; i++) {
    // 한 번에 하나씩(앞 클릭이 상태에 반영된 뒤 다음 것을)
    await boxes.nth(i).evaluate((el) => (el as HTMLInputElement).click());
    await expect(boxes.nth(i)).toBeChecked();
  }
  await expect(dlg.getByRole("checkbox", { checked: false })).toHaveCount(0);
  await done.click();
  await expect(dlg).toContainText("완료 ✓");
  // 느린 CI에서 '움직이지 않음' 확인이 끝나지 않을 때가 있어 DOM에서 바로 누른다
  await dlg.getByRole("tab", { name: /살포 후/ }).evaluate((el) => (el as HTMLButtonElement).click());
  await expect(dlg).toContainText("방제 기록부");
  await expect(dlg).toContainText("목표 8L/ha");
});
