//! 실제 비행 궤적과 기준 경로 비교.
//! 학생은 자기 속도로 날기 때문에 시간이 아니라 공간으로 맞춘다: 각 표본을 기준 경로의 가장 가까운 점에 붙이고,
//! 진행 순서가 뒤로 돌아가지 않도록 앞쪽 구간에서만 찾는다.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::course::{Course, RefPoint};
use crate::record::STRIDE;
use crate::rules::Tolerances;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ManeuverStats {
    pub maneuver: String,
    pub samples: usize,
    pub mean_h_m: f64,
    pub max_h_m: f64,
    pub mean_v_m: f64,
    pub max_v_m: f64,
    /// 허용 범위(수평 1m, 고도 ±0.5m) 안에 있던 비율
    pub within_ratio: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Comparison {
    pub airborne_samples: usize,
    /// 기준 경로 진행률(마지막으로 따라간 지점 / 전체)
    pub progress: f64,
    pub maneuvers: Vec<ManeuverStats>,
    /// 표본별 [기준 경로 점 번호(공중이 아니면 -1), 수평 편차, 고도 편차] (그래프·색칠용). 크기가 커서 JSON에는 넣지 않는다.
    #[serde(skip)]
    pub per_sample: Vec<[f32; 3]>,
}

/// 앞으로 건너뛴 경로 길이(m)의 제곱당 비용. 정지비행·기수 회전 구간은 길이가 0이라 자유롭게 넘어간다.
const JUMP_COST: f64 = 0.05;

/// `log`: record.rs 형식(f32 평면 배열). `ref_dt`: 기준 경로 점 간격(s)
pub fn compare(course: &Course, log: &[f32], tol: &Tolerances, ref_dt: f64) -> Comparison {
    let path: Vec<RefPoint> = course.polyline(ref_dt);
    let n = log.len() / STRIDE;
    let mut out = Comparison::default();
    let mut acc: BTreeMap<usize, (String, Vec<(f64, f64)>)> = BTreeMap::new();
    let mut max_idx = 0usize;
    // 경로 누적 길이(3차원)
    let mut arc = Vec::with_capacity(path.len());
    let mut sum = 0.0;
    for (j, p) in path.iter().enumerate() {
        if j > 0 {
            let q = &path[j - 1].pos;
            sum +=
                ((p.pos[0] - q[0]).powi(2) + (p.pos[1] - q[1]).powi(2) + (p.pos[2] - q[2]).powi(2))
                    .sqrt();
        }
        arc.push(sum);
    }

    for i in 0..n {
        let r = &log[i * STRIDE..(i + 1) * STRIDE];
        let (x, y, z) = (r[1] as f64, r[2] as f64, r[8] as f64);
        if z < 0.3 {
            out.per_sample.push([-1.0, 0.0, 0.0]);
            continue;
        }
        out.airborne_samples += 1;
        // 탐색 범위: 현재 위치 조금 뒤부터 끝까지(처음에는 경로 시작부터).
        // 같은 자리를 두 번 지나는 구간(왕복 비행, 같은 지점 정지비행)이 있어 앞쪽으로 건너뛴 길이만큼 비용을 더한다.
        // 뒤로는 지금까지 가장 멀리 간 지점에서 2초까지만 허용(조금씩 계속 뒤로 미끄러지지 않게)
        let k = max_idx;
        let lo = k.saturating_sub((2.0 / ref_dt) as usize);
        let hi = path.len();
        let mut best = (f64::INFINITY, lo);
        for (j, p) in path.iter().enumerate().take(hi).skip(lo) {
            if p.pos[2] < 0.3 {
                continue;
            }
            // 고도 차이도 함께 본다(삼각비행 상승·하강을 수평 구간과 구별)
            let ahead = (arc[j] - arc[k]).max(0.0);
            let d = (p.pos[0] - x).powi(2)
                + (p.pos[1] - y).powi(2)
                + 0.5 * (p.pos[2] - z).powi(2)
                + JUMP_COST * ahead * ahead;
            if d < best.0 {
                best = (d, j);
            }
        }
        if !best.0.is_finite() {
            out.per_sample.push([-1.0, 0.0, 0.0]);
            continue;
        }
        let j = best.1;
        max_idx = max_idx.max(j);
        let p = &path[j];
        let dh = ((p.pos[0] - x).powi(2) + (p.pos[1] - y).powi(2)).sqrt();
        let dv = (p.pos[2] - z).abs();
        out.per_sample.push([j as f32, dh as f32, dv as f32]);
        let seg = &course.segments[p.segment];
        if seg.scored {
            let order = course
                .segments
                .iter()
                .position(|s| s.maneuver == seg.maneuver)
                .unwrap_or(0);
            acc.entry(order)
                .or_insert_with(|| (seg.maneuver.clone(), vec![]))
                .1
                .push((dh, dv));
        }
    }

    out.progress = if path.is_empty() {
        0.0
    } else {
        max_idx as f64 / (path.len() - 1) as f64
    };
    for (_, (maneuver, v)) in acc {
        let m = v.len() as f64;
        let within = v
            .iter()
            .filter(|(h, z)| *h <= tol.position_radius_m && *z <= tol.altitude_band_m)
            .count();
        out.maneuvers.push(ManeuverStats {
            maneuver,
            samples: v.len(),
            mean_h_m: v.iter().map(|a| a.0).sum::<f64>() / m,
            max_h_m: v.iter().map(|a| a.0).fold(0.0, f64::max),
            mean_v_m: v.iter().map(|a| a.1).sum::<f64>() / m,
            max_v_m: v.iter().map(|a| a.1).fold(0.0, f64::max),
            within_ratio: within as f64 / m,
        });
    }
    out
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::airframe::test_airframe;
    use crate::course::{exam_course, CourseOptions};
    use crate::pilot::DemoPilot;
    use crate::record::{Recorder, DEFAULT_SAMPLE_HZ};
    use crate::rules::test_rules;
    use crate::sim::{Sim, DT};

    pub(crate) fn demo_log(offset_x: f64) -> (Course, Vec<f32>) {
        let rules = test_rules();
        let course = exam_course(&rules, CourseOptions::default());
        let mut sim = Sim::new(test_airframe(), rules.point("H").unwrap(), 0.0);
        let mut pilot = DemoPilot::new(course.clone());
        let mut rec = Recorder::new(DEFAULT_SAMPLE_HZ);
        while !pilot.finished() {
            let k = pilot.step(&sim, DT);
            sim.set_sticks(k);
            sim.step();
            rec.on_step(&sim);
        }
        let mut data = rec.data;
        for row in data.chunks_mut(STRIDE) {
            row[1] += offset_x as f32;
        }
        (course, data)
    }

    #[test]
    fn demo_flight_matches_reference() {
        let rules = test_rules();
        let (course, log) = demo_log(0.0);
        let c = compare(&course, &log, &rules.tolerances, 0.1);
        assert!(c.progress > 0.97, "진행률 {}", c.progress);
        assert!(
            c.maneuvers.len() >= 6,
            "{:?}",
            c.maneuvers.iter().map(|m| &m.maneuver).collect::<Vec<_>>()
        );
        for m in &c.maneuvers {
            assert!(
                m.within_ratio > 0.95,
                "{} 허용 범위 비율 {}",
                m.maneuver,
                m.within_ratio
            );
        }
    }

    #[test]
    fn shifted_flight_is_detected() {
        let rules = test_rules();
        let (course, log) = demo_log(1.5);
        let c = compare(&course, &log, &rules.tolerances, 0.1);
        let hover = c.maneuvers.iter().find(|m| m.maneuver == "hover").unwrap();
        assert!(
            hover.mean_h_m > 1.2,
            "1.5m 밀린 비행: 평균 수평 편차 {}",
            hover.mean_h_m
        );
        assert!(hover.within_ratio < 0.2);
    }
}
