import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { GameContext, Vec3 } from '../../engine/index.ts';

const BONE = { speed: 13, life: 1.4, hitRadius: 0.6 };
const SOUND = [{ wave: 'triangle' as const, from: 500, to: 260, dur: 0.15, vol: 0.05 }];

interface Bone {
  mesh: InstancedMesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  damage: number;
  by: string;
}

/** Thrown bones (ranged skeletons): straight, dodgeable, pooled instances of one mesh. */
export class Bones {
  private readonly ctx: GameContext;
  private readonly base: Mesh;
  private readonly live: Bone[] = [];
  private readonly pool: InstancedMesh[] = [];

  constructor(ctx: GameContext) {
    this.ctx = ctx;
    this.base = CreateBox('npc-bone', { width: 0.1, height: 0.1, depth: 0.42 }, ctx.scene);
    const m = new StandardMaterial('npc-bone', ctx.scene);
    m.diffuseColor = Color3.FromHexString('#f1ead8');
    m.emissiveColor = new Color3(0.25, 0.22, 0.18);
    this.base.material = m;
    this.base.isPickable = false;
    this.base.isVisible = false;
  }

  throw(by: string, from: Vec3, to: Vec3, damage: number): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const mesh = this.pool.pop() ?? this.base.createInstance('npc-bone-i');
    mesh.setEnabled(true);
    mesh.position.set(from.x, from.y, from.z);
    this.live.push({
      mesh,
      ...from,
      vx: (dx / d) * BONE.speed,
      vy: (dy / d) * BONE.speed,
      vz: (dz / d) * BONE.speed,
      age: 0,
      damage,
      by,
    });
    this.ctx.sfx.play(...SOUND);
  }

  step(dt: number): void {
    const actor = this.ctx.actor.get();
    const target = actor ? this.ctx.sim.hits.get(actor.id) : undefined;
    const p = actor?.position();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i]!;
      b.age += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.rotation.set(b.age * 14, Math.atan2(b.vx, b.vz), 0);
      let done = b.age > BONE.life;
      if (!done && p && target?.canBeHit()) {
        const near = Math.hypot(p.x - b.x, p.z - b.z) < BONE.hitRadius && Math.abs(p.y - b.y) < 1.1;
        if (near) {
          const v = Math.hypot(b.vx, b.vz) || 1;
          target.onHit({
            attackerId: b.by,
            dirX: b.vx / v,
            dirZ: b.vz / v,
            force: 5,
            damage: b.damage,
            knockdown: false,
          });
          done = true;
        }
      }
      if (done) {
        b.mesh.setEnabled(false);
        this.pool.push(b.mesh);
        this.live.splice(i, 1);
      }
    }
  }
}
