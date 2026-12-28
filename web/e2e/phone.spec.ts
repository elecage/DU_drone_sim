// 스마트폰(가로보기) 화면: 가상 스틱으로 날고, 화면을 가리는 창이 적고, PC 화면은 그대로인지
import { test, expect, type Page } from "./fixtures";

test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

const read = (page: Page) => page.locator(".ph-read");
const altitude = async (page: Page) => Number(/↕ ([\d.]+)m/.exec((await read(page).textContent()) ?? "")?.[1]);

async function openPhone(page: Page, scenario = "exam1") {
  await page.addInitScript((s) => localStorage.setItem("du-drone-sim.scenario", s), scenario);
  await page.goto("/");
  await expect(read(page)).toContainText("↕", { timeout: 30_000 });
}

/** 두 엄지로 두 스틱을 함께 민다(-1..1, 위·오른쪽이 +) */
async function hold(page: Page, left: [number, number], right: [number, number], ms: number) {
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number, d: [number, number], id: number) => ({ x: x + d[0] * 52, y: 300 - d[1] * 52, id });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at(110, [0, 0], 1), at(734, [0, 0], 2)],
  });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [at(110, left, 1), at(734, right, 2)] });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("가상 스틱으로 시동·이륙·전진하고, 손을 떼면 멈춘다", async ({ page, errors }) => {
  void errors;
  await openPhone(page, "search"); // GPS 모드로 시작
  await page.getByRole("toolbar", { name: "스마트폰 상태 줄" }).getByRole("button", { name: "⏻ 시동" }).tap();
  await expect(page.getByRole("button", { name: "⏻ 시동 켜짐" })).toBeVisible();
  await hold(page, [0, 1], [0, 0], 2500);
  await expect.poll(() => altitude(page)).toBeGreaterThan(2);
  await hold(page, [0, 0], [0, 1], 2000);
  // 손을 떼면 그 높이에 머문다
  await expect(read(page)).toContainText(/ 0\.\dm\/s|m0\.\dm\/s/, { timeout: 15_000 });
  const a = await altitude(page);
  await page.waitForTimeout(1500);
  expect(Math.abs((await altitude(page)) - a)).toBeLessThan(0.5);
});

test("비행 화면의 가운데가 비어 있고, 메뉴·미니맵은 눌러야 나온다", async ({ page, errors }) => {
  void errors;
  await openPhone(page, "recon");
  // 가운데 넓은 자리(가로 25~65%, 세로 25~65%)에서 맨 위에 있는 것이 3D 화면이나 스틱 자리뿐
  await page.waitForTimeout(3500); // 들어올 때 알림이 사라지게
  const covered = await page.evaluate(() => {
    const out = new Set<string>();
    for (let x = 0.25; x <= 0.65; x += 0.05)
      for (let y = 0.25; y <= 0.65; y += 0.05) {
        const el = document.elementFromPoint(x * innerWidth, y * innerHeight);
        if (el && !el.closest("canvas.view, .vstick")) out.add(el.className || el.tagName);
      }
    return [...out];
  });
  expect(covered).toEqual([]);
  await expect(page.locator(".scn-map, .controls:visible, .panel.top:visible, .help:visible")).toHaveCount(0);
  await page.getByRole("button", { name: "미니맵", exact: true }).tap();
  await expect(page.locator(".scn-map")).toBeVisible();
  await page.getByRole("button", { name: "메뉴 열기" }).tap();
  const menu = page.locator(".controls");
  await expect(menu).toBeVisible();
  // 창을 여는 단추를 누르면 서랍은 닫힌다
  await menu.getByRole("button", { name: /임무 결과/ }).tap();
  await expect(menu).toBeHidden();
  await expect(page.getByRole("dialog", { name: "임무 결과" })).toBeVisible();
});

test("화면 문구는 키보드 대신 단추 이름으로 말한다", async ({ page, errors }) => {
  void errors;
  await openPhone(page, "search");
  await expect(page.locator(".toast").first()).toBeVisible();
  // 보이는 글만(숨긴 PC용 도움말은 뺀다)
  expect(await page.locator(".app").innerText()).not.toMatch(/[FGEP] 키|방향키/);
  await page.getByRole("button", { name: "짐벌 아래로" }).tap();
  await expect(page.locator(".gimbal-label")).toContainText("55° 아래");
  await page.getByRole("button", { name: "짐벌 줌" }).tap();
  await expect(page.locator(".gimbal-label")).toContainText("줌 2×");
});

test("세로로 들면 가로로 돌리라고 안내하고, 돌리면 이어서 비행한다", async ({ page, errors }) => {
  void errors;
  await openPhone(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("alertdialog", { name: "가로보기 안내" })).toBeVisible();
  await expect(page.locator(".vstick")).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator(".vstick")).toHaveCount(2);
  // 체크박스를 누른 뒤(포커스가 남아 있음)에 돌려도 안내한다
  await page.getByRole("button", { name: "메뉴 열기" }).tap();
  await page
    .locator(".controls")
    .getByRole("button", { name: /화면 표시/ })
    .tap();
  await page.getByRole("checkbox", { name: /내 궤적/ }).tap();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("alertdialog", { name: "가로보기 안내" })).toBeVisible();
});

test("주소에 ?ui=pc 를 붙이면 스마트폰에서도 PC 화면이 나온다", async ({ page, errors }) => {
  void errors;
  await page.goto("/?ui=pc");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 30_000 });
  await expect(page.locator(".app.phone")).toHaveCount(0);
});

test("스틱을 쥔 채 다른 손가락으로 단추를 누를 수 있다", async ({ page, errors }) => {
  void errors;
  await openPhone(page, "search");
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, touchPoints: { x: number; y: number; id: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints });
  const b = (await page.getByRole("button", { name: "짐벌 아래로" }).boundingBox())!;
  const finger = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 2 };
  const stick = { x: 110, y: 300, id: 1 };
  const label = page.locator(".gimbal-label");
  await expect(label).toContainText("45° 아래");
  await touch("touchStart", [stick]);
  for (const deg of ["55°", "65°"]) {
    await touch("touchStart", [stick, finger]);
    await touch("touchEnd", [finger]);
    // 한 번 누르면 한 번만 바뀐다
    await expect(label).toContainText(`${deg} 아래`);
    await page.waitForTimeout(600);
    await expect(label).toContainText(`${deg} 아래`);
  }
  await expect(page.locator(".vstick.left")).toHaveClass(/on/);
  // 밀면 누름이 아니다
  await touch("touchStart", [stick, finger]);
  await touch("touchMove", [stick, { ...finger, y: finger.y - 16 }]);
  await touch("touchEnd", [{ ...finger, y: finger.y - 16 }]);
  await page.waitForTimeout(600);
  await expect(label).toContainText("65° 아래");
  await touch("touchEnd", []);
  // 단추를 먼저 누르고 스틱을 잡은 뒤 떼도 눌린다
  await touch("touchStart", [finger]);
  await touch("touchStart", [finger, stick]);
  await touch("touchEnd", [finger]);
  await expect(label).toContainText("75° 아래");
  await touch("touchEnd", []);
});

test("점검표는 화면 안에서 열리고, 리플레이 채점표는 닫을 수 있다", async ({ page, errors }) => {
  void errors;
  await openPhone(page);
  const menu = page.locator(".controls");
  await page.getByRole("button", { name: "메뉴 열기" }).tap();
  await menu.getByRole("button", { name: /^점검표/ }).tap();
  const list = page.locator(".checklist-dock .checklist");
  await expect(list).toBeInViewport({ ratio: 0.9 });
  await list.getByRole("button", { name: "닫기", exact: true }).tap();
  await expect(list).toHaveCount(0);

  await page.getByRole("button", { name: "메뉴 열기" }).tap();
  await menu.getByRole("button", { name: /기록 시작/ }).tap();
  await page.getByRole("button", { name: "⏻ 시동" }).tap();
  await expect(page.getByRole("button", { name: "⏻ 시동 켜짐" })).toBeVisible();
  await hold(page, [0, 0.9], [0, 0], 1200);
  await page.getByRole("button", { name: "기록 종료" }).tap();
  await page
    .getByRole("dialog", { name: "비행 기록 결과" })
    .getByRole("button", { name: /리플레이/ })
    .tap();
  await page
    .getByRole("region", { name: "리플레이" })
    .getByRole("button", { name: /채점표/ })
    .tap();
  await expect(page.locator(".exam-panel")).toBeVisible();
  await page.getByRole("button", { name: "채점표 닫기" }).tap();
  await expect(page.locator(".exam-panel")).toHaveCount(0);
});

test("조립 작업대: 낮은 화면에서도 기체 자리가 보이고, 부품을 손가락으로 끌어 놓는다", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 667, height: 375 });
  await openPhone(page, "fpv");
  await page.getByRole("button", { name: "메뉴 열기" }).tap();
  await page
    .locator(".controls")
    .getByRole("button", { name: /드론 만들기/ })
    .tap();
  await page
    .locator(".builder")
    .getByRole("button", { name: /바로 조립/ })
    .tap();
  const wb = page.getByRole("dialog", { name: "조립 작업대" });
  await wb.getByRole("button", { name: /연습 모드/ }).tap();
  const stage = (await wb.locator(".wb-stage").boundingBox())!;
  expect(stage.height).toBeGreaterThan(150);
  expect(stage.x + stage.width).toBeLessThan(667);
  const card = wb.getByRole("listitem", { name: /^아래판/ });
  const c = (await card.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const from = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
  const to = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
  const at = (k: number) => [{ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i / 8) });
    await page.waitForTimeout(40);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(wb.locator(".wb-empty")).toHaveCount(0);
  await expect(card).toBeDisabled();
});

test("서랍에서 사용법 영상을 열면 화면 안에 다 들어온다", async ({ page, errors }) => {
  void errors;
  await openPhone(page, "fpv");
  await page.getByRole("button", { name: "메뉴 열기" }).tap();
  await page
    .locator(".controls")
    .getByRole("button", { name: /사용법 영상/ })
    .tap();
  const w = page.getByRole("dialog", { name: "사용법 영상" });
  await expect(w.locator("li").first()).toContainText("FPV 비행");
  await expect(w).toContainText("조종기 편을 보세요");
  const box = (await w.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(390);
  await w.getByRole("button", { name: "닫기" }).tap();
  await expect(w).toHaveCount(0);
});
