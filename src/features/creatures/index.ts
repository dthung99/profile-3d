import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Feature, GameContext, Vec3 } from '../../engine/index.ts';
import type { CreatureSkin } from '../../contracts/game.ts';
import { Creature, type CreatureWorld } from './Creature.ts';
import { Looks, SKINS } from './looks.ts';

/** Creatures farther than this from the player rest (no brain, hidden). */
const ACTIVE_RANGE = 45;
/** A beaten creature comes back after this long, once you're away from its spot. */
const RESPAWN = 45;
const SHOT_SPEED = 10;
const SHOT_LIFE = 2.6;
const WAVE_SPEED = 7;
const WAVE_RANGE = 7;
const SOUNDS = {
  hit: [{ wave: 'square' as const, from: 260, to: 140, dur: 0.1, vol: 0.08 }],
  die: [{ from: 1000, to: 120, dur: 0.45, vol: 0.12, noise: true }],
  shoot: [{ wave: 'triangle' as const, from: 700, to: 300, dur: 0.15, vol: 0.05 }],
  slam: [{ from: 140, to: 40, dur: 0.5, vol: 0.16, noise: true }],
};
const NAMES: Record<string, string> = {
  canyon: 'Stone Golem',
  sky: 'Storm Golem',
  frost: 'Frost Golem',
  ember: 'Magma Golem',
};

interface Shot {
  mesh: InstancedMesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

interface Wave {
  mesh: Mesh;
  at: Vec3;
  r: number;
  hit: boolean;
  by: string;
  damage: number;
}

/**
 * The worlds' enemies (spawns from ctx.state 'creatureSpawns'): hoppers, shooters, chargers,
 * flyers and one guardian per world. Low-poly instanced bodies, only awake near the player.
 * A guardian's defeat is announced ('creature.defeated'): that opens its world's shrine.
 */
export const creaturesFeature: Feature = {
  name: 'creatures',
  setup(ctx) {
    const spawns = ctx.state.get('creatureSpawns') ?? [];
    if (!spawns.length) return;
    const looks = new Looks(ctx.scene);
    const all = spawns.map((s) => {
      const c = new Creature(s, looks, ctx.scene, ctx.sim.world);
      ctx.blobShadow(c.root, c.radius * 0.9);
      c.onHurt = () => ctx.sfx.play(...SOUNDS.hit);
      c.onFreeze = (on) => {
        const p = c.position();
        ctx.bus.emit('fx.freeze', { x: p.x, y: p.y, z: p.z, thaw: !on });
      };
      c.onDeath = () => {
        ctx.sfx.play(...SOUNDS.die);
        const p = c.position();
        ctx.bus.emit('fx.impact', { ...p, power: s.kind === 'guardian' ? 2 : 1 });
        ctx.bus.emit('loot.drop', { ...p, coins: c.stats.coins * (1 + Math.min(2, c.crits)) });
        ctx.bus.emit('creature.defeated', { id: s.id, kind: s.kind, world: s.world ?? '' });
        if (s.kind === 'guardian') {
          boss.hide();
          ctx.hud.toast(`🏆 The ${NAMES[s.world ?? ''] ?? 'guardian'} is beaten!`);
        }
      };
      ctx.sim.hits.add(c);
      ctx.sim.crowd.add(c.crowd);
      return c;
    });

    // World levels (set by city): each world's enemies follow its level.
    ctx.state.watch('worldLevels', (levels) => {
      for (const c of all) {
        const l = levels[c.spawn.world ?? ''] ?? 0;
        if (c.level !== l) c.setLevel(l);
      }
    });

    const shots = new Shots(ctx);
    const waves: Wave[] = [];
    const boss = new BossBar();
    const ringMat = glowMat(ctx, '#ffffff');

    const actor = () => ctx.actor.get();
    const world: CreatureWorld = {
      prey: () => (ctx.state.get('mode') === 'play' ? (actor()?.position() ?? null) : null),
      hurt: (by, from, damage, force, knockdown) => hurt(ctx, by, from, damage, force, knockdown),
      shoot: (from, to, c) => {
        ctx.sfx.play(...SOUNDS.shoot);
        shots.fire(from, to, c.spawn.skin);
      },
      slam: (at, c) => {
        ctx.sfx.play(...SOUNDS.slam);
        ctx.bus.emit('fx.impact', { ...at, power: 1.5 });
        const mesh = CreateTorus('slam', { diameter: 2, thickness: 0.25, tessellation: 24 }, ctx.scene);
        mesh.material = ringMat;
        mesh.isPickable = false;
        mesh.position.set(at.x, at.y + 0.15, at.z);
        waves.push({ mesh, at, r: 1, hit: false, by: c.id, damage: c.damage });
      },
    };

    let engaged: Creature | null = null;
    ctx.sim.addSystem((dt) => {
      const me = actor()?.position();
      for (const c of all) {
        const p = c.feet();
        const near = !!me && Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z) < ACTIVE_RANGE;
        c.setActive(near || c.mode === 'dead');
        if (!c.active) continue;
        c.step(dt, world);
        c.sync();
        // Back to life once its time is up and you're not looking right at its spot.
        if (c.mode === 'dead' && c.deadFor > RESPAWN * (c.spawn.kind === 'guardian' ? 2 : 1)) {
          const s = c.spawn;
          if (!me || Math.hypot(s.x - me.x, s.y - me.y, s.z - me.z) > 30) c.revive();
        }
      }
      shots.step(dt, (at) => hurt(ctx, 'shot', at, 1, 6, false)); // too far for thorns anyway
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]!;
        w.r += WAVE_SPEED * dt;
        if (!w.hit && me) {
          const d = Math.hypot(me.x - w.at.x, me.z - w.at.z);
          // Jump over the ring: only hurts if you're on the ground where it passes.
          if (Math.abs(d - w.r) < 0.6 && me.y - w.at.y < 0.6 && me.y - w.at.y > -1) {
            w.hit = true;
            hurt(ctx, w.by, w.at, w.damage, 10, true);
          }
        }
        if (w.r > WAVE_RANGE) {
          w.mesh.dispose();
          waves.splice(i, 1);
        }
      }
      // The guardian's health bar, while you fight it.
      engaged = null;
      if (me)
        for (const c of all) {
          if (c.spawn.kind !== 'guardian' || c.mode === 'dead' || !c.active) continue;
          const p = c.feet();
          if (Math.hypot(p.x - me.x, p.z - me.z) < 16 && Math.abs(p.y - me.y) < 4) engaged = c;
        }
    });
    ctx.onFrame(() => {
      for (const c of all) if (c.active) c.render();
      shots.render();
      for (const w of waves) {
        w.mesh.scaling.set(w.r, 1, w.r);
        w.mesh.visibility = 1 - w.r / WAVE_RANGE;
      }
      if (engaged) boss.show(NAMES[engaged.spawn.world ?? ''] ?? 'Guardian', engaged.hp / engaged.stats.hp);
      else boss.hide();
      ctx.debug.set('creatures', `creatures ${all.filter((c) => c.active).length}/${all.length}`);
    });
  },
};

function hurt(ctx: GameContext, by: string, from: Vec3, damage: number, force: number, knockdown: boolean): void {
  const actor = ctx.actor.get();
  if (!actor) return;
  const target = ctx.sim.hits.get(actor.id);
  if (!target?.canBeHit()) return;
  const p = actor.position();
  const dx = p.x - from.x;
  const dz = p.z - from.z;
  const d = Math.hypot(dx, dz) || 1;
  target.onHit({ attackerId: by, dirX: dx / d, dirZ: dz / d, force, damage, knockdown });
}

const mats = new Map<string, StandardMaterial>();
function glowMat(ctx: GameContext, hex: string): StandardMaterial {
  let m = mats.get(hex);
  if (!m || m.getScene() !== ctx.scene) {
    m = new StandardMaterial(`glow-${hex}`, ctx.scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.FromHexString(hex);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    mats.set(hex, m);
  }
  return m;
}

/** Shooters' bolts: glowing balls in the world's color (instances, a short life). */
class Shots {
  private readonly ctx: GameContext;
  private readonly live: Shot[] = [];
  private readonly bases = new Map<CreatureSkin, Mesh>();

  constructor(ctx: GameContext) {
    this.ctx = ctx;
  }

  fire(from: Vec3, to: Vec3, skin: CreatureSkin): void {
    let base = this.bases.get(skin);
    if (!base) {
      base = CreateSphere(`shot-${skin}`, { diameter: 0.45, segments: 4 }, this.ctx.scene);
      base.material = glowMat(this.ctx, SKINS[skin].glow);
      base.isPickable = false;
      base.setEnabled(false);
      this.bases.set(skin, base);
    }
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const mesh = base.createInstance('shot');
    mesh.isPickable = false;
    this.live.push({
      mesh,
      x: from.x,
      y: from.y,
      z: from.z,
      vx: (dx / d) * SHOT_SPEED,
      vy: (dy / d) * SHOT_SPEED,
      vz: (dz / d) * SHOT_SPEED,
      life: SHOT_LIFE,
    });
  }

  step(dt: number, onHit: (at: Vec3) => void): void {
    const me = this.ctx.actor.get()?.position();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i]!;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.life -= dt;
      let done = s.life <= 0;
      if (!done && me && Math.hypot(me.x - s.x, me.y + 0.9 - s.y, me.z - s.z) < 0.75) {
        onHit({ x: s.x - s.vx, y: s.y, z: s.z - s.vz });
        this.ctx.bus.emit('fx.impact', { x: s.x, y: s.y, z: s.z, power: 0.5 });
        done = true;
      }
      if (done) {
        s.mesh.dispose();
        this.live.splice(i, 1);
      }
    }
  }

  render(): void {
    for (const s of this.live) s.mesh.position.set(s.x, s.y, s.z);
  }
}

/** A health bar at the top while you fight a guardian. */
class BossBar {
  private readonly el: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly label: HTMLDivElement;
  private shown = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'boss-bar';
    this.label = document.createElement('div');
    this.label.className = 'boss-name';
    const track = document.createElement('div');
    track.className = 'boss-track';
    this.fill = document.createElement('div');
    this.fill.className = 'boss-fill';
    track.appendChild(this.fill);
    this.el.append(this.label, track);
    this.el.hidden = true;
    document.body.appendChild(this.el);
  }

  show(name: string, frac: number): void {
    if (!this.shown) {
      this.shown = true;
      this.el.hidden = false;
    }
    if (this.label.textContent !== name) this.label.textContent = name;
    this.fill.style.width = `${Math.max(0, frac) * 100}%`;
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.el.hidden = true;
  }
}
