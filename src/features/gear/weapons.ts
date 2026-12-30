import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { RAPIER, type GameContext, type Hittable, type Vec3 } from '../../engine/index.ts';
import { ENEMY_PREFIX } from '../../contracts/game.ts';
import type { Attack } from './items.ts';
import type { Looks } from './looks.ts';
import type { Loot } from './loot.ts';
import { SOUNDS } from './sounds.ts';

interface Shot {
  node: TransformNode | Mesh;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  traveled: number;
  range: number;
  damage: number;
  /** Boomerang: on its way back. */
  back: boolean;
  kind: 'bolt' | 'boomerang' | 'zap';
  /** Climb per metre flown: shots tilt up or down toward the enemy they were aimed at (flyers). */
  dy: number;
  hit: Set<string>;
  /** A companion's shot (the phoenix's fireball): burns, but never freezes (the Frost charm is yours). */
  pet?: boolean;
  /** Called for each target the shot hits (the ember sprite sets it on fire). */
  onHit?: (t: Hittable) => void;
}

/** Hit shapes for hand items: one target, a cone, a circle, bolts, a boomerang, a hook. */
export class Weapons {
  private readonly shots: Shot[] = [];
  private readonly ctx: GameContext;
  private readonly looks: Looks;
  private readonly loot: Loot;
  private readonly addCoins: (n: number) => void;

  constructor(ctx: GameContext, looks: Looks, loot: Loot, addCoins: (n: number) => void) {
    this.ctx = ctx;
    this.looks = looks;
    this.loot = loot;
    this.addCoins = addCoins;
  }

  /** The swing reached its hit moment. */
  fire(attack: Attack, p: Vec3, yaw: number, heavy = false): void {
    // Long-arm charm: everything reaches further.
    const reachMul = this.ctx.state.get('loadout')?.mods.reachMul ?? 1;
    const a = reachMul === 1 ? attack : { ...attack, range: attack.range * reachMul };
    const me = this.ctx.actor.get()?.id ?? 'me';
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const hits = this.ctx.sim.hits;
    const sfx = this.ctx.sfx;
    const slash = (radius: number, arc: number, color?: string) =>
      this.ctx.bus.emit('fx.slash', {
        x: p.x,
        y: p.y + 0.15,
        z: p.z,
        yaw,
        radius,
        arc,
        color: color ?? (heavy ? '#ffb347' : undefined),
      });
    switch (a.shape) {
      case 'single': {
        slash(a.range, 1.6);
        const t = hits.closestToPath(p, yaw, a.range, 1.5, me, ENEMY_PREFIX);
        if (t) this.hit(t, p, a.damage, 5);
        sfx.play(...(t ? SOUNDS.bonk : SOUNDS.swish));
        break;
      }
      case 'cone': {
        slash(a.range, a.angle * 2, a.stun ? '#9be7ff' : undefined);
        let any = false;
        for (const t of hits.sphere(p, a.range, new Set([me]), 1.5)) {
          const q = t.position();
          const ang = Math.abs(angleDiff(Math.atan2(q.x - p.x, q.z - p.z), yaw));
          if (ang > a.angle) continue;
          this.hit(t, p, a.damage, a.force, a.stun);
          any = true;
        }
        sfx.play(...(a.stun ? SOUNDS.frost : any ? SOUNDS.slash : SOUNDS.swish));
        break;
      }
      case 'circle': {
        slash(a.range, Math.PI * 2 - 0.01);
        for (const t of hits.sphere(p, a.range, new Set([me]), 1.5)) this.hit(t, p, a.damage, a.force);
        sfx.play(...SOUNDS.slam);
        break;
      }
      case 'bolt':
        for (let i = 0; i < (a.count ?? 1); i++) {
          const y2 = yaw + (i - ((a.count ?? 1) - 1) / 2) * 0.22; // fan out
          this.shoot('bolt', p, Math.sin(y2), Math.cos(y2), a.speed, a.range, a.damage, this.looks.orb(a.color));
        }
        sfx.play(...SOUNDS.zap);
        break;
      case 'boomerang': {
        const node = this.looks.boomerang();
        node.scaling.setAll(1.6);
        this.shoot('boomerang', p, fx, fz, a.speed, a.range, a.damage, node);
        sfx.play(...SOUNDS.swish);
        break;
      }
      case 'hook':
        this.hook(p, fx, fz, a.range, a.pull, a.damage);
        break;
    }
  }

  /** The drone's little zap at a target. */
  zap(from: Vec3, to: Vec3): void {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    this.shoot('zap', from, dx / d, dz / d, 22, d + 1, 1, this.looks.orb('#4cc9f0', 0.18));
    this.ctx.sfx.play(...SOUNDS.zapSmall);
  }

  /** Ember sprite: a fireball at `to`; `onHit` gets the target it lands on. */
  fireball(from: Vec3, to: Vec3, onHit: (t: Hittable) => void): void {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    this.shoot('zap', from, dx / d, dz / d, 18, d + 1, 1, this.looks.orb('#f48c06', 0.26));
    const shot = this.shots[this.shots.length - 1]!;
    shot.onHit = onHit;
    shot.pet = true;
    this.ctx.sfx.play(...SOUNDS.fireball);
  }

  update(dt: number): void {
    const me = this.ctx.actor.get();
    const hits = this.ctx.sim.hits;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      if (s.kind === 'boomerang' && s.back && me) {
        // Home back to the thrower.
        const p = me.position();
        const dx = p.x - s.x;
        const dz = p.z - s.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.8) {
          this.remove(i);
          continue;
        }
        s.dx = dx / d;
        s.dz = dz / d;
        s.y += (p.y - s.y) * Math.min(1, dt * 4);
      }
      s.x += s.dx * s.speed * dt;
      s.z += s.dz * s.speed * dt;
      if (!s.back) s.y += s.dy * s.speed * dt;
      s.traveled += s.speed * dt;
      s.node.position.set(s.x, s.y, s.z);
      if (s.kind === 'boomerang') {
        s.node.rotation.y += dt * 20;
        this.loot.grab(s.node.position, 1, (v) => this.addCoins(v));
      }
      const exclude = new Set([me?.id ?? 'me', ...s.hit]);
      const targets = hits.sphere({ x: s.x, y: s.y, z: s.z }, 0.5, exclude);
      for (const t of targets) {
        s.hit.add(t.id);
        this.hit(
          t,
          { x: s.x - s.dx, y: s.y, z: s.z - s.dz },
          s.damage,
          4,
          s.pet ? 0 : undefined,
          s.kind === 'zap' ? 0.5 : undefined,
        );
        s.onHit?.(t);
      }
      if (targets.length && s.kind !== 'boomerang') {
        this.remove(i);
        continue;
      }
      if (s.traveled >= s.range) {
        if (s.kind === 'boomerang' && !s.back) {
          s.back = true;
          s.hit.clear();
        } else if (s.kind !== 'boomerang' || s.traveled > s.range * 3) this.remove(i);
      }
    }
  }

  private shoot(
    kind: Shot['kind'],
    p: Vec3,
    dx: number,
    dz: number,
    speed: number,
    range: number,
    damage: number,
    node: TransformNode | Mesh,
  ): void {
    const y = p.y + 0.3;
    node.position.set(p.x + dx * 0.6, y, p.z + dz * 0.6);
    // Tilt toward the enemy on this line (above or below you), so shots reach flyers.
    const me = this.ctx.actor.get()?.id ?? 'me';
    const t = this.ctx.sim.hits.closestToPath(p, Math.atan2(dx, dz), range, 1.2, me, ENEMY_PREFIX);
    let dy = 0;
    if (t) {
      const q = t.position();
      const h = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      dy = Math.max(-1.5, Math.min(1.5, (q.y - y) / h));
    }
    this.shots.push({
      node,
      x: p.x + dx * 0.6,
      y,
      z: p.z + dz * 0.6,
      dx,
      dz,
      speed,
      traveled: 0,
      range,
      damage,
      back: false,
      kind,
      dy,
      hit: new Set(),
    });
  }

  private remove(i: number): void {
    this.shots[i]!.node.dispose(false, false);
    this.shots.splice(i, 1);
  }

  /** Grappling hook: a ray ahead; zip to whatever it hits (wall, crate, enemy). */
  private hook(p: Vec3, fx: number, fz: number, range: number, pull: number, damage: number): void {
    const me = this.ctx.actor.get();
    const meId = me?.id ?? 'me';
    // An enemy or prop on your line first (the sim already turned you to it), else a wall.
    const t = this.ctx.sim.hits.closestToPath(p, Math.atan2(fx, fz), range, 0.8, meId, ENEMY_PREFIX);
    // A character (enemy or townsperson): yank it to you instead of zipping to it.
    if (t && (t.id.startsWith(ENEMY_PREFIX) || t.id.startsWith('npc-'))) {
      const q = t.position();
      const dx = p.x - q.x;
      const dz = p.z - q.z;
      const d = Math.hypot(dx, dz) || 1;
      // Knocked-back NPCs slide about 0.22 × speed before stopping: land ~1.3 m in front of you.
      const speed = Math.min(60, Math.max(0, d - 1.3) / 0.22);
      t.onHit({
        attackerId: meId,
        dirX: dx / d,
        dirZ: dz / d,
        force: speed,
        damage: t.id.startsWith(ENEMY_PREFIX) ? damage : 0,
        knockdown: false,
      });
      this.ctx.bus.emit('fx.impact', { x: q.x, y: q.y + 0.3, z: q.z, power: 1 });
      this.ctx.sfx.play(...SOUNDS.hook);
      return;
    }
    let to: Vec3 | null = t?.position() ?? null;
    if (t) this.hit(t, p, damage, 2);
    if (!to) {
      const hit = this.ctx.sim.world.castRay(
        new RAPIER.Ray({ x: p.x + fx * 0.6, y: p.y + 0.4, z: p.z + fz * 0.6 }, { x: fx, y: 0.15, z: fz }),
        range,
        true,
      );
      if (hit)
        to = { x: p.x + fx * hit.timeOfImpact, y: p.y + 0.4 + 0.15 * hit.timeOfImpact, z: p.z + fz * hit.timeOfImpact };
    }
    if (!to) {
      this.ctx.sfx.play(...SOUNDS.swish);
      return;
    }
    // Zip in a straight line to just short of the target (stops early if something is in the way).
    const dx = to.x - p.x;
    const dz = to.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const travel = Math.max(0, d - 1);
    const hold = travel / pull;
    const rise = Math.max(0.5, to.y - p.y + 0.5);
    this.ctx.bus.emit('player.impulse', {
      x: (dx / d) * pull,
      y: hold > 0 ? rise / hold : 0,
      z: (dz / d) * pull,
      hold,
    });
    this.ctx.sfx.play(...SOUNDS.hook);
  }

  private hit(t: Hittable, from: Vec3, damage: number, force: number, stun?: number, power?: number): void {
    const q = t.position();
    // Big brain (crit mod): sometimes double damage.
    const mods = this.ctx.state.get('loadout')?.mods;
    const crit = damage > 0.05 && Math.random() < (mods?.crit ?? 0);
    stun ??= mods?.freeze; // Frost charm
    if (crit) {
      damage *= 2;
      force *= 1.4;
      this.ctx.bus.emit('fx.text', {
        x: q.x,
        y: q.y + 1.6,
        z: q.z,
        text: `CRIT! ${+damage.toFixed(1)}`,
        color: '#ffd166',
        big: true,
      });
    }
    this.ctx.bus.emit('fx.impact', {
      x: q.x,
      y: q.y + 0.3,
      z: q.z,
      power: crit ? 2 : (power ?? Math.min(2, 0.7 + damage / 4)),
    });
    const dx = q.x - from.x;
    const dz = q.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    t.onHit({
      attackerId: this.ctx.actor.get()?.id ?? 'me',
      dirX: dx / d,
      dirZ: dz / d,
      force,
      damage,
      knockdown: force >= 12,
      stun,
      crit,
    });
  }
}

function angleDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}
