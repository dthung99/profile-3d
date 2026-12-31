/**
 * The game's shared vocabulary: what features tell each other through ctx.state and ctx.bus.
 * Plain types only. Add a key here, set it in one feature, read it in others: no imports between them.
 */

/** Equipment slots. Hand = what C does; companion follows you; charm = passive bonus. */
export type Slot = 'head' | 'feet' | 'back' | 'hand' | 'companion' | 'charm' | 'trinket' | 'outfit';

/**
 * Numeric effects of everything equipped, summed. Missing = 0 (or ×1 for *Mul).
 * The player, loot and city read these; the gear feature computes them.
 */
export interface Mods {
  /** Extra jumps in the air (rocket sneakers). */
  airJumps?: number;
  /** Run and walk speed multiplier (speed boots). */
  runMul?: number;
  /** Jump height multiplier (spring boots). */
  jumpMul?: number;
  /** Hold jump while falling to float down (cape). */
  glide?: number;
  /** Seconds of hover while holding jump in the air (jetpack). */
  hover?: number;
  /** Extra dashes in the air. */
  airDashes?: number;
  /** Hold jump to fly up, uses stamina (wings). */
  fly?: number;
  /** Walk through walls (pet bug). */
  noclip?: number;
  /** Extra hearts. */
  hearts?: number;
  /** Blocks one hit every 10 s. */
  shield?: number;
  /** Regain a heart every 12 s / regen. */
  regen?: number;
  /** Coin pickup radius in meters (default 1.2). */
  magnet?: number;
  /** Coin multiplier (lucky clover: 1.5). */
  coinMul?: number;
  /** Chance (0..1) that a hit crits for double damage (graduation cap). */
  crit?: number;
  /** Attack range multiplier: fists, weapons, shots (Long-arm charm). */
  reachMul?: number;
  /** Every hit you land freezes the enemy this many seconds (Frost charm, Frost Bay relic). */
  freeze?: number;
  /** Every 6th hit you land zaps one more enemy nearby (Thunder charm). */
  thunder?: number;
  /** Enemies that hit you take this much damage back (Thorn charm). */
  thorns?: number;
  /** Every 8th enemy you beat heals one heart (Vampire fang). */
  vampire?: number;
  /** Enemies and crates sometimes drop a heart (Snack pouch). */
  snacks?: number;
  /** Hits never push, stun or knock you down, and the shield refills 6 s after your last hit
   * (Stone crown, Stone Canyon relic). */
  steady?: number;
}

/** How the swing looks; the gear feature decides what it hits. */
export type SwingMove = 'chop' | 'slice' | 'spin' | 'throw' | 'cast' | 'raise';

export interface Loadout {
  mods: Mods;
  /** Equipped hand item: C swings it instead of punching. */
  /** onX: a tool used with X (grappling hook); C stays your normal punches. */
  /** Outfit: which character model to wear (looks only); null = the default. */
  outfit: string | null;
  weapon: { id: string; move: SwingMove; time: number; range: number; onX?: boolean } | null;
}

/** A spot to jump to in god view. */
export interface Place {
  id: string;
  label: string;
  icon: string;
  /** Sidebar section, e.g. "Street" or a house name. */
  group: string;
  x: number;
  z: number;
  yaw: number;
}

export interface Zone {
  x: number;
  z: number;
  r: number;
}

export type GameMode = 'play' | 'dead' | 'god';

/**
 * One world's ground: a box in its own frame, from the bridge landing (x, z) facing (fx, fz):
 * forward in [-back, ahead], sideways within ±half. `entry` is where you land with no checkpoint.
 */
export interface WorldZone {
  id: string;
  name: string;
  x: number;
  z: number;
  fx: number;
  fz: number;
  back: number;
  ahead: number;
  half: number;
  entry: { x: number; z: number; yaw: number };
}

/** The world a point lies in, if any. */
export function worldAt(zones: readonly WorldZone[], x: number, z: number): WorldZone | null {
  for (const w of zones) {
    const f = (x - w.x) * w.fx + (z - w.z) * w.fz;
    const r = (x - w.x) * w.fz - (z - w.z) * w.fx;
    if (f >= -w.back && f <= w.ahead && Math.abs(r) <= w.half) return w;
  }
  return null;
}

/** The worlds' enemies: how they act (kind) and look (skin, the world's element). */
export type CreatureKind = 'hopper' | 'shooter' | 'charger' | 'flyer' | 'guardian';
export type CreatureSkin = 'air' | 'water' | 'fire' | 'earth';

export interface CreatureSpawn {
  id: string;
  kind: CreatureKind;
  skin: CreatureSkin;
  /** Which world (city sets it): the guardian's defeat opens that world's shrine. */
  world?: string;
  /** Where it stands (feet), and how far it roams from there (0 = stays put). */
  x: number;
  y: number;
  z: number;
  r: number;
}

declare module '../engine/State.ts' {
  interface GameState {
    /** Set by gear. */
    loadout: Loadout;
    /** Set by player. */
    /** `shield`: ready now; `hasShield`: a shield is worn (shown empty while it refills). */
    hearts: { hp: number; max: number; shield: boolean; hasShield: boolean };
    /** Wings stamina 0..1, or null when not flying. Set by player. */
    stamina: number | null;
    /** Set by god view. */
    mode: GameMode;
    /** Set by city: sidebar targets in god view. */
    places: Place[];
    /** Set by city: no enemies here (plaza, store). Interiors are always safe. */
    safeZones: Zone[];
    /** Set by city: where enemies and townsfolk live. */
    npcZones: (Zone & { kind: 'street' | 'guard' })[];
    /** Set by city: the worlds' enemies (the creatures feature brings them to life). */
    creatureSpawns: CreatureSpawn[];
    /** Set by city: where each world lies (god view only lets you land at its checkpoints). */
    worldZones: WorldZone[];
    /** The owner's contact links (label, url), published by the city for the guestbook. */
    contactLinks: { label: string; url: string }[];
    /** Set by city: each world's chosen level, 0..2 (= ★..★★★). Enemies and hazards follow it. */
    worldLevels: Record<string, number>;
    /** Set by player: what the character is doing (idle, walk, run, air, dash, punch…). */
    playerState: string;
    /** Set by creatures: a guardian fight is on (its health bar shows). The music follows it. */
    bossFight: boolean;
    /** Set by city: every breakable tech logo (id + tech name), for badge totals. */
    logos: { id: string; name: string }[];
  }
  interface GameEvents {
    /** Ask the player to drop dead (god view key). */
    'player.kill': void;
    /** The player died (any cause). */
    'player.dead': { cause: 'self' | 'hit' };
    /** Stand up here (god view "Descend"). */
    /** Stand up at (x, z): on the ground there, or at height `y` when given (a checkpoint). */
    'player.revive': { x: number; y?: number; z: number; yaw: number };
    /** A weapon swing reached its hit moment. */
    'player.attack': { x: number; y: number; z: number; yaw: number; heavy?: boolean };
    /** A fall (into the sea, off a sky island) now puts the player back here. */
    'player.checkpoint': { x: number; y: number; z: number };
    /** Drop through the floor (thin ice broke): back to the last checkpoint, like a fall. */
    'player.plunge': void;
    /** Drain wings stamina (★★★ Sky gusts), 0..1. */
    'player.tire': { amount: number };
    /** The player fell and was put back at the last checkpoint. */
    'player.fell': { x: number; y: number; z: number };
    /** A world's enemy was beaten (a guardian opens its world's shrine). */
    'creature.defeated': { id: string; kind: CreatureKind; world: string };
    /** Give an item for free (a world's relic): owned and equipped. */
    'gear.grant': { id: string };
    /** Push the player (explosions): added to its velocity. With `hold`, a zip (grappling hook): velocity set, kept that many seconds. */
    'player.impulse': { x: number; y: number; z: number; hold?: number };
    /**
     * A world's run is over (its guardian beaten): its flags go dark and stay off until you're back
     * at its entrance, and falls, deaths and reloads start you from that entrance.
     */
    'world.restart': { world: string };
    /** You're back at a world's entrance after a win: flags work again and its guardian is back. */
    'world.rearm': { world: string };
    /** Give the player back hearts (the town fountain, a heart pickup). */
    'player.heal': { amount: number };
    /** Spawn coins here (crate broken, enemy defeated). */
    'loot.drop': { x: number; y: number; z: number; coins: number };
    /** A tech logo was destroyed: its badge goes to the wallet. */
    'badge.found': { id: string; name: string };
    /** Badges won (a world level's guardian): `count` badges, families rolled by the shop's needs. */
    'badge.reward': { count: number; title?: string };
    /** Draw a swing: a fading crescent of this radius and arc (radians) facing yaw. */
    'fx.slash': { x: number; y: number; z: number; yaw: number; radius: number; arc: number; color?: string };
    /** Pop-up text over a spot (CRIT!, damage numbers), rising and fading. */
    'fx.text': { x: number; y: number; z: number; text: string; color?: string; big?: boolean };
    /** A hit landed here: flash and sparks. power ~1 (0.5 light … 2 huge). */
    'fx.impact': { x: number; y: number; z: number; power: number };
    /** An enemy froze here (ice burst + crack), or thawed (`thaw`: the ice shatters). */
    'fx.freeze': { x: number; y: number; z: number; thaw?: boolean };
    /** A short lightning zigzag between two points (Thunder charm). */
    'fx.zap': { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } };
    /** Reached the roof of the relic tower in the town square. */
    'tower.climbed': void;
    /** A town fighter was beaten. */
    'npc.defeated': void;
    /** Something was bought in the shop. */
    'gear.bought': void;
    /** A breakable prop broke (crate, vase…). */
    'prop.broken': { type: string };
    /** A guarded treasure chest in town was smashed open. */
    'chest.opened': void;
    /** The first-visit controls tutorial finished or was skipped. */
    'tutorial.done': void;
    /** First-visit intro popup was closed. */
    'intro.done': void;
  }
}

/**
 * Badges for each guardian win at ★ / ★★ / ★★★ (★ gives the relic). Paid every time, so the hard
 * levels can be farmed; each badge's family is random, weighted by what the shop sells.
 */
export const WORLD_BADGES = [0, 3, 5] as const;

/** Interiors are built far from the street (x ≥ this): always safe, no enemies. */
export const INTERIOR_X = 300;

/** Hit-system ids of hostile NPCs start with this (the drone and others aim only at these). */
export const ENEMY_PREFIX = 'enemy-';
