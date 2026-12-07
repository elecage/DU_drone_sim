//! FPV 비행 코스: 게이트(문) 통과 판정과 랩 타임.
//!
//! 게이트는 세운 사각 문이다. 기체 중심이 정해진 방향(`heading_deg`, 0 = +y 전방, 오른쪽 +)으로 문 면을 지나가고,
//! 지나간 점이 문 안(가로 `width`, 세로 `height`)이면 통과다. 게이트는 순서대로 지나야 하고(다음 게이트만 센다),
//! 0번 게이트가 출발·결승선이다: 처음 지나면 랩 시계가 시작되고, 모든 게이트를 지난 뒤 0번을 다시 지나면 한 랩이다.
//! 게이트 기둥 두 개는 충돌 장애물(`damage::Obstacle`)로 쓴다.

use crate::damage::{Obstacle, ObstacleKind};
use glam::DVec3;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Gate {
    /// 문 가운데(m, ENU): x, y, 지면에서 문 가운데까지 높이
    pub center: [f64; 3],
    /// 지나가는 방향(도, 0 = +y, 오른쪽 +)
    pub heading_deg: f64,
    pub width: f64,
    pub height: f64,
}

impl Gate {
    fn normal(&self) -> DVec3 {
        let h = self.heading_deg.to_radians();
        DVec3::new(h.sin(), h.cos(), 0.0)
    }
    fn right(&self) -> DVec3 {
        let h = self.heading_deg.to_radians();
        DVec3::new(h.cos(), -h.sin(), 0.0)
    }
    fn c(&self) -> DVec3 {
        DVec3::from(self.center)
    }

    /// `a` → `b`로 움직일 때 이 문을 정방향으로 지났는지
    pub fn crossed(&self, a: DVec3, b: DVec3) -> bool {
        let n = self.normal();
        let d0 = (a - self.c()).dot(n);
        let d1 = (b - self.c()).dot(n);
        if !(d0 < 0.0 && d1 >= 0.0) {
            return false;
        }
        let p = a + (b - a) * (-d0 / (d1 - d0));
        let v = p - self.c();
        v.dot(self.right()).abs() <= self.width / 2.0 && v.z.abs() <= self.height / 2.0
    }

    /// 문 양쪽 기둥(충돌 장애물)
    pub fn posts(&self) -> [Obstacle; 2] {
        let r = self.right() * (self.width / 2.0 + 0.05);
        let top = self.center[2] + self.height / 2.0 + 0.05;
        let post = |s: f64| Obstacle {
            kind: ObstacleKind::Gate,
            x: self.center[0] + r.x * s,
            y: self.center[1] + r.y * s,
            radius: 0.05,
            height: top,
        };
        [post(1.0), post(-1.0)]
    }
}

/// FPV 코스 지도(`maps/fpv-*.json`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpvCourse {
    pub id: String,
    pub title: String,
    /// 조종자 위치, 출발 위치와 기수(도)
    pub pilot: [f64; 2],
    pub start: [f64; 2],
    #[serde(default)]
    pub start_heading_deg: f64,
    pub gates: Vec<Gate>,
    /// 목표 랩 수
    #[serde(default = "default_laps")]
    pub laps: u32,
}

fn default_laps() -> u32 {
    3
}

impl FpvCourse {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
    pub fn obstacles(&self) -> Vec<Obstacle> {
        self.gates.iter().flat_map(|g| g.posts()).collect()
    }
}

/// 한 번의 코스 비행 기록
#[derive(Debug, Clone, Serialize)]
pub struct FpvRun {
    pub course: FpvCourse,
    /// 다음에 지나야 할 게이트
    pub next: usize,
    /// 지금 랩을 시작한 시각(출발 게이트를 지나기 전이면 None)
    pub lap_start: Option<f64>,
    /// 마친 랩 시간(s)
    pub laps: Vec<f64>,
    /// 이번 랩에서 지난 게이트 시각(랩 시작부터, s)
    pub splits: Vec<f64>,
    pub finished: bool,
    #[serde(skip)]
    last: Option<DVec3>,
}

impl FpvRun {
    pub fn new(course: FpvCourse) -> Self {
        Self {
            course,
            next: 0,
            lap_start: None,
            laps: vec![],
            splits: vec![],
            finished: false,
            last: None,
        }
    }

    /// 처음부터 다시(기체를 출발점에 놓을 때)
    pub fn restart(&mut self) {
        *self = Self::new(self.course.clone());
    }

    /// 매 스텝: 시각 t(s), 기체 중심 위치. 게이트를 지나면 true
    pub fn step(&mut self, t: f64, pos: DVec3) -> bool {
        let prev = self.last.replace(pos);
        let Some(prev) = prev else { return false };
        if self.finished || self.course.gates.is_empty() {
            return false;
        }
        let g = self.course.gates[self.next];
        if !g.crossed(prev, pos) {
            return false;
        }
        let n = self.course.gates.len();
        match (self.next, self.lap_start) {
            // 출발선(0번)을 처음 지남: 랩 시작
            (0, None) => {
                self.lap_start = Some(t);
                self.splits.clear();
            }
            // 모든 게이트를 지나 출발선으로 돌아옴: 한 랩
            (0, Some(t0)) => {
                self.laps.push(t - t0);
                self.splits.clear();
                if self.laps.len() as u32 >= self.course.laps {
                    self.finished = true;
                    self.lap_start = None;
                } else {
                    self.lap_start = Some(t);
                }
            }
            (_, Some(t0)) => self.splits.push(t - t0),
            (_, None) => {}
        }
        self.next = (self.next + 1) % n;
        true
    }

    pub fn best(&self) -> Option<f64> {
        self.laps.iter().copied().reduce(f64::min)
    }

    /// 화면용 상태: [다음 게이트, 게이트 수, 마친 랩, 목표 랩, 지금 랩 시간(s, 출발 전 -1), 최고 랩(-1), 끝남]
    pub fn state(&self, t: f64) -> [f64; 7] {
        [
            self.next as f64,
            self.course.gates.len() as f64,
            self.laps.len() as f64,
            self.course.laps as f64,
            self.lap_start.map_or(-1.0, |t0| t - t0),
            self.best().unwrap_or(-1.0),
            if self.finished { 1.0 } else { 0.0 },
        ]
    }
}

#[cfg(test)]
pub fn test_course() -> FpvCourse {
    FpvCourse::from_json(include_str!("../../../maps/fpv-gates.json")).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gate() -> Gate {
        Gate {
            center: [0.0, 10.0, 1.5],
            heading_deg: 0.0,
            width: 2.0,
            height: 2.0,
        }
    }

    #[test]
    fn crossing_inside_forward_only() {
        let g = gate();
        // 문 안을 앞으로
        assert!(g.crossed(DVec3::new(0.3, 9.9, 1.4), DVec3::new(0.3, 10.1, 1.4)));
        // 거꾸로는 안 됨
        assert!(!g.crossed(DVec3::new(0.3, 10.1, 1.4), DVec3::new(0.3, 9.9, 1.4)));
        // 문 옆·위로 지나면 안 됨
        assert!(!g.crossed(DVec3::new(1.5, 9.9, 1.4), DVec3::new(1.5, 10.1, 1.4)));
        assert!(!g.crossed(DVec3::new(0.0, 9.9, 2.7), DVec3::new(0.0, 10.1, 2.7)));
        // 비스듬한 문(오른쪽 90° = +x 방향으로 지나감)
        let side = Gate {
            heading_deg: 90.0,
            ..gate()
        };
        assert!(side.crossed(DVec3::new(-0.1, 10.2, 1.5), DVec3::new(0.1, 10.2, 1.5)));
        // 기둥은 문 양쪽
        let p = g.posts();
        assert!((p[0].x - 1.05).abs() < 1e-9 && (p[1].x + 1.05).abs() < 1e-9);
    }

    fn fpv_sim() -> crate::sim::Sim {
        let a = crate::airframe::AirframeConfig::from_json(include_str!(
            "../../../web/public/airframes/fpv-5inch.json"
        ))
        .unwrap();
        let mut s = crate::sim::Sim::new(a, [0.0, -4.0], 0.0);
        s.gps.warm_start();
        assert!(s.arm(true));
        s
    }

    fn sticks(throttle: f64, pitch: f64) -> crate::input::Sticks {
        crate::input::Sticks {
            throttle,
            pitch,
            ..Default::default()
        }
    }

    /// FPV 기체: 앵글(자세) 모드로 뜨고 제자리에 머물며, 끝까지 밀면 빠르게 난다
    #[test]
    fn fpv_airframe_hovers_and_flies_fast_in_angle_mode() {
        let mut s = fpv_sim();
        s.set_sticks(sticks(0.6, 0.0));
        while s.skid_altitude_m() < 2.0 {
            s.step();
        }
        s.set_sticks(sticks(0.0, 0.0));
        s.step_n(1500);
        let z0 = s.skid_altitude_m();
        s.step_n(3000);
        let z1 = s.skid_altitude_m();
        assert!((z1 - z0).abs() < 0.3, "고도 유지 {z0:.2} → {z1:.2}");
        assert!(s.state.tilt_rad().to_degrees() < 3.0, "수평 유지");
        s.set_sticks(sticks(0.1, 1.0));
        s.step_n(4000);
        let v = s.state.velocity.truncate().length();
        assert!(v > 12.0, "최고 속도 {v:.1}m/s");
        assert!(!s.state.crashed && s.damage.events.is_empty());
    }

    /// 아크로: 스틱을 놓아도 수평으로 돌아오지 않고 그 자세를 유지한다. 스로틀 가운데 ≈ 제자리 추력
    #[test]
    fn acro_holds_attitude_after_release() {
        let mut s = fpv_sim();
        s.set_sticks(sticks(0.6, 0.0));
        while s.skid_altitude_m() < 3.0 {
            s.step();
        }
        s.set_sticks(sticks(0.0, 0.0));
        s.step_n(1000);
        s.mode = crate::input::FlightMode::Acro;
        let z0 = s.skid_altitude_m();
        s.step_n(500);
        assert!(
            (s.skid_altitude_m() - z0).abs() < 0.5,
            "스로틀 가운데 = 제자리 추력"
        );
        // 잠깐 앞으로 숙였다가 놓는다
        s.set_sticks(sticks(0.0, 0.5));
        s.step_n(150);
        s.set_sticks(sticks(0.0, 0.0));
        s.step_n(100);
        let t1 = s.state.tilt_rad().to_degrees();
        s.step_n(300);
        let t2 = s.state.tilt_rad().to_degrees();
        assert!(t1 > 8.0, "숙인 각 {t1:.1}°");
        assert!(
            (t2 - t1).abs() < 3.0,
            "놓은 뒤에도 자세 유지 {t1:.1}° → {t2:.1}°"
        );
    }

    #[test]
    fn laps_need_all_gates_in_order() {
        let course = test_course();
        assert!(course.gates.len() >= 4);
        let mut run = FpvRun::new(course.clone());
        let mut t = 0.0;
        // 각 게이트를 정방향으로 지나는 두 점
        let through = |g: &Gate| {
            let n = g.normal();
            (g.c() - n * 0.2, g.c() + n * 0.2)
        };
        let fly = |run: &mut FpvRun, t: &mut f64, i: usize| {
            let (a, b) = through(&course.gates[i]);
            run.step(*t, a);
            *t += 1.0;
            run.step(*t, b)
        };
        // 1번 게이트부터 지나면 세지 않는다(출발선이 먼저)
        assert!(!fly(&mut run, &mut t, 1));
        assert!(fly(&mut run, &mut t, 0));
        assert_eq!(run.lap_start, Some(t));
        let start = t;
        for i in 1..course.gates.len() {
            assert!(fly(&mut run, &mut t, i), "게이트 {i}");
        }
        assert!(fly(&mut run, &mut t, 0));
        assert_eq!(run.laps.len(), 1);
        assert!((run.laps[0] - (t - start)).abs() < 1e-9);
        assert_eq!(run.state(t)[2], 1.0);
    }
}
