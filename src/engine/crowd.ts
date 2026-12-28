import type { Vec3 } from './hits.ts';

/**
 * Collision groups for characters. Their movement queries skip other characters (no two
 * controllers fighting over the same overlap = no jitter); the Crowd pushes them apart instead.
 * Rapier groups: membership in the high 16 bits, filter in the low 16.
 */
const CHARACTER_BIT = 0x0002;
/** Put on a character's collider. */
export const CHARACTER_GROUPS = ((CHARACTER_BIT << 16) | 0xffff) >>> 0;
/** For ray casts that should only see characters (standing on someone's head). */
export const CHARACTERS_ONLY = ((0xffff << 16) | CHARACTER_BIT) >>> 0;
/** Pass to computeColliderMovement as filterGroups: hits everything but characters. */
export const MOVE_FILTER = ((0xffff << 16) | (0xffff & ~CHARACTER_BIT)) >>> 0; // unsigned for Rapier

export interface CrowdMember {
  readonly id: string;
  /** Body radius for pushing (m). */
  readonly radius: number;
  /** Heavier members get pushed less. */
  mass(): number;
  /** False to drop out for now (a ghost walking through things). */
  solid(): boolean;
  /** Body center. */
  position(): Vec3;
  /** Current horizontal velocity (m/s). */
  velocity(): { x: number; z: number };
  /** Extra velocity for the next step (m/s): add it to the move. */
  push(x: number, z: number): void;
}

/** How hard overlaps are pushed out (1/s): higher = stiffer. */
const STIFFNESS = 10;
/** Past this much overlap (m) both sides push back hard, whatever their mass: you can't run through
 * someone pinned against a wall. */
const SOFT_DEPTH = 0.15;
const HARD = 40;
/** Characters farther apart in height than this don't push (one jumped over the other). */
const MAX_DY = 1.4;

/** Soft collisions between characters: overlapping ones slide apart smoothly, momentum shared by mass. */
export class Crowd {
  private readonly members = new Map<string, CrowdMember>();

  add(m: CrowdMember): void {
    this.members.set(m.id, m);
  }

  remove(id: string): void {
    this.members.delete(id);
  }

  /** The solid member nearest (x, z) on the ground plane, other than `except`. */
  nearest(x: number, z: number, except: string): CrowdMember | null {
    let best: CrowdMember | null = null;
    let bd = Infinity;
    for (const m of this.members.values()) {
      if (m.id === except || !m.solid()) continue;
      const p = m.position();
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  step(): void {
    const all = [...this.members.values()].filter((m) => m.solid());
    for (let i = 0; i < all.length; i++) {
      const a = all[i]!;
      const pa = a.position();
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j]!;
        const pb = b.position();
        if (Math.abs(pa.y - pb.y) > MAX_DY) continue;
        let dx = pb.x - pa.x;
        let dz = pb.z - pa.z;
        const reach = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= reach * reach) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-4) {
          // Exactly on top of each other: pick any direction.
          dx = 1;
          dz = 0;
          d = 1;
        }
        const nx = dx / d;
        const nz = dz / d;
        const va = a.velocity();
        const vb = b.velocity();
        // Cancel the closing speed and ease the overlap out, split by mass.
        const closing = Math.max(0, (va.x - vb.x) * nx + (va.z - vb.z) * nz);
        const c = closing + (reach - d) * STIFFNESS;
        if (!Number.isFinite(c)) continue; // a broken velocity must never spread to others
        const ma = a.mass();
        const mb = b.mass();
        const ka = (c * mb) / (ma + mb);
        const kb = (c * ma) / (ma + mb);
        const hard = Math.max(0, reach - d - SOFT_DEPTH) * HARD * 0.5;
        a.push(-nx * (ka + hard), -nz * (ka + hard));
        b.push(nx * (kb + hard), nz * (kb + hard));
      }
    }
  }
}
