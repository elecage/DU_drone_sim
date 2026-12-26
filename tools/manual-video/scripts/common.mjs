/** 접을 수 있는 창을 치워 비행 화면을 넓게: 위쪽 메뉴, 상태 정보, 조작 안내 줄 */
export async function tidy(v, { help = true, hud = true, map = false } = {}) {
  const p = v.page;
  const hide = v.btn("메뉴 숨기기", true);
  if (await hide.count()) await hide.click();
  if (hud) {
    const b = p.locator(".panel.hud button").first();
    if ((await b.count()) && (await b.innerText()).includes("▼"))
      await b.click();
  }
  if (help) {
    const b = p.locator(".panel.help button").first();
    if ((await b.count()) && (await b.isVisible())) await b.click();
  }
  if (map) {
    const b = v.btn("미니맵 닫기", true);
    if (await b.count()) await b.click();
  }
}

/** 접은 메뉴를 다시 편다 */
export async function menu(v) {
  const b = v.btn("메뉴 펼치기", true);
  if (await b.count()) await b.first().click();
  await v.wait(0.3);
}

/** 회차별 과정에서 회차를 골라 데모를 켠다(영상에 보이게) */
export async function demo(v, title) {
  await v.week(title);
  await v.click(
    v.page.locator(".cur-actions button", { hasText: "데모 보기" }),
  );
}

export const banner = (v) => v.page.locator(".panel.demo-banner");
export const hud = (v) => v.text(".panel.hud");

/** 공통 마무리: 회차별 과정으로 이어서 연습 */
export async function outro(v, text) {
  await menu(v);
  await v.click(v.btn("📚 회차별 과정"));
  await v.say(text);
  await v.say(
    "데모를 먼저 보고, 단계별 연습을 눌러 차례로 따라 해 보세요.",
    () => v.ring(v.page.locator(".cur-actions")),
  );
  await v.ring(null);
}
