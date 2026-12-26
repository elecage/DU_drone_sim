import { test, expect, open, still } from "./fixtures";

test("드론 만들기: 예시 조합은 비행할 수 있고, 맞지 않는 배터리는 잡아내며, 저장해 수색 과정 기체로 쓴다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  const status = dlg.locator(".builder-status");
  await expect(status).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  await expect(dlg).toContainText("제자리 비행 시간");
  // 4S 전용 모터·변속기에 6S 배터리: 탄다
  await dlg.getByLabel("배터리").selectOption("batt-tattu-10000-6s-25c");
  await expect(status).toContainText("비행할 수 없습니다");
  await expect(dlg.locator(".builder-issues")).toContainText("변속기는 3~4S용");
  // 예시 조합으로 되돌려 저장하고 수색·순찰·점검 기체로 정한다
  await dlg.getByRole("button", { name: "예시 조합으로" }).click();
  await expect(status).toContainText("비행할 수 있습니다");
  await dlg.getByLabel("기체 이름").fill("우리 반 X500");
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg.locator(".builder-saved")).toContainText("우리 반 X500");
  await dlg.getByRole("button", { name: "이 기체로 비행하기" }).click();
  await expect(dlg.locator(".builder-saved")).toContainText("사용 중");
  await dlg.getByRole("button", { name: "닫기" }).click();
  await expect(dlg).toBeHidden();
  const active = await page.evaluate(() => localStorage.getItem("du-drone-sim.build.active"));
  expect(active).toContain('"mid"');
});

test("조립 작업대: 부품을 끌어다 자리에 놓고 조립한다(순서·공구·고정제·토크), 실수는 기록된다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(240_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("실습기");
  // 저장하지 않아도 '바로 조립하기'로 저장과 함께 작업대가 열린다
  await dlg.getByRole("button", { name: "🔧 바로 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /연습 모드/ }).click();
  // 부품함에서 부품을 들고(누르기) 기체의 자리(점)에 놓는다
  const place = async (card: RegExp, slot: string) => {
    await wb.getByRole("listitem", { name: card }).click();
    const dot = wb.locator(`[data-slot*="${slot}"]`).first();
    await expect(dot).toBeVisible();
    await dot.click();
  };
  // 프레임보다 모터를 먼저 달려 하면 순서 실수
  // 아래판을 놓기 전에는 부품 자리 점이 없고 작업대 어디에나 놓는다 — 모터를 먼저 놓으면 순서 실수
  await place(/^모터 ↻/, "bench");
  await expect(wb.getByText(/아직 이릅니다/)).toBeVisible();
  await place(/^아래판/, "bench");
  await expect(wb.locator(".builder-status")).toContainText("아래판·암 조립");
  // 공구 없이는 조일 수 없다
  const hold = wb.getByRole("button", { name: "꾹 눌러 조이기" });
  await expect(hold).toBeDisabled();
  await wb.getByRole("button", { name: "육각렌치 2.5mm" }).click();
  // 고정제를 빠뜨리고 8개를 조인다(꾹 눌렀다 놓기)
  for (let i = 0; i < 8; i++) {
    const box = (await still(hold))!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // 0.64 N·m/s로 올라 1.4초면 약 0.9 N·m(알맞은 범위 0.8~1.2)
    await page.waitForTimeout(1400);
    await page.mouse.up();
    await wb.getByRole("button", { name: /다음 나사로|공구 떼기/ }).click();
  }
  // 프레임을 끝내면 다시 부품을 고를 차례, 실수 = 순서 1 + 고정제 빠뜨림 1
  await expect(wb.locator(".builder-status")).toContainText("부품이나 공구를 끌어다");
  await expect(wb.locator(".builder-head")).toContainText("실수 2");
  // 조립 중에도 무엇을 틀렸는지 펼쳐 본다
  await wb.getByRole("button", { name: /실수 2.*목록 보기/ }).click();
  const list = wb.getByRole("region", { name: "지금까지 한 실수" });
  await expect(list.getByText(/⏱ 순서: 모터/)).toBeVisible();
  await expect(list.getByText(/⛔.*고정제/)).toBeVisible();
  // ArduPilot 쿼드 X: 모터 1 = 앞 오른쪽, 반시계(↺)
  await place(/^모터 ↺/, "motor0");
  await expect(wb.locator(".builder-status")).toContainText("모터 1 장착 · 앞 오른쪽");
  // 다른 작업을 하는 동안은 다시 할 수 없고, 그만두면 결함이 난 작업을 다시 연다 — 결함은 빠지고 순서 실수는 남는다
  const again = list.getByRole("button", { name: /이 작업 다시 하기: 아래판/ });
  await expect(again).toBeDisabled();
  // 조립하던 중에 닫으면 한 번 더 묻는다
  await wb.getByRole("button", { name: "닫기" }).click();
  await expect(wb.getByRole("button", { name: "그래도 닫기" })).toBeVisible();
  await wb.getByRole("button", { name: "계속 조립" }).click();
  await wb.getByRole("button", { name: "✕ 이 작업 그만두기" }).click();
  await again.click();
  await expect(list).toBeHidden();
  await expect(wb.locator(".builder-status")).toContainText("아래판·암 조립");
  await expect(wb.locator(".builder-head")).toContainText("실수 1");
  // Esc는 펼친 목록부터 접는다
  await wb.getByRole("button", { name: /실수 1.*목록 보기/ }).click();
  await expect(list.getByText(/고정제/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(wb).toBeVisible();
  // 끝낸 작업이 하나도 없으면 묻지 않고 닫힌다
  await wb.getByRole("button", { name: "닫기" }).click();
  await expect(wb).toBeHidden();
  await expect(dlg).toBeVisible();
});

test("변속기 구성: 개별 변속기는 분배 보드(PDB)가 있어야 하고, 조립 순서에 전원선 납땜이 들어간다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await dlg.getByRole("tab", { name: /FPV/ }).click();
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  // 4-in-1 → 개별 변속기 4개: PDB가 없으면 조립할 수 없다
  await dlg.getByLabel("변속기(ESC)").selectOption("esc-tmotor-f45a-single");
  await expect(dlg.locator(".builder-status")).toContainText("조립할 수 없습니다");
  await expect(dlg.locator(".builder-issues")).toContainText("분배 보드(PDB)가 없습니다");
  await dlg.getByLabel("분배 보드(PDB)").selectOption("pdb-matek-fchub-6s");
  // 날 수는 있지만 45A 변속기가 PDB 패드(30A)보다 커서 경고
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있");
  await expect(dlg.locator(".builder-issues")).toContainText("PDB 패드 하나는 30A");
  await dlg.getByLabel("기체 이름").fill("개별변속기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /연습 모드/ }).click();
  // Betaflight 쿼드 X: 모터 1 = 뒤 오른쪽
  await expect(wb.locator(".wb-steps")).toContainText("모터 1 선 3가닥 → 변속기 1 납땜 · 뒤 오른쪽");
  // 비행제어기 전원(분배 보드)·신호선 패드(M1~M4)
  await expect(wb.locator(".wb-steps")).toContainText("비행제어기 전원 — 분배 보드에서");
  await expect(wb.locator(".wb-steps")).toContainText("비행제어기 M1~M4 패드 — 모터 번호대로");
  await expect(wb.locator(".wb-steps")).toContainText("변속기 1 전원선(+·−) → 분배 보드 납땜");
  await expect(wb.locator(".wb-steps")).toContainText("분배 보드(PDB) 스택 장착");
  // 부품함에 개별 변속기 4개와 분배 보드가 있다
  await expect(wb.getByRole("listitem", { name: "변속기(모터마다 하나) 4개" })).toBeVisible();
  await expect(wb.getByRole("listitem", { name: /^분배 보드\(PDB\)/ })).toBeVisible();
  // 비행제어기 방진 고무도 부품으로 있다
  await expect(wb.getByRole("listitem", { name: /^방진 고무/ })).toBeVisible();
  await wb.getByRole("button", { name: "닫기" }).click();
});

test("조립 평가 모드: 안내·작업 목록 없이, 이 기체에 맞지 않는 부품을 고르면 실수로 남는다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await dlg.getByRole("tab", { name: /FPV/ }).click();
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("평가기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /평가 모드/ }).click();
  await expect(wb.locator(".wb-steps")).toHaveCount(0);
  await expect(wb.locator(".builder-head")).toContainText("평가 모드");
  // 6인치 프롭(이 프레임은 5인치까지)을 골라 놓는다
  await wb.getByRole("listitem", { name: /^6인치 프롭/ }).click();
  await wb.locator("[data-slot]").first().click();
  await expect(wb.getByText("이 기체에 맞지 않는 부품입니다")).toBeVisible();
  // 평가 모드에서는 알맞은 토크 범위가 보이지 않는다
  await wb.getByRole("listitem", { name: /^아래판/ }).click();
  await wb.locator('[data-slot="bench"]').click();
  await expect(wb.locator(".builder-status")).toContainText("아래판·암 조립");
  await expect(wb.getByText(/알맞은 토크/)).toHaveCount(0);
  await wb.getByRole("button", { name: "닫기" }).click();
});
