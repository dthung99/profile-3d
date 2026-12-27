import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Vec3 } from './hits.ts';

/** The thing the visitor controls, as other features see it (no import of the player feature). */
export interface Actor {
  /** Its id in the hit system (enemies aim at it). */
  readonly id: string;
  /** The drawn character (the camera follows it). */
  readonly node: TransformNode;
  position(): Vec3;
  /** Move instantly (doors, portals). yaw = new facing. */
  teleport(position: Vec3, yaw: number): void;
  /**
   * Hang equipment on it (slot: head, back, chest, hand, feet); null takes it off.
   * Built in character space (meters, +z forward). raw = made for the rig (KayKit weapons).
   */
  equip?(slot: string, make: (() => TransformNode) | null, raw?: boolean): void;
}

/** Holds the current actor. The player feature fills it; doors, interactions etc. use it. */
export class ActorSlot {
  private actor: Actor | null = null;

  set(actor: Actor): void {
    this.actor = actor;
  }

  get(): Actor | null {
    return this.actor;
  }
}
