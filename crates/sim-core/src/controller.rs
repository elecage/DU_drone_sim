use glam::{DQuat, DVec2, DVec3};

use crate::airframe::AirframeConfig;
use crate::input::{FlightMode, Sticks};
use crate::physics::{BodyState, Command, GRAVITY};

/// 스로틀이 이 값을 넘어야 지면에서 이륙한다.
const TAKEOFF_THROTTLE: f64 = 0.15;

/// 비행제어기(FC) 모델: 스틱 → 목표 자세·상승률 → 추력·토크.
/// 실제 1종 방제기 FC의 자세모드/GPS 모드 동작을 단순화했다.
#[derive(Debug, Clone, Default)]
pub struct Controller {
    heading_target_rad: f64,
    climb_integral: f64,
    armed_airborne: bool,
}

impl Controller {
    pub fn reset(&mut self, s: &BodyState) {
        self.heading_target_rad = s.heading_rad();
        self.climb_integral = 0.0;
        self.armed_airborne = false;
    }

    pub fn update(
        &mut self,
        s: &BodyState,
        sticks: Sticks,
        mode: FlightMode,
        a: &AirframeConfig,
        dt: f64,
    ) -> Command {
        let sticks = sticks.clamped();
        let lim = &a.limits;
        let g = &a.gains;

        if s.on_ground {
            self.heading_target_rad = s.heading_rad();
            self.climb_integral = 0.0;
            if sticks.throttle <= TAKEOFF_THROTTLE {
                self.armed_airborne = false;
                return Command::default();
            }
            self.armed_airborne = true;
        }

        // 기수: 러더는 각속도 명령, 중립이면 현재 방위 유지
        let yaw_rate = sticks.yaw * lim.max_yaw_rate_dps.to_radians();
        self.heading_target_rad = wrap_pi(self.heading_target_rad + yaw_rate * dt);
        let h = self.heading_target_rad;
        let fwd = DVec2::new(h.sin(), h.cos());
        let right = DVec2::new(h.cos(), -h.sin());

        // 목표 기울기(rad): 전방 기울기(+ = 전진), 우측 기울기(+ = 오른쪽)
        let max_tilt = lim.max_tilt_deg.to_radians();
        let (tilt_fwd, tilt_right) = match mode {
            FlightMode::Atti => (sticks.pitch * max_tilt, sticks.roll * max_tilt),
            FlightMode::Gps => {
                let v_des = (fwd * sticks.pitch + right * sticks.roll) * lim.max_horizontal_mps;
                let dv = v_des - s.velocity.truncate();
                let t = dv * g.velocity_p;
                (
                    t.dot(fwd).clamp(-max_tilt, max_tilt),
                    t.dot(right).clamp(-max_tilt, max_tilt),
                )
            }
        };

        // 목표 자세 = 방위 회전 · (전방 기울기: x축 음의 회전) · (우측 기울기: y축 양의 회전)
        let q_des = DQuat::from_rotation_z(-h)
            * DQuat::from_rotation_x(-tilt_fwd)
            * DQuat::from_rotation_y(tilt_right);

        // 자세 루프 → 목표 각속도(기체 좌표계)
        let mut q_err = s.attitude.inverse() * q_des;
        if q_err.w < 0.0 {
            q_err = -q_err;
        }
        let err_vec = DVec3::new(q_err.x, q_err.y, q_err.z) * 2.0;
        let rate_target = err_vec * g.angle_p + DVec3::new(0.0, 0.0, -yaw_rate);

        // 각속도 루프 → 토크
        let inertia = DVec3::from(a.inertia_kg_m2);
        let torque = inertia * (rate_target - s.angular_velocity) * g.rate_p;

        // 고도: 스로틀 = 상승률 명령, 중립이면 고도 유지(기압계 고도 유지 모델)
        let vz_des = if sticks.throttle >= 0.0 {
            sticks.throttle * lim.max_climb_mps
        } else {
            sticks.throttle * lim.max_descent_mps
        };
        let vz_err = vz_des - s.velocity.z;
        self.climb_integral = (self.climb_integral + vz_err * dt).clamp(-2.0, 2.0);
        let az_des = vz_err * g.climb_p + self.climb_integral * g.climb_i;
        let cos_tilt = (s.attitude * DVec3::Z).z.max(0.5);
        let thrust = a.mass_kg * (GRAVITY + az_des) / cos_tilt;

        Command {
            thrust_n: thrust,
            torque_nm: torque,
        }
    }
}

pub fn wrap_pi(x: f64) -> f64 {
    use std::f64::consts::PI;
    let mut y = (x + PI) % (2.0 * PI);
    if y < 0.0 {
        y += 2.0 * PI;
    }
    y - PI
}
