//! FPV 비행 코스: 게이트(문) 통과 판정과 랩 타임.
//!
//! 게이트는 세운 사각 문이다. 기체 중심이 정해진 방향(`heading_deg`, 0 = +y 전방, 오른쪽 +)으로 문 면을 지나가고,
//! 지나간 점이 문 안(가로 `width`, 세로 `height`)이면 통과다. 게이트는 순서대로 지나야 하고(다음 게이트만 센다),
//! 0번 게이트가 출발·결승선이다: 처음 지나면 랩 시계가 시작되고, 모든 게이트를 지난 뒤 0번을 다시 지나면 한 랩이다.
//! 게이트 기둥 두 개는 충돌 장애물(`damage::Obstacle`)로 쓴다.

use crate::damage::{Obstacle, ObstacleKind};
use glam::DVec3;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Gate {
    /// 문 가운데(m, ENU): x, y, 지면에서 문 가운데까지 높이
    pub center: [f64; 3],
    /// 지나가는 방향(도, 0 = +y, 오른쪽 +)
    pub heading_deg: f64,
    pub width: f64,
    pub height: f64,
}

impl Gate {
    fn normal(&self) -> DVec3 {
        let h = self.heading_deg.to_radians();
        DVec3::new(h.sin(), h.cos(), 0.0)
    }
    fn right(&self) -> DVec3 {
        let h = self.heading_deg.to_radians();
        DVec3::new(h.cos(), -h.sin(), 0.0)
    }
    fn c(&self) -> DVec3 {
        DVec3::from(self.center)
    }

    /// `a` → `b`로 움직일 때 이 문을 정방향으로 지났는지
    pub fn crossed(&self, a: DVec3, b: DVec3) -> bool {
        let n = self.normal();
        let d0 = (a - self.c()).dot(n);
        let d1 = (b - self.c()).dot(n);
        if !(d0 < 0.0 && d1 >= 0.0) {
            return false;
        }
        let p = a + (b - a) * (-d0 / (d1 - d0));
        let v = p - self.c();
        v.dot(self.right()).abs() <= self.width / 2.0 && v.z.abs() <= self.height / 2.0
    }

    /// 문 양쪽 기둥(충돌 장애물)
    pub fn posts(&self) -> [Obstacle; 2] {
        let r = self.right() * (self.width / 2.0 + 0.05);
        let top = self.center[2] + self.height / 2.0 + 0.05;
        let post = |s: f64| Obstacle {
            kind: ObstacleKind::Gate,
            base: 0.0,
            x: self.center[0] + r.x * s,
            y: self.center[1] + r.y * s,
            radius: 0.05,
            height: top,
        };
        [post(1.0), post(-1.0)]
    }
}

/// FPV 코스 지도(`maps/fpv-*.json`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpvCourse {
    pub id: String,
    pub title: String,
    /// 조종자 위치, 출발 위치와 기수(도)
    pub pilot: [f64; 2],
    pub start: [f64; 2],
    #[serde(default)]
    pub start_heading_deg: f64,
    pub gates: Vec<Gate>,
    /// 깃발 기둥(슬라럼·장애물): [x, y, 반지름, 높이]
    #[serde(default)]
    pub poles: Vec<[f64; 4]>,
    /// 목표 랩 수
    #[serde(default = "default_laps")]
    pub laps: u32,
    /// 난이도(입문·초급·중급·고급·내 코스)와 설명
    #[serde(default)]
    pub level: String,
    #[serde(default)]
    pub description: String,
}

fn default_laps() -> u32 {
    3
}

impl FpvCourse {
    pub fn from_json(s: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(s)
    }
    pub fn obstacles(&self) -> Vec<Obstacle> {
        let mut v: Vec<Obstacle> = self.gates.iter().flat_map(|g| g.posts()).collect();
        v.extend(self.poles.iter().map(|p| Obstacle {
            kind: ObstacleKind::Flag,
            base: 0.0,
            x: p[0],
            y: p[1],
            radius: p[2],
            height: p[3],
        }));
        v
    }

    /// 레이싱 선 데모: 게이트마다 앞 4m·가운데·뒤 4m를 잇고(기둥은 돌아가며), 그 점들을 매끄러운 곡선(Catmull-Rom)으로
    /// 다듬어 `laps`바퀴를 멈추지 않고 달린다(기수는 진행 방향, 처음에만 가속·끝에만 감속). 끝나면 출발점에 착륙.
    pub fn racing_ops(&self, laps: u32, speed: f64) -> Vec<crate::course::DemoOp> {
        use crate::course::DemoOp;
        let mut ops = vec![DemoOp::Start {
            at: String::new(),
            heading: self.start_heading_deg,
            xy: Some(self.start),
            z: 0.0,
        }];
        let Some(g0) = self.gates.first() else {
            return ops;
        };
        let z_of = |g: &Gate| (g.center[2] - 0.05).max(0.5);
        ops.push(DemoOp::Takeoff {
            alt: z_of(g0),
            label: Some("출발 게이트 높이까지 상승".into()),
        });
        let obstacles = self.obstacles();
        let n = self.gates.len();
        let order: Vec<usize> = (0..laps.max(1))
            .flat_map(|_| 0..n)
            .chain(std::iter::once(0))
            .collect();
        let mut keys: Vec<[f64; 3]> = vec![[self.start[0], self.start[1], z_of(g0)]];
        for &i in &order {
            let g = &self.gates[i];
            let (c, nrm, z) = (g.c(), g.normal(), z_of(g));
            for p in [c - nrm * 5.0, c, c + nrm * 5.0] {
                let to = [p.x, p.y, z];
                let from = *keys.last().unwrap();
                keys.extend(detour(&obstacles, from, to));
                keys.push(to);
            }
        }
        // Catmull-Rom: 점 사이를 6조각으로(게이트 앞·가운데·뒤 점은 그대로 지난다)
        let mut pts = vec![];
        for i in 0..keys.len().saturating_sub(1) {
            let p0 = keys[i.saturating_sub(1)];
            let (p1, p2) = (keys[i], keys[i + 1]);
            let p3 = keys[(i + 2).min(keys.len() - 1)];
            for k in 1..=6 {
                let t = k as f64 / 6.0;
                let (t2, t3) = (t * t, t * t * t);
                let mut q = [0.0; 3];
                for d in 0..3 {
                    q[d] = 0.5
                        * (2.0 * p1[d]
                            + (-p0[d] + p2[d]) * t
                            + (2.0 * p0[d] - 5.0 * p1[d] + 4.0 * p2[d] - p3[d]) * t2
                            + (-p0[d] + 3.0 * p1[d] - 3.0 * p2[d] + p3[d]) * t3);
                }
                pts.push(q);
            }
        }
        ops.push(DemoOp::Route {
            pts,
            speed: Some(speed),
            label: Some(format!(
                "레이싱 선 {}바퀴 — 게이트 사이를 멈추지 않고, 곡선은 미리 돌며",
                laps.max(1)
            )),
            weave: None,
            parts: vec![],
        });
        let last = *keys.last().unwrap();
        for via in detour(&obstacles, last, [self.start[0], self.start[1], last[2]]) {
            ops.push(DemoOp::Fly {
                to: via,
                speed: Some(4.0),
                face: true,
                label: Some("기둥을 피해 돌아가기".into()),
                spray_span: None,
                weave: None,
            });
        }
        ops.push(DemoOp::Fly {
            to: [self.start[0], self.start[1], last[2]],
            speed: Some(4.0),
            face: true,
            label: Some("출발점 상공으로".into()),
            spray_span: None,
            weave: None,
        });
        ops.push(DemoOp::Land {
            label: Some("착륙".into()),
            z: 0.0,
        });
        ops
    }

    /// 코스 전체 데모(수업 데모 동작): 출발 → 이륙 → 게이트마다 앞 3m에서 기수를 맞추고 문을 지나 2m 뒤로
    /// → `laps`바퀴 → 출발 게이트를 지나 출발점에 착륙. 두 점 사이가 기둥에 막히면 옆으로 돌아간다.
    pub fn demo_ops(&self, laps: u32, speed: f64) -> Vec<crate::course::DemoOp> {
        use crate::course::DemoOp;
        let mut ops = vec![DemoOp::Start {
            at: String::new(),
            heading: self.start_heading_deg,
            xy: Some(self.start),
            z: 0.0,
        }];
        let Some(g0) = self.gates.first() else {
            return ops;
        };
        // 스키드 고도 = 문 가운데보다 조금 아래(기체 중심이 문 가운데로)
        let z_of = |g: &Gate| (g.center[2] - 0.05).max(0.5);
        ops.push(DemoOp::Takeoff {
            alt: z_of(g0),
            label: Some("출발 게이트 높이까지 상승".into()),
        });
        let obstacles = self.obstacles();
        let mut pos = [self.start[0], self.start[1], z_of(g0)];
        let fly = |ops: &mut Vec<DemoOp>, pos: &mut [f64; 3], to: [f64; 3], label: String| {
            for via in detour(&obstacles, *pos, to) {
                ops.push(DemoOp::Fly {
                    to: via,
                    speed: Some(speed),
                    face: true,
                    label: Some("기둥을 피해 돌아가기".into()),
                    spray_span: None,
                    weave: None,
                });
            }
            ops.push(DemoOp::Fly {
                to,
                speed: Some(speed),
                face: true,
                label: Some(label),
                spray_span: None,
                weave: None,
            });
            *pos = to;
        };
        let n = self.gates.len();
        let order: Vec<usize> = (0..laps.max(1))
            .flat_map(|_| 0..n)
            .chain(std::iter::once(0))
            .collect();
        for (k, &i) in order.iter().enumerate() {
            let g = &self.gates[i];
            let c = g.c();
            let nrm = g.normal();
            let z = z_of(g);
            let a = c - nrm * 3.0;
            let b = c + nrm * 2.0;
            let name = if i == 0 {
                if k == 0 {
                    "출발 게이트(S)".to_string()
                } else {
                    "출발·결승 게이트(S)".to_string()
                }
            } else {
                format!("{i}번 게이트")
            };
            fly(&mut ops, &mut pos, [a.x, a.y, z], format!("{name} 앞으로"));
            fly(&mut ops, &mut pos, [b.x, b.y, z], format!("{name} 통과"));
        }
        let home = [self.start[0], self.start[1], pos[2]];
        fly(&mut ops, &mut pos, home, "출발점 상공으로".into());
        ops.push(DemoOp::Land {
            label: Some("착륙".into()),
            z: 0.0,
        });
        ops
    }
}

/// a → b 직선이 기둥(깃발 여유 0.9m, 문 기둥 0.45m — 문 가운데로 지나는 선은 막히지 않게)에 막히면 옆으로 돌아가는 경유점(없으면 빈 목록)
pub fn detour(obstacles: &[Obstacle], a: [f64; 3], b: [f64; 3]) -> Vec<[f64; 3]> {
    let clear = |p: [f64; 3], q: [f64; 3]| {
        obstacles.iter().all(|o| {
            let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
            let l2 = dx * dx + dy * dy;
            let t = if l2 < 1e-9 {
                0.0
            } else {
                (((o.x - p[0]) * dx + (o.y - p[1]) * dy) / l2).clamp(0.0, 1.0)
            };
            let (cx, cy) = (p[0] + dx * t, p[1] + dy * t);
            let z = p[2] + (q[2] - p[2]) * t;
            let margin = if o.kind == ObstacleKind::Gate {
                0.45
            } else {
                0.9
            };
            (o.x - cx).hypot(o.y - cy) > o.radius + margin || z > o.height + 0.6
        })
    };
    if clear(a, b) {
        return vec![];
    }
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let l = dx.hypot(dy).max(1e-6);
    let (px, py) = (-dy / l, dx / l);
    let m = [
        (a[0] + b[0]) / 2.0,
        (a[1] + b[1]) / 2.0,
        (a[2] + b[2]) / 2.0,
    ];
    let offsets = [
        2.5, -2.5, 4.0, -4.0, 6.0, -6.0, 9.0, -9.0, 13.0, -13.0, 18.0, -18.0,
    ];
    for off in offsets {
        let v = [m[0] + px * off, m[1] + py * off, m[2]];
        if clear(a, v) && clear(v, b) {
            return vec![v];
        }
    }
    // 긴 줄(깃발 여러 개)이면 두 경유점(1/4·3/4 지점을 옆으로)
    for off in offsets {
        let at = |t: f64| {
            [
                a[0] + (b[0] - a[0]) * t + px * off,
                a[1] + (b[1] - a[1]) * t + py * off,
                a[2] + (b[2] - a[2]) * t,
            ]
        };
        let (v, w) = (at(0.25), at(0.75));
        if clear(a, v) && clear(v, w) && clear(w, b) {
            return vec![v, w];
        }
    }
    // 돌아갈 길이 없으면 곧장(편집기 점검이 막힌 구간을 알려 준다)
    vec![]
}

/// FPV 배터리: 4S 1300mAh 리포(약 19Wh). 추력으로 쓰는 전력만큼 줄고, 전류가 크면 전압이 처진다(내부 저항).
#[derive(Debug, Clone, Serialize)]
pub struct FpvBattery {
    pub wh: f64,
    pub used_wh: f64,
    /// 쓴 용량(mAh), 지금 전류(A), 지금 전압(V, 부하 걸린)
    pub mah: f64,
    pub amps: f64,
    pub volts: f64,
}

/// 셀 수, 팩 내부 저항(Ω), 영상·비행제어기·수신기 전력(W)
pub const FPV_CELLS: f64 = 4.0;
const FPV_R_PACK: f64 = 0.06;
pub const FPV_ELECTRONICS_W: f64 = 8.0;
/// 경고 전압(셀당, 부하): 이 아래면 착륙
pub const FPV_LOW_CELL_V: f64 = 3.5;

impl Default for FpvBattery {
    fn default() -> Self {
        Self {
            wh: 19.2,
            used_wh: 0.0,
            mah: 0.0,
            amps: 0.0,
            volts: FPV_CELLS * 4.2,
        }
    }
}

impl FpvBattery {
    /// 남은 양(0~1)
    pub fn soc(&self) -> f64 {
        (1.0 - self.used_wh / self.wh).clamp(0.0, 1.0)
    }
    /// 쉬고 있을 때 셀 전압: 가득 4.2V, 다 쓰면 3.3V(가운데 대체로 평평)
    pub fn rest_cell_v(&self) -> f64 {
        let s = self.soc();
        3.3 + 0.55 * s + 0.35 * s.powi(3)
    }
    pub fn drain(&mut self, power_w: f64, dt: f64) {
        let voc = FPV_CELLS * self.rest_cell_v();
        self.amps = power_w / voc.max(1.0);
        self.volts = voc - self.amps * FPV_R_PACK;
        self.used_wh += power_w * dt / 3600.0;
        self.mah += self.amps * dt / 3.6;
    }
}

/// 한 번의 코스 비행 기록
#[derive(Debug, Clone, Serialize)]
pub struct FpvRun {
    pub course: FpvCourse,
    /// 배터리(4S 1300mAh)
    pub battery: FpvBattery,
    /// 다음에 지나야 할 게이트
    pub next: usize,
    /// 지금 랩을 시작한 시각(출발 게이트를 지나기 전이면 None)
    pub lap_start: Option<f64>,
    /// 마친 랩 시간(s)
    pub laps: Vec<f64>,
    /// 이번 랩에서 지난 게이트 시각(랩 시작부터, s)
    pub splits: Vec<f64>,
    pub finished: bool,
    /// 추락한 시각: 랩 시간을 여기서 멈춘다(누운 기체로 시간이 흐르지 않게)
    #[serde(skip)]
    pub stopped: Option<f64>,
    #[serde(skip)]
    last: Option<DVec3>,
}

impl FpvRun {
    pub fn new(course: FpvCourse) -> Self {
        Self {
            course,
            next: 0,
            lap_start: None,
            laps: vec![],
            splits: vec![],
            finished: false,
            stopped: None,
            last: None,
            battery: FpvBattery::default(),
        }
    }

    /// 처음부터 다시(기체를 출발점에 놓을 때)
    pub fn restart(&mut self) {
        *self = Self::new(self.course.clone());
    }

    /// 매 스텝: 시각 t(s), 기체 중심 위치. 게이트를 지나면 true
    pub fn step(&mut self, t: f64, pos: DVec3) -> bool {
        let prev = self.last.replace(pos);
        let Some(prev) = prev else { return false };
        if self.finished || self.course.gates.is_empty() {
            return false;
        }
        let g = self.course.gates[self.next];
        if !g.crossed(prev, pos) {
            return false;
        }
        let n = self.course.gates.len();
        match (self.next, self.lap_start) {
            // 출발선(0번)을 처음 지남: 랩 시작
            (0, None) => {
                self.lap_start = Some(t);
                self.splits.clear();
            }
            // 모든 게이트를 지나 출발선으로 돌아옴: 한 랩
            (0, Some(t0)) => {
                self.laps.push(t - t0);
                self.splits.clear();
                if self.laps.len() as u32 >= self.course.laps {
                    self.finished = true;
                    self.lap_start = None;
                } else {
                    self.lap_start = Some(t);
                }
            }
            (_, Some(t0)) => self.splits.push(t - t0),
            (_, None) => {}
        }
        self.next = (self.next + 1) % n;
        true
    }

    pub fn best(&self) -> Option<f64> {
        self.laps.iter().copied().reduce(f64::min)
    }

    /// 화면용 상태: [다음 게이트, 게이트 수, 마친 랩, 목표 랩, 지금 랩 시간(s, 출발 전 -1), 최고 랩(-1), 끝남]
    pub fn state(&self, t: f64) -> [f64; 10] {
        [
            self.next as f64,
            self.course.gates.len() as f64,
            self.laps.len() as f64,
            self.course.laps as f64,
            self.lap_start
                .map_or(-1.0, |t0| self.stopped.unwrap_or(t) - t0),
            self.best().unwrap_or(-1.0),
            if self.finished { 1.0 } else { 0.0 },
            self.battery.volts,
            self.battery.mah,
            self.battery.soc() * 100.0,
        ]
    }
}

#[cfg(test)]
pub fn test_course() -> FpvCourse {
    FpvCourse::from_json(include_str!("../../../maps/fpv-2-basic.json")).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn gate() -> Gate {
        Gate {
            center: [0.0, 10.0, 1.5],
            heading_deg: 0.0,
            width: 2.0,
            height: 2.0,
        }
    }

    #[test]
    fn crossing_inside_forward_only() {
        let g = gate();
        // 문 안을 앞으로
        assert!(g.crossed(DVec3::new(0.3, 9.9, 1.4), DVec3::new(0.3, 10.1, 1.4)));
        // 거꾸로는 안 됨
        assert!(!g.crossed(DVec3::new(0.3, 10.1, 1.4), DVec3::new(0.3, 9.9, 1.4)));
        // 문 옆·위로 지나면 안 됨
        assert!(!g.crossed(DVec3::new(1.5, 9.9, 1.4), DVec3::new(1.5, 10.1, 1.4)));
        assert!(!g.crossed(DVec3::new(0.0, 9.9, 2.7), DVec3::new(0.0, 10.1, 2.7)));
        // 비스듬한 문(오른쪽 90° = +x 방향으로 지나감)
        let side = Gate {
            heading_deg: 90.0,
            ..gate()
        };
        assert!(side.crossed(DVec3::new(-0.1, 10.2, 1.5), DVec3::new(0.1, 10.2, 1.5)));
        // 기둥은 문 양쪽
        let p = g.posts();
        assert!((p[0].x - 1.05).abs() < 1e-9 && (p[1].x + 1.05).abs() < 1e-9);
    }

    fn fpv_sim() -> crate::sim::Sim {
        let a = crate::airframe::AirframeConfig::from_json(include_str!(
            "../../../web/public/airframes/fpv-220mm.json"
        ))
        .unwrap();
        let mut s = crate::sim::Sim::new(a, [0.0, -4.0], 0.0);
        s.gps.warm_start();
        assert!(s.arm(true));
        s
    }

    fn sticks(throttle: f64, pitch: f64) -> crate::input::Sticks {
        crate::input::Sticks {
            throttle,
            pitch,
            ..Default::default()
        }
    }

    /// 제자리 비행 스로틀(스로틀이 곧 추력: 아래 끝 0, 약 1/3 지점에서 무게와 같음)
    fn hover(s: &crate::sim::Sim) -> f64 {
        let a = &s.airframe;
        crate::controller::raw_throttle_for(a, s.layout.len(), a.mass_kg * crate::physics::GRAVITY)
    }

    /// 사람이 스로틀로 상승 속도를 0에 맞추듯(앵글·아크로 모드는 고도 유지가 없다) 잠깐 바로잡는다
    fn settle_vz(s: &mut crate::sim::Sim, steps: usize) {
        let h = hover(s);
        for _ in 0..steps {
            let t = h + (-s.state.velocity.z * 0.2).clamp(-0.15, 0.15);
            s.set_sticks(sticks(t, 0.0));
            s.step();
        }
        s.set_sticks(sticks(h, 0.0));
    }

    /// 스로틀 곡선: 아래 끝 = 추력 0, 위 끝 = 최대. 제자리 비행은 아래쪽 절반(약 1/3 지점)이고, 아래쪽 절반에서도
    /// 추력이 붙는다(가운데를 넘어야 뜨지 않는다). 거꾸로 계산과 맞는다
    #[test]
    fn fpv_throttle_is_zero_at_bottom_and_hovers_low() {
        let s = fpv_sim();
        let a = &s.airframe;
        let n = s.layout.len();
        let w = a.mass_kg * crate::physics::GRAVITY;
        let max = a.rotors.max_thrust_n * n as f64;
        assert!(
            crate::controller::raw_collective(a, n, -1.0) < 1e-9,
            "아래 끝 = 0"
        );
        assert!(
            (crate::controller::raw_collective(a, n, 1.0) - max).abs() < 1e-9,
            "위 끝 = 최대"
        );
        let h = hover(&s);
        assert!(
            h > -0.5 && h < -0.2,
            "제자리 비행 스로틀 {h:.2}(아래쪽 절반)"
        );
        let pct = (h + 1.0) * 50.0;
        assert!(pct > 25.0 && pct < 40.0, "제자리 비행 {pct:.0}%");
        assert!(
            (crate::controller::raw_collective(a, n, h) - w).abs() < 1e-6,
            "거꾸로 계산"
        );
        // 아래쪽 절반에서도 추력이 스로틀을 따라 늘고, 가운데(0)면 무게보다 크다
        assert!(
            crate::controller::raw_collective(a, n, -0.6)
                > crate::controller::raw_collective(a, n, -0.8)
        );
        assert!(crate::controller::raw_collective(a, n, 0.0) > 1.5 * w);
        // 제자리에서 스틱 0.1(전체 폭의 5%)을 올리면 추력은 무게의 30% 안쪽으로 는다(예전 곡선은 46%)
        let d = crate::controller::raw_collective(a, n, h + 0.1) - w;
        assert!(
            d > 0.0 && d < 0.3 * w,
            "제자리 위 0.1 → +{:.0}%",
            100.0 * d / w
        );
    }

    /// 높이 올라 제자리에 선 FPV 기체(앵글 모드)
    fn fpv_at(alt: f64) -> crate::sim::Sim {
        let mut s = fpv_sim();
        s.set_sticks(sticks(0.6, 0.0));
        while s.skid_altitude_m() < alt {
            s.step();
        }
        settle_vz(&mut s, 3000);
        s
    }

    /// 와류 고리 상태: 스로틀을 제자리보다 조금만 낮춰(추력을 쓰면서) 곧장 내려가면 VRS에 들어가 추력이 줄고 기체가 흔들린다.
    /// 앞으로 이동하며 내려가면(깨끗한 공기) 거의 생기지 않는다
    #[test]
    fn vertical_drop_enters_vortex_ring_state_forward_descent_does_not() {
        let descend = |pitch: f64| {
            let mut s = fpv_at(60.0);
            let h = hover(&s);
            s.set_sticks(sticks(h - 0.06, pitch));
            let (mut worst, mut spin, mut vz) = (0.0_f64, 0.0_f64, 0.0_f64);
            while s.skid_altitude_m() > 15.0 && !s.state.crashed {
                s.step();
                worst = worst.max(s.state.vrs);
                if s.state.vrs > 0.5 {
                    spin = spin.max(s.state.angular_velocity.truncate().length());
                }
                vz = vz.min(s.state.velocity.z);
            }
            (worst, spin, vz)
        };
        let (straight, spin, vz) = descend(0.0);
        assert!(vz < -5.0, "곧장 빠르게 내려감 {vz:.1}m/s");
        assert!(straight > 0.7, "수직 급강하 → VRS {straight:.2}");
        assert!(spin > 0.3, "VRS에서 기체가 흔들림(각속도 {spin:.2}rad/s)");
        let (forward, _, _) = descend(0.8);
        assert!(
            forward < 0.3,
            "앞으로 이동하며 내려가면 VRS가 거의 없음 {forward:.2}"
        );
    }

    /// 추력이 거의 없이 떨어지면 VRS가 아니다(하강풍이 없어 공기가 로터를 그냥 뚫고 지나간다): 스로틀 최저 낙하는
    /// 추력이 무게에 가까운 하강보다 VRS에 머무는 시간이 훨씬 짧고, 모터가 멈추면 아예 없다
    #[test]
    fn falling_without_thrust_is_not_vortex_ring_state() {
        let time_in_vrs = |throttle: f64, motors_off: bool| {
            let mut s = fpv_at(60.0);
            s.set_sticks(sticks(hover(&s) + throttle, 0.0));
            if motors_off {
                s.state.rotor_eff = [0.0; crate::physics::MAX_MOTORS];
            }
            let mut n = 0;
            while s.skid_altitude_m() > 10.0 && !s.state.crashed {
                s.step();
                n += (s.state.vrs > 0.3) as u32;
            }
            n
        };
        let powered = time_in_vrs(-0.1, false);
        let drop = time_in_vrs(-1.0, false);
        assert!(powered > 1000, "추력이 남은 하강: VRS {powered}ms");
        assert!(
            drop < powered / 5,
            "스로틀 최저 낙하: VRS {drop}ms / {powered}ms"
        );
        assert_eq!(time_in_vrs(0.0, true), 0, "모터 멈춤");
    }

    /// VRS에 깊이 들어간 기체(추력을 쓰며 수직 하강)
    fn fpv_in_vrs() -> crate::sim::Sim {
        let mut s = fpv_at(60.0);
        s.set_sticks(sticks(hover(&s) - 0.06, 0.0));
        while s.state.vrs < 0.7 {
            s.step();
            assert!(s.skid_altitude_m() > 10.0, "VRS에 들어가기 전에 땅");
        }
        s
    }

    /// VRS에서 스로틀만 올리면 곧바로 풀리지 않는다: 제자리 추력보다 조금 올려도 계속 가라앉고, 최대로 올려도 하강풍이 새로
    /// 자리 잡는 동안(약 0.1초)은 VRS가 남는다
    #[test]
    fn throttle_alone_does_not_cancel_vrs_at_once() {
        let mut s = fpv_in_vrs();
        s.set_sticks(sticks(hover(&s) + 0.04, 0.0));
        s.step_n(1000);
        assert!(s.state.vrs > 0.3, "1초 뒤에도 VRS {:.2}", s.state.vrs);
        assert!(
            s.state.velocity.z < -3.0,
            "계속 하강 {:.1}m/s",
            s.state.velocity.z
        );
        // 유도 속도보다 빠르게 내려가는 깊은 VRS에서 최대 스로틀
        let mut s = fpv_in_vrs();
        while -s.state.velocity.z < 1.1 * s.state.wake_v {
            s.step();
        }
        s.set_sticks(sticks(1.0, 0.0));
        s.step_n(40);
        assert!(
            s.state.vrs > 0.3,
            "최대 스로틀 0.04초 뒤 {:.2}",
            s.state.vrs
        );
    }

    /// VRS에서는 스로틀만으로 잘 멈추지 않지만, 앞으로 빠져나가면 추력이 돌아온다
    #[test]
    fn vrs_recovers_by_moving_sideways() {
        let mut s = fpv_at(60.0);
        let h = hover(&s);
        s.set_sticks(sticks(h - 0.06, 0.0));
        while s.state.vrs < 0.8 {
            s.step();
            assert!(s.skid_altitude_m() > 10.0, "VRS에 들어가기 전에 땅");
        }
        // 앞으로 크게 숙여 빠져나간다(추력은 제자리 비행보다 조금 크게)
        s.set_sticks(sticks(h + 0.2, 1.0));
        s.step_n(1500);
        assert!(
            s.state.vrs < 0.2,
            "옆으로 빠져나가면 VRS가 풀림 {:.2}",
            s.state.vrs
        );
        assert!(!s.state.crashed);
    }

    /// 무선 조종기: 추력이 무게를 넘는 자리(약 1/3)에서 바로, 튀지 않고 뜬다. 그보다 아래에서는 땅에 있다
    #[test]
    fn radio_throttle_lifts_off_just_above_hover_without_jumping() {
        for mode in [
            crate::input::FlightMode::Atti,
            crate::input::FlightMode::Acro,
        ] {
            let mut s = fpv_sim();
            s.mode = mode;
            let hover = crate::controller::raw_throttle_for(
                &s.airframe,
                4,
                s.airframe.mass_kg * crate::physics::GRAVITY,
            );
            assert!((-0.45..-0.25).contains(&hover), "제자리 {hover:.2}");
            s.set_sticks(sticks(hover - 0.03, 0.0));
            s.step_n(2000);
            assert!(s.state.on_ground, "{mode:?}: 제자리 아래 → 땅");
            s.set_sticks(sticks(hover + 0.05, 0.0));
            s.step_n(1000);
            let vz = s.state.velocity.z;
            assert!(!s.state.on_ground, "{mode:?}: 제자리 조금 위 → 이륙");
            assert!((0.2..3.0).contains(&vz), "{mode:?}: 완만히 상승 {vz:.1}m/s");
        }
    }

    /// 무선 조종기 스로틀이 가운데(무게의 약 2배)에 있는 채 넘겨받으면, 한 번 내린 뒤에야 이륙한다
    #[test]
    fn radio_throttle_must_go_low_before_takeoff() {
        let mut s = fpv_sim();
        s.controller.require_low_throttle();
        s.set_sticks(sticks(0.0, 0.0));
        s.step_n(3000);
        assert!(
            s.state.on_ground && s.controller.armed,
            "가운데 → 땅에 대기"
        );
        // 안내대로 내리고 오래 머물러도 "끄려고 내린 것"으로 보지 않는다
        s.set_sticks(sticks(-1.0, 0.0));
        s.step_n(4000);
        assert!(s.controller.armed, "내린 채 4초 → 시동 유지");
        // 무게를 겨우 넘는 추력(뜨지 못함)에 두면 공회전으로 보고, 15초 뒤 저절로 꺼지는 안전 기능이 산다
        let mut idle = s.clone();
        idle.set_sticks(sticks(hover(&s) + 0.02, 0.0));
        idle.step_n(15_000);
        assert!(
            idle.state.on_ground && !idle.controller.armed,
            "뜨지 않으면 꺼짐"
        );
        s.set_sticks(sticks(-0.25, 0.0));
        s.step_n(1000);
        assert!(!s.state.on_ground, "내렸다 올리면 이륙");

        // 공중에서 넘겨받으면(데모 멈추기) 기다림이 남지 않는다: 살짝 닿았다가 바로 다시 뜬다
        s.controller.require_low_throttle();
        s.set_sticks(sticks(-0.45, 0.0));
        // 하강 속도 0.6m/s를 지키며 살짝 내려앉는다(스로틀은 -0.7까지 내리지 않는다)
        let h = hover(&s);
        while !s.state.on_ground {
            s.set_sticks(sticks(
                h + ((-0.6 - s.state.velocity.z) * 0.2).clamp(-0.15, 0.15),
                0.0,
            ));
            s.step();
        }
        assert!(!s.state.crashed && s.controller.armed);
        s.set_sticks(sticks(-0.25, 0.0));
        s.step_n(1500);
        assert!(!s.state.on_ground, "공중에서 넘겨받은 뒤 닿았다 다시 이륙");

        // 안내를 늦게 읽고 14.5초에 내렸다가 천천히 올려도 이륙 중에 꺼지지 않는다
        let mut s = fpv_sim();
        s.controller.require_low_throttle();
        s.set_sticks(sticks(0.0, 0.0));
        s.step_n(14_500);
        assert!(s.controller.waiting_low_throttle());
        s.set_sticks(sticks(-1.0, 0.0));
        s.step_n(400);
        assert!(!s.controller.waiting_low_throttle());
        s.set_sticks(sticks(-0.25, 0.0));
        s.step_n(1500);
        assert!(!s.state.on_ground && s.controller.armed, "늦게 내려도 이륙");

        // 보정 전 어댑터처럼 -0.78까지만 내려가는 조종기도 이륙한다
        let mut s = fpv_sim();
        s.controller.require_low_throttle();
        s.set_sticks(sticks(-0.78, 0.0));
        s.step_n(500);
        s.set_sticks(sticks(-0.25, 0.0));
        s.step_n(1000);
        assert!(!s.state.on_ground, "-0.78까지만 내려도 이륙");

        // 추력 대 무게가 16배인 기체(제자리 약 -0.69)도 마찬가지다
        let mut s = fpv_sim();
        s.airframe.mass_kg =
            s.airframe.rotors.max_thrust_n * 4.0 / (16.0 * crate::physics::GRAVITY);
        s.controller.require_low_throttle();
        s.set_sticks(sticks(-0.78, 0.0));
        s.step_n(500);
        s.set_sticks(sticks(-0.6, 0.0));
        s.step_n(1000);
        assert!(!s.state.on_ground, "가벼운 기체도 -0.78까지만 내려도 이륙");

        // 뜰 만큼 올렸는데 결함으로 땅에 붙어 있으면(상태를 고정) 15초 뒤 꺼진다
        let mut s = fpv_sim();
        let body = s.state.clone();
        for _ in 0..17_100 {
            s.controller.update(
                &body,
                sticks(-0.25, 0.0),
                crate::input::FlightMode::Acro,
                None,
                &s.airframe,
                &s.layout,
                0.001,
            );
        }
        assert!(!s.controller.armed, "못 뜨면 17초 뒤 꺼짐");

        // 이륙 자리에서 스틱이 떨려도 꺼진다
        let mut s = fpv_sim();
        let edge = crate::controller::raw_throttle_for(
            &s.airframe,
            s.layout.len(),
            s.airframe.mass_kg * crate::physics::GRAVITY * 1.12,
        );
        for i in 0..18_000 {
            s.set_sticks(sticks(edge + if i % 20 < 10 { 0.003 } else { -0.003 }, 0.0));
            s.step();
        }
        assert!(s.state.on_ground && !s.controller.armed, "떨려도 꺼짐");

        // 시동 뒤 내린 채 14.9초를 있다가 올려도 이륙한다
        let mut s = fpv_sim();
        s.controller.require_low_throttle();
        s.set_sticks(sticks(-1.0, 0.0));
        s.step_n(15_200);
        s.set_sticks(sticks(-0.25, 0.0));
        s.step_n(1500);
        assert!(
            !s.state.on_ground && s.controller.armed,
            "14.9초에 올려도 이륙"
        );

        // 착륙해 스로틀을 내린 채 키보드를 잠깐 건드려도 2초 내림으로 꺼진다
        s.set_sticks(sticks(-0.45, 0.0));
        let h = hover(&s);
        while !s.state.on_ground {
            s.set_sticks(sticks(
                h + ((-0.6 - s.state.velocity.z) * 0.2).clamp(-0.15, 0.15),
                0.0,
            ));
            s.step();
        }
        s.set_sticks(sticks(-1.0, 0.0));
        s.step_n(500);
        s.controller.alt_assist = true;
        s.set_sticks(sticks(0.0, 0.0));
        s.step_n(100);
        s.controller.alt_assist = false;
        s.set_sticks(sticks(-1.0, 0.0));
        s.step_n(2_500);
        assert!(
            !s.controller.armed,
            "키보드를 건드린 뒤에도 2초 내림 → 꺼짐"
        );

        // 두 스틱을 모아 시동을 걸고 놓았을 때 스로틀이 가운데로 돌아가도(0.2초) 뜨지 않는다
        let mut s = fpv_sim();
        s.arm(false);
        let mut st = crate::input::Sticks {
            throttle: -1.0,
            yaw: 1.0,
            pitch: -1.0,
            roll: -1.0,
        };
        s.set_sticks(st);
        s.step_n(800);
        assert!(s.controller.armed, "두 스틱 모으기 → 시동");
        for _ in 0..200 {
            st.throttle += 0.005;
            st.yaw -= 0.005;
            st.pitch += 0.005;
            st.roll += 0.005;
            s.set_sticks(st);
            s.step();
        }
        s.step_n(1000);
        assert!(
            s.state.on_ground && s.controller.armed,
            "모으기를 놓아도 땅에 대기"
        );

        // 땅에서 키보드(가운데 = 제자리) → 무선 조종기로 바뀌어도 튀어 오르지 않는다
        let mut s = fpv_sim();
        s.controller.alt_assist = true;
        s.set_sticks(sticks(0.0, 0.0));
        s.step_n(500);
        s.controller.alt_assist = false;
        s.step_n(1000);
        assert!(s.state.on_ground, "키보드 → 조종기: 땅에 대기");
    }

    /// 게임패드(가운데로 돌아오는 스로틀): 손을 떼어 스로틀이 가운데(0)면 제자리 추력이라 솟구치지 않는다
    #[test]
    fn gamepad_centered_throttle_hovers_at_center() {
        let mut s = fpv_sim();
        s.set_sticks(sticks(0.6, 0.0));
        while s.skid_altitude_m() < 3.0 {
            s.step();
        }
        settle_vz(&mut s, 3000);
        s.controller.centered_throttle = true;
        s.set_sticks(sticks(0.0, 0.0));
        let z0 = s.skid_altitude_m();
        s.step_n(1000);
        assert!(
            (s.skid_altitude_m() - z0).abs() < 0.6,
            "게임패드 스로틀 가운데 = 제자리 {z0:.2} → {:.2}",
            s.skid_altitude_m()
        );
        // 조종기 곡선이면 가운데는 무게의 약 2배 → 솟구친다
        s.controller.centered_throttle = false;
        s.step_n(1000);
        assert!(
            s.state.velocity.z > 3.0,
            "조종기 가운데 → 상승 {:.1}m/s",
            s.state.velocity.z
        );
    }

    /// FPV 기체: 앵글 모드는 스로틀이 곧 추력(가운데 ≈ 제자리 비행 추력, 고도 유지 없음), 스틱을 놓으면 수평으로
    /// 돌아오고, 끝까지 밀면 빠르게 난다
    #[test]
    fn fpv_airframe_hovers_and_flies_fast_in_angle_mode() {
        let mut s = fpv_sim();
        assert!(s.airframe.limits.angle_raw_throttle);
        s.set_sticks(sticks(0.6, 0.0));
        while s.skid_altitude_m() < 2.0 {
            s.step();
        }
        settle_vz(&mut s, 3000);
        let z0 = s.skid_altitude_m();
        s.step_n(2000);
        let z1 = s.skid_altitude_m();
        // 제자리 비행 스로틀: 거의 제자리(고도 유지 기능이 없어 조금씩 흐를 수는 있음)
        assert!(
            (z1 - z0).abs() < 0.6,
            "제자리 비행 스로틀 ≈ 제자리 {z0:.2} → {z1:.2}"
        );
        assert!(s.state.tilt_rad().to_degrees() < 3.0, "수평 유지");
        // 스로틀을 올리면 상승 속도가 계속 붙는다(상승 속도 명령이 아니라 추력)
        let h = hover(&s);
        s.set_sticks(sticks(h + 0.2, 0.0));
        s.step_n(1000);
        assert!(
            s.state.velocity.z > 2.0,
            "추력 → 상승 {:.1}m/s",
            s.state.velocity.z
        );
        settle_vz(&mut s, 3000);
        s.set_sticks(sticks(h + 0.25, 1.0));
        s.step_n(4000);
        let v = s.state.velocity.truncate().length();
        assert!(v > 12.0, "최고 속도 {v:.1}m/s");
        assert!(!s.state.crashed && s.damage.events.is_empty());
    }

    /// 아크로: 스틱을 놓아도 수평으로 돌아오지 않고 그 자세를 유지한다. 제자리 비행 스로틀 ≈ 제자리
    #[test]
    fn acro_holds_attitude_after_release() {
        let mut s = fpv_sim();
        s.set_sticks(sticks(0.6, 0.0));
        while s.skid_altitude_m() < 3.0 {
            s.step();
        }
        settle_vz(&mut s, 3000);
        s.mode = crate::input::FlightMode::Acro;
        let z0 = s.skid_altitude_m();
        s.step_n(500);
        assert!(
            (s.skid_altitude_m() - z0).abs() < 0.5,
            "제자리 비행 스로틀 = 제자리"
        );
        // 잠깐 앞으로 숙였다가 놓는다
        let h = hover(&s);
        s.set_sticks(sticks(h, 0.5));
        s.step_n(150);
        s.set_sticks(sticks(h, 0.0));
        s.step_n(100);
        let t1 = s.state.tilt_rad().to_degrees();
        s.step_n(300);
        let t2 = s.state.tilt_rad().to_degrees();
        assert!(t1 > 8.0, "숙인 각 {t1:.1}°");
        assert!(
            (t2 - t1).abs() < 3.0,
            "놓은 뒤에도 자세 유지 {t1:.1}° → {t2:.1}°"
        );
    }

    /// 아크로: 손을 놓고 있으면 조금씩 기운다(가만히 두어도 '버티기'가 되지는 않음)
    #[test]
    fn acro_drifts_without_input() {
        let mut s = fpv_sim();
        s.set_sticks(sticks(0.6, 0.0));
        while s.skid_altitude_m() < 20.0 {
            s.step();
        }
        settle_vz(&mut s, 2000);
        s.mode = crate::input::FlightMode::Acro;
        s.step_n(8000);
        let tilt = s.state.tilt_rad().to_degrees();
        assert!(tilt > 6.0, "8초 동안 손을 놓았는데 기울기 {tilt:.1}°");
    }

    /// 난이도별 코스 4개: 코스 전체 데모(1랩)가 게이트를 모두 순서대로 지나고 부딪히지 않는다
    #[test]
    fn course_demo_flies_every_gate_on_all_levels() {
        use crate::course::{lesson_course, CourseOptions};
        use crate::pilot::DemoPilot;
        let rules = crate::rules::test_rules();
        for json in [
            include_str!("../../../maps/fpv-1-intro.json"),
            include_str!("../../../maps/fpv-2-basic.json"),
            include_str!("../../../maps/fpv-3-mid.json"),
            include_str!("../../../maps/fpv-4-adv.json"),
        ] {
            let course = FpvCourse::from_json(json).unwrap();
            let ops = course.demo_ops(1, 4.0);
            let demo = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
            let mut sim = fpv_sim();
            sim.arm(false);
            sim.obstacles = course.obstacles();
            sim.fpv = Some(FpvRun::new(course.clone()));
            let mut pilot = DemoPilot::new(demo);
            while !pilot.finished() {
                let k = pilot.step(&sim, crate::sim::DT);
                sim.set_sticks(k);
                sim.step();
            }
            let run = sim.fpv.as_ref().unwrap();
            assert!(
                !sim.state.crashed && sim.damage.events.is_empty(),
                "{}: 충돌 {:?}",
                course.id,
                sim.damage.events
            );
            assert_eq!(run.laps.len(), 1, "{}: 다음 게이트 {}", course.id, run.next);
        }
    }

    /// FPV 배터리: 제자리 비행은 몇 분, 전류가 크면 전압이 처지고, 다 쓰면 공중에서 모터가 멈춰 추락
    #[test]
    fn fpv_battery_drains_sags_and_cuts_out() {
        let mut b = FpvBattery::default();
        assert!((b.rest_cell_v() - 4.2).abs() < 1e-9);
        b.drain(100.0, 0.001);
        let v_light = b.volts;
        b.drain(600.0, 0.001);
        assert!(
            b.volts < v_light - 0.5,
            "큰 전류에 전압 처짐: {} → {}",
            v_light,
            b.volts
        );
        let mut sim = fpv_sim();
        sim.fpv = Some(FpvRun::new(test_course()));
        sim.set_sticks(sticks(0.6, 0.0));
        for _ in 0..1500 {
            sim.step();
        }
        sim.set_sticks(sticks(0.0, 0.0));
        let before = sim.fpv.as_ref().unwrap().battery.used_wh;
        for _ in 0..10_000 {
            sim.step();
        }
        let wh = sim.fpv.as_ref().unwrap().battery.used_wh - before;
        let minutes = 19.2 / (wh * 6.0) / 60.0 * 60.0;
        assert!(minutes > 3.0 && minutes < 15.0, "제자리 비행 {minutes}분");
        sim.fpv.as_mut().unwrap().battery.used_wh = 19.19;
        for _ in 0..3000 {
            sim.step();
        }
        assert!(
            sim.state.crashed || sim.state.on_ground,
            "배터리를 다 쓰면 떨어진다"
        );
    }

    /// 레이싱 선 데모: 4개 코스에서 멈추지 않고(8m/s) 게이트를 모두 지나 1랩, 부딪히지 않고, 게이트마다 멈추는 데모보다 빠르다
    #[test]
    fn racing_line_demo_is_continuous_and_clean() {
        use crate::course::{lesson_course, CourseOptions};
        use crate::pilot::DemoPilot;
        let rules = crate::rules::test_rules();
        for json in [
            include_str!("../../../maps/fpv-1-intro.json"),
            include_str!("../../../maps/fpv-2-basic.json"),
            include_str!("../../../maps/fpv-3-mid.json"),
            include_str!("../../../maps/fpv-4-adv.json"),
        ] {
            let course = FpvCourse::from_json(json).unwrap();
            let demo = lesson_course(&rules, &course.racing_ops(1, 4.5), CourseOptions::default())
                .unwrap();
            let slow =
                lesson_course(&rules, &course.demo_ops(1, 4.0), CourseOptions::default()).unwrap();
            assert!(
                demo.duration() < slow.duration() * 0.7,
                "{}: {} vs {}",
                course.id,
                demo.duration(),
                slow.duration()
            );
            let mut sim = fpv_sim();
            sim.arm(false);
            sim.obstacles = course.obstacles();
            sim.fpv = Some(FpvRun::new(course.clone()));
            let mut pilot = DemoPilot::new(demo);
            while !pilot.finished() {
                let k = pilot.step(&sim, crate::sim::DT);
                sim.set_sticks(k);
                sim.step();
            }
            let run = sim.fpv.as_ref().unwrap();
            assert!(
                !sim.state.crashed && sim.damage.events.is_empty(),
                "{}: 충돌 {:?}",
                course.id,
                sim.damage.events
            );
            assert_eq!(run.laps.len(), 1, "{}: 다음 게이트 {}", course.id, run.next);
        }
    }

    /// 두 게이트 사이를 깃발 줄(24m)이 막아도 코스 데모는 돌아가 1랩을 마친다
    #[test]
    fn course_demo_goes_around_a_row_of_flags() {
        use crate::course::{lesson_course, CourseOptions};
        use crate::pilot::DemoPilot;
        let mut course =
            FpvCourse::from_json(include_str!("../../../maps/fpv-1-intro.json")).unwrap();
        course.poles = (0..17)
            .map(|i| [-4.0 + 1.5 * i as f64, 19.0, 0.1, 4.0])
            .collect();
        let rules = crate::rules::test_rules();
        let demo =
            lesson_course(&rules, &course.demo_ops(1, 4.0), CourseOptions::default()).unwrap();
        let mut sim = fpv_sim();
        sim.arm(false);
        sim.obstacles = course.obstacles();
        sim.fpv = Some(FpvRun::new(course.clone()));
        let mut pilot = DemoPilot::new(demo);
        while !pilot.finished() {
            let k = pilot.step(&sim, crate::sim::DT);
            sim.set_sticks(k);
            sim.step();
        }
        assert!(
            !sim.state.crashed && sim.damage.events.is_empty(),
            "{:?}",
            sim.damage.events
        );
        assert_eq!(sim.fpv.as_ref().unwrap().laps.len(), 1);
    }

    #[test]
    fn laps_need_all_gates_in_order() {
        let course = test_course();
        assert!(course.gates.len() >= 4);
        let mut run = FpvRun::new(course.clone());
        let mut t = 0.0;
        // 각 게이트를 정방향으로 지나는 두 점
        let through = |g: &Gate| {
            let n = g.normal();
            (g.c() - n * 0.2, g.c() + n * 0.2)
        };
        let fly = |run: &mut FpvRun, t: &mut f64, i: usize| {
            let (a, b) = through(&course.gates[i]);
            run.step(*t, a);
            *t += 1.0;
            run.step(*t, b)
        };
        // 1번 게이트부터 지나면 세지 않는다(출발선이 먼저)
        assert!(!fly(&mut run, &mut t, 1));
        assert!(fly(&mut run, &mut t, 0));
        assert_eq!(run.lap_start, Some(t));
        let start = t;
        for i in 1..course.gates.len() {
            assert!(fly(&mut run, &mut t, i), "게이트 {i}");
        }
        assert!(fly(&mut run, &mut t, 0));
        assert_eq!(run.laps.len(), 1);
        assert!((run.laps[0] - (t - start)).abs() < 1e-9);
        assert_eq!(run.state(t)[2], 1.0);
    }
}

#[cfg(test)]
mod acro_demo_tests {
    /// 6회차 아크로 데모: 앵글로 떠서 아크로로 바꾸고, 숙였다 세우며 옮긴 뒤 앵글로 돌아와 내린다(부딪히지 않고 경로를 따른다)
    #[test]
    fn acro_lesson_demo_switches_modes_and_follows_the_path() {
        use crate::course::{lesson_course, CourseOptions, DemoOp};
        use crate::input::FlightMode;
        use crate::pilot::DemoPilot;
        let rules = crate::rules::test_rules();
        let cur: serde_json::Value =
            serde_json::from_str(include_str!("../../../rules/curriculum-fpv.json")).unwrap();
        let w = cur["weeks"]
            .as_array()
            .unwrap()
            .iter()
            .find(|w| w["id"] == "f06")
            .unwrap();
        let ops: Vec<DemoOp> = serde_json::from_value(w["demo"].clone()).unwrap();
        let course = lesson_course(&rules, &ops, CourseOptions::default()).unwrap();
        let a = crate::airframe::AirframeConfig::from_json(include_str!(
            "../../../web/public/airframes/fpv-220mm.json"
        ))
        .unwrap();
        let mut sim = crate::sim::Sim::new(a, [0.0, -4.0], 0.0);
        sim.mode = FlightMode::Atti;
        let mut pilot = DemoPilot::new(course);
        let (mut acro_s, mut worst) = (0.0, 0.0f64);
        while !pilot.finished() {
            let k = pilot.step(&sim, crate::sim::DT);
            if let Some(on) = pilot.take_mode_switch() {
                sim.mode = if on {
                    FlightMode::Acro
                } else {
                    FlightMode::Atti
                };
            }
            sim.set_sticks(k);
            sim.step();
            if sim.mode == FlightMode::Acro {
                acro_s += crate::sim::DT;
                let r = pilot.reference();
                let e = ((r.pos[0] - sim.state.position.x).powi(2)
                    + (r.pos[1] - sim.state.position.y).powi(2))
                .sqrt();
                worst = worst.max(e);
            }
        }
        assert!(acro_s > 10.0, "아크로로 난 시간 {acro_s:.1}s");
        assert!(worst < 1.5, "아크로 중 경로에서 벗어난 거리 {worst:.2}m");
        assert_eq!(sim.mode, FlightMode::Atti, "앵글로 돌아옴");
        assert!(sim.state.on_ground && !sim.state.crashed && sim.damage.events.is_empty());
        let d = (sim.state.position.x.powi(2) + (sim.state.position.y + 4.0).powi(2)).sqrt();
        assert!(d < 1.0, "출발 패드에 착륙 {d:.2}m");
    }
}
