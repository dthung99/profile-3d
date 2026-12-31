import { Engine } from '@babylonjs/core/Engines/engine';
import { registerXray, updateXray } from './Xray.ts';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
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
import { Music } from './Music.ts';
import { Hud } from './ui/Hud.ts';
import { perfMeter } from './ui/PerfMeter.ts';
import { BlobShadows } from './BlobShadows.ts';

/** Shadow box (meters) around the camera target. */
const SHADOW_RANGE = 40;
/** Casters smaller than this (bounding radius, m) only cast within SMALL_SHADOW_REACH of the view's middle. */
const SMALL_CASTER = 0.9;
const SMALL_SHADOW_REACH = 12;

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
  /** A soft spot on the ground under a character (node at its feet), shown when real shadows are off. */
  blobShadow(feet: TransformNode, radius: number): void;
  /** glTF model library (load once, spawn copies). */
  models: Models;
  /** Phones and tablets: build a lighter town (fewer small decorations and townsfolk). */
  lite: boolean;
  /** Shared values between features (keys come from src/contracts). */
  state: State;
  /** Messages between features (names come from src/contracts). */
  bus: Bus;
  /** Progress kept between visits (localStorage). */
  save: Save;
  /** Little synthesized sounds. */
  sfx: Sfx;
  /** Generated background music and ambience (one mood at a time). */
  music: Music;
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

/**
 * Shadow casters, but only the ones near the camera get drawn into the shadow map: shadows only
 * show within SHADOW_RANGE of what the camera looks at, so the rest (far streets, house interiors)
 * would be drawn for nothing. Anything registered later is handled the same way.
 */
class NearCasters {
  private readonly all: AbstractMesh[] = [];
  private readonly shadows: ShadowGenerator;
  private lastX = Infinity;
  private lastZ = Infinity;
  private dirty = false;
  private frames = 0;
  /** Off: real shadows are turned off, nothing to keep up to date. */
  enabled = true;

  constructor(shadows: ShadowGenerator) {
    this.shadows = shadows;
  }

  add(mesh: AbstractMesh): void {
    this.all.push(mesh);
    this.dirty = true;
  }

  /** Refresh when the camera target moved a few meters, casters were added, or every ~half second (walkers). */
  update(target: Vector3): void {
    if (!this.enabled) {
      this.dirty = true; // refresh as soon as they're back on
      return;
    }
    const moved = Math.hypot(target.x - this.lastX, target.z - this.lastZ) >= 3;
    if (!this.dirty && !moved && ++this.frames < 30) return;
    this.frames = 0;
    this.dirty = false;
    this.lastX = target.x;
    this.lastZ = target.z;
    // Corner of the shadow box, plus slack for the slanted sun and the 3 m before the next refresh.
    const reach = (SHADOW_RANGE / 2) * Math.SQRT2 + 8;
    // Small things (vases, crates, tufts, posts) only near the middle: barely seen further out,
    // and they're most of the shadow pass's draws. Characters and big scenery keep the full box.
    const nearReach = SMALL_SHADOW_REACH + 3;
    const list = this.shadows.getShadowMap()?.renderList;
    if (!list) return;
    list.length = 0;
    let keep = 0;
    for (const m of this.all) {
      if (m.isDisposed()) continue;
      this.all[keep++] = m;
      const b = m.getBoundingInfo().boundingSphere;
      const r = b.radiusWorld < SMALL_CASTER && !m.skeleton ? nearReach : reach;
      if (Math.hypot(b.centerWorld.x - target.x, b.centerWorld.z - target.z) - b.radiusWorld < r) list.push(m);
    }
    this.all.length = keep;
  }
}

/**
 * Phones: a screen has 2–3 pixels per CSS pixel. Draw at 1.5× (crisp on a small screen), step down
 * to 1.25× only while it really struggles (under ~35 fps), back up when there's room.
 */
function adaptResolution(engine: Engine): void {
  // Capped at 1.5×: sharp on a phone screen, and steady (2× made most phones step up and down).
  const best = Math.min(devicePixelRatio || 1, 1.5);
  const floor = Math.min(best, 1.25);
  let ratio = best;
  engine.setHardwareScalingLevel(1 / ratio);
  let slow = 0;
  let fast = 0;
  setInterval(() => {
    if (document.hidden) return;
    const fps = engine.getFps();
    slow = fps < 35 ? slow + 1 : 0;
    fast = fps > 55 ? fast + 1 : 0;
    let next = ratio;
    if (slow >= 2)
      next = Math.max(floor, ratio - 0.25); // slow for 2 s: fewer pixels
    else if (fast >= 8) next = Math.min(best, ratio + 0.25); // smooth for 8 s: try sharper
    if (next === ratio) return;
    ratio = next;
    slow = fast = 0;
    engine.setHardwareScalingLevel(1 / ratio);
  }, 1000);
}

/** Boots Babylon + physics, sets up features, runs the loop. */
export async function startGame(opts: GameOptions): Promise<GameContext> {
  await initPhysics();
  registerXray();

  const phone = matchMedia('(pointer: coarse)').matches;
  const engine = new Engine(opts.canvas, true);
  if (phone) adaptResolution(engine);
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
  if (phone) shadows.filteringQuality = ShadowGenerator.QUALITY_LOW;
  shadows.bias = 0.002;
  shadows.normalBias = 0.02;

  const casters = new NearCasters(shadows);

  const tickListeners: (() => void)[] = [];
  const frameListeners: ((alpha: number, dt: number) => void)[] = [];
  const actions = new ActionMap(new Input(opts.canvas));
  const panel = new Panel(actions);
  const actor = new ActorSlot();
  const save = new Save();
  const sfx = new Sfx();
  const interactions = new Interactions(actions, panel, actor, save);
  const hud = new Hud(actions, panel, save, sfx);

  // Real shadows: on for desktops, off for phones (their biggest cost), with spots under characters
  // instead. A setting either way.
  const blobs = new BlobShadows(scene);
  const useShadows = (on: boolean) => {
    sun.shadowEnabled = on;
    casters.enabled = on;
    blobs.show(!on);
  };
  useShadows(save.get('settings.shadows', !phone));
  hud.setting({
    id: 'shadows',
    label: '🌗 Shadows (off = faster)',
    kind: 'toggle',
    order: 1,
    get: () => sun.shadowEnabled,
    set: (on) => {
      useShadows(on);
      save.set('settings.shadows', on);
    },
  });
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
    castShadow: (mesh) => casters.add(mesh),
    blobShadow: (feet, radius) => blobs.add(feet, radius),
    lite: phone,
    models: new Models(scene, (mesh) => casters.add(mesh)),
    state: new State(),
    bus: new Bus(),
    save,
    sfx,
    music: new Music(sfx),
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
    // See-through scenery around the player while playing (not in god view).
    const me = ctx.state.get('mode') === 'play' ? ctx.camera.camera.target : null;
    updateXray(scene, ctx.camera.camera, me, (me?.y ?? 0) - 0.85);
    pad.update();
    // Keep the shadow box centered on what the camera looks at.
    const t = ctx.camera.camera.target;
    sun.position.copyFrom(t).subtractInPlace(sun.direction.scale(60));
    casters.update(t);
    ctx.debug.set('fps', `fps ${engine.getFps().toFixed(0)}`);
    ctx.debug.render();
  });
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) perfMeter(engine, scene);
  scene.onAfterRenderObservable.addOnce(() => opts.onReady?.());
  engine.runRenderLoop(() => scene.render());
  // Follow the canvas's real size. A window "resize" alone can fire before a phone finishes rotating or
  // going full screen, leaving the picture stretched; watching the canvas catches the final size.
  const resize = () => engine.resize();
  window.addEventListener('resize', resize);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(opts.canvas);
  document.addEventListener('fullscreenchange', () => setTimeout(resize, 300));
  screen.orientation?.addEventListener?.('change', () => setTimeout(resize, 300));
  return ctx;
}
