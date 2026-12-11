import { test, expect, open } from "./fixtures";

test("드론 만들기: 예시 조합은 날 수 있고, 맞지 않는 배터리는 잡아내며, 저장해 수색 과정 기체로 쓴다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  const status = dlg.locator(".builder-status");
  await expect(status).toContainText("날 수 있습니다", { timeout: 30_000 });
  await expect(dlg).toContainText("제자리 비행 시간");
  // 4S 전용 모터·변속기에 6S 배터리: 탄다
  await dlg.getByLabel("배터리").selectOption("batt-tattu-10000-6s-25c");
  await expect(status).toContainText("날 수 없습니다");
  await expect(dlg.locator(".builder-issues")).toContainText("변속기는 3~4S용");
  // 예시 조합으로 되돌려 저장하고 수색·정찰·점검 기체로 정한다
  await dlg.getByRole("button", { name: "예시 조합으로" }).click();
  await expect(status).toContainText("날 수 있습니다");
  await dlg.getByLabel("기체 이름").fill("우리 반 X500");
  await dlg.getByRole("button", { name: "저장" }).click();
  await expect(dlg.locator(".builder-saved")).toContainText("우리 반 X500");
  await dlg.getByRole("button", { name: "이 기체로 날기" }).click();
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
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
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
    const box = (await hold.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 10);
    await page.mouse.down();
    // 0.64 N·m/s로 올라 1.4초면 약 0.9 N·m(알맞은 범위 0.8~1.2)
    await page.waitForTimeout(1400);
    await page.mouse.up();
    await wb.getByRole("button", { name: "다음 나사로" }).click();
  }
  // 프레임을 끝내면 다시 부품을 고를 차례, 실수 = 순서 1 + 고정제 빠뜨림 1
  await expect(wb.locator(".builder-status")).toContainText("부품이나 공구를 끌어다");
  await expect(wb.locator(".builder-head")).toContainText("실수 2");
  // ArduPilot 쿼드 X: 모터 1 = 앞 오른쪽, 반시계(↺)
  await place(/^모터 ↺/, "motor0");
  await expect(wb.locator(".builder-status")).toContainText("모터 1 장착 · 앞 오른쪽");
  await wb.getByRole("button", { name: "닫기" }).click();
  // 조립하던 중에 닫으면 한 번 더 묻는다
  await wb.getByRole("button", { name: "그래도 닫기" }).click();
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
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  // 4-in-1 → 개별 변속기 4개: PDB가 없으면 조립할 수 없다
  await dlg.getByLabel("변속기(ESC)").selectOption("esc-tmotor-f45a-single");
  await expect(dlg.locator(".builder-status")).toContainText("조립할 수 없습니다");
  await expect(dlg.locator(".builder-issues")).toContainText("분배 보드(PDB)가 없습니다");
  await dlg.getByLabel("분배 보드(PDB)").selectOption("pdb-matek-fchub-6s");
  // 날 수는 있지만 45A 변속기가 PDB 패드(30A)보다 커서 경고
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있");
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
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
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

test("정비: 날며 닳은 기체를 점검해 이 빠진 프롭을 찾아 교체하고, 정비 기록부에 남긴다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  let dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("정비 실습기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "닫기" }).click();
  // 조립을 마치고 40분 날아 2번 프롭이 깨진 기체로 만든다
  await page.evaluate(() => {
    const k = "du-drone-sim.builds";
    const all = JSON.parse(localStorage.getItem(k)!);
    all[0].assembly = { faults: [], minutes: 10, at: "" };
    all[0].wear = {
      flightMin: 40,
      flights: 6,
      props: [0, 0.8, 0, 0],
      bearings: [0.1, 0.1, 0.1, 0.1],
      battCycles: 6,
      battIr: 1.02,
      cellDiff: 12,
      sinceBoltCheck: 40,
      connector: 0.05,
    };
    localStorage.setItem(k, JSON.stringify(all));
  });
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-saved")).toContainText("누적 비행 40분");
  await dlg.getByRole("button", { name: "🧰 정비" }).click();
  const mp = page.getByRole("dialog", { name: "정비" });
  await mp.getByRole("button", { name: /연습 — 이 기체가 날며 닳은 그대로/ }).click();
  const tools = mp.getByRole("toolbar", { name: "공구함" });
  const tray = mp.getByRole("list", { name: "부품함" });
  const list = mp.getByRole("list", { name: "점검 자리" });
  // 손끝으로 2번 프롭을 훑는다(프롭과 모터는 같은 자리: 손끝은 프롭이 달려 있으면 프롭을 본다)
  await tools.getByRole("button", { name: "손끝·눈" }).click();
  await mp.locator('[data-slot*="props1"]').click();
  await expect(list.locator("li", { hasText: "프롭 2" })).toContainText("이가 빠지고");
  // 맞지 않는 공구(셀 체커)로 프롭을 대면 실수
  await tools.getByRole("button", { name: "셀 체커" }).click();
  await mp.locator('[data-slot*="props0"]').click();
  await expect(mp.getByText("프롭은 손끝으로 점검하고 프롭 렌치로 뗍니다")).toBeVisible();
  // 프롭 렌치로 떼고, 반시계용 새 프롭을 단다(2번 모터는 반시계)
  await tools.getByRole("button", { name: "프롭 렌치" }).click();
  await mp.locator('[data-slot*="props1"]').click();
  await expect(tray).toContainText("떼어 낸 프롭 2");
  await expect(list.locator("li", { hasText: "프롭 2" })).toContainText("(뗌)");
  await tray.getByRole("listitem", { name: /새 프롭 ↺/ }).click();
  await mp.locator('[data-slot*="props1"]').click();
  await expect(mp.locator(".builder-report")).toContainText("남은 문제 0");
  await mp.getByRole("button", { name: "정비 마치고 채점" }).click();
  await expect(mp.locator(".builder-status")).toContainText("합격");
  await expect(mp.locator(".wb-score")).toContainText("맞지 않는 공구 1번");
  await mp.getByRole("button", { name: /이 상태로 기체에 남기기/ }).click();
  await expect(mp).toBeHidden();
  await expect(dlg.locator(".builder-saved")).toContainText("마지막 정비");
});

test("정비 평가: 숨겨 둔 고장을 찾지 않고 끝내면 놓친 고장으로 불합격", async ({ page, errors }) => {
  void errors;
  test.setTimeout(120_000);
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("정비 평가기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "닫기" }).click();
  await page.evaluate(() => {
    const k = "du-drone-sim.builds";
    const all = JSON.parse(localStorage.getItem(k)!);
    all[0].assembly = { faults: [], minutes: 10, at: "" };
    localStorage.setItem(k, JSON.stringify(all));
  });
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  await dlg.getByRole("button", { name: "🧰 정비" }).click();
  const mp = page.getByRole("dialog", { name: "정비" });
  await mp.getByRole("button", { name: /평가 — 숨겨 둔 고장/ }).click();
  // 평가는 점검 공구 안내가 없다
  await expect(mp.getByRole("list", { name: "점검 자리" })).not.toContainText("로 점검");
  await mp.getByRole("button", { name: "정비 마치고 채점" }).click();
  await expect(mp.locator(".builder-status")).toContainText("불합격");
  await expect(mp.locator(".builder-issues")).toContainText("놓침:");
  await expect(mp.getByText(/평가용 고장을 넣은 기체라/)).toBeVisible();
});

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
      const box = await hold.boundingBox({ timeout: 3_000 }).catch(() => null);
      if (!box) continue; // 잠깐 다시 그리는 중이면 다시 확인(끝났으면 위 조건에서 빠진다)
      await page.mouse.move(box.x + 20, box.y + 10);
      await page.mouse.down();
      await page.waitForTimeout(ms);
      await page.mouse.up();
      await wb.getByRole("button", { name: "다음 나사로" }).click();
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
  const tb = (await turn.boundingBox())!;
  await page.mouse.move(tb.x + 20, tb.y + 10);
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

test("배선만 연습(중형 Pixhawk): 전원 모듈 → POWER1, 3핀 서보 리드를 모터 번호대로, 수신기 RC IN, GPS1 — 엇갈린 출력은 모터 시험에서 드러난다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(420_000); // CI 러너는 로컬(약 1.5분)보다 2~3배 느리다
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("배선 실습기");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /배선만 연습/ }).click();
  const status = wb.locator(".builder-status");
  const place = async (card: RegExp, slot: string) => {
    await wb.getByRole("listitem", { name: card }).click();
    const dot = wb.locator(`[data-slot*="${slot}"]`).first();
    await expect(dot).toBeVisible();
    await dot.click();
  };
  // 부품함에는 배선에 쓰는 것만: 전원 모듈·수신기·GPS·PPM 인코더(PWM 수신기용)
  const tray = wb.getByRole("list", { name: "부품함" });
  await expect(tray.getByRole("listitem", { name: /^전원 모듈/ })).toBeEnabled();
  await expect(tray.getByRole("listitem", { name: /^PPM 인코더/ })).toBeVisible();
  // ① 전원 모듈: TELEM1도 6핀 GH라 고를 수 있지만 여기서는 POWER1에
  await place(/^전원 모듈/, "xt");
  await expect(status).toContainText("전원 모듈(PM) 6핀");
  await wb.getByRole("button", { name: "포트 GPS1" }).click();
  await expect(wb.getByText(/들어가지 않습니다/)).toBeVisible();
  await wb.getByRole("button", { name: "포트 POWER1" }).click();
  await wb.getByRole("button", { name: "꽂은 대로 끝내기" }).click();
  // ② 변속기 신호선: 손(공구함)으로 비행제어기 출력 자리에서 시작
  await wb.getByRole("toolbar", { name: "공구함" }).getByRole("button", { name: "손끝·눈" }).click();
  await wb.locator('[data-slot*="fcout"]').first().click();
  await expect(status).toContainText("I/O PWM OUT");
  // ArduPilot 쿼드 X: MAIN 1 앞 오른쪽 · 2 뒤 왼쪽 · 3 앞 왼쪽 · 4 뒤 오른쪽 — 뒤 왼쪽·뒤 오른쪽을 일부러 바꿔 꽂는다
  const wiring: [string, number][] = [
    ["앞 오른쪽", 1],
    ["뒤 왼쪽", 4],
    ["앞 왼쪽", 3],
    ["뒤 오른쪽", 2],
  ];
  for (const [pos, out] of wiring) {
    await wb.getByRole("button", { name: new RegExp(`^${pos} 모터`) }).click();
    await wb.getByRole("button", { name: new RegExp(`^I/O PWM OUT\\(MAIN\\) ${out}$`) }).click();
    // 신호선(흰)이 S 줄로 가게: 뒤집혀 있으면 돌려 꽂는다
    const li = wb.locator("li", { hasText: `${pos}(` });
    if ((await li.textContent())?.includes("뒤집힘"))
      await li.getByRole("button", { name: `${pos} 리드 뒤집기` }).click();
    await expect(li).toContainText("흰 선 S 줄");
  }
  await wb.getByRole("button", { name: "꽂은 대로 끝내기" }).click();
  // ③ 수신기: SBUS로 RC IN에
  await place(/^수신기/, "rx");
  await wb.getByRole("button", { name: /^SBUS/ }).click();
  await wb.getByRole("button", { name: "포트 RC IN" }).click();
  await wb.getByRole("button", { name: "배선 끝" }).click();
  // ④ GPS: 10핀 GH는 GPS1에만
  await place(/^GPS/, "gps");
  await wb.getByRole("button", { name: "포트 TELEM1" }).click();
  await expect(wb.getByText(/들어가지 않습니다/)).toBeVisible();
  await wb.getByRole("button", { name: "포트 GPS1" }).click();
  await wb.getByRole("button", { name: "꽂은 대로 끝내기" }).click();
  // 끝: 엇갈린 출력(치명)으로 불합격, 어느 모터를 어디에 꽂았는지 남는다
  await expect(status).toContainText("불합격");
  await expect(wb.locator(".builder-issues")).toContainText("뒤 왼쪽 모터를 MAIN 4에");
  await wb.getByRole("button", { name: "이 상태로 기체에 남기기" }).click();
  // 설정의 모터 시험: 모터 2(MAIN 2)를 돌리면 뒤 왼쪽이 아니라 뒤 오른쪽이 돈다
  await dlg.getByRole("button", { name: "⚙ 설정·시험" }).first().click();
  const setup = page.getByRole("dialog", { name: "비행제어기 설정" });
  await setup.getByRole("tab", { name: "모터 시험" }).click();
  await setup.locator(".row", { hasText: "모터 2(MAIN 2)" }).getByRole("button", { name: "돌려 보기" }).click();
  await expect(setup.locator(".row", { hasText: "모터 2(MAIN 2)" })).toContainText("뒤 오른쪽 모터가 돎");
});

test("배선만 연습(FPV 4-in-1): 8핀 SH 케이블은 ESC 소켓에만, CRSF 수신기는 TX·RX 엇갈리고 5V 패드에", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(360_000); // CI 러너는 로컬보다 2~3배 느리다
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await dlg.getByRole("tab", { name: /FPV/ }).click();
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("FPV 배선");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /배선만 연습/ }).click();
  const status = wb.locator(".builder-status");
  await wb.getByRole("toolbar", { name: "공구함" }).getByRole("button", { name: "손끝·눈" }).click();
  await wb.locator('[data-slot*="fcout"]').first().click();
  await expect(status).toContainText("8핀 케이블(JST-SH)");
  // 6핀 소켓에는 8핀이 들어가지 않는다
  await wb.getByRole("button", { name: /HD 영상 송신기 소켓/ }).click();
  await expect(wb.getByText(/들어가지 않습니다/)).toBeVisible();
  await wb.getByRole("button", { name: /ESC 소켓/ }).click();
  // Betaflight 쿼드 X 그림: 뒤 오른쪽이 1번(↻ 시계)
  await expect(wb.getByRole("button", { name: "뒤 오른쪽 모터 1번 시계" })).toBeVisible();
  await wb.getByRole("button", { name: "케이블을 당겨 보고 끝내기" }).click();
  // 수신기(ELRS): CRSF — TX를 TX에 잇는 실수
  await wb.getByRole("listitem", { name: /^수신기/ }).click();
  await wb.locator('[data-slot*="rx"]').first().click();
  await wb.getByRole("button", { name: /^CRSF/ }).click();
  const wire = async (pin: string, pad: string) => {
    await wb.getByRole("button", { name: `수신기 ${pin} 선 끝` }).click();
    await wb.getByRole("button", { name: `패드 ${pad}`, exact: true }).click();
  };
  await wire("GND", "G");
  await wire("5V", "5V");
  await wire("TX", "T2");
  await wire("RX", "R2");
  await wb.getByRole("button", { name: "배선 끝" }).click();
  await expect(wb.locator(".builder-head")).toContainText("실수 1");
});

test("작업 그만두기: 시작한 작업을 끝내지 않고 작업대로 — 꺼낸 부품(전원 모듈·PPM 인코더)은 부품함에 돌아간다", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(240_000); // CI 러너는 로컬보다 2~3배 느리다
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("그만두기 실습");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /배선만 연습/ }).click();
  const status = wb.locator(".builder-status");
  const tray = wb.getByRole("list", { name: "부품함" });
  const place = async (card: RegExp, slot: string) => {
    await tray.getByRole("listitem", { name: card }).click();
    const dot = wb.locator(`[data-slot*="${slot}"]`).first();
    await expect(dot).toBeVisible();
    await dot.click();
  };
  // 전원 모듈을 꺼내 작업을 시작했다가 그만둔다
  await place(/^전원 모듈/, "xt");
  await expect(status).toContainText("전원 모듈(PM) 6핀");
  await expect(tray.getByRole("listitem", { name: /^전원 모듈.* 0개$/ })).toBeVisible();
  await wb.getByRole("button", { name: "✕ 이 작업 그만두기" }).click();
  await expect(status).toContainText("부품이나 공구를 끌어다");
  await expect(tray.getByRole("listitem", { name: /^전원 모듈.* 1개$/ })).toBeVisible();
  // 수신기 작업 중에 PPM 인코더를 꺼냈다가 그만두면 인코더·수신기 모두 돌아간다
  await place(/^수신기/, "rx");
  await wb.getByRole("button", { name: /^PWM/ }).click();
  await wb.getByRole("button", { name: /PPM 인코더 쓰기/ }).click();
  await expect(tray.getByRole("listitem", { name: /^PPM 인코더.* 0개$/ })).toBeVisible();
  await wb.getByRole("button", { name: "✕ 이 작업 그만두기" }).click();
  await expect(tray.getByRole("listitem", { name: /^PPM 인코더.* 1개$/ })).toBeVisible();
  await expect(tray.getByRole("listitem", { name: /^수신기 1개$/ })).toBeVisible();
  // 결함·실수로 남지 않는다
  await expect(wb.locator(".builder-head")).toContainText("실수 0");
});

test("작업 돌아가기 + 납 제거: 끝낸 납땜을 되돌리면 위에 얹힌 작업을 먼저 떼고, 솔더 윅으로 납을 걷어 낸 뒤 다시 납땜", async ({
  page,
  errors,
}) => {
  void errors;
  test.setTimeout(720_000); // CI 러너는 로컬보다 2~3배 느리다
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await dlg.getByRole("tab", { name: /FPV/ }).click();
  await expect(dlg.locator(".builder-status")).toContainText("날 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("납 제거 실습");
  await dlg.getByRole("button", { name: "저장" }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /배선만 연습/ }).click();
  const status = wb.locator(".builder-status");
  const tools = wb.getByRole("toolbar", { name: "공구함" });
  // 모터 1(뒤 오른쪽) 납땜을 되돌린다: 4-in-1 패드는 비행제어기·윗판·프롭 아래에 있다
  await wb.getByRole("button", { name: /^되돌리기: 모터 1 선 3가닥/ }).click();
  const ask = wb.getByRole("alert");
  await expect(ask).toContainText("먼저 되돌려야 합니다");
  await expect(ask).toContainText("윗판 덮기");
  await expect(ask).toContainText("프롭 장착");
  await ask.getByRole("button", { name: /이 작업들까지 함께 되돌리기/ }).click();
  await expect(status).toContainText("모터 1 선 3가닥");
  await expect(wb.getByText(/납 제거:/)).toBeVisible();
  // 인두만으로는 걷어 낼 수 없다
  await tools.getByRole("button", { name: "인두" }).click();
  await expect(wb.getByText(/인두만으로는 납을 걷어 낼 수 없습니다/)).toBeVisible();
  /**
   * 꾹 누르는 버튼을 화면의 값이 목표에 닿을 때까지 누른다(시간을 정해 누르면 느린 CI 러너에서 덜 데워진다).
   * done: 버튼 글자(예: "… 2.1초", "… 95%")나 화면을 보고 그만 누를지
   */
  const holdUntil = async (name: RegExp, done: (label: string) => Promise<boolean> | boolean) => {
    const btn = wb.getByRole("button", { name });
    const b = (await btn.boundingBox())!;
    await page.mouse.move(b.x + 20, b.y + 10);
    await page.mouse.down();
    const t0 = Date.now();
    while (Date.now() - t0 < 30_000 && !(await done((await btn.textContent()) ?? ""))) await page.waitForTimeout(100);
    await page.mouse.up();
  };
  const num = (label: string) => Number(/([\d.]+)\s*(초|%)/.exec(label)?.[1] ?? 0);
  // 이음 A·B·C: 플럭스 → 솔더 윅 → 윅 위에 인두(약 2초면 녹고, 3.5초쯤이면 다 빨림) → 떼기
  for (const j of ["A", "B", "C"]) {
    await expect(wb.getByText(new RegExp(`납 제거: ${j}`))).toBeVisible();
    await tools.getByRole("button", { name: "플럭스" }).click();
    await wb.getByRole("button", { name: /플럭스 바르기/ }).click();
    await tools.getByRole("button", { name: "솔더 윅(납 제거)" }).click();
    await holdUntil(/윅 위에 인두 대고 데우기/, (l) => num(l) >= 3.5);
    await wb.getByRole("button", { name: "윅·인두 떼기" }).click();
  }
  // 납을 모두 걷었으면 다시 납땜(인두 온도·데우기·납 넣기)
  await expect(wb.getByText(/납땜 자리: A/)).toBeVisible();
  for (const j of ["A", "B", "C"]) {
    await expect(wb.getByText(new RegExp(`납땜 자리: ${j}`))).toBeVisible();
    await tools.getByRole("button", { name: "플럭스" }).click();
    await wb.getByRole("button", { name: /플럭스 바르기/ }).click();
    await tools.getByRole("button", { name: "인두" }).click();
    await wb.getByRole("slider").fill("350");
    await holdUntil(/^🔥 인두 대고 데우기/, (l) => num(l) >= 2.1);
    await holdUntil(/납 넣기/, (l) => num(l) >= 95);
    await wb.getByRole("button", { name: "인두 떼기" }).click();
  }
  await expect(status).toContainText("부품이나 공구를 끌어다");
  await expect(wb.locator(".wb-steps")).toContainText("✓ 모터 1 선 3가닥");
  await expect(wb.locator(".builder-head")).toContainText("실수 0");
});
