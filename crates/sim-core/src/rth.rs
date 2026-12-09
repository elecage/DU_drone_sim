//! 자동 귀환(RTH). 실제 방제기처럼 귀환 고도까지 상승 → 기수를 홈 쪽으로 돌림 → 수평 귀환 → 홈 위에서 수직 착륙.
//! GPS 위치로만 움직이므로 GPS가 끊기면 귀환을 멈추고 조종자에게 넘긴다(자세모드).
//! FC에는 사람처럼 스틱 입력(GPS 모드)만 넣는다.

use glam::DVec2;
use serde::{Deserialize, Serialize};

use crate::airframe::AirframeConfig;
use crate::course::wrap_deg;
use crate::gps::Gps;
use crate::input::Sticks;
use crate::physics::BodyState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RthPhase {
    Climb,
    Return,
    Land,
}

impl RthPhase {
    pub fn code(self) -> f64 {
        match self {
            RthPhase::Climb => 1.0,
            RthPhase::Return => 2.0,
            RthPhase::Land => 3.0,
        }
    }
}

/// 귀환 수평 속도(m/s)
const RTH_SPEED: f64 = 4.0;
/// 홈 위에 도착했다고 보는 거리(m)
const ARRIVE_M: f64 = 0.5;

#[derive(Debug, Clone)]
pub struct Rth {
    pub phase: RthPhase,
    /// 귀환 고도(스키드, m)
    pub alt_m: f64,
}

pub enum RthStep {
    Fly(Sticks),
    /// 착륙 후 모터 정지까지 끝남
    Done,
    /// GPS 위치가 없어 귀환할 수 없음
    Abort,
}

impl Rth {
    pub fn new(alt_m: f64, skid_alt: f64) -> Self {
        Self {
            phase: if skid_alt < alt_m - 0.3 {
                RthPhase::Climb
            } else {
                RthPhase::Return
            },
            alt_m,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        s: &BodyState,
        gps: &Gps,
        home: DVec2,
        a: &AirframeConfig,
        skid_alt: f64,
        agl: f64,
        armed: bool,
    ) -> RthStep {
        if !gps.has_fix() {
            return RthStep::Abort;
        }
        let lim = &a.limits;
        let alt_hold = ((self.alt_m.max(skid_alt.min(self.alt_m + 5.0)) - skid_alt) * 1.0
            / lim.max_climb_mps)
            .clamp(-0.5, 1.0);
        let to_home = home - gps.pos;
        let dist = to_home.length();
        let h = s.heading_rad();
        let fwd = DVec2::new(h.sin(), h.cos());
        let right = DVec2::new(h.cos(), -h.sin());
        let vmax = lim.max_horizontal_mps;
        let body = |v: DVec2| (v.dot(fwd) / vmax, v.dot(right) / vmax);

        let mut k = Sticks::default();
        match self.phase {
            RthPhase::Climb => {
                k.throttle = ((self.alt_m - skid_alt) / lim.max_climb_mps * 1.5).clamp(0.3, 1.0);
                if skid_alt >= self.alt_m - 0.2 {
                    self.phase = RthPhase::Return;
                }
            }
            RthPhase::Return => {
                k.throttle = alt_hold;
                let bearing = to_home.x.atan2(to_home.y).to_degrees();
                let herr = wrap_deg(bearing - h.to_degrees());
                if dist > 2.0 {
                    k.yaw = (herr * 2.0 / lim.max_yaw_rate_dps).clamp(-1.0, 1.0);
                }
                // 기수를 먼저 돌린 뒤 이동(먼 거리에서만)
                if dist < 2.0 || herr.abs() < 20.0 {
                    let v = to_home.normalize_or_zero() * (0.7 * dist).min(RTH_SPEED);
                    (k.pitch, k.roll) = body(v);
                }
                if dist < ARRIVE_M && gps.vel.length() < 0.3 {
                    self.phase = RthPhase::Land;
                }
            }
            RthPhase::Land => {
                let v = (to_home * 0.8).clamp_length_max(1.0);
                (k.pitch, k.roll) = body(v);
                k.throttle = if s.on_ground {
                    -1.0
                } else if agl > 1.5 {
                    -0.6
                } else {
                    -0.35
                };
                if s.on_ground && !armed {
                    return RthStep::Done;
                }
            }
        }
        RthStep::Fly(k.clamped())
    }
}
