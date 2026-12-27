export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface HitInfo {
  attackerId: string;
  /** Horizontal push direction (normalized). */
  dirX: number;
  dirZ: number;
  force: number;
  /** HP removed from destructible targets. */
  damage: number;
  knockdown: boolean;
  /** Seconds the target can't move (frost). */
  stun?: number;
}

/** Anything that can be hit: players now, destructible objects later. */
export interface Hittable {
  readonly id: string;
  /** Horizontal radius and half height of the target's shape (around its center). */
  readonly radius: number;
  readonly halfHeight: number;
  position(): Vec3;
  canBeHit(): boolean;
  onHit(hit: HitInfo): void;
}

/** Registry + queries for hits. Hits are simple shapes, independent of animations. */
export class HitSystem {
  private readonly targets = new Map<string, Hittable>();

  add(t: Hittable): void {
    this.targets.set(t.id, t);
  }

  remove(id: string): void {
    this.targets.delete(id);
  }

  /** Targets overlapping a sphere, skipping ids in `exclude`. */
  sphere(center: Vec3, radius: number, exclude: ReadonlySet<string>): Hittable[] {
    const out: Hittable[] = [];
    for (const t of this.targets.values()) {
      if (exclude.has(t.id) || !t.canBeHit()) continue;
      const p = t.position();
      const horiz = Math.hypot(p.x - center.x, p.z - center.z);
      if (horiz <= radius + t.radius && Math.abs(p.y - center.y) <= radius + t.halfHeight) out.push(t);
    }
    return out;
  }

  all(): IterableIterator<Hittable> {
    return this.targets.values();
  }

  get(id: string): Hittable | undefined {
    return this.targets.get(id);
  }

  /** Nearest target within `range` and `maxAngle` of the facing direction (soft auto-aim). */
  nearestInFront(from: Vec3, yaw: number, range: number, maxAngle: number, excludeId: string): Hittable | null {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let best: Hittable | null = null;
    let bestDist = range;
    for (const t of this.targets.values()) {
      if (t.id === excludeId || !t.canBeHit()) continue;
      const p = t.position();
      const dx = p.x - from.x;
      const dz = p.z - from.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist || dist < 1e-4) continue;
      const angle = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / dist)));
      if (angle <= maxAngle) {
        best = t;
        bestDist = dist;
      }
    }
    return best;
  }
}
