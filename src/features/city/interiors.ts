import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { CameraView, Lighting, SpawnOptions } from '../../engine/index.ts';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Collider } from '@dimforge/rapier3d';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Experience, InteriorTheme, Profile } from '../../content/profile.ts';
import { signMesh, type Builder, type TextLine } from './kit.ts';
import { shade } from './kit.ts';
import { extrudedLogo, logoDisc } from './logos.ts';
import type { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import type { HouseLot } from './layout.ts';
import { awardsPanel, communityPanel, educationPanel, experiencePanel, projectPanel } from './panels.ts';

/** Indoors: camera close and capped, so you feel inside the room, not above a box. */
export const INDOOR_VIEW: CameraView = { zoom: 14, maxZoom: 15, beta: 0.95 };
/** Indoors: dark surroundings instead of sky, warm and slightly dimmer light. */
export const INDOOR_LIGHT: Lighting = {
  sky: Color3.FromHexString('#16141c'),
  ambient: 0.7,
  ambientColor: Color3.FromHexString('#ffe9d2'),
  sun: 0.55,
};

/** The basement under the Education house: warmer and a little dimmer. */
export const BASEMENT_LIGHT: Lighting = {
  sky: Color3.FromHexString('#120e0c'),
  ambient: 0.62,
  ambientColor: Color3.FromHexString('#ffd9b0'),
  sun: 0.45,
};

/** Furniture models (KayKit Furniture Bits, CC0). */
const F = (name: string) => `kaykit-furniture/${name}.gltf`;
const FURNITURE = {
  couch: F('couch_pillows'),
  armchair: F('armchair_pillows'),
  tableLow: F('table_low'),
  rug: F('rug_rectangle_stripes_A'),
  rugB: F('rug_rectangle_stripes_B'),
  lamp: F('lamp_standing'),
  lampTable: F('lamp_table'),
  chair: F('chair_A'),
  chairWood: F('chair_A_wood'),
  stool: F('chair_stool'),
  cabinet: F('cabinet_medium_decorated'),
  cabinetSmall: F('cabinet_small_decorated'),
  shelf: F('shelf_B_large_decorated'),
  books: F('book_set'),
  frameA: F('pictureframe_large_A'),
  frameB: F('pictureframe_large_B'),
  frameStand: F('pictureframe_standing_A'),
  cactusA: F('cactus_medium_A'),
  cactusB: F('cactus_medium_B'),
  cactusSmall: F('cactus_small_A'),
  boxes: 'kaykit-city/box_A.gltf',
  tableSmall: F('table_small'),
  pillowA: F('pillow_A'),
  pillowB: F('pillow_B'),
} as const;
export const INTERIOR_MODELS: string[] = Object.values(FURNITURE);

/** Room size (m). Interiors live far from the city, one slot each; doors teleport you there. */
export const ROOM = { width: 24, depth: 18, height: 4.6, slotX: 600, slotSpacing: 40 } as const;
const HW = ROOM.width / 2;
const HD = ROOM.depth / 2;
/** A small, low room under the Education house, reached by a trapdoor. */
const BASEMENT = { width: 14, depth: 10, height: 3.8, z: 60 } as const;
/** Trapdoor in the library (room-local). */
const HATCH = { x: HW - 3.4, z: -5.6 } as const;

/** Something inside you can walk up to and press Enter on. */
export interface Exhibit {
  id: string;
  x: number;
  z: number;
  label: string;
  /** Panel to open. */
  content?: () => HTMLElement;
  /** Or something to do instead (e.g. open a link). */
  action?: () => void;
  /** Or move the player to another room (world coords). */
  goTo?: { x: number; z: number; yaw: number; light: Lighting };
}

export interface BuiltInterior {
  /** Where you appear when entering (facing into the room, +z). */
  entry: { x: number; z: number; yaw: number };
  /** Stand here and press Enter to leave. */
  exit: { x: number; z: number };
  exhibits: Exhibit[];
  props: { tag: string; x: number; z: number; yaw: number }[];
  /** Breakable tech logos in this house (all its rooms). */
  logos: RoomLogo[];
  /** An emoji for what's inside (god view list). */
  icon: string;
  /** Floor areas (world) and their light: the city lights whichever the camera is in. */
  zones: {
    x: number;
    z: number;
    hw: number;
    hd: number;
    light: Lighting;
    label: string;
    entry: { x: number; z: number };
  }[];
  /** Every frame: hide the walls between the camera and the room. */
  update(camera: Vector3, t: number): void;
}

interface Wall {
  group: TransformNode;
  /** Outward normal (x, z) and a point on the wall. */
  nx: number;
  nz: number;
  cx: number;
  cz: number;
  hidden: boolean;
}

/** A floating tech logo you can smash for its badge. Broken, its stand shatters and the logo drops to the floor. */
export interface RoomLogo {
  name: string;
  node: TransformNode;
  /** Stand shatters away, logo lies on the floor (`animate` = false: already broken on an earlier visit). */
  smash(animate: boolean): void;
}

/** Furniture built in its own group so it can be smashed away later (not merged, colliders kept). */
interface Breakable {
  node: TransformNode;
  colliders: Collider[];
}

/** Register a floater as a breakable logo, with the stand it sits on (if any). */
/** `upright`: a 3D badge (the Scholar cap) sits on the floor instead of lying flat. */
function addLogo(room: Room, name: string, node: TransformNode, stand?: Breakable, upright = false): void {
  room.logos.push({
    name,
    node,
    smash: (animate) => {
      const i = room.floaters.findIndex((f) => f.mesh === node);
      if (i >= 0) room.floaters.splice(i, 1);
      if (stand) for (const c of stand.colliders) room.b.world.removeCollider(c, false);
      // Lying face up on the floor, like a dropped painting.
      const flat = upright
        ? { x: 0, y: room.rand() * Math.PI * 2, height: 0.12 }
        : { x: Math.PI / 2, y: (room.rand() - 0.5) * 0.8, height: 0.03 };
      if (!animate) {
        stand?.node.dispose(false, false);
        node.rotationQuaternion = null;
        node.rotation.set(flat.x, flat.y, 0);
        node.position.y = flat.height;
        return;
      }
      if (stand) shatter(room.b.scene, stand.node.getChildren() as TransformNode[], () => stand.node.dispose());
      drop(room.b.scene, node, flat);
    },
  });
}

/** Let a logo fall and tip over onto the floor. */
function drop(scene: Scene, node: TransformNode, flat: { x: number; y: number; height: number }): void {
  node.rotationQuaternion = null;
  const from = { y: node.position.y, rx: node.rotation.x, ry: node.rotation.y };
  let t = 0;
  const DURATION = 0.55;
  const obs = scene.onBeforeRenderObservable.add(() => {
    t += Math.min(scene.getEngine().getDeltaTime() / 1000, 0.05);
    const k = Math.min(1, t / DURATION);
    const e = k * k; // falls faster and faster
    node.position.y = from.y + (flat.height - from.y) * e;
    node.rotation.x = from.rx + (flat.x - from.rx) * e;
    node.rotation.y = from.ry + (flat.y - from.ry) * k;
    if (k >= 1) scene.onBeforeRenderObservable.remove(obs);
  });
}

/** Fling the pieces apart, spinning and shrinking, then call done. */
function shatter(scene: Scene, parts: TransformNode[], done: () => void): void {
  const bits = parts.map((n) => ({
    n,
    v: new Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 3, (Math.random() - 0.5) * 5),
    spin: new Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
    s: n.scaling.clone(),
  }));
  for (const { n } of bits) n.rotationQuaternion = null;
  let t = 0;
  const DURATION = 0.9;
  const obs = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.05);
    t += dt;
    const k = Math.max(0, 1 - t / DURATION);
    for (const b of bits) {
      b.v.y -= 18 * dt;
      b.n.position.addInPlace(b.v.scale(dt));
      b.n.rotation.addInPlace(b.spin.scale(dt));
      b.n.scaling.copyFrom(b.s.scale(k));
    }
    if (t >= DURATION) {
      scene.onBeforeRenderObservable.remove(obs);
      done();
    }
  });
}

/** Room-local placement helper: (x, z) relative to the room center. */
class Room {
  readonly b: Builder;
  readonly ox: number;
  readonly oz: number;
  readonly root: TransformNode;
  readonly walls: Wall[] = [];
  /** Meshes that bob and spin (tech logos). */
  readonly floaters: { mesh: TransformNode; y: number; phase: number }[] = [];
  /** Breakable tech logos (each gives a badge once). */
  readonly logos: RoomLogo[] = [];
  private seed: number;
  /** Meshes added here get a soft glow halo. */
  readonly glow: GlowLayer | undefined;

  /** Half width / half depth / height of this room. */
  readonly hw: number;
  readonly hd: number;
  readonly h: number;

  constructor(
    b: Builder,
    id: string,
    ox: number,
    oz: number,
    seed: number,
    glow?: GlowLayer,
    size: { width: number; depth: number; height: number } = ROOM,
  ) {
    this.b = b;
    this.hw = size.width / 2;
    this.hd = size.depth / 2;
    this.h = size.height;
    this.glow = glow;
    this.ox = ox;
    this.oz = oz;
    this.seed = seed + 1;
    this.root = new TransformNode(`${id}-interior`, b.scene);
    this.root.position.set(ox, 0, oz);
  }

  /** Where new furniture goes (the room, or a breakable group while one is being built). */
  private target: TransformNode | null = null;

  private get into(): TransformNode {
    return this.target ?? this.root;
  }

  /** Build furniture into its own group (not merged, colliders recorded) so it can be smashed later. */
  breakable(name: string, build: () => void): Breakable {
    const node = new TransformNode(`stand-${name}`, this.b.scene);
    node.parent = this.root;
    const colliders: Collider[] = [];
    this.target = node;
    this.b.capture = colliders;
    try {
      build();
    } finally {
      this.target = null;
      this.b.capture = null;
    }
    return { node, colliders };
  }

  /** Furniture you can smash (room-local x, z): everything `build` makes breaks together. */
  smash(name: string, x: number, z: number, radius: number, height: number, build: () => void): void {
    if (this.target) return build(); // part of a logo's stand: breaks with the logo instead
    this.b.smashable(`${this.root.name}-${name}`, { x: this.ox + x, z: this.oz + z, radius, height }, build);
  }

  rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /** Box with its bottom at y (local), optional collider. */
  box(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    opts: { solid?: boolean; parent?: TransformNode; cast?: boolean; yaw?: number } = {},
  ): Mesh {
    const m = this.b.box(name, w, h, d, color, { parent: opts.parent ?? this.into, cast: opts.cast ?? true });
    const parentIsRoot = !opts.parent || opts.parent === this.root || opts.parent === this.target;
    m.position.set(x, y + h / 2, z);
    if (opts.yaw) m.rotation.y = opts.yaw;
    if (opts.solid && parentIsRoot) {
      this.b.boxCollider(this.ox + x, y + h / 2, this.oz + z, w / 2, h / 2, d / 2, opts.yaw ?? 0);
    }
    return m;
  }

  cylinder(
    name: string,
    x: number,
    y: number,
    z: number,
    h: number,
    dTop: number,
    dBottom: number,
    color: string,
    solid = false,
  ): Mesh {
    const m = this.b.finish(
      CreateCylinder(name, { height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: 16 }, this.b.scene),
      color,
      { parent: this.into },
    );
    m.position.set(x, y + h / 2, z);
    if (solid) this.b.cylinderCollider(this.ox + x, this.oz + z, y + h, Math.max(dTop, dBottom) / 2);
    return m;
  }

  sphere(name: string, x: number, y: number, z: number, d: number, color: string): Mesh {
    const m = this.b.finish(CreateSphere(name, { diameter: d, segments: 10 }, this.b.scene), color, {
      parent: this.into,
    });
    m.position.set(x, y, z);
    return m;
  }

  /** Text board on a wall (or free-standing). `facing` = direction the text faces, as a yaw (0 = -z… see below). */
  board(
    name: string,
    wall: 'back' | 'left' | 'right' | 'front' | null,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    lines: TextLine[],
    colors: { bg: string; fg: string },
    align: 'center' | 'left' = 'center',
  ): Mesh {
    const plane = signMesh(this.b, name, w, h, lines, colors, align);
    plane.parent = wall ? this.wallGroup(wall) : this.into;
    plane.position.set(x, y, z);
    // Planes face -z. back wall faces -z (into the room); left faces +x; right faces -x; front faces +z.
    plane.rotation.y = { back: 0, left: -Math.PI / 2, right: Math.PI / 2, front: Math.PI, none: 0 }[wall ?? 'none'];
    return plane;
  }

  /**
   * A furniture model at room-local (x, z), bottom on the floor (or at opts.y).
   * `solid` adds a box collider the size of the model.
   */
  model(
    path: string,
    x: number,
    z: number,
    opts: SpawnOptions & { solid?: boolean; wall?: 'back' | 'left' | 'right' } = {},
  ): void {
    // Free-standing furniture can be smashed; wall pieces and flat rugs (no shadow) can't.
    if (!opts.wall && opts.shadow !== false && !this.target) {
      const g = this.b.smashable(
        `${this.root.name}-furniture`,
        { x: this.ox + x, z: this.oz + z, radius: 0.5, height: 1 },
        () => this.place(path, x, z, opts),
      );
      if (g) {
        // Fit the hit shape to the model.
        const size = this.b.models.size(path);
        const node = g.nodes[0]?.getChildren()[0] as TransformNode | undefined;
        const k = node?.scaling ?? { x: 1, y: 1, z: 1 };
        const h = size.y * k.y;
        g.radius = Math.max(0.3, (Math.max(size.x * k.x, size.z * k.z) / 2) * 0.9);
        g.halfHeight = h / 2;
        g.y = (opts.y ?? 0) + h / 2;
        g.hp = h > 1.4 || g.radius > 1 ? 3 : 2;
      }
      return;
    }
    this.place(path, x, z, opts);
  }

  private place(
    path: string,
    x: number,
    z: number,
    opts: SpawnOptions & { solid?: boolean; wall?: 'back' | 'left' | 'right' },
  ): void {
    const parent = opts.wall ? this.wallGroup(opts.wall) : this.into;
    const { root } = this.b.model(path, `${path}-${x}-${z}`, { ...opts, parent, x, z });
    if (opts.solid) {
      const size = this.b.models.size(path);
      const s = root.getChildren()[0] as TransformNode;
      const k = s.scaling;
      const yaw = opts.yaw ?? 0;
      this.b.boxCollider(
        this.ox + x,
        (opts.y ?? 0) + (size.y * k.y) / 2,
        this.oz + z,
        (size.x * k.x) / 2,
        (size.y * k.y) / 2,
        (size.z * k.z) / 2,
        yaw,
      );
    }
  }

  wallGroup(wall: 'back' | 'left' | 'right' | 'front'): TransformNode {
    return this.walls[{ back: 0, front: 1, left: 2, right: 3 }[wall]]!.group;
  }
}

function plant(room: Room, x: number, z: number): void {
  room.smash('plant', x, z, 0.45, 1.2, () => {
    room.model(room.rand() < 0.5 ? FURNITURE.cactusA : FURNITURE.cactusB, x, z, {
      height: 1.2,
      yaw: room.rand() * 6.28,
    });
    room.b.cylinderCollider(room.ox + x, room.oz + z, 1.2, 0.4);
  });
}

/** Cozy corner: rug, couch facing the room, coffee table, armchair, standing lamp. `facing` = +1 couch faces -z. */
function lounge(room: Room, x: number, z: number, rug = FURNITURE.rug): void {
  room.model(rug, x, z - 1, { width: 5.2, shadow: false });
  room.model(FURNITURE.couch, x, z + 0.6, { width: 3.2, yaw: Math.PI, solid: true });
  room.smash('coffee-table', x, z - 1.2, 0.9, 0.5, () => {
    room.model(FURNITURE.tableLow, x, z - 1.2, { width: 1.8, solid: true });
    room.model(FURNITURE.books, x - 0.4, z - 1.2, { y: 0.38, width: 0.5, yaw: 0.3 });
  });
  room.model(FURNITURE.armchair, x + (x < 0 ? 2.9 : -2.9), z - 1.2, {
    width: 1.4,
    yaw: x < 0 ? -Math.PI / 2 : Math.PI / 2,
    solid: true,
  });
  room.model(FURNITURE.lamp, x + (x < 0 ? -2.1 : 2.1), z + 0.8, { height: 2.1 });
}

/** A window on a side wall (light coming in), at room-local z. Part of the wall, so it fades with it. */
function wallWindow(room: Room, wall: 'left' | 'right', z: number): void {
  const g = room.wallGroup(wall);
  const s = wall === 'left' ? -1 : 1;
  const x = s * (HW - 0.06);
  const opts = { parent: g, cast: false };
  room.box('window-frame', x, 1.15, z, 0.12, 1.9, 2.3, '#fdfcf7', opts);
  const glass = room.box('window-glass', x - s * 0.04, 1.3, z, 0.06, 1.6, 2.0, '#cfe8ff', opts);
  glass.material = room.b.mat('#cfe8ff', true);
  room.box('window-bar', x - s * 0.08, 1.3, z, 0.05, 1.6, 0.08, '#fdfcf7', opts);
  room.box('window-bar', x - s * 0.08, 2.06, z, 0.05, 0.08, 2.0, '#fdfcf7', opts);
  room.box('window-sill', x - s * 0.12, 1.08, z, 0.3, 0.08, 2.5, '#fdfcf7', opts);
}

/** Desk with a monitor; `yaw` turns the whole thing. */
function deskWithMonitor(room: Room, x: number, z: number, screen = '#48cae4'): void {
  room.smash('desk', x, z, 0.8, 1.25, () => {
    room.box('desk', x, 0.72, z, 1.6, 0.06, 0.8, '#ddb892', { solid: false });
    room.box('desk-legs', x, 0, z, 1.5, 0.72, 0.7, '#7f5539', { solid: true });
    room.box('monitor', x, 0.78, z + 0.15, 0.7, 0.45, 0.05, '#212529');
    room.box('monitor-screen', x, 0.81, z + 0.12, 0.62, 0.38, 0.01, screen);
  });
  room.model(FURNITURE.chair, x, z - 0.8, { height: 1.05, yaw: 0 });
}

/** The main exhibit: a reception desk with the company sign facing the entrance. */
function receptionDesk(room: Room, e: Experience, color: string, z = -0.6): Exhibit {
  room.box('reception', 0, 0, z, 3.4, 1.05, 0.9, color, { solid: true });
  room.box('reception-top', 0, 1.05, z, 3.6, 0.06, 1.05, '#f8f9fa');
  room.board(
    'reception-sign',
    null,
    0,
    0.55,
    z - 0.48,
    3.2,
    0.8,
    [
      { text: e.company, size: 44, bold: true },
      { text: `${e.role} · ${e.period}`, size: 22 },
    ],
    { bg: '#2b2d42', fg: '#ffffff' },
  );
  return { id: 'desk', x: 0, z: z - 1.5, label: `Read about ${e.company}`, content: () => experiencePanel(e) };
}

/** The summary as a banner, with the highlights as framed posters below it, on the back wall. */
function highlightPosters(room: Room, e: Experience, colors: { bg: string; fg: string }): void {
  const list = e.highlights.slice(0, 4);
  const w = Math.min(3.6, (ROOM.width - 2) / Math.max(1, list.length) - 0.5);
  const back = room.wallGroup('back');
  // Summary banner just above the posters, same width and style, so they read as one group.
  const rowW = list.length ? list.length * (w + 0.5) - 0.5 : ROOM.width / 2;
  room.box('banner-frame', 0, 2.86, HD - 0.08, rowW + 0.16, 0.76, 0.06, '#495057', { parent: back });
  room.board(
    'summary-banner',
    'back',
    0,
    3.24,
    HD - 0.12,
    rowW,
    0.7,
    [{ text: e.summary, size: 44, bold: true }],
    colors,
  );
  list.forEach((h, i) => {
    const x = (i - (list.length - 1) / 2) * (w + 0.5);
    room.box('poster-frame', x, 0.6, HD - 0.08, w + 0.16, 2.06, 0.06, '#495057', { parent: back });
    room.board(
      `poster-${i}`,
      'back',
      x,
      1.63,
      HD - 0.12,
      w,
      1.9,
      [{ text: h, size: 34, bold: true, wrap: true }],
      colors,
    );
  });
}

/** Desk at the back of the room, near the wall of highlights. */
const DESK_Z = HD - 3.2;

/**
 * One stand per tech in two rows toward the entrance (an aisle down the middle),
 * each with the tech's logo on a glowing plate spinning above it.
 * `stand` builds the theme's furniture at (x, z) and returns the plate's height.
 */
/** `rims` = glow color per plate (cycled); defaults to cyan. */
function techStands(
  room: Room,
  names: string[],
  stand: (x: number, z: number) => number,
  rims: string[] = ['#6fffe9'],
  /** One centered row at this z (one stand per name), instead of two rows of at least 2. */
  row?: { z: number; gap: number },
): void {
  const n = row ? names.length : Math.max(4, names.length + (names.length % 2));
  const perRow = row ? n : n / 2;
  const gap = row?.gap ?? 4.4;
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / perRow);
    const x = ((i % perRow) - (perRow - 1) / 2) * gap;
    const z = row ? row.z : -3.4 + r * 3.8;
    const name = names[i];
    if (!name) {
      stand(x, z); // a spare stand (rows stay even): plain furniture
      continue;
    }
    let y = 0;
    const furniture = room.breakable(`${name}-${i}`, () => (y = stand(x, z)));
    const rim = room.b.mat(rims[i % rims.length]!, true);
    const { node: plate, glowing } = logoDisc(room.b.scene, name, 0.8, rim, room.root);
    for (const m of glowing) room.glow?.addIncludedOnlyMesh(m);
    plate.position.set(x, y, z);
    room.floaters.push({ mesh: plate, y, phase: i * 0.9 });
    addLogo(room, name, plate, furniture);
  }
}

/** Office: a round meeting table with stools. */
function meetingTable(room: Room, x: number, z: number, color: string): number {
  room.cylinder('meeting-table', x, 0, z, 0.74, 1.5, 1.5, '#f8f9fa', true);
  room.cylinder('meeting-leg', x, 0, z, 0.7, 0.2, 0.5, '#495057');
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    room.cylinder('stool', x + Math.cos(a) * 1.15, 0, z + Math.sin(a) * 1.15, 0.45, 0.45, 0.45, color);
  }
  return 1.75;
}

/** Studio: an easel; the logo plate is the painting. */
function easel(room: Room, x: number, z: number): number {
  for (const dx of [-0.35, 0.35]) {
    const leg = room.box('easel-leg', x + dx, 0, z + 0.1, 0.06, 1.9, 0.06, '#9c6644');
    leg.rotation.z = dx > 0 ? 0.12 : -0.12;
  }
  const back = room.box('easel-leg', x, 0, z + 0.45, 0.06, 1.8, 0.06, '#9c6644');
  back.rotation.x = 0.3;
  room.box('easel-shelf', x, 0.95, z, 0.9, 0.05, 0.12, '#9c6644');
  return 1.55;
}

/** Research: a white lab bench with a microscope. */
function microscopeBench(room: Room, x: number, z: number): number {
  room.box('bench', x, 0, z, 1.8, 0.9, 0.8, '#f1f3f5', { solid: true });
  room.box('microscope-base', x - 0.3, 0.9, z, 0.3, 0.05, 0.25, '#212529');
  room.box('microscope-arm', x - 0.3, 0.95, z + 0.08, 0.06, 0.4, 0.06, '#212529');
  const tube = room.cylinder('microscope-tube', x - 0.3, 1.15, z - 0.02, 0.3, 0.07, 0.09, '#495057');
  tube.rotation.x = -0.4;
  for (const [dx, c] of [
    [0.3, '#80ffdb'],
    [0.5, '#ffafcc'],
  ] as const)
    room.cylinder('flask', x + dx, 0.9, z, 0.22, 0.06, 0.16, c);
  return 2.0;
}

/** Library: a reading table with an open book and a lamp. */
function readingTable(room: Room, x: number, z: number): number {
  room.box('table', x, 0, z, 2, 0.75, 1.1, '#7f5539', { solid: true });
  room.box('open-book', x, 0.75, z, 0.55, 0.03, 0.38, '#f8f9fa', { cast: false });
  room.model(FURNITURE.chairWood, x - 0.4, z - 0.85, { height: 1.05 });
  room.model(FURNITURE.books, x - 0.75, z + 0.25, { y: 0.75, width: 0.45, yaw: 0.2 });
  room.cylinder('lamp-stand', x + 0.7, 0.75, z, 0.4, 0.04, 0.04, '#343a40');
  room.cylinder('lamp-shade', x + 0.7, 1.15, z, 0.22, 0.1, 0.3, '#ffd166');
  return 1.65;
}

function buildShell(
  room: Room,
  floor: string,
  wallColor: string,
  trim: string,
  exit: 'door' | 'stairs' = 'door',
): void {
  const { b } = room;
  const H = room.h;
  const HW = room.hw;
  const HD = room.hd;
  const W = HW * 2;
  const D = HD * 2;
  room.box('floor', 0, -0.2, 0, W, 0.2, D, floor, { cast: false });
  // Floor boards / tiles: thin seams so the floor isn't one flat color.
  const seam = shade(floor, -0.1);
  const seams: Mesh[] = [];
  for (let z = -HD + 0.6; z < HD; z += 0.6)
    seams.push(room.box('seam', 0, 0, z, W, 0.006, 0.03, seam, { cast: false }));
  for (let x = -HW + 2; x < HW; x += 2.4) {
    for (let z = -HD + 0.3 + (Math.round(x) % 2 ? 0.6 : 0); z < HD; z += 1.2) {
      seams.push(room.box('seam', x, 0, z, 0.03, 0.006, 0.6, seam, { cast: false }));
    }
  }
  const merged = Mesh.MergeMeshes(seams, true); // one draw call
  if (merged) {
    merged.isPickable = false;
    merged.receiveShadows = true;
  }
  b.boxCollider(room.ox, -0.5, room.oz, HW + 1, 0.5, HD + 1);

  const T = 0.3;
  const defs = [
    { name: 'back', x: 0, z: HD + T / 2, w: W + 2 * T, d: T, nx: 0, nz: 1 },
    { name: 'front', x: 0, z: -HD - T / 2, w: W + 2 * T, d: T, nx: 0, nz: -1 },
    { name: 'left', x: -HW - T / 2, z: 0, w: T, d: D, nx: -1, nz: 0 },
    { name: 'right', x: HW + T / 2, z: 0, w: T, d: D, nx: 1, nz: 0 },
  ];
  for (const d of defs) {
    const group = new TransformNode(`wall-${d.name}`, b.scene);
    group.parent = room.root;
    room.box(`wall-${d.name}`, d.x, 0, d.z, d.w, H, d.d, wallColor, { parent: group, cast: false });
    room.box(`trim-${d.name}`, d.x, 0, d.z, d.w + 0.02, 0.15, d.d + 0.02, trim, { parent: group, cast: false });
    b.boxCollider(room.ox + d.x, H / 2, room.oz + d.z, d.w / 2, H / 2 + 2, d.d / 2); // tall: no jumping out
    room.walls.push({ group, nx: d.nx, nz: d.nz, cx: room.ox + d.x, cz: room.oz + d.z, hidden: false });
  }

  if (exit === 'stairs') {
    stairsUp(room);
    return;
  }
  // Exit door on the front wall (you came in here).
  const front = room.wallGroup('front');
  room.box('exit-door', 0, 0, -HD + 0.02, 1.5, 2.4, 0.12, '#6b4226', { parent: front });
  room.board('exit-sign', 'front', 0, 2.75, -HD + 0.05, 1.2, 0.4, [{ text: 'EXIT', size: 36, bold: true }], {
    bg: '#2a9d8f',
    fg: '#ffffff',
  });
  room.box('doormat', 0, 0, -HD + 1.2, 2, 0.02, 1.2, '#9c6644', { cast: false });
}

/** Basement exit: wooden stairs with a handrail along the front wall (front-right corner). */
function stairsUp(room: Room): void {
  const { hd, h } = room;
  const steps = 7;
  const rise = (h * 0.68) / steps; // stops short of the top: no ceiling to meet, and the wall boards stay in view
  const run = 0.55;
  const x0 = 1.4;
  const z = -hd + 0.75;
  for (let i = 0; i < steps; i++) {
    const x = x0 + i * run;
    room.box('stair', x, 0, z, run, (i + 1) * rise, 1.4, i % 2 ? '#8b5a2b' : '#9c6644');
    room.box('stair-nose', x - run / 2 + 0.03, (i + 1) * rise, z, 0.06, 0.04, 1.44, '#5a3e2b', { cast: false });
  }
  // Handrail on the open side.
  const end = x0 + (steps - 1) * run;
  for (let i = 0; i < steps; i += 2) {
    const x = x0 + i * run;
    room.cylinder('stair-post', x, (i + 1) * rise, z + 0.68, 0.9, 0.06, 0.06, '#5a3e2b');
  }
  const rail = room.box(
    'stair-rail',
    (x0 + end) / 2,
    0,
    z + 0.68,
    Math.hypot(end - x0, (steps - 1) * rise) + 0.3,
    0.06,
    0.06,
    '#5a3e2b',
  );
  rail.position.y = rise + 0.9 + ((steps - 1) * rise) / 2;
  rail.rotation.z = Math.atan2((steps - 1) * rise, end - x0);
  room.b.boxCollider(room.ox + (x0 + end) / 2, 1, room.oz + z, (end - x0) / 2 + run / 2, 1, 0.72);
}

/** Warm fairy lights draped along a wall. Part of the wall, so they glow (not merged). */
function stringLights(room: Room, z: number, from: number, to: number, y: number): void {
  const back = room.wallGroup('back');
  const colors = ['#ffd166', '#ffb4a2', '#fff3b0', '#ffc8dd'];
  const n = 26;
  const sag = 0.35;
  const at = (t: number) => ({ x: from + (to - from) * t, y: y - sag * Math.sin(t * Math.PI * 2) ** 2 + 0.07 });
  // The wire: short segments merged into one mesh.
  const wire: Mesh[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = at(i / (n * 2));
    const c = at((i + 1) / (n * 2));
    const seg = room.box(
      'fairy-wire',
      (a.x + c.x) / 2,
      0,
      z + 0.02,
      Math.hypot(c.x - a.x, c.y - a.y) + 0.02,
      0.02,
      0.02,
      '#3d2b1f',
      {
        parent: back,
        cast: false,
      },
    );
    seg.position.y = (a.y + c.y) / 2;
    seg.rotation.z = Math.atan2(c.y - a.y, c.x - a.x);
    wire.push(seg);
  }
  const merged = Mesh.MergeMeshes(wire, true);
  merged?.setParent(back); // keeps the baked world position
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = from + (to - from) * t;
    const dy = -sag * Math.sin(t * Math.PI * 2) ** 2; // two swoops
    const bulb = room.sphere('fairy-light', x, y + dy, z, 0.11, colors[i % colors.length]!);
    bulb.parent = back;
    bulb.material = room.b.mat(colors[i % colors.length]!, true);
    room.glow?.addIncludedOnlyMesh(bulb);
  }
}

/** Basement details: brick lower walls, copper pipes, a little window, photos, a side table, pillows. */
function basementDressing(room: Room): void {
  const { hw, hd, h } = room;
  const brick = '#a4553a';
  const mortar = '#c9b6a0';
  const cap = '#5a3e2b';
  // Exposed brick along the bottom of each wall (part of the wall, so it fades with it).
  for (const wall of ['back', 'left', 'right'] as const) {
    const g = room.wallGroup(wall);
    const along = wall === 'back' ? hw * 2 : hd * 2;
    const parts: Mesh[] = [];
    const place = (name: string, y: number, hgt: number, t: number, inset: number, color: string) => {
      const m =
        wall === 'back'
          ? room.box(name, 0, y, hd - inset, along, hgt, t, color, { parent: g, cast: false })
          : room.box(name, (wall === 'left' ? -1 : 1) * (hw - inset), y, 0, t, hgt, along, color, {
              parent: g,
              cast: false,
            });
      parts.push(m);
    };
    place('brick', 0.15, 0.95, 0.06, 0.03, brick);
    for (const y of [0.45, 0.78]) place('mortar', y, 0.03, 0.07, 0.03, mortar);
    place('brick-cap', 1.1, 0.06, 0.1, 0.05, cap);
    // One mesh per wall (sub-materials kept), still fading with the wall.
    Mesh.MergeMeshes(parts, true, true, undefined, false, true)?.setParent(g);
  }
  // Copper pipes along the top of the back and left walls, with brackets.
  const copper = '#c47a3a';
  const back = room.wallGroup('back');
  const left = room.wallGroup('left');
  const pipe = room.cylinder('pipe', 0, 0, 0, hw * 2, 0.12, 0.12, copper);
  pipe.parent = back;
  pipe.rotation.z = Math.PI / 2;
  pipe.position.set(0, h - 0.12, hd - 0.12);
  const pipe2 = room.cylinder('pipe', 0, 0, 0, hd * 2, 0.12, 0.12, copper);
  pipe2.parent = left;
  pipe2.rotation.x = Math.PI / 2;
  pipe2.position.set(-hw + 0.12, h - 0.12, 0);
  const clips: Mesh[] = [];
  for (let x = -hw + 1; x < hw; x += 2.4) {
    clips.push(
      room.box('pipe-clip', x, h - 0.2, hd - 0.06, 0.08, 0.16, 0.12, '#495057', { parent: back, cast: false }),
    );
  }
  Mesh.MergeMeshes(clips, true)?.setParent(back);
  // A small, high basement window with moonlight.
  const wx = 4.5;
  room.box('cellar-window', wx, 2.1, hd - 0.06, 1.3, 0.8, 0.08, '#fdfcf7', { parent: back, cast: false });
  const glass = room.box('cellar-glass', wx, 2.16, hd - 0.1, 1.14, 0.68, 0.04, '#bde0fe', {
    parent: back,
    cast: false,
  });
  glass.material = room.b.mat('#bde0fe', true);
  room.box('cellar-bar', wx, 2.16, hd - 0.13, 0.05, 0.68, 0.03, '#fdfcf7', { parent: back, cast: false });
  room.box('cellar-sill', wx, 2.04, hd - 0.16, 1.4, 0.06, 0.18, cap, { parent: back, cast: false });
  // Old photos on the back wall: little landscapes (sky over ground) in wooden frames.
  const photos: [number, number, string, string][] = [
    [-3.95, 1.75, '#8ecae6', '#90be6d'],
    [-3.1, 2.0, '#ffb703', '#e76f51'],
    [-2.3, 1.7, '#bde0fe', '#2a9d8f'],
  ];
  const photoParts: Mesh[] = [];
  for (const [x, y, sky, ground] of photos) {
    const o = { parent: back, cast: false };
    photoParts.push(room.box('photo-frame', x, y, hd - 0.05, 0.62, 0.5, 0.04, cap, o));
    photoParts.push(room.box('photo-sky', x, y + 0.2, hd - 0.075, 0.5, 0.22, 0.02, sky, o));
    photoParts.push(room.box('photo-ground', x, y + 0.06, hd - 0.075, 0.5, 0.14, 0.02, ground, o));
    photoParts.push(room.box('photo-sun', x + 0.14, y + 0.3, hd - 0.09, 0.08, 0.08, 0.01, '#fff3b0', o));
  }
  Mesh.MergeMeshes(photoParts, true, true, undefined, false, true)?.setParent(back);
  // Side table with a lamp next to the armchair, pillows on the rug.
  room.model(FURNITURE.tableSmall, -4.1, 3.1, { height: 0.6, solid: true });
  room.model(FURNITURE.lampTable, -4.1, 3.1, { y: 0.6, height: 0.6 });
  room.model(FURNITURE.pillowA, 1.6, 1.2, { width: 0.6, yaw: 0.4, shadow: false });
  room.model(FURNITURE.pillowB, 2.2, 0.9, { width: 0.55, yaw: -0.5, shadow: false });
}

/** Library floor: an open trapdoor with stairs going down, a railing and a little sign. */
function trapdoor(room: Room, x: number, z: number): void {
  room.box('hatch-frame', x, 0, z, 1.95, 0.04, 1.95, '#5a3e2b', { cast: false });
  room.box('hatch-hole', x, 0.01, z, 1.6, 0.04, 1.6, '#140e0a', { cast: false });
  // The first steps, darker as they go down.
  for (let i = 0; i < 4; i++) {
    room.box('hatch-step', x, 0.02, z - 0.55 + i * 0.34, 1.3, 0.03, 0.26, shade('#9c6644', -0.2 - i * 0.18), {
      cast: false,
    });
  }
  // A warm glow at the bottom.
  const warm = room.box('hatch-glow', x, 0.025, z + 0.62, 1.3, 0.02, 0.22, '#ffb703', { cast: false });
  warm.material = room.b.mat('#ffb703', true);
  // Lid propped open on the far edge.
  const lid = room.box('hatch-lid', x, 0, z + 0.98, 1.6, 1.55, 0.08, '#8b5a2b');
  lid.rotation.x = -0.28;
  lid.position.z += 0.2;
  for (const dy of [-0.4, 0.4]) {
    const strap = room.box('hatch-strap', x, 0, z + 0.98, 1.62, 0.1, 0.1, '#343a40', { cast: false });
    strap.rotation.x = -0.28;
    strap.position.set(x, 0.78 + dy, z + 1.18 - dy * 0.28 - 0.02);
  }
  // Railing on the two open sides.
  const rail = '#5a3e2b';
  for (const [px, pz] of [
    [x + 0.95, z - 0.95],
    [x + 0.95, z + 0.95],
    [x - 0.95, z - 0.95],
  ] as const) {
    room.cylinder('rail-post', px, 0, pz, 1, 0.08, 0.08, rail);
  }
  room.box('rail', x + 0.95, 0.95, z, 0.08, 0.07, 1.95, rail);
  room.box('rail', x, 0.95, z - 0.95, 1.95, 0.07, 0.08, rail);
  room.b.boxCollider(room.ox + x, 0.5, room.oz + z, 0.98, 0.5, 0.98);
  // Sign on a post.
  room.box('sign-post', x - 1.25, 0, z + 0.7, 0.08, 1.45, 0.08, rail);
  room.board(
    'basement-sign',
    null,
    x - 1.25,
    1.62,
    z + 0.66,
    1.5,
    0.45,
    [{ text: 'Other & Beyond ↓', size: 30, bold: true }],
    {
      bg: '#fffcf2',
      fg: '#2b2d42',
    },
  );
}

/**
 * The basement: a cozy, low room with the minor-but-fun chapters, the math medals
 * and the extracurricular board, under fairy lights.
 */
function basement(room: Room, profile: Profile, upTo: NonNullable<Exhibit['goTo']>): Exhibit[] {
  const { hw, hd } = room;
  buildShell(room, '#7a5c43', '#e3d3bd', '#5a3e2b', 'stairs');
  const back = room.wallGroup('back');
  room.box('title-frame', 0, 2.42, hd - 0.08, 5.3, 0.86, 0.06, '#5a3e2b', { parent: back });
  room.board(
    'basement-title',
    'back',
    0,
    2.85,
    hd - 0.12,
    5.1,
    0.7,
    [
      { text: 'Other & Beyond', size: 40, bold: true },
      { text: 'the student years', size: 20 },
    ],
    { bg: '#fffcf2', fg: '#2b2d42' },
  );
  stringLights(room, hd - 0.14, -hw + 0.4, hw - 0.4, 3.55);
  // Cozy corner in the middle back, boxes in the corners.
  lounge(room, 0, 2.9, FURNITURE.rugB);
  for (const [x, z, k] of [
    [-hw + 0.8, hd - 0.8, 0],
    [-hw + 0.8, hd - 0.8, 1],
    [-hw + 1.75, hd - 0.7, 0],
    [-hw + 0.8, -hd + 0.75, 0],
  ] as const) {
    room.model(FURNITURE.boxes, x, z, { width: 0.9, y: k * 0.75, yaw: room.rand() * 0.6 - 0.3 });
  }
  plant(room, hw - 0.8, hd - 0.8);
  basementDressing(room);
  const exhibits: Exhibit[] = [{ id: 'upstairs', x: 0.3, z: -hd + 1.3, label: 'Go upstairs', goTo: upTo }];
  const awards = trophyShelf(room, profile, 'left', 0.9);
  const community = communityBoard(room, profile, 'right', 0.9);
  if (awards) exhibits.push(awards);
  if (community) exhibits.push(community);
  return exhibits;
}

// ---------- Themes ----------

function office(room: Room, e: Experience, color: string): Exhibit[] {
  buildShell(room, '#d9c5a0', '#f1ede4', color);
  const desk = receptionDesk(room, e, color, DESK_Z);
  highlightPosters(room, e, { bg: '#ffffff', fg: '#2b2d42' });
  techStands(room, e.tech, (x, z) => meetingTable(room, x, z, color));
  // Lounge in the back corner.
  lounge(room, -7.5, 7);
  room.model(FURNITURE.cabinet, -HW + 0.55, -2.5, { width: 2, yaw: Math.PI / 2, solid: true });
  room.model(FURNITURE.frameB, -HW + 0.1, -2.5, { wall: 'left', y: 2.2, width: 2.2, yaw: Math.PI / 2 });
  for (const x of [6, 8.5]) deskWithMonitor(room, x, 6.5);
  room.cylinder('water-cooler', HW - 0.8, 0, -HD + 1.2, 1.1, 0.4, 0.4, '#e9ecef', true);
  room.cylinder('water-bottle', HW - 0.8, 1.1, -HD + 1.2, 0.45, 0.3, 0.3, '#90e0ef');
  plant(room, -HW + 0.8, HD - 0.8);
  plant(room, HW - 0.8, HD - 0.8);
  wallWindow(room, 'left', 2.5);
  wallWindow(room, 'right', -2);
  wallWindow(room, 'right', 2.5);
  return [desk];
}

function lab(room: Room, e: Experience, color: string, leds: Mesh[]): Exhibit[] {
  buildShell(room, '#3d4451', '#ced4da', color);
  const desk = receptionDesk(room, e, '#495057', DESK_Z);
  highlightPosters(room, e, { bg: '#f8f9fa', fg: '#212529' });
  techStands(room, e.tech, (x, z) => {
    deskWithMonitor(room, x, z, '#80ffdb');
    return 1.95;
  });
  // Server racks along the right wall, with blinking lights.
  for (let i = 0; i < 6; i++) {
    const z = -4.5 + i * 1.6;
    room.smash('rack', HW - 1.1, z, 0.7, 2.3, () => {
      room.box('rack', HW - 1.1, 0, z, 1.1, 2.3, 1.2, '#14213d', { solid: true });
      for (let r = 0; r < 5; r++) {
        const led = room.box(
          'led',
          HW - 1.67,
          0.4 + r * 0.38,
          z - 0.3 + room.rand() * 0.6,
          0.02,
          0.05,
          0.12,
          '#38b000',
          {
            cast: false,
          },
        );
        led.material = room.b.mat('#38b000', true);
        leds.push(led);
      }
    });
  }
  room.box('cable-tray', HW - 1.1, 2.6, 0, 1.2, 0.08, 10, '#adb5bd', { cast: false });
  plant(room, -HW + 0.8, -HD + 1.2);
  wallWindow(room, 'left', -2);
  wallWindow(room, 'left', 2.5);
  // Coffee corner, back-left.
  room.model(FURNITURE.cabinetSmall, -HW + 0.7, HD - 1.4, { width: 1.1, yaw: Math.PI / 2, solid: true });
  room.model(FURNITURE.stool, -HW + 2.1, HD - 1.6, { height: 0.75 });
  room.model(FURNITURE.stool, -HW + 2.1, HD - 3, { height: 0.75 });
  return [desk];
}

function research(room: Room, e: Experience, color: string): Exhibit[] {
  buildShell(room, '#dee2e6', '#f8f9fa', color);
  const desk = receptionDesk(room, e, color, DESK_Z);
  highlightPosters(room, e, { bg: '#ffffff', fg: '#1d3557' });
  techStands(room, e.tech, (x, z) => microscopeBench(room, x, z));
  // Shelves of flasks and binders on the right wall.
  for (let i = 0; i < 3; i++) {
    const z = 1 + i * 2.4;
    room.smash('flask-shelf', HW - 0.4, z, 0.9, 2.2, () => {
      room.box('shelf', HW - 0.4, 0, z, 0.6, 2.2, 2, '#adb5bd', { solid: true });
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 5; k++) {
          const c = ['#80ffdb', '#ffafcc', '#ffd166', '#a2d2ff'][(i + row + k) % 4]!;
          room.cylinder('flask', HW - 0.45, 0.25 + row * 0.7, z - 0.8 + k * 0.4, 0.26, 0.08, 0.18, c);
        }
      }
    });
  }
  // A whiteboard of scribbles on the left wall.
  room.board(
    'whiteboard',
    'left',
    -HW + 0.06,
    1.9,
    3,
    5,
    1.8,
    [
      { text: 'p < 0.05 ✓', size: 40, bold: true },
      { text: 'question → data → paper', size: 30, wrap: true },
    ],
    { bg: '#ffffff', fg: '#1d3557' },
  );
  plant(room, -HW + 0.8, -HD + 1.2);
  plant(room, HW - 0.8, -HD + 1.2);
  return [desk];
}

function studio(room: Room, e: Experience, color: string): Exhibit[] {
  buildShell(room, '#e9edc9', '#fefae0', color);
  const desk = receptionDesk(room, e, color, DESK_Z);
  // A big screen instead of posters.
  room.box('screen-frame', 0, 0.55, HD - 0.1, 9.2, 2.7, 0.08, '#111111', { parent: room.wallGroup('back') });
  room.board(
    'screen',
    'back',
    0,
    1.9,
    HD - 0.15,
    9,
    2.5,
    [
      { text: e.summary, size: 36, bold: true, wrap: true },
      ...e.highlights.slice(0, 4).map((h) => ({ text: `• ${h}`, size: 24, wrap: true })),
    ],
    { bg: '#1d3557', fg: '#f1faee' },
    'left',
  );
  techStands(room, e.tech, (x, z) => easel(room, x, z));
  // Lounge in the back-left corner: couch, bean bags.
  lounge(room, -8, 7.2, FURNITURE.rugB);
  for (const [x, z, c] of [
    [-10.5, 4.2, '#2a9d8f'],
    [-5.2, 4.6, '#f4a261'],
  ] as const)
    room.sphere('beanbag', x, 0.35, z, 1, c);
  // Ping-pong table in the back-right corner.
  room.smash('pingpong', 7.5, 5.5, 1.3, 0.9, () => {
    room.box('pingpong', 7.5, 0, 5.5, 2.7, 0.74, 1.5, '#2d6a4f', { solid: true });
    room.box('pingpong-net', 7.5, 0.74, 5.5, 0.04, 0.16, 1.6, '#f8f9fa');
    room.sphere('ball', 8.2, 0.82, 5.2, 0.06, '#ffffff');
  });
  plant(room, HW - 0.8, -HD + 1.2);
  plant(room, -HW + 0.8, -HD + 1.2);
  return [desk];
}

function library(room: Room, profile: Profile, downTo: NonNullable<Exhibit['goTo']>): Exhibit[] {
  buildShell(room, '#b08968', '#efe6d5', '#7f5539');
  const bookColors = ['#9d0208', '#264653', '#e9c46a', '#2a9d8f', '#6a4c93', '#f4a261', '#1d3557'];
  // Bookshelves on the left wall.
  for (let i = 0; i < 4; i++) {
    const z = -4.2 + i * 2.6;
    room.smash('bookshelf', -HW + 0.4, z, 1, 2.6, () => {
      room.box('shelf', -HW + 0.4, 0, z, 0.6, 2.6, 2.2, '#6f4518', { solid: true });
      for (let row = 0; row < 4; row++) {
        let bz = z - 1;
        while (bz < z + 0.95) {
          const w = 0.08 + room.rand() * 0.1;
          const h = 0.38 + room.rand() * 0.18;
          const c = bookColors[Math.floor(room.rand() * bookColors.length)]!;
          room.box('book', -HW + 0.7, 0.1 + row * 0.62, bz + w / 2, 0.06, h, w, c, { cast: false });
          bz += w + 0.01;
        }
      }
    });
  }
  // Chalkboard with education on the back wall.
  room.box('chalk-frame', 0, 0.65, HD - 0.08, 8.3, 2.5, 0.06, '#7f5539', { parent: room.wallGroup('back') });
  room.board(
    'chalkboard',
    'back',
    0,
    1.9,
    HD - 0.12,
    8,
    2.2,
    [
      { text: 'Education', size: 40, bold: true },
      // Two lines per school: degree, then school · years (each shrinks to fit one line).
      ...profile.education.flatMap((e) => [
        { text: e.degree, size: 28, bold: true },
        { text: `${e.school} · ${e.period}`, size: 22 },
      ]),
    ],
    { bg: '#2f4f3a', fg: '#f1faee' },
  );
  // Certificates as frames on the back wall, right of the chalkboard.
  const certs = profile.certificates.slice(0, 3);
  const CERTS_X = 7.5;
  certs.forEach((c, i) => {
    const x = CERTS_X + (i - (certs.length - 1) / 2) * 1.9;
    room.box('cert-frame', x, 1.2, HD - 0.08, 1.7, 1.25, 0.06, '#c9a227', { parent: room.wallGroup('back') });
    room.board(
      `cert-${i}`,
      'back',
      x,
      1.83,
      HD - 0.12,
      1.55,
      1.1,
      [
        { text: 'CERTIFICATE', size: 14, bold: true },
        { text: c.badge ?? c.name, size: 34, bold: true }, // short label; the full name is in the panel
        { text: [c.issuer, c.year].filter(Boolean).join(' · '), size: 16 },
      ],
      { bg: '#fffcf2', fg: '#2b2d42' },
    );
  });
  // Reading tables: each certificate's badge floats over an open book.
  techStands(
    room,
    profile.certificates.map((c) => c.badge ?? c.name),
    (x, z) => readingTable(room, x, z),
    ['#ffb703', '#9d4edd', '#e63946', '#2a9d8f'], // a different rim per certificate
    { z: -1.5, gap: 3.3 }, // one table per certificate, in a row on the rug
  );
  // Research: a board above the bookshelves (left wall).
  const research = profile.research[0];
  if (research) {
    room.box('research-frame', -HW + 0.08, 2.85, 0, 0.06, 1.6, 8.3, '#7f5539', { parent: room.wallGroup('left') });
    room.board(
      'research-board',
      'left',
      -HW + 0.12,
      3.65,
      0,
      8,
      1.4,
      [
        { text: `Research · ${research.company}`, size: 34, bold: true },
        { text: `${research.role} · ${research.period}`, size: 22 },
        { text: research.highlights.join('  ·  '), size: 22, wrap: true },
      ],
      { bg: '#fffcf2', fg: '#2b2d42' },
    );
  }
  // Google Scholar station next to the research board: press Enter to open the papers.
  const scholar = profile.links.find((l) => l.label.toLowerCase() === 'google scholar');
  const scholarStation = scholar ? scholarStack(room, -HW + 2.6, HD - 2.5, scholar.url) : null;
  // Graduation cap on a pedestal, in front of the chalkboard.
  room.cylinder('pedestal', 0, 0, 4, 1, 0.7, 0.8, '#e9ecef', true);
  room.cylinder('cap-base', 0, 1, 4, 0.18, 0.45, 0.45, '#212529');
  room.box('cap-top', 0, 1.18, 4, 0.75, 0.04, 0.75, '#212529');
  plant(room, HW - 0.8, -HD + 1.2);
  // A big rug under the reading tables, a reading corner and more shelves on the right.
  trapdoor(room, HATCH.x, HATCH.z);
  wallWindow(room, 'right', -4.5);
  wallWindow(room, 'right', 4.5);
  for (const z of [-1.2, 1.2]) {
    room.model(FURNITURE.shelf, HW - 0.35, z, { width: 2.2, yaw: -Math.PI / 2, y: 2.4, wall: 'right' });
    room.model(FURNITURE.cabinet, HW - 0.5, z, { width: 2.2, yaw: -Math.PI / 2, solid: true });
  }
  room.box('rug-border', 0, 0, -1.5, 10, 0.012, 7, '#c9a227', { cast: false });
  room.box('rug', 0, 0.002, -1.5, 9.5, 0.012, 6.5, '#7d2e3a', { cast: false });
  room.box('rug-inner', 0, 0.004, -1.5, 8.6, 0.012, 5.6, '#93404d', { cast: false });
  room.model(FURNITURE.armchair, HW - 3.2, 6.3, { width: 1.4, yaw: Math.PI + 0.5, solid: true });
  room.model(FURNITURE.armchair, HW - 5.6, 6.3, { width: 1.4, yaw: Math.PI - 0.5, solid: true });
  room.model(FURNITURE.lamp, HW - 1.4, 7.4, { height: 2.1 });
  room.model(FURNITURE.rug, HW - 4.4, 5.6, { width: 4, shadow: false });
  return [
    {
      id: 'chalkboard',
      x: 0,
      z: HD - 1.6,
      label: 'Read education & certificates',
      content: () => educationPanel(profile),
    },
    ...(scholarStation ? [scholarStation] : []),
    {
      id: 'basement',
      x: HATCH.x - 1.7,
      z: HATCH.z - 0.2,
      label: 'Go down: Other & Beyond',
      goTo: downTo,
    },
    ...(research
      ? [{ id: 'research', x: -HW + 1.9, z: 0, label: 'Read research', content: () => experiencePanel(research) }]
      : []),
  ];
}

/**
 * Projects: a workshop. Each project has its own display stand with its logo
 * floating above; a GitHub terminal in the corner opens the full list.
 */
function workshop(room: Room, profile: Profile): Exhibit[] {
  buildShell(room, '#8d99ae', '#edf2f4', '#ef8354');
  const exhibits: Exhibit[] = [];
  // Title on the back wall.
  room.box('title-frame', 0, 2.62, HD - 0.08, 8.16, 1.16, 0.06, '#495057', { parent: room.wallGroup('back') });
  room.board(
    'projects-title',
    'back',
    0,
    3.2,
    HD - 0.12,
    8,
    1,
    [
      { text: 'Projects', size: 56, bold: true },
      { text: 'Things I built', size: 24 },
    ],
    { bg: '#2b2d42', fg: '#ffffff' },
  );

  // One stand per project, in a row across the room.
  const list = profile.projects.slice(0, 4);
  const gap = 6;
  list.forEach((p, i) => {
    const x = (i - (list.length - 1) / 2) * gap;
    const z = 2;
    // The stand smashes with its logo (the ring still opens the project).
    const stand = room.breakable(`project-${i}`, () => {
      room.box('stand', x, 0, z, 3, 0.35, 1.8, '#ef8354', { solid: true });
      room.box('stand-top', x, 0.35, z, 3.1, 0.05, 1.9, '#f8f9fa');
      room.board(
        `project-${i}`,
        null,
        x,
        1.7,
        z,
        2.8,
        1.9,
        [
          { text: p.name, size: 40, bold: true, wrap: true },
          { text: p.summary, size: 24, wrap: true },
        ],
        { bg: '#ffffff', fg: '#2b2d42' },
      );
      room.box('board-post', x, 0.4, z + 0.05, 0.12, 0.45, 0.12, '#495057');
    });
    const icon = p.tech[0];
    if (icon) floatLogo(room, icon, x, 3.15, z, i, stand);
    exhibits.push({
      id: `project-${p.id}`,
      x,
      z: z - 1.7,
      label: `Read about ${p.name}`,
      content: () => projectPanel(p),
    });
  });

  // GitHub terminal: press Enter to open the GitHub profile.
  const github = profile.links.find((l) => l.label.toLowerCase() === 'github');
  if (github) exhibits.push(githubGraph(room, HW - 3, -3.5, github.url));

  // Workbench and tools along the left wall.
  room.box('workbench', -HW + 0.8, 0, -1, 1.2, 0.9, 5, '#7f5539', { solid: true });
  room.box('pegboard', -HW + 0.06, 1.1, -1, 0.04, 1.6, 4.6, '#ddb892', { parent: room.wallGroup('left') });
  for (let k = 0; k < 6; k++)
    room.box('tool', -HW + 0.12, 1.4 + (k % 2) * 0.6, -3 + k * 0.8, 0.06, 0.4, 0.12, '#adb5bd', {
      parent: room.wallGroup('left'),
      cast: false,
    });
  plant(room, HW - 0.8, HD - 0.8);
  plant(room, -HW + 0.8, HD - 0.8);
  for (const z of [-2.4, 0.4]) room.model(FURNITURE.stool, -HW + 2, z, { height: 0.75 });
  // Stacked parcels (shipped things) and shelves of parts.
  for (const [bx, bz, by, yaw] of [
    [-HW + 1, -5.6, 0, 0.1],
    [-HW + 2.1, -5.8, 0, -0.3],
    [-HW + 1.5, -5.7, 0.85, 0.5],
  ] as const) {
    room.model(FURNITURE.boxes, bx, bz, { y: by, width: 1, yaw });
  }
  room.model(FURNITURE.shelf, -6, HD - 0.3, { width: 2.4, y: 2.6, wall: 'back' });
  room.model(FURNITURE.shelf, 6, HD - 0.3, { width: 2.4, y: 2.6, wall: 'back' });
  room.model(FURNITURE.cabinet, -6, HD - 0.6, { width: 2.4, solid: true });
  room.model(FURNITURE.cabinet, 6, HD - 0.6, { width: 2.4, solid: true });
  wallWindow(room, 'left', 4.5);
  wallWindow(room, 'right', 1);
  wallWindow(room, 'right', 5);
  return exhibits;
}

/** A glowing logo plate that bobs and spins at (x, y, z). */
const MEDAL_COLORS = { gold: '#d4a017', silver: '#c0c6cc', bronze: '#cd7f32', cup: '#d4a017' } as const;

/** A cabinet along a side wall with a 3D medal (or cup) per award, turning slowly, and a board above. */
function trophyShelf(room: Room, profile: Profile, wall: 'left' | 'right', cz: number): Exhibit | null {
  const list = profile.awards.slice(0, 5);
  if (!list.length) return null;
  const s = wall === 'left' ? -1 : 1;
  const len = 5.4;
  const x = s * (room.hw - 0.5);
  room.box('trophy-cabinet', x, 0, cz, 0.8, 0.95, len, '#6f4518', { solid: true });
  room.box('trophy-top', x, 0.95, cz, 0.9, 0.06, len + 0.1, '#8b5a2b');
  for (const dz of [-len / 4, len / 4]) {
    room.box('trophy-door', x - s * 0.41, 0.12, cz + dz, 0.02, 0.7, len / 2 - 0.15, '#7f5539', { cast: false });
  }
  room.box('awards-frame', s * (room.hw - 0.08), 1.95, cz, 0.06, 1.42, len + 0.15, '#5a3e2b', {
    parent: room.wallGroup(wall),
  });
  room.board(
    'awards-board',
    wall,
    s * (room.hw - 0.12),
    2.66,
    cz,
    len,
    1.3,
    [{ text: 'Math Awards', size: 36, bold: true }, ...list.map((a) => ({ text: a.title, size: 20 }))],
    { bg: '#fffcf2', fg: '#2b2d42' },
  );
  list.forEach((a, i) => {
    const z = cz + (i - (list.length - 1) / 2) * (len / list.length);
    const color = MEDAL_COLORS[a.medal];
    const mat = room.b.mat(color, true);
    const node = new TransformNode('award', room.b.scene);
    node.parent = room.root;
    node.position.set(x, 1.5, z);
    const parts: Mesh[] = [];
    if (a.medal === 'cup') {
      parts.push(room.cylinder('cup', 0, 0, 0, 0.36, 0.42, 0.2, color));
      parts.push(room.cylinder('cup-stem', 0, -0.22, 0, 0.22, 0.07, 0.07, color));
      parts.push(room.cylinder('cup-base', 0, -0.36, 0, 0.1, 0.28, 0.3, '#3d2b1f'));
      for (const p of parts) p.parent = node;
      parts[0]!.material = parts[1]!.material = mat;
    } else {
      const disc = room.cylinder('medal', 0, 0, 0, 0.06, 0.5, 0.5, color);
      disc.parent = node;
      disc.rotation.x = Math.PI / 2;
      disc.position.set(0, 0, 0);
      disc.material = mat;
      const inner = room.cylinder('medal-inner', 0, 0, 0, 0.08, 0.3, 0.3, shade(color, -0.15));
      inner.parent = node;
      inner.rotation.x = Math.PI / 2;
      inner.position.set(0, 0, 0);
      for (const dx of [-0.07, 0.07]) {
        const ribbon = room.box('ribbon', dx, 0.2, 0, 0.1, 0.34, 0.02, dx < 0 ? '#c1121f' : '#1d3557', {
          parent: node,
          cast: false,
        });
        ribbon.rotation.z = dx < 0 ? 0.25 : -0.25;
      }
    }
    room.floaters.push({ mesh: node, y: 1.5, phase: i * 1.3 });
  });
  return {
    id: 'awards',
    x: s * (room.hw - 2),
    z: cz,
    label: 'Look at the math awards',
    content: () => awardsPanel(profile),
  };
}

/** A corkboard on a side wall with a pinned note per activity. */
function communityBoard(room: Room, profile: Profile, wall: 'left' | 'right', cz: number): Exhibit | null {
  const list = profile.community.slice(0, 6);
  if (!list.length) return null;
  const s = wall === 'left' ? -1 : 1;
  const g = room.wallGroup(wall);
  const perRow = Math.ceil(list.length / 2);
  const w = perRow * 2.1 + 0.5;
  const wx = s * room.hw;
  room.box('cork-frame', wx - s * 0.07, 0.5, cz, 0.05, 2.55, w + 0.2, '#6f4518', { parent: g });
  room.box('cork', wx - s * 0.1, 0.6, cz, 0.04, 2.35, w, '#c69c6d', { parent: g });
  room.board(
    'community-title',
    wall,
    wx - s * 0.13,
    3.3,
    cz,
    w - 0.6,
    0.42,
    [{ text: 'Extracurricular Activities', size: 30, bold: true }],
    { bg: '#2b2d42', fg: '#ffffff' },
  );
  const notes = ['#fff3b0', '#cdeac0', '#ffd6e0', '#cde7ff', '#ffe5b4', '#e2d5f8'];
  list.forEach((c, i) => {
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, list.length - row * perRow);
    const z = cz + ((i % perRow) - (inRow - 1) / 2) * 2.1;
    const y = 2.33 - row * 1.12;
    const note = room.board(
      `note-${i}`,
      wall,
      wx - s * 0.14,
      y,
      z,
      1.85,
      0.98,
      [
        { text: c.title, size: 22, bold: true, wrap: true },
        { text: c.role, size: 18 },
      ],
      { bg: notes[i % notes.length]!, fg: '#2b2d42' },
    );
    note.rotation.z += (room.rand() - 0.5) * 0.12; // pinned a bit crooked
    const pin = room.sphere('pin', wx - s * 0.18, y + 0.4, z, 0.08, '#c1121f');
    pin.parent = g;
  });
  return {
    id: 'community',
    x: s * (room.hw - 2),
    z: cz,
    label: 'Read extracurricular activities',
    content: () => communityPanel(profile),
  };
}

/**
 * Google Scholar: a stack of journals (one per paper, roughly) with a big blue
 * graduation cap, like the Scholar logo, floating and turning on top.
 * Press Enter in front of it to open the Scholar page.
 */
function scholarStack(room: Room, x: number, z: number, url: string): Exhibit {
  const colors = ['#1d3557', '#9d0208', '#2a9d8f', '#e9c46a', '#6a4c93', '#264653', '#f4a261'];
  const BOOK_H = 0.13;
  const count = 12;
  for (let i = 0; i < count; i++) {
    const c = colors[i % colors.length]!;
    room.box('journal', x + (room.rand() - 0.5) * 0.08, i * BOOK_H, z, 0.9, BOOK_H - 0.01, 0.65, c, {
      yaw: (room.rand() - 0.5) * 0.35,
    });
  }
  const top = count * BOOK_H;
  room.b.boxCollider(room.ox + x, top / 2, room.oz + z, 0.5, top / 2, 0.4);
  room.board(
    'scholar-plaque',
    null,
    x,
    0.55,
    z - 0.36,
    0.9,
    0.3,
    [{ text: 'Papers · Google Scholar', size: 20, bold: true }],
    {
      bg: '#ffffff',
      fg: '#4285f4',
    },
  );
  // The cap: a square board turned 45° (the logo's diamond) over a rounded crown, plus a tassel.
  const cap = new TransformNode('scholar-cap', room.b.scene);
  cap.parent = room.root;
  cap.position.set(x, top + 0.7, z);
  const blue = room.b.mat('#4285f4', true);
  const board = room.box('cap-board', 0, 0.1, 0, 1, 0.07, 1, '#4285f4', { parent: cap, yaw: Math.PI / 4 });
  board.material = blue;
  const crown = room.cylinder('cap-crown', 0, -0.3, 0, 0.4, 0.62, 0.5, '#356ac3');
  crown.parent = cap;
  crown.position.set(0, -0.1, 0);
  const tassel = room.box('cap-tassel', 0.5, -0.25, 0, 0.04, 0.35, 0.04, '#fbbc04', { parent: cap });
  tassel.material = room.b.mat('#fbbc04', true);
  room.glow?.addIncludedOnlyMesh(tassel); // a glowing board would wash out to white
  room.floaters.push({ mesh: cap, y: top + 0.7, phase: 3 });
  addLogo(room, 'Google Scholar', cap, undefined, true);
  return {
    id: 'scholar',
    x,
    z: z - 1.5,
    label: 'Open Google Scholar',
    action: () => window.open(url, '_blank', 'noopener,noreferrer'),
  };
}

/**
 * GitHub: a 3D contribution graph (columns of green blocks on a dark slab) with
 * the GitHub logo floating above. Same idea as the Scholar stack: "the work" with
 * the site's symbol on top. Press Enter in front of it to open GitHub.
 */
function githubGraph(room: Room, x: number, z: number, url: string): Exhibit {
  const greens = ['#0e4429', '#006d32', '#26a641', '#39d353'];
  const COLS = 7;
  const ROWS = 5;
  const CELL = 0.2;
  room.box('graph-slab', x, 0, z, COLS * CELL + 0.2, 0.5, ROWS * CELL + 0.2, '#161b22', { solid: true });
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      const level = Math.floor(room.rand() * greens.length);
      const h = 0.06 + level * 0.14;
      room.box(
        'graph-cell',
        x + (c - (COLS - 1) / 2) * CELL,
        0.5,
        z + (r - (ROWS - 1) / 2) * CELL,
        CELL - 0.04,
        h,
        CELL - 0.04,
        greens[level]!,
      );
    }
  }
  room.board(
    'github-plaque',
    null,
    x,
    0.25,
    z - (ROWS * CELL) / 2 - 0.11,
    1.2,
    0.3,
    [{ text: 'More on GitHub', size: 20, bold: true }],
    {
      bg: '#0d1117',
      fg: '#3fb950',
    },
  );
  // The GitHub mark as a solid 3D badge, floating and turning (like the Scholar cap).
  const mark = extrudedLogo(room.b.scene, 'GitHub', 1, 0.14, '#24292f', room.root, '#ffffff');
  mark.position.set(x, 2, z);
  room.floaters.push({ mesh: mark, y: 2, phase: 7 });
  addLogo(room, 'GitHub', mark);
  return {
    id: 'github',
    x,
    z: z - 1.5,
    label: 'Open GitHub',
    action: () => window.open(url, '_blank', 'noopener,noreferrer'),
  };
}

function floatLogo(room: Room, name: string, x: number, y: number, z: number, phase: number, stand?: Breakable): void {
  const { node, glowing } = logoDisc(room.b.scene, name, 0.8, room.b.mat('#6fffe9', true), room.root);
  for (const m of glowing) room.glow?.addIncludedOnlyMesh(m);
  node.position.set(x, y, z);
  room.floaters.push({ mesh: node, y, phase });
  addLogo(room, name, node, stand);
}

const THEMES: InteriorTheme[] = ['office', 'lab', 'studio'];
const THEME_ICONS: Record<InteriorTheme, string> = { office: '💼', lab: '🖥️', studio: '🎨', research: '🔬' };

export function buildInterior(
  b: Builder,
  lot: HouseLot,
  slot: number,
  profile: Profile,
  glow?: GlowLayer,
): BuiltInterior {
  const ox = ROOM.slotX + slot * ROOM.slotSpacing;
  const oz = 0;
  const room = new Room(b, lot.id, ox, oz, slot * 7919, glow);
  const leds: Mesh[] = [];
  const since = b.mark();
  const sinceModels = b.modelMark();

  const world = (x: number, z: number) => ({ x: ox + x, z: oz + z });
  let icon: string;
  let exhibits: Exhibit[];
  /** Rooms below this one (the Education house has a basement), with their exhibits in world coords. */
  const lower: Room[] = [];
  const lowerExhibits: Exhibit[] = [];
  if (lot.content.kind === 'education') {
    const bz = BASEMENT.z;
    const cellar = new Room(b, `${lot.id}-basement`, ox, bz, slot * 7919 + 17, glow, BASEMENT);
    lower.push(cellar);
    // Back up beside the trapdoor (clear of its ring), facing into the room like on entry.
    const upTo = { ...world(HATCH.x - 3.2, HATCH.z + 1.3), yaw: 0, light: INDOOR_LIGHT };
    const downTo = { x: ox, z: bz - cellar.hd + 3.3, yaw: 0, light: BASEMENT_LIGHT }; // just off the stairs
    icon = '🎓';
    exhibits = library(room, profile, downTo);
    for (const ex of basement(cellar, profile, upTo)) {
      lowerExhibits.push({ ...ex, id: `${lot.id}-${ex.id}`, x: ox + ex.x, z: bz + ex.z });
    }
  } else if (lot.content.kind === 'projects') {
    icon = '🧩';
    exhibits = workshop(room, profile);
  } else {
    const e = lot.content.experience;
    const theme = e.interior ?? THEMES[slot % THEMES.length]!;
    icon = THEME_ICONS[theme];
    exhibits =
      theme === 'lab'
        ? lab(room, e, lot.color, leds)
        : theme === 'research'
          ? research(room, e, lot.color)
          : theme === 'studio'
            ? studio(room, e, lot.color)
            : office(room, e, lot.color);
  }

  // Bake the static furniture; walls (they fade), floaters and LEDs stay separate.
  const ledSet = new Set(leds);
  const rooms = [room, ...lower];
  const moving = rooms.flatMap((r) => r.floaters.map((f) => f.mesh));
  b.mergeStatic(since, (m) => {
    if (ledSet.has(m)) return true;
    for (let p = m.parent; p; p = p.parent) {
      if (p.name.startsWith('wall-') || p.name.startsWith('stand-') || moving.includes(p as TransformNode)) return true;
    }
    return false;
  });
  b.freezeModels(sinceModels, (n) => moving.includes(n));

  const props = [
    { tag: 'prop.crate', ...world(-7.8, -5.6), yaw: 0.2 },
    { tag: 'prop.crate', ...world(-6.9, -5.9), yaw: -0.3 },
    { tag: 'prop.vase', ...world(-1.6, -HD + 0.5), yaw: 0 },
    { tag: 'prop.vase', ...world(1.6, -HD + 0.5), yaw: 0 },
  ];

  if (lower.length) props.push({ tag: 'item.petbug', x: ox - 4.6, z: BASEMENT.z + 3.2, yaw: 0 });
  const zones = rooms.map((r, i) => ({
    x: r.ox,
    z: r.oz,
    hw: r.hw,
    hd: r.hd,
    light: i === 0 ? INDOOR_LIGHT : BASEMENT_LIGHT,
    label: i === 0 ? lot.title : 'Basement',
    entry: i === 0 ? world(0, -HD + 2.4) : { x: r.ox, z: r.oz - r.hd + 3.3 },
  }));

  return {
    icon,
    logos: rooms.flatMap((r) => r.logos),
    zones,
    entry: { ...world(0, -HD + 2.4), yaw: 0 },
    exit: world(0, -HD + 1.2),
    exhibits: [...exhibits.map((x) => ({ ...x, id: `${lot.id}-${x.id}`, ...world(x.x, x.z) })), ...lowerExhibits],
    props,
    update(camera, t) {
      for (const r of rooms) {
        for (const w of r.walls) {
          // A wall hides when the camera is on its outer side.
          const hide = (camera.x - w.cx) * w.nx + (camera.z - w.cz) * w.nz > 0;
          if (hide === w.hidden) continue;
          w.hidden = hide;
          for (const m of w.group.getChildMeshes()) m.visibility = hide ? 0.12 : 1;
        }
        for (const f of r.floaters) {
          f.mesh.rotation.y = t * 0.8 + f.phase;
          f.mesh.position.y = f.y + Math.sin(t * 1.6 + f.phase) * 0.08;
        }
      }
      leds.forEach((led, i) => led.setEnabled(Math.sin(t * (2 + (i % 5)) + i * 1.7) > -0.3));
    },
  };
}
