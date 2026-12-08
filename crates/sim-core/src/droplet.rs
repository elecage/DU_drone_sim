//! 살포 물방울 운동: 살포량 지도(spray.rs)와 화면 물방울(web/src/scene/sprayplume.ts)이 같은 공기 흐름·방울 식을 쓴다.
//!
//! - 방울 크기: 굵은 방울(대표 크기 `droplet_um`의 0.8·1·1.25배)과 작은 방울(70·100·130μm, 비율 `fine_fraction`).
//!   정지 공기 낙하 속도 vt는 크기로 정하고, 방울은 반응 시간 τ = vt / g 로 주변 공기 속도에 따라붙는다.
//! - 공기 흐름 = 바람 + 하강풍(기체 아래 원기둥: 깊어질수록 약해지고, 앞으로 날면 약해지며 뒤로 끌림,
//!   작물 가까이에서 옆으로 퍼짐) + 로터 가장자리 소용돌이(원기둥 바깥 고리에서 밖·위로).
//! - 살포량 지도는 방울 무리마다 평균 경로를 적분해 내려앉는 자리(기체 기준)·걸린 시간을 구하고,
//!   난류(방울마다 다른 소용돌이)는 걸린 시간에 따라 넓게 퍼지는 폭으로 넣는다. 화면은 방울마다 같은 식으로 움직인다.
//!
//! 수치는 교육용 어림이다(교수·실측 검증 필요). 계수를 바꾸면 sprayplume.ts의 같은 이름 상수도 함께 바꾼다.

use glam::DVec2;

const G: f64 = 9.81;
/// 하강풍 세기(m/s, 제자리 비행), 앞으로 날 때 반으로 줄어드는 속도(m/s), 깊이에 따라 줄어드는 거리(m)
pub const DOWNWASH_W0: f64 = 6.0;
pub const DOWNWASH_HALF_SPEED: f64 = 3.5;
pub const DOWNWASH_FADE_M: f64 = 3.0;
/// 노즐에서 뿜어지는 아래쪽 속도(m/s): 굵은 방울, 작은 방울
pub const JET_COARSE: f64 = 4.5;
pub const JET_FINE: f64 = 3.0;

/// 정지 공기 낙하 속도(m/s): 70μm ≈ 0.14, 100μm ≈ 0.27, 200μm ≈ 0.7, 300μm ≈ 1.1
pub fn settle_mps(d_um: f64) -> f64 {
    (0.0043 * d_um - 0.16).max(0.1)
}

/// 하강풍 세기(m/s): 앞으로 날면 약해진다(전진 비행의 양력)
pub fn downwash_w0(speed: f64) -> f64 {
    DOWNWASH_W0 / (1.0 + speed / DOWNWASH_HALF_SPEED)
}

/// 깊이 `depth`의 하강풍 공기가 로터를 지난 뒤 걸린 시간(s): 깊어질수록 느려지는 하강풍(w0·e^(−깊이/3))으로 내려온 시간.
/// 그동안 기체는 앞으로 갔고 공기는 바람에 실려 갔으므로, 그 깊이의 원기둥 가운데 = 기체 자리 − 기체 속도·이 시간 + 바람·이 시간
pub fn downwash_lag(depth: f64, w0: f64) -> f64 {
    let d = depth.max(0.0);
    if d < 1e-6 {
        return 0.0;
    }
    let f = DOWNWASH_FADE_M;
    // ∫ dz / (w0·e^(−z/f)) = f/w0·(e^(d/f) − 1)
    (f / w0.max(0.3) * ((d / f).exp() - 1.0)).min(6.0)
}

/// 하강풍 원기둥 반지름(m): 살포폭의 1/3쯤(1~2.2m), 아래로 갈수록 조금 넓어짐
pub fn downwash_radius(swath: f64, depth: f64) -> f64 {
    (swath * 0.32).clamp(1.0, 2.2) + 0.12 * depth.max(0.0)
}

/// 난류 세기(m/s): 바람이 셀수록 크다
pub fn turbulence(wind_speed: f64) -> f64 {
    0.25 + 0.22 * wind_speed
}

/// 노즐 막대 반폭(m): 살포폭의 1/4(0.6~1.4m)
pub fn nozzle_half(swath: f64) -> f64 {
    (swath * 0.25).clamp(0.6, 1.4)
}

/// 방울 무리 하나: 낙하 속도, 차지하는 부피 비율, 작은 방울인지
#[derive(Debug, Clone, Copy)]
pub struct Bin {
    pub settle: f64,
    pub weight: f64,
    pub fine: bool,
}

/// 굵은 방울 셋·작은 방울 셋(합 1)
pub fn bins(droplet_um: f64, fine_fraction: f64) -> [Bin; 6] {
    let f = fine_fraction.clamp(0.0, 0.5);
    let c = |k: f64, w: f64| Bin {
        settle: settle_mps(droplet_um * k),
        weight: (1.0 - f) * w,
        fine: false,
    };
    let s = |d: f64, w: f64| Bin {
        settle: settle_mps(d),
        weight: f * w,
        fine: true,
    };
    [
        c(0.8, 0.3),
        c(1.0, 0.4),
        c(1.25, 0.3),
        s(70.0, 0.3),
        s(100.0, 0.4),
        s(130.0, 0.3),
    ]
}

/// 공기 속도(평균, 난류 빼고): p = 기체가 뿌린 자리 기준 수평 위치, depth = 노즐 아래 깊이, z = 작물 위 높이,
/// center = 그 깊이의 하강풍 원기둥 가운데(`downwash_lag`)
pub fn air(
    p: DVec2,
    depth: f64,
    z: f64,
    center: DVec2,
    speed: f64,
    wind: DVec2,
    swath: f64,
) -> (DVec2, f64) {
    let mut u = wind;
    let mut w = 0.0;
    if (-0.3..7.0).contains(&depth) {
        let r_cyl = downwash_radius(swath, depth);
        let d = p - center;
        let r = d.length().max(1e-6);
        let out = d / r;
        let w0 = downwash_w0(speed);
        let fade = (-depth.max(0.0) / DOWNWASH_FADE_M).exp();
        if r < r_cyl {
            let core = 1.0 - (r / r_cyl) * (r / r_cyl);
            w -= w0 * fade * core;
            // 작물 가까이(0.8m)에서는 옆으로 퍼진다
            let near_crop = (1.0 - z / 0.8).max(0.0);
            u += out * (w0 * fade * 0.7 * near_crop);
        } else if r < r_cyl * 1.8 && depth < 2.8 {
            // 가장자리 소용돌이: 밖으로·위로 말려 올라감(위쪽일수록 셈)
            let k = (1.0 - (r - r_cyl) / (0.8 * r_cyl)) * (1.0 - depth.max(0.0) / 2.8) * w0 * 0.45;
            u += out * k;
            w += k * 0.9;
        }
    }
    (u, w)
}

/// 방울 무리가 내려앉는 자리(뿌린 자리 기준, m)와 걸린 시간(s).
/// h = 노즐의 작물 위 높이, start = 노즐 막대 위 출발점(뿌린 자리 기준), vel = 기체 속도, wind = 바람
pub fn landing(
    h: f64,
    start: DVec2,
    vel: DVec2,
    wind: DVec2,
    swath: f64,
    settle: f64,
    jet: f64,
) -> (DVec2, f64) {
    let dt = 0.02;
    let tau = settle / G;
    let a = dt / tau;
    let speed = vel.length();
    let mut p = start;
    let mut z = h;
    let mut v = vel;
    let mut vz = -jet;
    let mut t = 0.0;
    // 30초 넘게 떠 있으면(아주 작은 방울이 바람을 타고) 그 자리에서 마저 떨어진 것으로 본다
    while z > 0.0 && t < 30.0 {
        let depth = h - z;
        let lag = downwash_lag(depth, downwash_w0(speed));
        let center = vel * (t - lag) + wind * lag;
        let (u, w) = air(p, depth, z, center, speed, wind, swath);
        // 공기 속도 + 낙하 속도로 지수적으로 따라붙음(암시적 적분: 작은 τ에도 안정)
        v = (v + u * a) / (1.0 + a);
        vz = (vz + (w - settle) * a) / (1.0 + a);
        p += v * dt;
        z += vz * dt;
        t += dt;
        // 소용돌이에 말려 노즐보다 높이 올라가도 계속 센다
    }
    if z > 0.0 {
        // 남은 높이는 바람을 타고 낙하 속도로
        let rest = z / settle;
        p += wind * rest;
        t += rest;
    }
    (p, t)
}

/// 난류로 퍼지는 폭(표준편차, m): 떠 있는 시간이 길수록 넓게(짧을 땐 시간에 비례, 길면 제곱근)
pub fn turbulent_spread(wind_speed: f64, t: f64) -> f64 {
    turbulence(wind_speed) * t / (1.0 + t).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coarse_lands_near_and_fine_drifts_more_in_wind() {
        let vel = DVec2::new(0.0, 4.0);
        let wind = DVec2::new(2.0, 0.0);
        let b = bins(200.0, 0.08);
        let edge = DVec2::new(nozzle_half(5.0), 0.0);
        let (pc, tc) = landing(2.8, DVec2::ZERO, vel, wind, 5.0, b[1].settle, JET_COARSE);
        let (pf, tf) = landing(2.8, edge, vel, wind, 5.0, b[4].settle, JET_FINE);
        // 굵은 방울: 하강풍에 실려 2초 남짓에 떨어지고, 바람에 걸린 시간만큼 밀린다
        assert!(tc < 3.0, "coarse t {tc}");
        assert!(
            pc.x > 0.5 * wind.x * tc && pc.x < 1.2 * wind.x * tc,
            "coarse drift {pc:?}"
        );
        // 작은 방울(막대 끝): 작물 가까이에서 하강풍 밖으로 밀려나 오래 떠 바람에 더 멀리
        assert!(
            tf > 2.0 * tc && pf.x - edge.x > 2.0 * pc.x,
            "fine {pf:?} {tf} vs coarse {pc:?} {tc}"
        );
    }

    #[test]
    fn no_wind_lands_under_the_drone() {
        let b = bins(200.0, 0.08);
        for bin in b {
            let (p, _) = landing(
                2.5,
                DVec2::ZERO,
                DVec2::new(0.0, 4.0),
                DVec2::ZERO,
                5.0,
                bin.settle,
                JET_COARSE,
            );
            assert!(p.x.abs() < 0.05 && p.y.abs() < 1.5, "{p:?}");
        }
        let total: f64 = b.iter().map(|x| x.weight).sum();
        assert!((total - 1.0).abs() < 1e-9);
    }

    #[test]
    fn stronger_wind_carries_fine_droplets_farther() {
        let fine = bins(200.0, 0.08)[4].settle;
        let edge = DVec2::new(nozzle_half(5.0), 0.0);
        let at = |w: f64| {
            landing(
                2.8,
                edge,
                DVec2::new(0.0, 4.0),
                DVec2::new(w, 0.0),
                5.0,
                fine,
                JET_FINE,
            )
            .0
            .x - edge.x
        };
        assert!(at(3.0) > 2.0 * at(1.0), "1m/s {} 3m/s {}", at(1.0), at(3.0));
    }
}
