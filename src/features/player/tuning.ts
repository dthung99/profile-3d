/** All player numbers in one place. Units: meters, seconds, radians. */
export const PLAYER = {
  // Shape (capsule): total height = 2 * (halfHeight + radius) = 1.7 m
  radius: 0.35,
  halfHeight: 0.5,

  // Movement
  walkSpeed: 6,
  runSpeed: 10.5,
  groundAccel: 14,
  airAccel: 3,
  turnSpeed: 12,
  gravity: 42,
  jumpSpeed: 13.5, // peak height = jumpSpeed² / (2·gravity) ≈ 2.2 m, up in ~0.32 s
  fallMul: 1.6, // falling pulls harder than rising: snappy, not floaty
  jumpCutMul: 2.2, // let go of jump early = a short hop
  coyoteTime: 0.12, // still jump this long after walking off an edge
  jumpBuffer: 0.12, // jump pressed this long before landing still counts
  maxFall: 30, // terminal fall speed (m/s)
  floatGravity: 25, // gravity while wings / jetpack / cape are active (items tuned for it)
  seaLevel: -0.6, // the sea's surface (see city/worlds)
  fallResetY: -4, // below the sea (y ≈ -0.6): you fell in

  // Dash (Z): short burst in the move direction (or facing). One air dash per jump.
  dash: {
    speed: 28,
    duration: 0.18,
    cooldown: 0.45,
    endSpeedKeep: 0.4, // fraction of dash speed kept after it ends
  },

  // Punch combo (3 hits)
  punch: {
    duration: [0.36, 0.36, 0.5],
    activeFrom: 0.1,
    activeTo: 0.2,
    reach: 1.05, // hit sphere center, in front of the player
    hitRadius: 0.8,
    force: [4, 4, 10],
    damage: [1, 1, 2],
    lunge: 2.5, // forward step speed at swing start
  },

  // Heavy attack (X): wind up, then one big hit. Weapons get a stronger version of their swing.
  heavy: {
    duration: 0.8,
    windup: 0.36, // hit moment
    activeTo: 0.46,
    reach: 1.3,
    hitRadius: 1.1,
    force: 15,
    damage: 3,
    lunge: 6, // forward hop at the hit moment
    cooldown: 0.5, // after the swing ends
  },

  // Soft auto-aim
  aimRange: 3.5,
  /** Auto-aim: how far to either side of your line a target can be. */
  aimWidth: 1.5,

  // Reactions
  hitstun: 0.35,
  knockdown: 1.0,
  getup: 0.5,
  knockFriction: 5,
  knockLift: 7, // upward pop on knockdown (falls with the short-hop gravity)

  // Hearts and equipment
  hearts: 5,
  invuln: 1.2, // seconds of blinking after a hit
  shieldEvery: 10, // wizard hat
  shieldAfterHit: 6,
  /** Melee hits reach this much higher than usual (flyers just overhead). */
  reachUp: 1.5, // stone crown: refills this long after your last hit
  regenEvery: 12, // heart amulet: seconds per heart
  glideFall: 2.2, // cape: max fall speed
  flySpeed: 7, // wings: climb speed
  flyTime: 3, // wings: seconds of stamina
} as const;
