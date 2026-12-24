import type { Vec3 } from './hits.ts';

/** The thing the visitor controls, as other features see it (no import of the player feature). */
export interface Actor {
  position(): Vec3;
  /** Move instantly (doors, portals). yaw = new facing. */
  teleport(position: Vec3, yaw: number): void;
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
