//! 실기시험 기준 경로. 규정팩의 코스 좌표로 1종 실기 기동 순서를 시간에 따른 목표 위치·기수로 만든다.
//! 데모 비행(자동 조종)과 기준 경로 표시·궤적 비교가 같은 경로를 쓴다.
//!
//! 고도는 모두 스키드 기준(m). 기수는 도 단위, 0 = 전방(E지점), 시계 방향 +.

use serde::{Deserialize, Serialize};

use crate::rules::RulesPack;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct RefPoint {
    pub t: f64,
    /// [x, y, 스키드 고도]
    pub pos: [f64; 3],
    pub vel: [f64; 3],
    pub heading_deg: f64,
    pub yaw_rate_dps: f64,
    /// 소속 구간 번호
    pub segment: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Path {
    /// 제자리(호버링·지상 대기)
    Hold,
    /// 직선 이동(기수 유지)
    Line { from: [f64; 3], to: [f64; 3] },
    /// 원호 이동. 방위각 φ: 중심에서 본 위치 각(0 = +y, 시계 방향 +), 기수는 진행 방향 접선
    Arc {
        center: [f64; 2],
        radius: f64,
        z: f64,
        phi0_deg: f64,
        phi1_deg: f64,
    },
    /// 제자리 기수 전환
    Yaw { from_deg: f64, to_deg: f64 },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Segment {
    /// 규정팩 기동 id (takeoff, hover, straight, ...)
    pub maneuver: String,
    /// 화면에 보여줄 설명
    pub label: String,
    pub t0: f64,
    pub duration: f64,
    pub start: [f64; 3],
    pub start_heading_deg: f64,
    pub path: Path,
    /// 이동 구간의 순항 속도(m/s)
    pub speed: f64,
    /// 이 구간에서 판정에 쓰는 허용오차를 적용할지(호버링·수평 비행)
    pub scored: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Course {
    pub base_alt_m: f64,
    pub segments: Vec<Segment>,
}

/// 데모 기본값
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct CourseOptions {
    /// 기준고도(스키드, m). 표준서 3~5m
    pub base_alt_m: f64,
    /// 수평 순항 속도(m/s)
    pub cruise_mps: f64,
    /// 원주비행 속도(m/s)
    pub circle_mps: f64,
    /// 상승·하강 속도(m/s)
    pub vertical_mps: f64,
    /// 기수 전환 각속도(도/s)
    pub yaw_rate_dps: f64,
    /// 호버링 시간(s). 표준서 5초 이상
    pub hover_s: f64,
}

impl Default for CourseOptions {
    fn default() -> Self {
        Self {
            base_alt_m: 4.0,
            cruise_mps: 2.0,
            circle_mps: 1.6,
            vertical_mps: 1.0,
            yaw_rate_dps: 45.0,
            hover_s: 5.5,
        }
    }
}

/// 이동 시작·끝 가감속(m/s²)
const ACCEL: f64 = 0.6;

struct Builder {
    o: CourseOptions,
    segs: Vec<Segment>,
    pos: [f64; 3],
    heading: f64,
    t: f64,
    maneuver: String,
}

impl Builder {
    #[allow(clippy::too_many_arguments)]
    fn push(
        &mut self,
        label: &str,
        path: Path,
        duration: f64,
        speed: f64,
        scored: bool,
        end: [f64; 3],
        end_heading: f64,
    ) {
        self.segs.push(Segment {
            maneuver: self.maneuver.clone(),
            label: label.to_string(),
            t0: self.t,
            duration,
            start: self.pos,
            start_heading_deg: self.heading,
            path,
            speed,
            scored,
        });
        self.t += duration;
        self.pos = end;
        self.heading = end_heading;
    }

    fn hover(&mut self, secs: f64, label: &str) {
        let p = self.pos;
        let h = self.heading;
        let scored = p[2] > 0.5;
        self.push(label, Path::Hold, secs, 0.0, scored, p, h);
    }

    fn line(&mut self, to: [f64; 3], speed: f64, label: &str) {
        let from = self.pos;
        let d = dist3(from, to);
        let horizontal = (from[2] - to[2]).abs() < 1e-6;
        let h = self.heading;
        self.push(
            label,
            Path::Line { from, to },
            trapezoid_time(d, speed),
            speed,
            horizontal,
            to,
            h,
        );
    }

    fn xy(&mut self, xy: [f64; 2], z: f64, speed: f64, label: &str) {
        self.line([xy[0], xy[1], z], speed, label);
    }

    fn up(&mut self, z: f64, label: &str) {
        let p = self.pos;
        let v = self.o.vertical_mps;
        self.line([p[0], p[1], z], v, label);
    }

    fn yaw(&mut self, to_deg: f64, label: &str) {
        let from = self.heading;
        let d = (to_deg - from).abs();
        let p = self.pos;
        self.push(
            label,
            Path::Yaw {
                from_deg: from,
                to_deg,
            },
            d / self.o.yaw_rate_dps + 1.0,
            0.0,
            p[2] > 0.5,
            p,
            to_deg,
        );
    }

    fn arc(
        &mut self,
        center: [f64; 2],
        radius: f64,
        phi0: f64,
        phi1: f64,
        speed: f64,
        label: &str,
    ) {
        let z = self.pos[2];
        let len = (phi1 - phi0).abs().to_radians() * radius;
        let end_phi = phi1.to_radians();
        let end = [
            center[0] + radius * end_phi.sin(),
            center[1] + radius * end_phi.cos(),
            z,
        ];
        let end_heading = arc_heading(phi1, phi1 > phi0);
        let path = Path::Arc {
            center,
            radius,
            z,
            phi0_deg: phi0,
            phi1_deg: phi1,
        };
        self.push(
            label,
            path,
            trapezoid_time(len, speed),
            speed,
            true,
            end,
            end_heading,
        );
    }
}

/// 규정팩으로 1종 실기시험 전체 기동 순서를 만든다(좌측 기동 기준: 원주비행 B→C→D, 측풍 D지점).
pub fn exam_course(rules: &RulesPack, o: CourseOptions) -> Course {
    let p = |n: &str| rules.point(n).unwrap_or([0.0, 0.0]);
    let (h_pt, a, b, d, e) = (p("H"), p("A"), p("B"), p("D"), p("E"));
    let f = p("F_right");
    let h = o.base_alt_m;
    let tol = &rules.tolerances;
    let rise = tol.triangle_rise_m;
    let r = tol.circle_radius_m;
    let v = o.cruise_mps;
    let hs = o.hover_s;

    let mut bd = Builder {
        o,
        segs: vec![],
        pos: [h_pt[0], h_pt[1], 0.0],
        heading: 0.0,
        t: 0.0,
        maneuver: String::new(),
    };
    bd.maneuver = "takeoff".into();
    bd.hover(2.0, "이착륙장에서 시동");
    bd.up(h, "이륙: 기준고도까지 수직 상승");
    bd.hover(hs, "이륙 후 호버링, 조종면 점검");

    bd.maneuver = "hover".into();
    bd.xy(a, h, v, "A지점으로 이동");
    bd.hover(hs, "A지점 호버링 5초");
    bd.yaw(-90.0, "기수 좌측 90°");
    bd.hover(hs, "좌측 호버링 5초");
    bd.yaw(90.0, "기수 우측 180°");
    bd.hover(hs, "우측 호버링 5초");
    bd.yaw(0.0, "기수 전방(좌측 90°)");
    bd.hover(hs, "전방 호버링 5초");

    bd.maneuver = "straight".into();
    bd.xy(e, h, v, "전진 40m (A → E)");
    bd.hover(4.0, "E지점 호버링 3~5초");
    bd.xy(a, h, v, "후진 비행 (E → A)");
    bd.hover(hs, "A지점 호버링 5초");

    bd.maneuver = "triangle".into();
    bd.xy(b, h, v, "수평 비행 A → B");
    bd.hover(hs, "B지점 호버링 5초");
    bd.xy(a, h + rise, v, "45° 대각선 상승 B → A(+7.5m)");
    bd.hover(hs, "A지점 상공 호버링 5초");
    bd.xy(d, h, v, "45° 대각선 하강 A → D");
    bd.hover(hs, "D지점 호버링 5초");
    bd.xy(a, h, v, "수평 비행 D → A");
    bd.hover(hs, "A지점 호버링 5초");

    bd.maneuver = "circle".into();
    bd.xy(h_pt, h, v, "이륙지점 상공으로 이동");
    bd.yaw(-90.0, "기수 좌측 90°");
    bd.hover(hs, "이륙지점 호버링 5초");
    // 이륙지점은 A 기준 방위 180°. 180 → 270(B) → 360(C) → 450(D) → 540(이륙지점)
    let phi_h = azimuth(a, h_pt);
    bd.arc(
        a,
        r,
        phi_h,
        phi_h + 360.0,
        o.circle_mps,
        "원주비행(러더턴) B → C → D → 이륙지점",
    );
    bd.heading = -90.0;
    bd.hover(hs, "이륙지점 호버링 5초");
    bd.yaw(0.0, "기수 전방");
    bd.hover(hs, "전방 호버링 5초");

    bd.maneuver = "emergency".into();
    bd.up(h + tol.emergency_climb_m, "기준고도에서 2m 상승");
    bd.hover(3.0, "호버링, \"비상\" 구호 대기");
    bd.xy(
        f,
        tol.emergency_pause_altitude_m * 0.7,
        v * tol.emergency_speed_factor,
        "비상: 1.5배 속도로 비상착륙장 직선 하강",
    );
    bd.hover(1.5, "착륙장 1m 이내 일시 정지·위치 수정");
    bd.up(0.0, "즉시 착륙");
    bd.hover(2.0, "착지");

    bd.maneuver = "normal_landing".into();
    bd.up(h, "비상착륙장에서 이륙(자세모드)");
    bd.hover(hs, "호버링 5초");
    bd.xy(h_pt, h, v, "이륙지점까지 수평 비행");
    bd.hover(hs, "이륙지점 호버링 5초");
    bd.up(0.0, "정상 착륙");
    bd.hover(2.0, "착지");

    bd.maneuver = "crosswind_landing".into();
    bd.up(h, "이륙");
    bd.xy(d, h, v, "기수 유지한 채 D지점으로 직선 이동");
    bd.yaw(90.0, "기수를 바람 방향(우측)으로 90°");
    bd.hover(hs, "D지점 호버링 5초");
    bd.xy(h_pt, h, v, "기수 유지한 채 이륙지점으로 직선 비행");
    bd.hover(hs, "이륙지점 호버링 5초");
    bd.up(0.0, "착륙");
    bd.hover(2.0, "종료");

    Course {
        base_alt_m: h,
        segments: bd.segs,
    }
}

impl Course {
    pub fn duration(&self) -> f64 {
        self.segments
            .last()
            .map(|s| s.t0 + s.duration)
            .unwrap_or(0.0)
    }

    pub fn segment_at(&self, t: f64) -> usize {
        match self.segments.iter().position(|s| t < s.t0 + s.duration) {
            Some(i) => i,
            None => self.segments.len().saturating_sub(1),
        }
    }

    /// 시각 t의 기준 상태
    pub fn sample(&self, t: f64) -> RefPoint {
        let i = self.segment_at(t);
        let s = &self.segments[i];
        let tau = (t - s.t0).clamp(0.0, s.duration);
        let mut rp = RefPoint {
            t,
            pos: s.start,
            vel: [0.0; 3],
            heading_deg: s.start_heading_deg,
            yaw_rate_dps: 0.0,
            segment: i,
        };
        match &s.path {
            Path::Hold => {}
            Path::Line { from, to } => {
                let len = dist3(*from, *to);
                if len > 1e-9 {
                    let (d, v) = trapezoid(tau, len, s.speed);
                    for k in 0..3 {
                        let u = (to[k] - from[k]) / len;
                        rp.pos[k] = from[k] + u * d;
                        rp.vel[k] = u * v;
                    }
                }
            }
            Path::Arc {
                center,
                radius,
                z,
                phi0_deg,
                phi1_deg,
            } => {
                let total = (phi1_deg - phi0_deg).abs().to_radians() * radius;
                let (d, v) = trapezoid(tau, total, s.speed);
                let dir = (phi1_deg - phi0_deg).signum();
                let phi = phi0_deg + dir * (d / radius).to_degrees();
                let pr = phi.to_radians();
                rp.pos = [
                    center[0] + radius * pr.sin(),
                    center[1] + radius * pr.cos(),
                    *z,
                ];
                let (tx, ty) = (dir * pr.cos(), -dir * pr.sin());
                rp.vel = [tx * v, ty * v, 0.0];
                rp.heading_deg = arc_heading(phi, dir > 0.0);
                rp.yaw_rate_dps = dir * (v / radius).to_degrees();
            }
            Path::Yaw { from_deg, to_deg } => {
                // 앞뒤 0.5초는 정지, 가운데는 일정 각속도
                let span = s.duration - 1.0;
                let u = ((tau - 0.5) / span).clamp(0.0, 1.0);
                rp.heading_deg = from_deg + (to_deg - from_deg) * u;
                if u > 0.0 && u < 1.0 {
                    rp.yaw_rate_dps = (to_deg - from_deg) / span;
                }
            }
        }
        rp.heading_deg = wrap_deg(rp.heading_deg);
        rp
    }

    /// 표시용 경로 점(일정 시간 간격)
    pub fn polyline(&self, dt: f64) -> Vec<RefPoint> {
        let n = (self.duration() / dt).ceil() as usize;
        (0..=n)
            .map(|i| self.sample((i as f64 * dt).min(self.duration())))
            .collect()
    }
}

fn arc_heading(phi_deg: f64, increasing: bool) -> f64 {
    wrap_deg(if increasing {
        phi_deg - 270.0
    } else {
        phi_deg - 90.0
    })
}

/// 중심 c에서 본 점 p의 방위각(도, 0 = +y, 시계 방향 +)
fn azimuth(c: [f64; 2], p: [f64; 2]) -> f64 {
    (p[0] - c[0])
        .atan2(p[1] - c[1])
        .to_degrees()
        .rem_euclid(360.0)
}

pub fn wrap_deg(d: f64) -> f64 {
    (d + 180.0).rem_euclid(360.0) - 180.0
}

fn dist3(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

fn trapezoid_time(len: f64, v: f64) -> f64 {
    if len < 1e-9 {
        return 0.5;
    }
    let ta = v / ACCEL;
    let da = 0.5 * ACCEL * ta * ta;
    if 2.0 * da >= len {
        2.0 * (len / ACCEL).sqrt()
    } else {
        2.0 * ta + (len - 2.0 * da) / v
    }
}

/// 사다리꼴 속도 프로파일: 시각 τ의 (이동 거리, 속도)
fn trapezoid(tau: f64, len: f64, v: f64) -> (f64, f64) {
    let acc = ACCEL;
    let total = trapezoid_time(len, v);
    let tau = tau.clamp(0.0, total);
    let ta = v / acc;
    let da = 0.5 * acc * ta * ta;
    if 2.0 * da >= len {
        let tp = total / 2.0;
        if tau < tp {
            (0.5 * acc * tau * tau, acc * tau)
        } else {
            let r = total - tau;
            (len - 0.5 * acc * r * r, acc * r)
        }
    } else if tau < ta {
        (0.5 * acc * tau * tau, acc * tau)
    } else if tau < total - ta {
        (da + v * (tau - ta), v)
    } else {
        let r = total - tau;
        (len - 0.5 * acc * r * r, acc * r)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::test_rules;

    fn course() -> Course {
        exam_course(&test_rules(), CourseOptions::default())
    }

    #[test]
    fn course_is_continuous_and_follows_standard() {
        let c = course();
        let total = c.duration();
        assert!(total > 300.0 && total < 900.0, "전체 시간 {total}s");
        // 연속성: 0.05초 간격으로 위치가 튀지 않는다
        let pts = c.polyline(0.05);
        for w in pts.windows(2) {
            let d = dist3(w[0].pos, w[1].pos);
            assert!(d < 0.3, "{}s 근처 위치 점프 {d}m", w[1].t);
            let dh = wrap_deg(w[1].heading_deg - w[0].heading_deg).abs();
            assert!(dh < 10.0, "{}s 근처 기수 점프 {dh}도", w[1].t);
        }
        // 원주비행: 모든 점이 A 기준 반경 7.5m 위, B·C·D를 지난다
        let circle: Vec<_> = pts
            .iter()
            .filter(|p| matches!(c.segments[p.segment].path, Path::Arc { .. }))
            .collect();
        assert!(!circle.is_empty());
        for p in &circle {
            let r = (p.pos[0].powi(2) + p.pos[1].powi(2)).sqrt();
            assert!((r - 7.5).abs() < 1e-6);
        }
        for (x, y) in [(-7.5, 0.0), (0.0, 7.5), (7.5, 0.0)] {
            assert!(circle
                .iter()
                .any(|p| ((p.pos[0] - x).powi(2) + (p.pos[1] - y).powi(2)).sqrt() < 0.2));
        }
        // B지점(좌측)을 지날 때 기수는 진행 방향(전방, 0도)
        let at_b = circle
            .iter()
            .min_by(|p, q| {
                (p.pos[0] + 7.5)
                    .abs()
                    .partial_cmp(&(q.pos[0] + 7.5).abs())
                    .unwrap()
            })
            .unwrap();
        assert!(
            wrap_deg(at_b.heading_deg).abs() < 3.0,
            "B지점 기수 {}",
            at_b.heading_deg
        );
        // E지점 40m
        assert!(pts.iter().any(|p| (p.pos[1] - 40.0).abs() < 1e-6));
        // 끝은 지면
        assert!(pts.last().unwrap().pos[2].abs() < 1e-9);
    }

    #[test]
    fn hover_segments_meet_minimum_time() {
        let c = course();
        for s in c
            .segments
            .iter()
            .filter(|s| s.path == Path::Hold && s.scored && s.label.ends_with(" 5초"))
        {
            assert!(s.duration >= 5.0, "{}", s.label);
        }
    }
}
