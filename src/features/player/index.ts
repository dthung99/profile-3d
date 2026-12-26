import type { Feature, Vec3 } from '../../engine/index.ts';
import { PLAYER_BINDINGS } from './bindings.ts';
import { NO_INPUT, type PlayerInput } from './input.ts';
import { PlayerControls } from './PlayerControls.ts';
import { PlayerSim, type PlayerSnapshot } from './PlayerSim.ts';
import { CHARACTER_MODEL, PlayerView } from './PlayerView.ts';

export { PLAYER_BINDINGS, type PlayerAction } from './bindings.ts';
export { NO_INPUT, type PlayerInput } from './input.ts';
export { PLAYER } from './tuning.ts';
export { PlayerSim, type PlayerSnapshot, type PlayerState } from './PlayerSim.ts';

export interface PlayerOptions {
  spawn?: Vec3;
  /** Idle characters to punch, for testing until props exist. */
  dummies?: Vec3[];
}

interface Player {
  sim: PlayerSim;
  view: PlayerView;
  input: () => PlayerInput;
  prev: PlayerSnapshot;
  curr: PlayerSnapshot;
}

const DUMMY_COLORS = ['#e8a33d', '#d0d0d0', '#b07cc6', '#6cc6a5'];

/** The character (+ test dummies): sim, view, controls, camera follow. */
export function playerFeature(opts: PlayerOptions = {}): Feature {
  return {
    name: 'player',
    async setup(ctx) {
      await ctx.models.load(CHARACTER_MODEL);
      ctx.actions.bind(PLAYER_BINDINGS);
      const controls = new PlayerControls(ctx.actions, ctx.camera);
      const players: Player[] = [];

      const add = (id: string, color: string, pos: Vec3, input: () => PlayerInput): Player => {
        const sim = new PlayerSim(ctx.sim, id, pos);
        const snap = sim.snapshot();
        const p: Player = {
          sim,
          view: new PlayerView(ctx.scene, ctx.models, id, color),
          input,
          prev: snap,
          curr: snap,
        };
        players.push(p);
        return p;
      };

      const me = add('me', '#4f8ef7', opts.spawn ?? { x: 0, y: 1, z: 0 }, () => controls.read());
      opts.dummies?.forEach((pos, i) => add(`dummy-${i}`, DUMMY_COLORS[i % DUMMY_COLORS.length]!, pos, () => NO_INPUT));

      ctx.sim.addSystem((dt) => {
        for (const p of players) p.sim.step(p.input(), dt);
      });
      ctx.onTick(() => {
        for (const p of players) {
          p.prev = p.curr;
          p.curr = p.sim.snapshot();
        }
      });
      ctx.onFrame((alpha) => {
        for (const p of players) p.view.update(p.prev, p.curr, alpha);
        const s = me.curr;
        ctx.debug.set('player', `${s.state}${s.combo ? ` ${s.combo}` : ''}`);
        ctx.debug.set('pos', `${s.x.toFixed(1)},${s.z.toFixed(1)}`);
      });
      ctx.camera.follow(me.view.root);
      ctx.actor.set({
        position: () => me.sim.position(),
        teleport: (pos, yaw) => {
          me.sim.teleport(pos, yaw);
          me.prev = me.curr = me.sim.snapshot(); // no interpolation streak across the jump
        },
      });
    },
  };
}
