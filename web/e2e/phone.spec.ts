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

test("세로로 들면 가로로 돌리라고 안내하고, 돌리면 이어서 난다", async ({ page, errors }) => {
  void errors;
  await openPhone(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("alertdialog", { name: "가로보기 안내" })).toBeVisible();
  await expect(page.locator(".vstick")).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator(".vstick")).toHaveCount(2);
});

test("주소에 ?ui=pc 를 붙이면 스마트폰에서도 PC 화면이 나온다", async ({ page, errors }) => {
  void errors;
  await page.goto("/?ui=pc");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 30_000 });
  await expect(page.locator(".app.phone")).toHaveCount(0);
});
