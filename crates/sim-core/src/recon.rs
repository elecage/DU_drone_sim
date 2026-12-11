//! 정찰·감시: 경로점을 순서대로 지나고, 관심 지점을 짐벌 카메라로 충분히 오래·가까이 관찰해 식별 문제에 답하고,
//! 배터리가 남아 있을 때 출발점으로 돌아와 착륙한다.
//!
//! 배터리는 프로펠러가 만드는 추력에서 유도 동력(운동량 이론, T^1.5 / √(2ρA))을 효율로 나눠 계산하고,
//! 전자 장비 소비를 더한다. 실제 기체의 수치는 교수 검수 후 맞춘다(지금은 교육용 가정).

use crate::damage::Obstacle;
use crate::footprint::{Footprint, Prism};
use crate::search::{aim_point, camera_sees3, Camera};
use glam::DVec3;
use serde::{Deserialize, Serialize};

/// 상황 보고 문항: 질문, 보기, 정답 번호
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Question {
    pub text: String,
    pub options: Vec<String>,
    pub answer: usize,
}

/// 관심 지점(사건 현장): 관찰한 뒤 상황 보고 문항에 답한다
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Poi {
    pub id: String,
    pub name: String,
    pub pos: [f64; 2],
    /// 식별 문제와 보기, 정답 번호(문항이 하나일 때. 여러 문항이면 `questions`)
    #[serde(default)]
    pub question: String,
    #[serde(default)]
    pub options: Vec<String>,
    #[serde(default)]
    pub answer: usize,
    /// 상황 보고 문항들(있으면 위 한 문항 대신)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub questions: Vec<Question>,
    /// 사건 종류(traffic_accident·suspicious·crime·terror·traffic …), 화면 표시용
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub kind: String,
    /// 보아야 할 높이(m, 지면 위): 건물에 가리는지 이 높이로 따진다
    #[serde(default = "default_poi_h")]
    pub h: f64,
    /// 임무를 시작하고 몇 초 뒤에 일어나는지(0 = 처음부터). 그 전에는 보이지도 보고되지도 않는다
    #[serde(default)]
    pub t_start: f64,
    /// 움직이는 대상(도주 차량 등): 이 고리 경로를 speed(m/s)로 돈다(일어난 때 첫 점에서 출발). 비면 pos에 서 있음
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub path: Vec<[f64; 2]>,
    #[serde(default)]
    pub speed: f64,
}

fn default_poi_h() -> f64 {
    1.0
}

impl Poi {
    /// 이 지점의 문항들(한 문항짜리 예전 형식도)
    pub fn qs(&self) -> Vec<Question> {
        if self.questions.is_empty() {
            vec![Question {
                text: self.question.clone(),
                options: self.options.clone(),
                answer: self.answer,
            }]
        } else {
            self.questions.clone()
        }
    }
}

/// 정찰 지도(`maps/recon-*.json`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReconMap {
    pub id: String,
    pub title: String,
    pub pilot: [f64; 2],
    pub start: [f64; 2],
    /// 경로점: [x, y, 고도(스키드, m)]
    pub waypoints: Vec<[f64; 3]>,
    #[serde(default = "default_wp_radius")]
    pub waypoint_radius_m: f64,
    /// 경로점 높이 허용(±m)
    #[serde(default = "default_wp_alt_tol")]
    pub waypoint_alt_tol_m: f64,
    pub pois: Vec<Poi>,
    /// 건물: [x, y, 가로(동서), 세로(남북), 높이] — 축에 맞춘 상자(충돌·시야 가림)
    #[serde(default)]
    pub buildings: Vec<[f64; 5]>,
    /// 다각형 바닥 건물(실제 지형 바탕 지도): 바닥 윤곽 × 높이 — 비스듬한 건물도 실제 모양으로 충돌·시야 가림
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub footprints: Vec<Footprint>,
    /// 다각형 건물의 계산용 각기둥(처음 쓸 때 한 번 만든다)
    #[serde(skip)]
    prism_cache: std::sync::OnceLock<Vec<Prism>>,
    /// 배터리 용량(Wh), 귀환 기준(%)
    pub battery_wh: f64,
    #[serde(default = "default_reserve")]
    pub reserve_pct: f64,
    /// 줌 1배에서 식별할 수 있는 거리(m), 식별에 필요한 관찰 시간(s)
    #[serde(default = "default_detect")]
    pub detect_range_m: f64,
    #[serde(default = "default_observe")]
    pub observe_s: f64,
    /// 전자 장비(비행제어기·짐벌·카메라·영상 송신) 소비 전력(W)
    #[serde(default = "default_electronics")]
    pub electronics_w: f64,
}

fn default_wp_radius() -> f64 {
    8.0
}
fn default_wp_alt_tol() -> f64 {
    5.0
}
fn default_reserve() -> f64 {
    20.0
}
fn default_detect() -> f64 {
    25.0
}
fn default_observe() -> f64 {
    3.0
}
fn default_electronics() -> f64 {
    40.0
}

impl ReconMap {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
    /// 원기둥 장애물(건물은 상자로 따로 판정하므로 없음)
    pub fn obstacles(&self) -> Vec<Obstacle> {
        vec![]
    }

    /// 다각형 건물을 계산용 각기둥으로
    pub fn prisms(&self) -> Vec<Prism> {
        self.prism_list().to_vec()
    }
    fn prism_list(&self) -> &[Prism] {
        self.prism_cache.get_or_init(|| {
            self.footprints
                .iter()
                .filter(|f| f.pts.len() >= 3)
                .map(Prism::from)
                .collect()
        })
    }

    /// 선분 a–b가 어느 건물(상자)을 지나는지: 카메라에서 관심 지점이 가리는지
    /// 카메라 a에서 대상 b까지 건물이 가리는지. 대상이 서 있는 건물(대상 발밑이 그 건물 바닥 안: 옥상 시설 등)은 빼고 본다
    pub fn blocked(&self, a: DVec3, b: DVec3) -> bool {
        self.buildings.iter().any(|bx| {
            let under = (b.x - bx[0]).abs() <= bx[2] / 2.0 && (b.y - bx[1]).abs() <= bx[3] / 2.0;
            !under && segment_hits_box(a, b, bx)
        }) || self
            .prism_list()
            .iter()
            .any(|p| !p.contains(b.x, b.y) && p.segment_hits(a, b))
    }
}

/// 고리 경로(path, 마지막 점에서 첫 점으로 이어짐)를 speed로 t초 달린 자리. 경로가 없으면 None
pub fn path_pos(path: &[[f64; 2]], speed: f64, t: f64) -> Option<[f64; 2]> {
    if path.len() < 2 {
        return None;
    }
    let seg = |i: usize| {
        let a = path[i];
        let b = path[(i + 1) % path.len()];
        (a, b, (b[0] - a[0]).hypot(b[1] - a[1]))
    };
    let total: f64 = (0..path.len()).map(|i| seg(i).2).sum();
    if total <= 0.0 {
        return Some(path[0]);
    }
    let mut d = (speed * t).rem_euclid(total);
    for i in 0..path.len() {
        let (a, b, l) = seg(i);
        if d <= l {
            let f = if l > 0.0 { d / l } else { 0.0 };
            return Some([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        }
        d -= l;
    }
    Some(path[0])
}

/// 선분과 축 정렬 상자[x, y, 가로, 세로, 높이](바닥 0)의 교차(슬랩 방식). 끝점이 상자에 붙어 있으면 무시하도록 조금 줄임
pub fn segment_hits_box(a: DVec3, b: DVec3, bx: &[f64; 5]) -> bool {
    let lo = [bx[0] - bx[2] / 2.0, bx[1] - bx[3] / 2.0, 0.0];
    let hi = [bx[0] + bx[2] / 2.0, bx[1] + bx[3] / 2.0, bx[4]];
    let (pa, d) = (a.to_array(), (b - a).to_array());
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for i in 0..3 {
        if d[i].abs() < 1e-12 {
            if pa[i] < lo[i] || pa[i] > hi[i] {
                return false;
            }
            continue;
        }
        let (mut u0, mut u1) = ((lo[i] - pa[i]) / d[i], (hi[i] - pa[i]) / d[i]);
        if u0 > u1 {
            std::mem::swap(&mut u0, &mut u1);
        }
        t0 = t0.max(u0);
        t1 = t1.min(u1);
        if t0 > t1 {
            return false;
        }
    }
    // 길이 비율로 0.02~0.98 안에서 겹칠 때만(관심 지점이 건물 옥상에 있으면 끝점이 닿아도 가림 아님)
    t1 > 0.02 && t0 < 0.98
}

/// 점과 상자 사이 거리(m, 상자 안이면 0)
pub fn box_distance(p: DVec3, bx: &[f64; 5]) -> f64 {
    let dx = ((p.x - bx[0]).abs() - bx[2] / 2.0).max(0.0);
    let dy = ((p.y - bx[1]).abs() - bx[3] / 2.0).max(0.0);
    let dz = if p.z > bx[4] {
        p.z - bx[4]
    } else if p.z < 0.0 {
        -p.z
    } else {
        0.0
    };
    (dx * dx + dy * dy + dz * dz).sqrt()
}

/// 추력으로 소비 전력(W): 로터마다 유도 동력 T^1.5/√(2ρA) ÷ 효율(0.5) + 전자 장비
pub fn power_w(thrusts_n: &[f64], prop_diameter_m: f64, electronics_w: f64) -> f64 {
    let area = std::f64::consts::PI * (prop_diameter_m / 2.0).powi(2);
    let k = (2.0 * 1.225 * area).sqrt();
    let rotor: f64 = thrusts_n.iter().map(|t| t.max(0.0).powf(1.5) / k).sum();
    rotor / 0.5 + electronics_w
}

/// 식별 답을 받았는지
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnswerResult {
    Accepted = 0,
    /// 아직 발견 보고를 하지 않은 상황
    NotObserved = 1,
    AlreadyAnswered = 2,
}

/// 발견 보고 결과(상황 번호가 아닐 때)
pub const REPORT_FALSE: i32 = -1;
pub const REPORT_NO_AIM: i32 = -2;
/// 조준점 근처에 상황은 있지만 너무 멀거나 건물에 가려 알아볼 수 없음(오보로 치지 않음)
pub const REPORT_TOO_FAR: i32 = -3;
/// 조준점이 상황에서 이 거리(m) 안이면 그 상황을 보고한 것으로 친다
pub const REPORT_RADIUS_M: f64 = 9.0;

#[derive(Debug, Clone, Serialize)]
pub struct PoiResult {
    pub id: String,
    pub name: String,
    /// 식별 거리 안에서 화면에 담은 시간(s)
    pub observed_s: f64,
    pub observed: bool,
    /// 첫 문항 답(예전 형식)
    pub answered: Option<usize>,
    /// 문항을 모두 맞혔는지
    pub correct: bool,
    /// 문항마다 답, 맞힌 문항 수, 문항 수
    pub answers: Vec<Option<usize>>,
    pub correct_n: usize,
    pub questions_n: usize,
    /// 조준해 발견 보고를 했는지, 그 시각(s, 임무 시작부터)
    pub found: bool,
    pub found_t: Option<f64>,
    /// 일어난 시각(s, 임무 시작부터)
    pub t_start: f64,
    /// 임무가 끝날 때까지 일어났는지(일찍 끝낸 임무에서 아직 안 일어난 상황은 셈에 넣지 않는다)
    pub happened: bool,
    /// 찾은 뒤 화면에 담아 둔(추적한) 시간(s)
    pub track_s: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReconStats {
    pub waypoints_done: usize,
    pub waypoints_total: usize,
    /// 경로점마다 지난 시각(s)
    pub waypoint_times: Vec<f64>,
    pub pois: Vec<PoiResult>,
    /// 발견한 상황들의 문항 중 맞힌 수·문항 수
    pub correct_n: usize,
    pub questions_n: usize,
    /// 발견한 상황 수, 오보(상황이 없는 곳을 보고) 수
    pub found_n: usize,
    /// 임무가 끝날 때까지 일어난 상황 수(발견 비율의 분모)
    pub happened_n: usize,
    pub false_reports: u32,
    /// 선회(오빗)로 난 시간(s), 야간인지
    pub orbit_s: f64,
    pub night: bool,
    pub battery_pct: f64,
    pub used_wh: f64,
    /// 출발점 3m 안에 착륙했는지(마지막 기록, 추락은 착륙이 아님)
    pub landed_home: bool,
    /// 배터리가 귀환 기준 아래로 내려간 적이 있는지
    pub below_reserve: bool,
    pub pass: bool,
}

#[derive(Debug, Clone)]
pub struct ReconRun {
    pub map: ReconMap,
    pub camera: Camera,
    pub next_wp: usize,
    pub wp_times: Vec<f64>,
    pub observed_s: Vec<f64>,
    /// 관심 지점마다 문항별 답
    pub answers: Vec<Vec<Option<usize>>>,
    /// 발견 보고한 시각(s, 임무 시작부터)
    pub found: Vec<Option<f64>>,
    pub false_reports: u32,
    /// 임무 시작부터 지난 시간(s)
    pub elapsed: f64,
    /// 찾은 뒤 화면에 담아 둔 시간(s)
    pub track_s: Vec<f64>,
    /// 선회(오빗)로 난 시간(s) — Sim이 더한다
    pub orbit_s: f64,
    /// 야간: 열화상이 아니면 식별 거리가 반으로 준다
    pub night: bool,
    pub used_wh: f64,
    pub below_reserve: bool,
    pub landed_home: bool,
    /// 상황마다 마지막으로 화면에 든(0.1초 판정) 임무 시각(s). 한 번도 안 들었으면 음의 무한대
    pub last_seen: Vec<f64>,
    was_airborne: bool,
    ticks: u32,
}

const VIEW_EVERY: u32 = 100;
/// 데모 조종사에게 '방금 화면에 든 상황'으로 알려 주는 시간(s). 사람은 영상을 계속 보므로 0.3초만 스쳐도 알아챈다.
/// 조종사 판단 간격(헤드리스 브라우저에서 0.7~1초)보다 길게 둔다
pub const SEEN_RECENT_S: f64 = 1.5;
/// 임무 완수에 허용하는 오보 수
pub const MAX_FALSE_REPORTS: u32 = 3;

impl ReconRun {
    pub fn new(map: ReconMap) -> Self {
        let n = map.pois.len();
        let answers = map.pois.iter().map(|p| vec![None; p.qs().len()]).collect();
        Self {
            map,
            camera: Camera::default(),
            next_wp: 0,
            wp_times: vec![],
            observed_s: vec![0.0; n],
            answers,
            found: vec![None; n],
            false_reports: 0,
            elapsed: 0.0,
            track_s: vec![0.0; n],
            orbit_s: 0.0,
            night: false,
            used_wh: 0.0,
            below_reserve: false,
            landed_home: false,
            last_seen: vec![f64::NEG_INFINITY; n],
            was_airborne: false,
            ticks: 0,
        }
    }

    pub fn detect_range(&self) -> f64 {
        let night = if self.night && !self.camera.thermal {
            0.5
        } else {
            1.0
        };
        self.map.detect_range_m * self.camera.zoom.max(1.0) * night
    }

    /// 상황 k의 지금 자리(움직이는 대상은 경로 위)
    pub fn poi_pos(&self, k: usize) -> [f64; 2] {
        let p = &self.map.pois[k];
        path_pos(&p.path, p.speed, (self.elapsed - p.t_start).max(0.0)).unwrap_or(p.pos)
    }

    pub fn battery_pct(&self) -> f64 {
        (100.0 * (1.0 - self.used_wh / self.map.battery_wh)).max(0.0)
    }

    /// 매 스텝: 배터리 소모, 경로점 통과, 관심 지점 관찰 시간, 착륙 위치
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        t: f64,
        pos: DVec3,
        skid_alt: f64,
        heading_rad: f64,
        airborne: bool,
        crashed: bool,
        power_w: f64,
        dt: f64,
    ) {
        self.elapsed += dt;
        self.used_wh += power_w * dt / 3600.0;
        if self.battery_pct() < self.map.reserve_pct {
            self.below_reserve = true;
        }
        if airborne {
            self.landed_home = false;
            if let Some(w) = self.map.waypoints.get(self.next_wp) {
                let d = (pos.x - w[0]).hypot(pos.y - w[1]);
                if d <= self.map.waypoint_radius_m
                    && (skid_alt - w[2]).abs() <= self.map.waypoint_alt_tol_m
                {
                    self.wp_times.push(t);
                    self.next_wp += 1;
                }
            }
        } else if self.was_airborne {
            let s = self.map.start;
            self.landed_home = !crashed && (pos.x - s[0]).hypot(pos.y - s[1]) <= 3.0;
        }
        self.was_airborne = airborne;
        self.ticks += 1;
        if self.ticks < VIEW_EVERY {
            return;
        }
        self.ticks = 0;
        if !airborne {
            return;
        }
        let range = self.detect_range();
        for k in 0..self.map.pois.len() {
            let p = &self.map.pois[k];
            if self.elapsed < p.t_start {
                continue;
            }
            let at = self.poi_pos(k);
            let target = [at[0], at[1], p.h];
            // 화면 안·식별 거리 안이고, 사이에 건물이 없어야 본 것으로 친다
            if camera_sees3(pos, heading_rad, self.camera, target, range)
                && !self.map.blocked(pos, DVec3::from(target))
            {
                self.last_seen[k] = self.elapsed;
                self.observed_s[k] += VIEW_EVERY as f64 * dt;
                if self.found[k].is_some() {
                    self.track_s[k] += VIEW_EVERY as f64 * dt;
                }
            }
        }
    }

    /// 발견 보고한 상황이면 답을 받는다. 한 번 고른 답은 바꿀 수 없다
    /// (결과 창의 정답을 보고 고치지 못하게).
    pub fn answer(&mut self, poi: usize, q: usize, choice: usize) -> AnswerResult {
        let Some(found) = self.found.get(poi) else {
            return AnswerResult::NotObserved;
        };
        let Some(slot) = self.answers[poi].get(q) else {
            return AnswerResult::NotObserved;
        };
        if slot.is_some() {
            return AnswerResult::AlreadyAnswered;
        }
        if found.is_none() {
            return AnswerResult::NotObserved;
        }
        self.answers[poi][q] = Some(choice);
        AnswerResult::Accepted
    }

    /// 발견 보고: 짐벌 조준점(화면 가운데)이 일어난 상황 가까이에 있으면 그 상황을 찾은 것.
    /// 상황 번호(이미 찾은 상황이면 그 번호 다시), 없으면 `REPORT_FALSE`(오보로 셈),
    /// 조준점이 없으면 `REPORT_NO_AIM`, 상황은 있는데 멀거나 가려 알아볼 수 없으면 `REPORT_TOO_FAR`.
    pub fn report(&mut self, pos: DVec3, heading_rad: f64) -> i32 {
        let Some(aim) = self.aim(pos, heading_rad) else {
            return REPORT_NO_AIM;
        };
        let range = self.detect_range();
        let (f, _, _) = crate::search::view_axes(heading_rad, self.camera.pitch_deg);
        let mut best: Option<(usize, f64)> = None;
        for (k, p) in self.map.pois.iter().enumerate() {
            if self.elapsed < p.t_start {
                continue;
            }
            let at = self.poi_pos(k);
            // 조준선이 상황 높이(옥상 위 사람이면 옥상)를 지나는 곳과 상황 자리 사이 거리
            let hit = if f.z < -1e-3 && pos.z > p.h {
                let t = (p.h - pos.z) / f.z;
                [pos.x + f.x * t, pos.y + f.y * t]
            } else {
                aim
            };
            let d = (hit[0] - at[0]).hypot(hit[1] - at[1]);
            if d <= REPORT_RADIUS_M && best.is_none_or(|(_, bd)| d < bd) {
                best = Some((k, d));
            }
        }
        let Some((k, _)) = best else {
            self.false_reports += 1;
            return REPORT_FALSE;
        };
        let p = &self.map.pois[k];
        let at = self.poi_pos(k);
        let target = DVec3::new(at[0], at[1], p.h);
        if (target - pos).length() > range || self.map.blocked(pos, target) {
            return REPORT_TOO_FAR;
        }
        if self.found[k].is_none() {
            self.found[k] = Some(self.elapsed);
        }
        k as i32
    }

    /// 지금 짐벌 카메라로 알아볼 수 있는(화면 안·식별 거리 안·건물에 가리지 않은) 일어난 상황 번호들
    pub fn visible(&self, pos: DVec3, heading_rad: f64) -> Vec<usize> {
        let range = self.detect_range();
        (0..self.map.pois.len())
            .filter(|&k| {
                let p = &self.map.pois[k];
                if self.elapsed < p.t_start {
                    return false;
                }
                let at = self.poi_pos(k);
                let target = [at[0], at[1], p.h];
                camera_sees3(pos, heading_rad, self.camera, target, range)
                    && !self.map.blocked(pos, DVec3::from(target))
            })
            .collect()
    }

    /// 지난 `window`초 안에 0.1초 판정에서 한 번이라도 화면 안·식별 거리 안·가리지 않음이었던 상황 번호.
    /// 사람이 영상을 계속 볼 때와 같은 정보다(데모 조종사가 판단 틱 사이에 스친 상황을 놓치지 않게)
    pub fn seen_recent(&self, window: f64) -> Vec<usize> {
        (0..self.map.pois.len())
            .filter(|&k| self.elapsed - self.last_seen[k] <= window)
            .collect()
    }

    /// 다음 경로점까지 수평 거리(m)와 높이 차(지금 - 목표, m). 모두 지났으면 None
    pub fn next_gap(&self, pos: DVec3, skid_alt: f64) -> Option<(f64, f64)> {
        let w = self.map.waypoints.get(self.next_wp)?;
        Some(((pos.x - w[0]).hypot(pos.y - w[1]), skid_alt - w[2]))
    }

    pub fn aim(&self, pos: DVec3, heading_rad: f64) -> Option<[f64; 2]> {
        aim_point(pos, heading_rad, self.camera)
    }

    pub fn stats(&self) -> ReconStats {
        let pois: Vec<PoiResult> = self
            .map
            .pois
            .iter()
            .enumerate()
            .map(|(k, p)| {
                let qs = p.qs();
                let correct_n = qs
                    .iter()
                    .zip(&self.answers[k])
                    .filter(|(q, a)| **a == Some(q.answer))
                    .count();
                PoiResult {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    observed_s: self.observed_s[k],
                    observed: self.observed_s[k] >= self.map.observe_s,
                    answered: self.answers[k].first().copied().flatten(),
                    correct: correct_n == qs.len(),
                    answers: self.answers[k].clone(),
                    correct_n,
                    questions_n: qs.len(),
                    found: self.found[k].is_some(),
                    found_t: self.found[k],
                    t_start: p.t_start,
                    happened: self.elapsed >= p.t_start,
                    track_s: self.track_s[k],
                }
            })
            .collect();
        let all_wp = self.next_wp >= self.map.waypoints.len();
        let found_n = pois.iter().filter(|p| p.found).count();
        // 문항은 발견한 상황의 것만 센다(못 찾은 상황은 발견 비율로 따로 본다)
        let correct_n: usize = pois.iter().filter(|p| p.found).map(|p| p.correct_n).sum();
        let questions_n: usize = pois.iter().filter(|p| p.found).map(|p| p.questions_n).sum();
        // 일어난 상황의 3/4 이상을 찾고, 찾은 상황 문항의 80% 이상을 맞히고, 오보는 3번까지
        let n = pois.iter().filter(|p| p.happened).count();
        let all_ok = found_n * 4 >= n * 3
            && found_n > 0
            && correct_n * 5 >= questions_n * 4
            && self.false_reports <= MAX_FALSE_REPORTS;
        ReconStats {
            waypoints_done: self.next_wp,
            waypoints_total: self.map.waypoints.len(),
            waypoint_times: self.wp_times.clone(),
            battery_pct: self.battery_pct(),
            used_wh: self.used_wh,
            landed_home: self.landed_home,
            below_reserve: self.below_reserve,
            pass: all_wp && all_ok && self.landed_home && !self.below_reserve,
            pois,
            correct_n,
            questions_n,
            found_n,
            happened_n: n,
            false_reports: self.false_reports,
            orbit_s: self.orbit_s,
            night: self.night,
        }
    }
}

#[cfg(test)]
pub fn test_map() -> ReconMap {
    ReconMap::from_json(include_str!("../../../maps/recon-site.json")).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hover_power_and_endurance_are_plausible() {
        // 28kg 헥사 방제기 제자리: 로터당 약 46N → 약 3~4kW, 700Wh면 10분대
        let t = 28.0 * 9.81 / 6.0;
        let p = power_w(&[t; 6], 0.762, 40.0);
        assert!(p > 2500.0 && p < 4500.0, "{p}W");
        let minutes = 700.0 / p * 60.0;
        assert!(minutes > 9.0 && minutes < 17.0, "{minutes}분");
    }

    #[test]
    fn quad_400mm_endurance_is_plausible() {
        // 400mm급 1.6kg 쿼드(10인치), 4S 5000mAh(74Wh): 제자리 약 200W → 20분 안팎
        let af = crate::airframe::AirframeConfig::from_json(include_str!(
            "../../../web/public/airframes/quad-400mm.json"
        ))
        .unwrap();
        let map = test_map();
        let t = af.mass_kg * 9.81 / 4.0;
        let p = power_w(&[t; 4], af.rotors.prop_diameter_m, map.electronics_w);
        assert!(p > 150.0 && p < 300.0, "{p}W");
        let minutes = map.battery_wh / p * 60.0;
        assert!(minutes > 14.0 && minutes < 30.0, "{minutes}분");
    }

    /// 경로점: 수평 8m 안·높이 ±5m면 지남. 위로 지나가도 높이가 크게 다르면 안 지남
    #[test]
    fn waypoint_pass_needs_radius_and_altitude() {
        let map = test_map();
        let w = map.waypoints[0];
        let mut run = ReconRun::new(map.clone());
        let step = |run: &mut ReconRun, x: f64, alt: f64| {
            run.step(
                0.0,
                DVec3::new(x, w[1], alt + 0.5),
                alt,
                0.0,
                true,
                false,
                300.0,
                0.001,
            )
        };
        step(&mut run, w[0], w[2] + 9.0);
        assert_eq!(run.next_wp, 0, "9m 높으면 안 지남");
        let (d, dz) = run
            .next_gap(DVec3::new(w[0], w[1], 0.0), w[2] + 9.0)
            .unwrap();
        assert!(d < 0.1 && (dz - 9.0).abs() < 1e-9);
        step(&mut run, w[0] + 7.5, w[2] - 4.5);
        assert_eq!(run.next_wp, 1, "7.5m 옆·4.5m 낮아도 지남");
    }

    #[test]
    fn waypoints_in_order_observation_and_answers() {
        let map = test_map();
        let mut run = ReconRun::new(map.clone());
        let dt = 0.001;
        // 두 번째 경로점에 먼저 가도 세지 않는다
        let w1 = map.waypoints[1];
        run.step(
            0.0,
            DVec3::new(w1[0], w1[1], w1[2]),
            w1[2],
            0.0,
            true,
            false,
            1000.0,
            dt,
        );
        assert_eq!(run.next_wp, 0);
        for (i, w) in map.waypoints.iter().enumerate() {
            run.step(
                i as f64,
                DVec3::new(w[0], w[1], w[2] + 0.5),
                w[2],
                0.0,
                true,
                false,
                1000.0,
                dt,
            );
        }
        assert_eq!(run.next_wp, map.waypoints.len());
        // 관찰 전에는 답을 받지 않는다
        assert_eq!(
            run.answer(0, 0, map.pois[0].answer),
            AnswerResult::NotObserved
        );
        // 관심 지점 바로 위 15m에서 아래를 4초 보면 관찰 완료
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        let p = map.pois[0].pos;
        for _ in 0..4000 {
            run.step(
                10.0,
                DVec3::new(p[0] + 1.0, p[1], 15.0),
                15.0,
                0.0,
                true,
                false,
                1000.0,
                dt,
            );
        }
        assert!(run.observed_s[0] >= map.observe_s);
        // 보고 전에는 답을 받지 않고, 바로 아래(조준점)를 보고하면 그 지점을 찾은 것
        assert_eq!(
            run.answer(0, 0, map.pois[0].answer),
            AnswerResult::NotObserved
        );
        assert_eq!(run.report(DVec3::new(p[0] + 1.0, p[1], 15.0), 0.0), 0);
        assert_eq!(run.answer(0, 0, map.pois[0].answer), AnswerResult::Accepted);
        // 한 번 고른 답은 바꿀 수 없다
        assert_eq!(run.answer(0, 0, 0), AnswerResult::AlreadyAnswered);
        let st = run.stats();
        assert!(st.pois[0].correct && !st.pois[1].observed);
        assert!(!st.pass, "다른 지점·귀환이 남음");
        // 배터리: 1000W로 지금까지 쓴 만큼 줄었다
        assert!(st.battery_pct < 100.0 && st.used_wh > 1.0);
    }

    /// 판단 틱 사이에 스친 상황: 화면에서 벗어나도 1.5초 동안은 '방금 본 상황'으로 남는다
    #[test]
    fn seen_recent_keeps_a_brief_glimpse_for_a_while() {
        let map = test_map();
        let mut run = ReconRun::new(map.clone());
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 1.0,
            thermal: false,
        };
        let p = map.pois[0].pos;
        let dt = 0.001;
        let over = DVec3::new(p[0] + 1.0, p[1], 15.0);
        let away = DVec3::new(p[0] + 200.0, p[1], 15.0);
        let mut fly = |run: &mut ReconRun, at: DVec3, n: usize| {
            for _ in 0..n {
                run.step(0.0, at, 15.0, 0.0, true, false, 300.0, dt);
            }
        };
        assert!(
            run.seen_recent(SEEN_RECENT_S).is_empty(),
            "아직 아무것도 안 봄"
        );
        // 0.3초만 스침
        fly(&mut run, over, 300);
        assert!(run.seen_recent(SEEN_RECENT_S).contains(&0));
        fly(&mut run, away, 1000);
        assert!(run.visible(away, 0.0).is_empty(), "지금은 화면 밖");
        assert!(run.seen_recent(SEEN_RECENT_S).contains(&0), "1초 전에 봄");
        fly(&mut run, away, 1000);
        assert!(
            !run.seen_recent(SEEN_RECENT_S).contains(&0),
            "2초가 지나면 잊음"
        );
    }

    #[test]
    fn landing_home_counts_but_crash_does_not() {
        let map = test_map();
        let s = map.start;
        let at = DVec3::new(s[0] + 1.0, s[1], 0.5);
        let mut run = ReconRun::new(map.clone());
        run.step(0.0, at, 2.0, 0.0, true, false, 1000.0, 0.001);
        run.step(0.0, at, 0.0, 0.0, false, false, 1000.0, 0.001);
        assert!(run.landed_home);
        let mut run = ReconRun::new(map);
        run.step(0.0, at, 2.0, 0.0, true, false, 1000.0, 0.001);
        run.step(0.0, at, 0.0, 0.0, false, true, 1000.0, 0.001);
        assert!(!run.landed_home, "추락은 귀환 착륙이 아님");
    }

    /// 시가지: 사이에 건물이 있으면 관심 지점을 본 것으로 치지 않고, 여러 문항은 따로 답한다
    #[test]
    fn buildings_block_the_view_and_questions_are_separate() {
        let mut map = test_map();
        map.buildings = vec![];
        map.pois = vec![Poi {
            id: "acc".into(),
            name: "교통사고".into(),
            pos: [0.0, 30.0],
            question: String::new(),
            options: vec![],
            answer: 0,
            questions: vec![
                Question {
                    text: "차 몇 대".into(),
                    options: vec!["1".into(), "2".into()],
                    answer: 1,
                },
                Question {
                    text: "지원".into(),
                    options: vec!["경찰".into(), "구급".into()],
                    answer: 1,
                },
            ],
            kind: "traffic_accident".into(),
            h: 1.0,
            t_start: 0.0,
            path: vec![],
            speed: 0.0,
        }];
        let watch = |map: &ReconMap| {
            let mut run = ReconRun::new(map.clone());
            run.camera = Camera {
                pitch_deg: 45.0,
                zoom: 2.0,
                ..run.camera
            };
            for _ in 0..5000 {
                // 남쪽 20m 높이 21m에서 북쪽(관심 지점)을 45° 아래로
                run.step(
                    0.0,
                    DVec3::new(0.0, 10.0, 21.0),
                    20.5,
                    0.0,
                    true,
                    false,
                    100.0,
                    0.001,
                );
            }
            run
        };
        let mut run = watch(&map);
        assert!(
            run.observed_s[0] >= map.observe_s,
            "가림이 없으면 보인다: {}",
            run.observed_s[0]
        );
        // 남쪽 20m·21m 높이에서 45° 아래 = 조준점이 지점(북쪽 20m)에 닿는다
        assert_eq!(run.report(DVec3::new(0.0, 10.0, 21.0), 0.0), 0);
        assert_eq!(run.answer(0, 0, 1), AnswerResult::Accepted);
        assert_eq!(run.answer(0, 1, 0), AnswerResult::Accepted);
        let st = run.stats();
        assert_eq!((st.correct_n, st.questions_n), (1, 2));
        assert!(!st.pois[0].correct);
        // 사이에 높은 건물(y 18~24, 높이 30m)이 있으면 보지 못한다
        map.buildings = vec![[0.0, 21.0, 20.0, 6.0, 30.0]];
        let run = watch(&map);
        assert_eq!(run.observed_s[0], 0.0);
        // 대상이 서 있는 건물(옥상 시설)은 가리지 않는다
        map.buildings = vec![[0.0, 30.0, 10.0, 10.0, 12.0]];
        let run = watch(&map);
        assert!(
            run.observed_s[0] >= map.observe_s,
            "옥상 대상: {}",
            run.observed_s[0]
        );
    }

    /// 다각형 건물(실제 지형 바탕 지도)도 시야를 가린다. 대상이 그 옥상 위면 가리지 않는다
    #[test]
    fn footprints_block_the_view() {
        let fp = |pts: Vec<[f64; 2]>, h: f64| crate::footprint::Footprint { pts, h };
        let mut map = test_map();
        map.buildings = vec![];
        // 비스듬한 벽(남서–북동 방향 얇은 건물)이 카메라(0,10,21)와 대상(0,30,1) 사이
        map.footprints = vec![fp(
            vec![[-10.0, 16.0], [-8.0, 14.0], [12.0, 24.0], [10.0, 26.0]],
            30.0,
        )];
        assert!(map.blocked(DVec3::new(0.0, 10.0, 21.0), DVec3::new(0.0, 30.0, 1.0)));
        // 위로 넘겨 보면 안 가림
        assert!(!map.blocked(DVec3::new(0.0, 10.0, 60.0), DVec3::new(0.0, 10.5, 31.0)));
        let mut map = test_map();
        map.buildings = vec![];
        map.footprints = vec![fp(
            vec![[-5.0, 25.0], [5.0, 25.0], [5.0, 35.0], [-5.0, 35.0]],
            12.0,
        )];
        assert!(
            !map.blocked(DVec3::new(0.0, 10.0, 21.0), DVec3::new(0.0, 30.0, 12.9)),
            "옥상 위 대상"
        );
        assert_eq!(map.prisms().len(), 1);
        // JSON에서 읽기(없으면 빈 목록)
        let json = serde_json::to_string(&map).unwrap();
        assert_eq!(ReconMap::from_json(&json).unwrap().footprints.len(), 1);
        assert!(test_map().footprints.is_empty());
    }

    #[test]
    fn box_distance_and_segment() {
        let b = [0.0, 0.0, 10.0, 10.0, 20.0];
        assert_eq!(box_distance(DVec3::new(0.0, 0.0, 10.0), &b), 0.0);
        assert!((box_distance(DVec3::new(8.0, 0.0, 10.0), &b) - 3.0).abs() < 1e-9);
        assert!((box_distance(DVec3::new(0.0, 0.0, 25.0), &b) - 5.0).abs() < 1e-9);
        assert!(segment_hits_box(
            DVec3::new(-20.0, 0.0, 5.0),
            DVec3::new(20.0, 0.0, 5.0),
            &b
        ));
        assert!(!segment_hits_box(
            DVec3::new(-20.0, 0.0, 25.0),
            DVec3::new(20.0, 0.0, 25.0),
            &b
        ));
    }

    /// 발견 보고: 상황이 없는 곳은 오보, 아직 일어나지 않은 상황은 보고되지 않고, 멀면 알아볼 수 없음
    #[test]
    fn report_needs_an_incident_at_the_crosshair() {
        let mut map = test_map();
        map.buildings = vec![];
        map.pois.truncate(1);
        map.pois[0].pos = [0.0, 30.0];
        map.pois[0].t_start = 5.0;
        let mut run = ReconRun::new(map);
        run.camera = Camera {
            pitch_deg: 45.0,
            zoom: 2.0,
            thermal: false,
        };
        let at = DVec3::new(0.0, 10.0, 21.0);
        // 아직 일어나지 않음 → 오보
        assert_eq!(run.report(at, 0.0), REPORT_FALSE);
        for _ in 0..6000 {
            run.step(0.0, at, 20.5, 0.0, true, false, 100.0, 0.001);
        }
        // 엉뚱한 곳(기수를 동쪽으로) → 오보
        assert_eq!(run.report(at, std::f64::consts::FRAC_PI_2), REPORT_FALSE);
        // 줌 1×면 식별 거리 25m < 거리 28m → 알아볼 수 없음(오보 아님)
        run.camera.zoom = 1.0;
        assert_eq!(run.report(at, 0.0), REPORT_TOO_FAR);
        run.camera.zoom = 2.0;
        assert_eq!(run.report(at, 0.0), 0);
        let st = run.stats();
        assert_eq!((st.found_n, st.false_reports), (1, 2));
        assert!(st.pois[0].found_t.unwrap() >= 5.0);
    }

    /// 움직이는 대상: 고리 경로를 속도대로 돌고, 보고는 지금 자리 둘레에서만 되며, 찾은 뒤 화면에 담은 시간을 센다
    #[test]
    fn moving_target_follows_path_and_tracks() {
        let path = vec![[0.0, 0.0], [40.0, 0.0], [40.0, 40.0], [0.0, 40.0]];
        assert_eq!(path_pos(&path, 10.0, 0.0), Some([0.0, 0.0]));
        assert_eq!(path_pos(&path, 10.0, 5.0), Some([40.0, 10.0]));
        assert_eq!(
            path_pos(&path, 10.0, 16.0),
            Some([0.0, 0.0]),
            "한 바퀴(160m)면 처음 자리"
        );
        let mut map = test_map();
        map.buildings = vec![];
        map.pois.truncate(1);
        map.pois[0].pos = [0.0, 0.0];
        map.pois[0].path = path;
        map.pois[0].speed = 10.0;
        map.pois[0].t_start = 0.0;
        let mut run = ReconRun::new(map);
        run.camera = Camera {
            pitch_deg: 90.0,
            zoom: 2.0,
            thermal: false,
        };
        // 5초 뒤 차는 (40, 10): 바로 위 30m에서 보면 찾고, 처음 자리(0,0) 위에서는 오보
        for _ in 0..5000 {
            run.step(
                0.0,
                DVec3::new(40.0, 10.0, 30.0),
                29.5,
                0.0,
                true,
                false,
                100.0,
                0.001,
            );
        }
        assert_eq!(run.report(DVec3::new(0.5, 0.0, 30.0), 0.0), REPORT_FALSE);
        assert_eq!(run.report(DVec3::new(40.0, 10.0, 30.0), 0.0), 0);
        // 차를 따라가며(바로 위) 3초 담으면 추적 3초
        for i in 0..3000 {
            let at = run.poi_pos(0);
            run.step(
                i as f64,
                DVec3::new(at[0], at[1], 30.0),
                29.5,
                0.0,
                true,
                false,
                100.0,
                0.001,
            );
        }
        assert!(
            run.stats().pois[0].track_s > 2.5,
            "{}",
            run.stats().pois[0].track_s
        );
    }

    /// 야간: 열화상이 아니면 식별 거리가 반으로
    #[test]
    fn night_halves_range_without_thermal() {
        let mut run = ReconRun::new(test_map());
        let day = run.detect_range();
        run.night = true;
        assert!((run.detect_range() - day / 2.0).abs() < 1e-9);
        run.camera.thermal = true;
        assert!((run.detect_range() - day).abs() < 1e-9);
    }
}
