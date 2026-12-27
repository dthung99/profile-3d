import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { GameContext, HitInfo, Hittable, Vec3 } from '../../engine/index.ts';
import '../../contracts/game.ts';
import type { Smashable } from './kit.ts';

/** Seconds before a smashed thing grows back (only once you're not next to it). */
const RESPAWN = 60;
const RESPAWN_CLEAR = 6;
const DEBRIS_LIFE = 1.1;

/**
 * Trees, lamps, cars, bushes, furniture… everything built as `Builder.smashable` can be hit
 * and broken: it bursts into colored chunks, drops a coin and comes back a minute later.
 */
export function smashableScenery(ctx: GameContext, all: Smashable[]): void {
  const debris = new DebrisPool(ctx);
  const targets = all.map((s) => new SceneryTarget(s));
  for (const t of targets) ctx.sim.hits.add(t);

  let clock = 0;
  ctx.sim.addSystem((dt) => {
    clock += dt;
    const me = ctx.actor.get()?.position();
    for (const t of targets) {
      if (t.brokeBy) {
        const s = t.s;
        debris.burst(s, t.brokeBy);
        if (s.coins) ctx.bus.emit('loot.drop', { x: s.x, y: s.y, z: s.z, coins: s.coins });
        t.brokeBy = null;
        t.backAt = clock + RESPAWN;
      }
      if (t.broken && clock >= t.backAt) {
        const far = !me || Math.hypot(me.x - t.s.x, me.z - t.s.z) > t.s.radius + RESPAWN_CLEAR;
        if (far) t.restore();
      }
    }
  });
  ctx.onFrame((_a, dt) => debris.update(dt));
}

class SceneryTarget implements Hittable {
  readonly id: string;
  readonly radius: number;
  readonly halfHeight: number;
  readonly s: Smashable;
  broken = false;
  backAt = 0;
  /** Set when it breaks; the system bursts it next step. */
  brokeBy: HitInfo | null = null;
  private hp: number;
  private readonly center: Vec3;

  constructor(s: Smashable) {
    this.s = s;
    this.id = `scenery-${s.id}`;
    this.radius = s.radius;
    this.halfHeight = s.halfHeight;
    this.hp = s.hp;
    this.center = { x: s.x, y: s.y, z: s.z };
  }

  position(): Vec3 {
    return this.center;
  }

  canBeHit(): boolean {
    return !this.broken;
  }

  onHit(hit: HitInfo): void {
    if (this.broken) return;
    this.hp -= Math.max(1, hit.damage);
    if (this.hp > 0) return;
    this.broken = true;
    this.brokeBy = hit;
    this.show(false);
  }

  restore(): void {
    this.broken = false;
    this.hp = this.s.hp;
    this.show(true);
  }

  private show(on: boolean): void {
    // Meshes by visibility (some, like rack LEDs, blink with setEnabled), models by enabling.
    for (const n of this.s.nodes) {
      if (n instanceof AbstractMesh) n.isVisible = on;
      else n.setEnabled(on);
    }
    for (const c of this.s.colliders) c.setEnabled(on);
    for (const r of this.s.ranges) setRange(r.mesh, r.start, r.count, on);
  }
}

/** Original positions of merged meshes, kept the first time one of their ranges is hidden. */
const originals = new WeakMap<Mesh, Float32Array>();

/** Hide (collapse to a point) or restore a range of vertices in a merged mesh. */
function setRange(mesh: Mesh, start: number, count: number, on: boolean): void {
  let orig = originals.get(mesh);
  if (!orig) {
    const data = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!data) return;
    orig = Float32Array.from(data);
    originals.set(mesh, orig);
    mesh.setVerticesData(VertexBuffer.PositionKind, Float32Array.from(orig), true); // updatable from now on
  }
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind) as Float32Array;
  const a = start * 3;
  const b = (start + count) * 3;
  if (on) pos.set(orig.subarray(a, b), a);
  else for (let i = a; i < b; i += 3) pos.set(orig.subarray(a, a + 3), i); // all on one point: invisible
  mesh.updateVerticesData(VertexBuffer.PositionKind, pos, false, false);
}

interface Chunk {
  mesh: Mesh;
  v: Vector3;
  spin: Vector3;
  t: number;
  size: number;
  floor: number;
}

/** Colored chunks that fly out, bounce and shrink away. Pooled per color. */
class DebrisPool {
  private readonly ctx: GameContext;
  private readonly live: Chunk[] = [];
  private readonly free = new Map<string, Mesh[]>();
  private readonly mats = new Map<string, StandardMaterial>();
  private readonly color = new WeakMap<Mesh, string>();

  constructor(ctx: GameContext) {
    this.ctx = ctx;
  }

  burst(s: Smashable, hit: HitInfo): void {
    const n = Math.round(Math.min(14, 6 + s.radius * 4 + s.halfHeight * 2));
    const floor = s.y - s.halfHeight;
    for (let i = 0; i < n; i++) {
      const hex = s.colors[i % s.colors.length]!;
      const mesh = this.take(hex);
      const size = 0.12 + Math.random() * Math.min(0.35, s.radius * 0.3);
      mesh.scaling.setAll(size);
      mesh.position.set(
        s.x + (Math.random() - 0.5) * s.radius,
        floor + Math.random() * s.halfHeight * 2,
        s.z + (Math.random() - 0.5) * s.radius,
      );
      const push = 2 + Math.random() * 3;
      this.live.push({
        mesh,
        v: new Vector3(
          hit.dirX * push + (Math.random() - 0.5) * 4,
          2 + Math.random() * 4,
          hit.dirZ * push + (Math.random() - 0.5) * 4,
        ),
        spin: new Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
        t: 0,
        size,
        floor,
      });
    }
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const c = this.live[i]!;
      c.t += dt;
      c.v.y -= 20 * dt;
      c.mesh.position.addInPlace(c.v.scale(dt));
      if (c.mesh.position.y < c.floor + c.size / 2) {
        c.mesh.position.y = c.floor + c.size / 2;
        c.v.y = Math.abs(c.v.y) * 0.3;
        c.v.x *= 0.6;
        c.v.z *= 0.6;
      }
      c.mesh.rotation.addInPlace(c.spin.scale(dt));
      const k = c.t < DEBRIS_LIFE * 0.6 ? 1 : Math.max(0, 1 - (c.t - DEBRIS_LIFE * 0.6) / (DEBRIS_LIFE * 0.4));
      c.mesh.scaling.setAll(c.size * k);
      if (c.t >= DEBRIS_LIFE) {
        c.mesh.setEnabled(false);
        this.free.get(this.color.get(c.mesh)!)!.push(c.mesh);
        this.live.splice(i, 1);
      }
    }
  }

  private take(hex: string): Mesh {
    let pool = this.free.get(hex);
    if (!pool) this.free.set(hex, (pool = []));
    const m = pool.pop() ?? this.make(hex);
    m.setEnabled(true);
    return m;
  }

  private make(hex: string): Mesh {
    let mat = this.mats.get(hex);
    if (!mat) {
      mat = new StandardMaterial(`debris-${hex}`, this.ctx.scene);
      mat.diffuseColor = Color3.FromHexString(hex);
      mat.specularColor = Color3.Black();
      this.mats.set(hex, mat);
    }
    const m = CreateBox('debris', { size: 1 }, this.ctx.scene);
    m.material = mat;
    m.isPickable = false;
    this.color.set(m, hex);
    return m;
  }
}
