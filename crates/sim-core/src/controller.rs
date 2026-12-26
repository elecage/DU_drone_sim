//! 비행제어기(FC) 모델. 실제 방제기 FC처럼 다단 제어를 한다.
//! 스틱 → (GPS: 속도·위치 → 가속도) → 목표 자세 → 각속도 PI → 토크 → 모터 믹서 → 모터별 회전수 명령.

use glam::{DQuat, DVec2, DVec3};

use crate::airframe::{rpm_to_rad, AirframeConfig, MotorPos};
use crate::input::{FlightMode, Sticks};
use crate::physics::{BodyState, GRAVITY, LIFTOFF_MARGIN, MAX_MOTORS};

/// 시동이 걸린 상태에서 스로틀이 이 값을 넘으면 이륙한다(가운데가 제자리인 스로틀).
const TAKEOFF_THROTTLE: f64 = 0.15;
/// 시동 조작(CSC: 두 스틱을 아래 안쪽 또는 아래 바깥쪽으로)을 이 시간 유지하면 시동이 걸리거나 꺼진다.
pub const CSC_HOLD_S: f64 = 0.5;
/// 지상에서 스로틀을 끝까지 내린 채 이 시간이 지나면 모터가 멈춘다. 다만 시동 뒤 스로틀을 아래 끝에서 한 번이라도 올린 다음부터 센다
/// (실제 조종기 스로틀은 놓아도 가운데로 돌아오지 않아 시동을 건 직후엔 아래 끝에 있다 — 그대로 두었다고 바로 꺼지면 안 된다)
pub const DISARM_HOLD_S: f64 = 2.0;
/// 시동 후 이륙하지 않고 지상에서 이 시간이 지나면 모터가 저절로 멈춘다(안전 기능).
pub const IDLE_TIMEOUT_S: f64 = 15.0;
/// 스틱을 끝까지 밀었다고 보는 값
const STICK_END: f64 = 0.8;

/// 시동 조작(CSC)인지: 두 스틱 모두 아래, 좌우는 서로 반대(안쪽끼리 또는 바깥쪽끼리).
/// 모드 1·2 모두 왼쪽 스틱 좌우 = 러더, 오른쪽 스틱 좌우 = 에일러론이라 기능 이름으로 같은 조건이 된다.
pub fn is_csc(k: Sticks) -> bool {
    k.throttle < -STICK_END
        && k.pitch < -STICK_END
        && k.yaw.abs() > STICK_END
        && k.roll.abs() > STICK_END
        && k.yaw.signum() != k.roll.signum()
}

/// 시동 조작 스틱 값(데모 조종사·시험용): 안쪽 아래
pub const CSC_STICKS: Sticks = Sticks {
    throttle: -1.0,
    yaw: 1.0,
    pitch: -1.0,
    roll: -1.0,
};
/// GPS 모드 스틱 중립 판정
const STICK_DEADBAND: f64 = 0.02;
/// GPS 속도 적분(바람 보상) 이득과 한계
const VELOCITY_I: f64 = 0.6;
const VELOCITY_I_LIMIT: f64 = 3.0;
/// GPS 모드: 이 속도 아래로 떨어지면 그 자리를 위치 유지 지점으로 잡는다(m/s)
const HOLD_CAPTURE_MPS: f64 = 0.3;
/// 고도 유지: 고도 오차 → 상승률(1/s)
const ALT_HOLD_P: f64 = 1.5;

/// GPS 수신기가 알려 준 수평 위치·속도(GPS 모드 제어에 쓴다)
#[derive(Debug, Clone, Copy, Default)]
pub struct Nav {
    pub pos: DVec2,
    pub vel: DVec2,
}

#[derive(Debug, Clone, Default)]
pub struct Controller {
    pub armed: bool,
    /// 기체 수평 오차(트림, 라디안): [앞으로 기울어짐, 오른쪽으로 기울어짐]. 가속도계 수평 보정이 완벽하지 않아
    /// 자세모드에서 스틱을 놓아도 이만큼 기울어 바람이 없어도 천천히 흐른다(기체 기준이라 기수를 돌리면 흐르는 방향도 돈다).
    /// GPS 모드는 항법 필터가 GPS로 이 오차를 추정해 없앤다. 리셋해도 기체의 성질이라 그대로 둔다
    pub level_bias: DVec2,
    /// 키보드 보조: 스로틀이 곧 추력인 FPV 앵글 모드라도 스로틀 가운데 = 고도 유지(키보드로는 추력을 섬세히 못 맞춘다).
    /// 조종기·데모에서는 끈다
    pub alt_assist: bool,
    /// 가운데로 돌아오는 스로틀(게임패드): 스로틀이 곧 추력인 모드라도 가운데 = 제자리 추력([centered_collective]).
    /// 손을 떼면 스틱이 가운데로 돌아가므로 실제 FPV 곡선(가운데 = 무게의 약 2배)이면 시동만 걸어도 솟구친다
    pub centered_throttle: bool,
    /// 스로틀이 곧 추력인 모드에서, 스로틀을 아래로 내린 것을 볼 때까지 이륙하지 않는다([Controller::require_low_throttle])
    wait_low: bool,
    /// 이륙을 기다리며 스로틀을 내려 둔 시간(s)
    wait_low_s: f64,
    /// 직전 스텝에 가운데가 제자리인 스로틀(키보드 보조·게임패드)이었는지
    was_centered: bool,
    /// 아크로로 난 시간(s): 조금씩 기우는 몫(트림·자이로 드리프트·프롭 와시)을 만들 때 쓴다
    acro_t: f64,
    heading_target_rad: f64,
    climb_integral: f64,
    rate_integral: DVec3,
    vel_integral: DVec2,
    /// GPS 모드 목표 속도(가속 한계 적용 후)
    vel_target: DVec2,
    /// GPS 모드 위치 유지 지점
    hold_xy: Option<DVec2>,
    /// 스로틀 중립 시 유지할 고도(기압계 고도 유지)
    hold_z: Option<f64>,
    /// 지상에서 스로틀을 끝까지 내린 시간
    ground_low_s: f64,
    /// 시동 조작을 유지한 시간
    csc_s: f64,
    /// 시동 조작 직후: 스틱을 한 번 놓기 전까지는 같은 조작으로 다시 끄지 않는다
    csc_latched: bool,
    /// 시동 후 지상에 머문 시간
    armed_ground_s: f64,
    /// 시동 뒤 스로틀이 아래 끝을 한 번 벗어났는지(벗어난 뒤에야 "끝까지 내리고 2초" 정지를 센다)
    throttle_raised: bool,
}

/// 스로틀이 곧 추력인 조종에서 이 시간(s) 동안 내려 두어야 이륙을 허락한다: 시동 조작(두 스틱 모으기)을 놓을 때
/// 가운데로 돌아가는 스로틀이 아래를 스쳐 지나가는 것과 구별한다
const LOW_HOLD_S: f64 = 0.3;
/// 스로틀을 올린 뒤 모터가 돌아 기체가 뜰 때까지 기다려 주는 시간(s)
const LIFTOFF_GRACE_S: f64 = 2.0;

/// 스로틀이 곧 추력인 모드(아크로, FPV 앵글)의 전체 추력(N). 실제 FPV처럼 아래 끝 = 추력 0, 위 끝 = 최대이고
/// 추력 ∝ (스로틀 위치)^1.5다(모터 회전수가 스로틀을 따라가고 추력은 회전수보다 가파르게 는다).
/// 추력 대 무게 5.6배인 5인치 기체는 스로틀 약 32%(스틱 -0.36)에서 제자리 비행 — 실제 기체가 25~35%에서 뜨는 것과 같다.
/// 거듭제곱은 곱셈과 제곱근으로만 계산한다(네이티브·WASM 결과가 같게)
pub fn raw_collective(a: &AirframeConfig, n_rotors: usize, throttle: f64) -> f64 {
    let max_total = a.rotors.max_thrust_n * n_rotors as f64;
    let t = ((throttle + 1.0) * 0.5).clamp(0.0, 1.0);
    max_total * t * t.sqrt()
}

/// 키보드 보조용(FPV 아크로를 키보드로 날 때): 가운데 = 제자리 비행 추력, 끝까지 올리면 최대, 끝까지 내리면 거의 0.
/// 키를 떼면(스틱 0) 제자리 추력이라 키보드로도 높이를 맞출 수 있다
pub fn centered_collective(a: &AirframeConfig, n_rotors: usize, throttle: f64) -> f64 {
    let hover = a.mass_kg * GRAVITY;
    let max_total = a.rotors.max_thrust_n * n_rotors as f64;
    if throttle >= 0.0 {
        hover + (max_total - hover) * throttle
    } else {
        hover * (1.0 + 0.95 * throttle)
    }
}

/// `raw_collective`의 거꾸로: 원하는 전체 추력(N) → 스로틀 스틱(-1~1).
/// t^1.5 = x를 반으로 나누어 찾는다(곱셈·제곱근만 써서 결정적)
pub fn raw_throttle_for(a: &AirframeConfig, n_rotors: usize, collective: f64) -> f64 {
    let max_total = a.rotors.max_thrust_n * n_rotors as f64;
    let x = (collective / max_total.max(1e-6)).clamp(0.0, 1.0);
    let (mut lo, mut hi) = (0.0_f64, 1.0_f64);
    for _ in 0..40 {
        let m = 0.5 * (lo + hi);
        if m * m.sqrt() < x {
            lo = m;
        } else {
            hi = m;
        }
    }
    2.0 * (0.5 * (lo + hi)) - 1.0
}

/// 제어기 출력: 모터별 회전수 명령과 참고용 내부 값
#[derive(Debug, Clone, Copy, Default)]
pub struct Output {
    pub w_cmd: [f64; MAX_MOTORS],
    pub collective_n: f64,
    pub torque_nm: DVec3,
}

impl Controller {
    /// 시동을 켜거나 끈다(지상에서만 부르는 쪽이 확인). 시간 기록을 새로 시작한다.
    pub fn set_armed(&mut self, on: bool) {
        self.armed = on;
        self.ground_low_s = 0.0;
        self.armed_ground_s = 0.0;
        self.throttle_raised = false;
    }

    /// 스로틀을 한 번 내리기를 기다리느라 이륙을 막고 있는지(화면 안내용)
    pub fn waiting_low_throttle(&self) -> bool {
        self.armed && self.wait_low
    }

    /// 사람이 기체를 넘겨받을 때(시동 명령, 데모 끝) 부른다. 무선 조종기 스로틀은 가운데나 위에 놓여 있을 수 있는데,
    /// 스로틀이 곧 추력이면 그대로 튀어 오른다. 실제 FPV 비행제어기처럼 스로틀을 한 번 내려야 이륙한다
    pub fn require_low_throttle(&mut self) {
        self.wait_low = true;
        self.wait_low_s = 0.0;
        // 안내대로 내리는 것은 끄려고 내리는 것이 아니다: "끝까지 내리고 2초" 정지로 세지 않는다
        self.throttle_raised = false;
    }

    pub fn reset(&mut self, s: &BodyState) {
        *self = Self {
            heading_target_rad: s.heading_rad(),
            level_bias: self.level_bias,
            ..Default::default()
        };
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update(
        &mut self,
        s: &BodyState,
        sticks: Sticks,
        mode: FlightMode,
        nav: Option<Nav>,
        a: &AirframeConfig,
        layout: &[MotorPos],
        dt: f64,
    ) -> Output {
        // GPS 위치가 없으면 GPS 모드를 쓸 수 없다(자세모드로 동작)
        let mode = match (mode, nav) {
            (FlightMode::Gps, Some(_)) => FlightMode::Gps,
            (FlightMode::Acro, _) => FlightMode::Acro,
            _ => FlightMode::Atti,
        };
        let sticks = sticks.clamped();
        let lim = &a.limits;
        let g = &a.gains;
        let n = layout.len();
        let kt = a.k_thrust();
        let w_idle = rpm_to_rad(a.rotors.idle_rpm);

        // ── 시동·정지 (지상에서만) ──
        // 시동: 두 스틱 CSC 0.5초. 정지: (시동 뒤 스로틀을 한 번 올린 다음) 스로틀 끝까지 내리고 2초, 또는 CSC 다시, 또는 이륙 없이 15초.
        let csc = is_csc(sticks);
        let centered = self.alt_assist || self.centered_throttle;
        let raw = self.raw_throttle(mode, a);
        // "내렸다"의 기준: 끝까지 내려가지 않는 조종기(보정 전 어댑터)도 있어, 곧 추력이면 무게의 3/4에 못 미치는 자리로 본다
        let low = if raw {
            raw_collective(a, n, sticks.throttle) < 0.75 * a.mass_kg * GRAVITY
        } else {
            sticks.throttle < -STICK_END
        };
        // 땅에서 키보드 → 무선 조종기로 바뀌면 스로틀 자리의 뜻이 바뀐다. 이미 내려 둔 스로틀이면(착륙 뒤 끄는 중) 끄는 조작을 잇는다
        if self.was_centered && !centered && s.on_ground {
            self.wait_low = true;
            self.wait_low_s = 0.0;
            self.throttle_raised &= low;
        }
        self.was_centered = centered;
        // 이미 떠 있으면(공중에서 데모를 넘겨받음 등) 기다릴 까닭이 없다: 남겨 두면 내렸다 바로 다시 뜰 때 막힌다
        // 고도를 제어기가 맞추는 기체는 스로틀이 가운데여도 뜨지 않으므로 기다리지 않는다(끄는 조작도 그대로)
        if !raw || !s.on_ground {
            self.wait_low = false;
        }
        if self.wait_low {
            self.wait_low_s = if low && !csc {
                self.wait_low_s + dt
            } else {
                0.0
            };
            if self.wait_low_s >= LOW_HOLD_S {
                self.wait_low = false;
                // 안내를 읽고 내리는 데 쓴 시간은 빼고, 이제부터 15초를 센다
                self.armed_ground_s = 0.0;
            }
        }
        if !csc {
            self.csc_s = 0.0;
            self.csc_latched = false;
        }
        if s.on_ground {
            self.heading_target_rad = s.heading_rad();
            self.climb_integral = 0.0;
            self.rate_integral = DVec3::ZERO;
            self.vel_integral = DVec2::ZERO;
            self.vel_target = DVec2::ZERO;
            self.hold_xy = None;
            self.hold_z = None;
            if csc && !self.csc_latched {
                self.csc_s += dt;
                if self.csc_s >= CSC_HOLD_S {
                    self.set_armed(!self.armed);
                    self.csc_latched = true;
                    self.require_low_throttle();
                }
            }
            let takeoff = self.armed && !csc && self.wants_takeoff(sticks, mode, a, n);
            if !takeoff {
                if self.armed && !self.csc_latched {
                    self.armed_ground_s += dt;
                    if !low && !self.wait_low {
                        self.throttle_raised = true;
                    }
                    if self.throttle_raised && sticks.throttle < -STICK_END {
                        self.ground_low_s += dt;
                    } else {
                        self.ground_low_s = 0.0;
                    }
                    if self.ground_low_s >= DISARM_HOLD_S || self.armed_ground_s >= IDLE_TIMEOUT_S {
                        self.set_armed(false);
                    }
                }
                let mut out = Output::default();
                if self.armed {
                    out.w_cmd[..n].fill(w_idle);
                }
                return out;
            }
        }
        self.ground_low_s = 0.0;
        if raw && s.on_ground {
            // 뜰 만큼 올렸는데도 땅에 붙어 있으면(모터 하나가 안 도는 조립 결함 등) 계속 돌리지 않고 꺼지게 한다
            // 이륙 자리에서 스틱이 떨려도 이어서 세고, 막 올린 스로틀에는 모터가 돌아 뜰 틈을 준다
            self.armed_ground_s += dt;
            if self.armed_ground_s >= IDLE_TIMEOUT_S + LIFTOFF_GRACE_S {
                self.set_armed(false);
                return Output::default();
            }
        } else {
            self.armed_ground_s = 0.0;
        }
        self.throttle_raised = true;

        // ── 기수: 러더 = 요 각속도 명령, 중립이면 방위 유지 ──
        let yaw_rate_cmd = sticks.yaw * lim.max_yaw_rate_dps.to_radians();
        self.heading_target_rad = wrap_pi(self.heading_target_rad + yaw_rate_cmd * dt);
        let h = self.heading_target_rad;
        let fwd = DVec2::new(h.sin(), h.cos());
        let right = DVec2::new(h.cos(), -h.sin());

        if mode == FlightMode::Acro {
            return self.acro(s, sticks, a, layout, dt);
        }

        // ── 수평: 목표 기울기(전방 +, 우측 +) ──
        let max_tilt = lim.max_tilt_deg.to_radians();
        let (tilt_fwd, tilt_right) = match mode {
            FlightMode::Atti | FlightMode::Acro => {
                (sticks.pitch * max_tilt, sticks.roll * max_tilt)
            }
            FlightMode::Gps => self.gps_tilt(nav.unwrap_or_default(), sticks, fwd, right, a, dt),
        };
        // 수평 오차: 자세모드에서는 제어기가 "수평"이라고 믿는 자세가 실제로는 조금 기울어 있어 그대로 흐른다.
        // GPS 모드는 항법 필터가 GPS로 기울기 오차를 함께 추정해 없애므로 더하지 않는다
        let (tilt_fwd, tilt_right) = if mode == FlightMode::Atti {
            (tilt_fwd + self.level_bias.x, tilt_right + self.level_bias.y)
        } else {
            (tilt_fwd, tilt_right)
        };
        if mode == FlightMode::Atti {
            self.hold_xy = None;
            self.vel_integral = DVec2::ZERO;
            self.vel_target = nav.map_or(s.velocity.truncate(), |n| n.vel);
        }

        let q_des = DQuat::from_rotation_z(-h)
            * DQuat::from_rotation_x(-tilt_fwd)
            * DQuat::from_rotation_y(tilt_right);

        // ── 자세 루프 → 목표 각속도(기체 좌표계) ──
        let mut q_err = s.attitude.inverse() * q_des;
        if q_err.w < 0.0 {
            q_err = -q_err;
        }
        let err = DVec3::new(q_err.x, q_err.y, q_err.z) * 2.0;
        let max_rate = lim.max_tilt_rate_dps.to_radians();
        let max_yaw = lim.max_yaw_rate_dps.to_radians();
        let rate_target = DVec3::new(
            (err.x * g.angle_p).clamp(-max_rate, max_rate),
            (err.y * g.angle_p).clamp(-max_rate, max_rate),
            (err.z * g.angle_p * 0.5 - yaw_rate_cmd).clamp(-max_yaw * 1.2, max_yaw * 1.2),
        );

        // ── 각속도 루프(PI) → 토크 ──
        let inertia = DVec3::from(a.inertia_kg_m2);
        let w = s.angular_velocity;
        let rate_err = rate_target - w;
        self.rate_integral =
            (self.rate_integral + rate_err * dt).clamp(DVec3::splat(-0.5), DVec3::splat(0.5));
        let alpha = rate_err * g.rate_p + self.rate_integral * g.rate_i;
        let torque =
            inertia * alpha + w.cross(inertia * w) + DVec3::from(a.aero.angular_damping) * w;

        // FPV 앵글 모드: 스로틀이 곧 추력(아크로와 같은 곡선). 고도 유지·기울기 보정이 없어
        // 앞으로 숙이면 그만큼 스로틀을 더 올려야 높이가 유지된다
        if mode == FlightMode::Atti && lim.angle_raw_throttle && !self.alt_assist {
            self.hold_z = None;
            self.climb_integral = 0.0;
            let collective = if self.centered_throttle {
                centered_collective(a, n, sticks.throttle)
            } else {
                raw_collective(a, n, sticks.throttle)
            };
            let thrusts = mix(collective, torque, layout, a, kt * w_idle * w_idle);
            let mut out = Output {
                collective_n: collective,
                torque_nm: torque,
                ..Default::default()
            };
            for (w, t) in out.w_cmd.iter_mut().zip(&thrusts).take(n) {
                *w = (t / kt).sqrt();
            }
            return out;
        }

        // ── 고도: 스로틀 = 상승률 명령, 중립이면 고도 유지 ──
        let vz_des = if sticks.throttle.abs() < STICK_DEADBAND {
            // 스로틀 중립: 현재 고도를 잡아 유지(멈출 때 넘침을 줄이려 제동 거리만큼 앞을 잡는다)
            let hold = *self.hold_z.get_or_insert(s.position.z + s.velocity.z * 0.3);
            ((hold - s.position.z) * ALT_HOLD_P).clamp(-lim.max_descent_mps, lim.max_climb_mps)
        } else {
            self.hold_z = None;
            if sticks.throttle > 0.0 {
                sticks.throttle * lim.max_climb_mps
            } else {
                sticks.throttle * lim.max_descent_mps
            }
        };
        let vz_err = vz_des - s.velocity.z;
        self.climb_integral = (self.climb_integral + vz_err * dt).clamp(-3.0, 3.0);
        let az = (vz_err * g.climb_p + self.climb_integral * g.climb_i)
            .clamp(-0.6 * GRAVITY, 0.8 * GRAVITY);
        let cos_tilt = (s.attitude * DVec3::Z).z.max(0.5);
        let collective = a.mass_kg * (GRAVITY + az) / cos_tilt;

        let thrusts = mix(collective, torque, layout, a, kt * w_idle * w_idle);
        let mut out = Output {
            collective_n: collective,
            torque_nm: torque,
            ..Default::default()
        };
        for (w, t) in out.w_cmd.iter_mut().zip(&thrusts).take(n) {
            *w = (t / kt).sqrt();
        }
        out
    }

    /// 아크로(레이트) 모드: 스틱 = 기체 각속도(가운데 부근은 부드럽게, expo), 놓으면 그 자세를 유지한다.
    /// 스로틀 = 전체 추력: 아래 끝 0, 위 끝 최대([raw_collective]). 키보드 보조 중에는 가운데 = 제자리 추력.
    fn acro(
        &mut self,
        s: &BodyState,
        sticks: Sticks,
        a: &AirframeConfig,
        layout: &[MotorPos],
        dt: f64,
    ) -> Output {
        let lim = &a.limits;
        let g = &a.gains;
        let n = layout.len();
        let kt = a.k_thrust();
        let w_idle = rpm_to_rad(a.rotors.idle_rpm);
        let expo = |x: f64| 0.4 * x + 0.6 * x * x * x;
        let rate = lim.acro_rate_dps.to_radians();
        let yaw = lim.max_yaw_rate_dps.to_radians();
        // 기체 좌표계: x = 오른쪽 축(앞으로 숙이기 = -), y = 앞 축(오른쪽 기울이기 = +), z = 위(오른쪽 돌기 = -)
        // 실제 기체는 손을 놓으면 아주 조금씩 기운다(트림·자이로 드리프트·프로펠러 와류): 초당 2~3°
        self.acro_t += dt;
        let t = self.acro_t;
        // 한쪽으로 꾸준히 기우는 몫(약 1.5°/초) + 흔들리는 몫
        let drift = DVec3::new(
            0.02 + 0.03 * (0.53 * t + 0.4).sin() + 0.015 * (1.7 * t).sin(),
            -0.015 + 0.03 * (0.41 * t + 1.3).sin() + 0.015 * (1.3 * t + 2.0).sin(),
            0.0,
        );
        let rate_target = DVec3::new(
            -expo(sticks.pitch) * rate,
            expo(sticks.roll) * rate,
            -expo(sticks.yaw) * yaw,
        ) + drift;
        self.heading_target_rad = s.heading_rad();
        self.hold_xy = None;
        self.hold_z = None;
        self.climb_integral = 0.0;
        let inertia = DVec3::from(a.inertia_kg_m2);
        let w = s.angular_velocity;
        let rate_err = rate_target - w;
        self.rate_integral =
            (self.rate_integral + rate_err * dt).clamp(DVec3::splat(-0.5), DVec3::splat(0.5));
        let alpha = rate_err * g.rate_p + self.rate_integral * g.rate_i;
        let torque =
            inertia * alpha + w.cross(inertia * w) + DVec3::from(a.aero.angular_damping) * w;
        // 키보드 보조·게임패드는 가운데 = 제자리 추력(손을 떼면 제자리), 무선 조종기는 실제처럼 아래 끝 = 0
        let collective = if self.alt_assist || self.centered_throttle {
            centered_collective(a, n, sticks.throttle)
        } else {
            raw_collective(a, n, sticks.throttle)
        };
        let thrusts = mix(collective, torque, layout, a, kt * w_idle * w_idle);
        let mut out = Output {
            collective_n: collective,
            torque_nm: torque,
            ..Default::default()
        };
        for (w, t) in out.w_cmd.iter_mut().zip(&thrusts).take(n) {
            *w = (t / kt).sqrt();
        }
        out
    }

    /// 스로틀이 곧 추력(아래 끝 = 0)인 조종인지: 무선 조종기로 나는 FPV
    fn raw_throttle(&self, mode: FlightMode, a: &AirframeConfig) -> bool {
        let raw = match mode {
            FlightMode::Acro => true,
            FlightMode::Atti => a.limits.angle_raw_throttle,
            FlightMode::Gps => false,
        };
        raw && !self.alt_assist && !self.centered_throttle
    }

    /// 땅에서 이륙하려는 스로틀인지. 가운데가 제자리인 스로틀은 [TAKEOFF_THROTTLE]을 넘을 때다.
    /// 무선 조종기로 나는 FPV는 스로틀이 곧 추력(아래 끝 = 0)이라, 추력이 무게를 넘어 실제로 뜨는 자리(약 1/3)에서 바로 뜬다.
    /// 여기에도 0.15를 쓰면 무게의 약 2.5배가 될 때까지 땅에 붙어 있다가 튀어 오른다
    fn wants_takeoff(
        &self,
        sticks: Sticks,
        mode: FlightMode,
        a: &AirframeConfig,
        n: usize,
    ) -> bool {
        if self.raw_throttle(mode, a) {
            !self.wait_low
                && raw_collective(a, n, sticks.throttle)
                    > a.mass_kg * GRAVITY * (1.0 + LIFTOFF_MARGIN)
        } else {
            sticks.throttle > TAKEOFF_THROTTLE
        }
    }

    /// GPS 모드: 스틱 = 수평 속도 명령(가속 한계 적용), 중립이면 그 자리 위치 유지
    fn gps_tilt(
        &mut self,
        nav: Nav,
        sticks: Sticks,
        fwd: DVec2,
        right: DVec2,
        a: &AirframeConfig,
        dt: f64,
    ) -> (f64, f64) {
        let lim = &a.limits;
        let g = &a.gains;
        let pos = nav.pos;
        let vel = nav.vel;
        let stick = fwd * sticks.pitch + right * sticks.roll;
        let v_cmd = if stick.length() < STICK_DEADBAND {
            // 스틱을 놓으면 먼저 제동하고, 거의 멈춘 자리에서 위치를 잡는다(멈춘 뒤 되돌아가지 않게)
            match self.hold_xy {
                Some(hold) => {
                    ((hold - pos) * g.position_p).clamp_length_max(lim.max_horizontal_mps)
                }
                None if vel.length() < HOLD_CAPTURE_MPS => {
                    self.hold_xy = Some(pos);
                    DVec2::ZERO
                }
                None => DVec2::ZERO,
            }
        } else {
            self.hold_xy = None;
            stick * lim.max_horizontal_mps
        };
        // 목표 속도를 가속 한계로 천천히 바꾼다(급정지·급출발 방지)
        let dv = v_cmd - self.vel_target;
        self.vel_target += dv.clamp_length_max(lim.max_horizontal_accel_mps2 * dt);

        let err = self.vel_target - vel;
        self.vel_integral = (self.vel_integral + err * dt).clamp_length_max(VELOCITY_I_LIMIT);
        let acc = (err * g.velocity_p + self.vel_integral * VELOCITY_I).clamp_length_max(GRAVITY);
        let max_tilt = lim.max_tilt_deg.to_radians();
        (
            (acc.dot(fwd) / GRAVITY).atan().clamp(-max_tilt, max_tilt),
            (acc.dot(right) / GRAVITY).atan().clamp(-max_tilt, max_tilt),
        )
    }
}

/// 믹서: 전체 추력과 토크를 모터별 추력으로 나눈다.
/// 모터 한계를 넘으면 요 → 전체 추력 → 롤·피치 순으로 양보한다(자세 유지가 최우선).
pub fn mix(
    collective: f64,
    torque: DVec3,
    layout: &[MotorPos],
    a: &AirframeConfig,
    t_min: f64,
) -> [f64; MAX_MOTORS] {
    let n = layout.len();
    let t_max = a.rotors.max_thrust_n;
    let sxx: f64 = layout.iter().map(|m| m.x * m.x).sum();
    let syy: f64 = layout.iter().map(|m| m.y * m.y).sum();
    let km = a.yaw_torque_per_thrust();

    let mut rp = [0.0; MAX_MOTORS];
    let mut yaw = [0.0; MAX_MOTORS];
    for (i, m) in layout.iter().enumerate() {
        rp[i] = torque.x * m.y / syy - torque.y * m.x / sxx;
        yaw[i] = torque.z * m.yaw_sign / (n as f64 * km);
    }
    let mut base = (collective / n as f64).clamp(t_min, t_max);

    // 1) 롤·피치가 한계 폭을 넘으면 비율로 줄인다
    let (rp_lo, rp_hi) = min_max(&rp[..n]);
    let span = t_max - t_min;
    let rp_scale = if rp_hi - rp_lo > span {
        span / (rp_hi - rp_lo)
    } else {
        1.0
    };
    for v in rp.iter_mut().take(n) {
        *v *= rp_scale;
    }
    // 2) 요는 남는 여유 안에서만
    let mut yaw_scale: f64 = 1.0;
    for i in 0..n {
        let room_hi = t_max - (base + rp[i]);
        let room_lo = t_min - (base + rp[i]);
        if yaw[i] > 0.0 && yaw[i] > room_hi {
            yaw_scale = yaw_scale.min((room_hi / yaw[i]).max(0.0));
        } else if yaw[i] < 0.0 && yaw[i] < room_lo {
            yaw_scale = yaw_scale.min((room_lo / yaw[i]).max(0.0));
        }
    }
    // 3) 그래도 넘치면 전체 추력을 옮긴다
    let mut diff = [0.0; MAX_MOTORS];
    for i in 0..n {
        diff[i] = rp[i] + yaw[i] * yaw_scale;
    }
    let (lo, hi) = min_max(&diff[..n]);
    if base + hi > t_max {
        base = t_max - hi;
    }
    if base + lo < t_min {
        base = t_min - lo;
    }
    let mut out = [0.0; MAX_MOTORS];
    for i in 0..n {
        out[i] = (base + diff[i]).clamp(t_min, t_max);
    }
    out
}

fn min_max(v: &[f64]) -> (f64, f64) {
    v.iter()
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &x| {
            (lo.min(x), hi.max(x))
        })
}

pub fn wrap_pi(x: f64) -> f64 {
    use std::f64::consts::PI;
    let mut y = (x + PI) % (2.0 * PI);
    if y < 0.0 {
        y += 2.0 * PI;
    }
    y - PI
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::airframe::test_airframe;

    #[test]
    fn mixer_reproduces_torque_when_unsaturated() {
        let a = test_airframe();
        let layout = a.motor_layout();
        let tau = DVec3::new(5.0, -3.0, 1.0);
        let t = mix(280.0, tau, &layout, &a, 1.0);
        let (mut tx, mut ty, mut tz, mut sum) = (0.0, 0.0, 0.0, 0.0);
        for (i, m) in layout.iter().enumerate() {
            tx += m.y * t[i];
            ty -= m.x * t[i];
            tz += m.yaw_sign * a.yaw_torque_per_thrust() * t[i];
            sum += t[i];
        }
        assert!((tx - 5.0).abs() < 1e-6 && (ty + 3.0).abs() < 1e-6 && (tz - 1.0).abs() < 1e-6);
        assert!((sum - 280.0).abs() < 1e-6);
    }

    #[test]
    fn mixer_respects_limits() {
        let a = test_airframe();
        let layout = a.motor_layout();
        let t = mix(600.0, DVec3::new(200.0, 0.0, 50.0), &layout, &a, 2.0);
        for v in &t[..6] {
            assert!(*v >= 2.0 && *v <= a.rotors.max_thrust_n);
        }
    }
}
