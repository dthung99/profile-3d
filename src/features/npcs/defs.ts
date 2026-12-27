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
  /** Townsfolk: things they say when you walk up. */
  lines?: string[];
}

const SK = 'kaykit-skeletons';
const AD = 'kaykit-adventurers';

/**
 * Everyone who lives on the street. To add a kind: an entry here (and, for new behavior,
 * a brain in Npc.ts). Gentle on purpose: wind-ups are long and hits take one heart.
 */
export const NPCS: NpcDef[] = [
  {
    id: 'minion',
    model: `${SK}/Skeleton_Minion.glb`,
    brain: 'neutral',
    hp: 3,
    walk: 1.6,
    run: 4.6,
    damage: 1,
    windup: 0.7,
    cooldown: 1.2,
    coins: 3,
    cap: 7,
    height: 1.55,
  },
  {
    id: 'hunter',
    model: `${SK}/Skeleton_Mage.glb`,
    brain: 'hunter',
    hp: 4,
    walk: 2,
    run: 5.2,
    damage: 1,
    windup: 0.75,
    cooldown: 1.4,
    coins: 6,
    cap: 2,
    height: 1.8,
  },
  {
    id: 'guard',
    model: `${SK}/Skeleton_Warrior.glb`,
    brain: 'guard',
    hp: 7,
    walk: 1.6,
    run: 5,
    damage: 1,
    windup: 0.8,
    cooldown: 1.1,
    coins: 8,
    cap: 2,
    height: 1.85,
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
    cap: 3,
    height: 1.75,
    lines: [
      'Press <kbd>K</kbd> to become a god. Trust me, it’s fun.',
      'Skeletons can’t follow you indoors. Or onto the plaza.',
      'That guard at the end of the street sits on a treasure chest…',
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
    cap: 2,
    height: 1.95,
    lines: [
      'Smash the floating logos inside the houses: each one is a badge.',
      'The graduation cap makes logos glow through walls.',
      'I heard something buzzing in a basement down the street…',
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
    cap: 2,
    height: 1.7,
    lines: [
      'Break crates for coins. The stall sells Rocket sneakers!',
      'Double-tap an arrow to run. <kbd>Z</kbd> to dash out of trouble.',
      'A sneaky skeleton with a coin bag runs away. Catch it!',
    ],
  },
];

export const ALL_NPC_MODELS = [...new Set(NPCS.map((n) => n.model))];
