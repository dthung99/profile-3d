import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { buildPart, type GameContext, type Vec3 } from '../../../engine/index.ts';
import type { Builder } from '../kit.ts';
import type { Hazards } from './hazards.ts';
import { RELIC_SHAPES, SHRINE } from './props.ts';
import type { Site } from './types.ts';

/** What each world's relic is called, does, and which gear item it gives (equipped at once). */
export const RELIC: Record<Site['id'], { name: string; icon: string; line: string; item: string }> = {
  sky: { name: 'Wings', icon: '🪽', line: 'Hold jump in the air to fly. They are yours now.', item: 'wings' },
  frost: { name: 'Frost charm', icon: '❄️', line: 'Every hit you land freezes the enemy now.', item: 'frost-charm' },
  ember: {
    name: 'Ember phoenix',
    icon: '🐦‍🔥',
    line: 'A phoenix chick flies with you now and burns your enemies.',
    item: 'ember-sprite',
  },
  canyon: {
    name: 'Stone crown',
    icon: '👑',
    line: 'A stone shield, +1 heart, and nothing knocks you around.',
    item: 'stone-crown',
  },
};

/**
 * A shrine on top of each world. Its guardian keeps it sealed; beat the guardian and the relic
 * floats free. Touch it to take it (kept in the save). The Sky Isles relic is the Wings.
 */
export class Relics {
  private readonly ctx: GameContext;
  private readonly b: Builder;
  private readonly hazards: Hazards;
  /** Opens a world's reward chest (levels.ts pays the badges). */
  private readonly claim: (world: string) => void;

  constructor(ctx: GameContext, b: Builder, hazards: Hazards, claim: (world: string) => void) {
    this.ctx = ctx;
    this.b = b;
    this.hazards = hazards;
    this.claim = claim;
  }

  add(s: Site, at: Vec3): void {
    const { ctx, b, hazards } = this;
    const key = `relics.${s.id}`;
    // The shrine (designed in Blender): two stone tiers, four lantern posts.
    const glowParts: Mesh[] = [];
    const colors = { stone: '#e9ecef', trim: '#adb5bd' };
    for (const part of SHRINE) {
      const m = buildPart(b.scene, part);
      m.position.set(at.x, at.y, at.z);
      if (part[1] === 'glow') glowParts.push(m);
      else b.finish(m, colors[part[1]], { cast: part[0] === 'b' });
    }
    const lamps = Mesh.MergeMeshes(glowParts, true)!;
    lamps.material = hazards.glow(s.color);
    lamps.isPickable = false;
    b.discCollider(at.x, at.y + 0.2, at.z, 1.2, 0.4);
    b.discCollider(at.x, at.y + 0.6, at.z, 0.95, 0.4);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      b.discCollider(at.x + Math.cos(a) * 1.55, at.y + 0.75, at.z - Math.sin(a) * 1.55, 0.2, 1.5);
    }
    const gem = Mesh.MergeMeshes(
      RELIC_SHAPES[s.id].map((part) => buildPart(b.scene, part)),
      true,
    )!;
    gem.convertToFlatShadedMesh();
    gem.material = hazards.glow(s.color);
    gem.isPickable = false;
    // Placed now, not on the first frame: the detail areas file it by where it is at build time.
    gem.position.set(at.x, at.y + 1.15, at.z);
    const ring = CreateCylinder('relic-ring', { height: 0.06, diameter: 2.1, tessellation: 24 }, b.scene);
    ring.material = hazards.glow(s.color);
    ring.visibility = 0.5;
    ring.isPickable = false;
    ring.position.set(at.x, at.y + 0.84, at.z);
    let free = false;
    let taken = ctx.save.get(key, false);
    // Taken before relics had powers (or the bag was reset): hand the item over on the first
    // frame, once the gear feature (set up after the city) listens.
    let regrant = taken;
    ctx.onFrame(() => {
      if (!regrant) return;
      regrant = false;
      ctx.bus.emit('gear.grant', { id: RELIC[s.id].item });
    });
    gem.setEnabled(!taken);
    ring.setEnabled(!taken);
    // ★★ / ★★★: the guardian's reward is a chest on the shrine (kept in the save until opened).
    const chestKey = `chest.${s.id}`;
    const chest = chestMesh(b, s.color);
    chest.position.set(at.x, at.y + 0.8, at.z);
    let owed = ctx.save.get(chestKey, false);
    chest.setEnabled(owed);
    ctx.bus.on('creature.defeated', ({ world, kind }) => {
      if (world !== s.id || kind !== 'guardian') return;
      if (!taken) {
        free = true;
        ctx.hud.toast(`🏆 Guardian beaten! The ${RELIC[s.id].name} waits on the shrine.`, 3500);
      } else if (hazards.level(s.id) > 0) {
        owed = true;
        ctx.save.set(chestKey, true);
        chest.setEnabled(true);
        ctx.hud.toast('🏆 Guardian beaten! Your reward waits on the shrine.', 3500);
      }
    });
    hazards.add({
      at,
      step: () => {
        if (!owed) return;
        const p = hazards.player();
        if (!p || Math.hypot(p.x - at.x, p.z - at.z) > 1.8 || Math.abs(p.y - at.y - 1.2) > 1.8) return;
        owed = false;
        ctx.save.set(chestKey, null);
        chest.setEnabled(false);
        ctx.bus.emit('fx.impact', { x: at.x, y: at.y + 1.4, z: at.z, power: 1.8 });
        this.claim(s.id);
      },
      draw: () => {
        if (!owed) return;
        const t = performance.now() / 1000;
        chest.rotation.y = Math.sin(t * 0.8) * 0.4;
        chest.position.y = at.y + 0.8 + Math.abs(Math.sin(t * 3)) * 0.12;
      },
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
        const r = RELIC[s.id];
        ctx.bus.emit('gear.grant', { id: r.item });
        const close = ctx.hud.banner(`${r.icon} ${r.name}`, `${r.line} ${s.name} is now ★★.`);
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

/** A small treasure chest (wood, gold bands, a glowing seam), its own mesh so it can show and hide. */
function chestMesh(b: Builder, glow: string): TransformNode {
  const root = new TransformNode('reward-chest', b.scene);
  const part = (m: Mesh, color: string, lit = false) => {
    m.parent = root;
    m.material = b.mat(color, lit);
    m.isPickable = false;
    return m;
  };
  part(CreateBox('chest-body', { width: 1.1, height: 0.55, depth: 0.75 }, b.scene), '#8d5524').position.y = 0.28;
  const lid = part(
    CreateCylinder('chest-lid', { height: 1.1, diameter: 0.75, tessellation: 8, arc: 0.5 }, b.scene),
    '#a0522d',
  );
  lid.rotation.z = Math.PI / 2;
  lid.position.y = 0.55;
  for (const x of [-0.38, 0.38]) {
    const band = part(CreateBox('chest-band', { width: 0.1, height: 0.6, depth: 0.79 }, b.scene), '#ffc300');
    band.position.set(x, 0.3, 0);
  }
  part(CreateBox('chest-seam', { width: 1.12, height: 0.06, depth: 0.77 }, b.scene), glow, true).position.y = 0.56;
  part(CreateBox('chest-lock', { width: 0.18, height: 0.22, depth: 0.06 }, b.scene), '#ffc300').position.set(
    0,
    0.45,
    -0.4,
  );
  b.ctx.castShadow(root.getChildMeshes()[0]!);
  return root;
}
