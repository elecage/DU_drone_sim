use sim_core::record::{self, Recorder};
use sim_core::{AirframeConfig, FlightMode, Sim, Sticks, DT};
use wasm_bindgen::prelude::*;

/// `state()`가 돌려주는 배열의 칸 수. 순서는 web/src/sim/protocol.ts의 `STATE` 와 맞춘다.
pub const STATE_LEN: usize = 14;

#[wasm_bindgen]
pub struct WasmSim {
    sim: Sim,
    recorder: Option<Recorder>,
}

#[wasm_bindgen]
impl WasmSim {
    /// `airframe_json`: 기체 설정 JSON, 시작 위치(m), 기수 방위(도)
    #[wasm_bindgen(constructor)]
    pub fn new(
        airframe_json: &str,
        start_x: f64,
        start_y: f64,
        heading_deg: f64,
    ) -> Result<WasmSim, JsError> {
        let airframe = AirframeConfig::from_json(airframe_json)?;
        Ok(Self {
            sim: Sim::new(airframe, [start_x, start_y], heading_deg.to_radians()),
            recorder: None,
        })
    }

    /// 기체를 시작 위치로 되돌린다. 진행 중인 기록은 버린다(시간축이 0으로 돌아가므로).
    pub fn reset(&mut self, start_x: f64, start_y: f64, heading_deg: f64) {
        self.recorder = None;
        let mode = self.sim.mode;
        self.sim = Sim::new(
            self.sim.airframe.clone(),
            [start_x, start_y],
            heading_deg.to_radians(),
        );
        self.sim.mode = mode;
    }

    pub fn set_sticks(&mut self, throttle: f64, yaw: f64, pitch: f64, roll: f64) {
        self.sim.set_sticks(Sticks {
            throttle,
            yaw,
            pitch,
            roll,
        });
    }

    pub fn set_gps_mode(&mut self, gps: bool) {
        self.sim.mode = if gps {
            FlightMode::Gps
        } else {
            FlightMode::Atti
        };
    }

    /// 1ms 스텝을 n번 진행
    pub fn step(&mut self, n: u32) {
        match self.recorder.as_mut() {
            Some(rec) => {
                for _ in 0..n {
                    self.sim.step();
                    rec.on_step(&self.sim);
                }
            }
            None => self.sim.step_n(n),
        }
    }

    /// 비행 기록 시작(기본 50Hz). 이미 기록 중이면 처음부터 다시 시작한다.
    pub fn start_recording(&mut self) {
        self.recorder = Some(Recorder::new(record::DEFAULT_SAMPLE_HZ));
    }

    pub fn is_recording(&self) -> bool {
        self.recorder.is_some()
    }

    /// 기록 종료. 표본 배열(f32, 칸 순서는 `log_fields()`)을 돌려준다. 기록 중이 아니면 빈 배열.
    pub fn stop_recording(&mut self) -> Vec<f32> {
        self.recorder.take().map(|r| r.data).unwrap_or_default()
    }

    pub fn log_fields() -> Vec<String> {
        record::FIELDS.iter().map(|s| s.to_string()).collect()
    }

    pub fn log_format_version() -> u32 {
        record::LOG_FORMAT_VERSION
    }

    pub fn log_sample_hz() -> u32 {
        record::DEFAULT_SAMPLE_HZ
    }

    pub fn dt() -> f64 {
        DT
    }

    /// [t, x, y, z, qx, qy, qz, qw, vx, vy, vz, skid_alt, heading_deg, on_ground]
    pub fn state(&self) -> Vec<f64> {
        let s = &self.sim.state;
        let q = s.attitude;
        vec![
            self.sim.time_s(),
            s.position.x,
            s.position.y,
            s.position.z,
            q.x,
            q.y,
            q.z,
            q.w,
            s.velocity.x,
            s.velocity.y,
            s.velocity.z,
            self.sim.skid_altitude_m(),
            s.heading_rad().to_degrees(),
            if s.on_ground { 1.0 } else { 0.0 },
        ]
    }
}

/// 기록 배열의 요약(JSON 문자열). 브라우저와 서버 채점 함수가 같은 계산을 쓴다.
#[wasm_bindgen]
pub fn summarize_log(data: &[f32]) -> String {
    serde_json::to_string(&record::summarize(data)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    #[test]
    fn state_len_matches() {
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let s = super::WasmSim::new(json, 0.0, -7.5, 0.0).ok().unwrap();
        assert_eq!(s.state().len(), super::STATE_LEN);
    }

    #[test]
    fn recording_roundtrip() {
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let mut s = super::WasmSim::new(json, 0.0, -7.5, 0.0).ok().unwrap();
        s.start_recording();
        s.set_sticks(0.6, 0.0, 0.0, 0.0);
        s.step(2000);
        let data = s.stop_recording();
        assert_eq!(data.len(), 100 * sim_core::record::STRIDE);
        assert!(!s.is_recording());
        let summary: serde_json::Value =
            serde_json::from_str(&super::summarize_log(&data)).unwrap();
        assert_eq!(summary["samples"], 100);
    }
}
