import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { CameraView, Lighting } from '../../engine/index.ts';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Experience, InteriorTheme, Profile } from '../../content/profile.ts';
import { signMesh, type Builder, type TextLine } from './kit.ts';
import { extrudedLogo, logoDisc } from './logos.ts';
import type { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import type { HouseLot } from './layout.ts';
import { educationPanel, experiencePanel, projectPanel } from './panels.ts';

/** Indoors: camera close and capped, so you feel inside the room, not above a box. */
export const INDOOR_VIEW: CameraView = { zoom: 14, maxZoom: 15, beta: 0.95 };
/** Indoors: dark surroundings instead of sky, warm and slightly dimmer light. */
export const INDOOR_LIGHT: Lighting = {
  sky: Color3.FromHexString('#16141c'),
  ambient: 0.7,
  ambientColor: Color3.FromHexString('#ffe9d2'),
  sun: 0.55,
};

/** Room size (m). Interiors live far from the city, one slot each; doors teleport you there. */
export const ROOM = { width: 24, depth: 18, height: 4.6, slotX: 600, slotSpacing: 40 } as const;
const HW = ROOM.width / 2;
const HD = ROOM.depth / 2;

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
}

export interface BuiltInterior {
  /** Where you appear when entering (facing into the room, +z). */
  entry: { x: number; z: number; yaw: number };
  /** Stand here and press Enter to leave. */
  exit: { x: number; z: number };
  exhibits: Exhibit[];
  props: { tag: string; x: number; z: number; yaw: number }[];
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

/** Room-local placement helper: (x, z) relative to the room center. */
class Room {
  readonly b: Builder;
  readonly ox: number;
  readonly oz: number;
  readonly root: TransformNode;
  readonly walls: Wall[] = [];
  /** Meshes that bob and spin (tech logos). */
  readonly floaters: { mesh: TransformNode; y: number; phase: number }[] = [];
  private seed: number;
  /** Meshes added here get a soft glow halo. */
  readonly glow: GlowLayer | undefined;

  constructor(b: Builder, id: string, ox: number, oz: number, seed: number, glow?: GlowLayer) {
    this.b = b;
    this.glow = glow;
    this.ox = ox;
    this.oz = oz;
    this.seed = seed + 1;
    this.root = new TransformNode(`${id}-interior`, b.scene);
    this.root.position.set(ox, 0, oz);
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
    const m = this.b.box(name, w, h, d, color, { parent: opts.parent ?? this.root, cast: opts.cast ?? true });
    const parentIsRoot = !opts.parent || opts.parent === this.root;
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
      { parent: this.root },
    );
    m.position.set(x, y + h / 2, z);
    if (solid) this.b.cylinderCollider(this.ox + x, this.oz + z, y + h, Math.max(dTop, dBottom) / 2);
    return m;
  }

  sphere(name: string, x: number, y: number, z: number, d: number, color: string): Mesh {
    const m = this.b.finish(CreateSphere(name, { diameter: d, segments: 10 }, this.b.scene), color, {
      parent: this.root,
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
    plane.parent = wall ? this.wallGroup(wall) : this.root;
    plane.position.set(x, y, z);
    // Planes face -z. back wall faces -z (into the room); left faces +x; right faces -x; front faces +z.
    plane.rotation.y = { back: 0, left: -Math.PI / 2, right: Math.PI / 2, front: Math.PI, none: 0 }[wall ?? 'none'];
    return plane;
  }

  wallGroup(wall: 'back' | 'left' | 'right' | 'front'): TransformNode {
    return this.walls[{ back: 0, front: 1, left: 2, right: 3 }[wall]]!.group;
  }
}

function buildShell(room: Room, floor: string, wallColor: string, trim: string): void {
  const { b } = room;
  const H = ROOM.height;
  room.box('floor', 0, -0.2, 0, ROOM.width, 0.2, ROOM.depth, floor, { cast: false });
  b.boxCollider(room.ox, -0.5, room.oz, HW + 1, 0.5, HD + 1);

  const T = 0.3;
  const defs = [
    { name: 'back', x: 0, z: HD + T / 2, w: ROOM.width + 2 * T, d: T, nx: 0, nz: 1 },
    { name: 'front', x: 0, z: -HD - T / 2, w: ROOM.width + 2 * T, d: T, nx: 0, nz: -1 },
    { name: 'left', x: -HW - T / 2, z: 0, w: T, d: ROOM.depth, nx: -1, nz: 0 },
    { name: 'right', x: HW + T / 2, z: 0, w: T, d: ROOM.depth, nx: 1, nz: 0 },
  ];
  for (const d of defs) {
    const group = new TransformNode(`wall-${d.name}`, b.scene);
    group.parent = room.root;
    room.box(`wall-${d.name}`, d.x, 0, d.z, d.w, H, d.d, wallColor, { parent: group, cast: false });
    room.box(`trim-${d.name}`, d.x, 0, d.z, d.w + 0.02, 0.15, d.d + 0.02, trim, { parent: group, cast: false });
    b.boxCollider(room.ox + d.x, H / 2, room.oz + d.z, d.w / 2, H / 2 + 2, d.d / 2); // tall: no jumping out
    room.walls.push({ group, nx: d.nx, nz: d.nz, cx: room.ox + d.x, cz: room.oz + d.z, hidden: false });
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

function plant(room: Room, x: number, z: number): void {
  room.cylinder('pot', x, 0, z, 0.5, 0.5, 0.35, '#bc6c25', true);
  room.sphere('leaves', x, 0.95, z, 0.9, '#52b788');
  room.sphere('leaves', x + 0.2, 1.3, z - 0.1, 0.6, '#40916c');
}

/** Desk with a monitor; `yaw` turns the whole thing. */
function deskWithMonitor(room: Room, x: number, z: number, screen = '#48cae4'): void {
  room.box('desk', x, 0.72, z, 1.6, 0.06, 0.8, '#ddb892', { solid: false });
  room.box('desk-legs', x, 0, z, 1.5, 0.72, 0.7, '#7f5539', { solid: true });
  room.box('monitor', x, 0.78, z + 0.15, 0.7, 0.45, 0.05, '#212529');
  room.box('monitor-screen', x, 0.81, z + 0.12, 0.62, 0.38, 0.01, screen);
  room.box('chair', x, 0, z - 0.75, 0.5, 0.45, 0.5, '#343a40');
  room.box('chair-back', x, 0.45, z - 0.98, 0.5, 0.5, 0.06, '#343a40');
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
): void {
  const n = Math.max(4, names.length + (names.length % 2));
  const perRow = n / 2;
  const gap = 4.4;
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow);
    const x = ((i % perRow) - (perRow - 1) / 2) * gap;
    const z = -3.4 + row * 3.8;
    const y = stand(x, z);
    const name = names[i];
    if (!name) continue;
    const rim = room.b.mat(rims[i % rims.length]!, true);
    const { node: plate, glowing } = logoDisc(room.b.scene, name, 0.8, rim, room.root);
    for (const m of glowing) room.glow?.addIncludedOnlyMesh(m);
    plate.position.set(x, y, z);
    room.floaters.push({ mesh: plate, y, phase: i * 0.9 });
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
  room.cylinder('lamp-stand', x + 0.7, 0.75, z, 0.4, 0.04, 0.04, '#343a40');
  room.cylinder('lamp-shade', x + 0.7, 1.15, z, 0.22, 0.1, 0.3, '#ffd166');
  return 1.65;
}

// ---------- Themes ----------

function office(room: Room, e: Experience, color: string): Exhibit[] {
  buildShell(room, '#d9c5a0', '#f1ede4', color);
  const desk = receptionDesk(room, e, color, DESK_Z);
  highlightPosters(room, e, { bg: '#ffffff', fg: '#2b2d42' });
  techStands(room, e.tech, (x, z) => meetingTable(room, x, z, color));
  // Lounge in the back corner.
  room.box('rug', -7.5, 0, 6, 5, 0.02, 3, color, { cast: false });
  room.box('sofa', -7.5, 0, 7.6, 3, 0.45, 0.9, '#6c757d', { solid: true });
  room.box('sofa-back', -7.5, 0.45, 7.95, 3, 0.5, 0.2, '#6c757d');
  room.box('coffee-table', -7.5, 0, 5.8, 1.6, 0.4, 0.8, '#7f5539', { solid: true });
  for (const x of [6, 8.5]) deskWithMonitor(room, x, 6.5);
  room.cylinder('water-cooler', HW - 0.8, 0, -HD + 1.2, 1.1, 0.4, 0.4, '#e9ecef', true);
  room.cylinder('water-bottle', HW - 0.8, 1.1, -HD + 1.2, 0.45, 0.3, 0.3, '#90e0ef');
  plant(room, -HW + 0.8, HD - 0.8);
  plant(room, HW - 0.8, HD - 0.8);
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
    room.box('rack', HW - 1.1, 0, z, 1.1, 2.3, 1.2, '#14213d', { solid: true });
    for (let r = 0; r < 5; r++) {
      const led = room.box('led', HW - 1.67, 0.4 + r * 0.38, z - 0.3 + room.rand() * 0.6, 0.02, 0.05, 0.12, '#38b000', {
        cast: false,
      });
      led.material = room.b.mat('#38b000', true);
      leds.push(led);
    }
  }
  room.box('cable-tray', HW - 1.1, 2.6, 0, 1.2, 0.08, 10, '#adb5bd', { cast: false });
  plant(room, -HW + 0.8, -HD + 1.2);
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
    room.box('shelf', HW - 0.4, 0, z, 0.6, 2.2, 2, '#adb5bd', { solid: true });
    for (let row = 0; row < 3; row++) {
      for (let k = 0; k < 5; k++) {
        const c = ['#80ffdb', '#ffafcc', '#ffd166', '#a2d2ff'][(i + row + k) % 4]!;
        room.cylinder('flask', HW - 0.45, 0.25 + row * 0.7, z - 0.8 + k * 0.4, 0.26, 0.08, 0.18, c);
      }
    }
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
  room.box('couch', -8, 0, 6.8, 3.6, 0.45, 1, '#e76f51', { solid: true });
  room.box('couch-back', -8, 0.45, 7.2, 3.6, 0.55, 0.25, '#e76f51');
  room.box('coffee-table', -8, 0, 5.2, 1.8, 0.38, 0.9, '#ffffff', { solid: true });
  for (const [x, z, c] of [
    [-10.5, 4.2, '#2a9d8f'],
    [-5.2, 4.6, '#f4a261'],
  ] as const)
    room.sphere('beanbag', x, 0.35, z, 1, c);
  // Ping-pong table in the back-right corner.
  room.box('pingpong', 7.5, 0, 5.5, 2.7, 0.74, 1.5, '#2d6a4f', { solid: true });
  room.box('pingpong-net', 7.5, 0.74, 5.5, 0.04, 0.16, 1.6, '#f8f9fa');
  room.sphere('ball', 8.2, 0.82, 5.2, 0.06, '#ffffff');
  plant(room, HW - 0.8, -HD + 1.2);
  plant(room, -HW + 0.8, -HD + 1.2);
  return [desk];
}

function library(room: Room, profile: Profile): Exhibit[] {
  buildShell(room, '#b08968', '#efe6d5', '#7f5539');
  const bookColors = ['#9d0208', '#264653', '#e9c46a', '#2a9d8f', '#6a4c93', '#f4a261', '#1d3557'];
  // Bookshelves on the left wall.
  for (let i = 0; i < 4; i++) {
    const z = -4.2 + i * 2.6;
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
  return [
    {
      id: 'chalkboard',
      x: 0,
      z: HD - 1.6,
      label: 'Read education & certificates',
      content: () => educationPanel(profile),
    },
    ...(scholarStation ? [scholarStation] : []),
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
    const icon = p.tech[0];
    if (icon) floatLogo(room, icon, x, 3.15, z, i);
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
  return exhibits;
}

/** A glowing logo plate that bobs and spins at (x, y, z). */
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
  return {
    id: 'github',
    x,
    z: z - 1.5,
    label: 'Open GitHub',
    action: () => window.open(url, '_blank', 'noopener,noreferrer'),
  };
}

function floatLogo(room: Room, name: string, x: number, y: number, z: number, phase: number): void {
  const { node, glowing } = logoDisc(room.b.scene, name, 0.8, room.b.mat('#6fffe9', true), room.root);
  for (const m of glowing) room.glow?.addIncludedOnlyMesh(m);
  node.position.set(x, y, z);
  room.floaters.push({ mesh: node, y, phase });
}

const THEMES: InteriorTheme[] = ['office', 'lab', 'studio'];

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

  let exhibits: Exhibit[];
  if (lot.content.kind === 'education') exhibits = library(room, profile);
  else if (lot.content.kind === 'projects') exhibits = workshop(room, profile);
  else {
    const e = lot.content.experience;
    const theme = e.interior ?? THEMES[slot % THEMES.length]!;
    exhibits =
      theme === 'lab'
        ? lab(room, e, lot.color, leds)
        : theme === 'research'
          ? research(room, e, lot.color)
          : theme === 'studio'
            ? studio(room, e, lot.color)
            : office(room, e, lot.color);
  }

  const world = (x: number, z: number) => ({ x: ox + x, z: oz + z });
  const props = [
    { tag: 'prop.crate', ...world(-7.8, -5.6), yaw: 0.2 },
    { tag: 'prop.crate', ...world(-6.9, -5.9), yaw: -0.3 },
    { tag: 'prop.vase', ...world(-1.6, -HD + 0.5), yaw: 0 },
    { tag: 'prop.vase', ...world(1.6, -HD + 0.5), yaw: 0 },
  ];

  return {
    entry: { ...world(0, -HD + 2.4), yaw: 0 },
    exit: world(0, -HD + 1.2),
    exhibits: exhibits.map((x) => ({ ...x, id: `${lot.id}-${x.id}`, ...world(x.x, x.z) })),
    props,
    update(camera, t) {
      for (const w of room.walls) {
        // A wall hides when the camera is on its outer side.
        const hide = (camera.x - w.cx) * w.nx + (camera.z - w.cz) * w.nz > 0;
        if (hide === w.hidden) continue;
        w.hidden = hide;
        for (const m of w.group.getChildMeshes()) m.visibility = hide ? 0.12 : 1;
      }
      for (const f of room.floaters) {
        f.mesh.rotation.y = t * 0.8 + f.phase;
        f.mesh.position.y = f.y + Math.sin(t * 1.6 + f.phase) * 0.08;
      }
      leds.forEach((led, i) => led.setEnabled(Math.sin(t * (2 + (i % 5)) + i * 1.7) > -0.3));
    },
  };
}
