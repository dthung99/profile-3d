import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { mergeParts, shapeMesh, type Models, type ShapeMesh } from '../../engine/index.ts';
import { PHOENIX, WING_HINGE, type PhoenixColor } from './phoenix.ts';

/** The phoenix's colors (the Blender slots). */
const PHOENIX_COLORS: Record<PhoenixColor, string> = {
  hot: '#e85d04',
  flame: '#f48c06',
  gold: '#ffba08',
  beak: '#ffd166',
  eye: '#ffffff',
  pupil: '#1b1b1b',
};

/** KayKit weapons (made for the characters' hand slot). */
export const WEAPON_MODELS = {
  sword: 'kaykit-weapons/sword_1handed.glb',
  staff: 'kaykit-weapons/staff.glb',
  wand: 'kaykit-weapons/wand.glb',
} as const;

type Part = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number };

/** Chunky low-poly parts with flat, shared materials. */
class Kit {
  private readonly mats = new Map<string, StandardMaterial>();
  readonly scene: Scene;
  constructor(scene: Scene) {
    this.scene = scene;
  }
  mat(hex: string, glow = false): StandardMaterial {
    const key = `${hex}${glow ? '*' : ''}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new StandardMaterial(`gear-${key}`, this.scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = new Color3(0.08, 0.08, 0.08);
      if (glow) m.emissiveColor = Color3.FromHexString(hex).scale(0.85);
      this.mats.set(key, m);
    }
    return m;
  }
  private place(m: Mesh, parent: TransformNode, hex: string, p: Part, glow = false): Mesh {
    m.material = this.mat(hex, glow);
    m.parent = parent;
    m.position.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
    m.rotation.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
    m.isPickable = false;
    return m;
  }
  box(parent: TransformNode, w: number, h: number, d: number, hex: string, p: Part = {}, glow = false): Mesh {
    return this.place(CreateBox('gear-box', { width: w, height: h, depth: d }, this.scene), parent, hex, p, glow);
  }
  cyl(parent: TransformNode, h: number, top: number, bottom: number, hex: string, p: Part = {}, glow = false): Mesh {
    const m = CreateCylinder(
      'gear-cyl',
      { height: h, diameterTop: top, diameterBottom: bottom, tessellation: 12 },
      this.scene,
    );
    return this.place(m, parent, hex, p, glow);
  }
  ball(parent: TransformNode, d: number, hex: string, p: Part = {}, glow = false): Mesh {
    return this.place(CreateSphere('gear-ball', { diameter: d, segments: 8 }, this.scene), parent, hex, p, glow);
  }
  ring(parent: TransformNode, d: number, t: number, hex: string, p: Part = {}, glow = false): Mesh {
    const m = CreateTorus('gear-ring', { diameter: d, thickness: t, tessellation: 16 }, this.scene);
    return this.place(m, parent, hex, p, glow);
  }
  node(name: string): TransformNode {
    return new TransformNode(name, this.scene);
  }
}

export interface Look {
  /** Character attach slot (PlayerView): head, back, chest, hand, feet. */
  attach: string;
  /** Made for the rig (KayKit weapon). */
  raw?: boolean;
  build(): TransformNode;
}

/**
 * The 3D look of every item, by item id. Built in character space at the bone:
 * meters, +y up, +z forward (feet: at the ankle; head: at the neck; back/chest: mid chest).
 */
export class Looks {
  private readonly k: Kit;
  private readonly models: Models;
  private readonly looks: Record<string, Look>;

  constructor(scene: Scene, models: Models) {
    this.k = new Kit(scene);
    this.models = models;
    const k = this.k;
    const shoe = (upper: string, sole: string, extra?: (n: TransformNode) => void): Look => ({
      attach: 'feet',
      build: () => {
        const n = k.node('shoe');
        k.box(n, 0.22, 0.14, 0.34, upper, { y: -0.06, z: 0.05 });
        k.box(n, 0.24, 0.05, 0.36, sole, { y: -0.14, z: 0.05 });
        extra?.(n);
        return n;
      },
    });
    const HEAD = 0.66; // top of the chibi head above the neck bone
    this.looks = {
      'rocket-sneakers': shoe('#e63946', '#f1faee', (n) => {
        k.cyl(n, 0.12, 0.02, 0.1, '#ffb703', { y: -0.09, z: -0.16, rx: -Math.PI / 2 }, true);
      }),
      'speed-boots': shoe('#4d96ff', '#1d3557', (n) => {
        for (const s of [-1, 1]) k.box(n, 0.02, 0.1, 0.16, '#f1faee', { x: s * 0.13, y: 0, z: -0.06, rx: -0.5 });
      }),
      'spring-boots': shoe('#43aa8b', '#264653', (n) => {
        for (let i = 0; i < 3; i++) k.ring(n, 0.16, 0.025, '#adb5bd', { y: -0.2 - i * 0.05, z: 0.05 });
      }),
      'grad-cap': {
        attach: 'head',
        build: () => {
          const n = k.node('grad-cap');
          k.cyl(n, 0.16, 0.42, 0.46, '#2b2d42', { y: HEAD - 0.02 });
          k.box(n, 0.7, 0.04, 0.7, '#2b2d42', { y: HEAD + 0.08, ry: Math.PI / 4 });
          k.box(n, 0.03, 0.22, 0.03, '#ffd166', { x: 0.3, y: HEAD - 0.03, z: 0.1 }, true);
          return n;
        },
      },
      'knight-helmet': {
        attach: 'head',
        build: () => {
          const n = k.node('helmet');
          k.ball(n, 0.82, '#ced4da', { y: HEAD - 0.12 });
          k.box(n, 0.6, 0.08, 0.1, '#495057', { y: HEAD - 0.12, z: 0.36 });
          k.box(n, 0.06, 0.28, 0.5, '#e63946', { y: HEAD + 0.28, z: -0.02 });
          return n;
        },
      },
      'wizard-hat': {
        attach: 'head',
        build: () => {
          const n = k.node('wizard-hat');
          k.cyl(n, 0.04, 0.9, 0.9, '#5a189a', { y: HEAD - 0.02 });
          k.cyl(n, 0.6, 0, 0.5, '#7b2cbf', { y: HEAD + 0.28, rz: 0.15 });
          k.ball(n, 0.08, '#ffd166', { x: 0.1, y: HEAD + 0.2, z: 0.22 }, true);
          k.ball(n, 0.06, '#ffd166', { x: -0.12, y: HEAD + 0.36, z: 0.14 }, true);
          return n;
        },
      },
      'fairy-cape': {
        attach: 'back',
        build: () => {
          const n = k.node('cape');
          k.box(n, 0.62, 0.8, 0.04, '#3a0ca3', { y: -0.3, z: -0.28, rx: 0.12 });
          const colors = ['#ffd166', '#f72585', '#4cc9f0', '#80ffdb'];
          for (let i = 0; i < 8; i++) {
            const x = ((i % 4) - 1.5) * 0.15;
            const y = -0.05 - Math.floor(i / 4) * 0.35 - (i % 2) * 0.06;
            k.ball(n, 0.06, colors[i % 4]!, { x, y, z: -0.32 + y * 0.12 }, true);
          }
          return n;
        },
      },
      jetpack: {
        attach: 'back',
        build: () => {
          const n = k.node('jetpack');
          for (const s of [-1, 1]) {
            k.cyl(n, 0.5, 0.18, 0.18, '#adb5bd', { x: s * 0.12, y: -0.1, z: -0.32 });
            k.cyl(n, 0.12, 0.18, 0.1, '#495057', { x: s * 0.12, y: -0.41, z: -0.32 });
            k.cyl(n, 0.2, 0.1, 0.02, '#ff9f1c', { x: s * 0.12, y: -0.57, z: -0.32, rx: Math.PI }, true);
          }
          k.box(n, 0.18, 0.3, 0.12, '#e63946', { y: -0.1, z: -0.27 });
          return n;
        },
      },
      wings: {
        attach: 'back',
        build: () => {
          const n = k.node('wings');
          for (const s of [-1, 1]) {
            const w = k.ball(n, 0.7, '#f8f9fa', { x: s * 0.42, y: 0.05, z: -0.3, rz: s * 0.5, ry: s * 0.4 });
            w.scaling.set(1, 0.45, 0.12);
            const tip = k.ball(n, 0.42, '#bde0fe', { x: s * 0.62, y: 0.2, z: -0.34, rz: s * 0.8, ry: s * 0.4 });
            tip.scaling.set(1, 0.4, 0.1);
          }
          return n;
        },
      },
      wrench: {
        attach: 'hand',
        build: () => {
          const n = k.node('wrench');
          k.box(n, 0.07, 0.55, 0.05, '#adb5bd', { y: 0.2 });
          k.ring(n, 0.17, 0.06, '#adb5bd', { y: 0.5, rx: Math.PI / 2 });
          return n;
        },
      },
      sword: { attach: 'hand', build: () => this.held(WEAPON_MODELS.sword, 0.85, 0.2) },
      hammer: {
        attach: 'hand',
        build: () => {
          const n = k.node('hammer');
          k.cyl(n, 0.8, 0.07, 0.07, '#8d5524', { y: 0.3 });
          k.box(n, 0.42, 0.26, 0.26, '#6c757d', { y: 0.72 });
          k.box(n, 0.06, 0.28, 0.28, '#ffd166', { x: 0.22, y: 0.72 });
          return n;
        },
      },
      boomerang: {
        attach: 'hand',
        build: () => this.boomerang(),
      },
      'magic-wand': { attach: 'hand', build: () => this.held(WEAPON_MODELS.wand, 0.5, 0.25) },
      'grappling-hook': {
        attach: 'hand',
        build: () => {
          const n = k.node('hook');
          k.cyl(n, 0.3, 0.1, 0.12, '#495057', { y: 0.12 });
          k.cyl(n, 0.12, 0.03, 0.03, '#adb5bd', { y: 0.34 });
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI * 2;
            k.box(n, 0.03, 0.16, 0.03, '#adb5bd', { x: Math.cos(a) * 0.06, y: 0.42, z: Math.sin(a) * 0.06, rz: 0.6 });
          }
          return n;
        },
      },
      'leaf-blower': {
        attach: 'hand',
        build: () => {
          const n = k.node('blower');
          k.box(n, 0.2, 0.22, 0.32, '#f77f00', { y: 0.1 });
          k.cyl(n, 0.6, 0.08, 0.12, '#2a9d8f', { y: 0.1, z: 0.4, rx: Math.PI / 2 });
          k.ball(n, 0.06, '#80ffdb', { y: 0.1, z: 0.72 }, true);
          return n;
        },
      },
      'coin-magnet': {
        attach: 'chest',
        build: () => {
          const n = k.node('magnet');
          k.ring(n, 0.14, 0.05, '#e63946', { y: -0.05, z: 0.26, rx: Math.PI / 2 });
          return n;
        },
      },
      'lucky-clover': {
        attach: 'chest',
        build: () => {
          const n = k.node('clover');
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            k.ball(n, 0.08, '#2dc653', { x: Math.cos(a) * 0.04, y: -0.05 + Math.sin(a) * 0.04, z: 0.27 });
          }
          return n;
        },
      },
      'heart-amulet': {
        attach: 'chest',
        build: () => {
          const n = k.node('amulet');
          k.box(n, 0.1, 0.1, 0.04, '#ff4d6d', { y: -0.05, z: 0.27, rz: Math.PI / 4 }, true);
          return n;
        },
      },
      'stone-crown': {
        attach: 'head',
        build: () => {
          // Bold and readable from the camera: a gold band, canyon stones, tall glowing crystal
          // points and a big amber gem in front. Turns slowly so it catches the eye.
          const n = k.node('stone-crown');
          const spin = k.node('stone-crown-spin');
          spin.parent = n;
          const R = 0.36;
          k.cyl(spin, 0.1, R * 2 + 0.08, R * 2 + 0.12, '#ffd166', { y: HEAD + 0.02 });
          k.cyl(spin, 0.05, R * 2 + 0.14, R * 2 + 0.14, '#7a4b3a', { y: HEAD - 0.04 });
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            const x = Math.sin(a) * R;
            const z = Math.cos(a) * R;
            k.box(spin, 0.15, 0.14, 0.1, '#c08552', { x, y: HEAD + 0.12, z, ry: a });
            const ax = Math.sin(a + Math.PI / 6) * R;
            const az = Math.cos(a + Math.PI / 6) * R;
            k.cyl(spin, 0.36, 0, 0.13, i % 2 ? '#c77dff' : '#e0aaff', { x: ax, y: HEAD + 0.24, z: az }, true);
          }
          k.box(spin, 0.18, 0.18, 0.06, '#ffba08', { y: HEAD + 0.13, z: R + 0.07, rz: Math.PI / 4 }, true);
          const scene = n.getScene();
          const turn = scene.onBeforeRenderObservable.add(() => {
            spin.rotation.y += scene.getEngine().getDeltaTime() * 0.0006;
          });
          n.onDisposeObservable.add(() => scene.onBeforeRenderObservable.remove(turn));
          return n;
        },
      },
      'thunder-charm': {
        attach: 'chest',
        build: () => {
          // A yellow lightning bolt badge.
          const n = k.node('thunder-charm');
          k.box(n, 0.07, 0.2, 0.04, '#ffd60a', { x: 0.03, y: 0.04, z: 0.29, rz: -0.5 }, true);
          k.box(n, 0.16, 0.05, 0.04, '#ffd60a', { y: -0.04, z: 0.29, rz: 0.2 }, true);
          k.box(n, 0.07, 0.2, 0.04, '#ffd60a', { x: -0.03, y: -0.12, z: 0.29, rz: -0.5 }, true);
          return n;
        },
      },
      'thorn-charm': {
        attach: 'chest',
        build: () => {
          // A round cactus with spikes.
          const n = k.node('thorn-charm');
          k.ball(n, 0.16, '#80b918', { y: -0.04, z: 0.29 });
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            k.box(n, 0.03, 0.08, 0.03, '#f1f7d4', {
              x: Math.cos(a) * 0.1,
              y: -0.04 + Math.sin(a) * 0.1,
              z: 0.3,
              rz: a - Math.PI / 2,
            });
          }
          return n;
        },
      },
      'vampire-fang': {
        attach: 'chest',
        build: () => {
          // Two white fangs hanging from a red drop.
          const n = k.node('vampire-fang');
          k.ball(n, 0.12, '#c1121f', { y: 0, z: 0.29 }, true);
          for (const x of [-0.04, 0.04]) k.cyl(n, 0.12, 0.045, 0, '#fdfcdc', { x, y: -0.11, z: 0.29 });
          return n;
        },
      },
      'frost-hands': {
        attach: 'hands',
        build: () => {
          // An ice cuff on each wrist: a bright ring with four ice spikes sticking out of the hand.
          const n = k.node('frost-hands');
          k.ring(n, 0.3, 0.06, '#caf0f8', {}, true);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            k.cyl(
              n,
              0.18,
              0,
              0.07,
              '#48cae4',
              { x: Math.cos(a) * 0.17, z: Math.sin(a) * 0.17, rz: -Math.cos(a) * 1.1, rx: Math.sin(a) * 1.1 },
              true,
            );
          }
          return n;
        },
      },
      'frost-charm': {
        attach: 'chest',
        build: () => {
          // A big glowing snowflake on the chest: six arms with tips around an ice core.
          const n = k.node('frost-charm');
          for (const rz of [0, Math.PI / 3, -Math.PI / 3]) {
            k.box(n, 0.42, 0.05, 0.04, '#caf0f8', { y: -0.04, z: 0.29, rz }, true);
            for (const s of [-1, 1]) {
              const x = Math.cos(rz) * 0.17 * s;
              const y = -0.04 + Math.sin(rz) * 0.17 * s;
              k.box(n, 0.08, 0.08, 0.03, '#90e0ef', { x, y, z: 0.3, rz: Math.PI / 4 }, true);
            }
          }
          k.ball(n, 0.12, '#48cae4', { y: -0.04, z: 0.31 }, true);
          return n;
        },
      },
    };
  }

  get(id: string): Look | null {
    const l = this.looks[id];
    if (!l) return null;
    // Built from many primitives: merged per color, a few draw calls each (raw: a KayKit model).
    return l.raw ? l : { ...l, build: () => mergeParts(l.build()) };
  }

  /** The boomerang (also the flying projectile). */
  boomerang(): TransformNode {
    const n = this.k.node('boomerang');
    this.k.box(n, 0.08, 0.34, 0.05, '#bc6c25', { x: -0.08, y: 0.2, rz: 0.6 });
    this.k.box(n, 0.08, 0.34, 0.05, '#dda15e', { x: 0.08, y: 0.2, rz: -0.6 });
    return n;
  }

  /** Companions: built at the origin, +z forward, ground at y = 0. */
  companion(kind: 'cat' | 'drone' | 'bug' | 'sprite'): TransformNode {
    const k = this.k;
    const n = k.node(`companion-${kind}`);
    if (kind === 'cat') {
      const fur = '#f4a261';
      k.box(n, 0.32, 0.26, 0.5, fur, { y: 0.28 });
      k.box(n, 0.34, 0.3, 0.3, fur, { y: 0.48, z: 0.3 });
      for (const s of [-1, 1]) {
        k.box(n, 0.08, 0.1, 0.05, '#e76f51', { x: s * 0.11, y: 0.68, z: 0.3, rz: s * -0.3 });
        k.box(n, 0.05, 0.05, 0.02, '#2b2d42', { x: s * 0.08, y: 0.5, z: 0.46 });
        for (const f of [-1, 1]) k.box(n, 0.08, 0.16, 0.08, fur, { x: s * 0.1, y: 0.08, z: f * 0.17 });
      }
      k.box(n, 0.06, 0.06, 0.03, '#ffafcc', { y: 0.44, z: 0.46 });
      k.box(n, 0.06, 0.06, 0.4, '#e76f51', { y: 0.42, z: -0.38, rx: -0.8 });
    } else if (kind === 'drone') {
      k.box(n, 0.4, 0.14, 0.4, '#2b2d42', {});
      k.ball(n, 0.16, '#4cc9f0', { z: 0.2 }, true);
      for (const [x, z] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        k.box(n, 0.05, 0.04, 0.2, '#adb5bd', { x: x * 0.2, z: z * 0.2, ry: Math.PI / 4 });
        k.cyl(n, 0.02, 0.26, 0.26, '#ced4da', { x: x * 0.28, y: 0.06, z: z * 0.28 });
      }
    } else if (kind === 'sprite') {
      // A phoenix chick (designed in Blender, phoenix.ts); its wings flap (companions.ts).
      const part = (parent: TransformNode, meshes: Partial<Record<PhoenixColor, ShapeMesh>>) => {
        for (const [color, shape] of Object.entries(meshes) as [PhoenixColor, ShapeMesh][]) {
          const m = shapeMesh(k.scene, 'phoenix', shape);
          m.convertToFlatShadedMesh();
          m.material = k.mat(PHOENIX_COLORS[color], color !== 'eye' && color !== 'pupil');
          m.parent = parent;
          m.isPickable = false;
        }
      };
      part(n, PHOENIX.body);
      for (const s of [-1, 1]) {
        const wing = k.node(s < 0 ? 'wing-L' : 'wing-R');
        wing.parent = n;
        wing.position.set(s * WING_HINGE.x, WING_HINGE.y, 0);
        part(wing, s < 0 ? PHOENIX.wingL : PHOENIX.wingR);
      }
    } else {
      const greens = ['#80b918', '#55a630', '#2b9348'];
      for (let i = 0; i < 4; i++) k.ball(n, 0.2 - i * 0.02, greens[i % 3]!, { y: 0.1, z: 0.12 - i * 0.13 });
      for (const s of [-1, 1]) {
        k.box(n, 0.015, 0.16, 0.015, '#2b2d42', { x: s * 0.05, y: 0.25, z: 0.18, rz: s * 0.3 });
        k.ball(n, 0.04, '#ffd166', { x: s * 0.08, y: 0.33, z: 0.18 }, true);
        k.ball(n, 0.04, '#ffffff', { x: s * 0.05, y: 0.15, z: 0.21 });
      }
    }
    return mergeParts(n);
  }

  /** A glowing ball (magic bolts, drone zaps). */
  orb(color: string, d = 0.3): Mesh {
    const root = this.k.node('orb');
    const m = this.k.ball(root, d, color, {}, true);
    m.parent = null;
    root.dispose();
    return m;
  }

  /** A KayKit weapon in the hand frame (+y up like the others): `length` m long, held `grip` of the way up. */
  private held(path: string, length: number, grip: number): TransformNode {
    const n = this.k.node('held');
    const model = this.models.spawnSync(path, 'weapon', { height: length, shadow: false }).root;
    model.parent = n;
    model.position.y = -length * grip;
    return n;
  }
}
