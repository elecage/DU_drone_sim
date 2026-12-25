// 드론 만들기 › 방제기 조립과 만든 방제기로 비행. 무거운 조립 시험이 한 조각(shard)에 몰리지 않게 파일을 나눴다
import { test, expect, open, still } from "./fixtures";

test("방제기 조립: 약통 → 펌프 → 호스(펌프 방향·클램프) → 접이식 암 잠금, 실수는 살포 계통 결함으로", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(1_500_000); // 느린 CI 러너에서는 로컬(약 4분)의 2~4배, 15분 넘게 걸리기도 한다
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await dlg.getByRole("tab", { name: "방제(농업용) 대형" }).click();
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("방제 실습기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /연습 모드/ }).click();
  const tray = wb.getByRole("list", { name: "부품함" });
  for (const n of ["약통", "살포 펌프", "호스·유량계 묶음", "노즐"]) await expect(tray).toContainText(n);
  const place = async (card: RegExp, slot: string) => {
    await wb.getByRole("listitem", { name: card }).click();
    const dot = wb.locator(`[data-slot*="${slot}"]`).first();
    await expect(dot).toBeVisible();
    await dot.click();
  };
  // 볼트 과제가 끝날 때까지 조인다(나사 수는 부품마다 다름)
  const tighten = async (tool: string, ms: number) => {
    await wb.getByRole("toolbar", { name: "공구함" }).getByRole("button", { name: tool }).click();
    await wb.getByLabel(/고정제/).check();
    const hold = wb.getByRole("button", { name: "꾹 눌러 조이기" });
    // 두 개를 조인 뒤에는 나머지를 같은 토크로 한 번에
    const rest = wb.getByRole("button", { name: /^나머지 \d+개도 같은 토크로/ });
    while (await hold.isVisible()) {
      if (await rest.isVisible()) {
        await rest.click();
        break;
      }
      // 마지막 나사를 끝내면 버튼이 사라진다: 잠깐만 기다리고 없으면 끝
      const box = await still(hold).catch(() => null);
      if (!box) continue; // 잠깐 다시 그리는 중이면 다시 확인(끝났으면 위 조건에서 빠진다)
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(ms);
      await page.mouse.up();
      await wb.getByRole("button", { name: /다음 나사로|공구 떼기/ }).click();
    }
    await expect(hold).toBeHidden({ timeout: 20_000 });
  };
  // 약통은 프레임보다 먼저 달 수 없다
  await place(/^약통/, "bench");
  await expect(wb.getByText(/아직 이릅니다/)).toBeVisible();
  await place(/^아래판/, "bench");
  await tighten("토크 드라이버", 1400);
  await place(/^약통/, "tank");
  await expect(wb.locator(".builder-status")).toContainText("약통 달기");
  await tighten("토크 드라이버", 1600);
  await place(/^살포 펌프/, "pump");
  await expect(wb.locator(".builder-status")).toContainText("살포 펌프");
  await tighten("토크 드라이버", 1400);
  // 호스: 약통 출구를 펌프 "출구"에(화살표 머리 쪽) 이으면 펌프 거꾸로 — 일부러 틀려 본다
  await place(/^호스·유량계/, "pump");
  await expect(wb.locator(".builder-status")).toContainText("호스 잇기");
  const svg = wb.getByRole("img", { name: "호스 잇기" }).or(wb.locator('svg[aria-label="호스 잇기"]'));
  const drag = async (a: string, b: string) => {
    const pa = (await svg.locator(`[aria-label="${a}"]`).boundingBox())!;
    const pb = (await svg.locator(`[aria-label="${b}"]`).boundingBox())!;
    await page.mouse.move(pa.x + pa.width / 2, pa.y + pa.height / 2);
    await page.mouse.down();
    await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2, { steps: 6 });
    await page.mouse.up();
  };
  await drag("약통 출구", "펌프 왼쪽 구멍");
  await drag("펌프 오른쪽 구멍", "유량계 왼쪽 구멍");
  await drag("유량계 오른쪽 구멍", "노즐 분배관");
  await expect(wb.getByText("이은 호스 3/3")).toBeVisible();
  // 클램프 하나는 빠뜨린다
  const clamps = svg.locator('[aria-label$="클램프"]');
  await clamps.nth(0).click();
  await clamps.nth(1).click();
  await wb.getByRole("button", { name: "호스 잇기 끝내기" }).click();
  await expect(wb.locator(".builder-status")).toContainText("부품이나 공구를 끌어다");
  // 모터 1(앞 오른쪽, ↺)을 달고 암 1을 손으로 펴서 덜 잠근다
  await place(/^모터 ↺/, "motor0");
  const lens = wb.getByRole("radiogroup", { name: "나사 길이" }).getByRole("button");
  if (await lens.count()) await lens.nth(1).click();
  await tighten("토크 드라이버", 1400);
  await wb.getByRole("toolbar", { name: "공구함" }).getByRole("button", { name: "손끝·눈" }).click();
  await wb.locator('[data-slot*="arm0"]').first().click();
  await expect(wb.locator(".builder-status")).toContainText("암 1 펴고 잠그기");
  const turn = wb.getByRole("button", { name: "꾹 눌러 슬리브 돌리기" });
  const tb = (await still(turn))!;
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(wb.getByText("딸깍!")).toHaveCount(0);
  await wb.getByRole("button", { name: "암을 흔들어 확인하고 끝내기" }).click();
  await expect(wb.locator(".builder-status")).toContainText("부품이나 공구를 끌어다");
  // 실수: 순서 1 + 클램프 빠뜨림(호스 샘) + 덜 잠근 암 (+ 펌프 방향은 그 기체 화살표에 따라 0~1).
  // 토크는 누른 시간으로 정해져, 느린 CI 러너에서는 손을 늦게 떼 토크 초과가 더 붙을 수 있다 → 적어도 3개
  await expect
    .poll(async () => Number(/실수 (\d+)/.exec((await wb.locator(".builder-head").textContent()) ?? "")?.[1] ?? 0))
    .toBeGreaterThanOrEqual(3);
  await wb.getByRole("button", { name: "닫기" }).click();
  // 조립하던 중에 닫으면 한 번 더 묻는다
  await wb.getByRole("button", { name: "그래도 닫기" }).click();
});

test("만든 방제기로 방제 연습장: 약통·무게가 그 기체 것으로, 이륙해 살포한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  let dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await dlg.getByRole("tab", { name: "방제(농업용) 대형" }).click();
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("우리 방제기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "닫기" }).click();
  await page.evaluate(() => {
    const k = "du-drone-sim.builds";
    const all = JSON.parse(localStorage.getItem(k)!);
    all[0].assembly = { faults: [], minutes: 10, at: "" };
    localStorage.setItem(k, JSON.stringify(all));
  });
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await dlg.getByRole("button", { name: "이 기체로 날기" }).first().click();
  await expect(page.locator(".toasts")).toContainText("방제 과정에서 이 기체로 납니다");
  await dlg.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "방제 실무 시작" }).click();
  const hud = page.locator(".panel.hud");
  // 예시 방제기(EFT E416P) 약통 16L
  await expect(hud).toContainText("약액 0.0 / 16 L");
  const settings = page.getByRole("dialog", { name: "방제 설정" });
  await settings.getByRole("button", { name: /약액 채우기/ }).click();
  await expect(hud).toContainText("약액 16.0 / 16 L");
  await settings.getByRole("button", { name: "닫기" }).click();
  await page.keyboard.press("KeyE");
  await expect(hud).toContainText("시동 켜짐");
  await page.keyboard.down("KeyW");
  await expect
    .poll(async () => Number(/고도\(스키드\)\s*([\d.]+)/.exec((await hud.textContent()) ?? "")?.[1] ?? 0), {
      timeout: 20_000,
    })
    .toBeGreaterThan(2);
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyF");
  await expect(hud).toContainText("💧 살포 중", { timeout: 10_000 });
});
