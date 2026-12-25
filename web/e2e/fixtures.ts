// 공통 준비: 음성 합성을 가짜로 바꿔 말한 문장을 모으고, 페이지 오류를 모은다.
import { test as base, expect, type Locator, type Page } from "@playwright/test";

declare global {
  interface Window {
    __said: string[];
  }
}

export const test = base.extend<{ errors: string[]; skipSplash: void; cpuThrottle: void }>({
  // CI처럼 느린 기계 흉내: E2E_CPU_THROTTLE=2 이면 페이지 CPU를 2배 늦춘다(taskset -c 0 과 함께 쓰면 CI 최악과 비슷)
  cpuThrottle: [
    async ({ page }, use) => {
      const rate = Number(process.env.E2E_CPU_THROTTLE ?? 0);
      if (rate > 1) await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate });
      await use();
    },
    { auto: true },
  ],
  // 타이틀 화면은 건너뛴다(모든 테스트에: 그 화면을 보는 테스트만 sessionStorage를 지운다)
  skipSplash: [
    async ({ page }, use) => {
      await page.addInitScript(() => sessionStorage.setItem("du-drone-sim.splash", "1"));
      await use();
    },
    { auto: true },
  ],
  errors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.__said = [];
      // 비행 전 점검의 무작위 기체 이상은 끈다(필요한 테스트만 따로 심는다)
      (window as unknown as { __defect?: string }).__defect ??= "none";
      // 처음 열 때 나오는 교육 과정 고르기 창은 건너뛴다(그 창을 보는 테스트만 지운다)
      if (!localStorage.getItem("du-drone-sim.scenario")) localStorage.setItem("du-drone-sim.scenario", "exam1");
      // 수색 무작위 지형은 끈다(나무·강 자리가 매번 달라 비행 경로가 흔들린다. 무작위를 보는 테스트만 켠다)
      if (!localStorage.getItem("du-drone-sim.search.random")) localStorage.setItem("du-drone-sim.search.random", "0");
      if (!localStorage.getItem("du-drone-sim.recon.random")) localStorage.setItem("du-drone-sim.recon.random", "0");
      window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
        window.__said.push(u.text);
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 30);
      };
    });
    await use(errors);
    expect(errors, "페이지 오류").toEqual([]);
  },
});
export { expect };
export type { Page };

/** 앱을 열고 시뮬레이터가 돌기 시작할 때까지 기다린다 */
export async function open(page: Page) {
  await page.goto("/");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 30_000 });
}

/** 3D 화면에 얹힌 단추는 시점이 움직이는 동안 함께 움직인다: 멎은 뒤의 자리를 돌려준다 */
export async function still(l: Locator) {
  let last = await l.boundingBox({ timeout: 3_000 });
  await expect
    .poll(async () => {
      const b = await l.boundingBox({ timeout: 3_000 });
      const d = last && b ? Math.hypot(b.x - last.x, b.y - last.y) : 99;
      last = b;
      return d;
    })
    .toBeLessThan(0.5);
  return last;
}

/** 조립 작업대: 3D 화면에서 선·호스 끝을 잡아 꽂을 자리까지 끌어다 놓는다(시점이 멎은 뒤에) */
export async function plug(page: Page, wb: Locator, end: string, socket: string) {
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

export const said = (page: Page) => page.evaluate(() => window.__said);

/** 시동 → 이륙 */
export async function takeOff(page: Page) {
  await page.keyboard.press("KeyE");
  await expect(page.locator(".panel.hud")).toContainText("시동 켜짐");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(900);
  await page.keyboard.up("KeyW");
  await expect(page.locator(".panel.hud")).toContainText("비행 중");
}

/** 빠르게 옆으로 가다가 스로틀을 내려 땅에 처박는다 */
export async function crash(page: Page) {
  await page.waitForTimeout(800);
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(2500);
  await page.keyboard.down("KeyS");
  await page.waitForTimeout(2500);
  await page.keyboard.up("KeyS");
  await page.keyboard.up("ArrowRight");
}
