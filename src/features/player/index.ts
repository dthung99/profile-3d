import type { Feature, Vec3 } from '../../engine/index.ts';
import { worldAt } from '../../contracts/game.ts';
import { CAMERA_TILT_SPEED, CAMERA_TURN_SPEED, PLAYER_BINDINGS } from './bindings.ts';
import { NO_INPUT, type PlayerInput } from './input.ts';
import { PlayerControls } from './PlayerControls.ts';
import { PlayerSim, type PlayerSnapshot } from './PlayerSim.ts';
import { CHARACTER_MODEL, characterModel, DEFAULT_CHARACTER, PlayerView } from './PlayerView.ts';
import { SOUNDS } from './sounds.ts';
import { BodySounds, surfaceAt } from './steps.ts';
import { StaminaBar } from './staminaBar.ts';
import { charms } from './charms.ts';

export { PLAYER_BINDINGS, type PlayerAction } from './bindings.ts';
export { NO_INPUT, type PlayerInput } from './input.ts';
import { MOVES } from './moves.ts';
import { PLAYER as P } from './tuning.ts';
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
    models: [CHARACTER_MODEL],
    async setup(ctx) {
      await ctx.models.load(CHARACTER_MODEL);
      ctx.actions.bind(PLAYER_BINDINGS);
      const controls = new PlayerControls(ctx.actions, ctx.camera);
      ctx.onFrame((_, dt) => {
        const turn = ctx.actions.axis('camera.left', 'camera.right');
        const tilt = ctx.actions.axis('camera.up', 'camera.down');
        if (turn || tilt) ctx.camera.orbit(turn * CAMERA_TURN_SPEED * dt, tilt * CAMERA_TILT_SPEED * dt);
      });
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
        ctx.blobShadow(p.view.feet, 0.75);
        players.push(p);
        return p;
      };

      const me = add('me', '#4f8ef7', opts.spawn ?? { x: 0, y: 1, z: 0 }, () => controls.read());
      opts.dummies?.forEach((pos, i) => add(`dummy-${i}`, DUMMY_COLORS[i % DUMMY_COLORS.length]!, pos, () => NO_INPUT));

      // Equipment → movement, weapon and outfit.
      let outfit = DEFAULT_CHARACTER;
      ctx.state.watch('loadout', (l) => {
        me.sim.mods = l.mods;
        me.sim.weapon = l.weapon;
        me.view.weaponTime = l.weapon?.time ?? 0.4;
        // Outfit: load that character, then swap (the latest choice wins).
        const want = l.outfit ?? DEFAULT_CHARACTER;
        outfit = want;
        void ctx.models.load(characterModel(want)).then(() => {
          if (outfit === want) me.view.setCharacter(want);
        });
      });
      ctx.bus.on('player.kill', () => me.sim.kill());
      ctx.bus.on('player.revive', ({ x, y, z, yaw }) => {
        me.sim.revive({ x, y: y ?? groundY(x, z), z }, yaw);
        me.prev = me.curr = me.sim.snapshot();
      });
      ctx.bus.on('player.checkpoint', (at) => {
        me.sim.checkpoint = { ...at };
      });
      // A world's run is over: forget its flag; falls and deaths there start from its entrance.
      ctx.bus.on('world.restart', ({ world }) => {
        ctx.save.set(`checkpoint.${world}`, null);
        const z = ctx.state.get('worldZones')?.find((w) => w.id === world);
        if (z && inWorld === world)
          me.sim.checkpoint = { x: z.entry.x, y: groundY(z.entry.x, z.entry.z), z: z.entry.z };
      });
      ctx.bus.on('player.heal', ({ amount }) => me.sim.heal(amount));
      ctx.bus.on('player.plunge', () => (me.sim.plunge = true));
      ctx.bus.on('player.tire', ({ amount }) => (me.sim.stamina = Math.max(0, me.sim.stamina - amount)));
      charms(ctx, me.sim);
      ctx.bus.on('player.impulse', ({ x, y, z, hold }) => me.sim.impulse(x, y, z, hold));
      /** Standing height at (x, z), 1 m if there is no ground. */
      const groundY = (x: number, z: number) => me.sim.groundAt(x, z) ?? 1;

      let lastHp = -1;
      let lastMax = -1;
      let lastShield = false;
      let lastHas = false;
      let wasDead = false;
      let lastStamina: number | null = null;
      let wasDashing = false;
      let lastState = '';
      let movePower = 1;
      // Leaving a world forgets its flags: next time you start it from the entrance, and a fall
      // in town no longer throws you back into it.
      const spawn = { ...me.sim.checkpoint };
      let inWorld: string | null = null;
      ctx.sim.addSystem((dt) => {
        for (const p of players) p.sim.step(p.input(), dt);
        const s = me.sim;
        const pos = s.position();
        const world = worldAt(ctx.state.get('worldZones') ?? [], pos.x, pos.z)?.id ?? null;
        if (world !== inWorld) {
          if (inWorld) {
            ctx.save.set(`checkpoint.${inWorld}`, null);
            s.checkpoint = { ...spawn };
          }
          inWorld = world;
          ctx.save.set('lastWorld', world); // a reload puts you back here (god/index)
        }
        if (s.fellBack) {
          s.fellBack = false;
          ctx.bus.emit('player.fell', { ...s.checkpoint });
        }
        if (s.swingFired) {
          s.swingFired = false;
          const pos = s.position();
          ctx.bus.emit('player.attack', { x: pos.x, y: pos.y, z: pos.z, yaw: s.yaw, heavy: s.state === 'heavy' });
        }
        if (s.punchFired) {
          s.punchFired = false;
          const pos = s.position();
          const reach = P.punch.reach + P.punch.hitRadius;
          ctx.bus.emit('fx.slash', { x: pos.x, y: pos.y + 0.15, z: pos.z, yaw: s.yaw, radius: reach, arc: 2.2 });
          ctx.sfx.play(...SOUNDS.swing);
        }
        if (s.state === 'heavy' && lastState !== 'heavy') ctx.sfx.play(...SOUNDS.charge);
        if (s.heavyFired) {
          s.heavyFired = false;
          if (!s.weapon) {
            const pos = s.position();
            const H = P.heavy;
            ctx.bus.emit('fx.slash', {
              x: pos.x,
              y: pos.y + 0.15,
              z: pos.z,
              yaw: s.yaw,
              radius: H.reach + H.hitRadius,
              arc: 2.6,
              color: '#ffb347',
            });
            const fx = pos.x + Math.sin(s.yaw) * H.reach;
            const fz = pos.z + Math.cos(s.yaw) * H.reach;
            ctx.bus.emit('fx.slash', {
              x: fx,
              y: pos.y - 0.7,
              z: fz,
              yaw: s.yaw,
              radius: H.hitRadius,
              arc: Math.PI * 2 - 0.01,
              color: '#ffe0a3',
            });
            ctx.sfx.play(...SOUNDS.slam);
          }
        }
        if (s.moveFired) {
          const m = MOVES[s.moveFired];
          const pos = s.position();
          const fwd = m.reach;
          const ground = s.moveFired === 'groundPound';
          ctx.bus.emit('fx.slash', {
            x: pos.x,
            y: ground ? pos.y - 0.75 : pos.y + 0.15,
            z: pos.z,
            yaw: s.yaw,
            radius: fwd + m.radius,
            arc: m.arc,
            color: m.color,
          });
          if (ground) {
            ctx.bus.emit('fx.impact', { x: pos.x, y: pos.y - 0.6, z: pos.z, power: 2 });
            ctx.sfx.play(...SOUNDS.slam);
          } else {
            ctx.sfx.play(...(m.heavy ? SOUNDS.charge : SOUNDS.swing));
          }
          movePower = m.power;
          s.moveFired = null;
        }
        if (s.state !== lastState) ctx.state.set('playerState', s.state);
        lastState = s.state;
        if (s.landed.length) {
          const power = s.state === 'move' ? movePower : s.state === 'heavy' ? 2 : s.combo === 3 ? 1.6 : 1;
          let crit = false;
          for (const h of s.landed) {
            ctx.bus.emit('fx.impact', { x: h.x, y: h.y + 0.3, z: h.z, power: h.crit ? 2 : power });
            if (h.crit) {
              crit = true;
              ctx.bus.emit('fx.text', {
                x: h.x,
                y: h.y + 1.6,
                z: h.z,
                text: `CRIT! ${h.damage}`,
                color: '#ffd166',
                big: true,
              });
            }
          }
          ctx.sfx.play(...(crit ? SOUNDS.crit : s.state === 'heavy' || power >= 1.6 ? SOUNDS.smack : SOUNDS.thwack));
          s.landed.length = 0;
        }
        if (s.shieldPopped) {
          s.shieldPopped = false;
          me.view.flashShield();
          ctx.sfx.play(...SOUNDS.shield);
        }
        const shield = s.shieldReady;
        me.view.setShield(shield);
        const hasShield = (s.mods.shield ?? 0) > 0;
        if (s.hp !== lastHp || s.maxHp !== lastMax || shield !== lastShield || hasShield !== lastHas) {
          if (s.hp < lastHp && s.hp > 0) {
            ctx.sfx.play(...SOUNDS.hurt);
            ctx.camera.shake(0.25); // only when you get hurt, never when you hit
          }
          lastHp = s.hp;
          lastMax = s.maxHp;
          lastShield = shield;
          lastHas = hasShield;
          ctx.state.set('hearts', { hp: s.hp, max: s.maxHp, shield, hasShield });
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
      const body = new BodySounds();
      ctx.onTick(() => {
        for (const p of players) {
          p.prev = p.curr;
          p.curr = p.sim.snapshot();
        }
        const s = me.sim;
        const moved = Math.min(1, Math.hypot(me.curr.x - me.prev.x, me.curr.z - me.prev.z));
        const cues = { jumped: s.jumped, impact: s.impact, bounced: s.bounced };
        s.jumped = 0;
        s.impact = 0;
        s.bounced = null;
        if (ctx.state.get('mode') !== 'play') return;
        const surface = surfaceAt(inWorld, me.curr.x, s.onIce);
        body.update(ctx.sfx, me.curr, cues, moved, surface, { hp: s.hp, max: s.maxHp }, 1 / 60);
      });
      ctx.onFrame((alpha) => {
        for (const p of players) p.view.update(p.prev, p.curr, alpha);
        const s = me.curr;
        ctx.debug.set('player', `${s.state}${s.combo ? ` ${s.combo}` : ''}`);
        ctx.debug.set('pos', `${s.x.toFixed(1)},${s.z.toFixed(1)}`);
      });
      // Hearts in the HUD; the wings' energy is a bar at the bottom.
      const hearts = ctx.hud.stat('hearts', 0);
      ctx.state.watch('hearts', ({ hp, max, shield, hasShield }) => {
        const full = '<i class="heart"></i>'.repeat(hp);
        const empty = '<i class="heart empty"></i>'.repeat(Math.max(0, max - hp));
        const shieldIcon = shield
          ? '<i class="shield" title="Shield ready"></i>'
          : hasShield
            ? '<i class="shield empty" title="Shield refilling"></i>'
            : '';
        hearts.innerHTML = `${full}${empty}${shieldIcon}`;
      });
      // Controls help at the bottom: × hides it, ⚙️ brings it back.
      const showHelp = (on: boolean) => {
        document.body.classList.toggle('help-hidden', !on);
        ctx.save.set('settings.help', on);
      };
      showHelp(ctx.save.get('settings.help', true));
      document.querySelector('#help .help-x')?.addEventListener('click', () => showHelp(false));
      ctx.hud.setting({
        id: 'help',
        label: '⌨️ Show controls',
        kind: 'toggle',
        order: 5,
        get: () => !document.body.classList.contains('help-hidden'),
        set: showHelp,
      });
      const staminaBar = new StaminaBar();
      ctx.state.watch('stamina', (v) => staminaBar.set(v));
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
