import type { Feature, Vec3 } from '../../engine/index.ts';
import '../../contracts/game.ts';
import { PLAYER_BINDINGS } from './bindings.ts';
import { NO_INPUT, type PlayerInput } from './input.ts';
import { PlayerControls } from './PlayerControls.ts';
import { PlayerSim, type PlayerSnapshot } from './PlayerSim.ts';
import { CHARACTER_MODEL, PlayerView } from './PlayerView.ts';
import { SOUNDS } from './sounds.ts';
import { StaminaWheel } from './staminaWheel.ts';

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

/**
 * The character (+ test dummies): sim, view, controls, camera follow, hearts.
 * Reads the equipment loadout from ctx.state; reports hearts and death.
 */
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

      // Equipment → movement and weapon.
      ctx.state.watch('loadout', (l) => {
        me.sim.mods = l.mods;
        me.sim.weapon = l.weapon;
        me.view.weaponTime = l.weapon?.time ?? 0.4;
      });
      ctx.bus.on('player.kill', () => me.sim.kill());
      ctx.bus.on('player.revive', ({ x, z, yaw }) => {
        me.sim.revive({ x, y: groundY(x, z), z }, yaw);
        me.prev = me.curr = me.sim.snapshot();
      });
      ctx.bus.on('player.impulse', ({ x, y, z }) => me.sim.impulse(x, y, z));
      /** Standing height at (x, z), 1 m if there is no ground. */
      const groundY = (x: number, z: number) => me.sim.groundAt(x, z) ?? 1;

      let lastHp = -1;
      let lastMax = -1;
      let lastShield = false;
      let wasDead = false;
      let lastStamina: number | null = null;
      let wasDashing = false;
      ctx.sim.addSystem((dt) => {
        for (const p of players) p.sim.step(p.input(), dt);
        const s = me.sim;
        if (s.swingFired) {
          s.swingFired = false;
          const pos = s.position();
          ctx.bus.emit('player.attack', { x: pos.x, y: pos.y, z: pos.z, yaw: s.yaw });
        }
        if (s.shieldPopped) {
          s.shieldPopped = false;
          me.view.flashShield();
          ctx.sfx.play(...SOUNDS.shield);
        }
        const shield = s.shieldReady;
        if (s.hp !== lastHp || s.maxHp !== lastMax || shield !== lastShield) {
          if (s.hp < lastHp && s.hp > 0) ctx.sfx.play(...SOUNDS.hurt);
          lastHp = s.hp;
          lastMax = s.maxHp;
          lastShield = shield;
          ctx.state.set('hearts', { hp: s.hp, max: s.maxHp, shield });
        }
        const dead = s.state === 'dead';
        if (dead && !wasDead) {
          ctx.sfx.play(...SOUNDS.die);
          ctx.bus.emit('player.dead', { cause: s.deathCause });
        }
        wasDead = dead;
        if (s.state === 'dash' && !wasDashing) ctx.sfx.play(...SOUNDS.dash);
        wasDashing = s.state === 'dash';
        const stamina = s.mods.fly && s.stamina < 1 ? Math.round(s.stamina * 20) / 20 : null;
        if (stamina !== lastStamina) ctx.state.set('stamina', (lastStamina = stamina));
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
      // Hearts in the HUD; the wings' energy floats beside the character.
      const hearts = ctx.hud.stat('hearts', 0);
      ctx.state.watch('hearts', ({ hp, max, shield }) => {
        const full = '<i class="heart"></i>'.repeat(hp);
        const empty = '<i class="heart empty"></i>'.repeat(Math.max(0, max - hp));
        hearts.innerHTML = `${full}${empty}${shield ? '<i class="shield" title="Shield ready"></i>' : ''}`;
      });
      const wheel = new StaminaWheel(ctx, me.view.root);
      ctx.state.watch('stamina', (v) => wheel.set(v));
      ctx.onFrame(() => wheel.update());
      ctx.camera.follow(me.view.root);
      ctx.actor.set({
        id: me.sim.id,
        node: me.view.root,
        position: () => me.sim.position(),
        teleport: (pos, yaw) => {
          me.sim.teleport(pos, yaw);
          me.prev = me.curr = me.sim.snapshot(); // no interpolation streak across the jump
        },
        equip: (slot, make, raw) => me.view.equip(slot, make, raw),
      });
    },
  };
}
