//! 선회(오빗, 관심 지점 둘레 돌기): 실제 촬영·감시 드론의 'POI 선회'처럼 정한 점 둘레를 같은 반지름으로 돌며
//! 기수(카메라)를 늘 중심으로 향한다. GPS 위치로만 움직이므로 GPS가 끊기면 멈추고 조종자에게 넘긴다.
//! FC에는 사람처럼 스틱 입력(GPS 모드)만 넣는다. 조종자는 스로틀로 높이, 엘리베이터로 반지름(앞 = 가까이),
//! 에일러론으로 도는 빠르기·방향을 바꾸고, 러더를 크게 움직이면 선회를 끝낸다.

use glam::DVec2;

use crate::airframe::AirframeConfig;
use crate::course::wrap_deg;
use crate::gps::Gps;
use crate::input::Sticks;
use crate::physics::BodyState;

/// 반지름 범위(m)
pub const MIN_RADIUS_M: f64 = 8.0;
pub const MAX_RADIUS_M: f64 = 120.0;
/// 기본 선회 속도(m/s, 접선)와 최대
pub const ORBIT_SPEED: f64 = 3.0;
const MAX_ORBIT_SPEED: f64 = 6.0;

#[derive(Debug, Clone)]
pub struct Orbit {
    pub center: DVec2,
    pub radius: f64,
    /// 접선 속도(m/s). + 반시계(위에서 볼 때), - 시계
    pub speed: f64,
}

pub enum OrbitStep {
    Fly(Sticks),
    /// 조종자가 러더를 크게 움직였거나 GPS가 끊김
    Stop,
}

impl Orbit {
    pub fn new(center: DVec2, pos: DVec2) -> Self {
        Self {
            center,
            radius: (pos - center).length().clamp(MIN_RADIUS_M, MAX_RADIUS_M),
            speed: ORBIT_SPEED,
        }
    }

    pub fn step(
        &mut self,
        s: &BodyState,
        gps: &Gps,
        a: &AirframeConfig,
        user: Sticks,
        dt: f64,
    ) -> OrbitStep {
        if !gps.has_fix() || user.yaw.abs() > 0.6 {
            return OrbitStep::Stop;
        }
        // 조종자: 엘리베이터 앞 = 반지름 줄임(초당 최대 4m), 에일러론 = 빠르기·방향
        self.radius = (self.radius - user.pitch * 4.0 * dt).clamp(MIN_RADIUS_M, MAX_RADIUS_M);
        if user.roll.abs() > 0.1 {
            self.speed =
                (self.speed - user.roll * 3.0 * dt).clamp(-MAX_ORBIT_SPEED, MAX_ORBIT_SPEED);
        }
        let lim = &a.limits;
        let rel = gps.pos - self.center;
        let r = rel.length().max(0.1);
        let out = rel / r;
        // 반시계 접선 = 바깥 방향을 왼쪽(+90°)으로
        let tangent = DVec2::new(-out.y, out.x);
        let v = tangent * self.speed + out * ((self.radius - r) * 0.8).clamp(-3.0, 3.0);
        let h = s.heading_rad();
        let fwd = DVec2::new(h.sin(), h.cos());
        let right = DVec2::new(h.cos(), -h.sin());
        let vmax = lim.max_horizontal_mps;
        let to_c = -rel;
        let bearing = to_c.x.atan2(to_c.y).to_degrees();
        let herr = wrap_deg(bearing - h.to_degrees());
        // 원을 도는 각속도만큼 미리 돌린다(기수가 뒤처지지 않게). 방위는 시계 방향 +라 반시계로 돌면(speed > 0)
        // 중심 쪽 방위가 줄어든다 → 음수. 오차 이득은 1(크면 기수·속도 명령이 서로 엇갈려 흔들린다)
        let ff = -(self.speed / r).to_degrees();
        let k = Sticks {
            throttle: user.throttle,
            yaw: ((herr * 1.0 + ff) / lim.max_yaw_rate_dps).clamp(-1.0, 1.0),
            pitch: v.dot(fwd) / vmax,
            roll: v.dot(right) / vmax,
        };
        OrbitStep::Fly(k.clamped())
    }
}
