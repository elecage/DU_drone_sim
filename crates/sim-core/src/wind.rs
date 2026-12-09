//! 바람 모델: 평균 바람 + 돌풍(1차 저역 통과 난류). 같은 시드면 항상 같은 바람이 분다(결정적).

use glam::DVec3;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WindConfig {
    /// 평균 풍속(m/s)
    pub speed_mps: f64,
    /// 바람이 불어오는 방향(도). 0 = E지점 쪽(전방)에서 불어옴, 90 = 오른쪽에서 불어옴(시계 방향 +)
    pub from_deg: f64,
    /// 돌풍 세기: 수평 난류 표준편차(m/s)
    pub gust_mps: f64,
    /// 돌풍 시간 척도(s). 클수록 천천히 변한다.
    pub gust_time_s: f64,
    pub seed: u64,
}

impl Default for WindConfig {
    fn default() -> Self {
        Self {
            speed_mps: 0.0,
            from_deg: 90.0,
            gust_mps: 0.0,
            gust_time_s: 3.0,
            seed: 1,
        }
    }
}

impl WindConfig {
    /// 평균 바람 속도 벡터(월드, 바람이 흘러가는 방향)
    pub fn mean_velocity(&self) -> DVec3 {
        let a = self.from_deg.to_radians();
        // 불어오는 방향의 반대로 흐른다
        DVec3::new(-a.sin(), -a.cos(), 0.0) * self.speed_mps
    }
}

#[derive(Debug, Clone)]
pub struct Wind {
    pub config: WindConfig,
    gust: DVec3,
    rng: u64,
}

impl Wind {
    pub fn new(config: WindConfig) -> Self {
        Self {
            config,
            gust: DVec3::ZERO,
            rng: config.seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1,
        }
    }

    /// 현재 바람 속도(월드)
    pub fn velocity(&self) -> DVec3 {
        self.config.mean_velocity() + self.gust
    }

    /// 돌풍(난류) 성분만(월드)
    pub fn gust(&self) -> DVec3 {
        self.gust
    }

    pub fn step(&mut self, dt: f64) {
        let c = &self.config;
        // 평균 바람이 없으면(무풍) 돌풍도 없다 — 방향 없이 이리저리 부는 바람이 "바람 없음" 표시와 어긋나지 않게
        if c.gust_mps <= 0.0 || c.speed_mps <= 0.0 {
            self.gust = DVec3::ZERO;
            return;
        }
        let tau = c.gust_time_s.max(0.1);
        // 1차 가우스-마르코프: 정상 상태 표준편차가 gust_mps가 되도록
        let k = (2.0 * dt / tau).sqrt() * c.gust_mps;
        let n = DVec3::new(self.normal(), self.normal(), 0.4 * self.normal());
        self.gust += -self.gust * (dt / tau) + n * k;
    }

    /// xorshift64* 난수 → 균등분포 12개 합으로 근사 정규분포(사칙연산만 써서 플랫폼 간 결과가 같다)
    fn normal(&mut self) -> f64 {
        let mut s = 0.0;
        for _ in 0..12 {
            self.rng ^= self.rng >> 12;
            self.rng ^= self.rng << 25;
            self.rng ^= self.rng >> 27;
            let u =
                (self.rng.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64 / (1u64 << 53) as f64;
            s += u;
        }
        s - 6.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mean_direction() {
        let w = WindConfig {
            speed_mps: 4.0,
            from_deg: 90.0,
            ..Default::default()
        };
        let v = w.mean_velocity();
        assert!(
            (v.x + 4.0).abs() < 1e-9 && v.y.abs() < 1e-9,
            "오른쪽에서 불면 왼쪽(-x)으로 흐른다"
        );
    }

    #[test]
    fn gust_statistics() {
        // 돌풍 성분만 본다(평균 바람이 있어야 돌풍이 분다): 평균을 뺀 값의 통계
        let mut w = Wind::new(WindConfig {
            speed_mps: 2.0,
            gust_mps: 1.5,
            gust_time_s: 2.0,
            ..Default::default()
        });
        let dt = 0.001;
        let (mut sum, mut sq, mut n) = (0.0, 0.0, 0.0);
        for i in 0..600_000 {
            w.step(dt);
            if i > 10_000 {
                let g = (w.velocity() - w.config.mean_velocity()).x;
                sum += g;
                sq += g * g;
                n += 1.0;
            }
        }
        let mean = sum / n;
        let sd = (sq / n - mean * mean).sqrt();
        assert!(mean.abs() < 0.5, "평균 {mean}");
        assert!(sd > 1.0 && sd < 2.0, "표준편차 {sd}");
    }

    #[test]
    fn no_gust_without_mean_wind() {
        let mut w = Wind::new(WindConfig {
            speed_mps: 0.0,
            gust_mps: 1.5,
            ..Default::default()
        });
        for _ in 0..10_000 {
            w.step(0.001);
        }
        assert_eq!(w.velocity(), glam::DVec3::ZERO);
    }
}
