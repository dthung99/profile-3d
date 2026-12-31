import type { Collider, KinematicCharacterController, RigidBody } from '@dimforge/rapier3d';
import {
  CHARACTER_GROUPS,
  MOVE_FILTER,
  CHARACTERS_ONLY,
  RAPIER,
  damp,
  turnTowards,
  type HitInfo,
  type Hittable,
  type Ground,
  type Simulation,
  type Vec3,
} from '../../engine/index.ts';
import { ENEMY_PREFIX, type Loadout, type Mods } from '../../contracts/game.ts';
import type { PlayerInput } from './input.ts';
import { MOVES, POUND, type MoveId } from './moves.ts';
import { PLAYER as P } from './tuning.ts';

/** Rays for the ground start this high: above the tallest world (Sky Isles' top is ~40 m). */
const GROUND_PROBE = 120;

export type PlayerState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'air'
  | 'dash'
  | 'punch'
  | 'swing'
  | 'heavy'
  | 'move'
  | 'hitstun'
  | 'knockdown'
  | 'getup'
  | 'dead';

/** Everything a view needs to draw the character. */
export interface PlayerSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: PlayerState;
  stateTime: number;
  combo: number;
  /** Blinking after a hit (can't be hurt). */
  blink: boolean;
  /** Holding jump in the air with wings, cape or jetpack. */
  floating: boolean;
  /** The equipped weapon's swing, while swinging. */
  move: string | null;
  /** The bare-hands move (state 'move'), and whether a ground pound is still diving. */
  special: MoveId | null;
  diving: boolean;
}

const FREE_STATES: ReadonlySet<PlayerState> = new Set(['idle', 'walk', 'run', 'air']);

/**
 * The character's physics + action state machine. Pure simulation, no rendering.
 */
/** Ray offsets (m) from your center for finding a head below you: center plus a small ring. */
const HEAD_RAYS: [number, number][] = [
  [0, 0],
  [0.22, 0],
  [-0.22, 0],
  [0, 0.22],
  [0, -0.22],
];

export class PlayerSim implements Hittable {
  readonly id: string;
  readonly radius = P.radius;
  readonly halfHeight = P.halfHeight + P.radius;

  state: PlayerState = 'idle';
  stateTime = 0;
  combo = 0; // 1..3 while punching
  /** The punch reached its hit moment this tick / where it landed (the feature draws them, then clears). */
  punchFired = false;
  readonly landed: { x: number; y: number; z: number; crit: boolean; damage: number }[] = [];
  yaw = 0;
  grounded = false;

  /** Equipment effects and weapon (set by the feature from ctx.state). */
  mods: Mods = {};
  weapon: Loadout['weapon'] = null;
  hp: number = P.hearts;
  /** A weapon swing reached its hit moment this tick (the feature emits it, then clears it). */
  swingFired = false;
  /** The heavy attack reached its hit moment this tick (with or without a weapon). */
  heavyFired = false;
  /** Current bare-hands move, and the one whose hit moment was reached this tick. */
  special: MoveId | null = null;
  moveFired: MoveId | null = null;
  private diving = false;
  private airSpun = false;
  /** Blocked a hit with the shield this tick. */
  shieldPopped = false;
  /** Wings stamina 0..1. */
  stamina = 1;
  /** Why we're dead: K (self) or out of hearts (hit). */
  deathCause: 'self' | 'hit' = 'self';
  private fired = false;
  private invuln = 0;
  private shieldCooldown = 0;
  private regenTime = 0;
  private airJumps = 0;
  /** Seconds since last on the ground (coyote time: you can still jump just after an edge). */
  private sinceGround = 0;
  /** Jump pressed a moment before landing: jump as soon as you touch down. */
  private jumpBuffer = 0;
  private heavyCooldown = 0;
  private airDashes = 0;
  private hoverLeft = 0;
  private floating = false;
  private jumpHeld = false;

  private vx = 0;
  /** Soft push from other characters this step (m/s, see Crowd). */
  private pushX = 0;
  private pushZ = 0;
  /** Seconds left of a grappling-hook zip (no friction, no gravity). */
  private zipLeft = 0;
  private vy = 0;
  private vz = 0;
  private comboQueued = false;
  private dashCooldown = 0;
  private pendingHit: HitInfo | null = null;
  private readonly hitThisSwing = new Set<string>();

  private readonly sim: Simulation;
  /** Where a fall (into water, off a sky island) puts you back: the spawn, then the last checkpoint. */
  checkpoint: Vec3;
  /** Set when a fall put us back at the checkpoint (the feature shows it, then clears). */
  fellBack = false;
  /** Set from outside (thin ice broke): next step goes back to the checkpoint. */
  plunge = false;
  /** Sound cues for the feature (it plays them, then clears): a jump (1 ground, 2 in the air), */
  jumped: 0 | 1 | 2 = 0;
  /** touching down at this speed (m/s), */
  impact = 0;
  /** and being thrown up by lava or a spring pad. */
  bounced: 'lava' | 'spring' | null = null;

  /** Standing on something slippery (ice). */
  get onIce(): boolean {
    return this.grounded && this.traction < 0.6;
  }
  /** Grip of what we stand on (1 = normal, low = ice). */
  private traction = 1;
  /** Thrown up by a spring or lava: the full arc, jump held or not. */
  private sprung = false;
  private readonly body: RigidBody;
  private readonly collider: Collider;
  private readonly controller: KinematicCharacterController;

  constructor(sim: Simulation, id: string, spawn: Vec3) {
    this.sim = sim;
    this.id = id;
    this.checkpoint = { ...spawn };
    this.body = sim.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z),
    );
    this.collider = sim.world.createCollider(
      RAPIER.ColliderDesc.capsule(P.halfHeight, P.radius).setCollisionGroups(CHARACTER_GROUPS),
      this.body,
    );
    this.controller = sim.world.createCharacterController(0.02);
    this.controller.enableAutostep(0.35, 0.2, false);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    sim.hits.add(this);
    sim.crowd.add({
      id,
      radius: P.radius + 0.05,
      mass: () => 2, // you shove harder than you get shoved
      solid: () => this.state !== 'dead' && !this.mods.noclip,
      position: () => this.body.translation(),
      velocity: () => ({ x: this.vx, z: this.vz }),
      push: (x, z) => {
        this.pushX += x;
        this.pushZ += z;
      },
    });
  }

  // ---- Hittable ----
  position(): Vec3 {
    return this.body.translation();
  }

  canBeHit(): boolean {
    // Not while down, dead or blinking after a hit.
    return this.state !== 'knockdown' && this.state !== 'getup' && this.state !== 'dead' && this.invuln <= 0;
  }

  onHit(hit: HitInfo): void {
    this.pendingHit = hit; // applied at the start of our next step: order-independent
  }

  get maxHp(): number {
    return P.hearts + (this.mods.hearts ?? 0);
  }

  get shieldReady(): boolean {
    return (this.mods.shield ?? 0) > 0 && this.shieldCooldown <= 0;
  }

  /** Drop dead where you stand. */
  kill(): void {
    if (this.state === 'dead') return;
    this.hp = 0;
    this.deathCause = 'self';
    this.vx = this.vz = 0;
    this.setState('dead');
  }

  /** Get `n` hearts back (not past full, not when dead). */
  heal(n: number): void {
    if (this.state !== 'dead') this.hp = Math.min(this.maxHp, this.hp + n);
  }

  /** Stand up somewhere, full hearts. */
  revive(pos: Vec3, yaw: number): void {
    this.teleport(pos, yaw);
    this.hp = this.maxHp;
    this.invuln = 2;
  }

  /**
   * Add velocity (blasts). With `hold` seconds it's a zip instead (grappling hook):
   * the velocity is set, and no friction or gravity slows it until it runs out or hits something.
   */
  impulse(x: number, y: number, z: number, hold = 0): void {
    if (this.state === 'dead') return;
    if (hold > 0) {
      this.vx = x;
      this.vz = z;
      this.vy = y;
      this.zipLeft = hold;
      this.grounded = false;
      return;
    }
    this.vx += x;
    this.vz += z;
    if (y) {
      this.vy = Math.max(this.vy, 0) + y;
      this.grounded = false;
    }
  }

  // ---- Simulation ----
  step(input: PlayerInput, dt: number): void {
    this.stateTime += dt;
    if (this.zipLeft > 0) {
      this.zipLeft -= dt;
      if (this.zipLeft <= 0) {
        // Arrived: brake, so the zip doesn't overshoot.
        this.zipLeft = 0;
        this.vx *= 0.2;
        this.vz *= 0.2;
        this.vy = Math.min(this.vy, 2);
      }
    }
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.heavyCooldown = Math.max(0, this.heavyCooldown - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.shieldCooldown = Math.max(0, this.shieldCooldown - dt);
    this.hp = Math.min(this.hp, this.maxHp);
    if (this.grounded) {
      this.airDashes = 0;
      this.airJumps = 0;
      this.airSpun = false;
      this.hoverLeft = this.mods.hover ?? 0;
      this.stamina = Math.min(1, this.stamina + dt / 2);
    }
    // Heart amulet: slowly heal.
    const regen = this.mods.regen ?? 0;
    if (regen > 0 && this.hp < this.maxHp && this.state !== 'dead') {
      this.regenTime += dt * regen;
      if (this.regenTime >= P.regenEvery) {
        this.regenTime = 0;
        this.hp++;
      }
    }
    if (this.pendingHit) this.applyHit(this.pendingHit);
    this.floating = false;

    if (FREE_STATES.has(this.state)) this.stepFree(input, dt);
    else if (this.state === 'dash') this.stepDash(input);
    else if (this.state === 'move') this.stepMove(dt);
    else if (this.state === 'punch') this.stepPunch(input, dt);
    else if (this.state === 'swing') this.stepSwing(dt);
    else if (this.state === 'heavy') this.stepHeavy(dt);
    else this.stepReaction(dt);

    this.move(dt);
  }

  snapshot(): PlayerSnapshot {
    const p = this.body.translation();
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: this.yaw,
      state: this.state,
      stateTime: this.stateTime,
      combo: this.combo,
      blink: this.invuln > 0 && this.state !== 'dead',
      floating: this.floating,
      move: this.state === 'swing' || this.state === 'heavy' ? (this.weapon?.move ?? null) : null,
      special: this.state === 'move' ? this.special : null,
      diving: this.state === 'move' && this.diving,
    };
  }

  teleport(pos: Vec3, yaw: number): void {
    this.body.setTranslation(pos, true);
    this.body.setNextKinematicTranslation(pos);
    this.vx = this.vy = this.vz = 0;
    this.zipLeft = 0;
    this.yaw = yaw;
    this.setState('idle');
  }

  dispose(): void {
    this.sim.hits.remove(this.id);
    this.sim.crowd.remove(this.id);
    this.sim.world.removeCharacterController(this.controller);
    this.sim.world.removeRigidBody(this.body);
  }

  // ---- States ----
  private stepFree(input: PlayerInput, dt: number): void {
    const len = Math.hypot(input.moveX, input.moveZ);
    const moving = len > 0.1;
    const speed = (input.run ? P.runSpeed : P.walkSpeed) * (this.mods.runMul ?? 1);
    const tx = moving ? (input.moveX / len) * speed : 0;
    const tz = moving ? (input.moveZ / len) * speed : 0;
    const accel = this.grounded
      ? P.groundAccel * this.traction
      : P.airAccel * (this.mods.glide || this.mods.fly ? 2 : 1);
    if (this.zipLeft <= 0) {
      this.vx = damp(this.vx, tx, accel, dt);
      this.vz = damp(this.vz, tz, accel, dt);
    }
    if (moving) this.yaw = turnTowards(this.yaw, Math.atan2(input.moveX, input.moveZ), P.turnSpeed * dt);

    this.jumpHeld = input.jumpHeld || input.jump;
    const jumpMul = this.mods.jumpMul ?? 1;
    this.jumpBuffer = input.jump ? P.jumpBuffer : Math.max(0, this.jumpBuffer - dt);
    const onGround = this.grounded || (this.sinceGround < P.coyoteTime && this.vy <= 0);
    if (this.jumpBuffer > 0 && onGround) {
      this.jumped = 1;
      this.vy = P.jumpSpeed * jumpMul;
      this.grounded = false;
      this.sinceGround = 1;
      this.jumpBuffer = 0;
    } else if (input.jump) {
      if (this.airJumps < (this.mods.airJumps ?? 0)) {
        this.airJumps++;
        this.jumped = 2;
        this.vy = P.jumpSpeed * 0.9 * jumpMul; // rocket sneakers
      }
    }
    if (!this.grounded && input.jumpHeld && !input.jump) this.stepFloat(dt);
    const maxAirDashes = 1 + (this.mods.airDashes ?? 0);
    if (input.dash && this.dashCooldown === 0 && (this.grounded || this.airDashes < maxAirDashes)) {
      return this.startDash(moving ? Math.atan2(input.moveX, input.moveZ) : this.yaw);
    }
    // A tool on X (grappling hook): X uses it, anywhere.
    if (input.heavy && this.weapon?.onX) return this.startSwing();
    // Moving or in the air: a move for the situation (see moves.ts).
    const pick = this.pickMove(input);
    if (pick) return this.startMove(pick);
    if (input.heavy && this.heavyCooldown === 0 && (this.grounded || this.melee)) return this.startHeavy();
    if (input.attack && this.melee) return this.startSwing();
    if (this.grounded && input.attack) return this.startPunch(1);

    const next: PlayerState = !this.grounded ? 'air' : !moving ? 'idle' : input.run ? 'run' : 'walk';
    if (next !== this.state) this.setState(next);
  }

  private startDash(yaw: number): void {
    this.setState('dash');
    this.yaw = yaw;
    this.vx = Math.sin(yaw) * P.dash.speed;
    this.vz = Math.cos(yaw) * P.dash.speed;
    this.vy = 0;
    this.dashCooldown = P.dash.cooldown;
    if (!this.grounded) this.airDashes++;
  }

  /** Holding jump in the air: wings fly up (stamina), jetpack hovers, cape glides down. */
  private stepFloat(dt: number): void {
    const m = this.mods;
    if (m.fly && this.stamina > 0) {
      this.vy = damp(this.vy, P.flySpeed, 6, dt);
      this.stamina = Math.max(0, this.stamina - dt / P.flyTime);
      this.floating = true;
    } else if (m.hover && this.hoverLeft > 0 && this.vy < 1) {
      this.vy = damp(this.vy, 0.4, 10, dt);
      this.hoverLeft -= dt;
      this.floating = true;
    } else if (m.glide && this.vy < -P.glideFall) {
      this.vy = -P.glideFall;
      this.floating = true;
    }
  }

  /** Weapon: one swing; the gear feature does the hitting at the hit moment. */
  private startSwing(): void {
    this.setState('swing');
    this.fired = false;
    this.aim(this.weapon?.range ?? P.aimRange);
  }

  /**
   * Auto-aim, the same for every attack: turn to the target closest to the line you face,
   * up to the attack's range (enemies first). Returns the new facing if it turned.
   */
  private aim(range: number): number | null {
    const me = this.position();
    const reach = Math.max(range, P.aimRange);
    const t = this.sim.hits.closestToPath(me, this.yaw, reach, P.aimWidth, this.id, ENEMY_PREFIX);
    if (!t) return null;
    const q = t.position();
    this.yaw = Math.atan2(q.x - me.x, q.z - me.z);
    return this.yaw;
  }

  /** Land a bare-hands hit. Big brain (crit mod): sometimes double damage and extra knockback. */
  private strike(target: Hittable, me: Vec3, damage: number, force: number, knockdown: boolean): void {
    const crit = Math.random() < (this.mods.crit ?? 0);
    const dmg = crit ? damage * 2 : damage;
    const tp = target.position();
    this.landed.push({ x: tp.x, y: tp.y, z: tp.z, crit, damage: dmg });
    const dx = tp.x - me.x;
    const dz = tp.z - me.z;
    const d = Math.hypot(dx, dz) || 1;
    target.onHit({
      attackerId: this.id,
      dirX: dx / d,
      dirZ: dz / d,
      force: crit ? force * 1.4 : force,
      damage: dmg,
      knockdown: knockdown || (crit && force >= 9),
      crit,
      stun: this.mods.freeze, // Frost charm
    });
  }

  /** The weapon used with C (null for bare hands or an X tool like the hook). */
  private get melee(): Loadout['weapon'] {
    return this.weapon && !this.weapon.onX ? this.weapon : null;
  }

  /** Which situational move C / X means right now (null = the normal punch / heavy / weapon). */
  private pickMove(input: PlayerInput): MoveId | null {
    if (!input.attack && !input.heavy) return null;
    const heavy = input.heavy;
    if (heavy && this.heavyCooldown > 0) return null;
    // Ground pound works with any weapon; the rest are bare hands.
    if (heavy && !this.grounded && this.state !== 'dash') return 'groundPound';
    if (this.melee) return null;
    if (this.state === 'dash') return heavy ? 'dashHeavy' : 'dashStrike';
    if (!this.grounded) return this.airSpun ? null : 'airSpin';
    if (this.state === 'run') return heavy ? 'runHeavy' : 'runStrike';
    return null;
  }

  private startMove(id: MoveId): void {
    const m = MOVES[id];
    this.setState('move');
    this.special = id;
    this.fired = false;
    this.hitThisSwing.clear();
    this.hitThisSwing.add(this.id);
    if (m.lift !== undefined) this.vy = m.lift;
    if (id === 'airSpin') this.airSpun = true;
    this.diving = id === 'groundPound';
    if (this.diving) this.vx = this.vz = this.vy = 0;
    // Soft auto-aim for forward moves.
    if (m.reach > 0) {
      const yaw = this.aim(P.aimRange);
      if (yaw !== null) {
        const speed = Math.hypot(this.vx, this.vz);
        this.vx = Math.sin(yaw) * speed;
        this.vz = Math.cos(yaw) * speed;
      }
    }
  }

  private stepMove(dt: number): void {
    const id = this.special!;
    const m = MOVES[id];
    if (this.diving) {
      // Ground pound: hang, then dive until we land (the move's clock starts on landing).
      this.vx = this.vz = 0;
      this.vy = this.stateTime < POUND.hang ? 0.5 : -POUND.dive;
      if (this.grounded && this.stateTime > POUND.hang) {
        this.diving = false;
        this.stateTime = 0;
      } else return;
    }
    const t = this.stateTime;
    this.vx = damp(this.vx, 0, m.friction, dt);
    this.vz = damp(this.vz, 0, m.friction, dt);
    if (!this.fired && t >= m.from) {
      this.fired = true;
      this.moveFired = id;
      if (m.boost) {
        this.vx = Math.sin(this.yaw) * m.boost;
        this.vz = Math.cos(this.yaw) * m.boost;
      }
    }
    if (t >= m.from && t <= m.to) {
      const me = this.position();
      const k = this.mods.reachMul ?? 1; // Long-arm charm
      const c = { x: me.x + Math.sin(this.yaw) * m.reach * k, y: me.y, z: me.z + Math.cos(this.yaw) * m.reach * k };
      for (const target of this.sim.hits.sphere(c, m.radius * k, this.hitThisSwing, P.reachUp)) {
        this.hitThisSwing.add(target.id);
        this.strike(target, me, m.damage, m.force, m.knockdown ?? false);
      }
    }
    if (t >= m.duration) {
      if (m.heavy) this.heavyCooldown = P.heavy.cooldown;
      this.setState(this.grounded ? 'idle' : 'air');
    }
  }

  /** Heavy attack: aim, wind up (slowed), then a forward hop and one big hit. */
  private startHeavy(): void {
    this.setState('heavy');
    this.fired = false;
    this.hitThisSwing.clear();
    this.hitThisSwing.add(this.id);
    this.aim((this.melee?.range ?? P.aimRange) * 1.3);
  }

  private stepHeavy(dt: number): void {
    const H = P.heavy;
    const t = this.stateTime;
    if (this.grounded) {
      this.vx = damp(this.vx, 0, t < H.windup ? 14 : 8, dt);
      this.vz = damp(this.vz, 0, t < H.windup ? 14 : 8, dt);
    }
    if (!this.fired && t >= H.windup) {
      this.fired = this.heavyFired = true;
      if (this.melee) this.swingFired = true;
      else {
        this.vx = Math.sin(this.yaw) * H.lunge;
        this.vz = Math.cos(this.yaw) * H.lunge;
      }
    }
    // Bare hands: a big slam in front of you.
    if (!this.melee && t >= H.windup && t <= H.activeTo) {
      const me = this.position();
      const k = this.mods.reachMul ?? 1; // Long-arm charm
      const center = {
        x: me.x + Math.sin(this.yaw) * H.reach * k,
        y: me.y,
        z: me.z + Math.cos(this.yaw) * H.reach * k,
      };
      for (const target of this.sim.hits.sphere(center, H.hitRadius * k, this.hitThisSwing, P.reachUp)) {
        this.hitThisSwing.add(target.id);
        this.strike(target, me, H.damage, H.force, true);
      }
    }
    if (t >= H.duration) {
      this.heavyCooldown = H.cooldown;
      this.setState(this.grounded ? 'idle' : 'air');
    }
  }

  private stepSwing(dt: number): void {
    const time = this.weapon?.time ?? 0.4;
    if (this.grounded && this.zipLeft <= 0) {
      this.vx = damp(this.vx, 0, 12, dt);
      this.vz = damp(this.vz, 0, 12, dt);
    }
    if (!this.fired && this.stateTime >= time * 0.4) this.fired = this.swingFired = true;
    if (this.stateTime >= time) this.setState(this.grounded ? 'idle' : 'air');
  }

  private stepDash(input: PlayerInput): void {
    const pick = this.pickMove(input);
    if (pick) return this.startMove(pick);
    if (this.stateTime < P.dash.duration) return;
    this.vx *= P.dash.endSpeedKeep;
    this.vz *= P.dash.endSpeedKeep;
    this.setState(this.grounded ? 'idle' : 'air');
  }

  private startPunch(combo: number): void {
    this.setState('punch');
    this.combo = combo;
    this.comboQueued = false;
    this.hitThisSwing.clear();
    this.hitThisSwing.add(this.id);

    // Soft auto-aim: turn toward the nearest target in front.
    this.aim(P.aimRange);
    this.vx = Math.sin(this.yaw) * P.punch.lunge;
    this.vz = Math.cos(this.yaw) * P.punch.lunge;
  }

  private stepPunch(input: PlayerInput, dt: number): void {
    const t = this.stateTime;
    const i = this.combo - 1;
    this.vx = damp(this.vx, 0, 10, dt);
    this.vz = damp(this.vz, 0, 10, dt);

    // Input buffer: a press any time during this swing queues the next hit.
    if (input.attack && this.combo < 3) this.comboQueued = true;

    if (t >= P.punch.activeFrom && t <= P.punch.activeTo) {
      if (t - dt < P.punch.activeFrom) this.punchFired = true;
      const me = this.position();
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      const k = this.mods.reachMul ?? 1; // Long-arm charm
      const center = { x: me.x + fx * P.punch.reach * k, y: me.y, z: me.z + fz * P.punch.reach * k };
      for (const target of this.sim.hits.sphere(center, P.punch.hitRadius * k, this.hitThisSwing, P.reachUp)) {
        this.hitThisSwing.add(target.id);
        this.strike(target, me, P.punch.damage[i], P.punch.force[i], this.combo === 3);
      }
    }

    if (t >= P.punch.duration[i]) {
      if (this.comboQueued) this.startPunch(this.combo + 1);
      else this.setState('idle');
    }
  }

  private stepReaction(dt: number): void {
    const f = Math.exp(-P.knockFriction * dt);
    this.vx *= f;
    this.vz *= f;
    if (this.state === 'hitstun' && this.stateTime >= P.hitstun) this.setState('idle');
    else if (this.state === 'knockdown' && this.stateTime >= P.knockdown && this.grounded) this.setState('getup');
    else if (this.state === 'getup' && this.stateTime >= P.getup) this.setState('idle');
  }

  private applyHit(hit: HitInfo): void {
    this.pendingHit = null;
    if (this.state === 'dead') return;
    const steady = !!this.mods.steady;
    if (this.shieldReady) {
      // Wizard hat / stone crown: the hit bounces off.
      this.shieldCooldown = steady ? P.shieldAfterHit : P.shieldEvery;
      this.shieldPopped = true;
      this.invuln = 0.5;
      return;
    }
    this.hp = Math.max(0, this.hp - Math.max(1, Math.round(hit.damage)));
    if (steady) this.shieldCooldown = P.shieldAfterHit; // any hit restarts the refill
    if (this.hp <= 0) {
      this.vx = hit.dirX * hit.force;
      this.vz = hit.dirZ * hit.force;
      this.deathCause = 'hit';
      this.setState('dead');
      return;
    }
    this.invuln = P.invuln;
    if (steady) return; // Stone crown: the heart goes, nothing else (no push, stun or knockdown)
    this.vx = hit.dirX * hit.force;
    this.vz = hit.dirZ * hit.force;
    this.vy = hit.knockdown ? P.knockLift : Math.max(this.vy, 0);
    this.grounded = this.grounded && !hit.knockdown;
    this.yaw = Math.atan2(-hit.dirX, -hit.dirZ); // face the attacker
    this.combo = 0;
    this.setState(hit.knockdown ? 'knockdown' : 'hitstun');
  }

  private setState(state: PlayerState): void {
    this.state = state;
    this.stateTime = 0;
    if (state !== 'punch') this.combo = 0;
  }

  // ---- Physics ----
  private move(dt: number): void {
    const pushX = this.pushX;
    const pushZ = this.pushZ;
    this.pushX = this.pushZ = 0;
    if (this.mods.noclip && this.state !== 'dead') return this.moveGhost(dt);
    if (this.state === 'dash' || (this.state === 'move' && this.special?.startsWith('dash')))
      this.vy = 0; // dashes fly straight
    else if (this.state === 'move' && this.diving) {
      /* the dive sets vy itself */
    } else this.fall(dt);
    const want = { x: (this.vx + pushX) * dt, y: this.vy * dt, z: (this.vz + pushZ) * dt };
    this.controller.computeColliderMovement(this.collider, want, undefined, MOVE_FILTER);
    const m = this.controller.computedMovement();
    // Touching only the ground (no walls): keep the exact horizontal move. The controller's ground
    // contact otherwise adds a tiny sideways nudge every step, and you drift on flat grass.
    let wall = false;
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const n = this.controller.computedCollision(i)?.normal1;
      if (n && n.y < 0.95) wall = true;
    }
    if (!wall) {
      m.x = want.x;
      m.z = want.z;
    }
    const wasGrounded = this.grounded;
    const fallSpeed = -this.vy;
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && !wasGrounded && fallSpeed > 2) this.impact = fallSpeed;
    this.sinceGround = this.grounded ? 0 : this.sinceGround + dt;
    if (this.grounded && this.vy < 0) this.vy = 0;
    const ground = this.grounded ? this.groundUnder() : undefined;
    this.traction = ground?.traction ?? 1;
    if (ground) this.standOn(ground, m, dt);
    // Bonked a ceiling (not just thrown up by a spring this step: that move comes next step).
    if (!this.grounded && !ground?.bounce && this.vy > 0 && m.y < this.vy * dt * 0.5) this.vy = 0;

    const p = this.body.translation();
    // Moves pass through characters (the Crowd slides them apart), but you can land on one's head.
    if (!this.grounded && this.vy <= 0) this.standOnHead(p, m, dt);
    const next = { x: p.x + m.x, y: p.y + m.y, z: p.z + m.z };
    if (next.y < P.fallResetY || this.plunge) this.fallBack(next);
    this.body.setNextKinematicTranslation(next);
  }

  /** Fell (into the sea, off a sky island): back to the last checkpoint. */
  private fallBack(next: Vec3): void {
    Object.assign(next, this.checkpoint);
    this.vx = this.vy = this.vz = 0;
    this.fellBack = true;
    this.plunge = false;
  }

  /** The special floor we stand on, if any (see Simulation.grounds). */
  private groundUnder(): Ground | undefined {
    if (!this.sim.grounds.size) return undefined;
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const c = this.controller.computedCollision(i);
      if (!c?.collider || (c.normal1?.y ?? 0) < 0.6) continue;
      const g = this.sim.grounds.get(c.collider.handle);
      if (g) return g;
    }
    // Snapped to the ground without touching it this step: look straight down.
    const p = this.body.translation();
    const hit = this.sim.world.castRay(
      new RAPIER.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 }),
      P.halfHeight + P.radius + 0.3,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      this.collider,
    );
    return hit ? this.sim.grounds.get(hit.collider.handle) : undefined;
  }

  /** Ride a moving floor, get thrown by a spring, burnt by lava. */
  private standOn(g: Ground, m: { x: number; y: number; z: number }, dt: number): void {
    g.onStand?.();
    if (g.velocity) {
      m.x += g.velocity.x * dt;
      m.y += Math.max(0, g.velocity.y) * dt; // going down, snap-to-ground follows
      m.z += g.velocity.z * dt;
    }
    if (g.bounce) {
      this.bounced = g.hurt ? 'lava' : 'spring';
      this.vy = g.bounce;
      this.sprung = true;
      this.grounded = false;
      // A ground pound counts as landed here (else it dives into the spring forever): slam, then fly.
      if (this.diving) {
        this.diving = false;
        this.stateTime = 0;
      }
      if (g.hurt && this.canBeHit())
        this.pendingHit = { attackerId: 'ground', dirX: 0, dirZ: 0, force: 0, damage: g.hurt, knockdown: false };
    }
  }

  /** Falling onto another character: stand on its head and ride along while it walks. */
  private standOnHead(p: Vec3, m: { x: number; y: number; z: number }, dt: number): void {
    const half = P.halfHeight + P.radius;
    let top = -Infinity;
    let hitX = 0;
    let hitZ = 0;
    for (const [ox, oz] of HEAD_RAYS) {
      const x = p.x + m.x + ox;
      const z = p.z + m.z + oz;
      const hit = this.sim.world.castRay(
        new RAPIER.Ray({ x, y: p.y, z }, { x: 0, y: -1, z: 0 }),
        half + 0.6,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        CHARACTERS_ONLY,
        this.collider,
        undefined,
        (c) => c.collisionGroups() === CHARACTER_GROUPS, // only characters, not default-group scenery
      );
      if (hit && p.y - hit.timeOfImpact > top) {
        top = p.y - hit.timeOfImpact;
        hitX = x;
        hitZ = z;
      }
    }
    const standY = top + half + 0.02;
    if (p.y + m.y > standY + 0.02) return; // still above it
    m.y = standY - p.y;
    this.vy = 0;
    this.grounded = true;
    this.airJumps = 0;
    this.airDashes = 0;
    const under = this.sim.crowd.nearest(hitX, hitZ, this.id);
    if (under) {
      const v = under.velocity();
      m.x += v.x * dt;
      m.z += v.z * dt;
    }
  }

  /** Height to stand at over (x, z): the ground top + half the capsule, or null over the void. */
  groundAt(x: number, z: number): number | null {
    const hit = this.sim.world.castRay(
      new RAPIER.Ray({ x, y: GROUND_PROBE, z }, { x: 0, y: -1, z: 0 }),
      GROUND_PROBE + 10,
      true,
      undefined,
      undefined,
      this.collider,
    );
    return hit ? GROUND_PROBE - hit.timeOfImpact + P.halfHeight + P.radius + 0.05 : null;
  }

  /** Gravity: stronger on the way down, and on the way up once jump is let go (short hop). */
  private fall(dt: number): void {
    if (this.zipLeft > 0) return;
    let g: number = P.gravity;
    if (this.vy <= 0) this.sprung = false;
    if (this.floating) g = P.floatGravity;
    else if (this.sprung) g = P.gravity;
    else if (this.vy < 0) g *= P.fallMul;
    else if (!this.jumpHeld || !FREE_STATES.has(this.state)) g *= P.jumpCutMul;
    this.vy = Math.max(this.vy - g * dt, -P.maxFall);
  }

  /** Pet bug: no walls. Only the ground (a ray down) stops you. */
  private moveGhost(dt: number): void {
    if (this.state !== 'dash') this.fall(dt);
    else this.vy = 0;
    const p = this.body.translation();
    const next = { x: p.x + this.vx * dt, y: p.y + this.vy * dt, z: p.z + this.vz * dt };
    const feet = P.halfHeight + P.radius;
    const hit = this.sim.world.castRay(
      new RAPIER.Ray({ x: next.x, y: p.y + 0.5, z: next.z }, { x: 0, y: -1, z: 0 }),
      40,
      false,
      undefined,
      undefined,
      this.collider,
    );
    const ground = hit ? p.y + 0.5 - hit.timeOfImpact : -Infinity;
    if (next.y - feet <= ground + 0.02) {
      next.y = ground + feet;
      if (this.vy < 0) this.vy = 0;
      this.grounded = true;
    } else this.grounded = false;
    if (next.y < P.fallResetY || this.plunge) this.fallBack(next);
    this.body.setNextKinematicTranslation(next);
  }
}
