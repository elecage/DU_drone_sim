//! 비행 기록기. 물리 스텝과 같은 스레드에서 일정 간격으로 상태와 스틱 입력을 남긴다.
//! 저장 형식은 f32 평면 배열이고, 칸 순서는 [`FIELDS`]다. 리플레이와 서버 재채점이 같은 형식을 읽는다.

use serde::{Deserialize, Serialize};

use crate::input::FlightMode;
use crate::sim::Sim;

/// 기록 형식 버전. 칸이 바뀌면 올린다.
pub const LOG_FORMAT_VERSION: u32 = 1;

/// 한 표본의 칸 이름(순서 고정)
pub const FIELDS: [&str; 15] = [
    "t",
    "x",
    "y",
    "z",
    "qx",
    "qy",
    "qz",
    "qw",
    "skid_alt",
    "heading_deg",
    "throttle",
    "yaw",
    "pitch",
    "roll",
    "gps",
];
pub const STRIDE: usize = FIELDS.len();

/// 기본 기록 주기(Hz). 1m 허용오차를 판정하기에 충분하다(5m/s에서 표본 간격 0.1m).
pub const DEFAULT_SAMPLE_HZ: u32 = 50;

#[derive(Debug, Clone)]
pub struct Recorder {
    every_ticks: u64,
    pub data: Vec<f32>,
}

impl Recorder {
    pub fn new(sample_hz: u32) -> Self {
        let every_ticks = (1.0 / (sample_hz.max(1) as f64 * crate::sim::DT)).round() as u64;
        Self {
            every_ticks: every_ticks.max(1),
            data: Vec::with_capacity(STRIDE * 60 * sample_hz as usize),
        }
    }

    pub fn sample_hz(&self) -> f64 {
        1.0 / (self.every_ticks as f64 * crate::sim::DT)
    }

    pub fn len(&self) -> usize {
        self.data.len() / STRIDE
    }

    pub fn is_empty(&self) -> bool {
        self.data.is_empty()
    }

    /// 물리 스텝마다 호출. 주기가 되면 한 표본을 남긴다.
    pub fn on_step(&mut self, sim: &Sim) {
        if !sim.tick.is_multiple_of(self.every_ticks) {
            return;
        }
        let s = &sim.state;
        let q = s.attitude;
        let k = sim.sticks;
        self.data.extend_from_slice(&[
            sim.time_s() as f32,
            s.position.x as f32,
            s.position.y as f32,
            s.position.z as f32,
            q.x as f32,
            q.y as f32,
            q.z as f32,
            q.w as f32,
            sim.skid_altitude_m() as f32,
            s.heading_rad().to_degrees() as f32,
            k.throttle as f32,
            k.yaw as f32,
            k.pitch as f32,
            k.roll as f32,
            if sim.effective_mode() == FlightMode::Gps {
                1.0
            } else {
                0.0
            },
        ]);
    }
}

/// 비행 요약. 연습 비행의 자동 기록(auto_score)에 들어간다.
/// 과목별 채점(호버링, 직진 등)은 커리큘럼 과제가 생기면 여기에 더한다.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct FlightSummary {
    pub kind: String,
    pub format_version: u32,
    pub samples: usize,
    pub duration_s: f64,
    pub airborne_s: f64,
    pub max_skid_alt_m: f64,
    pub max_horizontal_speed_mps: f64,
    pub distance_m: f64,
    pub atti_ratio: f64,
}

/// 기록 배열로 요약을 계산한다.
pub fn summarize(data: &[f32]) -> FlightSummary {
    let n = data.len() / STRIDE;
    let mut s = FlightSummary {
        kind: "summary".into(),
        format_version: LOG_FORMAT_VERSION,
        samples: n,
        ..Default::default()
    };
    if n == 0 {
        return s;
    }
    let row = |i: usize| &data[i * STRIDE..(i + 1) * STRIDE];
    let mut atti = 0usize;
    for i in 0..n {
        let r = row(i);
        s.max_skid_alt_m = s.max_skid_alt_m.max(r[8] as f64);
        if r[14] < 0.5 {
            atti += 1;
        }
        if i > 0 {
            let p = row(i - 1);
            let dt = (r[0] - p[0]) as f64;
            let d = (((r[1] - p[1]) as f64).powi(2) + ((r[2] - p[2]) as f64).powi(2)).sqrt();
            s.distance_m += d;
            if dt > 0.0 {
                s.max_horizontal_speed_mps = s.max_horizontal_speed_mps.max(d / dt);
                if r[8] > 0.05 {
                    s.airborne_s += dt;
                }
            }
        }
    }
    s.duration_s = (row(n - 1)[0] - row(0)[0]) as f64;
    s.atti_ratio = atti as f64 / n as f64;
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::airframe::test_airframe;
    use crate::input::Sticks;

    #[test]
    fn records_at_50hz_and_summarizes() {
        let mut sim = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
        sim.arm(true);
        let mut rec = Recorder::new(DEFAULT_SAMPLE_HZ);
        sim.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        for _ in 0..3000 {
            sim.step();
            rec.on_step(&sim);
        }
        sim.set_sticks(Sticks {
            pitch: 0.4,
            ..Default::default()
        });
        for _ in 0..3000 {
            sim.step();
            rec.on_step(&sim);
        }
        assert_eq!(rec.len(), 300, "6초 × 50Hz");
        assert!((rec.sample_hz() - 50.0).abs() < 1e-9);
        let s = summarize(&rec.data);
        assert!((s.duration_s - 5.98).abs() < 0.01, "{}", s.duration_s);
        assert!(s.max_skid_alt_m > 2.0);
        assert!(s.distance_m > 3.0);
        assert!(s.airborne_s > 4.0 && s.airborne_s <= s.duration_s + 1e-6);
        assert_eq!(s.atti_ratio, 1.0);
    }

    #[test]
    fn empty_log() {
        assert_eq!(summarize(&[]).samples, 0);
    }
}
