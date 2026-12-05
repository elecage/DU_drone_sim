// 로터 하강풍(다운워시)과 지면 유출류(아웃워시)의 간단한 모델. 화면 효과(술·풍향계)에만 쓴다.
//
// - 회전면 유도속도 v_i = √(T / 2ρA) (운동량 이론), 아래로 내려가며 후류는 약 1.8배까지 빨라지고 퍼진다.
// - 후류는 아래로 갈수록 넓어지고(폭 ∝ 거리) 속도는 면적에 반비례해 줄어든다.
// - 땅에 닿은 후류는 사방으로 퍼지는 바람(지면 유출류)이 되어, 낮게 떠 있을수록 옆의 콘까지 세게 분다.
//
// 좌표: ENU(m), 결과도 ENU 공기 속도(m/s).

const RHO = 1.225;

export interface WashSource {
  /** 회전면 중심 위치(ENU) */
  x: number;
  y: number;
  z: number;
  /** 전체 추력(N) */
  thrust: number;
  /** 회전면 전체 면적(m²)과 기체 전체를 덮는 등가 반지름(m) */
  diskArea: number;
  radius: number;
}

/** 점 (px, py, pz)에서 로터 하강풍·지면 유출류에 의한 공기 속도 */
export function washAt(src: WashSource, px: number, py: number, pz: number): [number, number, number] {
  if (src.thrust <= 1) return [0, 0, 0];
  const vi = Math.sqrt(src.thrust / (2 * RHO * src.diskArea));
  const vw = 1.8 * vi; // 발달한 후류 속도
  const r0 = 0.85 * src.radius;
  const wakeR = (dz: number) => r0 + 0.12 * Math.max(0, dz);
  const wakeV = (dz: number) => vw * (r0 / wakeR(dz)) ** 2;

  const dx = px - src.x;
  const dy = py - src.y;
  const d = Math.hypot(dx, dy);
  let ax = 0;
  let ay = 0;
  let az = 0;

  // 하강풍 기둥(점이 회전면 아래)
  const dz = src.z - pz;
  if (dz > 0) {
    const rw = wakeR(dz);
    az -= wakeV(dz) * Math.exp(-((d / rw) ** 2));
  }

  // 지면 유출류: 땅에 닿은 후류가 바깥으로 퍼진다. 땅에 가까울수록 세다.
  const h = Math.max(0.2, src.z);
  const rg = wakeR(h);
  const vg = wakeV(h);
  if (d > 1e-3) {
    // 벽면 분류: 바깥으로 갈수록 1/r 로 약해지고, 땅에서 높을수록 약하다
    const radial = d < rg ? d / rg : rg / d;
    const u = 0.9 * vg * radial * Math.exp(-Math.max(0, pz) / 1.5);
    ax += (dx / d) * u;
    ay += (dy / d) * u;
  }
  return [ax, ay, az];
}
