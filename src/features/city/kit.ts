import type { Collider, World } from '@dimforge/rapier3d';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { areaOf, type Areas } from './areas.ts';
import {
  paintPlain,
  RAPIER,
  type GameContext,
  type Models,
  type SpawnOptions,
  type Spawned,
} from '../../engine/index.ts';

/**
 * A thing in the world you can smash (tree, lamp, car, couch…). Its meshes still get merged
 * with everything else (no extra draw calls): smashing hides its vertex ranges in the merged meshes.
 */
export interface Smashable {
  id: string;
  /** Center of the hit shape (world). */
  x: number;
  y: number;
  z: number;
  radius: number;
  halfHeight: number;
  hp: number;
  coins: number;
  /** Colors of its parts (for the debris). */
  colors: string[];
  /** Meshes made for it (until merged), models and unmerged meshes (hidden by disabling). */
  meshes: Mesh[];
  nodes: TransformNode[];
  colliders: Collider[];
  /** Where its vertices ended up in merged meshes. */
  ranges: { mesh: Mesh; start: number; count: number }[];
}

export interface SmashSpec {
  /** Ground center (world) and size of the hit shape. */
  x: number;
  z: number;
  y?: number;
  radius: number;
  height: number;
  hp?: number;
  coins?: number;
}

/** Shared helpers for building: material cache, static colliders, shadows, camera occluders. */
export class Builder {
  private readonly mats = new Map<string, StandardMaterial>();
  readonly scene: Scene;
  readonly world: World;
  readonly ctx: GameContext;
  /** Meshes that spin in place (door markers). */
  readonly spinners: Mesh[] = [];

  readonly models: Models;
  /** Every mesh made through finish(), for mergeStatic. */
  private readonly made: Mesh[] = [];
  /** Every model placed through model(), for freezeModels. */
  private readonly placed: TransformNode[] = [];
  private readonly casters = new WeakSet<Mesh>();
  private readonly occluders = new WeakSet<Mesh>();
  /** Every smashable built here (see smashable()). */
  readonly smashables: Smashable[] = [];
  private group: Smashable | null = null;
  private readonly owner = new Map<Mesh, Smashable>();

  constructor(ctx: GameContext) {
    this.ctx = ctx;
    this.models = ctx.models;
    this.scene = ctx.scene;
    this.world = ctx.sim.world;
  }

  mat(hex: string, emissive = false): StandardMaterial {
    const key = `${hex}${emissive ? '*' : ''}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new StandardMaterial(`city-${key}`, this.scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = Color3.Black();
      if (emissive) m.emissiveColor = Color3.FromHexString(hex);
      this.mats.set(key, m);
    }
    return m;
  }

  /** Common mesh setup: material, parent, shadows. */
  finish(mesh: Mesh, color: string, opts: { parent?: TransformNode; cast?: boolean; receive?: boolean } = {}): Mesh {
    mesh.material = this.mat(color);
    mesh.isPickable = false;
    if (opts.parent) mesh.parent = opts.parent;
    if (opts.cast ?? true) {
      this.ctx.castShadow(mesh);
      this.casters.add(mesh);
    }
    mesh.receiveShadows = opts.receive ?? true;
    this.made.push(mesh);
    if (this.group) {
      this.owner.set(mesh, this.group);
      this.group.meshes.push(mesh);
      if (!this.group.colors.includes(color)) this.group.colors.push(color);
    }
    return mesh;
  }

  box(name: string, w: number, h: number, d: number, color: string, opts: Parameters<Builder['finish']>[2] = {}): Mesh {
    return this.finish(CreateBox(name, { width: w, height: h, depth: d }, this.scene), color, opts);
  }

  /** A copy of a loaded glTF model (see Models.load). */
  model(path: string, name: string, opts: SpawnOptions = {}): Spawned {
    const spawned = this.models.spawnSync(path, name, opts);
    this.placed.push(spawned.root);
    const g = this.group;
    if (g) {
      g.nodes.push(spawned.root);
      // Debris in the model's own colors.
      for (const m of spawned.root.getChildMeshes()) {
        const hex = (m.material as StandardMaterial | null)?.diffuseColor?.toHexString();
        if (hex && g.colors.length < 5 && !g.colors.includes(hex)) g.colors.push(hex);
      }
    }
    return spawned;
  }

  /**
   * Build something smashable: whatever `build` makes (meshes, models, colliders) becomes one thing
   * that breaks together. Nested calls just add to the outer one. The id gets a unique number.
   */
  smashable(id: string, spec: SmashSpec, build: () => void, colors: string[] = []): Smashable | null {
    if (this.group) {
      build();
      return null;
    }
    const g: Smashable = {
      id: `${id}-${this.smashables.length}`,
      x: spec.x,
      y: (spec.y ?? 0) + spec.height / 2,
      z: spec.z,
      radius: spec.radius,
      halfHeight: spec.height / 2,
      hp: spec.hp ?? 2,
      coins: spec.coins ?? 1,
      colors: [...colors],
      meshes: [],
      nodes: [],
      colliders: [],
      ranges: [],
    };
    const outer = this.capture;
    this.group = g;
    this.capture = g.colliders;
    try {
      build();
    } finally {
      this.group = null;
      this.capture = outer;
    }
    if (!g.colors.length) g.colors.push('#8d6e63');
    this.smashables.push(g);
    return g;
  }

  occlude(mesh: Mesh): void {
    this.ctx.camera.addOccluder(mesh);
    this.occluders.add(mesh);
  }

  /** Bookmark for mergeStatic: meshes made after this point. */
  mark(): number {
    return this.made.length;
  }

  /** Bookmark for freezeModels: models placed after this point. */
  modelMark(): number {
    return this.placed.length;
  }

  /**
   * Models placed since `since` never move: stop recomputing their position every frame (a big
   * per-frame cost with ~1000 tufts, bushes, lamps and furniture). Skips what `moving` says moves.
   * Something that moves later must thaw first (see thaw).
   */
  freezeModels(since = 0, moving: (n: TransformNode) => boolean = () => false): void {
    for (const root of this.placed.slice(since)) {
      if (root.isDisposed()) continue;
      let skip = false;
      for (let n: TransformNode | null = root; n && !skip; n = n.parent as TransformNode | null) skip = moving(n);
      if (!skip) freezeTree(root, true);
    }
  }

  /**
   * Bake meshes made since `since` into one mesh per material: hundreds of boxes → a few draw calls.
   * Leaves alone camera occluders, anything with children, and whatever `keep` says (moving or fading parts).
   */
  mergeStatic(since = 0, keep: (m: Mesh) => boolean = () => false, areas?: Areas): Mesh[] {
    const out: Mesh[] = [];
    const groups = new Map<string, Mesh[]>();
    for (const m of this.made.slice(since)) {
      if (m.isDisposed() || !m.material) continue;
      if (this.occluders.has(m) || m.getChildren().length || keep(m)) {
        this.owner.get(m)?.nodes.push(m); // not merged: hide it whole
        continue;
      }
      // Plain colors share one vertex-colored material: a house or a street block of every color
      // bakes into one mesh (one draw call) instead of one per color. Casters and the rest apart.
      paintPlain(m, 'city-plain');
      // With areas: one mesh per material per area, so far areas can switch off.
      let id = `${m.material.uniqueId}${this.casters.has(m) ? '' : '-flat'}`;
      if (areas) {
        const c = m.getBoundingInfo().boundingBox.centerWorld;
        id += `@${areaOf(c.x, c.z)}`;
      }
      let g = groups.get(id);
      if (!g) groups.set(id, (g = []));
      g.push(m);
    }
    for (const g of groups.values()) {
      if (g.length < 2) {
        for (const m of g) this.owner.get(m)?.nodes.push(m);
        continue;
      }
      const cast = g.some((m) => this.casters.has(m));
      // Vertices are concatenated in order: note where each smashable's land.
      const ranges: { s: Smashable; start: number; count: number }[] = [];
      let offset = 0;
      for (const m of g) {
        const n = m.getTotalVertices();
        const s = this.owner.get(m);
        if (s) ranges.push({ s, start: offset, count: n });
        offset += n;
      }
      const merged = Mesh.MergeMeshes(g, true, true);
      if (!merged) continue;
      for (const r of ranges) r.s.ranges.push({ mesh: merged, start: r.start, count: r.count });
      merged.isPickable = false;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      if (cast) this.ctx.castShadow(merged);
      out.push(merged);
    }
    return out;
  }

  /**
   * Hang the static town into areas (see Areas): merged meshes, frozen models, and what's left
   * unmerged. Skips anything with a parent and whatever `moving` says moves.
   */
  intoAreas(areas: Areas, merged: Mesh[], moving: (n: TransformNode) => boolean): void {
    const all: TransformNode[] = [...merged, ...this.placed, ...this.made];
    for (const n of new Set(all)) {
      if (n.isDisposed() || n.parent || moving(n) || this.occluders.has(n as Mesh)) continue;
      if (this.spinners.includes(n as Mesh)) continue;
      areas.add(n);
    }
  }

  /** While set, every collider made is also pushed here (to remove a breakable group later). */
  capture: Collider[] | null = null;

  /** Static box collider. (x, z) is the center on the ground plane; y is the center height. */
  boxCollider(x: number, y: number, z: number, hw: number, hh: number, hd: number, yaw = 0): Collider {
    const c = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hw, hh, hd)
        .setTranslation(x, y, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
    );
    this.capture?.push(c);
    return c;
  }

  cylinderCollider(x: number, z: number, height: number, radius: number): Collider {
    const c = this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(height / 2, radius).setTranslation(x, height / 2, z),
    );
    this.capture?.push(c);
    return c;
  }

  /** Static flat disc centered at (x, y, z): a platform, e.g. a tree crown to stand on. */
  discCollider(x: number, y: number, z: number, radius: number, thickness: number): Collider {
    const c = this.world.createCollider(RAPIER.ColliderDesc.cylinder(thickness / 2, radius).setTranslation(x, y, z));
    this.capture?.push(c);
    return c;
  }
}

export interface TextLine {
  text: string;
  /** Font size in texture pixels (128 px = 1 m). */
  size: number;
  bold?: boolean;
  /** Wrap onto several lines instead of shrinking to fit one line. */
  wrap?: boolean;
}

/** Text on a plane, readable from its front (-z side; rotate it to face out). Unlit so it stays crisp. */
export function signMesh(
  b: Builder,
  name: string,
  w: number,
  h: number,
  lines: TextLine[],
  colors = { bg: '#2b2d42', fg: '#ffffff' },
  align: 'center' | 'left' = 'center',
): Mesh {
  const px = 128; // texture pixels per meter
  const W = Math.round(w * px);
  const H = Math.round(h * px);
  const tex = new DynamicTexture(`${name}-tex`, { width: W, height: H }, b.scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  g.fillStyle = colors.bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = colors.fg;
  g.textAlign = align;
  g.textBaseline = 'middle';
  const maxW = W * 0.9;

  // Lay out every line first (wrapping as needed), then center the block vertically.
  const rows: { text: string; font: string; size: number }[] = [];
  for (const l of lines) {
    const font = `${l.bold ? '700' : '400'} ${l.size}px system-ui, sans-serif`;
    g.font = font;
    if (l.wrap) {
      let row = '';
      for (const word of l.text.split(/\s+/)) {
        const next = row ? `${row} ${word}` : word;
        if (g.measureText(next).width > maxW && row) {
          rows.push({ text: row, font, size: l.size });
          row = word;
        } else row = next;
      }
      if (row) rows.push({ text: row, font, size: l.size });
    } else {
      // Shrink the font until the line fits (never cut words off).
      let size = l.size;
      let f = font;
      while (g.measureText(l.text).width > maxW && size > 10) {
        size -= 2;
        f = `${l.bold ? '700' : '400'} ${size}px system-ui, sans-serif`;
        g.font = f;
      }
      rows.push({ text: l.text, font: f, size });
    }
  }
  const total = rows.reduce((sum, r) => sum + r.size * 1.25, 0);
  let y = Math.max(0, (H - total) / 2);
  const x = align === 'center' ? W / 2 : W * 0.05;
  for (const r of rows) {
    g.font = r.font;
    y += (r.size * 1.25) / 2;
    g.fillText(r.text, x, y);
    y += (r.size * 1.25) / 2;
  }
  tex.update();

  const m = new StandardMaterial(`${name}-mat`, b.scene);
  m.diffuseTexture = tex;
  m.emissiveTexture = tex;
  m.disableLighting = true;
  const plane = CreatePlane(name, { width: w, height: h }, b.scene);
  plane.material = m;
  plane.isPickable = false;
  return plane;
}

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Lighten (+k) or darken (−k) a hex color. */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = (v: number) =>
    Math.round(Math.max(0, Math.min(255, k >= 0 ? v + (255 - v) * k : v * (1 + k))))
      .toString(16)
      .padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** Freeze (or thaw, to move it again) a node and everything under it, parents first. */
export function freezeTree(root: TransformNode, on: boolean): void {
  for (const n of [root, ...root.getDescendants(false)] as TransformNode[]) {
    if (!('freezeWorldMatrix' in n)) continue;
    if (on) n.freezeWorldMatrix();
    else n.unfreezeWorldMatrix();
  }
}

/**
 * Clouds the camera flies into would fill the screen: hide any whose bounds the camera is
 * inside, or within `margin` m of, until it moves away. A few distance checks per frame.
 */
export function hideNearCamera(ctx: GameContext, roots: TransformNode[], margin = 3): void {
  const meshes = roots.flatMap((r) => r.getChildMeshes(false));
  ctx.onFrame(() => {
    const cam = ctx.camera.camera.globalPosition;
    for (const m of meshes) {
      const b = m.getBoundingInfo().boundingSphere;
      m.isVisible = Vector3.Distance(cam, b.centerWorld) > b.radiusWorld + margin;
    }
  });
}
