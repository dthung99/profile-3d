import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { CreatureKind, CreatureSkin } from '../../contracts/game.ts';
import { buildPart, shapeMesh } from '../../engine/index.ts';
import { SHAPES, WING, type Slot } from './shapes.ts';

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
 * Low-poly creatures built from a few primitives (designed in Blender, see shapes.ts), colored per vertex and merged: one mesh per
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
    return this.get(`wing:${skin}`, () => paint(shapeMesh(this.scene, 'w', WING), SKINS[skin].accent));
  }

  /** Rank ring under a levelled-up enemy: silver (level 2) or gold (level 3), 1 m wide. */
  rankRing(level: number): Mesh {
    const key = `ring-${level}`;
    let m = this.cache.get(key);
    if (!m) {
      m = CreateDisc(`creature-${key}`, { radius: 0.5, tessellation: 20 }, this.scene);
      m.rotation.x = Math.PI / 2;
      m.bakeCurrentTransformIntoVertices();
      const mat = new StandardMaterial(`creature-${key}`, this.scene);
      const c = Color3.FromHexString(level === 2 ? '#ffc300' : '#cfd8e3');
      mat.diffuseColor = c;
      mat.emissiveColor = c.scale(0.6);
      mat.alpha = 0.75;
      m.material = mat;
      m.isPickable = false;
      m.setEnabled(false);
      this.cache.set(key, m);
    }
    return m;
  }

  /** A frozen enemy's ice block: a 1 m see-through cube, sized per creature. */
  ice(): Mesh {
    let m = this.cache.get('ice');
    if (!m) {
      m = CreateBox('creature-ice', { size: 1 }, this.scene);
      const mat = new StandardMaterial('creature-ice', this.scene);
      mat.diffuseColor = new Color3(0.7, 0.9, 1);
      mat.emissiveColor = new Color3(0.25, 0.45, 0.6);
      mat.specularColor = new Color3(1, 1, 1);
      mat.alpha = 0.45;
      m.material = mat;
      m.isPickable = false;
      m.setEnabled(false);
      this.cache.set('ice', m);
    }
    return m;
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
    const colors: Record<Slot, string> = { ...c, eye: '#ffffff', pupil: '#1b1b1b' };
    return SHAPES[kind].map((part) => paint(buildPart(this.scene, part), colors[part[1]]));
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
