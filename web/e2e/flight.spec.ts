import { test, expect, open, takeOff, crash, said, type Page } from "./fixtures";

test("앱이 뜨고 이륙할 수 있다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await expect(page.locator("canvas.view")).toBeVisible();
  await takeOff(page);
});

test("추락하면 시동이 막히고, 리셋하면 다시 비행할 수 있다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await takeOff(page);
  await crash(page);
  const panel = page.locator(".panel.crash");
  await expect(panel).toBeVisible();
  await page.keyboard.press("KeyE");
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐");
  expect((await said(page)).join(" ")).toContain("추락");
  // 안내 창은 닫을 수 있고, 리셋은 오른쪽 위 조작 버튼으로도 된다
  await panel.getByRole("button", { name: "닫기" }).click();
  await expect(panel).toHaveCount(0);
  await page.locator(".panel.controls").getByRole("button", { name: "이착륙장으로 리셋" }).click();
  await takeOff(page);
});

test("모의 평가 중 추락하면 자동으로 끝나고 실격으로 채점된다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  // 시험은 GPS 모드로 시작한다: 자세모드로 바꿔야 스로틀을 내려 처박을 수 있다
  await page.keyboard.press("KeyG");
  await takeOff(page);
  await crash(page);
  const result = page.locator(".panel.result");
  await expect(result).toContainText("모의 평가 결과", { timeout: 15_000 });
  await expect(result).toContainText("실격: 추락");
  // 비행 전 점검 없이 바로 시동했다
  await expect(result).toContainText("점검을 마치기 전에 시동");
});

test("바람 설정 창은 닫기 버튼, Esc, 3D 화면 클릭으로 닫힌다", async ({ page, errors }) => {
  void errors;
  await open(page);
  const toggle = page.locator(".panel.controls button", { hasText: /^바람/ });
  const panel = page.getByRole("dialog", { name: "바람 설정" });
  await toggle.click();
  await panel.locator(".group button").nth(1).click(); // 바람 프리셋 하나 고르기
  await expect(toggle).not.toHaveText("바람 없음");
  await panel.getByRole("button", { name: "닫기" }).click();
  await expect(panel).toHaveCount(0);
  await toggle.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await toggle.click();
  await page.locator("canvas.view").click({ position: { x: 300, y: 400 } });
  await expect(panel).toHaveCount(0);
});

/** 오디오 노드를 엿볼 수 있게 AudioContext를 감싼다 */
async function watchAudio(page: Page) {
  await page.addInitScript(() => {
    const AC = window.AudioContext;
    const w = window as unknown as { __ctx?: AudioContext; __oscs: OscillatorNode[]; __gains: GainNode[] };
    w.__oscs = [];
    w.__gains = [];
    window.AudioContext = class extends AC {
      constructor(o?: AudioContextOptions) {
        super(o);
        w.__ctx = this;
      }
      createOscillator() {
        const n = super.createOscillator();
        w.__oscs.push(n);
        return n;
      }
      createGain() {
        const n = super.createGain();
        w.__gains.push(n);
        return n;
      }
    };
  });
  return () =>
    page.evaluate(() => {
      const w = window as unknown as { __ctx?: AudioContext; __oscs: OscillatorNode[]; __gains: GainNode[] };
      // GainNode 순서: 전체 음량, 모터 8개, 잡음 맥동 2개, 잡음 크기 → 모터와 잡음 크기만 본다
      const voices = [...w.__gains.slice(1, 9), w.__gains[w.__gains.length - 1]].map((g) => g.gain.value);
      return {
        state: w.__ctx?.state,
        hz: w.__oscs[0]?.frequency.value ?? 0,
        loud: Math.max(0, ...voices),
        master: w.__gains[0]?.gain.value ?? 0,
      };
    });
}

test("기체 소리는 시동 후 모터 회전수에 맞춰 나고, 크기를 고르거나 끄면 설정이 유지된다", async ({ page, errors }) => {
  void errors;
  const audio = await watchAudio(page);
  await open(page);
  // Esc는 브라우저가 소리 허락으로 치지 않는다. 그 뒤 다른 키를 누르면 소리가 나야 한다
  await page.keyboard.press("Escape");
  await takeOff(page);
  // 기본음은 회전 주파수(호버링 약 3,100rpm → 약 52Hz), 파형 속 2엽 날개음 배음이 약 105Hz
  await expect.poll(async () => (await audio()).hz, { timeout: 5000 }).toBeGreaterThan(35);
  expect((await audio()).state).toBe("running");
  const btn = page.getByRole("button", { name: /기체 소리/ });
  await expect(btn).toHaveText(/보통/);
  // 전체 음량이 자리 잡은 뒤 크기를 비교한다
  await page.waitForTimeout(800);
  const mid = (await audio()).master;
  expect(mid).toBeGreaterThan(0);
  // 보통 → 크게: 전체 음량이 두 배쯤
  await btn.click();
  await expect(btn).toHaveText(/크게/);
  await expect.poll(async () => (await audio()).master / mid, { timeout: 3000 }).toBeGreaterThan(1.7);
  // 크게 → 끔
  await btn.click();
  await expect(btn).toHaveText(/끔/);
  await expect.poll(async () => (await audio()).state).toBe("suspended");
  await page.reload();
  await expect(page.getByRole("button", { name: /기체 소리/ })).toHaveText(/끔/);
  // 끔 → 작게
  await page.getByRole("button", { name: /기체 소리/ }).click();
  await expect(page.getByRole("button", { name: /기체 소리/ })).toHaveText(/작게/);
});

test("리플레이를 일시정지하면 기체 소리가 잦아든다", async ({ page, errors }) => {
  void errors;
  const audio = await watchAudio(page);
  await open(page);
  await page.getByText("● 기록 시작").click();
  await takeOff(page);
  await page.waitForTimeout(4000);
  await page.getByText("■ 기록 종료").click();
  await page.locator(".panel.result").getByRole("button", { name: "▶ 리플레이" }).click();
  await expect(page.locator(".replay-bar")).toBeVisible();
  // 재생 중 비행 구간에서는 소리가 난다
  await expect.poll(async () => (await audio()).loud, { timeout: 5000 }).toBeGreaterThan(0.005);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await audio()).loud, { timeout: 5000 }).toBeLessThan(0.001);
});

test("리플레이 창은 ▼로 접어 아래 화면을 보이게 하고, ▲로 펼친다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByText("● 기록 시작").click();
  await takeOff(page);
  await page.waitForTimeout(2000);
  await page.getByText("■ 기록 종료").click();
  await page.locator(".panel.result").getByRole("button", { name: "▶ 리플레이" }).click();
  const bar = page.locator(".replay-bar");
  await expect(bar).toBeVisible();
  const tall = (await bar.boundingBox())!.height;
  await bar.getByRole("button", { name: "리플레이 창 접기" }).click();
  await expect(bar.getByRole("button", { name: "리플레이 창 펼치기" })).toBeVisible();
  expect((await bar.boundingBox())!.height).toBeLessThan(tall / 2);
  // 접어도 재생·일시정지는 된다
  await expect(bar.locator("button.play")).toBeVisible();
  await bar.getByRole("button", { name: "리플레이 창 펼치기" }).click();
  await expect(bar.getByRole("button", { name: "채점표" })).toBeVisible();
});

test("위쪽 상태 줄에 풍향·풍속이 늘 보이고, 모의 평가 중에도 보인다", async ({ page, errors }) => {
  void errors;
  await open(page);
  const top = page.locator(".panel.top");
  await expect(top.locator(".state-chip.wind")).toContainText("바람 없음");
  await page.getByRole("button", { name: /바람 없음/ }).click();
  await page.locator(".wind-panel input[type=range]").first().fill("5");
  await page.keyboard.press("Escape");
  await expect(top.locator(".state-chip.wind")).toContainText(/\d\.\d m\/s/, { timeout: 10_000 });
  // 메뉴가 상태 줄을 덮지 않는다
  const t = (await top.boundingBox())!;
  const c = (await page.locator(".panel.controls").boundingBox())!;
  expect(c.x).toBeGreaterThanOrEqual(t.x + t.width);
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  await expect(top.locator(".state-chip.wind")).toContainText("m/s");
});

test("타이틀 화면: 처음 열면 이름·제작자·주의사항을 보여 주고, 시작하면 닫히며 프로그램 정보로 다시 본다", async ({
  page,
  errors,
}) => {
  void errors;
  // 이 테스트만 타이틀 화면을 본다
  await page.addInitScript(() => sessionStorage.removeItem("du-drone-sim.splash"));
  await page.goto("/");
  const splash = page.getByRole("dialog", { name: "프로그램 정보" });
  await expect(splash).toContainText("동서울대학교 심현민");
  await expect(splash).toContainText("클로드 코드");
  await expect(splash).toContainText("실제 비행 환경과 동일함을 보장하지 않습니다");
  // 떠 있는 동안 시동 키는 기체에 가지 않는다
  await page.keyboard.press("KeyE");
  await splash.getByRole("button", { name: /시작하기/ }).click();
  await expect(splash).toBeHidden();
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 30_000 });
  await page.getByRole("button", { name: /ⓘ/ }).click();
  await expect(splash).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(splash).toBeHidden();
});

test("바람 보기: 화면 표시에서 켜면 바람 줄기·화살표가 보이고, 설정이 남는다", async ({ page, errors }) => {
  void errors;
  await open(page);
  // 바람 '보통'
  await page.locator(".panel.controls button", { hasText: /^바람/ }).click();
  const windDlg = page.getByRole("dialog", { name: "바람 설정" });
  await windDlg.getByRole("button", { name: "보통" }).click();
  await windDlg.getByRole("button", { name: "닫기" }).click();
  // 화면 표시 → 바람 켜기
  await page.getByRole("button", { name: /화면 표시/ }).click();
  const disp = page.getByRole("dialog", { name: "화면 표시 설정" });
  const box = disp.getByRole("checkbox", { name: /^바람/ });
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(box).toBeChecked();
  // 로터 흐름 단면도 켠다: 로터가 돌기 전에는 비어 있다
  await disp.getByRole("checkbox", { name: /로터 흐름/ }).check();
  const flow = page.getByRole("figure", { name: "로터 흐름 단면" });
  await expect(flow).toContainText("로터가 멈춰 있습니다");
  await disp.getByRole("button", { name: "닫기" }).click();
  // 띄워서 하강풍도 보이게
  await page.keyboard.press("KeyE");
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(2500);
  await page.keyboard.up("KeyW");
  await page.waitForTimeout(1000);
  // 떠 있으면 추력이 무게와 비슷하다(시뮬레이터 추력 값이 화면까지 온다)
  await expect
    .poll(async () => Number((await flow.textContent())?.match(/추력\/무게 (\d+)%/)?.[1] ?? 0))
    .toBeGreaterThan(80);
  if (process.env.WIND_SHOT) await page.screenshot({ path: process.env.WIND_SHOT });
  // 다시 열어도 켜져 있다(브라우저에 저장)
  await page.reload();
  await page.getByRole("button", { name: /화면 표시/ }).click();
  await expect(
    page.getByRole("dialog", { name: "화면 표시 설정" }).getByRole("checkbox", { name: /^바람/ }),
  ).toBeChecked();
});

test("로터 흐름 창은 안내 창·툴바·짐벌 화면과 겹치지 않는다", async ({ page, errors }) => {
  void errors;
  test.slow();
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.display", JSON.stringify({ flow: true })));
  await open(page);
  // 느린 CI에서는 부를 때마다 몇 초씩 걸리므로 자리를 한 번에 잰다
  const apartFrom = async (others: string[]) => {
    for (const o of others) await expect(page.locator(o)).toBeVisible();
    const [f, ...rest] = await page.evaluate(
      (sel) =>
        sel.map((q) => {
          const r = document.querySelector(q)!.getBoundingClientRect();
          return { x: r.left, y: r.top, right: r.right, bottom: r.bottom };
        }),
      [".flow-panel", ...others],
    );
    rest.forEach((o, i) => {
      const apart = f.x >= o.right || o.x >= f.right || f.y >= o.bottom || o.y >= f.bottom;
      expect(apart, `${others[i]} ${JSON.stringify([f, o])}`).toBe(true);
    });
  };
  await apartFrom([".panel.controls", ".panel.hud"]);
  // 가이드 비행 안내 창
  await page.getByRole("button", { name: "🧑‍🏫 가이드 비행" }).click();
  await page.getByRole("dialog", { name: "가이드 비행 시작" }).getByRole("button", { name: "시작" }).click();
  const coach = page.getByRole("region", { name: "가이드 비행" });
  await apartFrom([".coach", ".panel.controls"]);
  await coach.getByRole("button", { name: "그만" }).click();
  // 수색: 상태줄과 짐벌 화면
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  const dlg = page.getByRole("dialog", { name: "교육 과정 고르기" });
  await dlg
    .getByRole("button", { name: /수색.* 시작/ })
    .first()
    .click();
  await expect(page.locator(".search-bar")).toBeVisible({ timeout: 20_000 });
  await apartFrom([".search-bar", ".gimbal-frame", ".panel.controls"]);
});
