import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import '@babylonjs/core/Culling/ray'; // enables scene.pickWithRay
import { Ray } from '@babylonjs/core/Culling/ray.core';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

/** Closest the user can zoom; walls can push the camera closer. */
const MIN_ZOOM = 3;
/** Camera distance when the page opens (and for Reset view). Closer on phones: small screen, tiny hero. */
const START_ZOOM = matchMedia('(pointer: coarse)').matches ? 10 : 14;

/** How far the camera sits, how far the user may zoom out, and its tilt (0 = top down). */
export interface CameraView {
  zoom: number;
  maxZoom: number;
  beta: number;
}

/** Where "Reset view" goes: angle around the target, tilt and distance. */
export interface CameraHome {
  alpha: number;
  beta: number;
  zoom: number;
}

/** Outdoors: looking up the street from behind the spawn. */
const DEFAULT_HOME: CameraHome = { alpha: -Math.PI / 2, beta: 1.1, zoom: START_ZOOM };

/**
 * Third-person orbit camera that follows a node.
 * Drag (left or right button) rotates, wheel zooms; CameraPad adds on-screen buttons. Never clips through walls registered with addOccluder.
 */
export class CameraRig {
  readonly camera: ArcRotateCamera;
  private readonly anchor: Mesh;
  private target: TransformNode | null = null;
  private heightOffset = 0;
  /** Meshes the camera must not go through (walls, roofs). */
  private readonly occluders = new Set<AbstractMesh>();
  /** Pull in when a wall is between the camera and the target (off for free-flying cameras). */
  collide = true;
  /** Zoom the user wants; the actual radius is shorter when a wall is in the way. */
  private desiredRadius: number;
  private lastRadius: number;
  /** Where a button turn is heading (null = not turning). */
  private turnTo: number | null = null;
  private shakeLeft = 0;
  private home: CameraHome = { ...DEFAULT_HOME };
  private readonly ray = new Ray(Vector3.Zero(), Vector3.Forward(), 1);
  private readonly scene: Scene;

  constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.scene = scene;
    this.camera = new ArcRotateCamera('camera', -Math.PI / 2, 1.1, START_ZOOM, Vector3.Zero(), scene);
    this.desiredRadius = this.lastRadius = START_ZOOM;
    const c = this.camera;
    // Draw nothing past the fog's end (scene.fogEnd = 190): it's fully hidden by then, so a bigger map
    // costs nothing for what's out there.
    c.maxZ = 200;
    c.attachControl(canvas, true);
    c.inputs.removeByType('ArcRotateCameraKeyboardMoveInput'); // arrows move the character, not the camera
    c.lowerRadiusLimit = 0.5; // the user minimum (MIN_ZOOM) is applied in update(); lower is for walls
    c.upperRadiusLimit = 30;
    c.lowerBetaLimit = 0.3;
    c.upperBetaLimit = 1.5;
    c.panningSensibility = 0;
    c.wheelDeltaPercentage = 0.01;
    const pointers = c.inputs.attached.pointers as unknown as { buttons: number[] } | undefined;
    if (pointers) pointers.buttons = [0, 2];

    // The camera orbits an invisible anchor that we move to the target each frame.
    this.anchor = CreateBox('camera-anchor', { size: 0.01 }, scene);
    this.anchor.isVisible = false;
    this.anchor.isPickable = false;
    c.setTarget(this.anchor);
  }

  /** The camera moves in front of these instead of clipping through them. */
  addOccluder(mesh: AbstractMesh): void {
    this.occluders.add(mesh);
  }

  /** The current view, e.g. to restore it later. */
  getView(): CameraView {
    return { zoom: this.desiredRadius, maxZoom: this.camera.upperRadiusLimit ?? 30, beta: this.camera.beta };
  }

  /** Jump to a view (e.g. closer and capped indoors). */
  setView(v: CameraView): void {
    this.camera.upperRadiusLimit = v.maxZoom;
    this.camera.beta = v.beta;
    this.desiredRadius = Math.min(v.zoom, v.maxZoom);
    this.camera.radius = this.lastRadius = this.desiredRadius;
  }

  /** Put the camera behind something facing `yaw` (e.g. after a teleport). */
  setBehind(yaw: number): void {
    this.camera.alpha = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  }

  /** Smoothly turn around the target by `delta` radians. */
  turn(delta: number): void {
    this.turnTo = (this.turnTo ?? this.camera.alpha) + delta;
  }

  /** Tilt: negative looks more from above, positive more from the side. */
  tilt(delta: number): void {
    const c = this.camera;
    c.beta = Math.min(c.upperBetaLimit ?? 1.5, Math.max(c.lowerBetaLimit ?? 0.3, c.beta + delta));
  }

  /** Drag-style orbit (radians). */
  orbit(dAlpha: number, dBeta: number): void {
    this.turnTo = null;
    this.camera.alpha -= dAlpha;
    this.tilt(-dBeta);
  }

  /** Multiply the zoom distance (<1 = closer). */
  zoomBy(k: number): void {
    const max = this.camera.upperRadiusLimit ?? 30;
    this.desiredRadius = Math.min(max, Math.max(MIN_ZOOM, this.desiredRadius * k));
  }

  /** Set where Reset view goes. No argument = the outdoor default (looking up the street). */
  setHome(home: CameraHome = DEFAULT_HOME): void {
    this.home = { ...home };
  }

  getHome(): CameraHome {
    return { ...this.home };
  }

  /** Back to the home view (smooth turn, the short way round). */
  reset(): void {
    const c = this.camera.alpha;
    const a = this.home.alpha;
    this.turnTo = c + Math.atan2(Math.sin(a - c), Math.cos(a - c));
    this.camera.beta = this.home.beta;
    this.desiredRadius = Math.min(this.home.zoom, this.camera.upperRadiusLimit ?? 30);
  }

  follow(node: TransformNode | null, heightOffset = 0.8): void {
    this.target = node;
    this.heightOffset = heightOffset;
  }

  /**
   * Converts input axes (forward/back, left/right) to a world-space direction relative
   * to the camera, so "forward" always means "away from the camera". Length ≤ 1.
   */
  /** Which mouse buttons rotate the view (0 left, 1 middle, 2 right). Free the others for e.g. dragging the map. */
  setRotateButtons(buttons: number[]): void {
    const pointers = this.camera.inputs.attached.pointers as unknown as { buttons: number[] } | undefined;
    if (pointers) pointers.buttons = buttons;
  }

  /** Ground meters per screen pixel at the target (for dragging the map). */
  metersPerPixel(): number {
    const engine = this.scene.getEngine();
    // In CSS pixels (what a drag measures), whatever the render resolution (phones draw at 2×).
    const h = engine.getRenderHeight() * engine.getHardwareScalingLevel() || 1;
    return (2 * this.camera.radius * Math.tan(this.camera.fov / 2)) / h;
  }

  toWorld(forward: number, strafe: number): { x: number; z: number } {
    // Camera sits at (cos α, sin α) from its target, so forward is the opposite.
    const fx = -Math.cos(this.camera.alpha);
    const fz = -Math.sin(this.camera.alpha);
    // Right of forward in Babylon's left-handed axes (x right, z forward).
    let x = fx * forward + fz * strafe;
    let z = fz * forward - fx * strafe;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  /** Shake the view for a moment (big hits). */
  shake(strength = 0.3): void {
    this.shakeLeft = Math.max(this.shakeLeft, strength);
  }

  /** What the camera follows. */
  following(): TransformNode | null {
    return this.target;
  }

  /** The point the camera looks at (world). */
  focus(): Vector3 {
    return this.anchor.position;
  }

  update(): void {
    if (!this.target) return;
    this.anchor.position.copyFrom(this.target.position);
    this.anchor.position.y += this.heightOffset;
    if (this.shakeLeft > 0.01) {
      const s = this.shakeLeft;
      this.anchor.position.x += (Math.random() - 0.5) * s;
      this.anchor.position.y += (Math.random() - 0.5) * s;
      this.anchor.position.z += (Math.random() - 0.5) * s;
      this.shakeLeft *= 0.88;
    } else this.shakeLeft = 0;

    const c = this.camera;
    if (this.turnTo !== null) {
      const d = this.turnTo - c.alpha;
      if (Math.abs(d) < 0.002) {
        c.alpha = this.turnTo;
        this.turnTo = null;
      } else c.alpha += d * 0.18;
    }
    // Wheel zoom since last frame goes to the desired radius.
    this.desiredRadius = Math.min(
      c.upperRadiusLimit ?? 30,
      Math.max(MIN_ZOOM, this.desiredRadius + (c.radius - this.lastRadius)),
    );
    let radius = this.desiredRadius;
    if (this.collide && this.occluders.size) {
      const sb = Math.sin(c.beta);
      this.ray.origin.copyFrom(this.anchor.position);
      this.ray.direction.set(Math.cos(c.alpha) * sb, Math.cos(c.beta), Math.sin(c.alpha) * sb);
      this.ray.length = radius;
      const hit = this.scene.pickWithRay(this.ray, (m) => this.occluders.has(m));
      if (hit?.hit) radius = Math.max(0.6, hit.distance - 0.3);
    }
    c.radius = this.lastRadius = radius;
  }
}
