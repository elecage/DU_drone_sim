// 수동 측정(CI에 넣지 않음: 이름이 *.spec.ts가 아니다): 점검 데모 조종사를 정해진 결함 배치(seed)로 돌려
// 한 번에 한 줄씩 결과를 찍는다 — 현장, 회차, seed, 찾음/6, 분, 배터리 교체, 오보, 보류 까닭, 추락.
// 시뮬레이터가 실제 시간으로 돌아 한 번에 10~30분 걸린다. 실행 예(빌드 뒤, 커밋하지 않는 설정 파일로):
//   pw.measure.local.ts: import base from "./pw.app.config"; export default { ...base, testMatch: /\.measure\.ts$/, workers: 3 };
//   MEASURE_OUT=/tmp/measure.log VERBOSE=1 npx playwright test -c pw.measure.local.ts --reporter=line
//   (VERBOSE=1: 보류·다시 확인 기록도 찍는다)
// seed는 주소의 ?inspectSeed=숫자 로 고정한다(App.tsx inspectSeedOr). INSPECT_SEEDS=1,2,3 으로 바꿀 수 있다.
import { appendFileSync } from "node:fs";
import { test, expect } from "../fixtures";

/** MEASURE_OUT=파일 이면 결과·기록 줄을 그 파일에도 바로 덧붙인다(오래 도는 측정이 중간에 끊겨도 남게) */
const out = (line: string) => {
  console.log(line);
  if (process.env.MEASURE_OUT) appendFileSync(process.env.MEASURE_OUT, line + "\n");
};

const SEEDS = (process.env.INSPECT_SEEDS ?? "101,202,303").split(",").map(Number);
const RUNS = [
  { site: "거더교", week: "평가: 교량 전체 점검", w: 8 },
  { site: "사장교", week: "평가: 교량 전체 점검", w: 8 },
  { site: "거더교", week: "교량 하부와 GPS 음영", w: 5 },
];

for (const r of RUNS)
  for (const seed of SEEDS)
    test(`점검 데모 측정: ${r.site} ${r.w}회차 seed ${seed}`, async ({ page, errors }) => {
      void errors;
      test.setTimeout(35 * 60_000);
      const t0 = Date.now();
      let summary: Record<string, unknown> | null = null;
      page.on("console", (m) => {
        const t = m.text();
        if (!t.startsWith("[inspect-demo]")) return;
        if (process.env.VERBOSE) out(`  ${r.site} w${r.w} seed ${seed} ${((Date.now() - t0) / 1000).toFixed(0)}s ${t}`);
        if (t.includes(" summary ")) summary = JSON.parse(t.slice(t.indexOf("{")));
      });
      await page.goto(`/?inspectSeed=${seed}`);
      await expect(page.locator(".panel.hud")).toContainText("시동 꺼짐", { timeout: 30_000 });
      await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
      await page
        .getByRole("dialog", { name: "교육 과정 고르기" })
        .getByRole("button", { name: "시설물 점검 시작" })
        .click();
      const bar = page.getByLabel("점검 상태");
      await expect(bar).toContainText("찾음 0/", { timeout: 20_000 });
      await page.getByRole("button", { name: /🏗 / }).click();
      await page
        .getByRole("dialog", { name: "점검 현장 고르기" })
        .locator(".fpv-course", { hasText: r.site })
        .getByRole("button", { name: "이 현장으로" })
        .click();
      await expect(bar).toContainText(r.site, { timeout: 20_000 });
      await page.getByRole("button", { name: "📚 회차별 과정" }).click();
      await page.locator(".cur-weeks button", { hasText: r.week }).click();
      await page.locator(".cur-actions button", { hasText: "데모 보기" }).click();
      await expect.poll(() => summary, { timeout: 32 * 60_000, intervals: [5_000] }).not.toBeNull();
      const s = summary as unknown as {
        found: number;
        total: number;
        elapsed: number;
        swaps: number;
        falseReports: number;
        holds: string[];
        rechecks: number;
        recheckOk: number;
        crashed: boolean;
      };
      out(
        `MEASURE site=${r.site} week=${r.w} seed=${seed} found=${s.found}/${s.total} ` +
          `min=${(s.elapsed / 60).toFixed(1)} wall=${((Date.now() - t0) / 60_000).toFixed(1)} swaps=${s.swaps} ` +
          `false=${s.falseReports} rechecks=${s.recheckOk}/${s.rechecks} holds=[${s.holds.join("; ")}] crash=${s.crashed}`,
      );
    });
