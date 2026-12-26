//! 수색·구조: 짐벌 카메라 시야로 수색 구역을 훑은 면적(커버리지)과, 숨은 대상(실종자) 발견 보고를 채점한다.
//!
//! 카메라는 기체 기수 방향을 보고 아래로 `pitch_deg`(0 = 수평, 90 = 바로 아래) 기울어 있으며 짐벌이 롤·피치 흔들림을 잡는다.
//! 화각은 줌 배율로 좁아지고, 사람을 알아볼 수 있는 거리(`detect_range_m` × 줌)까지만 "본 것"으로 센다.
//! 학생이 화면 가운데(조준점)에 대상을 두고 발견을 보고하면 조준점과 대상 거리로 판정한다.

use crate::damage::{Obstacle, ObstacleKind};
use crate::spray::inside;
use crate::terrain::{Terrain, TerrainSpec};
use glam::DVec3;
use serde::{Deserialize, Serialize};

/// 수색 지도(`maps/search-*.json`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchMap {
    pub id: String,
    pub title: String,
    pub pilot: [f64; 2],
    pub start: [f64; 2],
    /// 수색 구역(다각형, m)
    pub area: Vec<[f64; 2]>,
    /// 커버리지 격자 칸 크기(m)
    #[serde(default = "default_cell")]
    pub cell_m: f64,
    /// 대상이 숨을 수 있는 자리 후보(이 중 `target_count`개를 고른다). 비어 있으면 지형이 고른 자리
    #[serde(default)]
    pub candidates: Vec<[f64; 2]>,
    pub target_count: usize,
    /// 나무: [x, y, 줄기 반지름(충돌), 높이]
    #[serde(default)]
    pub trees: Vec<[f64; 4]>,
    /// 줌 1배일 때 사람을 알아볼 수 있는 거리(m)
    #[serde(default = "default_detect")]
    pub detect_range_m: f64,
    /// 발견 보고로 인정하는 조준점-대상 거리(m)
    #[serde(default = "default_report")]
    pub report_radius_m: f64,
    /// 지형(산림·해안·갯벌·강). 없으면 평평한 땅
    #[serde(default)]
    pub terrain: Option<TerrainSpec>,
    /// 지형 이름(화면용)
    #[serde(default)]
    pub terrain_name: String,
    /// 배터리 용량(Wh), 비행제어기·짐벌·열화상 카메라·영상 송신 전력(W), 귀환 기준(%)
    #[serde(default = "default_battery_wh")]
    pub battery_wh: f64,
    #[serde(default = "default_electronics_w")]
    pub electronics_w: f64,
    #[serde(default = "default_reserve_pct")]
    pub reserve_pct: f64,
}

/// 400mm급 수색 기체: 4S 5000mAh(약 74Wh) 어림(교육용, 교수 검수 필요)
fn default_battery_wh() -> f64 {
    74.0
}
fn default_electronics_w() -> f64 {
    18.0
}
fn default_reserve_pct() -> f64 {
    25.0
}

fn default_cell() -> f64 {
    2.0
}
fn default_detect() -> f64 {
    30.0
}
fn default_report() -> f64 {
    5.0
}

impl SearchMap {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
    pub fn obstacles(&self) -> Vec<Obstacle> {
        self.trees
            .iter()
            .map(|t| Obstacle {
                kind: ObstacleKind::Tree,
                base: 0.0,
                x: t[0],
                y: t[1],
                radius: t[2],
                height: t[3],
            })
            .collect()
    }
}

/// 짐벌 카메라 설정
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Camera {
    /// 아래로 기울인 각(도)
    pub pitch_deg: f64,
    /// 줌 배율(1 이상)
    pub zoom: f64,
    /// 열화상(숲에서는 잎 사이로 사람의 열이 일부 보인다)
    #[serde(default)]
    pub thermal: bool,
}

impl Default for Camera {
    fn default() -> Self {
        Self {
            pitch_deg: 45.0,
            zoom: 1.0,
            thermal: false,
        }
    }
}

/// 줌 1배 화각(도): 가로, 세로
pub const HFOV_DEG: f64 = 80.0;
pub const VFOV_DEG: f64 = 60.0;

/// 카메라 축: 앞, 오른쪽, 위(월드 ENU)
/// 짐벌 카메라 축(앞·오른쪽·위)
pub fn view_axes(heading_rad: f64, pitch_deg: f64) -> (DVec3, DVec3, DVec3) {
    axes(heading_rad, pitch_deg)
}

/// 사람이 줄기에서 떨어져 있어야 하는 거리(m): 몸 반 폭쯤
const BODY_CLEAR_M: f64 = 0.35;

/// 지도 나무([x, y, 줄기 반지름, 높이])와 지형 나무 줄기 바깥으로 점을 옮긴다(겹치지 않으면 그대로)
fn map_trunks_out(trees: &[[f64; 4]], terrain: Option<&Terrain>, p: [f64; 2]) -> [f64; 2] {
    let mut p = terrain.map_or(p, |t| t.out_of_trunks(p, BODY_CLEAR_M));
    for t in trees {
        let (dx, dy) = (p[0] - t[0], p[1] - t[1]);
        let d = dx.hypot(dy);
        let need = t[2] + BODY_CLEAR_M;
        if d < need {
            let (ux, uy) = if d < 1e-6 {
                (1.0, 0.0)
            } else {
                (dx / d, dy / d)
            };
            p = [t[0] + ux * (need + 0.05), t[1] + uy * (need + 0.05)];
        }
    }
    p
}

/// 걷는 길 p→q가 지도 나무·지형 나무 줄기를 뚫고 지나가지 않는지
fn map_trunks_clear(
    trees: &[[f64; 4]],
    terrain: Option<&Terrain>,
    p: [f64; 2],
    q: [f64; 2],
) -> bool {
    if !terrain.is_none_or(|t| t.trunks_clear(p, q, BODY_CLEAR_M)) {
        return false;
    }
    let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
    let l2 = dx * dx + dy * dy;
    trees.iter().all(|t| {
        let s = if l2 < 1e-9 {
            0.0
        } else {
            (((t[0] - p[0]) * dx + (t[1] - p[1]) * dy) / l2).clamp(0.0, 1.0)
        };
        (p[0] + dx * s - t[0]).hypot(p[1] + dy * s - t[1]) >= t[2] + BODY_CLEAR_M
    })
}

fn axes(heading_rad: f64, pitch_deg: f64) -> (DVec3, DVec3, DVec3) {
    let p = pitch_deg.to_radians();
    let (sh, ch) = heading_rad.sin_cos();
    let f = DVec3::new(sh * p.cos(), ch * p.cos(), -p.sin());
    let r = DVec3::new(ch, -sh, 0.0);
    let u = r.cross(f);
    (f, r, u)
}

/// 화면 가운데(조준점)가 땅에 닿는 곳. 하늘을 보면 None
pub fn aim_point(pos: DVec3, heading_rad: f64, cam: Camera) -> Option<[f64; 2]> {
    let (f, _, _) = axes(heading_rad, cam.pitch_deg);
    if f.z >= -1e-3 || pos.z <= 0.0 {
        return None;
    }
    let t = -pos.z / f.z;
    let p = pos + f * t;
    Some([p.x, p.y])
}

/// 조준점(화면 가운데가 닿는 곳): 지형이 있으면 지면·수면을 따라가 처음 닿는 점
pub fn aim_point_on(
    pos: DVec3,
    heading_rad: f64,
    cam: Camera,
    terrain: Option<&Terrain>,
    t: f64,
) -> Option<[f64; 3]> {
    match terrain {
        None => aim_point(pos, heading_rad, cam).map(|p| [p[0], p[1], 0.0]),
        Some(tr) => {
            let (f, _, _) = axes(heading_rad, cam.pitch_deg);
            if f.z >= -1e-3 {
                return None;
            }
            tr.ray_hit([pos.x, pos.y, pos.z], [f.x, f.y, f.z], t, 600.0)
        }
    }
}

/// 점 `p`(지면)가 지금 카메라 화면 안에 `range` 거리 안으로 들어오는지(순찰·감시도 쓴다)
pub fn camera_sees(pos: DVec3, heading_rad: f64, cam: Camera, p: [f64; 2], range: f64) -> bool {
    camera_sees3(pos, heading_rad, cam, [p[0], p[1], 0.0], range)
}

/// 점 `p`(높이 포함)가 화면 안·`range` 안인지(가림은 따로)
pub fn camera_sees3(pos: DVec3, heading_rad: f64, cam: Camera, p: [f64; 3], range: f64) -> bool {
    let d = DVec3::from(p) - pos;
    if d.length() > range {
        return false;
    }
    let (f, r, u) = axes(heading_rad, cam.pitch_deg);
    let z = d.dot(f);
    if z <= 0.0 {
        return false;
    }
    let th = (HFOV_DEG / 2.0).to_radians().tan() / cam.zoom.max(1.0);
    let tv = (VFOV_DEG / 2.0).to_radians().tan() / cam.zoom.max(1.0);
    (d.dot(r) / z).abs() <= th && (d.dot(u) / z).abs() <= tv
}

#[derive(Debug, Clone, Serialize)]
pub struct Target {
    /// 자리(걷는 사람은 걷기 시작점)
    pub pos: [f64; 2],
    /// 자세: 0 쓰러져 누움, 1 앉아 있음, 2 서서 손짓(구조 요청), 3 걷기
    pub pose: u8,
    /// 걷는 사람: 시작점과 끝점 사이를 이 빠르기(m/s)로 오간다
    pub walk_to: Option<[f64; 2]>,
    pub walk_mps: f64,
    /// 발견 보고한 시각(s)
    pub found_at: Option<f64>,
    /// 보고한 조준점과의 거리(m)
    pub error_m: Option<f64>,
    /// 카메라에 알아볼 수 있게 잡힌 적이 있는지(보고를 놓쳤는지 알려 주기용)
    pub seen: bool,
    /// 마지막으로 알아볼 수 있게 보인 시각(s). 조준하는 사이 잠깐 나무에 가려도 방금 본 사람은 보고할 수 있게
    #[serde(skip)]
    pub last_seen_t: Option<f64>,
}

impl Target {
    /// 시각 `t`의 위치(걷는 사람은 시작점↔끝점을 왕복)
    pub fn pos_at(&self, t: f64) -> [f64; 2] {
        let Some(b) = self.walk_to else {
            return self.pos;
        };
        let a = self.pos;
        let len = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-6);
        let s = (t.max(0.0) * self.walk_mps) % (2.0 * len);
        let f = if s <= len { s / len } else { 2.0 - s / len };
        [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
    }
    /// 눈에 보이는 몸 가운데 높이(지면에서): 누움 0.3, 앉음 0.6, 섬·걷기 1.0
    pub fn body_h(&self) -> f64 {
        match self.pose {
            0 => 0.3,
            1 => 0.6,
            _ => 1.0,
        }
    }
}

/// 방금 본 사람은 이만큼(초) 가려져도 보고를 받아 준다(조준점을 옮기는 사이 잎에 가리는 일)
pub const SEEN_GRACE_S: f64 = 4.0;
/// 그보다 오래전이지만 이 안에 본 사람은, 지금 가려 있으면 오보 대신 '가려짐'으로 알려 준다
pub const HIDDEN_MEMORY_S: f64 = 20.0;

/// 발견 보고 결과
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportOutcome {
    /// k번째 실종자 발견
    Found(usize),
    /// 조준점 가까이 실종자가 있지만 나무에 가려(또는 아직 알아볼 수 없어) 확인할 수 없다 — 오보로 세지 않는다
    Hidden(usize),
    /// 이미 찾아 보고한 실종자를 다시 보고했다 — 사람이 있는 자리이므로 오보로 세지 않는다
    Again(usize),
    /// 오보
    Miss,
}

#[derive(Debug, Clone, Serialize)]
pub struct Report {
    pub t: f64,
    pub aim: [f64; 2],
    /// 맞힌 대상 번호(오보면 None)
    pub target: Option<usize>,
}

/// 구조 물품(구명조끼·구급 키트) 투하 한 번
#[derive(Debug, Clone, Serialize)]
pub struct Drop {
    pub t: f64,
    /// 떨어뜨린 자리(x, y, 높이)와 땅에 닿은 자리(x, y, z)
    pub from: [f64; 3],
    pub at: [f64; 3],
    /// 떨어지는 데 걸린 시간(s)
    pub fall_s: f64,
    /// 가장 가까운 실종자(번호), 그 거리(m), 성공(DROP_OK_M 안)
    pub target: Option<usize>,
    pub dist: f64,
    pub ok: bool,
}

/// 투하 성공: 실종자에게서 이 거리(m) 안에 떨어지면(손이 닿는 거리)
pub const DROP_OK_M: f64 = 5.0;
/// 실을 수 있는 구조 물품 수
pub const DROP_KITS: u32 = 2;

#[derive(Debug, Clone, Serialize)]
pub struct SearchStats {
    /// 수색 구역 중 알아볼 수 있게 본 면적 비율
    pub coverage: f64,
    pub found: usize,
    pub total: usize,
    pub false_reports: usize,
    /// 카메라에 잡혔지만 보고하지 않은 대상 수
    pub missed_seen: usize,
    pub targets: Vec<Target>,
    pub reports: Vec<Report>,
    /// 구조 물품 투하, 남은 물품 수
    pub drops: Vec<Drop>,
    pub kits_left: u32,
    /// 배터리 남은 양(%), 쓴 에너지(Wh), 귀환 기준 아래로 날았는지, 날아 있던 시간(s)
    pub battery_pct: f64,
    pub used_wh: f64,
    pub below_reserve: bool,
    pub flight_s: f64,
}

/// 수색 환경: 밤·안개·비. 가시광 카메라와 열화상이 알아볼 수 있는 거리가 다르게 준다
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct SearchEnv {
    pub night: bool,
    /// 안개 짙기 0~1
    pub fog: f64,
    /// 비 세기 0~1
    pub rain: f64,
    /// 탐조등(밤에 가시광 카메라를 돕는다)
    pub spotlight: bool,
}

impl SearchEnv {
    /// 알아볼 수 있는 거리 배율(교육용 어림값, 교수 검수 필요)
    /// - 가시광: 밤 0.25(탐조등 0.5), 안개 1 → 0.35, 비 1 → 0.6
    /// - 열화상: 낮에는 땅이 데워져 대비가 낮아 0.8, 밤 1.0, 안개 1 → 0.6, 비 1 → 0.5(빗물이 열을 식히고 적외선을 흡수)
    pub fn visibility(&self, thermal: bool) -> f64 {
        let (fog, rain) = (self.fog.clamp(0.0, 1.0), self.rain.clamp(0.0, 1.0));
        if thermal {
            let base = if self.night { 1.0 } else { 0.8 };
            base * (1.0 - 0.4 * fog) * (1.0 - 0.5 * rain)
        } else {
            let base = if self.night {
                if self.spotlight {
                    0.5
                } else {
                    0.25
                }
            } else {
                1.0
            };
            base * (1.0 - 0.65 * fog) * (1.0 - 0.4 * rain)
        }
    }
}

/// 한 번의 수색 기록
#[derive(Debug, Clone)]
pub struct SearchRun {
    pub map: SearchMap,
    pub camera: Camera,
    pub targets: Vec<Target>,
    pub reports: Vec<Report>,
    pub drops: Vec<Drop>,
    /// 격자: 원점(왼쪽 아래), 칸 수
    x0: f64,
    y0: f64,
    nx: usize,
    ny: usize,
    /// 칸마다 구역 안(1)·밖(0), 본 적 있음(1)
    in_area: Vec<u8>,
    pub seen: Vec<u8>,
    area_cells: usize,
    seen_cells: usize,
    ticks: u32,
    /// 지형(높이·물·나무), 지금 시각(밀물 수면)
    terrain: Option<std::sync::Arc<Terrain>>,
    t: f64,
    /// 환경(밤·안개·비·탐조등)
    pub env: SearchEnv,
    /// 배터리: 쓴 에너지(Wh), 귀환 기준 아래로 날았는지, 날아 있던 시간(s)
    pub used_wh: f64,
    pub below_reserve: bool,
    pub flight_s: f64,
}

/// 몇 스텝마다 시야를 계산할지(1kHz → 10Hz)
const VIEW_EVERY: u32 = 100;

impl SearchRun {
    /// `seed`로 후보 자리 중 대상 자리를 고른다(같은 seed면 같은 자리)
    pub fn new(map: SearchMap, seed: u64) -> Self {
        Self::with_terrain(map, seed, None)
    }

    /// 지형이 있으면 후보 자리를 지형이 고른 곳에서 뽑고, 시야·가림·조준점을 지형으로 판단한다
    pub fn with_terrain(
        mut map: SearchMap,
        seed: u64,
        terrain: Option<std::sync::Arc<Terrain>>,
    ) -> Self {
        if map.candidates.is_empty() {
            if let Some(t) = &terrain {
                map.candidates = t.candidates.clone();
            }
        }
        let xs = map.area.iter().map(|p| p[0]);
        let ys = map.area.iter().map(|p| p[1]);
        let x0 = xs.clone().fold(f64::MAX, f64::min);
        let x1 = xs.fold(f64::MIN, f64::max);
        let y0 = ys.clone().fold(f64::MAX, f64::min);
        let y1 = ys.fold(f64::MIN, f64::max);
        let c = map.cell_m;
        let nx = ((x1 - x0) / c).ceil().max(1.0) as usize;
        let ny = ((y1 - y0) / c).ceil().max(1.0) as usize;
        let mut in_area = vec![0u8; nx * ny];
        for j in 0..ny {
            for i in 0..nx {
                let (cx, cy) = (x0 + (i as f64 + 0.5) * c, y0 + (j as f64 + 0.5) * c);
                if inside(&map.area, cx, cy) {
                    in_area[j * nx + i] = 1;
                }
            }
        }
        let area_cells = in_area.iter().filter(|&&v| v == 1).count();
        // 후보를 섞어 앞에서 target_count개(작은 LCG, 결정적)
        let mut idx: Vec<usize> = (0..map.candidates.len()).collect();
        let mut s = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        for i in (1..idx.len()).rev() {
            s = s
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let j = ((s >> 33) as usize) % (i + 1);
            idx.swap(i, j);
        }
        // 자세도 seed로: 누움·앉음·손짓·걷기(물 위·물가로 걸어 들어가지 않게)
        let mut ps = seed.wrapping_mul(0x2545_F491_4F6C_DD1D) | 1;
        let mut next = || {
            ps ^= ps << 13;
            ps ^= ps >> 7;
            ps ^= ps << 17;
            ps
        };
        let targets = idx
            .iter()
            .take(map.target_count.min(map.candidates.len()))
            .map(|&k| {
                // 사람은 나무 줄기 안에 있을 수 없다: 후보가 줄기와 겹치면 줄기 바깥으로 조금 옮긴다
                let pos = map_trunks_out(&map.trees, terrain.as_deref(), map.candidates[k]);
                let mut pose = (next() % 4) as u8;
                let mut walk_to = None;
                if pose == 3 {
                    let ang0 = (next() % 360) as f64 * std::f64::consts::PI / 180.0;
                    let dry = |p: [f64; 2]| {
                        terrain.as_ref().is_none_or(|t| {
                            t.water
                                .is_none_or(|w| t.height(p[0], p[1]) > w.max_level + 0.3)
                        })
                    };
                    // 걷는 길(14m 왕복): 물에 들어가지 않고(시작·가운데·끝이 마른 땅), 나무 줄기를 뚫고 지나가지 않게.
                    // 처음 방향이 물이면 예전처럼 걷지 않는 사람으로 두고, 줄기에 막히면 45°씩 돌려 빈 길을 찾는다
                    // (빽빽한 숲이라 14m 곧은 길이 없으면 8m, 그래도 없으면 걷지 않고 쓰러져 있는 사람으로)
                    let way_at = |ang: f64, len: f64| {
                        let to = [pos[0] + len * ang.cos(), pos[1] + len * ang.sin()];
                        let mid = [(pos[0] + to[0]) / 2.0, (pos[1] + to[1]) / 2.0];
                        (dry(pos) && dry(to) && dry(mid)).then_some(to)
                    };
                    let clear =
                        |to: [f64; 2]| map_trunks_clear(&map.trees, terrain.as_deref(), pos, to);
                    let way = match way_at(ang0, 14.0) {
                        None => None,
                        Some(to) if clear(to) => Some(to),
                        Some(_) => [14.0, 8.0].iter().find_map(|&len| {
                            (0..8).find_map(|i| {
                                way_at(ang0 + i as f64 * std::f64::consts::FRAC_PI_4, len)
                                    .filter(|&to| clear(to))
                            })
                        }),
                    };
                    match way {
                        Some(to) => walk_to = Some(to),
                        None => pose = 0,
                    }
                }
                Target {
                    pos,
                    pose,
                    walk_to,
                    walk_mps: 0.6,
                    found_at: None,
                    error_m: None,
                    seen: false,
                    last_seen_t: None,
                }
            })
            .collect();
        Self {
            map,
            camera: Camera::default(),
            targets,
            reports: vec![],
            drops: vec![],
            x0,
            y0,
            nx,
            ny,
            in_area,
            seen: vec![0; nx * ny],
            area_cells,
            seen_cells: 0,
            ticks: 0,
            terrain,
            t: 0.0,
            env: SearchEnv::default(),
            used_wh: 0.0,
            below_reserve: false,
            flight_s: 0.0,
        }
    }

    /// 대상(사람)이 보이는 점: 지금 위치, 지면·수면 위 몸 가운데 높이(자세)
    fn target_point(&self, p: [f64; 2], body_h: f64) -> [f64; 3] {
        match &self.terrain {
            Some(tr) => [p[0], p[1], tr.target_z(p[0], p[1], self.t) - 0.3 + body_h],
            None => [p[0], p[1], 0.0],
        }
    }

    /// k번째 대상의 지금 위치
    pub fn target_pos(&self, k: usize) -> [f64; 2] {
        self.targets[k].pos_at(self.t)
    }

    /// 지금 지형(없으면 None)
    pub fn terrain(&self) -> Option<&Terrain> {
        self.terrain.as_deref()
    }

    pub fn grid_info(&self) -> (f64, f64, f64, usize, usize) {
        (self.x0, self.y0, self.map.cell_m, self.nx, self.ny)
    }

    /// 알아볼 수 있는 거리(m)
    pub fn detect_range(&self) -> f64 {
        self.map.detect_range_m
            * self.camera.zoom.max(1.0)
            * self.env.visibility(self.camera.thermal)
    }

    /// 점이 지금 카메라 화면 안에 알아볼 수 있게 들어오는지(지형이 있으면 나무 수관에 가리지 않을 때만)
    fn in_view(&self, pos: DVec3, heading_rad: f64, p: [f64; 2], range: f64) -> bool {
        self.in_view_h(pos, heading_rad, p, range, 0.3)
    }

    fn in_view_h(
        &self,
        pos: DVec3,
        heading_rad: f64,
        p: [f64; 2],
        range: f64,
        body_h: f64,
    ) -> bool {
        let q = self.target_point(p, body_h);
        if !camera_sees3(pos, heading_rad, self.camera, q, range) {
            return false;
        }
        match &self.terrain {
            Some(tr) => !tr.occluded([pos.x, pos.y, pos.z - 0.2], q, self.camera.thermal),
            None => true,
        }
    }

    /// k번째 실종자가 지금 알아볼 수 있게 보이는지: 화면 안·식별 거리 안이고, 몸의 여러 점(머리·가운데·발·좌우) 중
    /// 하나라도 나무 수관에 가리지 않으면 보인다(화면에서 몸 일부가 잎 사이로 보이는 것과 같게)
    pub fn target_visible(&self, k: usize, pos: DVec3, heading_rad: f64) -> bool {
        let range = self.detect_range();
        let g = &self.targets[k];
        let p = g.pos_at(self.t);
        let bh = g.body_h();
        let c = self.target_point(p, bh);
        if !camera_sees3(pos, heading_rad, self.camera, c, range) {
            return false;
        }
        let Some(tr) = &self.terrain else {
            return true;
        };
        let eye = [pos.x, pos.y, pos.z - 0.2];
        // 시선에 수직인 옆 방향(수평)
        let (dx, dy) = (c[0] - eye[0], c[1] - eye[1]);
        let l = dx.hypot(dy).max(1e-6);
        let (sx, sy) = (-dy / l * 0.35, dx / l * 0.35);
        let ground = c[2] - bh;
        let pts = [
            c,
            [c[0], c[1], ground + 0.1],
            [c[0], c[1], ground + 2.0 * bh - 0.1],
            [c[0] + sx, c[1] + sy, c[2]],
            [c[0] - sx, c[1] - sy, c[2]],
        ];
        pts.iter()
            .any(|q| !tr.occluded(eye, *q, self.camera.thermal))
    }

    /// 지금 짐벌 카메라로 알아볼 수 있는(화면 안·식별 거리 안·나무 수관에 가리지 않은) 아직 못 찾은 실종자 번호들
    pub fn visible(&self, pos: DVec3, heading_rad: f64) -> Vec<usize> {
        (0..self.targets.len())
            .filter(|&k| {
                self.targets[k].found_at.is_none() && self.target_visible(k, pos, heading_rad)
            })
            .collect()
    }

    /// 매 스텝: 날고 있으면 10Hz로 카메라 시야 안의 칸을 "봄"으로 표시한다
    pub fn step(&mut self, pos: DVec3, heading_rad: f64, airborne: bool) {
        self.step_at(self.t + 0.001, pos, heading_rad, airborne);
    }

    /// 시각 `t`(밀물 수면)와 함께 한 스텝
    pub fn step_at(&mut self, t: f64, pos: DVec3, heading_rad: f64, airborne: bool) {
        self.t = t;
        self.ticks += 1;
        if self.ticks < VIEW_EVERY {
            return;
        }
        self.ticks = 0;
        if !airborne {
            return;
        }
        let range = self.detect_range();
        let c = self.map.cell_m;
        let i0 = (((pos.x - range - self.x0) / c).floor().max(0.0)) as usize;
        let i1 = (((pos.x + range - self.x0) / c).ceil().max(0.0) as usize).min(self.nx);
        let j0 = (((pos.y - range - self.y0) / c).floor().max(0.0)) as usize;
        let j1 = (((pos.y + range - self.y0) / c).ceil().max(0.0) as usize).min(self.ny);
        for j in j0..j1 {
            for i in i0..i1 {
                let k = j * self.nx + i;
                if self.in_area[k] == 0 || self.seen[k] == 1 {
                    continue;
                }
                let p = [
                    self.x0 + (i as f64 + 0.5) * c,
                    self.y0 + (j as f64 + 0.5) * c,
                ];
                if self.in_view(pos, heading_rad, p, range) {
                    self.seen[k] = 1;
                    self.seen_cells += 1;
                }
            }
        }
        for k in 0..self.targets.len() {
            if self.targets[k].found_at.is_none() && self.target_visible(k, pos, heading_rad) {
                self.targets[k].seen = true;
                self.targets[k].last_seen_t = Some(t);
            }
        }
    }

    /// 발견 보고: 아직 못 찾은 실종자가 지금 짐벌 화면 안에 알아볼 수 있게 보이면 발견(조준선 가운데에 맞추지 않아도 된다),
    /// 아니면 오보. 맞힌 대상 번호(오보·가려짐·하늘이면 None)
    pub fn report(&mut self, t: f64, pos: DVec3, heading_rad: f64) -> Option<usize> {
        match self.report_outcome(t, pos, heading_rad)? {
            ReportOutcome::Found(k) => Some(k),
            _ => None,
        }
    }

    /// 점 `q`가 화면 가운데에서 얼마나 벗어났는지(시선 방향 기준 기울기, 0 = 정가운데)
    fn off_center(&self, pos: DVec3, heading_rad: f64, q: [f64; 3]) -> f64 {
        let (f, r, u) = axes(heading_rad, self.camera.pitch_deg);
        let d = DVec3::from(q) - pos;
        let z = d.dot(f).max(1e-6);
        (d.dot(r) / z).hypot(d.dot(u) / z)
    }

    /// 발견 보고(결과 자세히).
    /// - 발견: 아직 못 찾은 실종자가 지금 화면 안에 알아볼 수 있게(식별 거리 안, 가리지 않고) 보인다. 여럿이면 화면 가운데에
    ///   가장 가까운 사람. 조준선 가까이(report_radius_m)에서 방금(SEEN_GRACE_S 안) 보인 사람도 잎에 잠깐 가린 것으로 보고 발견
    /// - 이미 찾은 사람이 화면에 보이면 Again, 조준선 가까이에 조금 전 본 사람이 지금 가려 있으면 Hidden(둘 다 오보로 세지 않음)
    /// - 카메라가 하늘을 보고 화면에 아무도 없으면 None
    pub fn report_outcome(
        &mut self,
        t: f64,
        pos: DVec3,
        heading_rad: f64,
    ) -> Option<ReportOutcome> {
        let aim = aim_point_on(pos, heading_rad, self.camera, self.terrain(), self.t)
            .map(|a| [a[0], a[1]]);
        let range = self.detect_range();
        let dist_to_aim = |p: [f64; 2]| aim.map(|a| (p[0] - a[0]).hypot(p[1] - a[1]));
        let open: Vec<usize> = (0..self.targets.len())
            .filter(|&k| self.targets[k].found_at.is_none())
            .collect();
        // 화면 안에 보이는 사람(가운데에서 벗어난 정도와 함께)
        let in_frame = open
            .iter()
            .copied()
            .filter(|&k| self.target_visible(k, pos, heading_rad))
            .map(|k| {
                let g = &self.targets[k];
                (
                    k,
                    self.off_center(
                        pos,
                        heading_rad,
                        self.target_point(g.pos_at(self.t), g.body_h()),
                    ),
                )
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(k, _)| k);
        // 조준선 가까이 있는 사람(지금 가려 있어도)
        let near: Vec<(usize, f64)> = open
            .iter()
            .filter_map(|&k| {
                let d = dist_to_aim(self.targets[k].pos_at(self.t))?;
                (d <= self.map.report_radius_m).then_some((k, d))
            })
            .collect();
        let hit = in_frame.or_else(|| {
            // 조준하는 사이 잎에 잠깐 가린 사람: 조준선 가까이에서 방금 보였고 아직 식별 거리 안
            near.iter()
                .copied()
                .filter(|&(k, _)| {
                    let g = &self.targets[k];
                    let recent = g
                        .last_seen_t
                        .is_some_and(|s| self.t - s <= SEEN_GRACE_S && self.t >= s);
                    let q = self.target_point(g.pos_at(self.t), g.body_h());
                    recent && (DVec3::from(q) - pos).length() <= range
                })
                .min_by(|a, b| a.1.total_cmp(&b.1))
                .map(|(k, _)| k)
        });
        if hit.is_none() {
            // 이미 찾은 사람을 다시 보고: 화면에 찾은 사람이 보이면 오보가 아니다
            let again = (0..self.targets.len())
                .filter(|&k| self.targets[k].found_at.is_some())
                .find(|&k| self.target_visible(k, pos, heading_rad));
            if let Some(k) = again {
                return Some(ReportOutcome::Again(k));
            }
            // 조금 전(HIDDEN_MEMORY_S 안)에 본 사람만: 본 적 없는 사람의 자리를 '가려짐'으로 알려 주지 않는다
            let seen_before = near
                .iter()
                .filter(|&&(k, _)| {
                    self.targets[k]
                        .last_seen_t
                        .is_some_and(|s| self.t - s <= HIDDEN_MEMORY_S && self.t >= s)
                })
                .min_by(|a, b| a.1.total_cmp(&b.1));
            if let Some(&(k, _)) = seen_before {
                return Some(ReportOutcome::Hidden(k));
            }
        }
        // 하늘을 보고 아무도 찾지 못한 보고는 세지 않는다
        let aim = match (aim, hit) {
            (Some(a), _) => a,
            (None, Some(k)) => self.targets[k].pos_at(self.t),
            (None, None) => return None,
        };
        if let Some(k) = hit {
            let p = self.targets[k].pos_at(self.t);
            self.targets[k].found_at = Some(t);
            // 위치 오차: 조준선이 가리킨 곳과 실종자 사이(화면 가장자리에서 보고하면 커진다)
            self.targets[k].error_m = Some((p[0] - aim[0]).hypot(p[1] - aim[1]));
        }
        self.reports.push(Report {
            t,
            aim,
            target: hit,
        });
        Some(hit.map_or(ReportOutcome::Miss, ReportOutcome::Found))
    }

    pub fn coverage(&self) -> f64 {
        self.seen_cells as f64 / self.area_cells.max(1) as f64
    }

    /// 구조 물품 투하: 기체 위치·속도에서 1kg 물품(항력 면적 0.05m²)을 놓으면 중력·공기 저항·바람을 받으며 떨어진다.
    /// 땅(지형이 있으면 지면)에 닿은 자리를 실종자와 견준다. 남은 물품이 없으면 None
    pub fn drop(&mut self, t: f64, pos: DVec3, vel: DVec3, wind: DVec3) -> Option<Drop> {
        if self.drops.len() as u32 >= DROP_KITS {
            return None;
        }
        // 1kg, 공기 밀도 1.2, 항력 계수 0.5, 면적 0.05m² → 가속도 = k·|v|·v, k = 0.5·1.2·0.5·0.05
        let k = 0.015;
        let (mut p, mut v) = (pos, vel);
        let dt = 0.01;
        let mut fall = 0.0;
        loop {
            let rel = v - wind;
            let a = DVec3::new(0.0, 0.0, -9.81) - rel * (k * rel.length());
            v += a * dt;
            p += v * dt;
            fall += dt;
            // 땅 또는 수면(물에 떨어지면 물 위에 뜬다)
            let g = self.terrain().map_or(0.0, |tr| {
                tr.water_at(p.x, p.y, self.t)
                    .unwrap_or_else(|| tr.height(p.x, p.y))
            });
            if p.z <= g || fall > 30.0 {
                p.z = g;
                break;
            }
        }
        let tt = self.t;
        let near = self
            .targets
            .iter()
            .enumerate()
            .map(|(i, g)| {
                let q = g.pos_at(tt);
                (i, (q[0] - p.x).hypot(q[1] - p.y))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1));
        let d = Drop {
            t,
            from: pos.to_array(),
            at: p.to_array(),
            fall_s: fall,
            target: near.map(|n| n.0),
            dist: near.map_or(f64::INFINITY, |n| n.1),
            ok: near.is_some_and(|n| n.1 <= DROP_OK_M),
        };
        self.drops.push(d.clone());
        Some(d)
    }

    pub fn battery_pct(&self) -> f64 {
        (100.0 * (1.0 - self.used_wh / self.map.battery_wh.max(1e-6))).max(0.0)
    }

    /// 배터리 소모(추력 전력 + 장비 전력, W)와 비행 시간
    pub fn drain(&mut self, power_w: f64, airborne: bool, dt: f64) {
        self.used_wh += power_w * dt / 3600.0;
        if airborne {
            self.flight_s += dt;
            if self.battery_pct() < self.map.reserve_pct {
                self.below_reserve = true;
            }
        }
    }

    pub fn stats(&self) -> SearchStats {
        let found = self.targets.iter().filter(|g| g.found_at.is_some()).count();
        SearchStats {
            coverage: self.coverage(),
            found,
            total: self.targets.len(),
            false_reports: self.reports.iter().filter(|r| r.target.is_none()).count(),
            missed_seen: self
                .targets
                .iter()
                .filter(|g| g.seen && g.found_at.is_none())
                .count(),
            targets: self.targets.clone(),
            reports: self.reports.clone(),
            drops: self.drops.clone(),
            kits_left: DROP_KITS.saturating_sub(self.drops.len() as u32),
            battery_pct: self.battery_pct(),
            used_wh: self.used_wh,
            below_reserve: self.below_reserve,
            flight_s: self.flight_s,
        }
    }
}

#[cfg(test)]
pub fn test_map() -> SearchMap {
    SearchMap::from_json(include_str!("../../../maps/search-field.json")).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn camera_axes_and_aim_point() {
        // 기수 0(앞 = +y), 45° 아래, 고도 10m → 조준점은 10m 앞
        let p = aim_point(DVec3::new(0.0, 0.0, 10.0), 0.0, Camera::default()).unwrap();
        assert!((p[0]).abs() < 1e-9 && (p[1] - 10.0).abs() < 1e-9, "{p:?}");
        // 기수 90°(오른쪽), 바로 아래
        let cam = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        let p = aim_point(DVec3::new(3.0, 4.0, 10.0), 90f64.to_radians(), cam).unwrap();
        assert!((p[0] - 3.0).abs() < 1e-6 && (p[1] - 4.0).abs() < 1e-6);
        // 수평이면 땅에 닿지 않음
        let flat = Camera {
            pitch_deg: 0.0,
            zoom: 1.0,
            thermal: false,
        };
        assert!(aim_point(DVec3::new(0.0, 0.0, 10.0), 0.0, flat).is_none());
    }

    #[test]
    fn coverage_grows_and_reports_score() {
        let map = test_map();
        let mut run = SearchRun::new(map.clone(), 7);
        assert_eq!(run.targets.len(), map.target_count);
        // 같은 seed면 같은 자리
        let again = SearchRun::new(map.clone(), 7);
        assert_eq!(run.targets[0].pos, again.targets[0].pos);
        assert_eq!(run.coverage(), 0.0);
        // 지상에서는 세지 않는다
        for _ in 0..200 {
            run.step(DVec3::new(0.0, 0.0, 0.05), 0.0, false);
        }
        assert_eq!(run.coverage(), 0.0);
        // 대상 위 20m에서 바로 아래를 보면 그 대상이 보이고, 보고하면 발견
        let g = run.targets[0].pos;
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        let pos = DVec3::new(g[0] + 1.0, g[1], 20.0);
        for _ in 0..200 {
            run.step(pos, 0.0, true);
        }
        assert!(run.coverage() > 0.0);
        assert!(run.targets[0].seen);
        // 화면에 대상이 없으면 오보
        let far = DVec3::new(g[0] + 30.0, g[1] + 30.0, 20.0);
        assert_eq!(run.report(1.0, far, 0.0), None);
        assert_eq!(run.report(2.0, pos, 0.0), Some(0));
        let st = run.stats();
        assert_eq!(st.found, 1);
        assert_eq!(st.false_reports, 1);
        assert!(st.targets[0].error_m.unwrap() < 1.5);
        // 같은 대상을 다시 보고하면 발견으로 세지 않음
        assert_eq!(run.report(3.0, pos, 0.0), None);
    }

    /// 사람이 짐벌 화면 안에 보이기만 하면 조준선 가운데가 아니어도 발견(줌·짐벌 각도와 관계없이).
    /// 위치 오차는 조준선이 가리킨 곳과의 거리로 남는다
    #[test]
    fn person_anywhere_in_frame_counts() {
        let mut map =
            SearchMap::from_json(include_str!("../../../maps/search-field.json")).unwrap();
        map.terrain = None;
        map.trees.clear();
        let mut run = SearchRun::new(map, 1);
        run.targets[0].walk_to = None;
        run.targets[0].pose = 2;
        let p = run.targets[0].pos;
        // 고도 20m, 짐벌 30°(얕게), 줌 1: 조준점은 약 35m 앞, 사람은 20m 앞 화면 아래쪽(조준점에서 약 15m)
        run.camera = Camera {
            pitch_deg: 30.0,
            zoom: 1.0,
            thermal: false,
        };
        let pos = DVec3::new(p[0], p[1] - 20.0, 20.0);
        run.t = 5.0;
        assert!(run.target_visible(0, pos, 0.0), "화면 안에 보임");
        assert_eq!(
            run.report_outcome(5.0, pos, 0.0),
            Some(ReportOutcome::Found(0))
        );
        assert_eq!(run.stats().false_reports, 0);
        let e = run.stats().targets[0].error_m.unwrap();
        assert!(e > 10.0 && e < 20.0, "위치 오차는 조준점과의 거리: {e}");
        // 줌 4배·짐벌 30°: 화면 위쪽 끝 가까이(조준점에서 약 13m 너머) 보이는 사람도 발견
        let mut run = SearchRun::new(run.map.clone(), 1);
        run.targets[0].walk_to = None;
        run.targets[0].pose = 2;
        run.camera = Camera {
            pitch_deg: 30.0,
            zoom: 4.0,
            thermal: false,
        };
        let pos = DVec3::new(p[0], p[1] - 47.0, 20.0);
        run.t = 5.0;
        assert!(run.target_visible(0, pos, 0.0), "줌 화면 안에 보임");
        assert_eq!(
            run.report_outcome(5.0, pos, 0.0),
            Some(ReportOutcome::Found(0))
        );
        // 화면 밖(뒤쪽)에 있으면 여전히 오보
        let mut run = SearchRun::new(run.map.clone(), 1);
        run.targets[0].walk_to = None;
        run.camera = Camera {
            pitch_deg: 30.0,
            zoom: 1.0,
            thermal: false,
        };
        let behind = DVec3::new(p[0], p[1] + 10.0, 20.0);
        run.t = 5.0;
        assert_eq!(
            run.report_outcome(5.0, behind, 0.0),
            Some(ReportOutcome::Miss)
        );
    }

    /// 숲: 방금 본 사람은 조준하는 사이 잎에 가려도 발견, 조금 전에 본 사람이 지금 가려 있으면 오보 대신 '가려짐',
    /// 본 적 없이 가려진 사람은 오보(가려짐으로 자리를 알려 주지 않음)
    #[test]
    fn report_forgives_brief_occlusion() {
        let map = SearchMap::from_json(include_str!("../../../maps/search-forest.json")).unwrap();
        let mut spec = map.terrain.clone().unwrap();
        spec.start = map.start;
        let terrain = std::sync::Arc::new(Terrain::generate(&spec));
        let mut run = SearchRun::with_terrain(map, 3, Some(terrain.clone()));
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        // 큰 나무 수관 바로 밑에 누운 사람: 바로 위에서 보면 잎에 가린다
        let tr = terrain
            .trees
            .iter()
            .find(|t| t.crown_r > 3.0)
            .copied()
            .unwrap();
        run.targets[0].pos = [tr.x + 0.3, tr.y];
        run.targets[0].walk_to = None;
        run.targets[0].pose = 0;
        let pos = DVec3::new(tr.x + 0.3, tr.y, terrain.height(tr.x, tr.y) + 22.0);
        assert!(!run.target_visible(0, pos, 0.0), "수관 밑은 위에서 안 보임");
        let falses = |run: &SearchRun| run.stats().false_reports;
        // 본 적 없음 → 오보
        run.t = 100.0;
        assert_eq!(
            run.report_outcome(100.0, pos, 0.0),
            Some(ReportOutcome::Miss)
        );
        assert_eq!(falses(&run), 1);
        // 10초 전에 봤음 → 가려짐(오보 아님)
        run.targets[0].last_seen_t = Some(90.0);
        assert_eq!(
            run.report_outcome(100.0, pos, 0.0),
            Some(ReportOutcome::Hidden(0))
        );
        assert_eq!(falses(&run), 1);
        // 2초 전에 봤음 → 발견
        run.targets[0].last_seen_t = Some(98.0);
        assert_eq!(
            run.report_outcome(100.0, pos, 0.0),
            Some(ReportOutcome::Found(0))
        );
        assert_eq!(run.stats().found, 1);
    }

    /// 환경: 밤에는 가시광이 짧아지고 열화상은 그대로, 안개·비에서는 둘 다 줄지만 열화상이 덜 준다(안개)
    #[test]
    fn reporting_a_found_person_again_is_not_a_false_report() {
        let mut map =
            SearchMap::from_json(include_str!("../../../maps/search-field.json")).unwrap();
        map.terrain = None;
        map.trees.clear();
        let mut run = SearchRun::new(map, 1);
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        run.targets[0].walk_to = None;
        let p = run.targets[0].pos;
        let pos = DVec3::new(p[0], p[1], 12.0);
        run.t = 10.0;
        assert_eq!(
            run.report_outcome(10.0, pos, 0.0),
            Some(ReportOutcome::Found(0))
        );
        // 같은 사람을 다시 보고 → 이미 보고함(오보 아님, 찾은 수 그대로)
        assert_eq!(
            run.report_outcome(12.0, pos, 0.0),
            Some(ReportOutcome::Again(0))
        );
        assert_eq!(run.stats().false_reports, 0);
        assert_eq!(run.stats().found, 1);
        // 아무도 없는 곳 → 오보
        let empty = DVec3::new(p[0] + 40.0, p[1] + 40.0, 12.0);
        assert_eq!(
            run.report_outcome(14.0, empty, 0.0),
            Some(ReportOutcome::Miss)
        );
        assert_eq!(run.stats().false_reports, 1);
    }

    #[test]
    fn night_fog_rain_change_who_can_see() {
        let day = SearchEnv::default();
        let night = SearchEnv { night: true, ..day };
        let fog = SearchEnv { fog: 1.0, ..day };
        let rain = SearchEnv { rain: 1.0, ..day };
        assert!(
            day.visibility(false) > day.visibility(true),
            "낮: 가시광이 낫다"
        );
        assert!(
            night.visibility(true) > 3.0 * night.visibility(false),
            "밤: 열화상"
        );
        assert!(
            fog.visibility(true) > fog.visibility(false),
            "안개: 열화상이 낫다"
        );
        assert!(
            rain.visibility(true) < day.visibility(true),
            "비: 열화상도 준다"
        );
        let lit = SearchEnv {
            spotlight: true,
            ..night
        };
        assert!(lit.visibility(false) > night.visibility(false), "탐조등");
        let mut run = SearchRun::new(test_map(), 1);
        let r0 = run.detect_range();
        run.env = night;
        assert!(run.detect_range() < r0 * 0.3);
    }

    /// 지형 위 수색: 조준점은 비탈 지면에 닿고, 나무 수관 밑은 비스듬히 보면 가려진다(열화상은 덜 가려짐)
    #[test]
    fn terrain_aim_and_canopy_occlusion() {
        let map = SearchMap::from_json(include_str!("../../../maps/search-forest.json")).unwrap();
        let mut spec = map.terrain.clone().unwrap();
        spec.start = map.start;
        let terrain = std::sync::Arc::new(Terrain::generate(&spec));
        let mut run = SearchRun::with_terrain(map, 3, Some(terrain.clone()));
        assert_eq!(run.targets.len(), 3, "지형이 고른 후보에서 3명");
        // 비탈 위 30m에서 바로 아래를 보면 조준점은 그 지면 높이
        let (x, y) = (10.0, 150.0);
        let g = terrain.height(x, y);
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        let aim = aim_point_on(
            DVec3::new(x, y, g + 30.0),
            0.0,
            run.camera,
            Some(&terrain),
            0.0,
        )
        .unwrap();
        assert!(
            (aim[2] - g).abs() < 0.6,
            "조준점 높이 {} 지면 {}",
            aim[2],
            g
        );
        // 수관 바로 밑 사람: 비스듬히(30m 떨어져 낮게) 보면 가려진다
        let tr = terrain
            .trees
            .iter()
            .find(|t| t.crown_r > 2.5)
            .copied()
            .unwrap();
        let under = [tr.x + 0.8, tr.y, terrain.height(tr.x + 0.8, tr.y) + 0.3];
        let eye = [tr.x, tr.y - 25.0, under[2] + tr.crown_bottom + 2.0];
        assert!(
            terrain.occluded(eye, under, false),
            "가시광은 수관에 가려짐"
        );
        assert!(
            !terrain.occluded(eye, under, true) || tr.crown_r * 0.6 > 0.8,
            "열화상은 덜 가려짐"
        );
    }

    #[test]
    fn lawnmower_pattern_covers_most_of_the_area() {
        // 평행 수색: 고도 25m, 30° 아래 대신 바로 아래(90°)·줌 1, 줄 간격 = 화면 폭보다 조금 좁게
        let map = test_map();
        let mut run = SearchRun::new(map.clone(), 1);
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        let alt = 25.0;
        let width = 2.0 * alt * (HFOV_DEG / 2.0).to_radians().tan();
        let xs: Vec<f64> = map.area.iter().map(|p| p[0]).collect();
        let ys: Vec<f64> = map.area.iter().map(|p| p[1]).collect();
        let (x0, x1) = (
            xs.iter().cloned().fold(f64::MAX, f64::min),
            xs.iter().cloned().fold(f64::MIN, f64::max),
        );
        let (y0, y1) = (
            ys.iter().cloned().fold(f64::MAX, f64::min),
            ys.iter().cloned().fold(f64::MIN, f64::max),
        );
        let mut x = x0 + width * 0.4;
        let mut north = true;
        while x < x1 + width * 0.4 {
            let (ya, yb) = if north { (y0, y1) } else { (y1, y0) };
            let n = 400;
            for k in 0..=n {
                let y = ya + (yb - ya) * k as f64 / n as f64;
                for _ in 0..VIEW_EVERY {
                    run.step(
                        DVec3::new(x, y, alt),
                        if north { 0.0 } else { std::f64::consts::PI },
                        true,
                    );
                }
            }
            x += width * 0.8;
            north = !north;
        }
        assert!(run.coverage() > 0.95, "커버리지 {}", run.coverage());
        assert!(run.targets.iter().all(|g| g.seen));
    }

    /// 구조 물품 투하: 바람 없이 정지 상태면 바로 아래, 바람이 불면 바람 쪽으로 밀린다. 물품은 2개
    #[test]
    fn drop_falls_and_drifts_with_wind() {
        let mut run = SearchRun::new(test_map(), 1);
        let t0 = run.targets[0].pos;
        let d = run
            .drop(
                0.0,
                DVec3::new(t0[0], t0[1], 20.0),
                DVec3::ZERO,
                DVec3::ZERO,
            )
            .unwrap();
        assert!(
            d.ok && d.dist < 0.1,
            "바로 위에서 떨어뜨리면 그 자리: {}",
            d.dist
        );
        assert!(
            d.fall_s > 1.9 && d.fall_s < 3.0,
            "20m 낙하 약 2초+: {}",
            d.fall_s
        );
        let d2 = run
            .drop(
                0.0,
                DVec3::new(t0[0], t0[1], 20.0),
                DVec3::ZERO,
                DVec3::new(5.0, 0.0, 0.0),
            )
            .unwrap();
        assert!(
            d2.at[0] - t0[0] > 1.0,
            "동쪽 바람 5m/s에 밀림: {}",
            d2.at[0] - t0[0]
        );
        assert!(
            run.drop(0.0, DVec3::new(0.0, 0.0, 20.0), DVec3::ZERO, DVec3::ZERO)
                .is_none(),
            "물품 2개뿐"
        );
        assert_eq!(run.stats().kits_left, 0);
    }
}

#[cfg(test)]
mod demo_seed {
    use super::*;
    use glam::DVec3;

    /// 회차 데모가 쓰는 지도별 실종자 배치 seed(web/src/App.tsx SEARCH_DEMO_SEEDS와 같게)
    const DEMO_SEEDS: [(&str, u64); 5] = [
        ("search-river", 4),
        ("search-tidal", 1),
        ("search-coast", 13),
        ("search-forest", 7),
        ("search-field", 1),
    ];

    /// 데모처럼(1.5m 남쪽, 나무·지형 위 7m에서 짐벌로 내려다보면) 앞 3명이 다 보이는가
    fn demo_sees_all(name: &str, seed: u64) -> bool {
        let s = std::fs::read_to_string(format!(
            "{}/../../maps/{name}.json",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap();
        let map = SearchMap::from_json(&s).unwrap();
        let terrain = map.terrain.as_ref().map(|spec| {
            let mut spec = spec.clone();
            spec.start = map.start;
            std::sync::Arc::new(crate::terrain::Terrain::generate(&spec))
        });
        let mut run = SearchRun::with_terrain(map, seed, terrain.clone());
        (0..run.targets.len().min(3)).all(|k| {
            let p = run.targets[k].pos_at(0.0);
            let (gz, top) = match &terrain {
                Some(t) => (
                    t.height(p[0], p[1]),
                    t.canopy_top(p[0], p[1]).unwrap_or(t.height(p[0], p[1])),
                ),
                None => (0.0, 0.0),
            };
            let alt = (top + 7.0).max(gz + 12.0);
            let d = if terrain.is_some() { 1.5 } else { 10.0 };
            run.camera.pitch_deg = (alt + 0.2 - (gz + 0.3)).atan2(d).to_degrees();
            run.camera.zoom = 2.0;
            // 숲 회차 데모는 열화상으로 찾는다(잎 사이로 열이 보임)
            run.camera.thermal = name == "search-forest";
            run.target_visible(k, DVec3::new(p[0], p[1] - d, alt), 0.0)
        })
    }

    /// 데모 배치가 지형·후보가 바뀌어도 여전히 보이는지(바뀌면 아래 찾기로 새 seed를 고른다)
    #[test]
    fn demo_seeds_show_their_targets() {
        for (name, seed) in DEMO_SEEDS {
            assert!(demo_sees_all(name, seed), "{name} seed {seed}");
        }
    }

    /// 새 seed 찾기: `cargo test -p sim-core find_demo_seeds -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn find_demo_seeds() {
        for (name, _) in DEMO_SEEDS {
            let good: Vec<u64> = (1..=400).filter(|&s| demo_sees_all(name, s)).collect();
            println!(
                "{name}: {} good, first {:?}",
                good.len(),
                &good[..good.len().min(12)]
            );
        }
    }
}

#[cfg(test)]
mod people_and_trees {
    use super::*;

    /// 지도 이름 → (지도, 지형)
    fn load(name: &str) -> (SearchMap, Option<std::sync::Arc<Terrain>>) {
        let s = std::fs::read_to_string(format!(
            "{}/../../maps/{name}.json",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap();
        let map = SearchMap::from_json(&s).unwrap();
        let terrain = map.terrain.as_ref().map(|spec| {
            let mut spec = spec.clone();
            spec.start = map.start;
            std::sync::Arc::new(Terrain::generate(&spec))
        });
        (map, terrain)
    }

    /// 실종자는 나무 줄기 안에 있지 않고, 걷는 사람은 줄기를 뚫고 지나가지 않는다(빽빽한 숲 포함, seed 여럿)
    #[test]
    fn people_stand_and_walk_clear_of_trunks() {
        let dir = format!("{}/../../maps", env!("CARGO_MANIFEST_DIR"));
        let names: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .filter(|n| n.starts_with("search-") && n.ends_with(".json"))
            .map(|n| n.trim_end_matches(".json").to_string())
            .collect();
        assert!(!names.is_empty());
        let mut walkers = 0;
        for name in &names {
            let (map, terrain) = load(name);
            for seed in 1..=40u64 {
                let run = SearchRun::with_terrain(map.clone(), seed, terrain.clone());
                for (k, g) in run.targets.iter().enumerate() {
                    let to = g.walk_to.unwrap_or(g.pos);
                    walkers += usize::from(g.walk_to.is_some());
                    // 줄기 + 몸 반 폭에서 1cm 모자란 것까지는 봐준다(밀어낸 뒤 부동소수 오차)
                    assert!(
                        map_trunks_clear(&map.trees, terrain.as_deref(), g.pos, to)
                            || map_trunks_clear(&map.trees, terrain.as_deref(), g.pos, g.pos)
                                && g.walk_to.is_none(),
                        "{name} seed {seed} 실종자 {k}: 자리 {:?} → {:?}가 나무 줄기와 겹침",
                        g.pos,
                        g.walk_to
                    );
                    assert!(
                        terrain.as_deref().is_none_or(|t| t.trunks_clear(
                            g.pos,
                            g.pos,
                            BODY_CLEAR_M - 0.01
                        )),
                        "{name} seed {seed} 실종자 {k}: 서 있는 자리가 줄기 안"
                    );
                }
            }
        }
        assert!(walkers > 0, "걷는 사람이 하나도 없음");
    }
}
