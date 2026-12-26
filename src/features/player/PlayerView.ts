import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { lerpAngle, type Models } from '../../engine/index.ts';
import type { PlayerSnapshot, PlayerState } from './PlayerSim.ts';
import { PLAYER as P } from './tuning.ts';

const HEIGHT = 2 * (P.halfHeight + P.radius);
/** Cute chibi adventurers (KayKit, CC0). Pick another with ?char=mage (or knight, rogue_hooded, barbarian). */
const CHARACTERS = ['Rogue', 'Rogue_Hooded', 'Knight', 'Mage', 'Barbarian'];
const picked = new URLSearchParams(location.search).get('char')?.toLowerCase();
const CHARACTER = CHARACTERS.find((c) => c.toLowerCase() === picked) ?? 'Rogue';
export const CHARACTER_MODEL = `kaykit-adventurers/${CHARACTER}.glb`;
/** Model height vs. the capsule: the Mage's hat pokes well above it. */
const MODEL_HEIGHT = HEIGHT * (CHARACTER === 'Mage' ? 1.3 : 1.12);

/**
 * Which clip each state plays. `fit` stretches a one-shot clip over that many seconds,
 * so it lines up with the sim's timing; otherwise `speed` is the playback rate.
 */
type Clip = { clip: string; loop: boolean; speed?: number; fit?: number };
const PUNCHES = ['Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Punch_B', 'Unarmed_Melee_Attack_Kick'];
function clipFor(s: PlayerSnapshot): Clip {
  switch (s.state) {
    case 'idle':
      return { clip: 'Idle', loop: true };
    case 'walk':
      return { clip: 'Walking_A', loop: true, speed: 1.3 };
    case 'run':
      return { clip: 'Running_A', loop: true, speed: 1.25 };
    case 'air':
      return { clip: 'Jump_Idle', loop: true };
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
  private readonly clips = new Map<string, AnimationGroup>();
  private readonly mats: StandardMaterial[] = [];
  private current: AnimationGroup | null = null;
  private key = 0;
  private entries = 0;
  private lastState: PlayerState = 'idle';
  private lastTime = 0;

  constructor(scene: Scene, models: Models, id: string, color: string) {
    this.root = new TransformNode(`player-${id}`, scene);
    this.pose = new TransformNode(`pose-${id}`, scene);
    this.pose.parent = this.root;
    this.pose.position.y = -HEIGHT / 2; // model origin = feet

    const model = models.spawnSync(CHARACTER_MODEL, `char-${id}`, {
      parent: this.pose,
      height: MODEL_HEIGHT,
      clone: true,
    });
    // Own materials, so the hit flash (and a tint for others) only affects this character.
    const tint = id === 'me' ? null : Color3.FromHexString(color);
    for (const m of model.meshes) {
      m.alwaysSelectAsActiveMesh = true; // skinned: the rest-pose bounds don't follow the animation
      if (!(m.material instanceof StandardMaterial)) continue;
      const mat = m.material.clone(`${m.material.name}-${id}`);
      if (tint) mat.diffuseColor = tint;
      m.material = mat;
      this.mats.push(mat);
    }
    for (const g of model.animations) {
      g.stop();
      this.clips.set(g.name.slice(`char-${id}-`.length), g);
    }
    this.play({ clip: 'Idle', loop: true }, 0);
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
    this.play(clipFor(s), this.entries);

    // Small extra lean while dashing and running; the clips do the rest.
    const tilt = s.state === 'dash' ? 0.25 : s.state === 'run' ? 0.08 : 0;
    this.pose.rotation.x = tilt;

    // Flash when hit.
    const flash = (s.state === 'hitstun' && s.stateTime < 0.15) || (s.state === 'knockdown' && s.stateTime < 0.15);
    for (const m of this.mats) m.emissiveColor = flash ? new Color3(0.9, 0.2, 0.2) : Color3.Black();
  }

  dispose(): void {
    for (const g of this.clips.values()) g.dispose();
    this.root.dispose(false, true);
    for (const m of this.mats) m.dispose();
  }
}
