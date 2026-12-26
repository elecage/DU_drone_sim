use sim_core::airframe::rad_to_rpm;
use sim_core::compare::compare;
use sim_core::course::{exam_course, lesson_course, Course, CourseOptions, DemoOp, ExamVariant};
use sim_core::damage::{obstacles_from_rules, Obstacle};
use sim_core::gps::{FixType, GpsConfig};
use sim_core::physics::MAX_MOTORS;
use sim_core::pilot::DemoPilot;
use sim_core::record::{self, Recorder};
use sim_core::rules::RulesPack;
use sim_core::sim::DEFAULT_RTH_ALT_M;
use sim_core::spray::{Spray, SprayMap, SprayRules};
use sim_core::wind::WindConfig;
use sim_core::{AirframeConfig, FlightMode, Sim, Sticks, DT};
use wasm_bindgen::prelude::*;

/// `state()`가 돌려주는 배열의 칸 수. 순서는 web/src/sim/protocol.ts의 `STATE` 와 맞춘다.
pub const STATE_LEN: usize = 21 + MAX_MOTORS + 21 + MAX_MOTORS + 2 + 3 + 1 + 1 + MAX_MOTORS + 3;

/// 기준 경로 점 간격(s): 표시·비교 공통
pub const PATH_DT: f64 = 0.1;

#[wasm_bindgen]
pub struct WasmSim {
    sim: Sim,
    recorder: Option<Recorder>,
    demo: Option<DemoPilot>,
    /// 자동 비행(방제 A-B·자동 경로) 일시정지: 기준 시각을 멈추고 조종자 스틱을 받는다
    demo_paused: bool,
    wind: WindConfig,
    gps: GpsConfig,
    obstacles: Vec<Obstacle>,
    /// 지형 캐시(같은 지형 설정이면 다시 만들지 않는다)
    terrain_cache: Option<(String, std::sync::Arc<sim_core::terrain::Terrain>)>,
    /// 키보드 보조(FPV 앵글 모드에서도 스로틀 가운데 = 고도 유지). 데모가 나는 동안은 쓰지 않는다
    alt_assist: bool,
    /// 게임패드(가운데로 돌아오는 스로틀): FPV 스로틀 가운데 = 제자리 추력. 데모가 나는 동안은 쓰지 않는다
    centered_throttle: bool,
    /// 데모가 비행 모드(아크로 ↔ 앵글)를 바꿨으면 그 전 모드: 데모가 끝나거나 멈추면 되돌린다
    mode_before_demo: Option<FlightMode>,
}

/// `variant_json`: 코스 방향 `{"triangle_right_first", "circle_ccw", "emergency_left"}`. 빈 문자열이면 기본 방향
fn course_from(rules_json: &str, variant_json: &str) -> Result<(RulesPack, Course), JsError> {
    let rules = RulesPack::from_json(rules_json)?;
    let variant: ExamVariant = if variant_json.trim().is_empty() {
        ExamVariant::default()
    } else {
        serde_json::from_str(variant_json)?
    };
    let course = exam_course(
        &rules,
        CourseOptions {
            variant,
            ..CourseOptions::default()
        },
    );
    Ok((rules, course))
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
            demo: None,
            demo_paused: false,
            wind: WindConfig::default(),
            gps: GpsConfig::default(),
            obstacles: Vec::new(),
            terrain_cache: None,
            alt_assist: false,
            centered_throttle: false,
            mode_before_demo: None,
        })
    }

    /// 기체를 바꾼다(FPV 기체 ↔ 방제기). 지금 위치·기수 그대로 지상에 놓는다
    pub fn set_airframe(&mut self, airframe_json: &str) -> Result<(), JsError> {
        let airframe = AirframeConfig::from_json(airframe_json)?;
        let p = self.sim.state.position;
        let h = self.sim.state.heading_rad().to_degrees();
        self.sim.spray = None;
        self.sim.airframe = airframe;
        self.reset(p.x, p.y, h);
        Ok(())
    }

    /// 아크로(레이트) 모드 켜기·끄기(끄면 자세모드)
    /// 키보드 보조 켜기·끄기(FPV 앵글 모드에서 스로틀 가운데 = 고도 유지)
    pub fn set_alt_assist(&mut self, on: bool) {
        self.alt_assist = on;
    }

    /// 게임패드 스로틀(가운데로 돌아옴) 켜기·끄기: FPV에서 스로틀 가운데 = 제자리 추력
    pub fn set_centered_throttle(&mut self, on: bool) {
        self.centered_throttle = on;
    }

    pub fn set_acro(&mut self, on: bool) {
        // 끌 때는 아크로였을 때만 앵글(자세)로: GPS 모드를 덮어쓰지 않는다(기체를 바꿀 때마다 다시 보내므로)
        if on {
            self.sim.mode = FlightMode::Acro;
        } else if self.sim.mode == FlightMode::Acro {
            self.sim.mode = FlightMode::Atti;
        }
    }

    /// FPV 코스: 게이트 기둥을 장애물로 두고 기록을 시작한다(시험장 장애물은 치운다)
    pub fn fpv_setup(&mut self, course_json: &str) -> Result<(), JsError> {
        let course = sim_core::fpv::FpvCourse::from_json(course_json)?;
        self.obstacles = course.obstacles();
        self.sim.obstacles = self.obstacles.clone();
        self.sim.fpv = Some(sim_core::fpv::FpvRun::new(course));
        Ok(())
    }

    /// 지형을 만든다(같은 설정이면 전에 만든 것을 다시 쓴다)
    fn terrain_for(
        &mut self,
        spec: &sim_core::terrain::TerrainSpec,
    ) -> std::sync::Arc<sim_core::terrain::Terrain> {
        let key = serde_json::to_string(spec).unwrap_or_default();
        match &self.terrain_cache {
            Some((k, t)) if *k == key => t.clone(),
            _ => {
                let t = std::sync::Arc::new(sim_core::terrain::Terrain::generate(spec));
                self.terrain_cache = Some((key, t.clone()));
                t
            }
        }
    }

    /// 수색·구조: 나무를 장애물로 두고 `seed`로 대상 자리를 골라 새 수색을 시작한다
    /// `terrain_seed`가 0이 아니면 무작위 지형: 그 seed로 생김새(산 높이·능선·강/절벽 쪽)까지 바꾼다.
    /// 출발점 둘레에 물·나무가 있으면 다음 seed로 다시 만든다
    pub fn search_setup(
        &mut self,
        map_json: &str,
        seed: u32,
        terrain_seed: u32,
    ) -> Result<(), JsError> {
        let map = sim_core::search::SearchMap::from_json(map_json)?;
        self.obstacles = map.obstacles();
        self.sim.obstacles = self.obstacles.clone();
        // 지형(산림·해안·갯벌·강): 높이·물·나무를 만들고(같은 설정이면 다시 쓰기) 물리·수색이 함께 쓴다
        let terrain = map.terrain.as_ref().map(|spec| {
            let mut spec = spec.clone();
            spec.start = map.start;
            if terrain_seed == 0 {
                return self.terrain_for(&spec);
            }
            spec.vary = true;
            let mut t = None;
            for k in 0..12u64 {
                spec.seed = terrain_seed as u64 + k * 7919;
                let cand = self.terrain_for(&spec);
                let ok = cand.start_safe(map.start[0], map.start[1]);
                t = Some(cand);
                if ok {
                    break;
                }
            }
            t.expect("지형")
        });
        self.sim.terrain = terrain.clone();
        // 새 수색: 지형 시간(밀물)을 처음부터
        self.sim.terrain_t0 = -(self.sim.tick as f64 * DT);
        let cam = self.sim.search.as_ref().map(|r| r.camera);
        let env = self.sim.search.as_ref().map(|r| r.env).unwrap_or_default();
        let mut run = sim_core::search::SearchRun::with_terrain(map, seed as u64, terrain);
        run.env = env;
        if let Some(c) = cam {
            run.camera = c;
        }
        self.sim.search = Some(run);
        Ok(())
    }

    pub fn search_off(&mut self) {
        self.sim.search = None;
        self.sim.terrain = None;
    }

    /// 지형(JSON, 수색·산림 방제): {kind, x0, y0, cell, nx, ny, water: {level0, rise_mps, max_level} | null, trails: [[[x, y]…]…],
    /// trees: [[x, y, 밑동, 높이, 수관 반지름, 수관 아래, 종류(0 소나무·1 참나무·2 피해목)]]}. 지형이 없으면 null
    pub fn search_terrain(&self) -> Result<String, JsError> {
        match self.sim.terrain.as_deref() {
            Some(t) => Ok(serde_json::to_string(&serde_json::json!({
                "kind": t.kind,
                "x0": t.x0, "y0": t.y0, "cell": t.cell, "nx": t.nx, "ny": t.ny,
                "water": t.water,
                "trees": t.trees.iter().map(|r| [r.x, r.y, r.base, r.height, r.crown_r, r.crown_bottom, r.kind as f64]).collect::<Vec<_>>(),
                "trails": t.trails,
            }))?),
            None => Ok("null".into()),
        }
    }

    /// 수색 지형 높이 격자((nx+1) × (ny+1), 행 우선). 지형이 없으면 빈 배열
    pub fn search_terrain_heights(&self) -> Vec<f32> {
        self.sim
            .terrain
            .as_ref()
            .map(|t| t.h.clone())
            .unwrap_or_default()
    }

    /// 수색 환경: 밤, 안개(0~1), 비(0~1), 탐조등
    pub fn search_env(&mut self, night: bool, fog: f64, rain: f64, spotlight: bool) {
        if let Some(r) = self.sim.search.as_mut() {
            r.env = sim_core::search::SearchEnv {
                night,
                fog,
                rain,
                spotlight,
            };
        }
    }

    /// 짐벌 카메라: 아래로 기울인 각(도), 줌 배율, 열화상
    pub fn search_camera(&mut self, pitch_deg: f64, zoom: f64, thermal: bool) {
        if let Some(r) = self.sim.search.as_mut() {
            r.camera = sim_core::search::Camera {
                pitch_deg: pitch_deg.clamp(0.0, 90.0),
                zoom: zoom.max(1.0),
                thermal,
            };
        }
    }

    /// 수색 상태: [켜짐, 커버리지(0~1), 찾은 수, 대상 수, 오보 수, 조준점 x, y, 조준점 있음, 알아볼 수 있는 거리(m), 조준점 높이, 지면 위 높이, 지형 시각(s)]
    pub fn search_state(&self) -> Vec<f64> {
        match &self.sim.search {
            None => vec![0.0; 16],
            Some(r) => {
                let st = r.stats();
                let t = self.sim.terrain_time();
                let aim = sim_core::search::aim_point_on(
                    self.sim.state.position,
                    self.sim.state.heading_rad(),
                    r.camera,
                    r.terrain(),
                    t,
                );
                vec![
                    1.0,
                    st.coverage,
                    st.found as f64,
                    st.total as f64,
                    st.false_reports as f64,
                    aim.map_or(0.0, |a| a[0]),
                    aim.map_or(0.0, |a| a[1]),
                    if aim.is_some() { 1.0 } else { 0.0 },
                    r.detect_range(),
                    // 조준점 높이, 지면(물 위면 수면) 위 높이
                    aim.map_or(0.0, |a| a[2]),
                    self.sim.agl_m(),
                    // 지형 시각(밀물·걷는 사람)
                    t,
                    // 배터리(%), 귀환 기준(%), 날아 있던 시간(s), 남은 비행 시간 어림(s, 지금 전력 기준 — 화면에서 계산)
                    st.battery_pct,
                    r.map.reserve_pct,
                    st.flight_s,
                    st.used_wh,
                ]
            }
        }
    }

    /// 발견 보고: 맞힌 대상 번호, 오보면 -1, 조준점이 땅에 없으면(하늘) -2
    /// 구조 물품 투하(P): 떨어진 결과(JSON), 남은 물품이 없거나 수색이 아니면 빈 문자열
    pub fn search_drop(&mut self) -> String {
        let t = self.sim.terrain_time();
        let pos = self.sim.state.position;
        let vel = self.sim.state.velocity;
        let wind = self.sim.wind.velocity();
        self.sim
            .search
            .as_mut()
            .and_then(|r| r.drop(t, pos, vel, wind))
            .and_then(|d| serde_json::to_string(&d).ok())
            .unwrap_or_default()
    }

    pub fn search_report(&mut self) -> i32 {
        let t = self.sim.terrain_time();
        let pos = self.sim.state.position;
        let h = self.sim.state.heading_rad();
        match self.sim.search.as_mut() {
            None => -2,
            Some(r) => {
                if sim_core::search::aim_point_on(pos, h, r.camera, r.terrain(), t).is_none() {
                    return -2;
                }
                // 발견 = 번호, 오보 = -1, 조준점 근처에 조금 전 본 사람이 있지만 지금 가려 확인 못 함 = -3, 이미 보고한 사람 = -4(둘 다 오보 아님)
                match r.report_outcome(t, pos, h) {
                    Some(sim_core::search::ReportOutcome::Found(k)) => k as i32,
                    Some(sim_core::search::ReportOutcome::Hidden(_)) => -3,
                    Some(sim_core::search::ReportOutcome::Again(_)) => -4,
                    Some(sim_core::search::ReportOutcome::Miss) => -1,
                    None => -2,
                }
            }
        }
    }

    /// 수색 결과(JSON): 커버리지·찾은 수·오보·대상(위치·발견 시각·오차)·보고 목록.
    /// `visible`: 지금 짐벌 카메라로 알아볼 수 있는 못 찾은 실종자 번호(데모 조종사가 '보일 때만' 보고하게)
    pub fn search_stats(&self) -> Result<String, JsError> {
        match &self.sim.search {
            Some(r) => {
                let mut v = serde_json::to_value(r.stats())?;
                let seen = if self.sim.state.on_ground {
                    vec![]
                } else {
                    r.visible(self.sim.state.position, self.sim.state.heading_rad())
                };
                v["visible"] = serde_json::json!(seen);
                Ok(serde_json::to_string(&v)?)
            }
            None => Ok("null".into()),
        }
    }

    /// 본 칸(1)·안 본 칸(0), 행 우선 nx × ny. 정보는 `search_grid_info`
    pub fn search_grid(&self) -> Vec<u8> {
        self.sim
            .search
            .as_ref()
            .map(|r| r.seen.clone())
            .unwrap_or_default()
    }

    /// 격자 정보(JSON): {x0, y0, cell, nx, ny}
    pub fn search_grid_info(&self) -> Result<String, JsError> {
        match &self.sim.search {
            Some(r) => {
                let (x0, y0, cell, nx, ny) = r.grid_info();
                Ok(serde_json::to_string(
                    &serde_json::json!({"x0": x0, "y0": y0, "cell": cell, "nx": nx, "ny": ny}),
                )?)
            }
            None => Ok("null".into()),
        }
    }

    /// 순찰·감시: 건물을 장애물로 두고 임무를 시작한다
    pub fn recon_setup(&mut self, map_json: &str) -> Result<(), JsError> {
        let map = sim_core::recon::ReconMap::from_json(map_json)?;
        self.obstacles = map.obstacles();
        self.sim.obstacles = self.obstacles.clone();
        self.sim.boxes = map.buildings.clone();
        self.sim.prisms = map.prisms();
        let cam = self.sim.recon.as_ref().map(|r| r.camera);
        let mut run = sim_core::recon::ReconRun::new(map);
        if let Some(c) = cam {
            run.camera = c;
        }
        self.sim.recon = Some(run);
        Ok(())
    }

    pub fn recon_off(&mut self) {
        self.sim.recon = None;
        self.sim.boxes.clear();
        self.sim.prisms.clear();
    }

    pub fn recon_camera(&mut self, pitch_deg: f64, zoom: f64, thermal: bool) {
        if let Some(r) = self.sim.recon.as_mut() {
            r.camera = sim_core::search::Camera {
                pitch_deg: pitch_deg.clamp(0.0, 90.0),
                zoom: zoom.max(1.0),
                thermal,
            };
        }
    }

    /// 시설물 점검(교량·고층건물): 땅에 선 구조물은 건물 상자로, 공중 구조물(바닥판·거더)은 slab으로.
    /// seed로 결함 후보 중 몇 곳을 고르고 균열 폭을 정한다(0이면 지도 그대로)
    pub fn inspect_setup(&mut self, map_json: &str, seed: u32) -> Result<(), JsError> {
        let map = sim_core::inspect::InspectMap::from_json(map_json)?;
        self.obstacles.clear();
        self.sim.obstacles.clear();
        self.sim.boxes = map.ground_boxes();
        self.sim.prisms.clear();
        self.sim.slabs = map.slabs();
        self.sim.cables = map.cables.clone();
        // 구조물 주변 바람(모서리 가속·후류·바닥판 아래·옥상)
        self.sim.wind_structures = map.structures.clone();
        let cam = self.sim.inspect.as_ref().map(|r| r.camera);
        let mut run = sim_core::inspect::InspectRun::new(map, seed as u64);
        if let Some(c) = cam {
            run.camera = c;
        }
        self.sim.inspect = Some(run);
        Ok(())
    }

    pub fn inspect_off(&mut self) {
        self.sim.inspect = None;
        self.sim.boxes.clear();
        self.sim.slabs.clear();
        self.sim.cables.clear();
        self.sim.wind_structures.clear();
        self.sim.gps.shadow = false;
    }

    /// 짐벌: 점검은 위로도 본다(교량 아래면) — 아래로 기울인 각 -90(바로 위)~90(바로 아래)
    pub fn inspect_camera(&mut self, pitch_deg: f64, zoom: f64) {
        if let Some(r) = self.sim.inspect.as_mut() {
            r.camera = sim_core::search::Camera {
                pitch_deg: pitch_deg.clamp(-90.0, 90.0),
                zoom: zoom.max(1.0),
                thermal: false,
            };
        }
    }

    /// 발견 보고: 결함 번호(0~), -1 오보, -2 조준점 없음, -3 멀거나 비스듬해 알아볼 수 없음, -4 점검 아님
    pub fn inspect_report(&mut self) -> i32 {
        let pos = self.sim.state.position;
        let h = self.sim.state.heading_rad();
        let v = self.sim.state.velocity;
        let speed_h = v.x.hypot(v.y);
        let gps = self.sim.effective_mode() == FlightMode::Gps;
        self.sim
            .inspect
            .as_mut()
            .map_or(-4, |r| r.report(pos, h, speed_h, gps))
    }

    /// 출발점에 내려 있을 때 배터리를 새것으로 바꾼다(바꿨으면 true). 날고 있으면 바꿀 수 없다
    pub fn inspect_swap_battery(&mut self) -> bool {
        if !self.sim.state.on_ground {
            return false;
        }
        self.sim.inspect.as_mut().is_some_and(|r| r.swap_battery())
    }

    /// 찾은 결함의 문항에 답한다. 받았으면 true
    pub fn inspect_answer(&mut self, k: u32, q: u32, choice: u32) -> bool {
        self.sim
            .inspect
            .as_mut()
            .is_some_and(|r| r.answer(k as usize, q as usize, choice as usize))
    }

    /// 점검 결과(JSON) + 문항(questions: 결함마다), 지금 알아볼 수 있는 결함(visible),
    /// 조준점(aim, 없으면 null), GPS 음영 중인지(shadow)
    pub fn inspect_stats(&self) -> Result<String, JsError> {
        let Some(r) = self.sim.inspect.as_ref() else {
            return Ok("null".into());
        };
        let mut v = serde_json::to_value(r.stats())?;
        let pos = self.sim.state.position;
        let h = self.sim.state.heading_rad();
        let qs: Vec<_> = r
            .defects
            .iter()
            .map(|d| sim_core::inspect::questions(&r.map, d))
            .collect();
        v["questions"] = serde_json::to_value(qs)?;
        v["visible"] = serde_json::json!(if self.sim.state.on_ground {
            vec![]
        } else {
            r.visible(pos, h)
        });
        v["noticeable"] = serde_json::json!(if self.sim.state.on_ground {
            vec![]
        } else {
            r.noticeable(pos, h)
        });
        v["aim"] = serde_json::json!(r.aim(pos, h).map(|a| [a.x, a.y, a.z]));
        v["shadow"] = serde_json::json!(self.sim.gps.shadow);
        Ok(serde_json::to_string(&v)?)
    }

    /// 순찰 야간: 열화상이 아니면 식별 거리가 반으로 준다
    pub fn recon_night(&mut self, on: bool) {
        if let Some(r) = self.sim.recon.as_mut() {
            r.night = on;
        }
    }

    /// 선회 시작: 순찰이면 짐벌 조준점, 아니면 (x, y) 둘레. 시작했으면 true
    pub fn orbit_start(&mut self, x: f64, y: f64) -> bool {
        let pos = self.sim.state.position;
        let h = self.sim.state.heading_rad();
        let c = self
            .sim
            .recon
            .as_ref()
            .and_then(|r| r.aim(pos, h))
            .unwrap_or([x, y]);
        self.sim.start_orbit(c)
    }

    pub fn orbit_stop(&mut self) {
        self.sim.stop_orbit();
    }

    /// 선회 상태: [켜짐, 중심 x, y, 반지름, 접선 속도]
    pub fn orbit_state(&self) -> Vec<f64> {
        match &self.sim.orbit {
            None => vec![0.0; 5],
            Some(o) => vec![1.0, o.center.x, o.center.y, o.radius, o.speed],
        }
    }

    /// 순찰 상태: [켜짐, 다음 경로점, 경로점 수, 배터리 %, 발견한 상황 수, 상황 수(화면에는 안 보임), 조준점 x, y, 조준점 있음, 식별 거리, 다음 경로점 수평 거리(-1 = 없음), 높이 차, 허용 반지름, 허용 높이, 임무 시간(s), 오보 수, 선회 켜짐, 선회 반지름, 야간]
    pub fn recon_state(&self) -> Vec<f64> {
        match &self.sim.recon {
            None => vec![0.0; 19],
            Some(r) => {
                let st = r.stats();
                let aim = r.aim(self.sim.state.position, self.sim.state.heading_rad());
                let gap = r.next_gap(self.sim.state.position, self.sim.skid_altitude_m());
                vec![
                    1.0,
                    r.next_wp as f64,
                    st.waypoints_total as f64,
                    st.battery_pct,
                    st.found_n as f64,
                    st.pois.len() as f64,
                    aim.map_or(0.0, |a| a[0]),
                    aim.map_or(0.0, |a| a[1]),
                    if aim.is_some() { 1.0 } else { 0.0 },
                    r.detect_range(),
                    // 다음 경로점까지 수평 거리, 높이 차(지금 - 목표), 허용 반지름·높이
                    gap.map_or(-1.0, |g| g.0),
                    gap.map_or(0.0, |g| g.1),
                    r.map.waypoint_radius_m,
                    r.map.waypoint_alt_tol_m,
                    r.elapsed,
                    r.false_reports as f64,
                    if self.sim.orbit.is_some() { 1.0 } else { 0.0 },
                    self.sim.orbit.as_ref().map_or(0.0, |o| o.radius),
                    if r.night { 1.0 } else { 0.0 },
                ]
            }
        }
    }

    /// 발견 보고(짐벌 조준점): 상황 번호, -1 오보, -2 조준점 없음(땅을 보지 않음), -3 멀거나 가려 알아볼 수 없음
    pub fn recon_report(&mut self) -> i32 {
        let pos = self.sim.state.position;
        let h = self.sim.state.heading_rad();
        self.sim.recon.as_mut().map_or(-2, |r| r.report(pos, h))
    }

    /// 상황 보고: 상황 poi의 q번째 문항에 choice로 답한다(0 받음, 1 아직 발견 보고 안 함, 2 이미 답함)
    pub fn recon_answer(&mut self, poi: u32, q: u32, choice: u32) -> u8 {
        self.sim.recon.as_mut().map_or(1, |r| {
            r.answer(poi as usize, q as usize, choice as usize) as u8
        })
    }

    /// 순찰 결과(JSON)
    /// 순찰 기록(JSON). `visible`: 지금 짐벌 카메라로 알아볼 수 있는 상황 번호(데모가 '보일 때만' 보고하게)
    pub fn recon_stats(&self) -> Result<String, JsError> {
        match &self.sim.recon {
            Some(r) => {
                let mut v = serde_json::to_value(r.stats())?;
                let pos = self.sim.state.position;
                let seen = if self.sim.state.on_ground {
                    vec![]
                } else {
                    r.visible(pos, self.sim.state.heading_rad())
                };
                v["visible"] = serde_json::json!(seen);
                // 판단 틱 사이에 스친 상황(지난 1.5초 안에 화면에 들었던 것)
                v["seen_recent"] = serde_json::json!(r.seen_recent(sim_core::recon::SEEN_RECENT_S));
                Ok(serde_json::to_string(&v)?)
            }
            None => Ok("null".into()),
        }
    }

    pub fn fpv_off(&mut self) {
        self.sim.fpv = None;
    }

    /// FPV 기록: [켜짐, 다음 게이트, 게이트 수, 마친 랩, 목표 랩, 지금 랩 시간(출발 전 -1), 최고 랩(-1), 끝남]
    pub fn fpv_state(&self) -> Vec<f64> {
        match &self.sim.fpv {
            None => vec![0.0; 11],
            Some(r) => {
                let mut v = vec![1.0];
                v.extend(r.state(self.sim.tick as f64 * sim_core::sim::DT));
                v
            }
        }
    }

    /// FPV 코스 전체 데모 동작(JSON, 수업 데모 형식): `laps`바퀴, 순항 `speed` m/s
    pub fn fpv_demo_ops(
        &self,
        course_json: &str,
        laps: u32,
        speed: f64,
    ) -> Result<String, JsError> {
        let course = sim_core::fpv::FpvCourse::from_json(course_json)?;
        Ok(serde_json::to_string(&course.demo_ops(laps, speed))?)
    }

    /// FPV 레이싱 선 데모(JSON): 게이트를 매끄럽게 이어 멈추지 않고 `laps`바퀴, 순항 `speed` m/s
    pub fn fpv_racing_ops(
        &self,
        course_json: &str,
        laps: u32,
        speed: f64,
    ) -> Result<String, JsError> {
        let course = sim_core::fpv::FpvCourse::from_json(course_json)?;
        Ok(serde_json::to_string(&course.racing_ops(laps, speed))?)
    }

    /// FPV 랩 기록(JSON): {laps: [s], splits: [s], finished}
    pub fn fpv_laps(&self) -> Result<String, JsError> {
        match &self.sim.fpv {
            Some(r) => Ok(serde_json::to_string(&serde_json::json!({
                "laps": r.laps,
                "splits": r.splits,
                "finished": r.finished,
                "best": r.best(),
            }))?),
            None => Ok("null".into()),
        }
    }

    /// 충돌 판정용 시험장 장애물(콘·풍향계·조종자·감독관)을 규정팩 좌표로 둔다
    pub fn set_field(&mut self, rules_json: &str) -> Result<(), JsError> {
        let rules = RulesPack::from_json(rules_json)?;
        self.obstacles = obstacles_from_rules(&rules);
        self.sim.obstacles = self.obstacles.clone();
        Ok(())
    }

    /// 충돌·추락·파손 기록(JSON): [{t, kind, what, speed, motor}]
    pub fn damage_events(&self) -> Result<String, JsError> {
        Ok(serde_json::to_string(&self.sim.damage.events)?)
    }

    /// 기체를 시작 위치로 되돌린다. 진행 중인 기록은 버린다(시간축이 0으로 돌아가므로).
    pub fn reset(&mut self, start_x: f64, start_y: f64, heading_deg: f64) {
        self.recorder = None;
        self.demo = None;
        self.restore_demo_mode();
        let mode = self.sim.mode;
        // 방제 교육: 살포 장치·약액·필지 살포량은 그대로 둔다(이착륙장으로 옮겨 놓는 것일 뿐)
        // 평균 바람(풍속 판정)은 처음부터: 앞 회차의 센 바람이 남아 위반으로 세지 않게
        let spray = self.sim.spray.take().map(|mut sp| {
            sp.wind_avg = sim_core::glam::DVec2::ZERO;
            sp
        });
        // FPV: 코스는 그대로, 기록은 처음부터
        let fpv = self.sim.fpv.take().map(|mut r| {
            r.restart();
            r
        });
        // 수색: 본 면적·찾은 대상은 그대로(출발점으로 옮겨 놓는 것일 뿐)
        // 출발점으로 리셋하면 구조 물품을 다시 싣는다(떨어뜨린 기록은 지움)
        // 배터리도 새것으로(출발점에서 바꿔 끼운 것으로 본다)
        let search = self.sim.search.take().map(|mut r| {
            r.drops.clear();
            // 귀환 기준 아래로 날았던 기록은 남긴다(리셋으로 지워지지 않게). 비행 시간은 새 배터리부터
            r.used_wh = 0.0;
            r.flight_s = 0.0;
            r
        });
        let terrain = self.sim.terrain.take();
        let terrain_t = self.sim.terrain_time();
        // 순찰: 출발점에서 임무를 처음부터(배터리 새로)
        // 순찰 시가지의 건물(충돌 상자)도 그대로
        let boxes = std::mem::take(&mut self.sim.boxes);
        let prisms = std::mem::take(&mut self.sim.prisms);
        // 시설물 점검: 구조물·고른 결함·찾은 기록은 그대로, 배터리만 새것으로
        let slabs = std::mem::take(&mut self.sim.slabs);
        let inspect = self.sim.inspect.take().map(|mut r| {
            r.used_wh = 0.0;
            r
        });
        let recon = self.sim.recon.take().map(|r| {
            let mut n = sim_core::recon::ReconRun::new(r.map);
            n.camera = r.camera;
            n.night = r.night;
            n
        });
        self.sim = Sim::new(
            self.sim.airframe.clone(),
            [start_x, start_y],
            heading_deg.to_radians(),
        );
        self.sim.mode = mode;
        self.sim.obstacles = self.obstacles.clone();
        if let Some(sp) = spray {
            self.sim.airframe.mass_kg = sp.mass_kg();
            self.sim.spray = Some(sp);
        }
        self.sim.fpv = fpv;
        self.sim.search = search;
        self.sim.recon = recon;
        self.sim.boxes = boxes;
        self.sim.prisms = prisms;
        self.sim.slabs = slabs;
        self.sim.inspect = inspect;
        self.sim.terrain = terrain;
        // 리셋은 기체를 옮겨 놓는 것: 밀물·걷는 사람의 시간은 이어진다
        self.sim.terrain_t0 = terrain_t;
        self.sim.set_wind(self.wind);
        // 리셋은 기체를 옮겨 놓는 것: 수신기는 이미 위성을 잡고 있다
        let signal = self.sim.gps.signal;
        self.sim.gps.set_config(self.gps);
        self.sim.gps.warm_start();
        self.sim.gps.signal = signal;
    }

    /// GPS 신호(교관용 끊김 훈련). false면 위성을 잃고 자세모드로 바뀐다.
    pub fn set_gps_signal(&mut self, on: bool) {
        self.sim.gps.signal = on;
    }

    /// RTK 보정 사용 여부
    pub fn set_rtk(&mut self, on: bool) {
        self.gps.rtk = on;
        self.sim.gps.set_config(self.gps);
    }

    /// 자동 귀환 시작. 공중·GPS 확정·홈 기록이 모두 있어야 시작되고, 시작했으면 true
    pub fn start_rth(&mut self) -> bool {
        if self.demo.is_some() {
            return false;
        }
        self.sim.start_rth(DEFAULT_RTH_ALT_M)
    }

    pub fn cancel_rth(&mut self) {
        self.sim.cancel_rth();
    }

    /// 바람 설정. `from_deg`: 불어오는 방향(0 = E지점 쪽, 90 = 오른쪽), `gust_mps`: 돌풍 표준편차
    pub fn set_wind(&mut self, speed_mps: f64, from_deg: f64, gust_mps: f64) {
        self.wind = WindConfig {
            speed_mps: speed_mps.max(0.0),
            from_deg,
            gust_mps: gust_mps.max(0.0),
            ..WindConfig::default()
        };
        self.sim.set_wind(self.wind);
    }

    /// 데모 비행 시작: 이륙지점(H)으로 되돌린 뒤 시험 코스를 자동으로 비행한다. 진행 중인 기록은 버린다.
    pub fn start_demo(&mut self, rules_json: &str, variant_json: &str) -> Result<(), JsError> {
        let (rules, course) = course_from(rules_json, variant_json)?;
        let h = rules
            .point("H")
            .ok_or_else(|| JsError::new("규정팩에 H지점이 없습니다"))?;
        self.reset(h[0], h[1], course.segments[0].start_heading_deg);
        self.demo = Some(DemoPilot::new(course));
        Ok(())
    }

    /// 수업(커리큘럼 회차) 데모 시작. `ops_json`: 커리큘럼의 demo 배열.
    /// 경로 첫 지점(지상)으로 옮긴 뒤 자동 비행하고, 구간 목록(JSON)을 돌려준다.
    /// 회차 데모. `variant_json`: 코스 방향(빈 글 = 기본)
    pub fn start_lesson_demo(
        &mut self,
        rules_json: &str,
        ops_json: &str,
        variant_json: &str,
    ) -> Result<String, JsError> {
        let rules = RulesPack::from_json(rules_json)?;
        let ops: Vec<DemoOp> = serde_json::from_str(ops_json)?;
        let course = lesson_course(&rules, &ops, lesson_options(variant_json)?)
            .map_err(|e| JsError::new(&e))?;
        let s = &course.segments[0];
        self.reset(s.start[0], s.start[1], s.start_heading_deg);
        let segs = serde_json::to_string(&course.segments)?;
        self.demo = Some(DemoPilot::new(course));
        Ok(segs)
    }

    pub fn stop_demo(&mut self) {
        self.demo_paused = false;
        if self.demo.take().is_some() {
            self.sim.set_sticks(Sticks::default());
            self.sim.controller.require_low_throttle();
        }
        self.restore_demo_mode();
    }

    /// 데모가 바꾼 비행 모드를 되돌린다(화면의 앵글/아크로 표시와 맞게)
    fn restore_demo_mode(&mut self) {
        if let Some(m) = self.mode_before_demo.take() {
            self.sim.mode = m;
        }
    }

    /// 자동 비행 시작(방제 A-B·필지 자동 경로): 지금 자리에서 리셋 없이 동작 목록을 날린다.
    /// 첫 동작은 지금 위치·고도의 `start {xy, z, heading}`이어야 한다. 구간 목록(JSON)을 돌려준다
    pub fn start_auto(&mut self, rules_json: &str, ops_json: &str) -> Result<String, JsError> {
        let rules = RulesPack::from_json(rules_json)?;
        let ops: Vec<DemoOp> = serde_json::from_str(ops_json)?;
        let course =
            lesson_course(&rules, &ops, CourseOptions::default()).map_err(|e| JsError::new(&e))?;
        let segs = serde_json::to_string(&course.segments)?;
        self.demo = Some(DemoPilot::new(course));
        self.demo_paused = false;
        Ok(segs)
    }

    /// 자동 비행 일시정지·재개. 멈춘 동안은 살포를 끄고 조종자 스틱으로 난다(재개하면 멈춘 자리로 돌아가 이어 감)
    pub fn auto_pause(&mut self, on: bool) {
        if self.demo.is_none() {
            return;
        }
        self.demo_paused = on;
        self.sim.set_sticks(Sticks::default());
        if on {
            if let Some(sp) = self.sim.spray.as_mut() {
                sp.on = false;
            }
        }
    }

    pub fn auto_paused(&self) -> bool {
        self.demo.is_some() && self.demo_paused
    }

    pub fn demo_active(&self) -> bool {
        self.demo.is_some()
    }

    /// 데모 중에는 무시한다(조종은 데모 조종사가 한다)
    pub fn set_sticks(&mut self, throttle: f64, yaw: f64, pitch: f64, roll: f64) {
        if self.demo.is_some() && !self.demo_paused {
            return;
        }
        self.sim.set_sticks(Sticks {
            throttle,
            yaw,
            pitch,
            roll,
        });
    }

    /// 시동 켜기·끄기(키보드 E·화면 버튼). 지상에서만, 데모 중에는 무시. 바뀌었으면 true
    pub fn arm(&mut self, on: bool) -> bool {
        let ok = self.demo.is_none() && self.sim.arm(on);
        if ok && on {
            self.sim.controller.require_low_throttle();
        }
        ok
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
        // 데모 조종사는 스로틀을 추력으로 쓴다(키보드 보조는 사람이 키보드로 날 때만)
        let human = self.demo.is_none() || self.demo_paused;
        self.sim.controller.alt_assist = self.alt_assist && human;
        self.sim.controller.centered_throttle = self.centered_throttle && human;
        for _ in 0..n {
            if self.demo_paused {
                // 자동 비행 일시정지: 기준 시각을 멈추고 조종자 스틱 그대로
            } else if let Some(pilot) = self.demo.as_mut() {
                if pilot.finished() {
                    self.demo = None;
                    self.sim.set_sticks(Sticks::default());
                    self.sim.controller.require_low_throttle();
                    if let Some(m) = self.mode_before_demo.take() {
                        self.sim.mode = m;
                    }
                } else {
                    let k = pilot.step(&self.sim, DT);
                    // FPV 데모: 데모가 아크로 ↔ 앵글을 바꾼다
                    if let Some(on) = pilot.take_mode_switch() {
                        self.mode_before_demo.get_or_insert(self.sim.mode);
                        self.sim.mode = if on {
                            FlightMode::Acro
                        } else {
                            FlightMode::Atti
                        };
                    }
                    // 1종 데모: 정상접근 및 착륙은 자세모드(끝나면 원래 모드로 돌린다)
                    if let Some(gps) = pilot.take_gps_switch() {
                        self.mode_before_demo.get_or_insert(self.sim.mode);
                        self.sim.mode = if gps {
                            FlightMode::Gps
                        } else {
                            FlightMode::Atti
                        };
                    }
                    self.sim.set_sticks(k);
                    // 방제 데모: 살포 구간에서 일정한 속도로 나는 동안만 살포 스위치를 켠다
                    if let Some(sp) = self.sim.spray.as_mut() {
                        if pilot.course.segments.iter().any(|g| g.spray) {
                            let at = sim_core::glam::DVec2::new(
                                self.sim.state.position.x,
                                self.sim.state.position.y,
                            );
                            sp.on = pilot.spray_on_at(sp.speed_link, Some(at));
                        }
                    }
                }
            }
            self.sim.step();
            if let Some(rec) = self.recorder.as_mut() {
                rec.on_step(&self.sim);
            }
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

    /// [t, x, y, z, qx, qy, qz, qw, vx, vy, vz, skid_alt, heading_deg, on_ground,
    ///  wind_x, wind_y, wind_z, armed, gps, demo_t(-1 = 데모 아님), demo_segment, motor_rpm × MAX_MOTORS,
    ///  gps_fix(0 없음/1 3D/2 RTK), sats, hdop, home_x, home_y(NaN = 없음), rth_phase(0 없음/1 상승/2 귀환/3 착륙),
    ///  gps_active(실제 GPS 모드), gps_signal, rth_aborted, gps_x, gps_y(수신기가 알려 준 위치),
    ///  스틱 throttle, yaw, pitch, roll(데모 조종사 입력 포함),
    ///  crashed, damage_count, last_kind, last_what, last_speed, last_motor, prop_health × MAX_MOTORS,
    ///  데모 조종사가 바람을 버티는 몫(pitch, roll; 데모가 아니면 0)]
    pub fn state(&self) -> Vec<f64> {
        let s = &self.sim.state;
        let q = s.attitude;
        let (demo_t, demo_seg) = match &self.demo {
            Some(p) => (p.t, p.course.segment_at(p.t) as f64),
            None => (-1.0, -1.0),
        };
        let mut v = vec![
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
            s.wind.x,
            s.wind.y,
            s.wind.z,
            if self.sim.controller.armed { 1.0 } else { 0.0 },
            if self.sim.mode == FlightMode::Gps {
                1.0
            } else {
                0.0
            },
            demo_t,
            demo_seg,
        ];
        v.extend(s.motor_w.iter().map(|w| rad_to_rpm(*w)));
        let g = &self.sim.gps;
        let (hx, hy) = self.sim.home.map_or((f64::NAN, f64::NAN), |h| (h.x, h.y));
        v.extend([
            match g.fix {
                FixType::None => 0.0,
                FixType::Fix3d => 1.0,
                FixType::Rtk => 2.0,
            },
            g.sats as f64,
            g.hdop,
            hx,
            hy,
            self.sim.rth.as_ref().map_or(0.0, |r| r.phase.code()),
            if self.sim.effective_mode() == FlightMode::Gps {
                1.0
            } else {
                0.0
            },
            if g.signal { 1.0 } else { 0.0 },
            if self.sim.rth_aborted { 1.0 } else { 0.0 },
            g.pos.x,
            g.pos.y,
            self.sim.sticks.throttle,
            self.sim.sticks.yaw,
            self.sim.sticks.pitch,
            self.sim.sticks.roll,
        ]);
        // 파손: 추락 여부, 사건 수, 마지막 사건(종류·대상·속도·프로펠러), 프로펠러 상태 × MAX_MOTORS
        let d = &self.sim.damage.events;
        let last = d.last();
        v.extend([
            if s.crashed { 1.0 } else { 0.0 },
            d.len() as f64,
            last.map_or(0.0, |e| e.kind as i32 as f64),
            last.map_or(0.0, |e| e.what as i32 as f64),
            last.map_or(0.0, |e| e.speed),
            last.map_or(-1.0, |e| e.motor as f64),
        ]);
        v.extend(s.prop_health.iter().copied());
        let hold = self.demo.as_ref().map_or((0.0, 0.0), |p| p.wind_hold);
        v.extend([hold.0, hold.1]);
        // 조립 기체 전기 계통: 배터리 전압 비율, 가장 뜨거운 변속기·모터(0~1), 전체 전류(A)
        let n = self.sim.layout.len();
        v.extend([s.supply, self.sim.elec.hottest(n), self.sim.elec.current_a]);
        // 와류 고리 상태 정도(0~1)
        v.push(s.vrs);
        // 기체 밑 지면(물 위면 수면) 높이(m): 스키드 높이 − 지면 위 높이
        v.push(self.sim.skid_altitude_m() - self.sim.agl_m());
        // 로터마다 지금 내는 추력(N): VRS 손실·출렁임, 지면 효과, 파손까지 반영한 값
        v.extend(s.motor_thrust.iter().copied());
        // 지금 기체 무게(kg, 방제기는 남은 약제까지), VRS 판정에 쓰는 하강풍 유도 속도(m/s)
        v.extend([self.sim.airframe.mass_kg, s.wake_v]);
        // 스로틀을 한 번 내리기를 기다리느라 이륙을 막고 있는지(무선 조종기 FPV)
        v.push(if self.sim.controller.waiting_low_throttle() {
            1.0
        } else {
            0.0
        });
        v
    }

    // ── 방제 교육 ──

    /// 방제 교육 시작: 실습 지도·운용 기준을 넣고 살포 장치를 단다(기체 제원에 `spray`가 있어야 한다).
    /// 탱크는 비어 있고(빈 기체 무게), 시험장 장애물(콘 등)은 치운다
    pub fn spray_setup(&mut self, map_json: &str, rules_json: &str) -> Result<(), JsError> {
        let cfg = self
            .sim
            .airframe
            .spray
            .ok_or_else(|| JsError::new("이 기체에는 살포 장치 제원(spray)이 없습니다"))?;
        // 조립한 방제기: 살포 계통 결함(펌프 거꾸로·호스 샘·노즐 빠짐)이 살포량·살포폭을 줄인다
        let cfg = sim_core::buildfaults::spray_with_faults(cfg, &self.sim.airframe.faults);
        let map = SprayMap::from_json(map_json)?;
        let rules = SprayRules::from_json(rules_json)?;
        let full = match &self.sim.spray {
            Some(sp) => sp.dry_mass_kg + sp.cfg.tank_l,
            None => self.sim.airframe.mass_kg,
        };
        // 산림 방제: 산비탈·임분 지형(나무가 장애물이 된다)
        let terrain = map.terrain.clone().map(|spec| self.terrain_for(&spec));
        let mut sp = Spray::new(cfg, map, rules, full);
        sp.terrain = terrain.clone();
        self.sim.terrain = terrain;
        self.sim.terrain_t0 = -(self.sim.tick as f64 * DT);
        self.sim.airframe.mass_kg = sp.mass_kg();
        // 전봇대: 전선 양끝(겹치면 하나)마다 지면에서 전선 위 1m까지 기둥(충돌 장애물)
        let mut poles: Vec<sim_core::damage::Obstacle> = vec![];
        for w in &sp.map.wires {
            for p in [w.a, w.b] {
                if poles.iter().any(|o| (o.x - p[0]).hypot(o.y - p[1]) < 0.5) {
                    continue;
                }
                let g = sp.ground_at(p[0], p[1]);
                poles.push(sim_core::damage::Obstacle {
                    kind: sim_core::damage::ObstacleKind::PowerPole,
                    base: g - 0.5,
                    x: p[0],
                    y: p[1],
                    radius: 0.2,
                    height: g + w.height_m + 1.0,
                });
            }
        }
        self.sim.spray = Some(sp);
        self.obstacles = poles.clone();
        self.sim.obstacles = poles;
        Ok(())
    }

    /// 전선 모양(JSON): [[[x, y, 고도]…]…] — 전선마다 처진 꺾은선. 전선이 없으면 []
    pub fn spray_wires(&self) -> Result<String, JsError> {
        let lines: Vec<Vec<[f64; 3]>> = self
            .sim
            .spray
            .as_ref()
            .map(|sp| {
                sp.wire_lines()
                    .iter()
                    .map(|l| l.iter().map(|p| [p.x, p.y, p.z]).collect())
                    .collect()
            })
            .unwrap_or_default();
        Ok(serde_json::to_string(&lines)?)
    }

    /// 실기시험으로 돌아간다: 살포 장치를 떼고 원래 무게(약제 가득)로
    pub fn spray_off(&mut self) {
        if let Some(sp) = self.sim.spray.take() {
            self.sim.airframe.mass_kg = sp.dry_mass_kg + sp.cfg.tank_l;
            if sp.terrain.is_some() {
                self.sim.terrain = None;
            }
        }
    }

    /// 탱크에 약액을 채운다(L, 가득까지)
    pub fn spray_fill(&mut self, liters: f64) {
        if let Some(sp) = self.sim.spray.as_mut() {
            sp.fill(liters);
            self.sim.airframe.mass_kg = sp.mass_kg();
        }
    }

    /// 속도 연동 유량 켜기·끄기와 유량을 정할 때 쓴 계획 속도(m/s)
    pub fn spray_set_link(&mut self, on: bool, plan_speed_mps: f64) {
        if let Some(sp) = self.sim.spray.as_mut() {
            sp.speed_link = on;
            sp.plan_speed_mps = plan_speed_mps.max(0.5);
        }
    }

    /// 탱크 약액을 이 양(L)으로 맞춘다(비우기·반만 채우기, 무게도 함께)
    pub fn spray_set_liquid(&mut self, liters: f64) {
        if let Some(sp) = self.sim.spray.as_mut() {
            sp.liquid_l = liters.clamp(0.0, sp.cfg.tank_l);
            self.sim.airframe.mass_kg = sp.mass_kg();
        }
    }

    /// 살포 스위치
    pub fn spray_switch(&mut self, on: bool) {
        if let Some(sp) = self.sim.spray.as_mut() {
            sp.on = on;
        }
    }

    /// 유량(L/min, 펌프 최대까지)
    pub fn spray_set_flow(&mut self, lpm: f64) {
        if let Some(sp) = self.sim.spray.as_mut() {
            sp.flow_lpm = lpm.clamp(0.0, sp.cfg.max_flow_lpm);
        }
    }

    /// 새 작업: 필지 살포량·기록을 지운다
    pub fn spray_clear(&mut self) {
        if let Some(sp) = self.sim.spray.as_mut() {
            sp.clear();
        }
    }

    /// [살포 장치 있음(1/0), 약액(L), 탱크(L), 스위치(1/0), 나오는 중(1/0), 유량(L/min),
    ///  작물 위 높이(m), 지금 살포폭(m), 뿌린 양(L), 기체 무게(kg)]
    pub fn spray_state(&self) -> Vec<f64> {
        match &self.sim.spray {
            None => vec![0.0; 12],
            Some(sp) => vec![
                1.0,
                sp.liquid_l,
                sp.cfg.tank_l,
                if sp.on { 1.0 } else { 0.0 },
                if sp.flowing { 1.0 } else { 0.0 },
                sp.flow_lpm,
                sp.height_above_crop,
                sp.swath_now_m,
                sp.sprayed_l,
                sp.mass_kg(),
                // 배터리(%)와 귀환 기준(%): 배터리를 따지지 않는 기체면 -1
                sp.battery_pct().unwrap_or(-1.0),
                if sp.cfg.battery_wh.is_some() {
                    sp.cfg.reserve_pct
                } else {
                    -1.0
                },
            ],
        }
    }

    /// 방제 배터리를 이 남은 양(%)으로(교체하면 100, 회차 준비로 낮게)
    pub fn spray_set_battery(&mut self, pct: f64) {
        if let Some(sp) = self.sim.spray.as_mut() {
            sp.set_battery_pct(pct);
        }
    }

    /// 필지 살포량 격자(칸마다 L, 행 우선 nx × ny). 격자 정보는 `spray_grid_info`
    pub fn spray_grid(&self) -> Vec<f32> {
        self.sim
            .spray
            .as_ref()
            .map(|sp| sp.grid.l.clone())
            .unwrap_or_default()
    }

    /// 격자 정보(JSON): {x0, y0, cell, nx, ny}
    pub fn spray_grid_info(&self) -> Result<String, JsError> {
        match &self.sim.spray {
            Some(sp) => Ok(serde_json::to_string(&sp.grid)?),
            None => Ok("null".into()),
        }
    }

    /// 살포 결과(JSON): 적정·미살포·과다 면적 비율, 균일도, 비산, 운용 기준 위반 시간 …
    pub fn spray_stats(&self) -> Result<String, JsError> {
        match &self.sim.spray {
            Some(sp) => Ok(serde_json::to_string(&sp.stats())?),
            None => Ok("null".into()),
        }
    }

    /// 기체 프로펠러 배치: [x, y, cw(1/0)] × 모터 수 (기체 좌표, x = 오른쪽, y = 앞)
    pub fn motor_layout(&self) -> Vec<f64> {
        self.sim
            .layout
            .iter()
            .flat_map(|m| [m.x, m.y, if m.cw { 1.0 } else { 0.0 }])
            .collect()
    }
}

/// 시험 코스 기준 경로 점: [t, x, y, 스키드 고도, 기수(도), 구간 번호] × N (간격 `PATH_DT`)
#[wasm_bindgen]
pub fn reference_path(rules_json: &str, variant_json: &str) -> Result<Vec<f32>, JsError> {
    let (_, course) = course_from(rules_json, variant_json)?;
    Ok(polyline_f32(&course))
}

/// 수업(커리큘럼 회차) 데모의 기준 경로 점. 형식은 `reference_path`와 같다
#[wasm_bindgen]
pub fn lesson_reference_path(
    rules_json: &str,
    ops_json: &str,
    variant_json: &str,
) -> Result<Vec<f32>, JsError> {
    let rules = RulesPack::from_json(rules_json)?;
    let ops: Vec<DemoOp> = serde_json::from_str(ops_json)?;
    let course =
        lesson_course(&rules, &ops, lesson_options(variant_json)?).map_err(|e| JsError::new(&e))?;
    Ok(polyline_f32(&course))
}

/// 회차 데모의 코스 옵션(코스 방향만 바꾼다)
fn lesson_options(variant_json: &str) -> Result<CourseOptions, JsError> {
    let variant: ExamVariant = if variant_json.trim().is_empty() {
        ExamVariant::default()
    } else {
        serde_json::from_str(variant_json)?
    };
    Ok(CourseOptions {
        variant,
        ..CourseOptions::default()
    })
}

fn polyline_f32(course: &Course) -> Vec<f32> {
    course
        .polyline(PATH_DT)
        .iter()
        .flat_map(|p| {
            [
                p.t as f32,
                p.pos[0] as f32,
                p.pos[1] as f32,
                p.pos[2] as f32,
                p.heading_deg as f32,
                p.segment as f32,
            ]
        })
        .collect()
}

/// 시험 코스 구간 목록(JSON): [{maneuver, label, t0, duration, scored, ...}]
#[wasm_bindgen]
pub fn course_segments(rules_json: &str, variant_json: &str) -> Result<String, JsError> {
    let (_, course) = course_from(rules_json, variant_json)?;
    Ok(serde_json::to_string(&course.segments)?)
}

/// 가이드 비행 코스: `maneuver`가 빈 문자열이면 시험 코스 전체, 아니면 그 기동 하나(이착륙장에서 시동부터)
fn guide_course_from(
    rules_json: &str,
    maneuver: &str,
    variant_json: &str,
) -> Result<Course, JsError> {
    let (rules, full) = course_from(rules_json, variant_json)?;
    if maneuver.is_empty() {
        return Ok(full);
    }
    let variant: ExamVariant = if variant_json.trim().is_empty() {
        ExamVariant::default()
    } else {
        serde_json::from_str(variant_json)?
    };
    let ops = vec![DemoOp::Maneuver {
        id: maneuver.to_string(),
    }];
    lesson_course(
        &rules,
        &ops,
        CourseOptions {
            variant,
            ..CourseOptions::default()
        },
    )
    .map_err(|e| JsError::new(&e))
}

/// 가이드 비행 구간 목록(JSON, 경로 모양·시작 위치 포함)
#[wasm_bindgen]
pub fn guide_segments(
    rules_json: &str,
    maneuver: &str,
    variant_json: &str,
) -> Result<String, JsError> {
    Ok(serde_json::to_string(
        &guide_course_from(rules_json, maneuver, variant_json)?.segments,
    )?)
}

/// 가이드 비행 기준 경로 점(형식은 `reference_path`와 같다)
#[wasm_bindgen]
pub fn guide_reference_path(
    rules_json: &str,
    maneuver: &str,
    variant_json: &str,
) -> Result<Vec<f32>, JsError> {
    Ok(polyline_f32(&guide_course_from(
        rules_json,
        maneuver,
        variant_json,
    )?))
}

/// 비행 기록을 기준 경로와 비교한 결과(JSON, 기동별 편차)
#[wasm_bindgen]
pub fn compare_log(rules_json: &str, variant_json: &str, data: &[f32]) -> Result<String, JsError> {
    let (rules, course) = course_from(rules_json, variant_json)?;
    let c = compare(&course, data, &rules.tolerances, PATH_DT);
    Ok(serde_json::to_string(&c)?)
}

/// 비교의 표본별 결과: [기준 경로 점 번호(-1 = 지상), 수평 편차, 고도 편차] × 표본 수
#[wasm_bindgen]
pub fn compare_log_samples(
    rules_json: &str,
    variant_json: &str,
    data: &[f32],
) -> Result<Vec<f32>, JsError> {
    let (rules, course) = course_from(rules_json, variant_json)?;
    let c = compare(&course, data, &rules.tolerances, PATH_DT);
    Ok(c.per_sample.into_iter().flatten().collect())
}

/// 실기시험 채점(JSON): 정지비행(위치·고도·기수·시간), 이동 구간 머뭇거림·멈춤·기수 이탈
#[wasm_bindgen]
pub fn score_log(rules_json: &str, variant_json: &str, data: &[f32]) -> Result<String, JsError> {
    let (rules, course) = course_from(rules_json, variant_json)?;
    let atti: Vec<&str> = rules
        .maneuvers
        .iter()
        .filter(|m| m.mode == "atti")
        .map(|m| m.id.as_str())
        .collect();
    let s = sim_core::scoring::score_exam(&course, data, &rules.tolerances, PATH_DT, &atti);
    Ok(serde_json::to_string(&s)?)
}

/// 기록 배열의 요약(JSON 문자열). 브라우저와 서버 채점 함수가 같은 계산을 쓴다.
#[wasm_bindgen]
pub fn summarize_log(data: &[f32]) -> String {
    serde_json::to_string(&record::summarize(data)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    #[test]
    fn state_len_matches_protocol() {
        let ts = include_str!("../../../web/src/sim/protocol.ts");
        assert!(
            ts.contains(&format!("export const STATE_LEN = {};", super::STATE_LEN)),
            "protocol.ts STATE_LEN"
        );
    }

    #[test]
    fn state_len_matches() {
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let s = super::WasmSim::new(json, 0.0, -7.5, 0.0).ok().unwrap();
        assert_eq!(s.state().len(), super::STATE_LEN);
    }

    #[test]
    fn guide_course_for_one_maneuver_starts_on_the_pad() {
        let rules = include_str!("../../../rules/ts-1jong.json");
        let v = r#"{"triangle_right_first":true}"#;
        let segs: serde_json::Value =
            serde_json::from_str(&super::guide_segments(rules, "triangle", v).ok().unwrap())
                .unwrap();
        let segs = segs.as_array().unwrap();
        assert_eq!(segs[0]["maneuver"], "takeoff", "이착륙장에서 시동부터");
        assert!(segs.iter().any(|s| s["label"] == "수평 비행 A → D"));
        let full: serde_json::Value =
            serde_json::from_str(&super::guide_segments(rules, "", "").ok().unwrap()).unwrap();
        assert!(full.as_array().unwrap().len() > segs.len());
    }

    #[test]
    fn spray_mode_fills_sprays_and_survives_reset() {
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let map = include_str!("../../../maps/practice-paddy.json");
        let rules = include_str!("../../../rules/spray-basic.json");
        let mut s = super::WasmSim::new(json, 0.0, -2.0, 0.0).ok().unwrap();
        assert!(s.spray_setup(map, rules).is_ok());
        assert_eq!(s.spray_state()[9], 15.5, "빈 탱크 무게");
        s.spray_fill(10.0);
        assert_eq!(s.spray_state()[9], 25.5);
        s.spray_switch(true);
        assert!(s.arm(true));
        s.set_sticks(0.7, 0.0, 0.0, 0.0);
        s.step(4000);
        let st = s.spray_state();
        assert_eq!(st[4], 1.0, "비행 중 살포");
        assert!(st[8] > 0.0 && st[9] < 25.5, "뿌린 만큼 가벼워짐");
        let sprayed = st[8];
        s.reset(0.0, -2.0, 0.0);
        assert_eq!(s.spray_state()[8], sprayed, "리셋해도 살포량·약액 유지");
        let stats: serde_json::Value =
            serde_json::from_str(&s.spray_stats().ok().unwrap()).unwrap();
        assert!(stats["sprayed_l"].as_f64().unwrap() > 0.0);
        s.spray_off();
        assert_eq!(s.spray_state()[0], 0.0);
    }

    #[test]
    fn recording_roundtrip() {
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let mut s = super::WasmSim::new(json, 0.0, -7.5, 0.0).ok().unwrap();
        s.start_recording();
        assert!(s.arm(true));
        s.set_sticks(0.6, 0.0, 0.0, 0.0);
        s.step(2000);
        let data = s.stop_recording();
        assert_eq!(data.len(), 100 * sim_core::record::STRIDE);
        assert!(!s.is_recording());
        assert_eq!(s.motor_layout().len(), 18);
        let summary: serde_json::Value =
            serde_json::from_str(&super::summarize_log(&data)).unwrap();
        assert_eq!(summary["samples"], 100);
    }

    /// FPV 데모가 착륙으로 끝난 뒤 무선 조종기 스로틀이 가운데 있어도 기체가 다시 뜨지 않는다. 화면 단추 시동도 같다
    #[test]
    fn fpv_demo_end_and_arm_button_wait_for_low_throttle() {
        let json = include_str!("../../../web/public/airframes/fpv-220mm.json");
        let rules = include_str!("../../../rules/ts-1jong.json");
        let cur: serde_json::Value =
            serde_json::from_str(include_str!("../../../rules/curriculum-fpv.json")).unwrap();
        let ops = cur["weeks"][0]["demo"].to_string();
        let mut s = super::WasmSim::new(json, 0.0, 0.0, 0.0).ok().unwrap();
        s.set_gps_mode(false);
        assert!(s.start_lesson_demo(rules, &ops, "").is_ok());
        for _ in 0..600 {
            if s.demo_active() {
                s.step(500);
            }
        }
        assert!(!s.demo_active(), "데모가 끝남");
        assert!(s.sim.state.on_ground);
        s.set_sticks(0.0, 0.0, 0.0, 0.0);
        s.step(2000);
        assert!(s.sim.state.on_ground, "데모 뒤 스로틀 가운데 → 땅에 대기");

        s.reset(0.0, 0.0, 0.0);
        assert!(s.arm(true));
        s.set_sticks(0.0, 0.0, 0.0, 0.0);
        s.step(2000);
        assert!(
            s.sim.state.on_ground,
            "시동 단추, 스로틀 가운데 → 땅에 대기"
        );
        s.set_sticks(-1.0, 0.0, 0.0, 0.0);
        s.step(400);
        s.set_sticks(-0.25, 0.0, 0.0, 0.0);
        s.step(1000);
        assert!(!s.sim.state.on_ground, "내렸다 올리면 이륙");

        // 1종 기체(고도를 제어기가 맞춤)는 그대로: 시동 단추 뒤 스로틀을 2초 내리면 한 번에 꺼진다
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let mut s = super::WasmSim::new(json, 0.0, 0.0, 0.0).ok().unwrap();
        assert!(s.arm(true));
        s.set_sticks(0.0, 0.0, 0.0, 0.0);
        s.step(1000);
        s.set_sticks(-1.0, 0.0, 0.0, 0.0);
        s.step(2200);
        assert!(!s.sim.controller.armed, "스로틀 2초 내림 → 정지");
    }

    #[test]
    fn demo_runs_and_compares() {
        let json = include_str!("../../../web/public/airframes/generic-1jong.json");
        let rules = include_str!("../../../rules/ts-1jong.json");
        let mut s = super::WasmSim::new(json, 0.0, 0.0, 0.0).ok().unwrap();
        s.set_wind(2.0, 90.0, 0.3);
        assert!(s.start_demo(rules, "").is_ok());
        s.start_recording();
        s.set_sticks(-1.0, 0.0, 0.0, 0.0); // 데모 중 무시
        s.step(60_000);
        let st = s.state();
        assert!(s.demo_active());
        assert!(st[11] > 3.0, "데모 1분 뒤 기준고도 근처 {}", st[11]);
        assert!(st[19] > 59.0 && st[20] >= 1.0);
        assert!(st[21] > 1000.0, "모터 rpm {}", st[21]);
        let data = s.stop_recording();
        let c: serde_json::Value =
            serde_json::from_str(&super::compare_log(rules, "", &data).ok().unwrap()).unwrap();
        assert!(c["maneuvers"].as_array().unwrap().len() >= 2, "{c}");
        let path = super::reference_path(rules, "").ok().unwrap();
        assert_eq!(path.len() % 6, 0);
        let segs: serde_json::Value =
            serde_json::from_str(&super::course_segments(rules, "").ok().unwrap()).unwrap();
        assert!(segs.as_array().unwrap().len() > 20);
    }
}

/// 드론 조립: 부품 목록(catalog.json)·고른 부품(BuildSpec)·같은 급 기본 제원으로
/// 조립 가능 여부·성능·비행 제원(JSON, `sim_core::build::Assessment`)을 낸다
#[wasm_bindgen]
pub fn assess_build(
    catalog_json: &str,
    spec_json: &str,
    template_airframe_json: &str,
) -> Result<String, JsError> {
    let cat = sim_core::build::Catalog::from_json(catalog_json)?;
    let spec: sim_core::build::BuildSpec = serde_json::from_str(spec_json)?;
    let tpl = AirframeConfig::from_json(template_airframe_json)?;
    Ok(serde_json::to_string(&sim_core::build::assess(
        &cat, &spec, &tpl,
    ))?)
}

/// PID 조정: 이 비행 제원(이득)으로 롤 스텝 응답(목표·실제 각, 넘침·안정 시간)을 잰다(JSON, `sim_core::tuning::StepResponse`)
#[wasm_bindgen]
pub fn pid_step(airframe_json: &str) -> Result<String, JsError> {
    let af = AirframeConfig::from_json(airframe_json)?;
    Ok(serde_json::to_string(&sim_core::tuning::roll_step(af))?)
}
