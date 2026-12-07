//! 규정팩: 시험 코스 좌표와 허용오차. 표준서가 개정되면 JSON만 새 버전으로 등록한다(요구사항 D10).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RulesPack {
    pub id: String,
    pub version: String,
    pub title: String,
    pub source: String,
    pub status: String,
    #[serde(default)]
    pub notes: Vec<String>,
    pub course: Course,
    pub tolerances: Tolerances,
    pub maneuvers: Vec<Maneuver>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Course {
    pub verified: bool,
    pub field_m: [f64; 2],
    pub points: BTreeMap<String, Point>,
    pub landing_pad_m: f64,
    pub examiner_offset_from_p_m: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Point {
    pub xy: [f64; 2],
    pub label: String,
    #[serde(default)]
    pub verified: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tolerances {
    pub base_altitude_skid_m: [f64; 2],
    pub altitude_band_m: f64,
    pub position_radius_m: f64,
    pub path_lateral_m: f64,
    pub e_point_longitudinal_m: f64,
    pub hover_min_s: f64,
    pub e_point_hover_s: [f64; 2],
    pub circle_radius_m: f64,
    pub triangle_rise_m: f64,
    pub emergency_climb_m: f64,
    pub emergency_speed_factor: f64,
    pub emergency_pause_altitude_m: f64,
    pub landing_corrections_max: u32,
    /// 기수 방향 허용오차(±도)
    #[serde(default = "default_heading_tol")]
    pub heading_tolerance_deg: f64,
    /// 이 속도(m/s)보다 느리면 이동 중 멈춘 것으로 본다
    #[serde(default = "default_stop_speed")]
    pub stop_speed_mps: f64,
    /// 이동 중 이보다 오래(s) 느려지면 머뭇거림
    #[serde(default = "default_hesitation_min")]
    pub hesitation_min_s: f64,
    /// 이보다 오래(s) 멈추면 머뭇거림이 아니라 멈춤
    #[serde(default = "default_stop_fault")]
    pub stop_fault_s: f64,
}

fn default_heading_tol() -> f64 {
    15.0
}
fn default_stop_speed() -> f64 {
    0.3
}
fn default_hesitation_min() -> f64 {
    0.5
}
fn default_stop_fault() -> f64 {
    3.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Maneuver {
    pub id: String,
    pub name: String,
    /// "any" 또는 "atti"(자세모드 필수)
    pub mode: String,
}

impl RulesPack {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }

    pub fn point(&self, name: &str) -> Option<[f64; 2]> {
        self.course.points.get(name).map(|p| p.xy)
    }
}

#[cfg(test)]
pub(crate) fn test_rules() -> RulesPack {
    RulesPack::from_json(include_str!("../../../rules/ts-1jong.json")).expect("규정팩 파싱")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_pack_matches_standard() {
        let r = test_rules();
        let t = &r.tolerances;
        assert_eq!(t.base_altitude_skid_m, [3.0, 5.0]);
        assert_eq!(t.altitude_band_m, 0.5);
        assert_eq!(t.position_radius_m, 1.0);
        assert_eq!(t.hover_min_s, 5.0);
        let a = r.point("A").unwrap();
        let e = r.point("E").unwrap();
        assert_eq!(e[1] - a[1], 40.0, "A→E 40m");
        let c = r.point("C").unwrap();
        assert_eq!(c[1] - a[1], t.circle_radius_m, "원주 반경 7.5m");
        assert!(r
            .maneuvers
            .iter()
            .any(|m| m.id == "normal_landing" && m.mode == "atti"));
    }

    /// DB에 등록하는 규정팩 사본(마이그레이션)이 저장소 원본과 같아야 한다.
    #[test]
    fn migration_seed_matches_rules_file() {
        let sql = include_str!("../../../supabase/migrations/0008_rules_draft3.sql");
        let start = sql.find("$json$").expect("시작 표시") + "$json$".len();
        let end = start + sql[start..].find("$json$").expect("끝 표시");
        let seeded: serde_json::Value = serde_json::from_str(&sql[start..end]).unwrap();
        let file: serde_json::Value =
            serde_json::from_str(include_str!("../../../rules/ts-1jong.json")).unwrap();
        assert_eq!(
            seeded, file,
            "규정팩을 고쳤으면 마이그레이션 사본도 새 버전으로 추가할 것"
        );
    }
}
