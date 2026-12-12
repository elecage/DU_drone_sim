// osm2recon 변환기 단위 시험: node --test tools/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assembleRings,
  buildingHeight,
  clipPolygon,
  clipPolyline,
  convert,
  infillBuildings,
  INFILL_KEEP_OUT,
  makeProjection,
  parseHeight,
  planMission,
  polygonArea,
  SONGDO_MISSIONS,
  topAlong,
  roadWidth,
  simplifyLine,
} from "./osm2recon.mjs";

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test("높이 읽기: 단위(m·'·ft)를 떼고, 못 읽으면 null", () => {
  assert.equal(parseHeight("305"), 305);
  assert.equal(parseHeight("15 m"), 15);
  assert.equal(parseHeight("146m"), 146);
  assert.equal(parseHeight("1,000"), 1000);
  near(parseHeight("24'"), 24 * 0.3048);
  near(parseHeight("10'6\""), 10 * 0.3048 + 6 * 0.0254);
  near(parseHeight("30 ft"), 9.144);
  assert.equal(parseHeight("높음"), null);
  assert.equal(parseHeight(undefined), null);
});

test("건물 높이: height → 층수 × 층 높이 → 종류 기본값, 층수와 터무니없이 어긋난 height는 층수로", () => {
  assert.equal(buildingHeight({ building: "yes", height: "305", "building:levels": "68" }), 305);
  // 아파트 3.0m, 상업 3.8m, 그 밖 3.2m
  assert.equal(buildingHeight({ building: "apartments", "building:levels": "20" }), 60);
  assert.equal(buildingHeight({ building: "commercial", "building:levels": "5" }), 19);
  assert.equal(buildingHeight({ building: "yes", "building:levels": "5" }), 16);
  // 8층인데 24피트(7.3m): 층수를 믿는다
  assert.equal(buildingHeight({ building: "commercial", height: "24'", "building:levels": "8" }), 30.4);
  assert.equal(buildingHeight({ building: "apartments" }), 60);
  assert.equal(buildingHeight({ building: "house" }), 7);
  assert.equal(buildingHeight({ building: "yes" }), 12);
  // 높이·층수 없는 작은 건물(공원 정자 등)은 단층
  assert.equal(buildingHeight({ building: "yes" }, 80), 5);
  assert.equal(buildingHeight({ building: "yes", "building:levels": "3" }, 80), 9.6);
});

test("좌표: 범위 가운데가 원점, x 동·y 북(m)", () => {
  const P = makeProjection({ minlat: 37.386, minlon: 126.629, maxlat: 37.399, maxlon: 126.647 });
  const [x0, y0] = P.project(37.3925, 126.638);
  near(x0, 0);
  near(y0, 0);
  // 위도 0.001° ≈ 111.2m, 경도 0.001°는 cos(위도)만큼 짧다
  const [, y] = P.project(37.3935, 126.638);
  near(y, 111.195, 0.01);
  const [x] = P.project(37.3925, 126.639);
  near(x, 111.195 * Math.cos((37.3925 * Math.PI) / 180), 0.01);
  // 되돌리기
  const [lat, lon] = P.unproject(x, y);
  near(lat, 37.3935, 1e-9);
  near(lon, 126.639, 1e-9);
  // 범위 사각형은 대략 1590m × 1446m
  const [rx0, ry0, rx1, ry1] = P.rect;
  near(rx1 - rx0, 1590, 2);
  near(ry1 - ry0, 1446, 2);
});

test("자르기: 다각형·꺾은선을 범위 안만 남긴다", () => {
  const rect = [0, 0, 10, 10];
  const sq = clipPolygon(
    [
      [-5, -5],
      [5, -5],
      [5, 5],
      [-5, 5],
    ],
    rect,
  );
  near(Math.abs(polygonArea(sq)), 25);
  assert.ok(sq.every(([x, y]) => x >= 0 && y >= 0));
  assert.equal(clipPolygon([[20, 20], [30, 20], [30, 30]], rect).length, 0);
  // 범위를 두 번 드나드는 선은 두 조각
  const pieces = clipPolyline(
    [
      [-5, 5],
      [5, 5],
      [5, 15],
      [8, 15],
      [8, 5],
      [15, 5],
    ],
    rect,
  );
  assert.equal(pieces.length, 2);
  assert.deepEqual(pieces[0], [
    [0, 5],
    [5, 5],
    [5, 10],
  ]);
  assert.deepEqual(pieces[1], [
    [8, 10],
    [8, 5],
    [10, 5],
  ]);
});

test("단순화·고리 잇기·차도 폭", () => {
  assert.deepEqual(
    simplifyLine(
      [
        [0, 0],
        [5, 0.2],
        [10, 0],
      ],
      0.5,
    ),
    [
      [0, 0],
      [10, 0],
    ],
  );
  const rings = assembleRings([
    ["a", "b", "c"],
    ["a", "d", "c"],
  ]);
  assert.equal(rings.length, 1);
  assert.equal(rings[0][0], rings[0][rings[0].length - 1]);
  assert.equal(roadWidth({ highway: "secondary" }), 24);
  assert.equal(roadWidth({ highway: "secondary", oneway: "yes" }), 12);
  assert.equal(roadWidth({ highway: "secondary", oneway: "yes", lanes: "4" }), 14.2);
  assert.equal(roadWidth({ highway: "service" }), 5);
});

/** 작은 OSM: 범위 [37.0, 127.0]–[37.001, 127.001] */
function tinyOsm() {
  const nodes = [];
  let id = 1;
  const n = (lat, lon) => {
    nodes.push(`<node id="${id}" lat="${lat}" lon="${lon}"/>`);
    return id++;
  };
  // 범위에 반쯤 걸친 건물(높이 "45 m", 이름)
  const b = [n(37.0004, 127.0008), n(37.0004, 127.0012), n(37.0006, 127.0012), n(37.0006, 127.0008)];
  // 지상 차도(이름·차로)와 지하 차도, 지하철
  const r = [n(37.0005, 126.9995), n(37.0005, 127.0005)];
  const t = [n(37.0002, 127.0001), n(37.0002, 127.0009)];
  // 섬이 있는 호수(관계)
  const o = [n(37.0001, 127.0001), n(37.0001, 127.0004), n(37.0004, 127.0004), n(37.0004, 127.0001)];
  const h = [n(37.0002, 127.0002), n(37.0002, 127.0003), n(37.0003, 127.0003), n(37.0003, 127.0002)];
  const way = (wid, refs, tags) =>
    `<way id="${wid}">${refs.map((r2) => `<nd ref="${r2}"/>`).join("")}${Object.entries(tags)
      .map(([k, v]) => `<tag k="${k}" v="${v}"/>`)
      .join("")}</way>`;
  return `<?xml version="1.0"?><osm version="0.6">
<bounds minlat="37.0000" minlon="127.0000" maxlat="37.0010" maxlon="127.0010"/>
${nodes.join("\n")}
${way(100, [...b, b[0]], { building: "commercial", height: "45 m", name: "시험 빌딩" })}
${way(101, r, { highway: "secondary", name: "시험대로", lanes: "6" })}
${way(102, t, { highway: "residential", tunnel: "yes", layer: "-1" })}
${way(103, t, { railway: "subway", tunnel: "yes", layer: "-4" })}
${way(104, [...o, o[0]], {})}
${way(105, [...h, h[0]], {})}
<relation id="200"><member type="way" ref="104" role="outer"/><member type="way" ref="105" role="inner"/><tag k="type" v="multipolygon"/><tag k="natural" v="water"/></relation>
</osm>`;
}

test("변환: 범위로 자르고, 지하 길·지하철은 빼고, 호수의 섬은 풀밭으로", () => {
  const m = convert(tinyOsm(), { exported: "2026-12-11" });
  assert.equal(m.buildings.length, 1);
  const b = m.buildings[0];
  assert.equal(b.name, "시험 빌딩");
  assert.equal(b.h, 45);
  assert.equal(b.kind, "office");
  // 범위 동쪽 끝(경도 127.001)에서 잘림
  const maxX = Math.max(...b.pts.map((p) => p[0]));
  near(maxX, m.rect[2], 0.11);
  // 0.1m로 반올림
  assert.ok(b.pts.flat().every((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9));
  assert.equal(m.roads.length, 1, "지하 차도는 빠진다");
  assert.equal(m.roads[0].name, "시험대로");
  assert.equal(m.roads[0].w, 21.8);
  // 서쪽 범위 밖 조각은 잘림
  assert.ok(m.roads[0].pts[0][0] >= m.rect[0] - 1e-9);
  assert.equal(m.paths.length, 0);
  const kinds = m.areas.map((a) => a.kind);
  assert.deepEqual(kinds, ["water", "island"]);
  assert.equal(m.source.exported, "2026-12-11");
  assert.match(m.source.attribution, /OpenStreetMap/);
});

test("순찰 높이: 들어오고 나가는 길 양옆 옥상 + 여유, 가장 낮은 높이 이상", () => {
  const tower = {
    h: 52,
    pts: [
      [40, 10],
      [50, 10],
      [50, 20],
      [40, 20],
    ],
  };
  const m = planMission(
    {
      start: [0, -100],
      pilot: [0, -105],
      startName: "출발",
      waypoints: [
        { at: [45, 0], name: "탑 남쪽" },
        { at: [150, -100], name: "탑에서 오는 길" },
        { at: [250, -100], name: "먼 곳" },
      ],
      minAlt: 30,
      clearM: 15,
      marginM: 10,
    },
    [tower],
  );
  // 탑(52m)이 길에서 10m: 52 + 10 → 65(5m 단위로 올림)
  assert.deepEqual(m.waypoints[0], [45, 0, 65]);
  // 탑 옆 경로점에서 오는 길도 그 높이로 날아오므로 다음 경로점도 같은 높이, 둘 다 탑에서 먼 곳은 가장 낮은 높이
  assert.deepEqual(m.waypoints[1], [150, -100, 65]);
  assert.deepEqual(m.waypoints[2], [250, -100, 30]);
  assert.deepEqual(m.waypoint_names, ["탑 남쪽", "탑에서 오는 길", "먼 곳"]);
});

test("순찰 선(경유점·옆걸음): 경로점 높이는 앞뒤 경유 구간으로, 옆걸음 기수는 진행 방향과 직각으로 건물 쪽", () => {
  const shop = {
    id: 7,
    name: "마트",
    h: 12,
    pts: [
      [10, 20],
      [60, 20],
      [60, 50],
      [10, 50],
    ],
  };
  const m = planMission(
    {
      id: "t",
      name: "시험",
      start: [0, 0],
      pilot: [0, -5],
      startName: "출발",
      route: [{ at: [0, 10] }, { at: [70, 10], side: "마트" }, { at: [70, 60], wp: "마트 동쪽" }, { at: [0, 60] }],
      fronts: ["마트"],
    },
    [shop],
  );
  assert.deepEqual(m.waypoints, [[70, 60, 30]]);
  assert.deepEqual(m.waypoint_names, ["마트 동쪽"]);
  // 동쪽으로 가며(진행 90°) 북쪽(0°)의 마트를 본다
  assert.equal(m.route[1].face, 0);
  assert.equal(m.route[2].wp, 0);
  assert.equal(m.route[0].wp, undefined);
  assert.deepEqual(m.fronts, [7]);
  assert.throws(() => planMission({ ...m, startName: "x", route: [{ at: [1, 1], side: "없는 건물" }] }, [shop]));
});

test("송도 순찰 시나리오(서쪽·동쪽): 모든 구간이 높은 건물 옆 15m 밖이라 높이 30m, 지도 파일과 같다", () => {
  const map = JSON.parse(readFileSync(new URL("../maps/recon-songdo.json", import.meta.url), "utf8"));
  assert.deepEqual(
    map.missions,
    SONGDO_MISSIONS.map((c) => planMission(c, map.buildings)),
    "지도 파일의 순찰 시나리오가 SONGDO_MISSIONS와 다릅니다: node tools/osm2recon.mjs --missions",
  );
  for (const m of map.missions) {
    const line = [m.start, ...m.route.map((n) => n.at), m.start];
    let len = 0;
    for (let i = 0; i + 1 < line.length; i++) {
      const top = topAlong(line[i], line[i + 1], map.buildings, 15);
      assert.ok(top + 10 <= 30, `${m.name} ${i}번째 구간: 옆 15m 안 옥상 ${top}m`);
      len += Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
    }
    // 배터리 하나로 돈다(약 2.5~2.9km)
    assert.ok(len > 2300 && len < 3000, `${m.name} ${len}m`);
    assert.equal(m.waypoints.length, 8);
    assert.ok(m.waypoints.every((w) => w[2] === 30));
  }
});

test("빈 블록 채우기: 건물이 없는 주거 블록에 아파트를 줄지어, 블록 안·길·풀밭·순찰 선 둘레는 피해서", () => {
  // 300×200m 주거 블록, 가운데를 동서로 지나는 순찰 선, 북쪽 끝 차도, 남서 귀퉁이 풀밭
  const block = [
    [0, 0],
    [300, 0],
    [300, 200],
    [0, 200],
  ];
  const areas = [
    { kind: "landuse", use: "residential", pts: block },
    {
      kind: "green",
      pts: [
        [0, 0],
        [60, 0],
        [60, 60],
        [0, 60],
      ],
    },
  ];
  const roads = [
    {
      cls: "secondary",
      w: 20,
      pts: [
        [0, 205],
        [300, 205],
      ],
    },
  ];
  const missions = [{ start: [-100, 100], route: [{ at: [400, 100], wp: "끝" }] }];
  const out = infillBuildings([], areas, roads, missions);
  assert.ok(out.length >= 4, `${out.length}채`);
  const inside = (p, q) => p[0] >= q[0][0] && p[0] <= q[2][0] && p[1] >= q[0][1] && p[1] <= q[2][1];
  for (const b of out) {
    assert.equal(b.kind, "apt");
    assert.equal(b.infill, 1);
    assert.ok(b.id < 0);
    assert.ok(b.h >= 75 && b.h <= 135, `${b.h}m`);
    assert.ok(polygonArea(b.pts) > 0, "반시계(다른 건물과 같은 방향)");
    for (const p of b.pts) {
      assert.ok(inside(p, block) && p[0] >= 8 && p[1] >= 8 && p[1] <= 192, `블록 안 8m: ${p}`);
      assert.ok(Math.abs(p[1] - 100) >= INFILL_KEEP_OUT.route, `순찰 선 둘레 비움: ${p}`);
      assert.ok(!(p[0] < 60 && p[1] < 60), `풀밭 피함: ${p}`);
      assert.ok(p[1] <= 205 - 10 - 6, `차도에서 띄움: ${p}`);
    }
  }
  // 이미 건물이 그려진 블록(바닥이 8% 넘게 덮임)은 그대로
  const built = [
    {
      id: 1,
      kind: "apt",
      h: 90,
      pts: [
        [20, 120],
        [150, 120],
        [150, 190],
        [20, 190],
      ],
    },
  ];
  assert.equal(infillBuildings(built, areas, roads, missions).length, 0);
});

test("송도 지도: 채운 건물은 순찰 선·경로점·이착륙장 둘레 밖이고, 다른 건물·차도와 겹치지 않는다", () => {
  const map = JSON.parse(readFileSync(new URL("../maps/recon-songdo.json", import.meta.url), "utf8"));
  const fill = map.buildings.filter((b) => b.infill);
  assert.ok(fill.length >= 20, `${fill.length}채`);
  const again = infillBuildings(
    map.buildings.filter((b) => !b.infill),
    map.areas,
    map.roads,
    SONGDO_MISSIONS,
  );
  assert.deepEqual(again, fill, "지도 파일의 채운 건물 = 변환기가 지금 짓는 것");
});
