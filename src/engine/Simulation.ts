import type { World } from '@dimforge/rapier3d';
import { TICK_DT } from './constants.ts';
import { Crowd } from './crowd.ts';
import { HitSystem, type Vec3 } from './hits.ts';
import { RAPIER } from './physics.ts';

export type System = (dt: number) => void;

/** What a floor does to whoever stands on it (see Simulation.grounds). */
export interface Ground {
  /** Grip 0..1: 1 = normal, low = ice (you slide). */
  traction?: number;
  /** Hearts lost on touch (lava); you're also thrown up. */
  hurt?: number;
  /** Throws you up at this speed (spring pads, lava). */
  bounce?: number;
  /** The floor moves this fast (m/s): you ride along. Updated by its owner every step. */
  velocity?: Vec3;
  /** Called every step someone stands on it (crumbling ledges, sinking rocks). */
  onStand?: () => void;
}

/** One game world: physics + hits + the systems features register. Same code on client and server. */
export class Simulation {
  readonly world: World;
  readonly hits = new HitSystem();
  /** Characters pushing each other softly. */
  readonly crowd = new Crowd();
  /** Special floors by collider handle: ice, lava, moving platforms, springs. */
  readonly grounds = new Map<number, Ground>();
  tick = 0;
  private readonly systems: System[] = [];

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = TICK_DT;
  }

  addSystem(system: System): void {
    this.systems.push(system);
  }

  step(): void {
    this.crowd.step(); // pushes for this step's moves
    for (const system of this.systems) system(TICK_DT);
    this.world.step();
    this.tick++;
  }
}
