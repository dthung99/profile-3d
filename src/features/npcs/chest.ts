import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { RAPIER, type GameContext, type HitInfo, type Hittable, type Vec3 } from '../../engine/index.ts';

const HP = 6;
const REFILL = 120;

/** The guarded treasure chest: smash it open for a pile of coins; it refills after a while. */
export class Chest implements Hittable {
  readonly id = 'chest';
  readonly radius = 0.7;
  readonly halfHeight = 0.6;
  private readonly at: Vec3;
  private readonly lid: TransformNode;
  private readonly glow: StandardMaterial;
  private hp = HP;
  private open = false;
  private timer = 0;
  private wobble = 0;
  private readonly onOpen: (at: Vec3) => void;

  constructor(ctx: GameContext, x: number, z: number, onOpen: (at: Vec3) => void) {
    this.at = { x, y: 0.5, z };
    this.onOpen = onOpen;
    const root = new TransformNode('chest', ctx.scene);
    root.position.set(x, 0, z);
    const mat = (hex: string) => {
      const m = new StandardMaterial(`chest-${hex}`, ctx.scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = Color3.Black();
      return m;
    };
    const wood = mat('#8d5524');
    const gold = mat('#ffd166');
    gold.emissiveColor = new Color3(0.4, 0.3, 0.05);
    this.glow = mat('#ffd166');
    this.glow.emissiveColor = new Color3(1, 0.8, 0.3);
    const part = (
      w: number,
      h: number,
      d: number,
      m: StandardMaterial,
      x0: number,
      y0: number,
      z0: number,
      p = root,
    ) => {
      const b = CreateBox('chest-part', { width: w, height: h, depth: d }, ctx.scene);
      b.material = m;
      b.parent = p;
      b.position.set(x0, y0, z0);
      b.isPickable = false;
      ctx.castShadow(b);
      b.receiveShadows = true;
      return b;
    };
    part(1.3, 0.7, 0.85, wood, 0, 0.35, 0);
    part(1.34, 0.08, 0.89, gold, 0, 0.12, 0);
    part(1.34, 0.08, 0.89, gold, 0, 0.6, 0);
    part(1.2, 0.05, 0.75, this.glow, 0, 0.71, 0); // treasure inside
    this.lid = new TransformNode('chest-lid', ctx.scene);
    this.lid.parent = root;
    this.lid.position.set(0, 0.7, -0.43);
    part(1.32, 0.3, 0.87, wood, 0, 0.15, 0.43, this.lid);
    part(0.16, 0.2, 0.06, gold, 0, 0.05, 0.88, this.lid);
    ctx.sim.world.createCollider(RAPIER.ColliderDesc.cuboid(0.65, 0.45, 0.43).setTranslation(x, 0.45, z));
    ctx.sim.hits.add(this);
  }

  position(): Vec3 {
    return this.at;
  }

  canBeHit(): boolean {
    return !this.open;
  }

  onHit(hit: HitInfo): void {
    if (this.open) return;
    this.hp -= hit.damage;
    this.wobble = 0.3;
    if (this.hp > 0) return;
    this.open = true;
    this.timer = REFILL;
    this.onOpen(this.at);
  }

  update(dt: number): void {
    if (this.open) {
      this.timer -= dt;
      this.lid.rotation.x = damp(this.lid.rotation.x, -1.9, dt);
      if (this.timer <= 0) {
        this.open = false;
        this.hp = HP;
      }
    } else this.lid.rotation.x = damp(this.lid.rotation.x, 0, dt);
    this.wobble = Math.max(0, this.wobble - dt);
    this.lid.position.y = 0.7 + Math.sin(this.wobble * 50) * this.wobble * 0.1;
  }
}

function damp(a: number, b: number, dt: number): number {
  return b + (a - b) * Math.exp(-6 * dt);
}
