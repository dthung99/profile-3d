import type { GameContext, HitInfo, Hittable } from '../../engine/index.ts';
import { ENEMY_PREFIX } from '../../contracts/game.ts';
import type { PlayerSim } from './PlayerSim.ts';

/** Charm numbers: small boosts, weaker than the worlds' relics. */
const CHARMS = {
  thunder: { every: 6, range: 5, damage: 1 },
  thorns: { cooldown: 2, range: 6 },
  vampire: { every: 8 },
};

/**
 * The fighting charms, driven by every hit that lands (HitSystem.watch):
 * Thunder (every 6th hit zaps one more enemy), Thorn (hits on you sting back),
 * Vampire fang (every 8th enemy beaten heals a heart). Nothing runs per frame.
 */
export function charms(ctx: GameContext, me: PlayerSim): void {
  const hits = ctx.sim.hits;
  let landed = 0;
  let beaten = 0;
  let thornsAt = -Infinity;
  let busy = false; // the charms' own hits don't trigger charms

  const strike = (t: Hittable, from: { x: number; z: number }, damage: number) => {
    const p = t.position();
    const d = Math.hypot(p.x - from.x, p.z - from.z) || 1;
    const hit: HitInfo = {
      attackerId: me.id,
      dirX: (p.x - from.x) / d,
      dirZ: (p.z - from.z) / d,
      force: 0,
      damage,
      knockdown: false,
    };
    busy = true;
    t.onHit(hit);
    busy = false;
  };

  hits.watch((t, hit) => {
    if (busy) return;
    const mods = me.mods;
    // Thorn charm: whoever hit you takes a little back (no push), at most every 2 s.
    if (t.id === me.id && mods.thorns && hit.attackerId.startsWith(ENEMY_PREFIX)) {
      const now = performance.now() / 1000;
      const foe = hits.get(hit.attackerId);
      if (!foe?.canBeHit() || now - thornsAt < CHARMS.thorns.cooldown) return;
      const p = foe.position();
      const m = me.position();
      if (Math.hypot(p.x - m.x, p.z - m.z) > CHARMS.thorns.range) return;
      thornsAt = now;
      strike(foe, m, mods.thorns);
      ctx.bus.emit('fx.text', { x: p.x, y: p.y + 1, z: p.z, text: '🌵', color: '#80b918' });
      return;
    }
    if (hit.attackerId !== me.id || !t.id.startsWith(ENEMY_PREFIX)) return;

    // Vampire fang: count enemies you beat.
    if (mods.vampire && !t.canBeHit() && ++beaten >= CHARMS.vampire.every) {
      beaten = 0;
      ctx.bus.emit('player.heal', { amount: 1 });
      const m = me.position();
      ctx.bus.emit('fx.text', { x: m.x, y: m.y + 1.2, z: m.z, text: '+❤', color: '#ef476f', big: true });
    }

    // Thunder charm: every 6th hit jumps to the nearest other enemy.
    if (mods.thunder && ++landed >= CHARMS.thunder.every) {
      const at = t.position();
      let best: Hittable | null = null;
      let bestD = Infinity;
      for (const o of hits.sphere(at, CHARMS.thunder.range, new Set([me.id, t.id]))) {
        if (!o.id.startsWith(ENEMY_PREFIX)) continue;
        const p = o.position();
        const d = Math.hypot(p.x - at.x, p.z - at.z);
        if (d < bestD) [best, bestD] = [o, d];
      }
      if (!best) return; // keep the charge until there's someone to zap
      landed = 0;
      ctx.bus.emit('fx.zap', { from: at, to: best.position() });
      strike(best, at, CHARMS.thunder.damage);
    }
  });
}
