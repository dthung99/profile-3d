import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { GameContext } from '../../../engine/index.ts';
import { WORLD_BADGES } from '../../../contracts/game.ts';
import type { Hazards } from './hazards.ts';
import type { Site } from './types.ts';
import { RELIC } from './relics.ts';

const LIT = '#ffd60a';
const UNLIT = '#495057';
/** Brazier flames: orange at ★★, purple at ★★★. */
const FLAME = ['#ff7b00', '#ff7b00', '#c77dff'];

/**
 * World levels (★ / ★★ / ★★★), picked with Enter at each world's arch. ★ is open from the start
 * (its guardian frees the relic); ★★ opens once you hold the relic; ★★★ once ★★ is beaten.
 * Beating the guardian at ★★ or ★★★ pays random badges every time (WORLD_BADGES).
 * The arch shows the level: lit stars, then braziers, then a gold crown and purple fire.
 * Publishes ctx.state 'worldLevels' (creatures and hazards follow it).
 */
export class WorldLevels {
  private readonly ctx: GameContext;
  private readonly hazards: Hazards;
  private readonly levels: Record<string, number> = {};
  private readonly claims = new Map<string, () => void>();

  constructor(ctx: GameContext, hazards: Hazards) {
    this.ctx = ctx;
    this.hazards = hazards;
  }

  /** Level index 0..2 a world is set to. */
  level(world: string): number {
    return this.levels[world] ?? 0;
  }

  add(s: Site): void {
    const { ctx, hazards } = this;
    const key = `world.level.${s.id}`;
    const bestKey = `world.best.${s.id}`;
    /** Highest level beaten (0 = none, 3 = all). */
    let best = ctx.save.get(bestKey, 0);
    // Levels only go up: the relic taken → ★★, the ★★ guardian beaten → ★★★ (for good).
    const relic = () => ctx.save.get(`relics.${s.id}`, false);
    let level = Math.min(2, Math.max(ctx.save.get(key, 0), relic() ? 1 : 0, best >= 2 ? 2 : 0));
    this.levels[s.id] = level;

    // ---- The arch's look per level ----
    const sky = s.id === 'sky';
    const arch = sky ? s.at(0, 6, 4) : s.at(0, 0.25, 0.5);
    const root = new TransformNode(`levels-${s.id}`, ctx.scene);
    root.position.set(arch.x, arch.y, arch.z);
    root.rotation.y = s.yaw(0);
    const part = (m: Mesh, x: number, y: number, z: number, hex: string) => {
      m.parent = root;
      m.position.set(x, y, z);
      m.material = hazards.glow(hex);
      m.isPickable = false;
      return m;
    };
    // Three stars on the beam, facing the bridge (lit up to the level).
    const stars = [-0.9, 0, 0.9].map((x, i) =>
      part(CreatePolyhedron(`lvl-star-${s.id}-${i}`, { type: 1, size: 0.22 }, ctx.scene), x, 4.4, -0.45, UNLIT),
    );
    // ★★+: a brazier on each end of the beam.
    const braziers = new TransformNode(`lvl-braziers-${s.id}`, ctx.scene);
    braziers.parent = root;
    const flames: Mesh[] = [];
    for (const side of [-1, 1]) {
      const bowl = CreateCylinder(
        'lvl-bowl',
        { height: 0.35, diameterTop: 0.8, diameterBottom: 0.45, tessellation: 8 },
        ctx.scene,
      );
      part(bowl, side * 2.4, 4.88, 0, '#3b2f2f').parent = braziers;
      const fire = CreateCylinder(
        'lvl-fire',
        { height: 0.9, diameterTop: 0, diameterBottom: 0.6, tessellation: 6 },
        ctx.scene,
      );
      part(fire, side * 2.4, 5.45, 0, FLAME[1]!).parent = braziers;
      flames.push(fire);
    }
    // ★★★: a gold crown of spikes on the beam and a purple glow on the ground under the arch.
    const crown = new TransformNode(`lvl-crown-${s.id}`, ctx.scene);
    crown.parent = root;
    for (let i = 0; i < 5; i++) {
      const spike = CreateCylinder(
        'lvl-spike',
        { height: i === 2 ? 1.1 : 0.7, diameterTop: 0, diameterBottom: 0.35, tessellation: 4 },
        ctx.scene,
      );
      part(spike, (i - 2) * 0.55, 4.7 + (i === 2 ? 0.55 : 0.35), 0, '#ffc300').parent = crown;
    }
    const glowDisc = CreateDisc('lvl-glow', { radius: 2.4, tessellation: 24 }, ctx.scene);
    glowDisc.rotation.x = Math.PI / 2;
    part(glowDisc, 0, 0.06, 0, '#c77dff').parent = crown;
    glowDisc.visibility = 0.35;
    // Beaten ★★★ for good: a gold cup on top.
    const cup = CreateCylinder(
      'lvl-cup',
      { height: 0.5, diameterTop: 0.5, diameterBottom: 0.2, tessellation: 8 },
      ctx.scene,
    );
    part(cup, 0, 6.15, 0, '#ffd60a');

    const show = () => {
      stars.forEach((m, i) => (m.material = hazards.glow(i <= level ? LIT : UNLIT)));
      braziers.setEnabled(level >= 1);
      crown.setEnabled(level >= 2);
      for (const f of flames) f.material = hazards.glow(FLAME[level]!);
      cup.setEnabled(best >= 3);
    };
    show();
    hazards.add({
      at: arch,
      step: () => {},
      draw: () => {
        if (level < 1) return;
        const t = performance.now() / 1000;
        flames.forEach((f, i) => f.scaling.set(1, 1 + Math.sin(t * 13 + i * 2) * 0.15, 1));
        for (const st of stars) st.rotation.y = t * 1.5;
      },
    });

    // No toast here: the relic banner or the reward card says it (one message, not five).
    const set = (l: number) => {
      if (l <= level) return;
      level = l;
      this.levels[s.id] = l;
      ctx.save.set(key, l);
      ctx.state.set('worldLevels', { ...this.levels });
      show();
      ctx.bus.emit('fx.impact', { x: arch.x, y: arch.y + 4.4, z: arch.z, power: 1 + l * 0.5 });
    };
    // The reward chest on the shrine was opened (★★ / ★★★): badges, and ★★ moves on to ★★★.
    this.claims.set(s.id, () => {
      const from = level;
      if (!WORLD_BADGES[from]) return;
      const title = from === 1 ? `${s.icon} ${s.name} ★★ beaten! Now ★★★` : `${s.icon} ${s.name} ★★★ beaten!`;
      ctx.bus.emit('badge.reward', { count: WORLD_BADGES[from], title });
      if (from === 1) set(2);
    });
    ctx.bus.on('gear.grant', ({ id }) => {
      if (id === RELIC[s.id as keyof typeof RELIC]?.item) set(1);
    });

    // The guardian beaten: remember it. The reward itself waits on the shrine (relics.ts).
    ctx.bus.on('creature.defeated', ({ world, kind }) => {
      if (world !== s.id || kind !== 'guardian') return;
      ctx.bus.emit('world.restart', { world: s.id }); // no farming it from the summit flag
      const beaten = level + 1;
      if (beaten <= best) return;
      best = beaten;
      ctx.save.set(bestKey, best);
      show();
    });
  }

  /** Open a world's reward chest: pay its badges (and move ★★ on to ★★★). */
  claim(world: string): void {
    this.claims.get(world)?.();
  }

  /** Publish the levels once every world is added. */
  publish(): void {
    this.ctx.state.set('worldLevels', { ...this.levels });
  }
}
