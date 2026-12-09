//! 방제(약제 살포) 모델.
//!
//! - 살포 장치: 탱크(L), 펌프 유량(L/min), 살포 켜기·끄기. 약액 무게(1kg/L)가 기체 질량에 더해져
//!   뿌릴수록 가벼워진다(`Sim`이 매 스텝 `airframe.mass_kg`를 고친다).
//! - 살포 분포: 필지를 격자(`cell_m`)로 나누고, 20ms마다 그동안 뿌린 양을 기체 아래(바람에 밀린 자리)에
//!   가우시안 모양(σ = 살포폭/4)으로 나눠 쌓는다. 살포폭은 작물 위 높이에 비례(기준 높이에서 `swath_m`).
//! - 비산: 큰 입자(대부분)는 다운워시에 눌려 빨리 떨어지고, 작은 입자(`fine_fraction`)는 천천히 떨어져
//!   바람에 멀리 밀린다 → 필지 밖·민감 구역(시설하우스 등)으로 나간 양을 따로 센다.
//! - 운용 기준 위반(고도·속도·풍속·정지/선회 중 살포·필지 밖 살포)은 살포하는 동안의 시간으로 센다.
//! - 산림 방제(지도에 `terrain`이 있으면): 지형 위 임분 수관이 "작물"이다. 수관 높이 = 지면 + `crop_height_m`.
//!   조종자와의 거리(가깝거나 멂)·등고선을 가로지른 살포도 센다(드론 산림병해충 방제사업 매뉴얼).
//!
//! 수치는 단순화한 교육용 모델이다. 실측·교관 검증으로 계수를 맞춘다(docs/spraying-sim-plan.md).

use glam::{DVec2, DVec3};
use serde::{Deserialize, Serialize};

/// 살포 장치 제원(기체 JSON의 `spray`)
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct SprayConfig {
    /// 탱크 용량(L)
    pub tank_l: f64,
    /// 최대 유량(L/min, 펌프 전체)
    pub max_flow_lpm: f64,
    /// 기준 높이(작물 위 `ref_height_m`)에서의 유효 살포폭(m)
    pub swath_m: f64,
    pub ref_height_m: f64,
    /// 대표 입자 크기(μm). 클수록 빨리 떨어진다
    #[serde(default = "default_droplet")]
    pub droplet_um: f64,
    /// 바람에 잘 날리는 작은 입자 비율
    #[serde(default = "default_fine")]
    pub fine_fraction: f64,
    /// 배터리 쓸 수 있는 에너지(Wh). 없으면 배터리를 따지지 않는다
    #[serde(default)]
    pub battery_wh: Option<f64>,
    /// 귀환 기준(%): 이 아래로 내려가면 작업을 멈추고 돌아와 배터리를 바꾼다
    #[serde(default = "default_reserve")]
    pub reserve_pct: f64,
    /// 비행제어기·펌프·통신 등 전자 장비 전력(W)
    #[serde(default = "default_electronics")]
    pub electronics_w: f64,
}
fn default_reserve() -> f64 {
    30.0
}
fn default_electronics() -> f64 {
    120.0
}
fn default_droplet() -> f64 {
    200.0
}
fn default_fine() -> f64 {
    0.08
}

/// 운용 기준(`rules/spray-basic.json`의 operation)
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct SprayOps {
    pub wind_max_mps: f64,
    /// 작물 위 고도 [최소, 최대](m)
    pub alt_above_crop_m: [f64; 2],
    pub speed_max_mps: f64,
    pub stop_speed_mps: f64,
    pub turn_rate_dps: f64,
    /// 유량을 정할 계획 속도(m/s). 없으면 최고 속도의 95%
    #[serde(default)]
    pub plan_speed_mps: Option<f64>,
    /// 유량을 정할 계획 높이(작물 위 m): 그 높이의 살포폭으로 유량을 맞춘다. 없으면 기준 살포폭
    #[serde(default)]
    pub plan_height_m: Option<f64>,
    /// 살포하는 동안 조종자와 기체의 수평 거리 [최소, 최대](m)
    #[serde(default)]
    pub pilot_range_m: Option<[f64; 2]>,
    /// 경사지 살포는 등고선을 따라: 진행 방향이 등고선에서 이 각(도)보다 벗어나면 센다
    #[serde(default)]
    pub contour_tol_deg: Option<f64>,
}

/// 품질 기준(`rules/spray-basic.json`의 quality)
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct SprayQuality {
    /// 목표 살포량(L/ha)
    pub target_rate_lpha: f64,
    /// 적정: 목표 ± 이 비율
    pub ok_band: f64,
    /// 미살포: 목표의 이 비율 미만
    pub under_ratio: f64,
    /// 과다: 목표의 이 비율 초과
    pub over_ratio: f64,
    pub pass_ok_area: f64,
    pub pass_under_area: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SprayRules {
    pub id: String,
    pub version: String,
    pub operation: SprayOps,
    pub quality: SprayQuality,
}

impl SprayRules {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MapField {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub crop: String,
    pub crop_height_m: f64,
    pub polygon: Vec<[f64; 2]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MapZone {
    pub id: String,
    pub name: String,
    /// greenhouse(시설하우스), crop(다른 작물), apiary(양봉), house(주택), water(수로) …
    pub kind: String,
    pub polygon: Vec<[f64; 2]>,
}

/// 드론으로 뿌리지 않는 곳(전선 아래 등): 결과의 필지 면적에서 빼고, 여기 뿌리면 위반으로 센다
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoSpray {
    pub id: String,
    pub name: String,
    pub polygon: Vec<[f64; 2]>,
}

/// 전선: 두 전봇대(a·b) 사이에 처져 걸린 줄. 전봇대 높이(지면에서 전선이 걸린 높이)와 가운데 처짐(m)
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Wire {
    pub a: [f64; 2],
    pub b: [f64; 2],
    pub height_m: f64,
    #[serde(default = "default_sag")]
    pub sag_m: f64,
}
fn default_sag() -> f64 {
    1.2
}

/// 전선에 이만큼(m, 기체 가운데 기준) 가까이 날면 '전선 접근'으로 센다
/// 전선 두 가닥이 가운데선에서 떨어진 거리(m, 완금 반 길이)
pub const WIRE_SPAN_M: f64 = 0.8;
pub const WIRE_NEAR_M: f64 = 3.0;

/// 방제 실습 지도(`maps/*.json`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SprayMap {
    pub id: String,
    pub title: String,
    /// 조종자 위치
    pub pilot: [f64; 2],
    /// 이착륙장
    pub pad: [f64; 2],
    #[serde(default)]
    pub windsock: Option<[f64; 2]>,
    #[serde(default = "default_cell")]
    pub cell_m: f64,
    /// 필지 둘레로 비산을 세는 여유 폭(m)
    #[serde(default = "default_margin")]
    pub margin_m: f64,
    pub fields: Vec<MapField>,
    #[serde(default)]
    pub zones: Vec<MapZone>,
    /// 산림 방제: 지형(산비탈·임분). 있으면 작물 높이는 지면 위 수관 높이다
    #[serde(default)]
    pub terrain: Option<crate::terrain::TerrainSpec>,
    /// 살포 제외 구역(전선 아래 등)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub no_spray: Vec<NoSpray>,
    /// 전선(전봇대 사이)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub wires: Vec<Wire>,
}
fn default_cell() -> f64 {
    0.5
}
fn default_margin() -> f64 {
    12.0
}

impl SprayMap {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
}

/// 점이 다각형 안에 있는지(짝홀 규칙)
pub fn inside(poly: &[[f64; 2]], x: f64, y: f64) -> bool {
    let mut c = false;
    let n = poly.len();
    let mut j = n.wrapping_sub(1);
    for i in 0..n {
        let (xi, yi) = (poly[i][0], poly[i][1]);
        let (xj, yj) = (poly[j][0], poly[j][1]);
        if (yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi {
            c = !c;
        }
        j = i;
    }
    c
}

/// 살포량 격자: 칸마다 쌓인 약액(L)
#[derive(Debug, Clone, Serialize)]
pub struct Grid {
    pub x0: f64,
    pub y0: f64,
    pub cell: f64,
    pub nx: usize,
    pub ny: usize,
    #[serde(skip)]
    pub l: Vec<f32>,
    /// 칸 중심이 들어 있는 필지 번호(-1 = 필지 밖)
    #[serde(skip)]
    pub field_of: Vec<i16>,
    /// 칸 중심이 들어 있는 민감 구역 번호(-1 = 없음)
    #[serde(skip)]
    pub zone_of: Vec<i16>,
}

impl Grid {
    fn new(map: &SprayMap) -> Self {
        let pts = map
            .fields
            .iter()
            .flat_map(|f| f.polygon.iter())
            .chain(map.zones.iter().flat_map(|z| z.polygon.iter()));
        let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for p in pts {
            x0 = x0.min(p[0]);
            y0 = y0.min(p[1]);
            x1 = x1.max(p[0]);
            y1 = y1.max(p[1]);
        }
        let m = map.margin_m;
        let (x0, y0, x1, y1) = (x0 - m, y0 - m, x1 + m, y1 + m);
        let cell = map.cell_m;
        let nx = ((x1 - x0) / cell).ceil() as usize;
        let ny = ((y1 - y0) / cell).ceil() as usize;
        let mut field_of = vec![-1i16; nx * ny];
        let mut zone_of = vec![-1i16; nx * ny];
        for j in 0..ny {
            for i in 0..nx {
                let (cx, cy) = (x0 + (i as f64 + 0.5) * cell, y0 + (j as f64 + 0.5) * cell);
                let k = j * nx + i;
                let excluded = map.no_spray.iter().any(|z| inside(&z.polygon, cx, cy));
                if let Some(f) = map
                    .fields
                    .iter()
                    .position(|f| !excluded && inside(&f.polygon, cx, cy))
                {
                    field_of[k] = f as i16;
                }
                if let Some(z) = map.zones.iter().position(|z| inside(&z.polygon, cx, cy)) {
                    zone_of[k] = z as i16;
                }
            }
        }
        Self {
            x0,
            y0,
            cell,
            nx,
            ny,
            l: vec![0.0; nx * ny],
            field_of,
            zone_of,
        }
    }

    /// vol(L)을 중심 c 둘레(반경 r)에 `weight`(중심과의 차이 → 가중치)로 나눠 쌓는다.
    /// 격자 밖으로 나간 양을 돌려준다
    fn deposit_with(&mut self, c: DVec2, r: f64, vol: f64, weight: impl Fn(DVec2) -> f64) -> f64 {
        let i0 = ((c.x - r - self.x0) / self.cell).floor() as i64;
        let i1 = ((c.x + r - self.x0) / self.cell).ceil() as i64;
        let j0 = ((c.y - r - self.y0) / self.cell).floor() as i64;
        let j1 = ((c.y + r - self.y0) / self.cell).ceil() as i64;
        let mut total = 0.0;
        let mut cells: Vec<(usize, f64)> = Vec::new();
        for j in j0..=j1 {
            for i in i0..=i1 {
                let cx = self.x0 + (i as f64 + 0.5) * self.cell;
                let cy = self.y0 + (j as f64 + 0.5) * self.cell;
                let w = weight(DVec2::new(cx - c.x, cy - c.y));
                if w <= 0.0 {
                    continue;
                }
                total += w;
                if i >= 0 && j >= 0 && (i as usize) < self.nx && (j as usize) < self.ny {
                    cells.push((j as usize * self.nx + i as usize, w));
                }
            }
        }
        if total <= 0.0 {
            return vol;
        }
        let mut placed = 0.0;
        for (k, w) in cells {
            let v = vol * w / total;
            self.l[k] += v as f32;
            placed += v;
        }
        vol - placed
    }

    /// 가우시안(표준편차 sigma)
    fn deposit(&mut self, c: DVec2, sigma: f64, vol: f64) -> f64 {
        let sigma = sigma.max(self.cell * 0.5);
        let inv = 1.0 / (2.0 * sigma * sigma);
        let r = 2.5 * sigma;
        self.deposit_with(c, r, vol, |d| {
            let d2 = d.length_squared();
            if d2 > r * r {
                0.0
            } else {
                (-d2 * inv).exp()
            }
        })
    }

    /// 살포 자국: 진행 방향에 수직으로는 삼각형(가운데가 가장 많고 `half_w`에서 0),
    /// 진행 방향으로는 짧은 가우시안. 살포폭(= half_w) 간격으로 왕복하면 겹쳐서 고르게 되고,
    /// 간격이 틀리면 줄무늬가 생긴다. 거의 멈춰 있으면 원뿔 모양
    fn deposit_swath(&mut self, c: DVec2, dir: Option<DVec2>, half_w: f64, vol: f64) -> f64 {
        let half_w = half_w.max(self.cell);
        match dir {
            Some(u) => {
                let sa = (half_w * 0.15).max(0.3);
                let inv = 1.0 / (2.0 * sa * sa);
                self.deposit_with(c, half_w.max(2.5 * sa), vol, |d| {
                    let along = d.dot(u);
                    let cross = d.perp_dot(u).abs();
                    if cross >= half_w || along.abs() > 2.5 * sa {
                        0.0
                    } else {
                        (1.0 - cross / half_w) * (-along * along * inv).exp()
                    }
                })
            }
            None => self.deposit_with(c, half_w, vol, |d| (1.0 - d.length() / half_w).max(0.0)),
        }
    }
}

/// 운용 기준 위반·작업 시간(살포하는 동안, 초)
#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct SprayLog {
    pub spraying_s: f64,
    pub alt_low_s: f64,
    pub alt_high_s: f64,
    pub fast_s: f64,
    pub wind_s: f64,
    pub stop_s: f64,
    pub turn_s: f64,
    pub outside_s: f64,
    /// 조종자에게 너무 가깝게·멀리(산림 방제)
    pub near_s: f64,
    pub far_s: f64,
    /// 등고선을 가로질러(경사 방향으로) 살포
    pub across_s: f64,
    /// 배터리가 귀환 기준 아래인데 날고 있던 시간(살포와 상관없이)
    #[serde(default)]
    pub low_battery_s: f64,
    /// 살포 제외 구역(전선 아래 등) 위에서 뿌린 시간
    #[serde(default)]
    pub nospray_s: f64,
    /// 전선에 `WIRE_NEAR_M` 안으로 날았던 시간(살포와 상관없이)
    #[serde(default)]
    pub near_wire_s: f64,
    /// 살포하면서 기체를 들어 올린 시간(상승 속도 `CLIMB_SPRAY_MPS` 넘게) — 들어 올릴 때는 살포를 끈다
    #[serde(default)]
    pub climb_s: f64,
    /// 민감 시설(양봉장·주택·수로·저수지) 위를 날았던 시간(살포와 상관없이)
    #[serde(default)]
    pub overfly_s: f64,
}

/// 살포 중 상승 판정 속도(m/s): 지형을 따라 조금씩 오르는 것은 빼고, 기체를 들어 올리는 것만 센다
pub const CLIMB_SPRAY_MPS: f64 = 0.8;
/// 위로 날면 안 되는 민감 구역 종류(농촌진흥청 안전사용 매뉴얼: 저수지·강 상공 비행 금지, 양봉·주택 거리 확보)
pub const NO_OVERFLY_KINDS: [&str; 3] = ["apiary", "house", "water"];

#[derive(Debug, Clone)]
pub struct Spray {
    pub cfg: SprayConfig,
    pub map: SprayMap,
    pub rules: SprayRules,
    pub grid: Grid,
    /// 약액을 뺀 기체 무게(kg)
    pub dry_mass_kg: f64,
    pub liquid_l: f64,
    /// 살포 스위치
    pub on: bool,
    pub flow_lpm: f64,
    /// 속도 연동 유량: 켜면 유량을 지금 속도 ÷ 계획 속도에 맞춰 줄이고 늘린다(멈추면 0).
    /// 요즘 방제 드론 대부분이 가진 기능. 끄면 유량이 일정해 느려지면 진하게, 빨라지면 엷게 뿌려진다
    pub speed_link: bool,
    /// 유량을 정할 때 쓴 계획 속도(m/s)
    pub plan_speed_mps: f64,
    /// 유량을 정할 때 쓴 살포폭(m)
    pub plan_swath_m: f64,
    /// 산림 방제 지형(지면 높이)
    pub terrain: Option<std::sync::Arc<crate::terrain::Terrain>>,
    /// 지금 실제로 나오고 있는지(스위치·시동·비행·약액)
    pub flowing: bool,
    /// 배터리에서 쓴 에너지(Wh)
    pub used_wh: f64,
    /// 지금 작물 위 높이(m), 지금 살포폭(m)
    pub height_above_crop: f64,
    pub swath_now_m: f64,
    pub sprayed_l: f64,
    /// 격자 밖으로 멀리 날아간 양(L)
    pub lost_l: f64,
    pub log: SprayLog,
    pending_l: f64,
    pending_ticks: u32,
    last_heading: Option<f64>,
    /// 방울이 내려앉는 자리 계산 결과(입력을 반올림한 열쇠가 같으면 다시 쓴다)
    landing_cache: Option<(LandingKey, Vec<Landing>)>,
    /// 풍속 판정용 평균 바람(m/s, 약 10초 지수 평균): 운용 기준은 순간 돌풍이 아니라 평균 풍속으로 본다
    pub wind_avg: DVec2,
    /// 방울 무리마다 부드럽게 바꾼 내려앉는 자리(돌풍·반올림으로 자리가 툭툭 튀지 않게 — 난류가 섞어 주는 몫)
    landing_smooth: Vec<DVec2>,
}

/// 풍속 판정 평균 시간(s)
const WIND_AVG_S: f64 = 10.0;

/// 내려앉는 자리를 따라가는 시간 상수(s)
const LANDING_SMOOTH_S: f64 = 1.0;

/// 방울 무리 하나가 내려앉는 자리(뿌린 자리 기준 m), 퍼지는 폭(m), 부피 비율, 작은 방울인지
#[derive(Debug, Clone, Copy)]
struct Landing {
    off: DVec2,
    spread: f64,
    weight: f64,
    fine: bool,
}

/// 내려앉는 자리 계산의 입력(높이 0.1m, 속도·바람 0.2m/s, 살포폭 0.25m 단위로 반올림)
type LandingKey = [i32; 6];

/// 몇 스텝마다 쌓을지(1kHz → 50Hz)
const DEPOSIT_EVERY: u32 = 20;

impl Spray {
    /// `full_mass_kg`: 기체 JSON의 이륙 중량(약제 가득). 빈 무게 = 이것 - 탱크 용량
    pub fn new(cfg: SprayConfig, map: SprayMap, rules: SprayRules, full_mass_kg: f64) -> Self {
        let grid = Grid::new(&map);
        let ops = rules.operation;
        let plan = ops.plan_speed_mps.unwrap_or(ops.speed_max_mps * 0.95);
        let plan_swath = ops
            .plan_height_m
            .map_or(cfg.swath_m, |h| Self::swath_at(&cfg, h));
        let flow = Self::flow_with(&cfg, rules.quality.target_rate_lpha, plan, plan_swath);
        Self {
            cfg,
            map,
            rules,
            grid,
            dry_mass_kg: full_mass_kg - cfg.tank_l,
            liquid_l: 0.0,
            on: false,
            flow_lpm: flow,
            speed_link: false,
            plan_speed_mps: plan,
            plan_swath_m: plan_swath,
            terrain: None,
            flowing: false,
            used_wh: 0.0,
            height_above_crop: 0.0,
            swath_now_m: cfg.swath_m,
            sprayed_l: 0.0,
            lost_l: 0.0,
            log: SprayLog::default(),
            landing_cache: None,
            landing_smooth: Vec::new(),
            wind_avg: DVec2::ZERO,
            pending_l: 0.0,
            pending_ticks: 0,
            last_heading: None,
        }
    }

    /// 목표 살포량(L/ha)을 속도(m/s)·기준 살포폭으로 맞추는 유량(L/min)
    pub fn flow_for(cfg: &SprayConfig, rate_lpha: f64, speed_mps: f64) -> f64 {
        Self::flow_with(cfg, rate_lpha, speed_mps, cfg.swath_m)
    }

    fn flow_with(cfg: &SprayConfig, rate_lpha: f64, speed_mps: f64, swath_m: f64) -> f64 {
        (rate_lpha * speed_mps * swath_m * 60.0 / 10_000.0).clamp(0.0, cfg.max_flow_lpm)
    }

    /// 작물 위 높이(스키드 바닥, m)에서의 살포폭: 노즐 높이에 비례(기준 높이의 0.5~1.6배)
    pub fn swath_at(cfg: &SprayConfig, height_above_crop: f64) -> f64 {
        let nozzle_h = (height_above_crop + 0.3).max(0.2);
        cfg.swath_m * (nozzle_h / cfg.ref_height_m).clamp(0.5, 1.6)
    }

    /// 지면 높이(지형이 없으면 0)
    pub fn ground_at(&self, x: f64, y: f64) -> f64 {
        self.terrain.as_ref().map_or(0.0, |t| t.height(x, y))
    }

    /// 배터리 남은 양(%). 배터리를 따지지 않는 기체면 None
    pub fn battery_pct(&self) -> Option<f64> {
        self.cfg
            .battery_wh
            .map(|wh| (100.0 * (1.0 - self.used_wh / wh)).clamp(0.0, 100.0))
    }

    /// 배터리를 이 남은 양(%)으로 맞춘다(교체하면 100)
    pub fn set_battery_pct(&mut self, pct: f64) {
        if let Some(wh) = self.cfg.battery_wh {
            self.used_wh = wh * (1.0 - pct.clamp(0.0, 100.0) / 100.0);
        }
    }

    /// 배터리 소모: 전력(W)을 dt초 동안. 날고 있는데 귀환 기준 아래면 그 시간을 센다
    pub fn drain(&mut self, power_w: f64, airborne: bool, dt: f64) {
        if self.cfg.battery_wh.is_none() {
            return;
        }
        self.used_wh += power_w.max(0.0) * dt / 3600.0;
        if airborne && self.battery_pct().unwrap_or(100.0) < self.cfg.reserve_pct {
            self.log.low_battery_s += dt;
        }
    }

    pub fn mass_kg(&self) -> f64 {
        self.dry_mass_kg + self.liquid_l
    }

    /// 탱크에 약액을 채운다(넘치면 가득까지)
    pub fn fill(&mut self, liters: f64) {
        self.liquid_l = (self.liquid_l + liters.max(0.0)).min(self.cfg.tank_l);
    }

    /// 새 작업: 살포량·기록을 지운다(약액은 그대로)
    pub fn clear(&mut self) {
        self.grid.l.iter_mut().for_each(|v| *v = 0.0);
        self.sprayed_l = 0.0;
        self.lost_l = 0.0;
        self.log = SprayLog::default();
        self.landing_smooth.clear();
        self.wind_avg = DVec2::ZERO; // 새 작업: 평균 바람도 처음부터(다음 스텝의 바람으로)
        self.pending_l = 0.0;
        self.pending_ticks = 0;
    }

    /// 그 자리의 작물(임분이면 수관) 윗면 높이(m, 고도 기준). 필지 밖은 지면(나무가 있으면 그 꼭대기)
    pub fn crop_height_at(&self, x: f64, y: f64) -> f64 {
        let ground = self.ground_at(x, y);
        if let Some(f) = self.map.fields.iter().find(|f| inside(&f.polygon, x, y)) {
            return ground + f.crop_height_m;
        }
        // 필지 밖: 지형에 나무가 있으면(산림) 바로 아래 나무 꼭대기를 "수관"으로 본다(임분 밖 숲 위 높이)
        self.terrain
            .as_ref()
            .and_then(|t| t.canopy_top(x, y))
            .map_or(ground, |top| top.max(ground))
    }

    /// 등고선에서 벗어난 각(도): 진행 방향과 경사 방향 사이. 평평하면(경사 5% 미만) None
    fn off_contour_deg(&self, x: f64, y: f64, dir: DVec2) -> Option<f64> {
        let t = self.terrain.as_ref()?;
        let g = DVec2::new(
            t.height(x + 1.0, y) - t.height(x - 1.0, y),
            t.height(x, y + 1.0) - t.height(x, y - 1.0),
        ) / 2.0;
        if g.length() < 0.05 {
            return None;
        }
        Some((dir.dot(g.normalize()).abs().min(1.0)).asin().to_degrees())
    }

    fn in_field(&self, x: f64, y: f64) -> bool {
        self.map.fields.iter().any(|f| inside(&f.polygon, x, y))
    }

    fn in_no_spray(&self, x: f64, y: f64) -> bool {
        self.map.no_spray.iter().any(|z| inside(&z.polygon, x, y))
    }

    /// 전선마다 처진 모양을 점 24개 꺾은선으로(고도 m, 전봇대 자리 지면 + 높이, 가운데가 sag만큼 처짐)
    pub fn wire_lines(&self) -> Vec<Vec<DVec3>> {
        self.map
            .wires
            .iter()
            .map(|w| {
                let za = self.ground_at(w.a[0], w.a[1]) + w.height_m;
                let zb = self.ground_at(w.b[0], w.b[1]) + w.height_m;
                (0..=24)
                    .map(|k| {
                        let t = k as f64 / 24.0;
                        DVec3::new(
                            w.a[0] + (w.b[0] - w.a[0]) * t,
                            w.a[1] + (w.b[1] - w.a[1]) * t,
                            za + (zb - za) * t - 4.0 * w.sag_m * t * (1.0 - t),
                        )
                    })
                    .collect()
            })
            .collect()
    }

    /// 가장 가까운 전선까지 거리(m). 전선이 없으면 무한대
    pub fn wire_distance(&self, p: DVec3) -> f64 {
        if self.map.wires.is_empty() {
            return f64::INFINITY;
        }
        let mut best = f64::INFINITY;
        for line in self.wire_lines() {
            for w in line.windows(2) {
                let (a, b) = (w[0], w[1]);
                let ab = b - a;
                // 전선 두 가닥: 가운데선에서 수평으로 직각 ±WIRE_SPAN_M(화면의 완금 양끝과 같음)
                let n = DVec3::new(-ab.y, ab.x, 0.0).normalize_or_zero() * WIRE_SPAN_M;
                for off in [n, -n] {
                    let a2 = a + off;
                    let t = ((p - a2).dot(ab) / ab.length_squared().max(1e-9)).clamp(0.0, 1.0);
                    best = best.min((a2 + ab * t - p).length());
                }
            }
        }
        best
    }

    /// 한 스텝(1ms). `skid_alt`: 스키드 바닥 고도(m), `wind`: 지금 바람(m/s)
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        pos: DVec3,
        vel: DVec3,
        heading_rad: f64,
        on_ground: bool,
        armed: bool,
        skid_alt: f64,
        wind: DVec3,
        dt: f64,
    ) {
        let crop = self.crop_height_at(pos.x, pos.y);
        self.height_above_crop = skid_alt - crop;
        let nozzle_h = (skid_alt + 0.3 - crop).max(0.2);
        self.swath_now_m = Self::swath_at(&self.cfg, self.height_above_crop);
        let speed = DVec2::new(vel.x, vel.y).length();
        let ops = self.rules.operation;
        let w2 = DVec2::new(wind.x, wind.y);
        if self.wind_avg == DVec2::ZERO {
            self.wind_avg = w2;
        }
        self.wind_avg += (w2 - self.wind_avg) * (dt / WIND_AVG_S).min(1.0);
        // 속도 연동이면 멈춘(정지 기준 미만) 동안은 나오지 않는다
        let linked_stop = self.speed_link && speed < ops.stop_speed_mps;
        self.flowing = self.on && armed && !on_ground && self.liquid_l > 0.0 && !linked_stop;

        // 민감 시설 위 비행(날고 있으면 살포와 상관없이)
        if !on_ground
            && self.map.zones.iter().any(|z| {
                NO_OVERFLY_KINDS.contains(&z.kind.as_str()) && inside(&z.polygon, pos.x, pos.y)
            })
        {
            self.log.overfly_s += dt;
        }
        // 전선 접근(날고 있으면 살포와 상관없이)
        if !on_ground && !self.map.wires.is_empty() && self.wire_distance(pos) < WIRE_NEAR_M {
            self.log.near_wire_s += dt;
        }

        // 선회 각속도(도/s)
        let turn = self
            .last_heading
            .map(|h| (crate::course::wrap_deg((heading_rad - h).to_degrees())).abs() / dt)
            .unwrap_or(0.0);
        self.last_heading = Some(heading_rad);

        if self.flowing {
            let k = if self.speed_link {
                (speed / self.plan_speed_mps.max(0.5)).clamp(0.0, 1.25)
            } else {
                1.0
            };
            let v = (self.flow_lpm * k / 60.0 * dt).min(self.liquid_l);
            self.liquid_l -= v;
            self.sprayed_l += v;
            self.pending_l += v;
            // 운용 기준(살포하는 동안만 센다)
            let nospray = self.in_no_spray(pos.x, pos.y);
            let outside = !nospray && !self.in_field(pos.x, pos.y);
            let lg = &mut self.log;
            if nospray {
                lg.nospray_s += dt;
            }
            lg.spraying_s += dt;
            if self.height_above_crop < ops.alt_above_crop_m[0] {
                lg.alt_low_s += dt;
            }
            if self.height_above_crop > ops.alt_above_crop_m[1] {
                lg.alt_high_s += dt;
            }
            if speed > ops.speed_max_mps {
                lg.fast_s += dt;
            }
            if self.wind_avg.length() > ops.wind_max_mps {
                lg.wind_s += dt;
            }
            if speed < ops.stop_speed_mps {
                lg.stop_s += dt;
            } else if turn > ops.turn_rate_dps {
                lg.turn_s += dt;
            }
            if outside {
                lg.outside_s += dt;
            }
            if vel.z > CLIMB_SPRAY_MPS {
                lg.climb_s += dt;
            }
            if let Some([near, far]) = ops.pilot_range_m {
                let d = DVec2::new(pos.x - self.map.pilot[0], pos.y - self.map.pilot[1]).length();
                if d < near {
                    lg.near_s += dt;
                } else if d > far {
                    lg.far_s += dt;
                }
            }
            if let Some(tol) = ops.contour_tol_deg {
                if speed >= ops.stop_speed_mps {
                    let dir = DVec2::new(vel.x, vel.y) / speed;
                    if self
                        .off_contour_deg(pos.x, pos.y, dir)
                        .is_some_and(|a| a > tol)
                    {
                        self.log.across_s += dt;
                    }
                }
            }
        }

        self.pending_ticks += 1;
        if self.pending_ticks >= DEPOSIT_EVERY {
            self.pending_ticks = 0;
            if self.pending_l > 0.0 {
                let vol = std::mem::take(&mut self.pending_l);
                let v2 = DVec2::new(vel.x, vel.y);
                let dir = (v2.length() > 0.3).then(|| v2.normalize());
                self.deposit(
                    DVec2::new(pos.x, pos.y),
                    dir,
                    v2,
                    nozzle_h,
                    DVec2::new(wind.x, wind.y),
                    vol,
                );
            } else {
                // 살포가 멈췄다가 다시 시작하면(다음 줄) 내려앉는 자리를 새로 잡는다
                self.landing_smooth.clear();
            }
        }
    }

    /// 방울 무리마다 내려앉는 자리: 굵은 방울은 노즐 막대 가운데에서, 작은 방울은 막대 양끝·가운데에서 출발한다
    /// (작은 방울은 막대 끝에서 하강풍 가장자리로 빠져나가 바람을 타기 쉽다)
    fn landings(&mut self, dir: Option<DVec2>, vel: DVec2, h: f64, wind: DVec2) -> Vec<Landing> {
        use crate::droplet as d;
        let sw = self.swath_now_m;
        let q = |v: f64, k: f64| (v / k).round() as i32;
        let key: LandingKey = [
            q(h, 0.1),
            q(vel.x, 0.2),
            q(vel.y, 0.2),
            q(wind.x, 0.2),
            q(wind.y, 0.2),
            q(sw, 0.25),
        ];
        if let Some((k, v)) = &self.landing_cache {
            if *k == key {
                return v.clone();
            }
        }
        let ws = wind.length();
        let across = dir.map_or(DVec2::X, |u| u.perp());
        let half = d::nozzle_half(sw);
        let mut out = vec![];
        for b in d::bins(self.cfg.droplet_um, self.cfg.fine_fraction) {
            let starts: &[f64] = if b.fine { &[-1.0, 0.0, 1.0] } else { &[0.0] };
            let jet = if b.fine { d::JET_FINE } else { d::JET_COARSE };
            for &k in starts {
                let st = across * (k * half);
                let (p, t) = d::landing(h, st, vel, wind, sw, b.settle, jet);
                out.push(Landing {
                    // 막대 위 출발 자리는 살포 자국(살포폭) 모양에 이미 들어 있으므로 옮긴 만큼만
                    off: p - st,
                    spread: d::turbulent_spread(ws, t),
                    weight: b.weight / starts.len() as f64,
                    fine: b.fine,
                });
            }
        }
        self.landing_cache = Some((key, out.clone()));
        out
    }

    /// 뿌린 양을 쌓는다: 방울 무리마다 화면 물방울과 같은 공기 흐름(바람·하강풍·소용돌이)으로 내려앉는 자리를 구해,
    /// 굵은 방울은 살포 자국(살포폭) 모양으로, 작은 방울은 난류로 퍼진 둥근 모양으로
    fn deposit(
        &mut self,
        at: DVec2,
        dir: Option<DVec2>,
        vel: DVec2,
        h: f64,
        wind: DVec2,
        vol: f64,
    ) {
        let sigma = self.swath_now_m / 4.0;
        let mut lost = 0.0;
        let mut ls = self.landings(dir, vel, h, wind);
        // 내려앉는 자리를 부드럽게(뿌리기 시작할 때는 바로 그 자리에서)
        let a = (DEPOSIT_EVERY as f64 * crate::sim::DT) / LANDING_SMOOTH_S;
        if self.landing_smooth.len() != ls.len() {
            self.landing_smooth = ls.iter().map(|l| l.off).collect();
        }
        for (l, sm) in ls.iter_mut().zip(self.landing_smooth.iter_mut()) {
            *sm += (l.off - *sm) * a.min(1.0);
            l.off = *sm;
        }
        for l in ls {
            let v = vol * l.weight;
            if v <= 0.0 {
                continue;
            }
            // 굵은 방울은 살포 자국(살포폭 삼각형 — 이웃 줄과 겹쳐 고르게 되는 모양)을 내려앉는 자리로 옮겨 쌓는다.
            // 둥글게 퍼뜨리면 줄 간격과 맞지 않아 줄무늬가 생긴다. 작은 방울은 난류로 퍼진 둥근 모양으로
            lost += if l.fine {
                self.grid.deposit(at + l.off, sigma + l.spread, v)
            } else {
                self.grid
                    .deposit_swath(at + l.off, dir, self.swath_now_m, v)
            };
        }
        self.lost_l += lost;
    }

    /// 결과 통계
    pub fn stats(&self) -> SprayStats {
        let q = self.rules.quality;
        let g = &self.grid;
        let cell_ha = g.cell * g.cell / 10_000.0;
        let mut n = 0usize;
        let (mut sum, mut sq) = (0.0f64, 0.0f64);
        let (mut ok, mut under, mut over) = (0usize, 0usize, 0usize);
        let mut in_field_l = 0.0;
        let mut outside_l = 0.0;
        let mut zone_l = vec![0.0f64; self.map.zones.len()];
        for k in 0..g.l.len() {
            let l = g.l[k] as f64;
            if g.field_of[k] >= 0 {
                let rate = l / cell_ha;
                n += 1;
                sum += rate;
                sq += rate * rate;
                in_field_l += l;
                let r = rate / q.target_rate_lpha;
                if r < q.under_ratio {
                    under += 1;
                } else if r > q.over_ratio {
                    over += 1;
                } else if (r - 1.0).abs() <= q.ok_band {
                    ok += 1;
                }
            } else {
                outside_l += l;
            }
            if g.zone_of[k] >= 0 {
                zone_l[g.zone_of[k] as usize] += l;
            }
        }
        let nf = n.max(1) as f64;
        let mean = sum / nf;
        let sd = (sq / nf - mean * mean).max(0.0).sqrt();
        let ok_ratio = ok as f64 / nf;
        let under_ratio = under as f64 / nf;
        SprayStats {
            field_area_m2: n as f64 * g.cell * g.cell,
            target_rate_lpha: q.target_rate_lpha,
            mean_rate_lpha: mean,
            cv: if mean > 0.0 { sd / mean } else { 0.0 },
            ok_ratio,
            under_ratio,
            over_ratio: over as f64 / nf,
            sprayed_l: self.sprayed_l,
            in_field_l,
            outside_l: outside_l + self.lost_l,
            zones: self
                .map
                .zones
                .iter()
                .zip(zone_l)
                .map(|(z, l)| ZoneDrift {
                    id: z.id.clone(),
                    name: z.name.clone(),
                    kind: z.kind.clone(),
                    liters: l,
                })
                .collect(),
            log: self.log,
            pass: ok_ratio >= q.pass_ok_area && under_ratio <= q.pass_under_area,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ZoneDrift {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub liters: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SprayStats {
    pub field_area_m2: f64,
    pub target_rate_lpha: f64,
    pub mean_rate_lpha: f64,
    /// 변동계수(필지 안 살포량의 표준편차 / 평균)
    pub cv: f64,
    /// 적정·미살포·과다 면적 비율
    pub ok_ratio: f64,
    pub under_ratio: f64,
    pub over_ratio: f64,
    pub sprayed_l: f64,
    pub in_field_l: f64,
    /// 필지 밖으로 나간 양(격자 밖으로 멀리 간 것 포함)
    pub outside_l: f64,
    /// 민감 구역별로 들어간 양
    pub zones: Vec<ZoneDrift>,
    pub log: SprayLog,
    pub pass: bool,
}

#[cfg(test)]
pub fn test_spray() -> Spray {
    let map = SprayMap::from_json(include_str!("../../../maps/practice-paddy.json")).unwrap();
    let rules = SprayRules::from_json(include_str!("../../../rules/spray-basic.json")).unwrap();
    let cfg = SprayConfig {
        tank_l: 10.0,
        max_flow_lpm: 2.0,
        swath_m: 5.0,
        ref_height_m: 2.5,
        droplet_um: 200.0,
        fine_fraction: 0.08,
        battery_wh: Some(900.0),
        reserve_pct: 30.0,
        electronics_w: 120.0,
    };
    Spray::new(cfg, map, rules, 28.0)
}

/// 산림 방제 연습장(산비탈 소나무림)과 같은 10L 기체
#[cfg(test)]
pub fn test_forest() -> Spray {
    let map = SprayMap::from_json(include_str!("../../../maps/forest-pest.json")).unwrap();
    let rules = SprayRules::from_json(include_str!("../../../rules/forest-pest.json")).unwrap();
    let mut s = test_spray();
    let t = std::sync::Arc::new(crate::terrain::Terrain::generate(
        map.terrain.as_ref().unwrap(),
    ));
    s = Spray::new(s.cfg, map, rules, s.dry_mass_kg + s.cfg.tank_l);
    s.terrain = Some(t);
    s
}

/// 다랑이(계단식 논)·전선 연습장과 같은 10L 기체
#[cfg(test)]
pub fn test_terrace() -> Spray {
    let map = SprayMap::from_json(include_str!("../../../maps/terrace-paddy.json")).unwrap();
    let rules = SprayRules::from_json(include_str!("../../../rules/spray-basic.json")).unwrap();
    let s = test_spray();
    let t = std::sync::Arc::new(crate::terrain::Terrain::generate(
        map.terrain.as_ref().unwrap(),
    ));
    let mut s = Spray::new(s.cfg, map, rules, s.dry_mass_kg + s.cfg.tank_l);
    s.terrain = Some(t);
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 기체를 직선으로 움직이며 뿌린다(물리 없이)
    fn fly_line(s: &mut Spray, from: DVec2, to: DVec2, alt: f64, speed: f64, wind: DVec3) {
        let d = (to - from).length();
        let dir = (to - from) / d;
        let dt = 0.001;
        let steps = (d / speed / dt) as usize;
        let heading = dir.x.atan2(dir.y);
        for k in 0..steps {
            let p = from + dir * speed * (k as f64 * dt);
            let pos = DVec3::new(p.x, p.y, alt + 0.55);
            let vel = DVec3::new(dir.x * speed, dir.y * speed, 0.0);
            s.step(pos, vel, heading, false, true, alt, wind, dt);
        }
    }

    #[test]
    fn maps_and_rules_parse_and_grid_covers_field() {
        let s = test_spray();
        assert!(s.grid.nx > 100 && s.grid.ny > 100);
        let st = s.stats();
        // 연습 논 50m × 60m = 0.3ha
        assert!(
            (st.field_area_m2 - 3000.0).abs() < 60.0,
            "{}",
            st.field_area_m2
        );
        assert!(inside(&s.map.fields[0].polygon, 0.0, 30.0));
        assert!(!inside(&s.map.fields[0].polygon, 0.0, 0.0));
    }

    #[test]
    fn liquid_mass_and_flow() {
        let mut s = test_spray();
        assert!((s.dry_mass_kg - 18.0).abs() < 1e-9);
        s.fill(20.0);
        assert_eq!(s.liquid_l, 10.0, "탱크 용량까지만");
        assert!((s.mass_kg() - 28.0).abs() < 1e-9);
        // 목표 8L/ha, 4m/s, 5m 폭 → 0.96 L/min
        assert!((Spray::flow_for(&s.cfg, 8.0, 4.0) - 0.96).abs() < 1e-9);
        s.on = true;
        let crop = 0.8;
        fly_line(
            &mut s,
            DVec2::new(0.0, 10.0),
            DVec2::new(0.0, 60.0),
            crop + 2.5,
            4.0,
            DVec3::ZERO,
        );
        // 12.5초 동안 약 0.2L 뿌림, 무게도 그만큼 줄어든다
        assert!(
            (s.sprayed_l - s.flow_lpm / 60.0 * 12.5).abs() < 0.01,
            "{}",
            s.sprayed_l
        );
        assert!((s.mass_kg() - (28.0 - s.sprayed_l)).abs() < 1e-9);
    }

    #[test]
    fn parallel_passes_cover_field_evenly_without_wind() {
        let mut s = test_spray();
        s.fill(10.0);
        s.on = true;
        let crop = 0.8;
        let alt = crop + 2.5;
        // 살포폭 5m 간격으로 왕복(가장자리 반 폭 안쪽에서 시작), 4m/s
        let mut x = -22.5;
        let mut up = true;
        while x <= 22.6 {
            let (a, b) = if up { (4.0, 68.0) } else { (68.0, 4.0) };
            fly_line(
                &mut s,
                DVec2::new(x, a),
                DVec2::new(x, b),
                alt,
                4.0,
                DVec3::ZERO,
            );
            x += 5.0;
            up = !up;
        }
        let st = s.stats();
        println!(
            "적정 {:.2} 미살포 {:.3} 과다 {:.3} 평균 {:.2}L/ha cv {:.2} 밖 {:.3}L",
            st.ok_ratio, st.under_ratio, st.over_ratio, st.mean_rate_lpha, st.cv, st.outside_l
        );
        assert!(
            st.ok_ratio > 0.8,
            "적정 {:.2} 평균 {:.1}L/ha cv {:.2}",
            st.ok_ratio,
            st.mean_rate_lpha,
            st.cv
        );
        assert!(st.under_ratio < 0.05, "미살포 {:.3}", st.under_ratio);
        assert!(st.pass);
        // 바람이 없으면 시설하우스로 가는 약은 거의 없다
        assert!(st.zones[0].liters < 0.001, "{}", st.zones[0].liters);
    }

    #[test]
    fn crosswind_drifts_toward_greenhouse() {
        let mut calm = test_spray();
        let mut windy = test_spray();
        for s in [&mut calm, &mut windy] {
            s.fill(10.0);
            s.on = true;
        }
        let alt = 0.8 + 2.5;
        // 하우스 쪽(오른쪽) 경계 가까이 한 줄
        let wind = DVec3::new(2.5, 0.0, 0.0);
        fly_line(
            &mut calm,
            DVec2::new(22.5, 10.0),
            DVec2::new(22.5, 60.0),
            alt,
            4.0,
            DVec3::ZERO,
        );
        fly_line(
            &mut windy,
            DVec2::new(22.5, 10.0),
            DVec2::new(22.5, 60.0),
            alt,
            4.0,
            wind,
        );
        let (c, w) = (calm.stats(), windy.stats());
        assert!(
            w.zones[0].liters > c.zones[0].liters + 0.001,
            "바람 {} 무풍 {}",
            w.zones[0].liters,
            c.zones[0].liters
        );
        assert!(w.outside_l > c.outside_l);
        // 높이 띄우면 더 날린다
        let mut high = test_spray();
        high.fill(10.0);
        high.on = true;
        fly_line(
            &mut high,
            DVec2::new(22.5, 10.0),
            DVec2::new(22.5, 60.0),
            0.8 + 5.0,
            4.0,
            wind,
        );
        assert!(high.stats().zones[0].liters > w.zones[0].liters);
    }

    #[test]
    fn violations_are_counted_while_spraying() {
        let mut s = test_spray();
        s.fill(10.0);
        s.on = true;
        // 너무 높고 빠르게, 바람 4m/s
        fly_line(
            &mut s,
            DVec2::new(0.0, 10.0),
            DVec2::new(0.0, 40.0),
            0.8 + 4.0,
            6.0,
            DVec3::new(0.0, 4.0, 0.0),
        );
        let lg = s.stats().log;
        assert!(
            lg.alt_high_s > 4.0 && lg.fast_s > 4.0 && lg.wind_s > 4.0,
            "{lg:?}"
        );
        assert!(lg.alt_low_s == 0.0 && lg.outside_s == 0.0);
        // 끄면 세지 않는다
        s.on = false;
        let before = s.log.spraying_s;
        fly_line(
            &mut s,
            DVec2::new(0.0, 40.0),
            DVec2::new(0.0, 50.0),
            0.8 + 4.0,
            6.0,
            DVec3::ZERO,
        );
        assert_eq!(s.log.spraying_s, before);
        // 필지 밖에서 뿌리면 센다
        s.on = true;
        fly_line(
            &mut s,
            DVec2::new(-30.0, 20.0),
            DVec2::new(-30.0, 30.0),
            0.8 + 2.5,
            3.0,
            DVec3::ZERO,
        );
        assert!(s.log.outside_s > 2.0);
    }

    /// 지형을 따라(수관 위 `above` m) 직선으로 날며 뿌린다
    fn fly_over(s: &mut Spray, from: DVec2, to: DVec2, above: f64, speed: f64) {
        let d = (to - from).length();
        let dir = (to - from) / d;
        let dt = 0.001;
        let steps = (d / speed / dt) as usize;
        let heading = dir.x.atan2(dir.y);
        for k in 0..steps {
            let p = from + dir * speed * (k as f64 * dt);
            let alt = s.crop_height_at(p.x, p.y) + above;
            let pos = DVec3::new(p.x, p.y, alt + 0.55);
            let vel = DVec3::new(dir.x * speed, dir.y * speed, 0.0);
            s.step(pos, vel, heading, false, true, alt, DVec3::ZERO, dt);
        }
    }

    #[test]
    fn forest_terrain_stand_and_canopy() {
        let s = test_forest();
        let t = s.terrain.clone().unwrap();
        // 이착륙장(임도)은 높이 0, 임분은 산비탈(아래 끝 → 위 끝 15m 넘게 오름)
        assert!(t.height(0.0, 0.0).abs() < 0.3);
        let (lo, hi) = (t.height(0.0, 35.0), t.height(0.0, 105.0));
        assert!(
            lo > 2.0 && hi - lo > 15.0 && hi - lo < 25.0,
            "임분 {lo}~{hi}"
        );
        // 작물(수관) 높이 = 지면 + 12m, 임분 밖은 지면
        assert!((s.crop_height_at(0.0, 70.0) - t.height(0.0, 70.0) - 12.0).abs() < 1e-9);
        assert!((s.crop_height_at(0.0, -25.0) - t.height(0.0, -25.0)).abs() < 1e-9);
        // 임분: 키가 고른 소나무(꼭대기가 수관보다 0.5m 넘게 솟지 않음), 피해목 5~20%
        let stand = &s.map.fields[0].polygon;
        let in_stand: Vec<_> = t
            .trees
            .iter()
            .filter(|tr| inside(stand, tr.x, tr.y))
            .collect();
        assert!(in_stand.len() > 400, "임분 나무 {}", in_stand.len());
        assert!(in_stand.iter().all(|tr| tr.kind != 1 && tr.height <= 12.5));
        let dmg = in_stand.iter().filter(|tr| tr.kind == 2).count() as f64 / in_stand.len() as f64;
        assert!((0.05..0.2).contains(&dmg), "피해목 {dmg}");
        // 임분 둘레 15m 안 나무도 수관보다 크게 솟지 않는다. 밭·마을·임도에는 나무가 없다
        for tr in &t.trees {
            if tr.x > -65.0
                && tr.x < 65.0
                && tr.y > 20.0
                && tr.y < 120.0
                && !inside(stand, tr.x, tr.y)
            {
                assert!(tr.height <= 12.31, "둘레 나무 {}m", tr.height);
            }
            for z in &s.map.zones[..3] {
                assert!(!inside(&z.polygon, tr.x, tr.y), "{} 안에 나무", z.name);
            }
            assert!(tr.y > 6.0, "임도·밭에 나무 ({}, {})", tr.x, tr.y);
        }
    }

    #[test]
    fn forest_plan_flow_uses_swath_at_plan_height() {
        let s = test_forest();
        // 수관 위 4m → 노즐 4.3m ÷ 기준 2.5m = 1.72 → 1.6배(8m)
        assert!((s.plan_swath_m - 8.0).abs() < 1e-9);
        assert!((s.plan_speed_mps - 4.0).abs() < 1e-9);
        // 10L/ha × 4m/s × 8m × 60 ÷ 10,000 = 1.92 L/min
        assert!((s.flow_lpm - 1.92).abs() < 1e-9, "{}", s.flow_lpm);
    }

    #[test]
    fn forest_contour_lines_and_pilot_distance() {
        // 등고선을 따라(동서) 뿌리면 가로지름 0, 비탈 위아래(남북)로 뿌리면 거의 전부 가로지름
        let mut s = test_forest();
        s.fill(10.0);
        s.on = true;
        fly_over(
            &mut s,
            DVec2::new(-45.0, 60.0),
            DVec2::new(45.0, 60.0),
            4.0,
            4.0,
        );
        assert!(s.log.spraying_s > 20.0);
        assert!(
            s.log.across_s < 0.05 * s.log.spraying_s,
            "등고선 {:?}",
            s.log
        );
        assert!(s.log.alt_low_s + s.log.alt_high_s < 0.01, "{:?}", s.log);
        assert_eq!(s.log.near_s + s.log.far_s, 0.0);
        let mut s = test_forest();
        s.fill(10.0);
        s.on = true;
        fly_over(
            &mut s,
            DVec2::new(0.0, 40.0),
            DVec2::new(0.0, 100.0),
            4.0,
            4.0,
        );
        assert!(s.log.across_s > 0.9 * s.log.spraying_s, "비탈 {:?}", s.log);
        // 조종자(-22, -2) 20m 안에서 뿌리면 가깝다, 150m 넘으면 멀다
        let mut s = test_forest();
        s.fill(10.0);
        s.on = true;
        fly_over(
            &mut s,
            DVec2::new(-30.0, 5.0),
            DVec2::new(-14.0, 5.0),
            4.0,
            4.0,
        );
        assert!(s.log.near_s > 2.0, "{:?}", s.log);
        let mut s = test_forest();
        s.fill(10.0);
        s.on = true;
        fly_over(
            &mut s,
            DVec2::new(40.0, 150.0),
            DVec2::new(80.0, 150.0),
            4.0,
            4.0,
        );
        assert!(s.log.far_s > 5.0, "{:?}", s.log);
    }

    #[test]
    fn forest_contour_passes_cover_the_stand() {
        // 아래쪽부터 등고선을 따라 8m 간격(계획 살포폭)으로 왕복하면 적정 면적이 대부분
        let mut s = test_forest();
        s.fill(10.0);
        let lines = 9;
        for k in 0..lines {
            let y = 35.0 + 70.0 / lines as f64 * (k as f64 + 0.5);
            let (a, b) = if k % 2 == 0 {
                (-56.0, 56.0)
            } else {
                (56.0, -56.0)
            };
            s.on = true;
            fly_over(&mut s, DVec2::new(a, y), DVec2::new(b, y), 4.0, 4.0);
            s.on = false;
        }
        let st = s.stats();
        eprintln!(
            "산림: 뿌림 {:.2}L 평균 {:.1}L/ha 적정 {:.2} 미살포 {:.2} 과다 {:.2}",
            st.sprayed_l, st.mean_rate_lpha, st.ok_ratio, st.under_ratio, st.over_ratio
        );
        assert!(st.ok_ratio >= 0.75, "적정 {}", st.ok_ratio);
        assert!(st.under_ratio <= 0.08, "미살포 {}", st.under_ratio);
        assert!(st.sprayed_l < 10.0, "한 탱크 안: {}", st.sprayed_l);
    }

    /// 다랑이: 단마다 1.6m씩 높고 단 안은 평평. 전선 아래 제외 구역은 필지 면적에서 빠지고, 뿌리면 위반으로 센다
    #[test]
    fn terraces_step_up_and_no_spray_strip_is_excluded() {
        let mut s = test_terrace();
        for k in 0..5 {
            let y = 6.0 + 11.0 * k as f64 + 5.5;
            let top = s.crop_height_at(0.0, y);
            let want = 1.6 * (k + 1) as f64 + 0.8;
            assert!(
                (top - want).abs() < 0.15,
                "{}단: {top:.2} (기대 {want:.2})",
                k + 1
            );
            // 단 안은 평평(동서·남북 3m 사이 0.1m 안)
            assert!((s.crop_height_at(-15.0, y - 3.0) - top).abs() < 0.1);
        }
        // 필지 면적: 5단 × 50m × 9.2m에서 전선 아래(11m 폭) 빼고
        let st = s.stats();
        let want = 5.0 * 9.2 * (50.0 - 11.0);
        assert!(
            (st.field_area_m2 - want).abs() < 80.0,
            "{} vs {want}",
            st.field_area_m2
        );
        // 1단 논을 동서로 가로질러 뿌리면 전선 아래를 지나는 동안 제외 구역 살포로 센다
        s.fill(10.0);
        s.on = true;
        let y = 11.5;
        let alt = s.crop_height_at(0.0, y) + 2.5;
        fly_line(
            &mut s,
            DVec2::new(-20.0, y),
            DVec2::new(24.0, y),
            alt,
            4.0,
            DVec3::ZERO,
        );
        let lg = s.stats().log;
        assert!(lg.nospray_s > 2.0 && lg.nospray_s < 3.0, "{lg:?}");
        assert!(lg.outside_s < 0.1, "제외 구역은 필지 밖이 아니다: {lg:?}");
        // 전선(높이 12m)에서 멀리 날았으니 전선 접근은 0
        assert_eq!(lg.near_wire_s, 0.0);
        // 전선 높이 가까이로 올라가 날면 전선 접근(전선이 지나는 y=20 근처의 전선 높이)
        let wire_z = s.wire_lines()[0]
            .iter()
            .min_by(|a, b| (a.y - 20.0).abs().total_cmp(&(b.y - 20.0).abs()))
            .unwrap()
            .z;
        fly_line(
            &mut s,
            DVec2::new(10.0, 20.0),
            DVec2::new(24.0, 20.0),
            wire_z - 2.0,
            2.0,
            DVec3::ZERO,
        );
        assert!(s.stats().log.near_wire_s > 1.0);
    }
}
