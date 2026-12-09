// 코스 방향(삼각비행 시작 쪽·원주비행 방향·비상착륙장): 설정, 데모 안내, 모의 평가 지시·채점 결과, 리플레이
import { test, expect, open, said, takeOff } from "./fixtures";

const setMirrored = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: "🧭 코스 방향" }).click();
  const panel = page.getByRole("dialog", { name: "코스 방향" });
  await panel.getByRole("radio", { name: /오른쪽\(D\)부터/ }).check();
  await panel.getByRole("radio", { name: /반시계 방향/ }).check();
  await panel.getByRole("radio", { name: /왼쪽 비상착륙장/ }).check();
  await panel.getByRole("radio", { name: /왼쪽\(B지점/ }).check();
  await panel.getByRole("button", { name: "닫기" }).click();
};

test("코스 방향을 고르면 기억되고, 데모 비행이 그 방향을 알려 준다", async ({ page, errors }) => {
  void errors;
  test.slow(); // 데모 시작 전 기체 점검·안내를 거친다
  await open(page);
  await setMirrored(page);
  await page.reload();
  await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 30_000 });
  await page.getByRole("button", { name: "🧭 코스 방향" }).click();
  const panel = page.getByRole("dialog", { name: "코스 방향" });
  await expect(panel.getByRole("radio", { name: /오른쪽\(D\)부터/ })).toBeChecked();
  await expect(panel.getByRole("radio", { name: /반시계 방향/ })).toBeChecked();
  await expect(panel.getByRole("radio", { name: /왼쪽 비상착륙장/ })).toBeChecked();
  await expect(panel.getByRole("radio", { name: /왼쪽\(B지점/ })).toBeChecked();
  await panel.getByRole("button", { name: "닫기" }).click();

  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "▶ 데모 비행" }).click();
  // 기체 점검은 건너뛰고 안내를 듣는다
  await page
    .getByRole("dialog", { name: "비행 전 기체 점검" })
    .getByRole("button", { name: "점검 건너뛰고 비행 ▶" })
    .click();
  await expect
    .poll(async () => (await said(page)).join(" "), { timeout: 15_000 })
    .toContain(
      "삼각비행은 오른쪽부터, 원주비행은 반시계 방향, 비상착륙은 왼쪽 비상착륙장, 측풍접근은 왼쪽 B지점입니다.",
    );
  await expect(page.locator(".demo-banner")).toContainText("삼각 D부터 · 원주 반시계 · 비상 좌", { timeout: 30_000 });
  // 데모 중에는 바꿀 수 없다
  await page.getByRole("button", { name: "🧭 코스 방향" }).click();
  await expect(page.getByRole("dialog", { name: "코스 방향" })).toContainText("데모 비행 중에는 바꿀 수 없습니다");
  await page.getByRole("button", { name: "■ 데모 중지" }).click();
});

test("모의 평가는 시작할 때 코스 방향을 알려 주고, 채점 결과에 남는다. 리플레이는 그 방향으로", async ({
  page,
  errors,
}) => {
  void errors;
  test.slow();
  await open(page);
  await setMirrored(page);
  const voice = page.getByRole("button", { name: /음성 끔/ });
  if (await voice.count()) await voice.click();
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  const dlg = page.getByRole("dialog", { name: "모의 평가 시작" });
  await expect(dlg.getByRole("radio", { name: /무작위/ })).toBeChecked();
  await dlg.getByRole("radio", { name: /지금 설정대로/ }).check();
  await dlg.getByRole("button", { name: "시작" }).click();
  await expect.poll(async () => (await said(page)).join(" ")).toContain("삼각비행은 오른쪽부터");
  await expect(page.locator(".panel.top .state-chip.variant")).toContainText("삼각 D부터 · 원주 반시계 · 비상 좌");
  await page.getByRole("dialog", { name: "비행 전 기체 점검" }).getByRole("button", { name: "닫기" }).click();
  await takeOff(page);
  await page.getByRole("button", { name: "■ 평가 종료" }).click();
  const result = page.locator(".panel.result");
  await expect(result).toContainText("모의 평가 결과", { timeout: 15_000 });
  await expect(result).toContainText(
    "🧭 코스: 삼각비행 오른쪽(D)부터 · 원주비행 반시계 방향(D → C → B) · 비상착륙 왼쪽 비상착륙장",
  );
  // 평가가 끝나면 상태 줄의 지시는 사라진다
  await expect(page.locator(".panel.top .state-chip.variant")).toHaveCount(0);

  // 연습 방향을 기본으로 바꾼 뒤 방금 평가를 리플레이하면 그 평가의 방향으로 맞춘다
  await page.getByRole("button", { name: "🧭 코스 방향" }).click();
  const panel = page.getByRole("dialog", { name: "코스 방향" });
  await panel.getByRole("radio", { name: /왼쪽\(B\)부터/ }).check();
  await panel.getByRole("button", { name: "닫기" }).click();
  await result.getByRole("button", { name: "▶ 리플레이" }).click();
  await expect(page.locator(".toast")).toContainText("이 기록의 코스 방향으로 바꿨습니다");
  await expect(page.locator(".replay-bar")).toBeVisible();
});

test("모의 평가를 무작위로 시작해도 상태 줄에 시험관 지시가 보인다", async ({ page, errors }) => {
  void errors;
  await open(page);
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  await expect(page.locator(".panel.top .state-chip.variant")).toContainText(
    /삼각 [BD]부터 · 원주 (반시계|시계) · 비상 [좌우]/,
  );
});

test("모의 평가를 무작위로 시작하면 측풍접근은 바람이 불어오는 쪽으로 정한다", async ({ page, errors }) => {
  void errors;
  await open(page);
  // 왼쪽에서 부는 바람
  await page.getByRole("button", { name: /바람 없음/ }).click();
  const wp = page.locator(".wind-panel");
  await wp.locator("input[type=range]").first().fill("3");
  await wp.locator("input[type=range]").nth(1).fill("270"); // 왼쪽에서 불어옴
  await page.keyboard.press("Escape");
  // 연습 설정이 오른쪽이면 코스 방향 창에서 바람 쪽을 알려 준다
  await page.getByRole("button", { name: "🧭 코스 방향" }).click();
  await expect(page.getByRole("dialog", { name: "코스 방향" })).toContainText("지금 바람은 왼쪽에서 붑니다");
  await page.getByRole("dialog", { name: "코스 방향" }).getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "📝 모의 평가" }).click();
  await page.getByRole("dialog", { name: "모의 평가 시작" }).getByRole("button", { name: "시작" }).click();
  await expect(page.locator(".panel.top .state-chip.variant")).toContainText("측풍 B");
});

test("회차 연습도 코스 방향을 따른다: 원주비행 반시계·측풍접근 왼쪽·비상착륙장 왼쪽", async ({ page, errors }) => {
  void errors;
  test.slow(); // 회차 세 개를 열고 연습을 두 번 시작한다(CI에서 1분을 넘길 수 있다)
  await open(page);
  await setMirrored(page);
  const cur = page.getByRole("dialog", { name: "회차별 과정" });

  // 10회차 원주비행: 기수 오른쪽, D → C → B
  await page.getByText("📚 회차별 과정").click();
  await cur.getByRole("button", { name: /10회 원주비행/ }).click();
  await expect(cur).toContainText("🧭 코스 방향을 따릅니다");
  await expect(cur).toContainText("기수를 오른쪽으로 돌린 뒤");
  await expect(cur).toContainText("반시계 방향으로 원을 돕니다");
  await cur.getByRole("button", { name: "✈ 단계별 연습 시작" }).click();
  const coach = page.locator(".panel.coach");
  await expect(coach).toContainText("기수를 오른쪽 90도로 돌리고");

  // 13회차 측풍접근: B지점으로, 바람도 왼쪽에서
  await page.getByText("📚 회차별 과정").click();
  await cur.getByRole("button", { name: /13회 측풍접근/ }).click();
  await expect(cur).toContainText("바람이 불어오는 쪽(왼쪽)");
  await cur.getByRole("button", { name: "✈ 단계별 연습 시작" }).click();
  // 첫 단계: 자세모드에서 GPS 모드로 되돌린다(실기시험 측풍접근은 GPS 모드)
  await expect(coach).toContainText("GPS 모드로 바꾸세요");
  await page.keyboard.press("KeyG");
  await expect(coach).toContainText("B지점으로 이동하세요");
  await expect(page.locator(".panel.top .state-chip.wind")).toHaveAttribute("title", /왼쪽에서/, { timeout: 10_000 });

  // 12회차 정상접근: 왼쪽 비상착륙장에서 시작
  await page.getByText("📚 회차별 과정").click();
  await cur.getByRole("button", { name: /12회 정상접근/ }).click();
  await expect(cur).toContainText("시작 왼쪽 비상착륙장");
});
