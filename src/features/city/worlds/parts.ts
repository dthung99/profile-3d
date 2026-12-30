import type { Collider, RigidBody } from '@dimforge/rapier3d';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { RAPIER, shapeMesh, type Ground, type Vec3 } from '../../../engine/index.ts';
import { BOULDERS } from './props.ts';
import type { Builder } from '../kit.ts';

/**
 * Building blocks for the four worlds: chunky low-poly columns, slabs, ramps and stairs that you
 * stand on (each with an exact collider), decor rocks, and floors that do something (ice, lava,
 * springs). Static pieces are merged per color by the Builder, so a world costs a few draw calls.
 */

export interface Look {
  side: string;
  top: string;
}

/** Tag a collider as a special floor. */
export function tag(b: Builder, c: Collider, g: Ground): Collider {
  b.ctx.sim.grounds.set(c.handle, g);
  return c;
}

/** Lumpy, flat-shaded: nudge every vertex a little (same seed = same shape). */
function rough(mesh: Mesh, rand: () => number, amount: number, keepTop = -Infinity): void {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!pos) return;
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.length; i += 3) {
    const key = `${pos[i]!.toFixed(3)},${pos[i + 1]!.toFixed(3)},${pos[i + 2]!.toFixed(3)}`;
    let d = seen.get(key);
    if (!d) {
      const flat = pos[i + 1]! >= keepTop - 1e-3; // keep the walking surface flat
      d = [(rand() - 0.5) * amount, flat ? 0 : (rand() - 0.5) * amount, (rand() - 0.5) * amount];
      seen.set(key, d);
    }
    pos[i] = pos[i]! + d[0];
    pos[i + 1] = pos[i + 1]! + d[1];
    pos[i + 2] = pos[i + 2]! + d[2];
  }
  mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
  mesh.convertToFlatShadedMesh();
}

/**
 * A rock column you stand on: top at `top`, reaching down to `bottom` (into the sea, or a point
 * below a floating island when `float`). A thin cap in the top color, a lip of it hanging over.
 */
export function column(
  b: Builder,
  x: number,
  z: number,
  top: number,
  radius: number,
  look: Look,
  rand: () => number,
  opts: { bottom?: number; float?: boolean; sides?: number; ground?: Ground; cast?: boolean } = {},
): Collider {
  const sides = opts.sides ?? 7 + Math.floor(rand() * 3);
  const bottom = opts.bottom ?? -3;
  const h = top - bottom;
  const body = CreateCylinder(
    'col',
    {
      height: h,
      diameterTop: radius * 2,
      diameterBottom: opts.float ? radius * 0.35 : radius * 2.25,
      tessellation: sides,
      subdivisions: opts.float ? 2 : Math.max(1, Math.round(h / 4)),
    },
    b.scene,
  );
  body.rotation.y = rand() * Math.PI;
  rough(body, rand, Math.min(radius * 0.25, 0.7), h / 2);
  b.finish(body, look.side, { cast: opts.cast ?? true });
  body.position.set(x, bottom + h / 2, z);
  const cap = CreateCylinder('cap', { height: 0.35, diameter: radius * 2 + 0.3, tessellation: sides }, b.scene);
  cap.rotation.y = body.rotation.y;
  cap.convertToFlatShadedMesh();
  b.finish(cap, look.top, { cast: false });
  cap.position.set(x, top - 0.1, z);
  // Out to the drawn edge (cap lip + rough sides), so you never stand on rock and still fall.
  const reach = radius + 0.15 + Math.min(radius * 0.125, 0.35);
  const c = b.world.createCollider(
    RAPIER.ColliderDesc.cylinder((h + 0.1) / 2, reach).setTranslation(x, bottom + (h + 0.1) / 2, z),
  );
  if (opts.ground) tag(b, c, opts.ground);
  return c;
}

/** A flat slab (bridge deck, ledge, plate). Center (x, z), top surface at `top`. */
export function slab(
  b: Builder,
  x: number,
  z: number,
  top: number,
  w: number,
  d: number,
  h: number,
  color: string,
  opts: { yaw?: number; ground?: Ground; cast?: boolean } = {},
): Collider {
  const m = b.box('slab', w, h, d, color, { cast: opts.cast ?? true });
  m.position.set(x, top - h / 2, z);
  m.rotation.y = opts.yaw ?? 0;
  const c = b.boxCollider(x, top - h / 2, z, w / 2, h / 2, d / 2, opts.yaw ?? 0);
  if (opts.ground) tag(b, c, opts.ground);
  return c;
}

/** A straight ramp from `a` to `b` (top surface points), `width` wide. */
export function ramp(bd: Builder, a: Vec3, to: Vec3, width: number, color: string, ground?: Ground): Collider {
  return rampParts(bd, a, to, width, color, ground, false).collider;
}

/** A ramp that stays its own mesh (not merged), so it can come and go with the level. */
export function rampLoose(
  bd: Builder,
  a: Vec3,
  to: Vec3,
  width: number,
  color: string,
): { mesh: Mesh; collider: Collider } {
  return rampParts(bd, a, to, width, color, undefined, true);
}

function rampParts(
  bd: Builder,
  a: Vec3,
  to: Vec3,
  width: number,
  color: string,
  ground: Ground | undefined,
  apart: boolean,
): { mesh: Mesh; collider: Collider } {
  const dx = to.x - a.x;
  const dy = to.y - a.y;
  const dz = to.z - a.z;
  const flat = Math.hypot(dx, dz);
  const len = Math.hypot(flat, dy);
  const yaw = Math.atan2(dx, dz);
  const pitch = -Math.atan2(dy, flat);
  const q = Quaternion.FromEulerAngles(pitch, yaw, 0);
  const th = 0.5;
  // Push the box down by half its thickness along its own up axis, so its top is the ramp.
  const up = new Vector3(0, 1, 0).applyRotationQuaternion(q);
  const c = new Vector3(a.x + dx / 2, a.y + dy / 2, a.z + dz / 2).subtract(up.scale(th / 2));
  const m = CreateBox('ramp', { width, height: th, depth: len }, bd.scene);
  m.rotationQuaternion = q;
  m.position.copyFrom(c);
  if (apart) {
    m.material = bd.mat(color);
    m.isPickable = false;
  } else bd.finish(m, color);
  const col = bd.world.createCollider(
    RAPIER.ColliderDesc.cuboid(width / 2, th / 2, len / 2)
      .setTranslation(c.x, c.y, c.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
  );
  if (ground) tag(bd, col, ground);
  return { mesh: m, collider: col };
}

/** Stairs from `a` up to `to` (step tops), each step at most 0.32 m high. */
export function stairs(b: Builder, a: Vec3, to: Vec3, width: number, color: string): void {
  const rise = to.y - a.y;
  const n = Math.max(2, Math.ceil(Math.abs(rise) / 0.32));
  const yaw = Math.atan2(to.x - a.x, to.z - a.z);
  const run = Math.hypot(to.x - a.x, to.z - a.z) / n;
  for (let i = 1; i <= n; i++) {
    const t = (i - 0.5) / n;
    const top = a.y + (rise * i) / n;
    const h = Math.max(0.4, top - Math.min(a.y, to.y) + 0.4);
    slab(b, a.x + (to.x - a.x) * t, a.z + (to.z - a.z) * t, top, width, run + 0.02, h, color, { yaw, cast: false });
  }
}

/** A decor rock (no collider unless `solid`). */
export function rock(
  b: Builder,
  x: number,
  y: number,
  z: number,
  size: number,
  color: string,
  rand: () => number,
  solid = false,
): Mesh {
  // One of the Blender boulders (faceted hulls), flat-shaded.
  const m = shapeMesh(b.scene, 'rock', BOULDERS[Math.floor(rand() * BOULDERS.length)]!);
  m.convertToFlatShadedMesh();
  m.scaling.set(size * (0.8 + rand() * 0.5), size * (0.55 + rand() * 0.4), size * (0.8 + rand() * 0.5));
  m.rotation.y = rand() * Math.PI * 2;
  m.position.set(x, y, z);
  b.finish(m, color, { cast: size > 0.8 });
  if (solid) b.world.createCollider(RAPIER.ColliderDesc.ball(size * 0.75).setTranslation(x, y, z));
  return m;
}

/** A crystal (tall pointed prism). */
export function crystal(
  b: Builder,
  x: number,
  y: number,
  z: number,
  h: number,
  color: string,
  rand: () => number,
): Mesh {
  const m = CreateCylinder(
    'crystal',
    { height: h, diameterTop: 0, diameterBottom: h * 0.35, tessellation: 5 },
    b.scene,
  );
  m.convertToFlatShadedMesh();
  m.position.set(x, y + h / 2 - 0.1, z);
  m.rotation.set((rand() - 0.5) * 0.5, rand() * 6, (rand() - 0.5) * 0.5);
  b.finish(m, color, { cast: false });
  return m;
}

/** A low-poly pine (snowy or not). */
export function pine(b: Builder, x: number, y: number, z: number, h: number, leaf: string, rand: () => number): void {
  const trunk = b.box('pine-trunk', 0.3, h * 0.3, 0.3, '#6d4c41', { cast: false });
  trunk.position.set(x, y + h * 0.15, z);
  for (let i = 0; i < 3; i++) {
    const r = h * (0.32 - i * 0.08);
    const t = CreateCylinder(
      'pine',
      { height: h * 0.38, diameterTop: 0, diameterBottom: r * 2, tessellation: 6 },
      b.scene,
    );
    t.convertToFlatShadedMesh();
    t.rotation.y = rand() * 3;
    t.position.set(x, y + h * (0.38 + i * 0.2), z);
    b.finish(t, leaf);
  }
}

// ---- Things that move ----

/** Set up a mesh that moves (never merged): material, shadows. */
export function loose(b: Builder, mesh: Mesh, color: string, cast = true): Mesh {
  mesh.material = b.mat(color);
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  if (cast) b.ctx.castShadow(mesh);
  return mesh;
}

/** Something updated every physics step (only while you're near it). */
export interface Mover {
  at: Vec3;
  step(dt: number, time: number): void;
  /** Drawn every frame (meshes follow the physics). */
  draw?(): void;
}

/**
 * A platform that moves along a path (back and forth through `points`, `period` seconds a round
 * trip), carrying whoever stands on it. Its mesh stays separate (not merged).
 */
export class Platform implements Mover {
  readonly at: Vec3;
  readonly mesh: Mesh;
  readonly ground: Ground;
  private readonly body: RigidBody;
  private readonly points: Vec3[];
  private readonly period: number;
  private readonly phase: number;
  private readonly cur = { x: 0, y: 0, z: 0 };
  /** Speed multiplier, read every step (★★★ floes drift faster). */
  pace: () => number = () => 1;
  private clock = 0;

  constructor(
    b: Builder,
    mesh: Mesh,
    shape: { kind: 'box'; hw: number; hh: number; hd: number } | { kind: 'disc'; r: number; hh: number },
    points: Vec3[],
    period: number,
    phase = 0,
  ) {
    this.mesh = mesh;
    this.points = points;
    this.period = period;
    this.phase = phase;
    const p0 = points[0]!;
    this.at = { ...p0 };
    this.body = b.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p0.x, p0.y, p0.z));
    const desc =
      shape.kind === 'box'
        ? RAPIER.ColliderDesc.cuboid(shape.hw, shape.hh, shape.hd)
        : RAPIER.ColliderDesc.cylinder(shape.hh, shape.r);
    const c = b.world.createCollider(desc, this.body);
    this.ground = { velocity: { x: 0, y: 0, z: 0 } };
    tag(b, c, this.ground);
    Object.assign(this.cur, p0);
    mesh.position.set(p0.x, p0.y, p0.z);
  }

  /** Position on the path at time t (smooth back and forth). */
  private where(t: number): Vec3 {
    const n = this.points.length - 1;
    const u = (((t / this.period + this.phase) % 1) + 1) % 1;
    const s = (1 - Math.cos(u * Math.PI * 2)) / 2; // 0 → 1 → 0, eased at the ends
    const f = s * n;
    const i = Math.min(n - 1, Math.floor(f));
    const k = f - i;
    const a = this.points[i]!;
    const c = this.points[i + 1]!;
    return { x: a.x + (c.x - a.x) * k, y: a.y + (c.y - a.y) * k, z: a.z + (c.z - a.z) * k };
  }

  step(dt: number): void {
    this.clock += dt * this.pace();
    const p = this.where(this.clock);
    const v = this.ground.velocity!;
    v.x = (p.x - this.cur.x) / dt;
    v.y = (p.y - this.cur.y) / dt;
    v.z = (p.z - this.cur.z) / dt;
    Object.assign(this.cur, p);
    this.body.setNextKinematicTranslation(p);
  }

  draw(): void {
    this.mesh.position.set(this.cur.x, this.cur.y, this.cur.z);
  }
}

/**
 * A floor that gives way: stand on it and it shakes, drops away a moment later, and comes back
 * after a while (crumbling ledges, rocks sinking into lava).
 */
export class Falling implements Mover {
  readonly at: Vec3;
  private readonly mesh: Mesh;
  private readonly body: RigidBody;
  private readonly home: Vec3;
  private stood = 0;
  private gone = 0;
  private y = 0;
  private shake = 0;
  private readonly opts: { delay: number; back: number; sink?: boolean; when?: () => boolean };

  constructor(
    b: Builder,
    mesh: Mesh,
    shape: { hw: number; hh: number; hd: number } | { r: number; hh: number },
    home: Vec3,
    opts: { delay: number; back: number; sink?: boolean; when?: () => boolean },
  ) {
    this.opts = opts;
    this.mesh = mesh;
    this.home = { ...home };
    this.at = { ...home };
    this.body = b.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(home.x, home.y, home.z),
    );
    const desc =
      'r' in shape
        ? RAPIER.ColliderDesc.cylinder(shape.hh, shape.r)
        : RAPIER.ColliderDesc.cuboid(shape.hw, shape.hh, shape.hd);
    const c = b.world.createCollider(desc, this.body);
    tag(b, c, { onStand: () => (this.stood = Math.max(this.stood, 0.0001)) });
    mesh.position.set(home.x, home.y, home.z);
  }

  step(dt: number): void {
    // Only gives way when `when` says so (Sky Isles ★★★); otherwise it's solid rock.
    if (this.opts.when && !this.opts.when() && this.gone <= 0) this.stood = 0;
    if (this.gone > 0) {
      this.gone -= dt;
      this.y -= dt * (this.opts.sink ? 1.2 : 9);
      if (this.gone <= 0) {
        this.y = 0;
        this.stood = 0;
      }
    } else if (this.stood > 0) {
      this.stood += dt;
      this.shake = this.stood;
      if (this.opts.sink) this.y = -Math.min(1.5, this.stood * 0.6);
      if (this.stood > this.opts.delay) {
        this.gone = this.opts.back;
        this.shake = 0;
      }
    } else if (this.y < 0) this.y = Math.min(0, this.y + dt * 1.5);
    this.body.setNextKinematicTranslation({ x: this.home.x, y: this.home.y + this.y, z: this.home.z });
  }

  draw(): void {
    const s = this.shake > 0 ? Math.sin(performance.now() / 25) * 0.05 : 0;
    this.mesh.position.set(this.home.x + s, this.home.y + this.y, this.home.z - s);
    this.mesh.setEnabled(this.y > -12);
  }
}
