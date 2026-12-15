use serde::{Deserialize, Serialize};

use crate::physics::GRAVITY;

/// 기체 제원과 비행제어기 설정. `web/public/airframes/*.json`에서 읽는다.
/// 학교 주력 기체 제원(D8)을 받으면 새 JSON만 추가한다.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AirframeConfig {
    /// 표시 이름
    pub name: String,
    /// 임시값 여부. 학교 실측 제원으로 바꾸기 전까지 true.
    pub provisional: bool,
    /// 이륙 중량(kg, 약제 포함). 1종은 최대이륙중량 25kg 초과.
    pub mass_kg: f64,
    /// 관성 모멘트 [Ixx, Iyy, Izz] (kg·m²), 기체 좌표계(x 오른쪽, y 전방, z 위)
    pub inertia_kg_m2: [f64; 3],
    /// 착륙장치 높이(m): 기체 원점(질량 중심)에서 스키드 바닥까지
    pub skid_height_m: f64,
    /// 로터면 높이(m): 질량 중심 기준
    pub rotor_height_m: f64,
    pub rotors: Rotors,
    pub aero: Aero,
    pub limits: Limits,
    pub gains: Gains,
    /// 살포 장치(방제 교육). 없으면 살포 기능을 쓰지 않는다
    #[serde(default)]
    pub spray: Option<crate::spray::SprayConfig>,
    /// 전기 계통(드론 조립 기체): 있으면 변속기·모터 과열, 배터리 전압 강하를 따진다
    #[serde(default)]
    pub electrical: Option<Electrical>,
    /// 조립 작업대에서 남긴 결함(조립 실수): 시험 비행에서 드러난다
    #[serde(default)]
    pub faults: Vec<crate::buildfaults::Fault>,
}

/// 조립 기체의 전기 한계(부품 사양에서). 전류는 모터 하나 기준(A)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Electrical {
    /// 풀스로틀 모터 전류
    pub motor_full_a: f64,
    /// 모터 최대(정격) 전류
    #[serde(default)]
    pub motor_max_a: Option<f64>,
    /// 변속기 연속·순간 한계(채널 하나)
    #[serde(default)]
    pub esc_cont_a: Option<f64>,
    #[serde(default)]
    pub esc_burst_a: Option<f64>,
    /// 배터리가 계속 낼 수 있는 전체 전류(용량 × C)
    pub battery_max_a: f64,
    /// 전자 장비 전류
    #[serde(default)]
    pub avionics_a: f64,
}

/// 모터·프로펠러. 모터는 X형으로 균등 배치되고 회전 방향이 번갈아 바뀐다고 가정한다.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rotors {
    pub count: u32,
    /// 질량 중심에서 모터 축까지 거리(m)
    pub arm_length_m: f64,
    /// 프로펠러 지름(m)
    pub prop_diameter_m: f64,
    /// 프로펠러 날개 수
    pub blades: u32,
    /// 1번 모터의 방위각(도, 전방 기준 시계 방향). 헥사 X형은 30.
    pub first_motor_azimuth_deg: f64,
    /// 1번 모터가 위에서 볼 때 시계 방향(CW)으로 도는지
    pub first_motor_cw: bool,
    /// 모터 1개 최대 추력(N)
    pub max_thrust_n: f64,
    /// 최대 회전수(rpm). 추력 = kT·ω² 에서 kT를 정한다.
    pub max_rpm: f64,
    /// 시동 후 공회전 회전수(rpm)
    pub idle_rpm: f64,
    /// 회전수 응답 시정수(s): 가속, 감속(큰 프로펠러는 감속이 더 느리다)
    pub spin_up_tau_s: f64,
    pub spin_down_tau_s: f64,
    /// 반토크 계수: 추력 1N당 요 토크(N·m)
    pub torque_per_thrust_m: f64,
    /// 모터 기울임(도). 대형 기체는 요 조종력을 높이려 모터를 회전 방향 쪽으로 살짝 기울인다.
    #[serde(default)]
    pub motor_cant_deg: f64,
}

/// 공력 계수
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Aero {
    /// 항력 면적 Cd·A [x, y, z] (m²), 기체 좌표계. 2차 항력 = ½ρ·CdA·v²
    pub drag_area_m2: [f64; 3],
    /// 로터 항력(블레이드 플래핑·유도 항력) 계수(s/m): F = -k·ΣT·v_수평
    pub rotor_drag_coeff: f64,
    /// 회전 감쇠 계수(N·m·s/rad)
    pub angular_damping: [f64; 3],
    /// 지면 효과 적용 여부
    pub ground_effect: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Limits {
    /// 자세모드에서 스틱 끝까지 밀었을 때 기울기(도)
    pub max_tilt_deg: f64,
    /// 스로틀 최대 입력 시 상승·하강 속도(m/s)
    pub max_climb_mps: f64,
    pub max_descent_mps: f64,
    /// 러더 최대 입력 시 요 각속도(도/s)
    pub max_yaw_rate_dps: f64,
    /// 롤·피치 최대 각속도(도/s)
    pub max_tilt_rate_dps: f64,
    /// GPS 모드 최대 수평 속도(m/s)와 가감속 한계(m/s²)
    pub max_horizontal_mps: f64,
    pub max_horizontal_accel_mps2: f64,
    /// 아크로 모드에서 스틱 끝까지 밀었을 때 롤·피치 각속도(도/s)
    #[serde(default = "default_acro_rate")]
    pub acro_rate_dps: f64,
    /// 앵글(자세) 모드 스로틀이 곧 추력인지(FPV 기체: 아래 끝 = 추력 0, 약 1/3 지점 = 제자리 비행 추력, 고도 유지 없음).
    /// 아니면 스로틀 = 상승·하강 속도, 가운데 = 고도 유지(방제기·촬영기 자세모드)
    #[serde(default)]
    pub angle_raw_throttle: bool,
}

fn default_acro_rate() -> f64 {
    400.0
}

/// 비행제어기 이득. 실기체 비행 감각에 맞춰 교관 검증 단계에서 조정한다.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Gains {
    /// 자세 각도 오차 → 목표 각속도 (1/s)
    pub angle_p: f64,
    /// 각속도 오차 → 각가속도 (1/s), 적분(1/s²)
    pub rate_p: f64,
    pub rate_i: f64,
    /// 수직 속도 오차 → 수직 가속도 (1/s), 적분(1/s²)
    pub climb_p: f64,
    pub climb_i: f64,
    /// GPS 모드: 수평 속도 오차 → 가속도(1/s), 위치 유지 오차 → 속도(1/s)
    pub velocity_p: f64,
    pub position_p: f64,
}

impl AirframeConfig {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }

    pub fn max_total_thrust_n(&self) -> f64 {
        self.rotors.max_thrust_n * self.rotors.count as f64
    }

    /// 추력 대 중량비
    pub fn thrust_to_weight(&self) -> f64 {
        self.max_total_thrust_n() / (self.mass_kg * GRAVITY)
    }

    /// 추력 계수 kT (N/(rad/s)²)
    pub fn k_thrust(&self) -> f64 {
        let w = rpm_to_rad(self.rotors.max_rpm);
        self.rotors.max_thrust_n / (w * w)
    }

    /// 추력 1N당 요 토크(N·m): 프로펠러 반토크 + 모터 기울임에 의한 접선 방향 추력
    pub fn yaw_torque_per_thrust(&self) -> f64 {
        let r = &self.rotors;
        r.torque_per_thrust_m + r.motor_cant_deg.to_radians().sin() * r.arm_length_m
    }

    /// 모터 i의 기체 좌표 위치 (x 오른쪽, y 전방)와 요 토크 부호(+1 = 기수를 시계 방향으로 돌림)
    pub fn motor_layout(&self) -> Vec<MotorPos> {
        let r = &self.rotors;
        (0..r.count)
            .map(|i| {
                let az =
                    (r.first_motor_azimuth_deg + 360.0 * i as f64 / r.count as f64).to_radians();
                let cw = if i % 2 == 0 {
                    r.first_motor_cw
                } else {
                    !r.first_motor_cw
                };
                MotorPos {
                    x: r.arm_length_m * az.sin(),
                    y: r.arm_length_m * az.cos(),
                    // 프로펠러가 시계 방향으로 돌면 반작용 토크는 반시계 방향(기수 왼쪽)
                    yaw_sign: if cw { -1.0 } else { 1.0 },
                    cw,
                }
            })
            .collect()
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MotorPos {
    pub x: f64,
    pub y: f64,
    pub yaw_sign: f64,
    pub cw: bool,
}

pub fn rpm_to_rad(rpm: f64) -> f64 {
    rpm * std::f64::consts::PI / 30.0
}

pub fn rad_to_rpm(w: f64) -> f64 {
    w * 30.0 / std::f64::consts::PI
}

#[cfg(test)]
pub(crate) fn test_airframe() -> AirframeConfig {
    AirframeConfig::from_json(include_str!(
        "../../../web/public/airframes/generic-1jong.json"
    ))
    .expect("기본 기체 JSON 파싱")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_airframe_is_class1_and_can_fly() {
        let a = test_airframe();
        assert!(a.mass_kg > 25.0, "1종은 25kg 초과");
        let tw = a.thrust_to_weight();
        assert!(tw > 1.6 && tw < 2.5, "추력 대 중량비 {tw}");
    }

    #[test]
    fn hexa_layout_is_balanced_and_alternates() {
        let a = test_airframe();
        let m = a.motor_layout();
        assert_eq!(m.len(), 6);
        let sx: f64 = m.iter().map(|p| p.x).sum();
        let sy: f64 = m.iter().map(|p| p.y).sum();
        let syaw: f64 = m.iter().map(|p| p.yaw_sign).sum();
        assert!(sx.abs() < 1e-9 && sy.abs() < 1e-9 && syaw.abs() < 1e-9);
        assert!(m[0].x > 0.0 && m[0].y > 0.0, "1번 모터는 오른쪽 앞");
    }

    #[test]
    fn hover_rpm_is_realistic() {
        let a = test_airframe();
        let t = a.mass_kg * GRAVITY / a.rotors.count as f64;
        let rpm = rad_to_rpm((t / a.k_thrust()).sqrt());
        assert!(rpm > 2500.0 && rpm < 4000.0, "호버 회전수 {rpm}");
    }
}
