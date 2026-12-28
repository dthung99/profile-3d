import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { GameContext, HitInfo, Hittable, Vec3 } from '../../engine/index.ts';
import '../../contracts/game.ts';
import { freezeTree, type Smashable } from './kit.ts';

/** Seconds before a smashed thing grows back (only once you're not next to it). */
const RESPAWN = 60;
const RESPAWN_CLEAR = 6;
const DEBRIS_LIFE = 1.1;
/** A hit that doesn't break it makes it rock (like the crates and barrels). */
const WOBBLE_TIME = 0.35;
const WOBBLE_ANGLE = 0.12;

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
  const wobbling = new Set<SceneryTarget>();
  for (const t of targets) t.onWobble = () => wobbling.add(t);
  ctx.onFrame((_a, dt) => {
    debris.update(dt);
    for (const t of wobbling) if (!t.wobbleStep(dt)) wobbling.delete(t);
    flushMeshes();
  });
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
  private wobble = 0;
  private wobbleX = 0;
  private wobbleZ = 0;
  /** Frozen (static) models unfrozen while they rock; frozen again once still. */
  private readonly thawed = new Set<TransformNode>();
  /** Set by the manager: starts the per-frame rocking. */
  onWobble: () => void = () => {};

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
    if (this.hp > 0) {
      const len = Math.hypot(hit.dirX, hit.dirZ) || 1;
      this.wobble = WOBBLE_TIME;
      this.wobbleX = hit.dirX / len;
      this.wobbleZ = hit.dirZ / len;
      this.onWobble();
      return;
    }
    this.wobble = 0;
    this.tilt(0);
    this.broken = true;
    this.brokeBy = hit;
    this.show(false);
  }

  restore(): void {
    this.broken = false;
    this.hp = this.s.hp;
    this.show(true);
  }

  /** Rock back and forth, fading out. False once still. */
  wobbleStep(dt: number): boolean {
    if (this.broken) return false;
    this.wobble = Math.max(0, this.wobble - dt);
    const k = this.wobble / WOBBLE_TIME;
    this.tilt(Math.sin((1 - k) * Math.PI * 3) * k * WOBBLE_ANGLE);
    return this.wobble > 0;
  }

  /** Lean away from the hit by `angle` (radians), pivoting at its base. */
  private tilt(angle: number): void {
    const s = this.s;
    // Lean axis: horizontal, perpendicular to the hit direction.
    const ax = this.wobbleZ;
    const az = -this.wobbleX;
    for (const n of s.nodes) {
      if (n instanceof AbstractMesh) continue; // small loose parts (LEDs): leave them
      if (angle && n.isWorldMatrixFrozen && !this.thawed.has(n)) {
        freezeTree(n, false);
        this.thawed.add(n);
      }
      const yaw = n.rotation.y;
      const c = Math.cos(-yaw);
      const sn = Math.sin(-yaw);
      // The hit axis in the model's own (yawed) frame.
      n.rotation.x = (ax * c - az * sn) * angle;
      n.rotation.z = (ax * sn + az * c) * angle;
    }
    if (!angle) {
      for (const n of this.thawed) freezeTree(n, true);
      this.thawed.clear();
    }
    const base = { x: s.x, y: s.y - s.halfHeight, z: s.z };
    for (const r of s.ranges) tiltRange(r.mesh, r.start, r.count, base, ax, az, angle);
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

/** Merged meshes we edit: their original positions and the live copy (uploaded once per frame). */
const buffers = new Map<Mesh, { orig: Float32Array; pos: Float32Array; dirty: boolean }>();

function buffer(mesh: Mesh): { orig: Float32Array; pos: Float32Array; dirty: boolean } | null {
  let b = buffers.get(mesh);
  if (!b) {
    const data = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!data) return null;
    const orig = Float32Array.from(data);
    const pos = Float32Array.from(orig);
    mesh.setVerticesData(VertexBuffer.PositionKind, pos, true); // updatable from now on
    b = { orig, pos, dirty: false };
    buffers.set(mesh, b);
  }
  return b;
}

/** Upload the meshes changed this frame. */
function flushMeshes(): void {
  for (const [mesh, b] of buffers) {
    if (!b.dirty) continue;
    mesh.updateVerticesData(VertexBuffer.PositionKind, b.pos, false, false);
    b.dirty = false;
  }
}

/** Hide (collapse to a point) or restore a range of vertices in a merged mesh. */
function setRange(mesh: Mesh, start: number, count: number, on: boolean): void {
  const b = buffer(mesh);
  if (!b) return;
  const a = start * 3;
  const e = (start + count) * 3;
  if (on) b.pos.set(b.orig.subarray(a, e), a);
  else for (let i = a; i < e; i += 3) b.pos.set(b.orig.subarray(a, a + 3), i); // all on one point: invisible
  b.dirty = true;
}

/** Rotate a range of vertices by `angle` around a horizontal axis (ax, 0, az) through `base`. */
function tiltRange(mesh: Mesh, start: number, count: number, base: Vec3, ax: number, az: number, angle: number): void {
  const b = buffer(mesh);
  if (!b) return;
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  const { orig, pos } = b;
  for (let i = start * 3, e = (start + count) * 3; i < e; i += 3) {
    const x = orig[i]! - base.x;
    const y = orig[i + 1]! - base.y;
    const z = orig[i + 2]! - base.z;
    // Rodrigues' rotation around the unit axis k = (ax, 0, az).
    const dot = ax * x + az * z;
    const cx = -az * y; // k × v
    const cy = az * x - ax * z;
    const cz = ax * y;
    pos[i] = base.x + x * c + cx * sn + ax * dot * (1 - c);
    pos[i + 1] = base.y + y * c + cy * sn;
    pos[i + 2] = base.z + z * c + cz * sn + az * dot * (1 - c);
  }
  b.dirty = true;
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
