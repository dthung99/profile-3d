import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { lerpAngle } from '../../engine/index.ts';
import type { PlayerSnapshot } from './PlayerSim.ts';
import { PLAYER as P } from './tuning.ts';

const HEIGHT = 2 * (P.halfHeight + P.radius);

/**
 * Greybox look: capsule + "nose" (facing) + fist that extends on punch.
 * Swap for a real model later; the sim doesn't change.
 */
export class PlayerView {
  /** Interpolated position, at the capsule center. Camera follows this. */
  readonly root: TransformNode;
  private readonly pose: TransformNode;
  private readonly fist: Mesh;
  private readonly mat: StandardMaterial;

  constructor(scene: Scene, id: string, color: string) {
    this.root = new TransformNode(`player-${id}`, scene);
    this.pose = new TransformNode(`pose-${id}`, scene);
    this.pose.parent = this.root;

    this.mat = new StandardMaterial(`player-mat-${id}`, scene);
    this.mat.diffuseColor = Color3.FromHexString(color);
    this.mat.specularColor = Color3.Black();

    const body = CreateCapsule(`body-${id}`, { height: HEIGHT, radius: P.radius }, scene);
    body.material = this.mat;
    body.parent = this.pose;

    const nose = CreateBox(`nose-${id}`, { width: 0.25, height: 0.12, depth: 0.2 }, scene);
    nose.position.set(0, 0.45, P.radius);
    nose.material = this.mat;
    nose.parent = this.pose;

    this.fist = CreateBox(`fist-${id}`, { size: 0.22 }, scene);
    this.fist.position.set(0.2, 0.15, 0.3);
    this.fist.material = this.mat;
    this.fist.parent = this.pose;

    for (const m of [body, nose, this.fist]) m.isPickable = false;
  }

  /** Draw the state between the last two ticks (alpha 0..1) for smooth motion at any FPS. */
  update(prev: PlayerSnapshot, curr: PlayerSnapshot, alpha: number): void {
    this.root.position.set(
      prev.x + (curr.x - prev.x) * alpha,
      prev.y + (curr.y - prev.y) * alpha,
      prev.z + (curr.z - prev.z) * alpha,
    );
    this.root.rotation.y = lerpAngle(prev.yaw, curr.yaw, alpha);

    const s = curr;
    // Punch: fist shoots forward during the active window. Hit 3 = bigger swing.
    const punching =
      s.state === 'punch' && s.stateTime >= P.punch.activeFrom - 0.05 && s.stateTime <= P.punch.activeTo + 0.05;
    this.fist.position.z = punching ? P.punch.reach + (s.combo === 3 ? 0.2 : 0) : 0.3;
    this.fist.position.x = s.combo === 2 ? -0.2 : 0.2;

    // Knockdown: lie on the back, then get up.
    let lean = 0;
    if (s.state === 'knockdown') lean = Math.min(1, s.stateTime / 0.2);
    else if (s.state === 'getup') lean = 1 - s.stateTime / P.getup;
    // Forward tilt: strong while dashing, slight while running.
    const tilt = s.state === 'dash' ? 0.5 : s.state === 'run' ? 0.12 : 0;
    this.pose.rotation.x = (-Math.PI / 2) * lean + tilt;
    this.pose.position.y = -(HEIGHT / 2 - P.radius) * lean;
    this.pose.scaling.set(1, s.state === 'dash' ? 0.85 : 1, s.state === 'dash' ? 1.25 : 1);

    // Flash when hit.
    const flash = (s.state === 'hitstun' && s.stateTime < 0.15) || (s.state === 'knockdown' && s.stateTime < 0.15);
    this.mat.emissiveColor = flash ? new Color3(0.9, 0.2, 0.2) : Color3.Black();
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.mat.dispose();
  }
}
