//! 드론 조립(부품 조합): 시중 부품 사양(`web/public/parts/catalog.json`)으로
//! 조립 가능 여부(장착 구멍·프롭 크기·전압)와 성능(추력표 → 추력 대 무게비·호버 전류·비행 시간)을 따지고,
//! 시뮬레이터가 날릴 비행 제원(`AirframeConfig`)을 만든다.
//!
//! 사양 값은 제조사 공개 자료(SOURCES.md)이고, 추력표가 없거나 다른 프롭이면 프롭 이론식으로 추정한다(추정이라고 알린다).

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::airframe::AirframeConfig;

const G: f64 = 9.80665;
const RHO: f64 = 1.225;

#[derive(Debug, Clone, Deserialize)]
pub struct Catalog {
    pub parts: Vec<Value>,
}

impl Catalog {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
    pub fn get(&self, id: &str) -> Option<&Value> {
        self.parts.iter().find(|p| p["id"] == id)
    }
}

/// 고른 부품(부품 id). 없으면 None
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct BuildSpec {
    pub frame: Option<String>,
    pub motor: Option<String>,
    pub propeller: Option<String>,
    pub esc: Option<String>,
    pub flight_controller: Option<String>,
    pub battery: Option<String>,
    pub gps: Option<String>,
    pub bec_pdb: Option<String>,
    /// 분배 보드(PDB): 개별 변속기에 배터리 전원을 나눠 준다
    pub pdb: Option<String>,
    pub gimbal_camera: Option<String>,
    pub fpv_camera: Option<String>,
    pub vtx: Option<String>,
    pub receiver: Option<String>,
    pub spray_system: Option<String>,
    /// 그 밖에 싣는 짐(g)
    pub payload_g: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    /// 조립할 수 없거나 날 수 없다
    Error,
    /// 날 수는 있지만 문제가 생긴다
    Warn,
    Info,
}

#[derive(Debug, Clone, Serialize)]
pub struct Issue {
    pub level: Level,
    pub code: &'static str,
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Perf {
    /// 이륙 중량(g)과 부품별 무게
    pub auw_g: f64,
    pub mass_parts: Vec<(String, f64)>,
    pub rotors: u32,
    /// 배터리 공칭 전압(V)
    pub voltage_v: f64,
    /// 모터 하나 최대 추력(g)·최대 전류(A)
    pub max_thrust_g: f64,
    pub max_current_a: f64,
    /// 추력 대 무게비, 호버 스로틀(0~1), 호버 전체 전류(A), 풀스로틀 전체 전류(A)
    pub thrust_to_weight: f64,
    pub hover_throttle: f64,
    pub hover_current_a: f64,
    pub full_current_a: f64,
    /// 배터리가 계속 낼 수 있는 전류(A)
    pub battery_max_a: f64,
    /// 호버 비행 시간(분, 배터리 80%까지)
    pub hover_time_min: f64,
    /// 추력을 어떻게 얻었나: table(제조사 추력표) / scaled(다른 전압·스로틀로 환산) / estimate(프롭 이론식)
    pub thrust_source: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Assessment {
    /// 모든 필수 부품이 맞물려 조립되는지
    pub can_assemble: bool,
    /// 시동을 걸어 날 수 있는지(조립되고, 뜰 추력이 있고, 타 버리지 않는지)
    pub can_fly: bool,
    pub issues: Vec<Issue>,
    pub perf: Perf,
    /// 시뮬레이터 비행 제원(조립되면)
    pub airframe: Option<AirframeConfig>,
}

fn num(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}
fn text<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(|x| x.as_str())
}

/// "30.5x30.5", "25x25 (4-M3)" → (30.5, 30.5)
pub fn parse_pattern(s: &str) -> Option<(f64, f64)> {
    let s = s.replace(['×', 'X'], "x");
    let (a, b) = s.split_once('x')?;
    let a: f64 = a
        .trim()
        .rsplit(|c: char| !(c.is_ascii_digit() || c == '.'))
        .next()?
        .parse()
        .ok()?;
    let b: String = b
        .trim()
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    Some((a, b.parse().ok()?))
}

/// 셀 수 범위: [4, 6] 또는 "3-6S", "2-8S (kit)" → (lo, hi)
pub fn cell_range(v: &Value, k: &str) -> Option<(u32, u32)> {
    let x = v.get(k)?;
    if let Some(a) = x.as_array() {
        let lo = a.first()?.as_f64()? as u32;
        let hi = a.get(1).and_then(|y| y.as_f64()).unwrap_or(lo as f64) as u32;
        return Some((lo, hi));
    }
    let s = x.as_str()?;
    let i = s.find(['S', 's'])?;
    let head = &s[..i];
    let (lo, hi) = head.rsplit_once('-')?;
    let lo: String = lo
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    Some((lo.parse().ok()?, hi.trim().parse().ok()?))
}

/// 추력표 행
#[derive(Debug, Clone, Copy)]
struct Row {
    v: f64,
    pct: f64,
    thrust_g: f64,
    current_a: f64,
    rpm: Option<f64>,
}

/// 추력표 행의 프롭 이름에서 지름(인치): "T5147"→5.1, "T1045"→10, "15x5 carbon"→15, "36x19"→36, "30-inch"→30
fn prop_diameter_of(label: &str, class: &str) -> Option<f64> {
    if let Some((a, _)) = parse_pattern(label) {
        return Some(a);
    }
    let digits: String = label
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    if digits.contains('.') {
        return digits.parse().ok();
    }
    if digits.len() >= 4 {
        // 4자리 프롭 이름: 5인치급은 앞 두 자리가 51 → 5.1, 중형·대형은 앞 두 자리가 인치
        let two: f64 = digits[..2].parse().ok()?;
        return Some(if class == "fpv5" { two / 10.0 } else { two });
    }
    digits.parse().ok()
}

/// 리튬 배터리 공칭 셀 전압
fn cell_v(battery: &Value) -> f64 {
    match text(battery, "chemistry") {
        Some(c) if c.to_lowercase().contains("ion") => 3.6,
        _ => 3.7,
    }
}

/// 모터 하나의 추력·전류 곡선(프롭·전압을 맞춘 것): 스로틀 100%에서의 추력·전류와 호버 전류 계산
struct Propulsion {
    max_thrust_g: f64,
    max_current_a: f64,
    max_rpm: f64,
    /// (추력 g, 전류 A) 점들(전압 환산)
    curve: Vec<(f64, f64)>,
    source: &'static str,
}

impl Propulsion {
    /// 추력 thrust_g를 낼 때 전류(A): 곡선 사이를 잇고, 밖은 전력 ∝ 추력^1.5로 늘린다
    fn current_at(&self, thrust_g: f64) -> f64 {
        let c = &self.curve;
        if c.is_empty() {
            return 0.0;
        }
        if thrust_g <= c[0].0 {
            return c[0].1 * (thrust_g / c[0].0).max(0.0).powf(1.5);
        }
        for w in c.windows(2) {
            if thrust_g <= w[1].0 {
                let t = (thrust_g - w[0].0) / (w[1].0 - w[0].0);
                return w[0].1 + t * (w[1].1 - w[0].1);
            }
        }
        let last = c[c.len() - 1];
        last.1 * (thrust_g / last.0).powf(1.5)
    }
}

/// 프롭 이론식: 추력 T = Ct ρ n² D⁴, 동력 P = Cp ρ n³ D⁵ (n 회전/초)
fn prop_model(
    kv: f64,
    volt: f64,
    d_in: f64,
    pitch_in: f64,
    blades: f64,
    p_max_w: Option<f64>,
) -> Propulsion {
    let d = d_in * 0.0254;
    let ct = 0.085 + 0.012 * (blades - 2.0).max(0.0);
    let cp = (0.035 * (pitch_in / d_in) / 0.45 + 0.005 * (blades - 2.0).max(0.0)).max(0.02);
    let mut n = kv * volt * 0.8 / 60.0;
    let mut p = cp * RHO * n.powi(3) * d.powi(5);
    if let Some(pm) = p_max_w {
        if p > pm {
            n *= (pm / p).cbrt();
            p = pm;
        }
    }
    let t = ct * RHO * n * n * d.powi(4) / G * 1000.0;
    let eff = 0.8;
    let i = p / (volt * eff);
    let curve = (1..=10)
        .map(|k| {
            let f = k as f64 / 10.0;
            (t * f * f, i * f.powi(3))
        })
        .collect();
    Propulsion {
        max_thrust_g: t,
        max_current_a: i,
        max_rpm: n * 60.0,
        curve,
        source: "estimate",
    }
}

fn propulsion(motor: &Value, prop: Option<&Value>, volt: f64, class: &str) -> Propulsion {
    let kv = num(motor, "kv").unwrap_or(1000.0);
    let (d_in, pitch, blades) = match prop {
        Some(p) => (
            num(p, "diameter_in").unwrap_or(5.0),
            num(p, "pitch_in").unwrap_or(4.0),
            num(p, "blades").unwrap_or(2.0),
        ),
        None => (5.0, 4.0, 2.0),
    };
    let rows: Vec<(Row, Option<f64>)> = motor
        .get("thrust_table")
        .and_then(|t| t.as_array())
        .map(|a| {
            a.iter()
                .filter(|r| !r.get("derived").and_then(|x| x.as_bool()).unwrap_or(false))
                .filter_map(|r| {
                    Some((
                        Row {
                            v: num(r, "voltage_v")?,
                            pct: num(r, "throttle_pct")?,
                            thrust_g: num(r, "thrust_g")?,
                            current_a: num(r, "current_a")?,
                            rpm: num(r, "rpm"),
                        },
                        text(r, "prop").and_then(|s| prop_diameter_of(s, class)),
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    // 같은 지름의 프롭으로 잰 행(5인치급 ±0.3인치, 그 밖 ±8%)
    let tol = if class == "fpv5" { 0.3 } else { d_in * 0.08 };
    let mut same: Vec<Row> = rows
        .iter()
        .filter(|(_, pd)| pd.is_some_and(|pd| (pd - d_in).abs() <= tol))
        .map(|(r, _)| *r)
        .collect();
    if same.is_empty() {
        // 추력표가 없거나 다른 프롭: 이론식(모터 최대 전력으로 제한), 최대 추력만 공개된 모터는 그 값에 맞춘다
        let mut p = prop_model(kv, volt, d_in, pitch, blades, num(motor, "max_power_w"));
        if let (Some(mt), true) = (num(motor, "max_thrust_g"), rows.is_empty()) {
            let k = mt / p.max_thrust_g;
            if k < 1.0 {
                p.max_thrust_g = mt;
                p.max_current_a *= k.powf(1.5);
                p.curve = p
                    .curve
                    .iter()
                    .map(|(t, i)| (t * k, i * k.powf(1.5)))
                    .collect();
            }
        }
        return p;
    }
    same.sort_by(|a, b| a.pct.total_cmp(&b.pct));
    // 전압 환산: 회전수 ∝ 전압 → 추력 ∝ V², 전류 ∝ V²
    let vt = same[0].v;
    let k = (volt / vt).powi(2);
    let mut curve: Vec<(f64, f64)> = same
        .iter()
        .map(|r| (r.thrust_g * k, r.current_a * k))
        .collect();
    let top = same[same.len() - 1];
    let mut source = if (volt - vt).abs() / vt < 0.05 {
        "table"
    } else {
        "scaled"
    };
    let (mut tmax, mut imax) = (top.thrust_g * k, top.current_a * k);
    if top.pct < 99.0 {
        // 100%가 없으면 마지막 점에서 늘린다(추력 ∝ 스로틀², 전류 ∝ 스로틀³)
        let f = 100.0 / top.pct;
        tmax *= f * f;
        imax *= f.powi(3);
        curve.push((tmax, imax));
        source = "scaled";
    }
    let max_rpm = top
        .rpm
        .map(|r| r * (volt / vt) * 100.0 / top.pct)
        .unwrap_or(kv * volt * 0.8);
    Propulsion {
        max_thrust_g: tmax,
        max_current_a: imax,
        max_rpm,
        curve,
        source,
    }
}

/// 장착 구멍이 프레임 목록에 맞는지("16-25 (slotted range)" 같은 범위도)
fn mount_fits(frame_list: &[String], pat: (f64, f64)) -> Option<bool> {
    if frame_list.is_empty() {
        return None;
    }
    for f in frame_list {
        if let Some(p) = parse_pattern(f) {
            // 십자형 구멍(16×19처럼 두 간격이 다른 모터)은 둘 중 한 간격만 프레임과 맞으면 볼트 두 쌍으로 고정된다
            let near = |a: f64, b: f64| (a - b).abs() < 0.6;
            if near(p.0, pat.0) && near(p.1, pat.1)
                || (pat.0 - pat.1).abs() > 0.6
                    && (near(p.0, pat.0) || near(p.0, pat.1))
                    && near(p.0, p.1)
            {
                return Some(true);
            }
        } else if let Some((lo, hi)) = f.split_once('-') {
            let lo: f64 = lo.trim().parse().unwrap_or(f64::NAN);
            let hi: f64 = hi
                .trim()
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect::<String>()
                .parse()
                .unwrap_or(f64::NAN);
            if pat.0 >= lo - 0.1 && pat.0 <= hi + 0.1 {
                return Some(true);
            }
        }
    }
    Some(false)
}

fn strings(v: &Value, k: &str) -> Vec<String> {
    v.get(k)
        .and_then(|x| x.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|s| s.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

/// 부품 조합을 따진다. `template`은 같은 급의 기본 비행 제원(관성·이득·한계의 바탕)
pub fn assess(cat: &Catalog, spec: &BuildSpec, template: &AirframeConfig) -> Assessment {
    let mut issues: Vec<Issue> = Vec::new();
    let mut err = |code: &'static str, text: String| {
        issues.push(Issue {
            level: Level::Error,
            code,
            text,
        })
    };
    let pick = |id: &Option<String>| id.as_deref().and_then(|i| cat.get(i));
    let frame = pick(&spec.frame);
    let motor = pick(&spec.motor);
    let prop = pick(&spec.propeller);
    let esc = pick(&spec.esc);
    let fc = pick(&spec.flight_controller);
    let battery = pick(&spec.battery);
    let integrated = motor.is_some_and(|m| {
        // 카탈로그에는 true 또는 {continuous_a, type} 객체로 적혀 있다
        m.get("integrated_esc")
            .is_some_and(|x| x.as_bool().unwrap_or(false) || x.is_object())
    });
    for (part, label) in [
        (frame, "프레임"),
        (motor, "모터"),
        (fc, "비행제어기(FC)"),
        (battery, "배터리"),
    ] {
        if part.is_none() {
            err("missing", format!("{label}를 골라야 조립할 수 있습니다"));
        }
    }
    if prop.is_none() && !integrated {
        err("missing", "프로펠러를 골라야 조립할 수 있습니다".into());
    }
    if esc.is_none() && !integrated {
        err(
            "missing",
            "변속기(ESC)를 골라야 모터를 돌릴 수 있습니다".into(),
        );
    }
    let (Some(frame), Some(motor), Some(fc), Some(battery)) = (frame, motor, fc, battery) else {
        return Assessment {
            can_assemble: false,
            can_fly: false,
            issues,
            perf: Perf::default(),
            airframe: None,
        };
    };
    let class = text(frame, "class").unwrap_or("mid").to_string();
    let rotors = num(frame, "arm_count").unwrap_or(4.0).max(3.0) as u32;
    let cells = num(battery, "cells_s").unwrap_or(4.0) as u32;
    let volt = cells as f64 * cell_v(battery);
    let mut assemble_ok = true;
    let mut fly_ok = true;
    let mut push = |level: Level, code: &'static str, text: String| {
        issues.push(Issue { level, code, text });
    };

    // ── 조립: 프롭 크기·장착 구멍·스택 ──
    let d_in = prop.and_then(|p| num(p, "diameter_in"));
    if let (Some(d), Some(maxp)) = (d_in, num(frame, "max_prop_in")) {
        if d > maxp + 0.25 {
            assemble_ok = false;
            push(
                Level::Error,
                "prop_too_big",
                format!("프롭({d}인치)이 프레임이 받는 최대({maxp}인치)보다 커서 프롭끼리·프레임에 닿습니다 — 달 수 없습니다"),
            );
        }
    }
    let frame_motor = strings(frame, "motor_mount_patterns_mm");
    if let Some(mp) = text(motor, "mount_pattern_mm").and_then(parse_pattern) {
        if mount_fits(&frame_motor, mp) == Some(false) {
            assemble_ok = false;
            push(
                Level::Error,
                "motor_mount",
                format!(
                    "모터 장착 구멍({}×{}mm)이 프레임 암({})과 맞지 않아 볼트를 끼울 수 없습니다",
                    mp.0,
                    mp.1,
                    frame_motor.join("·")
                ),
            );
        }
    }
    let frame_stack = strings(frame, "stack_mounts_mm");
    let fc_pat = text(fc, "mount_pattern_mm").and_then(parse_pattern);
    let esc_pat = esc
        .and_then(|e| text(e, "mount_pattern_mm"))
        .and_then(parse_pattern);
    let esc_4in1 = esc.is_some_and(|e| text(e, "type") == Some("4in1"));
    for (pat, what) in [
        (fc_pat, "비행제어기"),
        (if esc_4in1 { esc_pat } else { None }, "4-in-1 변속기"),
    ] {
        if let Some(p) = pat {
            if mount_fits(&frame_stack, p) == Some(false) {
                assemble_ok = false;
                push(
                    Level::Error,
                    "stack_mount",
                    format!(
                        "{what} 고정 구멍({}×{}mm)이 프레임 스택 자리({})와 맞지 않습니다",
                        p.0,
                        p.1,
                        frame_stack.join("·")
                    ),
                );
            }
        }
    }
    if let (Some(a), Some(b), true) = (fc_pat, esc_pat, esc_4in1) {
        if (a.0 - b.0).abs() > 0.6 {
            push(
                Level::Warn,
                "stack_mismatch",
                format!("비행제어기({}mm)와 변속기({}mm)의 구멍 간격이 달라 한 스택으로 쌓을 수 없습니다 — 따로 고정하고 배선을 늘려야 합니다", a.0, b.0),
            );
        }
    }

    // ── 전원 분배: 개별 변속기는 분배 보드(PDB)나 PDB가 내장된 프레임 아래판에서 배터리 전원을 나눠 받는다 ──
    // 분배 보드 칸 또는 분배를 겸하는 전원 모듈(PM06 등)
    let pdb =
        pick(&spec.pdb).or_else(|| pick(&spec.bec_pdb).filter(|p| num(p, "pdb_outputs").is_some()));
    let pdb_outputs = pdb.and_then(|p| num(p, "pdb_outputs"));
    let frame_pdb = frame
        .get("pdb_integrated")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);
    if let (Some(e), false, false) = (esc, integrated, esc_4in1) {
        let k = rotors as f64;
        if frame_pdb {
            // 프레임 아래판이 PDB — 따로 살 것 없음
        } else if let Some(outs) = pdb_outputs {
            if outs < k {
                assemble_ok = false;
                push(
                    Level::Error,
                    "pdb_outputs",
                    format!("분배 보드(PDB)의 변속기 자리가 {outs}개인데 모터가 {rotors}개입니다 — 변속기를 다 이을 수 없습니다"),
                );
            }
            if let (Some(pad), Some(a)) = (
                pdb.and_then(|p| num(p, "pdb_pad_a")),
                num(e, "continuous_a"),
            ) {
                if a > pad {
                    push(
                        Level::Warn,
                        "pdb_pad_a",
                        format!("PDB 패드 하나는 {pad}A까지인데 변속기는 {a}A용입니다 — 급하게 비행하면 패드가 뜨거워집니다"),
                    );
                }
            }
        } else {
            assemble_ok = false;
            push(
                Level::Error,
                "pdb_missing",
                format!("개별 변속기 {rotors}개에 배터리 전원을 나눠 줄 분배 보드(PDB)가 없습니다 — 분배 보드 칸에서 PDB를 고르거나 PDB가 내장된 프레임을 쓰세요"),
            );
        }
    }
    if esc_4in1 && pdb_outputs.is_some() {
        push(
            Level::Info,
            "pdb_unneeded",
            "4-in-1 변속기가 전원을 나눠 주므로 분배 보드(PDB)는 없어도 됩니다 — 무게만 늘어납니다(전류 센서·BEC가 필요하면 둡니다)".into(),
        );
    }

    // ── 전압: 배터리 셀 수가 모터·변속기·비행제어기 허용 범위 안인지 ──
    let bat_name = format!("{cells}S({volt:.1}V)");
    if let Some((lo, hi)) = cell_range(motor, "cell_range") {
        if cells > hi {
            fly_ok = false;
            push(Level::Error, "cells_motor", format!("모터는 {lo}~{hi}S용인데 배터리가 {bat_name}입니다 — 회전수·전류가 지나쳐 모터가 탑니다"));
        } else if cells < lo {
            push(
                Level::Warn,
                "cells_motor_low",
                format!("모터는 {lo}~{hi}S용인데 배터리가 {bat_name}입니다 — 힘이 모자랍니다"),
            );
        }
    }
    if let Some(e) = esc {
        if let Some((lo, hi)) = cell_range(e, "cell_range") {
            if cells > hi {
                fly_ok = false;
                push(Level::Error, "cells_esc", format!("변속기는 {lo}~{hi}S용인데 배터리가 {bat_name}입니다 — 전원을 넣는 순간 변속기가 탑니다"));
            } else if cells < lo {
                fly_ok = false;
                push(
                    Level::Error,
                    "cells_esc_low",
                    format!(
                        "변속기는 {lo}~{hi}S용인데 배터리가 {bat_name}입니다 — 켜지지 않습니다"
                    ),
                );
            }
        }
    }
    let fc_input = text(fc, "input_voltage_range").unwrap_or("");
    // 셀 수(nS)로 적힌 입력 범위가 없고 전압(V)만 적혔으면 5V 전원 모듈로만 켜는 비행제어기
    let needs_pm = cell_range(fc, "input_voltage_range").is_none() && fc_input.contains('V');
    if needs_pm {
        // 픽스호크류: 5V 전원 모듈(PM)로만 전원을 받는다
        if spec.bec_pdb.is_none() {
            fly_ok = false;
            push(Level::Error, "fc_power", "이 비행제어기는 배터리를 바로 꽂을 수 없습니다(5V 입력) — 전원 모듈(PM)·BEC를 골라야 켜집니다".into());
        }
    } else if let Some((lo, hi)) = cell_range(fc, "input_voltage_range") {
        if cells > hi {
            fly_ok = false;
            push(Level::Error, "cells_fc", format!("비행제어기는 {lo}~{hi}S 입력인데 배터리가 {bat_name}입니다 — 레귤레이터가 탑니다"));
        }
    }

    // ── 무게 ──
    let mut parts_mass: Vec<(String, f64)> = Vec::new();
    let mut add = |label: &str, part: Option<&Value>, count: f64| {
        if let Some(p) = part {
            let m = num(p, "mass_g").unwrap_or(0.0) * count;
            if m > 0.0 {
                parts_mass.push((label.to_string(), m));
            }
        }
    };
    let n = rotors as f64;
    add("프레임", Some(frame), 1.0);
    add("모터", Some(motor), n);
    if !integrated {
        add("프로펠러", prop, n);
        add("변속기", esc, if esc_4in1 { 1.0 } else { n });
    }
    add("비행제어기", Some(fc), 1.0);
    add("배터리", Some(battery), 1.0);
    for (label, id) in [
        ("GPS", &spec.gps),
        ("전원 모듈·BEC", &spec.bec_pdb),
        ("분배 보드", &spec.pdb),
        ("짐벌 카메라", &spec.gimbal_camera),
        ("FPV 카메라", &spec.fpv_camera),
        ("영상 송신기", &spec.vtx),
        ("수신기", &spec.receiver),
        ("살포 장치", &spec.spray_system),
    ] {
        add(label, pick(id), 1.0);
    }
    if spec.payload_g > 0.0 {
        parts_mass.push(("짐".into(), spec.payload_g));
    }
    let parts_sum: f64 = parts_mass.iter().map(|(_, m)| m).sum();
    // 배선·나사·커넥터·스트랩(부품 무게의 6%)
    let wiring = parts_sum * 0.06;
    parts_mass.push(("배선·나사·커넥터".into(), wiring));
    let auw = parts_sum + wiring;
    if let Some(mt) = num(frame, "max_takeoff_g") {
        if auw > mt {
            push(Level::Warn, "frame_overload", format!("이륙 중량 {:.0}g이 프레임 최대 이륙 중량 {mt:.0}g을 넘습니다 — 암이 휘고 진동이 커집니다", auw));
        }
    }

    // ── 추력·전류 ──
    let pr = propulsion(motor, prop, volt, &class);
    let tw = pr.max_thrust_g * n / auw;
    let hover_per = auw / n;
    let hover_throttle = (hover_per / pr.max_thrust_g).sqrt();
    let hover_a = pr.current_at(hover_per) * n;
    let full_a = pr.max_current_a * n;
    if pr.source == "estimate" {
        push(
            Level::Info,
            "estimate",
            "이 모터·프롭 조합은 제조사 추력표가 없어 프롭 이론식으로 추정했습니다".into(),
        );
    }
    let min_tw = if class == "fpv5" { 4.0 } else { 1.8 };
    if tw < 1.0 {
        fly_ok = false;
        push(
            Level::Error,
            "no_lift",
            format!("추력 대 무게비 {tw:.2} — 최대 추력이 무게보다 작아 뜨지 않습니다"),
        );
    } else if tw < 1.4 {
        push(
            Level::Warn,
            "low_tw",
            format!(
                "추력 대 무게비 {tw:.2} — 겨우 뜨고 조종 여유가 없습니다(바람·기동에 버티지 못함)"
            ),
        );
    } else if tw < min_tw {
        push(
            Level::Warn,
            "tw_margin",
            format!(
                "추력 대 무게비 {tw:.2} — 이 급은 {min_tw:.1} 이상을 권합니다(바람에 약하고 둔함)"
            ),
        );
    }
    if let Some(mi) = num(motor, "max_current_a") {
        if pr.max_current_a > mi * 1.1 {
            push(Level::Warn, "motor_overcurrent", format!("풀스로틀 모터 전류 {:.0}A가 모터 최대 {mi:.0}A를 넘습니다 — 오래 당기면 모터가 뜨거워져 탑니다", pr.max_current_a));
        }
    }
    if let Some(e) = esc {
        let cont = num(e, "continuous_a");
        let burst = num(e, "burst_a").or(cont);
        if let Some(b) = burst {
            if pr.max_current_a > b {
                fly_ok = false;
                push(Level::Error, "esc_burst", format!("모터 최대 전류 {:.0}A가 변속기 순간 한계 {b:.0}A를 넘습니다 — 풀스로틀에서 변속기가 탑니다", pr.max_current_a));
            } else if cont.is_some_and(|c| pr.max_current_a > c) {
                push(Level::Warn, "esc_cont", format!("모터 최대 전류 {:.0}A가 변속기 연속 {:.0}A보다 큽니다 — 짧게만 버팁니다(열)", pr.max_current_a, cont.unwrap()));
            }
        }
    }
    let cap_ah = num(battery, "capacity_mah").unwrap_or(0.0) / 1000.0;
    let c_cont = num(battery, "c_rating_continuous").unwrap_or(20.0);
    let bat_max = cap_ah * c_cont;
    if full_a > bat_max * 1.3 {
        push(Level::Error, "battery_c", format!("풀스로틀 전류 {full_a:.0}A가 배터리 한계 {bat_max:.0}A({c_cont}C)를 크게 넘습니다 — 전압이 떨어져 비행제어기가 꺼질 수 있습니다"));
        fly_ok = false;
    } else if full_a > bat_max {
        push(Level::Warn, "battery_c_low", format!("풀스로틀 전류 {full_a:.0}A가 배터리 연속 한계 {bat_max:.0}A보다 큽니다 — 전압이 떨어지고 배터리가 부풉니다"));
    }
    // 전자 장비 전력(W): 비행제어기·수신기·GPS 약 3W + 짐벌·영상
    let mut avionics_w = 3.0;
    for id in [
        &spec.gimbal_camera,
        &spec.vtx,
        &spec.fpv_camera,
        &spec.spray_system,
    ] {
        avionics_w += pick(id).and_then(|p| num(p, "power_w")).unwrap_or(0.0);
    }
    let hover_total = hover_a + avionics_w / volt;
    let hover_min = if hover_total > 0.0 {
        cap_ah * 0.8 / hover_total * 60.0
    } else {
        0.0
    };

    // 방제기인데 살포 장치(펌프)가 없으면 방제 과정에서 살포할 수 없다
    if text(frame, "class") == Some("agri") && spec.spray_system.is_none() {
        push(
            Level::Info,
            "no_spray",
            "살포 장치(펌프)가 없습니다 — 방제 과정에서 약을 뿌릴 수 없습니다".into(),
        );
    }
    // ── 장비 ──
    let fw = strings(fc, "firmware_support").join(",");
    // 비행제어기 키트에 GPS가 들어 있으면(농업용 K++ 등) 따로 고르지 않아도 된다
    let fc_gps = fc
        .get("includes_gps")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);
    if spec.gps.is_none() && !fc_gps {
        push(
            Level::Info,
            "no_gps",
            "GPS가 없습니다 — 자세모드로만 비행할 수 있고 자동 귀환(RTH)이 안 됩니다".into(),
        );
    } else if !fw.is_empty()
        && !fw.contains("ArduPilot")
        && !fw.contains("PX4")
        && !fw.contains("INAV")
        // 농업용 전용 비행제어기(JIYI 등)는 GPS 위치 유지·자동 비행을 한다
        && !fc_gps
    {
        push(Level::Warn, "fw_gps", format!("비행제어기 펌웨어({fw})는 GPS 위치 유지를 하지 않습니다 — GPS는 구조용 귀환에만 쓰입니다"));
    }
    if spec.gimbal_camera.is_some() && class == "fpv5" {
        push(
            Level::Warn,
            "gimbal_on_fpv",
            "5인치 FPV 기체에 짐벌 카메라는 무겁고 진동이 큽니다".into(),
        );
    }
    if let (Some(v), Some(c)) = (pick(&spec.vtx), pick(&spec.fpv_camera)) {
        let sv = text(v, "system").unwrap_or("").to_lowercase();
        let sc = text(c, "system").unwrap_or("").to_lowercase();
        let digital =
            |s: &str| s.contains("dji") || s.contains("walksnail") || s.contains("hdzero");
        if digital(&sv) != digital(&sc) {
            push(
                Level::Error,
                "video_mismatch",
                "FPV 카메라와 영상 송신기의 방식(아날로그·디지털)이 달라 영상이 나오지 않습니다"
                    .into(),
            );
        }
    }

    let can_assemble = assemble_ok && !issues.iter().any(|i| i.code == "missing");
    let can_fly = can_assemble && fly_ok;
    let perf = Perf {
        auw_g: auw,
        mass_parts: parts_mass,
        rotors,
        voltage_v: volt,
        max_thrust_g: pr.max_thrust_g,
        max_current_a: pr.max_current_a,
        thrust_to_weight: tw,
        hover_throttle,
        hover_current_a: hover_a,
        full_current_a: full_a,
        battery_max_a: bat_max,
        hover_time_min: hover_min,
        thrust_source: pr.source.into(),
    };
    // 전기 한계: 비행 중 과열·전압 강하를 따지게(시뮬레이터)
    let elec = crate::airframe::Electrical {
        motor_full_a: pr.max_current_a,
        motor_max_a: num(motor, "max_current_a"),
        esc_cont_a: esc.and_then(|e| num(e, "continuous_a")),
        esc_burst_a: esc.and_then(|e| num(e, "burst_a").or(num(e, "continuous_a"))),
        battery_max_a: bat_max.max(1.0),
        avionics_a: avionics_w / volt,
    };
    let airframe = can_assemble.then(|| {
        let mut a = to_airframe(template, frame, prop, &perf, pr.max_rpm, d_in);
        a.electrical = Some(elec);
        a.spray = spray_of(template, frame, pick(&spec.spray_system), &perf, cap_ah);
        if let Some(sp) = &a.spray {
            // 방제기 비행 제원의 무게는 약통을 가득 채운 이륙 중량(살포하며 가벼워진다)
            a.mass_kg = (perf.auw_g - spec.payload_g) / 1000.0 + sp.tank_l;
        }
        a
    });
    Assessment {
        can_assemble,
        can_fly,
        issues,
        perf,
        airframe,
    }
}

/// 방제기 살포 장치 제원: 약통(프레임)·펌프 유량(살포 장치)·살포폭(축간 거리)·배터리 에너지.
/// 펌프가 없으면 살포 장치가 없는 기체(None)
fn spray_of(
    t: &AirframeConfig,
    frame: &Value,
    pump: Option<&Value>,
    perf: &Perf,
    cap_ah: f64,
) -> Option<crate::spray::SprayConfig> {
    let base = t.spray?;
    let pump = pump?;
    let mut c = base;
    if let Some(l) = num(frame, "tank_l") {
        c.tank_l = l;
    }
    if let Some(f) = num(pump, "pump_lpm") {
        c.max_flow_lpm = f;
    }
    // 살포폭은 기체 크기(로터 하강풍 폭)에 비례: 기본 기체 축간 거리 기준
    let wb = num(frame, "wheelbase_mm").map(|w| w / 1000.0);
    if let Some(wb) = wb {
        c.swath_m = base.swath_m * wb / (t.rotors.arm_length_m * 2.0);
    }
    if perf.voltage_v > 0.0 && cap_ah > 0.0 {
        c.battery_wh = Some(cap_ah * perf.voltage_v);
    }
    if let Some(w) = num(pump, "power_w") {
        c.electronics_w = base.electronics_w.max(w + 40.0);
    }
    Some(c)
}

/// 같은 급 기본 제원을 바탕으로 무게·크기·추력에 맞춰 비행 제원을 만든다
fn to_airframe(
    t: &AirframeConfig,
    frame: &Value,
    prop: Option<&Value>,
    perf: &Perf,
    max_rpm: f64,
    d_in: Option<f64>,
) -> AirframeConfig {
    let mut a = t.clone();
    let wheelbase = num(frame, "wheelbase_mm").unwrap_or(t.rotors.arm_length_m * 2000.0) / 1000.0;
    let arm = wheelbase / 2.0;
    let size = arm / t.rotors.arm_length_m;
    let mass = perf.auw_g / 1000.0;
    let mk = mass / t.mass_kg;
    let d = d_in.map(|d| d * 0.0254).unwrap_or(t.rotors.prop_diameter_m);
    let dk = d / t.rotors.prop_diameter_m;
    a.name = format!("{} 조립 기체", text(frame, "model").unwrap_or("사용자"));
    a.provisional = true;
    a.mass_kg = mass;
    a.inertia_kg_m2 = t.inertia_kg_m2.map(|i| i * mk * size * size);
    a.skid_height_m = t.skid_height_m * size.sqrt();
    a.rotors.count = perf.rotors;
    a.rotors.arm_length_m = arm;
    a.rotors.prop_diameter_m = d;
    if let Some(b) = prop.and_then(|p| num(p, "blades")) {
        a.rotors.blades = b as u32;
    }
    a.rotors.first_motor_azimuth_deg = 180.0 / perf.rotors as f64;
    // 회전 방향은 펌웨어 기본 배치(ArduPilot·PX4·Betaflight 모두 같음)를 따른다:
    // 쿼드 X·헥사 X는 앞 오른쪽 모터가 반시계(CCW), 옥토 X는 앞 오른쪽(22.5°)이 시계(CW)
    a.rotors.first_motor_cw = perf.rotors == 8;
    a.rotors.max_thrust_n = perf.max_thrust_g / 1000.0 * G;
    a.rotors.max_rpm = max_rpm.max(500.0);
    a.rotors.idle_rpm = a.rotors.max_rpm * (t.rotors.idle_rpm / t.rotors.max_rpm);
    // 큰 프롭은 늦게 돈다(관성): 시간 상수 ∝ 지름
    a.rotors.spin_up_tau_s = t.rotors.spin_up_tau_s * dk;
    a.rotors.spin_down_tau_s = t.rotors.spin_down_tau_s * dk;
    a.rotors.torque_per_thrust_m = t.rotors.torque_per_thrust_m * dk;
    a.aero.drag_area_m2 = t.aero.drag_area_m2.map(|x| x * size * size);
    a.aero.angular_damping = t.aero.angular_damping.map(|x| x * mk * size * size);
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cat() -> Catalog {
        Catalog::from_json(include_str!("../../../web/public/parts/catalog.json")).unwrap()
    }
    fn tpl(name: &str) -> AirframeConfig {
        let s = match name {
            "fpv" => include_str!("../../../web/public/airframes/fpv-220mm.json"),
            "mid" => include_str!("../../../web/public/airframes/quad-400mm.json"),
            _ => include_str!("../../../web/public/airframes/generic-1jong.json"),
        };
        AirframeConfig::from_json(s).unwrap()
    }
    fn spec(ids: &[(&str, &str)]) -> BuildSpec {
        let mut s = BuildSpec::default();
        for (k, v) in ids {
            let v = Some(v.to_string());
            match *k {
                "frame" => s.frame = v,
                "motor" => s.motor = v,
                "propeller" => s.propeller = v,
                "esc" => s.esc = v,
                "fc" => s.flight_controller = v,
                "battery" => s.battery = v,
                "gps" => s.gps = v,
                "bec" => s.bec_pdb = v,
                "pdb" => s.pdb = v,
                "spray" => s.spray_system = v,
                _ => panic!("{k}"),
            }
        }
        s
    }

    #[test]
    fn parsers() {
        assert_eq!(parse_pattern("30.5x30.5"), Some((30.5, 30.5)));
        assert_eq!(parse_pattern("25x25 (4-M3)"), Some((25.0, 25.0)));
        assert_eq!(
            cell_range(&serde_json::json!({"r": "3-6S"}), "r"),
            Some((3, 6))
        );
        assert_eq!(
            cell_range(&serde_json::json!({"r": "2-8S (kit)"}), "r"),
            Some((2, 8))
        );
        assert_eq!(
            cell_range(&serde_json::json!({"r": [4, 6]}), "r"),
            Some((4, 6))
        );
        assert_eq!(prop_diameter_of("T5147", "fpv5"), Some(5.1));
        assert_eq!(prop_diameter_of("T1045", "mid"), Some(10.0));
        assert_eq!(prop_diameter_of("15x5 carbon", "mid"), Some(15.0));
        let x500 = ["16x16".to_string(), "19x19".to_string()];
        assert_eq!(
            mount_fits(&x500, (16.0, 19.0)),
            Some(true),
            "십자형 16×19 모터"
        );
        assert_eq!(mount_fits(&x500, (25.0, 25.0)), Some(false));
        assert_eq!(
            mount_fits(&[], (25.0, 25.0)),
            None,
            "프레임 사양을 모르면 판정하지 않음"
        );
    }

    #[test]
    fn catalog_ids_unique_and_have_mass() {
        let c = cat();
        let mut ids = std::collections::HashSet::new();
        for p in &c.parts {
            let id = p["id"].as_str().unwrap();
            assert!(ids.insert(id), "id 겹침 {id}");
            assert!(p["category"].is_string(), "{id}");
        }
    }

    #[test]
    fn five_inch_freestyle_build() {
        let a = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-geprc-mark5"),
                ("motor", "motor-tmotor-f60-pro-v-1950kv"),
                ("propeller", "prop-tmotor-t5147"),
                ("esc", "esc-tmotor-f55a-pro-ii-4in1"),
                ("fc", "fc-holybro-kakute-h7-v2"),
                ("battery", "batt-tattu-rline-v5-1200-6s"),
            ]),
            &tpl("fpv"),
        );
        let p = &a.perf;
        println!("{:#?}", a.issues);
        println!(
            "auw {:.0} g, tw {:.1}, hover {:.0}% {:.0}A, time {:.1} min, src {}",
            p.auw_g,
            p.thrust_to_weight,
            p.hover_throttle * 100.0,
            p.hover_current_a,
            p.hover_time_min,
            p.thrust_source
        );
        assert!(a.can_assemble && a.can_fly, "{:?}", a.issues);
        // 카메라·영상 송신기 없이 프레임·전장·6S 1200mAh: 450~850g
        assert!(p.auw_g > 450.0 && p.auw_g < 850.0, "{}", p.auw_g);
        // 6S 5인치 프리스타일: 추력 대 무게비 8~16, 제자리 비행 4~15분(실제 비행은 기동이 많아 훨씬 짧다)
        assert!(
            p.thrust_to_weight > 7.0 && p.thrust_to_weight < 16.0,
            "{}",
            p.thrust_to_weight
        );
        assert!(
            p.hover_time_min > 4.0 && p.hover_time_min < 15.0,
            "{}",
            p.hover_time_min
        );
        let af = a.airframe.unwrap();
        assert_eq!(af.rotors.count, 4);
        assert!(af.thrust_to_weight() > 7.0);
    }

    #[test]
    fn x500_class_build_hovers_about_as_published() {
        // Holybro: X500 V2, 4S 5000mAh 무부하 약 18분 호버
        let a = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-holybro-x500-v2"),
                ("motor", "motor-tmotor-air2216-ii-kv920"),
                ("propeller", "prop-tmotor-t1045"),
                ("esc", "esc-tmotor-air-40a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-5200-4s-35c"),
                ("gps", "gps-holybro-m10-standard"),
                ("bec", "pm-holybro-pm02-v3"),
                ("pdb", "pdb-holybro-60a"),
            ]),
            &tpl("mid"),
        );
        let p = &a.perf;
        println!("{:#?}", a.issues);
        println!(
            "auw {:.0} g, tw {:.2}, hover {:.0}% {:.1}A, time {:.1} min, src {}",
            p.auw_g,
            p.thrust_to_weight,
            p.hover_throttle * 100.0,
            p.hover_current_a,
            p.hover_time_min,
            p.thrust_source
        );
        assert!(a.can_fly, "{:?}", a.issues);
        assert!(p.thrust_to_weight > 1.8 && p.thrust_to_weight < 3.5);
        assert!(
            p.hover_time_min > 12.0 && p.hover_time_min < 26.0,
            "{}",
            p.hover_time_min
        );
    }

    #[test]
    fn f550_hexacopter_builds_and_counts_six_motors() {
        let a = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-dji-f550"),
                ("motor", "motor-holybro-2216-kv920"),
                ("propeller", "prop-holybro-1045"),
                ("esc", "esc-holybro-blheli-s-20a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-5200-4s-35c"),
                ("bec", "pm-holybro-pm02-v3"),
            ]),
            &tpl("mid"),
        );
        println!("{:#?}", a.issues);
        assert_eq!(a.perf.rotors, 6);
        // 아래판이 분배 보드라 PDB 없이 조립, 모터·변속기 6개 무게
        assert!(a.can_assemble && a.can_fly, "{:?}", a.issues);
        assert!(a
            .perf
            .mass_parts
            .iter()
            .any(|(l, m)| l == "모터" && (*m - 384.0).abs() < 0.5));
        // 같은 조합을 4구 PDB(X500 키트) 하나로 나누려 하면 변속기 자리가 모자란다
        let b = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-tarot-680-pro"),
                ("motor", "motor-holybro-2216-kv920"),
                ("propeller", "prop-holybro-1045"),
                ("esc", "esc-holybro-blheli-s-20a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-5200-4s-35c"),
                ("bec", "pm-holybro-pm02-v3"),
                ("pdb", "pdb-holybro-60a"),
            ]),
            &tpl("mid"),
        );
        assert!(
            b.issues.iter().any(|i| i.code == "pdb_outputs"),
            "{:?}",
            b.issues
        );
        // 6구 PDB(PDB-HEX)면 Tarot 680도 조립된다
        let c = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-tarot-680-pro"),
                ("motor", "motor-holybro-2216-kv920"),
                ("propeller", "prop-holybro-1045"),
                ("esc", "esc-holybro-blheli-s-20a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-5200-4s-35c"),
                ("bec", "pm-holybro-pm02-v3"),
                ("pdb", "pdb-matek-hex"),
            ]),
            &tpl("mid"),
        );
        assert!(c.can_assemble && c.can_fly, "{:?}", c.issues);
    }

    #[test]
    fn agri_example_assesses() {
        let a = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-eft-e416p"),
                ("motor", "motor-hobbywing-x8-100kv"),
                ("propeller", "prop-hobbywing-3090"),
                ("fc", "fc-jiyi-kpp-v2"),
                ("battery", "batt-tattu-plus-12s-16000-15c"),
                ("spray", "spray-hobbywing-pump-5l"),
            ]),
            &tpl("agri"),
        );
        println!("{:#?}", a.issues);
        println!("{:?}", a.perf.auw_g);
        assert!(a.can_fly, "{:?}", a.issues);
        // 만든 방제기의 살포 장치: 약통은 프레임(16L), 유량은 펌프(5L/min), 무게는 약통을 채운 이륙 중량
        let af = a.airframe.expect("비행 제원");
        let sp = af.spray.expect("살포 장치 제원");
        assert_eq!(sp.tank_l, 16.0);
        assert_eq!(sp.max_flow_lpm, 5.0);
        assert!(sp.swath_m > 4.0 && sp.swath_m < 6.0, "{}", sp.swath_m);
        assert!((af.mass_kg - (a.perf.auw_g / 1000.0 + 16.0)).abs() < 1e-6);
        // 펌프가 없으면 살포 장치가 없고, 그렇다고 알려 준다
        let b = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-eft-e416p"),
                ("motor", "motor-hobbywing-x8-100kv"),
                ("propeller", "prop-hobbywing-3090"),
                ("fc", "fc-jiyi-kpp-v2"),
                ("battery", "batt-tattu-plus-12s-16000-15c"),
            ]),
            &tpl("agri"),
        );
        assert!(b.airframe.unwrap().spray.is_none());
        assert!(b.issues.iter().any(|i| i.code == "no_spray"));
    }

    #[test]
    fn single_escs_need_power_distribution() {
        let c = cat();
        let fpv = |extra: &[(&'static str, &'static str)]| {
            let mut ids = vec![
                ("frame", "frame-geprc-mark5"),
                ("motor", "motor-tmotor-f60-pro-v-1950kv"),
                ("propeller", "prop-tmotor-t5147"),
                ("esc", "esc-tmotor-f45a-single"),
                ("fc", "fc-holybro-kakute-h7-v2"),
                ("battery", "batt-tattu-rline-v5-1200-6s"),
            ];
            ids.extend_from_slice(extra);
            assess(&c, &spec(&ids), &tpl("fpv"))
        };
        let codes = |a: &Assessment| a.issues.iter().map(|i| i.code).collect::<Vec<_>>();
        // 개별 변속기 4개 + PDB 없음: 조립할 수 없다
        let a = fpv(&[]);
        assert!(
            !a.can_assemble && codes(&a).contains(&"pdb_missing"),
            "{:?}",
            a.issues
        );
        // FCHUB-6S(패드 30A): 조립되고, 45A 변속기는 패드 전류 경고
        let a = fpv(&[("pdb", "pdb-matek-fchub-6s")]);
        assert!(a.can_assemble && a.can_fly, "{:?}", a.issues);
        assert!(codes(&a).contains(&"pdb_pad_a"), "{:?}", a.issues);
        // 변속기 4개 무게(10g×4)가 들어간다
        assert!(a
            .perf
            .mass_parts
            .iter()
            .any(|(l, m)| l == "변속기" && (*m - 40.0).abs() < 0.1));
        // 4-in-1에 PDB를 달면 필요 없다는 안내
        let mut ids = vec![
            ("frame", "frame-geprc-mark5"),
            ("motor", "motor-tmotor-f60-pro-v-1950kv"),
            ("propeller", "prop-tmotor-t5147"),
            ("esc", "esc-tmotor-f55a-pro-ii-4in1"),
            ("fc", "fc-holybro-kakute-h7-v2"),
            ("battery", "batt-tattu-rline-v5-1200-6s"),
        ];
        ids.push(("pdb", "pdb-matek-fchub-6s"));
        let a = assess(&c, &spec(&ids), &tpl("fpv"));
        assert!(codes(&a).contains(&"pdb_unneeded"), "{:?}", a.issues);
        // F450: 아래판이 PDB라 분배 보드 없이 조립된다
        let f450 = |frame: &'static str| {
            assess(
                &c,
                &spec(&[
                    ("frame", frame),
                    ("motor", "motor-tmotor-air2216-ii-kv920"),
                    ("propeller", "prop-tmotor-t1045"),
                    ("esc", "esc-holybro-blheli-s-20a"),
                    ("fc", "fc-holybro-pixhawk-6c"),
                    ("battery", "batt-tattu-5200-4s-35c"),
                    ("bec", "pm-holybro-pm02-v3"),
                ]),
                &tpl("mid"),
            )
        };
        let a = f450("frame-dji-f450");
        assert!(!codes(&a).contains(&"pdb_missing"), "{:?}", a.issues);
        let a = f450("frame-holybro-x500-v2");
        assert!(codes(&a).contains(&"pdb_missing"), "{:?}", a.issues);
    }

    #[test]
    fn wrong_parts_are_caught() {
        let c = cat();
        // 6S 배터리 + 4S 전용 모터·변속기: 탄다
        let a = assess(
            &c,
            &spec(&[
                ("frame", "frame-holybro-x500-v2"),
                ("motor", "motor-tmotor-air2216-ii-kv920"),
                ("propeller", "prop-tmotor-t1045"),
                ("esc", "esc-holybro-blheli-s-20a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-10000-6s-25c"),
            ]),
            &tpl("mid"),
        );
        assert!(!a.can_fly);
        let codes: Vec<_> = a.issues.iter().map(|i| i.code).collect();
        assert!(
            codes.contains(&"cells_motor") && codes.contains(&"cells_esc"),
            "{codes:?}"
        );
        assert!(
            codes.contains(&"fc_power"),
            "픽스호크는 전원 모듈이 있어야: {codes:?}"
        );
        // 15인치 프롭은 X500(최대 10인치)에 달 수 없다
        let a = assess(
            &c,
            &spec(&[
                ("frame", "frame-holybro-x500-v2"),
                ("motor", "motor-tmotor-mn3508-kv380"),
                ("propeller", "prop-tmotor-15x5-cf"),
                ("esc", "esc-tmotor-air-40a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-10000-6s-25c"),
                ("bec", "pm-holybro-pm02-v3"),
                ("pdb", "pdb-holybro-60a"),
            ]),
            &tpl("mid"),
        );
        assert!(!a.can_assemble);
        let codes: Vec<_> = a.issues.iter().map(|i| i.code).collect();
        assert!(codes.contains(&"prop_too_big"), "{codes:?}");
        assert!(
            codes.contains(&"motor_mount"),
            "25×25 모터는 16·19mm 암에 안 맞음: {codes:?}"
        );
        // 부품이 모자라면 조립 불가
        let a = assess(
            &c,
            &spec(&[("frame", "frame-holybro-x500-v2")]),
            &tpl("mid"),
        );
        assert!(!a.can_assemble && a.airframe.is_none());
    }

    /// 조립한 기체가 시뮬레이터에서 실제로 떠서 GPS로 제자리에 머문다(5인치·X500급)
    #[test]
    fn assembled_airframes_fly_in_the_sim() {
        use crate::input::{FlightMode, Sticks};
        use crate::sim::Sim;
        let c = cat();
        let builds = [
            (
                spec(&[
                    ("frame", "frame-geprc-mark5"),
                    ("motor", "motor-tmotor-f60-pro-v-1950kv"),
                    ("propeller", "prop-tmotor-t5147"),
                    ("esc", "esc-tmotor-f55a-pro-ii-4in1"),
                    ("fc", "fc-holybro-kakute-h7-v2"),
                    ("battery", "batt-tattu-rline-v5-1200-6s"),
                    ("gps", "gps-matek-m10q-5883"),
                ]),
                tpl("fpv"),
            ),
            (
                spec(&[
                    ("frame", "frame-holybro-x500-v2"),
                    ("motor", "motor-tmotor-air2216-ii-kv920"),
                    ("propeller", "prop-tmotor-t1045"),
                    ("esc", "esc-tmotor-air-40a"),
                    ("fc", "fc-holybro-pixhawk-6c"),
                    ("battery", "batt-tattu-5200-4s-35c"),
                    ("gps", "gps-holybro-m10-standard"),
                    ("bec", "pm-holybro-pm02-v3"),
                    ("pdb", "pdb-holybro-60a"),
                ]),
                tpl("mid"),
            ),
        ];
        for (b, t) in builds {
            let a = assess(&c, &b, &t);
            let af = a.airframe.expect("조립");
            let name = af.name.clone();
            let mut s = Sim::new(af, [0.0, 0.0], 0.0);
            s.gps.warm_start();
            s.mode = FlightMode::Gps;
            assert!(s.arm(true), "{name} 시동");
            s.set_sticks(Sticks {
                throttle: 0.6,
                ..Default::default()
            });
            s.step_n(3000);
            s.set_sticks(Sticks::default());
            s.step_n(3000);
            let alt0 = s.skid_altitude_m();
            let p0 = s.state.position.truncate();
            s.step_n(5000);
            assert!(alt0 > 1.0, "{name}: 떠야 함 {alt0}");
            assert!(
                (s.skid_altitude_m() - alt0).abs() < 0.5,
                "{name}: 고도 유지"
            );
            assert!(
                (s.state.position.truncate() - p0).length() < 0.5,
                "{name}: 제자리"
            );
            assert!(
                !s.state.crashed && s.state.tilt_rad().to_degrees() < 5.0,
                "{name}: 안정"
            );
        }
    }

    /// 변속기 연속 한계가 모자란 기체로 풀스로틀 상승을 오래 하면 변속기가 타서 모터가 멈추고 추락한다
    #[test]
    fn undersized_esc_burns_in_flight() {
        use crate::damage::ObstacleKind;
        use crate::input::Sticks;
        use crate::sim::Sim;
        let a = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-holybro-x500-v2"),
                ("motor", "motor-tmotor-air2216-ii-kv920"),
                ("propeller", "prop-tmotor-t1045"),
                ("esc", "esc-tmotor-air-40a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-5200-4s-35c"),
                ("bec", "pm-holybro-pm02-v3"),
                ("pdb", "pdb-holybro-60a"),
            ]),
            &tpl("mid"),
        );
        let mut af = a.airframe.unwrap();
        let e = af.electrical.as_mut().unwrap();
        // 모터 풀스로틀 전류의 60%짜리 변속기로 바꿔 본다
        e.esc_cont_a = Some(e.motor_full_a * 0.6);
        e.esc_burst_a = Some(e.motor_full_a * 1.2);
        // 스로틀을 그대로 모터에(FPV처럼): 풀스로틀 = 모터 최대 회전
        af.limits.angle_raw_throttle = true;
        let mut s = Sim::new(af, [0.0, 0.0], 0.0);
        assert!(s.arm(true));
        s.set_sticks(Sticks {
            throttle: 1.0,
            ..Default::default()
        });
        let mut stopped = None;
        for k in 0..40_000 {
            s.step();
            if stopped.is_none() && s.damage.events.iter().any(|d| d.what == ObstacleKind::Esc) {
                stopped = Some(k);
            }
        }
        let k = stopped.expect("변속기가 타야 함");
        assert!(k > 3_000, "몇 초는 버틴다 {k}");
        // 탄 변속기의 모터는 멈춘 채(쿼드는 로터 하나를 잃으면 버티지 못한다)
        assert!(s.state.prop_health[..4].iter().any(|h| *h < 0.5));
    }

    /// 조립 실수가 시험 비행에서 드러난다: 수신기 배선 → 시동 불가, 비행제어기 방향·프롭 방향·합선 → 이륙 순간 뒤집힘,
    /// 결함이 없으면 제자리 비행
    #[test]
    fn assembly_faults_show_up_in_the_test_flight() {
        use crate::buildfaults::Fault;
        use crate::input::{FlightMode, Sticks};
        use crate::sim::Sim;
        let base = assess(
            &cat(),
            &spec(&[
                ("frame", "frame-holybro-x500-v2"),
                ("motor", "motor-tmotor-air2216-ii-kv920"),
                ("propeller", "prop-tmotor-t1045"),
                ("esc", "esc-tmotor-air-40a"),
                ("fc", "fc-holybro-pixhawk-6c"),
                ("battery", "batt-tattu-5200-4s-35c"),
                ("bec", "pm-holybro-pm02-v3"),
                ("pdb", "pdb-holybro-60a"),
            ]),
            &tpl("mid"),
        )
        .airframe
        .unwrap();
        // 이륙해 5초 머문 뒤: (시동 걸림, 추락했나, 최대 기울기°)
        let fly = |faults: Vec<Fault>| {
            let mut af = base.clone();
            af.faults = faults;
            let mut s = Sim::new(af, [0.0, 0.0], 0.0);
            s.mode = FlightMode::Atti;
            if !s.arm(true) {
                return (false, false, 0.0);
            }
            s.set_sticks(Sticks {
                throttle: 0.5,
                ..Default::default()
            });
            let mut tilt: f64 = 0.0;
            for _ in 0..2500 {
                s.step();
                tilt = tilt.max(s.state.tilt_rad().to_degrees());
            }
            s.set_sticks(Sticks::default());
            for _ in 0..5000 {
                s.step();
                tilt = tilt.max(s.state.tilt_rad().to_degrees());
            }
            (true, s.state.crashed, tilt)
        };
        let ok = fly(vec![]);
        assert!(ok.0 && !ok.1 && ok.2 < 15.0, "결함 없으면 안정 {ok:?}");
        assert!(
            !fly(vec![Fault::RxSwap {}]).0,
            "수신기 신호 없으면 시동 불가"
        );
        assert!(!fly(vec![Fault::Polarity {}]).0, "극성 반대면 시동 불가");
        for f in [
            Fault::FcYaw { deg: 90.0 },
            Fault::PropWrong { motor: 0 },
            Fault::Bridge { motor: 2 },
        ] {
            let r = fly(vec![f.clone()]);
            assert!(r.0 && (r.1 || r.2 > 60.0), "{f:?}: 뒤집혀야 {r:?}");
        }
    }
}
