import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { GameContext, Vec3 } from '../../../engine/index.ts';
import type { Builder } from '../kit.ts';
import type { Hazards } from './hazards.ts';
import type { Site } from './types.ts';

/** What each world's relic is called and does (the powers beyond Wings come later). */
const RELIC: Record<Site['id'], { name: string; line: string }> = {
  sky: { name: 'Wings', line: 'Hold jump in the air to fly. They are yours now.' },
  frost: { name: 'Frost Relic', line: 'The sea remembers you. Its power wakes soon.' },
  ember: { name: 'Ember Relic', line: 'Still warm. Its power wakes soon.' },
  canyon: { name: 'Stone Relic', line: 'Heavy and humming. Its power wakes soon.' },
};

/**
 * A shrine on top of each world. Its guardian keeps it sealed; beat the guardian and the relic
 * floats free. Touch it to take it (kept in the save). The Sky Isles relic is the Wings.
 */
export class Relics {
  private readonly ctx: GameContext;
  private readonly b: Builder;
  private readonly hazards: Hazards;

  constructor(ctx: GameContext, b: Builder, hazards: Hazards) {
    this.ctx = ctx;
    this.b = b;
    this.hazards = hazards;
  }

  add(s: Site, at: Vec3): void {
    const { ctx, b, hazards } = this;
    const key = `relics.${s.id}`;
    const base = CreateCylinder(
      'shrine',
      { height: 0.8, diameterTop: 1.6, diameterBottom: 2.2, tessellation: 8 },
      b.scene,
    );
    base.convertToFlatShadedMesh();
    b.finish(base, '#e9ecef');
    base.position.set(at.x, at.y + 0.4, at.z);
    b.discCollider(at.x, at.y + 0.4, at.z, 1.0, 0.8);
    const gem = CreateIcoSphere('relic', { radius: 0.45, subdivisions: 0 }, b.scene);
    gem.convertToFlatShadedMesh();
    gem.material = hazards.glow(s.color);
    gem.isPickable = false;
    const ring = CreateCylinder('relic-ring', { height: 0.06, diameter: 2.6, tessellation: 24 }, b.scene);
    ring.material = hazards.glow(s.color);
    ring.visibility = 0.5;
    ring.isPickable = false;
    ring.position.set(at.x, at.y + 0.84, at.z);
    let free = false;
    let taken = ctx.save.get(key, false);
    gem.setEnabled(!taken);
    ring.setEnabled(!taken);
    ctx.bus.on('creature.defeated', ({ world, kind }) => {
      if (world !== s.id || kind !== 'guardian' || taken) return;
      free = true;
      ctx.hud.toast(`${s.icon} The shrine of <b>${s.name}</b> is open!`, 3000);
    });
    hazards.add({
      at,
      step: () => {
        if (!free || taken) return;
        const p = hazards.player();
        if (!p || Math.hypot(p.x - at.x, p.z - at.z) > 1.6 || Math.abs(p.y - at.y - 1.5) > 1.6) return;
        taken = true;
        ctx.save.set(key, true);
        gem.setEnabled(false);
        ring.setEnabled(false);
        ctx.bus.emit('fx.impact', { x: at.x, y: at.y + 2, z: at.z, power: 2 });
        ctx.bus.emit('loot.drop', { x: at.x, y: at.y + 1.5, z: at.z, coins: 40 });
        if (s.id === 'sky') ctx.bus.emit('gear.grant', { id: 'wings' });
        const r = RELIC[s.id];
        const close = ctx.hud.banner(`${s.icon} ${r.name}`, r.line);
        setTimeout(close, 4000);
      },
      draw: () => {
        if (taken) return;
        const t = performance.now() / 1000;
        // Sealed: dim and low. Free: high, spinning, pulsing.
        gem.position.set(at.x, at.y + (free ? 2 + Math.sin(t * 2) * 0.2 : 1.15), at.z);
        gem.rotation.y = t * (free ? 2 : 0.3);
        gem.scaling.setAll(free ? 1 + Math.sin(t * 6) * 0.08 : 0.6);
        ring.scaling.setAll(free ? 1 + (t % 1) * 0.4 : 1);
      },
    });
  }
}
