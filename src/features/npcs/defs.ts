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
 * Few but tough (and rich): fewer characters on screen keeps phones smooth.
 */
export const NPCS: NpcDef[] = [
  {
    id: 'minion',
    model: `${SK}/Skeleton_Minion.glb`,
    brain: 'neutral',
    hp: 5,
    walk: 1.6,
    run: 4.6,
    damage: 1,
    windup: 0.7,
    cooldown: 1.2,
    coins: 5,
    cap: 4,
    height: 1.55,
  },
  {
    id: 'hunter',
    model: `${SK}/Skeleton_Mage.glb`,
    brain: 'hunter',
    hp: 8,
    walk: 2,
    run: 5.2,
    damage: 1,
    windup: 0.75,
    cooldown: 1.4,
    coins: 12,
    cap: 1,
    height: 1.8,
  },
  {
    id: 'guard',
    model: `${SK}/Skeleton_Warrior.glb`,
    brain: 'guard',
    hp: 14,
    walk: 1.6,
    run: 5,
    damage: 1,
    windup: 0.8,
    cooldown: 1.1,
    coins: 16,
    cap: 1,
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
