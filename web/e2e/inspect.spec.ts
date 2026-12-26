// 비행 전 기체 점검(구호·근접 보기), 경로 표시 빠른 켜기/끄기, 상태 정보 창 접기
import { test, expect, open, said, takeOff } from "./fixtures";

test("기준 경로·허용 범위는 툴바 버튼과 R·T 키로 켜고 끈다", async ({ page, errors }) => {
  void errors;
  await open(page);
  const ref = page.locator(".panel.controls").getByRole("button", { name: /기준 경로/ });
  const zones = page.locator(".panel.controls").getByRole("button", { name: /허용 범위/ });
  await expect(ref).toHaveAttribute("aria-pressed", "true");
  await expect(zones).toHaveAttribute("aria-pressed", "true");

  await ref.click();
  await expect(ref).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("KeyR");
  await expect(ref).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("KeyT");
  await expect(zones).toHaveAttribute("aria-pressed", "false");
  await zones.click();
  await expect(zones).toHaveAttribute("aria-pressed", "true");

  // 화면 표시 창의 체크 상자와 같은 설정이다
  await page.keyboard.press("KeyT");
  await page.getByRole("button", { name: "⚙ 화면 표시" }).click();
  const panel = page.getByRole("dialog", { name: "화면 표시 설정" });
  await expect(panel.getByRole("checkbox", { name: /허용 범위/ })).not.toBeChecked();
  await expect(panel.getByRole("checkbox", { name: /기준 경로/ })).toBeChecked();
});

test("기체 점검: 부위마다 구호를 외치고 결과가 점검표에 표시된다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(360_000); // 근접 보기 강조를 소프트웨어 WebGL로 그리면 느리다
  await open(page);
  // 음성을 켜야 구호를 읽어 준다
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();

  await page.getByRole("button", { name: "🔍 기체 점검" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await expect(panel).toContainText("비행 환경");
  await expect(panel).toContainText("지금:"); // 풍속 실시간 값

  // 비행 환경 → 프레임 → 1번 로터
  await panel.getByRole("button", { name: "✓ 이상 무" }).click();
  await expect(panel).toContainText("프레임(중앙)");
  await page.keyboard.press("Enter"); // Enter = 이상 무
  await expect(panel).toContainText("1번 암·모터·프로펠러");
  await expect(panel).toContainText("“1번 암, 모터, 프로펠러 이상 무!”");
  await expect.poll(() => said(page)).toContain("프레임 이상 무!");

  // 1번 로터를 불량으로 표시: 그 자리에서 수리할지 고른다. 수리하지 않고 다음으로
  await panel.getByRole("button", { name: "✗ 불량" }).click();
  await expect(panel).toContainText("✗ 불량으로 표시함");
  await expect(panel.getByRole("button", { name: "🔧 수리" })).toBeVisible();
  await expect.poll(() => said(page)).toContain("일번 암, 모터, 프로펠러 불량!");
  await panel.getByRole("button", { name: "다음 ▶" }).click();
  await expect(panel).toContainText("2번 암·모터·프로펠러");

  // 나머지는 모두 이상 무
  for (let i = 0; i < 30; i++) {
    const ok = panel.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await expect(panel).toContainText("불량 1곳: 1번 암·모터·프로펠러");
  await expect.poll(() => said(page)).toContain("조종기, 통신, 비상 설정 이상 무!");

  // 점검표: 환경·배터리는 양호, 로터가 걸린 항목은 불량(메모 포함)
  await panel.getByRole("button", { name: "점검표 열기" }).click();
  const cl = page.getByRole("dialog", { name: "기체 점검표" });
  await expect(cl).toContainText("불량 4건");
  const memo = cl.locator("tr", { hasText: "프로펠러 상태" }).locator("input.note");
  await expect(memo.first()).toHaveValue(/불량: 1번 암·모터·프로펠러/);
});

test("기체 점검을 모두 이상 무로 마치면 끝맺음 구호를 외치고, 시동 중에는 점검할 수 없다", async ({ page, errors }) => {
  void errors;
  test.slow(); // 근접 보기 강조를 소프트웨어 WebGL로 그리면 느리다
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "🔍 기체 점검" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  // 툴바 버튼을 누른 직후 Enter도 점검을 닫지 않고 "이상 무"로 넘어간다
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("프레임(중앙)");
  for (let i = 0; i < 30; i++) {
    const ok = panel.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await expect(panel).toContainText("“비행 전 기체 점검 이상 무!”");
  await expect.poll(() => said(page)).toContain("비행 전 기체 점검 이상 무!");
  // 점검 창은 Esc로 닫히고, 시동을 걸면 점검 버튼이 막힌다
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("KeyE");
  await expect(page.locator(".panel.hud")).toContainText("시동 켜짐");
  await expect(page.getByRole("button", { name: "🔍 기체 점검" })).toBeDisabled();
});

test("왼쪽 아래 상태 정보 창은 화살표 버튼으로 접고 펼친다(새로고침해도 유지)", async ({ page, errors }) => {
  void errors;
  await open(page);
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("고도(스키드)");
  await hud.getByRole("button", { name: "상태 정보 접기" }).click();
  await expect(hud).not.toContainText("고도(스키드)");
  await expect(hud).toContainText("상태 정보");
  await page.reload();
  await expect(page.locator(".panel.hud")).toContainText("상태 정보");
  await expect(page.locator(".panel.hud")).not.toContainText("고도(스키드)");
  await page.locator(".panel.hud").getByRole("button", { name: "상태 정보 펼치기" }).click();
  await expect(page.locator(".panel.hud")).toContainText("고도(스키드)");
});

test("점검표는 화면 오른쪽에 붙어 기체를 가리지 않고, 항목을 누르면 그 부위를 보여 준다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.locator(".panel.controls button", { hasText: "점검표" }).click();
  const cl = page.getByRole("dialog", { name: "기체 점검표" });
  await expect(cl).toBeVisible();
  const box = await cl.boundingBox();
  const controls = await page.locator(".panel.controls").boundingBox();
  const vw = page.viewportSize()!.width;
  // 화면 왼쪽 절반 이상이 비어 있어 기체가 보인다, 툴바도 가리지 않는다
  expect(box!.x).toBeGreaterThan(vw / 2);
  expect(box!.y).toBeGreaterThanOrEqual(controls!.y + controls!.height);
  const row = cl.locator("tr", { hasText: "배터리 장착" });
  await row.click();
  await expect(row).toHaveClass(/focused/);
  // 표시는 그대로 된다
  await row.getByRole("button", { name: "ok" }).click();
  await expect(row.getByRole("button", { name: "ok" })).toHaveAttribute("aria-pressed", "true");
  // 기체 점검(구호)과 함께 열어 둘 수 있다
  await page.getByRole("button", { name: "🔍 기체 점검" }).click();
  await expect(page.getByRole("dialog", { name: "비행 전 기체 점검" })).toBeVisible();
  await expect(cl).toBeVisible();
  // 점검하는 동안 상태 정보 창은 접혀 있고, 다 닫으면 원래대로 펼쳐진다
  const hud = page.locator(".panel.hud");
  await expect(hud).not.toContainText("고도(스키드)");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(cl).toHaveCount(0);
  await expect(hud).toContainText("고도(스키드)");
});

test("데모 비행은 기체 점검(구호)부터 보여 주고, 건너뛰면 바로 이륙한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "▶ 데모 비행" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await expect(panel).toContainText("데모:");
  await expect(panel.getByRole("button", { name: "✓ 이상 무" })).toBeHidden();
  await expect.poll(() => said(page)).toContain("비행 전 기체 점검부터 하겠습니다.");
  await expect.poll(() => said(page), { timeout: 20_000 }).toContain("프레임 이상 무!");
  await expect(panel).toContainText(/암·모터·프로펠러|프레임/);
  await panel.getByRole("button", { name: "점검 건너뛰고 비행 ▶" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".panel.hud")).toContainText("비행 중", { timeout: 30_000 });
  // 데모 점검은 학생의 점검표에 표시하지 않는다
  await page.getByRole("button", { name: "■ 데모 중지" }).click();
  await page.locator(".panel.controls button", { hasText: "점검표" }).click();
  await expect(page.getByRole("dialog", { name: "기체 점검표" }).locator(".mark-btn.on")).toHaveCount(0);
});

test("데모 전 자동 점검은 데모 중지·Esc로 멈춘다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "▶ 데모 비행" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "▶ 데모 비행" })).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".panel.hud")).toContainText("지상");
});

test("모의 평가는 비행 전 기체 점검부터 하고(구호는 직접), 결과가 채점에 남는다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(360_000); // CI 러너가 느린 날에는 3분을 넘긴다
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await expect(panel).toContainText("비행 환경");
  // 평가에서는 구호를 보여 주거나 읽어 주지 않는다
  await expect(panel).toContainText("구호를 직접 외치세요");
  await expect(panel).not.toContainText("이상 무!");
  for (let i = 0; i < 30; i++) {
    const ok = panel.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await expect(panel).toContainText("비행 전 점검을 마쳤습니다");
  expect((await said(page)).filter((t) => t.includes("이상 무"))).toEqual([]);
  await panel.getByRole("button", { name: "닫기" }).click();
  await page.keyboard.press("KeyE");
  await expect(page.getByRole("button", { name: "⏻ 시동 끄기" })).toBeVisible();
  await page.getByRole("button", { name: "■ 평가 종료" }).click();
  const result = page.locator(".panel.result");
  await expect(result).toContainText("모의 평가 결과", { timeout: 15_000 });
  await expect(result).toContainText("✓ 비행 전 점검 14/14곳 확인");
  await expect(result).not.toContainText("점검을 마치기 전에 시동");
});

/** 이번 페이지의 비행 전 점검에 이 이상을 심는다(보통은 낮은 확률로 무작위) */
const plant = (page: import("@playwright/test").Page, kind: string) =>
  page.addInitScript((k) => {
    (window as unknown as { __defect?: string }).__defect = k;
  }, kind);

test("모의 평가: 기체에 심어 둔 이상을 불량으로 찾으면 '이상 발견'으로 채점된다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(360_000); // CI 러너가 느린 날에는 3분을 넘긴다
  await plant(page, "prop-tip-2");
  await open(page);
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  for (let i = 0; i < 30; i++) {
    if ((await panel.locator(".coach-say").textContent())?.includes("2번 암·모터·프로펠러")) break;
    await panel.getByRole("button", { name: "✓ 이상 무" }).click();
  }
  await panel.getByRole("button", { name: "✗ 불량" }).click();
  // 평가에서는 맞았는지 알려 주지 않는다. 수리하면 다음 부위로
  await expect(page.locator(".toast")).toHaveCount(0);
  await panel.getByRole("button", { name: "🔧 수리" }).click();
  await expect(panel.locator(".coach-say")).not.toContainText("2번 암·모터·프로펠러");
  // 수리한 뒤 다시 돌아가 이상 무로 확인해도 찾아서 수리한 것으로 남는다
  await panel.getByRole("button", { name: "◀ 이전" }).click();
  await expect(panel.locator(".coach-say")).toContainText("2번 암·모터·프로펠러");
  await panel.getByRole("button", { name: "✓ 이상 무" }).click();
  for (let i = 0; i < 30; i++) {
    const ok = panel.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await panel.getByRole("button", { name: "닫기" }).click();
  await page.keyboard.press("KeyE");
  await expect(page.getByRole("button", { name: "⏻ 시동 끄기" })).toBeVisible();
  await page.getByRole("button", { name: "■ 평가 종료" }).click();
  const result = page.locator(".panel.result");
  await expect(result).toContainText("모의 평가 결과", { timeout: 15_000 });
  await expect(result).toContainText("✓ 비행 전 점검 14/14곳 확인");
  await expect(result).toContainText("✓ 이상 발견·수리: 2번 프로펠러 날 끝 파손");
  // 찾은 이상은 "불량 표시"(잘못 표시)로 세지 않는다
  await expect(result).not.toContainText("불량 표시");
});

test("모의 평가: 심어 둔 이상을 이상 무로 넘기면 '이상 놓침'으로 채점된다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(360_000); // CI 러너가 느린 날에는 3분을 넘긴다
  await plant(page, "tank-cap");
  await open(page);
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  for (let i = 0; i < 30; i++) {
    const ok = panel.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await panel.getByRole("button", { name: "닫기" }).click();
  await page.keyboard.press("KeyE");
  await expect(page.getByRole("button", { name: "⏻ 시동 끄기" })).toBeVisible();
  await page.getByRole("button", { name: "■ 평가 종료" }).click();
  const result = page.locator(".panel.result");
  await expect(result).toContainText("모의 평가 결과", { timeout: 15_000 });
  await expect(result).toContainText("✗ 비행 전 점검 14/14곳 확인");
  await expect(result).toContainText("✗ 이상 놓침: 약제 탱크 뚜껑 열림");
});

test("데모 점검에서 이상이 나오면 불량을 외치고 정비한 뒤 다시 확인한다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await plant(page, "prop-tip-1");
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "▶ 데모 비행" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await expect(panel).toContainText("✗ 불량 발견: 1번 프로펠러 날 끝 파손", { timeout: 30_000 });
  // 음성은 문장마다 나눠 읽는다
  await expect
    .poll(() => said(page))
    .toEqual(expect.arrayContaining(["일번 암, 모터, 프로펠러 불량!", "일번 프로펠러 날 끝 파손."]));
  await expect(panel).toContainText("🔧 수리 완료: 프로펠러 교체", { timeout: 15_000 });
  await expect.poll(() => said(page), { timeout: 15_000 }).toContain("일번 암, 모터, 프로펠러 이상 무!");
  const all = await said(page);
  expect(all.indexOf("다시 확인합니다.")).toBeLessThan(all.indexOf("일번 암, 모터, 프로펠러 이상 무!"));
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

test("회차별 데모는 1회차만 기체 점검부터 보여 준다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "오리엔테이션" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await expect(panel).toContainText("데모:");
  await expect.poll(() => said(page)).toContain("비행 전 기체 점검부터 하겠습니다.");
  await panel.getByRole("button", { name: "점검 건너뛰고 비행 ▶" }).click();
  await expect(panel).toHaveCount(0);
  await expect
    .poll(() => said(page), { timeout: 15_000 })
    .toContainEqual(expect.stringContaining("1회차 데모를 시작합니다"));
  await page.getByText("■ 데모 중지").click();

  // 다른 회차 데모는 점검 없이 바로 시작한다
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "측풍" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect.poll(() => said(page), { timeout: 15_000 }).toContainEqual(expect.stringContaining("데모를 시작합니다"));
  await expect(panel).toHaveCount(0);
  await page.getByText("■ 데모 중지").click();
});

test("불량으로 표시한 부위는 🔧 수리로 이상 무로 바꾸고, 점검표에 수리한 것이 남는다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(360_000); // CI 러너가 느린 날에는 3분을 넘긴다
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "🔍 기체 점검" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await panel.getByRole("button", { name: "✓ 이상 무" }).click();
  await expect(panel.locator(".coach-say")).toContainText("프레임(중앙)");
  await panel.getByRole("button", { name: "✗ 불량" }).click();
  await panel.getByRole("button", { name: "🔧 수리" }).click();
  await expect(panel.locator(".coach-say")).toContainText("1번 암·모터·프로펠러");
  await expect.poll(() => said(page)).toContain("수리 완료.");
  await expect.poll(() => said(page)).toContain("프레임 이상 무!");
  for (let i = 0; i < 30; i++) {
    const ok = panel.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  // 수리했으니 모두 이상 무로 마친다
  await expect(panel).toContainText("“비행 전 기체 점검 이상 무!”");
  await panel.getByRole("button", { name: "점검표 열기" }).click();
  const cl = page.getByRole("dialog", { name: "기체 점검표" });
  await expect(cl).not.toContainText("불량 1건");
  const row = cl.locator("tr", { hasText: "프레임·암" });
  await expect(row.getByRole("button", { name: "ok" })).toHaveAttribute("aria-pressed", "true");
  await expect(row.locator("input.note").first()).toHaveValue("수리함: 프레임(중앙)");
});

test("위쪽 메뉴는 숨기기 버튼·M 키로 접고 펼친다(새로고침해도 유지)", async ({ page, errors }) => {
  void errors;
  await open(page);
  const controls = page.locator(".panel.controls");
  await controls.getByRole("button", { name: "메뉴 숨기기" }).click();
  await expect(controls.getByRole("button", { name: "▶ 데모 비행" })).toHaveCount(0);
  await expect(controls.getByRole("button", { name: "메뉴 펼치기" })).toBeVisible();
  const box = await controls.boundingBox();
  expect(box!.height).toBeLessThan(60);
  await page.reload();
  await expect(page.locator(".panel.hud")).toBeVisible();
  await expect(controls.getByRole("button", { name: "메뉴 펼치기" })).toBeVisible();
  await page.keyboard.press("KeyM");
  await expect(controls.getByRole("button", { name: "▶ 데모 비행" })).toBeVisible();
});

test("1회차 연습은 기체 점검부터: 놓친 이상은 바로 알려 주고, 수리해야 다음 단계로 간다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(360_000); // CI 러너가 느린 날에는 3분을 넘긴다
  await plant(page, "gps-tilt");
  await open(page);
  // 앞서 표시해 둔 점검표는 연습을 시작하면 새로 쓴다
  await page.locator(".panel.controls button", { hasText: "점검표" }).click();
  const cl = page.getByRole("dialog", { name: "기체 점검표" });
  await cl.locator("tr", { hasText: "배터리 장착" }).getByRole("button", { name: "ok" }).click();
  await page.keyboard.press("Escape");

  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "오리엔테이션" }).click();
  await page.getByRole("button", { name: /단계별 연습 시작/ }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  await expect(panel).toContainText("비행 환경");
  for (let i = 0; i < 30; i++) {
    if ((await panel.locator(".coach-say").textContent())?.includes("GPS")) break;
    await panel.getByRole("button", { name: "✓ 이상 무" }).click();
  }
  // 이상이 있는 부위를 이상 무로 넘기려 하면 알려 주고 머문다
  await panel.getByRole("button", { name: "✓ 이상 무" }).click();
  await expect(panel).toContainText("다시 자세히 보세요");
  await expect(panel.locator(".coach-say")).toContainText("GPS");
  await panel.getByRole("button", { name: "✗ 불량" }).click();
  await expect(panel).toContainText("✗ 불량: GPS 안테나 기울어짐");
  await panel.getByRole("button", { name: "🔧 수리" }).click();
  for (let i = 0; i < 30; i++) {
    const ok = panel.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await expect(panel).toContainText("“비행 전 기체 점검 이상 무!”");
  await page.keyboard.press("Escape");
  // 다음 단계: 시동(점검표 완료는 시동·저고도 점검을 마친 뒤 마지막 단계)
  await expect(page.locator(".panel.coach")).toContainText("시동을 거세요", { timeout: 10_000 });
  // 시동을 걸면 바로 이륙 단계(날기 전에 시동을 끄라고 하지 않는다)
  await page.keyboard.press("KeyE");
  await expect(page.locator(".panel.coach")).toContainText("1미터 정도 띄우세요", { timeout: 10_000 });
  await expect(page.locator(".panel.coach")).not.toContainText("시동을 끄세요");
  await page.keyboard.press("KeyS"); // 스로틀 내림(지상) → 2초 뒤 시동 꺼짐: 점검표 확인 전 정리
  await page.keyboard.down("KeyS");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 10_000 });
  await page.keyboard.up("KeyS");
  await page.locator(".panel.controls button", { hasText: "점검표" }).click();
  // 연습 전에 표시한 것은 지워지고, 점검 결과만 들어 있다(GPS 항목은 수리함 메모)
  await expect(cl.locator("tr", { hasText: "GPS 수신" }).locator("input.note").first()).toHaveValue(/수리함: GPS/);
});

test("점검표는 '새 점검표'로 비운다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.locator(".panel.controls button", { hasText: "점검표" }).click();
  const cl = page.getByRole("dialog", { name: "기체 점검표" });
  await cl.locator("tr", { hasText: "배터리 장착" }).getByRole("button", { name: "ok" }).click();
  await expect(cl.locator(".mark-btn.on")).toHaveCount(1);
  page.once("dialog", (d) => void d.accept());
  await cl.getByRole("button", { name: "새 점검표" }).click();
  await expect(cl.locator(".mark-btn.on")).toHaveCount(0);
  await page.reload();
  await page.locator(".panel.controls button", { hasText: "점검표" }).click();
  await expect(page.getByRole("dialog", { name: "기체 점검표" }).locator(".mark-btn.on")).toHaveCount(0);
});

test("음성은 '1번'을 '일번'으로 읽는다(윈도우 음성이 '한번'으로 읽지 않게), 화면 글은 그대로", async ({
  page,
  errors,
}) => {
  void errors;
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "🔍 기체 점검" }).click();
  const panel = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  for (const next of ["프레임(중앙)", "1번 암·모터·프로펠러", "2번 암·모터·프로펠러"]) {
    await panel.getByRole("button", { name: "✓ 이상 무" }).click();
    await expect(panel.locator(".coach-say")).toContainText(next);
  }
  await expect.poll(() => said(page)).toContain("일번 암, 모터, 프로펠러 이상 무!");
  expect((await said(page)).some((t) => /\d번/.test(t))).toBe(false);
});

test("모의 평가: 착륙해 시동을 끄면 비행 후 점검이 이어지고, 마치면 채점에 남는다", async ({ page, errors }) => {
  void errors;
  // 비행 전·후 점검을 모두 누르고 이륙·착륙까지 한다(CI의 소프트웨어 렌더링에서는 3분을 넘기기도 함)
  test.setTimeout(360_000);
  await open(page);
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  const pre = page.getByRole("dialog", { name: "비행 전 기체 점검" });
  for (let i = 0; i < 30; i++) {
    const ok = pre.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await pre.getByRole("button", { name: "닫기" }).click();
  await takeOff(page);
  // 내려와 착지한 뒤 스로틀을 끝까지 내리고 있으면 시동이 꺼진다
  // (시동이 꺼지면 곧바로 비행 후 점검 창이 열리며 상태 정보 창을 접는다: 창이 열린 것으로 시동 꺼짐을 본다)
  await page.keyboard.down("KeyS");
  const post = page.getByRole("dialog", { name: "비행 후 점검" });
  await expect(post).toContainText("시동 꺼짐·프로펠러 정지", { timeout: 30_000 });
  await page.keyboard.up("KeyS");
  await expect(post).toContainText("구호를 직접 외치세요");
  for (let i = 0; i < 20; i++) {
    const ok = post.getByRole("button", { name: "✓ 이상 무" });
    if (!(await ok.count())) break;
    await ok.click();
  }
  await expect(post).toContainText("비행 후 점검을 마쳤습니다");
  const result = page.locator(".panel.result");
  await expect(result).toContainText("모의 평가 결과", { timeout: 15_000 });
  await expect(result).toContainText(/✓ 비행 후 점검 (\d+)\/\1곳 확인/);
  await expect(result).not.toContainText("전에 평가 종료");
});
