// 실제로 써 보며 찾은 문제들이 다시 생기지 않는지: 조종 키·기록 보존·창 닫기·조종기 끊김·저장 공간
import { test, expect, open, takeOff, said, type Page } from "./fixtures";

const hud = (page: Page) => page.locator(".panel.hud");
const alt = async (page: Page) => Number(/고도\(스키드\) ([\d.]+)/.exec((await hud(page).textContent()) ?? "")?.[1]);

test("체크박스·슬라이더·단추를 누른 뒤에도 조종 키가 듣고, Space로 리셋이 다시 눌리지 않는다", async ({
  page,
  errors,
}) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "이착륙장으로 리셋" }).click();
  await takeOff(page);
  await page.keyboard.press("Space");
  await page.waitForTimeout(500);
  await expect(hud(page)).toContainText("비행 중");
  await page.getByRole("button", { name: /화면 표시/ }).click();
  await page.getByRole("checkbox", { name: /내 궤적/ }).click();
  const a = await alt(page);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyW");
  expect(await alt(page)).toBeGreaterThan(a + 0.5);
  // 슬라이더를 옮기고 비행 모드(G)를 바꾼 뒤에도
  await page.keyboard.press("Escape");
  await page.locator(".controls").getByRole("button", { name: /^바람/ }).click();
  await page.locator(".wind-panel input[type=range]").first().click();
  await page.keyboard.press("KeyG");
  const b = await alt(page);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(1500);
  await page.keyboard.up("KeyW");
  expect(await alt(page)).toBeGreaterThan(b + 0.5);
  // 라디오의 글자를 눌러 골라도 방향키는 기체로 간다(고른 것이 바뀌지 않는다)
  await page.keyboard.press("Escape");
  await page
    .locator(".controls")
    .getByRole("button", { name: /코스 방향/ })
    .click();
  const row = page.getByRole("dialog", { name: "코스 방향" }).locator("fieldset").first();
  await row.locator("label").last().click();
  await expect(row.getByRole("radio").last()).toBeChecked();
  await page.keyboard.press("ArrowUp");
  await expect(row.getByRole("radio").last()).toBeChecked();
});

test("리플레이를 Esc로 닫아도 비행 결과 창이 남아 다시 볼 수 있다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "● 기록 시작" }).click();
  await takeOff(page);
  await page.getByRole("button", { name: "■ 기록 종료" }).click();
  const rec = page.getByRole("dialog", { name: "비행 기록 결과" });
  // 상태 정보 창은 접혀 결과를 가리지 않는다
  await expect(hud(page)).toHaveClass(/folded/);
  await rec.getByRole("button", { name: "▶ 리플레이" }).click();
  const bar = page.getByRole("region", { name: "리플레이" });
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(rec).toBeVisible();
});

test("다른 탭으로 가면 누르고 있던 스틱을 놓는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await takeOff(page);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(600);
  // 탭을 가린다: 그리기가 멈춘 것처럼 rAF도 막는다
  await page.evaluate(() => {
    const w = window as unknown as { __raf: typeof requestAnimationFrame };
    w.__raf = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const w = window as unknown as { __raf: typeof requestAnimationFrame };
    window.requestAnimationFrame = w.__raf;
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.keyboard.up("KeyW");
  // 놓지 않았다면 3초 동안 6m 넘게 올랐을 것이다
  expect(await alt(page)).toBeLessThan(6);
});

test("날다가 조종기가 빠지면 화면과 음성으로 알린다", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => {
    const w = window as unknown as { __pad: unknown };
    w.__pad = {
      id: "SBUS adapter (test)",
      index: 0,
      connected: true,
      mapping: "",
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: [],
    };
    navigator.getGamepads = () => [w.__pad as Gamepad];
  });
  await open(page);
  await takeOff(page);
  await expect(hud(page)).toContainText("입력: 조종기");
  await page.evaluate(() => ((window as unknown as { __pad: unknown }).__pad = null));
  await expect(page.locator(".toasts")).toContainText("조종기 연결이 끊겼습니다");
  expect((await said(page)).join(" ")).toContain("조종기 연결이 끊겼습니다");
});

test("드론 만들기: 이름만 바꾸면 조립 기록이 남고, 부품을 바꾸면 지우기 전에 묻는다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await open(page);
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  await dlg.getByLabel("기체 이름").fill("첫 이름");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await dlg.getByRole("button", { name: "닫기" }).click();
  const builds = () => page.evaluate(() => JSON.parse(localStorage.getItem("du-drone-sim.builds") ?? "[]"));
  await page.evaluate(() => {
    const k = "du-drone-sim.builds";
    const all = JSON.parse(localStorage.getItem(k)!);
    all[0].assembly = { faults: [], minutes: 10, at: "" };
    localStorage.setItem(k, JSON.stringify(all));
  });
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  await dlg
    .locator(".builder-saved li")
    .getByRole("button", { name: /불러오기|수정하기/ })
    .click();
  await dlg.getByLabel("기체 이름").fill("새 이름");
  await dlg.getByRole("button", { name: "다시 저장" }).click();
  await expect.poll(async () => (await builds())[0].name).toBe("새 이름");
  expect((await builds())[0].assembly).toBeTruthy();
  // 부품을 바꾸고 저장하면 먼저 묻는다
  await dlg.locator(".builder-slot select").nth(1).selectOption({ index: 1 });
  await dlg.getByRole("button", { name: "다시 저장" }).click();
  await expect(dlg.getByRole("alert")).toContainText("기록이 지워집니다");
  expect((await builds())[0].assembly).toBeTruthy();
  // 지우기도 한 번 더
  await dlg.getByRole("button", { name: "지우기", exact: true }).click();
  expect(await builds()).toHaveLength(1);
  await dlg.getByRole("button", { name: "정말 지우기" }).click();
  await expect.poll(async () => (await builds()).length).toBe(0);
});

test("브라우저 저장 공간이 가득 차도 화면이 멈추지 않는다", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (this === localStorage && (window as unknown as { __full?: boolean }).__full)
        throw new DOMException("full", "QuotaExceededError");
      set.call(this, k, v);
    };
  });
  await open(page);
  await page.evaluate(() => ((window as unknown as { __full: boolean }).__full = true));
  await page.keyboard.press("KeyM");
  await expect(page.getByRole("button", { name: "메뉴 펼치기" })).toBeVisible();
  await page.keyboard.press("KeyM");
  await page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg.getByRole("alert")).toBeVisible();
});

test("저장 공간이 가득 차면 기체 바꾸기·설정 창에서도 저장하지 못했다고 알린다", async ({ page, errors }) => {
  void errors;
  test.slow(); // CI 러너는 로컬보다 2~3배 느리다
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (this === localStorage && (window as unknown as { __full?: boolean }).__full)
        throw new DOMException("full", "QuotaExceededError");
      set.call(this, k, v);
    };
  });
  await open(page);
  const openBuilder = () => page.getByRole("button", { name: "🛠 드론 만들기" }).click();
  await openBuilder();
  const dlg = page.getByRole("dialog", { name: "드론 만들기" });
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  // 조립을 마친 기체로 만들어 설정 창을 연다
  await page.evaluate(() => {
    const k = "du-drone-sim.builds";
    const a = JSON.parse(localStorage.getItem(k)!);
    a[0].assembly = { faults: [], minutes: 10, at: "" };
    localStorage.setItem(k, JSON.stringify(a));
  });
  await dlg.getByRole("button", { name: "닫기", exact: true }).click();
  await openBuilder();
  await page.evaluate(() => ((window as unknown as { __full: boolean }).__full = true));
  // 알림은 3초 뒤 사라진다: 느린 기계에서도 놓치지 않게, 뜨는 순간 페이지 안에서 드론 만들기 창보다 위인지 잰다
  await page.evaluate(() => {
    const z = (e: Element) => Number(getComputedStyle(e).zIndex) || 0;
    const w = window as unknown as { __toastAbove?: boolean };
    new MutationObserver(() => {
      const t = [...document.querySelectorAll(".toasts")].find((e) => e.textContent?.includes("저장하지 못했습니다"));
      if (t && w.__toastAbove === undefined)
        w.__toastAbove = z(t) > Math.max(...[...document.querySelectorAll(".builder")].map(z));
    }).observe(document.body, { childList: true, subtree: true });
  });
  await dlg.getByRole("button", { name: "이 기체로 비행하기" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __toastAbove?: boolean }).__toastAbove), {
      timeout: 15_000,
    })
    .toBe(true);
  await dlg.getByRole("button", { name: "⚙ 설정·시험" }).click();
  await page.getByRole("button", { name: /^설정 저장/ }).click();
  const alert = page.getByRole("alert").filter({ hasText: "저장하지 못했습니다" });
  // 다른 창에 가리지 않는다
  await alert.getByRole("button", { name: "확인" }).click();
  await expect(alert).toHaveCount(0);
  // 다시 실패한 뒤 창을 닫고 다른 창을 열면 그 알림이 따라오지 않는다
  await page.getByRole("button", { name: /^설정 저장/ }).click();
  await expect(alert).toBeVisible();
  await page.getByRole("dialog", { name: /설정/ }).getByRole("button", { name: /닫기/ }).click();
  await dlg.getByRole("button", { name: "🔧 조립하기" }).click();
  await expect(alert).toHaveCount(0);
});

test("화면이 오래 멈춰도(지형을 새로 만드는 등) 알림을 볼 수 있다", async ({ page, errors }) => {
  void errors;
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.scenario", "search"));
  await open(page);
  // 단추를 누른 바로 뒤 화면이 4초 멈추고, 풀린 지 0.5초 뒤에 본다
  const text = await page
    .locator(".controls")
    .getByRole("button", { name: "🧭 패턴" })
    .evaluate(async (b: HTMLElement) => {
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      b.click();
      await wait(0);
      const end = performance.now() + 4000;
      while (performance.now() < end);
      await wait(500);
      return document.querySelector(".toasts")?.textContent ?? "";
    });
  expect(text).toContain("탐색 패턴");
  // 그래도 남아 있지는 않는다
  await expect(page.locator(".toasts")).toHaveCount(0, { timeout: 30_000 });
});

test("화면 절반 크기 창(640px)에서도 메뉴 단추를 모두 누를 수 있다", async ({ page, errors }) => {
  void errors;
  test.slow(); // CI 러너는 로컬보다 2~3배 느리다
  await page.setViewportSize({ width: 640, height: 700 });
  await open(page);
  const covered = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".controls button")]
        .filter((b) => {
          b.scrollIntoView({ block: "nearest" });
          const r = b.getBoundingClientRect();
          return !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        })
        .map((b) => b.textContent),
    );
  // 접은 채 시작해 화면을 덮지 않는다
  const unfold = page.getByRole("button", { name: "메뉴 펼치기" });
  await unfold.click();
  expect(await covered()).toEqual([]);
  // 돌려 가며 고르는 단추는 메뉴를 접지 않는다
  await page
    .locator(".controls")
    .getByRole("button", { name: /기체 소리/ })
    .click();
  await expect(unfold).toHaveCount(0);
  // 창을 여는 단추를 누르면 메뉴가 접혀 그 창이 보인다
  await page.locator(".controls").getByRole("button", { name: /^바람/ }).click();
  await expect(unfold).toBeVisible();
  await page.locator(".wind-panel input[type=range]").first().click();
  // 수색 과정(상태 줄이 있다)과 그 FPV 화면에서도
  await page.evaluate(() => localStorage.setItem("du-drone-sim.scenario", "search"));
  await open(page);
  await expect(page.locator(".search-bar").first()).toBeVisible();
  await unfold.click();
  expect(await covered()).toEqual([]);
  await page.locator(".controls").getByRole("button", { name: "FPV", exact: true }).click();
  await expect(page.locator(".app.fpv-framed")).toBeVisible();
  expect(await covered()).toEqual([]);
  // 상태 창은 찌그러지지 않고 FPV 화면 아래, 창 안에 들어간다
  const box = (await hud(page).boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(box.y).toBeGreaterThan((await page.locator(".fpv-bezel").boundingBox())!.y + 200);
  expect(box.y + box.height).toBeLessThanOrEqual(700);
});

test("좁은 창(1024px)에서 메뉴 단추가 다른 창에 가려지지 않는다", async ({ page, errors }) => {
  void errors;
  await page.setViewportSize({ width: 1024, height: 700 });
  await open(page);
  const hidden = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".controls button")]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      })
      .map((b) => b.textContent),
  );
  expect(hidden).toEqual([]);
});

test("FPV 기록 중 과정을 바꾼 뒤 리플레이해도 그 코스에서 열리고, 닫으면 결과 창이 남는다", async ({
  page,
  errors,
}) => {
  void errors;
  page.on("dialog", (d) => void d.accept());
  test.slow();
  await open(page);
  const pick = async (name: string) => {
    await page.getByRole("button", { name: /교육 과정: / }).click();
    await page
      .getByRole("dialog", { name: "교육 과정 고르기" })
      .getByRole("button", { name: `${name} 시작` })
      .click();
  };
  await pick("FPV 비행");
  await expect(hud(page)).toContainText("FPV 220mm급 쿼드콥터", { timeout: 20_000 });
  await page.getByRole("button", { name: "● 기록 시작" }).click();
  await takeOff(page);
  await pick("수색·구조");
  const rec = page.getByRole("dialog", { name: "비행 기록 결과" });
  await rec.getByRole("button", { name: "▶ 리플레이" }).click();
  const bar = page.getByRole("region", { name: "리플레이" });
  await expect(bar).toBeVisible({ timeout: 30_000 });
  // 랩 기록 창은 화면 위 랩·다음 게이트 글자 아래에서 연다
  const laps = await page.getByRole("dialog", { name: "랩 기록" }).boundingBox();
  const next = await page.locator(".osd-next").boundingBox();
  expect(laps!.y).toBeGreaterThanOrEqual(next!.y + next!.height);
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(rec).toBeVisible();
  // 결과 창이 잠깐 접은 상태 정보 창은 다시 열면 펼쳐져 있다
  await expect(hud(page)).toHaveClass(/folded/);
  await page.reload();
  await expect(hud(page)).toBeVisible({ timeout: 40_000 });
  await expect(hud(page)).not.toHaveClass(/folded/);
});
