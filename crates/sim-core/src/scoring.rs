//! 자동 채점. 지금은 호버링 판정 하나만 있다. 나머지 기동은 단계별로 추가한다.
//! 같은 코드가 브라우저(즉시 채점)와 Edge Function(공식 채점)에서 실행된다.

use serde::{Deserialize, Serialize};

use crate::rules::Tolerances;

/// 비행 기록 표본. 기록 주기는 기록기에서 정한다(예: 50Hz).
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Sample {
    pub t: f64,
    /// 기체 중심 [x, y] (m)
    pub xy: [f64; 2],
    /// 스키드 기준 고도(m)
    pub skid_alt: f64,
    /// 기수 방위(도, 0 = 전방, 시계 방향 +)
    pub heading_deg: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HoverResult {
    /// 허용 범위 안에서 연속으로 머문 가장 긴 시간(s)
    pub longest_hold_s: f64,
    /// 그 구간의 최대 위치 이탈(m)
    pub max_radius_m: f64,
    /// 그 구간의 최대 고도 편차(m)
    pub max_alt_dev_m: f64,
    pub pass: bool,
}

/// 호버링 판정: 중심축 기준 반경 `position_radius_m` 이내, 기준고도 ± `altitude_band_m`를
/// `hover_min_s` 이상 연속 유지하면 통과.
pub fn evaluate_hover(
    samples: &[Sample],
    center: [f64; 2],
    reference_alt: f64,
    tol: &Tolerances,
) -> HoverResult {
    let inside = |s: &Sample| {
        let r = dist(s.xy, center);
        let dz = (s.skid_alt - reference_alt).abs();
        (
            r <= tol.position_radius_m && dz <= tol.altitude_band_m,
            r,
            dz,
        )
    };

    let mut best = HoverResult {
        longest_hold_s: 0.0,
        max_radius_m: 0.0,
        max_alt_dev_m: 0.0,
        pass: false,
    };
    let mut start: Option<f64> = None;
    let (mut run_r, mut run_dz) = (0.0f64, 0.0f64);

    for s in samples {
        let (ok, r, dz) = inside(s);
        if ok {
            let t0 = *start.get_or_insert(s.t);
            run_r = run_r.max(r);
            run_dz = run_dz.max(dz);
            let held = s.t - t0;
            if held > best.longest_hold_s {
                best.longest_hold_s = held;
                best.max_radius_m = run_r;
                best.max_alt_dev_m = run_dz;
            }
        } else {
            start = None;
            run_r = 0.0;
            run_dz = 0.0;
        }
    }
    best.pass = best.longest_hold_s >= tol.hover_min_s;
    best
}

fn dist(a: [f64; 2], b: [f64; 2]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::test_rules;

    fn samples(f: impl Fn(f64) -> ([f64; 2], f64)) -> Vec<Sample> {
        (0..=400)
            .map(|i| {
                let t = i as f64 * 0.02;
                let (xy, z) = f(t);
                Sample {
                    t,
                    xy,
                    skid_alt: z,
                    heading_deg: 0.0,
                }
            })
            .collect()
    }

    #[test]
    fn steady_hover_passes() {
        let tol = test_rules().tolerances;
        let s = samples(|t| ([0.3 * (t * 0.5).sin(), 0.2], 4.0 + 0.2 * t.sin()));
        let r = evaluate_hover(&s, [0.0, 0.0], 4.0, &tol);
        assert!(r.pass, "{r:?}");
        assert!(r.longest_hold_s >= 7.9);
    }

    #[test]
    fn altitude_drift_beyond_half_meter_breaks_hold() {
        let tol = test_rules().tolerances;
        // 0.15 m/s로 계속 상승: 약 3.3초 후 0.5m 초과
        let s = samples(|t| ([0.0, 0.0], 4.0 + 0.15 * t));
        let r = evaluate_hover(&s, [0.0, 0.0], 4.0, &tol);
        assert!(!r.pass, "{r:?}");
        assert!(r.longest_hold_s < 3.5);
    }

    #[test]
    fn position_outside_one_meter_fails() {
        let tol = test_rules().tolerances;
        let s = samples(|_| ([1.2, 0.0], 4.0));
        assert!(!evaluate_hover(&s, [0.0, 0.0], 4.0, &tol).pass);
    }
}
