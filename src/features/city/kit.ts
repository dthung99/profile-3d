import type { Collider, World } from '@dimforge/rapier3d-compat';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { RAPIER, type GameContext, type Models, type SpawnOptions, type Spawned } from '../../engine/index.ts';

/** Shared helpers for building: material cache, static colliders, shadows, camera occluders. */
export class Builder {
  private readonly mats = new Map<string, StandardMaterial>();
  readonly scene: Scene;
  readonly world: World;
  private readonly ctx: GameContext;
  /** Meshes that spin in place (door markers). */
  readonly spinners: Mesh[] = [];

  readonly models: Models;
  /** Every mesh made through finish(), for mergeStatic. */
  private readonly made: Mesh[] = [];
  private readonly casters = new WeakSet<Mesh>();
  private readonly occluders = new WeakSet<Mesh>();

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
    return mesh;
  }

  box(name: string, w: number, h: number, d: number, color: string, opts: Parameters<Builder['finish']>[2] = {}): Mesh {
    return this.finish(CreateBox(name, { width: w, height: h, depth: d }, this.scene), color, opts);
  }

  /** A copy of a loaded glTF model (see Models.load). */
  model(path: string, name: string, opts: SpawnOptions = {}): Spawned {
    return this.models.spawnSync(path, name, opts);
  }

  occlude(mesh: Mesh): void {
    this.ctx.camera.addOccluder(mesh);
    this.occluders.add(mesh);
  }

  /** Bookmark for mergeStatic: meshes made after this point. */
  mark(): number {
    return this.made.length;
  }

  /**
   * Bake meshes made since `since` into one mesh per material: hundreds of boxes → a few draw calls.
   * Leaves alone camera occluders, anything with children, and whatever `keep` says (moving or fading parts).
   */
  mergeStatic(since = 0, keep: (m: Mesh) => boolean = () => false): void {
    const groups = new Map<number, Mesh[]>();
    for (const m of this.made.slice(since)) {
      if (m.isDisposed() || !m.material || this.occluders.has(m) || m.getChildren().length || keep(m)) continue;
      const id = m.material.uniqueId;
      let g = groups.get(id);
      if (!g) groups.set(id, (g = []));
      g.push(m);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const cast = g.some((m) => this.casters.has(m));
      const merged = Mesh.MergeMeshes(g, true, true);
      if (!merged) continue;
      merged.isPickable = false;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      if (cast) this.ctx.castShadow(merged);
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
