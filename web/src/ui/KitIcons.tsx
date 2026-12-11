// 부품함·공구 벽 그림(SVG): 실제 부품·공구 모양을 단순하게 그려 고르기 쉽게 한다.
import type { IconKey } from "../build/kit";
import type { Tool } from "../build/assembly";

const S = { width: 56, height: 56, viewBox: "0 0 64 64" } as const;

function Prop({ dir, big }: { dir: 1 | -1; big?: boolean }) {
  const r = big ? 30 : 26;
  return (
    <g>
      <path
        d={`M32,32 C${32 - 6 * dir},${32 - r * 0.4} ${32 - 3 * dir},${32 - r} ${32 + 4 * dir},${32 - r} C${32 + 7 * dir},${32 - r * 0.6} ${32 + 4 * dir},${32 - 8} 32,32 Z`}
        fill="#4aa3f0"
        stroke="#1d5f99"
      />
      <path
        d={`M32,32 C${32 + 6 * dir},${32 + r * 0.4} ${32 + 3 * dir},${32 + r} ${32 - 4 * dir},${32 + r} C${32 - 7 * dir},${32 + r * 0.6} ${32 - 4 * dir},${32 + 8} 32,32 Z`}
        fill="#4aa3f0"
        stroke="#1d5f99"
      />
      <circle cx="32" cy="32" r="5" fill="#cfd3d7" stroke="#555" />
      <path
        d={dir > 0 ? "M48,14 A20,20 0 0 1 54,30" : "M16,14 A20,20 0 0 0 10,30"}
        stroke="#ffb347"
        strokeWidth="3"
        fill="none"
      />
      <path d={dir > 0 ? "M54,30 l-6,-3 l6,-4 z" : "M10,30 l6,-3 l-6,-4 z"} fill="#ffb347" />
    </g>
  );
}

function Board({ color, label }: { color: string; label: string }) {
  return (
    <g>
      <rect x="10" y="10" width="44" height="44" rx="3" fill={color} stroke="#222" />
      {[14, 50].map((x) => [14, 50].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.5" fill="#d9b44a" />))}
      {[0, 1, 2].map((k) => (
        <rect key={k} x={19 + k * 5} y="47" width="3.5" height="5" fill="#d9b44a" />
      ))}
      <rect x="25" y="25" width="14" height="14" fill="#111" />
      <text x="32" y="22" fontSize="7" fill="#eee" textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

export function KitIcon({ icon }: { icon: IconKey }) {
  switch (icon) {
    case "frame":
      return (
        <svg {...S} aria-hidden>
          <g stroke="#1b1c1f" strokeWidth="7" strokeLinecap="round">
            <line x1="10" y1="10" x2="54" y2="54" />
            <line x1="54" y1="10" x2="10" y2="54" />
          </g>
          <rect x="24" y="18" width="16" height="28" rx="2" fill="#2e3034" stroke="#555" />
          {[
            [10, 10],
            [54, 10],
            [10, 54],
            [54, 54],
          ].map(([x, y]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r="6" fill="#2e3034" stroke="#555" />
          ))}
        </svg>
      );
    case "motor":
      return (
        <svg {...S} aria-hidden>
          <rect x="16" y="34" width="32" height="10" rx="2" fill="#2a2b2e" />
          <rect x="18" y="30" width="28" height="5" fill="#b8692a" />
          <rect x="15" y="14" width="34" height="18" rx="3" fill="#c0242d" stroke="#7a1218" />
          {[20, 27, 34, 41].map((x) => (
            <rect key={x} x={x} y="19" width="4" height="6" fill="#111" />
          ))}
          <rect x="30" y="6" width="4" height="9" fill="#cfd3d7" />
          {[0, 1, 2].map((k) => (
            <line key={k} x1={26 + k * 6} y1="44" x2={24 + k * 8} y2="58" stroke="#111" strokeWidth="2" />
          ))}
        </svg>
      );
    case "esc4in1":
      return (
        <svg {...S} aria-hidden>
          <Board color="#16351f" label="4in1" />
        </svg>
      );
    case "pdb":
      return (
        <svg {...S} aria-hidden>
          <Board color="#1d2a4a" label="PDB" />
        </svg>
      );
    case "pm":
      // 전원 모듈: XT60 두 개 사이 기판 + 6핀 GH 케이블
      return (
        <svg {...S} aria-hidden>
          <rect x="18" y="20" width="28" height="20" rx="2" fill="#2a2e6b" stroke="#111" />
          <rect x="4" y="24" width="14" height="12" rx="2" fill="#e7c21a" stroke="#8a7310" />
          <rect x="46" y="24" width="14" height="12" rx="2" fill="#e7c21a" stroke="#8a7310" />
          <path d="M32,40 C32,50 40,52 48,54" stroke="#151515" strokeWidth="3" fill="none" />
          <rect x="46" y="50" width="10" height="7" fill="#f2f2f2" stroke="#777" />
          <text x="32" y="33" fontSize="8" fill="#eee" textAnchor="middle">
            PM
          </text>
        </svg>
      );
    case "inverter":
      return (
        <svg {...S} aria-hidden>
          <rect x="20" y="24" width="24" height="14" rx="2" fill="#1b5e3a" stroke="#111" />
          <path d="M4,31 h16 M44,31 h16" stroke="#f1c40f" strokeWidth="3" />
          <text x="32" y="34" fontSize="8" fill="#eee" textAnchor="middle">
            INV
          </text>
        </svg>
      );
    case "encoder":
      return (
        <svg {...S} aria-hidden>
          <rect x="22" y="14" width="22" height="36" rx="2" fill="#3a3a3a" stroke="#111" />
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <path key={k} d={`M6,${18 + k * 5} h16`} stroke="#f2f2f2" strokeWidth="1.5" />
          ))}
          <path d="M44,32 h16" stroke="#f1c40f" strokeWidth="3" />
          <text x="33" y="35" fontSize="7" fill="#eee" textAnchor="middle">
            PPM
          </text>
        </svg>
      );
    case "fc":
      return (
        <svg {...S} aria-hidden>
          <Board color="#151515" label="FC" />
          <path d="M32,26 l6,8 h-4 v6 h-4 v-6 h-4 z" fill="#e8762b" />
        </svg>
      );
    case "pixhawk":
      return (
        <svg {...S} aria-hidden>
          <rect x="16" y="6" width="32" height="52" rx="4" fill="#c7ccd1" stroke="#777" />
          <rect x="16" y="14" width="32" height="8" fill="#e8762b" />
          <path d="M32,30 l6,8 h-4 v10 h-4 v-10 h-4 z" fill="#111" />
        </svg>
      );
    case "esc":
      return (
        <svg {...S} aria-hidden>
          <rect x="14" y="20" width="36" height="16" rx="3" fill="#1d3c8c" stroke="#0d1d47" />
          {[0, 1, 2].map((k) => (
            <line key={k} x1="50" y1={23 + k * 5} x2="60" y2={23 + k * 5} stroke="#111" strokeWidth="2" />
          ))}
          <line x1="14" y1="24" x2="4" y2="24" stroke="#c8201e" strokeWidth="3" />
          <line x1="14" y1="31" x2="4" y2="31" stroke="#151515" strokeWidth="3" />
          <line x1="24" y1="36" x2="24" y2="50" stroke="#f2f2f2" strokeWidth="1.5" />
        </svg>
      );
    case "pigtail":
      return (
        <svg {...S} aria-hidden>
          <path d="M6,20 C24,20 24,34 38,34" stroke="#c8201e" strokeWidth="4" fill="none" />
          <path d="M6,30 C22,30 22,40 38,40" stroke="#151515" strokeWidth="4" fill="none" />
          <rect x="38" y="28" width="18" height="18" rx="2" fill="#e7c21a" stroke="#8a7310" />
          <circle cx="44" cy="37" r="2" fill="#555" />
          <circle cx="50" cy="37" r="2" fill="#555" />
        </svg>
      );
    case "rx":
      return (
        <svg {...S} aria-hidden>
          <rect x="20" y="22" width="22" height="16" rx="2" fill="#1d1d6b" stroke="#0b0b33" />
          <line x1="42" y1="30" x2="58" y2="12" stroke="#222" strokeWidth="2" />
          <line x1="42" y1="32" x2="58" y2="48" stroke="#222" strokeWidth="2" />
          {["#f1c40f", "#f2f2f2", "#c8201e", "#151515"].map((c, k) => (
            <line key={c} x1={22 + k * 5} y1="38" x2={22 + k * 5} y2="52" stroke={c} strokeWidth="2" />
          ))}
        </svg>
      );
    case "gps":
      return (
        <svg {...S} aria-hidden>
          <rect x="30" y="34" width="4" height="22" fill="#202020" />
          <ellipse cx="32" cy="26" rx="20" ry="10" fill="#e9eaec" stroke="#999" />
          <path d="M32,20 l4,6 h-8 z" fill="#e8762b" />
        </svg>
      );
    case "vtx":
      return (
        <svg {...S} aria-hidden>
          <rect x="8" y="30" width="30" height="18" rx="3" fill="#6d7176" stroke="#333" />
          <line x1="36" y1="34" x2="52" y2="14" stroke="#222" strokeWidth="3" />
          <circle cx="53" cy="12" r="5" fill="#d23c3c" />
          <rect x="12" y="12" width="14" height="14" rx="2" fill="#1a1a1a" />
          <circle cx="19" cy="19" r="4" fill="#0a1330" stroke="#555" />
        </svg>
      );
    case "gimbal":
      return (
        <svg {...S} aria-hidden>
          <rect x="18" y="6" width="28" height="8" fill="#303236" />
          {[24, 40].map((x) => (
            <circle key={x} cx={x} cy="18" r="4" fill="#111" />
          ))}
          <rect x="14" y="24" width="36" height="28" rx="4" fill="#2b2d31" />
          <circle cx="32" cy="38" r="9" fill="#06102a" stroke="#666" strokeWidth="2" />
        </svg>
      );
    case "prop_cw":
      return (
        <svg {...S} aria-hidden>
          <Prop dir={1} />
        </svg>
      );
    case "prop_ccw":
      return (
        <svg {...S} aria-hidden>
          <Prop dir={-1} />
        </svg>
      );
    case "prop_big":
      return (
        <svg {...S} aria-hidden>
          <Prop dir={1} big />
        </svg>
      );
    case "standoff":
      return (
        <svg {...S} aria-hidden>
          {[14, 26, 38, 50].map((x) => (
            <g key={x}>
              <polygon points={`${x - 4},12 ${x + 4},12 ${x + 4},52 ${x - 4},52`} fill="#8a3ad6" stroke="#5a1f99" />
              <line x1={x} y1="12" x2={x} y2="52" stroke="#b98cf0" strokeWidth="1" />
            </g>
          ))}
        </svg>
      );
    case "topplate":
      return (
        <svg {...S} aria-hidden>
          <rect x="18" y="6" width="28" height="52" rx="3" fill="#2e3034" stroke="#666" />
          {[
            [22, 10],
            [42, 10],
            [22, 54],
            [42, 54],
          ].map(([x, y]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r="2" fill="#0d1117" />
          ))}
          <ellipse cx="32" cy="24" rx="6" ry="8" fill="#0d1117" />
          <ellipse cx="32" cy="42" rx="6" ry="8" fill="#0d1117" />
        </svg>
      );
    case "tank":
      return (
        <svg {...S} aria-hidden>
          <rect x="14" y="10" width="36" height="46" rx="10" fill="#e9eef2" stroke="#9aa5ad" strokeWidth="2" />
          <rect x="26" y="5" width="12" height="7" rx="2" fill="#3a78c2" />
          <path d="M14,34 h36" stroke="#7fb3e0" strokeWidth="2" strokeDasharray="3 2" />
        </svg>
      );
    case "pump":
      return (
        <svg {...S} aria-hidden>
          <rect x="14" y="18" width="36" height="28" rx="4" fill="#2b2d31" />
          <rect x="6" y="28" width="8" height="8" fill="#9aa5ad" />
          <rect x="50" y="28" width="8" height="8" fill="#9aa5ad" />
          <path d="M22,32 h16 m-5,-5 l5,5 l-5,5" stroke="#ffd36b" strokeWidth="2.5" fill="none" />
        </svg>
      );
    case "flowmeter":
      return (
        <svg {...S} aria-hidden>
          <path d="M4,44 C14,44 14,28 24,28" stroke="#e8e2c8" strokeWidth="5" fill="none" />
          <path d="M42,28 C52,28 52,44 60,44" stroke="#e8e2c8" strokeWidth="5" fill="none" />
          <rect x="22" y="20" width="22" height="16" rx="3" fill="#3a78c2" />
          <path d="M27,28 h10 m-3,-3 l3,3 l-3,3" stroke="#fff" strokeWidth="2" fill="none" />
        </svg>
      );
    case "nozzle":
      return (
        <svg {...S} aria-hidden>
          <rect x="26" y="8" width="12" height="16" fill="#9aa5ad" />
          <path d="M22,24 h20 l-4,14 h-12 z" fill="#d64541" />
          <path d="M28,42 l-8,14 M32,42 v14 M36,42 l8,14" stroke="#7fb3e0" strokeWidth="2" />
        </svg>
      );
    case "damper":
      return (
        <svg {...S} aria-hidden>
          {[
            [20, 20],
            [44, 20],
            [20, 44],
            [44, 44],
          ].map(([x, y]) => (
            <g key={`${x}${y}`}>
              <circle cx={x} cy={y} r="9" fill="#2a2a2a" stroke="#555" />
              <circle cx={x} cy={y} r="4" fill="#0d1117" />
            </g>
          ))}
        </svg>
      );
    case "battery":
      return (
        <svg {...S} aria-hidden>
          <rect x="8" y="18" width="48" height="28" rx="3" fill="#1b1c1f" stroke="#e8b93a" />
          <text x="32" y="36" fontSize="10" fill="#e8b93a" textAnchor="middle">
            LiPo
          </text>
        </svg>
      );
  }
}

export function ToolIcon({ tool }: { tool: Tool }) {
  const hex = /^hex(\d)(\d)$/.exec(tool);
  if (hex) {
    const w = 2 + Number(hex[1]) + Number(hex[2]) / 10;
    return (
      <svg {...S} aria-hidden>
        <path d="M14,12 L14,48 L50,48" stroke="#1b1c1f" strokeWidth={w * 1.6} fill="none" strokeLinejoin="round" />
        <text x="40" y="30" fontSize="11" fill="#ddd" textAnchor="middle">
          {hex[1]}.{hex[2]}
        </text>
      </svg>
    );
  }
  switch (tool) {
    case "torque":
      return (
        <svg {...S} aria-hidden>
          <rect x="26" y="4" width="12" height="26" rx="5" fill="#2b2d31" />
          <rect x="24" y="28" width="16" height="6" fill="#e2e4e7" />
          <rect x="30" y="34" width="4" height="20" fill="#a9adb2" />
          <path d="M30,54 h4 l-2,6 z" fill="#1b1c1f" />
          <text x="50" y="20" fontSize="9" fill="#9fc">
            N·m
          </text>
        </svg>
      );
    case "iron":
      return (
        <svg {...S} aria-hidden>
          <rect x="34" y="4" width="10" height="28" rx="4" fill="#2b6cb0" transform="rotate(30 39 18)" />
          <rect x="24" y="28" width="5" height="18" fill="#8f9399" transform="rotate(30 26 37)" />
          <path d="M16,52 l4,-9 l4,3 z" fill="#c9ccd0" />
        </svg>
      );
    case "flux":
      return (
        <svg {...S} aria-hidden>
          <rect x="24" y="12" width="16" height="40" rx="5" fill="#d99a1e" opacity="0.85" />
          <rect x="28" y="4" width="8" height="10" fill="#555" />
          <text x="32" y="36" fontSize="7" fill="#222" textAnchor="middle">
            FLUX
          </text>
        </svg>
      );
    case "solder":
      return (
        <svg {...S} aria-hidden>
          <circle cx="32" cy="32" r="18" fill="none" stroke="#cfd2d6" strokeWidth="5" />
        </svg>
      );
    case "threadlock":
      return (
        <svg {...S} aria-hidden>
          <rect x="22" y="18" width="20" height="36" rx="4" fill="#1f5fd6" />
          <path d="M28,18 l4,-12 l4,12 z" fill="#ddd" />
        </svg>
      );
    case "multimeter":
      return (
        <svg {...S} aria-hidden>
          <rect x="14" y="4" width="36" height="56" rx="5" fill="#f2c230" />
          <rect x="18" y="8" width="28" height="48" rx="3" fill="#2a2c30" />
          <rect x="21" y="11" width="22" height="12" fill="#9fb39a" />
          <circle cx="32" cy="36" r="8" fill="#1b1c1f" stroke="#777" />
          <circle cx="26" cy="51" r="2.5" fill="#c8201e" />
          <circle cx="38" cy="51" r="2.5" fill="#151515" stroke="#777" />
        </svg>
      );
    case "propwrench":
      return (
        <svg {...S} aria-hidden>
          <rect x="10" y="10" width="44" height="8" rx="3" fill="#c0392b" />
          <rect x="26" y="18" width="12" height="30" fill="#b7bcc1" />
          <polygon points="32,48 38,52 38,58 32,62 26,58 26,52" fill="#8d9196" />
        </svg>
      );
    case "zip":
      return (
        <svg {...S} aria-hidden>
          <path d="M10,40 C20,10 44,10 54,40" stroke="#111" strokeWidth="4" fill="none" />
        </svg>
      );
    case "hand":
      return (
        <svg {...S} aria-hidden>
          <path
            d="M22,58 L18,34 C17,30 22,29 23,33 L25,40 L25,12 C25,8 31,8 31,12 L31,32 L31,8 C31,4 37,4 37,8 L37,32 L37,11 C37,7 43,7 43,11 L43,34 L43,18 C43,14 49,14 49,18 L49,42 C49,52 44,58 40,58 Z"
            fill="#f0c9a6"
            stroke="#8a6248"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "cellcheck":
      return (
        <svg {...S} aria-hidden>
          <rect x="12" y="12" width="40" height="40" rx="4" fill="#2b6cb0" />
          <rect x="17" y="17" width="30" height="14" fill="#c8e6c9" />
          <text x="32" y="28" fontSize="9" textAnchor="middle" fill="#1b1c1f">
            4.12V
          </text>
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <rect key={k} x={16 + k * 5.5} y="44" width="3" height="10" fill="#e0e0e0" />
          ))}
        </svg>
      );
    case "wick":
      // 솔더 윅: 실패에 감긴 구리 브레이드
      return (
        <svg {...S} aria-hidden>
          <circle cx="26" cy="32" r="16" fill="#2e7d4f" stroke="#1b4d30" />
          <circle cx="26" cy="32" r="6" fill="#1b1c1f" />
          <path d="M40,26 L58,14" stroke="#c97b3a" strokeWidth="6" strokeDasharray="3 2" />
        </svg>
      );
    case "sucker":
      // 납 흡입기: 원통 + 누름 버튼 + 노즐
      return (
        <svg {...S} aria-hidden>
          <rect x="22" y="10" width="14" height="38" rx="3" fill="#3f7fd1" stroke="#1d3f6b" />
          <rect x="20" y="4" width="18" height="6" rx="2" fill="#ddd" />
          <rect x="26" y="48" width="6" height="10" fill="#e9e9e9" />
          <circle cx="42" cy="24" r="3" fill="#c8201e" />
        </svg>
      );
    case "charger":
      return (
        <svg {...S} aria-hidden>
          <rect x="8" y="16" width="48" height="34" rx="4" fill="#3a3d42" />
          <rect x="13" y="21" width="24" height="12" fill="#7fd1ff" />
          <circle cx="46" cy="27" r="4" fill="#c8201e" />
          <path d="M20,40 h24" stroke="#f2c230" strokeWidth="3" />
          <path d="M30,4 l-5,10 h6 l-4,9" stroke="#f2c230" strokeWidth="2.5" fill="none" />
        </svg>
      );
  }
  return null;
}
