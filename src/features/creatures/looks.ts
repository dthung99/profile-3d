import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { CreatureKind, CreatureSkin } from '../../contracts/game.ts';

/** Body, accent (crest, horns, wings), belly and glow (eyes of the guardian, shooter's eye). */
interface Palette {
  body: string;
  accent: string;
  belly: string;
  glow: string;
}

export const SKINS: Record<CreatureSkin, Palette> = {
  air: { body: '#e9f5f9', accent: '#8ecae6', belly: '#ffffff', glow: '#4cc9f0' },
  water: { body: '#48cae4', accent: '#caf0f8', belly: '#ade8f4', glow: '#0077b6' },
  fire: { body: '#9d0208', accent: '#ffba08', belly: '#e85d04', glow: '#ffea00' },
  earth: { body: '#7f5539', accent: '#6a994e', belly: '#b08968', glow: '#ffd166' },
};

/**
 * Low-poly creatures built from a few primitives, colored per vertex and merged: one mesh per
 * kind and skin, so every creature is a cheap instance of it. Front is +z, feet at y = 0.
 */
export class Looks {
  private readonly scene: Scene;
  private readonly cache = new Map<string, Mesh>();
  private readonly mat: StandardMaterial;

  constructor(scene: Scene) {
    this.scene = scene;
    this.mat = new StandardMaterial('creature', scene);
    this.mat.specularColor = new Color3(0.05, 0.05, 0.05);
  }

  /** The shared body mesh for a kind and skin (hidden template: make instances of it). */
  body(kind: CreatureKind, skin: CreatureSkin): Mesh {
    return this.get(`${kind}:${skin}`, () => this.build(kind, SKINS[skin]));
  }

  /** A flyer's wing (left; mirror it for the right), flapped by the creature. */
  wing(skin: CreatureSkin): Mesh {
    return this.get(`wing:${skin}`, () => {
      const c = SKINS[skin];
      const w = CreateBox('w', { width: 0.9, height: 0.06, depth: 0.45 }, this.scene);
      w.position.x = 0.45;
      const tip = CreateBox('w', { width: 0.4, height: 0.05, depth: 0.3 }, this.scene);
      tip.position.set(0.95, 0, -0.08);
      return [paint(w, c.accent), paint(tip, c.belly)];
    });
  }

  private get(key: string, make: () => Mesh | Mesh[]): Mesh {
    let m = this.cache.get(key);
    if (!m) {
      const made = make();
      const parts = Array.isArray(made) ? made : [made];
      m = Mesh.MergeMeshes(parts, true, true)!;
      m.convertToFlatShadedMesh();
      m.name = `creature-${key}`;
      m.material = this.mat;
      m.isPickable = false;
      m.setEnabled(false);
      this.cache.set(key, m);
    }
    return m;
  }

  private build(kind: CreatureKind, c: Palette): Mesh[] {
    const s = this.scene;
    const parts: Mesh[] = [];
    const add = (m: Mesh, color: string, x = 0, y = 0, z = 0) => {
      m.position.set(x, y, z);
      parts.push(paint(m, color));
      return m;
    };
    const eyes = (y: number, z: number, gap: number, size: number) => {
      for (const side of [-1, 1]) {
        add(CreateSphere('e', { diameter: size, segments: 3 }, s), '#ffffff', side * gap, y, z);
        add(CreateSphere('p', { diameter: size * 0.5, segments: 2 }, s), '#1b1b1b', side * gap, y, z + size * 0.32);
      }
    };
    switch (kind) {
      case 'hopper': {
        const body = add(CreateSphere('b', { diameter: 1, segments: 4 }, s), c.body, 0, 0.42, 0);
        body.scaling.set(1, 0.8, 1);
        add(CreateSphere('belly', { diameter: 0.7, segments: 3 }, s), c.belly, 0, 0.34, 0.2).scaling.set(1, 0.8, 0.6);
        eyes(0.7, 0.33, 0.2, 0.24);
        add(
          CreateCylinder('crest', { height: 0.4, diameterTop: 0, diameterBottom: 0.3, tessellation: 4 }, s),
          c.accent,
          0,
          0.92,
          -0.05,
        );
        for (const side of [-1, 1])
          add(CreateBox('f', { width: 0.28, height: 0.12, depth: 0.36 }, s), c.accent, side * 0.27, 0.06, 0.12);
        break;
      }
      case 'shooter': {
        add(
          CreateCylinder('base', { height: 0.5, diameterTop: 0.8, diameterBottom: 1.1, tessellation: 6 }, s),
          c.accent,
          0,
          0.25,
          0,
        );
        add(CreateSphere('b', { diameter: 1, segments: 4 }, s), c.body, 0, 0.95, 0);
        const barrel = add(
          CreateCylinder('gun', { height: 0.7, diameter: 0.32, tessellation: 6 }, s),
          c.accent,
          0,
          0.9,
          0.5,
        );
        barrel.rotation.x = Math.PI / 2;
        add(
          CreateCylinder('mouth', { height: 0.08, diameter: 0.22, tessellation: 6 }, s),
          c.glow,
          0,
          0.9,
          0.86,
        ).rotation.x = Math.PI / 2;
        add(CreateSphere('eye', { diameter: 0.36, segments: 3 }, s), '#ffffff', 0, 1.3, 0.3);
        add(CreateSphere('p', { diameter: 0.18, segments: 2 }, s), c.glow, 0, 1.31, 0.45);
        for (const side of [-1, 1])
          add(
            CreateCylinder('spike', { height: 0.35, diameterTop: 0, diameterBottom: 0.18, tessellation: 4 }, s),
            c.belly,
            side * 0.42,
            1.25,
            -0.1,
          ).rotation.z = -side * 0.6;
        break;
      }
      case 'charger': {
        add(CreateBox('b', { width: 1.1, height: 0.8, depth: 1.5 }, s), c.body, 0, 0.75, 0);
        add(CreateBox('head', { width: 0.8, height: 0.65, depth: 0.55 }, s), c.belly, 0, 0.8, 0.95);
        eyes(0.95, 1.2, 0.22, 0.18);
        for (const side of [-1, 1]) {
          const horn = add(
            CreateCylinder('h', { height: 0.6, diameterTop: 0, diameterBottom: 0.2, tessellation: 4 }, s),
            c.accent,
            side * 0.38,
            1.15,
            1.05,
          );
          horn.rotation.set(1.1, 0, -side * 0.4);
          for (const z of [-0.5, 0.45])
            add(CreateBox('leg', { width: 0.26, height: 0.4, depth: 0.3 }, s), c.accent, side * 0.36, 0.2, z);
        }
        add(CreateBox('ridge', { width: 0.3, height: 0.25, depth: 1.2 }, s), c.accent, 0, 1.25, -0.05);
        break;
      }
      case 'flyer': {
        const body = add(CreateSphere('b', { diameter: 0.8, segments: 4 }, s), c.body, 0, 0, 0);
        body.scaling.set(1, 0.85, 1.15);
        eyes(0.12, 0.33, 0.16, 0.2);
        add(
          CreateCylinder('beak', { height: 0.3, diameterTop: 0, diameterBottom: 0.18, tessellation: 4 }, s),
          c.glow,
          0,
          -0.02,
          0.5,
        ).rotation.x = Math.PI / 2;
        add(CreateBox('tail', { width: 0.4, height: 0.05, depth: 0.35 }, s), c.accent, 0, 0.05, -0.5);
        break;
      }
      case 'guardian': {
        add(CreateBox('legs', { width: 1.0, height: 0.7, depth: 0.6 }, s), c.accent, 0, 0.35, 0);
        add(CreateBox('torso', { width: 1.6, height: 1.2, depth: 1.0 }, s), c.body, 0, 1.3, 0);
        add(CreateBox('chest', { width: 0.6, height: 0.5, depth: 0.1 }, s), c.glow, 0, 1.4, 0.52);
        add(CreateBox('head', { width: 0.8, height: 0.6, depth: 0.7 }, s), c.belly, 0, 2.2, 0.05);
        for (const side of [-1, 1]) {
          add(CreateBox('eye', { width: 0.18, height: 0.1, depth: 0.05 }, s), c.glow, side * 0.2, 2.28, 0.41);
          add(CreateBox('shoulder', { width: 0.6, height: 0.5, depth: 0.7 }, s), c.accent, side * 1.05, 1.75, 0);
          add(CreateBox('arm', { width: 0.45, height: 1.2, depth: 0.5 }, s), c.body, side * 1.1, 1.05, 0.05);
          add(CreateBox('fist', { width: 0.6, height: 0.5, depth: 0.6 }, s), c.accent, side * 1.1, 0.35, 0.1);
          add(
            CreateCylinder('crown', { height: 0.45, diameterTop: 0, diameterBottom: 0.2, tessellation: 4 }, s),
            c.glow,
            side * 0.28,
            2.7,
            0,
          );
        }
        add(
          CreateCylinder('crown', { height: 0.6, diameterTop: 0, diameterBottom: 0.24, tessellation: 4 }, s),
          c.glow,
          0,
          2.8,
          0,
        );
        break;
      }
    }
    return parts;
  }
}

function paint(m: Mesh, hex: string): Mesh {
  const c = Color4.FromColor3(Color3.FromHexString(hex));
  const n = m.getTotalVertices();
  const colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b, 1], i * 4);
  m.setVerticesData(VertexBuffer.ColorKind, colors);
  return m;
}
