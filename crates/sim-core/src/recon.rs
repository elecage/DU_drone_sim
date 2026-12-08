//! 정찰·감시: 경로점을 순서대로 지나고, 관심 지점을 짐벌 카메라로 충분히 오래·가까이 관찰해 식별 문제에 답하고,
//! 배터리가 남아 있을 때 출발점으로 돌아와 착륙한다.
//!
//! 배터리는 프로펠러가 만드는 추력에서 유도 동력(운동량 이론, T^1.5 / √(2ρA))을 효율로 나눠 계산하고,
//! 전자 장비 소비를 더한다. 실제 기체의 수치는 교수 검수 후 맞춘다(지금은 교육용 가정).

use crate::damage::{Obstacle, ObstacleKind};
use crate::search::{aim_point, camera_sees, Camera};
use glam::DVec3;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Poi {
    pub id: String,
    pub name: String,
    pub pos: [f64; 2],
    /// 식별 문제와 보기, 정답 번호
    pub question: String,
    pub options: Vec<String>,
    pub answer: usize,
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
    /// 건물: [x, y, 가로, 세로, 높이] (충돌은 원기둥으로 어림)
    #[serde(default)]
    pub buildings: Vec<[f64; 5]>,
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
    pub fn obstacles(&self) -> Vec<Obstacle> {
        self.buildings
            .iter()
            .map(|b| Obstacle {
                kind: ObstacleKind::Building,
                base: 0.0,
                x: b[0],
                y: b[1],
                radius: b[2].max(b[3]) / 2.0,
                height: b[4],
            })
            .collect()
    }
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
    NotObserved = 1,
    AlreadyAnswered = 2,
}

#[derive(Debug, Clone, Serialize)]
pub struct PoiResult {
    pub id: String,
    pub name: String,
    /// 식별 거리 안에서 화면에 담은 시간(s)
    pub observed_s: f64,
    pub observed: bool,
    pub answered: Option<usize>,
    pub correct: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReconStats {
    pub waypoints_done: usize,
    pub waypoints_total: usize,
    /// 경로점마다 지난 시각(s)
    pub waypoint_times: Vec<f64>,
    pub pois: Vec<PoiResult>,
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
    pub answers: Vec<Option<usize>>,
    pub used_wh: f64,
    pub below_reserve: bool,
    pub landed_home: bool,
    was_airborne: bool,
    ticks: u32,
}

const VIEW_EVERY: u32 = 100;

impl ReconRun {
    pub fn new(map: ReconMap) -> Self {
        let n = map.pois.len();
        Self {
            map,
            camera: Camera::default(),
            next_wp: 0,
            wp_times: vec![],
            observed_s: vec![0.0; n],
            answers: vec![None; n],
            used_wh: 0.0,
            below_reserve: false,
            landed_home: false,
            was_airborne: false,
            ticks: 0,
        }
    }

    pub fn detect_range(&self) -> f64 {
        self.map.detect_range_m * self.camera.zoom.max(1.0)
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
        for (k, p) in self.map.pois.iter().enumerate() {
            if camera_sees(pos, heading_rad, self.camera, p.pos, range) {
                self.observed_s[k] += VIEW_EVERY as f64 * dt;
            }
        }
    }

    /// 관찰을 마친(식별 시간 이상) 관심 지점이면 답을 받는다. 한 번 고른 답은 바꿀 수 없다
    /// (결과 창의 정답을 보고 고치지 못하게).
    pub fn answer(&mut self, poi: usize, choice: usize) -> AnswerResult {
        let Some(&seen) = self.observed_s.get(poi) else {
            return AnswerResult::NotObserved;
        };
        if self.answers[poi].is_some() {
            return AnswerResult::AlreadyAnswered;
        }
        if seen < self.map.observe_s {
            return AnswerResult::NotObserved;
        }
        self.answers[poi] = Some(choice);
        AnswerResult::Accepted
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
            .map(|(k, p)| PoiResult {
                id: p.id.clone(),
                name: p.name.clone(),
                observed_s: self.observed_s[k],
                observed: self.observed_s[k] >= self.map.observe_s,
                answered: self.answers[k],
                correct: self.answers[k] == Some(p.answer),
            })
            .collect();
        let all_wp = self.next_wp >= self.map.waypoints.len();
        let all_ok = pois.iter().all(|p| p.correct);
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
        assert_eq!(run.answer(0, map.pois[0].answer), AnswerResult::NotObserved);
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
        assert_eq!(run.answer(0, map.pois[0].answer), AnswerResult::Accepted);
        // 한 번 고른 답은 바꿀 수 없다
        assert_eq!(run.answer(0, 0), AnswerResult::AlreadyAnswered);
        let st = run.stats();
        assert!(st.pois[0].correct && !st.pois[1].observed);
        assert!(!st.pass, "다른 지점·귀환이 남음");
        // 배터리: 1000W로 지금까지 쓴 만큼 줄었다
        assert!(st.battery_pct < 100.0 && st.used_wh > 1.0);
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
}
