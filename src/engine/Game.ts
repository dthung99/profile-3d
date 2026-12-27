import { Engine } from '@babylonjs/core/Engines/engine';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { TICK_DT } from './constants.ts';
import { FixedStep } from './FixedStep.ts';
import { initPhysics } from './physics.ts';
import { Simulation } from './Simulation.ts';
import { CameraRig } from './CameraRig.ts';
import { DebugHud } from './DebugHud.ts';
import { ActionMap } from './input/ActionMap.ts';
import { Input } from './input/Input.ts';
import { ActorSlot } from './Actor.ts';
import { Interactions } from './Interactions.ts';
import { CameraPad } from './ui/CameraPad.ts';
import { Fade } from './ui/Fade.ts';
import { Markers } from './Markers.ts';
import { Panel } from './ui/Panel.ts';
import { Models } from './Models.ts';
import { Bus, State } from './State.ts';
import { Save } from './Save.ts';
import { Sfx } from './Sfx.ts';
import { Hud } from './ui/Hud.ts';

/** Shadow box (meters) around the camera target. */
const SHADOW_RANGE = 40;

/** Sky color and light levels (e.g. bright outdoors, warm and dim indoors). */
export interface Lighting {
  sky: Color3;
  ambient: number;
  ambientColor: Color3;
  sun: number;
}

/** Everything a feature can use. */
export interface GameContext {
  engine: Engine;
  scene: Scene;
  camera: CameraRig;
  sim: Simulation;
  actions: ActionMap;
  debug: DebugHud;
  /** Named spots placed by layout features, read by others. */
  markers: Markers;
  /** "Press Enter near X." */
  interactions: Interactions;
  /** Modal HTML panel. */
  panel: Panel;
  /** The controlled character, as a generic actor (position + teleport). */
  actor: ActorSlot;
  /** Fade out, run `during` (teleport…), fade in. Input and interactions pause meanwhile. */
  transition(during: () => void): Promise<void>;
  /** Read or change the sky and lights. */
  lighting: { get(): Lighting; set(l: Lighting): void };
  /** Make a mesh cast a shadow (receiving is on by default for anything you mark with receiveShadows). */
  castShadow(mesh: AbstractMesh): void;
  /** glTF model library (load once, spawn copies). */
  models: Models;
  /** Shared values between features (keys come from src/contracts). */
  state: State;
  /** Messages between features (names come from src/contracts). */
  bus: Bus;
  /** Progress kept between visits (localStorage). */
  save: Save;
  /** Little synthesized sounds. */
  sfx: Sfx;
  /** Top-left stats and buttons, toasts, popups, banners, settings. */
  hud: Hud;
  /** Called after every fixed simulation step. */
  onTick(fn: () => void): void;
  /** Called every rendered frame. alpha = position between the last two ticks (0..1). */
  onFrame(fn: (alpha: number, dt: number) => void): void;
}

/** A feature registers its systems, views and actions in setup. */
export interface Feature {
  name: string;
  /** Models setup will load: all features' are fetched together at the start, not one feature after another. */
  models?: readonly string[];
  setup(ctx: GameContext): void | Promise<void>;
}

export interface GameOptions {
  canvas: HTMLCanvasElement;
  hud?: HTMLElement | null;
  /** Called once features are set up and the first frame is about to render. */
  onReady?: () => void;
  features: Feature[];
}

/** Boots Babylon + physics, sets up features, runs the loop. */
export async function startGame(opts: GameOptions): Promise<GameContext> {
  await initPhysics();

  const engine = new Engine(opts.canvas, true);
  // Phones have 2–3 screen pixels per CSS pixel: draw at that sharpness (capped at 2 to keep it fast),
  // or the game looks blurry. Desktops stay at 1, where the frame rate matters more.
  if (matchMedia('(pointer: coarse)').matches) engine.setHardwareScalingLevel(1 / Math.min(devicePixelRatio || 1, 2));
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.6, 0.8, 0.95, 1);
  // Soft distance fog in the sky color: depth without hard edges where the ground ends.
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogStart = 70;
  scene.fogEnd = 190;
  scene.fogColor = new Color3(0.6, 0.8, 0.95);
  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.65;
  hemi.groundColor.set(0.42, 0.48, 0.4);
  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.35).normalize(), scene);
  sun.intensity = 0.9;
  sun.diffuse.set(1, 0.95, 0.85);
  sun.autoUpdateExtends = false;
  sun.orthoLeft = sun.orthoBottom = -SHADOW_RANGE / 2;
  sun.orthoRight = sun.orthoTop = SHADOW_RANGE / 2;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 120;
  const shadows = new ShadowGenerator(2048, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.002;
  shadows.normalBias = 0.02;

  const tickListeners: (() => void)[] = [];
  const frameListeners: ((alpha: number, dt: number) => void)[] = [];
  const actions = new ActionMap(new Input(opts.canvas));
  const panel = new Panel(actions);
  const actor = new ActorSlot();
  const save = new Save();
  const sfx = new Sfx();
  const interactions = new Interactions(actions, panel, actor, save);
  const hud = new Hud(actions, panel, save, sfx);
  const fade = new Fade(actions);
  const ctx: GameContext = {
    engine,
    scene,
    camera: new CameraRig(scene, opts.canvas),
    sim: new Simulation(),
    actions,
    debug: new DebugHud(opts.hud ?? null),
    markers: new Markers(),
    interactions,
    panel,
    actor,
    transition: async (during) => {
      interactions.paused = true;
      await fade.run(during);
      interactions.paused = false;
    },
    lighting: {
      get: () => ({
        sky: new Color3(scene.clearColor.r, scene.clearColor.g, scene.clearColor.b),
        ambient: hemi.intensity,
        ambientColor: hemi.diffuse.clone(),
        sun: sun.intensity,
      }),
      set: (l) => {
        scene.clearColor.set(l.sky.r, l.sky.g, l.sky.b, 1);
        scene.fogColor.copyFrom(l.sky);
        hemi.intensity = l.ambient;
        hemi.diffuse.copyFrom(l.ambientColor);
        sun.intensity = l.sun;
      },
    },
    castShadow: (mesh) => shadows.addShadowCaster(mesh, false),
    models: new Models(scene, (mesh) => shadows.addShadowCaster(mesh, false)),
    state: new State(),
    bus: new Bus(),
    save,
    sfx,
    hud,
    onTick: (fn) => tickListeners.push(fn),
    onFrame: (fn) => frameListeners.push(fn),
  };
  const pad = new CameraPad(ctx.camera);

  // Start every feature's downloads at once; each setup's own models.load then just waits for its part.
  void ctx.models.load(...opts.features.flatMap((f) => f.models ?? [])).catch(() => undefined);
  for (const f of opts.features) await f.setup(ctx);

  const fixed = new FixedStep(TICK_DT);
  scene.onBeforeRenderObservable.add(() => {
    const dt = engine.getDeltaTime() / 1000;
    const alpha = fixed.update(dt, () => {
      ctx.sim.step();
      for (const fn of tickListeners) fn();
      ctx.interactions.update();
      hud.update();
    });
    for (const fn of frameListeners) fn(alpha, dt);
    ctx.camera.update();
    pad.update();
    // Keep the shadow box centered on what the camera looks at.
    const t = ctx.camera.camera.target;
    sun.position.copyFrom(t).subtractInPlace(sun.direction.scale(60));
    ctx.debug.set('fps', `fps ${engine.getFps().toFixed(0)}`);
    ctx.debug.render();
  });
  scene.onAfterRenderObservable.addOnce(() => opts.onReady?.());
  engine.runRenderLoop(() => scene.render());
  window.addEventListener('resize', () => engine.resize());
  return ctx;
}
