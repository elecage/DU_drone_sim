use serde::{Deserialize, Serialize};

/// 조종 스틱 입력. 모든 값은 -1.0 ~ 1.0, 중립 0.
/// 모드 1/모드 2 변환은 입력 계층(웹)에서 처리하고, 코어는 기능 이름으로만 받는다.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Sticks {
    /// 스로틀: + 상승, - 하강 (중립이면 고도 유지)
    pub throttle: f64,
    /// 러더: + 기수 오른쪽(시계 방향)
    pub yaw: f64,
    /// 엘리베이터: + 전진
    pub pitch: f64,
    /// 에일러론: + 오른쪽
    pub roll: f64,
}

impl Sticks {
    pub fn clamped(self) -> Self {
        let c = |v: f64| {
            if v.is_finite() {
                v.clamp(-1.0, 1.0)
            } else {
                0.0
            }
        };
        Self {
            throttle: c(self.throttle),
            yaw: c(self.yaw),
            pitch: c(self.pitch),
            roll: c(self.roll),
        }
    }
}

/// 비행 모드.
/// - `Atti`(자세모드): 스틱 = 기울기, 고도만 유지. 위치 유지 없음. 정상접근 및 착륙은 이 모드로 평가.
/// - `Gps`: 스틱 = 수평 속도, 손을 떼면 그 자리에 정지.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum FlightMode {
    #[default]
    Atti,
    Gps,
    /// FPV 아크로(레이트) 모드: 스틱 = 각속도, 놓아도 수평으로 돌아오지 않는다. 스로틀 = 추력(아래 끝 0, 약 1/3 지점 ≈ 제자리)
    Acro,
}
