// 드론 만들기 › 배선만 연습·작업 그만두기. 무거운 조립 시험이 한 조각(shard)에 몰리지 않게 파일을 나눴다
import { test, expect, open, still } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

/** 3D 화면에서 선 끝을 잡아 소켓까지 끌어다 놓는다(시점이 멎은 뒤에) */
async function plug(page: Page, wb: Locator, end: string, socket: string) {
  const a = wb.locator(`[data-end="${end}"]`);
  const b = wb.locator(`[data-socket="${socket}"]`);
  const mid = async (l: Locator) => {
    const r = (await still(l))!;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  await expect(a).toBeVisible();
  const q = await mid(b);
  const p = await mid(a);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 3 });
  await page.mouse.move(q.x, q.y, { steps: 3 });
  await page.mouse.up();
}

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
  await plug(page, wb, "pm", "port:GPS1");
  await expect(wb.getByText(/들어가지 않습니다/)).toBeVisible();
  await plug(page, wb, "pm", "port:POWER1");
  await expect(wb.getByText(/딸깍/)).toBeVisible();
  await wb.getByRole("button", { name: "꽂은 대로 끝내기" }).click();
  // ② 변속기 신호선: 손(공구함)으로 비행제어기 출력 자리에서 시작
  await wb.getByRole("toolbar", { name: "공구함" }).getByRole("button", { name: "손끝·눈" }).click();
  await wb.locator('[data-slot*="fcout"]').first().click();
  await expect(status).toContainText("I/O PWM OUT");
  // ArduPilot 쿼드 X: MAIN 1 앞 오른쪽 · 2 뒤 왼쪽 · 3 앞 왼쪽 · 4 뒤 오른쪽 — 뒤 왼쪽·뒤 오른쪽을 일부러 바꿔 꽂는다
  const wiring: [string, number, number][] = [
    ["앞 오른쪽", 0, 1],
    ["뒤 왼쪽", 2, 4],
    ["앞 왼쪽", 3, 3],
    ["뒤 오른쪽", 1, 2],
  ];
  for (const [pos, i, out] of wiring) {
    await plug(page, wb, `esc${i}`, `out:main:${out - 1}`);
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
  // 끌지 않고 키보드로도: 플러그를 집고(Enter) 포트를 누른다(Enter)
  await wb.getByRole("button", { name: "수신기 3핀 서보 케이블", exact: true }).press("Enter");
  await wb.getByRole("button", { name: "포트 RC IN" }).press("Enter");
  await wb.getByRole("button", { name: "배선 끝" }).click();
  // ④ GPS: 10핀 GH는 GPS1에만
  await place(/^GPS/, "gps");
  await plug(page, wb, "plug", "port:TELEM1");
  await expect(wb.getByText(/들어가지 않습니다/)).toBeVisible();
  await plug(page, wb, "plug", "port:GPS1");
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
  await plug(page, wb, "harness", "sock:vtx");
  await expect(wb.getByText(/들어가지 않습니다/)).toBeVisible();
  await plug(page, wb, "harness", "sock:esc");
  // Betaflight 쿼드 X 그림: 뒤 오른쪽이 1번(↻ 시계)
  await expect(wb.getByRole("button", { name: "뒤 오른쪽 모터 1번 시계" })).toBeVisible();
  await wb.getByRole("button", { name: "케이블을 당겨 보고 끝내기" }).click();
  // 수신기(ELRS): CRSF — TX를 TX에 잇는 실수
  await wb.getByRole("listitem", { name: /^수신기/ }).click();
  await wb.locator('[data-slot*="rx"]').first().click();
  await wb.getByRole("button", { name: /^CRSF/ }).click();
  const wire = async (pin: string, pad: string) => {
    await plug(page, wb, pin, `pad:${pad}`);
    await expect(wb.locator("li", { hasText: `수신기 ${pin} → ${pad} 패드` })).toBeVisible();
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
