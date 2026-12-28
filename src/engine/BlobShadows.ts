import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

/**
 * A soft dark spot on the ground under characters: what keeps them grounded when real shadows are
 * off (phones, by default). Copies share one mesh and material (see-through meshes don't draw as
 * instances of a hidden source, so each is a light clone: a draw call per visible character).
 */
export class BlobShadows {
  private readonly source: Mesh;
  private readonly blobs: Mesh[] = [];
  private shown = false;

  constructor(scene: Scene) {
    const size = 64;
    const tex = new DynamicTexture('blob-shadow', size, scene, false);
    const g = tex.getContext() as CanvasRenderingContext2D;
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0,0,0,0.5)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    tex.hasAlpha = true;
    tex.update();
    const mat = new StandardMaterial('blob-shadow', scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.disableLighting = true;
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableDepthWrite = true;
    mat.zOffset = -2; // no flicker against the ground
    this.source = CreateGround('blob-shadow', { width: 1, height: 1 }, scene);
    this.source.material = mat;
    this.source.isPickable = false;
    this.source.setEnabled(false); // only its copies draw
  }

  /** Add a spot under `feet` (a node at the character's feet), `radius` meters wide. */
  add(feet: TransformNode, radius: number): void {
    const b = this.source.clone(`blob-${feet.name}`, feet);
    b.isVisible = true;
    b.position.y = 0.03;
    b.scaling.set(radius * 2, 1, radius * 2);
    b.isPickable = false;
    b.setEnabled(this.shown);
    this.blobs.push(b);
  }

  /** Spots on (real shadows off) or off. */
  show(on: boolean): void {
    this.shown = on;
    for (let i = this.blobs.length - 1; i >= 0; i--) {
      const b = this.blobs[i]!;
      if (b.isDisposed()) this.blobs.splice(i, 1);
      else b.setEnabled(on);
    }
  }
}
