use sim_core::{AirframeConfig, FlightMode, Sim, Sticks, DT};
use wasm_bindgen::prelude::*;

/// `state()`가 돌려주는 배열의 칸 수. 순서는 web/src/sim/protocol.ts의 `STATE` 와 맞춘다.
pub const STATE_LEN: usize = 14;

#[wasm_bindgen]
pub struct WasmSim {
    sim: Sim,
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
        })
    }

    pub fn reset(&mut self, start_x: f64, start_y: f64, heading_deg: f64) {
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
        self.sim.step_n(n);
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

#[cfg(test)]
mod tests {
    #[test]
    fn state_len_matches() {
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let s = super::WasmSim::new(json, 0.0, -7.5, 0.0).ok().unwrap();
        assert_eq!(s.state().len(), super::STATE_LEN);
    }
}
