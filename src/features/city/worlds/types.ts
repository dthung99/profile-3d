import type { Vec3 } from '../../../engine/index.ts';
import type { CreatureSpawn, Place, WorldZone } from '../../../contracts/game.ts';

export interface Town {
  halfX: number;
  minZ: number;
  maxZ: number;
}

/**
 * One world, in its own frame: `at(right, up, forward)` turns local meters into world ones.
 * Forward points away from town; (0, 0, 0) is where the bridge lands.
 */
export interface Site {
  id: 'sky' | 'frost' | 'ember' | 'canyon';
  name: string;
  icon: string;
  color: string;
  at(r: number, y: number, f: number): Vec3;
  /** Local yaw → world yaw. */
  yaw(local: number): number;
}

/** What a world hands back: spots for god view and its enemies. */
export interface BuiltWorld {
  places: { label: string; icon: string; at: Vec3 }[];
  creatures: CreatureSpawn[];
  /** The relic's spot (shrine top). */
  relic: Vec3;
}

export interface WorldsOut {
  places: Place[];
  creatures: CreatureSpawn[];
  zones: WorldZone[];
}
