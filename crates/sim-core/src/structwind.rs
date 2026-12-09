//! 구조물 주변 바람(빌딩풍·교량 바람): 상자 모양 구조물 둘레에서 평균 바람이 어떻게 바뀌는지 간단한 공학 모델로 낸다.
//! 유체 계산(CFD) 대신 풍동·현장 관측에서 알려진 모양을 따른다.
//! - 모서리 가속: 옆면을 돌아 나가는 바람이 빨라진다(최대 약 1.4배)
//! - 후류(바람 그늘): 뒤쪽은 평균 바람이 약해지고, 좌우로 번갈아 떨어지는 소용돌이(카르만 와류, Strouhal 0.2)가 흔든다
//! - 옥상 위: 앞 모서리에서 떠오르는 바람과 빨라진 바람
//! - 교량 바닥판 아래: 바닥판과 물·땅 사이로 바람이 몰려 빨라지고 거칠어진다
//!
//! 결과는 평균 바람에 더할 변화량과 돌풍(난류) 배율이다. 같은 시각·자리면 항상 같다(결정적).

use glam::DVec3;

/// 지금 자리의 바람이 어떤 구역인지(화면 경고용)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(u8)]
pub enum WindZone {
    #[default]
    None = 0,
    /// 모서리를 돌아 나가는 가속 구역
    Corner = 1,
    /// 바람 그늘(후류)·소용돌이
    Wake = 2,
    /// 교량 바닥판 아래 통로 바람
    UnderDeck = 3,
    /// 옥상 위 떠오르는 바람
    Roof = 4,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct LocalWind {
    /// 평균 바람에 더할 변화량(m/s, 월드)
    pub delta: DVec3,
    /// 돌풍(난류) 배율(1 = 그대로)
    pub turb: f64,
    pub zone: WindZone,
}

/// 구조물 상자 [가운데 x, 가운데 y, 가로(동서), 세로(남북), 아래 z, 위 z] 둘레의 바람 변화.
/// `mean`은 평균 바람(월드, 흘러가는 방향), `t`는 시각(s, 소용돌이 주기용)
pub fn local_wind(p: DVec3, mean: DVec3, t: f64, boxes: &[[f64; 6]]) -> LocalWind {
    let u_mag = mean.x.hypot(mean.y);
    let mut out = LocalWind {
        turb: 1.0,
        ..Default::default()
    };
    if u_mag < 0.3 {
        return out;
    }
    let u = DVec3::new(mean.x / u_mag, mean.y / u_mag, 0.0);
    // 바람 방향의 왼쪽(가로 방향)
    let v = DVec3::new(-u.y, u.x, 0.0);
    let mut best = 0.0;
    for (i, b) in boxes.iter().enumerate() {
        let (cx, cy, w, d, z0, z1) = (b[0], b[1], b[2], b[3], b[4], b[5]);
        let h = z1 - z0;
        if h <= 0.1 {
            continue;
        }
        // 바람 방향으로 본 상자 반 길이·바람을 가로막는 반 폭
        let half_len = u.x.abs() * w / 2.0 + u.y.abs() * d / 2.0;
        let half_w = v.x.abs() * w / 2.0 + v.y.abs() * d / 2.0;
        let rx = p.x - cx;
        let ry = p.y - cy;
        let a = rx * u.x + ry * u.y; // + 바람이 흘러가는 쪽(뒤)
        let bl = rx * v.x + ry * v.y; // 가로
        let ab = bl.abs();
        // 영향 크기: 상자 높이와 가로막는 폭 가운데 작은 쪽
        let scale = h.min(2.0 * half_w).max(1.0);
        if a.abs() > half_len + 5.0 * scale || ab > half_w + 2.0 * scale {
            continue;
        }
        let mut delta = DVec3::ZERO;
        let mut turb = 1.0;
        let mut zone = WindZone::None;
        let floating = z0 > 1.0; // 교량 바닥판·거더처럼 떠 있는 상자
        if floating && p.z < z0 && ab <= half_w + 1.0 && a.abs() <= half_len + 1.0 {
            // 바닥판 아래: 통로 바람(1.3배)과 거친 바람
            let depth = ((z0 - p.z) / z0.max(1.0)).clamp(0.0, 1.0);
            let k = 0.3 * (1.0 - 0.5 * depth);
            delta = mean * k;
            turb = 1.6;
            zone = WindZone::UnderDeck;
        } else if p.z >= z0 - 0.5 && p.z <= z1 {
            // 구조물 높이 안: 옆 모서리 가속, 뒤쪽 후류
            if a > half_len && ab < half_w * 1.2 + 0.3 * (a - half_len) {
                let lw = 4.0 * scale;
                let s = ((a - half_len) / lw).clamp(0.0, 1.0);
                let g = (-(bl / (half_w + 0.2 * (a - half_len) + 0.5)).powi(2) * 1.5).exp();
                let deficit = 0.75 * (1.0 - s) * g;
                // 소용돌이: 좌우로 번갈아 흔든다(주기 = 폭 / (0.2 × 풍속)), 상자마다 위상이 다르다
                let f = 0.2 * u_mag / (2.0 * half_w).max(1.0);
                let phase = i as f64 * 1.7;
                let shed =
                    (std::f64::consts::TAU * f * t + phase).sin() * 0.35 * u_mag * g * (1.0 - s);
                delta = -mean * deficit + v * shed;
                turb = 1.0 + 1.5 * g * (1.0 - s);
                if deficit > 0.05 || shed.abs() > 0.3 {
                    zone = WindZone::Wake;
                }
            } else if ab >= half_w && a >= -half_len - 0.5 * scale && a <= half_len + 1.5 * scale {
                // 옆면 바깥 띠: 모서리를 돌아 빨라지고 바깥으로 조금 벌어진다
                let off = (ab - half_w) / (0.4 * half_w + 1.0);
                let k = 0.4 * (-off * off).exp();
                delta = mean * k + v * bl.signum() * u_mag * 0.12 * (-off * off).exp();
                turb = 1.0 + 0.6 * k;
                if k > 0.08 {
                    zone = WindZone::Corner;
                }
            }
        } else if p.z > z1
            && p.z < z1 + 0.6 * scale
            && ab <= half_w
            && a.abs() <= half_len + 0.5 * scale
        {
            // 옥상 위: 앞 모서리에서 떠오르고 빨라진다(위로 갈수록 약해짐)
            let e = 1.0 - (p.z - z1) / (0.6 * scale);
            let lead = (-((a + half_len) / (0.3 * scale + 0.5)).powi(2)).exp();
            delta = mean * (0.2 * e) + DVec3::Z * (u_mag * 0.35 * lead * e);
            turb = 1.0 + 0.8 * e;
            if e > 0.2 {
                zone = WindZone::Roof;
            }
        }
        // 가장 크게 바뀌는 구조물 하나만 쓴다(겹친 효과를 더하면 지나치게 세진다)
        let size = delta.length() + (turb - 1.0) * u_mag * 0.3;
        if size > best {
            best = size;
            out = LocalWind { delta, turb, zone };
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 바람이 서쪽에서 동쪽(+x)으로 4m/s, 20×20×40m 건물이 원점에
    fn tower() -> Vec<[f64; 6]> {
        vec![[0.0, 0.0, 20.0, 20.0, 0.0, 40.0]]
    }
    const MEAN: DVec3 = DVec3::new(4.0, 0.0, 0.0);

    #[test]
    fn corner_speeds_up_and_far_is_calm() {
        let b = tower();
        // 남쪽 옆면 바로 바깥(모서리 띠)
        let c = local_wind(DVec3::new(0.0, -12.0, 10.0), MEAN, 0.0, &b);
        assert_eq!(c.zone, WindZone::Corner);
        let speed = (MEAN + c.delta).length();
        assert!(
            speed > 4.0 * 1.25 && speed < 4.0 * 1.5,
            "모서리 가속 {speed}"
        );
        // 멀리 떨어진 곳은 그대로
        let far = local_wind(DVec3::new(-200.0, 0.0, 10.0), MEAN, 0.0, &b);
        assert_eq!(far.zone, WindZone::None);
        assert!(far.delta.length() < 1e-9 && (far.turb - 1.0).abs() < 1e-9);
    }

    #[test]
    fn wake_is_weaker_and_swings_side_to_side() {
        let b = tower();
        let p = DVec3::new(15.0, 0.0, 10.0);
        let w0 = local_wind(p, MEAN, 0.0, &b);
        assert_eq!(w0.zone, WindZone::Wake);
        assert!((MEAN + w0.delta).x < 2.0, "뒤쪽은 평균 바람이 약해진다");
        assert!(w0.turb > 1.5, "뒤쪽은 거칠다");
        // 소용돌이: 한 주기 안에서 가로 성분이 양쪽으로 바뀐다
        let f = 0.2 * 4.0 / 20.0;
        let ys: Vec<f64> = (0..20)
            .map(|k| local_wind(p, MEAN, k as f64 / (20.0 * f), &b).delta.y)
            .collect();
        assert!(
            ys.iter().any(|y| *y > 0.3) && ys.iter().any(|y| *y < -0.3),
            "{ys:?}"
        );
    }

    #[test]
    fn under_deck_and_roof() {
        // 높이 8~10m 바닥판(동서로 긴 교량), 바람은 남쪽에서 북쪽(+y)으로
        let deck = vec![[0.0, 0.0, 100.0, 10.0, 8.0, 10.0]];
        let n = DVec3::new(0.0, 4.0, 0.0);
        let u = local_wind(DVec3::new(0.0, 0.0, 5.0), n, 0.0, &deck);
        assert_eq!(u.zone, WindZone::UnderDeck);
        assert!((n + u.delta).length() > 4.6);
        // 옥상 바로 위 앞 모서리: 떠오르는 바람
        let r = local_wind(DVec3::new(-9.0, 0.0, 41.0), MEAN, 0.0, &tower());
        assert_eq!(r.zone, WindZone::Roof);
        assert!(r.delta.z > 0.5);
    }

    #[test]
    fn calm_air_has_no_structure_wind() {
        let r = local_wind(DVec3::new(0.0, -12.0, 10.0), DVec3::ZERO, 0.0, &tower());
        assert_eq!(r.zone, WindZone::None);
    }
}
