use glam::{DQuat, DVec3};

use crate::airframe::AirframeConfig;

pub const GRAVITY: f64 = 9.80665;

/// 강체 상태. 위치·속도는 월드(ENU), 각속도는 기체 좌표계(x 오른쪽, y 전방, z 위).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BodyState {
    pub position: DVec3,
    pub velocity: DVec3,
    /// 기체 → 월드 회전
    pub attitude: DQuat,
    pub angular_velocity: DVec3,
    /// 모터 전체 추력의 현재값(N). 모터 지연 반영.
    pub thrust_n: f64,
    /// 기체 좌표계 토크의 현재값(N·m). 모터 지연 반영.
    pub torque_nm: DVec3,
    pub on_ground: bool,
}

impl BodyState {
    pub fn at_rest(position: DVec3, heading_rad: f64) -> Self {
        Self {
            position,
            velocity: DVec3::ZERO,
            attitude: DQuat::from_rotation_z(-heading_rad),
            angular_velocity: DVec3::ZERO,
            thrust_n: 0.0,
            torque_nm: DVec3::ZERO,
            on_ground: true,
        }
    }

    /// 기수 방위(rad). 0 = +y(전방), 시계 방향 +.
    pub fn heading_rad(&self) -> f64 {
        let fwd = self.attitude * DVec3::Y;
        fwd.x.atan2(fwd.y)
    }
}

/// 제어기가 요구한 추력·토크(모터 지연 전).
#[derive(Debug, Clone, Copy, Default)]
pub struct Command {
    pub thrust_n: f64,
    pub torque_nm: DVec3,
}

/// 1스텝 적분(반암시적 오일러). 모터 포화와 1차 지연, 항력, 지면 접촉을 처리한다.
pub fn step(s: &mut BodyState, cmd: Command, a: &AirframeConfig, dt: f64) {
    // 모터 포화: 전체 추력 한계, 토크는 추력 여유 안에서만 낼 수 있다고 근사
    let max_t = a.max_total_thrust_n();
    let thrust_cmd = cmd.thrust_n.clamp(0.0, max_t);
    let headroom = thrust_cmd.min(max_t - thrust_cmd).max(0.05 * max_t);
    let max_rp = headroom * a.arm_length_m * 0.5;
    let max_y = headroom * a.yaw_torque_per_thrust_m;
    let torque_cmd = DVec3::new(
        cmd.torque_nm.x.clamp(-max_rp, max_rp),
        cmd.torque_nm.y.clamp(-max_rp, max_rp),
        cmd.torque_nm.z.clamp(-max_y, max_y),
    );

    // 모터 1차 지연
    let k = (dt / a.motor_time_constant_s).min(1.0);
    s.thrust_n += (thrust_cmd - s.thrust_n) * k;
    s.torque_nm += (torque_cmd - s.torque_nm) * k;

    // 병진
    let body_up = s.attitude * DVec3::Z;
    let v_body = s.attitude.inverse() * s.velocity;
    let drag_body = -DVec3::from(a.linear_drag) * v_body;
    let force = body_up * s.thrust_n + s.attitude * drag_body - DVec3::Z * a.mass_kg * GRAVITY;
    let mut accel = force / a.mass_kg;

    // 지면 위에 앉아 있고 추력이 중량보다 작으면 정지
    if s.on_ground && accel.z <= 0.0 {
        accel = DVec3::ZERO;
        s.velocity = DVec3::ZERO;
        s.angular_velocity = DVec3::ZERO;
    } else {
        s.on_ground = false;
    }

    s.velocity += accel * dt;
    s.position += s.velocity * dt;

    // 회전: 오일러 방정식 I·ω̇ = τ - ω × (I·ω)
    if !s.on_ground {
        let inertia = DVec3::from(a.inertia_kg_m2);
        let w = s.angular_velocity;
        let w_dot = (s.torque_nm - w.cross(inertia * w)) / inertia;
        s.angular_velocity += w_dot * dt;
        let w = s.angular_velocity;
        let dq = DQuat::from_xyzw(w.x, w.y, w.z, 0.0);
        s.attitude = (s.attitude + s.attitude * dq * (0.5 * dt)).normalize();
    }

    // 지면 접촉: 스키드가 지면(z=0)에 닿으면 멈춘다
    let ground_z = a.skid_height_m;
    if s.position.z <= ground_z {
        s.position.z = ground_z;
        if s.velocity.z < 0.0 {
            s.velocity = DVec3::ZERO;
            s.angular_velocity = DVec3::ZERO;
            // 착지 시 자세를 수평으로 세운다(요 방향은 유지)
            let h = s.heading_rad();
            s.attitude = DQuat::from_rotation_z(-h);
            s.on_ground = true;
        }
    }
}
