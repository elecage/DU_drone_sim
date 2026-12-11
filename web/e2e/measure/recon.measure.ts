// 정찰 데모 측정(수동 실행용, CI 제외: 이름이 *.spec.ts가 아니다).
// 고정 seed로 데모를 끝까지 날리고, 데모 조종사가 착륙 뒤 콘솔에 남긴 한 줄 기록([recon-demo] …)을 받아
// 찾음/일어남·합격·분·남은 배터리·오보·보류·최고 높이·틱 간격·상황마다 결과(자리 종류·놓친 까닭·처음 본 때 하던 일)를 찍는다.
// 실행 예(따로 만든 로컬 설정, testMatch: /\.measure\.ts$/, 실시간이라 한 판에 약 15분):
//   RECON_RUNS="free:songdo-west:7,free:songdo-east:7" RECON_STRATEGY=old npx playwright test -c pw.measure.local.ts --workers 3 --reporter=line
// 돌릴 조합(쉼표로):
//   회차:시가지:seed   — 회차 데모(3·8·11회차, 늘 격자 시가지)
//   free:지역:seed      — 자유 연습 ▶ 데모 비행(지역 = downtown·residential·industrial·oldtown·songdo-west·songdo-east)
// RECON_STRATEGY = old | new | 일부만 바꾼 JSON(예: {"weave":false}) — 같은 빌드로 옛/새 전략을 견준다(reconPilot.ts strategyFrom).
//   조합마다 따로 정하려면 네 번째 칸에: "free:songdo-west:7:old,free:songdo-west:7:new"(JSON은 쉼표 때문에 RECON_STRATEGY로만)
// RECON_OUT = 파일 경로면 기록 한 줄(JSON)을 그 파일에 덧붙인다(전/후 비교 표를 만들 때).
import { appendFileSync } from "node:fs";
import { test, expect, open } from "../fixtures";

const WEEK_BUTTON: Record<string, string> = {
  "3": "짐벌로 상황 찾기",
  "8": "평가: 정찰 임무 완수",
  "11": "야간 열화상 정찰",
};
const DEFAULT_RUNS =
  "3:downtown:11,3:residential:23,8:downtown:11,8:downtown:37,8:residential:23,8:residential:41,11:downtown:37";
const runs = (process.env.RECON_RUNS ?? DEFAULT_RUNS).split(",").map((r) => {
  const [week, layout, seed, strategy] = r.split(":");
  return { week, layout, seed: Number(seed), strategy: strategy || process.env.RECON_STRATEGY || "new" };
});

for (const { week, layout, seed, strategy } of runs) {
  test(`정찰 데모 측정 ${week} ${layout} seed ${seed} 전략 ${strategy}`, async ({ page, errors }) => {
    void errors;
    test.setTimeout(35 * 60_000);
    await page.addInitScript(
      ([s, l, g]) => {
        localStorage.setItem("du-drone-sim.recon.random", "0");
        localStorage.setItem("du-drone-sim.recon.fixed-seed", String(s));
        localStorage.setItem("du-drone-sim.recon.district", l);
        localStorage.setItem("du-drone-sim.recon.strategy", g);
      },
      [seed, layout, strategy] as const,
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
    await expect(page.getByLabel("정찰 상태")).toContainText("발견 0건", { timeout: 60_000 });
    if (week === "free") {
      // 자유 연습: 고른 지역·고정 seed 임무 그대로 ▶ 데모 비행
      await page.getByRole("button", { name: "▶ 데모 비행" }).click();
    } else {
      await page.getByRole("button", { name: "📚 회차별 과정" }).click();
      await page.locator(".cur-weeks button", { hasText: WEEK_BUTTON[week] }).click();
      await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
    }
    // 데모가 끝나면(착륙 디브리핑 또는 충돌) 기록이 남는다
    await expect
      .poll(() => line ?? (page.isClosed() ? "closed" : null), { timeout: 33 * 60_000, intervals: [5000] })
      .not.toBeNull();
    const r = JSON.parse(line ?? "{}") as Record<string, unknown> & {
      incidents?: { id: string; place: string; found: boolean; cause: string; during: string }[];
    };
    if (process.env.RECON_OUT)
      appendFileSync(process.env.RECON_OUT, JSON.stringify({ week, layout, seed, strategy, ...r }) + "\n");
    const holds = (r.holds as string[] | undefined)?.join("; ") || "-";
    const inc = (r.incidents ?? [])
      .map((i) => `${i.id}@${i.place}:${i.found ? `찾음(${i.during})` : `놓침${i.cause}`}`)
      .join(" ");
    console.log(
      `RECON-MEASURE week=${week} seed=${seed} layout=${layout} strategy=${r.strategy} found=${r.found}/${r.happened} wp=${r.waypoints} ` +
        `min=${r.minutes} battery=${r.battery}% false=${r.falseReports} landed=${r.landed} below=${r.belowReserve} ` +
        `pass=${r.pass} maxAlt=${r.maxAlt} tick=${r.tickMed}/${r.tickP90}s holds=[${holds}] inc=[${inc}] ` +
        `wall=${Math.round((Date.now() - t0) / 60000)}m`,
    );
  });
}
