/** What the character wants to do this tick (built from actions by PlayerControls). */
export interface PlayerInput {
  /** World-space move direction (already rotated by the camera), length 0..1. */
  moveX: number;
  moveZ: number;
  /** Running (double-tap a direction) instead of walking. */
  run: boolean;
  jump: boolean;
  /** Jump is held (glide, hover, fly). */
  jumpHeld: boolean;
  attack: boolean;
  /** Heavy attack (X): a slow, charged hit. */
  heavy: boolean;
  dash: boolean;
}

export const NO_INPUT: PlayerInput = {
  moveX: 0,
  moveZ: 0,
  run: false,
  jump: false,
  jumpHeld: false,
  attack: false,
  heavy: false,
  dash: false,
};
