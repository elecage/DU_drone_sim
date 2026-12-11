// 정찰 데모 측정(수동 실행용, CI 제외: 이름이 *.spec.ts가 아니다).
// 고정 seed 시가지에서 회차 데모(3회차·8회차·11회차 야간)를 끝까지 날리고, 데모 조종사가 착륙 뒤 콘솔에 남긴
// 한 줄 기록([recon-demo] …)을 받아 회차·seed·시가지·찾음/일어남·분·남은 배터리·오보·보류 이유·합격을 한 줄씩 찍는다.
// 실행 예(따로 만든 로컬 설정, testMatch: /\.measure\.ts$/):
//   npx playwright test -c pw.measure.local.ts --workers 3 --reporter=line
// 돌릴 조합은 RECON_RUNS="3:downtown:11,8:residential:23"처럼 바꿀 수 있다(회차:시가지:seed).
import { test, expect, open } from "../fixtures";

const WEEK_BUTTON: Record<string, string> = {
  "3": "짐벌로 상황 찾기",
  "8": "평가: 정찰 임무 완수",
  "11": "야간 열화상 정찰",
};
const DEFAULT_RUNS =
  "3:downtown:11,3:residential:23,8:downtown:11,8:downtown:37,8:residential:23,8:residential:41,11:downtown:37";
const runs = (process.env.RECON_RUNS ?? DEFAULT_RUNS).split(",").map((r) => {
  const [week, layout, seed] = r.split(":");
  return { week, layout, seed: Number(seed) };
});

for (const { week, layout, seed } of runs) {
  test(`정찰 데모 측정 ${week}회차 ${layout} seed ${seed}`, async ({ page, errors }) => {
    void errors;
    test.setTimeout(35 * 60_000);
    await page.addInitScript(
      ([s, l]) => {
        localStorage.setItem("du-drone-sim.recon.random", "0");
        localStorage.setItem("du-drone-sim.recon.fixed-seed", String(s));
        localStorage.setItem("du-drone-sim.recon.district", l);
      },
      [seed, layout] as const,
    );
    let line: string | null = null;
    page.on("console", (m) => {
      const t = m.text();
      if (t.startsWith("[recon-demo]")) line = t.slice("[recon-demo]".length).trim();
    });
    const t0 = Date.now();
    await open(page);
    await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
    await page
      .getByRole("dialog", { name: "교육 과정 고르기" })
      .getByRole("button", { name: "정찰·감시 시작" })
      .click();
    await expect(page.getByLabel("정찰 상태")).toContainText("발견 0건", { timeout: 20_000 });
    await page.getByRole("button", { name: "📚 회차별 과정" }).click();
    await page.locator(".cur-weeks button", { hasText: WEEK_BUTTON[week] }).click();
    await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
    // 데모가 끝나면(착륙 디브리핑 또는 충돌) 기록이 남는다
    await expect
      .poll(() => line ?? (page.isClosed() ? "closed" : null), { timeout: 33 * 60_000, intervals: [5000] })
      .not.toBeNull();
    const r = JSON.parse(line ?? "{}") as Record<string, unknown>;
    const holds = (r.holds as string[] | undefined)?.join("; ") || "-";
    console.log(
      `RECON-MEASURE week=${week} seed=${seed} layout=${layout} found=${r.found}/${r.happened} wp=${r.waypoints} ` +
        `min=${r.minutes} battery=${r.battery}% false=${r.falseReports} landed=${r.landed} below=${r.belowReserve} ` +
        `pass=${r.pass} holds=[${holds}] wall=${Math.round((Date.now() - t0) / 60000)}m`,
    );
  });
}
