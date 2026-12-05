use glam::DVec3;

use crate::airframe::AirframeConfig;
use crate::controller::Controller;
use crate::input::{FlightMode, Sticks};
use crate::physics::{self, BodyState};

/// 물리 적분 간격: 1ms (1kHz)
pub const DT: f64 = 0.001;

/// 한 대의 기체 시뮬레이션. 바람·고장 주입은 이후 단계에서 추가한다.
#[derive(Debug, Clone)]
pub struct Sim {
    pub airframe: AirframeConfig,
    pub state: BodyState,
    pub sticks: Sticks,
    pub mode: FlightMode,
    controller: Controller,
    /// 누적 스텝 수. 시간 = tick * DT
    pub tick: u64,
}

impl Sim {
    /// `start_xy`: 시작 지점(m, ENU), `heading_rad`: 기수 방위(0 = 전방 E지점 방향)
    pub fn new(airframe: AirframeConfig, start_xy: [f64; 2], heading_rad: f64) -> Self {
        let pos = DVec3::new(start_xy[0], start_xy[1], airframe.skid_height_m);
        let state = BodyState::at_rest(pos, heading_rad);
        let mut controller = Controller::default();
        controller.reset(&state);
        Self {
            airframe,
            state,
            sticks: Sticks::default(),
            mode: FlightMode::default(),
            controller,
            tick: 0,
        }
    }

    pub fn set_sticks(&mut self, sticks: Sticks) {
        self.sticks = sticks.clamped();
    }

    pub fn step(&mut self) {
        let cmd = self
            .controller
            .update(&self.state, self.sticks, self.mode, &self.airframe, DT);
        physics::step(&mut self.state, cmd, &self.airframe, DT);
        self.tick += 1;
    }

    pub fn step_n(&mut self, n: u32) {
        for _ in 0..n {
            self.step();
        }
    }

    pub fn time_s(&self) -> f64 {
        self.tick as f64 * DT
    }

    /// 스키드 기준 고도(m). 실기시험 기준고도(3~5m)는 이 값으로 판정한다.
    pub fn skid_altitude_m(&self) -> f64 {
        self.state.position.z - self.airframe.skid_height_m
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::airframe::test_airframe;

    fn sim() -> Sim {
        Sim::new(test_airframe(), [0.0, -7.5], 0.0)
    }

    #[test]
    fn stays_on_ground_without_throttle() {
        let mut s = sim();
        s.step_n(2000);
        assert!(s.state.on_ground);
        assert!(s.skid_altitude_m().abs() < 1e-9);
    }

    #[test]
    fn climbs_then_holds_altitude() {
        let mut s = sim();
        s.set_sticks(Sticks {
            throttle: 0.5,
            ..Default::default()
        });
        s.step_n(3000);
        let alt = s.skid_altitude_m();
        assert!(alt > 2.0, "3초간 상승해야 함: {alt}");
        s.set_sticks(Sticks::default());
        s.step_n(2000);
        let a1 = s.skid_altitude_m();
        s.step_n(5000);
        let a2 = s.skid_altitude_m();
        assert!(
            (a2 - a1).abs() < 0.1,
            "중립 스로틀에서 고도 유지: {a1} → {a2}"
        );
    }

    #[test]
    fn pitch_forward_moves_toward_e() {
        let mut s = sim();
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2500);
        let y0 = s.state.position.y;
        s.set_sticks(Sticks {
            pitch: 0.4,
            ..Default::default()
        });
        s.step_n(3000);
        assert!(
            s.state.position.y > y0 + 3.0,
            "전진: {} → {}",
            y0,
            s.state.position.y
        );
        assert!(
            s.state.position.x.abs() < 0.5,
            "좌우 쏠림 없음: {}",
            s.state.position.x
        );
    }

    #[test]
    fn rudder_right_turns_clockwise() {
        let mut s = sim();
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2500);
        s.set_sticks(Sticks {
            yaw: 1.0,
            ..Default::default()
        });
        s.step_n(1000);
        let moving = s.state.heading_rad().to_degrees();
        assert!(moving > 30.0, "러더 오른쪽 = 시계 방향: {moving}");
        // 러더를 놓으면 목표 방위(최대 각속도 90도/s × 1초 = 90도)에 수렴
        s.set_sticks(Sticks::default());
        s.step_n(3000);
        let h = s.state.heading_rad().to_degrees();
        assert!((h - 90.0).abs() < 3.0, "1초 러더 후 약 90도에서 정지: {h}");
    }

    #[test]
    fn gps_mode_stops_when_sticks_released() {
        let mut s = sim();
        s.mode = FlightMode::Gps;
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2500);
        s.set_sticks(Sticks {
            roll: 1.0,
            ..Default::default()
        });
        s.step_n(3000);
        s.set_sticks(Sticks::default());
        s.step_n(6000);
        assert!(s.state.velocity.truncate().length() < 0.3);
    }

    #[test]
    fn deterministic() {
        let run = || {
            let mut s = sim();
            s.set_sticks(Sticks {
                throttle: 0.7,
                pitch: 0.3,
                roll: -0.2,
                yaw: 0.4,
            });
            s.step_n(5000);
            s.state.position
        };
        assert_eq!(run(), run());
    }
}
