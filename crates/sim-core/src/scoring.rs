//! 자동 채점. 같은 코드가 브라우저(즉시 채점)와 Edge Function(공식 채점)에서 실행된다.
//!
//! [`score_exam`]은 비행 기록 전체를 시험 코스와 맞춰 본다.
//! - 정지비행(호버링): 정해진 지점에서 위치 반경 1m, 고도 ±0.5m, 기수 ±15° 안에 정해진 시간(5초, E지점 3초) 이상 연속으로 머물렀는지
//! - 이동 구간: 도중에 멈칫한 곳(머뭇거림 / 멈춤), 기수 방향 이탈, 경로·고도 이탈
//!
//! 허용오차는 모두 규정팩(rules/*.json)에서 읽는다.

use serde::{Deserialize, Serialize};

use crate::compare::compare;
use crate::course::{wrap_deg, Course, Path, RefPoint, StickAxis};
use crate::record::STRIDE;
use crate::rules::Tolerances;

/// 비행 기록 표본. 기록 주기는 기록기에서 정한다(예: 50Hz).
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Sample {
    pub t: f64,
    /// 기체 중심 [x, y] (m)
    pub xy: [f64; 2],
    /// 스키드 기준 고도(m)
    pub skid_alt: f64,
    /// 기수 방위(도, 0 = 전방, 시계 방향 +)
    pub heading_deg: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HoverResult {
    /// 허용 범위 안에서 연속으로 머문 가장 긴 시간(s)
    pub longest_hold_s: f64,
    /// 그 구간의 최대 위치 이탈(m)
    pub max_radius_m: f64,
    /// 그 구간의 최대 고도 편차(m)
    pub max_alt_dev_m: f64,
    pub pass: bool,
}

/// 호버링 판정: 중심축 기준 반경 `position_radius_m` 이내, 기준고도 ± `altitude_band_m`를
/// `hover_min_s` 이상 연속 유지하면 통과.
pub fn evaluate_hover(
    samples: &[Sample],
    center: [f64; 2],
    reference_alt: f64,
    tol: &Tolerances,
) -> HoverResult {
    let inside = |s: &Sample| {
        let r = dist(s.xy, center);
        let dz = (s.skid_alt - reference_alt).abs();
        (
            r <= tol.position_radius_m && dz <= tol.altitude_band_m,
            r,
            dz,
        )
    };

    let mut best = HoverResult {
        longest_hold_s: 0.0,
        max_radius_m: 0.0,
        max_alt_dev_m: 0.0,
        pass: false,
    };
    let mut start: Option<f64> = None;
    let (mut run_r, mut run_dz) = (0.0f64, 0.0f64);

    for s in samples {
        let (ok, r, dz) = inside(s);
        if ok {
            let t0 = *start.get_or_insert(s.t);
            run_r = run_r.max(r);
            run_dz = run_dz.max(dz);
            let held = s.t - t0;
            if held > best.longest_hold_s {
                best.longest_hold_s = held;
                best.max_radius_m = run_r;
                best.max_alt_dev_m = run_dz;
            }
        } else {
            start = None;
            run_r = 0.0;
            run_dz = 0.0;
        }
    }
    best.pass = best.longest_hold_s >= tol.hover_min_s;
    best
}

/// 정지비행 한 번의 판정
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HoverCheck {
    pub segment: usize,
    pub maneuver: String,
    pub label: String,
    pub target_heading_deg: f64,
    /// 연속으로 버텨야 하는 시간(s)
    pub required_s: f64,
    /// 그 지점 근처에 간 기록이 있는지
    pub attempted: bool,
    /// 허용 범위 안에서 연속으로 머문 가장 긴 시간(s)
    pub longest_hold_s: f64,
    /// 가장 길게 머문 구간의 시작 시각(s)
    pub hold_t0: f64,
    /// 처음 허용 범위에 들어간 때부터 마지막으로 나간 때까지의 최대 편차
    pub max_pos_m: f64,
    pub max_alt_m: f64,
    pub max_heading_deg: f64,
    /// 정지 시간을 채웠는지
    pub pass: bool,
    /// 감점 사유(화면 표시용)
    pub faults: Vec<String>,
}

/// 이동 구간 한 개의 판정
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MoveCheck {
    pub segment: usize,
    pub maneuver: String,
    pub label: String,
    pub flown: bool,
    pub t0: f64,
    pub t1: f64,
    pub max_lateral_m: f64,
    pub max_alt_m: f64,
    pub max_heading_deg: f64,
    /// 기수가 허용오차를 벗어나 있던 시간(s)
    pub heading_out_s: f64,
    pub hesitations: usize,
    pub stops: usize,
    pub faults: Vec<String>,
}

/// 이륙 후 조종면 점검 한 축: 정지한 동안 그 스틱을 양쪽으로 실제로 움직여 봤는지.
/// 규정팩에 감점 기준이 없어 참고(경고)로만 보여 주고 정지비행·이동 판정에는 넣지 않는다
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StickCheckResult {
    /// 코스의 점검 구간 번호
    pub segment: usize,
    pub axis: StickAxis,
    /// 에일러론 · 엘리베이터 · 러더
    pub name: String,
    /// 정지한 동안 그 스틱을 + 쪽(오른쪽·앞)과 - 쪽으로 가장 크게 움직인 값(-1~1)
    pub max_pos: f64,
    pub max_neg: f64,
    /// 양쪽 모두 [`STICK_CHECK_MIN`] 넘게 움직였는지
    pub done: bool,
}

/// 조종면 점검으로 스틱을 "움직였다"고 보는 크기(키보드 감도 낮음의 이동 키 0.15보다 조금 작게)
pub const STICK_CHECK_MIN: f64 = 0.1;

/// 타임라인에 표시할 감점 사건
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ExamEvent {
    pub t: f64,
    pub duration_s: f64,
    /// "hesitation" | "stop" | "heading" | "hover_fail" | "stick_check"(조종면 점검을 하지 않음: 참고)
    pub kind: String,
    pub segment: usize,
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ExamScore {
    pub hovers: Vec<HoverCheck>,
    pub moves: Vec<MoveCheck>,
    pub events: Vec<ExamEvent>,
    pub hover_pass: usize,
    pub hover_total: usize,
    pub hesitations: usize,
    pub stops: usize,
    pub heading_faults: usize,
    /// 자세모드(ATTI)로 해야 하는 기동을 GPS 모드로 한 구간 수
    #[serde(default)]
    pub mode_faults: usize,
    /// 이륙 후 조종면 점검(축마다 스틱을 움직여 본 뒤 "○○ 이상 무")
    #[serde(default)]
    pub stick_checks: Vec<StickCheckResult>,
    /// 움직여 보지 않은 축 수(참고: 규정팩에 감점 기준이 없어 경고로만)
    #[serde(default)]
    pub stick_check_misses: usize,
}

/// 같은 지점에서 기수만 바꿔 정지할 때 다음 단계로 넘어가는 기수 차(도)
const PHASE_SWITCH_DEG: f64 = 45.0;

struct Row {
    t: f64,
    x: f64,
    y: f64,
    alt: f64,
    heading: f64,
    /// GPS 모드로 날았는지
    gps: bool,
    /// 스틱 [러더, 엘리베이터, 에일러론]
    sticks: [f64; 3],
}

fn rows(log: &[f32]) -> Vec<Row> {
    log.chunks_exact(STRIDE)
        .map(|r| Row {
            t: r[0] as f64,
            x: r[1] as f64,
            y: r[2] as f64,
            alt: r[8] as f64,
            heading: r[9] as f64,
            gps: r[14] > 0.5,
            sticks: [r[11] as f64, r[12] as f64, r[13] as f64],
        })
        .collect()
}

fn is_move(p: &Path) -> bool {
    matches!(p, Path::Line { .. } | Path::Arc { .. } | Path::Route { .. })
}

/// 수평으로 1m 이상 움직이는 구간(수직 이착륙은 제외)
fn move_endpoints(p: &Path, start: [f64; 3]) -> Option<([f64; 2], [f64; 2])> {
    match p {
        Path::Line { from, to } => {
            let d = dist([from[0], from[1]], [to[0], to[1]]);
            (d > 1.0).then_some(([from[0], from[1]], [to[0], to[1]]))
        }
        Path::Arc {
            center,
            radius,
            phi1_deg,
            ..
        } => {
            let e = phi1_deg.to_radians();
            Some((
                [start[0], start[1]],
                [center[0] + radius * e.sin(), center[1] + radius * e.cos()],
            ))
        }
        Path::Route { pts } => {
            let (a, b) = (pts.first()?, pts.last()?);
            Some(([a[0], a[1]], [b[0], b[1]]))
        }
        _ => None,
    }
}

/// 비행 기록 전체를 시험 코스 기준으로 채점한다. `log`는 record.rs 형식.
/// `atti_maneuvers`: 자세모드로 해야 하는 기동 id(규정팩 maneuvers 중 mode = "atti")
pub fn score_exam(
    course: &Course,
    log: &[f32],
    tol: &Tolerances,
    ref_dt: f64,
    atti_maneuvers: &[&str],
) -> ExamScore {
    let needs_atti = |m: &str| atti_maneuvers.contains(&m);
    const MODE_FAULT: &str = "자세모드(ATTI)가 아님";
    let path: Vec<RefPoint> = course.polyline(ref_dt);
    let cmp = compare(course, log, tol, ref_dt);
    let rows = rows(log);
    let n = rows.len();
    let seg_of: Vec<Option<usize>> = cmp
        .per_sample
        .iter()
        .map(|p| (p[0] >= 0.0).then(|| path[p[0] as usize].segment))
        .collect();
    let dt_s = if n > 1 {
        (rows[n - 1].t - rows[0].t) / (n - 1) as f64
    } else {
        0.02
    };
    let mut out = ExamScore::default();

    // ── 정지비행: 이동 구간 사이에 있는 정지 구간 묶음(체인)별로 본다 ──
    let segs = &course.segments;
    let mut k = 0;
    while k < segs.len() {
        if is_move(&segs[k].path) {
            k += 1;
            continue;
        }
        let first = k;
        while k < segs.len() && !is_move(&segs[k].path) {
            k += 1;
        }
        let prev_move = first.checked_sub(1);
        let next_move = (k < segs.len()).then_some(k);
        let holds: Vec<usize> = (first..k)
            .filter(|&i| {
                let s = &segs[i];
                // 비상조작의 정지는 "비상" 구호 대기·착륙장 위 일시 정지라 호버링 판정을 하지 않는다
                matches!(s.path, Path::Hold) && s.scored && s.maneuver != "emergency"
            })
            .collect();
        if holds.is_empty() {
            continue;
        }
        let lo_seg = prev_move.unwrap_or(first);
        let hi_seg = next_move.unwrap_or(segs.len() - 1);
        let center = segs[holds[0]].start;
        let near = |r: &Row| {
            dist([r.x, r.y], [center[0], center[1]]) <= 2.0 * tol.position_radius_m
                && (r.alt - center[2]).abs() <= 2.0 * tol.altitude_band_m
        };
        // 창: 앞 이동 구간을 마치고 지점에 다가온 때부터, 다음 이동 구간으로 떠날 때까지
        let s_first = (0..n).find(|&i| seg_of[i].is_some_and(|s| s >= lo_seg));
        let mut checks: Vec<HoverCheck> = holds
            .iter()
            .map(|&h| {
                let s = &segs[h];
                HoverCheck {
                    segment: h,
                    maneuver: s.maneuver.clone(),
                    label: s.label.clone(),
                    target_heading_deg: s.start_heading_deg,
                    required_s: required_hold(course, h, tol),
                    ..Default::default()
                }
            })
            .collect();
        if let Some(s_first) = s_first {
            let end = (s_first..n)
                .find(|&i| {
                    seg_of[i].is_some_and(|s| s >= hi_seg && next_move.is_some()) && !near(&rows[i])
                })
                .unwrap_or(n);
            let start = (s_first..end)
                .rev()
                .find(|&i| {
                    seg_of[i].is_some_and(|s| s <= lo_seg && prev_move.is_some()) && !near(&rows[i])
                })
                .map(|i| i + 1)
                .unwrap_or(s_first);
            // 이륙(수직 상승) 뒤의 정지를 그 창에서 못 채웠으면 처음 다가온 때부터 본다. 4m보다 조금 낮게 정지했다 내려앉거나 다시 뜨면
            // 표본이 끝까지 '상승' 구간에 짝지어져, 마지막에 다가온 때부터 보면 정지한 시간이 창에서 빠진다.
            // 다른 이동(원주비행 등)은 출발점과 도착점이 같을 수 있어 그대로 마지막에 다가온 때부터
            let vertical =
                prev_move.is_some_and(|m| move_endpoints(&segs[m].path, segs[m].start).is_none());
            // 마지막 시도로 이미 채웠으면 그 창 그대로(앞선 시도·착륙을 '고도 이탈'로 세지 않게)
            let mut since = None;
            let mut held = 0.0f64;
            for r in &rows[start.min(end)..end] {
                if dist([r.x, r.y], [center[0], center[1]]) <= tol.position_radius_m
                    && (r.alt - center[2]).abs() <= tol.altitude_band_m
                    && ang(r.heading, checks[0].target_heading_deg) <= tol.heading_tolerance_deg
                {
                    held = held.max(r.t - *since.get_or_insert(r.t));
                } else {
                    since = None;
                }
            }
            // 조종면 점검은 어느 시도에서 했든 센다
            let wide = if vertical {
                (s_first..end).find(|&i| near(&rows[i])).unwrap_or(start)
            } else {
                start
            };
            let start = if held < checks[0].required_s {
                wide
            } else {
                start
            };
            // 기수로 단계를 나눈다(같은 지점에서 기수만 바꿔 가며 여러 번 정지하는 경우)
            let mut phase = vec![usize::MAX; n];
            let mut p = 0usize;
            for i in start..end {
                if seg_of[i].is_none() {
                    continue;
                }
                // 다음 정지 기수 쪽으로 45° 안까지 돌렸으면 다음 단계(기수 전환 도중 지나가는 방향에 걸리지 않게 한 단계씩)
                let h = rows[i].heading;
                if p + 1 < holds.len()
                    && ang(h, checks[p + 1].target_heading_deg) <= PHASE_SWITCH_DEG
                {
                    p += 1;
                }
                phase[i] = p;
            }
            // 조종면 점검: 이 지점에 정지해 있던 동안(창 안, 공중) 축마다 스틱을 양쪽으로 움직였는지
            for i in (first..k).filter(|&i| segs[i].stick_check.is_some()) {
                let axis = segs[i].stick_check.unwrap();
                let col = match axis {
                    StickAxis::Yaw => 0,
                    StickAxis::Pitch => 1,
                    StickAxis::Roll => 2,
                };
                let (mut hi, mut lo) = (0.0f64, 0.0f64);
                for r in rows[wide..end].iter().filter(|r| near(r)) {
                    hi = hi.max(r.sticks[col]);
                    lo = lo.min(r.sticks[col]);
                }
                let done = hi > STICK_CHECK_MIN && lo < -STICK_CHECK_MIN;
                if !done {
                    out.stick_check_misses += 1;
                    let (t0, t1) = (rows[wide.min(n - 1)].t, rows[end.max(1) - 1].t);
                    out.events.push(ExamEvent {
                        t: t0,
                        duration_s: (t1 - t0).max(1.0),
                        kind: "stick_check".into(),
                        segment: i,
                        text: format!(
                            "조종면 점검: {} 스틱을 양쪽으로 움직여 보지 않고 이상 무(참고)",
                            axis.name()
                        ),
                    });
                }
                out.stick_checks.push(StickCheckResult {
                    segment: i,
                    axis,
                    name: axis.name().into(),
                    max_pos: hi,
                    max_neg: lo,
                    done,
                });
            }
            for (pi, c) in checks.iter_mut().enumerate() {
                let idx: Vec<usize> = (start..end).filter(|&i| phase[i] == pi).collect();
                let e_point = is_e_point(course, c.segment);
                judge_hover(c, e_point, &idx, &rows, segs, tol, &near);
                if needs_atti(&c.maneuver) && idx.iter().any(|&i| rows[i].gps) {
                    c.faults.push(MODE_FAULT.into());
                    out.mode_faults += 1;
                }
            }
        }
        for c in checks {
            out.hover_total += 1;
            if c.pass {
                out.hover_pass += 1;
            } else if c.attempted {
                out.events.push(ExamEvent {
                    t: c.hold_t0,
                    duration_s: c.longest_hold_s.max(1.0),
                    kind: "hover_fail".into(),
                    segment: c.segment,
                    text: format!("{}: {}", c.label, c.faults.join(", ")),
                });
            }
            out.hovers.push(c);
        }
    }

    // ── 이동 구간: 머뭇거림·멈춤, 기수, 경로 이탈 ──
    let speed = |i: usize| {
        let a = i.saturating_sub(5);
        let b = (i + 5).min(n - 1);
        let dt = rows[b].t - rows[a].t;
        if dt <= 0.0 {
            return 0.0;
        }
        dist([rows[a].x, rows[a].y], [rows[b].x, rows[b].y]) / dt
    };
    for (si, s) in segs.iter().enumerate() {
        let Some((p0, p1)) = move_endpoints(&s.path, s.start) else {
            continue;
        };
        let idx: Vec<usize> = (0..n).filter(|&i| seg_of[i] == Some(si)).collect();
        let mut m = MoveCheck {
            segment: si,
            maneuver: s.maneuver.clone(),
            label: s.label.clone(),
            flown: !idx.is_empty(),
            ..Default::default()
        };
        if let (Some(&a), Some(&b)) = (idx.first(), idx.last()) {
            m.t0 = rows[a].t;
            m.t1 = rows[b].t;
        }
        // 시작·끝 지점 1m 안(가속·감속 구간)은 멈춤·기수를 보지 않는다
        let mid = |i: usize| {
            let q = [rows[i].x, rows[i].y];
            dist(q, p0) > tol.position_radius_m && dist(q, p1) > tol.position_radius_m
        };
        let mut slow: Option<(usize, usize)> = None;
        let mut head: Option<(usize, usize, f64)> = None;
        let flush_slow =
            |run: Option<(usize, usize)>, m: &mut MoveCheck, ev: &mut Vec<ExamEvent>| {
                if let Some((a, b)) = run {
                    let d = rows[b].t - rows[a].t + dt_s;
                    if d >= tol.hesitation_min_s {
                        let stop = d >= tol.stop_fault_s;
                        if stop {
                            m.stops += 1;
                        } else {
                            m.hesitations += 1;
                        }
                        ev.push(ExamEvent {
                            t: rows[a].t,
                            duration_s: d,
                            kind: if stop { "stop" } else { "hesitation" }.into(),
                            segment: si,
                            text: format!(
                                "{}: {} {:.1}초",
                                s.label,
                                if stop { "멈춤" } else { "머뭇거림" },
                                d
                            ),
                        });
                    }
                }
            };
        let flush_head = |run: Option<(usize, usize, f64)>, ev: &mut Vec<ExamEvent>| -> bool {
            if let Some((a, b, worst)) = run {
                let d = rows[b].t - rows[a].t + dt_s;
                if d >= tol.hesitation_min_s {
                    ev.push(ExamEvent {
                        t: rows[a].t,
                        duration_s: d,
                        kind: "heading".into(),
                        segment: si,
                        text: format!("{}: 기수 {:.0}° 벗어남 ({:.1}초)", s.label, worst, d),
                    });
                    return true;
                }
            }
            false
        };
        let mut heading_events = 0usize;
        let mut prev: Option<usize> = None;
        for &i in &idx {
            // 표본이 끊기면(다른 구간에 붙었다가 돌아오면) 연속 구간도 끊는다
            let contiguous = prev.is_some_and(|q| i == q + 1);
            prev = Some(i);
            if !contiguous {
                flush_slow(slow.take(), &mut m, &mut out.events);
                if flush_head(head.take(), &mut out.events) {
                    heading_events += 1;
                }
            }
            let ps = &cmp.per_sample[i];
            m.max_lateral_m = m.max_lateral_m.max(ps[1] as f64);
            m.max_alt_m = m.max_alt_m.max(ps[2] as f64);
            // 시작·끝 지점 1m 안은 그 지점의 정지비행·기수 전환과 겹치므로 이동 구간의 기수 판정에서 뺀다
            let in_mid = mid(i);
            let herr = if in_mid {
                ang(rows[i].heading, path[ps[0] as usize].heading_deg)
            } else {
                0.0
            };
            m.max_heading_deg = m.max_heading_deg.max(herr);
            if herr > tol.heading_tolerance_deg {
                m.heading_out_s += dt_s;
                head = Some(match head {
                    Some((a, _, w)) => (a, i, w.max(herr)),
                    None => (i, i, herr),
                });
            } else if flush_head(head.take(), &mut out.events) {
                heading_events += 1;
            }
            if in_mid && speed(i) < tol.stop_speed_mps {
                slow = Some(match slow {
                    Some((a, _)) => (a, i),
                    None => (i, i),
                });
            } else {
                flush_slow(slow.take(), &mut m, &mut out.events);
            }
        }
        flush_slow(slow.take(), &mut m, &mut out.events);
        if flush_head(head.take(), &mut out.events) {
            heading_events += 1;
        }

        if !m.flown {
            m.faults.push("수행하지 않음".into());
        }
        if needs_atti(&s.maneuver) && idx.iter().any(|&i| rows[i].gps) {
            m.faults.push(MODE_FAULT.into());
            out.mode_faults += 1;
        }
        if m.hesitations > 0 {
            m.faults.push(format!("머뭇거림 {}회", m.hesitations));
        }
        if m.stops > 0 {
            m.faults.push(format!("멈춤 {}회", m.stops));
        }
        if heading_events > 0 {
            m.faults
                .push(format!("기수 이탈 최대 {:.0}°", m.max_heading_deg));
        }
        if s.scored && m.max_lateral_m > tol.path_lateral_m {
            m.faults
                .push(format!("경로 이탈 최대 {:.1}m", m.max_lateral_m));
        }
        if s.scored && m.max_alt_m > tol.altitude_band_m {
            m.faults.push(format!("고도 이탈 최대 {:.1}m", m.max_alt_m));
        }
        out.hesitations += m.hesitations;
        out.stops += m.stops;
        out.heading_faults += heading_events;
        out.moves.push(m);
    }
    out.events.sort_by(|a, b| a.t.total_cmp(&b.t));
    out
}

/// 정지비행 지점이 E지점이면 전후 허용 범위가 넓다
fn is_e_point(course: &Course, h: usize) -> bool {
    course.segments[h].maneuver == "straight" && {
        // 직진 비행에서 가장 먼 정지 지점
        let far = course
            .segments
            .iter()
            .filter(|s| s.maneuver == "straight" && matches!(s.path, Path::Hold))
            .map(|s| s.start[1])
            .fold(f64::MIN, f64::max);
        (course.segments[h].start[1] - far).abs() < 1e-6
    }
}

fn required_hold(course: &Course, h: usize, tol: &Tolerances) -> f64 {
    if is_e_point(course, h) {
        tol.e_point_hover_s[0]
    } else {
        tol.hover_min_s
    }
}

fn judge_hover(
    c: &mut HoverCheck,
    e_point: bool,
    idx: &[usize],
    rows: &[Row],
    segs: &[crate::course::Segment],
    tol: &Tolerances,
    near: &dyn Fn(&Row) -> bool,
) {
    let seg = &segs[c.segment];
    let center = seg.start;
    // E지점은 전후 e_point_longitudinal_m, 좌우 path_lateral_m
    let pos_ok = |r: &Row| {
        if e_point {
            (r.x - center[0]).abs() <= tol.path_lateral_m
                && (r.y - center[1]).abs() <= tol.e_point_longitudinal_m
        } else {
            dist([r.x, r.y], [center[0], center[1]]) <= tol.position_radius_m
        }
    };
    let alt_ok = |r: &Row| (r.alt - center[2]).abs() <= tol.altitude_band_m;
    let head_ok = |r: &Row| ang(r.heading, c.target_heading_deg) <= tol.heading_tolerance_deg;
    let strict = |r: &Row| pos_ok(r) && alt_ok(r) && head_ok(r);

    c.attempted = idx.iter().any(|&i| near(&rows[i]));
    let mut run: Option<usize> = None;
    let mut prev: Option<usize> = None;
    let (mut first_in, mut last_out) = (None, None);
    for &i in idx {
        let r = &rows[i];
        // 표본이 끊기면(지상, 다른 단계) 연속 구간도 끊는다
        if prev.is_some_and(|q| i != q + 1) {
            run = None;
        }
        prev = Some(i);
        if strict(r) {
            first_in.get_or_insert(i);
            last_out = Some(i);
            let a = *run.get_or_insert(i);
            let held = r.t - rows[a].t;
            if held > c.longest_hold_s {
                c.longest_hold_s = held;
                c.hold_t0 = rows[a].t;
            }
        } else {
            run = None;
        }
    }
    let (mut pos_fault, mut alt_fault, mut head_fault) = (false, false, false);
    if let (Some(a), Some(b)) = (first_in, last_out) {
        for &i in idx.iter().filter(|&&i| i >= a && i <= b) {
            let r = &rows[i];
            c.max_pos_m = c.max_pos_m.max(dist([r.x, r.y], [center[0], center[1]]));
            c.max_alt_m = c.max_alt_m.max((r.alt - center[2]).abs());
            c.max_heading_deg = c.max_heading_deg.max(ang(r.heading, c.target_heading_deg));
            pos_fault |= !pos_ok(r);
            alt_fault |= !alt_ok(r);
            head_fault |= !head_ok(r);
        }
    } else if let Some(&a) = idx.first() {
        c.hold_t0 = rows[a].t;
    }
    c.pass = c.longest_hold_s >= c.required_s;
    if !c.attempted {
        c.faults.push("수행하지 않음".into());
    } else if first_in.is_none() {
        c.faults.push("허용 범위에 들어가지 못함".into());
    } else if !c.pass {
        c.faults.push(format!(
            "정지 시간 부족 {:.1}초 / {:.0}초",
            c.longest_hold_s, c.required_s
        ));
    }
    if pos_fault {
        c.faults.push(format!("위치 이탈 최대 {:.1}m", c.max_pos_m));
    }
    if alt_fault {
        c.faults.push(format!("고도 이탈 ±{:.1}m", c.max_alt_m));
    }
    if head_fault {
        c.faults
            .push(format!("기수 이탈 {:.0}°", c.max_heading_deg));
    }
}

/// 두 방위(도) 사이의 각도 차(0~180)
fn ang(a: f64, b: f64) -> f64 {
    wrap_deg(a - b).abs()
}

fn dist(a: [f64; 2], b: [f64; 2]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2)).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rules::test_rules;

    fn samples(f: impl Fn(f64) -> ([f64; 2], f64)) -> Vec<Sample> {
        (0..=400)
            .map(|i| {
                let t = i as f64 * 0.02;
                let (xy, z) = f(t);
                Sample {
                    t,
                    xy,
                    skid_alt: z,
                    heading_deg: 0.0,
                }
            })
            .collect()
    }

    #[test]
    fn steady_hover_passes() {
        let tol = test_rules().tolerances;
        let s = samples(|t| ([0.3 * (t * 0.5).sin(), 0.2], 4.0 + 0.2 * t.sin()));
        let r = evaluate_hover(&s, [0.0, 0.0], 4.0, &tol);
        assert!(r.pass, "{r:?}");
        assert!(r.longest_hold_s >= 7.9);
    }

    #[test]
    fn altitude_drift_beyond_half_meter_breaks_hold() {
        let tol = test_rules().tolerances;
        // 0.15 m/s로 계속 상승: 약 3.3초 후 0.5m 초과
        let s = samples(|t| ([0.0, 0.0], 4.0 + 0.15 * t));
        let r = evaluate_hover(&s, [0.0, 0.0], 4.0, &tol);
        assert!(!r.pass, "{r:?}");
        assert!(r.longest_hold_s < 3.5);
    }

    mod exam {
        use super::super::*;
        use crate::compare::tests::demo_log;
        use crate::rules::test_rules;

        fn score(log: &[f32]) -> ExamScore {
            let rules = test_rules();
            let course = crate::course::exam_course(&rules, Default::default());
            let atti: Vec<&str> = rules
                .maneuvers
                .iter()
                .filter(|m| m.mode == "atti")
                .map(|m| m.id.as_str())
                .collect();
            score_exam(&course, log, &rules.tolerances, 0.1, &atti)
        }

        /// GPS 모드로 시작한 데모: 정상접근 및 착륙은 자세모드로, 측풍접근은 다시 GPS로 — 모드 위반이 없다
        #[test]
        fn gps_demo_switches_to_atti_for_normal_landing() {
            use crate::input::FlightMode;
            use crate::pilot::DemoPilot;
            use crate::record::{Recorder, DEFAULT_SAMPLE_HZ};
            use crate::sim::{Sim, DT};
            let rules = test_rules();
            let course = crate::course::exam_course(&rules, Default::default());
            let mut sim = Sim::new(
                crate::airframe::test_airframe(),
                rules.point("H").unwrap(),
                0.0,
            );
            sim.gps.warm_start();
            sim.mode = FlightMode::Gps;
            let mut pilot = DemoPilot::new(course.clone());
            let mut rec = Recorder::new(DEFAULT_SAMPLE_HZ);
            let mut switches = vec![];
            while !pilot.finished() {
                let k = pilot.step(&sim, DT);
                if let Some(gps) = pilot.take_gps_switch() {
                    switches.push(gps);
                    sim.mode = if gps {
                        FlightMode::Gps
                    } else {
                        FlightMode::Atti
                    };
                }
                sim.set_sticks(k);
                sim.step();
                rec.on_step(&sim);
            }
            // 비상착륙장에서 자세모드로 → 이착륙장에 내려 측풍접근 전에 GPS로
            assert_eq!(switches, vec![false, true], "모드 전환 순서");
            assert_eq!(sim.mode, FlightMode::Gps);
            let s = score(&rec.data);
            assert_eq!(s.mode_faults, 0, "{s:?}");
            let _ = course;
        }

        /// A→E 직진 도중(y ≈ 20m) `secs`초 동안 제자리에 멈춘 기록을 만든다
        fn with_pause(log: &[f32], secs: f64) -> Vec<f32> {
            let n = log.len() / STRIDE;
            let at = (0..n)
                .find(|&i| log[i * STRIDE + 2] > 20.0)
                .expect("직진 구간");
            let dt = log[STRIDE] - log[0];
            let extra = (secs / dt as f64).round() as usize;
            let mut out = log[..at * STRIDE].to_vec();
            let row = &log[at * STRIDE..(at + 1) * STRIDE];
            for k in 0..extra {
                let mut r = row.to_vec();
                r[0] += k as f32 * dt;
                out.extend_from_slice(&r);
            }
            for r in log[at * STRIDE..].chunks(STRIDE) {
                let mut r = r.to_vec();
                r[0] += extra as f32 * dt;
                out.extend_from_slice(&r);
            }
            out
        }

        #[test]
        fn demo_flight_scores_clean() {
            let (_, log) = demo_log(0.0);
            let s = score(&log);
            for h in &s.hovers {
                assert!(h.pass && h.faults.is_empty(), "{h:?}");
                assert!(h.longest_hold_s >= h.required_s);
            }
            assert_eq!(s.hover_total, 18, "판정하는 정지비행 수");
            assert_eq!(s.hover_pass, 18);
            assert_eq!(
                (s.hesitations, s.stops, s.heading_faults),
                (0, 0, 0),
                "{:?}",
                s.events
            );
            for m in &s.moves {
                assert!(m.flown && m.faults.is_empty(), "{m:?}");
            }
            let e = s.hovers.iter().find(|h| h.required_s < 5.0).expect("E지점");
            assert_eq!(e.maneuver, "straight");
            // 데모는 이륙 후 세 축을 모두 움직여 본 뒤 이상 무를 외친다
            let axes: Vec<(StickAxis, bool)> =
                s.stick_checks.iter().map(|c| (c.axis, c.done)).collect();
            assert_eq!(
                axes,
                vec![
                    (StickAxis::Roll, true),
                    (StickAxis::Pitch, true),
                    (StickAxis::Yaw, true)
                ],
                "{:?}",
                s.stick_checks
            );
            assert_eq!(s.stick_check_misses, 0);
            assert!(!s.events.iter().any(|e| e.kind == "stick_check"));
        }

        /// 기준(4m)보다 조금 낮은 3.8m에서 9초 정지하고 그대로 내려앉아도 이륙 후 정지비행으로 센다
        #[test]
        fn hover_slightly_low_then_landing_counts() {
            let h = test_rules().point("H").unwrap();
            for top in [3.6, 3.8, 3.95, 4.2] {
                let mut log = Vec::new();
                for i in 0..1200 {
                    let t = i as f64 * 0.02;
                    // 1 m/s로 상승 → 9초 정지 → 0.8 m/s로 하강 → 지상
                    let alt = if t < top {
                        t
                    } else if t < top + 9.0 {
                        top
                    } else {
                        (top - 0.8 * (t - top - 9.0)).max(0.0)
                    };
                    let mut r = [0f32; STRIDE];
                    (r[0], r[1], r[2], r[8]) = (t as f32, h[0] as f32, h[1] as f32, alt as f32);
                    log.extend(r);
                }
                let s = score(&log);
                let c = &s.hovers[0];
                assert!(c.attempted && c.pass, "{top}m: {c:?}");
                assert!(c.longest_hold_s > 8.5, "{top}m: {c:?}");
                assert_eq!(s.hovers.iter().filter(|c| c.pass).count(), 1);
            }
        }

        /// 낮게 정지하고 착륙했다가 다시 떠서 끝내도, 착륙해서 끝내도 처음 정지를 똑같이 센다
        #[test]
        fn hover_before_a_second_takeoff_counts() {
            let h = test_rules().point("H").unwrap();
            // (시각, 고도) 꺾은선: 3.7m에서 9초 정지 → 착륙 → 재이륙
            let mut k = vec![
                (0.0, 0.0),
                (3.7, 3.7),
                (12.7, 3.7),
                (17.7, 0.0),
                (20.7, 0.0),
                (24.4, 3.7),
                (26.4, 3.7),
            ];
            for again in [false, true] {
                if again {
                    k.extend([(31.4, 0.0), (32.4, 0.0)]);
                }
                let mut log = Vec::new();
                for i in 0..(k.last().unwrap().0 * 50.0) as usize {
                    let t = i as f64 * 0.02;
                    let j = k.windows(2).position(|w| t <= w[1].0).unwrap();
                    let ((t0, a0), (t1, a1)) = (k[j], k[j + 1]);
                    let alt = a0 + (a1 - a0) * (t - t0) / (t1 - t0);
                    let mut r = [0f32; STRIDE];
                    (r[0], r[1], r[2], r[8]) = (t as f32, h[0] as f32, h[1] as f32, alt as f32);
                    log.extend(r);
                }
                let s = score(&log);
                assert!(s.hovers[0].pass, "착륙해서 끝냄 {again}: {:?}", s.hovers[0]);
            }
        }

        /// 잠깐 떴다 내려앉은 뒤 다시 떠서 제대로 정지했으면, 첫 시도를 고도 이탈로 세지 않는다
        #[test]
        fn clean_second_takeoff_has_no_altitude_fault() {
            let (_, log) = demo_log(0.0);
            // 데모 앞에 3.6m까지 떴다가 1초 만에 내려앉는 비행을 붙인다
            let first: Vec<f32> = (0..500)
                .flat_map(|i| {
                    let t = i as f64 * 0.02;
                    let alt = if t < 3.6 {
                        t
                    } else if t < 4.6 {
                        3.6
                    } else {
                        (3.6 - (t - 4.6)).max(0.0)
                    };
                    let mut r = [0f32; STRIDE];
                    r.copy_from_slice(&log[..STRIDE]);
                    (r[0], r[8]) = (t as f32, alt as f32);
                    r
                })
                .collect();
            let mut all = first;
            for r in log.chunks_exact(STRIDE) {
                let mut r = r.to_vec();
                r[0] += 10.0;
                all.extend(&r);
            }
            let c = &score(&all).hovers[0];
            assert!(c.pass && c.faults.is_empty(), "{c:?}");
        }

        /// 첫 정지에서 기수를 맞추고 조종면 점검을 했으면, 기수가 틀어진 재이륙이 그것을 지우지 않는다
        #[test]
        fn crooked_second_takeoff_keeps_first_hover_and_checks() {
            let h = test_rules().point("H").unwrap();
            for heading2 in [0.0f32, 40.0] {
                let mut log = Vec::new();
                for i in 0..1500 {
                    let t = i as f64 * 0.02;
                    // 3.7m에서 9초 정지 → 착륙 → 다시 3.7m에서 6초 정지
                    let alt = match t {
                        t if t < 3.7 => t,
                        t if t < 12.7 => 3.7,
                        t if t < 16.4 => 16.4 - t,
                        t if t < 17.4 => 0.0,
                        t if t < 21.1 => t - 17.4,
                        _ => 3.7,
                    };
                    let mut r = [0f32; STRIDE];
                    (r[0], r[1], r[2], r[8]) = (t as f32, h[0] as f32, h[1] as f32, alt as f32);
                    r[9] = if t > 16.4 { heading2 } else { 0.0 };
                    if (5.0..7.0).contains(&t) {
                        let v = if t < 6.0 { 0.5 } else { -0.5 };
                        (r[11], r[12], r[13]) = (v, v, v);
                    }
                    log.extend(r);
                }
                let s = score(&log);
                assert!(s.hovers[0].pass, "{heading2}: {:?}", s.hovers[0]);
                assert_eq!(s.stick_check_misses, 0, "{heading2}: 조종면 점검");
            }
        }

        /// 원주비행 도중 끝낸 기록: 출발 전에 같은 자리에 서 있던 시간을 원주 뒤 정지비행으로 세지 않는다
        #[test]
        fn wait_before_circle_is_not_the_hover_after_it() {
            let (_, log) = demo_log(0.0);
            let full = score(&log);
            let ci = full
                .hovers
                .iter()
                .position(|c| c.maneuver == "circle")
                .unwrap();
            let circle = full
                .moves
                .iter()
                .filter(|m| m.maneuver == "circle")
                .max_by(|a, b| (a.t1 - a.t0).total_cmp(&(b.t1 - b.t0)))
                .unwrap();
            // 원을 돌기 직전 자리에서 6초 더 서 있다가 출발해 24초 만에 기록을 끝낸다
            let te = circle.t0 + 0.6;
            let mut cut = Vec::new();
            for r in log.chunks_exact(STRIDE) {
                let t = r[0] as f64;
                if t > te + 24.0 {
                    break;
                }
                let mut q = r.to_vec();
                if t > te {
                    q[0] += 6.0;
                }
                cut.extend(&q);
                if t <= te && t + 0.021 > te {
                    for k in 1..300 {
                        let mut z = q.clone();
                        z[0] += k as f32 * 0.02;
                        cut.extend(&z);
                    }
                }
            }
            let s = score(&cut);
            for c in &s.hovers[ci + 1..] {
                assert!(!c.attempted, "{c:?}");
            }
        }

        /// 스틱을 움직이지 않고 구호만 외친 축은 참고 경고로 남고, 정지비행 판정은 그대로다
        #[test]
        fn skipped_stick_check_is_flagged_but_not_scored() {
            let (_, mut log) = demo_log(0.0);
            let clean = score(&log);
            // 이륙 후 정지한 동안 러더를 움직이지 않았다고 친다(기록의 러더 칸을 0으로)
            let course = crate::course::exam_course(&test_rules(), Default::default());
            let hover = course
                .segments
                .iter()
                .find(|s| s.maneuver == "takeoff" && s.scored)
                .unwrap();
            let window = hover.t0 + hover.duration;
            for r in log.chunks_mut(STRIDE) {
                if (r[0] as f64) < window {
                    r[11] = 0.0;
                }
            }
            let s = score(&log);
            let yaw = s
                .stick_checks
                .iter()
                .find(|c| c.axis == StickAxis::Yaw)
                .unwrap();
            assert!(!yaw.done, "{yaw:?}");
            assert_eq!(s.stick_check_misses, 1);
            let ev = s.events.iter().find(|e| e.kind == "stick_check").unwrap();
            assert!(ev.text.contains("러더"), "{ev:?}");
            // 다른 축은 그대로, 정지비행·이동 판정도 그대로
            assert!(s
                .stick_checks
                .iter()
                .filter(|c| c.axis != StickAxis::Yaw)
                .all(|c| c.done));
            assert_eq!(
                (s.hover_pass, s.hover_total),
                (clean.hover_pass, clean.hover_total)
            );
        }

        #[test]
        fn short_pause_is_hesitation_long_pause_is_stop() {
            let (_, log) = demo_log(0.0);
            let s = score(&with_pause(&log, 2.0));
            assert_eq!((s.hesitations, s.stops), (1, 0), "{:?}", s.events);
            let ev = s.events.iter().find(|e| e.kind == "hesitation").unwrap();
            assert!((ev.duration_s - 2.0).abs() < 0.4, "{ev:?}");
            let s = score(&with_pause(&log, 4.0));
            assert_eq!((s.hesitations, s.stops), (0, 1), "{:?}", s.events);
            // 전체 정지비행 판정은 그대로
            assert_eq!(s.hover_pass, s.hover_total);
        }

        #[test]
        fn heading_off_by_20_degrees_fails_hover() {
            let rules = test_rules();
            let course = crate::course::exam_course(&rules, Default::default());
            let (_, mut log) = demo_log(0.0);
            // A지점 첫 정지비행 동안 기수를 20° 돌려 둔다
            // (구간 번호는 이륙 후 조종면 점검 구간이 늘면 바뀌므로 이름으로 찾는다)
            let a = course
                .segments
                .iter()
                .position(|s| s.maneuver == "hover" && s.label == "A지점 호버링 5초")
                .unwrap();
            let seg = &course.segments[a];
            for r in log.chunks_mut(STRIDE) {
                let t = r[0] as f64;
                if t > seg.t0 + 0.5 && t < seg.t0 + seg.duration - 0.5 {
                    r[9] += 20.0;
                }
            }
            let s = score(&log);
            let h = s.hovers.iter().find(|h| h.segment == a).unwrap();
            assert!(!h.pass, "{h:?}");
            assert!(h.faults.iter().any(|f| f.contains("기수")), "{h:?}");
            assert!(h.max_heading_deg > 15.0);
            // 다른 정지비행은 영향을 받지 않는다
            assert_eq!(s.hover_pass, s.hover_total - 1);
        }

        #[test]
        fn heading_drift_while_flying_backward_is_reported() {
            let rules = test_rules();
            let course = crate::course::exam_course(&rules, Default::default());
            let (_, mut log) = demo_log(0.0);
            // 후진 비행(E → A) 중간 2초 동안 기수가 25° 돌아감
            let back = course
                .segments
                .iter()
                .position(|s| s.label.starts_with("후진 비행"))
                .unwrap();
            let seg = &course.segments[back];
            let mid = seg.t0 + seg.duration / 2.0;
            for r in log.chunks_mut(STRIDE) {
                let t = r[0] as f64;
                if (t - mid).abs() < 1.0 {
                    r[9] -= 25.0;
                }
            }
            let s = score(&log);
            assert_eq!(s.heading_faults, 1, "{:?}", s.events);
            let m = s.moves.iter().find(|m| m.segment == back).unwrap();
            assert!(m.max_heading_deg > 20.0 && m.heading_out_s > 1.5, "{m:?}");
            assert_eq!(s.hover_pass, s.hover_total);
        }

        #[test]
        fn gps_mode_in_normal_landing_is_a_fault() {
            let (_, mut log) = demo_log(0.0);
            assert_eq!(score(&log).mode_faults, 0);
            for r in log.chunks_mut(STRIDE) {
                r[14] = 1.0; // 전체를 GPS 모드로 비행
            }
            let s = score(&log);
            assert!(s.mode_faults >= 1, "정상접근 및 착륙은 자세모드여야 함");
            assert!(s
                .hovers
                .iter()
                .filter(|h| h.maneuver == "normal_landing")
                .all(|h| h.faults.iter().any(|f| f.contains("ATTI"))));
            assert!(s
                .hovers
                .iter()
                .filter(|h| h.maneuver != "normal_landing")
                .all(|h| !h.faults.iter().any(|f| f.contains("ATTI"))));
        }

        #[test]
        fn altitude_bump_is_reported() {
            let rules = test_rules();
            let course = crate::course::exam_course(&rules, Default::default());
            let (_, mut log) = demo_log(0.0);
            // B지점 정지비행 도중 2초 동안 0.8m 높게
            let i = course
                .segments
                .iter()
                .position(|s| s.maneuver == "triangle" && matches!(s.path, Path::Hold))
                .unwrap();
            let seg = &course.segments[i];
            for r in log.chunks_mut(STRIDE) {
                let t = r[0] as f64;
                if t > seg.t0 + 1.5 && t < seg.t0 + 3.5 {
                    r[8] += 0.8;
                }
            }
            let h = score(&log)
                .hovers
                .into_iter()
                .find(|h| h.segment == i)
                .unwrap();
            assert!(!h.pass, "{h:?}");
            assert!(h.faults.iter().any(|f| f.contains("고도")), "{h:?}");
        }
    }

    #[test]
    fn position_outside_one_meter_fails() {
        let tol = test_rules().tolerances;
        let s = samples(|_| ([1.2, 0.0], 4.0));
        assert!(!evaluate_hover(&s, [0.0, 0.0], 4.0, &tol).pass);
    }
}
