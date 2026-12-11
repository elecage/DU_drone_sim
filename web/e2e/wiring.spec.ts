// 드론 만들기 › 배선만 연습·작업 그만두기. 무거운 조립 시험이 한 조각(shard)에 몰리지 않게 파일을 나눴다
import { test, expect, open } from "./fixtures";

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
