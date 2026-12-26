// 균열 폭 측정: 보고한 자리에서 찍은 확대 사진에 노란 눈금을 맞추면 픽셀 수 × 픽셀 크기로 폭이 나온다.
// 아래 띠는 눈금과 같은 폭의 곧은 선을 같은 카메라로 찍은 모습이라, 픽셀보다 가는 균열은 진하기를 견주어 맞춘다.
import { useEffect, useRef } from "react";
import type { InspectStats } from "../sim/protocol";
import { coverage, crackCenter, crackPx, photoCols, pixelMm } from "../scenario/crackPhoto";
import { isPhone } from "./phone/usePhone";

const START_PX = 8;

export function CrackMeasure({
  d,
  seed,
  value,
  onChange,
  done,
}: {
  d: InspectStats["defects"][number];
  seed: number;
  /** 측정한 폭(mm) */
  value?: number;
  onChange: (mm: number) => void;
  /** 등급을 답했으면 눈금을 멈추고 실제 폭을 보여 준다 */
  done: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mm = pixelMm(d.dist_m ?? 3, d.zoom ?? 1);
  const px = crackPx(d.width_mm, d.dist_m ?? 3, d.zoom ?? 1, d.oblique_deg ?? 0);
  const cols = photoCols(px);
  const max = cols * 0.8;
  const gap = Math.min(max, value === undefined ? START_PX : value / mm);
  const rows = isPhone() ? 9 : 13;
  const strip = 4;
  const set = (v: number) => onChange(Math.min(max, Math.max(0.1, Math.round(v * 10) / 10)) * mm);

  // 균열 가운데(사진 픽셀): 결함마다 픽셀 격자에 걸치는 자리가 조금씩 다르다
  const center = cols / 2 + ((seed * 0.37 + 0.13) % 1) * 0.8 - 0.4;

  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const S = c.width / cols; // 사진 픽셀 하나를 화면에 그리는 크기
    const cell = c.width / 48;
    const mid = (rows - 1) / 2;
    let s = seed * 9301 + 49297;
    const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const paint = (x: number, y: number, h: number, dark: number, noise: number) => {
      const v = Math.round((172 + noise) * (1 - dark) + 34 * dark);
      g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      g.fillRect(x * S, y, S + 0.5, h + 0.5);
    };
    for (let r = 0; r < rows; r++) {
      const m = crackCenter(r, mid, center);
      for (let i = 0; i < cols; i++) paint(i, r * cell, cell, coverage(i, m - px / 2, m + px / 2), rnd() * 14 - 7);
    }
    const y0 = rows * cell + 4;
    g.fillStyle = "#14181c";
    g.fillRect(0, rows * cell, c.width, 4);
    for (let i = 0; i < cols; i++) paint(i, y0, strip * cell, coverage(i, center - gap / 2, center + gap / 2), 0);
    // 눈금: 재는 줄(가운데) 위아래로 선 두 개
    for (const [pad, color] of [
      [2, "#14181c"],
      [0, "#ffd23c"],
    ] as const) {
      g.fillStyle = color;
      for (const e of [-1, 1]) {
        const x = (center + (e * gap) / 2) * S;
        // 안쪽 가장자리가 재는 자리다: 테두리는 바깥쪽으로만 두른다
        g.fillRect(e < 0 ? x - 5 - pad : x, (mid - 2) * cell - pad, 5 + pad, 5 * cell + 2 * pad);
        g.fillRect(e < 0 ? x - 40 - pad : x + 5, (mid + 0.5) * cell - 2 - pad, 35 + pad, 4 + 2 * pad);
      }
    }
  }, [center, cols, gap, px, rows, seed]);

  const drag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (done || !(e.buttons & 1)) return;
    const b = e.currentTarget.getBoundingClientRect();
    set(Math.abs(((e.clientX - b.left) / b.width) * cols - center) * 2);
  };
  return (
    <div className="crack-measure" role="group" aria-label="균열 폭 측정">
      <div className="muted small">
        확대 사진 — {d.dist_m?.toFixed(1) ?? "—"}m · 줌 {(d.zoom ?? 1).toFixed(0)}배 · 픽셀 하나 {mm.toFixed(3)}mm
      </div>
      {value === undefined ? (
        !done && (
          <div className="small">노란 눈금을 균열 양쪽 가장자리에 맞추세요. 아래 기준선과 굵기·진하기를 견주세요.</div>
        )
      ) : (
        <div className="small">
          {(value / mm).toFixed(1)}픽셀 × {mm.toFixed(3)}mm = <strong>{value.toFixed(2)}mm</strong>
        </div>
      )}
      <canvas
        ref={ref}
        width={672}
        height={(rows + strip) * 14 + 4}
        aria-label="균열 확대 사진. 아래 띠는 눈금과 같은 폭의 기준선"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={drag}
      />
      {!done && (
        <div className="row">
          <button className="mini" aria-label="눈금 좁게" onClick={() => set(gap - 0.1)}>
            −
          </button>
          <input
            type="range"
            aria-label="눈금 폭(픽셀)"
            min={0.1}
            max={max}
            step={0.1}
            value={gap}
            onChange={(e) => set(Number(e.target.value))}
            // 초점이 남으면 숫자키 답과 비행 키가 막힌다
            onPointerUp={(e) => e.currentTarget.blur()}
          />
          <button className="mini" aria-label="눈금 넓게" onClick={() => set(gap + 0.1)}>
            ＋
          </button>
        </div>
      )}
      {done ? (
        <div className="small">
          실제 폭 {d.width_mm.toFixed(2)}mm
          {value !== undefined && ` · 차이 ${Math.abs(value - d.width_mm).toFixed(2)}mm`}
          {(d.oblique_deg ?? 0) > 15 && " · 비스듬히 찍어 실제보다 좁게 보입니다"}
        </div>
      ) : (
        <div className="muted small">
          {(2 * mm).toFixed(2)}mm보다 가는 균열은 이 사진으로 정확히 측정하기 어렵습니다. 더 가까이 가거나 줌을 올려
          다시 보고하면 사진이 바뀝니다.
        </div>
      )}
    </div>
  );
}
