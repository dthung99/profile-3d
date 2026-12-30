import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { lerpAngle, type Models } from '../../engine/index.ts';
import type { PlayerSnapshot, PlayerState } from './PlayerSim.ts';
import { MOVES } from './moves.ts';
import { PLAYER as P } from './tuning.ts';

const HEIGHT = 2 * (P.halfHeight + P.radius);
const HURT = new Color3(0.9, 0.2, 0.2);
const CHARGE = new Color3(1, 0.55, 0.15);
const SHIELD = new Color3(0.3, 0.6, 1);
const BLACK = Color3.Black();
/**
 * Cute chibi adventurers (KayKit, CC0). The Rogue is the default; the others are outfits from the
 * shop (looks only). ?char=mage (or knight, rogue_hooded, barbarian) changes the default.
 */
export const CHARACTERS = ['Rogue', 'Rogue_Hooded', 'Knight', 'Mage', 'Barbarian'];
const picked = new URLSearchParams(location.search).get('char')?.toLowerCase();
export const DEFAULT_CHARACTER = CHARACTERS.find((c) => c.toLowerCase() === picked) ?? 'Rogue';
export const characterModel = (name: string) => `kaykit-adventurers/${name}.glb`;
export const CHARACTER_MODEL = characterModel(DEFAULT_CHARACTER);
/** Model height vs. the capsule: the Mage's hat pokes well above it. */
const modelHeight = (name: string) => HEIGHT * (name === 'Mage' ? 1.3 : 1.12);
/** Hats sit on top of the character's own headgear: the Mage's tall hat, the Knight's helmet… (m). */
const HAT_LIFT: Record<string, number> = { Mage: 0.42, Knight: 0.12, Barbarian: 0.08 };

/**
 * Which clip each state plays. `fit` stretches a one-shot clip over that many seconds,
 * so it lines up with the sim's timing; otherwise `speed` is the playback rate.
 */
type Clip = { clip: string; loop: boolean; speed?: number; fit?: number };
const PUNCHES = ['Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Punch_B', 'Unarmed_Melee_Attack_Kick'];
/** Heavy attack clip per weapon swing ('none' = bare hands). */
const HEAVY: Record<string, string> = {
  none: '2H_Melee_Attack_Chop',
  chop: '2H_Melee_Attack_Chop',
  slice: '2H_Melee_Attack_Chop',
  spin: '2H_Melee_Attack_Spin',
  throw: 'Throw',
  cast: 'Spellcast_Raise',
  raise: 'Spellcast_Raise',
};
/** Weapon swing (contracts SwingMove) → clip. */
const SWINGS: Record<string, string> = {
  chop: '1H_Melee_Attack_Chop',
  slice: '1H_Melee_Attack_Slice_Horizontal',
  spin: '2H_Melee_Attack_Spin',
  throw: 'Throw',
  cast: 'Spellcast_Shoot',
  raise: 'Spellcast_Raise',
};
/** Bones that equipment hangs on (KayKit rig). */
const ATTACH: Record<string, string[]> = {
  head: ['head'],
  back: ['chest'],
  chest: ['chest'],
  hand: ['handslot.r'],
  /** Both hands (the Frost charm's icy glow). */
  hands: ['handslot.l', 'handslot.r'],
  feet: ['foot.l', 'foot.r'],
};
function clipFor(s: PlayerSnapshot & { weaponTime: number }): Clip {
  switch (s.state) {
    case 'idle':
      return { clip: 'Idle', loop: true };
    case 'walk':
      return { clip: 'Walking_A', loop: true, speed: 1.3 };
    case 'run':
      return { clip: 'Running_A', loop: true, speed: 1.25 };
    case 'air':
      return { clip: 'Jump_Idle', loop: true };
    case 'swing':
      return { clip: SWINGS[s.move ?? 'chop'] ?? SWINGS.chop!, loop: false, fit: s.weaponTime };
    case 'move': {
      if (s.diving) return { clip: 'Jump_Idle', loop: true };
      const m = MOVES[s.special ?? 'runStrike'];
      return { clip: m.clip, loop: false, fit: m.duration };
    }
    case 'heavy':
      return { clip: HEAVY[s.move ?? 'none'] ?? HEAVY.none!, loop: false, fit: P.heavy.duration };
    case 'dead':
      return { clip: 'Death_A', loop: false, fit: 0.9 };
    case 'dash':
      return { clip: 'Dodge_Forward', loop: false, fit: P.dash.duration * 2.2 };
    case 'punch': {
      const i = Math.max(0, s.combo - 1);
      return { clip: PUNCHES[i] ?? PUNCHES[0]!, loop: false, fit: P.punch.duration[i] ?? 0.4 };
    }
    case 'hitstun':
      return { clip: 'Hit_A', loop: false, fit: P.hitstun };
    case 'knockdown':
      return { clip: 'Death_A', loop: false, fit: P.knockdown * 0.7 };
    case 'getup':
      return { clip: 'Lie_StandUp', loop: false, fit: P.getup };
  }
}

/**
 * Animated character model (load CHARACTER_MODEL first). The sim doesn't change:
 * clips follow the state; punches, dashes and knockdowns are extra procedural motion on top.
 */
export class PlayerView {
  /** Interpolated position, at the capsule center. Camera follows this. */
  readonly root: TransformNode;
  private readonly pose: TransformNode;
  /** At the character's feet (for a ground spot). */
  get feet(): TransformNode {
    return this.pose;
  }
  private readonly clips = new Map<string, AnimationGroup>();
  private readonly mats: StandardMaterial[] = [];
  private current: AnimationGroup | null = null;
  private key = 0;
  private entries = 0;
  private lastState: PlayerState = 'idle';
  private lastTime = 0;
  private readonly bones = new Map<string, TransformNode>();
  private readonly equipped = new Map<string, TransformNode[]>();
  /** What's worn, to put it back on after an outfit change. */
  private readonly worn = new Map<string, { make: () => TransformNode; raw: boolean }>();
  private readonly id: string;
  private readonly models: Models;
  private readonly tint: Color3 | null;
  private model: TransformNode | null = null;
  /** The character model drawn (an outfit changes it). */
  character = '';
  /** Seconds the current weapon swing lasts (for the clip speed). */
  weaponTime = 0.4;
  /** Seconds left of the blue shield flash. */
  private shieldFlash = 0;
  /** See-through bubble while the shield is ready (made the first time it's needed). */
  private bubble: Mesh | null = null;
  private bubbleMat: StandardMaterial | null = null;
  private shieldOn = false;

  constructor(scene: Scene, models: Models, id: string, color: string) {
    this.root = new TransformNode(`player-${id}`, scene);
    this.pose = new TransformNode(`pose-${id}`, scene);
    this.pose.parent = this.root;
    this.pose.position.y = -HEIGHT / 2; // model origin = feet

    this.id = id;
    // Own materials, so the hit flash (and a tint for others) only affects this character.
    this.tint = id === 'me' ? null : Color3.FromHexString(color);
    this.models = models;
    this.setCharacter(DEFAULT_CHARACTER);
  }

  /** Swap the character model (outfits); its model must be loaded. Worn items move over. */
  setCharacter(name: string): void {
    if (name === this.character) return;
    this.character = name;
    const id = this.id;
    this.current?.stop();
    this.current = null;
    for (const g of this.clips.values()) g.dispose();
    this.clips.clear();
    // Skeletons aren't freed with their meshes: drop the old character's, or each swap leaks one
    // that is still computed every frame.
    const oldSkeletons = new Set(this.model?.getChildMeshes(false).map((m) => m.skeleton) ?? []);
    // Keep materials: worn items and the model share them with the shop, the town and other
    // characters (disposing them made every swap rebuild shaders and leak). Our own clones go below.
    this.model?.dispose(false, false);
    for (const k of oldSkeletons) k?.dispose();
    for (const m of this.mats) m.dispose();
    this.mats.length = 0;
    this.bones.clear();
    this.equipped.clear();

    const model = this.models.spawnSync(characterModel(name), `char-${id}`, {
      parent: this.pose,
      height: modelHeight(name),
      clone: true,
    });
    this.model = model.root;
    for (const m of model.meshes) {
      m.alwaysSelectAsActiveMesh = true; // skinned: the rest-pose bounds don't follow the animation
      if (!(m.material instanceof StandardMaterial)) continue;
      const mat = m.material.clone(`${m.material.name}-${id}`);
      if (this.tint) mat.diffuseColor = this.tint;
      m.material = mat;
      this.mats.push(mat);
    }
    for (const n of model.root.getChildTransformNodes(false)) {
      const bone = n.name.slice(`char-${id}-`.length);
      if (Object.values(ATTACH).some((b) => b.includes(bone))) this.bones.set(bone, n);
    }
    for (const g of model.animations) {
      g.stop();
      this.clips.set(g.name.slice(`char-${id}-`.length), g);
    }
    this.entries++; // restart the current state's clip
    this.play({ clip: 'Idle', loop: true }, this.entries);
    // Over a copy: equip() deletes and re-adds the slot, and a Map visits re-added keys again
    // (iterating `worn` itself never ended: the page froze on every outfit change).
    for (const [slot, w] of [...this.worn]) this.equip(slot, w.make, w.raw);
  }

  /** Start a clip when the state (or combo hit) changes; looping clips just update their speed. */
  private play(c: Clip, key: number): void {
    const g = this.clips.get(c.clip);
    if (!g) return;
    if (g === this.current && key === this.key) return;
    const seconds = (g.to - g.from) / 60; // glTF clips are sampled at 60 fps
    const speed = c.fit ? seconds / c.fit : (c.speed ?? 1);
    this.current?.stop();
    g.start(c.loop, speed, g.from, g.to);
    this.current = g;
    this.key = key;
  }

  /**
   * Hang something on the character (hat on the head, sword in the hand…). `make` is called once per
   * bone (feet = 2). Items are built in character space: meters, +y up, +z forward, origin at the bone.
   * `raw` = the item is made for the rig (KayKit weapons): put it on the bone as-is.
   */
  equip(slot: string, make: (() => TransformNode) | null, raw = false): void {
    for (const n of this.equipped.get(slot) ?? []) n.dispose(false, false); // shared materials stay
    this.equipped.delete(slot);
    this.worn.delete(slot);
    if (!make) return;
    this.worn.set(slot, { make, raw });
    const nodes: TransformNode[] = [];
    for (const name of ATTACH[slot] ?? []) {
      const bone = this.bones.get(name);
      if (!bone) continue;
      const item = make();
      const holder = new TransformNode(`equip-${slot}`, this.root.getScene());
      holder.parent = bone;
      bone.computeWorldMatrix(true);
      if (raw) {
        // Undo the rig's scale only.
        const s = bone.absoluteScaling;
        holder.scaling.set(1 / s.x, 1 / s.y, 1 / s.z);
      } else {
        // A frame at the bone, lined up with the character (as in the idle pose), in meters.
        this.root.computeWorldMatrix(true);
        const rot = Quaternion.FromRotationMatrix(this.root.getWorldMatrix().getRotationMatrix());
        const target = Matrix.Compose(Vector3.One(), rot, bone.getAbsolutePosition());
        const local = target.multiply(bone.getWorldMatrix().clone().invert());
        holder.rotationQuaternion = new Quaternion();
        local.decompose(holder.scaling, holder.rotationQuaternion, holder.position);
      }
      item.parent = holder;
      if (slot === 'head') item.position.y += HAT_LIFT[this.character] ?? 0;
      for (const m of item.getChildMeshes(false)) {
        m.isPickable = false;
        m.alwaysSelectAsActiveMesh = true;
      }
      nodes.push(holder);
    }
    this.equipped.set(slot, nodes);
  }

  /** Blue flash: the shield blocked a hit. */
  flashShield(): void {
    this.shieldFlash = 0.3;
  }

  /** Show the shield bubble while the shield is ready; it bursts when a hit takes it. */
  setShield(ready: boolean): void {
    if (ready === this.shieldOn && !(this.shieldFlash > 0)) return;
    this.shieldOn = ready;
    if (!this.bubble) {
      if (!ready) return;
      const scene = this.root.getScene();
      this.bubble = CreateSphere(`shield-${this.id}`, { diameter: 1, segments: 12 }, scene);
      this.bubble.scaling.set(HEIGHT * 0.85, HEIGHT * 1.15, HEIGHT * 0.85);
      this.bubble.parent = this.root;
      this.bubble.isPickable = false;
      const m = (this.bubbleMat = new StandardMaterial(`shield-${this.id}`, scene));
      m.diffuseColor = new Color3(0, 0, 0);
      m.specularColor = new Color3(0.6, 0.8, 1);
      m.emissiveColor = new Color3(0.35, 0.65, 1);
      m.alpha = 0.18;
      m.backFaceCulling = false;
      this.bubble.material = m;
    }
    this.bubble.setEnabled(ready || this.shieldFlash > 0);
  }

  /** Draw the state between the last two ticks (alpha 0..1) for smooth motion at any FPS. */
  update(prev: PlayerSnapshot, curr: PlayerSnapshot, alpha: number): void {
    this.root.position.set(
      prev.x + (curr.x - prev.x) * alpha,
      prev.y + (curr.y - prev.y) * alpha,
      prev.z + (curr.z - prev.z) * alpha,
    );
    this.root.rotation.y = lerpAngle(prev.yaw, curr.yaw, alpha);

    const s = curr;
    // Re-entering a state (stateTime went back) restarts its clip: each punch, each new hit.
    if (s.state !== this.lastState || s.stateTime < this.lastTime) this.entries++;
    this.lastState = s.state;
    this.lastTime = s.stateTime;
    this.play(clipFor({ ...s, weaponTime: this.weaponTime }), this.entries);

    // Small extra lean while dashing and running; the clips do the rest.
    const tilt =
      s.state === 'dash' || s.special?.startsWith('dash') ? 0.25 : s.diving ? -0.35 : s.state === 'run' ? 0.08 : 0;
    this.pose.rotation.x = tilt;

    // Flash when hit.
    const flash = (s.state === 'hitstun' && s.stateTime < 0.15) || (s.state === 'knockdown' && s.stateTime < 0.15);
    this.shieldFlash = Math.max(0, this.shieldFlash - 1 / 60);
    // Heavy wind-up: glow brighter until the hit.
    const charge = s.state === 'heavy' && s.stateTime < P.heavy.windup ? s.stateTime / P.heavy.windup : 0;
    const color =
      this.shieldFlash > 0 ? SHIELD : flash ? HURT : charge > 0 ? CHARGE.scale(0.25 + 0.75 * charge) : BLACK;
    for (const m of this.mats) m.emissiveColor = color;
    // Shield bubble: steady while ready; when a hit pops it, it swells and fades out.
    if (this.bubble && this.bubbleMat) {
      const pop = this.shieldFlash / 0.3; // 1 → 0 over the burst
      const k = pop > 0 ? 1 + (1 - pop) * 0.35 : 1;
      this.bubble.scaling.set(HEIGHT * 0.85 * k, HEIGHT * 1.15 * k, HEIGHT * 0.85 * k);
      this.bubbleMat.alpha = pop > 0 ? 0.45 * pop : 0.18;
      this.bubble.setEnabled(this.shieldOn || pop > 0);
    }
    // Blink while you can't be hurt.
    this.root.setEnabled(!s.blink || Math.floor(performance.now() / 90) % 2 === 0);
  }

  dispose(): void {
    for (const g of this.clips.values()) g.dispose();
    this.root.dispose(false, false);
    for (const m of this.mats) m.dispose();
    this.bubbleMat?.dispose();
  }
}
