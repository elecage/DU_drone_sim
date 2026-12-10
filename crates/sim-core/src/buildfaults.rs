//! 조립 작업대에서 남긴 결함(조립 실수)이 비행에 주는 영향.
//! - 비행제어기 방향 틀림(fc_yaw): 제어기가 생각하는 모터 자리와 실제 모터가 어긋나 이륙하자마자 뒤집힌다
//! - 프롭 방향 틀림·모터 역회전: 그 로터가 힘을 거의 못 낸다 → 이륙 순간 뒤집힘
//! - 냉납: 진동에 접촉이 끊겼다 붙었다 → 모터가 순간순간 멈춘다
//! - 브릿지(합선)·패드 들뜸: 전원을 넣으면(시동) 그 채널 변속기가 탐 / 처음부터 죽은 채널
//! - 극성 반대·수신기 TX/RX: 시동이 걸리지 않는다(탔거나 조종 신호 없음)
//! - 긴 모터 나사: 권선에 닿아 비행 중 모터가 탐
//! - 볼트 풀림·나사산 뭉개짐: 진동(자세 흔들림)이 커진다
//! - 변속기 신호선을 비행제어기 출력(M1~)에 엇갈려 꽂음(motor_map): 제어기 명령이 다른 모터로 가서 이륙하자마자 뒤집힌다
//! - 모터 회전 방향과 나사 방향이 다른 모터(prop_nut): 돌수록 프롭 너트가 풀려 프롭이 헛돈다
//! - 방제기 접이식 암 잠금 덜 됨: 그 암이 처져 힘이 비스듬히(힘 부족)·흔들림
//! - 방제기 살포 계통(펌프 거꾸로·호스 새는 곳·노즐 빠짐): 비행이 아니라 살포량·살포폭이 준다([`spray_with_faults`])

use serde::{Deserialize, Serialize};

use crate::damage::{Damage, ObstacleKind};
use crate::physics::{BodyState, MAX_MOTORS};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Fault {
    LooseBolt {
        #[serde(default)]
        motor: Option<usize>,
    },
    Stripped {},
    LongScrew {
        motor: usize,
    },
    ColdJoint {
        motor: usize,
    },
    Bridge {
        motor: usize,
    },
    PadLift {
        motor: usize,
    },
    Polarity {},
    FcYaw {
        deg: f64,
    },
    RxSwap {},
    PropWrong {
        motor: usize,
    },
    MotorDir {
        motor: usize,
    },
    /// 정비: 이가 빠지거나 금 간 프롭(힘이 조금 줄고 불균형 진동)
    PropChip {
        motor: usize,
    },
    /// 정비: 닳은 모터 베어링(진동·소음)
    Bearing {
        motor: usize,
    },
    /// 비행제어기 출력 j(M{j+1})에 꽂힌 변속기 = 실제 모터 map[j]
    MotorMap {
        map: Vec<usize>,
    },
    /// 회전 방향과 나사 방향이 다른 모터(셀프 타이트닝 너트가 돌수록 풀린다)
    PropNut {
        motor: usize,
    },
    /// 비행제어기를 방진 고무·받침 없이 단단히 고정: 모터 진동이 자이로에 그대로 들어간다
    NoDamper {},
    /// 방제기: 접이식 암을 펴고 잠금 슬리브를 끝까지 돌리지 않았다(비행 중 암이 처진다)
    ArmUnlocked {
        motor: usize,
    },
    /// 방제기: 펌프 입구·출구를 반대로 이었다(약이 거의 나오지 않는다)
    PumpReversed {},
    /// 방제기: 호스 클램프를 덜 조였다(새어 살포량이 준다)
    HoseLeak {},
    /// 방제기: 노즐을 덜 달았다(살포폭이 줄고 줄무늬가 생긴다)
    NozzleMissing {
        missing: usize,
        total: usize,
    },
}

/// 살포 계통 결함을 살포 장치 제원에 반영한다(방제 과정에서 살포 장치를 달 때)
pub fn spray_with_faults(
    mut cfg: crate::spray::SprayConfig,
    faults: &[Fault],
) -> crate::spray::SprayConfig {
    for f in faults {
        match *f {
            // 거꾸로 단 펌프는 거의 빨아올리지 못한다
            Fault::PumpReversed {} => cfg.max_flow_lpm *= 0.05,
            // 새는 호스: 압력이 빠져 노즐로 가는 양이 준다
            Fault::HoseLeak {} => cfg.max_flow_lpm *= 0.7,
            Fault::NozzleMissing { missing, total } if total > 0 => {
                let k = 1.0 - (missing.min(total) as f64 / total as f64);
                cfg.swath_m *= k.max(0.2);
                cfg.max_flow_lpm *= k.max(0.2);
            }
            _ => {}
        }
    }
    cfg
}

/// 비행 중 결함 상태
#[derive(Debug, Clone, Default)]
pub struct FaultRun {
    faults: Vec<Fault>,
    /// 냉납 모터: 다음 끊김까지·끊긴 채 남은 시간(s)
    cold_next: [f64; MAX_MOTORS],
    cold_left: [f64; MAX_MOTORS],
    /// 긴 나사 모터: 돌아간 시간(s)
    screw_s: [f64; MAX_MOTORS],
    /// 나사 방향이 틀린 모터: 돌아간 시간(s) — 너트가 풀려 가는 정도
    nut_s: [f64; MAX_MOTORS],
    rng: u64,
    noise: [f64; 3],
}

impl FaultRun {
    pub fn new(faults: Vec<Fault>) -> Self {
        let mut r = Self {
            faults,
            rng: 0x9E37_79B9_7F4A_7C15,
            ..Default::default()
        };
        for i in 0..MAX_MOTORS {
            r.cold_next[i] = 4.0 + 3.0 * i as f64;
        }
        r
    }

    pub fn is_empty(&self) -> bool {
        self.faults.is_empty()
    }

    /// 시동이 걸리지 않는 까닭(없으면 None)
    pub fn arm_block(&self) -> Option<&'static str> {
        if self.faults.iter().any(|f| matches!(f, Fault::Polarity {})) {
            return Some("배터리를 꽂는 순간 연기 — 극성이 반대라 변속기·비행제어기가 탔습니다");
        }
        if self.faults.iter().any(|f| matches!(f, Fault::RxSwap {})) {
            return Some(
                "수신기 신호가 없습니다 — TX·RX를 같은 것끼리 이어 조종 신호가 들어가지 않습니다",
            );
        }
        None
    }

    /// 비행제어기 방향이 틀린 만큼 모터 번호가 밀린다(제어기가 보는 모터 i = 실제 모터 i + k)
    pub fn motor_shift(&self, n: usize) -> usize {
        self.faults
            .iter()
            .find_map(|f| match f {
                Fault::FcYaw { deg } => {
                    Some(((deg.rem_euclid(360.0) / (360.0 / n as f64)).round() as usize) % n)
                }
                _ => None,
            })
            .unwrap_or(0)
    }

    /// 로터마다 낼 수 있는 힘의 비율(프롭 방향·모터 역회전이면 거의 못 냄)
    pub fn rotor_eff(&self, i: usize) -> f64 {
        if self.faults.iter().any(
            |f| matches!(f, Fault::PropWrong { motor } | Fault::MotorDir { motor } if *motor == i),
        ) {
            0.15
        } else if self
            .faults
            .iter()
            .any(|f| matches!(f, Fault::ArmUnlocked { motor } if *motor == i))
        {
            // 처진 암: 힘이 비스듬히 나가 위로 미는 힘이 준다
            0.8
        } else if self
            .faults
            .iter()
            .any(|f| matches!(f, Fault::PropChip { motor } if *motor == i))
        {
            0.88
        } else {
            1.0
        }
    }

    /// 시동을 거는 순간: 합선 채널은 변속기가 타고, 들뜬 패드 채널은 처음부터 죽어 있다
    pub fn on_arm(&self, s: &mut BodyState, damage: &mut Damage, t: f64) {
        for f in &self.faults {
            if let Fault::Bridge { motor } | Fault::PadLift { motor } = f {
                damage.motor_stop(s, t, *motor, ObstacleKind::Esc);
            }
        }
    }

    fn rand(&mut self) -> f64 {
        self.rng ^= self.rng << 13;
        self.rng ^= self.rng >> 7;
        self.rng ^= self.rng << 17;
        (self.rng >> 11) as f64 / (1u64 << 53) as f64
    }

    /// 모터 명령을 결함대로 바꾸고(밀림·냉납 끊김), 진동을 더하고, 긴 나사 모터를 태운다
    pub fn apply(
        &mut self,
        w_cmd: &mut [f64],
        s: &mut BodyState,
        damage: &mut Damage,
        armed: bool,
        t: f64,
        dt: f64,
    ) {
        let n = w_cmd.len();
        let k = self.motor_shift(n);
        if k != 0 {
            let src: Vec<f64> = w_cmd.to_vec();
            for j in 0..n {
                w_cmd[j] = src[(j + k) % n];
            }
        }
        // 신호선을 엇갈려 꽂음: 출력 j 의 명령이 실제 모터 map[j] 로 간다
        if let Some(map) = self.faults.iter().find_map(|f| match f {
            Fault::MotorMap { map } if map.len() == n => Some(map.clone()),
            _ => None,
        }) {
            let src: Vec<f64> = w_cmd.to_vec();
            for (j, &m) in map.iter().enumerate() {
                if m < n {
                    w_cmd[m] = src[j];
                }
            }
        }
        if !armed {
            return;
        }
        let faults = self.faults.clone();
        let mut loose: f64 = 0.0;
        for f in &faults {
            match *f {
                Fault::ColdJoint { motor } if motor < n => {
                    if self.cold_left[motor] > 0.0 {
                        self.cold_left[motor] -= dt;
                        w_cmd[motor] = 0.0;
                    } else {
                        self.cold_next[motor] -= dt;
                        if self.cold_next[motor] <= 0.0 {
                            self.cold_left[motor] = 0.15 + 0.35 * self.rand();
                            self.cold_next[motor] = 3.0 + 12.0 * self.rand();
                        }
                    }
                }
                Fault::LongScrew { motor } if motor < n => {
                    if s.motor_w[motor] > 50.0 {
                        self.screw_s[motor] += dt;
                    }
                    if self.screw_s[motor] > 25.0 {
                        damage.motor_stop(s, t, motor, ObstacleKind::MotorBurn);
                    }
                }
                Fault::PropNut { motor } if motor < n => {
                    if s.motor_w[motor] > 50.0 {
                        self.nut_s[motor] += dt;
                    }
                    // 12초쯤부터 너트가 풀려 프롭이 축에서 헛돈다(힘이 크게 준다)
                    if self.nut_s[motor] > 12.0 {
                        w_cmd[motor] *= 0.35;
                        loose += 0.8;
                    }
                }
                Fault::LooseBolt { .. } | Fault::Stripped {} => loose += 1.0,
                // 방진 없음: 돌기만 해도 진동이 자이로로(풀린 볼트보다 크다)
                Fault::NoDamper {} => loose += 1.6,
                // 잠기지 않은 접이식 암: 흔들린다
                Fault::ArmUnlocked { motor } if motor < n => loose += 1.2,
                // 불균형 프롭·닳은 베어링도 진동(돌고 있을 때)
                Fault::PropChip { motor } | Fault::Bearing { motor }
                    if motor < n && s.motor_w[motor] > 50.0 =>
                {
                    loose += 0.7
                }
                _ => {}
            }
        }
        if loose > 0.0 && !s.on_ground {
            // 풀린 볼트의 진동: 자세 각속도에 흔들림(저역 통과 잡음), 결함이 많을수록 크다
            for a in 0..3 {
                let r = self.rand() * 2.0 - 1.0;
                self.noise[a] += (r * 6.0 * loose.min(3.0) - self.noise[a]) * (dt / 0.05).min(1.0);
            }
            s.angular_velocity.x += self.noise[0] * dt;
            s.angular_velocity.y += self.noise[1] * dt;
            s.angular_velocity.z += self.noise[2] * 0.3 * dt;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_damper_parses_and_shakes() {
        let f: Vec<Fault> = serde_json::from_str(r#"[{"kind":"no_damper"}]"#).unwrap();
        assert_eq!(f, vec![Fault::NoDamper {}]);
    }

    #[test]
    fn spray_faults_cut_flow_and_swath() {
        let f: Vec<Fault> = serde_json::from_str(
            r#"[{"kind":"pump_reversed"},{"kind":"nozzle_missing","missing":1,"total":4},{"kind":"arm_unlocked","motor":2}]"#,
        )
        .unwrap();
        let cfg: crate::spray::SprayConfig = serde_json::from_str(
            r#"{"tank_l":16,"max_flow_lpm":5,"swath_m":5,"ref_height_m":2.5}"#,
        )
        .unwrap();
        let c = spray_with_faults(cfg, &f);
        assert!(c.max_flow_lpm < 0.3);
        assert!((c.swath_m - 3.75).abs() < 1e-9);
        assert!((FaultRun::new(f).rotor_eff(2) - 0.8).abs() < 1e-9);
    }

    #[test]
    fn motor_map_sends_outputs_to_other_motors() {
        let f: Vec<Fault> = serde_json::from_str(
            r#"[{"kind":"motor_map","map":[1,0,2,3]},{"kind":"prop_nut","motor":3}]"#,
        )
        .unwrap();
        let mut r = FaultRun::new(f);
        let mut s = BodyState::at_rest(glam::DVec3::ZERO, 0.0);
        let mut d = Damage::default();
        let mut w = vec![10.0, 20.0, 30.0, 40.0];
        r.apply(&mut w, &mut s, &mut d, false, 0.0, 0.01);
        assert_eq!(w, vec![20.0, 10.0, 30.0, 40.0]);
    }

    #[test]
    fn parses_the_web_fault_list() {
        let v: Vec<Fault> = serde_json::from_str(
            r#"[{"kind":"loose_bolt","where":"프레임 조립"},{"kind":"cold_joint","motor":2},{"kind":"fc_yaw","deg":90},{"kind":"rx_swap"}]"#,
        )
        .unwrap();
        assert_eq!(v.len(), 4);
        let r = FaultRun::new(v);
        assert_eq!(r.motor_shift(4), 1);
        assert!(r.arm_block().is_some());
    }
}
