/**
 * Bare-hands moves that depend on what you're doing when you press C or X.
 * Add a move: describe it here, then pick it in PlayerSim.pickMove.
 */
export type MoveId = 'dashStrike' | 'dashHeavy' | 'runStrike' | 'runHeavy' | 'airSpin' | 'groundPound';

export interface MoveDef {
  /** Character clip, stretched over `duration`. */
  clip: string;
  duration: number;
  /** Hit window (s from the start). */
  from: number;
  to: number;
  /** Hit sphere: center this far in front (0 = around you), radius. */
  reach: number;
  radius: number;
  damage: number;
  force: number;
  knockdown?: boolean;
  /** How fast speed bleeds off (0 = keep all momentum). */
  friction: number;
  /** Forward speed set at the hit moment. */
  boost?: number;
  /** Vertical speed set at the start (air moves). */
  lift?: number;
  /** Swing look: arc (radians) and color; impact size. */
  arc: number;
  color: string;
  power: number;
  heavy?: boolean;
}

export const MOVES: Record<MoveId, MoveDef> = {
  // C while dashing: a flying punch that keeps your speed.
  dashStrike: {
    clip: 'Unarmed_Melee_Attack_Punch_B',
    duration: 0.34,
    from: 0.02,
    to: 0.24,
    reach: 0.9,
    radius: 0.95,
    damage: 2,
    force: 11,
    friction: 4,
    arc: 1.4,
    color: '#7fdcff',
    power: 1.3,
  },
  // X while dashing: a rocket kick that bursts further forward and knocks down.
  dashHeavy: {
    clip: 'Unarmed_Melee_Attack_Kick',
    duration: 0.5,
    from: 0.04,
    to: 0.32,
    reach: 0.9,
    radius: 1.05,
    damage: 3,
    force: 17,
    knockdown: true,
    friction: 5,
    boost: 17,
    arc: 1.2,
    color: '#4da3ff',
    power: 1.8,
    heavy: true,
  },
  // C while running: a quick jab on the move.
  runStrike: {
    clip: 'Unarmed_Melee_Attack_Punch_A',
    duration: 0.34,
    from: 0.06,
    to: 0.22,
    reach: 1.1,
    radius: 0.85,
    damage: 1.5,
    force: 9,
    friction: 3,
    arc: 1.6,
    color: '#ffffff',
    power: 1.1,
  },
  // X while running: a charging slam with a long leap.
  runHeavy: {
    clip: '2H_Melee_Attack_Chop',
    duration: 0.7,
    from: 0.26,
    to: 0.4,
    reach: 1.4,
    radius: 1.15,
    damage: 3,
    force: 18,
    knockdown: true,
    friction: 6,
    boost: 11,
    arc: 2.4,
    color: '#ff8a3d',
    power: 2,
    heavy: true,
  },
  // C in the air: a spin kick all around you, with a little hang time. Once per jump.
  airSpin: {
    clip: '2H_Melee_Attack_Spin',
    duration: 0.42,
    from: 0.06,
    to: 0.32,
    reach: 0,
    radius: 1.5,
    damage: 1.5,
    force: 9,
    friction: 2,
    lift: 3.5,
    arc: Math.PI * 2 - 0.01,
    color: '#ffffff',
    power: 1.2,
  },
  // X in the air: dive down and shake the ground where you land.
  groundPound: {
    clip: '2H_Melee_Attack_Chop',
    duration: 0.4, // after landing
    from: 0,
    to: 0.08,
    reach: 0,
    radius: 3,
    damage: 3,
    force: 15,
    knockdown: true,
    friction: 20,
    arc: Math.PI * 2 - 0.01,
    color: '#ffd166',
    power: 2,
    heavy: true,
  },
};

/** Ground pound: hang this long, then dive at this speed. */
export const POUND = { hang: 0.14, dive: 28 };
