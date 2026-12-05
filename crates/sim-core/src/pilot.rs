//! 데모 조종사: 기준 경로를 따라가도록 스틱을 움직인다.
//! 사람 조종자처럼 FC에 스틱 입력만 넣으므로, 학생이 같은 모드·같은 바람에서 어떻게 조작해야 하는지 보여준다.

use glam::{DVec2, DVec3};

use crate::controller::CSC_STICKS;
use crate::course::{wrap_deg, Course, RefPoint};
use crate::input::{FlightMode, Sticks};
use crate::physics::{AIR_DENSITY, GRAVITY};
use crate::sim::Sim;

/// 위치 오차 → 가속도(1/s²), 속도 오차 → 가속도(1/s), 위치 적분(1/s³)
const KP: f64 = 1.5;
const KD: f64 = 2.4;
const KI: f64 = 0.4;
const KZ: f64 = 1.5;
const KYAW: f64 = 2.0;

#[derive(Debug, Clone)]
pub struct DemoPilot {
    pub course: Course,
    pub t: f64,
    integral: DVec2,
}

impl DemoPilot {
    pub fn new(course: Course) -> Self {
        Self {
            course,
            t: 0.0,
            integral: DVec2::ZERO,
        }
    }

    pub fn finished(&self) -> bool {
        self.t >= self.course.duration()
    }

    pub fn reference(&self) -> RefPoint {
        self.course.sample(self.t)
    }

    /// 한 스텝: 다음 스틱 입력을 정하고 기준 시각을 dt만큼 진행
    pub fn step(&mut self, sim: &Sim, dt: f64) -> Sticks {
        let r = self.course.sample(self.t);
        self.t += dt;
        let a = &sim.airframe;
        let s = &sim.state;
        let skid_alt = sim.skid_altitude_m();

        // 고도
        let vz_des = r.vel[2] + KZ * (r.pos[2] - skid_alt);
        let mut throttle = if vz_des >= 0.0 {
            vz_des / a.limits.max_climb_mps
        } else {
            vz_des / a.limits.max_descent_mps
        };
        if s.on_ground {
            // 곧(1초 안에) 이륙해야 하는지. 착륙 중 먼저 닿은 경우는 다시 뜨지 않는다.
            let ahead = self.course.sample(self.t + 1.0);
            let climb_now = r.pos[2] > 0.05 && r.vel[2] >= 0.0;
            let climb_soon = climb_now || (ahead.pos[2] > 0.05 && ahead.vel[2] >= 0.0);
            if !sim.controller.armed {
                // 사람처럼 시동 조작(CSC)으로 모터를 켠다
                return if climb_soon {
                    CSC_STICKS
                } else {
                    Sticks::default()
                };
            }
            if climb_now {
                throttle = throttle.max(0.3);
            } else if climb_soon {
                return Sticks::default(); // 시동 건 채 대기
            } else {
                // 착지 후: 스로틀을 끝까지 내려 모터 정지
                return Sticks {
                    throttle: -1.0,
                    ..Default::default()
                };
            }
        } else if r.pos[2] < 0.02 && r.vel[2] == 0.0 && skid_alt < 0.4 {
            throttle = -1.0; // 접지 직전: 끝까지 내려 착지
        }

        // 수평: 원하는 가속도 → 기울기 → 스틱
        let p = s.position.truncate();
        let v = s.velocity.truncate();
        let pr = DVec2::new(r.pos[0], r.pos[1]);
        let vr = DVec2::new(r.vel[0], r.vel[1]);
        let e = pr - p;
        if skid_alt > 0.3 {
            self.integral = (self.integral + e * dt).clamp_length_max(6.0);
        } else {
            self.integral = DVec2::ZERO;
        }
        // 자세모드에서는 숙련 조종자처럼 평균 바람만큼 미리 기울여 버틴다(항력 모델로 계산).
        // 돌풍은 모른다고 보고 위치 오차·적분으로 따라간다. GPS 모드는 FC가 바람을 보정한다.
        let ff = if sim.effective_mode() == FlightMode::Atti {
            let w = sim.wind.config.mean_velocity().truncate();
            let v_air = v - w;
            let cda = 0.5 * (a.aero.drag_area_m2[0] + a.aero.drag_area_m2[1]);
            let drag = v_air * (0.5 * AIR_DENSITY * cda * v_air.length())
                + v_air * (a.aero.rotor_drag_coeff * a.mass_kg * GRAVITY);
            drag / a.mass_kg
        } else {
            DVec2::ZERO
        };
        let acc =
            (e * KP + (vr - v) * KD + self.integral * KI + ff).clamp_length_max(0.45 * GRAVITY);
        let h = s.heading_rad();
        let fwd = DVec2::new(h.sin(), h.cos());
        let right = DVec2::new(h.cos(), -h.sin());
        let max_tilt = a.limits.max_tilt_deg.to_radians();
        let (pitch, roll) = match sim.effective_mode() {
            FlightMode::Atti => (
                (acc.dot(fwd) / GRAVITY).atan() / max_tilt,
                (acc.dot(right) / GRAVITY).atan() / max_tilt,
            ),
            FlightMode::Gps => {
                let vcmd = vr + e * KP;
                let vmax = a.limits.max_horizontal_mps;
                (vcmd.dot(fwd) / vmax, vcmd.dot(right) / vmax)
            }
        };

        // 기수
        let herr = wrap_deg(r.heading_deg - h.to_degrees());
        let yaw = (r.yaw_rate_dps + KYAW * herr) / a.limits.max_yaw_rate_dps;

        Sticks {
            throttle,
            yaw,
            pitch,
            roll,
        }
        .clamped()
    }
}

/// 기준 경로 대비 오차(수평, 수직)
pub fn tracking_error(sim: &Sim, r: &RefPoint) -> (f64, f64) {
    let p = sim.state.position;
    let h = (DVec3::new(r.pos[0], r.pos[1], 0.0) - DVec3::new(p.x, p.y, 0.0)).length();
    (h, (r.pos[2] - sim.skid_altitude_m()).abs())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::airframe::test_airframe;
    use crate::course::{exam_course, CourseOptions, Path};
    use crate::rules::test_rules;
    use crate::sim::DT;
    use crate::wind::WindConfig;

    fn fly(wind: WindConfig) -> (f64, f64, f64, usize) {
        let rules = test_rules();
        let course = exam_course(&rules, CourseOptions::default());
        let start = rules.point("H").unwrap();
        let mut sim = Sim::new(test_airframe(), start, 0.0);
        sim.obstacles = crate::damage::obstacles_from_rules(&rules);
        sim.set_wind(wind);
        let mut pilot = DemoPilot::new(course);
        let (mut max_h, mut max_v, mut max_yaw) = (0.0f64, 0.0f64, 0.0f64);
        let mut landings = 0;
        let mut was_ground = true;
        while !pilot.finished() {
            let sticks = pilot.step(&sim, DT);
            sim.set_sticks(sticks);
            sim.step();
            if !was_ground && sim.state.on_ground {
                landings += 1;
                if std::env::var("DEMO_DEBUG").is_ok() {
                    let r = pilot.reference();
                    eprintln!(
                        "landing t={:.2} seg={} '{}'",
                        r.t, r.segment, pilot.course.segments[r.segment].label
                    );
                }
            }
            was_ground = sim.state.on_ground;
            // 판정 구간에서만, 구간 시작 1.5초 이후(진입 과도 상태 제외)
            let r = pilot.reference();
            let seg = &pilot.course.segments[r.segment];
            if seg.scored && r.t - seg.t0 > 1.5 && !matches!(seg.path, Path::Yaw { .. }) {
                let (eh, ev) = tracking_error(&sim, &r);
                max_h = max_h.max(eh);
                max_v = max_v.max(ev);
                max_yaw = max_yaw
                    .max(wrap_deg(r.heading_deg - sim.state.heading_rad().to_degrees()).abs());
            }
        }
        if std::env::var("DEMO_DEBUG").is_ok() {
            eprintln!("demo: 최대 수평 오차 {max_h:.2}m, 고도 오차 {max_v:.2}m, 기수 오차 {max_yaw:.1}도, 착륙 {landings}회");
        }
        assert!(
            sim.damage.events.is_empty(),
            "데모 중 파손 {:?}",
            sim.damage.events
        );
        (max_h, max_v, max_yaw, landings)
    }

    #[test]
    fn demo_flies_exam_course_within_tolerance_calm() {
        let (h, v, yaw, landings) = fly(WindConfig::default());
        assert!(h < 1.0, "수평 오차 {h}m (허용 1m)");
        assert!(v < 0.5, "고도 오차 {v}m (허용 0.5m)");
        assert!(yaw < 15.0, "기수 오차 {yaw}도");
        assert_eq!(landings, 3, "비상착륙·정상착륙·측풍착륙");
    }

    #[test]
    #[ignore]
    fn demo_strong_wind_report() {
        // 9m/s + 돌풍 2m/s 는 순간 풍속이 15m/s를 넘어 최대 기울기(25°)로도 버티지 못한다(기체 한계)
        for (speed, gust) in [(5.0, 1.0), (7.0, 1.5), (9.0, 2.0)] {
            let r = fly(WindConfig {
                speed_mps: speed,
                from_deg: 90.0,
                gust_mps: gust,
                ..Default::default()
            });
            eprintln!(
                "wind {speed} gust {gust}: h {:.2} v {:.2} yaw {:.1} landings {}",
                r.0, r.1, r.2, r.3
            );
        }
    }

    #[test]
    fn demo_holds_course_in_5mps_wind() {
        let (h, v, _, landings) = fly(WindConfig {
            speed_mps: 5.0,
            from_deg: 45.0,
            gust_mps: 1.0,
            ..Default::default()
        });
        assert!(h < 1.0, "바람 5m/s 수평 오차 {h}m");
        assert!(v < 0.5);
        assert_eq!(landings, 3);
    }

    #[test]
    fn demo_flies_exam_course_within_tolerance_windy() {
        let wind = WindConfig {
            speed_mps: 3.0,
            from_deg: 90.0,
            gust_mps: 0.6,
            ..Default::default()
        };
        let (h, v, _, landings) = fly(wind);
        assert!(h < 1.0, "바람 3m/s 수평 오차 {h}m");
        assert!(v < 0.5, "바람 3m/s 고도 오차 {v}m");
        assert_eq!(landings, 3);
    }

    /// 커리큘럼 회차별 데모가 모두 끝까지 날고, 판정 구간에서 경로를 잘 따라가는지
    #[test]
    fn curriculum_demos_fly() {
        use crate::course::{lesson_course, DemoOp};
        let rules = test_rules();
        let cur: serde_json::Value =
            serde_json::from_str(include_str!("../../../rules/curriculum-1jong.json")).unwrap();
        for w in cur["weeks"].as_array().unwrap() {
            let id = w["id"].as_str().unwrap();
            let ops: Vec<DemoOp> = serde_json::from_value(w["demo"].clone()).expect(id);
            let course = lesson_course(&rules, &ops, CourseOptions::default()).expect(id);
            let s0 = &course.segments[0];
            let mut sim = Sim::new(
                test_airframe(),
                [s0.start[0], s0.start[1]],
                s0.start_heading_deg.to_radians(),
            );
            sim.obstacles = crate::damage::obstacles_from_rules(&rules);
            let wind = &w["setup"]["wind"];
            sim.set_wind(WindConfig {
                speed_mps: wind["speed"].as_f64().unwrap(),
                from_deg: wind["fromDeg"].as_f64().unwrap(),
                gust_mps: wind["gust"].as_f64().unwrap(),
                ..WindConfig::default()
            });
            if w["setup"]["gps"].as_bool().unwrap() {
                sim.mode = FlightMode::Gps;
            }
            let mut pilot = DemoPilot::new(course);
            let mut max_h = 0.0f64;
            while !pilot.finished() {
                let k = pilot.step(&sim, DT);
                sim.set_sticks(k);
                sim.step();
                let r = pilot.reference();
                let seg = &pilot.course.segments[r.segment];
                if seg.scored && r.t - seg.t0 > 1.5 && !matches!(seg.path, Path::Yaw { .. }) {
                    max_h = max_h.max(tracking_error(&sim, &r).0);
                }
            }
            assert!(max_h < 1.5, "{id}: 수평 오차 {max_h:.2}m");
            assert!(
                sim.damage.events.is_empty(),
                "{id}: 데모 중 파손 {:?}",
                sim.damage.events
            );
            assert!(sim.state.on_ground, "{id}: 데모가 끝났는데 착지하지 않음");
        }
    }
}
