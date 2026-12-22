use glam::{DVec2, DVec3};

use crate::airframe::{AirframeConfig, MotorPos};
use crate::controller::{Controller, Nav};
use crate::damage::{Damage, Obstacle};
use crate::gps::{Gps, GpsConfig};
use crate::input::{FlightMode, Sticks};
use crate::physics::{self, BodyState};
use crate::rth::{Rth, RthStep};
use crate::wind::{Wind, WindConfig};

/// 물리 적분 간격: 1ms (1kHz)
pub const DT: f64 = 0.001;

/// 한 대의 기체 시뮬레이션.
#[derive(Debug, Clone)]
pub struct Sim {
    pub airframe: AirframeConfig,
    pub layout: Vec<MotorPos>,
    pub state: BodyState,
    pub sticks: Sticks,
    pub mode: FlightMode,
    pub wind: Wind,
    pub controller: Controller,
    pub gps: Gps,
    /// 이륙(시동) 때 GPS로 기록한 홈 지점
    pub home: Option<DVec2>,
    /// 자동 귀환 중이면 Some
    pub rth: Option<Rth>,
    /// 선회(오빗): 관심 지점 둘레 자동으로 돌기
    pub orbit: Option<crate::orbit::Orbit>,
    /// 마지막 RTH가 GPS 없이 중단됐는지(화면 경고용)
    pub rth_aborted: bool,
    /// 누적 스텝 수. 시간 = tick * DT
    pub tick: u64,
    /// 충돌 판정용 장애물(콘·풍향계·사람)
    pub obstacles: Vec<Obstacle>,
    /// 상자 장애물(시가지 건물 [x, y, 가로, 세로, 높이]): 로터가 닿으면 추락
    pub boxes: Vec<[f64; 5]>,
    /// 다각형 바닥 건물(실제 지형 바탕 시가지): 상자와 같이 로터가 닿으면 추락, 옥상은 지면
    pub prisms: Vec<crate::footprint::Prism>,
    /// 충돌·추락·파손 기록
    pub damage: Damage,
    /// 방제 교육: 살포 장치·필지 살포량(없으면 실기시험)
    pub spray: Option<crate::spray::Spray>,
    /// FPV 비행: 게이트 코스 기록
    pub fpv: Option<crate::fpv::FpvRun>,
    /// 수색·구조: 카메라 커버리지·대상 발견
    pub search: Option<crate::search::SearchRun>,
    /// 정찰·감시: 경로점·관심 지점 관찰·배터리
    pub recon: Option<crate::recon::ReconRun>,
    /// 시설물 점검(교량·고층건물): 결함 발견·이격 거리·GPS 음영
    pub inspect: Option<crate::inspect::InspectRun>,
    /// 공중에 뜬 상자 장애물(교량 바닥판·거더 [x, y, 가로, 세로, 아래 z, 위 z]): 로터가 닿으면 추락, 그 아래는 GPS 음영
    pub slabs: Vec<[f64; 6]>,
    /// 케이블 장애물(현수교·사장교) [x0, y0, z0, x1, y1, z1, 반지름]: 로터가 닿으면 추락
    pub cables: Vec<[f64; 7]>,
    /// 구조물 주변 바람을 만드는 상자 [x, y, 가로, 세로, 아래 z, 위 z](비면 어디서나 같은 바람)
    pub wind_structures: Vec<[f64; 6]>,
    /// 지금 자리의 구조물 바람 구역·실제로 받는 바람(m/s, 월드)
    pub wind_zone: crate::structwind::WindZone,
    pub wind_here: DVec3,
    /// 조립 기체의 전기 계통(전류·발열)
    pub elec: crate::electrical::ElecState,
    /// 조립 실수가 남긴 결함
    pub faults: crate::buildfaults::FaultRun,
    /// 지형(높이·물·나무). 없으면 평평한 땅(z = 0)
    pub terrain: Option<std::sync::Arc<crate::terrain::Terrain>>,
    /// 지형 시각의 시작값(s): 리셋해도 밀물·걷는 사람의 시간은 이어진다
    pub terrain_t0: f64,
}

/// 기본 귀환 고도(스키드, m). 실기시험장 크기에 맞춘 낮은 값.
pub const DEFAULT_RTH_ALT_M: f64 = 6.0;
/// 기체 수평 오차(트림) 기본값(라디안, [앞, 오른쪽]): 앞으로 0.3°, 왼쪽으로 0.35°(합 약 0.46°).
/// 실기체도 가속도계 수평 보정이 0.5° 안팎 어긋나, 바람이 없어도 자세모드에서 스틱을 놓으면 천천히 흐른다
pub const DEFAULT_LEVEL_BIAS: DVec2 = DVec2::new(
    0.3 * std::f64::consts::PI / 180.0,
    -0.35 * std::f64::consts::PI / 180.0,
);

impl Sim {
    /// `start_xy`: 시작 지점(m, ENU), `heading_rad`: 기수 방위(0 = 전방 E지점 방향)
    pub fn new(airframe: AirframeConfig, start_xy: [f64; 2], heading_rad: f64) -> Self {
        let faults = airframe.faults.clone();
        let pos = DVec3::new(start_xy[0], start_xy[1], airframe.skid_height_m);
        let state = BodyState::at_rest(pos, heading_rad);
        let mut controller = Controller::default();
        controller.level_bias = DEFAULT_LEVEL_BIAS;
        controller.reset(&state);
        Self {
            layout: airframe.motor_layout(),
            airframe,
            state,
            sticks: Sticks::default(),
            mode: FlightMode::default(),
            wind: Wind::new(WindConfig::default()),
            controller,
            gps: Gps::new(GpsConfig::default()),
            home: None,
            rth: None,
            orbit: None,
            rth_aborted: false,
            tick: 0,
            obstacles: Vec::new(),
            boxes: Vec::new(),
            prisms: Vec::new(),
            damage: Damage::default(),
            spray: None,
            fpv: None,
            search: None,
            recon: None,
            inspect: None,
            slabs: Vec::new(),
            cables: Vec::new(),
            wind_structures: Vec::new(),
            wind_zone: crate::structwind::WindZone::None,
            wind_here: DVec3::ZERO,
            elec: Default::default(),
            faults: crate::buildfaults::FaultRun::new(faults),
            terrain: None,
            terrain_t0: 0.0,
        }
    }

    /// 실제로 동작 중인 비행 모드. GPS 모드를 골라도 위치가 확정되지 않았으면 자세모드다.
    pub fn effective_mode(&self) -> FlightMode {
        if (self.mode == FlightMode::Gps || self.rth.is_some() || self.orbit.is_some())
            && self.gps.has_fix()
        {
            FlightMode::Gps
        } else if self.mode == FlightMode::Acro {
            FlightMode::Acro
        } else {
            FlightMode::Atti
        }
    }

    /// 자동 귀환 시작. 공중이고 GPS 위치와 홈 지점이 있어야 한다.
    pub fn start_rth(&mut self, alt_m: f64) -> bool {
        self.rth_aborted = false;
        if self.state.on_ground || !self.gps.has_fix() || self.home.is_none() {
            return false;
        }
        let alt_m = alt_m.max(self.rth_floor_m());
        self.rth = Some(Rth::new(alt_m, self.skid_altitude_m()));
        true
    }

    /// 시가지 귀환 고도 하한: 지금 자리에서 홈까지 가는 길(양옆 15m) 위 가장 높은 건물·홈 옥상보다 10m 위
    pub fn rth_floor_m(&self) -> f64 {
        let Some(home) = self.home else { return 0.0 };
        // 시가지(건물 상자)가 없으면 지형 높이와 상관없이 기본 귀환 고도
        if self.boxes.is_empty() && self.prisms.is_empty() {
            return 0.0;
        }
        let p = glam::DVec2::new(self.state.position.x, self.state.position.y);
        let seg = home - p;
        let l2 = seg.length_squared().max(1e-9);
        let mut top = self.ground_height(home.x, home.y);
        for b in &self.boxes {
            let c = glam::DVec2::new(b[0], b[1]);
            let u = ((c - p).dot(seg) / l2).clamp(0.0, 1.0);
            let q = p + seg * u;
            let dx = ((q.x - b[0]).abs() - b[2] / 2.0).max(0.0);
            let dy = ((q.y - b[1]).abs() - b[3] / 2.0).max(0.0);
            if dx.hypot(dy) < 15.0 {
                top = top.max(b[4]);
            }
        }
        for b in &self.prisms {
            if b.h > top && b.seg_dist2d([p.x, p.y], [home.x, home.y]) < 15.0 {
                top = b.h;
            }
        }
        if top > 0.0 {
            top + 10.0
        } else {
            0.0
        }
    }

    pub fn cancel_rth(&mut self) {
        self.rth = None;
    }

    /// 선회 시작: 공중이고 GPS 위치가 있어야 한다. 반지름은 지금 중심까지 수평 거리(8~120m)
    pub fn start_orbit(&mut self, center: [f64; 2]) -> bool {
        if self.state.on_ground || !self.gps.has_fix() || self.rth.is_some() {
            return false;
        }
        self.orbit = Some(crate::orbit::Orbit::new(
            glam::DVec2::from(center),
            self.gps.pos,
        ));
        true
    }

    pub fn stop_orbit(&mut self) {
        self.orbit = None;
    }

    /// 시동 켜기·끄기 명령(키보드·화면 버튼). 지상에서만 받는다. 바뀌었으면 true
    pub fn arm(&mut self, on: bool) -> bool {
        if !self.state.on_ground || self.controller.armed == on || (on && self.state.crashed) {
            return false;
        }
        // 조립 실수: 극성 반대·수신기 신호 없음이면 시동이 걸리지 않는다
        if on && self.faults.arm_block().is_some() {
            return false;
        }
        self.controller.set_armed(on);
        if on {
            let t = self.tick as f64 * DT;
            self.faults.on_arm(&mut self.state, &mut self.damage, t);
            for i in 0..self.layout.len() {
                self.state.rotor_eff[i] = self.faults.rotor_eff(i);
            }
        }
        true
    }

    pub fn set_sticks(&mut self, sticks: Sticks) {
        // 조립 실수: 수신기 채널 순서가 바뀌었으면 스틱이 다른 축으로 들어간다
        self.sticks = self.faults.remap_sticks(sticks.clamped());
    }

    pub fn set_wind(&mut self, config: WindConfig) {
        self.wind = Wind::new(config);
    }

    /// 지금 기체 자리에서 받는 바람: 평균 + 구조물 주변 변화 + 돌풍(구조물 둘레는 더 거칠다)
    fn wind_at_drone(&mut self) -> DVec3 {
        if self.wind_structures.is_empty() {
            self.wind_zone = crate::structwind::WindZone::None;
            return self.wind.velocity();
        }
        let mean = self.wind.config.mean_velocity();
        let lw = crate::structwind::local_wind(
            self.state.position,
            mean,
            self.tick as f64 * DT,
            &self.wind_structures,
        );
        self.wind_zone = lw.zone;
        mean + lw.delta + self.wind.gust() * lw.turb
    }

    pub fn step(&mut self) {
        self.wind.step(DT);
        self.wind_here = self.wind_at_drone();
        // 교량 바닥판 아래: 위성이 가려 GPS 위치를 잃는다(벗어나면 다시 잡을 때까지 시간이 걸린다)
        // 조립 실수(GPS·나침반 배선, BEC 잡음)로도 GPS 위치를 잃는다
        self.gps.shadow = self
            .slabs
            .iter()
            .any(|b| crate::inspect::under_slab(self.state.position, b))
            || self.faults.gps_blocked(self.tick as f64 * DT);
        self.gps.step(self.state.position, self.state.velocity, DT);
        let nav = self.gps.has_fix().then_some(Nav {
            pos: self.gps.pos,
            vel: self.gps.vel,
        });

        let mut sticks = self.sticks;
        let mut mode = self.mode;
        if self.rth.is_some() || self.state.on_ground || self.state.crashed {
            self.orbit = None;
        }
        if let Some(orbit) = self.orbit.as_mut() {
            match orbit.step(&self.state, &self.gps, &self.airframe, self.sticks, DT) {
                crate::orbit::OrbitStep::Fly(k) => {
                    sticks = k;
                    mode = FlightMode::Gps;
                }
                crate::orbit::OrbitStep::Stop => self.orbit = None,
            }
        }
        let (px, py) = (self.state.position.x, self.state.position.y);
        let floor_here = self.ground_height(px, py);
        if let Some(rth) = self.rth.as_mut() {
            let skid = self.state.position.z - self.airframe.skid_height_m;
            let agl = skid - floor_here;
            match rth.step(
                &self.state,
                &self.gps,
                self.home.unwrap_or_default(),
                &self.airframe,
                skid,
                agl,
                self.controller.armed,
            ) {
                RthStep::Fly(k) => {
                    sticks = k;
                    mode = FlightMode::Gps;
                }
                RthStep::Done => self.rth = None,
                RthStep::Abort => {
                    self.rth = None;
                    self.rth_aborted = true;
                }
            }
        }

        let was_armed = self.controller.armed;
        let mut out = self.controller.update(
            &self.state,
            sticks,
            mode,
            nav,
            &self.airframe,
            &self.layout,
            DT,
        );
        if self.state.crashed {
            // 추락: 모터 정지, 시동 불가(리셋해야 다시 날 수 있다)
            self.controller.set_armed(false);
            self.rth = None;
            out.w_cmd = [0.0; crate::physics::MAX_MOTORS];
        }
        if !self.faults.is_empty() {
            let n = self.layout.len();
            let t = self.tick as f64 * DT;
            self.faults.apply(
                &mut out.w_cmd[..n],
                &mut self.state,
                &mut self.damage,
                self.controller.armed,
                t,
                DT,
            );
        }
        let (gx, gy) = (self.state.position.x, self.state.position.y);
        let t_now = self.terrain_time();
        let ground = self.ground_height(gx, gy);
        let water = self
            .terrain
            .as_ref()
            .and_then(|t| t.water_at(gx, gy, t_now));
        physics::step(
            &mut self.state,
            &out.w_cmd[..self.layout.len()],
            &self.layout,
            &self.airframe,
            self.wind_here,
            DT,
            ground,
            water,
        );
        let obstacles: &[crate::damage::Obstacle] = match &self.terrain {
            Some(t) if !t.obstacles.is_empty() => &t.obstacles,
            _ => &self.obstacles,
        };
        self.damage.check(
            &mut self.state,
            &self.airframe,
            &self.layout,
            obstacles,
            t_now,
            water.map_or(ground, |w| w.max(ground)),
        );
        // 조립 기체: 변속기·모터 발열, 배터리 전압 강하
        if let Some(cfg) = &self.airframe.electrical {
            crate::electrical::step(
                &mut self.elec,
                cfg,
                &mut self.state,
                &mut self.damage,
                self.layout.len(),
                crate::airframe::rpm_to_rad(self.airframe.rotors.max_rpm),
                self.controller.armed,
                t_now,
                DT,
            );
        }
        // 시가지 건물(상자): 로터(가장 먼 모터 + 프로펠러 반지름)가 닿으면 추락.
        // 옥상 위(스키드가 옥상보다 높음)는 지면과 같다: 옥상에 앉고 뜨는 것은 충돌이 아니다
        if (!self.boxes.is_empty() || !self.prisms.is_empty())
            && !self.state.crashed
            && !self.state.on_ground
        {
            let skid = self.state.position.z - self.airframe.skid_height_m;
            let reach = self
                .layout
                .iter()
                .map(|m| m.x.hypot(m.y))
                .fold(0.0, f64::max)
                + self.airframe.rotors.prop_diameter_m * 0.5;
            let p = self.state.position;
            if self
                .boxes
                .iter()
                .any(|b| skid < b[4] - 0.05 && crate::recon::box_distance(p, b) < reach)
                || self.prisms.iter().any(|b| {
                    skid < b.h - 0.05 && b.bbox_dist(p.x, p.y) < reach && b.distance(p) < reach
                })
            {
                self.damage.hit_building(&mut self.state, t_now);
            }
        }
        // 공중에 뜬 구조물(교량 바닥판·거더)·케이블: 로터가 닿으면 추락
        if (!self.slabs.is_empty() || !self.cables.is_empty())
            && !self.state.crashed
            && !self.state.on_ground
        {
            let reach = self
                .layout
                .iter()
                .map(|m| m.x.hypot(m.y))
                .fold(0.0, f64::max)
                + self.airframe.rotors.prop_diameter_m * 0.5;
            let p = self.state.position;
            if self
                .slabs
                .iter()
                .any(|b| crate::inspect::slab_distance(p, b) < reach)
                || self
                    .cables
                    .iter()
                    .any(|c| crate::inspect::cable_distance(p, c) < reach)
            {
                self.damage.hit_building(&mut self.state, t_now);
            }
        }
        // 내려앉은 자리에 물이 차오르면(밀물) 기체가 잠겨 추락
        if let Some(w) = water {
            if self.state.on_ground && !self.state.crashed && w > ground + 0.05 {
                self.damage.submerge(&mut self.state, t_now);
            }
        }
        // 살포: 약액을 뿌리고 그만큼 기체가 가벼워진다
        if let Some(sp) = self.spray.as_mut() {
            let skid = self.state.position.z - self.airframe.skid_height_m;
            sp.step(
                self.state.position,
                self.state.velocity,
                self.state.heading_rad(),
                self.state.on_ground,
                self.controller.armed,
                skid,
                self.wind.velocity(),
                DT,
            );
            self.airframe.mass_kg = sp.mass_kg();
            // 전선: 로터(가장 먼 모터 + 프로펠러 반지름)가 닿으면 걸려 추락
            if !sp.map.wires.is_empty() && !self.state.crashed && !self.state.on_ground {
                let reach = self
                    .layout
                    .iter()
                    .map(|m| m.x.hypot(m.y))
                    .fold(0.0, f64::max)
                    + self.airframe.rotors.prop_diameter_m * 0.5;
                if sp.wire_distance(self.state.position) < reach {
                    self.damage.wire_strike(&mut self.state, t_now);
                }
            }
            // 배터리: 시동이 걸려 있으면 추력만큼(정찰과 같은 모델), 꺼져 있으면 전자 장비만
            if sp.cfg.battery_wh.is_some() {
                let p = if self.controller.armed {
                    let kt = self.airframe.k_thrust();
                    let n = self.layout.len();
                    let thrusts: Vec<f64> =
                        self.state.motor_w[..n].iter().map(|w| kt * w * w).collect();
                    crate::recon::power_w(
                        &thrusts,
                        self.airframe.rotors.prop_diameter_m,
                        sp.cfg.electronics_w,
                    )
                } else {
                    sp.cfg.electronics_w * 0.2
                };
                sp.drain(p, !self.state.on_ground, DT);
                if sp.battery_pct() == Some(0.0) && !self.state.on_ground && !self.state.crashed {
                    self.damage.battery_out(&mut self.state, t_now);
                }
            }
        }
        // FPV: 게이트 통과·랩 시간, 배터리(추력 전력 + 영상·비행제어기). 다 쓰면 모터가 멈춘다
        if let Some(run) = self.fpv.as_mut() {
            if self.state.crashed {
                // 추락: 랩 시간을 멈춘다(리셋하면 다시 처음부터)
                run.stopped.get_or_insert(self.tick as f64 * DT);
            } else {
                run.step(self.tick as f64 * DT, self.state.position);
            }
            let kt = self.airframe.k_thrust();
            let n = self.layout.len();
            let thrusts: Vec<f64> = self.state.motor_w[..n].iter().map(|w| kt * w * w).collect();
            let p = if self.controller.armed {
                crate::recon::power_w(
                    &thrusts,
                    self.airframe.rotors.prop_diameter_m,
                    crate::fpv::FPV_ELECTRONICS_W,
                )
            } else {
                crate::fpv::FPV_ELECTRONICS_W
            };
            run.battery.drain(p, DT);
            if run.battery.soc() <= 0.0 && !self.state.on_ground && !self.state.crashed {
                self.damage
                    .battery_out(&mut self.state, self.tick as f64 * DT);
            }
        }
        // 수색: 카메라 시야로 본 칸·대상, 배터리(추력 전력 + 짐벌·열화상·영상). 다 쓰면 모터가 멈춘다
        if let Some(run) = self.search.as_mut() {
            run.step_at(
                self.terrain_t0 + self.tick as f64 * DT,
                self.state.position,
                self.state.heading_rad(),
                !self.state.on_ground,
            );
            let p = if self.controller.armed {
                let kt = self.airframe.k_thrust();
                let n = self.layout.len();
                let thrusts: Vec<f64> =
                    self.state.motor_w[..n].iter().map(|w| kt * w * w).collect();
                crate::recon::power_w(
                    &thrusts,
                    self.airframe.rotors.prop_diameter_m,
                    run.map.electronics_w,
                )
            } else {
                // 시동 전: 비행제어기·영상만 켜진 대기 전력(짐벌·열화상은 꺼 둔다)
                run.map.electronics_w * 0.2
            };
            run.drain(p, !self.state.on_ground, DT);
            if run.battery_pct() <= 0.0 && !self.state.on_ground && !self.state.crashed {
                self.damage
                    .battery_out(&mut self.state, self.tick as f64 * DT);
            }
        }
        // 정찰: 추력으로 배터리 소모, 경로점·관심 지점 관찰
        if let (Some(run), true) = (self.recon.as_mut(), self.orbit.is_some()) {
            run.orbit_s += DT;
        }
        if let Some(run) = self.recon.as_mut() {
            let kt = self.airframe.k_thrust();
            let n = self.layout.len();
            let thrusts: Vec<f64> = self.state.motor_w[..n].iter().map(|w| kt * w * w).collect();
            let p = crate::recon::power_w(
                &thrusts,
                self.airframe.rotors.prop_diameter_m,
                run.map.electronics_w,
            );
            let skid = self.state.position.z - self.airframe.skid_height_m;
            run.step(
                self.tick as f64 * DT,
                self.state.position,
                skid,
                self.state.heading_rad(),
                !self.state.on_ground,
                self.state.crashed,
                // 시동 전에도 비행제어기·짐벌·영상 송신은 켜져 있다
                if self.controller.armed {
                    p
                } else {
                    run.map.electronics_w
                },
                DT,
            );
        }
        // 시설물 점검: 추력으로 배터리 소모, 이격 거리·GPS 음영
        if let Some(run) = self.inspect.as_mut() {
            run.wind_zone = self.wind_zone as u8;
            run.wind_speed = self.wind_here.length();
            let kt = self.airframe.k_thrust();
            let n = self.layout.len();
            let thrusts: Vec<f64> = self.state.motor_w[..n].iter().map(|w| kt * w * w).collect();
            let p = if self.controller.armed {
                crate::recon::power_w(
                    &thrusts,
                    self.airframe.rotors.prop_diameter_m,
                    run.map.electronics_w,
                )
            } else {
                run.map.electronics_w
            };
            run.step(
                self.state.position,
                !self.state.on_ground,
                self.state.crashed,
                p,
                DT,
            );
        }
        // 홈 지점: 시동할 때마다 새로 기록(그때 GPS가 없으면 처음 잡힐 때)
        if self.controller.armed && !was_armed {
            self.home = None;
        }
        if self.controller.armed && self.home.is_none() && self.gps.has_fix() {
            self.home = Some(self.gps.pos);
        }
        self.tick += 1;
    }

    pub fn step_n(&mut self, n: u32) {
        for _ in 0..n {
            self.step();
        }
    }

    pub fn time_s(&self) -> f64 {
        self.tick as f64 * DT
    }

    /// 스키드 기준 고도(m). 실기시험 기준고도(3~5m)는 이 값으로 판정한다.
    pub fn skid_altitude_m(&self) -> f64 {
        self.state.position.z - self.airframe.skid_height_m
    }

    /// 지형 시각(s): 밀물 수면·걷는 사람 위치에 쓰고, 리셋해도 이어진다
    pub fn terrain_time(&self) -> f64 {
        self.terrain_t0 + self.tick as f64 * DT
    }

    /// 지면 높이(지형이 없으면 0). 시가지 건물 위면 옥상 높이(옥상에서 이착륙)
    pub fn ground_height(&self, x: f64, y: f64) -> f64 {
        let g = self.terrain.as_ref().map_or(0.0, |t| t.height(x, y));
        let g = self
            .boxes
            .iter()
            .filter(|b| (x - b[0]).abs() <= b[2] / 2.0 && (y - b[1]).abs() <= b[3] / 2.0)
            .fold(g, |h, b| h.max(b[4]));
        self.prisms
            .iter()
            .filter(|b| b.contains(x, y))
            .fold(g, |h, b| h.max(b.h))
    }

    /// 지면(물 위면 수면) 위 스키드 높이
    pub fn agl_m(&self) -> f64 {
        let (x, y) = (self.state.position.x, self.state.position.y);
        let t = self.terrain_time();
        let surface = self
            .terrain
            .as_ref()
            .and_then(|tr| tr.water_at(x, y, t))
            .unwrap_or_else(|| self.ground_height(x, y));
        self.skid_altitude_m() - surface
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::airframe::test_airframe;

    /// 시동을 건 채 이착륙장에 있는 기체
    fn sim() -> Sim {
        let mut s = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
        s.gps.warm_start();
        assert!(s.arm(true));
        s
    }

    /// 방제기: 비행제어기가 하강 속도를 묶어(2m/s, 유도 속도 약 8m/s의 1/4) 스로틀을 끝까지 내려도 와류 고리 상태에
    /// 들어가지 않는다(GPS·자세모드 모두)
    #[test]
    fn flight_controller_descent_limit_keeps_agri_drone_out_of_vrs() {
        for gps in [true, false] {
            let mut s = sim();
            s.mode = if gps {
                FlightMode::Gps
            } else {
                FlightMode::Atti
            };
            s.set_sticks(Sticks {
                throttle: 1.0,
                ..Default::default()
            });
            while s.skid_altitude_m() < 40.0 {
                s.step();
            }
            s.set_sticks(Sticks {
                throttle: -1.0,
                ..Default::default()
            });
            let mut worst = 0.0_f64;
            while s.skid_altitude_m() > 5.0 {
                s.step();
                worst = worst.max(s.state.vrs);
            }
            assert!(worst < 0.01, "GPS {gps}: 최대 하강에서도 VRS {worst:.3}");
        }
    }

    #[test]
    fn throttle_alone_does_not_start_motors() {
        let mut s = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
        s.set_sticks(Sticks {
            throttle: 1.0,
            ..Default::default()
        });
        s.step_n(2000);
        assert!(
            !s.controller.armed && s.state.on_ground,
            "시동 없이 스로틀만 올리면 뜨지 않는다"
        );
    }

    #[test]
    fn csc_arms_and_disarms_on_ground() {
        use crate::controller::{CSC_HOLD_S, CSC_STICKS};
        let mut s = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
        // 짧게 하면 안 걸린다
        s.set_sticks(CSC_STICKS);
        s.step_n((CSC_HOLD_S * 1000.0) as u32 - 100);
        assert!(!s.controller.armed);
        s.step_n(200);
        assert!(s.controller.armed, "CSC 0.5초 유지 → 시동");
        // 계속 누르고 있어도 다시 꺼지지 않는다(한 번 놓아야 함)
        s.step_n(3000);
        assert!(s.controller.armed);
        assert!(s.state.motor_w[0] > 50.0, "공회전");
        // 놓았다가 다시 CSC → 정지
        s.set_sticks(Sticks::default());
        s.step_n(200);
        s.set_sticks(CSC_STICKS);
        s.step_n(700);
        assert!(!s.controller.armed, "CSC 다시 → 정지");
    }

    #[test]
    fn throttle_down_two_seconds_disarms_and_idle_timeout() {
        use crate::controller::{DISARM_HOLD_S, IDLE_TIMEOUT_S};
        let mut s = sim();
        // 시동 뒤 스로틀을 가운데로 한 번 올렸다가(키보드·스프링 스틱) 끝까지 내리고 2초
        s.step_n(100);
        s.set_sticks(Sticks {
            throttle: -1.0,
            ..Default::default()
        });
        s.step_n((DISARM_HOLD_S * 1000.0) as u32 - 200);
        assert!(s.controller.armed);
        s.step_n(400);
        assert!(!s.controller.armed, "스로틀 끝까지 내리고 2초 → 정지");
        // 시동 후 이륙하지 않으면 자동 정지
        let mut s = sim();
        s.step_n((IDLE_TIMEOUT_S * 1000.0) as u32 + 100);
        assert!(!s.controller.armed, "이륙 없이 15초 → 자동 정지");
    }

    /// 실제 조종기: 스로틀은 놓아도 아래 끝에 머문다. CSC로 시동을 걸고 스로틀을 아래 끝에 둔 채면 2초 만에 꺼지지 않고,
    /// 이륙하지 않으면 15초 뒤에 꺼진다. 날았다가 내려앉아 끝까지 내리고 2초면 꺼진다
    #[test]
    fn throttle_resting_low_after_csc_does_not_disarm() {
        use crate::controller::{CSC_STICKS, DISARM_HOLD_S, IDLE_TIMEOUT_S};
        let mut s = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
        s.set_sticks(CSC_STICKS);
        s.step_n(700);
        assert!(s.controller.armed);
        // CSC를 풀어도 스로틀은 아래 끝 그대로
        s.set_sticks(Sticks {
            throttle: -1.0,
            ..Default::default()
        });
        s.step_n((DISARM_HOLD_S * 1000.0) as u32 * 3);
        assert!(
            s.controller.armed,
            "시동 직후 스로틀이 아래 끝에 있어도 2초 만에 꺼지지 않음"
        );
        s.step_n((IDLE_TIMEOUT_S * 1000.0) as u32);
        assert!(!s.controller.armed, "이륙 없이 15초 → 자동 정지");
        // 다시 시동 → 이륙 → 내려앉아 끝까지 내리고 2초 → 정지
        s.set_sticks(CSC_STICKS);
        s.step_n(700);
        assert!(s.controller.armed);
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2000);
        assert!(!s.state.on_ground, "이륙");
        s.set_sticks(Sticks {
            throttle: -1.0,
            ..Default::default()
        });
        let mut t = 0;
        while !s.state.on_ground && t < 30_000 {
            s.step_n(100);
            t += 100;
        }
        assert!(s.state.on_ground, "내려앉음");
        s.step_n((DISARM_HOLD_S * 1000.0) as u32 + 400);
        assert!(
            !s.controller.armed,
            "날았다 내려앉아 끝까지 내리고 2초 → 정지"
        );
    }

    #[test]
    fn arm_command_only_on_ground() {
        let mut s = sim();
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2000);
        assert!(!s.state.on_ground);
        assert!(!s.arm(false), "공중에서는 시동을 끌 수 없다");
        assert!(s.controller.armed);
    }

    #[test]
    fn stays_on_ground_without_throttle() {
        let mut s = sim();
        s.step_n(2000);
        assert!(s.state.on_ground);
        assert!(s.skid_altitude_m().abs() < 1e-9);
    }

    #[test]
    fn climbs_then_holds_altitude() {
        let mut s = sim();
        s.set_sticks(Sticks {
            throttle: 0.5,
            ..Default::default()
        });
        s.step_n(3000);
        let alt = s.skid_altitude_m();
        assert!(alt > 2.0, "3초간 상승해야 함: {alt}");
        s.set_sticks(Sticks::default());
        s.step_n(2000);
        let a1 = s.skid_altitude_m();
        s.step_n(5000);
        let a2 = s.skid_altitude_m();
        assert!(
            (a2 - a1).abs() < 0.1,
            "중립 스로틀에서 고도 유지: {a1} → {a2}"
        );
    }

    #[test]
    fn pitch_forward_moves_toward_e() {
        let mut s = sim();
        // 스틱 방향만 보는 시험: 기체 수평 오차(자세모드에서 천천히 흐름)는 뺀다
        s.controller.level_bias = DVec2::ZERO;
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2500);
        let y0 = s.state.position.y;
        s.set_sticks(Sticks {
            pitch: 0.4,
            ..Default::default()
        });
        s.step_n(3000);
        assert!(
            s.state.position.y > y0 + 3.0,
            "전진: {} → {}",
            y0,
            s.state.position.y
        );
        assert!(
            s.state.position.x.abs() < 0.5,
            "좌우 쏠림 없음: {}",
            s.state.position.x
        );
    }

    #[test]
    fn rudder_right_turns_clockwise() {
        let mut s = sim();
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2500);
        s.set_sticks(Sticks {
            yaw: 1.0,
            ..Default::default()
        });
        s.step_n(1000);
        let moving = s.state.heading_rad().to_degrees();
        assert!(moving > 30.0, "러더 오른쪽 = 시계 방향: {moving}");
        // 러더를 놓으면 목표 방위(최대 각속도 90도/s × 1초 = 90도)에 수렴
        s.set_sticks(Sticks::default());
        s.step_n(3000);
        let h = s.state.heading_rad().to_degrees();
        assert!((h - 90.0).abs() < 3.0, "1초 러더 후 약 90도에서 정지: {h}");
    }

    #[test]
    fn gps_mode_stops_when_sticks_released() {
        let mut s = sim();
        s.mode = FlightMode::Gps;
        s.set_sticks(Sticks {
            throttle: 0.6,
            ..Default::default()
        });
        s.step_n(2500);
        s.set_sticks(Sticks {
            roll: 1.0,
            ..Default::default()
        });
        s.step_n(3000);
        s.set_sticks(Sticks::default());
        s.step_n(3000);
        let stop = s.state.position.truncate();
        s.step_n(3000);
        assert!(s.state.velocity.truncate().length() < 0.3);
        // 멈춘 자리에서 그대로 유지(되돌아가지 않음). 일반 GPS 오차만큼은 흔들린다.
        assert!((s.state.position.truncate() - stop).length() < 1.0);
    }

    #[test]
    fn gps_mode_needs_fix_cold_start_is_atti() {
        let mut s = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
        s.mode = FlightMode::Gps;
        assert_eq!(
            s.effective_mode(),
            FlightMode::Atti,
            "냉시동 직후 위치 미확정"
        );
        s.step_n(13_000);
        assert_eq!(s.effective_mode(), FlightMode::Gps);
    }

    #[test]
    fn rth_returns_home_and_lands() {
        let mut s = sim();
        s.mode = FlightMode::Gps;
        takeoff(&mut s, 3.0);
        let home = s.home.expect("시동 때 홈 기록");
        assert!((home - DVec2::new(0.0, -7.5)).length() < 2.0);
        // 앞으로 20m 이동
        s.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        s.step_n(4500);
        s.set_sticks(Sticks::default());
        s.step_n(3000);
        assert!(s.state.position.y > 10.0);
        assert!(s.start_rth(DEFAULT_RTH_ALT_M));
        let mut max_alt: f64 = 0.0;
        for _ in 0..90_000 {
            s.step();
            max_alt = max_alt.max(s.skid_altitude_m());
            if s.rth.is_none() {
                break;
            }
        }
        assert!(s.rth.is_none() && !s.rth_aborted, "귀환 완료");
        assert!(
            s.state.on_ground && !s.controller.armed,
            "착륙 후 모터 정지"
        );
        assert!(
            max_alt > DEFAULT_RTH_ALT_M - 0.5,
            "귀환 고도까지 상승: {max_alt}"
        );
        let d = (s.state.position.truncate() - home).length();
        assert!(d < 1.5, "홈에서 {d}m");
    }

    /// 선회: 정한 점 둘레를 같은 반지름으로 돌며 기수를 중심으로 향한다. 러더를 크게 움직이면 끝난다
    #[test]
    fn orbit_circles_the_point_facing_it() {
        // 반지름 8m·20m, 반시계·시계 모두: 반지름 유지, 기수는 중심을 향함
        for (r, sp) in [(8.0, 3.0), (8.0, -3.0), (20.0, 3.0), (20.0, -3.0)] {
            let mut s = sim();
            s.mode = FlightMode::Gps;
            takeoff(&mut s, 3.0);
            s.set_sticks(Sticks::default());
            s.step_n(2000);
            let p0 = s.state.position.truncate();
            let center = [p0.x + r, p0.y];
            assert!(s.start_orbit(center));
            s.orbit.as_mut().unwrap().speed = sp;
            let c = DVec2::from(center);
            let a0 = (p0 - c).y.atan2((p0 - c).x);
            let (mut max_err, mut max_yaw_err): (f64, f64) = (0.0, 0.0);
            for i in 0..30_000 {
                s.step();
                if i > 8000 {
                    let p = s.state.position.truncate();
                    max_err = max_err.max(((p - c).length() - r).abs());
                    let to_c = c - p;
                    let bearing = to_c.x.atan2(to_c.y).to_degrees();
                    max_yaw_err = max_yaw_err.max(
                        crate::course::wrap_deg(bearing - s.state.heading_rad().to_degrees()).abs(),
                    );
                }
            }
            let p = s.state.position.truncate();
            let a1 = (p - c).y.atan2((p - c).x);
            assert!(s.orbit.is_some());
            assert!((a1 - a0).abs() > 0.3, "r{r} v{sp}: 돌았다 {a0} → {a1}");
            assert!(
                max_err < 2.5,
                "r{r} v{sp}: 반지름 유지 최대 {max_err}m 어긋남"
            );
            assert!(
                max_yaw_err < 10.0,
                "r{r} v{sp}: 기수가 중심을 향함 최대 {max_yaw_err}°"
            );
            s.set_sticks(Sticks {
                yaw: 1.0,
                ..Default::default()
            });
            s.step();
            assert!(s.orbit.is_none(), "러더를 크게 움직이면 선회 끝");
        }
    }

    #[test]
    fn gps_loss_falls_back_to_atti_and_aborts_rth() {
        let mut s = sim();
        s.mode = FlightMode::Gps;
        takeoff(&mut s, 3.0);
        assert!(s.start_rth(DEFAULT_RTH_ALT_M));
        s.step_n(500);
        s.gps.signal = false;
        s.step_n(300);
        assert!(s.rth.is_none() && s.rth_aborted);
        assert_eq!(s.effective_mode(), FlightMode::Atti);
        assert!(!s.state.on_ground, "자세모드로 계속 떠 있음");
    }

    fn takeoff(s: &mut Sim, alt: f64) {
        s.set_sticks(Sticks {
            throttle: 0.7,
            ..Default::default()
        });
        while s.skid_altitude_m() < alt {
            s.step();
        }
        s.set_sticks(Sticks::default());
        s.step_n(3000);
    }

    /// 자세모드는 바람이 없어도 기체 수평 오차(트림)로 천천히 흐른다(실기체처럼, 조종자가 계속 바로잡아야 함).
    /// GPS 모드는 수평 오차를 항법 필터가 없애므로 흐르지 않는다
    #[test]
    fn atti_drifts_slowly_without_wind_gps_does_not() {
        let drift = |mode: FlightMode| {
            let mut s = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
            s.gps.warm_start();
            s.mode = mode;
            assert!(s.arm(true));
            takeoff(&mut s, 3.0);
            let p = s.state.position;
            s.step_n(10_000);
            (
                (s.state.position - p).truncate().length(),
                s.state.velocity.truncate().length(),
            )
        };
        let (d, v) = drift(FlightMode::Atti);
        assert!(d > 1.0 && d < 8.0, "자세모드 10초에 {d:.2}m");
        assert!(v > 0.15 && v < 1.0, "자세모드 흐르는 빠르기 {v:.2}m/s");
        let (d, _) = drift(FlightMode::Gps);
        assert!(d < 1.0, "GPS 10초에 {d:.2}m");
    }

    /// GPS 모드 정지비행은 거의 제자리: GPS 위치 오차가 천천히 바뀌어(몇 분 척도) 30초 동안 0.5m 안에 머문다
    #[test]
    fn gps_hover_stays_put() {
        for seed in [1, 7, 42] {
            let mut s = Sim::new(test_airframe(), [0.0, -7.5], 0.0);
            s.gps.set_config(crate::gps::GpsConfig {
                seed,
                ..s.gps.config
            });
            s.gps.warm_start();
            s.mode = FlightMode::Gps;
            assert!(s.arm(true));
            takeoff(&mut s, 3.0);
            s.step_n(5000);
            let p = s.state.position;
            let mut worst: f64 = 0.0;
            for _ in 0..30 {
                s.step_n(1000);
                worst = worst.max((s.state.position - p).truncate().length());
            }
            assert!(worst < 0.5, "seed {seed}: 30초에 {worst:.2}m 흐름");
        }
    }

    #[test]
    fn rooftop_pad_takeoff_and_rth_land_on_roof() {
        // 20m 옥상(경찰서)에서 뜨고, 옆 40m 건물을 넘어 갔다가 귀환해 옥상에 내려앉는다
        let mut s = Sim::new(test_airframe(), [0.0, 0.0], 0.0);
        s.boxes = vec![[0.0, 0.0, 20.0, 14.0, 20.0], [0.0, 30.0, 16.0, 12.0, 40.0]];
        s.gps.warm_start();
        s.step_n(10);
        assert!((s.agl_m()).abs() < 0.05, "옥상 위에 앉음: {}", s.agl_m());
        assert!(s.skid_altitude_m() > 19.9);
        s.mode = FlightMode::Gps;
        assert!(s.arm(true));
        takeoff(&mut s, 46.0);
        assert!(!s.state.crashed, "옥상에서 뜰 때 건물에 부딪히지 않음");
        s.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        while s.state.position.y < 45.0 {
            s.step();
        }
        s.set_sticks(Sticks::default());
        s.step_n(3000);
        assert!(!s.state.crashed);
        assert!(
            s.rth_floor_m() >= 50.0,
            "귀환 고도는 길 위 40m 건물 + 10m: {}",
            s.rth_floor_m()
        );
        assert!(s.start_rth(DEFAULT_RTH_ALT_M));
        for _ in 0..200_000 {
            s.step();
            if s.rth.is_none() {
                break;
            }
        }
        assert!(!s.state.crashed, "귀환 중 충돌 없음");
        assert!(
            s.state.on_ground && !s.controller.armed,
            "옥상에 착륙해 모터 정지"
        );
        assert!(
            s.skid_altitude_m() > 19.5,
            "옥상 높이에 앉음: {}",
            s.skid_altitude_m()
        );
    }

    /// 다각형 건물(45° 돌린 직사각형): 옥상에 앉고, 윤곽 안으로 날아들면 추락. 둘레 사각형 모서리(빈 땅)는 지나간다
    #[test]
    fn rotated_footprint_roof_and_collision() {
        use crate::footprint::{Footprint, Prism};
        let r = std::f64::consts::FRAC_1_SQRT_2;
        let rot = |x: f64, y: f64| [x * r - y * r, x * r + y * r];
        let diamond = |cx: f64, cy: f64, h: f64| {
            let pts = [[-20.0, -6.0], [20.0, -6.0], [20.0, 6.0], [-20.0, 6.0]]
                .iter()
                .map(|p| {
                    let q = rot(p[0], p[1]);
                    [cx + q[0], cy + q[1]]
                })
                .collect();
            Prism::from(&Footprint { pts, h })
        };
        let mut s = Sim::new(test_airframe(), [0.0, 0.0], 0.0);
        s.prisms = vec![diamond(0.0, 0.0, 15.0)];
        s.gps.warm_start();
        s.step_n(10);
        assert!(
            s.skid_altitude_m() > 14.9,
            "옥상 위: {}",
            s.skid_altitude_m()
        );
        // 둘레 사각형 모서리(축 상자라면 건물 안)는 빈 땅
        assert_eq!(s.ground_height(16.0, -16.0), 0.0);
        assert_eq!(s.ground_height(5.0, 5.0), 15.0);
        // 옥상보다 낮게 남쪽에서 북쪽으로 날아 건물 윤곽에 부딪힌다
        let mut s = Sim::new(test_airframe(), [0.0, -40.0], 0.0);
        s.prisms = vec![diamond(0.0, 0.0, 30.0)];
        s.mode = FlightMode::Gps;
        s.gps.warm_start();
        s.step_n(10);
        assert!(s.arm(true));
        takeoff(&mut s, 8.0);
        assert!(!s.state.crashed);
        s.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        for _ in 0..20_000 {
            s.step();
            if s.state.crashed {
                break;
            }
        }
        assert!(s.state.crashed, "건물 벽에 부딪힘");
        assert!(
            s.state.position.y < -5.0,
            "벽(윤곽) 앞에서: {}",
            s.state.position.y
        );
        assert!(s.rth_floor_m() >= 0.0);
    }

    #[test]
    fn hover_rpm_and_tilt_response_are_realistic() {
        let mut s = sim();
        takeoff(&mut s, 4.0);
        let rpm = crate::airframe::rad_to_rpm(s.state.motor_w[0]);
        // 23인치 프로펠러·약 4.2kg/로터(E610급 만재)의 정지비행 회전수
        assert!(rpm > 3400.0 && rpm < 4300.0, "호버 회전수 {rpm}");
        // 엘리베이터 끝까지: 0.5초 안에 목표 기울기(25도)의 90%에 도달, 크게 넘치지 않음
        s.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        let mut t90 = None;
        let mut peak: f64 = 0.0;
        for i in 0..1500 {
            s.step();
            let tilt = s.state.tilt_rad().to_degrees();
            peak = peak.max(tilt);
            if t90.is_none() && tilt > 22.5 {
                t90 = Some(i as f64 * DT);
            }
        }
        let t90 = t90.expect("기울기 도달");
        assert!(t90 > 0.15 && t90 < 0.5, "기울기 도달 시간 {t90}s");
        assert!(peak < 28.0, "오버슈트 {peak}도");
    }

    #[test]
    fn atti_top_speed_is_realistic() {
        let mut s = sim();
        takeoff(&mut s, 4.0);
        s.set_sticks(Sticks {
            pitch: 1.0,
            ..Default::default()
        });
        s.step_n(12_000);
        let v = s.state.velocity.truncate().length();
        assert!(v > 8.0 && v < 13.0, "자세모드 최고 속도 {v} m/s");
        assert!(
            (s.skid_altitude_m() - 4.0).abs() < 1.0,
            "고속에서도 고도 유지: {}",
            s.skid_altitude_m()
        );
    }

    #[test]
    fn atti_drifts_with_wind_gps_holds() {
        let wind = WindConfig {
            speed_mps: 4.0,
            from_deg: 90.0,
            ..Default::default()
        };
        // 자세모드: 오른쪽에서 부는 바람에 왼쪽으로 밀린다
        let mut s = sim();
        s.set_wind(wind);
        takeoff(&mut s, 4.0);
        let x0 = s.state.position.x;
        s.step_n(8000);
        assert!(
            s.state.position.x < x0 - 5.0,
            "자세모드 바람 표류: {} → {}",
            x0,
            s.state.position.x
        );
        // GPS: 같은 바람에서 1m 이내로 버틴다
        let mut s = sim();
        s.mode = FlightMode::Gps;
        s.set_wind(wind);
        takeoff(&mut s, 4.0);
        s.step_n(5000);
        let p0 = s.state.position.truncate();
        s.step_n(10_000);
        let d = (s.state.position.truncate() - p0).length();
        assert!(d < 1.0, "GPS 위치 유지 오차 {d} m");
        assert!(
            s.state.tilt_rad().to_degrees() > 2.0,
            "바람을 버티려면 기울어야 함"
        );
    }

    #[test]
    fn structure_wind_speeds_up_at_corner_and_calms_in_wake() {
        // 서쪽에서 동쪽(+x)으로 6m/s. 출발점(0, -7.5) 바로 북쪽에 높은 건물
        let wind = WindConfig {
            speed_mps: 6.0,
            from_deg: 270.0,
            gust_mps: 0.8,
            ..Default::default()
        };
        // 모서리 띠: 건물 옆면 바로 바깥(가로 1.5m)
        let mut s = sim();
        s.mode = FlightMode::Gps;
        s.set_wind(wind);
        s.wind_structures = vec![[0.0, 0.0, 20.0, 12.0, 0.0, 40.0]];
        takeoff(&mut s, 4.0);
        s.step_n(3000);
        assert_eq!(s.wind_zone, crate::structwind::WindZone::Corner);
        assert!(s.wind_here.x > 6.0 * 1.2, "모서리 가속 {:?}", s.wind_here);
        // GPS로 버티지만 더 세게 기울어야 한다
        let p0 = s.state.position.truncate();
        let mut worst = 0.0f64;
        for _ in 0..10 {
            s.step_n(1000);
            worst = worst.max((s.state.position.truncate() - p0).length());
        }
        assert!(worst < 2.0, "모서리에서도 GPS로 2m 안에 버팀 {worst}");
        // 바람 그늘: 건물 뒤(동쪽)는 평균 바람이 약하고 가로로 흔든다
        let mut s = sim();
        s.mode = FlightMode::Gps;
        s.set_wind(wind);
        s.wind_structures = vec![[-15.0, -7.5, 10.0, 10.0, 0.0, 30.0]];
        takeoff(&mut s, 4.0);
        let mut ys = Vec::new();
        let mut xs = 0.0;
        for _ in 0..40 {
            s.step_n(250);
            assert_eq!(s.wind_zone, crate::structwind::WindZone::Wake);
            ys.push(s.wind_here.y);
            xs += s.wind_here.x / 40.0;
        }
        assert!(xs < 4.0, "그늘은 평균 바람이 약함 {xs}");
        let spread = ys.iter().cloned().fold(f64::MIN, f64::max)
            - ys.iter().cloned().fold(f64::MAX, f64::min);
        assert!(spread > 1.0, "소용돌이로 가로 바람이 흔들림 {spread}");
    }

    #[test]
    fn lands_and_disarms() {
        let mut s = sim();
        takeoff(&mut s, 3.0);
        s.set_sticks(Sticks {
            throttle: -1.0,
            ..Default::default()
        });
        s.step_n(8000);
        assert!(s.state.on_ground);
        s.set_sticks(Sticks::default());
        s.step_n(3000);
        assert!(!s.controller.armed, "착지 후 모터 정지");
        assert!(s.state.motor_w[0] < 50.0);
    }

    #[test]
    fn deterministic() {
        let run = || {
            let mut s = sim();
            s.set_sticks(Sticks {
                throttle: 0.7,
                pitch: 0.3,
                roll: -0.2,
                yaw: 0.4,
            });
            s.set_wind(WindConfig {
                speed_mps: 3.0,
                gust_mps: 1.0,
                ..Default::default()
            });
            s.step_n(5000);
            s.state.position
        };
        assert_eq!(run(), run());
    }
}

#[cfg(test)]
mod tune {
    use super::*;
    use crate::airframe::test_airframe;

    #[test]
    #[ignore]
    fn print_tilt_response() {
        for (ap, rp, ri) in [
            (6.0, 12.0, 4.0),
            (4.5, 12.0, 2.0),
            (4.0, 15.0, 2.0),
            (5.0, 18.0, 3.0),
            (3.5, 18.0, 2.0),
            (4.0, 20.0, 0.5),
        ] {
            let mut a = test_airframe();
            a.gains.angle_p = ap;
            a.gains.rate_p = rp;
            a.gains.rate_i = ri;
            let mut s = Sim::new(a, [0.0, 0.0], 0.0);
            s.set_sticks(Sticks {
                throttle: 0.7,
                ..Default::default()
            });
            while s.skid_altitude_m() < 4.0 {
                s.step();
            }
            s.set_sticks(Sticks::default());
            s.step_n(3000);
            s.set_sticks(Sticks {
                pitch: 1.0,
                ..Default::default()
            });
            let (mut t90, mut peak) = (f64::NAN, 0.0f64);
            for i in 0..1500 {
                s.step();
                let t = s.state.tilt_rad().to_degrees();
                peak = peak.max(t);
                if t90.is_nan() && t > 22.5 {
                    t90 = i as f64 * DT;
                }
            }
            let tilt_end = s.state.tilt_rad().to_degrees();
            s.set_sticks(Sticks::default());
            let mut settle = f64::NAN;
            for i in 0..3000 {
                s.step();
                if settle.is_nan() && s.state.tilt_rad().to_degrees() < 2.0 + 0.0 && i > 50 {
                    settle = i as f64 * DT;
                }
            }
            println!("ap={ap} rp={rp} ri={ri}: t90={t90:.3} peak={peak:.1} end={tilt_end:.1} level_after_release={settle:.2}s");
        }
    }
}
