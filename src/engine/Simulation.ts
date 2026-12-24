import type { World } from '@dimforge/rapier3d-compat';
import { TICK_DT } from './constants.ts';
import { HitSystem } from './hits.ts';
import { RAPIER } from './physics.ts';

export type System = (dt: number) => void;

/** One game world: physics + hits + the systems features register. Same code on client and server. */
export class Simulation {
  readonly world: World;
  readonly hits = new HitSystem();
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
    for (const system of this.systems) system(TICK_DT);
    this.world.step();
    this.tick++;
  }
}
