//! 조립 기체의 전기 계통: 모터 전류(회전수³), 변속기·모터 발열(한계를 넘긴 전류가 오래 가면 타서 그 모터가 멈춤),
//! 배터리 전압 강하(방전율 C를 넘기면 크게 떨어져 힘이 빠지고, 심하면 비행제어기가 꺼짐).
//! 비행 제원에 `electrical`이 있을 때만(드론 조립 기체) 따진다.

use crate::airframe::Electrical;
use crate::damage::{Damage, ObstacleKind};
use crate::physics::{BodyState, MAX_MOTORS};

/// 변속기·모터 발열 시간 상수(s): 한계 전류의 1.6배면 약 10초 만에 탄다
const TAU_ESC_S: f64 = 15.0;
const TAU_MOTOR_S: f64 = 40.0;
/// 순간 한계를 이만큼 넘기고 있으면 바로 탄다(s)
const BURST_HOLD_S: f64 = 0.4;
/// 정격 방전 전류에서 전압 강하 비율, 넘기면 더 가파르게
const SAG_AT_RATED: f64 = 0.08;
const SAG_OVER: f64 = 0.3;
/// 전압이 이 비율 아래로 이만큼 머물면 비행제어기가 꺼진다
const BROWNOUT_V: f64 = 0.75;
const BROWNOUT_S: f64 = 0.3;

#[derive(Debug, Clone, Default)]
pub struct ElecState {
    /// 변속기·모터 발열(0 = 식음, 1 = 탐)
    pub esc_heat: [f64; MAX_MOTORS],
    pub motor_heat: [f64; MAX_MOTORS],
    burst_s: [f64; MAX_MOTORS],
    low_s: f64,
    /// 지금 전체 전류(A)
    pub current_a: f64,
}

impl ElecState {
    /// 가장 뜨거운 부품의 발열(0~1, 화면 경고용)
    pub fn hottest(&self, n: usize) -> f64 {
        self.esc_heat[..n]
            .iter()
            .chain(&self.motor_heat[..n])
            .fold(0.0, |a, b| a.max(*b))
    }
}

/// 물리 스텝 뒤에 부른다. `w_max`는 공칭 전압에서 모터 최대 각속도(rad/s)
#[allow(clippy::too_many_arguments)]
pub fn step(
    e: &mut ElecState,
    cfg: &Electrical,
    s: &mut BodyState,
    damage: &mut Damage,
    n: usize,
    w_max: f64,
    armed: bool,
    t: f64,
    dt: f64,
) {
    if !armed || s.crashed {
        e.current_a = 0.0;
        s.supply += (1.0 - s.supply) * (dt / 0.3).min(1.0);
        for i in 0..n {
            e.esc_heat[i] = (e.esc_heat[i] - dt / TAU_ESC_S).max(0.0);
            e.motor_heat[i] = (e.motor_heat[i] - dt / TAU_MOTOR_S).max(0.0);
        }
        return;
    }
    let mut total = cfg.avionics_a;
    for i in 0..n {
        if s.prop_health[i] < 0.5 {
            continue;
        }
        // 전력 ∝ 회전수³ → 같은 전압에서 전류도 회전수³
        let frac = (s.motor_w[i] / w_max).clamp(0.0, 1.2);
        let amps = cfg.motor_full_a * frac.powi(3);
        total += amps;
        if let Some(cont) = cfg.esc_cont_a {
            e.esc_heat[i] =
                (e.esc_heat[i] + dt / TAU_ESC_S * ((amps / cont).powi(2) - 1.0)).max(0.0);
        }
        if let Some(burst) = cfg.esc_burst_a {
            e.burst_s[i] = if amps > burst * 1.02 {
                e.burst_s[i] + dt
            } else {
                0.0
            };
        }
        if let Some(mx) = cfg.motor_max_a {
            e.motor_heat[i] =
                (e.motor_heat[i] + dt / TAU_MOTOR_S * ((amps / mx).powi(2) - 1.0)).max(0.0);
        }
        if e.esc_heat[i] >= 1.0 || e.burst_s[i] > BURST_HOLD_S {
            damage.motor_stop(s, t, i, ObstacleKind::Esc);
        } else if e.motor_heat[i] >= 1.0 {
            damage.motor_stop(s, t, i, ObstacleKind::MotorBurn);
        }
    }
    e.current_a = total;
    // 배터리 전압: 정격 전류까지는 조금, 넘기면 가파르게 떨어진다(내부 저항·발열)
    let load = total / cfg.battery_max_a.max(1.0);
    let target = (1.0 - SAG_AT_RATED * load - SAG_OVER * (load - 1.0).max(0.0)).clamp(0.4, 1.0);
    s.supply += (target - s.supply) * (dt / 0.15).min(1.0);
    e.low_s = if s.supply < BROWNOUT_V {
        e.low_s + dt
    } else {
        0.0
    };
    if e.low_s > BROWNOUT_S {
        damage.brownout(s, t);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use glam::DVec3;

    fn cfg() -> Electrical {
        Electrical {
            motor_full_a: 30.0,
            motor_max_a: Some(40.0),
            esc_cont_a: Some(20.0),
            esc_burst_a: Some(35.0),
            battery_max_a: 200.0,
            avionics_a: 0.5,
        }
    }

    fn body(frac: f64) -> BodyState {
        let mut s = BodyState::at_rest(DVec3::ZERO, 0.0);
        for w in s.motor_w.iter_mut().take(4) {
            *w = 1000.0 * frac;
        }
        s
    }

    #[test]
    fn esc_overheats_at_full_throttle_but_not_at_hover() {
        let c = cfg();
        // 호버(회전수 60% → 6.5A): 아무리 오래 돌아도 식은 채
        let (mut e, mut s, mut d) = (ElecState::default(), body(0.6), Damage::default());
        for k in 0..60_000 {
            step(
                &mut e,
                &c,
                &mut s,
                &mut d,
                4,
                1000.0,
                true,
                k as f64 * 0.001,
                0.001,
            );
        }
        assert!(d.events.is_empty() && e.hottest(4) < 0.01);
        // 풀스로틀(30A, 연속 20A의 1.5배): 10~20초 안에 변속기가 타서 모터가 멈춘다
        let (mut e, mut s, mut d) = (ElecState::default(), body(1.0), Damage::default());
        let mut burnt_at = None;
        for k in 0..30_000 {
            step(
                &mut e,
                &c,
                &mut s,
                &mut d,
                4,
                1000.0,
                true,
                k as f64 * 0.001,
                0.001,
            );
            if burnt_at.is_none() && !d.events.is_empty() {
                burnt_at = Some(k as f64 * 0.001);
            }
        }
        let t = burnt_at.expect("변속기가 타야 함");
        assert!(t > 8.0 && t < 20.0, "{t}");
        assert_eq!(d.events[0].what, ObstacleKind::Esc);
        assert!(s.prop_health[0] < 0.5);
    }

    #[test]
    fn weak_battery_sags_and_browns_out() {
        let mut c = cfg();
        c.esc_cont_a = None;
        c.esc_burst_a = None;
        c.motor_max_a = None;
        // 정격 안: 전압이 조금만 떨어진다
        let (mut e, mut s, mut d) = (ElecState::default(), body(0.6), Damage::default());
        for k in 0..2000 {
            step(
                &mut e,
                &c,
                &mut s,
                &mut d,
                4,
                1000.0,
                true,
                k as f64 * 0.001,
                0.001,
            );
        }
        assert!(s.supply > 0.95, "{}", s.supply);
        // 배터리 한계 40A에 풀스로틀 120A: 전압이 무너져 비행제어기가 꺼진다
        c.battery_max_a = 40.0;
        let (mut e, mut s, mut d) = (ElecState::default(), body(1.0), Damage::default());
        for k in 0..3000 {
            step(
                &mut e,
                &c,
                &mut s,
                &mut d,
                4,
                1000.0,
                true,
                k as f64 * 0.001,
                0.001,
            );
        }
        assert!(s.crashed);
        assert_eq!(d.events.last().unwrap().what, ObstacleKind::Brownout);
    }
}
