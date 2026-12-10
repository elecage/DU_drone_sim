// 조립한 기체 3D 미리보기(자체 엔진): 드론 만들기 에디터와 조립 작업대가 함께 쓴다.
// assembly를 주면 조립한 묶음만 보이고 지금 작업하는 묶음이 깜빡인다.
import { useEffect, useRef } from "react";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { BuiltDroneModel, type BuildVisual, type PartGroup } from "../scene/builtdrone";
import type { AirframeInfo } from "../sim/protocol";

/** 모터 배치(오른쪽 x, 앞 z, 시계 방향 여부): 시뮬레이터 motor_layout과 같은 규칙 */
export function layoutOf(n: number, arm: number, firstAzDeg: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    // X형: 앞오른쪽부터 시계 방향으로, 회전 방향은 번갈아(첫 모터 시계)
    const az = ((firstAzDeg + (i * 360) / n) * Math.PI) / 180;
    out.push(Math.sin(az) * arm, Math.cos(az) * arm, i % 2 === 0 ? 1 : 0);
  }
  return out;
}

/** 3D 미리보기(자체 엔진): 천천히 돌고 끌어서 돌려 볼 수 있다 */
export function Preview({
  visual,
  airframe,
  assembly,
}: {
  visual: BuildVisual | null;
  airframe: Record<string, unknown> | null;
  /** 조립 작업대: 보일 묶음·깜빡일 묶음 */
  assembly?: { visible: Set<PartGroup>; highlight: PartGroup | null };
}) {
  const asm = useRef(assembly);
  asm.current = assembly;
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
    let t = 0;
    engine.runRenderLoop(() => {
      t += engine.getDeltaTime() / 1000;
      const a = asm.current;
      if (a && ctx.current?.model) ctx.current.model.setAssembly(a.visible, a.highlight, t);
      scene.render();
    });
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
