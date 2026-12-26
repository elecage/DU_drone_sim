//! 데모 조종사: 기준 경로를 따라가도록 스틱을 움직인다.
//! 사람 조종자처럼 FC에 스틱 입력만 넣으므로, 학생이 같은 모드·같은 바람에서 어떻게 조작해야 하는지 보여준다.
//!
//! 자세모드(ATTI)의 수평 조작은 사람처럼 한다.
//! - 눈으로 본 기체 위치·속도는 0.25초 늦게 들어오고, 작은 흘러감(0.12m, 0.12m/s)은 고치지 않는다.
//! - 스틱은 1초에 다섯 번쯤 고쳐 잡는다(그 사이에는 그대로 둔다).
//! - 바람은 풍향계를 보고 80%쯤 미리 버티고(바람 버팀), 나머지는 밀리는 것을 보고 찾아 간다(적분).
//! - 비행 계획(기준 경로)은 알고 있으므로 계획대로 움직이는 부분은 늦지 않는다. 늦는 것은 돌풍 대응뿐이다.

use std::collections::VecDeque;

use glam::{DVec2, DVec3};

use crate::controller::{raw_throttle_for, CSC_STICKS};
use crate::course::{wrap_deg, Course, RefPoint, StickAxis};
use crate::input::{FlightMode, Sticks};
use crate::physics::{AIR_DENSITY, GRAVITY};
use crate::sim::Sim;

/// 위치 오차 → 가속도(1/s²), 속도 오차 → 가속도(1/s), 위치 적분(1/s³)
/// 아크로 스틱 곡선(controller.rs `acro`의 0.4x + 0.6x³)의 거꾸로: 원하는 비율(−1~1) → 스틱
fn inv_expo(y: f64) -> f64 {
    let y = y.clamp(-1.0, 1.0);
    let mut x = y;
    for _ in 0..8 {
        let f = 0.4 * x + 0.6 * x * x * x - y;
        let d = 0.4 + 1.8 * x * x;
        x -= f / d;
    }
    x.clamp(-1.0, 1.0)
}

const KP: f64 = 1.5;
const KD: f64 = 2.4;
const KI: f64 = 0.4;
const KZ: f64 = 1.5;
const KYAW: f64 = 2.0;
/// 사람의 반응 시간(s)
const REACT_S: f64 = 0.25;
/// 스틱을 고쳐 잡는 간격(s)
const UPDATE_S: f64 = 0.2;
/// 알아채는 최소 위치·속도 오차
const SEE_POS_M: f64 = 0.12;
const SEE_VEL_MPS: f64 = 0.12;
/// 풍향계로 어림한 평균 바람 중 미리 버티는 몫
const WINDSOCK_TRUST: f64 = 0.8;
/// 손이 스틱을 옮기는 시간 상수(s)
const HAND_TAU_S: f64 = 0.06;
/// 눈에 띈 위치 오차를 고치는 세기(1/s²)
const HAND_KP: f64 = 2.2;
/// 자세모드에서 위치 오차를 고치러 가는 속도의 한계(m/s): 사람도 밀려난 자리로 천천히 되돌아간다
const ATTI_CATCHUP_MPS: f64 = 0.6;
/// 바람 버팀(적분)을 찾는 거리(m): 이보다 멀리 밀려나 있으면 쌓지 않는다
const ATTI_I_ZONE_M: f64 = 1.0;

/// 조종면 점검(이륙 후 정지한 채 한 축씩): 구간을 시작하고(앞 축의 "이상 무" 구호를 외치는 동안) 기다린 뒤
/// 스틱을 한쪽으로 살짝 → 가운데를 지나 → 반대쪽으로 살짝 → 놓는다(시간 s). 반대쪽으로 같은 만큼 주므로
/// 기체는 한쪽으로 기울었다가 반대로 기울어 멈추고, 조금 밀려난 자리는 놓은 뒤 평소처럼 바로잡는다
const CHECK_LEAD_S: f64 = 1.0;
const CHECK_GAP_S: f64 = 0.15;
/// 조종면 점검에서 스틱이 가운데를 넘어 적어도 이만큼은 가게(버팀이 커도 양쪽으로)
const CHECK_CROSS: f64 = 0.24;

/// 조종면 점검 구간을 시작하고 `t`초 뒤 손이 가려는 스틱 값(+ = 오른쪽·앞, 먼저 + 쪽, 다음 - 쪽).
/// 자세모드: 에일러론·엘리베이터 0.25(기울기 약 6°)를 0.4초. GPS 모드는 스틱이 곧 속도라 같은 시간이면 멀리 가므로
/// 0.25를 0.3초(그래도 FC가 속도를 내려고 5~8° 기운다). 러더는 두 모드 모두 0.22를 0.5초(기수 약 10° 돌았다 돌아옴).
/// 무풍에서 위치는 0.4m 안, 기수는 ±11° 안에서 흔들린다(허용 1m, ±15°)
pub fn stick_check_pulse(axis: StickAxis, t: f64, gps: bool) -> f64 {
    let (amp, push) = check_shape(axis, gps);
    let t = t - CHECK_LEAD_S;
    if (0.0..push).contains(&t) {
        amp
    } else if (push + CHECK_GAP_S..2.0 * push + CHECK_GAP_S).contains(&t) {
        -amp
    } else {
        0.0
    }
}

/// 조종면 점검 스틱 크기와 한쪽으로 미는 시간(s)
fn check_shape(axis: StickAxis, gps: bool) -> (f64, f64) {
    match axis {
        StickAxis::Yaw => (0.22, 0.5),
        StickAxis::Roll | StickAxis::Pitch if gps => (0.25, 0.3),
        StickAxis::Roll | StickAxis::Pitch => (0.25, 0.4),
    }
}

/// 조종면 점검으로 스틱을 움직이는 동안인지(구간 시작에서 잰 시간): 이때는 그 축을 따로 고치지 않는다
fn check_moving(axis: StickAxis, t: f64, gps: bool) -> bool {
    let (_, push) = check_shape(axis, gps);
    let t = t - CHECK_LEAD_S;
    (0.0..2.0 * push + CHECK_GAP_S + HAND_TAU_S * 3.0).contains(&t)
}

#[derive(Debug, Clone)]
pub struct DemoPilot {
    pub course: Course,
    pub t: f64,
    integral: DVec2,
    /// 눈에 보인 위치·속도(반응 시간만큼 늦게 쓴다)
    seen: VecDeque<(DVec2, DVec2)>,
    /// 다음에 스틱을 고쳐 잡을 시각, 고쳐 잡은 목표와 지금 손 위치 (pitch, roll)
    next_update: f64,
    target: (f64, f64),
    hand: (f64, f64),
    /// 지금 스틱 중 바람을 버티는 몫 (pitch, roll). 화면 안내용
    pub wind_hold: (f64, f64),
    /// 스로틀이 곧 추력인 모드(아크로·FPV 앵글)에서 상승 속도 오차의 적분
    vz_integral: f64,
    /// 지난 스텝의 구간 번호, 구간이 바뀌며 생긴 비행 모드 전환(아크로 true / 앵글 false)
    last_segment: Option<usize>,
    mode_switch: Option<bool>,
    gps_switch: Option<bool>,
    /// 조종면 점검으로 일부러 움직이는 스틱(손이 옮겨 가는 중인 값)
    check_hand: f64,
    /// 조종면 점검을 시작할 때 그 축 스틱(바람 버팀 등). 움직이는 동안은 이 위에 점검 몫만 더한다
    check_base: Option<f64>,
}

impl DemoPilot {
    pub fn new(course: Course) -> Self {
        Self {
            course,
            t: 0.0,
            integral: DVec2::ZERO,
            seen: VecDeque::new(),
            next_update: 0.0,
            target: (0.0, 0.0),
            hand: (0.0, 0.0),
            wind_hold: (0.0, 0.0),
            vz_integral: 0.0,
            last_segment: None,
            mode_switch: None,
            gps_switch: None,
            check_hand: 0.0,
            check_base: None,
        }
    }

    /// 데모가 바꾸라고 한 비행 모드(아크로 true / 앵글 false). 한 번 가져가면 비운다 — 부르는 쪽이 `sim.mode`에 넣는다
    pub fn take_mode_switch(&mut self) -> Option<bool> {
        self.mode_switch.take()
    }

    /// 1종 데모: GPS(true) ↔ 자세모드(false)로 바꿀 때(정상접근 및 착륙 시작)
    pub fn take_gps_switch(&mut self) -> Option<bool> {
        self.gps_switch.take()
    }

    pub fn finished(&self) -> bool {
        self.t >= self.course.duration()
    }

    pub fn reference(&self) -> RefPoint {
        self.course.sample(self.t)
    }

    /// 방제 데모의 살포 스위치: 살포 구간이라도 일정한 속도로 나는 동안만 켠다
    /// (출발해 빨라지는 동안·멈추려고 느려지는 동안은 끈다 — 정지·저속 중 살포를 하지 않는 실제 조작처럼).
    /// 속도 연동 살포(`linked`)이고 구간에 살포 범위가 있으면, 그 범위(경계 안 줄)에서는 속도와 상관없이 켠다
    /// — 유량이 속도를 따르므로 느려져도 면적당 양이 같다(살포 제외 구역 앞 줄 끝까지 뿌림)
    pub fn spray_on(&self, linked: bool) -> bool {
        self.spray_on_at(linked, None)
    }

    /// `spray_on`과 같되, 기체의 실제 위치(`at`, 수평 m)를 알면 그것으로 판단한다:
    /// 기준에서 1.5m 넘게 벗어나 있으면(일시정지 뒤 따라잡는 중 등) 뿌리지 않고, 살포 범위도 실제 위치로 잰다
    /// (기체가 기준보다 늦게 따라와 필지 밖에서 켜지지 않게)
    pub fn spray_on_at(&self, linked: bool, at: Option<DVec2>) -> bool {
        let r = self.reference();
        let seg = &self.course.segments[r.segment];
        if !seg.spray || seg.speed <= 0.0 {
            return false;
        }
        let refp = DVec2::new(r.pos[0], r.pos[1]);
        if let Some(p) = at {
            if (p - refp).length() > 1.5 {
                return false;
            }
        }
        let v = r.vel[0].hypot(r.vel[1]);
        match seg.spray_span {
            Some([s0, s1]) if linked => {
                // 구간 방향으로 잰 거리(실제 위치가 있으면 그것으로)
                let start = DVec2::new(seg.start[0], seg.start[1]);
                let dir = (refp - start).try_normalize();
                let d = match (at, dir) {
                    (Some(p), Some(u)) => (p - start).dot(u),
                    _ => (refp - start).length(),
                };
                d >= s0 && d <= s1 && v > 0.1
            }
            _ => v >= 0.97 * seg.speed,
        }
    }

    /// 한 스텝: 다음 스틱 입력을 정하고 기준 시각을 dt만큼 진행
    pub fn step(&mut self, sim: &Sim, dt: f64) -> Sticks {
        let r = self.course.sample(self.t);
        if self.last_segment != Some(r.segment) {
            self.last_segment = Some(r.segment);
            if let Some(on) = self.course.segments[r.segment].acro {
                self.mode_switch = Some(on);
            }
            if let Some(gps) = self.course.segments[r.segment].gps {
                self.gps_switch = Some(gps);
            }
        }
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
        // 바닥 높이(지형·옥상 이착륙장이면 그 높이): 이륙·착지 판단은 바닥 위 높이로
        let floor = sim.ground_height(s.position.x, s.position.y);
        if s.on_ground {
            // 땅에 있는 동안은 바람을 버티지 않는다. 눈에 보인 기록도 다시 뜰 때 새로 쌓는다
            self.wind_hold = (0.0, 0.0);
            self.seen.clear();
            // 곧(1초 안에) 이륙해야 하는지. 착륙 중 먼저 닿은 경우는 다시 뜨지 않는다.
            let ahead = self.course.sample(self.t + 1.0);
            let climb_now = r.pos[2] > floor + 0.05 && r.vel[2] >= 0.0;
            let climb_soon = climb_now || (ahead.pos[2] > floor + 0.05 && ahead.vel[2] >= 0.0);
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
                // 시동 건 채 대기: 스로틀이 곧 추력인 모드(FPV)는 아래 끝이어야 뜨지 않는다
                let mode = sim.effective_mode();
                let raw = mode == FlightMode::Acro
                    || (mode == FlightMode::Atti && a.limits.angle_raw_throttle);
                return Sticks {
                    throttle: if raw { -1.0 } else { 0.0 },
                    ..Default::default()
                };
            } else {
                // 착지 후: 스로틀을 끝까지 내려 모터 정지
                return Sticks {
                    throttle: -1.0,
                    ..Default::default()
                };
            }
        } else if r.pos[2] < floor + 0.02 && r.vel[2] == 0.0 && skid_alt < floor + 0.4 {
            throttle = -1.0; // 접지 직전: 끝까지 내려 착지
        }

        // 스로틀이 곧 추력인 모드: 고도 유지 기능이 없으므로 손으로 더 바짝 맞춘다(높이 오차도 더 세게).
        // 위아래 가속에 쓰는 추력이 바뀌면 같은 기울기로 낼 수 있는 옆 가속도 바뀐다 → 기울기에 반영
        let mode = sim.effective_mode();
        let raw =
            mode == FlightMode::Acro || (mode == FlightMode::Atti && a.limits.angle_raw_throttle);
        let raw_az = if raw && !s.on_ground {
            let vz_cmd = r.vel[2] + 3.0 * (r.pos[2] - skid_alt);
            let vz_err = vz_cmd - s.velocity.z;
            self.vz_integral = (self.vz_integral + vz_err * dt).clamp(-2.0, 2.0);
            // 기준 경로의 위아래 가속(급강하·급상승)을 미리 넣는다
            let vz_at = |t: f64| self.course.sample(t.max(0.0)).vel[2];
            let az_plan = (vz_at(r.t + 0.05) - vz_at(r.t - 0.05)) / 0.1;
            Some(
                (az_plan + vz_err * 6.0 + self.vz_integral * 2.0)
                    .clamp(-0.7 * GRAVITY, 2.0 * GRAVITY),
            )
        } else {
            self.vz_integral = 0.0;
            None
        };
        let g_eff = GRAVITY + raw_az.unwrap_or(0.0);

        // 수평: 원하는 가속도 → 기울기 → 스틱
        let h = s.heading_rad();
        let fwd = DVec2::new(h.sin(), h.cos());
        let right = DVec2::new(h.cos(), -h.sin());
        let max_tilt = a.limits.max_tilt_deg.to_radians();
        let tilt_stick = |acc: DVec2| {
            (
                (acc.dot(fwd) / GRAVITY).atan() / max_tilt,
                (acc.dot(right) / GRAVITY).atan() / max_tilt,
            )
        };
        // 레이싱 선(곡선 경로): 숙련된 FPV 레이서처럼 늦지 않게, 계획 가속도 + 위치·속도 오차를 곧바로 고친다
        let racing = matches!(
            self.course.segments[r.segment].path,
            crate::course::Path::Route { .. }
        );
        let (pitch, roll) = match sim.effective_mode() {
            FlightMode::Atti | FlightMode::Acro if racing => {
                let vel_at = |t: f64| {
                    let q = self.course.sample(t.max(0.0));
                    DVec2::new(q.vel[0], q.vel[1])
                };
                let acc_plan = (vel_at(r.t + 0.05) - vel_at(r.t - 0.05)) / 0.1;
                let e = DVec2::new(r.pos[0], r.pos[1]) - s.position.truncate();
                let ev = DVec2::new(r.vel[0], r.vel[1]) - s.velocity.truncate();
                let cda = 0.5 * (a.aero.drag_area_m2[0] + a.aero.drag_area_m2[1]);
                let v = s.velocity.truncate();
                let drag = (v * (0.5 * AIR_DENSITY * cda * v.length())
                    + v * (a.aero.rotor_drag_coeff * a.mass_kg * GRAVITY))
                    / a.mass_kg;
                self.integral = DVec2::ZERO;
                self.seen.clear();
                let acc = (acc_plan + drag + e * 8.0 + ev * 5.0).clamp_length_max(1.2 * GRAVITY);
                // 위아래 가속에 쓰는 추력이 바뀌면(스로틀이 곧 추력인 모드) 같은 기울기로 낼 수 있는 옆 가속도 바뀐다
                let g = g_eff.clamp(0.8 * GRAVITY, 2.0 * GRAVITY);
                (
                    (acc.dot(fwd) / g).atan() / max_tilt,
                    (acc.dot(right) / g).atan() / max_tilt,
                )
            }
            FlightMode::Atti | FlightMode::Acro => {
                self.atti_hand(sim, &r, dt, skid_alt, tilt_stick)
            }
            FlightMode::Gps => {
                // GPS 모드: FC가 바람을 버티므로 스틱은 원하는 속도만 준다
                self.seen.clear();
                self.integral = DVec2::ZERO;
                self.wind_hold = (0.0, 0.0);
                let e = DVec2::new(r.pos[0], r.pos[1]) - s.position.truncate();
                let vcmd = DVec2::new(r.vel[0], r.vel[1]) + e * KP;
                let vmax = a.limits.max_horizontal_mps;
                (vcmd.dot(fwd) / vmax, vcmd.dot(right) / vmax)
            }
        };

        // 기수
        let herr = wrap_deg(r.heading_deg - h.to_degrees());
        let mut yaw = (r.yaw_rate_dps + KYAW * herr) / a.limits.max_yaw_rate_dps;
        let (mut pitch, mut roll) = (pitch, roll);

        // 스로틀이 곧 추력인 모드(아크로, FPV 앵글): 원하는 상승 가속 → 필요한 추력 → 스로틀(기울인 만큼 더 올림)
        if let Some(az) = raw_az {
            if !s.on_ground && throttle > -0.999 {
                let cos_tilt = (s.attitude * DVec3::Z).z.max(0.4);
                let n = sim.layout.len();
                throttle = raw_throttle_for(a, n, a.mass_kg * (GRAVITY + az) / cos_tilt);
            }
        }
        // 아크로: 스틱 = 회전 속도. 사람이 수평을 눈으로 맞추듯 원하는 기울기·기수와 지금 자세의 차이로 회전 속도를 준다
        if mode == FlightMode::Acro && !s.on_ground {
            let max_tilt = a.limits.max_tilt_deg.to_radians();
            let hd = r.heading_deg.to_radians();
            let q_des = glam::DQuat::from_rotation_z(-hd)
                * glam::DQuat::from_rotation_x(-pitch.clamp(-1.0, 1.0) * max_tilt)
                * glam::DQuat::from_rotation_y(roll.clamp(-1.0, 1.0) * max_tilt);
            let mut q_err = s.attitude.inverse() * q_des;
            if q_err.w < 0.0 {
                q_err = -q_err;
            }
            let err = DVec3::new(q_err.x, q_err.y, q_err.z) * 2.0;
            let kp = a.gains.angle_p;
            let rate = a.limits.acro_rate_dps.to_radians();
            let yaw_rate = a.limits.max_yaw_rate_dps.to_radians();
            let rt = DVec3::new(
                err.x * kp,
                err.y * kp,
                err.z * kp * 0.5 - r.yaw_rate_dps.to_radians(),
            );
            pitch = -inv_expo(rt.x / rate);
            roll = inv_expo(rt.y / rate);
            yaw = -inv_expo(rt.z / yaw_rate);
        }

        // 조종면 점검: 그 축만 살짝 한쪽 → 반대쪽으로 움직였다 놓는다. 움직이는 동안에는 그 축을 따로 고치지 않고
        // (사람이 자기가 준 조작과 싸우지 않듯) 시작할 때의 스틱(바람 버팀) 위에 점검 몫만 더한다. 놓은 뒤에는 평소처럼 바로잡는다
        let seg = &self.course.segments[r.segment];
        let gps = mode == FlightMode::Gps;
        let check = match seg.stick_check {
            Some(axis) if !s.on_ground && mode != FlightMode::Acro => Some(axis),
            _ => None,
        };
        let t_seg = r.t - seg.t0;
        let want = check.map_or(0.0, |axis| stick_check_pulse(axis, t_seg, gps));
        self.check_hand += (want - self.check_hand) * (dt / HAND_TAU_S).min(1.0);
        match check {
            Some(axis) if check_moving(axis, t_seg, gps) => {
                let now = match axis {
                    StickAxis::Roll => &mut roll,
                    StickAxis::Pitch => &mut pitch,
                    StickAxis::Yaw => &mut yaw,
                };
                // 러더는 기수 유지 몫이 없으므로 가운데(0)에서, 에일러론·엘리베이터는 바람 버팀 위에서
                let base = *self.check_base.get_or_insert(match axis {
                    StickAxis::Yaw => 0.0,
                    _ => *now,
                });
                // 버팀(바람·수평 오차) 위에 더하되, 양쪽 모두 가운데를 확실히 넘게(±CHECK_CROSS): 버팀이 한쪽으로 크면
                // 반대쪽은 가운데 근처에서 멈춰 "양쪽으로 움직여 봤다"가 안 되므로
                let (amp, _) = check_shape(axis, gps);
                let frac = (self.check_hand / amp).clamp(-1.0, 1.0);
                let v = base + self.check_hand;
                *now = if axis == StickAxis::Yaw {
                    v
                } else if frac > 0.0 {
                    v.max(frac * CHECK_CROSS)
                } else {
                    v.min(frac * CHECK_CROSS)
                };
            }
            _ => self.check_base = None,
        }

        Sticks {
            throttle,
            yaw,
            pitch,
            roll,
        }
        .clamped()
    }

    /// 자세모드 수평 조작(사람처럼): 늦게 보고, 눈에 띄는 흘러감만, 띄엄띄엄 고친다
    fn atti_hand(
        &mut self,
        sim: &Sim,
        r: &RefPoint,
        dt: f64,
        skid_alt: f64,
        tilt_stick: impl Fn(DVec2) -> (f64, f64),
    ) -> (f64, f64) {
        let a = &sim.airframe;
        let s = &sim.state;
        // 눈에 보인 위치·속도: 반응 시간만큼 지난 것
        let delay = (REACT_S / dt).round() as usize;
        self.seen
            .push_back((s.position.truncate(), s.velocity.truncate()));
        while self.seen.len() > delay + 1 {
            self.seen.pop_front();
        }
        let (p, v) = self.seen[0];
        let lag = (self.seen.len() - 1) as f64 * dt;
        // 그때 있어야 했던 곳과 비교한다(계획은 알고 있으므로 같은 시각끼리)
        let then = self.course.sample((r.t - lag).max(0.0));
        let e = DVec2::new(then.pos[0], then.pos[1]) - p;
        let ev = DVec2::new(then.vel[0], then.vel[1]) - v;
        // 바람을 버티는 몫(적분)은 자리 가까이에서만 찾는다: 멀리 밀려나 있는 동안 쌓으면 돌아와서 넘쳐 흔들린다
        if skid_alt <= 0.3 {
            self.integral = DVec2::ZERO;
        } else if e.length() < ATTI_I_ZONE_M {
            self.integral = (self.integral + e * dt).clamp_length_max(6.0);
        }

        // 계획대로 움직이는 데 드는 가속도(속도 변화 + 항력)
        let vel_at = |t: f64| {
            let q = self.course.sample(t.max(0.0));
            DVec2::new(q.vel[0], q.vel[1])
        };
        let vplan = DVec2::new(r.vel[0], r.vel[1]);
        let acc_plan = (vel_at(r.t + 0.05) - vel_at(r.t - 0.05)) / 0.1;
        let cda = 0.5 * (a.aero.drag_area_m2[0] + a.aero.drag_area_m2[1]);
        let drag = |v_air: DVec2| {
            (v_air * (0.5 * AIR_DENSITY * cda * v_air.length())
                + v_air * (a.aero.rotor_drag_coeff * a.mass_kg * GRAVITY))
                / a.mass_kg
        };
        // 바람 버팀: 풍향계로 본 바람(80%)을 거스르는 몫 + 밀리는 것을 보고 찾은 몫(적분)
        let w = sim.wind.config.mean_velocity().truncate() * WINDSOCK_TRUST;
        let hold = drag(vplan - w) - drag(vplan) + self.integral * KI;

        if r.t >= self.next_update {
            self.next_update = r.t + UPDATE_S;
            let notice = |x: DVec2, th: f64| {
                let l = x.length();
                if l <= th {
                    DVec2::ZERO
                } else {
                    x * ((l - th) / l)
                }
            };
            // 위치 오차는 '그쪽으로 천천히 가는 속도'로 고친다(오차가 커도 초속 ATTI_CATCHUP_MPS까지).
            // 오차에 비례해 세게 기울이면 반응 지연과 겹쳐 기울기 한계에 걸린 채 빙빙 도는 진동이 굳어 버린다
            let catchup =
                (notice(e, SEE_POS_M) * (HAND_KP / KD)).clamp_length_max(ATTI_CATCHUP_MPS);
            let acc = (catchup * KD + notice(ev, SEE_VEL_MPS) * KD + acc_plan + drag(vplan) + hold)
                .clamp_length_max(0.45 * GRAVITY);
            self.target = tilt_stick(acc);
        }
        let k = (dt / HAND_TAU_S).min(1.0);
        self.hand.0 += (self.target.0 - self.hand.0) * k;
        self.hand.1 += (self.target.1 - self.hand.1) * k;
        self.wind_hold = tilt_stick(hold);
        self.hand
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

    #[test]
    fn rudder_follows_the_turn_direction() {
        // 기수 우측 180°(-90° → +90°)는 시계 방향으로 돈다: 러더는 오른쪽(+)이어야 한다
        let rules = test_rules();
        let course = exam_course(&rules, CourseOptions::default());
        let start = rules.point("H").unwrap();
        let mut sim = Sim::new(test_airframe(), start, 0.0);
        let mut pilot = DemoPilot::new(course);
        let (mut right, mut left) = (0usize, 0usize);
        while !pilot.finished() {
            let sticks = pilot.step(&sim, DT);
            sim.set_sticks(sticks);
            sim.step();
            let r = pilot.reference();
            let seg = &pilot.course.segments[r.segment];
            if seg.label.starts_with("기수 우측 180")
                && r.t - seg.t0 > 0.5
                && r.t < seg.t0 + seg.duration - 1.5
            {
                if sticks.yaw > 0.05 {
                    right += 1;
                } else if sticks.yaw < -0.05 {
                    left += 1;
                }
            }
            if r.segment > 12 {
                break;
            }
        }
        assert!(
            right > 100 && left * 10 < right,
            "오른쪽 {right} 왼쪽 {left}"
        );
    }

    /// 조종면 점검 구간 하나의 결과: 그 축 스틱의 최댓값·최솟값, 기준 위치에서 최대·구간 끝 수평 이탈(m),
    /// 최대 고도 편차(m)·기수 편차(도), 기체가 따라 움직인 양(기울기 도 또는 기수 회전 도/s)의 + 쪽 최대·- 쪽 최소
    #[derive(Debug)]
    struct CheckRun {
        axis: StickAxis,
        stick_max: f64,
        stick_min: f64,
        max_h: f64,
        end_h: f64,
        max_v: f64,
        max_yaw: f64,
        resp_pos: f64,
        resp_neg: f64,
    }

    /// 1종 시험 코스의 이륙비행(시동 → 상승 → 조종면 점검 3축 → 호버링)만 날며 점검 구간마다 잰다
    fn fly_stick_checks(mode: FlightMode, wind: WindConfig) -> (Vec<CheckRun>, f64) {
        let rules = test_rules();
        let course = exam_course(&rules, CourseOptions::default());
        let mut sim = Sim::new(test_airframe(), rules.point("H").unwrap(), 0.0);
        sim.gps.warm_start();
        sim.mode = mode;
        sim.set_wind(wind);
        let mut pilot = DemoPilot::new(course.clone());
        let mut runs: Vec<CheckRun> = vec![];
        // 점검 뒤 판정하는 호버링 동안의 최대 수평 이탈
        let mut hover_h = 0.0f64;
        let hover_i = course
            .segments
            .iter()
            .position(|s| s.maneuver == "takeoff" && s.scored)
            .unwrap();
        while !pilot.finished() {
            let r = pilot.reference();
            if r.segment > hover_i {
                break;
            }
            let k = pilot.step(&sim, DT);
            sim.set_sticks(k);
            sim.step();
            let seg = &course.segments[r.segment];
            let (eh, ev) = tracking_error(&sim, &r);
            let herr = wrap_deg(r.heading_deg - sim.state.heading_rad().to_degrees()).abs();
            if r.segment == hover_i {
                hover_h = hover_h.max(eh);
            }
            let Some(axis) = seg.stick_check else {
                continue;
            };
            if runs.last().is_none_or(|c| c.axis != axis) {
                runs.push(CheckRun {
                    axis,
                    stick_max: 0.0,
                    stick_min: 0.0,
                    max_h: 0.0,
                    end_h: 0.0,
                    max_v: 0.0,
                    max_yaw: 0.0,
                    resp_pos: 0.0,
                    resp_neg: 0.0,
                });
            }
            let c = runs.last_mut().unwrap();
            let v = match axis {
                StickAxis::Roll => k.roll,
                StickAxis::Pitch => k.pitch,
                StickAxis::Yaw => k.yaw,
            };
            // 기체가 따라 움직인 양: 기울기(도) 또는 기수 회전 속도(도/s)
            let q = sim.state.attitude;
            let up = q * DVec3::Z;
            let h = sim.state.heading_rad();
            let (fwd, right) = (
                DVec3::new(h.sin(), h.cos(), 0.0),
                DVec3::new(h.cos(), -h.sin(), 0.0),
            );
            let resp = match axis {
                StickAxis::Roll => up.dot(right).asin().to_degrees(),
                StickAxis::Pitch => up.dot(fwd).asin().to_degrees(),
                StickAxis::Yaw => -sim.state.angular_velocity.z.to_degrees(),
            };
            c.stick_max = c.stick_max.max(v);
            c.stick_min = c.stick_min.min(v);
            c.resp_pos = c.resp_pos.max(resp);
            c.resp_neg = c.resp_neg.min(resp);
            c.max_h = c.max_h.max(eh);
            c.end_h = eh;
            c.max_v = c.max_v.max(ev);
            c.max_yaw = c.max_yaw.max(herr);
        }
        (runs, hover_h)
    }

    /// 이륙 후 조종면 점검: 축마다 그 스틱을 양쪽으로 실제로 움직이고, 기체가 따라 기울거나 돈다.
    /// 위치·고도·기수는 허용 범위(1m, ±0.5m, ±15°)보다 훨씬 작게 흔들리고, 판정 호버링 전에 제자리로 돌아온다
    #[test]
    fn demo_moves_each_stick_before_calling_it_ok() {
        let cases = [
            ("GPS 무풍", FlightMode::Gps, WindConfig::default()),
            ("자세모드 무풍", FlightMode::Atti, WindConfig::default()),
            (
                "자세모드 바람 1.5m/s",
                FlightMode::Atti,
                WindConfig {
                    speed_mps: 1.5,
                    from_deg: 90.0,
                    gust_mps: 0.5,
                    ..Default::default()
                },
            ),
        ];
        for (name, mode, wind) in cases {
            let (runs, hover_h) = fly_stick_checks(mode, wind);
            for c in &runs {
                eprintln!("{name}: {c:?}");
            }
            eprintln!("{name}: 점검 뒤 호버링 최대 수평 이탈 {hover_h:.2}m");
            let axes: Vec<StickAxis> = runs.iter().map(|c| c.axis).collect();
            assert_eq!(
                axes,
                vec![StickAxis::Roll, StickAxis::Pitch, StickAxis::Yaw],
                "{name}: 점검 순서"
            );
            for c in &runs {
                // 스틱을 양쪽으로 0.2 넘게 움직였다
                assert!(c.stick_max > 0.2 && c.stick_min < -0.2, "{name}: {c:?}");
                // 기체가 따라 움직였다(기울기 3° 이상, 기수 회전 10°/s 이상, 양쪽 모두)
                let need = if c.axis == StickAxis::Yaw { 10.0 } else { 3.0 };
                assert!(c.resp_pos > need && c.resp_neg < -need, "{name}: {c:?}");
                // 흔들림은 허용 범위보다 훨씬 작고, 구간이 끝날 때는 거의 제자리
                assert!(c.max_h < 0.6, "{name}: 수평 {c:?}");
                assert!(c.end_h < 0.4, "{name}: 구간 끝 수평 {c:?}");
                assert!(c.max_v < 0.25, "{name}: 고도 {c:?}");
                assert!(c.max_yaw < 12.0, "{name}: 기수 {c:?}");
            }
            assert!(hover_h < 0.5, "{name}: 점검 뒤 호버링 {hover_h}");
        }
    }

    fn fly(wind: WindConfig) -> (f64, f64, f64, usize) {
        fly_variant(wind, Default::default())
    }

    fn fly_variant(
        wind: WindConfig,
        variant: crate::course::ExamVariant,
    ) -> (f64, f64, f64, usize) {
        let rules = test_rules();
        let course = exam_course(
            &rules,
            CourseOptions {
                variant,
                ..Default::default()
            },
        );
        let start = rules.point("H").unwrap();
        let mut sim = Sim::new(test_airframe(), start, 0.0);
        sim.obstacles = crate::damage::obstacles_from_rules(&rules);
        sim.set_wind(wind);
        let mut pilot = DemoPilot::new(course);
        let (mut max_h, mut max_v, mut max_yaw) = (0.0f64, 0.0f64, 0.0f64);
        let mut landings = 0;
        let mut was_ground = true;
        let mut max_at = String::new();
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
                if eh > max_h && std::env::var("DEMO_DEBUG").is_ok() {
                    max_at = format!("{} t={:.1}", seg.label, r.t - seg.t0);
                }
                max_h = max_h.max(eh);
                max_v = max_v.max(ev);
                max_yaw = max_yaw
                    .max(wrap_deg(r.heading_deg - sim.state.heading_rad().to_degrees()).abs());
            }
        }
        if std::env::var("DEMO_DEBUG").is_ok() {
            eprintln!("demo: 최대 수평 오차 {max_h:.2}m ({max_at}), 고도 오차 {max_v:.2}m, 기수 오차 {max_yaw:.1}도, 착륙 {landings}회");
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

    /// 반대 방향(삼각 D부터, 원주 반시계, 비상착륙 왼쪽)도 같은 정확도로 난다
    #[test]
    fn demo_flies_mirrored_variant_within_tolerance() {
        let (h, v, yaw, landings) = fly_variant(
            WindConfig::default(),
            crate::course::ExamVariant {
                triangle_right_first: true,
                circle_ccw: true,
                emergency_left: true,
                crosswind_left: true,
            },
        );
        assert!(h < 1.0, "수평 오차 {h}m (허용 1m)");
        assert!(v < 0.5, "고도 오차 {v}m (허용 0.5m)");
        assert!(yaw < 15.0, "기수 오차 {yaw}도");
        assert_eq!(landings, 3, "비상착륙·정상착륙·측풍착륙");
    }

    #[test]
    #[ignore]
    fn demo_strong_wind_report() {
        // 9m/s + 돌풍 2m/s 는 순간 풍속이 15m/s를 넘어 최대 기울기(25°)로도 버티지 못하고 추락한다(기체 한계)
        for (speed, gust) in [(5.0, 1.0), (7.0, 1.5)] {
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

    /// 방제 과정 데모가 끝까지 날고, 살포 결과가 회차 통과 기준을 넘는지(웹 앱처럼 구간마다 살포 스위치를 켜고 끈다)
    #[test]
    fn spray_curriculum_demos_spray_well() {
        use crate::course::{lesson_course, DemoOp};
        let rules = test_rules();
        let cur: serde_json::Value =
            serde_json::from_str(include_str!("../../../rules/curriculum-spray.json")).unwrap();
        for w in cur["weeks"].as_array().unwrap() {
            let id = w["id"].as_str().unwrap();
            // 심화(자동 비행) 회차의 데모({op: "auto_demo"})는 웹이 작업 계획으로 풀어 쓴다(E2E가 확인)
            if w["demo"]
                .as_array()
                .is_some_and(|d| d.iter().any(|op| op["op"] == "auto_demo"))
            {
                continue;
            }
            let ops: Vec<DemoOp> = serde_json::from_value(w["demo"].clone()).expect(id);
            if ops.is_empty() {
                continue;
            }
            let course = lesson_course(&rules, &ops, CourseOptions::default()).expect(id);
            let s0 = &course.segments[0];
            let mut sim = Sim::new(
                test_airframe(),
                [s0.start[0], s0.start[1]],
                s0.start_heading_deg.to_radians(),
            );
            let mut sp = crate::spray::test_spray();
            sp.fill(w["setup"]["liquid"].as_f64().unwrap_or(10.0).max(10.0));
            sp.speed_link = w["setup"]["speed_link"].as_bool().unwrap_or(false);
            sim.airframe.mass_kg = sp.mass_kg();
            sim.spray = Some(sp);
            let wind = &w["setup"]["wind"];
            sim.set_wind(WindConfig {
                speed_mps: wind["speed"].as_f64().unwrap(),
                from_deg: wind["fromDeg"].as_f64().unwrap(),
                gust_mps: wind["gust"].as_f64().unwrap(),
                ..WindConfig::default()
            });
            sim.mode = if w["setup"]["gps"].as_bool().unwrap() {
                FlightMode::Gps
            } else {
                FlightMode::Atti
            };
            let mut pilot = DemoPilot::new(course);
            while !pilot.finished() {
                let k = pilot.step(&sim, DT);
                sim.set_sticks(k);
                let on = pilot.spray_on(false);
                sim.spray.as_mut().unwrap().on = on;
                sim.step();
            }
            assert!(sim.state.on_ground, "{id}: 착지하지 않음");
            assert!(
                sim.damage.events.is_empty(),
                "{id}: 파손 {:?}",
                sim.damage.events
            );
            let st = sim.spray.as_ref().unwrap().stats();
            let zone_ml = st.zones.iter().map(|z| z.liters).sum::<f64>() * 1000.0;
            eprintln!(
                "{id}: 뿌림 {:.2}L 적정 {:.2} 미살포 {:.2} 과다 {:.2} CV {:.2} 밖 {:.3}L 하우스 {:.1}mL 정지 {:.1}s 밖살포 {:.1}s 높이 {:.1}/{:.1}s 빠름 {:.2}s",
                st.sprayed_l, st.ok_ratio, st.under_ratio, st.over_ratio, st.cv, st.outside_l, zone_ml,
                st.log.stop_s, st.log.outside_s, st.log.alt_low_s, st.log.alt_high_s, st.log.fast_s
            );
            // 데모는 운용 기준을 지키며 난다(속도 초과·정지/선회 중·필지 밖·높이 경고가 나오면 안 된다)
            let lg = st.log;
            assert!(lg.fast_s < 0.05, "{id}: 속도 초과 {}s", lg.fast_s);
            assert!(
                lg.stop_s
                    + lg.turn_s
                    + lg.outside_s
                    + lg.alt_low_s
                    + lg.alt_high_s
                    + lg.near_s
                    + lg.climb_s
                    + lg.overfly_s
                    < 0.5,
                "{id}: 운용 기준 위반 {lg:?}"
            );
            match id {
                "s01" => assert!(st.sprayed_l > 0.05, "{id}: 뿌린 양 {}", st.sprayed_l),
                "s05" => assert!(st.sprayed_l > 0.15, "{id}: 뿌린 양 {}", st.sprayed_l),
                "s06" | "s08" => {
                    assert!(st.ok_ratio >= 0.8, "{id}: 적정 {}", st.ok_ratio);
                    assert!(st.under_ratio <= 0.05, "{id}: 미살포 {}", st.under_ratio);
                }
                "s07" => {
                    assert!(st.ok_ratio >= 0.5, "{id}: 적정 {}", st.ok_ratio);
                    assert!(zone_ml <= 20.0, "{id}: 하우스 비산 {zone_ml}mL");
                }
                _ => {}
            }
        }
    }

    /// 회차 id는 모든 과정에서 겹치지 않는다(회차 → 과정 찾기·진도 저장이 id로 한다)
    #[test]
    fn week_ids_are_unique_across_curricula() {
        let mut seen = std::collections::HashSet::new();
        for src in [
            include_str!("../../../rules/curriculum-1jong.json"),
            include_str!("../../../rules/curriculum-spray.json"),
            include_str!("../../../rules/curriculum-forest.json"),
            include_str!("../../../rules/curriculum-fpv.json"),
            include_str!("../../../rules/curriculum-search.json"),
            include_str!("../../../rules/curriculum-recon.json"),
            include_str!("../../../rules/curriculum-inspect.json"),
        ] {
            let cur: serde_json::Value = serde_json::from_str(src).unwrap();
            for w in cur["weeks"].as_array().unwrap() {
                let id = w["id"].as_str().unwrap().to_string();
                assert!(seen.insert(id.clone()), "회차 id 겹침: {id}");
            }
        }
    }

    /// 산림 방제 과정 데모: 산비탈·나무가 있는 지형에서 끝까지 날고(충돌 없이), 수관 위 고도·등고선·살포 결과가 기준 안인지
    #[test]
    fn forest_curriculum_demos_fly_over_the_slope() {
        use crate::course::{lesson_course, DemoOp};
        let rules = test_rules();
        let cur: serde_json::Value =
            serde_json::from_str(include_str!("../../../rules/curriculum-forest.json")).unwrap();
        for w in cur["weeks"].as_array().unwrap() {
            let id = w["id"].as_str().unwrap();
            let ops: Vec<DemoOp> = serde_json::from_value(w["demo"].clone()).expect(id);
            if ops.is_empty() {
                continue;
            }
            let course = lesson_course(&rules, &ops, CourseOptions::default()).expect(id);
            let s0 = &course.segments[0];
            let mut sim = Sim::new(
                test_airframe(),
                [s0.start[0], s0.start[1]],
                s0.start_heading_deg.to_radians(),
            );
            let mut sp = crate::spray::test_forest();
            sp.fill(10.0);
            sp.speed_link = w["setup"]["speed_link"].as_bool().unwrap_or(false);
            sim.terrain = sp.terrain.clone();
            sim.airframe.mass_kg = sp.mass_kg();
            sim.spray = Some(sp);
            let wind = &w["setup"]["wind"];
            sim.set_wind(WindConfig {
                speed_mps: wind["speed"].as_f64().unwrap(),
                from_deg: wind["fromDeg"].as_f64().unwrap(),
                gust_mps: wind["gust"].as_f64().unwrap(),
                ..WindConfig::default()
            });
            sim.mode = FlightMode::Gps;
            let mut pilot = DemoPilot::new(course);
            while !pilot.finished() {
                let k = pilot.step(&sim, DT);
                sim.set_sticks(k);
                let on = pilot.spray_on(false);
                sim.spray.as_mut().unwrap().on = on;
                sim.step();
            }
            assert!(sim.state.on_ground, "{id}: 착지하지 않음");
            assert!(
                sim.damage.events.is_empty(),
                "{id}: 파손 {:?}",
                sim.damage.events
            );
            let st = sim.spray.as_ref().unwrap().stats();
            let zone_ml = st.zones.iter().map(|z| z.liters).sum::<f64>() * 1000.0;
            let lg = st.log;
            eprintln!(
                "{id}: 뿌림 {:.2}L 적정 {:.2} 미살포 {:.2} 과다 {:.2} 민감 {:.1}mL 살포 {:.0}s 낮음 {:.1} 높음 {:.1} 빠름 {:.1} 정지 {:.1} 선회 {:.1} 밖 {:.1} 가로 {:.1} 가까움 {:.1} 멂 {:.1}",
                st.sprayed_l, st.ok_ratio, st.under_ratio, st.over_ratio, zone_ml, lg.spraying_s,
                lg.alt_low_s, lg.alt_high_s, lg.fast_s, lg.stop_s, lg.turn_s, lg.outside_s, lg.across_s, lg.near_s, lg.far_s
            );
            assert!(lg.alt_low_s + lg.alt_high_s < 1.0, "{id}: 고도 {lg:?}");
            // 데모는 배터리 귀환 기준(30%) 아래로 내려가지 않고 끝난다
            let batt = sim.spray.as_ref().unwrap().battery_pct().unwrap();
            assert!(
                lg.low_battery_s == 0.0 && batt > 35.0,
                "{id}: 배터리 {batt:.0}%"
            );
            assert!(
                lg.across_s + lg.near_s + lg.far_s + lg.fast_s < 0.5,
                "{id}: {lg:?}"
            );
            match id {
                "fo06" => assert!(st.sprayed_l > 0.4, "{id}: 뿌린 양 {}", st.sprayed_l),
                "fo07" => {
                    assert!(st.ok_ratio >= 0.75, "{id}: 적정 {}", st.ok_ratio);
                    assert!(st.under_ratio <= 0.08, "{id}: 미살포 {}", st.under_ratio);
                }
                "fo08" => {
                    assert!(st.ok_ratio >= 0.7, "{id}: 적정 {}", st.ok_ratio);
                    assert!(st.under_ratio <= 0.1, "{id}: 미살포 {}", st.under_ratio);
                    assert!(zone_ml <= 40.0, "{id}: 민감 구역 {zone_ml}mL");
                }
                _ => {}
            }
        }
    }

    /// 커리큘럼 회차별 데모가 모두 끝까지 날고, 판정 구간에서 경로를 잘 따라가는지(기본 방향, 모두 반대 방향)
    #[test]
    fn curriculum_demos_fly() {
        use crate::course::ExamVariant;
        for variant in [
            ExamVariant::default(),
            ExamVariant {
                triangle_right_first: true,
                circle_ccw: true,
                emergency_left: true,
                crosswind_left: true,
            },
        ] {
            curriculum_demos_fly_with(variant);
        }
    }

    fn curriculum_demos_fly_with(variant: crate::course::ExamVariant) {
        use crate::course::{lesson_course, DemoOp};
        let rules = test_rules();
        let cur: serde_json::Value =
            serde_json::from_str(include_str!("../../../rules/curriculum-1jong.json")).unwrap();
        for w in cur["weeks"].as_array().unwrap() {
            let id = w["id"].as_str().unwrap();
            let ops: Vec<DemoOp> = serde_json::from_value(w["demo"].clone()).expect(id);
            let o = CourseOptions {
                variant,
                ..CourseOptions::default()
            };
            let course = lesson_course(&rules, &ops, o).expect(id);
            let s0 = &course.segments[0];
            let mut sim = Sim::new(
                test_airframe(),
                [s0.start[0], s0.start[1]],
                s0.start_heading_deg.to_radians(),
            );
            sim.obstacles = crate::damage::obstacles_from_rules(&rules);
            let wind = &w["setup"]["wind"];
            // 측풍접근 회차는 왼쪽에서 접근하면 바람도 왼쪽에서(웹 앱이 회차 설정을 이렇게 바꾼다)
            let from = wind["fromDeg"].as_f64().unwrap();
            let from = if variant.crosswind_left && w["variant"] == "crosswind" {
                (360.0 - from) % 360.0
            } else {
                from
            };
            sim.set_wind(WindConfig {
                speed_mps: wind["speed"].as_f64().unwrap(),
                from_deg: from,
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

    /// 바람에 따라 데모 스틱이 어떻게 달라지는지(A지점 호버링 중 에일러론) 보고
    #[test]
    #[ignore]
    fn wind_stick_report() {
        for (mode, speed, gust) in [
            (FlightMode::Atti, 0.0, 0.0),
            (FlightMode::Atti, 2.0, 0.5),
            (FlightMode::Atti, 5.0, 1.5),
            (FlightMode::Gps, 5.0, 1.5),
        ] {
            let (m, sd, travel, hold) = hover_roll(mode, speed, gust);
            eprintln!(
                "{mode:?} 바람 {speed}/{gust}: 에일러론 평균 {m:.3} 흔들림 {sd:.3} 초당 움직임 {travel:.2} 바람 버팀 {hold:.3}"
            );
        }
    }

    /// A지점 호버링 중 에일러론 (평균, 표준편차, 초당 움직인 양, 바람 버팀 평균)
    fn hover_roll(mode: FlightMode, speed: f64, gust: f64) -> (f64, f64, f64, f64) {
        let rules = test_rules();
        let course = exam_course(&rules, CourseOptions::default());
        let mut sim = Sim::new(test_airframe(), rules.point("H").unwrap(), 0.0);
        sim.mode = mode;
        sim.set_wind(WindConfig {
            speed_mps: speed,
            from_deg: 90.0,
            gust_mps: gust,
            ..Default::default()
        });
        let mut pilot = DemoPilot::new(course);
        let (mut sum, mut sq, mut n, mut travel, mut hold) = (0.0, 0.0, 0.0, 0.0, 0.0);
        let mut last = 0.0;
        while !pilot.finished() {
            let k = pilot.step(&sim, DT);
            sim.set_sticks(k);
            sim.step();
            let r = pilot.reference();
            let seg = &pilot.course.segments[r.segment];
            if seg.label.starts_with("A지점 호버링") && r.t - seg.t0 > 1.0 {
                sum += k.roll;
                sq += k.roll * k.roll;
                n += 1.0;
                travel += (k.roll - last).abs();
                hold += pilot.wind_hold.1;
            }
            last = k.roll;
        }
        let m = sum / n;
        (
            m,
            (sq / n - m * m).max(0.0).sqrt(),
            travel / (n * DT),
            hold / n,
        )
    }

    /// 교량 바닥판 아래(GPS 음영·통로 바람)에서 자동 비행으로 제자리 비행: (평균 수평 속도, 최대 위치 오차)
    fn under_deck_hover(wind: f64, gust: f64, restart_every: f64) -> (f64, f64) {
        use crate::course::{lesson_course, DemoOp};
        let rules = test_rules();
        let map = crate::inspect::InspectMap::from_json(include_str!(
            "../../../maps/inspect-bridge.json"
        ))
        .unwrap();
        let spot = DVec3::new(0.0, 39.0, 5.5);
        let mut sim = Sim::new(test_airframe(), [spot.x, spot.y], 0.0);
        sim.boxes = map.ground_boxes();
        sim.slabs = map.slabs();
        sim.wind_structures = map.structures.clone();
        sim.set_wind(WindConfig {
            speed_mps: wind,
            from_deg: 200.0,
            gust_mps: gust,
            ..Default::default()
        });
        let ops = |z: f64| -> Vec<DemoOp> {
            serde_json::from_str(&format!(
                r#"[{{"op":"start","xy":[{},{}],"z":{z},"heading":0}},{{"op":"hover","s":900,"label":"정지"}}]"#,
                spot.x, spot.y
            ))
            .unwrap()
        };
        // 이륙해 그 높이로(GPS 없이)
        let up: Vec<DemoOp> = serde_json::from_str(&format!(
            r#"[{{"op":"start","xy":[{},{}],"z":0,"heading":0}},{{"op":"takeoff","alt":{}}},{{"op":"hover","s":900}}]"#,
            spot.x, spot.y, spot.z
        ))
        .unwrap();
        let mut pilot =
            DemoPilot::new(lesson_course(&rules, &up, CourseOptions::default()).unwrap());
        let mut t = 0.0;
        let (mut sum_v, mut n, mut max_e) = (0.0, 0.0, 0.0f64);
        let mut next_restart = 25.0;
        while t < 85.0 {
            if t >= next_restart && restart_every > 0.0 {
                // 점검 데모처럼 지금 자리에서 다시 시작(조준할 때마다 새 자동 비행)
                pilot = DemoPilot::new(
                    lesson_course(
                        &rules,
                        &ops(sim.skid_altitude_m()),
                        CourseOptions::default(),
                    )
                    .unwrap(),
                );
                next_restart = t + restart_every;
            }
            let k = pilot.step(&sim, DT);
            sim.set_sticks(k);
            sim.step();
            t += DT;
            if t > 30.0 {
                assert!(sim.gps.shadow, "바닥판 아래여야 한다");
                let v = sim.state.velocity.truncate().length();
                sum_v += v;
                n += 1.0;
                max_e = max_e.max((sim.state.position.truncate() - spot.truncate()).length());
            }
        }
        (sum_v / n, max_e)
    }

    /// 앱 8회차 거더교에서 본 상황 그대로: 바닥판 아래 5.2m에서 결함 정면으로 옮겨 정지.
    /// 새 자동 비행의 시작 위치가 실제와 poff(m)만큼 어긋나 있을 때, 정지 뒤 30초의 (평균, 최대) 속도
    fn shadow_restart(yaw0: f64, hoff: f64, poff: f64) -> (f64, f64) {
        use crate::course::{lesson_course, DemoOp};
        let map = crate::inspect::InspectMap::from_json(include_str!(
            "../../../maps/inspect-bridge.json"
        ))
        .unwrap();
        let af = crate::airframe::AirframeConfig::from_json(include_str!(
            "../../../web/public/airframes/quad-400mm.json"
        ))
        .unwrap();
        let mut sim = Sim::new(af, [-36.8, 37.0], 0.0);
        sim.mode = FlightMode::Gps;
        sim.boxes = map.ground_boxes();
        sim.slabs = map.slabs();
        sim.wind_structures = map.structures.clone();
        sim.set_wind(WindConfig {
            speed_mps: 1.5,
            from_deg: 200.0,
            gust_mps: 0.4,
            ..Default::default()
        });
        let run = |sim: &mut Sim, ops: String, secs: f64| -> Vec<f64> {
            let ops: Vec<DemoOp> = serde_json::from_str(&ops).unwrap();
            let mut p = DemoPilot::new(
                lesson_course(&test_rules(), &ops, CourseOptions::default()).unwrap(),
            );
            let mut t = 0.0;
            let mut v = vec![];
            while t < secs {
                let k = p.step(sim, DT);
                sim.set_sticks(k);
                sim.step();
                t += DT;
                v.push(sim.state.velocity.truncate().length());
            }
            v
        };
        run(
            &mut sim,
            format!(
                r#"[{{"op":"start","xy":[-36.8,37.0],"z":0,"heading":{yaw0}}},{{"op":"takeoff","alt":5.16}},{{"op":"hover","s":900}}]"#
            ),
            20.0,
        );
        let p = sim.state.position;
        let z = sim.skid_altitude_m();
        let h = sim.state.heading_rad().to_degrees();
        let v = run(
            &mut sim,
            format!(
                r#"[{{"op":"start","xy":[{},{}],"z":{z},"heading":{}}},{{"op":"hover","s":1}},{{"op":"fly","to":[-36.4,38.0,5.16],"speed":1,"face":false}},{{"op":"yaw","deg":{}}},{{"op":"hover","s":1.5}},{{"op":"hover","s":900}}]"#,
                p.x + poff,
                p.y,
                h + hoff,
                h.round()
            ),
            60.0,
        );
        assert!(sim.gps.shadow, "바닥판 아래(GPS 음영)여야 한다");
        let tail = &v[v.len() / 2..];
        (
            tail.iter().sum::<f64>() / tail.len() as f64,
            tail.iter().cloned().fold(0.0, f64::max),
        )
    }

    #[test]
    fn atti_restart_off_position_settles_instead_of_circling() {
        // 앱에서 조준할 때마다 새 자동 비행을 지금 자리(약간 어긋남)에서 시작한다: 1.5m 어긋나도 빙빙 돌지 않고 멈춘다
        let (mean, max) = shadow_restart(-90.0, 0.0, 1.5);
        assert!(mean < 0.35 && max < 0.8, "평균 {mean:.2} 최대 {max:.2} m/s");
    }

    #[test]
    #[ignore]
    fn print_app_shadow_orbit() {
        for (yaw0, hoff, poff) in [
            (-90.0, 0.0, 0.0),
            (-90.0, 360.0, 0.0),
            (-90.0, 0.0, 1.0),
            (-90.0, 0.0, 2.0),
            (0.0, 0.0, -1.5),
        ] {
            let (mean, max) = shadow_restart(yaw0, hoff, poff);
            println!("yaw0 {yaw0} hoff {hoff} poff {poff}: mean v {mean:.2} max {max:.2}");
        }
    }

    /// 점검 데모의 조준 순서를 바닥판 아래에서: 줄을 따라 날다 → 멈춤 → 결함 정면으로 → 기수 → 정지(조준). 정지 중 속도들
    fn under_deck_aim_at(wind: f64, gust: f64, yaw: f64, at: [f64; 2]) -> Vec<f64> {
        use crate::course::{lesson_course, DemoOp};

        let map = crate::inspect::InspectMap::from_json(include_str!(
            "../../../maps/inspect-bridge.json"
        ))
        .unwrap();
        let af = crate::airframe::AirframeConfig::from_json(include_str!(
            "../../../web/public/airframes/quad-400mm.json"
        ))
        .unwrap();
        let mut sim = Sim::new(af, [at[0] - 11.0, 39.0], 0.0);
        sim.mode = FlightMode::Gps;
        sim.boxes = map.ground_boxes();
        sim.slabs = map.slabs();
        sim.wind_structures = map.structures.clone();
        sim.set_wind(WindConfig {
            speed_mps: wind,
            from_deg: 200.0,
            gust_mps: gust,
            ..Default::default()
        });
        let run = |sim: &mut Sim, ops: &str, secs: f64, rec: &mut Vec<f64>, label: &str| {
            let ops: Vec<DemoOp> = serde_json::from_str(ops).unwrap();
            let mut p = DemoPilot::new(
                lesson_course(&test_rules(), &ops, CourseOptions::default()).unwrap(),
            );
            let mut t = 0.0;
            while t < secs {
                let k = p.step(sim, DT);
                sim.set_sticks(k);
                sim.step();
                t += DT;
                let seg = &p.course.segments[p.course.segment_at(p.t)];
                if seg.label == label {
                    rec.push(sim.state.velocity.truncate().length());
                }
            }
        };
        let mut rec = vec![];
        run(
            &mut sim,
            &format!(
                r#"[{{"op":"start","xy":[{},39],"z":0,"heading":0}},{{"op":"takeoff","alt":5.5}},{{"op":"hover","s":900,"label":"대기"}}]"#,
                at[0] - 11.0
            ),
            15.0,
            &mut rec,
            "x",
        );
        let p = sim.state.position;
        let z = sim.skid_altitude_m();
        let h = sim.state.heading_rad().to_degrees();
        // 줄 훑기(동쪽으로 1.5m/s) 도중 결함을 보고 멈춘 뒤 정면(5,41,5.5)으로 옮겨 기수를 돌리고 정지
        run(
            &mut sim,
            &format!(
                r#"[{{"op":"start","xy":[{},{}],"z":{z},"heading":{h}}},{{"op":"camera","pitch":-90,"zoom":1}},{{"op":"fly","to":[{},39,5.5],"speed":1.5,"label":"훑기","face":false}},{{"op":"hover","s":900,"label":"대기"}}]"#,
                p.x,
                p.y,
                at[0] - 1.0
            ),
            8.0,
            &mut rec,
            "x",
        );
        let p = sim.state.position;
        let z = sim.skid_altitude_m();
        let h = sim.state.heading_rad().to_degrees();
        let mut hold = vec![];
        run(
            &mut sim,
            &format!(
                r#"[{{"op":"start","xy":[{},{}],"z":{z},"heading":{h}}},{{"op":"hover","s":1,"label":"멈춤"}},{{"op":"fly","to":[{},{},5.5],"speed":1,"label":"정면으로","face":false}},{{"op":"yaw","deg":{},"label":"기수"}},{{"op":"hover","s":2.5,"label":"조준"}},{{"op":"hover","s":900,"label":"대기"}}]"#,
                p.x,
                p.y,
                at[0],
                at[1],
                h + yaw
            ),
            20.0,
            &mut hold,
            "대기",
        );
        assert!(sim.gps.shadow);
        hold
    }

    #[test]
    #[ignore]
    fn print_under_deck_aim() {
        for (w, g, y, at) in [
            (1.5, 0.4, 0.0, [5.0, 41.0]),
            (1.5, 0.4, 90.0, [-25.0, 39.0]),
            (1.5, 0.4, 0.0, [22.0, 39.0]),
            (1.5, 0.4, 0.0, [-30.0, 41.0]),
        ] {
            let v = under_deck_aim_at(w, g, y, at);
            print!("{at:?} ");
            let n = v.len() as f64;
            let calm = v.iter().filter(|x| **x < 0.7).count() as f64;
            println!(
                "바람 {w} 기수 +{y}: 정지 중 평균 {:.2} 최대 {:.2} m/s, 0.7 아래 {:.0}%",
                v.iter().sum::<f64>() / n,
                v.iter().cloned().fold(0.0, f64::max),
                calm / n * 100.0
            );
        }
    }

    #[test]
    #[ignore]
    fn print_under_deck_hover() {
        for (w, g, r) in [(1.5, 0.4, 0.0), (1.5, 0.4, 6.0), (3.0, 0.8, 6.0)] {
            let (v, e) = under_deck_hover(w, g, r);
            println!("바람 {w} 돌풍 {g} 다시 시작 {r}s: 평균 속도 {v:.2} m/s, 최대 오차 {e:.2} m");
        }
    }

    #[test]
    fn atti_demo_holds_into_the_wind_and_keeps_correcting() {
        let (calm_m, calm_sd, _, _) = hover_roll(FlightMode::Atti, 0.0, 0.0);
        let (m, sd, travel, hold) = hover_roll(FlightMode::Atti, 2.0, 0.5);
        // 오른쪽(동쪽)에서 부는 바람: 에일러론을 오른쪽으로 버틴다
        assert!(
            calm_m.abs() < 0.03 && calm_sd < 0.06,
            "무풍 {calm_m} {calm_sd}"
        );
        assert!(m > 0.08, "바람 2m/s 버팀 {m}");
        assert!(hold > 0.06, "바람 버팀 몫 {hold}");
        // 돌풍에 밀릴 때마다 눈에 띄게 고친다. 초당 움직임은 A지점 호버링 동안 어떤 돌풍이 걸리느냐에 따라
        // 0.05~0.12로 달라진다(이륙 후 조종면 점검으로 코스 시각이 10.5초 늦어지며 0.12 → 0.07: 점검을 빼고 같은 시각에 날아도 0.075)
        // (무풍에서도 기체 수평 오차로 천천히 흐르는 것을 바로잡으므로 무풍 흔들림이 0.047쯤 → 바람 쪽이 1.3배 넘게)
        assert!(
            sd > 0.05 && sd > calm_sd * 1.3 && travel > 0.06,
            "흔들림 {sd}(무풍 {calm_sd}) 움직임 {travel}"
        );
        // GPS 모드는 FC가 버티므로 스틱이 거의 중립
        let (g, _, _, ghold) = hover_roll(FlightMode::Gps, 2.0, 0.5);
        assert!(g.abs() < 0.05 && ghold == 0.0, "GPS {g}");
    }

    /// 방제기 배터리: 약액 가득(28kg) 정지비행 1분에 6~8%(가득 찬 배터리로 약 13~16분),
    /// 바닥나면 모터가 멈춰 추락한다
    #[test]
    fn spray_battery_drains_and_runs_out() {
        use crate::course::{lesson_course, DemoOp};
        let ops: Vec<DemoOp> = serde_json::from_str(
            r#"[{"op":"start","xy":[0,0]},{"op":"takeoff","alt":3},{"op":"hover","s":60}]"#,
        )
        .unwrap();
        let rules = test_rules();
        let course = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let mut sim = Sim::new(test_airframe(), [0.0, 0.0], 0.0);
        let mut sp = crate::spray::test_spray();
        sp.fill(10.0);
        sim.airframe.mass_kg = sp.mass_kg();
        sim.spray = Some(sp);
        sim.mode = FlightMode::Gps;
        let mut pilot = DemoPilot::new(course);
        let mut hover_from = None;
        while !pilot.finished() {
            let k = pilot.step(&sim, DT);
            sim.set_sticks(k);
            sim.step();
            if hover_from.is_none() && sim.state.position.z > 2.8 + sim.airframe.skid_height_m {
                hover_from = Some((
                    sim.time_s(),
                    sim.spray.as_ref().unwrap().battery_pct().unwrap(),
                ));
            }
        }
        let (t0, b0) = hover_from.unwrap();
        let b1 = sim.spray.as_ref().unwrap().battery_pct().unwrap();
        let per_min = (b0 - b1) / (sim.time_s() - t0) * 60.0;
        eprintln!("정지비행 1분에 {per_min:.1}% (약 {:.0}분)", 100.0 / per_min);
        // 10L급(E610급) 만재 정지비행 약 10~13분
        assert!((7.5..=10.5).contains(&per_min), "1분에 {per_min:.1}%");
        // 거의 다 쓴 배터리로 계속 떠 있으면 방전되어 추락
        sim.spray.as_mut().unwrap().set_battery_pct(0.5);
        for _ in 0..20_000 {
            sim.set_sticks(Default::default());
            sim.step();
            if sim.state.crashed {
                break;
            }
        }
        assert!(sim.state.crashed, "방전인데 추락하지 않음");
        assert!(sim
            .damage
            .events
            .iter()
            .any(|e| e.what == crate::damage::ObstacleKind::Battery));
    }

    /// 다랑이 연습장: 전선에 로터가 닿으면 걸려 추락한다(전선 충돌)
    #[test]
    fn flying_into_a_power_line_crashes() {
        let mut sim = Sim::new(test_airframe(), [19.0, 15.0], 0.0);
        let mut sp = crate::spray::test_terrace();
        sp.fill(10.0);
        sim.terrain = sp.terrain.clone();
        sim.airframe.mass_kg = sp.mass_kg();
        let z = sp.wire_lines()[0][8].z;
        sim.spray = Some(sp);
        // 전선 바로 옆 높이에 띄워 둔다(시동·비행 중)
        sim.state.position = DVec3::new(19.4, 15.0, z);
        sim.state.on_ground = false;
        for _ in 0..50 {
            sim.step();
            if sim.state.crashed {
                break;
            }
        }
        assert!(sim.state.crashed, "전선에 닿았는데 추락하지 않음");
        assert!(sim
            .damage
            .events
            .iter()
            .any(|e| e.what == crate::damage::ObstacleKind::Wire));
    }

    /// 순찰: 경찰서 옥상(20m) 이착륙장에서 시동·이륙 → 옆 건물 위로 갔다가 → 옥상에 내려앉아 시동을 끈다
    #[test]
    fn rooftop_pad_demo_takes_off_flies_and_lands_on_the_roof() {
        use crate::course::{lesson_course, DemoOp};
        let rules = test_rules();
        let ops: Vec<DemoOp> = serde_json::from_str(
            r#"[{"op":"start","xy":[0,0],"z":20,"heading":0},
                {"op":"takeoff","alt":40},
                {"op":"fly","to":[0,30,40],"speed":5},
                {"op":"fly","to":[0,0,40],"speed":5},
                {"op":"land","z":20}]"#,
        )
        .unwrap();
        let course = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let mut sim = Sim::new(test_airframe(), [0.0, 0.0], 0.0);
        sim.boxes = vec![[0.0, 0.0, 20.0, 14.0, 20.0], [0.0, 30.0, 16.0, 12.0, 30.0]];
        sim.gps.warm_start();
        sim.mode = crate::input::FlightMode::Gps;
        let mut pilot = DemoPilot::new(course);
        let mut max_alt: f64 = 0.0;
        while !pilot.finished() {
            let k = pilot.step(&sim, DT);
            sim.set_sticks(k);
            sim.step();
            max_alt = max_alt.max(sim.skid_altitude_m());
        }
        sim.set_sticks(pilot.step(&sim, DT));
        sim.step_n(400);
        assert!(!sim.state.crashed, "건물에 부딪히지 않음");
        assert!(max_alt > 38.0, "옥상에서 40m까지 올라감: {max_alt}");
        assert!(sim.state.on_ground, "옥상에 내려앉음");
        assert!(
            (sim.skid_altitude_m() - 20.0).abs() < 0.3,
            "옥상 높이: {}",
            sim.skid_altitude_m()
        );
        assert!(!sim.controller.armed, "착지 후 시동 꺼짐");
    }
}
