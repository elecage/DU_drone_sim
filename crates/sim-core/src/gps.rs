//! GPS 수신기 모델. GPS 모드는 실제 위치가 아니라 이 수신기가 알려 주는 위치로 제어한다.
//!
//! - 전원을 켜면 위성을 하나씩 잡고, 충분히 잡혀야 위치가 확정(3D Fix)된다. RTK는 그 뒤 보정 신호를 받아 확정된다.
//! - 위치 오차는 천천히 변하는 오차(가우스-마르코프)라서, 일반 GPS로 정지비행하면 기체가 조금씩 흘러간다.
//!   RTK는 수 cm 수준이다.
//! - 교관이 신호를 끊을 수 있다(GPS 끊김 훈련). 끊기면 FC는 자세모드로 바뀌고, 다시 잡히는 데 몇 초 걸린다.
//! - 난수는 바람과 같은 xorshift + 균등분포 합이라 같은 시드면 같은 결과가 나온다.

use glam::{DVec2, DVec3};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Default)]
pub enum FixType {
    #[default]
    None,
    /// 일반 GPS 위치 확정
    Fix3d,
    /// RTK 확정(cm급)
    Rtk,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct GpsConfig {
    /// RTK 보정 사용
    pub rtk: bool,
    /// 냉시동 후 3D Fix까지 걸리는 시간(s)
    pub acquire_s: f64,
    /// 3D Fix 뒤 RTK 확정까지 추가 시간(s)
    pub rtk_extra_s: f64,
    /// 신호가 돌아온 뒤 다시 잡는 시간(s)
    pub reacquire_s: f64,
    /// 하늘이 트인 곳에서 잡히는 위성 수
    pub sats_max: u32,
    /// 일반 GPS 수평 위치 오차 표준편차(m)와 변화 시간 척도(s): 오래 두면 ±σ 안에서 천천히 옮겨 간다(5초에 약 0.05m, 1분에 약 0.2~0.3m)
    pub sigma_m: f64,
    pub tau_s: f64,
    /// RTK 수평 오차 표준편차(m)
    pub rtk_sigma_m: f64,
    /// 수신기 갱신 주기(Hz)
    pub rate_hz: f64,
    pub seed: u64,
}

impl Default for GpsConfig {
    fn default() -> Self {
        Self {
            rtk: false,
            acquire_s: 12.0,
            rtk_extra_s: 6.0,
            reacquire_s: 4.0,
            sats_max: 18,
            sigma_m: 0.6,
            // 일반 GPS 위치 오차는 다중경로·전리층 때문에 몇 분에 걸쳐 천천히 바뀐다. 25초로 두면 제자리 비행 중에도
            // 5초에 0.5m 넘게 오락가락해 GPS 모드인데 "흐른다"(실기체는 GPS 모드 정지비행이 거의 제자리)
            tau_s: 600.0,
            rtk_sigma_m: 0.015,
            rate_hz: 10.0,
            seed: 7,
        }
    }
}

/// 위치 확정에 필요한 최소 위성 수
pub const MIN_SATS: u32 = 6;

#[derive(Debug, Clone)]
pub struct Gps {
    pub config: GpsConfig,
    /// 하늘이 보이는가(교관이 끄면 false)
    pub signal: bool,
    /// 구조물 그늘(교량 바닥판 아래 등): 잠시 위성이 가려진다. 교관 스위치(`signal`)와 따로
    pub shadow: bool,
    /// 신호가 잡혀 있던 연속 시간(s)
    locked_s: f64,
    since_update: f64,
    err: DVec2,
    rng: u64,
    pub sats: u32,
    pub fix: FixType,
    pub hdop: f64,
    /// 마지막 측정값(월드 ENU 수평, m · m/s). Fix가 없으면 의미 없다.
    pub pos: DVec2,
    pub vel: DVec2,
}

impl Gps {
    pub fn new(config: GpsConfig) -> Self {
        Self {
            config,
            signal: true,
            shadow: false,
            locked_s: 0.0,
            since_update: f64::INFINITY,
            err: DVec2::ZERO,
            rng: config.seed.wrapping_mul(0xD6E8_FEB8_6659_FD93) | 1,
            sats: 0,
            fix: FixType::None,
            hdop: 99.0,
            pos: DVec2::ZERO,
            vel: DVec2::ZERO,
        }
    }

    /// 이미 위성을 다 잡은 상태로 시작(리셋·데모용)
    pub fn warm_start(&mut self) {
        self.locked_s = 1e6;
        self.since_update = f64::INFINITY;
    }

    pub fn set_config(&mut self, config: GpsConfig) {
        let locked = self.locked_s;
        let signal = self.signal;
        *self = Self::new(config);
        // RTK를 켜고 끄는 것은 보정 신호만 바뀐다: 이미 잡은 위성은 유지
        self.locked_s = locked.min(config.acquire_s);
        self.signal = signal;
    }

    pub fn has_fix(&self) -> bool {
        self.fix != FixType::None
    }

    pub fn step(&mut self, true_pos: DVec3, true_vel: DVec3, dt: f64) {
        let c = self.config;
        let sky = self.signal && !self.shadow;
        if sky {
            self.locked_s += dt;
        } else {
            // 끊기면 다시 잡을 때 reacquire_s 만큼 걸리도록 되돌린다
            self.locked_s = (c.acquire_s - c.reacquire_s).max(0.0);
        }
        self.since_update += dt;
        if self.since_update < 1.0 / c.rate_hz {
            return;
        }
        let step = self.since_update.min(1.0);
        self.since_update = 0.0;

        // 위성 수: 시간이 지날수록 늘어난다. 신호가 없으면 0~3개
        let u = (self.locked_s / c.acquire_s).min(1.0);
        self.sats = if sky {
            (c.sats_max as f64 * u).round() as u32
        } else {
            (self.uniform() * 3.0) as u32
        };
        let ok = sky && self.locked_s >= c.acquire_s && self.sats >= MIN_SATS;
        self.fix = if !ok {
            FixType::None
        } else if c.rtk && self.locked_s >= c.acquire_s + c.rtk_extra_s {
            FixType::Rtk
        } else {
            FixType::Fix3d
        };
        self.hdop = if self.sats >= 4 {
            (12.0 / self.sats as f64).max(0.6)
        } else {
            99.0
        };

        // 위치 오차(가우스-마르코프). RTK는 작고 빠르게 변한다.
        let (sigma, tau) = match self.fix {
            FixType::Rtk => (c.rtk_sigma_m, 3.0),
            _ => (c.sigma_m * (self.hdop / 0.8).min(2.0), c.tau_s),
        };
        let k = (2.0 * step / tau).sqrt() * sigma;
        let n = DVec2::new(self.normal(), self.normal());
        self.err += -self.err * (step / tau) + n * k;
        // RTK로 바뀌는 순간 큰 오차가 남지 않도록 한계를 둔다
        self.err = self.err.clamp_length_max(4.0 * sigma);

        let vnoise = match self.fix {
            FixType::Rtk => 0.01,
            _ => 0.05,
        };
        self.pos = true_pos.truncate() + self.err;
        self.vel = true_vel.truncate() + DVec2::new(self.normal(), self.normal()) * vnoise;
    }

    fn next(&mut self) -> u64 {
        self.rng ^= self.rng >> 12;
        self.rng ^= self.rng << 25;
        self.rng ^= self.rng >> 27;
        self.rng.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    fn uniform(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }

    fn normal(&mut self) -> f64 {
        (0..12).map(|_| self.uniform()).sum::<f64>() - 6.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(g: &mut Gps, secs: f64) {
        let n = (secs / 0.001) as usize;
        for _ in 0..n {
            g.step(DVec3::new(1.0, 2.0, 3.0), DVec3::ZERO, 0.001);
        }
    }

    #[test]
    fn acquires_fix_then_rtk() {
        let mut g = Gps::new(GpsConfig {
            rtk: true,
            ..Default::default()
        });
        run(&mut g, 5.0);
        assert_eq!(g.fix, FixType::None, "냉시동 5초에는 아직 위치 확정 전");
        assert!(g.sats > 0 && g.sats < MIN_SATS + 4);
        run(&mut g, 8.0);
        assert_eq!(g.fix, FixType::Fix3d);
        run(&mut g, 7.0);
        assert_eq!(g.fix, FixType::Rtk);
        assert!((g.pos - DVec2::new(1.0, 2.0)).length() < 0.1);
    }

    #[test]
    fn signal_loss_and_reacquire() {
        let mut g = Gps::new(GpsConfig::default());
        g.warm_start();
        run(&mut g, 1.0);
        assert!(g.has_fix());
        g.signal = false;
        run(&mut g, 1.0);
        assert!(!g.has_fix());
        assert!(g.sats < 4);
        g.signal = true;
        run(&mut g, 2.0);
        assert!(!g.has_fix(), "다시 잡는 중");
        run(&mut g, 3.0);
        assert!(g.has_fix());
    }

    #[test]
    fn standard_gps_wanders_about_half_a_meter() {
        let mut g = Gps::new(GpsConfig::default());
        g.warm_start();
        let (mut sq, mut n) = (0.0, 0.0);
        for _ in 0..600_000 {
            g.step(DVec3::ZERO, DVec3::ZERO, 0.001);
            sq += g.pos.length_squared();
            n += 1.0;
        }
        let rms = (sq / n).sqrt();
        assert!(rms > 0.2 && rms < 1.5, "수평 오차 RMS {rms}");
    }
}
