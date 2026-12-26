//! 시설물 결함 점검(교량·고층건물 외벽).
//!
//! - 구조물은 축에 맞춘 상자들(바닥판·거더·교각·교대, 건물 몸체). 공중에 뜬 상자(교량 바닥판)도 있다.
//! - 결함(균열·박리·철근 노출·백태·누수 흔적)은 구조물 면 위의 점과 그 면의 바깥 방향(법선).
//! - 짐벌 카메라는 위로도 본다(교량 아래면). 화면 가운데 조준선이 구조물 면에 닿는 곳이 조준점.
//! - 발견 보고: 조준점이 결함에서 `REPORT_RADIUS_M` 안이고, 결함을 알아볼 수 있는 거리·각도 안이면 발견.
//!   균열은 폭이 좁을수록 가까이 가야 보인다(지상 해상도 약 0.13mm/m — 7m에서 약 0.9mm. 균열이 화면 반 칸 이상이면
//!   알아본다고 보아 거리 = 2 × 폭 ÷ 해상도, 줌만큼 멀리서도).
//! - 안전: 구조물에 `min_standoff_m`보다 가까이 날면 그 시간을 센다(부딪히면 추락은 Sim이 판정).
//!   교량 바닥판 아래는 GPS 음영(Sim이 GPS 신호를 막는다).
//!
//! 기준값(해상도·이격 거리·정면 각)은 시설물 안전점검 드론 활용 자료를 참고한 교육용 값이다(교수 검수).
use glam::DVec3;
use serde::{Deserialize, Serialize};

use crate::search::{camera_sees3, view_axes, Camera};

/// 조준점이 결함에서 이 거리(m) 안이면 그 결함을 가리킨 것
pub const REPORT_RADIUS_M: f64 = 0.8;
/// 이보다 빠르게 밀리며 한 오보는 "밀리는 중 보고"로 센다(m/s)
pub const MOVING_MPS: f64 = 0.5;
/// 줌 1배에서 1m 떨어져 찍었을 때 화면 한 칸이 덮는 폭(mm) — 균열을 알아보려면 칸 폭이 균열 폭보다 작아야 한다
pub const GSD_MM_PER_M: f64 = 0.13;
/// 균열이 아닌 결함(박리·철근 노출·백태·누수)을 줌 1배로 알아볼 수 있는 거리(m)
pub const BIG_DEFECT_RANGE_M: f64 = 18.0;
/// 면을 정면에서 벗어나 비스듬히 볼 수 있는 한계(도) — 이보다 비스듬하면 알아볼 수 없다
pub const MAX_OBLIQUE_DEG: f64 = 60.0;
/// 정면 촬영으로 치는 각(도)
pub const GOOD_OBLIQUE_DEG: f64 = 15.0;

pub const REPORT_FALSE: i32 = -1;
pub const REPORT_NO_AIM: i32 = -2;
/// 결함은 맞게 가리켰지만 멀거나 너무 비스듬해 알아볼 수 없다
pub const REPORT_TOO_FAR: i32 = -3;

/// 결함 종류(보고 카드 첫 문항의 보기 순서와 같다)
pub const KINDS: [&str; 9] = [
    "crack",
    "spall",
    "rebar",
    "efflor",
    "leak",
    "corrosion",
    "sealant",
    "sheath",
    "clamp",
];
pub const KIND_NAMES: [&str; 9] = [
    "균열",
    "박리·박락",
    "철근 노출",
    "백태(백화)",
    "누수 흔적",
    "부식(녹·도장 손상)",
    "실런트 열화(틈새 마감 떨어짐)",
    "케이블 보호관·피복 손상",
    "밴드·정착구 볼트 풀림",
];
/// 균열 폭 등급(시설물 안전점검 기준): A 0.1mm 미만, B 0.1~0.3, C 0.3~0.5, D 0.5~1.0, E 1.0mm 이상
pub const CRACK_GRADES: [&str; 5] = [
    "A(0.1mm 미만)",
    "B(0.1~0.3mm)",
    "C(0.3~0.5mm)",
    "D(0.5~1.0mm)",
    "E(1.0mm 이상)",
];

pub fn crack_grade(width_mm: f64) -> usize {
    match width_mm {
        w if w < 0.1 => 0,
        w if w < 0.3 => 1,
        w if w < 0.5 => 2,
        w if w < 1.0 => 3,
        _ => 4,
    }
}

/// 결함
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Defect {
    pub id: String,
    /// crack·spall·rebar·efflor·leak
    pub kind: String,
    /// 면 위의 점(ENU, m)
    pub pos: [f64; 3],
    /// 면의 바깥 방향(단위 벡터)
    pub normal: [f64; 3],
    /// 균열 폭(mm). 균열이 아니면 0
    #[serde(default)]
    pub width_mm: f64,
    /// 부재 이름(바닥판 아래면·거더·교각·교대·외벽 n층 …) — 보고 카드 둘째 문항
    pub member: String,
}

/// 점검 지도(`maps/inspect-*.json`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InspectMap {
    pub id: String,
    pub title: String,
    /// bridge(교량)·tower(고층건물)
    pub kind: String,
    pub pilot: [f64; 2],
    pub start: [f64; 2],
    /// 구조물 상자: [가운데 x, 가운데 y, 가로(동서), 세로(남북), 아래 z, 위 z]
    pub structures: Vec<[f64; 6]>,
    /// 케이블(주케이블·행어·사장 케이블): 굵기 있는 선분 [x0, y0, z0, x1, y1, z1, 반지름] — 부딪힘·이격 거리만(가림은 무시)
    #[serde(default)]
    pub cables: Vec<[f64; 7]>,
    /// 결함 후보(점검마다 `count`개를 고른다)
    pub defects: Vec<Defect>,
    #[serde(default = "default_count")]
    pub count: usize,
    /// 부재 이름 보기(둘째 문항): 교량은 부재, 건물은 층
    pub members: Vec<String>,
    pub battery_wh: f64,
    #[serde(default = "default_reserve")]
    pub reserve_pct: f64,
    #[serde(default = "default_standoff")]
    pub min_standoff_m: f64,
    #[serde(default = "default_electronics")]
    pub electronics_w: f64,
}

fn default_count() -> usize {
    6
}
fn default_reserve() -> f64 {
    25.0
}
fn default_standoff() -> f64 {
    1.5
}
fn default_electronics() -> f64 {
    40.0
}

impl InspectMap {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }

    /// 땅에 선 상자(아래 z ≈ 0)는 Sim의 건물 상자([x, y, 가로, 세로, 높이])로 — 충돌·옥상 착륙
    pub fn ground_boxes(&self) -> Vec<[f64; 5]> {
        self.structures
            .iter()
            .filter(|s| s[4] <= 0.05)
            .map(|s| [s[0], s[1], s[2], s[3], s[5]])
            .collect()
    }

    /// 가장 가까운 구조물(상자·케이블)까지 거리(m)
    pub fn nearest(&self, p: DVec3) -> f64 {
        let b = self
            .structures
            .iter()
            .map(|b| slab_distance(p, b))
            .fold(f64::INFINITY, f64::min);
        self.cables
            .iter()
            .map(|c| cable_distance(p, c))
            .fold(b, f64::min)
    }

    /// 공중에 뜬 상자(교량 바닥판·거더): [x, y, 가로, 세로, 아래 z, 위 z]
    pub fn slabs(&self) -> Vec<[f64; 6]> {
        self.structures
            .iter()
            .filter(|s| s[4] > 0.05)
            .copied()
            .collect()
    }
}

/// 상자 [x, y, 가로, 세로, 아래 z, 위 z]에서 점까지 거리(안이면 0)
pub fn slab_distance(p: DVec3, b: &[f64; 6]) -> f64 {
    let dx = ((p.x - b[0]).abs() - b[2] / 2.0).max(0.0);
    let dy = ((p.y - b[1]).abs() - b[3] / 2.0).max(0.0);
    let dz = (b[4] - p.z).max(p.z - b[5]).max(0.0);
    (dx * dx + dy * dy + dz * dz).sqrt()
}

/// 케이블(선분 [x0, y0, z0, x1, y1, z1, 반지름]) 겉면에서 점까지 거리(안이면 0)
pub fn cable_distance(p: DVec3, c: &[f64; 7]) -> f64 {
    let a = DVec3::new(c[0], c[1], c[2]);
    let b = DVec3::new(c[3], c[4], c[5]);
    let ab = b - a;
    let t = if ab.length_squared() < 1e-12 {
        0.0
    } else {
        ((p - a).dot(ab) / ab.length_squared()).clamp(0.0, 1.0)
    };
    ((p - (a + ab * t)).length() - c[6]).max(0.0)
}

/// 점이 상자 바닥 아래(그 상자 그늘 안)에 있는지: 교량 아래 GPS 음영
pub fn under_slab(p: DVec3, b: &[f64; 6]) -> bool {
    (p.x - b[0]).abs() <= b[2] / 2.0 + 1.0 && (p.y - b[1]).abs() <= b[3] / 2.0 + 1.0 && p.z < b[4]
}

/// 반직선 o + t·d가 상자에 처음 닿는 t와 그 면의 법선(없으면 None)
/// 반직선이 케이블(원기둥 옆면, 끝 뚜껑은 무시)에 처음 닿는 거리
fn ray_cable(o: DVec3, d: DVec3, c: &[f64; 7]) -> Option<f64> {
    let a = DVec3::new(c[0], c[1], c[2]);
    let ab = DVec3::new(c[3], c[4], c[5]) - a;
    let len = ab.length();
    if len < 1e-9 {
        return None;
    }
    let u = ab / len;
    let w = o - a;
    let dd = d - u * d.dot(u);
    let ww = w - u * w.dot(u);
    let qa = dd.length_squared();
    if qa < 1e-12 {
        return None;
    }
    let qb = 2.0 * dd.dot(ww);
    let qc = ww.length_squared() - c[6] * c[6];
    let disc = qb * qb - 4.0 * qa * qc;
    if disc < 0.0 {
        return None;
    }
    let sq = disc.sqrt();
    [(-qb - sq) / (2.0 * qa), (-qb + sq) / (2.0 * qa)]
        .into_iter()
        .find(|&t| t > 0.0 && (0.0..=len).contains(&(w + d * t).dot(u)))
}

fn ray_box(o: DVec3, d: DVec3, b: &[f64; 6]) -> Option<(f64, DVec3)> {
    let lo = DVec3::new(b[0] - b[2] / 2.0, b[1] - b[3] / 2.0, b[4]);
    let hi = DVec3::new(b[0] + b[2] / 2.0, b[1] + b[3] / 2.0, b[5]);
    let mut t0 = 0.0f64;
    let mut t1 = f64::INFINITY;
    let mut n = DVec3::ZERO;
    for a in 0..3 {
        let (oa, da, la, ha) = (o[a], d[a], lo[a], hi[a]);
        if da.abs() < 1e-12 {
            if oa < la || oa > ha {
                return None;
            }
            continue;
        }
        let (mut ta, mut tb) = ((la - oa) / da, (ha - oa) / da);
        let mut na = DVec3::ZERO;
        na[a] = -da.signum();
        if ta > tb {
            std::mem::swap(&mut ta, &mut tb);
        }
        if ta > t0 {
            t0 = ta;
            n = na;
        }
        t1 = t1.min(tb);
        if t0 > t1 {
            return None;
        }
    }
    (n != DVec3::ZERO).then_some((t0, n))
}

#[derive(Debug, Clone, Serialize)]
pub struct DefectResult {
    pub id: String,
    pub kind: String,
    pub pos: [f64; 3],
    pub normal: [f64; 3],
    pub width_mm: f64,
    pub member: String,
    pub found: bool,
    pub found_t: Option<f64>,
    /// 보고할 때 결함까지 거리(m), 정면에서 벗어난 각(도)
    pub dist_m: Option<f64>,
    pub oblique_deg: Option<f64>,
    /// 보고할 때 줌 배율(균열 폭을 측정하는 사진의 픽셀 크기)
    pub zoom: Option<f64>,
    pub answers: Vec<Option<usize>>,
    pub correct_n: usize,
    pub questions_n: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct InspectStats {
    pub defects: Vec<DefectResult>,
    pub found_n: usize,
    pub total: usize,
    pub false_reports: u32,
    /// 오보 가운데 기체가 밀리던 중(수평 0.5m/s 넘게)·GPS 없이(자세모드) 한 것
    pub false_moving: u32,
    pub false_no_gps: u32,
    pub correct_n: usize,
    pub questions_n: usize,
    /// 정면(15° 안)에서 보고한 결함 수
    pub frontal_n: usize,
    /// 구조물에 이격 거리보다 가까이 난 시간(s), GPS 음영(교량 아래)에서 난 시간(s)
    pub too_close_s: f64,
    pub shadow_s: f64,
    pub battery_pct: f64,
    pub used_wh: f64,
    pub below_reserve: bool,
    pub landed_home: bool,
    /// 출발점에 내려 배터리를 바꾼 횟수(긴 점검은 배터리 여러 개로 나눠 한다)
    pub battery_swaps: u32,
    pub elapsed: f64,
    /// 지금 자리의 구조물 바람 구역(0 없음, 1 모서리 가속, 2 후류·소용돌이, 3 바닥판 아래, 4 옥상 위)·받는 풍속(m/s)
    pub wind_zone: u8,
    pub wind_speed: f64,
}

/// 보고 카드 문항: 결함 종류, (균열이면) 폭 등급, 부재
#[derive(Debug, Clone, Serialize)]
pub struct InspectQuestion {
    pub text: String,
    pub options: Vec<String>,
    pub answer: usize,
}

pub fn questions(map: &InspectMap, d: &Defect) -> Vec<InspectQuestion> {
    // 보기는 이 현장에 나올 수 있는 종류만(콘크리트 교량에 '실런트'가 나오지 않게), 순서는 KINDS 순서
    let kinds: Vec<usize> = (0..KINDS.len())
        .filter(|&i| map.defects.iter().any(|x| x.kind == KINDS[i]))
        .collect();
    let mut qs = vec![InspectQuestion {
        text: "어떤 결함인가요?".into(),
        options: kinds.iter().map(|&i| KIND_NAMES[i].to_string()).collect(),
        answer: kinds.iter().position(|&i| KINDS[i] == d.kind).unwrap_or(0),
    }];
    if d.kind == "crack" {
        qs.push(InspectQuestion {
            text: "균열 폭 등급은? (사진에서 측정한 폭으로)".into(),
            options: CRACK_GRADES.iter().map(|s| s.to_string()).collect(),
            answer: crack_grade(d.width_mm),
        });
    }
    qs.push(InspectQuestion {
        text: if map.kind == "tower" {
            "몇 층 외벽인가요?".into()
        } else {
            "어느 부재인가요?".into()
        },
        options: map.members.clone(),
        answer: map.members.iter().position(|m| *m == d.member).unwrap_or(0),
    });
    qs
}

#[derive(Debug, Clone)]
pub struct InspectRun {
    pub map: InspectMap,
    pub camera: Camera,
    /// 이번 점검에 고른 결함
    pub defects: Vec<Defect>,
    pub found: Vec<Option<f64>>,
    pub report_at: Vec<Option<(f64, f64, f64)>>,
    pub answers: Vec<Vec<Option<usize>>>,
    pub false_reports: u32,
    pub false_moving: u32,
    pub false_no_gps: u32,
    pub elapsed: f64,
    pub too_close_s: f64,
    pub shadow_s: f64,
    pub used_wh: f64,
    pub below_reserve: bool,
    pub landed_home: bool,
    pub battery_swaps: u32,
    /// 시뮬레이터가 매 스텝 채운다(구조물 바람)
    pub wind_zone: u8,
    pub wind_speed: f64,
    was_airborne: bool,
}

impl InspectRun {
    /// 후보 중 `count`개를 seed로 고르고, 균열 폭도 seed로 정한다(0이면 지도 그대로)
    pub fn new(map: InspectMap, seed: u64) -> Self {
        let mut pool = map.defects.clone();
        let mut s = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
        let mut rnd = move || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s >> 11) as f64 / (1u64 << 53) as f64
        };
        if seed != 0 {
            for i in (1..pool.len()).rev() {
                let j = (rnd() * (i + 1) as f64) as usize;
                pool.swap(i, j.min(i));
            }
            for d in pool.iter_mut().filter(|d| d.kind == "crack") {
                d.width_mm = [0.08, 0.2, 0.35, 0.4, 0.7, 1.2][(rnd() * 6.0) as usize % 6];
            }
        }
        pool.truncate(map.count.min(pool.len()));
        let n = pool.len();
        let answers = pool
            .iter()
            .map(|d| vec![None; questions(&map, d).len()])
            .collect();
        Self {
            map,
            camera: Camera::default(),
            defects: pool,
            found: vec![None; n],
            report_at: vec![None; n],
            answers,
            false_reports: 0,
            false_moving: 0,
            false_no_gps: 0,
            elapsed: 0.0,
            too_close_s: 0.0,
            shadow_s: 0.0,
            used_wh: 0.0,
            below_reserve: false,
            landed_home: false,
            battery_swaps: 0,
            wind_zone: 0,
            wind_speed: 0.0,
            was_airborne: false,
        }
    }

    pub fn battery_pct(&self) -> f64 {
        (100.0 * (1.0 - self.used_wh / self.map.battery_wh.max(1.0))).max(0.0)
    }

    /// 결함을 알아볼 수 있는 거리(m): 균열은 폭 ÷ 해상도, 그 밖은 고정. 줌만큼 늘어난다
    pub fn range_of(&self, d: &Defect) -> f64 {
        let base = if d.kind == "crack" {
            (2.0 * d.width_mm / GSD_MM_PER_M).clamp(0.5, BIG_DEFECT_RANGE_M)
        } else {
            BIG_DEFECT_RANGE_M
        };
        base * self.camera.zoom.max(1.0)
    }

    /// 카메라에서 결함 면을 정면에서 벗어나 보는 각(도)
    fn oblique(pos: DVec3, d: &Defect) -> f64 {
        let to_cam = (pos - DVec3::from(d.pos)).normalize_or_zero();
        to_cam
            .dot(DVec3::from(d.normal))
            .clamp(-1.0, 1.0)
            .acos()
            .to_degrees()
    }

    /// 화면 가운데 조준선이 처음 닿는 구조물·땅의 점
    pub fn aim(&self, pos: DVec3, heading_rad: f64) -> Option<DVec3> {
        let (f, _, _) = view_axes(heading_rad, self.camera.pitch_deg);
        let mut best: Option<f64> = None;
        for b in &self.map.structures {
            if let Some((t, _)) = ray_box(pos, f, b) {
                if t > 0.05 && best.is_none_or(|bt| t < bt) {
                    best = Some(t);
                }
            }
        }
        // 케이블(주케이블·행어·사장 케이블)에도 조준점이 맺힌다(케이블 결함 보고)
        for c in &self.map.cables {
            if let Some(t) = ray_cable(pos, f, c) {
                if t > 0.05 && best.is_none_or(|bt| t < bt) {
                    best = Some(t);
                }
            }
        }
        if f.z < -1e-3 {
            let t = -pos.z / f.z;
            if t > 0.0 && best.is_none_or(|bt| t < bt) {
                best = Some(t);
            }
        }
        best.filter(|t| *t < 400.0).map(|t| pos + f * t)
    }

    /// 카메라와 결함 사이를 구조물이 가리는지(결함이 붙은 면 바로 앞 5cm는 뺀다)
    fn blocked(&self, pos: DVec3, d: &Defect) -> bool {
        let target = DVec3::from(d.pos) + DVec3::from(d.normal) * 0.05;
        let v = target - pos;
        let len = v.length();
        if len < 1e-6 {
            return false;
        }
        let dir = v / len;
        self.map
            .structures
            .iter()
            .any(|b| ray_box(pos, dir, b).is_some_and(|(t, _)| t > 0.01 && t < len - 0.02))
    }

    fn recognizable(&self, pos: DVec3, heading_rad: f64, d: &Defect) -> bool {
        let range = self.range_of(d);
        camera_sees3(pos, heading_rad, self.camera, d.pos, range)
            && Self::oblique(pos, d) <= MAX_OBLIQUE_DEG
            && !self.blocked(pos, d)
    }

    /// 지금 짐벌 카메라로 알아볼 수 있는(화면 안·거리 안·정면에서 60° 안·가리지 않은) 못 찾은 결함
    pub fn visible(&self, pos: DVec3, heading_rad: f64) -> Vec<usize> {
        (0..self.defects.len())
            .filter(|&k| {
                self.found[k].is_none() && self.recognizable(pos, heading_rad, &self.defects[k])
            })
            .collect()
    }

    /// 줌을 올리면 알아볼 수 있는(지금 화면 안·정면 60° 안·가리지 않음·줌 4배 거리 안) 못 찾은 결함.
    /// 가는 균열은 줌 1로 훑을 때 '가는 선'으로만 보여, 멈춰 줌을 올려 확인한다(데모 조종사)
    pub fn noticeable(&self, pos: DVec3, heading_rad: f64) -> Vec<usize> {
        (0..self.defects.len())
            .filter(|&k| {
                let d = &self.defects[k];
                // 균열만 줌 4배 거리까지(그 밖 결함은 지금 줌으로 알아볼 수 있는 거리)
                let range = if d.kind == "crack" {
                    (self.range_of(d) / self.camera.zoom.max(1.0) * 4.0).min(BIG_DEFECT_RANGE_M)
                } else {
                    self.range_of(d)
                };
                self.found[k].is_none()
                    && camera_sees3(pos, heading_rad, self.camera, d.pos, range)
                    && Self::oblique(pos, d) <= MAX_OBLIQUE_DEG
                    && !self.blocked(pos, d)
            })
            .collect()
    }

    /// 발견 보고(F): 결함 번호, 또는 REPORT_FALSE(오보로 셈)·REPORT_NO_AIM·REPORT_TOO_FAR.
    /// `speed_h`(수평 속도 m/s)·`gps`(GPS로 위치를 잡고 있었는지)는 오보의 까닭을 세는 데만 쓴다
    pub fn report(&mut self, pos: DVec3, heading_rad: f64, speed_h: f64, gps: bool) -> i32 {
        let Some(aim) = self.aim(pos, heading_rad) else {
            return REPORT_NO_AIM;
        };
        let best = self
            .defects
            .iter()
            .enumerate()
            .map(|(k, d)| (k, (DVec3::from(d.pos) - aim).length()))
            .filter(|&(_, dist)| dist <= REPORT_RADIUS_M)
            .min_by(|a, b| a.1.total_cmp(&b.1));
        let Some((k, _)) = best else {
            self.false_reports += 1;
            if speed_h > MOVING_MPS {
                self.false_moving += 1;
            }
            if !gps {
                self.false_no_gps += 1;
            }
            return REPORT_FALSE;
        };
        let d = &self.defects[k];
        if !self.recognizable(pos, heading_rad, d) {
            return REPORT_TOO_FAR;
        }
        let shot = (
            (DVec3::from(d.pos) - pos).length(),
            Self::oblique(pos, d),
            self.camera.zoom,
        );
        // 균열로 답한 뒤 폭 등급을 답하기 전에는 다시 보고해 더 나은 사진으로 바꿀 수 있다(더 가까이·줌을 올려 폭을 다시 측정).
        // 종류를 답하기 전에 바꾸면 균열이라는 것이 드러나고, 더 나쁜 사진으로 바꾸면 정면 촬영 기록을 잃는다
        let retake = d.kind == "crack"
            && self.answers[k][0].is_some()
            && self.answers[k][1].is_none()
            && self.report_at[k].is_some_and(|old| Self::better_shot(shot, old));
        if self.found[k].is_none() || retake {
            self.report_at[k] = Some(shot);
        }
        if self.found[k].is_none() {
            self.found[k] = Some(self.elapsed);
        }
        k as i32
    }

    /// 새 사진(거리, 정면에서 벗어난 각, 줌)이 나은가: 정면 촬영을 잃지 않으면서 균열 폭이 더 많은 픽셀로 찍혔거나, 새로 정면이 됐다
    fn better_shot(new: (f64, f64, f64), old: (f64, f64, f64)) -> bool {
        let frontal = |s: (f64, f64, f64)| s.1 <= GOOD_OBLIQUE_DEG;
        // 폭 방향 픽셀 크기: 비스듬할수록 균열이 좁게 찍힌다(web/src/scenario/crackPhoto.ts crackPx와 같게)
        let px = |s: (f64, f64, f64)| s.0 / s.2.max(1.0) / s.1.min(80.0).to_radians().cos();
        match (frontal(new), frontal(old)) {
            (true, false) => true,
            (false, true) => false,
            _ => px(new) < px(old),
        }
    }

    /// 찾은 결함의 문항에 답한다(한 번 고른 답은 바꿀 수 없다). 받았으면 true
    pub fn answer(&mut self, k: usize, q: usize, choice: usize) -> bool {
        if self.found.get(k).is_none_or(|f| f.is_none()) {
            return false;
        }
        match self.answers[k].get_mut(q) {
            Some(slot) if slot.is_none() => {
                *slot = Some(choice);
                true
            }
            _ => false,
        }
    }

    /// 출발점에 내려 있을 때만 배터리를 새것으로 바꾼다(바꿨으면 true). 귀환 기준 아래로 내려갔던 기록은 남는다
    pub fn swap_battery(&mut self) -> bool {
        if !self.landed_home {
            return false;
        }
        self.used_wh = 0.0;
        self.battery_swaps += 1;
        true
    }

    /// 매 스텝: 시간·배터리·이격 거리·GPS 음영·착륙
    pub fn step(&mut self, pos: DVec3, airborne: bool, crashed: bool, power_w: f64, dt: f64) {
        self.elapsed += dt;
        self.used_wh += power_w * dt / 3600.0;
        if self.battery_pct() < self.map.reserve_pct {
            self.below_reserve = true;
        }
        if airborne {
            self.landed_home = false;
            let near = self.map.nearest(pos);
            if near < self.map.min_standoff_m {
                self.too_close_s += dt;
            }
            if self.map.slabs().iter().any(|b| under_slab(pos, b)) {
                self.shadow_s += dt;
            }
        } else if self.was_airborne {
            let s = self.map.start;
            self.landed_home = !crashed && (pos.x - s[0]).hypot(pos.y - s[1]) <= 3.0;
        }
        self.was_airborne = airborne;
    }

    pub fn stats(&self) -> InspectStats {
        let defects: Vec<DefectResult> = self
            .defects
            .iter()
            .enumerate()
            .map(|(k, d)| {
                let qs = questions(&self.map, d);
                let correct_n = qs
                    .iter()
                    .zip(&self.answers[k])
                    .filter(|(q, a)| **a == Some(q.answer))
                    .count();
                DefectResult {
                    id: d.id.clone(),
                    kind: d.kind.clone(),
                    pos: d.pos,
                    normal: d.normal,
                    width_mm: d.width_mm,
                    member: d.member.clone(),
                    found: self.found[k].is_some(),
                    found_t: self.found[k],
                    dist_m: self.report_at[k].map(|r| r.0),
                    oblique_deg: self.report_at[k].map(|r| r.1),
                    zoom: self.report_at[k].map(|r| r.2),
                    answers: self.answers[k].clone(),
                    correct_n,
                    questions_n: qs.len(),
                }
            })
            .collect();
        InspectStats {
            found_n: defects.iter().filter(|d| d.found).count(),
            total: defects.len(),
            false_reports: self.false_reports,
            false_moving: self.false_moving,
            false_no_gps: self.false_no_gps,
            correct_n: defects
                .iter()
                .filter(|d| d.found)
                .map(|d| d.correct_n)
                .sum(),
            questions_n: defects
                .iter()
                .filter(|d| d.found)
                .map(|d| d.questions_n)
                .sum(),
            frontal_n: defects
                .iter()
                .filter(|d| d.oblique_deg.is_some_and(|a| a <= GOOD_OBLIQUE_DEG))
                .count(),
            defects,
            too_close_s: self.too_close_s,
            shadow_s: self.shadow_s,
            battery_pct: self.battery_pct(),
            used_wh: self.used_wh,
            below_reserve: self.below_reserve,
            landed_home: self.landed_home,
            battery_swaps: self.battery_swaps,
            wind_zone: self.wind_zone,
            wind_speed: self.wind_speed,
            elapsed: self.elapsed,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bridge() -> InspectMap {
        InspectMap::from_json(include_str!("../../../maps/inspect-bridge.json")).unwrap()
    }

    /// 점검 계획(scan)의 줄을 줌 z로 훑을 때 결함 후보마다 한 번이라도 알아볼 수 있는지(데모가 찾을 수 있는지)
    fn scan_coverage(file: &str, zoom: f64, width: f64) -> Vec<(String, f64)> {
        let v: serde_json::Value = serde_json::from_str(file).unwrap();
        let mut m = InspectMap::from_json(file).unwrap();
        for d in m.defects.iter_mut().filter(|d| d.kind == "crack") {
            d.width_mm = width;
        }
        m.count = m.defects.len();
        let mut r = InspectRun::new(m.clone(), 0);
        let legs = v["scan"]["legs"].as_array().unwrap();
        let mut seen = vec![f64::INFINITY; r.defects.len()];
        for l in legs {
            let p = |k: &str| {
                let a = l[k].as_array().unwrap();
                DVec3::new(
                    a[0].as_f64().unwrap(),
                    a[1].as_f64().unwrap(),
                    a[2].as_f64().unwrap(),
                )
            };
            let (a, b) = (p("from"), p("to"));
            let h = l["heading"].as_f64().unwrap().to_radians();
            r.camera = Camera {
                pitch_deg: l["pitch"].as_f64().unwrap(),
                zoom,
                thermal: false,
            };
            let n = ((b - a).length() / 0.25).ceil() as usize + 1;
            for i in 0..=n {
                let pos = a.lerp(b, i as f64 / n as f64);
                for (k, best) in seen.iter_mut().enumerate() {
                    if r.recognizable(pos, h, &r.defects[k]) {
                        let d = (DVec3::from(r.defects[k].pos) - pos).length();
                        *best = best.min(d);
                    }
                }
            }
        }
        r.defects
            .iter()
            .zip(seen)
            .filter(|(_, s)| !s.is_finite())
            .map(|(d, _)| {
                (
                    format!("{} {} {} {:?}", d.id, d.kind, d.member, d.pos),
                    d.width_mm,
                )
            })
            .collect()
    }

    #[test]
    #[ignore]
    fn print_scan_coverage() {
        for (name, f) in [
            ("bridge", include_str!("../../../maps/inspect-bridge.json")),
            (
                "suspension",
                include_str!("../../../maps/inspect-suspension.json"),
            ),
            (
                "cablestayed",
                include_str!("../../../maps/inspect-cablestayed.json"),
            ),
            ("tower", include_str!("../../../maps/inspect-tower.json")),
            ("office", include_str!("../../../maps/inspect-office.json")),
            ("shop", include_str!("../../../maps/inspect-shop.json")),
        ] {
            for (z, w) in [(1.0, 1.2), (1.0, 0.2), (1.0, 0.08), (2.0, 0.08)] {
                let miss = scan_coverage(f, z, w);
                println!("{name} zoom {z} crack {w}mm: 못 보는 후보 {}", miss.len());
                for m in miss {
                    println!("    {}", m.0);
                }
            }
        }
    }

    #[test]
    fn battery_swaps_only_when_landed_home() {
        let m = bridge();
        let home = DVec3::new(m.start[0], m.start[1], 0.0);
        let mut r = InspectRun::new(m, 1);
        r.step(home + DVec3::new(0.0, 0.0, 5.0), true, false, 900.0, 60.0);
        let low = r.battery_pct();
        assert!(low < 90.0);
        assert!(!r.swap_battery(), "비행 중이면 바꿀 수 없다");
        r.step(home, false, false, 0.0, 0.1);
        assert!(r.swap_battery());
        assert!((r.battery_pct() - 100.0).abs() < 1e-9);
        assert_eq!(r.stats().battery_swaps, 1);
    }

    #[test]
    fn maps_parse_and_defects_sit_on_surfaces() {
        for src in [
            include_str!("../../../maps/inspect-bridge.json"),
            include_str!("../../../maps/inspect-tower.json"),
            include_str!("../../../maps/inspect-suspension.json"),
            include_str!("../../../maps/inspect-cablestayed.json"),
            include_str!("../../../maps/inspect-office.json"),
            include_str!("../../../maps/inspect-shop.json"),
        ] {
            let m = InspectMap::from_json(src).unwrap();
            assert!(m.defects.len() >= m.count, "{}: 후보 수", m.id);
            for d in &m.defects {
                // 면 위의 점: 어떤 상자의 겉면(거리 0)이고, 법선 쪽 10cm는 상자 밖
                let p = DVec3::from(d.pos);
                let out = p + DVec3::from(d.normal) * 0.1;
                // 케이블 겉면: 축에서 반지름만큼 떨어진 점
                let on_cable = |c: &[f64; 7]| {
                    let a = DVec3::new(c[0], c[1], c[2]);
                    let ab = DVec3::new(c[3], c[4], c[5]) - a;
                    let t = ((p - a).dot(ab) / ab.length_squared()).clamp(0.0, 1.0);
                    ((p - (a + ab * t)).length() - c[6]).abs() < 0.02
                };
                assert!(
                    m.structures.iter().any(|b| slab_distance(p, b) < 0.02)
                        || m.cables.iter().any(on_cable),
                    "{}: {} 면 위가 아님",
                    m.id,
                    d.id
                );
                assert!(
                    m.structures.iter().all(|b| slab_distance(out, b) > 0.05)
                        && m.cables.iter().all(|c| cable_distance(out, c) > 0.01),
                    "{}: {} 법선이 안쪽",
                    m.id,
                    d.id
                );
                assert!(m.members.contains(&d.member), "{}: {} 부재", m.id, d.id);
            }
        }
    }

    #[test]
    fn report_needs_aim_distance_and_angle() {
        let m = bridge();
        let mut r = InspectRun::new(m, 0);
        let d = r.defects[0].clone();
        let n = DVec3::from(d.normal);
        let p = DVec3::from(d.pos);
        // 결함 정면 2m에서 결함을 바라본다(카메라 축이 결함을 향하게)
        let cam = p + n * 2.0;
        let to = (p - cam).normalize();
        let heading = to.x.atan2(to.y);
        r.camera.pitch_deg = (-to.z).asin().to_degrees();
        r.camera.zoom = 1.0;
        let k = r.report(cam, heading, 0.0, true);
        assert_eq!(k, 0, "정면 2m에서 보고하면 발견");
        let st = r.stats();
        assert_eq!(st.found_n, 1);
        assert!(st.defects[0].oblique_deg.unwrap() < 2.0);
        // 아무것도 없는 곳(하늘)을 보면 조준점 없음
        r.camera.pitch_deg = -80.0;
        assert_eq!(
            r.report(DVec3::new(0.0, -40.0, 5.0), 0.0, 0.0, true),
            REPORT_NO_AIM
        );
    }

    #[test]
    fn cable_defects_can_be_aimed_and_reported() {
        // 현수교 주케이블·행어, 사장교 케이블 결함: 조준선이 케이블에 맺혀 보고가 받아들여진다
        for src in [
            include_str!("../../../maps/inspect-suspension.json"),
            include_str!("../../../maps/inspect-cablestayed.json"),
        ] {
            let mut m = InspectMap::from_json(src).unwrap();
            let cable: Vec<Defect> = m
                .defects
                .iter()
                .filter(|d| d.member.contains("케이블") || d.member == "행어")
                .cloned()
                .collect();
            assert!(cable.len() >= 4, "{}: 케이블 결함 후보", m.id);
            let all = m.defects.clone();
            for d in all.into_iter().chain(cable) {
                m.defects = vec![d.clone()];
                m.count = 1;
                let mut r = InspectRun::new(m.clone(), 0);
                let p = DVec3::from(d.pos);
                let cam = p + DVec3::from(d.normal) * 3.5;
                let to = (p - cam).normalize();
                r.camera.pitch_deg = (-to.z).asin().to_degrees();
                assert_eq!(
                    r.report(cam, to.x.atan2(to.y), 0.0, true),
                    0,
                    "{}: {} 보고",
                    m.id,
                    d.id
                );
                let qs = questions(&m, &d);
                assert!(qs[0].options[qs[0].answer]
                    .contains(KIND_NAMES[KINDS.iter().position(|k| *k == d.kind).unwrap()]));
            }
        }
    }

    #[test]
    fn false_reports_count_drift_and_gps_loss() {
        let mut r = InspectRun::new(bridge(), 0);
        // 결함 없는 땅을 보고 보고하면 오보: 밀리는 중·GPS 없이 한 것을 따로 센다
        r.camera.pitch_deg = 80.0;
        let p = DVec3::new(0.0, -40.0, 5.0);
        assert_eq!(r.report(p, 0.0, 0.1, true), REPORT_FALSE);
        assert_eq!(r.report(p, 0.0, 1.2, false), REPORT_FALSE);
        assert_eq!(r.report(p, 0.0, 0.2, false), REPORT_FALSE);
        let st = r.stats();
        assert_eq!(
            (st.false_reports, st.false_moving, st.false_no_gps),
            (3, 1, 2)
        );
    }

    #[test]
    fn thin_cracks_need_to_be_close() {
        let mut r = InspectRun::new(bridge(), 0);
        let mut d = r.defects[0].clone();
        d.kind = "crack".into();
        d.width_mm = 0.2;
        r.camera.zoom = 1.0;
        assert!((r.range_of(&d) - 2.0 * 0.2 / GSD_MM_PER_M).abs() < 1e-9);
        r.camera.zoom = 4.0;
        assert!(r.range_of(&d) > 6.0);
        assert_eq!(crack_grade(0.2), 1);
        assert_eq!(crack_grade(0.35), 2);
        assert_eq!(crack_grade(1.2), 4);
    }

    #[test]
    fn better_shot_keeps_frontal() {
        let b = InspectRun::better_shot;
        assert!(b((2.0, 5.0, 1.0), (4.0, 5.0, 1.0)));
        assert!(b((4.0, 5.0, 4.0), (4.0, 5.0, 1.0)));
        assert!(
            !b((1.5, 40.0, 4.0), (4.0, 5.0, 1.0)),
            "정면 기록을 잃지 않는다"
        );
        assert!(
            b((4.0, 5.0, 1.0), (2.0, 40.0, 1.0)),
            "정면으로 다시 찍으면 바꾼다"
        );
        assert!(!b((4.0, 5.0, 1.0), (4.0, 5.0, 1.0)));
        assert!(
            !b((2.9, 50.0, 1.0), (3.0, 20.0, 1.0)),
            "조금 가까워도 더 비스듬하면 좁게 찍힌다"
        );
        assert!(b((2.0, 25.0, 1.0), (3.0, 20.0, 1.0)));
    }

    /// 균열은 종류를 답한 뒤 폭 등급을 답하기 전까지, 더 나은 사진으로만 바꿀 수 있다
    #[test]
    fn crack_photo_can_be_retaken_until_graded() {
        let mut r = InspectRun::new(bridge(), 0);
        r.defects[0] = Defect {
            id: "c".into(),
            kind: "crack".into(),
            pos: [0.0, 0.0, 5.0],
            normal: [0.0, -1.0, 0.0],
            width_mm: 0.7,
            member: r.map.members[0].clone(),
        };
        r.answers[0] = vec![None; 3];
        r.map.structures = vec![[0.0, 1.0, 10.0, 2.0, 0.0, 10.0]];
        r.map.cables.clear();
        r.camera.pitch_deg = 0.0;
        r.camera.zoom = 1.0;
        let at = |y: f64| DVec3::new(0.0, y, 5.0);
        assert_eq!(r.report(at(-6.0), 0.0, 0.0, true), 0);
        r.elapsed = 9.0;
        r.camera.zoom = 4.0;
        // 종류를 답하기 전에는 그대로
        assert_eq!(r.report(at(-3.0), 0.0, 0.0, true), 0);
        assert_eq!(r.stats().defects[0].zoom, Some(1.0));
        assert!(r.answer(0, 0, 0));
        assert_eq!(r.report(at(-2.0), 0.0, 0.0, true), 0);
        // 더 멀리서 찍은 사진으로는 바뀌지 않는다
        assert_eq!(r.report(at(-5.0), 0.0, 0.0, true), 0);
        let s = r.stats().defects[0].clone();
        assert_eq!((s.found_t, s.zoom), (Some(0.0), Some(4.0)));
        assert!((s.dist_m.unwrap() - 2.0).abs() < 1e-9);
        assert!(r.answer(0, 1, 3));
        r.report(at(-1.8), 0.0, 0.0, true);
        assert!((r.stats().defects[0].dist_m.unwrap() - 2.0).abs() < 1e-9);
    }

    /// 데모 조종사의 점검 계획(scan): 출발점 → (돌아가는 길) → 줄 → … → 나가는 길 → 출발점이 구조물과 1.6m 넘게 떨어진다.
    /// GPS 음영(바닥판 아래) 안의 줄·길은 2.0m 넘게(자세모드로 밀려도 이격 한계 1.5m 안에 들지 않게)
    #[test]
    fn scan_plans_keep_standoff() {
        for src in [
            include_str!("../../../maps/inspect-bridge.json"),
            include_str!("../../../maps/inspect-tower.json"),
            include_str!("../../../maps/inspect-suspension.json"),
            include_str!("../../../maps/inspect-cablestayed.json"),
            include_str!("../../../maps/inspect-office.json"),
            include_str!("../../../maps/inspect-shop.json"),
        ] {
            let m = InspectMap::from_json(src).unwrap();
            let v: serde_json::Value = serde_json::from_str(src).unwrap();
            let pt = |p: &serde_json::Value| {
                DVec3::new(
                    p[0].as_f64().unwrap(),
                    p[1].as_f64().unwrap(),
                    p[2].as_f64().unwrap(),
                )
            };
            let mut path = vec![DVec3::new(m.start[0], m.start[1], 3.0)];
            // 바닥판 아래만 도는 데모(GPS 음영 회차): 들어가는 길 + 짐벌을 위로 하는 줄들
            if let Some(entry) = v["scan"]["under_entry"].as_array() {
                let mut under = path.clone();
                under.extend(entry.iter().map(pt));
                for l in v["scan"]["legs"].as_array().unwrap() {
                    if l["pitch"].as_f64().unwrap() > -45.0 {
                        continue;
                    }
                    under.extend(l["via"].as_array().unwrap().iter().map(pt));
                    under.push(pt(&l["from"]));
                    under.push(pt(&l["to"]));
                }
                check(&m, &under);
            }
            for l in v["scan"]["legs"].as_array().unwrap() {
                for p in l["via"].as_array().unwrap() {
                    path.push(pt(p));
                }
                path.push(pt(&l["from"]));
                path.push(pt(&l["to"]));
            }
            // 나가는 길: "x"·"z"는 지금 자리 값
            for p in v["scan"]["exit"].as_array().unwrap() {
                let last = *path.last().unwrap();
                let c = |i: usize, cur: f64| p[i].as_f64().unwrap_or(cur);
                path.push(DVec3::new(c(0, last.x), c(1, last.y), c(2, last.z)));
            }
            let last = *path.last().unwrap();
            path.push(DVec3::new(m.start[0], m.start[1], last.z));
            check(&m, &path);
        }
        fn check(m: &InspectMap, path: &[DVec3]) {
            for w in path.windows(2) {
                let n = ((w[1] - w[0]).length() / 0.25).ceil().max(1.0) as usize;
                for k in 0..=n {
                    let p = w[0] + (w[1] - w[0]) * (k as f64 / n as f64);
                    let near = m.nearest(p);
                    // GPS 음영(바닥판 아래)에서는 자세모드로 바람에 밀리므로 더 떨어진다(2.0m 넘게)
                    let shadow = m.slabs().iter().any(|b| under_slab(p, b));
                    let min = if shadow { 2.0 } else { 1.6 };
                    assert!(
                        near > min,
                        "{}: {:?} → {:?} 사이 {p:?}에서 구조물까지 {near:.2}m(음영 {shadow}, 기준 {min}m)",
                        m.id,
                        w[0],
                        w[1]
                    );
                }
            }
        }
    }

    #[test]
    fn standoff_and_gps_shadow_are_counted() {
        let m = bridge();
        let slab = m.slabs()[0];
        let mut r = InspectRun::new(m, 0);
        // 바닥판 아래 가운데, 바닥판에서 0.8m 아래: 너무 가깝고 GPS 음영
        let p = DVec3::new(slab[0], slab[1], slab[4] - 0.8);
        for _ in 0..1000 {
            r.step(p, true, false, 200.0, 0.001);
        }
        let st = r.stats();
        assert!(st.too_close_s > 0.9 && st.shadow_s > 0.9, "{st:?}");
    }
}
