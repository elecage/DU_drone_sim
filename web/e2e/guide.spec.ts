// 가이드 비행: 단계 안내(할 일·조작법·구호), 진행 판정, 교정 음성, 결과 요약, 전체 코스 기록
import { test, expect, open, said } from "./fixtures";

const altOf = async (page: import("@playwright/test").Page) => {
  const t = (await page.locator(".panel.hud").textContent()) ?? "";
  // 가이드 중에는 상태 정보 창이 접혀 "고도 4.0 m"만 보인다(지상에서는 0)
  const m = /고도(?:\(스키드\))?\s*(-?[\d.]+)/.exec(t);
  return m ? Number(m[1]) : 0;
};

/** 키를 짧게 눌러 고도를 target ± 0.25m 안으로 맞춘다(키보드 조종은 놓은 뒤에도 조금 더 움직인다) */
async function settleAlt(page: import("@playwright/test").Page, target: number) {
  let stable = 0;
  for (let i = 0; i < 60 && stable < 2; i++) {
    const a = await altOf(page);
    if (Math.abs(a - target) <= 0.25) {
      stable++;
      await page.waitForTimeout(300);
      continue;
    }
    stable = 0;
    const key = a < target ? "KeyW" : "KeyS";
    await page.keyboard.down(key);
    await page.waitForTimeout(Math.min(400, 120 + Math.abs(a - target) * 150));
    await page.keyboard.up(key);
    await page.waitForTimeout(700);
  }
}

test("가이드 비행(이륙비행): 시동 → 상승 → 정지 5초를 안내하고, 벗어나면 바로잡고, 끝나면 결과를 보여 준다", async ({
  page,
  errors,
}) => {
  void errors;
  test.slow();
  await open(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "🧑‍🏫 가이드 비행" }).click();
  const dlg = page.getByRole("dialog", { name: "가이드 비행 시작" });
  await dlg.getByRole("combobox", { name: "비행할 기동" }).selectOption({ label: "이륙비행만" });
  await expect(dlg.getByRole("radio", { name: /자세히/ })).toBeChecked();
  await dlg.getByRole("button", { name: "시작" }).click();

  const panel = page.getByRole("region", { name: "가이드 비행" });
  await expect(panel).toContainText("시동을 거세요");
  await expect(panel).toContainText("E 키");
  await expect.poll(() => said(page)).toContainEqual(expect.stringContaining("가이드 비행, 이륙비행을 시작합니다"));

  // 시동 → 상승 단계
  await page.keyboard.press("KeyE");
  await expect(panel).toContainText("4미터 높이까지 수직으로 상승", { timeout: 10_000 });
  await expect(panel).toContainText("W 키");
  await page.keyboard.down("KeyW");
  await expect.poll(() => altOf(page), { timeout: 20_000 }).toBeGreaterThan(3.75);
  await page.keyboard.up("KeyW");

  // 조종면 점검: 에일러론 → 엘리베이터 → 러더. 그 스틱을 실제로 양쪽으로 움직였다 놓아야 넘어가고,
  // "○○ 이상 무" 구호는 그 축을 움직여 본 뒤(다음 단계에서) 나온다
  await expect(panel).toContainText("에일러론 점검", { timeout: 10_000 });
  await expect(panel).toContainText("오른쪽 스틱을 오른쪽·왼쪽으로 살짝");
  await expect(panel).toContainText("→ 키");
  await expect(panel.locator(".guide-call")).toContainText("정지");
  await expect(panel).not.toContainText("에일러론 이상 무”");
  // 스틱을 움직이지 않으면 넘어가지 않는다
  await page.waitForTimeout(1500);
  await expect(panel).toContainText("에일러론 점검");
  /**
   * 키를 눌러 스틱을 살짝 움직였다 놓는다. 그쪽 ✓가 뜰 때까지만 누른다
   * (GPS 모드에서 길게 누르면 멀리 가고, 느린 CI 러너에서는 짧게 누르면 스틱 값을 읽기 전에 놓아 버린다)
   */
  const side: Record<string, string> = {
    ArrowRight: "✓ 오른쪽",
    ArrowLeft: "✓ 왼쪽",
    ArrowUp: "✓ 위(앞)",
    ArrowDown: "✓ 아래(뒤)",
    KeyD: "✓ 오른쪽",
    KeyA: "✓ 왼쪽",
  };
  const tap = async (key: string) => {
    await page.keyboard.down(key);
    await expect(panel.locator(".guide-stick")).toContainText(side[key], { timeout: 10_000 });
    await page.keyboard.up(key);
    await page.waitForTimeout(600);
  };
  // 한쪽만 움직이면 아직 넘어가지 않는다
  await tap("ArrowRight");
  await expect(panel.locator(".guide-stick")).toContainText("✓ 오른쪽");
  await expect(panel).toContainText("에일러론 점검");
  // 반대쪽까지 움직였다 놓으면 다음 축으로, 이제야 "에일러론 이상 무"
  await tap("ArrowLeft");
  await expect(panel).toContainText("엘리베이터 점검", { timeout: 10_000 });
  await expect(panel.locator(".guide-call")).toContainText("에일러론 이상 무");
  await expect(panel).toContainText("위(앞)·아래(뒤)로");
  await tap("ArrowUp");
  await tap("ArrowDown");
  await expect(panel).toContainText("러더 점검", { timeout: 10_000 });
  await expect(panel.locator(".guide-call")).toContainText("엘리베이터 이상 무");
  await expect(panel).toContainText("왼쪽 스틱을 오른쪽·왼쪽으로 살짝");
  await tap("KeyD");
  await tap("KeyA");
  // 정지 5초 단계: 구호 표시, 범위 안에서 초를 센다
  await expect(panel).toContainText("5초 정지하세요", { timeout: 10_000 });
  await expect(panel.locator(".guide-call")).toContainText("러더 이상 무");
  // 일부러 위로 벗어나면 "조금 내려가세요"
  await page.keyboard.down("KeyW");
  await expect.poll(() => altOf(page), { timeout: 10_000 }).toBeGreaterThan(4.8);
  await page.keyboard.up("KeyW");
  // 화면에는 바로, 음성은 단계 안내를 다 읽은 뒤
  await expect(panel).toContainText("💬 조금 내려가세요", { timeout: 10_000 });
  await expect(panel.locator(".guide-status")).toHaveClass(/bad/);
  await expect.poll(() => said(page), { timeout: 30_000 }).toContainEqual(expect.stringContaining("조금 내려가세요"));
  // 제자리 고도로 돌아오면 끝까지 센다
  await settleAlt(page, 4);
  await expect(panel).toContainText("가이드 비행을 마쳤습니다", { timeout: 40_000 });
  // 초 세기는 음성이 느리면 조금 늦게 나온다: 마지막 "다섯"까지 기다린다. 느린 CI에서는 밀린 앞 숫자를 앱이 버리므로
  // "하나"가 꼭 나오지는 않는다 — 둘 이상을 차례대로 세고 "다섯"으로 끝나면 된다
  await expect.poll(() => said(page), { timeout: 30_000 }).toContain("다섯.");
  const COUNT = ["하나.", "둘.", "셋.", "넷.", "다섯."];
  const counted = (await said(page)).map((t) => COUNT.indexOf(t)).filter((i) => i >= 0);
  const last = counted.slice(counted.lastIndexOf(4) - 1);
  expect(last.length, `센 숫자 ${counted.map((i) => i + 1).join(" ")}`).toBeGreaterThanOrEqual(2);
  expect(last[0]).toBeLessThan(4);
  // 이상 무 구호는 그 축 점검 안내 뒤에 하나씩 읽어 준다(학생이 빨리 넘어가면 못 읽은 안내는 버려질 수 있다)
  const all = await said(page);
  const first = (w: string) => all.findIndex((t) => t.includes(w));
  expect(first("에일러론 점검")).toBeGreaterThanOrEqual(0);
  if (first("구호: 에일러론 이상 무") >= 0)
    expect(first("구호: 에일러론 이상 무")).toBeGreaterThan(first("에일러론 점검"));
  expect(all.some((t) => /이상 무.*이상 무/.test(t))).toBe(false);
  // 결과: 고도를 벗어났으니 다시 연습할 회차를 추천
  await expect(panel.locator("tr", { hasText: "이륙비행" })).toBeVisible();
  await expect(panel.getByRole("button", { name: /2회차/ })).toBeVisible();
  await panel.getByRole("button", { name: "닫기" }).click();
  await expect(panel).toHaveCount(0);
});

test("가이드 비행(시험 코스 전체)은 기록을 시작하고, 그만두면 기록은 남기지 않는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "🧑‍🏫 가이드 비행" }).click();
  const dlg = page.getByRole("dialog", { name: "가이드 비행 시작" });
  await dlg.getByRole("radio", { name: /구호만/ }).check();
  await dlg.getByRole("button", { name: "시작" }).click();
  const panel = page.getByRole("region", { name: "가이드 비행" });
  await expect(panel).toContainText("시험 코스 전체");
  await expect(page.getByRole("button", { name: "■ 기록 종료" })).toBeVisible();
  // 가이드 중에는 코스 방향을 바꿀 수 없다
  await page.getByRole("button", { name: "🧭 코스 방향" }).click();
  await expect(page.getByRole("dialog", { name: "코스 방향" })).toContainText("바꿀 수 없습니다");
  await page.getByRole("dialog", { name: "코스 방향" }).getByRole("button", { name: "닫기" }).click();
  await panel.getByRole("button", { name: "그만" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "● 기록 시작" })).toBeVisible();
  await expect(page.locator(".panel.result")).toHaveCount(0);
});

test("가이드 비행 2차: 자세모드 바람 대응 안내, 마이크로 구호를 듣고 확인", async ({ page, errors }) => {
  void errors;
  test.slow();
  // 가짜 음성 인식: 테스트가 인식 결과를 직접 넣는다
  await page.addInitScript(() => {
    class FakeRec {
      onresult: ((e: unknown) => void) | null = null;
      onspeechstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        (window as unknown as { __rec: FakeRec }).__rec = this;
      }
      start() {}
      stop() {}
    }
    const w = window as unknown as { SpeechRecognition: unknown; webkitSpeechRecognition: unknown };
    w.SpeechRecognition = FakeRec;
    w.webkitSpeechRecognition = FakeRec;
  });
  await open(page);
  // 바람 5m/s
  await page.getByRole("button", { name: /바람 없음/ }).click();
  await page.locator(".wind-panel input[type=range]").first().fill("5");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "🧑‍🏫 가이드 비행" }).click();
  const dlg = page.getByRole("dialog", { name: "가이드 비행 시작" });
  await dlg.getByRole("combobox", { name: "비행할 기동" }).selectOption({ label: "이륙비행만" });
  await expect(dlg.getByRole("checkbox", { name: /조작법 설명 줄이기/ })).toBeChecked();
  await dlg.getByRole("checkbox", { name: /구호를 마이크로/ }).check();
  await dlg.getByRole("button", { name: "시작" }).click();
  const panel = page.getByRole("region", { name: "가이드 비행" });
  await expect(panel).toContainText("🎤");
  // 가이드는 GPS 모드로 시작한다: 자세모드 바람 대응을 보려고 자세모드로 바꾼다
  await page.keyboard.press("KeyG");
  await expect(page.locator(".state-chip.atti")).toHaveText("ATTI");

  await page.keyboard.press("KeyE");
  await expect(panel).toContainText("4미터 높이까지 수직으로 상승", { timeout: 10_000 });
  // 상승 단계에 들어가면 바람 부는 쪽과 버티는 법을 알려 준다
  await expect(panel.locator(".guide-wind")).toContainText("바람이 초속 5미터");
  await expect
    .poll(() => said(page), { timeout: 40_000 })
    .toContainEqual(expect.stringContaining("바람 쪽으로 살짝 기울여"));
  // 안내를 기다리는 사이 이륙하지 않고 15초가 지나 시동이 꺼졌으면(가이드가 알려 줌) 다시 건다
  if (await page.locator(".panel.hud").getByText("시동 꺼짐").count()) {
    await expect.poll(() => said(page)).toContainEqual(expect.stringContaining("시동이 꺼졌습니다"));
    await page.keyboard.press("KeyE");
    await expect(page.locator(".panel.hud")).toContainText("시동 켜짐");
  }
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyW");

  // 구호가 있는 단계: 안내는 구호를 읽어 주지 않고 학생이 외치게 한다
  const call = panel.locator(".guide-call");
  await expect(call).toContainText("외쳐 보세요", { timeout: 20_000 });
  const text = ((await call.textContent()) ?? "").match(/“(.+)”/)![1];
  expect(await said(page)).not.toContainEqual(expect.stringContaining(`구호: ${text}`));
  // 학생이 구호를 외침(안내 음성이 끝난 뒤 들은 말만 인정하므로 될 때까지 다시 넣는다)
  await expect
    .poll(
      async () => {
        await page.evaluate((t) => {
          const r = (window as unknown as { __rec: { onspeechstart(): void; onresult(e: unknown): void } }).__rec;
          r.onspeechstart();
          r.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: t } }] });
        }, text);
        return call.textContent();
      },
      { timeout: 40_000 },
    )
    .toContain("✓ 들었어요");
  await expect.poll(() => said(page)).toContainEqual(expect.stringContaining("구호 좋습니다"));
});

test("가이드 비행은 GPS 모드로 시작하고, 측풍접근 전에는 GPS 모드로 되돌리는 단계를 안내한다", async ({
  page,
  errors,
}) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "🧑‍🏫 가이드 비행" }).click();
  const dlg = page.getByRole("dialog", { name: "가이드 비행 시작" });
  await dlg.getByRole("combobox", { name: "비행할 기동" }).selectOption({ label: "측풍접근 및 착륙만" });
  await dlg.getByRole("button", { name: "시작" }).click();
  const panel = page.getByRole("region", { name: "가이드 비행" });
  await expect(panel).toContainText("시동을 거세요");
  const chip = page.locator(".state-chip.gps");
  await expect(chip).toHaveText("GPS");
  // 일부러 자세모드로 바꾸고 시동: 다음 단계가 GPS 모드로 되돌리라고 하고, 바꿀 때까지 기다린다
  await page.keyboard.press("KeyG");
  await expect(page.locator(".state-chip.atti")).toHaveText("ATTI");
  await page.keyboard.press("KeyE");
  await expect(panel).toContainText("GPS 모드로 되돌리세요", { timeout: 10_000 });
  await expect(panel).toContainText("G 키");
  await page.waitForTimeout(1500);
  await expect(panel).toContainText("GPS 모드로 되돌리세요");
  await page.keyboard.press("KeyG");
  await expect(panel).toContainText("수직으로 상승", { timeout: 10_000 });
});
