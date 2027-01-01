import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { heartMesh, type Vec3 } from '../../engine/index.ts';

interface Coin {
  mesh: InstancedMesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  value: number;
  age: number;
  /** Flying to a collector. */
  homing: boolean;
  floor: number;
  /** A heart (heals one) instead of a coin: only a hurt player picks it up. */
  heart: boolean;
}

/** Someone that picks up loot: coins within `radius`, hearts only when `hearts` is set. */
export interface Collector {
  p: Vec3;
  radius: number;
  hearts?: boolean;
}

const GRAVITY = 18;
/** Seconds a coin or heart lies around before it vanishes (it blinks for the last BLINK). */
const LIFETIME = 20;
const BLINK = 4;
const PICKUP = 1.2;

/** Coins that pop out of things, bounce, spin and fly to whoever collects them. */
export class Loot {
  private readonly coins: Coin[] = [];
  private readonly base: Mesh;
  private readonly big: Mesh;
  private readonly heartBase: Mesh;
  private t = 0;

  /** Top of whatever is below (x, y, z), or null over the void (see gear/index). */
  private readonly floorAt: (x: number, y: number, z: number) => number | null;

  constructor(scene: Scene, floorAt: (x: number, y: number, z: number) => number | null = () => 0) {
    this.floorAt = floorAt;
    const mat = new StandardMaterial('coin', scene);
    mat.diffuseColor = Color3.FromHexString('#ffd166');
    mat.emissiveColor = Color3.FromHexString('#b8860b').scale(0.6);
    mat.specularColor = new Color3(0.6, 0.5, 0.2);
    this.base = CreateCylinder('coin', { diameter: 0.34, height: 0.06, tessellation: 14 }, scene);
    this.base.rotation.x = Math.PI / 2;
    this.base.bakeCurrentTransformIntoVertices();
    this.base.material = mat;
    this.base.isPickable = false;
    this.base.setEnabled(false);
    this.big = this.base.clone('coin-big');
    this.big.scaling.setAll(1.6);
    this.big.bakeCurrentTransformIntoVertices();
    this.big.setEnabled(false);
    const pink = new StandardMaterial('loot-heart', scene);
    pink.diffuseColor = Color3.FromHexString('#ff4d6d');
    pink.emissiveColor = Color3.FromHexString('#ff4d6d').scale(0.45);
    pink.specularColor = Color3.Black();
    this.heartBase = heartMesh(scene, 'loot-heart', 0.42);
    this.heartBase.material = pink;
    this.heartBase.isPickable = false;
    this.heartBase.setEnabled(false);
  }

  get count(): number {
    return this.coins.length;
  }

  /** Pop a heart out at p. */
  dropHeart(p: Vec3): void {
    const a = Math.random() * Math.PI * 2;
    const mesh = this.heartBase.createInstance('loot-heart-i');
    mesh.isPickable = false;
    this.coins.push({
      mesh,
      x: p.x,
      y: p.y + 0.5,
      z: p.z,
      vx: Math.cos(a) * 1.5,
      vy: 6,
      vz: Math.sin(a) * 1.5,
      value: 1,
      age: 0,
      homing: false,
      floor: 0.2,
      heart: true,
    });
  }

  /** Pop `value` coins out at p (5-coins for big amounts). */
  drop(p: Vec3, value: number): void {
    let left = Math.max(1, Math.round(value));
    while (left > 0) {
      const v = left >= 10 ? 5 : 1;
      left -= v;
      const a = Math.random() * Math.PI * 2;
      const s = 1.5 + Math.random() * 2.5;
      const mesh = (v > 1 ? this.big : this.base).createInstance('coin-i');
      mesh.isPickable = false;
      this.coins.push({
        mesh,
        x: p.x,
        y: p.y + 0.3,
        z: p.z,
        vx: Math.cos(a) * s,
        vy: 5 + Math.random() * 3,
        vz: Math.sin(a) * s,
        value: v,
        age: 0,
        homing: false,
        floor: 0.2,
        heart: false,
      });
    }
  }

  /** Nearest coin to p (for the cat), or null. */
  nearest(p: Vec3, range: number): Vec3 | null {
    let best: Coin | null = null;
    let bd = range;
    for (const c of this.coins) {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd && c.age > 0.4 && !c.heart) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  /**
   * Move coins; those within `radius` of a collector fly to it and count.
   * Picked hearts go to `onHeart`.
   */
  update(dt: number, collectors: Collector[], onPick: (value: number) => void, onHeart: () => void = () => {}): void {
    this.t += dt;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]!;
      c.age += dt;
      let target: Vec3 | null = null;
      if (c.age > 0.5) {
        for (const col of collectors) {
          if (c.heart && !col.hearts) continue;
          if (Math.hypot(c.x - col.p.x, c.z - col.p.z) < Math.max(PICKUP, col.radius) && Math.abs(c.y - col.p.y) < 3) {
            target = col.p;
            c.homing = true;
            break;
          }
        }
      }
      if (target) {
        const dx = target.x - c.x;
        const dy = target.y - c.y;
        const dz = target.z - c.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 0.5) {
          if (c.heart) onHeart();
          else onPick(c.value);
          c.mesh.dispose();
          this.coins.splice(i, 1);
          continue;
        }
        const speed = 10 + c.age * 4;
        c.x += (dx / d) * speed * dt;
        c.y += (dy / d) * speed * dt;
        c.z += (dz / d) * speed * dt;
      } else {
        c.homing = false;
      }
      // Lying still: no physics, no floor ray (dozens of resting coins cost a ray each per frame).
      const resting = !target && c.vy === 0 && Math.abs(c.vx) + Math.abs(c.vz) < 0.05;
      if (!target && !resting) {
        c.vy -= GRAVITY * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        // Land on what's really below (a rock in a world, a roof), not the town's ground level.
        c.floor = (this.floorAt(c.x, c.y + 0.4, c.z) ?? -50) + 0.2;
        if (c.y < -3) c.age = LIFETIME + 1; // fell in the sea
        if (c.y < c.floor) {
          c.y = c.floor;
          c.vy = Math.abs(c.vy) > 2 ? -c.vy * 0.45 : 0;
          c.vx *= 0.6;
          c.vz *= 0.6;
        }
      }
      if (c.age > LIFETIME) {
        c.mesh.dispose();
        this.coins.splice(i, 1);
        continue;
      }
      c.mesh.isVisible = c.age < LIFETIME - BLINK || Math.sin(c.age * 18) > 0;
      const bob = c.vy === 0 && !c.homing ? Math.sin(this.t * 3 + i) * 0.06 + 0.12 : 0;
      c.mesh.position.set(c.x, c.y + bob, c.z);
      c.mesh.rotation.y = c.heart ? this.t * 2 : this.t * 4 + i;
    }
  }

  /** Grab every coin within r of p at once (boomerang). */
  grab(p: Vec3, r: number, onPick: (value: number) => void): void {
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]!;
      if (c.heart || Math.hypot(c.x - p.x, c.z - p.z) > r || Math.abs(c.y - p.y) > 2) continue;
      onPick(c.value);
      c.mesh.dispose();
      this.coins.splice(i, 1);
    }
  }
}
