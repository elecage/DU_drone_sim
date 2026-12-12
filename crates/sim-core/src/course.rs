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
    /// 이어진 곡선(FPV 레이싱 선): 점들을 잇는 길을 한 번에 달린다(처음에만 가속, 끝에만 감속). 기수는 진행 방향
    Route { pts: Vec<[f64; 3]> },
}

/// 곡선 경로: 점마다 시작에서 잰 거리
fn route_lengths(pts: &[[f64; 3]]) -> Vec<f64> {
    let mut acc = vec![0.0];
    for w in pts.windows(2) {
        acc.push(acc.last().unwrap() + dist3(w[0], w[1]));
    }
    acc
}

/// 곡선 경로 위 거리 d의 자리와 단위 진행 방향
fn route_at(pts: &[[f64; 3]], lens: &[f64], d: f64) -> ([f64; 3], [f64; 3]) {
    let n = pts.len();
    if n < 2 {
        return (pts.first().copied().unwrap_or([0.0; 3]), [0.0, 1.0, 0.0]);
    }
    let d = d.clamp(0.0, lens[n - 1]);
    let i = match lens.binary_search_by(|x| x.total_cmp(&d)) {
        Ok(i) => i.min(n - 2),
        Err(i) => i.saturating_sub(1).min(n - 2),
    };
    let l = (lens[i + 1] - lens[i]).max(1e-9);
    let f = (d - lens[i]) / l;
    let (a, b) = (pts[i], pts[i + 1]);
    let pos = [
        a[0] + (b[0] - a[0]) * f,
        a[1] + (b[1] - a[1]) * f,
        a[2] + (b[2] - a[2]) * f,
    ];
    let u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
    (pos, u)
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
    /// 구간을 시작할 때 외치는 시험 구호("정지", "기수 정렬", "비상" …). 없으면 빈 문자열
    #[serde(default)]
    pub call: String,
    /// 수업 데모에서 회차가 직접 붙인 설명(구호 뒤에 읽는다). 없으면 빈 문자열
    #[serde(default)]
    pub note: String,
    /// 방제 데모: 이 구간에서 살포 스위치를 켠다
    #[serde(default)]
    pub spray: bool,
    /// 수색·정찰 데모: 이 구간에서 짐벌 카메라 [아래로 숙인 각(도), 줌, 열화상(1/0)]
    #[serde(default)]
    pub camera: Option<[f64; 3]>,
    /// 수색 데모: 이 구간을 시작할 때 발견 보고(화면 가운데 조준점)
    #[serde(default)]
    pub report: bool,
    /// 수색 데모: 이 구간을 시작할 때 구조 물품 투하
    #[serde(default)]
    pub drop: bool,
    /// 방제 자동 비행: 살포하는 거리 범위 [시작, 끝](구간 시작점에서 수평 m, 경계 안 줄).
    /// 속도 연동 살포면 이 범위에서는 빨라지거나 느려지는 동안에도 뿌린다(없으면 일정한 속도일 때만)
    #[serde(default)]
    pub spray_span: Option<[f64; 2]>,
    /// FPV 데모: 이 구간을 시작할 때 아크로(true) ↔ 앵글(false)로 바꾼다
    #[serde(default)]
    pub acro: Option<bool>,
    /// 1종 데모: 이 구간을 시작할 때 GPS(true) ↔ 자세모드(false)로 바꾼다(정상접근 및 착륙은 자세모드)
    #[serde(default)]
    pub gps: Option<bool>,
    /// 1종 이륙 후 조종면 점검: 이 구간 동안 이 축의 스틱을 살짝 양쪽으로 움직여 기체가 따르는지 본다.
    /// 판정하는 정지비행이 아니다(`scored` false). 그 축의 "○○ 이상 무" 구호는 움직여 본 뒤, 다음 구간을 시작할 때 외친다
    #[serde(default)]
    pub stick_check: Option<StickAxis>,
    /// 정찰 데모: 이동하는 동안 기수를 좌우로 흔든다 [진폭(도), 주기(s)]. 길(위치)은 그대로, 기수만 흔든다.
    /// 처음·끝 3초는 0에서 커지고 0으로 줄어 끝 기수 = 시작 기수(직선) 또는 진행 방향(이어진 곡선)
    #[serde(default)]
    pub weave: Option<[f64; 2]>,
    /// 정찰 데모: 긴 이어진 곡선을 나눈 한 조각 [조각 시작 시각, 곡선 전체 시간](s). 속도(가감속)와 위빙은 곡선 전체로 이어진다
    /// (조각마다 멈추지 않는다: 이동 중에 짐벌만 바꾸려고 나눈 것)
    #[serde(default)]
    pub span: Option<[f64; 2]>,
    /// 정찰 데모: 이 조각 동안 기수를 진행 방향에서 이만큼(도, 오른쪽 +) 돌려 옆을 본다(위빙 대신, 처음·끝 `LOOK_RAMP_S`초는 서서히)
    #[serde(default)]
    pub look: Option<f64>,
}

/// 옆보기(`look`)로 기수를 돌리고 되돌리는 시간(s)
pub const LOOK_RAMP_S: f64 = 2.5;

/// 기수 흔들기(위빙) 몫(도): 사인을 1.6배 해서 ±1로 자른 꼴(양 끝에서 조금 머문다), 처음·끝 `WEAVE_FADE_S`초는 서서히
pub fn weave_offset(weave: [f64; 2], tau: f64, duration: f64) -> f64 {
    let [amp, period] = weave;
    if period <= 0.0 || amp == 0.0 {
        return 0.0;
    }
    let s = (1.6 * (std::f64::consts::TAU * tau / period).sin()).clamp(-1.0, 1.0);
    let fade = (tau / WEAVE_FADE_S)
        .min((duration - tau) / WEAVE_FADE_S)
        .clamp(0.0, 1.0);
    amp * s * fade
}
/// 위빙을 켜고 끄는 시간(s)
pub const WEAVE_FADE_S: f64 = 3.0;

/// 조종면 점검으로 움직여 보는 스틱(기능 이름)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StickAxis {
    /// 에일러론(좌우 기울기)
    Roll,
    /// 엘리베이터(앞뒤 기울기)
    Pitch,
    /// 러더(기수 회전)
    Yaw,
}

impl StickAxis {
    pub fn name(self) -> &'static str {
        match self {
            StickAxis::Roll => "에일러론",
            StickAxis::Pitch => "엘리베이터",
            StickAxis::Yaw => "러더",
        }
    }
}

/// 이륙 후 조종면 점검 순서와 구간 이름. 교육원 구호 순서(에일러론 → 엘리베이터 → 러더)를 따른다
/// (rules/curriculum-1jong.json 전체 코스 연결 비행의 구호 순서)
pub const STICK_CHECKS: [(StickAxis, &str); 3] = [
    (StickAxis::Roll, "에일러론 점검: 좌우로 살짝"),
    (StickAxis::Pitch, "엘리베이터 점검: 앞뒤로 살짝"),
    (StickAxis::Yaw, "러더 점검: 기수 좌우로 살짝"),
];
/// 조종면 점검 한 축의 시간(s): 앞 구호를 외치고, 스틱을 한쪽 → 반대쪽으로 살짝 움직였다 놓고, 기체가 멈추기를 기다린다
pub const STICK_CHECK_S: f64 = 3.5;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Course {
    pub base_alt_m: f64,
    pub segments: Vec<Segment>,
}

/// 시험관이 정하는 코스 방향. 시험장·시험관마다 다르므로 모든 경우를 데모·채점할 수 있게 한다.
/// 기본값(모두 false)은 삼각비행 왼쪽(B)부터, 원주비행 시계 방향(B → C → D), 비상착륙 오른쪽(F_right), 측풍접근 오른쪽(D).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ExamVariant {
    /// 삼각비행을 오른쪽(D지점)부터: A → D → A 상공 → B → A
    pub triangle_right_first: bool,
    /// 원주비행 반시계 방향: 이륙지점 → D → C → B → 이륙지점(기수 우측)
    pub circle_ccw: bool,
    /// 비상착륙을 왼쪽 비상착륙장(F_left)으로(이어서 정상접근도 그곳에서 출발)
    pub emergency_left: bool,
    /// 측풍접근을 왼쪽(B지점)에서: 바람이 왼쪽에서 불 때. 기수를 왼쪽(바람 쪽)으로 돌린 채 접근
    pub crosswind_left: bool,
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
    /// 코스 방향(삼각·원주·비상착륙장)
    #[serde(default)]
    pub variant: ExamVariant,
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
            variant: ExamVariant::default(),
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
    /// 다음 구간의 구호(없으면 구간 모양으로 정한다)
    call: Option<String>,
    /// 다음 구간의 회차 설명
    note: Option<String>,
    /// 방제 데모: 지금 살포 스위치(다음 구간들에 붙는다)
    spray: bool,
    camera: Option<[f64; 3]>,
    report: bool,
    drop: bool,
    /// 다음 구간의 살포 거리 범위(방제 자동 비행)
    spray_span: Option<[f64; 2]>,
    /// 다음 구간을 시작할 때 바꿀 비행 모드(FPV 아크로)
    acro: Option<bool>,
    /// 다음 구간을 시작할 때 바꿀 GPS ↔ 자세모드(1종 정상접근 및 착륙)
    gps: Option<bool>,
    /// 다음 구간에서 움직여 볼 조종면(이륙 후 조종면 점검)
    stick_check: Option<StickAxis>,
    /// 다음 이동 구간의 기수 흔들기(정찰 데모)
    weave: Option<[f64; 2]>,
    /// 다음 구간: 이어진 곡선의 조각([조각 시작 시각, 전체 시간]), 옆보기 각(정찰 데모)
    span: Option<[f64; 2]>,
    look: Option<f64>,
}

/// 기동을 시작할 때 복창하는 기동 이름
fn maneuver_call(id: &str) -> Option<&'static str> {
    Some(match id {
        "takeoff" => "이륙비행",
        "hover" => "공중 정지비행",
        "straight" => "직진 및 후진 수평비행",
        "triangle" => "삼각비행",
        "circle" => "원주비행",
        "emergency" => "비상조작",
        "normal_landing" => "정상접근 및 착륙",
        "crosswind_landing" => "측풍접근 및 착륙",
        _ => return None,
    })
}

fn is_translation(p: &Path) -> bool {
    matches!(p, Path::Line { .. } | Path::Arc { .. } | Path::Route { .. })
}

/// 구호를 따로 정하지 않은 구간의 기본 구호
fn default_call(path: &Path, heading_from: f64) -> String {
    match path {
        Path::Line { from, to }
            if (from[2] - to[2]).abs() > 1e-6
                && (from[0] - to[0]).hypot(from[1] - to[1]) < 0.05 =>
        {
            if from[2] < NEAR_M {
                "이륙"
            } else if to[2] < NEAR_M {
                "착륙"
            } else if to[2] > from[2] {
                "상승"
            } else {
                "하강"
            }
            .into()
        }
        Path::Yaw { to_deg, .. } => {
            if wrap_deg(*to_deg).abs() < 1.0 {
                "기수 정렬".into()
            } else if *to_deg - heading_from < 0.0 {
                "기수 좌측".into()
            } else {
                "기수 우측".into()
            }
        }
        _ => String::new(),
    }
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
        // 구호: 기동이 바뀌면 기동 이름, 이동하다 멈추면 "정지", 그다음 이 구간의 구호
        let prev = self.segs.last();
        let mut words: Vec<String> = vec![];
        if let Some(name) = maneuver_call(&self.maneuver) {
            if prev.is_none_or(|p| p.maneuver != self.maneuver) {
                words.push(name.into());
            }
        }
        let stopped = prev.is_some_and(|p| is_translation(&p.path))
            && !is_translation(&path)
            && self.pos[2] > NEAR_M;
        if stopped {
            words.push("정지".into());
        }
        let own = self
            .call
            .take()
            .unwrap_or_else(|| default_call(&path, self.heading));
        if !own.is_empty() && !words.contains(&own) {
            words.push(own);
        }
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
            call: words.join(", "),
            note: self.note.take().unwrap_or_default(),
            spray: self.spray,
            camera: self.camera,
            report: std::mem::take(&mut self.report),
            drop: std::mem::take(&mut self.drop),
            spray_span: self.spray_span.take(),
            acro: self.acro.take(),
            gps: self.gps.take(),
            stick_check: self.stick_check.take(),
            weave: self.weave.take(),
            span: self.span.take(),
            look: self.look.take(),
        });
        self.t += duration;
        self.pos = end;
        self.heading = end_heading;
    }

    /// 다음 구간의 구호를 정한다
    fn say(&mut self, call: &str) -> &mut Self {
        self.call = Some(call.into());
        self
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

/// 코스 좌표와 기준값(기동 생성용)
struct Ctx {
    h_pt: [f64; 2],
    a: [f64; 2],
    b: [f64; 2],
    d: [f64; 2],
    e: [f64; 2],
    f: [f64; 2],
    /// 기준고도
    h: f64,
    rise: f64,
    r: f64,
    climb: f64,
    pause_alt: f64,
    emergency_factor: f64,
    v: f64,
    hs: f64,
    circle_mps: f64,
    variant: ExamVariant,
    /// 자세모드로 해야 하는 기동(규정팩 maneuvers 중 mode = "atti")
    atti: Vec<String>,
}

impl Ctx {
    fn new(rules: &RulesPack, o: &CourseOptions) -> Self {
        let p = |n: &str| rules.point(n).unwrap_or([0.0, 0.0]);
        let tol = &rules.tolerances;
        Self {
            h_pt: p("H"),
            a: p("A"),
            b: p("B"),
            d: p("D"),
            e: p("E"),
            f: p(if o.variant.emergency_left {
                "F_left"
            } else {
                "F_right"
            }),
            h: o.base_alt_m,
            rise: tol.triangle_rise_m,
            r: tol.circle_radius_m,
            climb: tol.emergency_climb_m,
            pause_alt: tol.emergency_pause_altitude_m,
            emergency_factor: tol.emergency_speed_factor,
            v: o.cruise_mps,
            hs: o.hover_s,
            circle_mps: o.circle_mps,
            variant: o.variant,
            atti: rules
                .maneuvers
                .iter()
                .filter(|m| m.mode == "atti")
                .map(|m| m.id.clone())
                .collect(),
        }
    }
}

const NEAR_M: f64 = 0.05;

impl Builder {
    fn near_xy(&self, xy: [f64; 2]) -> bool {
        (self.pos[0] - xy[0]).hypot(self.pos[1] - xy[1]) < NEAR_M
    }
    fn on_ground(&self) -> bool {
        self.pos[2] < NEAR_M
    }

    /// 이착륙장에서 시동 → 기준고도까지 상승 → 호버링
    fn takeoff_to(&mut self, alt: f64, hover_s: f64) {
        self.maneuver = "takeoff".into();
        self.say("시동").hover(2.0, "이착륙장에서 시동");
        self.up(alt, "이륙: 기준고도까지 수직 상승");
        if hover_s >= 5.0 {
            // 시험: 이륙 후 정지한 채 에일러론·엘리베이터·러더를 하나씩 살짝 움직여 기체가 따르는지 보고,
            // 확인한 뒤에 "○○ 이상 무"를 외친다. 구호는 다음 구간을 시작할 때(움직임을 마친 뒤) 외친다.
            // 첫 점검 구간은 상승을 마친 "정지"로 시작한다(자동)
            let mut done: Option<StickAxis> = None;
            for (axis, label) in STICK_CHECKS {
                if let Some(d) = done {
                    self.say(&format!("{} 이상 무", d.name()));
                }
                self.stick_check = Some(axis);
                let (p, h) = (self.pos, self.heading);
                // 판정하는 정지비행이 아니다(스틱을 일부러 움직이는 구간)
                self.push(label, Path::Hold, STICK_CHECK_S, 0.0, false, p, h);
                done = Some(axis);
            }
            if let Some(d) = done {
                self.say(&format!("{} 이상 무", d.name()));
            }
            self.hover(hover_s, "이륙 후 호버링");
        } else {
            self.hover(hover_s, "이륙 후 호버링");
        }
    }

    /// 공중이 아니면 이륙, 그다음 지점 상공(고도 z)으로
    /// 이동 구간의 구호는 설명에서 만든다: "A지점으로 이동" → "A지점 이동"
    fn ensure_air_at(&mut self, c: &Ctx, xy: [f64; 2], z: f64, label: &str) {
        if self.on_ground() {
            let m = std::mem::take(&mut self.maneuver);
            self.takeoff_to(c.h, 3.0);
            self.maneuver = m;
        }
        if !self.near_xy(xy) || (self.pos[2] - z).abs() > NEAR_M {
            let call = label
                .replace("으로 이동", " 이동")
                .replace("로 이동", " 이동");
            self.say(&call).xy(xy, z, c.v, label);
        }
    }

    /// 지점에 착지해 있지 않으면 그 지점으로 가서 착륙
    fn ensure_ground_at(&mut self, c: &Ctx, xy: [f64; 2], label: &str) {
        if self.on_ground() && self.near_xy(xy) {
            return;
        }
        self.ensure_air_at(c, xy, c.h, label);
        self.up(0.0, "착륙");
        self.hover(2.0, "착지");
    }

    fn face(&mut self, deg: f64, label: &str) {
        if wrap_deg(self.heading - deg).abs() > 1.0 {
            self.yaw(deg, label);
        }
    }

    fn m_hover(&mut self, c: &Ctx) {
        self.maneuver = "hover".into();
        let (h, hs) = (c.h, c.hs);
        self.ensure_air_at(c, c.a, h, "A지점으로 이동");
        self.face(0.0, "기수 전방");
        self.hover(hs, "A지점 호버링 5초");
        self.yaw(-90.0, "기수 좌측 90°");
        self.hover(hs, "좌측 호버링 5초");
        self.yaw(90.0, "기수 우측 180°");
        self.hover(hs, "우측 호버링 5초");
        self.yaw(0.0, "기수 전방(좌측 90°)");
        self.hover(hs, "전방 호버링 5초");
    }

    fn m_straight(&mut self, c: &Ctx) {
        self.maneuver = "straight".into();
        let (h, hs, v) = (c.h, c.hs, c.v);
        self.ensure_air_at(c, c.a, h, "A지점으로 이동");
        self.face(0.0, "기수 전방");
        self.say("직진").xy(c.e, h, v, "전진 40m (A → E)");
        self.hover(4.0, "E지점 호버링 3~5초");
        self.say("후진").xy(c.a, h, v, "후진 비행 (E → A)");
        self.hover(hs, "A지점 호버링 5초");
    }

    fn m_triangle(&mut self, c: &Ctx) {
        self.maneuver = "triangle".into();
        let (h, hs, v) = (c.h, c.hs, c.v);
        self.ensure_air_at(c, c.a, h, "A지점으로 이동");
        self.face(0.0, "기수 전방");
        // 왼쪽(B)부터: A → B → A 상공 → D → A, 오른쪽(D)부터: A → D → A 상공 → B → A
        let (p1, n1, p2, n2, side) = if c.variant.triangle_right_first {
            (c.d, "D", c.b, "B", "우측")
        } else {
            (c.b, "B", c.d, "D", "좌측")
        };
        self.say(&format!("{side} 수평 이동"))
            .xy(p1, h, v, &format!("수평 비행 A → {n1}"));
        self.hover(hs, &format!("{n1}지점 호버링 5초"));
        self.say("대각선 상승").xy(
            c.a,
            h + c.rise,
            v,
            &format!("45° 대각선 상승 {n1} → A(+7.5m)"),
        );
        self.hover(hs, "A지점 상공 호버링 5초");
        self.say("대각선 하강")
            .xy(p2, h, v, &format!("45° 대각선 하강 A → {n2}"));
        self.hover(hs, &format!("{n2}지점 호버링 5초"));
        self.say(&format!("{side} 수평 이동"))
            .xy(c.a, h, v, &format!("수평 비행 {n2} → A"));
        self.hover(hs, "A지점 호버링 5초");
    }

    fn m_circle(&mut self, c: &Ctx) {
        self.maneuver = "circle".into();
        let (h, hs) = (c.h, c.hs);
        self.ensure_air_at(c, c.h_pt, h, "이륙지점 상공으로 이동");
        // 시계 방향(B부터)은 기수를 왼쪽으로, 반시계(D부터)는 오른쪽으로 둔 채 원을 돈다(러더턴)
        let ccw = c.variant.circle_ccw;
        let (nose, turn, order) = if ccw {
            (90.0, "기수 우측 90°", "D → C → B")
        } else {
            (-90.0, "기수 좌측 90°", "B → C → D")
        };
        self.face(nose, turn);
        self.hover(hs, "이륙지점 호버링 5초");
        // 이륙지점은 A 기준 방위 180°. 시계: 180 → 270(B) → 360(C) → 450(D) → 540, 반시계: 180 → 90(D) → 0(C) → -90(B) → -180
        let phi_h = azimuth(c.a, c.h_pt);
        let phi_end = if ccw { phi_h - 360.0 } else { phi_h + 360.0 };
        self.say("원주비행 출발").arc(
            c.a,
            c.r,
            phi_h,
            phi_end,
            c.circle_mps,
            &format!("원주비행(러더턴) {order} → 이륙지점"),
        );
        self.heading = nose;
        self.hover(hs, "이륙지점 호버링 5초");
        self.yaw(0.0, "기수 전방");
        self.hover(hs, "전방 호버링 5초");
    }

    fn m_emergency(&mut self, c: &Ctx) {
        self.maneuver = "emergency".into();
        let (h, v) = (c.h, c.v);
        self.ensure_air_at(c, c.h_pt, h, "이륙지점 상공으로 이동");
        self.face(0.0, "기수 전방");
        self.say("2미터 상승")
            .up(h + c.climb, "기준고도에서 2m 상승");
        self.hover(3.0, "호버링, \"비상\" 구호 대기");
        self.say("비상").xy(
            c.f,
            c.pause_alt * 0.7,
            v * c.emergency_factor,
            "비상: 1.5배 속도로 비상착륙장 직선 하강",
        );
        self.say("위치 수정")
            .hover(1.5, "착륙장 1m 이내 일시 정지·위치 수정");
        self.up(0.0, "즉시 착륙");
        self.hover(2.0, "착지");
    }

    fn m_normal_landing(&mut self, c: &Ctx) {
        self.maneuver = "normal_landing".into();
        let (h, hs, v) = (c.h, c.hs, c.v);
        self.ensure_ground_at(c, c.f, "비상착륙장으로 이동");
        // 비상착륙장에서 GPS 이상을 가정해 자세모드(ATTI)로 바꾼 뒤 다시 이륙해 이착륙장으로 돌아온다
        if c.atti.iter().any(|a| a == "normal_landing") {
            self.gps = Some(false);
            self.say("자세 모드 전환")
                .hover(2.0, "GPS → 자세모드(ATTI) 전환 확인");
        }
        self.up(h, "비상착륙장에서 이륙(자세모드)");
        self.hover(hs, "호버링 5초");
        self.say("정상 접근")
            .xy(c.h_pt, h, v, "이륙지점까지 수평 비행");
        self.hover(hs, "이륙지점 호버링 5초");
        self.up(0.0, "정상 착륙");
        self.hover(2.0, "착지");
    }

    fn m_crosswind(&mut self, c: &Ctx) {
        self.maneuver = "crosswind_landing".into();
        let (h, hs, v) = (c.h, c.hs, c.v);
        self.ensure_ground_at(c, c.h_pt, "이륙지점으로 이동");
        // 정상접근을 자세모드로 마쳤으면 이착륙장에서 GPS 모드로 되돌린 뒤 측풍접근
        if c.atti.iter().any(|a| a == "normal_landing") {
            self.gps = Some(true);
            self.say("GPS 모드 전환")
                .hover(2.0, "자세모드 → GPS 전환 확인(초록불)");
        }
        self.face(0.0, "기수 전방");
        self.up(h, "이륙");
        // 바람이 불어오는 쪽 지점(오른쪽 D 또는 왼쪽 B)으로 가서 기수를 바람 쪽으로 돌린다
        let (p, n, nose, side) = if c.variant.crosswind_left {
            (c.b, "B", -90.0, "좌측")
        } else {
            (c.d, "D", 90.0, "우측")
        };
        self.say(&format!("{n}지점 이동")).xy(
            p,
            h,
            v,
            &format!("기수 유지한 채 {n}지점으로 직선 이동"),
        );
        self.say("기수 바람 방향")
            .yaw(nose, &format!("기수를 바람 방향({side})으로 90°"));
        self.hover(hs, &format!("{n}지점 호버링 5초"));
        self.say("측풍 접근")
            .xy(c.h_pt, h, v, "기수 유지한 채 이륙지점으로 직선 비행");
        self.hover(hs, "이륙지점 호버링 5초");
        self.up(0.0, "착륙");
        self.hover(2.0, "종료");
    }

    fn maneuver_by_id(&mut self, c: &Ctx, id: &str) -> bool {
        match id {
            "takeoff" => self.takeoff_to(c.h, c.hs),
            "hover" => self.m_hover(c),
            "straight" => self.m_straight(c),
            "triangle" => self.m_triangle(c),
            "circle" => self.m_circle(c),
            "emergency" => self.m_emergency(c),
            "normal_landing" => self.m_normal_landing(c),
            "crosswind_landing" => self.m_crosswind(c),
            _ => return false,
        }
        true
    }
}

const EXAM_ORDER: [&str; 8] = [
    "takeoff",
    "hover",
    "straight",
    "triangle",
    "circle",
    "emergency",
    "normal_landing",
    "crosswind_landing",
];

/// 규정팩으로 1종 실기시험 전체 기동 순서를 만든다. 삼각비행 시작 쪽·원주비행 방향·비상착륙장은
/// `o.variant`로 정한다(기본: 삼각 B부터, 원주 시계 B→C→D, 비상착륙 오른쪽, 측풍접근 오른쪽 D지점).
pub fn exam_course(rules: &RulesPack, o: CourseOptions) -> Course {
    let c = Ctx::new(rules, &o);
    let mut bd = Builder {
        o,
        segs: vec![],
        pos: [c.h_pt[0], c.h_pt[1], 0.0],
        heading: 0.0,
        t: 0.0,
        maneuver: String::new(),
        call: None,
        note: None,
        spray: false,
        camera: None,
        report: false,
        drop: false,
        spray_span: None,
        acro: None,
        gps: None,
        stick_check: None,
        weave: None,
        span: None,
        look: None,
    };
    for id in EXAM_ORDER {
        bd.maneuver_by_id(&c, id);
    }
    Course {
        base_alt_m: c.h,
        segments: bd.segs,
    }
}

/// 수업(커리큘럼 회차)용 데모 동작. 커리큘럼 JSON의 `demo` 배열 한 칸.
/// 좌표 이름은 규정팩 지점(H, A, B, C, D, E, F_right …), 이동량은 조종자 기준(dx 오른쪽, dy 앞쪽, m).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum DemoOp {
    /// 시작 위치(지상). 첫 동작일 때만 의미가 있다. 기본은 H, 기수 0.
    /// `xy`가 있으면 지점 이름 대신 그 좌표(방제 연습장처럼 시험장 밖)
    Start {
        #[serde(default)]
        at: String,
        #[serde(default)]
        heading: f64,
        #[serde(default)]
        xy: Option<[f64; 2]>,
        /// 공중에서 시작(자동 비행: 지금 고도, 스키드 기준). 0이면 지상
        #[serde(default)]
        z: f64,
    },
    /// 방제 데모: 살포 스위치를 켜고 끈다(다음 구간부터)
    Spray { on: bool },
    /// FPV 데모: 아크로 ↔ 앵글 모드로 바꾼다(다음 구간을 시작할 때)
    Acro { on: bool },
    /// 시동 → 고도까지 상승 → 잠시 호버링
    Takeoff {
        alt: f64,
        #[serde(default)]
        label: Option<String>,
    },
    Hover {
        s: f64,
        #[serde(default)]
        label: Option<String>,
    },
    /// 제자리 상승·하강
    Alt {
        z: f64,
        #[serde(default)]
        label: Option<String>,
    },
    /// 지점 상공으로(고도 생략 시 지금 고도)
    Goto {
        to: String,
        #[serde(default)]
        z: Option<f64>,
        #[serde(default)]
        speed: Option<f64>,
        #[serde(default)]
        label: Option<String>,
    },
    /// 지금 위치에서 조종자 기준으로 이동
    Move {
        #[serde(default)]
        dx: f64,
        #[serde(default)]
        dy: f64,
        #[serde(default)]
        speed: Option<f64>,
        #[serde(default)]
        label: Option<String>,
    },
    /// 지정한 좌표 [x, y, 스키드 고도]로 곧장 날기(FPV 코스 데모). `face`면 먼저 그쪽으로 기수를 돌린다
    Fly {
        to: [f64; 3],
        #[serde(default)]
        speed: Option<f64>,
        #[serde(default = "yes")]
        face: bool,
        #[serde(default)]
        label: Option<String>,
        /// 방제 자동 비행: 이 이동에서 살포하는 거리 범위(속도 연동 살포일 때)
        #[serde(default)]
        spray_span: Option<[f64; 2]>,
        /// 정찰 데모: 이동하는 동안 기수를 좌우로 흔든다 [진폭(도), 주기(s)]
        #[serde(default)]
        weave: Option<[f64; 2]>,
    },
    /// 수색·정찰 데모: 짐벌 카메라(아래로 숙인 각, 줌, 열화상). 다음 구간부터
    Camera {
        pitch: f64,
        #[serde(default = "one")]
        zoom: f64,
        #[serde(default)]
        thermal: bool,
    },
    /// 수색 데모: 제자리에서 화면 가운데 조준점으로 발견 보고
    Report {
        #[serde(default)]
        label: Option<String>,
    },
    /// FPV 레이싱 선: 점들을 매끄럽게 이은 길을 멈추지 않고 달린다(기수는 진행 방향)
    Route {
        pts: Vec<[f64; 3]>,
        #[serde(default)]
        speed: Option<f64>,
        #[serde(default)]
        label: Option<String>,
        /// 정찰 데모: 기수를 진행 방향 둘레로 좌우로 흔든다 [진폭(도), 주기(s)]
        #[serde(default)]
        weave: Option<[f64; 2]>,
        /// 정찰 데모: 곡선 위 이 거리들에서 짐벌·옆보기를 바꾼다(멈추지 않고 이어 난다, 조각마다 구간이 하나씩)
        #[serde(default)]
        parts: Vec<RoutePart>,
    },
    /// 수색 데모: 제자리에서 구조 물품 투하
    Drop {
        #[serde(default)]
        label: Option<String>,
    },
    /// 기수 방위(도, 0 = 전방, 오른쪽 +)
    Yaw {
        deg: f64,
        #[serde(default)]
        label: Option<String>,
    },
    /// 제자리 착륙(`z`: 내려앉을 바닥 높이 — 옥상 이착륙장이면 옥상 높이)
    Land {
        #[serde(default)]
        label: Option<String>,
        #[serde(default)]
        z: f64,
    },
    /// 시험 기동 전체(takeoff, hover, straight, triangle, circle, emergency, normal_landing, crosswind_landing)
    Maneuver { id: String },
}

/// 이어진 곡선 한 조각의 시작: 곡선 시작에서 잰 거리(m)부터 이 짐벌(아래로 숙인 각·줌)로, `look`이 있으면 기수를 진행 방향에서
/// 그만큼(도, 오른쪽 +) 돌려 옆을 본다(위빙 대신)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RoutePart {
    pub at: f64,
    pub pitch: f64,
    #[serde(default = "one")]
    pub zoom: f64,
    #[serde(default)]
    pub look: Option<f64>,
    #[serde(default)]
    pub label: Option<String>,
}

fn yes() -> bool {
    true
}
fn one() -> f64 {
    1.0
}

/// 수업 데모 경로. 첫 동작이 `start`가 아니면 H지점 지상에서 시작한다.
/// 코스 방향(`o.variant`)을 따른다: 시험 기동(`maneuver`)은 그 방향으로 날고, 비상착륙을 왼쪽으로 하면
/// 회차가 적은 비상착륙장(F_right)도 왼쪽(F_left)으로 바꿔 읽는다.
pub fn lesson_course(
    rules: &RulesPack,
    ops: &[DemoOp],
    o: CourseOptions,
) -> Result<Course, String> {
    let c = Ctx::new(rules, &o);
    let emergency_left = o.variant.emergency_left;
    let point = |n: &str| {
        let n = match n {
            "F_right" if emergency_left => "F_left",
            "F_left" if emergency_left => "F_right",
            _ => n,
        };
        rules
            .point(n)
            .ok_or_else(|| format!("규정팩에 {n}지점이 없습니다"))
    };
    let (start, heading) = match ops.first() {
        Some(DemoOp::Start {
            xy: Some(xy),
            heading,
            ..
        }) => (*xy, *heading),
        Some(DemoOp::Start { at, heading, .. }) => (point(at)?, *heading),
        _ => (c.h_pt, 0.0),
    };
    let start_z = match ops.first() {
        Some(DemoOp::Start { z, .. }) => z.max(0.0),
        _ => 0.0,
    };
    let mut bd = Builder {
        o,
        segs: vec![],
        pos: [start[0], start[1], start_z],
        heading,
        t: 0.0,
        maneuver: String::new(),
        call: None,
        note: None,
        spray: false,
        camera: None,
        report: false,
        drop: false,
        spray_span: None,
        acro: None,
        gps: None,
        stick_check: None,
        weave: None,
        span: None,
        look: None,
    };
    let txt = |l: &Option<String>, d: &str| l.clone().unwrap_or_else(|| d.to_string());
    // 바로 상승하는 동작으로 시작하면 시동(CSC) 시간을 먼저 둔다
    let first = ops.iter().find(|op| {
        !matches!(
            op,
            DemoOp::Start { .. }
                | DemoOp::Spray { .. }
                | DemoOp::Acro { .. }
                | DemoOp::Camera { .. }
        )
    });
    let has_takeoff = matches!(first, Some(DemoOp::Takeoff { .. }))
        || matches!(first, Some(DemoOp::Maneuver { id }) if id == "takeoff");
    // 공중에서 시작하는 자동 비행은 시동·이륙이 없다
    if !has_takeoff && start_z < 0.3 {
        bd.maneuver = "takeoff".into();
        bd.say("시동").hover(2.0, "이착륙장에서 시동");
    }
    for op in ops {
        // 회차가 직접 붙인 설명은 구호 뒤에 읽는다
        let note = match op {
            DemoOp::Takeoff { label, .. }
            | DemoOp::Hover { label, .. }
            | DemoOp::Alt { label, .. }
            | DemoOp::Goto { label, .. }
            | DemoOp::Move { label, .. }
            | DemoOp::Yaw { label, .. }
            | DemoOp::Fly { label, .. }
            | DemoOp::Report { label }
            | DemoOp::Drop { label }
            | DemoOp::Route { label, .. }
            | DemoOp::Land { label, .. } => label.clone(),
            _ => None,
        };
        match op {
            DemoOp::Start { .. } => {}
            DemoOp::Spray { on } => bd.spray = *on,
            DemoOp::Acro { on } => bd.acro = Some(*on),
            DemoOp::Camera {
                pitch,
                zoom,
                thermal,
            } => bd.camera = Some([*pitch, *zoom, if *thermal { 1.0 } else { 0.0 }]),
            DemoOp::Report { label } => {
                bd.maneuver = "lesson".into();
                bd.note = note;
                bd.call = Some(String::new());
                bd.report = true;
                bd.hover(2.5, &txt(label, "발견 보고"));
            }
            DemoOp::Route {
                pts,
                speed,
                label,
                weave,
                parts,
            } => {
                bd.maneuver = "lesson".into();
                bd.note = note;
                bd.call = Some(String::new());
                bd.weave = *weave;
                let mut all = vec![bd.pos];
                all.extend(pts.iter().copied());
                let lens = route_lengths(&all);
                let total = *lens.last().unwrap_or(&0.0);
                let v = speed.unwrap_or(c.v);
                let end = *all.last().unwrap();
                let (_, u) = route_at(&all, &lens, total);
                let end_heading = if u[0].hypot(u[1]) > 1e-6 {
                    u[0].atan2(u[1]).to_degrees()
                } else {
                    bd.heading
                };
                let full = trapezoid_time(total, v);
                // 조각: 곡선 안쪽(양 끝 1m 안은 뺌)의 나눌 거리만, 차례대로
                let mut cuts: Vec<&RoutePart> = parts
                    .iter()
                    .filter(|p| p.at > 1.0 && p.at < total - 1.0)
                    .collect();
                cuts.sort_by(|a, b| a.at.total_cmp(&b.at));
                if cuts.is_empty() {
                    bd.push(
                        &txt(label, "레이싱 선"),
                        Path::Route { pts: all },
                        full,
                        v,
                        false,
                        end,
                        end_heading,
                    );
                } else {
                    let thermal = bd.camera.map_or(0.0, |c| c[2]);
                    let mut t_prev = 0.0;
                    let mut name = txt(label, "레이싱 선");
                    let mut look = None;
                    for k in 0..=cuts.len() {
                        let (t_next, at, h) = if k < cuts.len() {
                            let tn = trapezoid_tau(cuts[k].at, total, v);
                            let (p, u) = route_at(&all, &lens, cuts[k].at);
                            (tn, p, u[0].atan2(u[1]).to_degrees())
                        } else {
                            (full, end, end_heading)
                        };
                        bd.weave = *weave;
                        bd.span = Some([t_prev, full]);
                        bd.look = look;
                        bd.call = Some(String::new());
                        bd.push(
                            &name,
                            Path::Route { pts: all.clone() },
                            (t_next - t_prev).max(1e-3),
                            v,
                            false,
                            at,
                            h,
                        );
                        if let Some(c) = cuts.get(k) {
                            bd.camera = Some([c.pitch, c.zoom, thermal]);
                            name = txt(&c.label, &name);
                            look = c.look;
                        }
                        t_prev = t_next;
                    }
                }
            }
            DemoOp::Drop { label } => {
                bd.maneuver = "lesson".into();
                bd.note = note;
                bd.call = Some(String::new());
                bd.drop = true;
                bd.hover(3.0, &txt(label, "구조 물품 투하"));
            }
            DemoOp::Takeoff { alt, label } => {
                bd.maneuver = "takeoff".into();
                bd.say("시동").hover(2.0, "시동(CSC)");
                bd.note = note;
                bd.up(*alt, &txt(label, "수직 상승"));
                bd.hover(2.0, "호버링");
            }
            DemoOp::Hover { s, label } => {
                bd.maneuver = "lesson".into();
                bd.note = note;
                bd.hover(*s, &txt(label, "호버링"));
            }
            DemoOp::Alt { z, label } => {
                bd.maneuver = "lesson".into();
                let d = if *z > bd.pos[2] { "상승" } else { "하강" };
                bd.note = note;
                bd.up(*z, &txt(label, d));
            }
            DemoOp::Goto {
                to,
                z,
                speed,
                label,
            } => {
                bd.maneuver = "lesson".into();
                let p = point(to)?;
                let z = z.unwrap_or(bd.pos[2]);
                let name = rules
                    .course
                    .points
                    .get(to.as_str())
                    .map(|q| q.label.clone());
                let call = match to.as_str() {
                    "H" => "이착륙장 이동".to_string(),
                    t if t.len() == 1 => format!("{t}지점 이동"),
                    _ => format!("{} 이동", name.unwrap_or_else(|| to.clone())),
                };
                bd.note = note;
                bd.say(&call).xy(
                    p,
                    z,
                    speed.unwrap_or(c.v),
                    &txt(label, &format!("{to}지점으로 이동")),
                );
            }
            DemoOp::Move {
                dx,
                dy,
                speed,
                label,
            } => {
                bd.maneuver = "lesson".into();
                let p = [bd.pos[0] + dx, bd.pos[1] + dy];
                let z = bd.pos[2];
                // 조종자 기준 방향(기수와 관계없이)
                let call = if dy.abs() >= dx.abs() {
                    if *dy > 0.0 {
                        "전진"
                    } else {
                        "후진"
                    }
                } else if *dx > 0.0 {
                    "우측 이동"
                } else {
                    "좌측 이동"
                };
                bd.note = note;
                bd.say(call)
                    .xy(p, z, speed.unwrap_or(c.v), &txt(label, "이동"));
            }
            DemoOp::Fly {
                to,
                speed,
                face,
                label,
                spray_span,
                weave,
            } => {
                bd.maneuver = "lesson".into();
                let (dx, dy) = (to[0] - bd.pos[0], to[1] - bd.pos[1]);
                if *face && dx.hypot(dy) > 0.5 {
                    // 가는 쪽으로 기수(짧은 쪽으로 돈다)
                    let bearing = dx.atan2(dy).to_degrees();
                    let turn = wrap_deg(bearing - bd.heading);
                    if turn.abs() > 5.0 {
                        let to_deg = bd.heading + turn;
                        bd.call = Some(String::new());
                        bd.yaw(to_deg, "가는 쪽으로 기수 돌리기");
                    }
                }
                bd.note = note;
                bd.call = Some(String::new());
                bd.spray_span = *spray_span;
                bd.weave = *weave;
                bd.line(*to, speed.unwrap_or(c.v), &txt(label, "이동"));
            }
            DemoOp::Yaw { deg, label } => {
                bd.maneuver = "lesson".into();
                bd.note = note;
                // 데모 조종사가 주는 목표 기수는 짧은 쪽으로 돈다(0~359°로 받은 지금 기수와 ±180° 목표가 섞여도 헛바퀴 없이).
                // 정확히 180°는 그대로 둔다(시험 기동 "기수 우측 180°"처럼 방향을 정해 둔 것)
                let d = *deg - bd.heading;
                let to = if d.abs() > 180.0 {
                    bd.heading + wrap_deg(d)
                } else {
                    *deg
                };
                bd.yaw(to, &txt(label, "기수 전환"));
            }
            DemoOp::Land { label, z } => {
                bd.maneuver = "lesson".into();
                bd.note = note;
                bd.up(z.max(0.0), &txt(label, "착륙"));
                bd.hover(2.0, "착지 후 스로틀 내려 시동 끄기");
            }
            DemoOp::Maneuver { id } => {
                if !bd.maneuver_by_id(&c, id) {
                    return Err(format!("알 수 없는 기동: {id}"));
                }
            }
        }
    }
    if bd.segs.is_empty() {
        return Err("데모 동작이 없습니다".into());
    }
    Ok(Course {
        base_alt_m: c.h,
        segments: bd.segs,
    })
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
            Path::Route { pts } => {
                let lens = route_lengths(pts);
                let total = *lens.last().unwrap_or(&0.0);
                // 나눈 조각이면 곡선 전체의 가감속으로(조각 사이에서 멈추지 않는다)
                let (d, v) = trapezoid(tau + s.span.map_or(0.0, |p| p[0]), total, s.speed);
                let (pos, u) = route_at(pts, &lens, d);
                rp.pos = pos;
                rp.vel = [u[0] * v, u[1] * v, u[2] * v];
                if u[0].hypot(u[1]) > 1e-6 {
                    rp.heading_deg = u[0].atan2(u[1]).to_degrees();
                    // 조금 앞 방향과 견주어 기수 각속도(곡선을 따라 미리 돌린다)
                    let ahead = (v * 0.2).max(0.3);
                    let (_, u2) = route_at(pts, &lens, d + ahead);
                    if u2[0].hypot(u2[1]) > 1e-6 && v > 0.1 {
                        let dh = wrap_deg(u2[0].atan2(u2[1]).to_degrees() - rp.heading_deg);
                        rp.yaw_rate_dps = dh / (ahead / v);
                    }
                }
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
        // 정찰 데모 위빙: 길은 그대로, 기수만 흔든다(각속도는 앞뒤 차로)
        // 나눈 조각이면 곡선 전체 시간으로 이어 흔든다. 옆보기 조각은 위빙에서 옆보기 각으로 서서히 옮겨 갔다 돌아온다
        if is_translation(&s.path) && (s.weave.is_some() || s.look.is_some()) {
            let [t_off, full] = s.span.unwrap_or([0.0, s.duration]);
            let dur = s.duration;
            let off = |tau: f64| {
                let tau = tau.clamp(0.0, dur);
                let w = s.weave.map_or(0.0, |w| weave_offset(w, tau + t_off, full));
                match s.look {
                    Some(look) => {
                        let b = (tau / LOOK_RAMP_S)
                            .min((dur - tau) / LOOK_RAMP_S)
                            .clamp(0.0, 1.0);
                        // 부드럽게(처음·끝 각속도 0)
                        let b = b * b * (3.0 - 2.0 * b);
                        w + (look - w) * b
                    }
                    None => w,
                }
            };
            let h = 0.01;
            rp.heading_deg += off(tau);
            rp.yaw_rate_dps += (off(tau + h) - off(tau - h)) / (2.0 * h);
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

/// 사다리꼴 속도 프로파일에서 거리 d에 닿는 시각(이분법)
fn trapezoid_tau(d: f64, len: f64, v: f64) -> f64 {
    let (mut lo, mut hi) = (0.0, trapezoid_time(len, v));
    for _ in 0..60 {
        let mid = 0.5 * (lo + hi);
        if trapezoid(mid, len, v).0 < d {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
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
    fn exam_callouts_follow_the_course() {
        let c = course();
        for s in &c.segments {
            println!("{:<20} {:<40} | {}", s.maneuver, s.label, s.call);
        }
        let calls: Vec<&str> = c.segments.iter().map(|s| s.call.as_str()).collect();
        let all = calls.join(" / ");
        // 기동마다 이름을 한 번 복창한다
        for name in [
            "이륙비행",
            "공중 정지비행",
            "직진 및 후진 수평비행",
            "삼각비행",
            "원주비행",
            "비상조작",
        ] {
            let n = calls
                .iter()
                .filter(|c| c.split(", ").next() == Some(name))
                .count();
            assert_eq!(n, 1, "{name}: {all}");
        }
        for w in [
            "시동",
            "이륙",
            "에일러론 이상 무",
            "기수 좌측",
            "기수 우측",
            "기수 정렬",
            "직진",
            "후진",
            "원주비행 출발",
            "비상",
            "착륙",
        ] {
            assert!(all.contains(w), "{w} 구호 없음: {all}");
        }
        // 이동하다 멈추는 곳마다 "정지"
        for w in c.segments.windows(2) {
            let moved = matches!(w[0].path, Path::Line { .. } | Path::Arc { .. });
            let stays = matches!(w[1].path, Path::Hold | Path::Yaw { .. });
            if moved && stays && w[1].start[2] > 0.5 {
                assert!(
                    w[1].call.contains("정지"),
                    "{} → {}: {:?}",
                    w[0].label,
                    w[1].label,
                    w[1].call
                );
            }
        }
        // 정지비행 5초 구간은 구호가 짧아야 초 세기와 겹치지 않는다
        for s in c.segments.iter().filter(|s| s.label.ends_with(" 5초")) {
            assert!(s.call.chars().count() <= 10, "{}: {}", s.label, s.call);
        }
    }

    /// 이륙 후 조종면 점검: 정지 → 에일러론 점검 → "에일러론 이상 무" + 엘리베이터 점검 → "엘리베이터 이상 무" + 러더 점검
    /// → "러더 이상 무" + 판정하는 호버링. 구호는 그 축을 움직여 본 뒤(다음 구간을 시작할 때) 외친다
    #[test]
    fn takeoff_checks_each_stick_before_its_callout() {
        let c = course();
        let i = c
            .segments
            .iter()
            .position(|s| s.stick_check.is_some())
            .expect("조종면 점검 구간");
        let got: Vec<(Option<StickAxis>, &str, bool)> = c.segments[i..i + 4]
            .iter()
            .map(|s| (s.stick_check, s.call.as_str(), s.scored))
            .collect();
        assert_eq!(
            got,
            vec![
                (Some(StickAxis::Roll), "정지", false),
                (Some(StickAxis::Pitch), "에일러론 이상 무", false),
                (Some(StickAxis::Yaw), "엘리베이터 이상 무", false),
                (None, "러더 이상 무", true),
            ]
        );
        let prev = &c.segments[i - 1];
        assert!(matches!(prev.path, Path::Line { .. }) && prev.label.starts_with("이륙"));
        for s in &c.segments[i..i + 4] {
            assert_eq!(s.maneuver, "takeoff");
            assert_eq!(s.path, Path::Hold);
            assert_eq!(s.start, c.segments[i].start, "제자리");
        }
        assert!(c.segments[i..i + 3]
            .iter()
            .all(|s| s.duration >= STICK_CHECK_S - 1e-9));
        // 판정하는 호버링은 예전처럼 5초 이상
        assert!(c.segments[i + 3].duration >= 5.0);
        // 점검 구간은 이 세 개뿐(다른 기동·비상착륙장 이륙에는 없다)
        assert_eq!(
            c.segments
                .iter()
                .filter(|s| s.stick_check.is_some())
                .count(),
            3
        );
        // 한 구호에 이상 무를 몰아서 외치지 않는다
        assert!(c
            .segments
            .iter()
            .all(|s| s.call.matches("이상 무").count() <= 1));
    }

    #[test]
    fn lesson_demo_keeps_its_notes_after_the_call() {
        let rules = test_rules();
        let ops: Vec<DemoOp> = serde_json::from_str(
            r#"[{"op":"takeoff","alt":4,"label":"4m까지 이륙"},
                {"op":"move","dx":-5,"label":"왼쪽으로 5m"},
                {"op":"hover","s":3},
                {"op":"yaw","deg":90},
                {"op":"land"}]"#,
        )
        .unwrap();
        let c = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let got: Vec<(&str, &str)> = c
            .segments
            .iter()
            .map(|s| (s.call.as_str(), s.note.as_str()))
            .collect();
        assert_eq!(
            got,
            vec![
                ("이륙비행, 시동", ""),
                ("이륙", "4m까지 이륙"),
                ("정지", ""),
                ("좌측 이동", "왼쪽으로 5m"),
                ("정지", ""),
                ("기수 우측", ""),
                ("착륙", ""),
                ("", ""),
            ]
        );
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

    /// 반대 방향: 삼각비행 D부터, 원주비행 반시계(기수 우측), 비상착륙 왼쪽
    #[test]
    fn mirrored_variant_course() {
        let rules = test_rules();
        let c = exam_course(
            &rules,
            CourseOptions {
                variant: ExamVariant {
                    triangle_right_first: true,
                    circle_ccw: true,
                    emergency_left: true,
                    crosswind_left: true,
                },
                ..Default::default()
            },
        );
        let labels: Vec<&str> = c.segments.iter().map(|s| s.label.as_str()).collect();
        let tri: Vec<&str> = c
            .segments
            .iter()
            .filter(|s| s.maneuver == "triangle")
            .map(|s| s.label.as_str())
            .collect();
        let i_d = tri.iter().position(|l| *l == "D지점 호버링 5초").unwrap();
        let i_b = tri.iter().position(|l| *l == "B지점 호버링 5초").unwrap();
        assert!(i_d < i_b, "삼각비행은 D부터: {tri:?}");
        assert!(labels.contains(&"원주비행(러더턴) D → C → B → 이륙지점"));
        // 원주비행: 이륙지점에서 오른쪽(D)으로 출발, D지점에서 기수는 전방(진행 방향)
        let pts = c.polyline(0.05);
        let circle: Vec<_> = pts
            .iter()
            .filter(|p| matches!(c.segments[p.segment].path, Path::Arc { .. }))
            .collect();
        assert!(circle[5].pos[0] > 0.0, "반시계는 D(오른쪽)부터");
        let at_d = circle
            .iter()
            .min_by(|p, q| {
                (p.pos[0] - 7.5)
                    .abs()
                    .partial_cmp(&(q.pos[0] - 7.5).abs())
                    .unwrap()
            })
            .unwrap();
        assert!(
            wrap_deg(at_d.heading_deg).abs() < 3.0,
            "D지점 기수 {}",
            at_d.heading_deg
        );
        // 연속성
        for w in pts.windows(2) {
            assert!(dist3(w[0].pos, w[1].pos) < 0.3);
            assert!(wrap_deg(w[1].heading_deg - w[0].heading_deg).abs() < 10.0);
        }
        // 비상착륙은 왼쪽 비상착륙장에 내린다
        let f = rules.point("F_left").unwrap();
        // (비상착륙이 끝난 자리 = 정상접근이 출발하는 자리)
        let em_end = c
            .segments
            .iter()
            .find(|s| s.maneuver == "normal_landing")
            .unwrap()
            .start;
        assert!((em_end[0] - f[0]).hypot(em_end[1] - f[1]) < 1e-6 && em_end[2].abs() < 1e-6);
        // 측풍접근은 왼쪽 B지점에서, 기수 좌측
        assert!(labels.contains(&"B지점 호버링 5초"));
        assert!(labels.contains(&"기수를 바람 방향(좌측)으로 90°"));
    }

    #[test]
    fn demo_yaw_turns_the_short_way() {
        // 지금 기수 350°에서 -90°(= 270°)로: 왼쪽으로 80°만 돈다(오른쪽으로 280°나 돌지 않는다)
        let rules = test_rules();
        let ops: Vec<DemoOp> = serde_json::from_str(
            r#"[{"op":"start","xy":[0,0],"z":5,"heading":350},{"op":"yaw","deg":-90,"label":"기수"}]"#,
        )
        .unwrap();
        let c = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let g = c.segments.iter().find(|g| g.label == "기수").unwrap();
        match g.path {
            Path::Yaw { from_deg, to_deg } => {
                assert!((from_deg - 350.0).abs() < 1e-9);
                assert!((to_deg - 270.0).abs() < 1e-9, "to {to_deg}");
            }
            _ => panic!("기수 구간이 아님"),
        }
        // 정확히 180°는 그대로(오른쪽으로)
        let ops: Vec<DemoOp> = serde_json::from_str(
            r#"[{"op":"start","xy":[0,0],"z":5,"heading":0},{"op":"yaw","deg":180,"label":"기수"}]"#,
        )
        .unwrap();
        let c = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let g = c.segments.iter().find(|g| g.label == "기수").unwrap();
        assert!(matches!(g.path, Path::Yaw { to_deg, .. } if (to_deg - 180.0).abs() < 1e-9));
    }

    /// 정찰 위빙: 길(위치)은 흔들지 않고 기수만 ±진폭 안에서 흔들며, 끝 기수는 시작 기수로 돌아온다.
    /// 위빙을 적지 않은 동작은 예전과 같다(교과 JSON에 영향 없음)
    #[test]
    fn weave_swings_heading_only_and_ends_straight() {
        let rules = test_rules();
        let ops: Vec<DemoOp> = serde_json::from_str(
            r#"[{"op":"start","xy":[0,0],"z":30,"heading":0},
                {"op":"fly","to":[0,200,30],"speed":6,"weave":[40,10],"label":"훑기"},
                {"op":"fly","to":[0,260,30],"speed":6,"label":"곧게"}]"#,
        )
        .unwrap();
        let c = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let g = c.segments.iter().find(|g| g.label == "훑기").unwrap();
        assert_eq!(g.weave, Some([40.0, 10.0]));
        let (mut lo, mut hi, mut max_rate) = (0.0f64, 0.0f64, 0.0f64);
        let n = 400;
        for i in 0..=n {
            let t = g.t0 + g.duration * i as f64 / n as f64;
            let rp = c.sample(t);
            assert!(rp.pos[0].abs() < 1e-9, "옆으로 비켜 나지 않음");
            lo = lo.min(rp.heading_deg);
            hi = hi.max(rp.heading_deg);
            max_rate = max_rate.max(rp.yaw_rate_dps.abs());
        }
        assert!(
            hi > 39.9 && hi <= 40.0 + 1e-9 && lo < -39.9 && lo >= -40.0 - 1e-9,
            "{lo}..{hi}"
        );
        // 최대 기수 속도 ≈ 40 × 1.6 × 2π / 10 ≈ 40°/s (기체 한계 120°/s 안)
        assert!(max_rate > 30.0 && max_rate < 45.0, "{max_rate}");
        let end = c.sample(g.t0 + g.duration);
        assert!(
            end.heading_deg.abs() < 1e-6,
            "끝 기수 = 시작 기수: {}",
            end.heading_deg
        );
        // 위빙을 적지 않은 다음 구간은 기수를 흔들지 않는다
        let g2 = c.segments.iter().find(|g| g.label == "곧게").unwrap();
        assert_eq!(g2.weave, None);
        for i in 0..=50 {
            let rp = c.sample(g2.t0 + g2.duration * i as f64 / 50.0);
            assert!(rp.heading_deg.abs() < 1e-9);
        }
        // 이어진 곡선(Route)도 진행 방향 둘레로 흔든다
        let ops: Vec<DemoOp> = serde_json::from_str(
            r#"[{"op":"start","xy":[0,0],"z":30,"heading":90},
                {"op":"route","pts":[[100,0,30],[200,0,30]],"speed":6,"weave":[40,10],"label":"곡선"}]"#,
        )
        .unwrap();
        let c = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let g = c.segments.iter().find(|g| g.label == "곡선").unwrap();
        let mid = c.sample(g.t0 + 12.5);
        assert!((mid.heading_deg - 130.0).abs() < 1.0, "{}", mid.heading_deg);
        assert!((c.sample(g.t0 + g.duration).heading_deg - 90.0).abs() < 1e-6);
    }

    #[test]
    fn route_parts_change_camera_without_stopping() {
        let rules = test_rules();
        let one = |parts: &str| {
            let ops: Vec<DemoOp> = serde_json::from_str(&format!(
                r#"[{{"op":"start","xy":[0,0],"z":30,"heading":0}},
                    {{"op":"camera","pitch":55,"zoom":2}},
                    {{"op":"route","pts":[[0,100,30],[0,200,30]],"speed":6,"weave":[40,10],"label":"곡선"{parts}}}]"#
            ))
            .unwrap();
            lesson_course(&rules, &ops, CourseOptions::default()).unwrap()
        };
        let whole = one("");
        let c = one(
            r#","parts":[{"at":80,"pitch":25,"zoom":2,"look":90,"label":"옥상"},{"at":130,"pitch":55,"zoom":2,"label":"곡선"}]"#,
        );
        let segs: Vec<&Segment> = c.segments.iter().filter(|g| g.speed > 0.0).collect();
        assert_eq!(segs.len(), 3);
        assert_eq!(segs[0].camera, Some([55.0, 2.0, 0.0]));
        assert_eq!(segs[1].camera, Some([25.0, 2.0, 0.0]));
        assert_eq!(segs[1].label, "옥상");
        assert_eq!(segs[2].camera, Some([55.0, 2.0, 0.0]));
        // 조각으로 나눠도 걸리는 시간·자리·속도는 나누지 않은 곡선과 같다(조각 사이에서 멈추지 않음)
        let g0 = whole.segments.iter().find(|g| g.label == "곡선").unwrap();
        let dur: f64 = segs.iter().map(|g| g.duration).sum();
        assert!((dur - g0.duration).abs() < 1e-6, "{dur} vs {}", g0.duration);
        let t1 = segs[1].t0;
        let at = c.sample(t1);
        assert!((at.pos[1] - 80.0).abs() < 0.05, "{:?}", at.pos);
        assert!((at.vel[1] - 6.0).abs() < 1e-6, "순항 그대로: {:?}", at.vel);
        let n = 600;
        let mut max_rate = 0.0f64;
        for i in 0..=n {
            let t = g0.t0 + g0.duration * i as f64 / n as f64;
            let (a, b) = (c.sample(t), whole.sample(t));
            assert!((a.pos[1] - b.pos[1]).abs() < 1e-6 && (a.vel[1] - b.vel[1]).abs() < 1e-6);
            // 옥상 조각 밖은 위빙 그대로
            if t < segs[1].t0 - 1e-6 || t > segs[2].t0 + 1e-6 {
                assert!((a.heading_deg - b.heading_deg).abs() < 1e-6, "t {t}");
            }
            max_rate = max_rate.max(a.yaw_rate_dps.abs());
        }
        // 옥상 조각 가운데서는 기수를 오른쪽 90°로(옆을 본다), 기수 속도는 기체 한계(120°/s) 안
        let mid = c.sample(segs[1].t0 + segs[1].duration / 2.0);
        assert!((mid.heading_deg - 90.0).abs() < 1e-6, "{}", mid.heading_deg);
        assert!(max_rate < 100.0, "{max_rate}");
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
