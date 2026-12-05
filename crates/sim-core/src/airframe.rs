use serde::{Deserialize, Serialize};

/// 기체 제원과 비행제어기 설정. `web/public/airframes/*.json`에서 읽는다.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AirframeConfig {
    /// 표시 이름
    pub name: String,
    /// 임시값 여부. 학교 실측 제원으로 바꾸기 전까지 true.
    pub provisional: bool,
    /// 이륙 중량(kg). 1종은 최대이륙중량 25kg 초과.
    pub mass_kg: f64,
    /// 모터 수(4, 6, 8). X 배치로 균등 분포한다고 가정.
    pub motor_count: u32,
    /// 기체 중심에서 모터 축까지 거리(m)
    pub arm_length_m: f64,
    /// 모터 1개 최대 추력(N)
    pub max_thrust_per_motor_n: f64,
    /// 모터 추력 응답 1차 지연 시정수(s)
    pub motor_time_constant_s: f64,
    /// 반토크 계수: 추력 1N당 요 토크(N·m)
    pub yaw_torque_per_thrust_m: f64,
    /// 관성 모멘트 [Ixx, Iyy, Izz] (kg·m²)
    pub inertia_kg_m2: [f64; 3],
    /// 선형 항력 계수 [x, y, z] (N/(m/s)), 기체 좌표계
    pub linear_drag: [f64; 3],
    /// 착륙장치 높이(m). 스키드 기준 고도 = 기체 중심 고도 - 이 값.
    pub skid_height_m: f64,
    pub limits: Limits,
    pub gains: Gains,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Limits {
    /// 스틱 최대 입력 시 기울기(도)
    pub max_tilt_deg: f64,
    /// 스로틀 최대 입력 시 상승·하강 속도(m/s)
    pub max_climb_mps: f64,
    pub max_descent_mps: f64,
    /// 러더 최대 입력 시 요 각속도(도/s)
    pub max_yaw_rate_dps: f64,
    /// GPS 모드 최대 수평 속도(m/s)
    pub max_horizontal_mps: f64,
}

/// 캐스케이드 제어기 이득. 실기체 비행 감각에 맞춰 교수 검증 단계에서 조정한다.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Gains {
    /// 자세 각도 오차 → 목표 각속도 (1/s)
    pub angle_p: f64,
    /// 각속도 오차 → 각가속도 (1/s)
    pub rate_p: f64,
    /// 수직 속도 오차 → 수직 가속도 (1/s)
    pub climb_p: f64,
    pub climb_i: f64,
    /// GPS 모드: 수평 속도 오차 → 기울기 (rad per m/s)
    pub velocity_p: f64,
}

impl AirframeConfig {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }

    pub fn max_total_thrust_n(&self) -> f64 {
        self.max_thrust_per_motor_n * self.motor_count as f64
    }

    /// 추력 대 중량비. 2 미만이면 경고 대상.
    pub fn thrust_to_weight(&self) -> f64 {
        self.max_total_thrust_n() / (self.mass_kg * crate::physics::GRAVITY)
    }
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
    #[test]
    fn default_airframe_is_class1_and_can_fly() {
        let a = super::test_airframe();
        assert!(a.mass_kg > 25.0, "1종은 25kg 초과");
        assert!(a.thrust_to_weight() > 1.6);
    }
}
