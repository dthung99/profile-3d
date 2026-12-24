import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../../engine/index.ts';

const GRAVITY = 18;
const LIFE = 2.2; // seconds before gone
const FADE = 0.8; // last seconds fade out

interface Piece {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinZ: number;
  half: number;
}

interface Burst {
  pieces: Piece[];
  age: number;
}

/** Visual-only debris: flies, bounces on the ground (y = 0), fades, is disposed. No physics bodies. */
export class Debris {
  private readonly bursts: Burst[] = [];
  private readonly scene: Scene;
  private seed = 1;
  /** One material per color, shared by all bursts (fading uses mesh.visibility). */
  private readonly mats = new Map<string, StandardMaterial>();

  constructor(scene: Scene) {
    this.scene = scene;
  }

  private rand(): number {
    // Small deterministic PRNG: no Math.random, same look every run.
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  spawn(at: Vec3, count: number, size: number, colors: string[], pushX: number, pushZ: number): void {
    const mats = colors.map((hex) => {
      let m = this.mats.get(hex);
      if (!m) {
        m = new StandardMaterial(`debris-${hex}`, this.scene);
        m.diffuseColor = Color3.FromHexString(hex);
        m.specularColor = Color3.Black();
        this.mats.set(hex, m);
      }
      return m;
    });
    const pieces: Piece[] = [];
    for (let i = 0; i < count; i++) {
      const s = size * (0.6 + this.rand() * 0.8);
      const mesh = CreateBox('debris', { width: s, height: s * (0.5 + this.rand()), depth: s }, this.scene);
      mesh.material = mats[i % mats.length]!;
      mesh.isPickable = false;
      mesh.position.set(at.x + (this.rand() - 0.5) * 0.5, at.y + this.rand() * 0.6, at.z + (this.rand() - 0.5) * 0.5);
      const a = this.rand() * Math.PI * 2;
      const out = 1.5 + this.rand() * 2.5;
      pieces.push({
        mesh,
        vx: Math.cos(a) * out + pushX * 3,
        vy: 3 + this.rand() * 4,
        vz: Math.sin(a) * out + pushZ * 3,
        spinX: (this.rand() - 0.5) * 16,
        spinZ: (this.rand() - 0.5) * 16,
        half: s / 2,
      });
    }
    this.bursts.push({ pieces, age: 0 });
  }

  update(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]!;
      b.age += dt;
      const alpha = Math.min(1, (LIFE - b.age) / FADE);
      for (const p of b.pieces) {
        p.mesh.visibility = alpha;
        p.vy -= GRAVITY * dt;
        const pos = p.mesh.position;
        pos.x += p.vx * dt;
        pos.y += p.vy * dt;
        pos.z += p.vz * dt;
        if (pos.y < p.half) {
          pos.y = p.half;
          p.vy = Math.abs(p.vy) * 0.35; // bounce
          p.vx *= 0.6;
          p.vz *= 0.6;
          p.spinX *= 0.6;
          p.spinZ *= 0.6;
        }
        p.mesh.rotation.x += p.spinX * dt;
        p.mesh.rotation.z += p.spinZ * dt;
      }
      if (b.age >= LIFE) {
        for (const p of b.pieces) p.mesh.dispose();
        this.bursts.splice(i, 1);
      }
    }
  }
}
