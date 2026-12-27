import type { ActionMap, CameraRig } from '../../engine/index.ts';
import { DOUBLE_TAP_MS, type PlayerAction } from './bindings.ts';
import type { PlayerInput } from './input.ts';

const DIRECTIONS = ['player.forward', 'player.back', 'player.left', 'player.right'] as const satisfies PlayerAction[];

/**
 * Actions + camera → PlayerInput. Knows nothing about keys.
 * Double-tap a direction to run; running lasts until all directions are released.
 */
export class PlayerControls {
  private readonly actions: ActionMap;
  private readonly camera: CameraRig;
  private readonly lastTap = new Map<PlayerAction, number>();
  private running = false;

  constructor(actions: ActionMap, camera: CameraRig) {
    this.actions = actions;
    this.camera = camera;
  }

  read(now = performance.now()): PlayerInput {
    const a = this.actions;
    const pressed = (action: PlayerAction) => a.pressed(action);
    const axis = (neg: PlayerAction, pos: PlayerAction) => a.axis(neg, pos);

    for (const dir of DIRECTIONS) {
      if (!pressed(dir)) continue;
      const last = this.lastTap.get(dir);
      if (last !== undefined && now - last <= DOUBLE_TAP_MS) this.running = true;
      this.lastTap.set(dir, now);
    }
    if (!DIRECTIONS.some((d) => a.isDown(d))) this.running = false;

    const move = this.camera.toWorld(axis('player.back', 'player.forward'), axis('player.left', 'player.right'));
    return {
      moveX: move.x,
      moveZ: move.z,
      run: this.running || a.isDown('player.run'), // run: double-tap, or the touch stick pushed far
      jump: pressed('player.jump'),
      jumpHeld: a.isDown('player.jump'),
      attack: pressed('player.attack'),
      heavy: pressed('player.heavy'),
      dash: pressed('player.dash'),
    };
  }
}
