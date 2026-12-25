// 조립한 기체 3D 미리보기(자체 엔진): 드론 만들기 에디터와 조립 작업대가 함께 쓴다.
// assembly를 주면 조립한 묶음만 보이고 지금 작업하는 묶음이 깜빡인다.
import { useEffect, useRef, type MutableRefObject } from "react";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import {
  BuiltDroneModel,
  type BoltLive,
  type BuildVisual,
  type PartGroup,
  type SolderLive,
  type SolderQuality,
  type StepLive,
} from "../scene/builtdrone";
import type { HandsLive } from "../scene/connectors";
import type { AirframeInfo } from "../sim/protocol";

/** 모터 배치(오른쪽 x, 앞 z, 시계 방향 여부): 시뮬레이터 motor_layout과 같은 규칙 */
export function layoutOf(n: number, arm: number, firstAzDeg: number, firstCw = true): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    // X형: 앞오른쪽부터 시계 방향으로, 회전 방향은 번갈아(첫 모터 방향은 기체마다 — 새 기체는 펌웨어 기본대로 반시계)
    const az = ((firstAzDeg + (i * 360) / n) * Math.PI) / 180;
    out.push(Math.sin(az) * arm, Math.cos(az) * arm, (i % 2 === 0) === firstCw ? 1 : 0);
  }
  return out;
}

/** 조립 작업대가 미리보기에 넘기는 상태 */
export interface AssemblyView {
  visible: Set<PartGroup>;
  highlight: PartGroup | null;
  /** 끝낸 단계 id·지금 단계 id */
  done: Set<string>;
  current: string | null;
  /** 이 기체의 조립 단계 id 전부 */
  steps: Set<string>;
  /** 지금 조이는 나사(꾹 누르는 동안 매 프레임 바뀐다) */
  live: MutableRefObject<BoltLive | null>;
  /** 지금 하는 납땜과 끝낸 패드 결과 */
  solder: MutableRefObject<SolderLive | null>;
  solderResults: Map<string, SolderQuality[]>;
  /** 그 밖의 단계(비행제어기 방향·배선·극성·단락 검사·프롭) */
  step: MutableRefObject<StepLive | null>;
  /** 손에 드는 플러그·선 끝(배선 작업) */
  hands?: MutableRefObject<HandsLive | null>;
  /** 시점을 지금 조이는 나사 자리로 옮긴다 */
  follow: boolean;
}

/** 작업대가 놓을 자리를 화면 좌표로 얻는다(캔버스 왼쪽 위 기준 CSS 픽셀) */
export interface PreviewApi {
  /** w·h: 소켓·패드의 화면 크기(px) */
  project(ids: string[]): { id: string; x: number; y: number; w?: number; h?: number }[];
}

/** 3D 미리보기(자체 엔진): 끌어서 돌리고 휠로 확대한다(저절로 돌지 않는다) */
export function Preview({
  visual,
  airframe,
  assembly,
  api,
  covered = false,
}: {
  visual: BuildVisual | null;
  airframe: Record<string, unknown> | null;
  /** 조립 작업대: 보일 묶음·깜빡일 묶음·나사 */
  assembly?: AssemblyView;
  /** 놓을 자리 화면 좌표(조립 작업대) */
  api?: MutableRefObject<PreviewApi | null>;
  /** 작업대가 위를 덮는 동안은 그리지 않는다 */
  covered?: boolean;
}) {
  const off = useRef(covered);
  off.current = covered;
  const asm = useRef(assembly);
  asm.current = assembly;
  const canvas = useRef<HTMLCanvasElement>(null);
  const ctx = useRef<{
    engine: Engine;
    scene: Scene;
    cam: ArcRotateCamera;
    shadow: ShadowGenerator;
    model: BuiltDroneModel | null;
    /** 전체 보기 시점 */
    home: { target: Vector3; radius: number; alpha: number; beta: number } | null;
    /** 시점이 바뀌어야 할 때 다시 잡는다 */
    focusKey: string;
  } | null>(null);
  useEffect(() => {
    const c = canvas.current!;
    const engine = new Engine(c, true, { preserveDrawingBuffer: true });
    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.62, 0.68, 0.74, 1);
    const cam = new ArcRotateCamera("buildCam", -Math.PI / 3, 1.05, 0.6, Vector3.Zero(), scene);
    // 휠이 페이지(대화상자)를 굴리지 않게 기본 동작을 막고, 확대는 지금 거리의 비율로(작은 FPV도 큰 방제기도 같은 느낌)
    cam.attachControl(c, false);
    cam.wheelDeltaPercentage = 0.08;
    cam.pinchDeltaPercentage = 0.004;
    cam.upperRadiusLimit = 8;
    cam.minZ = 0.005;
    cam.lowerRadiusLimit = 0.02;
    // 저절로 돌면 작업하는 곳이 안 보인다 — 끌어서 돌린다
    const sky = new HemisphericLight("buildSky", new Vector3(0.2, 1, 0.1), scene);
    sky.intensity = 0.66;
    sky.groundColor = new Color3(0.55, 0.56, 0.6);
    const sun = new DirectionalLight("buildSun", new Vector3(-0.5, -1, 0.6), scene);
    sun.intensity = 0.95;
    // 그림자 깊이 범위: 기체와 바닥이 모두 들어가게(자동 계산은 기체만 재서 바닥이 빠진다)
    sun.position = sun.direction.scale(-1.6);
    sun.shadowMinZ = 0.1;
    sun.shadowMaxZ = 5;
    // 밝은 곳이 하얗게 날아가지 않게(사진처럼 눌러 준다)
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    scene.imageProcessingConfiguration.exposure = 1.0;
    // 작업대: 1cm 눈금 고무 매트
    const g = CreateGround("buildGround", { width: 6, height: 6 }, scene);
    const gm = new StandardMaterial("buildGroundMat", scene);
    const mt = new DynamicTexture("buildMat", { width: 512, height: 512 }, scene, true);
    const mg = mt.getContext() as unknown as CanvasRenderingContext2D;
    mg.fillStyle = "#5b6770";
    mg.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 10; i++) {
      mg.fillStyle = i ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.42)";
      mg.fillRect(i * 51.2, 0, i ? 2 : 4, 512);
      mg.fillRect(0, i * 51.2, 512, i ? 2 : 4);
    }
    mt.update();
    mt.wrapU = mt.wrapV = Texture.WRAP_ADDRESSMODE;
    mt.uScale = mt.vScale = 60;
    mt.anisotropicFilteringLevel = 8;
    gm.diffuseTexture = mt;
    gm.specularColor = new Color3(0.04, 0.04, 0.04);
    g.material = gm;
    g.receiveShadows = true;
    // 그림자: 몇 프레임에 한 번만 다시 그린다(느린 기기에서도 가볍게)
    const shadow = new ShadowGenerator(1024, sun);
    shadow.usePercentageCloserFiltering = true;
    shadow.bias = 0.0006;
    shadow.setDarkness(0.05);
    shadow.getShadowMap()!.refreshRate = 6;
    ctx.current = { engine, scene, cam, shadow, model: null, home: null, focusKey: "" };
    if (api)
      api.current = {
        project(ids) {
          const k = ctx.current;
          if (!k?.model) return [];
          const w = engine.getRenderWidth();
          const h = engine.getRenderHeight();
          const vp = cam.viewport.toGlobal(w, h);
          const tm = scene.getTransformMatrix();
          const sx = c.clientWidth / w;
          const sy = c.clientHeight / h;
          const out: { id: string; x: number; y: number; w?: number; h?: number }[] = [];
          for (const id of ids) {
            const p = k.model.slotWorld(id);
            if (!p) continue;
            const s = Vector3.Project(p, Matrix.Identity(), tm, vp);
            if (s.z < 0 || s.z > 1) continue;
            const box = k.model.socketBox(id);
            if (!box) {
              out.push({ id, x: s.x * sx, y: s.y * sy });
              continue;
            }
            // 소켓 네 모서리를 화면에 비춘 넓이
            const q = box.map((c) => Vector3.Project(c, Matrix.Identity(), tm, vp));
            const span = (v: number[]) => Math.max(...v) - Math.min(...v);
            out.push({
              id,
              x: s.x * sx,
              y: s.y * sy,
              w: span(q.map((c) => c.x)) * sx,
              h: span(q.map((c) => c.y)) * sy,
            });
          }
          return out;
        },
      };
    // 시점을 옮기는 중인 목표(사용자가 끌면 멈춘다)
    let goal: { target: Vector3; radius: number; alpha: number; beta: number } | null = null;
    const stopGoal = () => (goal = null);
    c.addEventListener("pointerdown", stopGoal);
    c.addEventListener("wheel", stopGoal);
    let t = 0;
    // 느린 기기: 초당 14장도 못 그리는 프레임이 이어지면 해상도를 한 단계씩(최대 절반) 낮춰 손을 따라오게 한다
    let slow = 0;
    engine.runRenderLoop(() => {
      if (off.current) return;
      slow = engine.getDeltaTime() > 70 && !document.hidden ? slow + 1 : 0;
      if (slow >= 8 && engine.getHardwareScalingLevel() < 2) {
        engine.setHardwareScalingLevel(engine.getHardwareScalingLevel() + 0.5);
        slow = 0;
      }
      const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
      t += dt;
      const a = asm.current;
      const k = ctx.current;
      const model = k?.model;
      if (a && k && model) {
        model.setAssembly(a.visible, a.highlight, t, a.done, a.current ?? undefined, a.steps);
        const live = a.live.current;
        model.setBolts(live, a.done, t, a.current);
        const sl = a.solder.current;
        model.setSolder(sl, a.done, a.solderResults, t);
        const st = a.step.current;
        model.setStepLive(st, a.current, a.done, t);
        model.setHands(
          a.hands?.current ?? null,
          a.done,
          a.current,
          { w: c.clientWidth, h: c.clientHeight, viewProj: scene.getTransformMatrix(), eye: cam.globalPosition },
          dt,
        );
        // 시점: 나사 단계면 지금 나사 자리로(아래에서 조이면 아래에서 올려다본다), 납땜이면 그 패드를 위에서, 아니면 전체
        const cur = a.current && a.follow ? a.current : null;
        const bolt = cur && model.hasBolts(cur) ? cur : null;
        const sold = cur && model.hasSolder(cur) ? cur : null;
        const sj = sl?.step === sold ? sl.joint : 0;
        const other = cur && !bolt && !sold ? cur : null;
        const otherF = other ? model.stepFocus(other, st) : null;
        const key = bolt
          ? `${bolt}:${live?.step === bolt ? live.n : 0}`
          : sold
            ? `${sold}:${sj}`
            : otherF
              ? `${other}:${st?.kind === "props" ? st.last : ""}`
              : "home";
        if (key !== k.focusKey) {
          k.focusKey = key;
          const f = bolt
            ? model.boltFocus(bolt, live?.step === bolt ? live.n : 0)
            : sold
              ? (() => {
                  const pos = model.solderFocus(sold, sj);
                  return pos ? { pos, up: false, solder: true } : null;
                })()
              : null;
          if (otherF && k.home) {
            const out = Math.hypot(otherF.pos.x, otherF.pos.z) > 0.03;
            goal = {
              target: otherF.pos,
              radius: otherF.radius ?? Math.max(0.05, k.home.radius * otherF.scale),
              alpha: otherF.alpha ?? (out ? Math.atan2(otherF.pos.z, otherF.pos.x) + 0.4 : cam.alpha),
              beta: otherF.beta,
            };
          } else if (f && k.home && "solder" in f) {
            const out = Math.hypot(f.pos.x, f.pos.z) > 0.005;
            goal = {
              target: f.pos,
              radius: Math.max(0.035, Math.min(0.2, k.home.radius * 0.12)),
              // 바깥쪽에서 비스듬히(바로 바깥이면 모터·프롭이 가린다)
              alpha: out ? Math.atan2(f.pos.z, f.pos.x) + 0.75 : cam.alpha,
              // 윗판은 떼어 두었으니 위에서 내려다본다(옆에서 보면 암·다리가 가린다)
              beta: 0.55,
            };
          } else if (f && k.home) {
            const out = Math.hypot(f.pos.x, f.pos.z) > 0.01;
            goal = {
              target: f.pos,
              radius: Math.max(0.07, Math.min(0.5, k.home.radius * 0.33)),
              alpha: out ? Math.atan2(f.pos.z, f.pos.x) : cam.alpha,
              beta: f.up ? 2.2 : 0.8,
            };
          } else if (k.home) goal = { ...k.home, target: k.home.target.clone() };
        }
      }
      if (goal) {
        const w = 1 - Math.exp(-dt * 4);
        cam.target = Vector3.Lerp(cam.target, goal.target, w);
        cam.radius += (goal.radius - cam.radius) * w;
        cam.beta += (goal.beta - cam.beta) * w;
        let da = goal.alpha - cam.alpha;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        cam.alpha += da * w;
        if (
          Vector3.Distance(cam.target, goal.target) < 1e-4 &&
          Math.abs(goal.radius - cam.radius) < 1e-3 &&
          Math.abs(goal.beta - cam.beta) < 1e-3 &&
          Math.abs(da) < 1e-3
        )
          goal = null;
      }
      scene.render();
    });
    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      c.removeEventListener("pointerdown", stopGoal);
      c.removeEventListener("wheel", stopGoal);
      engine.dispose();
      ctx.current = null;
    };
  }, [api]);
  useEffect(() => {
    const k = ctx.current;
    if (!k) return;
    k.model?.dispose();
    k.model = null;
    if (!visual) return;
    const rot = (airframe?.rotors ?? {}) as Record<string, number>;
    const firstCw = (airframe?.rotors as { first_motor_cw?: boolean } | undefined)?.first_motor_cw ?? true;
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
    const model = new BuiltDroneModel(k.scene, info, layoutOf(n, arm, 180 / n, firstCw), visual);
    model.root.position.y = info.skid_height_m + 0.01;
    k.model = model;
    k.shadow.getShadowMap()!.renderList = [...model.meshes];
    const span = arm * 2 + visual.propD * 0.0254;
    // 목표를 먼저 옮긴다(목표를 바꾸면 카메라가 지금 위치에서 거리를 다시 잰다 — 큰 방제기는 너무 가까워진다)
    k.cam.target = new Vector3(0, info.skid_height_m * 0.6, 0);
    k.cam.radius = span * 1.35;
    k.home = { target: k.cam.target.clone(), radius: k.cam.radius, alpha: k.cam.alpha, beta: k.cam.beta };
    k.focusKey = "";
  }, [visual, airframe]);
  return <canvas ref={canvas} className="builder-canvas" aria-label="조립한 기체 3D 미리보기" />;
}
