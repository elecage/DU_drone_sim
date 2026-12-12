// 송도 센트럴파크(실제 지형 바탕, OpenStreetMap) 정찰 지도: 순찰 시나리오 둘(서쪽·동쪽)의 임무 생성 검사(브라우저 없이)와
// 지역 고르기 → 출처 표시 → 데모 비행이 잠시 문제없이 도는지(브라우저)
import { test, expect, open } from "./fixtures";
import { generateSongdo, songdoHotspots, songdoPlaceKind, SONGDO_AREAS, SONGDO_FILE } from "../src/scenario/songdoGen";
import { RealIndex, pointInPolygon, segPolygonDist, type XY } from "../src/scenario/realMap";
import type { ReconMap } from "../src/scene/reconfield";
import reconBase from "../../maps/recon-site.json" with { type: "json" };

const BASE = reconBase as unknown as ReconMap;

test("송도 임무(서쪽·동쪽): 순찰 선은 건물 밖·옥상보다 높고, 상황은 차도·보도·광장·공원 길·건물 앞에만, 이착륙장은 빈 땅", () => {
  const idx = new RealIndex(SONGDO_FILE);
  for (const area of SONGDO_AREAS) {
    const places: Record<string, number> = {};
    for (const seed of [1, 7, 23, 41, 99, 1234]) {
      const m = generateSongdo(BASE, seed, { area });
      const fps = m.footprints ?? [];
      expect(fps.length).toBeGreaterThan(200);
      const inFp = (p: XY) => fps.some((f) => pointInPolygon(p, f.pts));
      // 이착륙장·조종자: 건물 밖, 차도 밖
      expect(inFp(m.start)).toBe(false);
      expect(inFp(m.pilot)).toBe(false);
      expect(idx.roadAt(m.start, 1)).toBe(-1);
      // 순찰 선: 경로점은 건물 밖, 구간마다 양옆 15m 안 옥상보다 10m 넘게 높게 난다(경로점 높이 30m 그대로 —
      // 경유점은 낮은 지붕(20m 이하) 위를 지나기도 한다)
      expect(m.route?.length).toBeGreaterThan(m.waypoints.length);
      let prev: XY = m.start;
      for (const n of [...(m.route ?? []), { at: m.start, wp: undefined }]) {
        if (n.wp !== undefined) expect(inFp(n.at), `${area} ${n.at}`).toBe(false);
        const top = Math.max(0, ...fps.filter((f) => segPolygonDist(prev, n.at, f.pts) < 15).map((f) => f.h));
        expect(top + 10, `${area} ${prev}→${n.at}`).toBeLessThanOrEqual(30);
        prev = n.at;
      }
      expect(m.route!.filter((n) => n.wp !== undefined).map((n) => n.wp)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      expect(m.waypoint_names?.length).toBe(m.waypoints.length);
      // 상황 3~5개, 저마다 실제 차도·보도·광장·공원 길·건물 앞마당 위(건물 안이나 물속이 아님). 옥상 상황은 그 건물 위
      expect(m.pois.length).toBeGreaterThanOrEqual(3);
      expect(m.pois.length).toBeLessThanOrEqual(5);
      for (const p of m.pois) {
        const at = (p.path?.[0] ?? p.pos) as XY;
        places[p.path ? "moving" : songdoPlaceKind(area, at)] =
          1 + (places[p.path ? "moving" : songdoPlaceKind(area, at)] ?? 0);
        if (p.id === "rooftop") {
          expect(inFp(at)).toBe(true);
          continue;
        }
        expect(inFp(at), `${p.id} ${at}`).toBe(false);
        const onStreet = idx.roadAt(at, 6) >= 0;
        const onWalk = idx.onPath(at, 6) || idx.inKind("plaza", at, 6) || idx.inKind("parking", at, 2);
        const front = songdoPlaceKind(area, at) === "front" || songdoPlaceKind(area, at) === "hot";
        expect(onStreet || onWalk || front, `${p.id} ${at} 길 위`).toBe(true);
        expect(idx.inKind("water", at) && !idx.inKind("island", at), `${p.id} 물속`).toBe(false);
      }
      // 사람·차는 건물 안에 서지 않는다(옥상 위 사람·담 위 사람 빼고)
      for (const q of m.city.persons) if (!q.z) expect(inFp([q.x, q.y]), `사람 ${q.x},${q.y}`).toBe(false);
      for (const v of m.vehicles) if (!v.chase) expect(inFp([v.x, v.y]), `차 ${v.x},${v.y}`).toBe(false);
      // 같은 seed면 같은 임무, 서쪽과 동쪽은 다른 임무
      expect(JSON.stringify(generateSongdo(BASE, seed, { area }).pois)).toBe(JSON.stringify(m.pois));
    }
    // 상황의 40% 넘게는 순찰 선 띠(보도·공원 길·차로)에: 중점 지점·건물 앞에만 몰리면 시험이 너무 쉽다
    const n = Object.values(places).reduce((a, b) => a + b, 0);
    expect(((places.band ?? 0) + (places.moving ?? 0)) / n, JSON.stringify(places)).toBeGreaterThan(0.4);
  }
  expect(JSON.stringify(generateSongdo(BASE, 7, { area: "west" }).waypoints)).not.toBe(
    JSON.stringify(generateSongdo(BASE, 7, { area: "east" }).waypoints),
  );
  // 지도에서 아는 중점 지점: 서쪽은 센트럴파크역 출구·G타워 광장, 동쪽은 컨벤시아·롯데마트 정문
  const west = songdoHotspots("west").map((h) => h.name);
  expect(west.some((n) => /센트럴파크역 .*출구/.test(n))).toBe(true);
  const east = songdoHotspots("east").map((h) => h.name);
  expect(east).toEqual(expect.arrayContaining(["송도컨벤시아 정문", "롯데마트 정문"]));
  // 회차가 꼭 넣을 상황(도주 차량)도 만든다(서쪽: 도주 고리의 절반 넘게 순찰 선 띠 안)
  const chase = generateSongdo(BASE, 5, { must: ["pursuit"], area: "west" });
  const pur = chase.pois.find((p) => p.id === "pursuit");
  expect(pur?.path?.length).toBe(4);
});

test("송도 서쪽·동쪽을 고르면 출처가 보이고, 데모 비행이 잠시 문제없이 난다", async ({ page, errors }) => {
  void errors;
  test.setTimeout(420_000);
  await page.addInitScript(() => localStorage.setItem("du-drone-sim.recon.district", "songdo-west"));
  const logs: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") logs.push(m.text());
  });
  await open(page);
  await page.getByRole("button", { name: /교육 과정: 1종 실기시험/ }).click();
  await page.getByRole("dialog", { name: "교육 과정 고르기" }).getByRole("button", { name: "정찰·감시 시작" }).click();
  const bar = page.getByLabel("정찰 상태");
  await expect(bar).toContainText("순찰 경로점 1/8", { timeout: 60_000 });
  await expect(page.getByRole("button", { name: /송도 센트럴파크\(실제 지형 바탕\) · 송도 서쪽/ })).toBeVisible();
  await expect(page.getByLabel("지도 출처")).toContainText("지도 자료 © OpenStreetMap 기여자");
  // 지역 고르기 창(수색 지형·점검 현장과 같은 모양): 송도 동쪽(출처 그대로) → 격자 시가지(출처 표시 사라짐) → 다시 송도 서쪽
  const picker = page.getByRole("button", { name: /🏙 지역:/ });
  const areas = page.getByRole("dialog", { name: "정찰 지역 고르기" });
  const choose = async (name: string) => {
    await picker.click();
    await areas.locator(".fpv-course", { hasText: name }).getByRole("button", { name: "이 지역으로" }).click();
    await expect(areas).toHaveCount(0);
  };
  await picker.click();
  await expect(areas.locator(".fpv-course.on")).toContainText("송도 서쪽");
  await expect(areas.getByRole("button", { name: "✓ 지금 지역" })).toHaveCount(1);
  await expect(areas).toContainText("실제 지형 바탕");
  await picker.click();
  await expect(areas).toHaveCount(0);
  await choose("송도 동쪽");
  await expect(picker).toContainText("송도 동쪽");
  await expect(page.getByLabel("지도 출처")).toContainText("OpenStreetMap");
  await choose("도심 번화가");
  await expect(picker).toContainText("도심 번화가");
  await expect(page.getByLabel("지도 출처")).toHaveCount(0);
  await choose("송도 서쪽");
  await expect(picker).toContainText("송도 서쪽");
  await expect(page.getByLabel("지도 출처")).toBeVisible();
  // 데모 비행: 공원 광장에서 순찰 높이(30m)까지 올라 첫 경로점(호수 다리)으로 좌우로 나눠 훑으며 가고, 추락하지 않는다
  await page.getByRole("button", { name: "▶ 데모 비행" }).click();
  const hud = page.locator(".panel.hud");
  await expect(hud).toContainText("비행 중", { timeout: 60_000 });
  await expect(page.locator(".demo-banner")).toContainText("센트럴파크 호수 다리", { timeout: 120_000 });
  await expect(page.locator(".demo-banner")).toContainText("좌우로 나눠 훑기", { timeout: 60_000 });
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
