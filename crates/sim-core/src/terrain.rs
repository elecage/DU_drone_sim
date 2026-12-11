//! 지형: 높이 격자(m, ENU z), 물(바다·강·밀물), 나무(소나무·참나무)를 지도 설정과 seed로 만든다(결정적).
//!
//! 우리나라 수색 지형 4가지를 만든다.
//! - `forest` 산림: 출발점(계곡 입구)에서 북쪽으로 오르는 산비탈·능선·계곡, 소나무·참나무가 빽빽하다.
//! - `coast` 해안가: 남쪽 육지(솔숲·모래사장), 북쪽 바다, 동쪽 바위 절벽과 갯바위.
//! - `tidal` 서해안 갯벌: 남쪽 제방, 넓고 평평한 갯벌과 굽이진 갯골, 시간이 지나면 밀물로 물이 차오른다.
//! - `river` 강: 가운데로 굽이치는 강, 양쪽 둔치(풀·갈대)와 제방, 모래톱.
//!
//! - `pest` 산림 방제지: 남쪽 임도(출발점)·밭에서 북쪽으로 오르는 산비탈(약 15°), 동쪽 소계곡.
//!   `stand`(방제 대상 소나무림) 안은 키가 고른 소나무를 심고 일부는 피해목(재선충 등)으로 둔다.
//!
//! 높이는 출발점 지면이 0이 되도록 맞춘다(기압 고도 = 이륙 지점 기준). 실종자 후보 자리도 지형마다 그럴듯한 곳에서 고른다.

use serde::{Deserialize, Serialize};

/// 지형 설정(`maps/search-*.json`·`maps/forest-*.json`의 `terrain`)
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TerrainSpec {
    /// forest | coast | tidal | river
    pub kind: String,
    #[serde(default = "default_seed")]
    pub seed: u64,
    /// 격자 범위 [x0, y0, x1, y1](m)와 칸 크기
    pub bounds: [f64; 4],
    #[serde(default = "default_cell")]
    pub cell_m: f64,
    /// 출발점(여기 지면 높이를 0으로)
    pub start: [f64; 2],
    /// 나무 수(대략). 0이면 지형 기본값
    #[serde(default)]
    pub trees: usize,
    /// 방제 대상 임분(소나무림) 다각형: 이 안은 키가 고른 소나무만 심는다
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stand: Vec<[f64; 2]>,
    /// 임분 수관(나무 꼭대기) 높이(m, 지면 기준)
    #[serde(default)]
    pub stand_height_m: f64,
    /// 임분 안 피해목 비율(0~1)
    #[serde(default)]
    pub damaged: f64,
    /// 나무를 심지 않는 곳(임도·밭·마을·계곡)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub open: Vec<Vec<[f64; 2]>>,
    /// 무작위 지형: seed로 산 높이·능선·강/절벽 쪽 같은 생김새도 바꾼다(끄면 seed는 기복만 바꾼다)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub vary: bool,
}

fn default_seed() -> u64 {
    1
}
fn default_cell() -> f64 {
    2.0
}

/// 물: 수면 높이(m)가 시간에 따라 바뀔 수 있다(밀물)
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Water {
    /// 처음 수면 높이
    pub level0: f64,
    /// 오르는 빠르기(m/s, 밀물), 최고 수면
    pub rise_mps: f64,
    pub max_level: f64,
}

impl Water {
    pub fn level(&self, t: f64) -> f64 {
        (self.level0 + self.rise_mps * t.max(0.0)).min(self.max_level)
    }
}

/// 나무 한 그루: 줄기 위치·밑동 높이, 줄기 반지름, 전체 높이, 수관(잎) 반지름·수관 아래 높이(밑동 기준), 종류
#[derive(Debug, Clone, Copy, Serialize)]
pub struct Tree {
    pub x: f64,
    pub y: f64,
    pub base: f64,
    pub trunk_r: f64,
    pub height: f64,
    pub crown_r: f64,
    pub crown_bottom: f64,
    /// 0 소나무(원뿔 수관), 1 참나무(둥근 수관), 2 피해 소나무(잎이 붉게 마름)
    pub kind: u8,
}

impl Tree {
    /// 선분 p→q가 수관을 지나는지(수관은 원기둥으로 어림, `shrink`배 반지름)
    pub fn blocks(&self, p: [f64; 3], q: [f64; 3], shrink: f64) -> bool {
        let r = self.crown_r * shrink;
        let z0 = self.base + self.crown_bottom;
        let z1 = self.base + self.height;
        let (dx, dy, dz) = (q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        let l2 = dx * dx + dy * dy;
        // 수평으로 가장 가까운 점
        let t = if l2 < 1e-9 {
            0.0
        } else {
            (((self.x - p[0]) * dx + (self.y - p[1]) * dy) / l2).clamp(0.0, 1.0)
        };
        let (cx, cy) = (p[0] + dx * t, p[1] + dy * t);
        if (cx - self.x).hypot(cy - self.y) > r {
            return false;
        }
        // 원 안에 든 구간 [t0, t1]의 높이가 수관 높이와 겹치는지
        let half = if l2 < 1e-9 {
            1.0
        } else {
            let d = (cx - self.x).hypot(cy - self.y);
            ((r * r - d * d).max(0.0)).sqrt() / l2.sqrt()
        };
        let (t0, t1) = ((t - half).max(0.0), (t + half).min(1.0));
        let (za, zb) = (p[2] + dz * t0, p[2] + dz * t1);
        za.min(zb) <= z1 && za.max(zb) >= z0
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Terrain {
    pub kind: String,
    pub x0: f64,
    pub y0: f64,
    pub cell: f64,
    pub nx: usize,
    pub ny: usize,
    /// 격자점 높이(행 우선, (nx+1) × (ny+1))
    pub h: Vec<f32>,
    pub water: Option<Water>,
    pub trees: Vec<Tree>,
    /// 실종자가 있을 만한 자리(지형마다): [x, y]
    pub candidates: Vec<[f64; 2]>,
    /// 등산로(산림): 4m 간격 점으로 된 선들. 길 위에는 나무가 없다
    #[serde(default)]
    pub trails: Vec<Vec<[f64; 2]>>,
    /// 나무 찾기용 칸(8m)
    #[serde(skip)]
    tree_grid: TreeGrid,
    /// 충돌 장애물: 나무마다 줄기(밑동~수관 아래)와 수관(가운데 60% 굵기)
    #[serde(skip)]
    pub obstacles: Vec<crate::damage::Obstacle>,
}

#[derive(Debug, Clone, Default)]
struct TreeGrid {
    x0: f64,
    y0: f64,
    cell: f64,
    nx: usize,
    ny: usize,
    cells: Vec<Vec<u32>>,
}

/// 작은 결정적 난수(xorshift)
struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0xD1B5_4A32_D192_ED03)
    }
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }
    /// [0, 1)
    fn f(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn range(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.f()
    }
}

/// 선분 a–b와 점 p 사이 거리
fn seg_dist(a: [f64; 2], b: [f64; 2], p: [f64; 2]) -> f64 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let l2 = dx * dx + dy * dy;
    let t = if l2 > 1e-9 {
        (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (a[0] + t * dx - p[0]).hypot(a[1] + t * dy - p[1])
}

/// 꺾은선을 `step` m 간격 점으로
fn densify(pts: &[[f64; 2]], step: f64) -> Vec<[f64; 2]> {
    let mut out = vec![];
    for w in pts.windows(2) {
        let (a, b) = (w[0], w[1]);
        let n = ((a[0] - b[0]).hypot(a[1] - b[1]) / step).ceil().max(1.0) as usize;
        for k in 0..n {
            let t = k as f64 / n as f64;
            out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
    }
    if let Some(&l) = pts.last() {
        out.push(l);
    }
    out
}

/// 산림 등산로: 계곡 입구(출발점 북쪽)에서 갈지자로 산을 오르는 길과, 중턱을 가로지르는 능선길
fn forest_trails(spec: &TerrainSpec) -> Vec<Vec<[f64; 2]>> {
    let mut rng = Rng::new(spec.seed ^ 0x7A11_0A0D);
    let [x0, _, x1, y1] = spec.bounds;
    let (sx, sy) = (spec.start[0], spec.start[1]);
    let lo = x0 + 20.0;
    let hi = x1 - 20.0;
    let mut main = vec![[sx, sy + 14.0], [sx + rng.range(-6.0, 6.0), sy + 30.0]];
    let mut dir = if rng.f() < 0.5 { -1.0 } else { 1.0 };
    let top = y1 - 25.0;
    while let Some(&[x, y]) = main.last() {
        if y >= top {
            break;
        }
        let nx = (x + dir * rng.range(22.0, 42.0)).clamp(lo, hi);
        let ny = (y + rng.range(20.0, 32.0)).min(top);
        main.push([nx, ny]);
        dir = -dir;
    }
    // 중턱 능선길: 동서로 가로지르며 조금 굽는다
    let ym = sy + rng.range(95.0, 140.0);
    let mut cross = vec![];
    let n = 8;
    for k in 0..=n {
        let x = lo + (hi - lo) * k as f64 / n as f64;
        cross.push([x, ym + rng.range(-10.0, 10.0)]);
    }
    vec![densify(&main, 4.0), densify(&cross, 4.0)]
}

/// 점이 다각형 둘레(바깥 포함) `d` m 안에 있는지(다각형 꼭짓점 상자로 어림)
fn near_poly(poly: &[[f64; 2]], x: f64, y: f64, d: f64) -> bool {
    if poly.len() < 3 {
        return false;
    }
    let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for p in poly {
        x0 = x0.min(p[0]);
        y0 = y0.min(p[1]);
        x1 = x1.max(p[0]);
        y1 = y1.max(p[1]);
    }
    x > x0 - d && x < x1 + d && y > y0 - d && y < y1 + d
}

/// 부드러운 값 잡음(격자 `scale` m), 대략 [-1, 1]
fn noise(seed: u64, x: f64, y: f64, scale: f64) -> f64 {
    let (gx, gy) = (x / scale, y / scale);
    let (ix, iy) = (gx.floor(), gy.floor());
    let (fx, fy) = (gx - ix, gy - iy);
    let v = |i: f64, j: f64| {
        let k = (i as i64 as u64)
            .wrapping_mul(0x9E37_79B9_7F4A_7C15)
            .wrapping_add((j as i64 as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F))
            .wrapping_add(seed.wrapping_mul(0x1656_67B1_9E37_79F9));
        let mut r = Rng(k | 1);
        r.next();
        r.f() * 2.0 - 1.0
    };
    let s = |t: f64| t * t * (3.0 - 2.0 * t);
    let (sx, sy) = (s(fx), s(fy));
    let a = v(ix, iy) + (v(ix + 1.0, iy) - v(ix, iy)) * sx;
    let b = v(ix, iy + 1.0) + (v(ix + 1.0, iy + 1.0) - v(ix, iy + 1.0)) * sx;
    a + (b - a) * sy
}

fn smoothstep(e0: f64, e1: f64, x: f64) -> f64 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl Terrain {
    /// 평평한 지형(높이 0, 물·나무 없음)
    pub fn flat() -> Self {
        Terrain {
            kind: "flat".into(),
            x0: -1.0,
            y0: -1.0,
            cell: 2.0,
            nx: 1,
            ny: 1,
            h: vec![0.0; 4],
            water: None,
            trees: vec![],
            candidates: vec![],
            trails: vec![],
            tree_grid: TreeGrid::default(),
            obstacles: vec![],
        }
    }

    pub fn generate(spec: &TerrainSpec) -> Self {
        let [x0, y0, x1, y1] = spec.bounds;
        let c = spec.cell_m.max(0.5);
        let nx = ((x1 - x0) / c).ceil().max(1.0) as usize;
        let ny = ((y1 - y0) / c).ceil().max(1.0) as usize;
        let seed = spec.seed;
        let kind = spec.kind.as_str();
        let (sx, sy) = (spec.start[0], spec.start[1]);
        // 무작위 지형(vary): 생김새를 정하는 값들을 seed로 고른다. 아니면 지금까지의 기본값
        let mut pr = Rng::new(seed ^ 0x7A2B_5EED);
        let mut pick = |a: f64, b: f64, def: f64| if spec.vary { pr.range(a, b) } else { def };
        let side = if pick(0.0, 1.0, 1.0) < 0.5 { -1.0 } else { 1.0 };
        let f_peak = pick(32.0, 55.0, 45.0);
        let f_top = pick(170.0, 240.0, 220.0);
        let f_ridge = pick(5.0, 13.0, 9.0);
        let f_wl = pick(28.0, 50.0, 38.0);
        let f_phase = pick(0.0, std::f64::consts::TAU, 0.0);
        let f_hills = pick(4.0, 9.0, 6.0);
        let c_shore = pick(75.0, 115.0, 95.0);
        let c_cliff = pick(45.0, 70.0, 55.0);
        let t_amp = pick(15.0, 35.0, 25.0);
        let t_phase = pick(0.0, std::f64::consts::TAU, 0.0);
        let r_off = pick(38.0, 48.0, 35.0);
        let r_amp = pick(8.0, 16.0, 18.0);
        let r_wl = pick(50.0, 90.0, 70.0);
        // 산악 계곡: 물길이 굽는 폭·주기, 비탈 기울기. 저수지: 호수 가운데(출발점 북쪽)·반지름
        let v_amp = pick(6.0, 16.0, 10.0);
        let v_wl = pick(45.0, 80.0, 60.0);
        let v_slope = pick(0.38, 0.55, 0.45);
        let l_dist = pick(95.0, 125.0, 110.0);
        let l_rad = pick(48.0, 62.0, 55.0);
        // 해안 절벽·갯벌 둘째 갯골·강이 출발점 어느 쪽인지(side): 동쪽(+1) 또는 서쪽(-1)
        let mx = move |x: f64| sx + side * (x - sx);
        // 계곡 물길 가운데 x(출발점에서 북쪽으로 굽이치며 거슬러 오른다)
        let valley_x = move |y: f64| {
            sx - side * 20.0
                + v_amp * ((y - sy) / v_wl).sin()
                + 3.0 * noise(seed + 11, 0.0, y, 35.0)
        };
        // 저수지: 가운데에서 본 물가까지 거리(방위에 따라 들쭉날쭉)
        let (lcx, lcy) = (sx, sy + l_dist);
        let lake_r = move |x: f64, y: f64| {
            let a = (y - lcy).atan2(x - lcx);
            l_rad * (1.0 + 0.18 * (3.0 * a + 1.3).sin() + 0.1 * (5.0 * a).cos())
                + 6.0 * noise(seed + 13, a * 40.0, 0.0, 30.0)
        };
        // 강 물길 가운데 x(y에 따라 굽이침)
        // 강은 출발점 동쪽(또는 서쪽) 35m쯤을 굽이쳐 흐른다(출발점은 둔치)
        let river_x = move |y: f64| {
            sx + side
                * (r_off + r_amp * ((y - sy) / r_wl).sin() + 6.0 * noise(seed + 7, 0.0, y, 40.0))
        };
        let raw = |x: f64, y: f64| -> f64 {
            match kind {
                "forest" => {
                    // 북쪽으로 오르는 산(최고 약 45m), 동서로 능선·계곡, 출발점 부근은 평평한 계곡 입구
                    let up = f_peak * smoothstep(sy + 10.0, sy + f_top, y);
                    let ridge =
                        f_ridge * (x / f_wl + f_phase).cos() * smoothstep(sy + 30.0, sy + 120.0, y);
                    let hills =
                        f_hills * noise(seed, x, y, 45.0) + 2.0 * noise(seed + 1, x, y, 14.0);
                    let flat = smoothstep(18.0, 40.0, (x - sx).hypot(y - sy));
                    (up + ridge + hills) * flat
                }
                "coast" => {
                    // 해안선 y ≈ sy+95(조금 굽음): 남쪽 육지 2~4m, 모래사장, 북쪽 바다(최대 -6m), 동쪽 절벽 언덕
                    let shore = sy + c_shore + 10.0 * noise(seed, x, 0.0, 60.0);
                    let d = shore - y;
                    let land = if d > 0.0 {
                        (0.6 + d * 0.06).min(3.5) + 0.6 * noise(seed + 1, x, y, 20.0)
                    } else {
                        (d * 0.12).max(-6.0) + 0.3 * noise(seed + 2, x, y, 10.0)
                    };
                    let cliff = 16.0
                        * smoothstep(sx + c_cliff, sx + c_cliff + 20.0, mx(x))
                        * smoothstep(-30.0, 10.0, d);
                    land + cliff
                }
                "tidal" => {
                    // 남쪽 제방(+3m) 뒤로 넓은 갯벌(-0.2m 안팎), 굽이진 갯골(-1.5m)
                    let dike = 3.0 * (1.0 - smoothstep(sy + 6.0, sy + 14.0, y));
                    let flat = -0.25 + 0.15 * noise(seed, x, y, 25.0) - 0.004 * (y - sy).max(0.0);
                    let ch_x = t_amp * ((y - sy) / 55.0 + t_phase).sin()
                        + 15.0 * noise(seed + 3, 0.0, y, 50.0);
                    let ch = 1.4
                        * (1.0 - smoothstep(2.0, 7.0, (x - ch_x).abs()))
                        * smoothstep(sy + 20.0, sy + 40.0, y);
                    let ch2_x = sx - side * (60.0 - 20.0 * ((y - sy) / 40.0).cos());
                    let ch2 = 1.0
                        * (1.0 - smoothstep(1.5, 5.0, (x - ch2_x).abs()))
                        * smoothstep(sy + 50.0, sy + 70.0, y);
                    dike + (1.0 - smoothstep(sy + 6.0, sy + 14.0, y)) * 0.0 + flat - ch - ch2
                }
                "terrace" => {
                    // 다랑이(계단식 논): 출발점 북쪽 8m부터 깊이 11m 논이 5단, 단마다 1.6m 높아지는 논둑(경사 약 1.5m),
                    // 단 안은 평평하고 맨 위 뒤로는 완만한 언덕
                    let d = y - (sy + 8.0);
                    let steps: f64 = (0..5)
                        .map(|i| {
                            1.6 * smoothstep(i as f64 * 11.0 - 0.75, i as f64 * 11.0 + 0.75, d)
                        })
                        .sum();
                    let hill = 0.12 * (d - 55.0).max(0.0)
                        + 0.4 * noise(seed, x, y, 30.0) * smoothstep(55.0, 70.0, d);
                    steps + hill
                }
                "pest" => {
                    // 임도(출발점 줄)에서 북쪽으로 오르는 산비탈(기울기 약 0.27 ≈ 15°, 부드럽게 시작),
                    // 동쪽으로 살짝 기울고, 동쪽 95m에 소계곡, 위쪽은 봉우리·골이 생긴다. 남쪽(밭·마을)은 평평
                    let d = y - (sy + 14.0);
                    let up = 0.27 * (d + (d * d + 64.0).sqrt()) / 2.0;
                    let k = smoothstep(sy + 6.0, sy + 20.0, y);
                    let tilt = 0.02 * (x - sx);
                    let small = 0.8 * noise(seed, x, y, 60.0);
                    let hills =
                        7.0 * noise(seed + 1, x, y, 70.0) * smoothstep(sy + 115.0, sy + 175.0, y);
                    let valley = -7.0
                        * (1.0 - smoothstep(0.0, 22.0, (x - (sx + 95.0)).abs()))
                        * smoothstep(sy + 12.0, sy + 40.0, y);
                    let south = -0.4 * smoothstep(sy - 6.0, sy - 12.0, y);
                    up + (tilt + small + hills + valley) * k + south
                }
                "valley" => {
                    // 산악 계곡: 물길(폭 약 6m, 깊이 -1.2m, 출발점 옆 20m)과 바닥(양쪽 23m 평평한 너덜·풀),
                    // 그 밖으로 가파른 비탈(최고 약 50m)이 양쪽에서 솟는다. 북쪽 끝은 계곡 머리(오르막)
                    let d = (x - valley_x(y)).abs();
                    let channel = -1.2 * (1.0 - smoothstep(2.0, 4.0, d));
                    let floor = 0.4 + 0.25 * noise(seed, x, y, 12.0);
                    let slope = (v_slope * (d - 23.0).max(0.0)).powf(1.15).min(50.0);
                    let gully = 4.0 * noise(seed + 2, x, y, 30.0) * smoothstep(14.0, 40.0, d);
                    let head = 0.25 * (y - (sy + 175.0)).max(0.0);
                    if d < 4.0 {
                        channel + floor * smoothstep(2.0, 4.0, d)
                    } else {
                        floor + slope + gully + head
                    }
                }
                "reservoir" => {
                    // 저수지: 출발점 북쪽 호수(깊이 최대 -5m), 물가 모래·풀(+0.6m), 둘레 낮은 산(최고 약 25m)
                    let d = (x - lcx).hypot(y - lcy) - lake_r(x, y);
                    if d < 0.0 {
                        (d * 0.25).max(-5.0)
                    } else {
                        let shore = 0.6 + 0.3 * noise(seed, x, y, 15.0);
                        let hill = (25.0 * smoothstep(12.0, 70.0, d))
                            * (0.75 + 0.25 * noise(seed + 4, x, y, 50.0));
                        // 출발점 쪽(남쪽 주차장·제방)은 평평하게
                        let flat = 1.0 - (1.0 - smoothstep(15.0, 45.0, (x - sx).hypot(y - sy)));
                        shore * smoothstep(0.0, 3.0, d) + hill * flat
                    }
                }
                "river" => {
                    // 굽이치는 강(폭 약 24m, 깊이 -2m), 둔치 +0.6m, 제방 +4m(물길에서 60m 밖)
                    let d = (x - river_x(y)).abs();
                    let bank = 0.6 + 0.3 * noise(seed, x, y, 18.0);
                    let channel = -2.0 * (1.0 - smoothstep(8.0, 14.0, d));
                    let dike = 3.5 * smoothstep(55.0, 65.0, d);
                    if d < 14.0 {
                        channel + bank * smoothstep(8.0, 14.0, d)
                    } else {
                        bank + dike
                    }
                }
                _ => 0.0,
            }
        };
        let h0 = raw(sx, sy);
        let mut h = Vec::with_capacity((nx + 1) * (ny + 1));
        for j in 0..=ny {
            for i in 0..=nx {
                h.push((raw(x0 + i as f64 * c, y0 + j as f64 * c) - h0) as f32);
            }
        }
        let water = match kind {
            "coast" | "river" | "valley" | "reservoir" => Some(Water {
                level0: -h0 + 0.0,
                rise_mps: 0.0,
                max_level: -h0,
            }),
            // 밀물: 갯골부터 차서 20분쯤이면 갯벌 대부분이 잠긴다
            "tidal" => Some(Water {
                level0: -h0 - 1.2,
                rise_mps: 1.2 / 1200.0,
                max_level: -h0 + 0.05,
            }),
            _ => None,
        };
        let mut t = Terrain {
            kind: spec.kind.clone(),
            x0,
            y0,
            cell: c,
            nx,
            ny,
            h,
            water,
            trees: vec![],
            candidates: vec![],
            trails: vec![],
            tree_grid: TreeGrid::default(),
            obstacles: vec![],
        };
        if kind == "forest" {
            t.trails = forest_trails(spec);
        }
        // 계곡 등산로: 물길 옆 바닥(물길에서 7~9m)을 따라 계곡 머리까지
        if kind == "valley" {
            let [_, _, _, y1] = spec.bounds;
            let mut trail = vec![];
            let mut y = sy + 12.0;
            while y < y1 - 15.0 {
                trail.push([valley_x(y) + 8.0, y]);
                y += 6.0;
            }
            t.trails = vec![trail];
        }
        // 계곡·저수지는 물길·호수 자리를 강의 물길 함수처럼 넘긴다(나무·실종자 자리)
        let lake_d = move |x: f64, y: f64| (x - lcx).hypot(y - lcy) - lake_r(x, y);
        t.plant(spec, &river_x, &mx);
        t.place_candidates(spec, &river_x, &mx);
        if kind == "valley" || kind == "reservoir" {
            t.trees.clear();
            t.plant_extra(spec, &valley_x, &lake_d);
            t.place_extra(spec, &valley_x, &lake_d);
        }
        t.index_trees();
        t
    }

    /// 지면 높이(이중 선형 보간, 격자 밖은 가장자리)
    pub fn height(&self, x: f64, y: f64) -> f64 {
        let gx = ((x - self.x0) / self.cell).clamp(0.0, self.nx as f64);
        let gy = ((y - self.y0) / self.cell).clamp(0.0, self.ny as f64);
        let (i, j) = (
            (gx.floor() as usize).min(self.nx - 1),
            (gy.floor() as usize).min(self.ny - 1),
        );
        let (fx, fy) = (gx - i as f64, gy - j as f64);
        let w = self.nx + 1;
        let at = |i: usize, j: usize| self.h[j * w + i] as f64;
        let a = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
        let b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
        a + (b - a) * fy
    }

    /// 그 자리의 수면 높이(물이 땅보다 높을 때만)
    pub fn water_at(&self, x: f64, y: f64, t: f64) -> Option<f64> {
        let w = self.water?.level(t);
        (w > self.height(x, y) + 0.02).then_some(w)
    }

    /// 사람이 보이는 높이(물 위면 수면, 아니면 지면) + 0.3m
    pub fn target_z(&self, x: f64, y: f64, t: f64) -> f64 {
        self.water_at(x, y, t).unwrap_or_else(|| self.height(x, y)) + 0.3
    }

    /// 가장 가까운 등산로까지 거리(m). 등산로가 없으면 무한대
    pub fn trail_dist(&self, x: f64, y: f64) -> f64 {
        self.trails
            .iter()
            .flat_map(|l| l.windows(2))
            .map(|w| seg_dist(w[0], w[1], [x, y]))
            .fold(f64::INFINITY, f64::min)
    }

    /// 출발점이 안전한지: 8m 안에 물(가장 높이 찼을 때)이 없고 6m 안에 나무가 없다(갯벌은 제방 위라 바로 앞이 갯벌)
    pub fn start_safe(&self, sx: f64, sy: f64) -> bool {
        let dry = |x: f64, y: f64| {
            self.water
                .is_none_or(|w| self.height(x, y) > w.max_level + 0.2)
        };
        let mut ok = true;
        for k in 0..16 {
            let a = k as f64 * std::f64::consts::TAU / 16.0;
            for r in [0.0, 4.0, 8.0] {
                ok &= dry(sx + r * a.cos(), sy + r * a.sin());
            }
        }
        ok && !self.trees.iter().any(|t| (t.x - sx).hypot(t.y - sy) < 6.0)
    }

    fn plant(
        &mut self,
        spec: &TerrainSpec,
        river_x: &dyn Fn(f64) -> f64,
        _mx: &dyn Fn(f64) -> f64,
    ) {
        let mut rng = Rng::new(spec.seed ^ 0x7EE5);
        let [x0, y0, x1, y1] = spec.bounds;
        let (sx, sy) = (spec.start[0], spec.start[1]);
        let want = if spec.trees > 0 {
            spec.trees
        } else {
            // 우리나라 산림처럼 수관이 서로 닿게: 산림 약 900그루/ha(6ha 구역), 해안 솔숲·강가 둑은 그보다 성기게
            match spec.kind.as_str() {
                "forest" => 5200,
                "pest" => 2000,
                "coast" => 900,
                "river" => 600,
                _ => 0,
            }
        };
        // 방제 대상 임분: 조림지처럼 약 3m 간격 줄(조금씩 흐트러짐)
        if spec.kind == "pest" && spec.stand.len() >= 3 {
            let sh = if spec.stand_height_m > 0.0 {
                spec.stand_height_m
            } else {
                12.0
            };
            let (mut bx0, mut by0, mut bx1, mut by1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
            for p in &spec.stand {
                bx0 = bx0.min(p[0]);
                by0 = by0.min(p[1]);
                bx1 = bx1.max(p[0]);
                by1 = by1.max(p[1]);
            }
            let gap = 3.0;
            let mut y = by0 + gap * 0.5;
            while y < by1 {
                let mut x = bx0 + gap * 0.5;
                while x < bx1 {
                    let (tx, ty) = (x + rng.range(-0.8, 0.8), y + rng.range(-0.8, 0.8));
                    x += gap;
                    // 군데군데 빈 자리
                    if rng.f() < 0.08 || !crate::spray::inside(&spec.stand, tx, ty) {
                        continue;
                    }
                    let height = rng.range(sh - 1.2, sh + 0.5);
                    let damaged = rng.f() < spec.damaged;
                    self.trees.push(Tree {
                        x: tx,
                        y: ty,
                        base: self.height(tx, ty),
                        trunk_r: rng.range(0.12, 0.2),
                        height,
                        crown_r: rng.range(1.4, 2.0),
                        crown_bottom: height * rng.range(0.45, 0.55),
                        kind: if damaged { 2 } else { 0 },
                    });
                }
                y += gap;
            }
        }
        let stand_n = self.trees.len();
        // 가까운 나무 찾기용 칸(4m): 나무가 많아도 줄기 간격을 빠르게 확인한다
        let mut near: std::collections::HashMap<(i64, i64), Vec<usize>> =
            std::collections::HashMap::new();
        let key = |x: f64, y: f64| ((x / 4.0).floor() as i64, (y / 4.0).floor() as i64);
        for (k, t) in self.trees.iter().enumerate() {
            near.entry(key(t.x, t.y)).or_default().push(k);
        }
        let too_close = |trees: &[Tree],
                         near: &std::collections::HashMap<(i64, i64), Vec<usize>>,
                         x: f64,
                         y: f64,
                         d: f64| {
            let (i, j) = key(x, y);
            (i - 1..=i + 1).any(|a| {
                (j - 1..=j + 1).any(|b| {
                    near.get(&(a, b)).is_some_and(|v| {
                        v.iter()
                            .any(|&k| (trees[k].x - x).hypot(trees[k].y - y) < d)
                    })
                })
            })
        };
        let mut tries = 0;
        while self.trees.len() < want + stand_n && tries < want * 20 {
            tries += 1;
            let (x, y) = (rng.range(x0 + 2.0, x1 - 2.0), rng.range(y0 + 2.0, y1 - 2.0));
            // 출발점 둘레는 비워 둔다
            if (x - sx).hypot(y - sy) < 16.0 {
                continue;
            }
            let g = self.height(x, y);
            if self.water.is_some_and(|w| g < w.max_level + 0.3) {
                continue;
            }
            if spec.open.iter().any(|p| crate::spray::inside(p, x, y)) {
                continue;
            }
            // 등산로 위(폭 약 2m)와 길가에는 나무가 없다
            if !self.trails.is_empty() && self.trail_dist(x, y) < 2.6 {
                continue;
            }
            // 방제 대상 임분: 키가 고른 소나무(일부 피해목)
            let in_stand = spec.stand.len() >= 3 && crate::spray::inside(&spec.stand, x, y);
            if spec.kind == "pest" {
                if in_stand || y < sy + 12.0 {
                    continue;
                }
                if too_close(&self.trees, &near, x, y, 2.6) {
                    continue;
                }
                let sh = if spec.stand_height_m > 0.0 {
                    spec.stand_height_m
                } else {
                    12.0
                };
                let (pine, mut height) = if in_stand {
                    (true, rng.range(sh - 1.2, sh + 0.5))
                } else {
                    let pine = rng.f() < 0.45;
                    (
                        pine,
                        if pine {
                            rng.range(9.0, 15.0)
                        } else {
                            rng.range(8.0, 13.0)
                        },
                    )
                };
                // 임분 둘레 15m 안의 다른 나무는 임분보다 크게 솟지 않게(가장자리 선회 때 걸리지 않게)
                if !in_stand && near_poly(&spec.stand, x, y, 15.0) {
                    height = height.min(sh + 0.3);
                }
                let damaged = in_stand && rng.f() < spec.damaged;
                self.trees.push(Tree {
                    x,
                    y,
                    base: g,
                    trunk_r: rng.range(0.12, 0.22),
                    height,
                    crown_r: if pine {
                        rng.range(1.5, 2.3)
                    } else {
                        rng.range(2.4, 3.6)
                    },
                    crown_bottom: height * rng.range(0.42, 0.55),
                    kind: if damaged {
                        2
                    } else if pine {
                        0
                    } else {
                        1
                    },
                });
                near.entry(key(x, y))
                    .or_default()
                    .push(self.trees.len() - 1);
                continue;
            }
            // 지형마다 나무가 있는 곳·종류
            let (ok, pine_share) = match spec.kind.as_str() {
                // 산 아래는 참나무가 많고 위로 갈수록 소나무(능선)
                "forest" => (true, 0.35 + 0.5 * smoothstep(0.0, 40.0, g)),
                // 해안 솔숲: 모래사장 위 육지(바닷물이 닿지 않는 높이)·절벽 언덕
                "coast" => (g > 2.2, 0.9),
                // 강: 제방 비탈과 둔치 가장자리(물길에서 18~60m)
                "river" => {
                    let d = (x - river_x(y)).abs();
                    ((18.0..62.0).contains(&d) && rng.f() < 0.6, 0.3)
                }
                _ => (false, 0.5),
            };
            if !ok {
                continue;
            }
            // 너무 붙은 나무는 건너뛴다(줄기 간격 2.2m)
            if too_close(&self.trees, &near, x, y, 2.2) {
                continue;
            }
            let pine = rng.f() < pine_share;
            let height = if pine {
                rng.range(9.0, 16.0)
            } else {
                rng.range(8.0, 14.0)
            };
            self.trees.push(Tree {
                x,
                y,
                base: g,
                trunk_r: rng.range(0.12, 0.25),
                height,
                crown_r: if pine {
                    rng.range(1.6, 2.6)
                } else {
                    rng.range(2.4, 3.8)
                },
                crown_bottom: if pine {
                    height * rng.range(0.35, 0.5)
                } else {
                    height * rng.range(0.3, 0.45)
                },
                kind: if pine { 0 } else { 1 },
            });
            near.entry(key(x, y))
                .or_default()
                .push(self.trees.len() - 1);
        }
    }

    /// 산악 계곡·저수지 숲: 계곡은 양쪽 비탈(물길에서 14m 밖, 등산로 위 제외), 저수지는 물가에서 10m 넘게 떨어진 둘레 산
    fn plant_extra(
        &mut self,
        spec: &TerrainSpec,
        valley_x: &dyn Fn(f64) -> f64,
        lake_d: &dyn Fn(f64, f64) -> f64,
    ) {
        let mut rng = Rng::new(spec.seed ^ 0x7EE6);
        let [x0, y0, x1, y1] = spec.bounds;
        let (sx, sy) = (spec.start[0], spec.start[1]);
        let valley = spec.kind == "valley";
        let want = if spec.trees > 0 {
            spec.trees
        } else if valley {
            3600
        } else {
            1800
        };
        let cell = 4.0;
        let mut near: std::collections::HashMap<(i64, i64), Vec<usize>> = Default::default();
        let key = |x: f64, y: f64| ((x / cell).floor() as i64, (y / cell).floor() as i64);
        let mut tries = 0;
        while self.trees.len() < want && tries < want * 20 {
            tries += 1;
            let (x, y) = (rng.range(x0 + 2.0, x1 - 2.0), rng.range(y0 + 2.0, y1 - 2.0));
            if (x - sx).hypot(y - sy) < 18.0 {
                continue;
            }
            let g = self.height(x, y);
            if self.water.is_some_and(|w| g < w.max_level + 0.3) {
                continue;
            }
            let ok = if valley {
                (x - valley_x(y)).abs() > 24.0 && self.trail_dist(x, y) > 2.6
            } else {
                // 둘레 산(지면 2.5m 넘게)에만: 출발점에서 물가까지 풀밭은 트여 있다
                lake_d(x, y) > 10.0 && g > 2.5 && rng.f() < 0.8
            };
            if !ok {
                continue;
            }
            let (kx, ky) = key(x, y);
            let crowded = (-1..=1).any(|dx| {
                (-1..=1).any(|dy| {
                    near.get(&(kx + dx, ky + dy)).is_some_and(|v| {
                        v.iter()
                            .any(|&k| (self.trees[k].x - x).hypot(self.trees[k].y - y) < 2.4)
                    })
                })
            });
            if crowded {
                continue;
            }
            let pine = rng.f() < if valley { 0.4 } else { 0.6 };
            let height = if pine {
                rng.range(9.0, 16.0)
            } else {
                rng.range(8.0, 14.0)
            };
            self.trees.push(Tree {
                x,
                y,
                base: g,
                trunk_r: rng.range(0.12, 0.25),
                height,
                crown_r: if pine {
                    rng.range(1.6, 2.6)
                } else {
                    rng.range(2.4, 3.8)
                },
                crown_bottom: height * rng.range(0.3, 0.5),
                kind: if pine { 0 } else { 1 },
            });
            near.entry((kx, ky)).or_default().push(self.trees.len() - 1);
        }
    }

    /// 실종자 후보 자리 — 계곡: 절반은 등산로에서 20m 안(길 잃은 등산객), 나머지는 물가·비탈(추락·조난).
    /// 저수지: 물가(낚시터) 또는 물 위(빠진 사람), 일부는 둘레 산
    fn place_extra(
        &mut self,
        spec: &TerrainSpec,
        valley_x: &dyn Fn(f64) -> f64,
        lake_d: &dyn Fn(f64, f64) -> f64,
    ) {
        let mut rng = Rng::new(spec.seed ^ 0xCA5F);
        let [x0, y0, x1, y1] = spec.bounds;
        let (sx, sy) = (spec.start[0], spec.start[1]);
        let mut out: Vec<[f64; 2]> = vec![];
        let mut tries = 0;
        while out.len() < 18 && tries < 20000 {
            tries += 1;
            let (x, y) = (
                rng.range(x0 + 10.0, x1 - 10.0),
                rng.range(y0 + 10.0, y1 - 10.0),
            );
            if (x - sx).hypot(y - sy) < 40.0
                || out.iter().any(|p| (p[0] - x).hypot(p[1] - y) < 25.0)
            {
                continue;
            }
            let g = self.height(x, y);
            let w = self.water.map_or(0.0, |w| w.max_level);
            let ok = if spec.kind == "valley" {
                if out.len().is_multiple_of(2) {
                    (3.0..20.0).contains(&self.trail_dist(x, y))
                } else {
                    (x - valley_x(y)).abs() < 45.0 && g > w
                }
            } else {
                let d = lake_d(x, y);
                match out.len() % 3 {
                    0 => (0.5..8.0).contains(&d),
                    1 => (-6.0..-1.0).contains(&d),
                    _ => d > 15.0 && d < 60.0,
                }
            };
            if ok {
                out.push([x, y]);
            }
        }
        self.candidates = out;
    }

    fn place_candidates(
        &mut self,
        spec: &TerrainSpec,
        river_x: &dyn Fn(f64) -> f64,
        mx: &dyn Fn(f64) -> f64,
    ) {
        let mut rng = Rng::new(spec.seed ^ 0xCA5E);
        let [x0, y0, x1, y1] = spec.bounds;
        let (sx, sy) = (spec.start[0], spec.start[1]);
        let mut out: Vec<[f64; 2]> = vec![];
        let mut tries = 0;
        while out.len() < 18 && tries < 20000 {
            tries += 1;
            let (x, y) = (
                rng.range(x0 + 10.0, x1 - 10.0),
                rng.range(y0 + 10.0, y1 - 10.0),
            );
            if (x - sx).hypot(y - sy) < 40.0
                || out.iter().any(|p| (p[0] - x).hypot(p[1] - y) < 25.0)
            {
                continue;
            }
            let g = self.height(x, y);
            let wet = self.water.is_some_and(|w| g < w.max_level - 0.05);
            let ok = match spec.kind.as_str() {
                // 산: 비탈·계곡 아무 데나(나무 밑일 수 있음). 길 잃은 등산객이 많아 절반은 등산로에서 35m 안
                "forest" => {
                    out.len() % 2 == 1 || self.trails.is_empty() || {
                        let d = self.trail_dist(x, y);
                        (3.0..35.0).contains(&d)
                    }
                }
                // 해안: 모래사장·갯바위(물가 15m 안 육지) 또는 얕은 물
                "coast" => {
                    let w = self.water.map_or(0.0, |w| w.max_level);
                    (g > w - 1.0 && g < w + 1.5) || (mx(x) > sx + 50.0 && g > w)
                }
                // 갯벌: 제방에서 30m 넘게 나간 갯벌 위(밀물에 고립)
                "tidal" => y > sy + 30.0 && self.water.is_some_and(|w| g > w.level0 + 0.4),
                // 강: 둔치·모래톱·물가
                "river" => (x - river_x(y)).abs() < 30.0,
                _ => !wet,
            };
            if ok {
                out.push([x, y]);
            }
        }
        self.candidates = out;
    }

    fn index_trees(&mut self) {
        use crate::damage::{Obstacle, ObstacleKind};
        self.obstacles = self
            .trees
            .iter()
            .flat_map(|t| {
                [
                    Obstacle {
                        kind: ObstacleKind::Tree,
                        base: t.base - 0.5,
                        x: t.x,
                        y: t.y,
                        radius: t.trunk_r,
                        height: t.base + t.crown_bottom,
                    },
                    Obstacle {
                        kind: ObstacleKind::Tree,
                        base: t.base + t.crown_bottom,
                        x: t.x,
                        y: t.y,
                        radius: t.crown_r * 0.6,
                        height: t.base + t.height,
                    },
                ]
            })
            .collect();
        let cell = 8.0;
        let nx = ((self.nx as f64 * self.cell) / cell).ceil().max(1.0) as usize;
        let ny = ((self.ny as f64 * self.cell) / cell).ceil().max(1.0) as usize;
        let mut cells = vec![vec![]; nx * ny];
        for (k, t) in self.trees.iter().enumerate() {
            let i = (((t.x - self.x0) / cell).floor().max(0.0) as usize).min(nx - 1);
            let j = (((t.y - self.y0) / cell).floor().max(0.0) as usize).min(ny - 1);
            cells[j * nx + i].push(k as u32);
        }
        self.tree_grid = TreeGrid {
            x0: self.x0,
            y0: self.y0,
            cell,
            nx,
            ny,
            cells,
        };
    }

    /// (x, y) 둘레 나무 꼭대기 높이(절대 높이 m): 수관 가장자리에서 2m 안쪽까지 오는 나무 중 가장 높은 꼭대기.
    /// 나무 사이 빈틈이나 원뿔 수관 비탈에서 값이 툭툭 튀지 않게(조종자가 보는 "숲 위 높이"처럼) 둘레의 꼭대기를 쓴다.
    /// 둘레에 나무가 없으면 None
    pub fn canopy_top(&self, x: f64, y: f64) -> Option<f64> {
        let g = &self.tree_grid;
        if g.cells.is_empty() {
            return None;
        }
        let pad = 8.0;
        let ci = |x: f64| (((x - g.x0) / g.cell).floor().max(0.0) as usize).min(g.nx - 1);
        let cj = |y: f64| (((y - g.y0) / g.cell).floor().max(0.0) as usize).min(g.ny - 1);
        let mut best: Option<f64> = None;
        for j in cj(y - pad)..=cj(y + pad) {
            for i in ci(x - pad)..=ci(x + pad) {
                for &k in &g.cells[j * g.nx + i] {
                    let t = &self.trees[k as usize];
                    if (t.x - x).hypot(t.y - y) > t.crown_r + 2.0 {
                        continue;
                    }
                    let top = t.base + t.height;
                    best = Some(best.map_or(top, |b: f64| b.max(top)));
                }
            }
        }
        best
    }

    /// 땅 위 선분 p→q(사람이 걷는 길)가 나무 줄기에서 `margin`(m) 넘게 떨어져 있는지(줄기를 뚫고 지나가지 않게)
    pub fn trunks_clear(&self, p: [f64; 2], q: [f64; 2], margin: f64) -> bool {
        let g = &self.tree_grid;
        if g.cells.is_empty() {
            return true;
        }
        let pad = margin + 0.5;
        let ci = |x: f64| (((x - g.x0) / g.cell).floor().max(0.0) as usize).min(g.nx - 1);
        let cj = |y: f64| (((y - g.y0) / g.cell).floor().max(0.0) as usize).min(g.ny - 1);
        let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
        let l2 = dx * dx + dy * dy;
        for j in cj(p[1].min(q[1]) - pad)..=cj(p[1].max(q[1]) + pad) {
            for i in ci(p[0].min(q[0]) - pad)..=ci(p[0].max(q[0]) + pad) {
                for &k in &g.cells[j * g.nx + i] {
                    let t = &self.trees[k as usize];
                    let s = if l2 < 1e-9 {
                        0.0
                    } else {
                        (((t.x - p[0]) * dx + (t.y - p[1]) * dy) / l2).clamp(0.0, 1.0)
                    };
                    let (cx, cy) = (p[0] + dx * s, p[1] + dy * s);
                    if (cx - t.x).hypot(cy - t.y) < t.trunk_r + margin {
                        return false;
                    }
                }
            }
        }
        true
    }

    /// 점 (x, y)가 나무 줄기 안이나 `margin` 안이면, 가장 가까운 줄기에서 바깥으로 밀어낸 자리(아니면 그대로)
    pub fn out_of_trunks(&self, p: [f64; 2], margin: f64) -> [f64; 2] {
        let mut p = p;
        // 줄기 둘이 붙어 있을 수 있어 몇 번 되풀이
        for _ in 0..4 {
            let g = &self.tree_grid;
            if g.cells.is_empty() {
                return p;
            }
            let ci = |x: f64| (((x - g.x0) / g.cell).floor().max(0.0) as usize).min(g.nx - 1);
            let cj = |y: f64| (((y - g.y0) / g.cell).floor().max(0.0) as usize).min(g.ny - 1);
            let mut moved = false;
            for j in cj(p[1] - 1.0)..=cj(p[1] + 1.0) {
                for i in ci(p[0] - 1.0)..=ci(p[0] + 1.0) {
                    for &k in &g.cells[j * g.nx + i] {
                        let t = &self.trees[k as usize];
                        let (dx, dy) = (p[0] - t.x, p[1] - t.y);
                        let d = dx.hypot(dy);
                        let need = t.trunk_r + margin;
                        if d < need {
                            let (ux, uy) = if d < 1e-6 {
                                (1.0, 0.0)
                            } else {
                                (dx / d, dy / d)
                            };
                            p = [t.x + ux * (need + 0.05), t.y + uy * (need + 0.05)];
                            moved = true;
                        }
                    }
                }
            }
            if !moved {
                break;
            }
        }
        p
    }

    /// 선분 p→q를 나무 수관이 가리는지(열화상이면 잎 사이로 일부 보이게 수관을 60%로)
    pub fn occluded(&self, p: [f64; 3], q: [f64; 3], thermal: bool) -> bool {
        let g = &self.tree_grid;
        if g.cells.is_empty() {
            return false;
        }
        let shrink = if thermal { 0.6 } else { 1.0 };
        let pad = 4.0;
        let (ax, bx) = (p[0].min(q[0]) - pad, p[0].max(q[0]) + pad);
        let (ay, by) = (p[1].min(q[1]) - pad, p[1].max(q[1]) + pad);
        let ci = |x: f64| (((x - g.x0) / g.cell).floor().max(0.0) as usize).min(g.nx - 1);
        let cj = |y: f64| (((y - g.y0) / g.cell).floor().max(0.0) as usize).min(g.ny - 1);
        for j in cj(ay)..=cj(by) {
            for i in ci(ax)..=ci(bx) {
                for &k in &g.cells[j * g.nx + i] {
                    if self.trees[k as usize].blocks(p, q, shrink) {
                        return true;
                    }
                }
            }
        }
        false
    }

    /// 지면(물 포함)을 처음 만나는 점: 카메라 조준선(`dir` 단위 벡터)을 따라 0.5m씩(최대 `max_m`)
    pub fn ray_hit(
        &self,
        from: [f64; 3],
        dir: [f64; 3],
        t_now: f64,
        max_m: f64,
    ) -> Option<[f64; 3]> {
        let mut s = 0.0;
        while s < max_m {
            s += 0.5;
            let p = [
                from[0] + dir[0] * s,
                from[1] + dir[1] * s,
                from[2] + dir[2] * s,
            ];
            let g = self
                .water
                .map(|w| w.level(t_now))
                .unwrap_or(f64::MIN)
                .max(self.height(p[0], p[1]));
            if p[2] <= g {
                return Some([p[0], p[1], g]);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(kind: &str) -> TerrainSpec {
        TerrainSpec {
            kind: kind.into(),
            seed: 3,
            bounds: [-120.0, -20.0, 120.0, 220.0],
            cell_m: 2.0,
            start: [0.0, -2.0],
            ..Default::default()
        }
    }

    #[test]
    fn start_is_zero_and_shapes_make_sense() {
        for k in ["forest", "coast", "tidal", "river", "valley", "reservoir"] {
            let t = Terrain::generate(&spec(k));
            assert!(
                t.height(0.0, -2.0).abs() < 0.05,
                "{k}: 출발점 높이 {}",
                t.height(0.0, -2.0)
            );
            assert!(t.candidates.len() >= 6, "{k}: 후보 {}", t.candidates.len());
        }
        let f = Terrain::generate(&spec("forest"));
        assert!(
            f.height(0.0, 200.0) > 25.0,
            "산 위가 높다 {}",
            f.height(0.0, 200.0)
        );
        assert!(f.trees.len() > 800, "숲 나무 {}", f.trees.len());
        let c = Terrain::generate(&spec("coast"));
        assert!(c.water_at(0.0, 180.0, 0.0).is_some(), "북쪽은 바다");
        assert!(c.water_at(0.0, 20.0, 0.0).is_none(), "남쪽은 육지");
        let r = Terrain::generate(&spec("river"));
        let wet = (-60..60)
            .filter(|x| r.water_at(*x as f64 * 2.0, 100.0, 0.0).is_some())
            .count();
        assert!(wet > 5 && wet < 30, "강폭(칸) {wet}");
        // 모든 지형에서 출발점 둘레(10m)는 마른 땅
        for k in ["forest", "coast", "tidal", "river", "valley", "reservoir"] {
            let t = Terrain::generate(&spec(k));
            for (dx, dy) in [
                (0.0, 0.0),
                (10.0, 0.0),
                (-10.0, 0.0),
                (0.0, 10.0),
                (0.0, -10.0),
            ] {
                assert!(
                    t.water_at(dx, -2.0 + dy, 1300.0).is_none(),
                    "{k}: 출발점 둘레 물 ({dx},{dy})"
                );
            }
        }
    }

    #[test]
    fn tide_rises_over_the_flats() {
        let t = Terrain::generate(&spec("tidal"));
        let w = t.water.unwrap();
        assert!(w.level(1200.0) > w.level(0.0) + 1.0);
        // 처음에는 갯벌 대부분이 드러나고 20분 뒤에는 대부분 잠긴다
        let wet = |s: f64| {
            (0..40)
                .flat_map(|i| (0..40).map(move |j| (i, j)))
                .filter(|(i, j)| {
                    t.water_at(-80.0 + *i as f64 * 4.0, 40.0 + *j as f64 * 4.0, s)
                        .is_some()
                })
                .count()
        };
        assert!(wet(0.0) < 600, "처음 잠긴 곳 {}", wet(0.0));
        assert!(wet(1300.0) > 1200, "밀물 뒤 잠긴 곳 {}", wet(1300.0));
    }

    /// 기체는 비탈 지면 위에 내려앉고, 바다에 내려가면 물에 빠져 추락한다
    #[test]
    fn drone_lands_on_slopes_and_sinks_in_water() {
        use crate::damage::{DamageKind, ObstacleKind};
        use crate::input::Sticks;
        use crate::sim::Sim;
        use std::sync::Arc;
        let af = crate::airframe::test_airframe();
        let descend = Sticks {
            throttle: -1.0,
            ..Default::default()
        };
        // 산비탈(지면 40m쯤): 지면 3m 위에서 스로틀을 내리면 그 지면에 내려앉는다
        let f = Arc::new(Terrain::generate(&spec("forest")));
        let (x, y) = (0.0, 150.0);
        let g = f.height(x, y);
        assert!(g > 10.0);
        let mut sim = Sim::new(af.clone(), [x, y], 0.0);
        sim.terrain = Some(f.clone());
        sim.state.position.z = g + af.skid_height_m + 3.0;
        sim.state.on_ground = false;
        sim.set_sticks(descend);
        sim.step_n(6000);
        assert!(sim.state.on_ground, "지면에 닿음");
        assert!(sim.agl_m().abs() < 0.1, "지면 위 높이 {}", sim.agl_m());
        assert!(!sim.state.crashed, "{:?}", sim.damage.events);
        // 바다: 수면 3m 위에서 내려가면 물에 빠져 추락
        let c = Arc::new(Terrain::generate(&spec("coast")));
        let (x, y) = (0.0, 190.0);
        let w = c.water_at(x, y, 0.0).expect("바다");
        let mut sim = Sim::new(af, [x, y], 0.0);
        sim.terrain = Some(c);
        sim.state.position.z = w + 3.5;
        sim.state.on_ground = false;
        sim.set_sticks(descend);
        sim.step_n(6000);
        assert!(sim.state.crashed, "물에 빠짐");
        assert!(sim
            .damage
            .events
            .iter()
            .any(|e| e.kind == DamageKind::Crash && e.what == ObstacleKind::Water));
    }

    /// 갯벌에 내려앉아 있으면 밀물이 차올라 잠겨 추락한다
    #[test]
    fn landed_drone_is_submerged_by_the_tide() {
        use crate::damage::ObstacleKind;
        use crate::sim::Sim;
        let t = std::sync::Arc::new(Terrain::generate(&spec("tidal")));
        // 처음에는 드러나 있고 나중에 잠기는 자리
        let (x, y) = (-30..30)
            .flat_map(|i| (20..60).map(move |j| (i as f64 * 2.0, j as f64 * 2.0)))
            .find(|&(x, y)| t.water_at(x, y, 0.0).is_none() && t.water_at(x, y, 1300.0).is_some())
            .expect("밀물에 잠기는 갯벌");
        let mut sim = Sim::new(crate::airframe::test_airframe(), [x, y], 0.0);
        sim.terrain = Some(t.clone());
        sim.state.position.z = t.height(x, y) + sim.airframe.skid_height_m;
        sim.step_n(100);
        assert!(!sim.state.crashed, "아직 물이 없음");
        sim.terrain_t0 = 1300.0;
        sim.step_n(100);
        assert!(sim.state.crashed);
        assert!(sim
            .damage
            .events
            .iter()
            .any(|e| e.what == ObstacleKind::Water));
    }

    #[test]
    fn crowns_hide_what_is_under_them() {
        let t = Terrain::generate(&spec("forest"));
        let tr = t.trees[0];
        let under = [tr.x + 0.5, tr.y, tr.base + 0.3];
        let above = [tr.x, tr.y - 3.0, tr.base + tr.height + 20.0];
        assert!(t.occluded(above, under, false), "수관 밑은 가려진다");
        // 수관 밖 먼 곳은 안 가린다(나무 없는 출발점 쪽)
        assert!(!t.occluded([0.0, -2.0, 15.0], [0.0, 4.0, 0.3], false));
    }

    /// 무작위 지형(vary): seed마다 생김새가 바뀌고, 출발점은 (대부분) 물·나무에서 떨어져 있다
    #[test]
    fn varied_terrain_changes_and_keeps_start_safe() {
        for kind in ["forest", "coast", "tidal", "river", "valley", "reservoir"] {
            let mut safe = 0;
            let mut terr = vec![];
            for seed in 1..=10u64 {
                let mut sp = spec(kind);
                sp.vary = true;
                sp.seed = seed * 7919;
                let t = Terrain::generate(&sp);
                if t.start_safe(0.0, -2.0) {
                    safe += 1;
                }
                terr.push(t);
            }
            // 두 지형의 격자점 높이 차이(평균, m)
            let diff = |a: &Terrain, b: &Terrain| {
                a.h.iter()
                    .zip(&b.h)
                    .map(|(p, q)| (p - q).abs() as f64)
                    .sum::<f64>()
                    / a.h.len() as f64
            };
            let d = diff(&terr[0], &terr[1]).min(diff(&terr[2], &terr[3]));
            eprintln!("{kind}: 안전 {safe}/10, 지형 차이 평균 {d:.2}m");
            assert!(safe >= 7, "{kind}: 출발점 안전 {safe}/10");
            assert!(d > 0.15, "{kind}: seed로 지형이 바뀌지 않음");
        }
    }

    /// 산림 등산로: 출발점 가까이에서 시작해 위로 오르고, 길 위에는 나무가 없고, 실종자 자리 절반은 길 가까이
    #[test]
    fn forest_has_trails_without_trees() {
        let t = Terrain::generate(&spec("forest"));
        assert_eq!(t.trails.len(), 2);
        let main = &t.trails[0];
        assert!(main[0][1] < 20.0 && main.last().unwrap()[1] > 150.0);
        assert!(t.trees.iter().all(|r| t.trail_dist(r.x, r.y) >= 2.6));
        let near = t
            .candidates
            .iter()
            .filter(|p| t.trail_dist(p[0], p[1]) < 35.0)
            .count();
        assert!(
            near * 2 >= t.candidates.len(),
            "길 가까이 {near}/{}",
            t.candidates.len()
        );
        // 다른 지형에는 등산로가 없다
        assert!(Terrain::generate(&spec("coast")).trails.is_empty());
    }
}
