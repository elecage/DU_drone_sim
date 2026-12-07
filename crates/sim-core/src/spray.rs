//! 방제(약제 살포) 모델.
//!
//! - 살포 장치: 탱크(L), 펌프 유량(L/min), 살포 켜기·끄기. 약액 무게(1kg/L)가 기체 질량에 더해져
//!   뿌릴수록 가벼워진다(`Sim`이 매 스텝 `airframe.mass_kg`를 고친다).
//! - 살포 분포: 필지를 격자(`cell_m`)로 나누고, 20ms마다 그동안 뿌린 양을 기체 아래(바람에 밀린 자리)에
//!   가우시안 모양(σ = 살포폭/4)으로 나눠 쌓는다. 살포폭은 작물 위 높이에 비례(기준 높이에서 `swath_m`).
//! - 비산: 큰 입자(대부분)는 다운워시에 눌려 빨리 떨어지고, 작은 입자(`fine_fraction`)는 천천히 떨어져
//!   바람에 멀리 밀린다 → 필지 밖·민감 구역(시설하우스 등)으로 나간 양을 따로 센다.
//! - 운용 기준 위반(고도·속도·풍속·정지/선회 중 살포·필지 밖 살포)은 살포하는 동안의 시간으로 센다.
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
                if let Some(f) = map.fields.iter().position(|f| inside(&f.polygon, cx, cy)) {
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
}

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
    /// 지금 실제로 나오고 있는지(스위치·시동·비행·약액)
    pub flowing: bool,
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
}

/// 몇 스텝마다 쌓을지(1kHz → 50Hz)
const DEPOSIT_EVERY: u32 = 20;

impl Spray {
    /// `full_mass_kg`: 기체 JSON의 이륙 중량(약제 가득). 빈 무게 = 이것 - 탱크 용량
    pub fn new(cfg: SprayConfig, map: SprayMap, rules: SprayRules, full_mass_kg: f64) -> Self {
        let grid = Grid::new(&map);
        let plan = rules.operation.speed_max_mps * 0.95;
        let flow = Self::flow_for(&cfg, rules.quality.target_rate_lpha, plan);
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
            flowing: false,
            height_above_crop: 0.0,
            swath_now_m: cfg.swath_m,
            sprayed_l: 0.0,
            lost_l: 0.0,
            log: SprayLog::default(),
            pending_l: 0.0,
            pending_ticks: 0,
            last_heading: None,
        }
    }

    /// 목표 살포량(L/ha)을 속도(m/s)·기준 살포폭으로 맞추는 유량(L/min)
    pub fn flow_for(cfg: &SprayConfig, rate_lpha: f64, speed_mps: f64) -> f64 {
        (rate_lpha * speed_mps * cfg.swath_m * 60.0 / 10_000.0).clamp(0.0, cfg.max_flow_lpm)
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
        self.pending_l = 0.0;
        self.pending_ticks = 0;
    }

    /// 그 자리의 작물 높이(필지 밖은 0)
    pub fn crop_height_at(&self, x: f64, y: f64) -> f64 {
        self.map
            .fields
            .iter()
            .find(|f| inside(&f.polygon, x, y))
            .map_or(0.0, |f| f.crop_height_m)
    }

    fn in_field(&self, x: f64, y: f64) -> bool {
        self.map.fields.iter().any(|f| inside(&f.polygon, x, y))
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
        self.swath_now_m = self.cfg.swath_m * (nozzle_h / self.cfg.ref_height_m).clamp(0.5, 1.6);
        let speed = DVec2::new(vel.x, vel.y).length();
        let ops = self.rules.operation;
        // 속도 연동이면 멈춘(정지 기준 미만) 동안은 나오지 않는다
        let linked_stop = self.speed_link && speed < ops.stop_speed_mps;
        self.flowing = self.on && armed && !on_ground && self.liquid_l > 0.0 && !linked_stop;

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
            let outside = !self.in_field(pos.x, pos.y);
            let lg = &mut self.log;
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
            if DVec2::new(wind.x, wind.y).length() > ops.wind_max_mps {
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
                    nozzle_h,
                    DVec2::new(wind.x, wind.y),
                    vol,
                );
            }
        }
    }

    /// 입자 크기(μm)별 낙하 속도(m/s, 정지 공기). 100μm ≈ 0.27, 200μm ≈ 0.7, 300μm ≈ 1.1
    fn settle_mps(d_um: f64) -> f64 {
        (0.0043 * d_um - 0.16).max(0.1)
    }

    fn deposit(&mut self, at: DVec2, dir: Option<DVec2>, h: f64, wind: DVec2, vol: f64) {
        let sigma = self.swath_now_m / 4.0;
        // 큰 입자: 다운워시에 눌려 빨리 떨어진다(낮을수록 강하게)
        let v_main = Self::settle_mps(self.cfg.droplet_um) + 2.5 * (-h / 3.0).exp();
        let v_fine = 0.25;
        let f = self.cfg.fine_fraction.clamp(0.0, 0.5);
        let off_main = wind * (h / v_main);
        let off_fine = wind * (h / v_fine);
        let lost_main =
            self.grid
                .deposit_swath(at + off_main, dir, self.swath_now_m, vol * (1.0 - f));
        let lost_fine = self.grid.deposit(
            at + off_fine,
            sigma * 1.5 + off_fine.length() * 0.3,
            vol * f,
        );
        self.lost_l += lost_main + lost_fine;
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
    };
    Spray::new(cfg, map, rules, 28.0)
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
}
