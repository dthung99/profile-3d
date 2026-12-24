import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { GameContext } from '../../engine/index.ts';
import { Builder, signMesh } from './kit.ts';
import { STREET, toWorld, type CityLayout, type HouseLot } from './layout.ts';

function buildGround(b: Builder, layout: CityLayout): { minZ: number; maxZ: number; halfX: number } {
  const halfX = STREET.houseOffsetX + STREET.house.depth + STREET.margin;
  const minZ = -STREET.margin - 6;
  const maxZ = layout.endZ + STREET.margin;
  const len = maxZ - minZ;
  const midZ = (minZ + maxZ) / 2;

  // Grass (visual) + one big ground collider.
  const grass = b.box('grass', halfX * 2 + 40, 0.2, len + 40, '#7fb069', { cast: false });
  grass.position.set(0, -0.1, midZ);
  b.boxCollider(0, -0.5, midZ, halfX + 20, 0.5, len / 2 + 20);

  // Road, sidewalks, center dashes (flat decals, no colliders).
  const road = b.box('road', STREET.roadHalfWidth * 2, 0.02, len, '#4a4e69', { cast: false });
  road.position.set(0, 0.01, midZ);
  for (const side of [-1, 1]) {
    const w = STREET.sidewalkHalfWidth - STREET.roadHalfWidth;
    const walk = b.box(`sidewalk-${side}`, w, 0.03, len, '#aaa59a', { cast: false });
    walk.position.set(side * (STREET.roadHalfWidth + w / 2), 0.015, midZ);
  }
  for (let z = minZ + 2; z < maxZ - 2; z += 4) {
    const dash = b.box(`dash-${z}`, 0.15, 0.025, 1.8, '#f2e9e4', { cast: false });
    dash.position.set(0, 0.02, z);
  }

  // Plaza at the start.
  const plaza = b.box('plaza', 16, 0.03, 12, '#9c9488', { cast: false });
  plaza.position.set(0, 0.018, -2);

  // Hedge border: keeps visitors in the city.
  const hedge = (name: string, x: number, z: number, w: number, d: number) => {
    const m = b.box(name, w, 1.2, d, '#4f772d');
    m.position.set(x, 0.6, z);
    b.boxCollider(x, 1.5, z, w / 2, 1.5, d / 2); // taller than it looks: can't jump over
  };
  hedge('hedge-w', -halfX, midZ, 1, len);
  hedge('hedge-e', halfX, midZ, 1, len);
  hedge('hedge-s', 0, minZ, halfX * 2 + 1, 1);
  hedge('hedge-n', 0, maxZ, halfX * 2 + 1, 1);
  return { minZ, maxZ, halfX };
}

function buildHouse(b: Builder, lot: HouseLot): { door: { x: number; z: number } } {
  const { width: W, depth: D, wallHeight: H } = STREET.house;
  const root = new TransformNode(lot.id, b.scene);
  root.position.set(lot.x, 0, lot.z);
  root.rotation.y = lot.yaw;
  const parent = { parent: root };

  const walls = b.box(`${lot.id}-walls`, W, H, D, lot.color, parent);
  walls.position.y = H / 2;
  b.boxCollider(lot.x, H / 2, lot.z, W / 2, H / 2, D / 2, lot.yaw);
  b.occlude(walls);

  // Gable roof: a box turned 45° on the ridge axis, squashed. Its lower half hides inside the walls.
  const roofNode = new TransformNode(`${lot.id}-roof-node`, b.scene);
  roofNode.parent = root;
  roofNode.position.y = H;
  roofNode.scaling.y = 0.55;
  const s = (D / 2 + 0.5) * Math.SQRT2;
  const roof = b.box(`${lot.id}-roof`, W + 0.8, s, s, '#9d4b3e', { parent: roofNode });
  roof.rotation.x = Math.PI / 4;
  b.occlude(roof);

  // Front: door, windows, sign, door marker.
  const front = D / 2;
  const door = b.box(`${lot.id}-door`, 1.4, 2.3, 0.16, '#6b4226', parent);
  door.position.set(0, 1.15, front + 0.04);
  const step = b.box(`${lot.id}-step`, 2.2, 0.12, 1, '#a39e93', { ...parent, cast: false });
  step.position.set(0, 0.06, front + 0.5);
  for (const wx of [-2.6, 2.6]) {
    const win = b.box(`${lot.id}-win-${wx}`, 1.4, 1.1, 0.08, '#bde0fe', parent);
    win.position.set(wx, 1.7, front + 0.02);
    const sill = b.box(`${lot.id}-sill-${wx}`, 1.6, 0.1, 0.2, '#f8f9fa', parent);
    sill.position.set(wx, 1.1, front + 0.08);
  }
  const sign = signMesh(b, `${lot.id}-sign`, 6.4, 1.2, [
    { text: lot.title, size: 64, bold: true },
    { text: lot.subtitle, size: 30 },
  ]);
  sign.parent = root;
  sign.position.set(0, 3.35, front + 0.03);
  sign.rotation.y = Math.PI; // planes face -z; turn to face out of the door side

  const marker = CreatePolyhedron(`${lot.id}-marker`, { type: 1, size: 0.18 }, b.scene);
  marker.material = b.mat('#ffd166', true);
  marker.isPickable = false;
  marker.parent = root;
  marker.position.set(0, 2.75, front + 0.7);
  b.spinners.push(marker);

  const doorWorld = toWorld(lot, 0, front + 1.3);
  return { door: doorWorld };
}

function buildLamp(b: Builder, x: number, z: number): void {
  const pole = b.finish(
    CreateCylinder('lamp-pole', { height: 3.6, diameter: 0.14, tessellation: 8 }, b.scene),
    '#3d405b',
  );
  pole.position.set(x, 1.8, z);
  const bulb = CreateSphere('lamp-bulb', { diameter: 0.45, segments: 8 }, b.scene);
  bulb.material = b.mat('#fff3b0', true);
  bulb.isPickable = false;
  bulb.position.set(x, 3.7, z);
  b.cylinderCollider(x, z, 3.6, 0.12);
}

function buildTree(b: Builder, x: number, z: number, scale = 1): void {
  const trunk = b.finish(
    CreateCylinder('tree-trunk', { height: 1.6 * scale, diameter: 0.35 * scale, tessellation: 8 }, b.scene),
    '#7f5539',
  );
  trunk.position.set(x, 0.8 * scale, z);
  const crown = b.finish(
    CreateCylinder(
      'tree-crown',
      { height: 2.8 * scale, diameterTop: 0, diameterBottom: 2.2 * scale, tessellation: 8 },
      b.scene,
    ),
    '#386641',
  );
  crown.position.set(x, 2.9 * scale, z);
  b.cylinderCollider(x, z, 2 * scale, 0.25 * scale);
}

function buildWelcomeSign(b: Builder, layout: CityLayout, name: string, title: string): { x: number; z: number } {
  const { x, z, yaw } = layout.welcomeSign;
  const root = new TransformNode('welcome', b.scene);
  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  for (const px of [-1.6, 1.6]) {
    const post = b.box(`welcome-post-${px}`, 0.2, 3, 0.2, '#6b4226', { parent: root });
    post.position.set(px, 1.5, 0);
  }
  const board = signMesh(
    b,
    'welcome-board',
    3.6,
    1.6,
    [
      { text: name, size: 60, bold: true },
      { text: title, size: 32 },
      { text: 'Press Enter to say hi', size: 24 },
    ],
    { bg: '#f2e8cf', fg: '#2b2d42' },
  );
  board.parent = root;
  board.position.set(0, 2.1, 0.12);
  board.rotation.y = Math.PI; // planes face -z; turn to face local +z (toward the visitor)
  b.boxCollider(x, 1.5, z, 1.8, 1.5, 0.15, yaw);
  return toWorld(layout.welcomeSign, 0, 1.4);
}

export interface BuiltCity {
  doors: { lot: HouseLot; x: number; z: number }[];
  welcome: { x: number; z: number };
  spinners: Mesh[];
}

export function buildCity(ctx: GameContext, layout: CityLayout, profile: { name: string; title: string }): BuiltCity {
  const b = new Builder(ctx);
  const bounds = buildGround(b, layout);
  const doors = layout.houses.map((lot) => ({ lot, ...buildHouse(b, lot).door }));
  const welcome = buildWelcomeSign(b, layout, profile.name, profile.title);

  // Street lamps on both sidewalks, offset between houses.
  for (let z = 0; z < layout.endZ; z += STREET.houseSpacingZ) {
    for (const side of [-1, 1]) buildLamp(b, side * (STREET.sidewalkHalfWidth - 0.4), z + (side > 0 ? 5 : 0));
  }
  // Trees: behind the houses and between them.
  for (let z = bounds.minZ + 4; z < bounds.maxZ - 2; z += 7) {
    for (const side of [-1, 1]) buildTree(b, side * (bounds.halfX - 3), z + (side > 0 ? 3 : 0), 1.1);
  }
  for (const lot of layout.houses) {
    buildTree(b, lot.side * (STREET.houseOffsetX - 1), lot.z + STREET.houseSpacingZ / 2 + 2.5, 0.9);
  }
  for (const [tx, tz] of [
    [-7, -8],
    [7, -8],
    [-10.5, 4],
    [7.5, 2],
  ] as const)
    buildTree(b, tx, tz, 1);

  return { doors, welcome, spinners: b.spinners };
}
