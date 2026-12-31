import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { MOVE_FILTER, RAPIER, type Feature, type GameContext, type Vec3 } from '../../engine/index.ts';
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
  hit: [
    { wave: 'triangle' as const, from: 300, to: 140, dur: 0.1, vol: 0.08 },
    { noise: true, band: 'bandpass' as const, from: 1400, to: 500, dur: 0.07, vol: 0.06 },
  ],
  die: [
    { noise: true, from: 1000, to: 120, dur: 0.45, vol: 0.12 },
    { wave: 'triangle' as const, from: 520, to: 90, dur: 0.4, vol: 0.06 },
  ],
  shoot: [
    { wave: 'triangle' as const, from: 700, to: 300, dur: 0.15, vol: 0.06 },
    { noise: true, band: 'bandpass' as const, from: 2400, to: 900, dur: 0.14, vol: 0.04 },
  ],
  slam: [
    { noise: true, from: 160, to: 40, dur: 0.55, vol: 0.18 },
    { wave: 'sine' as const, from: 90, to: 35, dur: 0.5, vol: 0.18 },
  ],
  /** A guardian falls: a long low crash and a rising chime. */
  bossDie: [
    { noise: true, from: 600, to: 50, dur: 1.4, vol: 0.2 },
    { wave: 'sine' as const, from: 70, to: 30, dur: 1.2, vol: 0.2 },
  ],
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
  /** ★★★ shooters: where the shot was aimed (feet); it leaves a burning patch there. */
  patch: Vec3 | null;
}

/** A spiky fire / ice ball left on the ground (★★★ shooters). */
interface Patch {
  mesh: InstancedMesh;
  spikes: InstancedMesh;
  at: Vec3;
  life: number;
  cool: number;
}

/** Small hoppers per world, called by ★★★ guardians and split from ★★★ hoppers. */
const MINIONS = 8;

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
    // The minion pool: hidden hoppers, one set per world, that never come back by themselves.
    const minionOf = new Set<string>();
    const worlds = [...new Set(spawns.map((s) => s.world ?? ''))].filter(Boolean);
    const pool = worlds.flatMap((w) => {
      const skin = spawns.find((s) => s.world === w)!.skin;
      return Array.from({ length: MINIONS }, (_, i) => {
        const id = `${w}-minion-${i}`;
        minionOf.add(id);
        return { id, kind: 'hopper' as const, skin, world: w, x: 0, y: -500, z: 0, r: 4 };
      });
    });
    const all = [...spawns, ...pool].map((s) => {
      const c = new Creature(s, looks, ctx.scene, ctx.sim.world);
      ctx.blobShadow(c.root, c.radius * 0.9);
      c.onHurt = () => ctx.sfx.play(...SOUNDS.hit);
      c.onFreeze = (on) => {
        const p = c.position();
        ctx.bus.emit('fx.freeze', { x: p.x, y: p.y, z: p.z, thaw: !on });
      };
      c.onDeath = () => {
        const p = c.position();
        ctx.sfx.playAt(p, ...(s.kind === 'guardian' ? SOUNDS.bossDie : SOUNDS.die));
        ctx.bus.emit('fx.impact', { ...p, power: s.kind === 'guardian' ? 2 : 1 });
        ctx.bus.emit('loot.drop', { ...p, coins: c.stats.coins * (1 + Math.min(2, c.crits)) });
        ctx.bus.emit('creature.defeated', { id: s.id, kind: s.kind, world: s.world ?? '' });
        // ★★★ hoppers split in two small ones.
        if (s.kind === 'hopper' && c.level === 2 && !minionOf.has(s.id)) summon(c.feet(), c, 2);
        if (s.kind === 'guardian') boss.hide(); // the shrine says what's next (city)
      };
      ctx.sim.hits.add(c);
      ctx.sim.crowd.add(c.crowd);
      return c;
    });
    const minions = all.filter((c) => minionOf.has(c.spawn.id));
    for (const m of minions) {
      m.minion = true;
      m.vanish();
    }
    const summon = (at: Vec3, by: Creature, n: number) => {
      let made = 0;
      for (const m of minions) {
        if (made >= n) break;
        if (m.spawn.world !== by.spawn.world || m.mode !== 'dead') continue;
        const a = Math.random() * Math.PI * 2;
        const d = by.radius + 1.2;
        m.setLevel(by.level);
        m.reviveAt({ x: at.x + Math.cos(a) * d, y: at.y, z: at.z + Math.sin(a) * d });
        m.shrink(0.65);
        ctx.bus.emit('fx.impact', { ...m.position(), power: 0.8 });
        made++;
      }
    };

    // World levels (set by city): each world's enemies follow its level.
    ctx.state.watch('worldLevels', (levels) => {
      for (const c of all) {
        const l = levels[c.spawn.world ?? ''] ?? 0;
        if (c.level === l) continue;
        c.setLevel(l);
        if (minionOf.has(c.spawn.id)) c.vanish();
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
        ctx.sfx.playAt(from, ...SOUNDS.shoot);
        shots.fire(from, to, c.spawn.skin, c.level === 2);
      },
      summon: (at, c, n) => summon(at, c, n),
      slam: (at, c) => {
        ctx.sfx.playAt(at, ...SOUNDS.slam);
        ctx.bus.emit('fx.impact', { ...at, power: 1.5 });
        const mesh = CreateTorus('slam', { diameter: 2, thickness: 0.25, tessellation: 24 }, ctx.scene);
        mesh.material = ringMat;
        mesh.isPickable = false;
        mesh.position.set(at.x, at.y + 0.15, at.z);
        waves.push({ mesh, at, r: 1, hit: false, by: c.id, damage: c.damage });
      },
    };

    // A new run of a world (back at its entrance after a win): its guardian waits at the top again.
    ctx.bus.on('world.rearm', ({ world }) => {
      for (const c of all) if (c.spawn.kind === 'guardian' && c.spawn.world === world && c.mode === 'dead') c.revive();
    });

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
        if (
          c.mode === 'dead' &&
          !minionOf.has(c.spawn.id) &&
          c.deadFor > RESPAWN * (c.spawn.kind === 'guardian' ? 2 : 1)
        ) {
          const s = c.spawn;
          if (!me || Math.hypot(s.x - me.x, s.y - me.y, s.z - me.z) > 30) c.revive();
        }
      }
      shots.step(dt, (at) => hurt(ctx, 'shot', at, 1, 6, false)); // too far for thorns anyway
      shots.stepPatches(dt, (at) => hurt(ctx, 'shot', at, 1, 3, false));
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
      if (!!engaged !== ctx.state.get('bossFight')) ctx.state.set('bossFight', !!engaged);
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

  private readonly patches: Patch[] = [];
  private readonly patchBases = new Map<CreatureSkin, [Mesh, Mesh]>();

  fire(from: Vec3, to: Vec3, skin: CreatureSkin, patch = false): void {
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
      patch: patch ? { x: to.x, y: to.y - 0.9, z: to.z } : null,
    });
    this.skins.set(this.live[this.live.length - 1]!, skin);
  }

  private readonly skins = new WeakMap<Shot, CreatureSkin>();

  /** Leave a spiky ball (fire, or ice in Frost Bay) on the ground below `at`; it hurts for 3 s. */
  private drop(at: Vec3, skin: CreatureSkin): void {
    // Onto the ground under the aimed spot (you may have been jumping); none if there is no ground.
    const hit = this.ctx.sim.world.castRay(
      new RAPIER.Ray({ x: at.x, y: at.y + 1, z: at.z }, { x: 0, y: -1, z: 0 }),
      9,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      MOVE_FILTER,
    );
    if (!hit) return;
    const ground = { x: at.x, y: at.y + 1 - hit.timeOfImpact, z: at.z };
    let base = this.patchBases.get(skin);
    if (!base) {
      base = patchMeshes(this.ctx, skin);
      this.patchBases.set(skin, base);
    }
    const mesh = base[0].createInstance('patch');
    const spikes = base[1].createInstance('patch-spikes');
    spikes.parent = mesh;
    mesh.isPickable = spikes.isPickable = false;
    mesh.position.set(ground.x, ground.y + 0.45, ground.z);
    mesh.rotation.y = Math.random() * 6;
    this.patches.push({ mesh, spikes, at: ground, life: 3, cool: 0 });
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
      // ★★★: reaching the aimed spot (or hitting you) leaves a patch there.
      const p = s.patch;
      if (p && (done || Math.hypot(p.x - s.x, p.y + 0.9 - s.y, p.z - s.z) < 0.8)) {
        this.drop(p, this.skins.get(s) ?? 'earth');
        s.patch = null;
      }
      if (done) {
        s.mesh.dispose();
        this.live.splice(i, 1);
      }
    }
  }

  /** Patches tick: 1 heart a second while you stand in one. */
  stepPatches(dt: number, onHit: (at: Vec3) => void): void {
    const me = this.ctx.actor.get()?.position();
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const q = this.patches[i]!;
      q.life -= dt;
      q.cool -= dt;
      if (me && q.cool <= 0 && Math.hypot(me.x - q.at.x, me.z - q.at.z) < 0.95 && Math.abs(me.y - q.at.y) < 1) {
        q.cool = 1;
        onHit({ x: q.at.x + 0.01, y: q.at.y, z: q.at.z });
      }
      if (q.life <= 0) {
        q.spikes.dispose();
        q.mesh.dispose();
        this.patches.splice(i, 1);
      }
    }
  }

  render(): void {
    for (const s of this.live) s.mesh.position.set(s.x, s.y, s.z);
    const t = performance.now() / 1000;
    for (const q of this.patches) {
      // Pops up, turns slowly and throbs, shrinks away at the end.
      const k = Math.min(1, q.life * 2, (3 - q.life) * 6 + 0.2) * (1 + Math.sin(t * 9 + q.at.x) * 0.06);
      q.mesh.scaling.setAll(k);
      q.mesh.position.y = q.at.y + 0.45 * k;
      q.mesh.rotation.y += 0.02;
    }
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

/**
 * A ★★★ shooter's leftover: a spiky ball lying on the ground, glowing (fire) or icy (Frost
 * Bay), so it reads as "don't touch". Two merged meshes per skin (core, spikes); patches are
 * instances of both.
 */
function patchMeshes(ctx: GameContext, skin: CreatureSkin): [Mesh, Mesh] {
  const scene = ctx.scene;
  const ice = skin === 'water';
  const core = CreateIcoSphere(`patch-core-${skin}`, { radius: 0.42, subdivisions: 1, flat: true }, scene);
  core.material = glowMat(ctx, ice ? '#0096c7' : '#d00000');
  // Spikes along the 12 corners of an icosahedron, plus 8 between: a sea-mine look.
  const dirs: Vector3[] = [];
  const g = (1 + Math.sqrt(5)) / 2;
  for (const [x, y, z] of [
    [-1, g, 0],
    [1, g, 0],
    [-1, -g, 0],
    [1, -g, 0],
    [0, -1, g],
    [0, 1, g],
    [0, -1, -g],
    [0, 1, -g],
    [g, 0, -1],
    [g, 0, 1],
    [-g, 0, -1],
    [-g, 0, 1],
    [1, 1, 1],
    [-1, 1, 1],
    [1, 1, -1],
    [-1, 1, -1],
    [1, -1, 1],
    [-1, -1, 1],
    [1, -1, -1],
    [-1, -1, -1],
  ] as const)
    dirs.push(new Vector3(x, y, z).normalize());
  const parts = dirs.map((d, i) => {
    const h = i < 12 ? 0.55 : 0.4;
    const m = CreateCylinder('patch-spike', { height: h, diameterTop: 0, diameterBottom: 0.2, tessellation: 4 }, scene);
    // Base on the core's surface, pointing out along d.
    const rot = Quaternion.FromUnitVectorsToRef(Vector3.Up(), d, new Quaternion());
    m.bakeTransformIntoVertices(Matrix.Compose(Vector3.One(), rot, d.scale(0.36 + h / 2)));
    return m;
  });
  const spikes = Mesh.MergeMeshes(parts, true)!;
  spikes.name = `patch-spikes-${skin}`;
  spikes.material = glowMat(ctx, ice ? '#caf0f8' : '#ffba08');
  for (const m of [core, spikes]) {
    m.isPickable = false;
    m.setEnabled(false);
  }
  return [core, spikes];
}
