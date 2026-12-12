// 방제 교육: 방제 연습장으로 바꾸고, 약액을 채워 살포 비행을 하면 살포량·결과가 쌓이고, 실기시험장으로 돌아온다
import { test, expect, open, said } from "./fixtures";

const hudNum = async (page: import("@playwright/test").Page, re: RegExp) => {
  const t = (await page.locator(".panel.hud").textContent()) ?? "";
  const m = re.exec(t);
  return m ? Number(m[1]) : NaN;
};

test("방제 교육: 약액 채우기 → 살포 비행 → 살포 결과 → 실기시험장으로", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  const hud = page.locator(".panel.hud");
  // 왼쪽 위 과정 버튼 → 교육 과정 고르기 → 방제 실무
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  await expect(page.getByRole("button", { name: /교육 과정: 방제 실무/ })).toBeVisible();
  // 시험 전용 버튼은 숨고, 방제 버튼이 나온다
  await expect(page.getByRole("button", { name: "📝 모의 평가" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "위에서" })).toBeVisible();
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await expect(settings).toBeVisible();
  await expect(hud).toContainText("약액 0.0 / 10 L");
  await expect(hud).toContainText("기체 15.5 kg");

  // 빈 탱크로는 살포를 켤 수 없다
  await page.keyboard.press("KeyF");
  await expect(page.locator(".toasts")).toContainText("약액이 비어 있습니다");

  // 약액을 채우면 무거워진다. 유량 계산: 8 L/ha × 4 m/s × 5 m × 60 ÷ 10,000 = 0.96 L/min
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await expect(hud).toContainText("약액 10.0 / 10 L");
  await expect(hud).toContainText("기체 25.5 kg");
  await expect(settings).toContainText("0.96 L/min");
  await settings.getByRole("button", { name: "유량 적용" }).click();
  await settings.getByRole("button", { name: "닫기" }).click();

  // 시동 → 이륙 → 살포 켜고 앞(논 쪽)으로
  await page.keyboard.press("KeyE");
  await expect(hud).toContainText("시동 켜짐");
  // 시동 중에는 약액을 채울 수 없다
  await page.getByRole("button", { name: "🛢 방제 설정" }).click();
  await expect(settings.getByRole("button", { name: /약액 채우기/ })).toBeDisabled();
  await settings.getByRole("button", { name: "닫기" }).click();
  await page.keyboard.down("KeyW");
  await expect.poll(() => hudNum(page, /고도\(스키드\)\s*([\d.]+)/), { timeout: 20_000 }).toBeGreaterThan(2.5);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyF");
  await expect(page.getByRole("button", { name: "💧 살포 끄기" })).toBeVisible();
  await page.keyboard.down("ArrowUp");
  await expect(hud).toContainText("💧 살포 중", { timeout: 10_000 });
  // 이착륙장(필지 밖)에서 켰으므로 경고가 나온다
  await expect.poll(() => said(page), { timeout: 15_000 }).toContainEqual(expect.stringContaining("필지 밖입니다"));
  await expect.poll(() => hudNum(page, /뿌린 양\s*([\d.]+)/), { timeout: 30_000 }).toBeGreaterThan(0.2);
  await page.keyboard.up("ArrowUp");
  await page.keyboard.press("KeyF");
  await expect(hud).toContainText("살포 꺼짐");
  // 약액만큼 가벼워졌다
  expect(await hudNum(page, /기체\s*([\d.]+)\s*kg/)).toBeLessThan(28);

  // 살포 결과: 뿌린 양·필지 안 양이 있고, 민감 구역(시설하우스) 줄이 있다
  await page.getByRole("button", { name: "📊 살포 결과" }).click();
  const result = page.getByRole("dialog", { name: "살포 결과" });
  await expect(result).toContainText("적정(목표");
  await expect(result).toContainText("시설하우스");
  await expect(result).toContainText("필지 밖 살포");
  await expect
    .poll(async () => {
      const m = /필지 밖\(비산\)\s*([\d.]+)\s*·\s*([\d.]+)/.exec((await result.textContent()) ?? "");
      return m ? Number(m[2]) : 0;
    })
    .toBeGreaterThan(0.05);
  await result.getByRole("button", { name: "닫기" }).click();

  // 위에서 보기, 새 작업
  await page.getByRole("button", { name: "위에서" }).click();
  await page.getByRole("button", { name: "🛢 방제 설정" }).click();
  await settings.getByRole("button", { name: /새 작업/ }).click();
  await expect(hud).toContainText("뿌린 양 0.00 L");

  // 실기시험으로 바꾸면 시험 버튼이 돌아오고, 살포 정보는 사라진다
  await page.getByRole("button", { name: /교육 과정: 방제 실무/ }).click();
  await page
    .getByRole("dialog", { name: "교육 과정 고르기" })
    .getByRole("button", { name: "1종 실기시험 시작" })
    .click();
  await expect(page.getByRole("button", { name: /교육 과정: 1종 실기시험/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "📝 모의 평가" })).toBeVisible();
  await expect(page.getByRole("button", { name: "위에서" })).toHaveCount(0);
  await expect(hud).not.toContainText("약액");
  await expect(hud).toContainText("지상", { timeout: 10_000 });
});

test("처음 열면 교육 과정을 고른다: 준비 중 과정은 고를 수 없고, 고른 과정은 다음에 다시 열 때 이어진다", async ({
  page,
  errors,
}) => {
  void errors;
  await page.addInitScript(() => {
    // 첫 방문처럼(한 번만): 고른 과정이 없다
    if (!sessionStorage.getItem("seen")) {
      sessionStorage.setItem("seen", "1");
      localStorage.removeItem("du-drone-sim.scenario");
    }
  });
  await page.goto("/");
  const picker = page.getByRole("dialog", { name: "교육 과정 고르기" });
  await expect(picker).toContainText("무엇을 연습할까요?");
  for (const name of ["1종 실기시험", "방제 실무", "FPV 비행", "수색·구조", "정찰·감시"])
    await expect(picker.getByRole("group", { name: new RegExp(name) })).toBeVisible();
  // 모든 과정을 고를 수 있다(준비 중인 과정은 버튼이 잠긴다)
  for (const name of ["1종 실기시험", "방제 실무", "FPV 비행", "수색·구조", "정찰·감시"])
    await expect(picker.getByRole("button", { name: `${name} 시작` })).toBeEnabled();
  await picker.getByRole("button", { name: "방제 실무 시작" }).click();
  await expect(picker).toHaveCount(0);
  await expect(page.locator(".panel.hud")).toContainText("약액 0.0 / 10 L", { timeout: 30_000 });

  // 다시 열면 고르기 창 없이 방제 실무로
  await page.reload();
  await expect(page.locator(".panel.hud")).toContainText("약액", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: /교육 과정: 방제 실무/ })).toBeVisible();
  await expect(picker).toHaveCount(0);
  // Esc로 고르기 창을 닫는다
  await page.getByRole("button", { name: /교육 과정: 방제 실무/ }).click();
  await expect(picker).toContainText("교육 과정 바꾸기");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
});

test("방제 연습장 고르기: 다른 과정의 지형·현장·코스·지역과 같은 고르기 창으로 바꾼다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  const btn = page.getByRole("button", { name: /🌾 연습장:/ });
  await expect(btn).toContainText("평지 논", { timeout: 30_000 });
  await btn.click();
  const sites = page.getByRole("dialog", { name: "방제 연습장 고르기" });
  await expect(sites.locator(".fpv-course.on")).toContainText("평지 논");
  await expect(sites.getByRole("button", { name: "✓ 지금 연습장" })).toHaveCount(1);
  await sites.locator(".fpv-course", { hasText: "콩밭" }).getByRole("button", { name: "이 연습장으로" }).click();
  await expect(sites).toHaveCount(0);
  await expect(btn).toContainText("콩밭");
  await expect(page.locator(".toasts")).toContainText("연습장: 콩밭");
});
