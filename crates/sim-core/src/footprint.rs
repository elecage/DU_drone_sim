//! 다각형 바닥 건물(각기둥): 실제 지형 바탕 지도(OpenStreetMap에서 바꾼 송도 등)의 건물은 길이 비스듬해
//! 축에 맞춘 상자로 감싸면 실제보다 훨씬 커진다. 바닥 윤곽(다각형) × 높이로 충돌·시야 가림·옥상 높이를 따진다.

use glam::DVec3;
use serde::{Deserialize, Serialize};

/// 지도에 적는 건물: 바닥 윤곽 [x, y](m, 닫는 점 없음, 방향 상관없음)과 높이(m, 바닥 0)
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Footprint {
    pub pts: Vec<[f64; 2]>,
    pub h: f64,
}

/// 계산용 각기둥: 윤곽·높이와 둘레 사각형(빨리 거르기)
#[derive(Debug, Clone, PartialEq)]
pub struct Prism {
    pub pts: Vec<[f64; 2]>,
    pub h: f64,
    pub min: [f64; 2],
    pub max: [f64; 2],
}

impl From<&Footprint> for Prism {
    fn from(f: &Footprint) -> Self {
        let mut min = [f64::INFINITY; 2];
        let mut max = [f64::NEG_INFINITY; 2];
        for p in &f.pts {
            for i in 0..2 {
                min[i] = min[i].min(p[i]);
                max[i] = max[i].max(p[i]);
            }
        }
        Prism {
            pts: f.pts.clone(),
            h: f.h,
            min,
            max,
        }
    }
}

/// 점 p에서 선분 a–b까지 거리(2D)
fn seg_dist(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let l2 = dx * dx + dy * dy;
    let t = if l2 > 1e-12 {
        (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (a[0] + dx * t - p[0]).hypot(a[1] + dy * t - p[1])
}

/// 두 선분이 엇갈리는지(2D, 끝점이 닿기만 하는 것은 제외)
fn segs_cross(a: [f64; 2], b: [f64; 2], c: [f64; 2], d: [f64; 2]) -> bool {
    let cr = |o: [f64; 2], u: [f64; 2], v: [f64; 2]| {
        (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0])
    };
    let (d1, d2) = (cr(a, b, c), cr(a, b, d));
    let (d3, d4) = (cr(c, d, a), cr(c, d, b));
    d1 * d2 < 0.0 && d3 * d4 < 0.0
}

impl Prism {
    /// 바닥 윤곽 안인지(경계 포함 근사)
    pub fn contains(&self, x: f64, y: f64) -> bool {
        if x < self.min[0] || x > self.max[0] || y < self.min[1] || y > self.max[1] {
            return false;
        }
        let n = self.pts.len();
        let mut inside = false;
        let mut j = n - 1;
        for i in 0..n {
            let (a, b) = (self.pts[i], self.pts[j]);
            if (a[1] > y) != (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] {
                inside = !inside;
            }
            j = i;
        }
        inside
    }

    /// 바닥 윤곽까지 수평 거리(안이면 0)
    pub fn dist2d(&self, x: f64, y: f64) -> f64 {
        if self.contains(x, y) {
            return 0.0;
        }
        let n = self.pts.len();
        (0..n)
            .map(|i| seg_dist([x, y], self.pts[i], self.pts[(i + 1) % n]))
            .fold(f64::INFINITY, f64::min)
    }

    /// 둘레 사각형까지 수평 거리(빨리 거르기: 실제 거리보다 늘 작거나 같다)
    pub fn bbox_dist(&self, x: f64, y: f64) -> f64 {
        let dx = (self.min[0] - x).max(0.0).max(x - self.max[0]);
        let dy = (self.min[1] - y).max(0.0).max(y - self.max[1]);
        dx.hypot(dy)
    }

    /// 점과 각기둥 사이 거리(m, 안이면 0)
    pub fn distance(&self, p: DVec3) -> f64 {
        let dz = if p.z > self.h {
            p.z - self.h
        } else if p.z < 0.0 {
            -p.z
        } else {
            0.0
        };
        self.dist2d(p.x, p.y).hypot(dz)
    }

    /// 수평 선분 a–b(2D)까지 거리(선분이 윤곽을 지나면 0)
    pub fn seg_dist2d(&self, a: [f64; 2], b: [f64; 2]) -> f64 {
        if self.contains(a[0], a[1]) || self.contains(b[0], b[1]) {
            return 0.0;
        }
        let n = self.pts.len();
        let mut d = f64::INFINITY;
        for i in 0..n {
            let (p, q) = (self.pts[i], self.pts[(i + 1) % n]);
            if segs_cross(a, b, p, q) {
                return 0.0;
            }
            d = d
                .min(seg_dist(p, a, b))
                .min(seg_dist(q, a, b))
                .min(seg_dist(a, p, q))
                .min(seg_dist(b, p, q));
        }
        d
    }

    /// 선분 a–b가 각기둥을 지나는지(recon::segment_hits_box처럼 길이 비율 0.02~0.98 안에서만)
    pub fn segment_hits(&self, a: DVec3, b: DVec3) -> bool {
        // 높이(0~h) 안에 드는 구간
        let (mut t0, mut t1) = (0.02f64, 0.98f64);
        let dz = b.z - a.z;
        if dz.abs() < 1e-12 {
            if a.z < 0.0 || a.z > self.h {
                return false;
            }
        } else {
            let (mut u0, mut u1) = ((0.0 - a.z) / dz, (self.h - a.z) / dz);
            if u0 > u1 {
                std::mem::swap(&mut u0, &mut u1);
            }
            t0 = t0.max(u0);
            t1 = t1.min(u1);
            if t0 > t1 {
                return false;
            }
        }
        let at = |t: f64| [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
        let (p, q) = (at(t0), at(t1));
        // 둘레 사각형으로 먼저 거른다
        if p[0].max(q[0]) < self.min[0]
            || p[0].min(q[0]) > self.max[0]
            || p[1].max(q[1]) < self.min[1]
            || p[1].min(q[1]) > self.max[1]
        {
            return false;
        }
        self.seg_dist2d(p, q) == 0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 45° 돌린 20m × 10m 직사각형(가운데 0,0), 높이 30m
    fn diamond() -> Prism {
        let (c, s) = (
            std::f64::consts::FRAC_1_SQRT_2,
            std::f64::consts::FRAC_1_SQRT_2,
        );
        let corners = [[-10.0, -5.0], [10.0, -5.0], [10.0, 5.0], [-10.0, 5.0]];
        let pts = corners
            .iter()
            .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c])
            .collect();
        Prism::from(&Footprint { pts, h: 30.0 })
    }

    #[test]
    fn contains_and_distance_follow_the_rotated_outline() {
        let p = diamond();
        assert!(p.contains(0.0, 0.0));
        // 둘레 사각형 모서리(축에 맞춘 상자라면 안)지만 실제 윤곽 밖
        assert!(!p.contains(9.0, -9.0));
        assert!(p.dist2d(9.0, -9.0) > 5.0);
        // 긴 변 바깥 2m
        let n = [
            -std::f64::consts::FRAC_1_SQRT_2,
            std::f64::consts::FRAC_1_SQRT_2,
        ];
        let q = [n[0] * 7.0, n[1] * 7.0];
        assert!((p.dist2d(q[0], q[1]) - 2.0).abs() < 1e-9);
        assert!((p.distance(DVec3::new(0.0, 0.0, 34.0)) - 4.0).abs() < 1e-9);
        assert_eq!(p.distance(DVec3::new(0.0, 0.0, 10.0)), 0.0);
    }

    #[test]
    fn segment_hits_only_through_the_volume() {
        let p = diamond();
        assert!(p.segment_hits(DVec3::new(-30.0, 0.0, 10.0), DVec3::new(30.0, 0.0, 10.0)));
        // 위로 지나감
        assert!(!p.segment_hits(DVec3::new(-30.0, 0.0, 35.0), DVec3::new(30.0, 0.0, 35.0)));
        // 둘레 사각형 모서리만 스침(실제 윤곽 밖)
        assert!(!p.segment_hits(DVec3::new(0.0, -12.0, 5.0), DVec3::new(12.0, 0.0, 5.0)));
        // 내려다보는 선: 옥상 높이를 넘는 구간만
        assert!(p.segment_hits(DVec3::new(-30.0, 0.0, 50.0), DVec3::new(30.0, 0.0, 0.0)));
        assert!(p.seg_dist2d([-30.0, 20.0], [30.0, 20.0]) > 5.0);
    }

    /// 송도 센트럴파크 지도(maps/recon-songdo.json, tools/osm2recon.mjs로 만든 것)의 순찰 시나리오 둘(서쪽·동쪽):
    /// 이착륙장·조종자 자리는 빈 땅, 경로점은 건물 밖이고, 순찰 선(이착륙장 → 경유점·경로점 → 이착륙장)의 구간마다
    /// 양옆 15m 안 옥상보다 10m 넘게 높다(데모 조종사 safeAlt와 같은 규칙: 그래야 300m 포스코타워 같은 고층 사이로
    /// 오르내리지 않고 순찰 높이 30m로 난다)
    #[test]
    fn songdo_map_mission_is_valid() {
        let v: serde_json::Value =
            serde_json::from_str(include_str!("../../../maps/recon-songdo.json")).unwrap();
        let prisms: Vec<Prism> = v["buildings"]
            .as_array()
            .unwrap()
            .iter()
            .map(|b| Prism::from(&serde_json::from_value::<Footprint>(b.clone()).unwrap()))
            .collect();
        assert!(prisms.len() > 200, "건물 {}채", prisms.len());
        assert!(prisms.iter().any(|p| p.h > 300.0), "포스코타워(305m)");
        let xy = |p: &serde_json::Value| [p[0].as_f64().unwrap(), p[1].as_f64().unwrap()];
        let missions = v["missions"].as_array().unwrap();
        assert_eq!(missions.len(), 2, "송도 서쪽·동쪽");
        for m in missions {
            let name = m["name"].as_str().unwrap();
            let start = xy(&m["start"]);
            let pilot = xy(&m["pilot"]);
            for p in [start, pilot] {
                let d = prisms
                    .iter()
                    .map(|b| b.dist2d(p[0], p[1]))
                    .fold(f64::INFINITY, f64::min);
                assert!(
                    d > 20.0,
                    "{name}: 이착륙장·조종자 둘레 20m는 빈 땅: {d:.1}m"
                );
            }
            let wps: Vec<[f64; 3]> = m["waypoints"]
                .as_array()
                .unwrap()
                .iter()
                .map(|w| {
                    [
                        w[0].as_f64().unwrap(),
                        w[1].as_f64().unwrap(),
                        w[2].as_f64().unwrap(),
                    ]
                })
                .collect();
            assert!(wps.len() >= 6);
            for (i, w) in wps.iter().enumerate() {
                assert!(
                    prisms.iter().all(|b| !b.contains(w[0], w[1])),
                    "{name}: 경로점 {}이 건물 안",
                    i + 1
                );
            }
            // 순찰 선 전체(경유점 포함)를 경로점 가장 낮은 높이로 난다
            let alt = wps.iter().map(|w| w[2]).fold(f64::INFINITY, f64::min);
            let mut line = vec![start];
            line.extend(m["route"].as_array().unwrap().iter().map(|n| xy(&n["at"])));
            line.push(start);
            for (k, seg) in line.windows(2).enumerate() {
                let top = prisms
                    .iter()
                    .filter(|b| b.seg_dist2d(seg[0], seg[1]) < 15.0)
                    .map(|b| b.h)
                    .fold(0.0, f64::max);
                assert!(
                    top + 10.0 <= alt + 1e-9,
                    "{name}: {k}번째 구간 옆 옥상 {top}m, 순찰 높이 {alt}m"
                );
            }
        }
    }
}
