// 드론 만들기(에디터): 시중 부품을 칸마다 골라 조합하면 조립·비행 가능 여부와 성능을 바로 따지고(sim-core build.rs),
// 고른 부품 치수로 지은 3D 기체를 돌려 보며, 저장해 과정(FPV·수색·정찰·점검)에서 그 기체로 날 수 있다.
import { useEffect, useMemo, useRef, useState } from "react";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { BuiltDroneModel, type BuildVisual } from "../scene/builtdrone";
import type { AirframeInfo } from "../sim/protocol";
import {
  CLASS_NAME,
  EXAMPLE,
  SLOTS,
  catalogJson,
  deleteBuild,
  fitsClass,
  listBuilds,
  loadParts,
  partBrief,
  saveBuild,
  activeBuilds,
  templateJson,
  toVisual,
  type Assessment,
  type BuildSpec,
  type Part,
  type PartClass,
  type SavedBuild,
} from "../build/builds";

/** 모터 배치(오른쪽 x, 앞 z, 시계 방향 여부): 시뮬레이터 motor_layout과 같은 규칙 */
function layoutOf(n: number, arm: number, firstAzDeg: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    // X형: 앞오른쪽부터 시계 방향으로, 회전 방향은 번갈아(첫 모터 시계)
    const az = ((firstAzDeg + (i * 360) / n) * Math.PI) / 180;
    out.push(Math.sin(az) * arm, Math.cos(az) * arm, i % 2 === 0 ? 1 : 0);
  }
  return out;
}

/** 3D 미리보기(자체 엔진): 천천히 돌고 끌어서 돌려 볼 수 있다 */
function Preview({ visual, airframe }: { visual: BuildVisual | null; airframe: Record<string, unknown> | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ctx = useRef<{ engine: Engine; scene: Scene; cam: ArcRotateCamera; model: BuiltDroneModel | null } | null>(
    null,
  );
  useEffect(() => {
    const c = canvas.current!;
    const engine = new Engine(c, true, { preserveDrawingBuffer: true });
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.86, 0.9, 0.94, 1);
    const cam = new ArcRotateCamera("buildCam", -Math.PI / 3, 1.05, 0.6, Vector3.Zero(), scene);
    cam.attachControl(c, true);
    cam.wheelPrecision = 300;
    cam.minZ = 0.005;
    cam.lowerRadiusLimit = 0.05;
    cam.useAutoRotationBehavior = true;
    if (cam.autoRotationBehavior) cam.autoRotationBehavior.idleRotationSpeed = 0.25;
    const sky = new HemisphericLight("buildSky", new Vector3(0.2, 1, 0.1), scene);
    sky.intensity = 0.75;
    sky.groundColor = new Color3(0.35, 0.36, 0.4);
    const sun = new DirectionalLight("buildSun", new Vector3(-0.5, -1, 0.6), scene);
    sun.intensity = 0.8;
    const g = CreateGround("buildGround", { width: 6, height: 6 }, scene);
    const gm = new StandardMaterial("buildGroundMat", scene);
    gm.diffuseColor = new Color3(0.78, 0.8, 0.83);
    gm.specularColor = Color3.Black();
    g.material = gm;
    ctx.current = { engine, scene, cam, model: null };
    engine.runRenderLoop(() => scene.render());
    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      engine.dispose();
      ctx.current = null;
    };
  }, []);
  useEffect(() => {
    const k = ctx.current;
    if (!k) return;
    k.model?.dispose();
    k.model = null;
    if (!visual) return;
    const rot = (airframe?.rotors ?? {}) as Record<string, number>;
    const arm = rot.arm_length_m ?? visual.wheelbaseMm / 2000;
    const info: AirframeInfo = {
      name: "",
      provisional: true,
      mass_kg: (airframe?.mass_kg as number) ?? 1,
      skid_height_m:
        (airframe?.skid_height_m as number) ?? (visual.class === "fpv5" ? 0.035 : visual.class === "agri" ? 0.5 : 0.18),
      rotor_height_m: (airframe?.rotor_height_m as number) ?? 0.03,
      rotors: {
        count: rot.count ?? 4,
        arm_length_m: arm,
        prop_diameter_m: visual.propD * 0.0254,
        blades: visual.propBlades,
        max_thrust_n: 1,
        max_rpm: 1,
      },
    };
    const n = info.rotors.count;
    const model = new BuiltDroneModel(k.scene, info, layoutOf(n, arm, 180 / n), visual);
    model.root.position.y = info.skid_height_m + 0.01;
    k.model = model;
    const span = arm * 2 + visual.propD * 0.0254;
    k.cam.radius = span * 1.35;
    k.cam.target = new Vector3(0, info.skid_height_m * 0.6, 0);
  }, [visual, airframe]);
  return <canvas ref={canvas} className="builder-canvas" aria-label="조립한 기체 3D 미리보기" />;
}

const LEVEL_ICON = { error: "⛔", warn: "⚠️", info: "ℹ️" } as const;

export function DroneBuilder({
  assess,
  onFly,
  onClose,
  startClass = "mid",
}: {
  /** sim-core 판정(Worker) */
  assess: (catalog: string, spec: string, template: string) => Promise<string>;
  /** 저장한 기체를 그 급 과정의 기체로(지금 그 과정이면 바로 바꾼다) */
  onFly: (b: SavedBuild) => void;
  onClose: () => void;
  startClass?: PartClass;
}) {
  const [parts, setParts] = useState<Part[]>([]);
  const [cls, setCls] = useState<PartClass>(startClass);
  const [spec, setSpec] = useState<BuildSpec>(EXAMPLE[startClass]);
  const [result, setResult] = useState<Assessment | null>(null);
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<SavedBuild[]>(listBuilds);
  const [active, setActive] = useState(activeBuilds);
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    void loadParts().then(setParts);
  }, []);
  // 에디터가 떠 있는 동안 조종 키(시동 E 등)가 기체에 가지 않게(입력칸·목록 조작은 그대로). Esc로 닫기
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA");
      if (e.code === "Escape" && !typing) {
        onClose();
        return;
      }
      if (!typing && e.code !== "Tab") e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  // 부품을 바꿀 때마다 판정(sim-core)
  useEffect(() => {
    let live = true;
    void (async () => {
      const [cat, tpl] = await Promise.all([catalogJson(), templateJson(cls)]);
      const json = await assess(cat, JSON.stringify(spec), tpl);
      if (live) setResult(JSON.parse(json) as Assessment);
    })().catch(() => live && setResult(null));
    return () => {
      live = false;
    };
  }, [spec, cls, assess]);
  const visual = useMemo(() => (parts.length ? toVisual(parts, spec) : null), [parts, spec]);
  const byCat = (cat: string) => parts.filter((p) => p.category === cat && fitsClass(p, cls));
  const pick = (key: keyof BuildSpec, id: string) => setSpec((s) => ({ ...s, [key]: id || undefined }));
  const switchClass = (c: PartClass) => {
    setCls(c);
    setSpec(EXAMPLE[c]);
    setEditingId(null);
    setName("");
  };
  const status = !result
    ? { cls: "muted", text: "판정 중…" }
    : !result.can_assemble
      ? { cls: "bad", text: "⛔ 조립할 수 없습니다" }
      : !result.can_fly
        ? { cls: "bad", text: "🔥 조립은 되지만 날 수 없습니다" }
        : result.issues.some((i) => i.level === "warn")
          ? { cls: "warn", text: "⚠️ 날 수 있지만 문제가 있습니다" }
          : { cls: "ok", text: "✓ 날 수 있습니다" };
  const p = result?.perf;
  const save = () => {
    if (!result?.airframe || !visual) return;
    const b: SavedBuild = {
      id: editingId ?? `b${Date.now().toString(36)}`,
      name: name.trim() || `${visual.frameName} 조립 기체`,
      class: cls,
      spec,
      canFly: result.can_fly,
      summary: p
        ? `${(p.auw_g / 1000).toFixed(2)}kg · 추력비 ${p.thrust_to_weight.toFixed(1)} · 호버 ${p.hover_time_min.toFixed(0)}분`
        : "",
      // 화면 모양(build)과 기체 종류(style)를 함께 담는다
      airframe: {
        ...result.airframe,
        name: name.trim() || `${visual.frameName} 조립 기체`,
        style: cls === "fpv5" ? "fpv" : "quad",
        build: visual,
      },
      savedAt: new Date().toISOString(),
    };
    saveBuild(b);
    setSaved(listBuilds());
    setEditingId(b.id);
  };
  const totalMass = p?.mass_parts.reduce((s, [, m]) => s + m, 0) ?? 0;
  return (
    <div className="panel builder" role="dialog" aria-label="드론 만들기">
      <div className="row builder-head">
        <strong>🛠 드론 만들기</strong>
        <div className="row" role="tablist">
          {(Object.keys(CLASS_NAME) as PartClass[]).map((c) => (
            <button
              key={c}
              role="tab"
              aria-selected={cls === c}
              className={cls === c ? "on" : ""}
              onClick={() => switchClass(c)}
            >
              {CLASS_NAME[c]}
            </button>
          ))}
        </div>
        <button onClick={onClose}>닫기</button>
      </div>
      <div className="builder-body">
        <div className="builder-slots">
          {SLOTS.map((s) => {
            const opts = byCat(s.category);
            if (!opts.length && !spec[s.key]) return null;
            const chosen = parts.find((x) => x.id === spec[s.key]);
            return (
              <label key={s.key} className="builder-slot">
                <span className="small">
                  {s.label}
                  {s.required ? " *" : ""}
                </span>
                <select
                  value={(spec[s.key] as string) ?? ""}
                  onChange={(e) => pick(s.key, e.target.value)}
                  aria-label={s.label}
                >
                  <option value="">{s.required ? "— 고르세요 —" : "— 없음 —"}</option>
                  {opts.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.brand} {o.model}
                    </option>
                  ))}
                </select>
                {chosen && <span className="muted small">{partBrief(chosen)}</span>}
              </label>
            );
          })}
          <label className="builder-slot">
            <span className="small">그 밖에 싣는 짐(g)</span>
            <input
              type="number"
              min={0}
              step={50}
              value={spec.payload_g ?? 0}
              onChange={(e) => setSpec((s) => ({ ...s, payload_g: Math.max(0, Number(e.target.value) || 0) }))}
            />
          </label>
          <button onClick={() => setSpec(EXAMPLE[cls])}>예시 조합으로</button>
        </div>
        <div className="builder-view">
          <Preview visual={visual} airframe={result?.airframe ?? null} />
          <div className="muted small">
            끌어서 돌리기 · 휠로 확대 · 부품 치수(휠베이스·프롭·모터·배터리)대로 지은 모양
          </div>
        </div>
        <div className="builder-report">
          <div className={`builder-status ${status.cls}`}>{status.text}</div>
          {p && result?.can_assemble && (
            <table className="list small">
              <tbody>
                <tr>
                  <td>이륙 중량</td>
                  <td className="num">{(p.auw_g / 1000).toFixed(2)} kg</td>
                </tr>
                <tr>
                  <td>추력 대 무게비</td>
                  <td className={p.thrust_to_weight < 1.4 ? "num bad" : "num ok"}>{p.thrust_to_weight.toFixed(2)}</td>
                </tr>
                <tr>
                  <td>모터 하나 최대 추력·전류</td>
                  <td className="num">
                    {(p.max_thrust_g / 1000).toFixed(2)} kg · {p.max_current_a.toFixed(0)} A
                  </td>
                </tr>
                <tr>
                  <td>제자리 비행 스로틀·전류</td>
                  <td className="num">
                    {(p.hover_throttle * 100).toFixed(0)}% · {p.hover_current_a.toFixed(1)} A
                  </td>
                </tr>
                <tr>
                  <td>풀스로틀 전류 / 배터리 한계</td>
                  <td className={p.full_current_a > p.battery_max_a ? "num warn" : "num"}>
                    {p.full_current_a.toFixed(0)} / {p.battery_max_a.toFixed(0)} A
                  </td>
                </tr>
                <tr>
                  <td>제자리 비행 시간(배터리 80%)</td>
                  <td className="num">{p.hover_time_min.toFixed(1)} 분</td>
                </tr>
                <tr>
                  <td>배터리 전압</td>
                  <td className="num">{p.voltage_v.toFixed(1)} V</td>
                </tr>
                <tr>
                  <td>추력 자료</td>
                  <td className="num">
                    {p.thrust_source === "table"
                      ? "제조사 추력표"
                      : p.thrust_source === "scaled"
                        ? "추력표(전압 환산)"
                        : "이론식 추정"}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
          {p && totalMass > 0 && (
            <div className="builder-mass" title="부품별 무게">
              {p.mass_parts.map(([label, m], i) => (
                <span
                  key={label}
                  style={{ flexGrow: m, background: `hsl(${(i * 47) % 360} 55% 55%)` }}
                  title={`${label} ${m.toFixed(0)}g`}
                />
              ))}
            </div>
          )}
          <ul className="builder-issues">
            {result?.issues.map((i, k) => (
              <li key={k} className={i.level === "error" ? "bad" : i.level === "warn" ? "warn" : "muted"}>
                {LEVEL_ICON[i.level]} {i.text}
              </li>
            ))}
          </ul>
          <div className="row">
            <input
              value={name}
              placeholder="기체 이름"
              onChange={(e) => setName(e.target.value)}
              aria-label="기체 이름"
            />
            <button className="on" disabled={!result?.can_assemble} onClick={save}>
              {editingId ? "다시 저장" : "저장"}
            </button>
          </div>
          {saved.length > 0 && (
            <ul className="builder-saved small">
              {saved.map((b) => (
                <li key={b.id}>
                  <strong>{b.name}</strong> <span className="muted">({CLASS_NAME[b.class]})</span>
                  {active[b.class] === b.id && <span className="ok"> · 사용 중</span>}
                  <div className="muted">{b.canFly ? b.summary : "날 수 없는 조합"}</div>
                  <div className="row">
                    <button
                      onClick={() => {
                        setCls(b.class);
                        setSpec(b.spec);
                        setName(b.name);
                        setEditingId(b.id);
                      }}
                    >
                      고치기
                    </button>
                    <button
                      className="on"
                      disabled={!b.canFly || b.class === "agri"}
                      title={b.class === "agri" ? "방제 과정 기체는 다음 단계에서 고를 수 있습니다" : ""}
                      onClick={() => {
                        onFly(b);
                        setActive(activeBuilds());
                      }}
                    >
                      이 기체로 날기
                    </button>
                    <button
                      onClick={() => {
                        deleteBuild(b.id);
                        setSaved(listBuilds());
                        setActive(activeBuilds());
                        if (editingId === b.id) setEditingId(null);
                      }}
                    >
                      지우기
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="muted small">
            사양은 제조사 공개 자료(public/parts/SOURCES.md)이고, 추력표가 없는 조합은 이론식 추정입니다. 실제 기체와
            다를 수 있습니다.
          </div>
        </div>
      </div>
    </div>
  );
}
