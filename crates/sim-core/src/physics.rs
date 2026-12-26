//! 강체 동역학. 모터 6개의 회전수를 각각 적분하고, 추력·반토크·항력·지면 효과·바람을 반영한다.

use glam::{DQuat, DVec3};

use crate::airframe::{rpm_to_rad, AirframeConfig, MotorPos};

pub const GRAVITY: f64 = 9.80665;
pub const AIR_DENSITY: f64 = 1.225;
pub const MAX_MOTORS: usize = 8;
/// 이륙에 필요한 여유 추력(중량 대비)
pub const LIFTOFF_MARGIN: f64 = 0.12;

/// 강체 상태. 위치·속도는 월드(ENU), 각속도는 기체 좌표계(x 오른쪽, y 전방, z 위).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BodyState {
    pub position: DVec3,
    pub velocity: DVec3,
    /// 기체 → 월드 회전
    pub attitude: DQuat,
    pub angular_velocity: DVec3,
    /// 모터 회전 각속도(rad/s)
    pub motor_w: [f64; MAX_MOTORS],
    /// 모터 추력(N), 지면 효과 포함
    pub motor_thrust: [f64; MAX_MOTORS],
    pub on_ground: bool,
    /// 마지막 스텝의 바람(월드, m/s)
    pub wind: DVec3,
    /// 프로펠러 상태 1 = 정상, 0 = 부러짐(추력 비율)
    pub prop_health: [f64; MAX_MOTORS],
    /// 추락: 모터가 멈추고 땅에 닿으면 넘어진 채로 멈춘다
    pub crashed: bool,
    /// 배터리 전압 비율(1 = 공칭, 전압이 떨어지면 모터 최대 회전수가 그만큼 준다)
    pub supply: f64,
    /// 로터 효율(조립 실수: 프롭 방향·모터 역회전이면 힘을 거의 못 낸다)
    pub rotor_eff: [f64; MAX_MOTORS],
    /// 이번 스텝에 땅에 닿았으면 그 순간의 충격(파손 판정용, 읽으면 비운다)
    pub impact: Option<Impact>,
    /// 와류 고리 상태(VRS) 정도: 0 = 없음, 1 = 가장 심함([vrs_severity])
    pub vrs: f64,
    /// VRS 흔들림을 만드는 시각(s, 기체가 난 시간)
    pub vrs_t: f64,
    /// 로터 하강풍의 유도 속도(m/s). 추력이 바뀌어도 후류가 새로 자리 잡는 동안 늦게 따라간다([wake_time])
    pub wake_v: f64,
}

/// 지면 접촉 순간의 속도·자세
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Impact {
    /// 하강 속도(m/s, +)
    pub vz: f64,
    /// 수평 속도(m/s)
    pub vh: f64,
    /// 기울기(rad)
    pub tilt: f64,
    /// 닿기 직전 자세·속도(추락하면 이 자세로 넘어진다)
    pub attitude: DQuat,
    pub velocity: DVec3,
    /// 물에 닿았다(바다·강·밀물)
    pub water: bool,
}

impl BodyState {
    pub fn at_rest(position: DVec3, heading_rad: f64) -> Self {
        Self {
            position,
            velocity: DVec3::ZERO,
            attitude: DQuat::from_rotation_z(-heading_rad),
            angular_velocity: DVec3::ZERO,
            motor_w: [0.0; MAX_MOTORS],
            motor_thrust: [0.0; MAX_MOTORS],
            on_ground: true,
            wind: DVec3::ZERO,
            prop_health: [1.0; MAX_MOTORS],
            crashed: false,
            supply: 1.0,
            rotor_eff: [1.0; MAX_MOTORS],
            impact: None,
            vrs: 0.0,
            vrs_t: 0.0,
            wake_v: 0.0,
        }
    }

    /// 기수 방위(rad). 0 = +y(전방), 시계 방향 +.
    pub fn heading_rad(&self) -> f64 {
        let fwd = self.attitude * DVec3::Y;
        fwd.x.atan2(fwd.y)
    }

    /// 기울기(rad): 기체 위쪽 축과 연직축 사이 각
    pub fn tilt_rad(&self) -> f64 {
        (self.attitude * DVec3::Z).z.clamp(-1.0, 1.0).acos()
    }

    pub fn total_thrust(&self) -> f64 {
        self.motor_thrust.iter().sum()
    }
}

/// 지면 효과 배율(Cheeseman-Bennett). 로터면이 지면에 가까우면 같은 회전수로 추력이 커진다.
pub fn ground_effect(rotor_alt_m: f64, prop_radius_m: f64) -> f64 {
    let z = rotor_alt_m.max(prop_radius_m * 0.5);
    let r = prop_radius_m / (4.0 * z);
    (1.0 / (1.0 - r * r)).min(1.3)
}

/// 로터 하나가 추력 `thrust_n`(N)을 낼 때 밀어 내리는 공기 속도(유도 속도, m/s): 운동량 이론 v_h = √(T / (2ρA)).
/// 제자리 비행 추력이면 25kg 방제기(23인치 6개) 약 8m/s, 400mm 수색기 약 5.6m/s, FPV 5인치 약 7.2m/s
pub fn induced_velocity(a: &AirframeConfig, thrust_n: f64) -> f64 {
    let r = a.rotors.prop_diameter_m * 0.5;
    let area = std::f64::consts::PI * r * r;
    (thrust_n.max(0.0) / (2.0 * AIR_DENSITY * area.max(1e-6))).sqrt()
}

/// 추력이 바뀐 뒤 후류가 새로 자리 잡는 시간(s): 기체 가운데에서 바깥 날개 끝까지 거리의 5배를 제자리 비행 유도 속도로
/// 흘러가는 시간(교육용 가정). FPV 약 0.12초, 방제기 약 0.8초
pub fn wake_time(a: &AirframeConfig, n_rotors: usize) -> f64 {
    let reach = a.rotors.arm_length_m + a.rotors.prop_diameter_m * 0.5;
    let hover = induced_velocity(a, a.mass_kg * GRAVITY / n_rotors.max(1) as f64);
    5.0 * reach / hover.max(0.1)
}

fn smoothstep(e0: f64, e1: f64, x: f64) -> f64 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 와류 고리 상태(Vortex Ring State) 정도 0~1.
/// - `descent`: 추력축을 따라 자기 하강풍 속으로 내려가는 속도 ÷ 유도 속도(η). 0.5쯤부터 생겨 0.9~1.3에서 가장 심하고,
///   1.8을 넘으면 공기가 아래에서 위로 로터를 곧게 지나가(풍차 상태) 사라진다
/// - `inplane`: 로터면을 옆으로 지나는 공기 속도 ÷ 유도 속도. 옆으로 흐르면 와류가 뒤로 쓸려 가 0.7쯤이면 없어진다
/// - `rotor_alt_d`: 로터면 높이 ÷ 프로펠러 지름. 땅 가까이(지면 효과 영역)에서는 하강풍이 땅에 부딪혀 고리가 못 생긴다
pub fn vrs_severity(descent: f64, inplane: f64, rotor_alt_d: f64) -> f64 {
    let rise = smoothstep(0.5, 0.9, descent);
    let fall = 1.0 - smoothstep(1.3, 1.8, descent);
    let side = (1.0 - inplane / 0.7).clamp(0.0, 1.0);
    let ground = smoothstep(1.0, 3.0, rotor_alt_d);
    rise * fall * side * side * ground
}

/// VRS가 가장 심할 때 평균 추력 손실(비율)
pub const VRS_THRUST_LOSS: f64 = 0.35;
/// VRS가 가장 심할 때 로터마다 출렁이는 추력(비율): 와류가 로터마다 따로 생겼다 터져 기체가 흔들린다
pub const VRS_FLUCTUATION: f64 = 0.25;

/// 1스텝 적분(반암시적 오일러).
/// `w_cmd`: 모터별 목표 회전 각속도(rad/s). 모터는 1차 지연으로 따라간다.
/// `ground`: 기체 밑 지면 높이(m), `water`: 그 자리 수면 높이(땅보다 높을 때)
#[allow(clippy::too_many_arguments)]
pub fn step(
    s: &mut BodyState,
    w_cmd: &[f64],
    layout: &[MotorPos],
    a: &AirframeConfig,
    wind: DVec3,
    dt: f64,
    ground: f64,
    water: Option<f64>,
) {
    let n = layout.len();
    let kt = a.k_thrust();
    let w_max = rpm_to_rad(a.rotors.max_rpm);
    s.wind = wind;

    // 모터 회전수 1차 지연(가속·감속 시정수 다름)
    // 지면 효과는 물 위에서도 생긴다
    let surface = water.map_or(ground, |w| w.max(ground));
    let rotor_alt = s.position.z + a.rotor_height_m - surface;
    let ge = if a.aero.ground_effect {
        ground_effect(rotor_alt, a.rotors.prop_diameter_m * 0.5)
    } else {
        1.0
    };
    let k_yaw = a.yaw_torque_per_thrust();
    let cant_cos = a.rotors.motor_cant_deg.to_radians().cos();

    // 모터 회전수와, VRS가 없을 때의 추력
    let mut base = [0.0; MAX_MOTORS];
    for i in 0..n {
        let target = w_cmd[i].clamp(0.0, w_max * s.supply);
        let tau = if target > s.motor_w[i] {
            a.rotors.spin_up_tau_s
        } else {
            a.rotors.spin_down_tau_s
        };
        s.motor_w[i] += (target - s.motor_w[i]) * (dt / tau).min(1.0);
        base[i] = kt * s.motor_w[i] * s.motor_w[i] * ge * s.prop_health[i] * s.rotor_eff[i];
    }

    // 와류 고리 상태: 추력축(기체 위쪽)을 따라 자기 하강풍 속으로 내려가면 로터가 흐트러진 공기를 다시 빨아들인다.
    // 기준은 지금 내는 추력의 유도 속도다: 스로틀을 확 낮춰 떨어지면 하강풍이 약해 공기가 로터를 아래에서 위로 뚫고
    // 지나가고(풍차 상태), 모터가 멈췄으면 고리가 생기지 않는다. 하강풍은 추력을 바꾼 순간 바뀌지 않고 늦게 따라가므로
    // 스로틀을 갑자기 올려도 VRS가 곧바로 풀리지 않는다. 추력은 힘을 내는 로터들의 평균(추력으로 가중: 멈춘 로터는 빠짐)
    let up = s.attitude * DVec3::Z;
    let v_air = s.velocity - wind;
    let axial = v_air.dot(up);
    let sum: f64 = base.iter().sum();
    let mean = if sum > 1e-6 {
        base.iter().map(|t| t * t).sum::<f64>() / sum
    } else {
        0.0
    };
    s.wake_v += (induced_velocity(a, mean) - s.wake_v) * (dt / wake_time(a, n)).min(1.0);
    let vh = s.wake_v;
    s.vrs = if s.on_ground || s.crashed || sum < 1e-6 || vh < 1e-3 {
        0.0
    } else {
        vrs_severity(
            (-axial).max(0.0) / vh,
            (v_air - up * axial).length() / vh,
            rotor_alt / a.rotors.prop_diameter_m.max(1e-3),
        )
    };
    s.vrs_t += dt;
    let vt = s.vrs_t;
    let mut torque = DVec3::ZERO;
    let mut thrust = 0.0;
    for i in 0..n {
        // VRS: 평균 추력이 줄고, 로터마다 다른 박자로 출렁인다(결정적: 시각의 함수)
        let k = i as f64;
        let wobble = 0.6 * (vt * (9.0 + 2.3 * k) + 1.7 * k).sin()
            + 0.4 * (vt * (21.0 + 3.1 * k) + 0.9 * k).sin();
        let t = base[i] * (1.0 - s.vrs * (VRS_THRUST_LOSS + VRS_FLUCTUATION * wobble));
        s.motor_thrust[i] = t;
        thrust += t * cant_cos;
        let m = layout[i];
        // r × (0,0,T) = (y·T, -x·T, 0)
        torque.x += m.y * t;
        torque.y -= m.x * t;
        torque.z += m.yaw_sign * k_yaw * t;
    }

    // 공력: 상대풍(기체 좌표)으로 계산
    let q_inv = s.attitude.inverse();
    let v_air_b = q_inv * (s.velocity - wind);
    let cda = DVec3::from(a.aero.drag_area_m2);
    let quad = -0.5 * AIR_DENSITY * cda * v_air_b * v_air_b.abs();
    let rotor_drag = -a.aero.rotor_drag_coeff * thrust * DVec3::new(v_air_b.x, v_air_b.y, 0.0);
    let f_body = DVec3::new(0.0, 0.0, thrust) + quad + rotor_drag;
    let force = s.attitude * f_body - DVec3::Z * a.mass_kg * GRAVITY;
    let mut accel = force / a.mass_kg;

    // 지면에 앉아 있으면 중량보다 12% 이상 큰 추력이어야 뜬다(착지 직후 모터가 감속하는 동안 튀지 않게)
    if s.on_ground && accel.z <= LIFTOFF_MARGIN * GRAVITY {
        accel = DVec3::ZERO;
        s.velocity = DVec3::ZERO;
        s.angular_velocity = DVec3::ZERO;
    } else {
        s.on_ground = false;
    }

    s.velocity += accel * dt;
    s.position += s.velocity * dt;

    // 회전: I·ω̇ = τ - c·ω - ω × (I·ω)
    if !s.on_ground {
        let inertia = DVec3::from(a.inertia_kg_m2);
        let w = s.angular_velocity;
        let damping = -DVec3::from(a.aero.angular_damping) * w;
        let w_dot = (torque + damping - w.cross(inertia * w)) / inertia;
        s.angular_velocity += w_dot * dt;
        let w = s.angular_velocity;
        let dq = DQuat::from_xyzw(w.x, w.y, w.z, 0.0);
        s.attitude = (s.attitude + s.attitude * dq * (0.5 * dt)).normalize();
    }

    // 지면 접촉: 스키드가 지면(물 위면 수면)에 닿으면 멈춘다. 추락한 기체는 넘어진 채로 멈춘다
    let in_water = water.is_some_and(|w| w > ground);
    let rest_z = surface
        + if s.crashed {
            a.skid_height_m * 0.6
        } else {
            a.skid_height_m
        };
    if s.position.z <= rest_z {
        s.position.z = rest_z;
        if s.velocity.z < 0.0 {
            s.impact = Some(Impact {
                vz: -s.velocity.z,
                vh: s.velocity.truncate().length(),
                tilt: s.tilt_rad(),
                attitude: s.attitude,
                velocity: s.velocity,
                water: in_water,
            });
            if s.crashed {
                s.attitude = lying_attitude(s.attitude, s.velocity);
            } else {
                let h = s.heading_rad();
                s.attitude = DQuat::from_rotation_z(-h);
            }
            s.velocity = DVec3::ZERO;
            s.angular_velocity = DVec3::ZERO;
            s.on_ground = true;
        }
    }
}

/// 추락해 땅에 닿은 자세: 기울어진 쪽(없으면 움직이던 쪽)으로 35°~100° 넘어진다
pub fn lying_attitude(att: DQuat, vel: DVec3) -> DQuat {
    let up = att * DVec3::Z;
    let mut lean = DVec3::new(up.x, up.y, 0.0);
    if lean.length() < 0.1 {
        lean = DVec3::new(vel.x, vel.y, 0.0);
    }
    if lean.length() < 1e-6 {
        lean = DVec3::X;
    }
    let lean = lean.normalize();
    let tilt = up.z.clamp(-1.0, 1.0).acos().clamp(0.6, 1.75);
    // 기수 방향은 유지하고, lean 쪽으로 tilt만큼 기울인다
    let fwd = att * DVec3::Y;
    let heading = fwd.x.atan2(fwd.y);
    let axis = DVec3::Z.cross(lean).normalize();
    DQuat::from_axis_angle(axis, tilt) * DQuat::from_rotation_z(-heading)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 로터 하나가 멈춰도 나머지 로터의 하강풍(유도 속도)은 그 로터들의 추력으로 정해진다
    #[test]
    fn dead_rotor_does_not_weaken_the_wake() {
        let a = crate::airframe::test_airframe();
        let layout = a.motor_layout();
        let w = vec![rpm_to_rad(a.rotors.max_rpm) * 0.6; layout.len()];
        let wake = |dead: bool| {
            let mut s = BodyState::at_rest(DVec3::new(0.0, 0.0, 50.0), 0.0);
            s.on_ground = false;
            if dead {
                s.prop_health[0] = 0.0;
            }
            for _ in 0..5000 {
                // 자리·자세는 붙잡아 두고 후류만 본다
                s.position = DVec3::new(0.0, 0.0, 50.0);
                s.velocity = DVec3::ZERO;
                s.attitude = DQuat::IDENTITY;
                s.angular_velocity = DVec3::ZERO;
                step(&mut s, &w, &layout, &a, DVec3::ZERO, 0.001, 0.0, None);
            }
            s.wake_v
        };
        assert!(wake(false) > 5.0);
        assert!((wake(true) / wake(false) - 1.0).abs() < 0.01);
    }

    #[test]
    fn vrs_needs_steep_descent_little_side_flow_and_height() {
        // 높이 충분(지름의 10배), 옆바람 없음
        assert_eq!(vrs_severity(0.3, 0.0, 10.0), 0.0, "천천히 내려가면 없음");
        assert!(
            vrs_severity(1.0, 0.0, 10.0) > 0.99,
            "유도 속도만큼 내려가면 가장 심함"
        );
        assert_eq!(vrs_severity(2.0, 0.0, 10.0), 0.0, "아주 빠르면 풍차 상태");
        // 옆으로 흐르면 줄고, 유도 속도의 0.7배면 없음
        assert!(vrs_severity(1.0, 0.35, 10.0) < 0.3);
        assert_eq!(vrs_severity(1.0, 0.7, 10.0), 0.0);
        // 땅 가까이(지름의 1배 안)는 없음
        assert_eq!(vrs_severity(1.0, 0.0, 0.8), 0.0);
    }

    #[test]
    fn ground_effect_fades_with_height() {
        let r = 0.38;
        assert!(ground_effect(0.3, r) > 1.05);
        assert!((ground_effect(3.0, r) - 1.0).abs() < 0.002);
    }
}
