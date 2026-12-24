import type { Collider, KinematicCharacterController, RigidBody } from '@dimforge/rapier3d-compat';
import {
  RAPIER,
  damp,
  turnTowards,
  type HitInfo,
  type Hittable,
  type Simulation,
  type Vec3,
} from '../../engine/index.ts';
import type { PlayerInput } from './input.ts';
import { PLAYER as P } from './tuning.ts';

export type PlayerState = 'idle' | 'walk' | 'run' | 'air' | 'dash' | 'punch' | 'hitstun' | 'knockdown' | 'getup';

/** Everything a view needs to draw the character. */
export interface PlayerSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: PlayerState;
  stateTime: number;
  combo: number;
}

const FREE_STATES: ReadonlySet<PlayerState> = new Set(['idle', 'walk', 'run', 'air']);

/**
 * The character's physics + action state machine. Pure simulation, no rendering.
 */
export class PlayerSim implements Hittable {
  readonly id: string;
  readonly radius = P.radius;
  readonly halfHeight = P.halfHeight + P.radius;

  state: PlayerState = 'idle';
  stateTime = 0;
  combo = 0; // 1..3 while punching
  yaw = 0;
  grounded = false;

  private vx = 0;
  private vy = 0;
  private vz = 0;
  private comboQueued = false;
  private dashCooldown = 0;
  private airDashUsed = false;
  private pendingHit: HitInfo | null = null;
  private readonly hitThisSwing = new Set<string>();

  private readonly sim: Simulation;
  private readonly spawn: Vec3;
  private readonly body: RigidBody;
  private readonly collider: Collider;
  private readonly controller: KinematicCharacterController;

  constructor(sim: Simulation, id: string, spawn: Vec3) {
    this.sim = sim;
    this.id = id;
    this.spawn = { ...spawn };
    this.body = sim.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z),
    );
    this.collider = sim.world.createCollider(RAPIER.ColliderDesc.capsule(P.halfHeight, P.radius), this.body);
    this.controller = sim.world.createCharacterController(0.02);
    this.controller.enableAutostep(0.35, 0.2, false);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    sim.hits.add(this);
  }

  // ---- Hittable ----
  position(): Vec3 {
    return this.body.translation();
  }

  canBeHit(): boolean {
    return this.state !== 'knockdown' && this.state !== 'getup'; // can't be hit while down
  }

  onHit(hit: HitInfo): void {
    this.pendingHit = hit; // applied at the start of our next step: order-independent
  }

  // ---- Simulation ----
  step(input: PlayerInput, dt: number): void {
    this.stateTime += dt;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.grounded) this.airDashUsed = false;
    if (this.pendingHit) this.applyHit(this.pendingHit);

    if (FREE_STATES.has(this.state)) this.stepFree(input, dt);
    else if (this.state === 'dash') this.stepDash();
    else if (this.state === 'punch') this.stepPunch(input, dt);
    else this.stepReaction(dt);

    this.move(dt);
  }

  snapshot(): PlayerSnapshot {
    const p = this.body.translation();
    return { x: p.x, y: p.y, z: p.z, yaw: this.yaw, state: this.state, stateTime: this.stateTime, combo: this.combo };
  }

  teleport(pos: Vec3, yaw: number): void {
    this.body.setTranslation(pos, true);
    this.body.setNextKinematicTranslation(pos);
    this.vx = this.vy = this.vz = 0;
    this.yaw = yaw;
    this.setState('idle');
  }

  dispose(): void {
    this.sim.hits.remove(this.id);
    this.sim.world.removeCharacterController(this.controller);
    this.sim.world.removeRigidBody(this.body);
  }

  // ---- States ----
  private stepFree(input: PlayerInput, dt: number): void {
    const len = Math.hypot(input.moveX, input.moveZ);
    const moving = len > 0.1;
    const speed = input.run ? P.runSpeed : P.walkSpeed;
    const tx = moving ? (input.moveX / len) * speed : 0;
    const tz = moving ? (input.moveZ / len) * speed : 0;
    const accel = this.grounded ? P.groundAccel : P.airAccel;
    this.vx = damp(this.vx, tx, accel, dt);
    this.vz = damp(this.vz, tz, accel, dt);
    if (moving) this.yaw = turnTowards(this.yaw, Math.atan2(input.moveX, input.moveZ), P.turnSpeed * dt);

    if (this.grounded && input.jump) {
      this.vy = P.jumpSpeed;
      this.grounded = false;
    }
    if (input.dash && this.dashCooldown === 0 && (this.grounded || !this.airDashUsed)) {
      return this.startDash(moving ? Math.atan2(input.moveX, input.moveZ) : this.yaw);
    }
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
    if (!this.grounded) this.airDashUsed = true;
  }

  private stepDash(): void {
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
    const me = this.position();
    const target = this.sim.hits.nearestInFront(me, this.yaw, P.aimRange, P.aimAngle, this.id);
    if (target) {
      const t = target.position();
      this.yaw = Math.atan2(t.x - me.x, t.z - me.z);
    }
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
      const me = this.position();
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      const center = { x: me.x + fx * P.punch.reach, y: me.y, z: me.z + fz * P.punch.reach };
      for (const target of this.sim.hits.sphere(center, P.punch.hitRadius, this.hitThisSwing)) {
        this.hitThisSwing.add(target.id);
        const tp = target.position();
        const dx = tp.x - me.x;
        const dz = tp.z - me.z;
        const d = Math.hypot(dx, dz) || 1;
        target.onHit({
          attackerId: this.id,
          dirX: dx / d,
          dirZ: dz / d,
          force: P.punch.force[i],
          damage: P.punch.damage[i],
          knockdown: this.combo === 3,
        });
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
    if (this.state === 'dash')
      this.vy = 0; // dashes fly straight
    else this.vy -= P.gravity * dt;
    this.controller.computeColliderMovement(this.collider, { x: this.vx * dt, y: this.vy * dt, z: this.vz * dt });
    const m = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.vy < 0) this.vy = 0;
    if (!this.grounded && this.vy > 0 && m.y < this.vy * dt * 0.5) this.vy = 0; // bonked a ceiling

    const p = this.body.translation();
    const next = { x: p.x + m.x, y: p.y + m.y, z: p.z + m.z };
    if (next.y < P.fallResetY) {
      Object.assign(next, this.spawn);
      this.vx = this.vy = this.vz = 0;
    }
    this.body.setNextKinematicTranslation(next);
  }
}
