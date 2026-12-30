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
  // Camera while you run (arrows move): A/D turn it, W/S tilt it.
  'camera.left': ['KeyA'],
  'camera.right': ['KeyD'],
  'camera.up': ['KeyW'],
  'camera.down': ['KeyS'],
} as const satisfies Bindings;

/** Camera speed with A/D (radians a second) and W/S. */
export const CAMERA_TURN_SPEED = 2.2;
export const CAMERA_TILT_SPEED = 1.2;

export type PlayerAction = keyof typeof PLAYER_BINDINGS;

/** Two presses of the same direction within this window = run. */
export const DOUBLE_TAP_MS = 300;
