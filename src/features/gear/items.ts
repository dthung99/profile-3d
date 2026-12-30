import type { Mods, Slot, SwingMove } from '../../contracts/game.ts';
import type { Family } from './families.ts';

/** What C does with a hand item. The shapes live in weapons.ts. */
export type Attack =
  | { shape: 'single'; damage: number; range: number }
  | { shape: 'cone'; damage: number; range: number; angle: number; force: number; stun?: number }
  | { shape: 'circle'; damage: number; range: number; force: number }
  | { shape: 'bolt'; damage: number; range: number; speed: number; color: string; count?: number }
  | { shape: 'boomerang'; damage: number; range: number; speed: number }
  | { shape: 'hook'; damage: number; range: number; pull: number };

export interface ItemDef {
  id: string;
  name: string;
  icon: string;
  slot: Slot;
  /** One line: what it does. */
  effect: string;
  /** Coins + one badge per family listed. */
  price: { coins: number; badges: Family[] };
  mods?: Mods;
  /** Hand items: the swing look and what it hits. */
  swing?: {
    move: SwingMove;
    time: number;
    attack: Attack;
    /** Heavy attack (X). Leave out to get heavyOf(attack): the same swing, much stronger. */
    heavy?: Attack;
    /** A tool on X (grappling hook): X does `attack`, C keeps your bare-hands moves. */
    onX?: boolean;
  };
  /** Companions: how it behaves (companions.ts). */
  companion?: 'cat' | 'drone' | 'bug' | 'sprite';
  /** Found in the world, not sold (and can't be sold). */
  found?: boolean;
  /** 3D look id (looks.ts); defaults to the item id. */
  look?: string;
  /** Outfits: the character model to wear (looks only, no powers). */
  outfit?: string;
}

/**
 * Every item in the game. To add one: add an entry here, a look in looks.ts
 * (optional) and, for a new kind of effect, a key in contracts Mods read by the player.
 */
export const ITEMS: ItemDef[] = [
  // Feet
  {
    id: 'rocket-sneakers',
    name: 'Rocket sneakers',
    icon: '👟',
    slot: 'feet',
    effect: 'Double jump: press jump again in the air.',
    price: { coins: 30, badges: [] },
    mods: { airJumps: 1 },
  },
  {
    id: 'speed-boots',
    name: 'Speed boots',
    icon: '🥾',
    slot: 'feet',
    effect: 'Walk and run 50% faster.',
    price: { coins: 60, badges: ['lang'] },
    mods: { runMul: 1.5 },
  },
  {
    id: 'spring-boots',
    name: 'Spring boots',
    icon: '🦘',
    slot: 'feet',
    effect: 'Super jump: onto the roofs.',
    price: { coins: 90, badges: ['lang', 'backend'] },
    mods: { jumpMul: 1.55, airJumps: 1 },
  },
  // Head
  {
    id: 'grad-cap',
    name: 'Graduation cap',
    icon: '🎓',
    slot: 'head',
    effect: 'Big brain: 30% of hits crit for double damage.',
    price: { coins: 50, badges: ['ai'] },
    mods: { crit: 0.3 },
  },
  {
    id: 'knight-helmet',
    name: 'Knight helmet',
    icon: '⛑️',
    slot: 'head',
    effect: '+2 hearts.',
    price: { coins: 70, badges: ['backend', 'backend'] },
    mods: { hearts: 2 },
  },
  {
    id: 'wizard-hat',
    name: 'Wizard hat',
    icon: '🧙',
    slot: 'head',
    effect: 'A shield blocks one hit every 10 s.',
    price: { coins: 110, badges: ['lang', 'lang'] },
    mods: { shield: 1 },
  },
  // Back
  {
    id: 'fairy-cape',
    name: 'Fairy-light cape',
    icon: '✨',
    slot: 'back',
    effect: 'Hold jump while falling to glide.',
    price: { coins: 60, badges: ['frontend'] },
    mods: { glide: 1 },
  },
  {
    id: 'jetpack',
    name: 'Jetpack',
    icon: '🚀',
    slot: 'back',
    effect: 'Hold jump to hover for 2 s, plus an extra air dash.',
    price: { coins: 90, badges: ['cloud', 'backend'] },
    mods: { hover: 2, airDashes: 1 },
  },
  {
    id: 'wings',
    name: 'Wings',
    icon: '🪽',
    slot: 'back',
    effect: 'Hold jump to fly. Stamina refills on the ground. The Sky Isles relic.',
    price: { coins: 150, badges: ['cloud', 'cloud'] },
    found: true, // earned at the top of the Sky Isles, not sold
    mods: { fly: 1, glide: 1 },
  },
  // Hand
  {
    id: 'wrench',
    name: 'Wrench',
    icon: '🔧',
    slot: 'hand',
    effect: 'One big hit: breaks crates and logos in one go.',
    price: { coins: 40, badges: ['lang'] },
    swing: { move: 'chop', time: 0.45, attack: { shape: 'single', damage: 10, range: 2 } },
  },
  {
    id: 'sword',
    name: 'Sword',
    icon: '⚔️',
    slot: 'hand',
    effect: 'Wide sweep: hits everything in front of you.',
    price: { coins: 80, badges: ['lang', 'backend'] },
    swing: {
      move: 'slice',
      time: 0.45,
      attack: { shape: 'cone', damage: 2, range: 2.6, angle: 1.2, force: 6 },
    },
  },
  {
    id: 'hammer',
    name: 'Big hammer',
    icon: '🔨',
    slot: 'hand',
    effect: 'Ground slam: knocks back everyone around you.',
    price: { coins: 100, badges: ['backend', 'cloud'] },
    swing: { move: 'spin', time: 0.7, attack: { shape: 'circle', damage: 3, range: 3.4, force: 16 } },
  },
  {
    id: 'boomerang',
    name: 'Boomerang',
    icon: '🪃',
    slot: 'hand',
    effect: 'Thrown: hits on the way out and back, grabs coins.',
    price: { coins: 90, badges: ['lang', 'backend'] },
    swing: { move: 'throw', time: 0.45, attack: { shape: 'boomerang', damage: 1.5, range: 11, speed: 18 } },
  },
  {
    id: 'magic-wand',
    name: 'Magic wand',
    icon: '🪄',
    slot: 'hand',
    effect: 'Shoots a magic bolt far ahead.',
    price: { coins: 120, badges: ['ai', 'lang'] },
    swing: {
      move: 'cast',
      time: 0.5,
      attack: { shape: 'bolt', damage: 2, range: 16, speed: 24, color: '#c77dff' },
    },
  },
  {
    id: 'grappling-hook',
    name: 'Grappling hook',
    icon: '🪝',
    slot: 'hand',
    effect: 'Press X: hook a wall to zip to it, or yank an enemy to you.',
    price: { coins: 110, badges: ['cloud', 'lang'] },
    swing: { move: 'throw', time: 0.4, onX: true, attack: { shape: 'hook', damage: 1, range: 14, pull: 24 } },
  },
  {
    id: 'leaf-blower',
    name: 'Leaf blower',
    icon: '🍃',
    slot: 'hand',
    effect: 'Blows everything away. No damage, lots of fun.',
    price: { coins: 70, badges: ['backend', 'cloud'] },
    swing: {
      move: 'cast',
      time: 0.35,
      attack: { shape: 'cone', damage: 0.01, range: 6, angle: 0.7, force: 20 },
    },
  },
  // Companions
  {
    id: 'cat',
    name: 'Cat',
    icon: '🐈',
    slot: 'companion',
    effect: 'Follows you and picks up coins.',
    price: { coins: 70, badges: ['frontend'] },
    companion: 'cat',
  },
  {
    id: 'ai-drone',
    name: 'AI drone',
    icon: '🛸',
    slot: 'companion',
    effect: 'Your guide: points to the rings you have not read yet.',
    price: { coins: 140, badges: ['ai', 'cloud'] },
    companion: 'drone',
  },
  {
    id: 'pet-bug',
    name: 'Pet bug',
    icon: '🐛',
    slot: 'companion',
    effect: "It's not a bug, it's a feature: walk through walls.",
    price: { coins: 0, badges: [] },
    companion: 'bug',
    mods: { noclip: 1 },
    found: true,
  },
  // Charms: small boosts in a fight.
  {
    id: 'thunder-charm',
    name: 'Thunder charm',
    icon: '⚡',
    slot: 'charm',
    effect: 'Every 6th hit you land zaps one more enemy nearby.',
    price: { coins: 90, badges: ['backend', 'frontend'] },
    mods: { thunder: 1 },
  },
  {
    id: 'thorn-charm',
    name: 'Thorn charm',
    icon: '🌵',
    slot: 'charm',
    effect: 'Enemies that hit you take a little damage back.',
    price: { coins: 70, badges: ['lang'] },
    mods: { thorns: 0.5 },
  },
  {
    id: 'vampire-fang',
    name: 'Vampire fang',
    icon: '🩸',
    slot: 'charm',
    effect: 'Every 8th enemy you beat heals a heart.',
    price: { coins: 110, badges: ['cloud', 'lang'] },
    mods: { vampire: 1 },
  },
  {
    id: 'long-arm',
    name: 'Long-arm charm',
    icon: '🦾',
    slot: 'charm',
    effect: 'Your fists and weapons reach 35% further.',
    price: { coins: 80, badges: ['frontend'] },
    mods: { reachMul: 1.35 },
  },
  // Trinkets: helpers outside fights.
  {
    id: 'coin-magnet',
    name: 'Coin magnet',
    icon: '🧲',
    slot: 'trinket',
    effect: 'Coins fly to you from far away.',
    price: { coins: 40, badges: ['backend'] },
    mods: { magnet: 7 },
  },
  {
    id: 'lucky-clover',
    name: 'Lucky clover',
    icon: '🍀',
    slot: 'trinket',
    effect: '+50% coins.',
    price: { coins: 80, badges: ['lang', 'frontend'] },
    mods: { coinMul: 1.5 },
  },
  {
    id: 'heart-amulet',
    name: 'Heart amulet',
    icon: '💗',
    slot: 'trinket',
    effect: 'Slowly heals your hearts.',
    price: { coins: 100, badges: ['backend', 'cloud'] },
    mods: { regen: 1 },
  },
  {
    id: 'snack-pouch',
    name: 'Snack pouch',
    icon: '🍎',
    slot: 'trinket',
    effect: 'Enemies and crates sometimes drop a heart.',
    price: { coins: 60, badges: ['frontend'] },
    mods: { snacks: 1 },
  },
  // The worlds' relics (found at the top of each world, not sold).
  {
    id: 'stone-crown',
    name: 'Stone crown',
    icon: '👑',
    slot: 'head',
    effect:
      'A stone shield blocks a hit and refills 6 s after your last hit. +1 heart, and hits never push, stun or knock you down. The Stone Canyon relic.',
    price: { coins: 0, badges: [] },
    found: true,
    mods: { hearts: 1, shield: 1, steady: 1 },
  },
  {
    id: 'frost-charm',
    name: 'Frost charm',
    icon: '❄️',
    slot: 'charm',
    effect: 'Every hit you land freezes the enemy for 1.5 s: fists, weapons, dash, air hits. The Frost Bay relic.',
    price: { coins: 0, badges: [] },
    found: true,
    mods: { freeze: 1.5 },
  },
  {
    id: 'ember-sprite',
    name: 'Ember phoenix',
    icon: '🐦‍🔥',
    slot: 'companion',
    effect:
      'A phoenix chick that flies with you and shoots fireballs at enemies: they burn for 2 s. The Ember Crater relic.',
    price: { coins: 0, badges: [] },
    found: true,
    companion: 'sprite',
  },
  // Outfits: another character, looks only.
  {
    id: 'outfit-hooded',
    name: 'Hooded rogue',
    icon: '🥷',
    slot: 'outfit',
    effect: 'Looks only: a sneaky hooded rogue.',
    price: { coins: 40, badges: [] },
    outfit: 'Rogue_Hooded',
  },
  {
    id: 'outfit-knight',
    name: 'Knight',
    icon: '🛡️',
    slot: 'outfit',
    effect: 'Looks only: shiny armor and a big helmet.',
    price: { coins: 60, badges: [] },
    outfit: 'Knight',
  },
  {
    id: 'outfit-barbarian',
    name: 'Barbarian',
    icon: '🪓',
    slot: 'outfit',
    effect: 'Looks only: horns, beard and attitude.',
    price: { coins: 60, badges: [] },
    outfit: 'Barbarian',
  },
  {
    id: 'outfit-mage',
    name: 'Mage',
    icon: '🧙',
    slot: 'outfit',
    effect: 'Looks only: a robe and a very tall hat.',
    price: { coins: 80, badges: [] },
    outfit: 'Mage',
  },
];

export const SLOTS: { slot: Slot; name: string; icon: string }[] = [
  { slot: 'feet', name: 'Feet', icon: '👟' },
  { slot: 'head', name: 'Head', icon: '🎩' },
  { slot: 'back', name: 'Back', icon: '🎒' },
  { slot: 'hand', name: 'Hand', icon: '✋' },
  { slot: 'companion', name: 'Companion', icon: '🐾' },
  { slot: 'charm', name: 'Charm', icon: '🔮' },
  { slot: 'trinket', name: 'Trinket', icon: '🧭' },
  { slot: 'outfit', name: 'Character', icon: '🎭' },
];

export const ITEM_BY_ID = new Map(ITEMS.map((i) => [i.id, i]));

/** Coins you start with: exactly the cheapest useful thing. */
export const STARTER_COINS = 30;

/** The default heavy version of a swing: more damage, reach and knockback (bolts fan out in three). */
export function heavyOf(a: Attack): Attack {
  const dmg = (d: number) => (d < 0.05 ? d : d * 2.5);
  switch (a.shape) {
    case 'single':
      return { ...a, damage: dmg(a.damage), range: a.range * 1.3 };
    case 'cone':
      return {
        ...a,
        damage: dmg(a.damage),
        range: a.range * 1.3,
        angle: Math.min(Math.PI, a.angle * 1.3),
        force: Math.max(12, a.force * 1.8),
        stun: a.stun && a.stun * 1.5,
      };
    case 'circle':
      return { ...a, damage: a.damage * 2, range: a.range * 1.3, force: a.force * 1.5 };
    case 'bolt':
      return { ...a, damage: dmg(a.damage), range: a.range * 1.2, speed: a.speed * 1.2, count: 3 };
    case 'boomerang':
      return { ...a, damage: a.damage * 2, range: a.range * 1.4, speed: a.speed * 1.2 };
    case 'hook':
      return { ...a, damage: a.damage * 3, range: a.range * 1.2, pull: a.pull * 1.4 };
  }
}

/** Items taken out of the game: owners get back what they paid (see Wallet). */
export const RETIRED: Record<string, { coins: number }> = {
  'frost-staff': { coins: 130 }, // its freeze lives on in the Frost charm
};
