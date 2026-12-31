import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { Collider } from '@dimforge/rapier3d';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { GameContext, Vec3 } from '../../../engine/index.ts';
import type { Builder } from '../kit.ts';
import { loose, type Mover } from './parts.ts';

/** Movers this far from the player (m) stand still: nobody sees them. */
const AWAKE = 70;

/**
 * Runs a world's moving parts and traps: steps them near the player, hurts the player when one
 * connects, and keeps track of checkpoints.
 */
/** How close to a world's entrance re-arms its flags after a win (m). */
const ENTRY_RADIUS = 10;

/** Hazard sounds, played where they happen (quieter far away). */
const HAZARD_SOUNDS = {
  flag: [
    { wave: 'triangle' as const, from: 784, dur: 0.12, vol: 0.07 },
    { wave: 'triangle' as const, from: 1175, dur: 0.3, vol: 0.07, delay: 0.1 },
    { noise: true, band: 'bandpass' as const, from: 1200, to: 2400, dur: 0.3, vol: 0.03 },
  ],
  flame: [
    { noise: true, band: 'bandpass' as const, from: 500, to: 1600, dur: 0.6, vol: 0.09, attack: 0.05 },
    { noise: true, from: 220, to: 120, dur: 0.6, vol: 0.08 },
  ],
  crackle: [{ noise: true, band: 'bandpass' as const, q: 3, from: 2200, to: 900, dur: 0.5, vol: 0.05 }],
  whistle: [{ wave: 'sine' as const, from: 2400, to: 900, dur: 0.9, vol: 0.025, attack: 0.3 }],
  shatter: [
    { noise: true, band: 'highpass' as const, from: 4000, to: 7000, dur: 0.35, vol: 0.09 },
    { wave: 'triangle' as const, from: 2200, dur: 0.12, vol: 0.04, delay: 0.02 },
    { wave: 'triangle' as const, from: 2900, dur: 0.1, vol: 0.03, delay: 0.08 },
  ],
  boom: [
    { noise: true, from: 700, to: 60, dur: 0.6, vol: 0.16 },
    { wave: 'sine' as const, from: 90, to: 35, dur: 0.5, vol: 0.14 },
  ],
  gust: [{ noise: true, band: 'bandpass' as const, from: 300, to: 1400, dur: 1.8, vol: 0.09, attack: 0.6 }],
};

export class Hazards {
  readonly ctx: GameContext;
  private readonly movers: Mover[] = [];
  private time = 0;
  private readonly flash = new Map<string, StandardMaterial>();
  /** The world being built: traps added now belong to it (they follow its level). */
  world = '';
  private readonly flags: { world: string; at: Vec3; off: () => boolean; reset: () => void }[] = [];
  /** Worlds whose flags are off after a win, until you're back at the entrance. */
  private readonly disarmed = new Set<string>();

  constructor(ctx: GameContext) {
    this.ctx = ctx;
    ctx.sim.addSystem((dt) => {
      this.time += dt;
      const p = this.player();
      for (const m of this.movers) if (!p || near(m.at, p, AWAKE)) m.step(dt, this.time);
    });
    ctx.bus.on('world.restart', ({ world }) => {
      this.disarmed.add(world);
      for (const f of this.flags) if (f.world === world) f.reset();
    });
    ctx.onFrame(() => {
      const p = this.player();
      // Back at a disarmed world's entrance: its flags work again.
      if (p && this.disarmed.size) {
        for (const z of this.ctx.state.get('worldZones') ?? []) {
          if (this.disarmed.has(z.id) && Math.hypot(p.x - z.entry.x, p.z - z.entry.z) < ENTRY_RADIUS) {
            this.disarmed.delete(z.id);
            this.ctx.bus.emit('world.rearm', { world: z.id });
          }
        }
      }
      for (const m of this.movers) if (!p || near(m.at, p, AWAKE)) m.draw?.();
    });
  }

  add<T extends Mover>(m: T): T {
    this.movers.push(m);
    return m;
  }

  /** A world's level, 0..2 (= ★..★★★). */
  level(world: string): number {
    return this.ctx.state.get('worldLevels')?.[world] ?? 0;
  }

  /** Near a checkpoint flag (4 m): aimed traps leave you alone there. */
  calm(p: Vec3): boolean {
    return this.flags.some((f) => !f.off() && Math.hypot(p.x - f.at.x, p.z - f.at.z) < 4 && Math.abs(p.y - f.at.y) < 3);
  }

  player(): Vec3 | null {
    if (this.ctx.state.get('mode') !== 'play') return null;
    return this.ctx.actor.get()?.position() ?? null;
  }

  /** Hurt the player (from `from`, pushing away from it). */
  hurt(from: Vec3, damage: number, force = 8, knockdown = false, kind: 'trap' | 'fire' = 'trap'): void {
    const actor = this.ctx.actor.get();
    if (!actor) return;
    const t = this.ctx.sim.hits.get(actor.id);
    if (!t?.canBeHit()) return;
    const p = actor.position();
    const d = Math.hypot(p.x - from.x, p.z - from.z) || 1;
    t.onHit({ attackerId: kind, dirX: (p.x - from.x) / d, dirZ: (p.z - from.z) / d, force, damage, knockdown });
  }

  /** A glowing (unlit) material, shared by color. */
  glow(hex: string): StandardMaterial {
    let m = this.flash.get(hex);
    if (!m) {
      m = new StandardMaterial(`glow-${hex}`, this.ctx.scene);
      m.disableLighting = true;
      m.emissiveColor = Color3.FromHexString(hex);
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      this.flash.set(hex, m);
    }
    return m;
  }

  // ---- Traps ----

  /** A checkpoint flag: touch it and falls bring you back here. */
  /** A checkpoint flag. `gone3`: not there at ★★★ (checkpoints further apart). */
  checkpoint(b: Builder, at: Vec3, color: string, gone3 = false): void {
    const world = this.world;
    const off = () => gone3 && this.level(world) === 2;
    const pole = gone3
      ? Object.assign(CreateBox('flag-pole', { width: 0.12, height: 2.6, depth: 0.12 }, b.scene), {
          material: b.mat('#eeeeee'),
          isPickable: false,
        })
      : b.box('flag-pole', 0.12, 2.6, 0.12, '#eeeeee');
    pole.position.set(at.x, at.y + 1.3, at.z);
    const base = gone3
      ? Object.assign(CreateBox('flag-base', { width: 0.7, height: 0.2, depth: 0.7 }, b.scene), {
          material: b.mat('#8d99ae'),
          isPickable: false,
        })
      : b.box('flag-base', 0.7, 0.2, 0.7, '#8d99ae', { cast: false });
    base.position.set(at.x, at.y + 0.1, at.z);
    const cloth = CreateBox('flag', { width: 0.04, height: 0.6, depth: 0.9 }, b.scene);
    cloth.material = this.glow('#9aa0a6');
    cloth.position.set(at.x, at.y + 2.25, at.z + 0.5);
    cloth.isPickable = false;
    const lit = this.glow(color);
    const unlit = cloth.material;
    let done = false;
    this.flags.push({
      world,
      at,
      off,
      reset: () => {
        done = false;
        cloth.material = unlit;
      },
    });
    this.add({
      at,
      step: () => {
        const p = this.player();
        if (gone3) {
          const on = !off();
          if (pole.isEnabled(false) !== on) for (const m of [pole, base, cloth]) m.setEnabled(on);
          if (!on) return;
        }
        if (this.disarmed.has(world)) return;
        if (!p || Math.hypot(p.x - at.x, p.z - at.z) > 2.4 || Math.abs(p.y - at.y - 0.9) > 2) return;
        this.ctx.bus.emit('player.checkpoint', { x: at.x, y: at.y + 1.2, z: at.z });
        if (done) return;
        done = true;
        this.ctx.sfx.playAt(at, ...HAZARD_SOUNDS.flag);
        cloth.material = lit;
        this.ctx.hud.toast('🚩 Checkpoint', 1500);
        this.ctx.bus.emit('fx.impact', { x: at.x, y: at.y + 2, z: at.z, power: 0.6 });
      },
      draw: () => {
        cloth.rotation.y = Math.sin(this.time * 3 + at.x) * 0.25;
      },
    });
  }

  /** A fire vent: glows, then a column of fire bursts up (on a beat). */
  vent(b: Builder, at: Vec3, period = 3.2, offset = 0): void {
    // ★★+: each beat is a random length, so you can't just learn the rhythm.
    const world = this.world;
    let clock = offset * period;
    let beat = period;
    const rim = CreateCylinder('vent', { height: 0.3, diameterTop: 1.6, diameterBottom: 2, tessellation: 7 }, b.scene);
    rim.convertToFlatShadedMesh();
    b.finish(rim, '#3b2f2f', { cast: false });
    rim.position.set(at.x, at.y + 0.15, at.z);
    const core = CreateDisc('vent-core', { radius: 0.6, tessellation: 7 }, b.scene);
    core.rotation.x = Math.PI / 2;
    core.position.set(at.x, at.y + 0.31, at.z);
    core.material = this.glow('#ff7b00');
    const fire = CreateCylinder('fire', { height: 1, diameterTop: 0.4, diameterBottom: 1.4, tessellation: 7 }, b.scene);
    fire.material = this.glow('#ffb703');
    fire.isPickable = false;
    fire.setEnabled(false);
    const HEIGHT = 5;
    this.add({
      at,
      step: (dt) => {
        clock += dt;
        if (clock >= beat) {
          clock -= beat;
          beat = this.level(world) > 0 ? period * (0.55 + Math.random() * 0.8) : period;
        }
        const u = clock / beat;
        const burning = u > 0.6;
        if (!burning) return;
        if ((clock - dt) / beat <= 0.6) this.ctx.sfx.playAt(at, ...HAZARD_SOUNDS.flame);
        const p = this.player();
        if (p && Math.hypot(p.x - at.x, p.z - at.z) < 1.1 && p.y > at.y - 0.5 && p.y < at.y + HEIGHT)
          this.hurt({ x: at.x + 0.01, y: at.y, z: at.z }, 1, 6, true, 'fire');
      },
      draw: () => {
        const u = clock / beat;
        const burning = u > 0.6;
        const warn = u > 0.35 && !burning;
        core.scaling.setAll(warn ? 1 + Math.sin(this.time * 30) * 0.15 : 1);
        fire.setEnabled(burning);
        if (burning) {
          const k = Math.min(1, (u - 0.6) * 12) * (1 - Math.max(0, (u - 0.93) * 14));
          const h = HEIGHT * Math.max(0.05, k);
          fire.scaling.set(1 + Math.sin(this.time * 40) * 0.08, h, 1 + Math.cos(this.time * 37) * 0.08);
          fire.position.set(at.x, at.y + 0.3 + h / 2, at.z);
        }
      },
    });
  }

  /**
   * Icicles fall where you stand inside this circle: a shadow first, then the ice.
   * ★★: more often, plus one near you; ★★★: often, 3 in a spread, less warning.
   */
  icicles(b: Builder, center: Vec3, radius: number, every = 2.4): void {
    const world = this.world;
    const base = CreateCylinder(
      'icicle',
      { height: 1.6, diameterTop: 0.5, diameterBottom: 0, tessellation: 5 },
      b.scene,
    );
    base.convertToFlatShadedMesh();
    base.material = b.mat('#caf0f8');
    base.isPickable = false;
    base.setEnabled(false);
    const markBase = CreateDisc('icicle-mark', { radius: 0.9, tessellation: 12 }, b.scene);
    markBase.rotation.x = Math.PI / 2;
    markBase.material = this.glow('#1d3557');
    markBase.visibility = 0.5;
    markBase.isPickable = false;
    markBase.setEnabled(false);
    // Up to three at once (only the first exists until a higher level needs more).
    const drops = [0, 1, 2].map((i) => ({
      ice: i ? base.clone(`icicle-${i}`) : base,
      mark: i ? markBase.clone(`icicle-mark-${i}`) : markBase,
      spot: { x: 0, y: 0, z: 0 },
      on: false,
    }));
    let wait = every;
    let falling = -1;
    let fall = 1.1;
    this.add({
      at: center,
      step: (dt) => {
        if (falling >= 0) {
          falling += dt;
          if (falling >= fall) {
            falling = -1;
            const p = this.player();
            for (const d of drops) {
              if (!d.on) continue;
              d.on = false;
              const { spot } = d;
              if (p && Math.hypot(p.x - spot.x, p.z - spot.z) < 1.1 && Math.abs(p.y - spot.y - 0.9) < 1.6)
                this.hurt(spot, 1, 5, true);
              this.ctx.bus.emit('fx.impact', { x: spot.x, y: spot.y + 0.3, z: spot.z, power: 0.8 });
              this.ctx.sfx.playAt(spot, ...HAZARD_SOUNDS.shatter);
            }
          }
          return;
        }
        const lvl = this.level(world);
        wait -= dt;
        if (wait > 0) return;
        wait = every / [1, 1.5, 2.2][lvl]!;
        const p = this.player();
        if (!p || Math.hypot(p.x - center.x, p.z - center.z) > radius || Math.abs(p.y - center.y) > 4) return;
        if (lvl > 0 && this.calm(p)) return;
        fall = [1.1, 1.0, 0.85][lvl]!;
        const count = [1, 2, 3][lvl]!;
        drops.forEach((d, i) => {
          d.on = i < count;
          const a = Math.random() * Math.PI * 2;
          const r = i ? 1.4 + Math.random() * 0.8 : 0;
          Object.assign(d.spot, { x: p.x + Math.cos(a) * r, y: center.y, z: p.z + Math.sin(a) * r });
        });
        falling = 0;
        this.ctx.sfx.playAt(p, ...HAZARD_SOUNDS.whistle);
      },
      draw: () => {
        for (const d of drops) {
          const on = d.on && falling >= 0;
          d.mark.setEnabled(on);
          d.ice.setEnabled(on && falling > fall * 0.55);
          if (!on) continue;
          const { spot } = d;
          d.mark.position.set(spot.x, spot.y + 0.06, spot.z);
          d.mark.scaling.setAll(0.4 + (falling / fall) * 0.6);
          const k = Math.max(0, (falling - fall * 0.55) / (fall * 0.45));
          d.ice.position.set(spot.x, spot.y + 0.8 + (1 - k) * 9, spot.z);
        }
      },
    });
  }

  /** A boulder that rolls down `path` again and again (every `period` s). */
  boulder(b: Builder, path: Vec3[], radius: number, period: number, offset = 0): void {
    const ball = CreateIcoSphere('boulder', { radius, subdivisions: 1 }, b.scene);
    ball.convertToFlatShadedMesh();
    loose(b, ball, '#8d6e63');
    const lens: number[] = [];
    let total = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const c = path[i]!;
      const l = Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z);
      lens.push(l);
      total += l;
    }
    const pos = { ...path[0]! };
    const ROLL = period * 0.7; // rolling part of the cycle; the rest it waits at the top
    const at = path[Math.floor(path.length / 2)]!;
    this.add({
      at,
      step: (_dt, time) => {
        const u = ((time + offset) % period) / ROLL;
        if (u > 1) {
          Object.assign(pos, path[0]!);
          return;
        }
        let d = u * total;
        let i = 0;
        while (i < lens.length - 1 && d > lens[i]!) d -= lens[i++]!;
        const a = path[i]!;
        const c = path[i + 1]!;
        const k = Math.min(1, d / lens[i]!);
        pos.x = a.x + (c.x - a.x) * k;
        pos.y = a.y + (c.y - a.y) * k + radius;
        pos.z = a.z + (c.z - a.z) * k;
        const p = this.player();
        if (p && Math.hypot(p.x - pos.x, p.z - pos.z) < radius + 0.4 && Math.abs(p.y - pos.y) < radius + 0.9)
          this.hurt(pos, 1, 12, true);
      },
      draw: () => {
        ball.position.set(pos.x, pos.y, pos.z);
        ball.rotation.x = this.time * 4;
      },
    });
  }

  /**
   * ★★+: boulders roll at you from a random side while you're inside this circle (a rumble and
   * dust 1 s before). ★★★: two at a time, mixed sizes, bouncing.
   */
  rollers(b: Builder, center: Vec3, radius: number): void {
    const world = this.world;
    const balls = [0, 1].map((i) => {
      const m = CreateIcoSphere(`roller-${i}`, { radius: 1, subdivisions: 1 }, b.scene);
      m.convertToFlatShadedMesh();
      m.material = b.mat('#8d6e63');
      m.isPickable = false;
      m.setEnabled(false);
      return { m, x: 0, y: 0, z: 0, vx: 0, vz: 0, r: 1, warn: 0, left: 0 };
    });
    let wait = 3;
    const SPEED = 9;
    this.add({
      at: center,
      step: (dt) => {
        const lvl = this.level(world);
        const p = this.player();
        for (const o of balls) {
          if (o.warn > 0) {
            o.warn -= dt;
            if (o.warn <= 0) o.left = 30;
            continue;
          }
          if (o.left <= 0) continue;
          o.left -= SPEED * dt;
          o.x += o.vx * dt;
          o.z += o.vz * dt;
          if (p && Math.hypot(p.x - o.x, p.z - o.z) < o.r + 0.4 && Math.abs(p.y - (o.y + o.r)) < o.r + 0.9)
            this.hurt({ x: o.x, y: o.y, z: o.z }, 1, 12, true);
        }
        if (lvl < 1 || !p) return;
        if (Math.hypot(p.x - center.x, p.z - center.z) > radius || Math.abs(p.y - center.y) > 3) return;
        wait -= dt;
        if (wait > 0 || this.calm(p)) return;
        wait = lvl === 2 ? 2.6 : 3.6;
        const n = lvl === 2 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const o = balls[i]!;
          if (o.warn > 0 || o.left > 0) continue;
          const a = Math.random() * Math.PI * 2;
          o.r = lvl === 2 ? 0.8 + Math.random() * 0.9 : 1.2;
          o.x = p.x + Math.cos(a) * 14;
          o.z = p.z + Math.sin(a) * 14;
          o.y = center.y;
          o.vx = (-Math.cos(a) * SPEED) / (1 + o.r * 0.15);
          o.vz = (-Math.sin(a) * SPEED) / (1 + o.r * 0.15);
          o.warn = 1;
          this.ctx.sfx.play({ from: 90, to: 50, dur: 0.9, vol: 0.12, noise: true });
          this.ctx.bus.emit('fx.impact', { x: o.x, y: o.y + 0.5, z: o.z, power: 1.2 });
        }
      },
      draw: () => {
        const bounce = this.level(world) === 2;
        for (const o of balls) {
          const on = o.left > 0;
          o.m.setEnabled(on);
          if (!on) continue;
          const hop = bounce ? Math.abs(Math.sin(o.left * 0.35)) * 0.8 : 0;
          o.m.scaling.setAll(o.r);
          o.m.position.set(o.x, o.y + o.r + hop, o.z);
          o.m.rotation.x += 0.15;
        }
      },
    });
  }

  /**
   * ★★+: the ground cracks under you (glowing, 0.8 s) and fire bursts up there while you're inside
   * this circle. ★★★: more often, and lava bombs arc in from the crater (a shadow marks the spot).
   */
  eruptions(b: Builder, center: Vec3, radius: number, crater: Vec3): void {
    const world = this.world;
    const crack = CreateDisc('erupt-crack', { radius: 1, tessellation: 7 }, b.scene);
    crack.rotation.x = Math.PI / 2;
    crack.material = this.glow('#ff7b00');
    crack.isPickable = false;
    crack.setEnabled(false);
    const jet = CreateCylinder(
      'erupt-jet',
      { height: 1, diameterTop: 0.4, diameterBottom: 1.6, tessellation: 7 },
      b.scene,
    );
    jet.material = this.glow('#ffb703');
    jet.isPickable = false;
    jet.setEnabled(false);
    const bomb = CreateIcoSphere('erupt-bomb', { radius: 0.45, subdivisions: 1 }, b.scene);
    bomb.material = this.glow('#ff5400');
    bomb.isPickable = false;
    bomb.setEnabled(false);
    const shadow = CreateDisc('erupt-shadow', { radius: 1, tessellation: 12 }, b.scene);
    shadow.rotation.x = Math.PI / 2;
    shadow.material = this.glow('#3b0d0d');
    shadow.visibility = 0.5;
    shadow.isPickable = false;
    shadow.setEnabled(false);
    const WARN = 0.8;
    const BURN = 0.7;
    const FLY = 1.3;
    let wait = 2.5;
    let t = -1; // jet timer: < WARN cracking, then burning
    let bt = -1; // bomb timer
    const spot = { x: 0, y: 0, z: 0 };
    const land = { x: 0, y: 0, z: 0 };
    this.add({
      at: center,
      step: (dt) => {
        const p = this.player();
        if (t >= 0) {
          t += dt;
          if (t > WARN && t - dt <= WARN) this.ctx.sfx.playAt(spot, ...HAZARD_SOUNDS.flame);
          if (t > WARN && t < WARN + BURN && p)
            if (Math.hypot(p.x - spot.x, p.z - spot.z) < 1.1 && p.y > spot.y - 0.5 && p.y < spot.y + 4)
              this.hurt({ x: spot.x + 0.01, y: spot.y, z: spot.z }, 1, 6, true, 'fire');
          if (t > WARN + BURN) t = -1;
        }
        if (bt >= 0) {
          bt += dt;
          if (bt >= FLY) {
            bt = -1;
            if (p && Math.hypot(p.x - land.x, p.z - land.z) < 1.3 && Math.abs(p.y - land.y - 0.9) < 1.6)
              this.hurt(land, 1, 8, true, 'fire');
            this.ctx.bus.emit('fx.impact', { x: land.x, y: land.y + 0.3, z: land.z, power: 1.2 });
            this.ctx.sfx.playAt(land, ...HAZARD_SOUNDS.boom);
          }
        }
        const lvl = this.level(world);
        if (lvl < 1 || !p) return;
        if (Math.hypot(p.x - center.x, p.z - center.z) > radius || Math.abs(p.y - center.y) > 30) return;
        wait -= dt;
        if (wait > 0 || this.calm(p)) return;
        wait = lvl === 2 ? 2 : 3.2;
        if (lvl === 2 && bt < 0 && Math.random() < 0.5) {
          Object.assign(land, { x: p.x, y: p.y - 0.9, z: p.z });
          bt = 0;
          this.ctx.sfx.playAt(crater, ...HAZARD_SOUNDS.boom);
        } else if (t < 0) {
          Object.assign(spot, { x: p.x, y: p.y - 0.9, z: p.z });
          t = 0;
          this.ctx.sfx.playAt(spot, ...HAZARD_SOUNDS.crackle);
        }
      },
      draw: () => {
        crack.setEnabled(t >= 0 && t < WARN);
        jet.setEnabled(t >= WARN);
        if (t >= 0 && t < WARN) {
          crack.position.set(spot.x, spot.y + 0.07, spot.z);
          crack.scaling.setAll(0.4 + (t / WARN) * 0.8 + Math.sin(t * 40) * 0.05);
        } else if (t >= WARN) {
          const k = Math.min(1, (t - WARN) * 10) * (1 - Math.max(0, (t - WARN - BURN * 0.7) / (BURN * 0.3)));
          const h = 4 * Math.max(0.05, k);
          jet.scaling.set(1, h, 1);
          jet.position.set(spot.x, spot.y + h / 2, spot.z);
        }
        bomb.setEnabled(bt >= 0);
        shadow.setEnabled(bt >= 0);
        if (bt >= 0) {
          const u = bt / FLY;
          bomb.position.set(
            crater.x + (land.x - crater.x) * u,
            crater.y + (land.y - crater.y) * u + Math.sin(u * Math.PI) * 9,
            crater.z + (land.z - crater.z) * u,
          );
          shadow.position.set(land.x, land.y + 0.07, land.z);
          shadow.scaling.setAll(0.4 + u * 0.8);
        }
      },
    });
  }

  /**
   * ★★+: gusts from a random side while you're inside this circle (streaks show the way 1 s
   * before). ★★★: stronger, longer, and they turn halfway through.
   */
  gusts(b: Builder, center: Vec3, radius: number): void {
    const world = this.world;
    const mat = this.glow('#ffffff');
    const streaks = Array.from({ length: 6 }, (_, i) => {
      const m = CreateBox(`gust-${i}`, { width: 0.05, height: 0.05, depth: 2.4 }, b.scene);
      m.material = mat;
      m.visibility = 0.6;
      m.isPickable = false;
      m.setEnabled(false);
      return m;
    });
    let wait = 4;
    let t = -1;
    let dir = 0;
    const TELL = 1;
    this.add({
      at: center,
      step: (dt) => {
        const lvl = this.level(world);
        const p = this.player();
        const blow = lvl === 2 ? 2.2 : 1.4;
        if (t >= 0) {
          t += dt;
          if (lvl === 2 && t > TELL + blow / 2 && t - dt <= TELL + blow / 2)
            dir += (Math.random() < 0.5 ? 1 : -1) * 1.6;
          if (t > TELL && p) {
            const f = (lvl === 2 ? 20 : 14) * dt;
            this.ctx.bus.emit('player.impulse', { x: Math.sin(dir) * f, y: 0, z: Math.cos(dir) * f });
            if (lvl === 2) this.ctx.bus.emit('player.tire', { amount: dt * 0.3 });
          }
          if (t > TELL + blow) t = -1;
          return;
        }
        if (lvl < 1 || !p) return;
        if (Math.hypot(p.x - center.x, p.z - center.z) > radius || Math.abs(p.y - center.y) > 25) return;
        wait -= dt;
        if (wait > 0 || this.calm(p)) return;
        wait = lvl === 2 ? 3 + Math.random() * 2 : 4 + Math.random() * 3;
        dir = Math.random() * Math.PI * 2;
        t = 0;
        this.ctx.sfx.play(...HAZARD_SOUNDS.gust);
      },
      draw: () => {
        const p = this.player();
        const on = t >= 0 && !!p;
        streaks.forEach((m, i) => {
          m.setEnabled(on);
          if (!on || !p) return;
          const u = ((t * (t > TELL ? 1.6 : 0.8) + i / streaks.length) % 1) * 2 - 1;
          const side = (i - 2.5) * 0.9;
          m.rotation.y = dir;
          m.position.set(
            p.x + Math.sin(dir) * u * 5 + Math.cos(dir) * side,
            p.y + 0.4 + (i % 3) * 0.5,
            p.z + Math.cos(dir) * u * 5 - Math.sin(dir) * side,
          );
        });
      },
    });
  }

  /**
   * Parts that exist only at some levels (rockfalls, extra stones, a missing bridge): meshes
   * and colliders switch on and off with the world's level. Meshes must not be merged.
   */
  levelOnly(at: Vec3, when: (level: number) => boolean, meshes: Mesh[], colliders: Collider[]): void {
    const world = this.world;
    let shown: boolean | null = null;
    const sync = () => {
      const on = when(this.level(world));
      if (on === shown) return;
      shown = on;
      for (const m of meshes) m.setEnabled(on);
      for (const c of colliders) c.setEnabled(on);
    };
    sync();
    this.ctx.state.watch('worldLevels', sync);
    this.add({ at, step: () => {} });
  }

  /**
   * ★★+: thin ice on the frozen lake. Stand on a patch and it cracks; 1 s later it breaks and
   * you drop into the cold water (back to the last flag). It freezes over again after 4 s.
   * Each spot has the level it appears at (1 = ★★, 2 = ★★★).
   */
  thinIce(b: Builder, spots: { at: Vec3; from: number }[]): void {
    const world = this.world;
    const ice = this.glow('#e0fbfc');
    const cracked = this.glow('#90a8c3');
    const water = this.glow('#1d3557');
    for (const { at, from } of spots) {
      const disc = CreateDisc('thin-ice', { radius: 1.4, tessellation: 9 }, b.scene);
      disc.rotation.x = Math.PI / 2;
      disc.rotation.y = Math.random() * 3;
      disc.position.set(at.x, at.y + 0.03, at.z);
      disc.material = ice;
      disc.isPickable = false;
      const lines = [0, 1, 2].map((i) => {
        const l = CreateBox('ice-crack', { width: 2.2 - i * 0.5, height: 0.06, depth: 0.02 }, b.scene);
        l.parent = disc;
        l.rotation.z = i * 1.1;
        l.position.z = -0.01;
        l.material = cracked;
        l.isPickable = false;
        return l;
      });
      let stood = 0;
      let gone = 0;
      this.add({
        at,
        step: (dt) => {
          const on = this.level(world) >= from;
          disc.setEnabled(on);
          if (!on) return;
          if (gone > 0) {
            gone -= dt;
            disc.material = gone > 0 ? water : ice;
            return;
          }
          const p = this.player();
          const standing = !!p && Math.hypot(p.x - at.x, p.z - at.z) < 1.3 && Math.abs(p.y - at.y) < 0.5;
          if (standing) {
            if (stood === 0) this.ctx.sfx.play({ from: 1800, to: 900, dur: 0.12, vol: 0.06, noise: true });
            stood += dt;
          } else stood = Math.max(0, stood - dt * 0.5);
          disc.material = stood > 0 ? cracked : ice;
          if (stood > 1) {
            stood = 0;
            gone = 4;
            disc.material = water;
            this.ctx.sfx.play({ from: 500, to: 80, dur: 0.5, vol: 0.14, noise: true });
            this.ctx.bus.emit('fx.impact', { x: at.x, y: at.y + 0.2, z: at.z, power: 1.2 });
            if (standing) {
              this.ctx.bus.emit('player.plunge');
              this.ctx.hud.toast('🧊 The thin ice broke!', 1500);
            }
          }
        },
        draw: () => {
          const s = stood > 0 ? Math.sin(performance.now() / 30) * 0.04 : 0;
          disc.position.x = at.x + s;
          for (const l of lines) l.setEnabled(stood > 0.3 || gone > 0);
        },
      });
    }
  }

  /** Wind blowing through a box: pushes you along `dir` (m/s² while inside). */
  wind(b: Builder, center: Vec3, half: Vec3, dir: Vec3, strength: number): void {
    const streaks: Mesh[] = [];
    const mat = this.glow('#ffffff');
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const ux = dir.x / len;
    const uy = dir.y / len;
    const uz = dir.z / len;
    for (let i = 0; i < 7; i++) {
      const s = CreateBox('wind', { width: 0.05, height: 0.05, depth: 2.2 }, b.scene);
      s.material = mat;
      s.visibility = 0.55;
      s.isPickable = false;
      s.rotation.y = Math.atan2(ux, uz);
      streaks.push(s);
    }
    const seeds = streaks.map((_, i) => [Math.sin(i * 12.9) * 0.5 + 0.5, Math.sin(i * 78.2) * 0.5 + 0.5, i / 7]);
    this.add({
      at: center,
      step: (dt) => {
        const p = this.player();
        if (!p) return;
        if (Math.abs(p.x - center.x) > half.x || Math.abs(p.y - center.y) > half.y || Math.abs(p.z - center.z) > half.z)
          return;
        this.ctx.bus.emit('player.impulse', { x: ux * strength * dt, y: uy * strength * dt, z: uz * strength * dt });
      },
      draw: () => {
        streaks.forEach((s, i) => {
          const [a, c, ph] = seeds[i]!;
          const t = (this.time * 0.6 + ph!) % 1;
          // Spread across the box, travelling along the wind.
          const ox = (a! - 0.5) * 2 * half.x;
          const oy = (c! - 0.5) * 2 * half.y;
          const oz = (c! - 0.5) * 2 * half.z;
          const along = (t - 0.5) * 2;
          s.position.set(center.x + (ux ? along * half.x : ox), center.y + oy, center.z + (uz ? along * half.z : oz));
        });
      },
    });
  }
}

function near(a: Vec3, b: Vec3, r: number): boolean {
  return Math.abs(a.x - b.x) < r && Math.abs(a.z - b.z) < r && Math.abs(a.y - b.y) < r;
}
