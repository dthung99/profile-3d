/** How an NPC decides what to do (brains in Npc.ts). */
export type Brain = 'hunter' | 'neutral' | 'guard' | 'thief' | 'townsfolk';

export interface NpcDef {
  id: string;
  /** Model path under /models (KayKit, CC0). */
  model: string;
  brain: Brain;
  hp: number;
  walk: number;
  run: number;
  /** Hearts it takes per hit. */
  damage: number;
  /** Seconds of "!" before the hit lands: time to dodge. */
  windup: number;
  cooldown: number;
  coins: number;
  /** How many may exist at once. */
  cap: number;
  /** Model height (m). */
  height: number;
  /** How far its attack reaches (m, default 1.5). Ranged fighters attack from up to this far. */
  reach?: number;
  /** How it fights: melee (default), ranged (keeps away, throws bones) or lunge (steps in as it swings). */
  style?: 'melee' | 'ranged' | 'lunge';
  /** How each rank grows (index 0..2 = ★..★★★); missing = RANK defaults. */
  grow?: { hp?: number[]; speed?: number[] };
  /** Townsfolk: things they say when you walk up. */
  lines?: string[];
}

/**
 * Fighter ranks: each kind comes back stronger after you beat 5 of it (★ → ★★ → ★★★).
 * Index 0..2. hp and speed come from the def's `grow` when it has one (each kind grows its own way).
 */
export const RANK = {
  winsPerRank: 5,
  hp: [1, 1.6, 2.5],
  speed: [1, 1.2, 1.4],
  windup: [1, 0.8, 0.7],
  cooldown: [1, 0.85, 0.7],
  damage: [1, 1, 2],
  coins: [1, 1.5, 2.5],
  reach: [0, 0.4, 0.6],
  size: [1, 1.1, 1.2],
  name: ['Rookie', 'Veteran', 'Champion'],
};

const SK = 'kaykit-skeletons';
const AD = 'kaykit-adventurers';

/**
 * Everyone who lives on the street. To add a kind: an entry here (and, for new behavior,
 * a brain in Npc.ts). Gentle on purpose: wind-ups are long and hits take one heart.
 * Few but tough (and rich): fewer characters on screen keeps phones smooth.
 */
export const NPCS: NpcDef[] = [
  {
    id: 'minion',
    model: `${SK}/Skeleton_Minion.glb`,
    brain: 'neutral',
    // Fast and frail; ranks make it quicker more than tougher.
    hp: 4,
    walk: 1.8,
    run: 5.4,
    damage: 1,
    windup: 0.5,
    cooldown: 1.0,
    coins: 5,
    cap: 4,
    height: 1.55,
    reach: 1.6,
    grow: { hp: [1, 1.3, 1.8], speed: [1, 1.3, 1.5] },
  },
  {
    id: 'hunter',
    model: `${SK}/Skeleton_Mage.glb`,
    brain: 'hunter',
    // Ranged: keeps its distance and throws bones (dodge sideways).
    hp: 7,
    walk: 2,
    run: 5.2,
    damage: 1,
    windup: 0.6,
    cooldown: 1.8,
    coins: 12,
    cap: 1,
    height: 1.8,
    reach: 12,
    style: 'ranged',
    grow: { hp: [1, 1.5, 2.2], speed: [1, 1.15, 1.3] },
  },
  {
    id: 'guard',
    model: `${SK}/Skeleton_Warrior.glb`,
    brain: 'guard',
    // Slow tank: lunges in with a long swing; ranks make it tougher more than quicker.
    hp: 18,
    walk: 1.5,
    run: 4.2,
    damage: 1,
    windup: 0.9,
    cooldown: 1.3,
    coins: 16,
    cap: 1,
    height: 1.85,
    reach: 2.2,
    style: 'lunge',
    grow: { hp: [1, 1.8, 3], speed: [1, 1.1, 1.2] },
  },
  {
    id: 'thief',
    model: `${SK}/Skeleton_Rogue.glb`,
    brain: 'thief',
    hp: 2,
    walk: 2.2,
    run: 7,
    damage: 0,
    windup: 1,
    cooldown: 1,
    coins: 20,
    cap: 1,
    height: 1.6,
  },
  {
    id: 'knight',
    model: `${AD}/Knight.glb`,
    brain: 'townsfolk',
    hp: 1,
    walk: 1.4,
    run: 1.4,
    damage: 0,
    windup: 1,
    cooldown: 1,
    coins: 0,
    cap: 1,
    height: 1.75,
    // The knight: combat and safety.
    lines: [
      'Skeletons can’t follow you indoors. Or onto the plaza.',
      'Watch for the <b>!</b> over a skeleton: that’s your cue to dodge.',
      'Double-tap an arrow to run. <kbd>Z</kbd> to dash out of trouble.',
      'Lost all your hearts? No worries: you just become a ghost for a bit.',
      'That guard at the end of the street sits on a treasure chest…',
      'The pale ones only fight back. The mages? They hunt you.',
    ],
  },
  {
    id: 'mage',
    model: `${AD}/Mage.glb`,
    brain: 'townsfolk',
    hp: 1,
    walk: 1.3,
    run: 1.3,
    damage: 0,
    windup: 1,
    cooldown: 1,
    coins: 0,
    cap: 1,
    height: 1.95,
    // The mage: badges, secrets and god view.
    lines: [
      'Press <kbd>K</kbd> to become a god. Trust me, it’s fun.',
      'Smash the floating logos inside the houses: each one is a badge.',
      'Rare gear costs badges as well as coins. Collect them all!',
      'The graduation cap makes logos glow through walls.',
      'I heard something buzzing in a basement down the street…',
      'In god view, click any glowing ring to read it.',
    ],
  },
  {
    id: 'villager',
    model: `${AD}/Rogue_Hooded.glb`,
    brain: 'townsfolk',
    hp: 1,
    walk: 1.5,
    run: 1.5,
    damage: 0,
    windup: 1,
    cooldown: 1,
    coins: 0,
    cap: 1,
    height: 1.7,
    // The villager: coins and shopping.
    lines: [
      'Break crates and barrels for coins.',
      'The stall on the plaza sells Rocket sneakers: double jump!',
      'A sneaky skeleton with a coin bag runs away. Catch it!',
      'Press <kbd>I</kbd> to open your bag and change gear.',
      'A cat companion picks up coins for you. Cute <i>and</i> useful.',
      'Walk up to a glowing ring and press <kbd>Enter</kbd> to read it.',
    ],
  },
];

export const ALL_NPC_MODELS = [...new Set(NPCS.map((n) => n.model))];
