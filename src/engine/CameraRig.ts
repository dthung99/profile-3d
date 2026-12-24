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
/** Camera distance when the page opens. */
const START_ZOOM = 14;

/** How far the camera sits, how far the user may zoom out, and its tilt (0 = top down). */
export interface CameraView {
  zoom: number;
  maxZoom: number;
  beta: number;
}

/**
 * Third-person orbit camera that follows a node.
 * Right-drag rotates, wheel zooms. Never clips through walls registered with addOccluder.
 */
export class CameraRig {
  readonly camera: ArcRotateCamera;
  private readonly anchor: Mesh;
  private target: TransformNode | null = null;
  private heightOffset = 0;
  /** Meshes the camera must not go through (walls, roofs). */
  private readonly occluders = new Set<AbstractMesh>();
  /** Zoom the user wants; the actual radius is shorter when a wall is in the way. */
  private desiredRadius: number;
  private lastRadius: number;
  private readonly ray = new Ray(Vector3.Zero(), Vector3.Forward(), 1);
  private readonly scene: Scene;

  constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.scene = scene;
    this.camera = new ArcRotateCamera('camera', -Math.PI / 2, 1.1, START_ZOOM, Vector3.Zero(), scene);
    this.desiredRadius = this.lastRadius = START_ZOOM;
    const c = this.camera;
    c.attachControl(canvas, true);
    c.inputs.removeByType('ArcRotateCameraKeyboardMoveInput'); // arrows move the character, not the camera
    c.lowerRadiusLimit = 0.5; // the user minimum (MIN_ZOOM) is applied in update(); lower is for walls
    c.upperRadiusLimit = 30;
    c.lowerBetaLimit = 0.3;
    c.upperBetaLimit = 1.5;
    c.panningSensibility = 0;
    c.wheelDeltaPercentage = 0.01;
    const pointers = c.inputs.attached.pointers as unknown as { buttons: number[] } | undefined;
    if (pointers) pointers.buttons = [2];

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

  follow(node: TransformNode | null, heightOffset = 0.8): void {
    this.target = node;
    this.heightOffset = heightOffset;
  }

  /**
   * Converts input axes (forward/back, left/right) to a world-space direction relative
   * to the camera, so "forward" always means "away from the camera". Length ≤ 1.
   */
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

  update(): void {
    if (!this.target) return;
    this.anchor.position.copyFrom(this.target.position);
    this.anchor.position.y += this.heightOffset;

    const c = this.camera;
    // Wheel zoom since last frame goes to the desired radius.
    this.desiredRadius = Math.min(
      c.upperRadiusLimit ?? 30,
      Math.max(MIN_ZOOM, this.desiredRadius + (c.radius - this.lastRadius)),
    );
    let radius = this.desiredRadius;
    if (this.occluders.size) {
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
