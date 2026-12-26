import type { Collider, World } from '@dimforge/rapier3d-compat';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { RAPIER, type HitInfo, type Hittable, type Vec3 } from '../../engine/index.ts';
import type { Materials, PropDef } from './defs.ts';

export type PropState = 'intact' | 'broken' | 'restoring' | 'gone';

const FLASH_TIME = 0.12;
const WOBBLE_TIME = 0.35;
/** How long the repair (ghost rebuild) and respawn pop-in take. */
const REPAIR_TIME = 2.2;
const POP_TIME = 0.35;
const GHOST = new Color3(0.4, 0.9, 1);
const FLASH = new Color3(1, 1, 1);

function mergeByMaterial(parts: Mesh[], root: TransformNode): Mesh[] {
  const groups = new Map<unknown, Mesh[]>();
  for (const m of parts) {
    const g = groups.get(m.material);
    if (g) g.push(m);
    else groups.set(m.material, [m]);
  }
  const out: Mesh[] = [];
  for (const g of groups.values()) {
    const merged = g.length > 1 ? Mesh.MergeMeshes(g, true, true) : null;
    if (!merged) {
      out.push(...g);
      continue;
    }
    merged.parent = root;
    merged.isPickable = false;
    out.push(merged);
  }
  return out;
}

/** A breakable object: a Hittable with HP, a static collider and a small state machine. */
export class Prop implements Hittable {
  readonly id: string;
  readonly radius: number;
  readonly halfHeight: number;
  readonly def: PropDef;
  state: PropState = 'intact';
  hp: number;
  /** Set when it breaks this tick; the feature spawns debris then clears it. */
  brokeBy: HitInfo | null = null;

  private readonly center: Vec3;
  private readonly collider: Collider;
  private readonly root: TransformNode;
  private readonly meshes: Mesh[];
  private timer = 0;
  private flash = 0;
  private wobble = 0;
  private wobbleDirX = 0;
  private wobbleDirZ = 0;

  constructor(id: string, def: PropDef, pos: Vec3, yaw: number, world: World, scene: Scene, mats: Materials) {
    this.id = id;
    this.def = def;
    this.hp = def.hp;
    const s = def.shape;
    this.halfHeight = s.hh;
    this.radius = s.type === 'box' ? Math.max(s.hw, s.hd) : s.r;
    this.center = { x: pos.x, y: pos.y + s.hh, z: pos.z };

    const desc =
      s.type === 'box' ? RAPIER.ColliderDesc.cuboid(s.hw, s.hh, s.hd) : RAPIER.ColliderDesc.cylinder(s.hh, s.r);
    this.collider = world.createCollider(
      desc
        .setTranslation(this.center.x, this.center.y, this.center.z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
    );

    this.root = new TransformNode(id, scene);
    // Build at the origin and bake parts that share a material into one mesh (fewer draw calls),
    // then move the whole thing into place.
    this.meshes = mergeByMaterial(def.build(this.root, mats), this.root);
    this.root.position.set(pos.x, pos.y, pos.z);
    this.root.rotation.y = yaw;
    for (const m of this.meshes) m.overlayColor = FLASH;
  }

  /** All meshes, e.g. to register shadows. */
  get parts(): readonly Mesh[] {
    return this.meshes;
  }

  // ---- Hittable ----
  position(): Vec3 {
    return this.center;
  }

  canBeHit(): boolean {
    return this.state === 'intact';
  }

  onHit(hit: HitInfo): void {
    if (this.state !== 'intact') return;
    this.hp -= hit.damage;
    this.flash = FLASH_TIME;
    this.wobble = WOBBLE_TIME;
    this.wobbleDirX = hit.dirX;
    this.wobbleDirZ = hit.dirZ;
    if (this.hp <= 0) this.break(hit);
  }

  // ---- Logic (fixed tick) ----
  /** `isClear` says nothing is standing where the prop would come back. */
  step(dt: number, isClear: () => boolean): void {
    this.flash = Math.max(0, this.flash - dt);
    this.wobble = Math.max(0, this.wobble - dt);
    if (this.state === 'broken') {
      this.timer -= dt;
      if (this.timer <= 0 && isClear()) this.startRestore();
    } else if (this.state === 'restoring') {
      this.timer += dt;
      const total = this.def.kind === 'recover' ? REPAIR_TIME : POP_TIME;
      if (this.timer >= total) this.finishRestore();
    }
  }

  // ---- Look (every frame) ----
  render(): void {
    if (this.state === 'broken' || this.state === 'gone') return;
    const r = this.root;
    if (this.state === 'restoring') {
      const t = this.def.kind === 'recover' ? this.timer / REPAIR_TIME : this.timer / POP_TIME;
      if (this.def.kind === 'recover') {
        // Ghost rebuild: grows up from the ground, glowing.
        r.scaling.set(1, Math.max(0.02, t), 1);
        this.overlay(GHOST, 0.6 * (1 - t) + 0.2);
        for (const m of this.meshes) m.visibility = 0.35 + 0.65 * t;
      } else {
        // Pop in with a little overshoot.
        const k = t < 1 ? 1 + Math.sin(t * Math.PI) * 0.25 : 1;
        const sc = Math.min(1, t * 1.4) * k;
        r.scaling.set(sc, sc, sc);
      }
      return;
    }
    r.scaling.set(1, 1, 1);
    // Wobble away from the hit, decaying.
    const w = this.wobble / WOBBLE_TIME;
    const a = Math.sin(w * Math.PI * 3) * 0.12 * w;
    r.rotation.x = a * this.wobbleDirZ;
    r.rotation.z = -a * this.wobbleDirX;
    this.overlay(FLASH, this.flash > 0 ? 0.7 : 0);
  }

  private overlay(color: Color3, alpha: number): void {
    for (const m of this.meshes) {
      m.renderOverlay = alpha > 0;
      m.overlayColor = color;
      m.overlayAlpha = alpha;
    }
  }

  private break(hit: HitInfo): void {
    this.brokeBy = hit;
    this.collider.setEnabled(false);
    this.root.setEnabled(false);
    if (this.def.kind === 'permanent') {
      this.state = 'gone';
      return;
    }
    this.state = 'broken';
    this.timer = this.def.delay;
  }

  private startRestore(): void {
    this.state = 'restoring';
    this.timer = 0;
    this.collider.setEnabled(true);
    this.root.rotation.x = this.root.rotation.z = 0;
    this.root.setEnabled(true);
    this.render();
  }

  private finishRestore(): void {
    this.state = 'intact';
    this.hp = this.def.hp;
    for (const m of this.meshes) m.visibility = 1;
    this.root.scaling.set(1, 1, 1);
    this.flash = FLASH_TIME * 2; // sparkle when done
  }
}
