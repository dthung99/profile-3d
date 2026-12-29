import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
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
export class Hazards {
  readonly ctx: GameContext;
  private readonly movers: Mover[] = [];
  private time = 0;
  private readonly flash = new Map<string, StandardMaterial>();

  constructor(ctx: GameContext) {
    this.ctx = ctx;
    ctx.sim.addSystem((dt) => {
      this.time += dt;
      const p = this.player();
      for (const m of this.movers) if (!p || near(m.at, p, AWAKE)) m.step(dt, this.time);
    });
    ctx.onFrame(() => {
      const p = this.player();
      for (const m of this.movers) if (!p || near(m.at, p, AWAKE)) m.draw?.();
    });
  }

  add<T extends Mover>(m: T): T {
    this.movers.push(m);
    return m;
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
  checkpoint(b: Builder, at: Vec3, color: string): void {
    const pole = b.box('flag-pole', 0.12, 2.6, 0.12, '#eeeeee');
    pole.position.set(at.x, at.y + 1.3, at.z);
    const base = b.box('flag-base', 0.7, 0.2, 0.7, '#8d99ae', { cast: false });
    base.position.set(at.x, at.y + 0.1, at.z);
    const cloth = CreateBox('flag', { width: 0.04, height: 0.6, depth: 0.9 }, b.scene);
    cloth.material = this.glow('#9aa0a6');
    cloth.position.set(at.x, at.y + 2.25, at.z + 0.5);
    cloth.isPickable = false;
    const lit = this.glow(color);
    let done = false;
    this.add({
      at,
      step: () => {
        const p = this.player();
        if (!p || Math.hypot(p.x - at.x, p.z - at.z) > 2.4 || Math.abs(p.y - at.y - 0.9) > 2) return;
        this.ctx.bus.emit('player.checkpoint', { x: at.x, y: at.y + 1.2, z: at.z });
        if (done) return;
        done = true;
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
      step: (_dt, time) => {
        const u = (time / period + offset) % 1;
        const burning = u > 0.6;
        if (!burning) return;
        const p = this.player();
        if (p && Math.hypot(p.x - at.x, p.z - at.z) < 1.1 && p.y > at.y - 0.5 && p.y < at.y + HEIGHT)
          this.hurt({ x: at.x + 0.01, y: at.y, z: at.z }, 1, 6, true, 'fire');
      },
      draw: () => {
        const u = (this.time / period + offset) % 1;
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

  /** Icicles fall where you stand inside this circle: a shadow first, then the ice. */
  icicles(b: Builder, center: Vec3, radius: number, every = 2.4): void {
    const ice = CreateCylinder(
      'icicle',
      { height: 1.6, diameterTop: 0.5, diameterBottom: 0, tessellation: 5 },
      b.scene,
    );
    ice.convertToFlatShadedMesh();
    ice.material = b.mat('#caf0f8');
    ice.isPickable = false;
    ice.setEnabled(false);
    const mark = CreateDisc('icicle-mark', { radius: 0.9, tessellation: 12 }, b.scene);
    mark.rotation.x = Math.PI / 2;
    mark.material = this.glow('#1d3557');
    mark.visibility = 0.5;
    mark.isPickable = false;
    mark.setEnabled(false);
    let wait = every;
    let falling = -1;
    const spot = { x: 0, y: 0, z: 0 };
    const FALL = 1.1;
    this.add({
      at: center,
      step: (dt) => {
        if (falling >= 0) {
          falling += dt;
          if (falling >= FALL) {
            falling = -1;
            const p = this.player();
            if (p && Math.hypot(p.x - spot.x, p.z - spot.z) < 1.1 && Math.abs(p.y - spot.y - 0.9) < 1.6)
              this.hurt(spot, 1, 5, true);
            this.ctx.bus.emit('fx.impact', { x: spot.x, y: spot.y + 0.3, z: spot.z, power: 0.8 });
          }
          return;
        }
        wait -= dt;
        if (wait > 0) return;
        wait = every;
        const p = this.player();
        if (!p || Math.hypot(p.x - center.x, p.z - center.z) > radius || Math.abs(p.y - center.y) > 4) return;
        Object.assign(spot, { x: p.x, y: center.y, z: p.z });
        falling = 0;
      },
      draw: () => {
        const on = falling >= 0;
        mark.setEnabled(on);
        ice.setEnabled(on && falling > FALL * 0.55);
        if (!on) return;
        mark.position.set(spot.x, spot.y + 0.06, spot.z);
        mark.scaling.setAll(0.4 + (falling / FALL) * 0.6);
        const k = Math.max(0, (falling - FALL * 0.55) / (FALL * 0.45));
        ice.position.set(spot.x, spot.y + 0.8 + (1 - k) * 9, spot.z);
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
