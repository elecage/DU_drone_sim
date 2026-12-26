//! 충돌·추락·파손.
//!
//! - 지면 충격: 착지 순간 하강 속도·수평 속도·기울기로 경착륙, 프로펠러 지면 접촉, 전복, 추락을 가른다.
//! - 공중에서 크게 기울어 프로펠러 끝이 땅에 닿으면 그 프로펠러가 부러진다.
//! - 장애물(콘, 술 막대, 풍향계 기둥, 사람)은 연직 원기둥으로 본다. 로터 원판이 닿으면 가까운 프로펠러가
//!   부러지고 튕겨 나가며, 몸체가 빠르게 부딪히거나 사람과 부딪히면 추락으로 본다.
//! - 부러진 프로펠러는 추력을 내지 못한다(physics의 `prop_health`). 비행 제어기는 이를 모르므로
//!   한 개만 부러져도 기체가 흔들리고 돌며, 여러 개가 부러지면 버티지 못하고 떨어진다.
//!
//! 기준값은 산업용 방제기(1종급)를 가정한 값이며 교수 검수 전 초안이다.

use glam::DVec3;
use serde::Serialize;

use crate::airframe::{AirframeConfig, MotorPos};
use crate::physics::{lying_attitude, BodyState, Impact, MAX_MOTORS};

/// 이 하강 속도(m/s)를 넘으면 경착륙
pub const HARD_LANDING_MPS: f64 = 1.5;
/// 이 하강 속도를 넘으면 추락(기체 파손)
pub const CRASH_VZ_MPS: f64 = 3.0;
/// 착지 순간 수평 속도가 이보다 크면 스키드가 걸려 넘어진다
pub const TIP_OVER_VH_MPS: f64 = 2.0;
/// 착지 순간 기울기가 이보다 크면 넘어진다(도)
pub const TIP_OVER_TILT_DEG: f64 = 35.0;
/// 몸체가 장애물에 이 속도 이상으로 부딪히면 추락
pub const BODY_CRASH_MPS: f64 = 2.5;
/// 이보다 많은 프로펠러가 부러지면 비행 불가(추락)
pub const MAX_BROKEN_PROPS: usize = 2;
/// 프로펠러가 이 각속도(rad/s) 이상으로 돌고 있을 때 닿으면 부러진다(약 300 rpm)
const PROP_SPIN_RAD_S: f64 = 30.0;
/// 몸체(스키드 포함) 수평 반경(m)
const BODY_RADIUS_M: f64 = 0.45;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ObstacleKind {
    Ground = 0,
    Cone = 1,
    Pole = 2,
    Windsock = 3,
    Person = 4,
    /// FPV 코스 게이트 기둥
    Gate = 5,
    /// 수색 구역의 나무
    Tree = 6,
    /// 순찰 구역의 건물
    Building = 7,
    /// FPV 코스의 깃발 기둥(슬라럼)
    Flag = 8,
    /// 물(바다·강·밀물): 물에 닿으면 추락
    Water = 9,
    /// 배터리 방전: 모터가 멈춰 추락
    Battery = 10,
    /// 전선: 프로펠러가 걸려 추락
    Wire = 11,
    /// 전봇대
    PowerPole = 12,
    /// 변속기(ESC) 과열·과전류로 타서 그 모터가 멈춤(드론 조립)
    Esc = 13,
    /// 모터 과열로 권선이 타서 멈춤
    MotorBurn = 14,
    /// 배터리 전압이 크게 떨어져 비행제어기가 꺼짐(브라운아웃)
    Brownout = 15,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DamageKind {
    /// 경착륙(기체는 날 수 있음)
    HardLanding = 1,
    /// 프로펠러 파손
    PropStrike = 2,
    /// 장애물 충돌(튕김)
    Collision = 3,
    /// 착지하며 넘어짐
    TipOver = 4,
    /// 추락(비행 불가)
    Crash = 5,
}

/// 연직 원기둥 장애물(m, ENU)
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Obstacle {
    pub kind: ObstacleKind,
    /// 밑동 높이(m, 지형 위 나무·수관). 지면 장애물은 0
    pub base: f64,
    pub x: f64,
    pub y: f64,
    pub radius: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct DamageEvent {
    pub t: f64,
    pub kind: DamageKind,
    pub what: ObstacleKind,
    /// 충돌 속도(m/s)
    pub speed: f64,
    /// 부러진 프로펠러 번호(없으면 -1)
    pub motor: i32,
}

/// 시험장 장애물: 콘(몸체·술 막대), 풍향계 기둥, 조종자·감독관.
/// 위치는 화면(web/src/scene)과 같다: 콘 높이 0.7m + 술 막대 0.45m, 풍향계는 필드 오른쪽 앞 높이 4m.
pub fn field_obstacles(
    cones: &[[f64; 2]],
    pilot: [f64; 2],
    examiner_offset_m: f64,
    field_w: f64,
) -> Vec<Obstacle> {
    let mut v = Vec::new();
    for c in cones {
        v.push(Obstacle {
            kind: ObstacleKind::Cone,
            base: 0.0,
            x: c[0],
            y: c[1],
            radius: 0.14,
            height: 0.7,
        });
        v.push(Obstacle {
            kind: ObstacleKind::Pole,
            base: 0.0,
            x: c[0],
            y: c[1],
            radius: 0.03,
            height: 1.15,
        });
    }
    v.push(Obstacle {
        kind: ObstacleKind::Windsock,
        base: 0.0,
        x: field_w / 2.0 - 2.0,
        y: -12.0,
        radius: 0.05,
        height: 4.0,
    });
    for (x, y) in [
        (pilot[0], pilot[1]),
        (pilot[0] + examiner_offset_m, pilot[1] - 0.8),
    ] {
        v.push(Obstacle {
            kind: ObstacleKind::Person,
            base: 0.0,
            x,
            y,
            radius: 0.25,
            height: 1.8,
        });
    }
    v
}

/// 규정팩 좌표로 시험장 장애물을 만든다(콘 A·B·C·D·E, 조종자 P)
pub fn obstacles_from_rules(rules: &crate::rules::RulesPack) -> Vec<Obstacle> {
    let cones: Vec<[f64; 2]> = ["A", "B", "C", "D", "E"]
        .iter()
        .filter_map(|n| rules.point(n))
        .collect();
    let pilot = rules.point("P").unwrap_or([0.0, -22.5]);
    field_obstacles(
        &cones,
        pilot,
        rules.course.examiner_offset_from_p_m,
        rules.course.field_m[0],
    )
}

/// 파손 판정 상태
#[derive(Debug, Clone, Default)]
pub struct Damage {
    pub events: Vec<DamageEvent>,
    /// 장애물별로 지금 닿아 있는지(닿는 순간에만 판정)
    touching: Vec<bool>,
}

/// 착지 충격으로 추락: 닿기 직전 기울던 쪽으로 넘어진 채 놓인다
fn lay_down(s: &mut BodyState, a: &AirframeConfig, im: &Impact) {
    s.attitude = lying_attitude(im.attitude, im.velocity);
    s.position.z = a.skid_height_m * 0.6;
}

impl Damage {
    pub fn broken_props(s: &BodyState, n: usize) -> usize {
        s.prop_health[..n].iter().filter(|h| **h < 0.5).count()
    }

    fn push(&mut self, t: f64, kind: DamageKind, what: ObstacleKind, speed: f64, motor: i32) {
        self.events.push(DamageEvent {
            t,
            kind,
            what,
            speed,
            motor,
        });
    }

    /// 건물(상자)에 로터가 닿음: 추락
    pub fn hit_building(&mut self, s: &mut BodyState, t: f64) {
        let speed = s.velocity.length();
        self.crash(s, t, ObstacleKind::Building, speed);
    }

    /// 프로펠러가 전선에 걸림: 추락
    pub fn wire_strike(&mut self, s: &mut BodyState, t: f64) {
        let speed = s.velocity.length();
        self.crash(s, t, ObstacleKind::Wire, speed);
    }

    /// 전기 부품이 타서 그 모터가 멈춤(변속기·모터). 이미 멈췄으면 그대로
    pub fn motor_stop(&mut self, s: &mut BodyState, t: f64, i: usize, what: ObstacleKind) {
        if s.prop_health[i] < 0.5 {
            return;
        }
        s.prop_health[i] = 0.0;
        self.push(t, DamageKind::PropStrike, what, 0.0, i as i32);
    }

    /// 전압 강하로 비행제어기가 꺼짐: 모든 모터가 멈춰 추락
    pub fn brownout(&mut self, s: &mut BodyState, t: f64) {
        self.crash(s, t, ObstacleKind::Brownout, 0.0);
    }

    /// 날고 있는데 배터리가 다 됨: 모터가 멈춰 추락
    pub fn battery_out(&mut self, s: &mut BodyState, t: f64) {
        self.crash(s, t, ObstacleKind::Battery, 0.0);
    }

    /// 앉아 있는 자리에 물이 차올라 잠김(밀물): 추락
    pub fn submerge(&mut self, s: &mut BodyState, t: f64) {
        self.crash(s, t, ObstacleKind::Water, 0.0);
    }

    fn crash(&mut self, s: &mut BodyState, t: f64, what: ObstacleKind, speed: f64) {
        if s.crashed {
            return;
        }
        s.crashed = true;
        self.push(t, DamageKind::Crash, what, speed, -1);
    }

    fn break_prop(&mut self, s: &mut BodyState, t: f64, i: usize, what: ObstacleKind, speed: f64) {
        if s.prop_health[i] < 0.5 {
            return;
        }
        s.prop_health[i] = 0.0;
        self.push(t, DamageKind::PropStrike, what, speed, i as i32);
    }

    /// 물리 스텝 뒤에 호출: 지면 충격, 프로펠러 지면 접촉, 장애물 충돌
    pub fn check(
        &mut self,
        s: &mut BodyState,
        a: &AirframeConfig,
        layout: &[MotorPos],
        obstacles: &[Obstacle],
        t: f64,
        ground: f64,
    ) {
        let n = layout.len();
        let prop_r = a.rotors.prop_diameter_m * 0.5;
        let motor_world = |s: &BodyState, m: &MotorPos| {
            s.position + s.attitude * DVec3::new(m.x, m.y, a.rotor_height_m)
        };

        // 1) 착지 충격
        if let Some(im) = s.impact.take() {
            let speed = im.vz.hypot(im.vh);
            if !s.crashed {
                if im.water {
                    // 물에 내려앉거나 떨어지면 전기 장치가 잠겨 추락(회수 불가)
                    lay_down(s, a, &im);
                    self.crash(s, t, ObstacleKind::Water, speed);
                } else if im.vz > CRASH_VZ_MPS {
                    // 세게 떨어지면 다리·프로펠러가 부러지고 넘어진다
                    lay_down(s, a, &im);
                    for i in 0..n {
                        if s.motor_w[i] > PROP_SPIN_RAD_S || i % 2 == 0 {
                            self.break_prop(s, t, i, ObstacleKind::Ground, speed);
                        }
                    }
                    self.crash(s, t, ObstacleKind::Ground, speed);
                } else if im.vh > TIP_OVER_VH_MPS || im.tilt > TIP_OVER_TILT_DEG.to_radians() {
                    // 넘어지며 낮은 쪽(몸체 중심보다 아래) 프로펠러가 땅을 친다
                    self.push(t, DamageKind::TipOver, ObstacleKind::Ground, speed, -1);
                    lay_down(s, a, &im);
                    for (i, m) in layout.iter().enumerate() {
                        if motor_world(s, m).z < s.position.z && s.motor_w[i] > PROP_SPIN_RAD_S {
                            self.break_prop(s, t, i, ObstacleKind::Ground, speed);
                        }
                    }
                    self.crash(s, t, ObstacleKind::Ground, speed);
                } else if im.vz > HARD_LANDING_MPS {
                    self.push(t, DamageKind::HardLanding, ObstacleKind::Ground, im.vz, -1);
                }
            }
        }

        // 2) 공중에서 프로펠러 끝이 땅에 닿음(크게 기운 채 낮게 비행)
        if !s.on_ground {
            let up = s.attitude * DVec3::Z;
            let sin_tilt = (1.0 - up.z * up.z).max(0.0).sqrt();
            for (i, m) in layout.iter().enumerate() {
                let low = motor_world(s, m).z - prop_r * sin_tilt;
                if low < ground && s.motor_w[i] > PROP_SPIN_RAD_S {
                    let speed = s.velocity.length();
                    self.break_prop(s, t, i, ObstacleKind::Ground, speed);
                }
            }
        }

        // 3) 장애물: 도는 프로펠러가 닿으면 그 프로펠러가 부러지고, 몸체가 닿으면 튕긴다
        if self.touching.len() != obstacles.len() {
            self.touching = vec![false; obstacles.len()];
        }
        let skid_z = s.position.z - a.skid_height_m;
        for (k, o) in obstacles.iter().enumerate() {
            let dx = s.position.x - o.x;
            let dy = s.position.y - o.y;
            let d = dx.hypot(dy);
            if d > 3.0 {
                self.touching[k] = false;
                continue;
            }
            let normal = if d > 1e-6 {
                DVec3::new(dx / d, dy / d, 0.0)
            } else {
                DVec3::X
            };
            let speed = s.velocity.length();
            let mut hit = false;
            for (i, m) in layout.iter().enumerate() {
                let p = motor_world(s, m);
                if p.z > o.base.max(ground)
                    && p.z < o.height + 0.05
                    && (p.x - o.x).hypot(p.y - o.y) < prop_r + o.radius
                    && s.motor_w[i] > PROP_SPIN_RAD_S
                    && s.prop_health[i] >= 0.5
                {
                    self.break_prop(s, t, i, o.kind, speed);
                    hit = true;
                }
            }
            let body_hit =
                skid_z < o.height && s.position.z + 0.1 > o.base && d < BODY_RADIUS_M + o.radius;
            let entering = body_hit && !self.touching[k];
            self.touching[k] = body_hit;
            if !(hit || entering) {
                continue;
            }
            if entering {
                self.push(t, DamageKind::Collision, o.kind, speed, -1);
            }
            // 휘는 술 막대는 몸체가 부딪혀도 부러지지 않고, 기체를 조금 붙잡았다 놓아 준다
            let rigid = o.kind != ObstacleKind::Pole;
            if rigid {
                // 튕김: 장애물 쪽으로 가던 속도를 되돌리고(반발 0.3) 기체가 비틀린다
                let v_in = -s.velocity.dot(normal);
                if v_in > 0.0 {
                    s.velocity += normal * v_in * 1.3;
                }
                let kick = DVec3::new(-normal.y, normal.x, 0.0) * (1.0 + speed);
                s.angular_velocity += s.attitude.inverse() * kick;
            } else if entering || hit {
                s.velocity *= 0.7;
                let kick = DVec3::new(-normal.y, normal.x, 0.0) * 0.5;
                s.angular_velocity += s.attitude.inverse() * kick;
            }
            // 콘·풍향계 기둥에 세게 부딪히거나 사람에 닿으면 추락
            if o.kind == ObstacleKind::Person || (entering && rigid && speed > BODY_CRASH_MPS) {
                self.crash(s, t, o.kind, speed);
            }
        }

        // 4) 프로펠러가 너무 많이 부러지면 비행 불가
        if !s.crashed && Damage::broken_props(s, n) > MAX_BROKEN_PROPS {
            let speed = s.velocity.length();
            self.crash(s, t, ObstacleKind::Ground, speed);
        }
        if s.crashed {
            // 모터가 멈추고 회전력이 남아 구른다
            for w in s.motor_w.iter_mut().take(MAX_MOTORS) {
                *w *= 0.995;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::airframe::test_airframe;
    use crate::input::{FlightMode, Sticks};
    use crate::sim::Sim;

    fn kinds(sim: &Sim) -> Vec<DamageKind> {
        sim.damage.events.iter().map(|e| e.kind).collect()
    }

    /// 시동 후 고도 h(스키드)까지 상승해 GPS 없이 자세모드로 멈춘 기체
    fn hovering(h: f64, at: [f64; 2]) -> Sim {
        let mut sim = Sim::new(test_airframe(), at, 0.0);
        sim.mode = FlightMode::Atti;
        // 부딪힘 판정(높이·줄)을 보는 시험들: 기체 수평 오차로 옆으로 흐르지 않게 뺀다
        sim.controller.level_bias = glam::DVec2::ZERO;
        sim.arm(true);
        sim.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        while sim.skid_altitude_m() < h {
            sim.step();
        }
        // 사람처럼 스로틀로 목표 고도에 맞춘다
        for _ in 0..4000 {
            let e = h - sim.skid_altitude_m();
            sim.set_sticks(Sticks {
                throttle: (e * 1.5).clamp(-0.5, 0.5),
                ..Default::default()
            });
            sim.step();
        }
        sim.set_sticks(Sticks::default());
        sim
    }

    #[test]
    fn losing_props_in_the_air_is_a_crash() {
        let mut sim = hovering(6.0, [0.0, 0.0]);
        // 프로펠러 3개가 부러지면 비행 불가 → 모터 정지 → 떨어져 넘어진다
        for i in [0, 2, 4] {
            sim.state.prop_health[i] = 0.0;
        }
        sim.step_n(4000);
        assert!(sim.state.crashed, "{:?}", kinds(&sim));
        assert!(kinds(&sim).contains(&DamageKind::Crash));
        assert!(sim.state.on_ground);
        assert!(sim.state.tilt_rad() > 0.5, "추락한 기체는 넘어져 있다");
        assert!(!sim.arm(true), "추락한 기체는 시동이 걸리지 않는다");
    }

    #[test]
    fn full_descent_is_a_hard_landing_but_still_flyable() {
        let mut sim = hovering(4.0, [0.0, 0.0]);
        sim.set_sticks(Sticks {
            throttle: -1.0,
            ..Default::default()
        });
        sim.step_n(4000);
        let k = kinds(&sim);
        assert!(k.contains(&DamageKind::HardLanding), "{k:?}");
        assert!(!sim.state.crashed);
    }

    #[test]
    fn landing_while_moving_fast_tips_over() {
        let mut sim = hovering(1.0, [0.0, 0.0]);
        // 앞으로 크게 기울여 빠르게 가며 고도를 낮춘다
        sim.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        sim.step_n(2500);
        sim.set_sticks(Sticks {
            pitch: 1.0,
            throttle: -1.0,
            ..Default::default()
        });
        sim.step_n(3000);
        let k = kinds(&sim);
        assert!(sim.state.crashed, "{k:?}");
        assert!(
            k.contains(&DamageKind::TipOver) || k.contains(&DamageKind::PropStrike),
            "{k:?}"
        );
        assert!(sim.state.tilt_rad() > 0.5, "넘어져 있어야 한다");
        let broken = Damage::broken_props(&sim.state, 6);
        assert!((1..6).contains(&broken), "낮은 쪽만 부러진다: {broken}");
    }

    #[test]
    fn flying_into_a_cone_breaks_a_prop() {
        // 스키드 0.3m: 로터면(약 1m)이 콘 위 술 막대(1.15m) 높이
        // 콘이 앞쪽 왼쪽 로터 바로 밑을 지나게(가운데로 지나면 6축 앞 두 로터 사이로 빠진다)
        let mut sim = hovering(0.3, [0.351, -4.0]);
        sim.obstacles = field_obstacles(&[[0.0, 0.0]], [0.0, -22.5], 1.0, 35.0);
        sim.set_sticks(Sticks {
            pitch: 0.3,
            ..Default::default()
        });
        sim.step_n(6000);
        let e = &sim.damage.events;
        assert!(
            e.iter().any(|e| e.kind == DamageKind::PropStrike
                && matches!(e.what, ObstacleKind::Cone | ObstacleKind::Pole)),
            "{e:?}"
        );
        assert!(Damage::broken_props(&sim.state, 6) >= 1);
    }

    #[test]
    fn flying_into_a_person_is_a_crash() {
        let mut sim = hovering(1.0, [0.0, -18.0]);
        sim.obstacles = field_obstacles(&[], [0.0, -22.5], 1.0, 35.0);
        sim.set_sticks(Sticks {
            pitch: -0.5,
            ..Default::default()
        });
        sim.step_n(8000);
        let e = &sim.damage.events;
        assert!(sim.state.crashed, "{e:?}");
        assert!(e.iter().any(|e| e.what == ObstacleKind::Person), "{e:?}");
    }

    #[test]
    fn skid_brushing_a_tassel_pole_passes_through() {
        // 스키드 1.1m: 술 막대 끝(1.15m)만 스치고 로터면은 그 위
        let mut sim = hovering(1.1, [0.0, -4.0]);
        sim.obstacles = field_obstacles(&[[0.0, 0.0]], [0.0, -22.5], 1.0, 35.0);
        sim.set_sticks(Sticks {
            pitch: 0.4,
            ..Default::default()
        });
        sim.step_n(6000);
        let e = &sim.damage.events;
        assert!(!sim.state.crashed, "{e:?}");
        assert!(
            e.iter().filter(|e| e.kind == DamageKind::Collision).count() == 1,
            "{e:?}"
        );
        assert!(
            sim.state.position.y > 2.0,
            "막대를 지나가야 한다: {}",
            sim.state.position.y
        );
    }

    #[test]
    fn high_overflight_does_not_touch_obstacles() {
        let mut sim = hovering(3.0, [0.0, -6.0]);
        sim.obstacles = field_obstacles(&[[0.0, 0.0]], [0.0, -22.5], 1.0, 35.0);
        sim.set_sticks(Sticks {
            pitch: 0.4,
            ..Default::default()
        });
        sim.step_n(6000);
        assert!(sim.damage.events.is_empty(), "{:?}", sim.damage.events);
    }
}
