import type { Bindings } from '../../engine/index.ts';

/** Default bindings for the character's actions. Rebindable via ActionMap.rebind. */
export const PLAYER_BINDINGS = {
  'player.forward': ['ArrowUp'],
  'player.back': ['ArrowDown'],
  'player.left': ['ArrowLeft'],
  'player.right': ['ArrowRight'],
  'player.jump': ['Space', 'KeyV'],
  'player.attack': ['KeyC'],
  'player.heavy': ['KeyX'],
  'player.dash': ['KeyZ'],
} as const satisfies Bindings;

export type PlayerAction = keyof typeof PLAYER_BINDINGS;

/** Two presses of the same direction within this window = run. */
export const DOUBLE_TAP_MS = 300;
