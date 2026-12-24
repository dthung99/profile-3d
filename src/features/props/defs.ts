import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

/**
 * - recover:   breaks, then repairs itself in place (ghost rebuild effect)
 * - respawn:   breaks and disappears; a new one pops in later
 * - permanent: stays broken until the page reloads
 */
export type BreakKind = 'recover' | 'respawn' | 'permanent';

export type Shape = { type: 'box'; hw: number; hh: number; hd: number } | { type: 'cylinder'; hh: number; r: number };

export interface PropDef {
  kind: BreakKind;
  hp: number;
  /** Collider (local, centered at y = hh). Also the hit shape. */
  shape: Shape;
  /** Seconds broken before repair/respawn starts. */
  delay: number;
  /** Debris: count, piece size (m), colors. */
  debris: { count: number; size: number; colors: string[] };
  /** Build the look under `root` (local origin = ground center, +z = facing). */
  build(root: TransformNode, m: Materials): Mesh[];
}

/** Shared materials (one per color) so 100 crates cost 1 material. */
export class Materials {
  private readonly cache = new Map<string, StandardMaterial>();
  readonly scene: Scene;
  constructor(scene: Scene) {
    this.scene = scene;
  }
  get(hex: string): StandardMaterial {
    let m = this.cache.get(hex);
    if (!m) {
      m = new StandardMaterial(`prop-${hex}`, this.scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = Color3.Black();
      this.cache.set(hex, m);
    }
    return m;
  }
}

function part(mesh: Mesh, root: TransformNode, m: Materials, hex: string, x: number, y: number, z: number): Mesh {
  mesh.material = m.get(hex);
  mesh.parent = root;
  mesh.position.set(x, y, z);
  mesh.isPickable = false;
  return mesh;
}

export const PROP_DEFS: Record<string, PropDef> = {
  crate: {
    kind: 'respawn',
    hp: 3,
    shape: { type: 'box', hw: 0.45, hh: 0.45, hd: 0.45 },
    delay: 8,
    debris: { count: 10, size: 0.22, colors: ['#b07d48', '#8a5a30'] },
    build: (root, m) => {
      const s = root.getScene();
      return [
        part(CreateBox('crate', { size: 0.9 }, s), root, m, '#b07d48', 0, 0.45, 0),
        part(CreateBox('crate-band', { width: 0.94, height: 0.12, depth: 0.94 }, s), root, m, '#8a5a30', 0, 0.2, 0),
        part(CreateBox('crate-band', { width: 0.94, height: 0.12, depth: 0.94 }, s), root, m, '#8a5a30', 0, 0.7, 0),
      ];
    },
  },
  barrel: {
    kind: 'respawn',
    hp: 4,
    shape: { type: 'cylinder', hh: 0.5, r: 0.35 },
    delay: 10,
    debris: { count: 9, size: 0.2, colors: ['#8d5524', '#6c757d'] },
    build: (root, m) => {
      const s = root.getScene();
      return [
        part(
          CreateCylinder('barrel', { height: 1, diameter: 0.7, tessellation: 14 }, s),
          root,
          m,
          '#8d5524',
          0,
          0.5,
          0,
        ),
        part(
          CreateCylinder('barrel-ring', { height: 0.06, diameter: 0.74, tessellation: 14 }, s),
          root,
          m,
          '#6c757d',
          0,
          0.2,
          0,
        ),
        part(
          CreateCylinder('barrel-ring', { height: 0.06, diameter: 0.74, tessellation: 14 }, s),
          root,
          m,
          '#6c757d',
          0,
          0.8,
          0,
        ),
      ];
    },
  },
  vase: {
    kind: 'permanent',
    hp: 1,
    shape: { type: 'cylinder', hh: 0.3, r: 0.22 },
    delay: 0,
    debris: { count: 8, size: 0.12, colors: ['#c8553d', '#588157'] },
    build: (root, m) => {
      const s = root.getScene();
      return [
        part(
          CreateCylinder('vase', { height: 0.5, diameterTop: 0.4, diameterBottom: 0.28, tessellation: 12 }, s),
          root,
          m,
          '#c8553d',
          0,
          0.25,
          0,
        ),
        part(CreateSphere('vase-plant', { diameter: 0.42, segments: 6 }, s), root, m, '#588157', 0, 0.6, 0),
      ];
    },
  },
  fence: {
    kind: 'recover',
    hp: 2,
    shape: { type: 'box', hw: 0.72, hh: 0.5, hd: 0.08 },
    delay: 4,
    debris: { count: 7, size: 0.16, colors: ['#f8f9fa', '#dee2e6'] },
    build: (root, m) => {
      const s = root.getScene();
      const white = '#f8f9fa';
      return [
        part(CreateBox('fence-post', { width: 0.1, height: 1, depth: 0.1 }, s), root, m, white, -0.65, 0.5, 0),
        part(CreateBox('fence-post', { width: 0.1, height: 1, depth: 0.1 }, s), root, m, white, 0.65, 0.5, 0),
        part(CreateBox('fence-rail', { width: 1.44, height: 0.08, depth: 0.05 }, s), root, m, white, 0, 0.4, 0),
        part(CreateBox('fence-rail', { width: 1.44, height: 0.08, depth: 0.05 }, s), root, m, white, 0, 0.8, 0),
      ];
    },
  },
  mailbox: {
    kind: 'recover',
    hp: 2,
    shape: { type: 'cylinder', hh: 0.6, r: 0.25 },
    delay: 4,
    debris: { count: 7, size: 0.14, colors: ['#3a86ff', '#495057'] },
    build: (root, m) => {
      const s = root.getScene();
      return [
        part(CreateBox('mailbox-post', { width: 0.1, height: 1, depth: 0.1 }, s), root, m, '#495057', 0, 0.5, 0),
        part(CreateBox('mailbox', { width: 0.32, height: 0.3, depth: 0.5 }, s), root, m, '#3a86ff', 0, 1.1, 0),
        part(
          CreateBox('mailbox-flag', { width: 0.03, height: 0.18, depth: 0.06 }, s),
          root,
          m,
          '#e63946',
          0.18,
          1.2,
          -0.1,
        ),
      ];
    },
  },
  bench: {
    kind: 'recover',
    hp: 3,
    shape: { type: 'box', hw: 0.8, hh: 0.45, hd: 0.3 },
    delay: 5,
    debris: { count: 9, size: 0.18, colors: ['#a26a42', '#343a40'] },
    build: (root, m) => {
      const s = root.getScene();
      const wood = '#a26a42';
      const iron = '#343a40';
      return [
        part(CreateBox('bench-seat', { width: 1.6, height: 0.08, depth: 0.5 }, s), root, m, wood, 0, 0.45, 0),
        part(CreateBox('bench-back', { width: 1.6, height: 0.35, depth: 0.06 }, s), root, m, wood, 0, 0.75, -0.24),
        part(CreateBox('bench-leg', { width: 0.08, height: 0.45, depth: 0.45 }, s), root, m, iron, -0.7, 0.22, 0),
        part(CreateBox('bench-leg', { width: 0.08, height: 0.45, depth: 0.45 }, s), root, m, iron, 0.7, 0.22, 0),
      ];
    },
  },
};
