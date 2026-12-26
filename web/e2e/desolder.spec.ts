// 드론 만들기 › 작업 돌아가기와 납 제거. 무거운 조립 시험이 한 조각(shard)에 몰리지 않게 파일을 나눴다
import { test, expect, open, still } from "./fixtures";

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
  await expect(dlg.locator(".builder-status")).toContainText("비행할 수 있습니다", { timeout: 30_000 });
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
   * 꾹 누르는 버튼을, 버튼에 보이는 값(예: "… 2.1초", "… 95%")이 min에 닿을 때까지 누른다.
   * 시간을 정해 누르면 느린 CI 러너에서 덜 데워지고, 테스트 쪽에서 글자를 되풀이해 읽으면 늦게 떼어 넘친다.
   * 그래서 브라우저 안에서 화면이 바뀔 때마다 값을 보고, 닿자마자 뗀다.
   */
  const holdUntil = async (name: RegExp, min: number) => {
    const btn = wb.getByRole("button", { name });
    const b = (await still(btn))!;
    const el = await btn.elementHandle();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForFunction(
      ([e, m]) => Number(/([\d.]+)\s*(초|%)/.exec((e as HTMLElement).textContent ?? "")?.[1] ?? 0) >= (m as number),
      [el, min] as const,
      { polling: "raf", timeout: 30_000 },
    );
    await page.mouse.up();
  };
  // 이음 A·B·C: 플럭스 → 솔더 윅 → 윅 위에 인두(약 2초면 녹고, 3.5초쯤이면 다 빨림) → 떼기
  for (const j of ["A", "B", "C"]) {
    await expect(wb.getByText(new RegExp(`납 제거: ${j}`))).toBeVisible();
    await tools.getByRole("button", { name: "플럭스" }).click();
    await wb.getByRole("button", { name: /플럭스 바르기/ }).click();
    await tools.getByRole("button", { name: "솔더 윅(납 제거)" }).click();
    await holdUntil(/윅 위에 인두 대고 데우기/, 3.6);
    await expect(wb.getByText(/너무 오래·뜨겁게/)).toHaveCount(0);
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
    await holdUntil(/^🔥 인두 대고 데우기/, 2.3);
    await holdUntil(/납 넣기/, 80);
    // 떼기 전 이음 상태: 알맞게 퍼짐(덜 데움·넘침·들뜸이면 여기서 무엇이 틀렸는지 보인다)
    await expect(wb.getByText("납이 패드와 선을 감싸며 퍼졌습니다 — 인두를 뗄 때입니다")).toBeVisible();
    await wb.getByRole("button", { name: "인두 떼기" }).click();
  }
  await expect(status).toContainText("부품이나 공구를 끌어다");
  await expect(wb.locator(".wb-steps")).toContainText("✓ 모터 1 선 3가닥");
  await expect(wb.locator(".builder-head")).toContainText("실수 0");
});
