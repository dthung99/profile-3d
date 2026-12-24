import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

const COLOR = Color3.FromHexString('#ffd166');

/** Glowing circle on the ground where you can press Enter. Brighter when you're in range. */
export class DoorRing {
  readonly id: string;
  private readonly ring: Mesh;
  private readonly disc: Mesh;
  private readonly ringMat: StandardMaterial;
  private readonly discMat: StandardMaterial;
  private active = 0; // 0..1, eased

  constructor(id: string, scene: Scene, glow: GlowLayer, x: number, z: number, radius = 0.9) {
    this.id = id;
    this.ringMat = new StandardMaterial(`${id}-ring-mat`, scene);
    this.ringMat.disableLighting = true;
    this.ringMat.emissiveColor = COLOR;

    this.discMat = new StandardMaterial(`${id}-disc-mat`, scene);
    this.discMat.disableLighting = true;
    this.discMat.emissiveColor = COLOR;
    this.discMat.alpha = 0.2;

    this.ring = CreateTorus(`${id}-ring`, { diameter: radius * 2, thickness: 0.08, tessellation: 48 }, scene);
    this.ring.position.set(x, 0.06, z);
    this.ring.material = this.ringMat;

    this.disc = CreateDisc(`${id}-disc`, { radius, tessellation: 48 }, scene);
    this.disc.rotation.x = Math.PI / 2; // face up
    this.disc.position.set(x, 0.04, z);
    this.disc.material = this.discMat;

    for (const m of [this.ring, this.disc]) m.isPickable = false;
    glow.addIncludedOnlyMesh(this.ring);
  }

  /** t = time (s), inRange = the player can press Enter here now. */
  update(t: number, dt: number, inRange: boolean): void {
    this.active += ((inRange ? 1 : 0) - this.active) * Math.min(1, dt * 10);
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    const s = 1 + 0.06 * pulse + 0.12 * this.active;
    this.ring.scaling.set(s, 1, s);
    this.discMat.alpha = 0.12 + 0.1 * pulse + 0.25 * this.active;
    this.ringMat.emissiveColor = COLOR.scale(0.7 + 0.3 * pulse + 0.5 * this.active);
  }
}

export function createGlow(scene: Scene): GlowLayer {
  const glow = new GlowLayer('door-glow', scene, { mainTextureSamples: 2 });
  glow.intensity = 0.8;
  return glow;
}
