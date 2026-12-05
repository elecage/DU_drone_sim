use glam::DVec3;

use crate::airframe::{AirframeConfig, MotorPos};
use crate::controller::Controller;
use crate::input::{FlightMode, Sticks};
use crate::physics::{self, BodyState};
use crate::wind::{Wind, WindConfig};

/// 물리 적분 간격: 1ms (1kHz)
pub const DT: f64 = 0.001;

/// 한 대의 기체 시뮬레이션.
#[derive(Debug, Clone)]
pub struct Sim {
    pub airframe: AirframeConfig,
    pub layout: Vec<MotorPos>,
    pub state: BodyState,
    pub sticks: Sticks,
    pub mode: FlightMode,
    pub wind: Wind,
    pub controller: Controller,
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
            layout: airframe.motor_layout(),
            airframe,
            state,
            sticks: Sticks::default(),
            mode: FlightMode::default(),
            wind: Wind::new(WindConfig::default()),
            controller,
            tick: 0,
        }
    }

    pub fn set_sticks(&mut self, sticks: Sticks) {
        self.sticks = sticks.clamped();
    }

    pub fn set_wind(&mut self, config: WindConfig) {
        self.wind = Wind::new(config);
    }

    pub fn step(&mut self) {
        self.wind.step(DT);
        let out = self.controller.update(
            &self.state,
            self.sticks,
            self.mode,
            &self.airframe,
            &self.layout,
            DT,
        );
        physics::step(
            &mut self.state,
            &out.w_cmd[..self.layout.len()],
            &self.layout,
            &self.airframe,
            self.wind.velocity(),
            DT,
        );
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

    fn takeoff(s: &mut Sim, alt: f64) {
        s.set_sticks(Sticks {
            throttle: 0.7,
            ..Default::default()
        });
        while s.skid_altitude_m() < alt {
            s.step();
        }
        s.set_sticks(Sticks::default());
        s.step_n(3000);
    }

    #[test]
    fn hover_rpm_and_tilt_response_are_realistic() {
        let mut s = sim();
        takeoff(&mut s, 4.0);
        let rpm = crate::airframe::rad_to_rpm(s.state.motor_w[0]);
        assert!(rpm > 3000.0 && rpm < 3600.0, "호버 회전수 {rpm}");
        // 엘리베이터 끝까지: 0.5초 안에 목표 기울기(25도)의 90%에 도달, 크게 넘치지 않음
        s.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        let mut t90 = None;
        let mut peak: f64 = 0.0;
        for i in 0..1500 {
            s.step();
            let tilt = s.state.tilt_rad().to_degrees();
            peak = peak.max(tilt);
            if t90.is_none() && tilt > 22.5 {
                t90 = Some(i as f64 * DT);
            }
        }
        let t90 = t90.expect("기울기 도달");
        assert!(t90 > 0.15 && t90 < 0.5, "기울기 도달 시간 {t90}s");
        assert!(peak < 28.0, "오버슈트 {peak}도");
    }

    #[test]
    fn atti_top_speed_is_realistic() {
        let mut s = sim();
        takeoff(&mut s, 4.0);
        s.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        s.step_n(12_000);
        let v = s.state.velocity.truncate().length();
        assert!(v > 8.0 && v < 13.0, "자세모드 최고 속도 {v} m/s");
        assert!(
            (s.skid_altitude_m() - 4.0).abs() < 1.0,
            "고속에서도 고도 유지: {}",
            s.skid_altitude_m()
        );
    }

    #[test]
    fn atti_drifts_with_wind_gps_holds() {
        let wind = WindConfig {
            speed_mps: 4.0,
            from_deg: 90.0,
            ..Default::default()
        };
        // 자세모드: 오른쪽에서 부는 바람에 왼쪽으로 밀린다
        let mut s = sim();
        s.set_wind(wind);
        takeoff(&mut s, 4.0);
        let x0 = s.state.position.x;
        s.step_n(8000);
        assert!(
            s.state.position.x < x0 - 5.0,
            "자세모드 바람 표류: {} → {}",
            x0,
            s.state.position.x
        );
        // GPS: 같은 바람에서 1m 이내로 버틴다
        let mut s = sim();
        s.mode = FlightMode::Gps;
        s.set_wind(wind);
        takeoff(&mut s, 4.0);
        s.step_n(5000);
        let p0 = s.state.position.truncate();
        s.step_n(10_000);
        let d = (s.state.position.truncate() - p0).length();
        assert!(d < 1.0, "GPS 위치 유지 오차 {d} m");
        assert!(
            s.state.tilt_rad().to_degrees() > 2.0,
            "바람을 버티려면 기울어야 함"
        );
    }

    #[test]
    fn lands_and_disarms() {
        let mut s = sim();
        takeoff(&mut s, 3.0);
        s.set_sticks(Sticks {
            throttle: -1.0,
            ..Default::default()
        });
        s.step_n(8000);
        assert!(s.state.on_ground);
        s.set_sticks(Sticks::default());
        s.step_n(3000);
        assert!(!s.controller.armed, "착지 후 모터 정지");
        assert!(s.state.motor_w[0] < 50.0);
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
            s.set_wind(WindConfig {
                speed_mps: 3.0,
                gust_mps: 1.0,
                ..Default::default()
            });
            s.step_n(5000);
            s.state.position
        };
        assert_eq!(run(), run());
    }
}

#[cfg(test)]
mod tune {
    use super::*;
    use crate::airframe::test_airframe;

    #[test]
    #[ignore]
    fn print_tilt_response() {
        for (ap, rp, ri) in [
            (6.0, 12.0, 4.0),
            (4.5, 12.0, 2.0),
            (4.0, 15.0, 2.0),
            (5.0, 18.0, 3.0),
            (3.5, 18.0, 2.0),
            (4.0, 20.0, 0.5),
        ] {
            let mut a = test_airframe();
            a.gains.angle_p = ap;
            a.gains.rate_p = rp;
            a.gains.rate_i = ri;
            let mut s = Sim::new(a, [0.0, 0.0], 0.0);
            s.set_sticks(Sticks {
                throttle: 0.7,
                ..Default::default()
            });
            while s.skid_altitude_m() < 4.0 {
                s.step();
            }
            s.set_sticks(Sticks::default());
            s.step_n(3000);
            s.set_sticks(Sticks {
                pitch: 1.0,
                ..Default::default()
            });
            let (mut t90, mut peak) = (f64::NAN, 0.0f64);
            for i in 0..1500 {
                s.step();
                let t = s.state.tilt_rad().to_degrees();
                peak = peak.max(t);
                if t90.is_nan() && t > 22.5 {
                    t90 = i as f64 * DT;
                }
            }
            let tilt_end = s.state.tilt_rad().to_degrees();
            s.set_sticks(Sticks::default());
            let mut settle = f64::NAN;
            for i in 0..3000 {
                s.step();
                if settle.is_nan() && s.state.tilt_rad().to_degrees() < 2.0 + 0.0 && i > 50 {
                    settle = i as f64 * DT;
                }
            }
            println!("ap={ap} rp={rp} ri={ri}: t90={t90:.3} peak={peak:.1} end={tilt_end:.1} level_after_release={settle:.2}s");
        }
    }
}
