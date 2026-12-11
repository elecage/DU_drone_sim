// 송도 센트럴파크(실제 지형 바탕, OpenStreetMap) 정찰 지도: 임무 생성 검사(브라우저 없이)와
// 지역 고르기 → 출처 표시 → 데모 비행이 잠시 문제없이 도는지(브라우저)
import { test, expect, open } from "./fixtures";
import { generateSongdo, SONGDO_FILE } from "../src/scenario/songdoGen";
import { RealIndex, pointInPolygon, segPolygonDist, type XY } from "../src/scenario/realMap";
import type { ReconMap } from "../src/scene/reconfield";
import reconBase from "../../maps/recon-site.json" with { type: "json" };

const BASE = reconBase as unknown as ReconMap;

test("송도 임무: 경로점은 건물 밖·옥상보다 높고, 상황은 차도·보도·광장·공원 길에만, 이착륙장은 빈 땅", () => {
  const idx = new RealIndex(SONGDO_FILE);
  for (const seed of [1, 7, 23, 41, 99, 1234]) {
    const m = generateSongdo(BASE, seed);
    const fps = m.footprints ?? [];
    expect(fps.length).toBeGreaterThan(200);
    const inFp = (p: XY) => fps.some((f) => pointInPolygon(p, f.pts));
    // 이착륙장·조종자: 건물 밖, 차도 밖
    expect(inFp(m.start)).toBe(false);
    expect(inFp(m.pilot)).toBe(false);
    expect(idx.roadAt(m.start, 1)).toBe(-1);
    // 경로점: 건물 밖, 들어가는 길 양옆 15m 안 옥상보다 10m 넘게 높다
    let prev: XY = m.start;
    for (const w of m.waypoints) {
      expect(inFp([w[0], w[1]])).toBe(false);
      const top = Math.max(0, ...fps.filter((f) => segPolygonDist(prev, [w[0], w[1]], f.pts) < 15).map((f) => f.h));
      expect(top + 10).toBeLessThanOrEqual(w[2]);
      prev = [w[0], w[1]];
    }
    expect(m.waypoint_names?.length).toBe(m.waypoints.length);
    // 상황 3~5개, 저마다 실제 차도·보도·광장·공원 길 위(건물 안이나 물속이 아님). 옥상 상황은 그 건물 위
    expect(m.pois.length).toBeGreaterThanOrEqual(3);
    expect(m.pois.length).toBeLessThanOrEqual(5);
    for (const p of m.pois) {
      const at = (p.path?.[0] ?? p.pos) as XY;
      if (p.id === "rooftop") {
        expect(inFp(at)).toBe(true);
        continue;
      }
      expect(inFp(at), `${p.id} ${at}`).toBe(false);
      const onStreet = idx.roadAt(at, 6) >= 0;
      const onWalk = idx.onPath(at, 6) || idx.inKind("plaza", at, 6);
      expect(onStreet || onWalk, `${p.id} ${at} 길 위`).toBe(true);
      expect(idx.inKind("water", at) && !idx.inKind("island", at), `${p.id} 물속`).toBe(false);
    }
    // 사람·차는 건물 안에 서지 않는다(옥상 위 사람·담 위 사람 빼고)
    for (const q of m.city.persons) if (!q.z) expect(inFp([q.x, q.y]), `사람 ${q.x},${q.y}`).toBe(false);
    for (const v of m.vehicles) if (!v.chase) expect(inFp([v.x, v.y]), `차 ${v.x},${v.y}`).toBe(false);
    // 같은 seed면 같은 임무
    expect(JSON.stringify(generateSongdo(BASE, seed).pois)).toBe(JSON.stringify(m.pois));
  }
  // 회차가 꼭 넣을 상황(도주 차량)도 만든다
  const chase = generateSongdo(BASE, 5, { must: ["pursuit"] });
  const pur = chase.pois.find((p) => p.id === "pursuit");
  expect(pur?.path?.length).toBe(4);
});

test("송도 센트럴파크 지도를 고르면 출처가 보이고, 데모 비행이 잠시 문제없이 난다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(420_000);
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.recon.district", "songdo"));
  const logs: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") logs.push(m.text());
  });
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("순찰 경로점 1/8", { timeout: 60_000 });
  await expect(page.getByRole("button", { name: /송도 센트럴파크\(실제 지형 바탕\)/ })).toBeVisible();
  await expect(page.getByLabel("지도 출처")).toContainText("지도 자료 © OpenStreetMap 기여자");
  // 지역을 한 바퀴 돌리면 격자 시가지로 돌아가고(출처 표시 사라짐), 다시 송도로
  const picker = page.getByRole("button", { name: /🏙/ });
  await picker.click();
  await expect(page.getByLabel("지도 출처")).toHaveCount(0);
  for (let k = 0; k < 5; k++) await picker.click();
  await expect(page.getByLabel("지도 출처")).toBeVisible();
  // 데모 비행: 공원 광장에서 순찰 높이(30m)까지 올라 첫 경로점(호수 다리)으로 길을 훑으며 가고, 추락하지 않는다
  await page.getByRole("button", { name: "▶ 데모 비행" }).click();
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("비행 중", { timeout: 60_000 });
  await expect(page.locator(".demo-banner")).toContainText("센트럴파크 호수 다리", { timeout: 120_000 });
  await expect
    .poll(async () => Number(/고도\(스키드\) ([\d.]+)/.exec((await hud.textContent()) ?? "")?.[1] ?? 0), {
      timeout: 30_000,
    })
    .toBeGreaterThan(25);
  await page.waitForTimeout(5000);
  await expect(hud).not.toContainText("추락");
  await expect(hud).toContainText("비행 중");
  await page.getByRole("button", { name: "■ 데모 중지" }).first().click();
  expect(logs.filter((l) => !/favicon|404/.test(l))).toEqual([]);
});
