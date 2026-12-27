import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { lerpAngle, type GameContext, type Vec3 } from '../../engine/index.ts';
import { ENEMY_PREFIX } from '../../contracts/game.ts';
import type { Looks } from './looks.ts';
import type { Loot } from './loot.ts';
import type { Weapons } from './weapons.ts';

type Kind = 'cat' | 'drone' | 'bug';

/**
 * The companion following you. Cat: fetches coins. Drone: points at rings you haven't read
 * and zaps enemies. Bug: just wiggles along (its power is a mod: no walls).
 */
export class Companion {
  readonly kind: Kind;
  private readonly node: TransformNode;
  private readonly body: TransformNode;
  private readonly arrow: TransformNode | null = null;
  private readonly ctx: GameContext;
  private readonly loot: Loot;
  private readonly weapons: Weapons;
  private x: number;
  private z: number;
  private y = 0;
  private yaw = 0;
  private t = 0;
  private cooldown = 0;
  private fetching: Vec3 | null = null;

  constructor(kind: Kind, ctx: GameContext, looks: Looks, loot: Loot, weapons: Weapons) {
    this.kind = kind;
    this.ctx = ctx;
    this.loot = loot;
    this.weapons = weapons;
    this.node = new TransformNode(`companion-${kind}`, ctx.scene);
    this.body = looks.companion(kind);
    this.body.parent = this.node;
    for (const m of this.body.getChildMeshes()) ctx.castShadow(m);
    if (kind === 'drone') {
      // A little glowing arrow on top that points to the nearest unread ring.
      this.arrow = new TransformNode('drone-arrow', ctx.scene);
      this.arrow.parent = this.node;
      const tip = looks.orb('#ffd166', 0.1);
      tip.parent = this.arrow;
      tip.position.set(0, 0.25, 0.32);
      const tail = looks.orb('#ffd166', 0.06);
      tail.parent = this.arrow;
      tail.position.set(0, 0.25, 0.16);
    }
    const p = ctx.actor.get()?.position() ?? { x: 0, y: 0, z: 0 };
    this.x = p.x - 1;
    this.z = p.z - 1;
  }

  /** Where the cat delivers coins (it counts as a collector). */
  position(): Vec3 {
    return { x: this.x, y: this.y + 0.4, z: this.z };
  }

  update(dt: number): void {
    const actor = this.ctx.actor.get();
    if (!actor) return;
    this.t += dt;
    const p = actor.position();
    const feet = p.y - 0.85;
    let tx = p.x - Math.sin(this.yaw) * 1.4 + 0.8;
    let tz = p.z - Math.cos(this.yaw) * 1.4;
    let speedK = 4;

    if (this.kind === 'cat') {
      // Chase a coin near you, else heel.
      if (!this.fetching || this.t % 1 < dt) this.fetching = this.loot.nearest(p, 9);
      if (this.fetching) {
        tx = this.fetching.x;
        tz = this.fetching.z;
        speedK = 6;
      }
    }
    const dx = tx - this.x;
    const dz = tz - this.z;
    const d = Math.hypot(dx, dz);
    // Too far (teleported): just appear next to you.
    if (Math.hypot(p.x - this.x, p.z - this.z) > 25) {
      this.x = p.x - 1;
      this.z = p.z - 1;
    } else if (d > 0.15) {
      const step = Math.min(d, d * speedK * dt + 0.02);
      this.x += (dx / d) * step;
      this.z += (dz / d) * step;
      this.yaw = lerpAngle(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 8));
    }
    const fly = this.kind === 'drone';
    const targetY = fly ? feet + 2.1 + Math.sin(this.t * 2) * 0.12 : feet;
    this.y += (targetY - this.y) * Math.min(1, dt * 6);
    this.node.position.set(this.x, this.y, this.z);
    this.node.rotation.y = this.yaw;
    // Little hop while walking; the bug wiggles.
    const moving = d > 0.4;
    this.body.position.y = !fly && moving ? Math.abs(Math.sin(this.t * 12)) * 0.08 : 0;
    this.body.rotation.y = this.kind === 'bug' ? Math.sin(this.t * 10) * 0.25 : 0;

    if (fly) this.drone(dt);
  }

  private drone(dt: number): void {
    const me = this.position();
    me.y = this.y;
    // Point at the nearest unread content ring.
    let best: Vec3 | null = null;
    let bd = 60;
    for (const s of this.ctx.interactions.all()) {
      if (s.kind === 'door' || this.ctx.interactions.isSeen(s.id)) continue;
      const d = Math.hypot(s.position.x - me.x, s.position.z - me.z);
      if (d < bd) {
        bd = d;
        best = s.position;
      }
    }
    if (this.arrow) {
      this.arrow.setEnabled(!!best);
      if (best) this.arrow.rotation.y = Math.atan2(best.x - me.x, best.z - me.z) - this.yaw;
    }
    // Zap the nearest enemy in range now and then.
    this.cooldown -= dt;
    if (this.cooldown > 0) return;
    let target: Vec3 | null = null;
    let td = 9;
    for (const h of this.ctx.sim.hits.all()) {
      if (!h.id.startsWith(ENEMY_PREFIX) || !h.canBeHit()) continue;
      const q = h.position();
      const d = Math.hypot(q.x - me.x, q.z - me.z);
      if (d < td) {
        td = d;
        target = q;
      }
    }
    if (target) {
      this.weapons.zap({ x: me.x, y: me.y - 0.3, z: me.z }, target);
      this.cooldown = 1.4;
    }
  }

  dispose(): void {
    this.node.dispose(false, true);
  }
}
