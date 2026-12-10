//! PID 조정(드론 만들기·제작 시뮬레이터): 지금 비행 제원(이득)으로 시뮬레이터에서 롤 스텝 응답을 재서
//! 목표 각과 실제 각, 넘침(오버슈트)·안정 시간·진동을 돌려준다. 화면의 그래프와 조정 연습에 쓴다.

use serde::Serialize;

use crate::airframe::AirframeConfig;
use crate::input::{FlightMode, Sticks};
use crate::sim::{Sim, DT};

#[derive(Debug, Clone, Serialize)]
pub struct StepResponse {
    /// [시간 s, 목표 각°, 실제 각°] (10ms 간격, 스텝을 준 순간이 0)
    pub samples: Vec<[f64; 3]>,
    /// 목표보다 넘친 비율(%)
    pub overshoot_pct: f64,
    /// 목표의 90%에 처음 닿은 시간(s)
    pub rise_s: f64,
    /// 목표 ±5% 안에 머물기 시작한 시간(s), 못 머물면 null
    pub settle_s: Option<f64>,
    /// 목표 둘레로 흔들린 횟수(목표선을 건넌 수)
    pub oscillations: u32,
    /// 시험 중 추락했는지(이득이 너무 크면 발산)
    pub crashed: bool,
}

/// 롤 각(°, 오른쪽 +): 기체 위쪽 축이 오른쪽(+x)으로 기운 정도
fn roll_deg(s: &Sim) -> f64 {
    let up = s.state.attitude * glam::DVec3::Z;
    up.x.atan2(up.z).to_degrees()
}

/// 이륙해 떠 있다가 롤 스틱을 절반 넣어(목표 = 최대 기울기의 절반) 1.5초 지켜본다
pub fn roll_step(af: AirframeConfig) -> StepResponse {
    let target = af.limits.max_tilt_deg * 0.5;
    let mut s = Sim::new(af, [0.0, 0.0], 0.0);
    s.gps.warm_start();
    s.mode = FlightMode::Atti;
    s.arm(true);
    s.set_sticks(Sticks {
        throttle: 0.6,
        ..Default::default()
    });
    s.step_n(1500);
    s.set_sticks(Sticks::default());
    s.step_n(1500);
    s.set_sticks(Sticks {
        roll: 0.5,
        ..Default::default()
    });
    let mut samples = Vec::new();
    let n = (1.5 / DT) as usize;
    for k in 0..n {
        s.step();
        if k % 10 == 0 {
            samples.push([k as f64 * DT, target, roll_deg(&s)]);
        }
    }
    let peak = samples.iter().map(|x| x[2]).fold(f64::MIN, f64::max);
    let overshoot_pct = ((peak - target) / target * 100.0).max(0.0);
    let rise_s = samples
        .iter()
        .find(|x| x[2] >= target * 0.9)
        .map_or(1.5, |x| x[0]);
    let settle_s = (0..samples.len())
        .find(|&i| {
            samples[i..]
                .iter()
                .all(|x| (x[2] - target).abs() <= target * 0.05)
        })
        .map(|i| samples[i][0]);
    let oscillations = samples
        .windows(2)
        .filter(|w| (w[0][2] - target).signum() != (w[1][2] - target).signum())
        .count() as u32;
    StepResponse {
        samples,
        overshoot_pct,
        rise_s,
        settle_s,
        oscillations,
        crashed: s.state.crashed,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quad() -> AirframeConfig {
        AirframeConfig::from_json(include_str!(
            "../../../web/public/airframes/quad-400mm.json"
        ))
        .unwrap()
    }

    #[test]
    fn default_gains_settle_and_bad_gains_show() {
        let ok = roll_step(quad());
        assert!(
            !ok.crashed && ok.settle_s.is_some(),
            "{:?}",
            (ok.overshoot_pct, ok.settle_s, ok.oscillations)
        );
        // 각 이득이 너무 크면 넘치고 흔들린다
        let mut hot = quad();
        hot.gains.angle_p *= 4.0;
        hot.gains.rate_p *= 0.35;
        let h = roll_step(hot);
        assert!(
            h.overshoot_pct > ok.overshoot_pct + 5.0 || h.oscillations > ok.oscillations,
            "{:?}",
            (h.overshoot_pct, h.oscillations)
        );
        // 너무 작으면 느리다
        let mut lazy = quad();
        lazy.gains.angle_p *= 0.25;
        let l = roll_step(lazy);
        assert!(l.rise_s > ok.rise_s * 1.5, "{} vs {}", l.rise_s, ok.rise_s);
    }
}
