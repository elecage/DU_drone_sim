import { test, expect, open, said } from "./fixtures";

test("회차별 과정이 15회차로 보인다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await expect(page.locator(".cur-weeks > li")).toHaveCount(15);
});

test("측풍 데모는 GPS 모드로 바꿔 비행하고 브리핑을 읽는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "측풍" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  // 긴 바람 안내를 다 읽은 뒤 날기 시작한다
  // 실기시험처럼 정상접근(자세모드)을 마친 뒤 GPS 모드로 되돌려 측풍접근한다
  await expect(page.locator(".demo-banner")).toContainText("GPS 모드", { timeout: 40_000 });
  expect((await said(page)).join(" ")).toMatch(/바람/);
  await page.getByText("■ 데모 중지").click();
  await expect(page.locator(".demo-banner")).toHaveCount(0);
});

test("데모는 시험 구호를 외친다: 이륙, 정지, 전진, 그리고 초 세기", async ({ page, errors }) => {
  void errors;
  test.setTimeout(90_000);
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "전후좌우 이동" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect(page.locator(".demo-call")).toContainText("전진", { timeout: 40_000 });
  // 데모 창은 구간·조작 글이 바뀌어도 크기가 그대로다(전진 → 정지 → 후진 사이)
  const banner = page.locator(".demo-banner");
  const sizes = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const b = await banner.boundingBox();
    if (b) sizes.add(`${Math.round(b.width)}x${Math.round(b.height)}`);
    await page.waitForTimeout(500);
  }
  expect([...sizes], "데모 창 크기").toHaveLength(1);
  await expect(page.locator(".demo-call")).toContainText(/정지|후진/, { timeout: 20_000 });
  await expect.poll(async () => (await said(page)).join(" / "), { timeout: 10_000 }).toContain("하나");
  const all = (await said(page)).join(" / ");
  for (const w of ["시동", "이륙", "정지", "전진"]) expect(all).toContain(w);
  await page.getByText("■ 데모 중지").click();
});

test("느린 음성(윈도우처럼 말이 1초 가까이 걸림)에서도 초 세기가 빠지지 않는다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(90_000);
  // 한 마디가 끝나는 데 1.1초 걸리는 음성(윈도우 음성처럼 1초마다 세면 앞 숫자가 아직 끝나지 않음)
  await page.addInitScript(() => {
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      window.__said.push(u.text);
      setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 1100);
    };
  });
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "전후좌우 이동" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  // 정지비행(3초)마다 "하나, 둘"을 빠짐없이 센다(말이 밀려도 다음 구호가 숫자를 지우지 않는다)
  // 읽을 때 문장 끝에 마침표를 붙인다("하나." — 윈도우 음성이 끝을 자르지 않게)
  const spoken = async () => (await said(page)).map((t) => t.replace(/\.$/, ""));
  const n = (all: string[], w: string) => all.filter((t) => t === w).length;
  await expect.poll(async () => n(await spoken(), "둘"), { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
  const all = await spoken();
  expect(n(all, "둘"), all.join(" / ")).toBeGreaterThanOrEqual(n(all, "하나") - 1);
  // 숫자는 건너뛰지 않는다: "하나" 다음은 "둘"(또는 다음 정지비행의 "하나")
  const counts = all.filter((t) => ["하나", "둘", "셋"].includes(t));
  for (let k = 1; k < counts.length; k++) {
    const prev = ["하나", "둘", "셋"].indexOf(counts[k - 1]);
    const cur = ["하나", "둘", "셋"].indexOf(counts[k]);
    expect(cur === 0 || cur === prev + 1, counts.slice(0, k + 1).join(" ")).toBe(true);
  }
  await page.getByText("■ 데모 중지").click();
});

test("읽는 문장은 끝 부호로 끝난다(윈도우 음성이 끝을 자르지 않게)", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("📚 회차별 과정").click();
  await page.locator(".cur-weeks button", { hasText: "전후좌우 이동" }).click();
  await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
  await expect.poll(async () => (await said(page)).includes("하나."), { timeout: 40_000 }).toBe(true);
  for (const t of await said(page)) expect(t, t).toMatch(/[.!?…]$/);
  await page.getByText("■ 데모 중지").click();
});

test("화면 표시 창에서 음성을 고르고 '들어 보기'로 구호와 초 세기를 듣는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "⚙ 화면 표시" }).click();
  const panel = page.getByRole("dialog", { name: "화면 표시 설정" });
  await expect(panel.getByRole("combobox", { name: "음성 고르기" })).toBeVisible();
  await panel.getByRole("button", { name: /들어 보기/ }).click();
  await expect.poll(() => said(page)).toContain("이륙비행, 시동.");
  await expect.poll(() => said(page), { timeout: 10_000 }).toContain("다섯.");
  const counts = (await said(page)).filter((t) => /^(하나|둘|셋|넷|다섯)\.$/.test(t));
  expect(counts).toEqual(["하나.", "둘.", "셋.", "넷.", "다섯."]);
});

test("느린 PC에서 화면이 잠깐 멈춰도 '들어 보기'의 초 세기가 빠지지 않는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "⚙ 화면 표시" }).click();
  await page
    .getByRole("dialog", { name: "화면 표시 설정" })
    .getByRole("button", { name: /들어 보기/ })
    .click();
  await expect.poll(() => said(page)).toContain("하나.");
  // 화면(메인 스레드)이 3.5초 멈춘다: 그동안의 타이머가 한꺼번에 몰린다
  await page.evaluate(() => {
    const end = performance.now() + 3500;
    while (performance.now() < end);
  });
  await expect.poll(() => said(page), { timeout: 15_000 }).toContain("다섯.");
  const counts = (await said(page)).filter((t) => /^(하나|둘|셋|넷|다섯)\.$/.test(t));
  expect(counts).toEqual(["하나.", "둘.", "셋.", "넷.", "다섯."]);
});
