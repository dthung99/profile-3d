import type { Collider, RigidBody, World } from '@dimforge/rapier3d';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import {
  CHARACTER_GROUPS,
  RAPIER,
  turnTowards,
  type CrowdMember,
  type HitInfo,
  type Hittable,
  type Vec3,
} from '../../engine/index.ts';
import { ENEMY_PREFIX, type CreatureKind, type CreatureSpawn } from '../../contracts/game.ts';
import type { Looks } from './looks.ts';

/** Seconds a flyer hangs still after a swoop (time to hit it). */
const FLYER_DAZE = 0.6;
const FREEZE_COOLDOWN = 3;

interface Stats {
  hp: number;
  coins: number;
  radius: number;
  half: number;
  scale: number;
  /** Notices you within this distance (m). */
  sight: number;
  /** Walking speed (m/s). */
  speed: number;
}

/**
 * How each kind grows with the world level (index 0..2 = level 1..3).
 * Small ones mostly get faster, tanks mostly tougher, shooters fire more often.
 */
const GROW: Record<CreatureKind, { hp: number[]; speed: number[] }> = {
  hopper: { hp: [1, 1.3, 1.7], speed: [1, 1.35, 1.6] },
  flyer: { hp: [1, 1.3, 1.7], speed: [1, 1.4, 1.7] },
  shooter: { hp: [1, 1.6, 2.5], speed: [1, 1.3, 1.6] }, // speed = fire rate
  charger: { hp: [1, 2, 3.2], speed: [1, 1.15, 1.3] },
  guardian: { hp: [1, 1.6, 2.5], speed: [1, 1.15, 1.3] },
};
const COINS = [1, 1.5, 2.5];

export const STATS: Record<CreatureKind, Stats> = {
  hopper: { hp: 3, coins: 4, radius: 0.45, half: 0.45, scale: 1, sight: 9, speed: 4 },
  shooter: { hp: 4, coins: 6, radius: 0.5, half: 0.75, scale: 1, sight: 17, speed: 0 },
  charger: { hp: 6, coins: 8, radius: 0.6, half: 0.65, scale: 1, sight: 11, speed: 2 },
  flyer: { hp: 3, coins: 6, radius: 0.5, half: 0.4, scale: 1.1, sight: 11, speed: 3 },
  guardian: { hp: 30, coins: 60, radius: 1.2, half: 1.7, scale: 1.25, sight: 15, speed: 2.4 },
};

type Mode = 'idle' | 'wander' | 'act' | 'windup' | 'dash' | 'recover' | 'swoop' | 'rise' | 'stunned' | 'dead';

/** What a creature can ask of the world (the feature answers). */
export interface CreatureWorld {
  /** The player's feet, when it can be attacked. */
  prey(): Vec3 | null;
  /** Hit the player (damage, push from `from`). */
  /** Hit the player (`by`: this creature's id, for the Thorn charm). */
  hurt(by: string, from: Vec3, damage: number, force: number, knockdown: boolean): void;
  shoot(from: Vec3, to: Vec3, c: Creature): void;
  slam(at: Vec3, c: Creature): void;
  /** ★★★ guardian: call `n` small hoppers in around `at`. */
  summon(at: Vec3, c: Creature, n: number): void;
}

/**
 * One enemy of the worlds. No pathfinding: it keeps to its spawn height and within `r` of
 * home (spawns sit on flat plates), so it never walks off a ledge. Body is a merged instance.
 */
export class Creature implements Hittable {
  readonly id: string;
  readonly spawn: CreatureSpawn;
  /** This level's numbers (STATS grown by GROW). */
  stats: Stats;
  /** World level 0..2 (= 1..3): more health, speed and attacks. */
  level = 0;
  /** Speed (or fire rate) multiplier for this level. */
  private pace = 1;
  /** Hearts per hit (★★★ guardian: 2). */
  damage = 1;
  readonly radius: number;
  readonly halfHeight: number;
  readonly root: TransformNode;
  readonly crowd: CrowdMember;
  hp: number;
  mode: Mode = 'idle';
  active = true;
  /** Seconds since death (the feature removes and later respawns it). */
  deadFor = 0;
  crits = 0;
  onHurt: () => void = () => {};
  onDeath: () => void = () => {};
  /** Froze (true) or thawed (false), for the ice burst. */
  onFreeze: (on: boolean) => void = () => {};

  private x: number;
  private y: number;
  private z: number;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private pushX = 0;
  private pushZ = 0;
  private yaw = Math.random() * 6.28;
  private t = Math.random() * 2;
  private timer = 1 + Math.random() * 2;
  private cool = 1 + Math.random();
  private target: Vec3 = { x: 0, y: 0, z: 0 };
  private hitDone = false;
  private squash = 0;
  private stun = 0;
  /** After a freeze, a while before the next can land (no freezing a boss forever). */
  private thaw = 0;
  private daze = 0;
  /** Shooter: shots left in this burst, and the gap to the next. */
  private burst = 0;
  private burstGap = 0;
  /** Hopper: hops since the last long leap. Charger / guardian: the dash turned once already. */
  private hops = 0;
  private turned = false;
  /** Flyer ★★★: time to the next dropped rock. Guardian ★★★: a second leap is coming. */
  private rockCool = 2;
  private combo = false;
  /** A summoned small hopper (never calls friends itself). */
  minion = false;
  /** ★★★ hoppers and chargers: already called a friend this life (they come in groups). */
  private called = false;
  private ring: InstancedMesh | null = null;
  private ice: InstancedMesh | null = null;
  private readonly looks: Looks;
  private readonly body: RigidBody;
  private readonly collider: Collider;
  private readonly mesh: InstancedMesh;
  private readonly wings: InstancedMesh[] = [];

  constructor(spawn: CreatureSpawn, looks: Looks, scene: Scene, world: World) {
    this.spawn = spawn;
    this.stats = { ...STATS[spawn.kind] };
    this.id = `${ENEMY_PREFIX}${spawn.id}`;
    this.hp = this.stats.hp;
    this.radius = this.stats.radius;
    this.halfHeight = this.stats.half;
    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.looks = looks;
    this.root = new TransformNode(`creature-${spawn.id}`, scene);
    this.mesh = looks.body(spawn.kind, spawn.skin).createInstance(`c-${spawn.id}`);
    this.mesh.parent = this.root;
    this.mesh.isPickable = false;
    this.root.scaling.setAll(this.stats.scale);
    if (spawn.kind === 'flyer') {
      for (const side of [-1, 1]) {
        const w = looks.wing(spawn.skin).createInstance(`cw-${spawn.id}-${side}`);
        w.parent = this.root;
        w.position.set(side * 0.3, 0.1, 0);
        w.scaling.x = side;
        this.wings.push(w);
      }
    }
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.x, this.y + this.halfHeight, this.z),
    );
    const h = Math.max(0.05, this.halfHeight - this.radius);
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(h, this.radius).setCollisionGroups(CHARACTER_GROUPS),
      this.body,
    );
    const heavy = spawn.kind === 'guardian' || spawn.kind === 'shooter';
    this.crowd = {
      id: this.id,
      radius: this.radius,
      mass: () => (heavy ? 8 : 1),
      solid: () => this.active && this.mode !== 'dead' && spawn.kind !== 'flyer',
      position: () => ({ x: this.x, y: this.y + this.halfHeight, z: this.z }),
      velocity: () => ({ x: this.vx, z: this.vz }),
      push: (x, z) => {
        this.pushX += x;
        this.pushZ += z;
      },
    };
  }

  // ---- Hittable ----
  position(): Vec3 {
    return { x: this.x, y: this.y + this.halfHeight, z: this.z };
  }

  feet(): Vec3 {
    return { x: this.x, y: this.y, z: this.z };
  }

  canBeHit(): boolean {
    return this.active && this.mode !== 'dead';
  }

  onHit(hit: HitInfo): void {
    if (!this.canBeHit()) return;
    this.hp -= hit.damage;
    if (hit.crit) this.crits++;
    const k = this.spawn.kind === 'guardian' ? 0.25 : 1;
    this.vx = hit.dirX * hit.force * k;
    this.vz = hit.dirZ * hit.force * k;
    this.squash = 0.25;
    this.onHurt();
    if (this.hp <= 0) {
      this.mode = 'dead';
      this.frozen(false, true);
      this.deadFor = 0;
      this.collider.setEnabled(false);
      this.onDeath();
      return;
    }
    if (hit.stun && this.thaw <= 0) {
      this.stun = hit.stun;
      this.thaw = hit.stun + FREEZE_COOLDOWN;
      this.mode = 'stunned';
      this.frozen(true);
    } else if (this.mode === 'stunned') {
      // Still frozen: the hit lands, the ice holds.
    } else if (this.spawn.kind !== 'guardian' && this.mode !== 'dash') {
      // Stagger a moment, then turn on you.
      this.mode = 'recover';
      this.timer = 0.4;
    }
  }

  /** Show or hide the ice block around the creature. */
  private frozen(on: boolean, quiet = false): void {
    if (on !== !!this.ice?.isEnabled() && !quiet) this.onFreeze(on);
    if (on && !this.ice) {
      this.ice = this.looks.ice().createInstance(`ice-${this.id}`);
      this.ice.parent = this.root;
      const k = 1 / this.stats.scale; // the root is scaled; the block is sized in meters
      this.ice.scaling.set(this.radius * 2.6 * k, this.halfHeight * 2.3 * k, this.radius * 2.6 * k);
      this.ice.position.y = this.halfHeight * k;
    }
    this.ice?.setEnabled(on);
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.root.setEnabled(on && !this.gone());
    this.collider.setEnabled(on && this.mode !== 'dead');
  }

  dispose(world: World): void {
    world.removeRigidBody(this.body);
    this.root.dispose();
  }

  // ---- Brain ----
  step(dt: number, w: CreatureWorld): void {
    this.t += dt;
    this.squash = Math.max(0, this.squash - dt);
    if (this.mode === 'dead') {
      this.deadFor += dt;
      return;
    }
    const s = this.spawn;
    const prey = w.prey();
    const dx = prey ? prey.x - this.x : 0;
    const dz = prey ? prey.z - this.z : 0;
    const dist = prey ? Math.hypot(dx, dz) : Infinity;
    // Only notices you on (or near) its own level: a flyer looks down, the rest look across.
    const level = prey ? prey.y - s.y : 0;
    const sees =
      prey !== null &&
      dist < this.stats.sight &&
      (s.kind === 'flyer' ? level > -14 && level < 3 : Math.abs(level) < (s.kind === 'shooter' ? 9 : 3.5));
    this.cool -= dt;
    this.timer -= dt;
    this.thaw -= dt;

    if (this.mode === 'stunned') {
      this.stun -= dt;
      if (this.stun <= 0) {
        this.mode = 'idle';
        this.frozen(false);
      }
      this.slide(dt, 0);
      return;
    }

    if (this.level === 2 && sees && !this.called && !this.minion && (s.kind === 'hopper' || s.kind === 'charger')) {
      this.called = true;
      w.summon(this.feet(), this, 1);
    }
    switch (s.kind) {
      case 'hopper':
        this.hopper(dt, w, prey, sees, dist);
        break;
      case 'shooter':
        if (sees && prey) {
          this.face(dx, dz, dt, 5);
          // Level 2: a 3-shot burst; level 3: 4 shots.
          this.burstGap -= dt;
          if (this.cool <= 0) {
            this.cool = 2.1 / this.pace;
            this.burst = [1, 3, 4][this.level]!;
            this.burstGap = 0;
          }
          if (this.burst > 0 && this.burstGap <= 0) {
            this.burst--;
            this.burstGap = 0.2;
            this.squash = 0.15;
            w.shoot({ x: this.x, y: this.y + 0.9 * this.stats.scale, z: this.z }, { ...prey, y: prey.y + 0.9 }, this);
          }
        } else this.face(Math.sin(this.t * 0.4), Math.cos(this.t * 0.4), dt, 1);
        break;
      case 'charger':
        this.charger(dt, w, prey, sees, dist, dx, dz);
        break;
      case 'flyer':
        this.flyer(dt, w, prey, sees);
        break;
      case 'guardian':
        this.guardian(dt, w, prey, sees, dist, dx, dz);
        break;
    }
  }

  private hopper(dt: number, w: CreatureWorld, prey: Vec3 | null, sees: boolean, dist: number): void {
    const s = this.spawn;
    const airborne = this.y > s.y + 0.001 || this.vy > 0;
    if (airborne) {
      this.vy -= 30 * dt;
      this.y += this.vy * dt;
      this.slide(dt, 0);
      if (this.y <= s.y) {
        this.y = s.y;
        this.vy = 0;
        this.vx *= 0.3;
        this.vz *= 0.3;
        this.squash = 0.18;
        if (prey && dist < 1.4 && Math.abs(prey.y - s.y) < 1.2) w.hurt(this.id, this.feet(), this.damage, 7, false);
        // Level 3: a quick second hop right after landing near you.
        if (this.level === 2 && sees && this.hops % 2 === 1) this.timer = 0.12;
      }
      return;
    }
    if (this.mode === 'recover' && this.timer > 0) return this.slide(dt, 6);
    if (this.timer > 0) return this.slide(dt, 8);
    // Hop: at you when it sees you (short and quick), else somewhere around home.
    let gx: number;
    let gz: number;
    let leap = false;
    if (sees && prey) {
      gx = prey.x;
      gz = prey.z;
      this.timer = 0.55 / this.pace;
      this.hops++;
      // Level 2+: every third hop is a long leap at you (from up to ~5 m).
      leap = this.level > 0 && this.hops % 3 === 0 && dist > 2.6;
    } else {
      const a = Math.random() * Math.PI * 2;
      gx = s.x + Math.cos(a) * s.r * Math.random();
      gz = s.z + Math.sin(a) * s.r * Math.random();
      this.timer = 1.2 + Math.random() * 1.5;
    }
    const ddx = gx - this.x;
    const ddz = gz - this.z;
    const d = Math.hypot(ddx, ddz) || 1;
    const reach = Math.min(d, leap ? 5.5 : sees ? 2.6 : 1.8);
    const air = leap ? 0.7 : 0.55;
    this.vx = (ddx / d) * (reach / air);
    this.vz = (ddz / d) * (reach / air);
    this.vy = leap ? 10.5 : 8;
    this.y = s.y + 0.002;
    this.yaw = Math.atan2(ddx, ddz);
  }

  private charger(
    dt: number,
    w: CreatureWorld,
    prey: Vec3 | null,
    sees: boolean,
    dist: number,
    dx: number,
    dz: number,
  ): void {
    switch (this.mode) {
      case 'windup':
        this.squash = 0.1;
        if (prey) this.face(dx, dz, dt, 6);
        if (this.timer <= 0) {
          this.mode = 'dash';
          this.timer = 0.9;
          this.hitDone = false;
          this.turned = false;
          const v = 13 * [1, 1.3, 1.5][this.level]!;
          this.vx = Math.sin(this.yaw) * v;
          this.vz = Math.cos(this.yaw) * v;
        }
        return this.slide(dt, 10);
      case 'dash': {
        // Level 2+: halfway through, the charge turns once toward you.
        if (this.level > 0 && !this.turned && this.timer < 0.5 && prey && !this.hitDone) {
          this.turned = true;
          const v = Math.hypot(this.vx, this.vz);
          const d = dist || 1;
          this.vx = (dx / d) * v;
          this.vz = (dz / d) * v;
          this.yaw = Math.atan2(dx, dz);
        }
        this.x += this.vx * dt;
        this.z += this.vz * dt;
        const out = this.clampHome(1.5);
        if (!this.hitDone && prey && dist < this.radius + 0.7 && Math.abs(prey.y - this.spawn.y) < 1.4) {
          this.hitDone = true;
          w.hurt(this.id, this.feet(), this.damage, 13, true);
        }
        if (this.timer <= 0 || out) {
          this.mode = 'recover';
          this.timer = 1.3;
          this.squash = 0.2;
          // Level 3: the charge ends in a ground slam (jump the ring).
          if (this.level === 2) w.slam(this.feet(), this);
        }
        return;
      }
      case 'recover':
        if (this.timer <= 0) this.mode = 'idle';
        return this.slide(dt, 5);
    }
    if (sees && prey && this.cool <= 0 && dist > 1.5) {
      this.mode = 'windup';
      this.timer = 0.75 / this.pace;
      this.cool = 2.2 / this.pace;
      return;
    }
    if (sees && prey) this.face(dx, dz, dt, 4);
    this.wander(dt);
  }

  private flyer(dt: number, w: CreatureWorld, prey: Vec3 | null, sees: boolean): void {
    const s = this.spawn;
    if (this.mode === 'swoop') {
      const tx = this.target.x - this.x;
      const ty = this.target.y - this.y;
      const tz = this.target.z - this.z;
      const d = Math.hypot(tx, ty, tz);
      const v = 11 * this.pace; // level 2+: a faster dive
      if (d < 0.6 || this.timer <= 0) {
        this.mode = 'rise';
        this.timer = 2.5;
        this.daze = FLYER_DAZE;
      } else {
        this.x += (tx / d) * v * dt;
        this.y += (ty / d) * v * dt;
        this.z += (tz / d) * v * dt;
        this.yaw = Math.atan2(tx, tz);
      }
      if (!this.hitDone && prey && Math.hypot(prey.x - this.x, prey.y + 0.8 - this.y, prey.z - this.z) < 1.1) {
        this.hitDone = true;
        w.hurt(this.id, this.feet(), this.damage, 9, false);
        this.mode = 'rise';
        this.timer = 2.5;
        this.daze = FLYER_DAZE;
      }
      return;
    }
    // Dazed right after a swoop: hangs low for a moment, your window to hit it.
    if (this.daze > 0) {
      this.daze -= dt;
      return;
    }
    // Circle home at its own height (rise back there after a swoop).
    const a = this.t * 0.7 + (s.id.length % 7);
    const r = Math.max(1.5, s.r);
    const hx = s.x + Math.cos(a) * r;
    const hz = s.z + Math.sin(a) * r;
    const hy = s.y + Math.sin(this.t * 1.7) * 0.4;
    const k = 1 - Math.exp(-(this.mode === 'rise' ? 1.8 : 3) * dt);
    this.x += (hx - this.x) * k;
    this.y += (hy - this.y) * k;
    this.z += (hz - this.z) * k;
    this.face(hx - this.x || -Math.sin(a), hz - this.z || Math.cos(a), dt, 4);
    // Level 3: drops a rock on you while it circles.
    this.rockCool -= dt;
    if (this.level === 2 && sees && prey && this.rockCool <= 0) {
      this.rockCool = 2.5;
      w.shoot({ x: this.x, y: this.y - 0.3, z: this.z }, { ...prey, y: prey.y + 0.5 }, this);
    }
    if (this.mode === 'rise' && this.timer > 0) return;
    this.mode = 'idle';
    if (sees && prey && this.cool <= 0) {
      this.mode = 'swoop';
      this.timer = 2.2;
      this.cool = 3.5 / this.pace;
      this.hitDone = false;
      this.target = { x: prey.x, y: prey.y + 0.7, z: prey.z };
    }
  }

  private guardian(
    dt: number,
    w: CreatureWorld,
    prey: Vec3 | null,
    sees: boolean,
    dist: number,
    dx: number,
    dz: number,
  ): void {
    const s = this.spawn;
    if (this.mode === 'windup') {
      // A leap: up, then the slam (a shockwave you jump over).
      this.vy -= 30 * dt;
      this.y += this.vy * dt;
      if (this.y <= s.y) {
        this.y = s.y;
        this.vy = 0;
        this.squash = 0.3;
        w.slam(this.feet(), this);
        // Level 3: leaps again straight away (a double slam).
        if (this.level === 2 && !this.combo) {
          this.combo = true;
          this.vy = 9;
          this.y = s.y + 0.01;
          return;
        }
        this.combo = false;
        this.mode = 'recover';
        this.timer = 1.1;
      }
      return;
    }
    if (this.mode === 'dash') {
      // Level 2+: a charge across the arena.
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      const out = this.clampHome(2.5);
      if (!this.hitDone && prey && dist < this.radius + 0.8 && Math.abs(prey.y - s.y) < 1.8) {
        this.hitDone = true;
        w.hurt(this.id, this.feet(), this.damage, 14, true);
      }
      if (this.timer <= 0 || out) {
        this.mode = 'recover';
        this.timer = 1.2;
        this.squash = 0.2;
      }
      return;
    }
    if (this.mode === 'act') {
      // ★★★: a fast spin with arms out (a 3 m ring hurts once; jump or back off).
      this.yaw += dt * 18;
      if (!this.hitDone && this.timer < 0.6 && prey && dist < 3.2 && Math.abs(prey.y - s.y) < 1.6) {
        this.hitDone = true;
        w.hurt(this.id, this.feet(), this.damage, 12, true);
      }
      if (this.timer <= 0) {
        this.mode = 'recover';
        this.timer = 1;
      }
      return;
    }
    if (this.mode === 'recover') {
      if (this.timer <= 0) this.mode = 'idle';
      return this.slide(dt, 4);
    }
    if (!sees || !prey) return this.wander(dt);
    this.face(dx, dz, dt, 3);
    // ★★★: calls two small hoppers every 12 s.
    if (this.level === 2) {
      this.rockCool -= dt;
      if (this.rockCool <= 0) {
        this.rockCool = 12;
        this.squash = 0.3;
        w.summon(this.feet(), this, 2);
      }
    }
    if (this.cool <= 0) {
      this.cool = (dist < 2.5 ? 1.6 : 3.4) / this.pace;
      if (this.level === 2 && dist < 3.5 && Math.random() < 0.5) {
        // Spin: a short tell (squash), then 1.1 s of spinning.
        this.mode = 'act';
        this.timer = 1.1;
        this.hitDone = false;
        this.squash = 0.3;
      } else if (dist < 2.6) {
        // A swipe at close range.
        this.squash = 0.2;
        w.hurt(this.id, this.feet(), this.damage, 11, true);
      } else if (this.level > 0 && dist > 4.5 && Math.random() < 0.45) {
        this.mode = 'dash';
        this.timer = 0.8;
        this.hitDone = false;
        const d = dist || 1;
        this.vx = (dx / d) * 12;
        this.vz = (dz / d) * 12;
        this.squash = 0.15;
      } else {
        this.mode = 'windup';
        this.vy = 10;
        this.y = s.y + 0.01;
      }
      return;
    }
    // Walk at you, but stay on the arena.
    const d = dist || 1;
    if (dist > 2.2) {
      this.vx = (dx / d) * this.stats.speed;
      this.vz = (dz / d) * this.stats.speed;
    }
    this.slide(dt, 4);
  }

  private wander(dt: number): void {
    const s = this.spawn;
    if (s.r <= 0 || this.stats.speed <= 0) return this.slide(dt, 6);
    if (this.mode !== 'wander' && this.timer <= 0) {
      const a = Math.random() * Math.PI * 2;
      const r = s.r * Math.sqrt(Math.random());
      this.target = { x: s.x + Math.cos(a) * r, y: s.y, z: s.z + Math.sin(a) * r };
      this.mode = 'wander';
    }
    if (this.mode === 'wander') {
      const tx = this.target.x - this.x;
      const tz = this.target.z - this.z;
      const d = Math.hypot(tx, tz);
      if (d < 0.3) {
        this.mode = 'idle';
        this.timer = 1.5 + Math.random() * 2.5;
      } else {
        this.vx = (tx / d) * this.stats.speed * 0.6;
        this.vz = (tz / d) * this.stats.speed * 0.6;
        this.face(tx, tz, dt, 4);
      }
    }
    this.slide(dt, this.mode === 'wander' ? 0 : 6);
  }

  /** Move by velocity (+ crowd pushes), brake by `drag`, keep near home. */
  private slide(dt: number, drag: number): void {
    this.x += (this.vx + this.pushX) * dt;
    this.z += (this.vz + this.pushZ) * dt;
    this.pushX = this.pushZ = 0;
    const k = Math.exp(-drag * dt);
    this.vx *= k;
    this.vz *= k;
    this.clampHome(this.spawn.kind === 'guardian' ? 2.5 : 1);
  }

  /** Back inside home's circle; true if it had strayed out. */
  private clampHome(extra: number): boolean {
    const s = this.spawn;
    const max = s.r + extra;
    const dx = this.x - s.x;
    const dz = this.z - s.z;
    const d = Math.hypot(dx, dz);
    if (d <= max) return false;
    this.x = s.x + (dx / d) * max;
    this.z = s.z + (dz / d) * max;
    return true;
  }

  private face(dx: number, dz: number, dt: number, rate: number): void {
    if (Math.abs(dx) + Math.abs(dz) < 1e-6) return;
    this.yaw = turnTowards(this.yaw, Math.atan2(dx, dz), rate * dt);
  }

  /** After the sim step: the physics body follows. */
  sync(): void {
    if (this.mode !== 'dead')
      this.body.setNextKinematicTranslation({ x: this.x, y: this.y + this.halfHeight, z: this.z });
  }

  render(): void {
    const sc = this.stats.scale;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
    if (this.mode === 'dead') {
      // Shrunk away: off until it comes back (it still counts down its return meanwhile).
      if (this.gone() === this.root.isEnabled(false)) this.root.setEnabled(!this.gone());
      const k = Math.max(0, 1 - this.deadFor / 0.45);
      this.root.scaling.set(sc * (1 + (1 - k) * 0.5) * k, sc * k * k, sc * (1 + (1 - k) * 0.5) * k);
      this.root.rotation.y = this.yaw + this.deadFor * 12;
      return;
    }
    const sq = this.squash > 0 ? Math.sin((this.squash / 0.25) * Math.PI) * 0.25 : 0;
    let bob = 0;
    if (this.spawn.kind === 'flyer') {
      const flap = Math.sin(this.t * (this.mode === 'swoop' ? 9 : 16)) * 0.7;
      this.wings[0]!.rotation.z = -flap;
      this.wings[1]!.rotation.z = flap;
    } else if (this.spawn.kind !== 'hopper' && this.spawn.kind !== 'shooter') {
      const moving = Math.hypot(this.vx, this.vz) > 0.4;
      bob = moving ? Math.abs(Math.sin(this.t * 9)) * 0.08 : 0;
    }
    if (this.mode === 'windup' && this.spawn.kind === 'charger') this.root.rotation.z = Math.sin(this.t * 50) * 0.06;
    else this.root.rotation.z = 0;
    if (this.mode === 'stunned') this.root.rotation.z = Math.sin(this.t * 30) * 0.03;
    this.mesh.position.y = bob;
    this.root.scaling.set(sc * (1 + sq * 0.6), sc * (1 - sq), sc * (1 + sq * 0.6));
  }

  /**
   * Switch to a world level (0..2): new numbers and a rank ring. The living stay where they are
   * at the new full health; the beaten stay beaten (they come back later at the new level).
   */
  setLevel(level: number): void {
    const k = this.spawn.kind;
    const base = STATS[k];
    this.level = level;
    this.pace = GROW[k].speed[level]!;
    this.stats = {
      ...base,
      hp: Math.round(base.hp * GROW[k].hp[level]!),
      speed: base.speed * this.pace,
      coins: Math.round(base.coins * COINS[level]!),
    };
    this.damage = k === 'guardian' && level === 2 ? 2 : 1;
    if (level > 0 && !this.ring) {
      this.ring = this.looks.rankRing(level).createInstance(`ring-${this.id}`);
      this.ring.parent = this.root;
    } else if (this.ring) {
      this.ring.dispose();
      this.ring = level > 0 ? this.looks.rankRing(level).createInstance(`ring-${this.id}`) : null;
      if (this.ring) this.ring.parent = this.root;
    }
    if (this.ring) {
      const sc = 1 / this.stats.scale;
      this.ring.scaling.setAll(this.radius * 1.7 * sc);
      this.ring.position.y = 0.03 * sc;
    }
    if (this.mode !== 'dead') this.hp = this.stats.hp;
  }

  /** A summoned minion: small and frail (call after setLevel / revive). */
  shrink(k: number): void {
    this.stats = { ...this.stats, scale: this.stats.scale * k, hp: Math.max(1, Math.ceil(this.stats.hp * k)) };
    this.hp = this.stats.hp;
  }

  /** Gone with no corpse (a minion not yet called, or sent away). */
  vanish(): void {
    this.mode = 'dead';
    this.deadFor = 99;
    this.frozen(false, true);
    this.collider.setEnabled(false);
  }

  /** Back to life at `at` (summoned). */
  reviveAt(at: Vec3): void {
    Object.assign(this.spawn, { x: at.x, y: at.y, z: at.z });
    this.revive();
    this.timer = 0.5;
  }

  /** Dead and shrunk to nothing: nothing to draw. */
  private gone(): boolean {
    return this.mode === 'dead' && this.deadFor > 0.5;
  }

  /** Back to life at home (full health). */
  revive(): void {
    const s = this.spawn;
    this.x = s.x;
    this.y = s.y;
    this.z = s.z;
    this.vx = this.vy = this.vz = 0;
    this.hp = this.stats.hp;
    this.crits = 0;
    this.mode = 'idle';
    this.timer = 1;
    this.burst = 0;
    this.combo = false;
    this.called = false;
    this.rockCool = this.spawn.kind === 'guardian' ? 6 : 2;
    this.frozen(false, true);
    this.root.setEnabled(this.active);
    this.collider.setEnabled(this.active);
    this.body.setTranslation({ x: s.x, y: s.y + this.halfHeight, z: s.z }, true);
  }
}
