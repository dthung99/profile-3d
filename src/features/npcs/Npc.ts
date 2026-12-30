import type { Collider, KinematicCharacterController, RigidBody, World } from '@dimforge/rapier3d';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import {
  CHARACTER_GROUPS,
  MOVE_FILTER,
  RAPIER,
  damp,
  turnTowards,
  type CrowdMember,
  type HitInfo,
  type Hittable,
  type Models,
  type Vec3,
} from '../../engine/index.ts';
import { ENEMY_PREFIX } from '../../contracts/game.ts';
import { RANK, type NpcDef } from './defs.ts';

type State = 'idle' | 'wander' | 'chase' | 'windup' | 'recover' | 'hurt' | 'frozen' | 'flee' | 'home' | 'talk' | 'dead';

/** What an NPC can ask of the world (the feature answers). */
export interface NpcWorld {
  /** The player, if it may be attacked right now (alive, not in a safe zone). */
  prey(): Vec3 | null;
  /** The player's position, whatever the mode (townsfolk look at you, thieves run). */
  player(): Vec3 | null;
  /** Hit the player if it's within `radius` of `at`. */
  strike(by: string, at: Vec3, radius: number, damage: number, dirX: number, dirZ: number): void;
  /** Throw a bone from `from` toward `to` (ranged fighters). */
  throw(by: string, from: Vec3, to: Vec3, damage: number): void;
  drop(at: Vec3, coins: number): void;
  say(npc: Npc, html: string, seconds: number): void;
  isSafe(x: number, z: number): boolean;
}

const RADIUS = 0.35;
const HALF = 0.5;
const GRAVITY = 25;
const ATTACK_RANGE = 1.5;
/** Ranged fighters keep this far from you (m). */
const KEEP_AWAY = { min: 6, max: 9 };
const HUNT_RANGE = 70;
const AGGRO_TIME = 12;
const CLIPS: Partial<Record<State, { clip: string; loop: boolean }>> = {
  idle: { clip: 'Idle', loop: true },
  talk: { clip: 'Idle', loop: true },
  wander: { clip: 'Walking_A', loop: true },
  home: { clip: 'Walking_A', loop: true },
  chase: { clip: 'Running_A', loop: true },
  flee: { clip: 'Running_A', loop: true },
  recover: { clip: 'Idle', loop: true },
  hurt: { clip: 'Hit_A', loop: false },
  dead: { clip: 'Death_A', loop: false },
};
const FLASH = new Color3(1, 1, 1);
const ICE = new Color3(0.45, 0.8, 1);
const ANGRY = new Color3(1, 0.25, 0.2);

/** One street character: a small kinematic body, a brain and an animated KayKit model. */
export class Npc implements Hittable {
  readonly id: string;
  readonly radius = RADIUS + 0.1;
  readonly halfHeight = HALF + RADIUS;
  readonly def: NpcDef;
  readonly root: TransformNode;
  home: { x: number; z: number; r: number };
  state: State = 'idle';
  hp: number;
  /** Paused far from the camera (no sim, hidden). */
  active = true;
  /** Dead long enough: the feature may remove it. */
  gone = false;
  /** 0..2 = ★..★★★ (fighters only). */
  readonly rank: number;
  /** This one's numbers: the def, grown by its rank. */
  readonly stats: {
    walk: number;
    run: number;
    damage: number;
    windup: number;
    cooldown: number;
    coins: number;
    reach: number;
    height: number;
  };
  /** ★★★ Minion: the second hit of the double hit is coming. */
  private combo = false;

  private t = 0;
  private yaw = Math.random() * 6.28;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private goal: { x: number; z: number } | null = null;
  private aggro = 0;
  private cooldown = 0;
  /** Soft push from other characters this step (m/s, see Crowd). */
  private pushX = 0;
  private pushZ = 0;
  private stun = 0;
  /** After a freeze, a while before the next can land (3 s after it ends). */
  private thaw = 0;
  private flash = 0;
  private lineAt = -1e9;
  private lineIndex = Math.floor(Math.random() * 3);
  private readonly body: RigidBody;
  private readonly collider: Collider;
  private readonly controller: KinematicCharacterController;
  private readonly world: World;
  private readonly clips = new Map<string, AnimationGroup>();
  private readonly meshes: AbstractMesh[];
  private current: AnimationGroup | null = null;
  /** In the camera's view (last frame). Off screen: hidden, animation paused, so it costs nothing. */
  private onScreen = true;
  /** Friendly marker over townsfolk heads (can't be attacked). */
  private marker: AbstractMesh | null = null;

  constructor(
    n: number,
    def: NpcDef,
    pos: Vec3,
    home: { x: number; z: number; r: number },
    models: Models,
    world: World,
    controller: KinematicCharacterController,
    rank = 0,
  ) {
    this.id = `${def.brain === 'townsfolk' ? 'npc-' : ENEMY_PREFIX}${def.id}-${n}`;
    this.def = def;
    this.rank = rank;
    const speed = (def.grow?.speed ?? RANK.speed)[rank]!;
    this.stats = {
      walk: def.walk * speed,
      run: def.run * speed,
      damage: def.damage * RANK.damage[rank]!,
      windup: def.windup * RANK.windup[rank]!,
      cooldown: def.cooldown * RANK.cooldown[rank]!,
      coins: Math.round(def.coins * RANK.coins[rank]!),
      reach: (def.reach ?? ATTACK_RANGE) + (def.style === 'ranged' ? 0 : RANK.reach[rank]!),
      height: def.height * RANK.size[rank]!,
    };
    this.hp = def.hp * (def.grow?.hp ?? RANK.hp)[rank]!;
    this.home = home;
    this.world = world;
    this.controller = controller;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y + HALF + RADIUS, pos.z),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF, RADIUS).setCollisionGroups(CHARACTER_GROUPS),
      this.body,
    );
    const name = `npc-${n}`;
    const model = models.spawnSync(def.model, name, { height: this.stats.height, clone: true });
    this.root = model.root;
    // Rank marks: a silver (★★) or gold (★★★) ring at the feet, and a crown for ★★★.
    if (rank > 0) {
      const scene = this.root.getScene();
      const ring = rankRing(scene, rank).createInstance(`npc-ring-${n}`);
      ring.parent = this.root;
      ring.position.y = 0.04;
      if (rank === 2) {
        const crown = rankCrown(scene).createInstance(`npc-crown-${n}`);
        crown.parent = this.root;
        crown.position.y = this.stats.height + 0.12;
      }
    }
    if (def.brain === 'townsfolk') {
      this.marker = friendlyGem(this.root.getScene()).createInstance(`npc-gem-${n}`);
      this.marker.parent = this.root;
      this.marker.position.y = this.stats.height + 0.45;
    }
    this.meshes = model.meshes;
    for (const m of this.meshes) {
      m.alwaysSelectAsActiveMesh = false; // rest-pose bounds are close enough to cull by
      m.isPickable = false;
      m.overlayAlpha = 0.6;
    }
    for (const g of model.animations) {
      g.stop();
      this.clips.set(g.name.slice(name.length + 1), g);
    }
    this.play('Idle', true);
    this.crowd = this.makeCrowd();
  }

  // ---- Crowd: characters push each other softly ----
  readonly crowd: CrowdMember;
  private makeCrowd(): CrowdMember {
    return {
      id: this.id,
      radius: RADIUS + 0.05,
      mass: () => (this.state === 'dead' ? 0.6 : 1), // bodies slide easily
      solid: () => this.active,
      position: () => this.body.translation(),
      velocity: () => ({ x: this.vx, z: this.vz }),
      push: (x, z) => {
        this.pushX += x;
        this.pushZ += z;
      },
    };
  }

  // ---- Hittable ----
  position(): Vec3 {
    return this.body.translation();
  }

  canBeHit(): boolean {
    return this.def.brain !== 'townsfolk' && this.state !== 'dead' && this.active;
  }

  /** Set by the feature: called when this NPC dies. */
  onDeath: () => void = () => {};
  /** Set by the feature: hit by the player. */
  onHurt: () => void = () => {};
  /** Froze (true) or thawed (false), for the ice burst. */
  onFreeze: (on: boolean) => void = () => {};
  private ice: InstancedMesh | null = null;

  /** Critical hits taken: each one adds the base coin drop again (up to ×3). */
  crits = 0;

  onHit(hit: HitInfo): void {
    if (!this.canBeHit()) return;
    this.hp -= hit.damage;
    if (hit.crit) this.crits++;
    this.vx = hit.dirX * hit.force;
    this.vz = hit.dirZ * hit.force;
    if (hit.knockdown) this.vy = 5;
    this.flash = 0.15;
    this.aggro = AGGRO_TIME;
    this.onHurt();
    if (this.hp <= 0) {
      this.set('dead');
      this.ice?.setEnabled(false);
      this.onDeath();
      return;
    }
    if (hit.stun && this.thaw <= 0) {
      this.stun = hit.stun;
      this.thaw = hit.stun + 3;
      this.set('frozen');
      this.frozen(true);
    } else if (this.state === 'frozen') {
      // Still frozen: the hit lands, the ice holds.
    } else if (hit.damage >= 0.5) this.set('hurt');
  }

  // ---- Brain + movement (fixed tick) ----
  step(dt: number, w: NpcWorld): void {
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.aggro = Math.max(0, this.aggro - dt);
    this.thaw -= dt;
    const me = this.position();
    const d = this.def;
    let speed = 0;
    let face: { x: number; z: number } | null = null;

    switch (this.state) {
      case 'dead':
        if (this.t > 4) this.gone = true;
        break;
      case 'frozen':
        this.stun -= dt;
        if (this.stun <= 0) {
          this.set('chase');
          this.frozen(false);
        }
        break;
      case 'hurt':
        if (this.t > 0.4) this.set(d.brain === 'thief' ? 'flee' : 'chase');
        break;
      case 'windup': {
        const prey = w.prey();
        if (prey) face = prey;
        if (this.t >= this.stats.windup) {
          this.attack(me, prey, w);
          this.cooldown = this.stats.cooldown;
          // ★★★ Minion: a quick second hit right after the first.
          if (d.id === 'minion' && this.rank === 2 && !this.combo) {
            this.combo = true;
            this.set('windup');
            this.t = this.stats.windup - 0.3;
          } else {
            this.combo = false;
            this.set('recover');
          }
        }
        break;
      }
      case 'recover':
        if (this.t > 0.6) this.set('chase');
        break;
      default:
        ({ speed, face } = this.think(dt, me, w));
    }

    // Steer
    let tx = 0,
      tz = 0;
    if (face && speed > 0) {
      const dx = face.x - me.x;
      const dz = face.z - me.z;
      const len = Math.hypot(dx, dz) || 1;
      tx = (dx / len) * speed;
      tz = (dz / len) * speed;
    }
    const busy = this.state === 'hurt' || this.state === 'dead' || this.state === 'frozen';
    if (!busy) {
      this.vx = damp(this.vx, tx, 8, dt);
      this.vz = damp(this.vz, tz, 8, dt);
    } else {
      this.vx = damp(this.vx, 0, 4, dt);
      this.vz = damp(this.vz, 0, 4, dt);
    }
    if (face && this.state !== 'frozen' && this.state !== 'dead') {
      this.yaw = turnTowards(this.yaw, Math.atan2(face.x - me.x, face.z - me.z), 10 * dt);
    }
    this.vy -= GRAVITY * dt;
    const want = { x: (this.vx + this.pushX) * dt, y: this.vy * dt, z: (this.vz + this.pushZ) * dt };
    this.pushX = this.pushZ = 0;
    this.controller.computeColliderMovement(this.collider, want, undefined, MOVE_FILTER);
    const m = this.controller.computedMovement();
    if (this.controller.computedGrounded() && this.vy < 0) this.vy = 0;
    const next = { x: me.x + m.x, y: me.y + m.y, z: me.z + m.z };
    if (next.y < -10) Object.assign(next, { x: this.home.x, y: 1, z: this.home.z });
    this.body.setNextKinematicTranslation(next);
  }

  /** The hit at the end of a wind-up, by fighting style (★★★ adds a special). */
  private attack(me: Vec3, prey: Vec3 | null, w: NpcWorld): void {
    const s = this.stats;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    if (this.def.style === 'ranged') {
      if (!prey) return;
      const from = { x: me.x + fx * 0.5, y: me.y + 0.6, z: me.z + fz * 0.5 };
      // ★★★: three bones in a fan.
      const spread = this.rank === 2 ? [-0.3, 0, 0.3] : [0];
      for (const a of spread) {
        const dx = prey.x - from.x;
        const dz = prey.z - from.z;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        w.throw(
          this.id,
          from,
          { x: from.x + dx * c - dz * sn, y: prey.y + 0.3, z: from.z + dx * sn + dz * c },
          s.damage,
        );
      }
      return;
    }
    if (this.def.style === 'lunge') {
      // Step in with the swing.
      this.vx = fx * 9;
      this.vz = fz * 9;
      // ★★★ Guard: the swing slams the ground all around.
      if (this.rank === 2) {
        w.strike(this.id, me, 3, s.damage, fx, fz);
        return;
      }
    }
    const ahead = Math.max(0.9, s.reach - 0.6);
    w.strike(this.id, { x: me.x + fx * ahead, y: me.y, z: me.z + fz * ahead }, 1.0, s.damage, fx, fz);
  }

  /** The free states: decide where to go and how fast. */
  private think(dt: number, me: Vec3, w: NpcWorld): { speed: number; face: { x: number; z: number } | null } {
    const d = this.def;
    const prey = w.prey();
    const player = w.player();
    const dist = (p: Vec3 | { x: number; z: number } | null) => (p ? Math.hypot(p.x - me.x, p.z - me.z) : Infinity);
    const homeDist = dist(this.home);

    if (d.brain === 'townsfolk') {
      if (player && dist(player) < 3.2) {
        if (this.state !== 'talk') this.set('talk');
        // A line now and then while you stay (the bubbles take turns in a crowd).
        if (performance.now() - this.lineAt > 9000 + Math.random() * 4000 && d.lines?.length) {
          this.lineAt = performance.now();
          this.lineIndex = (this.lineIndex + 1) % d.lines.length;
          w.say(this, d.lines[this.lineIndex]!, 5);
        }
        return { speed: 0, face: player };
      }
      if (this.state === 'talk') this.set('idle');
      return this.wander(dt, me, this.stats.walk);
    }

    if (d.brain === 'thief') {
      if (player && dist(player) < 8 && !w.isSafe(me.x, me.z)) {
        if (this.state !== 'flee') this.set('flee');
        return { speed: this.stats.run, face: { x: me.x * 2 - player.x, z: me.z * 2 - player.z } }; // away
      }
      if (this.state === 'flee') this.set('idle');
      return this.wander(dt, me, this.stats.walk);
    }

    // Hostile brains: should we fight?
    let hunt = false;
    if (prey && !w.isSafe(me.x, me.z)) {
      const pd = dist(prey);
      if (d.brain === 'hunter') hunt = pd < HUNT_RANGE;
      else if (d.brain === 'neutral') hunt = this.aggro > 0 && pd < 22;
      else if (d.brain === 'guard')
        hunt =
          dist({ x: prey.x, z: prey.z }) < 14 &&
          Math.hypot(prey.x - this.home.x, prey.z - this.home.z) < this.home.r + 3;
    }
    if (hunt && prey) {
      if (this.state !== 'chase') this.set('chase');
      const pd = dist(prey);
      const s = this.stats;
      const ranged = d.style === 'ranged';
      if (pd < s.reach && this.cooldown === 0 && Math.abs(prey.y - me.y) < (ranged ? 4 : 1.5)) {
        this.set('windup');
        w.say(this, '<b class="bang">!</b>', s.windup);
        return { speed: 0, face: prey };
      }
      if (ranged) {
        // Keep away: back off when you're close, close in when you're far.
        if (pd < KEEP_AWAY.min) return { speed: s.run * 0.8, face: { x: me.x * 2 - prey.x, z: me.z * 2 - prey.z } };
        return { speed: pd > KEEP_AWAY.max ? s.run : 0, face: prey };
      }
      return { speed: pd < s.reach * 0.8 ? 0 : s.run, face: prey };
    }
    if (this.state === 'chase') this.set(homeDist > this.home.r ? 'home' : 'idle');
    if (this.state === 'home') {
      if (homeDist < 1.5) this.set('idle');
      return { speed: this.stats.walk * 1.4, face: this.home };
    }
    if (d.brain === 'guard') {
      // Stand watch near the chest, now and then a few steps.
      return homeDist > 2.5 ? { speed: this.stats.walk, face: this.home } : { speed: 0, face: null };
    }
    return this.wander(dt, me, this.stats.walk);
  }

  /** Stroll between random spots around home, with pauses. */
  private wander(_dt: number, me: Vec3, speed: number): { speed: number; face: { x: number; z: number } | null } {
    if (this.state === 'idle') {
      if (this.t > 2 + Math.random() * 3) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * this.home.r;
        this.goal = { x: this.home.x + Math.cos(a) * r, z: this.home.z + Math.sin(a) * r };
        this.set('wander');
      }
      return { speed: 0, face: null };
    }
    if (this.state !== 'wander') this.set('wander');
    const g = this.goal ?? this.home;
    if (Math.hypot(g.x - me.x, g.z - me.z) < 0.6 || this.t > 8) {
      this.set('idle');
      return { speed: 0, face: null };
    }
    return { speed, face: g };
  }

  /** Show or hide the ice block (one shared see-through cube, instanced). */
  private frozen(on: boolean): void {
    if (on && !this.ice) {
      this.ice = iceBlock(this.root.getScene()).createInstance(`npc-ice-${this.id}`);
      this.ice.parent = this.root;
      this.ice.scaling.set(RADIUS * 2.8, (HALF + RADIUS) * 2.3, RADIUS * 2.8);
      this.ice.position.y = HALF + RADIUS;
    }
    this.ice?.setEnabled(on);
    this.onFreeze(on);
  }

  private set(s: State): void {
    if (s === this.state) return;
    this.state = s;
    this.t = 0;
  }

  // ---- Look (every frame) ----
  render(): void {
    if (this.marker) {
      const t = performance.now() / 1000 + this.lineIndex;
      this.marker.position.y = this.stats.height + 0.45 + Math.sin(t * 2.2) * 0.08;
      this.marker.rotation.y = t * 1.6;
    }
    const p = this.body.translation();
    this.root.position.set(p.x, p.y - HALF - RADIUS, p.z);
    this.root.rotation.y = this.yaw;
    const c = CLIPS[this.state];
    if (this.state === 'windup') {
      const g = this.clips.get(this.def.id === 'minion' ? 'Unarmed_Melee_Attack_Punch_A' : '1H_Melee_Attack_Chop');
      if (g && g !== this.current) {
        this.current?.stop();
        g.start(false, (g.to - g.from) / 60 / (this.stats.windup + 0.25), g.from, g.to);
        this.current = g;
      }
    } else if (this.state === 'frozen') {
      if (this.current) this.current.speedRatio = 0;
    } else if (c) {
      if (this.current) this.current.speedRatio = 1;
      this.play(c.clip, c.loop, this.state === 'chase' || this.state === 'flee' ? 1.1 : 1);
    }
    const color = this.state === 'frozen' ? ICE : this.flash > 0 ? FLASH : this.state === 'windup' ? ANGRY : null;
    for (const m of this.meshes) {
      m.renderOverlay = !!color && (this.state !== 'windup' || Math.floor(this.t * 10) % 2 === 0);
      if (color) m.overlayColor = color;
    }
    if (this.state === 'dead' && this.t > 2.5) this.root.position.y -= (this.t - 2.5) * 0.8;
    this.cull(p.x, p.y, p.z);
  }

  /** Skip the look (bones, animation) while out of the camera's view; the body keeps moving. */
  private cull(x: number, y: number, z: number): void {
    if (!this.active) return;
    const planes = this.root.getScene().frustumPlanes;
    // A generous sphere, so its shadow and anything half in view still count.
    const r = this.stats.height + 1.5;
    const seen =
      !planes?.length || planes.every((pl) => pl.normal.x * x + pl.normal.y * y + pl.normal.z * z + pl.d > -r);
    if (seen !== this.onScreen) {
      this.onScreen = seen;
      this.root.setEnabled(seen);
    }
    const g = this.current;
    if (!g) return;
    if (!seen && g.isPlaying) g.pause();
    else if (seen && g.isStarted && !g.isPlaying) g.play();
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.onScreen = true;
    this.root.setEnabled(on);
    this.collider.setEnabled(on);
    // Pause (not just slow to 0, which still computes every bone every frame).
    if (this.current) this.current.speedRatio = 1;
    if (!on && this.current?.isPlaying) this.current.pause();
    else if (on && this.current?.isStarted && !this.current.isPlaying) this.current.play();
  }

  private play(clip: string, loop: boolean, speed = 1): void {
    const g = this.clips.get(clip);
    if (!g || g === this.current) return;
    this.current?.stop();
    g.start(loop, speed, g.from, g.to);
    this.current = g;
  }

  dispose(): void {
    for (const g of this.clips.values()) g.dispose();
    this.root.dispose(false, false);
    this.world.removeRigidBody(this.body);
  }
}

/** One shared green gem (instanced per townsperson): the RPG "friendly" marker. */
let gem: Mesh | null = null;
function friendlyGem(scene: Scene): Mesh {
  if (gem && !gem.isDisposed()) return gem;
  gem = CreatePolyhedron('npc-friendly-gem', { type: 1, size: 0.14 }, scene);
  gem.scaling.y = 1.5;
  const m = new StandardMaterial('npc-friendly-gem', scene);
  m.diffuseColor = Color3.FromHexString('#3ddc63');
  m.emissiveColor = Color3.FromHexString('#1f9e3a');
  m.disableLighting = false;
  m.specularColor = new Color3(0.6, 1, 0.7);
  gem.material = m;
  gem.isPickable = false;
  gem.isVisible = false; // only the instances show
  return gem;
}

let ice: Mesh | null = null;
function iceBlock(scene: Scene): Mesh {
  if (ice && !ice.isDisposed()) return ice;
  ice = CreateBox('npc-ice', { size: 1 }, scene);
  const m = new StandardMaterial('npc-ice', scene);
  m.diffuseColor = new Color3(0.7, 0.9, 1);
  m.emissiveColor = new Color3(0.25, 0.45, 0.6);
  m.alpha = 0.45;
  ice.material = m;
  ice.isPickable = false;
  ice.isVisible = false; // only the instances show
  return ice;
}

/** Shared rank rings (silver ★★, gold ★★★), instanced at each fighter's feet. */
const rings = new Map<number, Mesh>();
function rankRing(scene: Scene, rank: number): Mesh {
  const have = rings.get(rank);
  if (have && !have.isDisposed()) return have;
  const ring = CreateDisc(`npc-rank-${rank}`, { radius: 0.6, tessellation: 20 }, scene);
  ring.rotation.x = Math.PI / 2;
  const m = new StandardMaterial(`npc-rank-${rank}`, scene);
  const c = Color3.FromHexString(rank === 2 ? '#ffc300' : '#cfd8e3');
  m.diffuseColor = c;
  m.emissiveColor = c.scale(0.6);
  m.alpha = 0.75;
  ring.material = m;
  ring.isPickable = false;
  ring.isVisible = false;
  rings.set(rank, ring);
  return ring;
}

/** Shared gold crown for ★★★ fighters. */
let crown: Mesh | null = null;
function rankCrown(scene: Scene): Mesh {
  if (crown && !crown.isDisposed()) return crown;
  crown = CreateCylinder('npc-crown', { height: 0.2, diameterTop: 0.4, diameterBottom: 0.3, tessellation: 6 }, scene);
  const m = new StandardMaterial('npc-crown', scene);
  m.diffuseColor = Color3.FromHexString('#ffc300');
  m.emissiveColor = Color3.FromHexString('#8a6500');
  crown.material = m;
  crown.isPickable = false;
  crown.isVisible = false;
  return crown;
}
