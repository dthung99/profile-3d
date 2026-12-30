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
  /** A critical hit (graduation cap): enemies hit this way drop extra coins. */
  crit?: boolean;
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
  private readonly watchers: ((target: Hittable, hit: HitInfo) => void)[] = [];

  add(t: Hittable): void {
    // Every hit on a registered target is also reported to the watchers (charms, after the hit lands).
    const onHit = t.onHit.bind(t);
    t.onHit = (hit) => {
      onHit(hit);
      for (const w of this.watchers) w(t, hit);
    };
    this.targets.set(t.id, t);
  }

  /** Be told about every hit on any target, after it was applied. */
  watch(fn: (target: Hittable, hit: HitInfo) => void): void {
    this.watchers.push(fn);
  }

  remove(id: string): void {
    this.targets.delete(id);
  }

  /**
   * Targets overlapping a sphere, skipping ids in `exclude`.
   * `up`: extra reach above (the player's swings catch flyers just overhead).
   */
  sphere(center: Vec3, radius: number, exclude: ReadonlySet<string>, up = 0): Hittable[] {
    const out: Hittable[] = [];
    for (const t of this.targets.values()) {
      if (exclude.has(t.id) || !t.canBeHit()) continue;
      const p = t.position();
      const horiz = Math.hypot(p.x - center.x, p.z - center.z);
      const dy = p.y - center.y;
      if (horiz <= radius + t.radius && dy >= -(radius + t.halfHeight) && dy <= radius + t.halfHeight + up) out.push(t);
    }
    return out;
  }

  all(): IterableIterator<Hittable> {
    return this.targets.values();
  }

  get(id: string): Hittable | undefined {
    return this.targets.get(id);
  }

  /**
   * The target closest to a straight line ahead (auto-aim for every attack):
   * whatever is nearest to where you point, up to `range`, at most `width` to either side.
   * Nearness only breaks ties, so a crate beside you doesn't steal aim from an enemy straight ahead.
   * Ids starting with `prefer` (enemies) win over anything less than a metre closer to the line.
   */
  closestToPath(
    from: Vec3,
    yaw: number,
    range: number,
    width: number,
    excludeId: string,
    prefer?: string,
  ): Hittable | null {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let best: Hittable | null = null;
    let bestScore = Infinity;
    for (const t of this.targets.values()) {
      if (t.id === excludeId || !t.canBeHit()) continue;
      const p = t.position();
      const dx = p.x - from.x;
      const dz = p.z - from.z;
      const along = dx * fx + dz * fz;
      if (along < 0.3 || along > range) continue;
      const side = Math.abs(dx * fz - dz * fx);
      if (side > width) continue;
      const score = side + along * 0.05 - (prefer && t.id.startsWith(prefer) ? 1 : 0);
      if (score < bestScore) {
        best = t;
        bestScore = score;
      }
    }
    return best;
  }
}
