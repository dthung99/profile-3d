import { Areas } from './areas.ts';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { heartMesh, type GameContext } from '../../engine/index.ts';
import { buildHouse } from './houses.ts';
import { Builder, hideNearCamera, rng, signMesh, type Smashable } from './kit.ts';
import { buildWorlds, SHORE, type WorldsOut } from './worlds/index.ts';
import { buildTower, TOWER, type Tower } from './tower.ts';
import { STREET, toWorld, type CityLayout, type HouseLot } from './layout.ts';

/** glTF models the street uses (CC0 / MIT, see public/models/CREDITS.md). */
export const CITY_MODELS = {
  tree: 'kenney-arena/tree.glb',
  cloud: 'kenney-platformer/cloud.glb',
  grass: 'kenney-platformer/grass.glb',
  streetlight: 'kaykit-city/streetlight.gltf',
  bush: 'kaykit-city/bush.gltf',
  hydrant: 'kaykit-city/firehydrant.gltf',
  cars: [
    'kaykit-city/car_sedan.gltf',
    'kaykit-city/car_taxi.gltf',
    'kaykit-city/car_hatchback.gltf',
    'kaykit-city/car_stationwagon.gltf',
  ],
} as const;

export const ALL_CITY_MODELS: string[] = Object.values(CITY_MODELS).flat();

/** Small deterministic random, so the town looks the same on every visit. */
const FLOWERS = ['#ef476f', '#ffd166', '#f78c6b', '#ffffff', '#c77dff'];

/** Inside the relic tower's plinth (plus `pad` m): no trees or flowers there. */
function nearTower(x: number, z: number, pad: number): boolean {
  return Math.hypot(x - TOWER.x, z - TOWER.z) < TOWER.radius + 2.3 + pad;
}

/** Where the zebra crossing runs across the road: halfway between the first two houses. */
const CROSSWALK_Z = STREET.firstHouseZ + STREET.houseSpacingZ / 2;

function buildGround(b: Builder, layout: CityLayout): { minZ: number; maxZ: number; halfX: number } {
  const halfX = STREET.houseOffsetX + STREET.house.depth + STREET.margin;
  const minZ = -STREET.margin - 6;
  const maxZ = layout.endZ + STREET.margin;
  const len = maxZ - minZ;
  const midZ = (minZ + maxZ) / 2;

  // Grass (visual) + one big ground collider. A wider, darker field beyond the hedges.
  const grass = b.box('grass', halfX * 2 + 2, 0.2, len + 2, '#86bb6c', { cast: false });
  grass.position.set(0, -0.1, midZ);
  // The town is an island: a sandy beach past the hedges, wet sand, then the sea (see worlds/).
  const sand = b.box('beach', (halfX + SHORE) * 2, 0.3, len + SHORE * 2, '#e9d8a6', { cast: false });
  sand.position.set(0, -0.17, midZ);
  const wet = b.box('wet-sand', (halfX + SHORE + 2.5) * 2, 0.4, len + (SHORE + 2.5) * 2, '#d4b483', { cast: false });
  wet.position.set(0, -0.62, midZ);
  b.boxCollider(0, -0.5, midZ, halfX + SHORE, 0.5, len / 2 + SHORE);
  b.boxCollider(0, -0.92, midZ, halfX + SHORE + 2.5, 0.5, len / 2 + SHORE + 2.5);

  // Road with curbs, sidewalks with paving joints, center dashes (flat decals, no colliders).
  const road = b.box('road', STREET.roadHalfWidth * 2, 0.02, len, '#4a4e69', { cast: false });
  road.position.set(0, 0.01, midZ);
  for (const side of [-1, 1]) {
    const w = STREET.sidewalkHalfWidth - STREET.roadHalfWidth;
    const walk = b.box(`sidewalk-${side}`, w, 0.04, len, '#b9b3a6', { cast: false });
    walk.position.set(side * (STREET.roadHalfWidth + w / 2), 0.02, midZ);
    const curb = b.box(`curb-${side}`, 0.22, 0.1, len, '#e0dbd0', { cast: false });
    curb.position.set(side * (STREET.roadHalfWidth + 0.11), 0.05, midZ);
    const edge = b.box(`walk-edge-${side}`, 0.12, 0.06, len, '#9c968a', { cast: false });
    edge.position.set(side * (STREET.sidewalkHalfWidth - 0.06), 0.03, midZ);
    for (let z = minZ + 1; z < maxZ; z += 2) {
      const joint = b.box(`joint-${side}-${z}`, w - 0.3, 0.045, 0.05, '#a39d90', { cast: false });
      joint.position.set(side * (STREET.roadHalfWidth + w / 2), 0.022, z);
    }
  }
  for (let z = minZ + 2; z < maxZ - 2; z += 4) {
    if (Math.abs(z - CROSSWALK_Z) < 2.5) continue; // crosswalk here
    const dash = b.box(`dash-${z}`, 0.15, 0.025, 1.8, '#f2e9e4', { cast: false });
    dash.position.set(0, 0.02, z);
  }
  // Zebra crossing between the first two houses (clear of the plaza and the door paths).
  for (let x = -STREET.roadHalfWidth + 0.5; x < STREET.roadHalfWidth; x += 0.9) {
    const stripe = b.box(`zebra-${x}`, 0.5, 0.025, 2.6, '#f2e9e4', { cast: false });
    stripe.position.set(x + 0.2, 0.021, CROSSWALK_Z);
  }

  // Plaza at the start: paved square with a border and joints.
  const plazaEdge = b.box('plaza-edge', 16.6, 0.035, 12.6, '#8f877b', { cast: false });
  plazaEdge.position.set(0, 0.016, -2);
  const plaza = b.box('plaza', 16, 0.04, 12, '#c9bfae', { cast: false });
  plaza.position.set(0, 0.02, -2);
  for (let x = -7; x <= 7; x += 2) {
    const j = b.box(`plaza-j-${x}`, 0.05, 0.045, 12, '#b5ab99', { cast: false });
    j.position.set(x, 0.022, -2);
  }
  for (let z = -7; z <= 3; z += 2) {
    const j = b.box(`plaza-k-${z}`, 16, 0.045, 0.05, '#b5ab99', { cast: false });
    j.position.set(0, 0.022, z);
  }

  // Hedge border: keeps visitors in the city.
  const hedge = (name: string, x: number, z: number, w: number, d: number) => {
    const m = b.box(name, w, 1.2, d, '#4f772d');
    m.position.set(x, 0.6, z);
    const top = b.box(`${name}-top`, w + 0.1, 0.25, d + 0.1, '#5c8a35', { cast: false });
    top.position.set(x, 1.2, z);
    // Exactly as tall as it looks (top at 1.325 m), so you stand on the hedge, not on air.
    b.boxCollider(x, 0.6625, z, w / 2 + 0.05, 0.6625, d / 2 + 0.05);
  };
  // An opening in the middle of each side: the bridges to the four worlds.
  const GATE = 3.5; // half width
  const sideLen = len / 2 - GATE;
  for (const x of [-halfX, halfX]) {
    hedge(`hedge-${x}-a`, x, minZ + sideLen / 2, 1, sideLen);
    hedge(`hedge-${x}-b`, x, maxZ - sideLen / 2, 1, sideLen);
  }
  const endLen = halfX - GATE + 0.5;
  for (const z of [minZ, maxZ]) {
    hedge(`hedge-${z}-a`, -halfX - 0.5 + endLen / 2, z, endLen, 1);
    hedge(`hedge-${z}-b`, halfX + 0.5 - endLen / 2, z, endLen, 1);
  }
  return { minZ, maxZ, halfX };
}

const BANNERS = ['#ef8354', '#3d5a80', '#2a9d8f', '#e9c46a'];

function buildLamp(b: Builder, x: number, z: number, side: number, index: number, rand: () => number): void {
  b.smashable(
    'lamp',
    { x, z, radius: 0.45, height: 3.8, hp: 3 },
    () => {
      // KayKit streetlight; turned so the arm hangs over the road.
      b.model(CITY_MODELS.streetlight, 'lamp', { x, z, height: 4.2, yaw: side > 0 ? Math.PI : 0 });
      b.cylinderCollider(x, z, 3.6, 0.15);
      const out = Math.sign(x); // away from the road
      // Hanging flower basket on a bracket, on the lawn side of the post.
      const bx = x + out * 0.42;
      const bracket = b.box('lamp-bracket', 0.42, 0.05, 0.05, '#2b2d42', { cast: false });
      bracket.position.set(x + out * 0.22, 3.0, z);
      for (const dz of [-0.12, 0.12]) {
        const chain = b.box('lamp-chain', 0.02, 0.28, 0.02, '#2b2d42', { cast: false });
        chain.position.set(bx, 2.86, z + dz);
      }
      const basket = CreateCylinder(
        'lamp-basket',
        { diameterTop: 0.55, diameterBottom: 0.28, height: 0.28, tessellation: 10 },
        b.scene,
      );
      b.finish(basket, '#8b5e3c');
      basket.position.set(bx, 2.6, z);
      const leaves = CreateIcoSphere('lamp-basket-leaves', { radius: 0.3, subdivisions: 1, flat: true }, b.scene);
      b.finish(leaves, '#52b788');
      leaves.position.set(bx, 2.78, z);
      leaves.scaling.y = 0.7;
      const flower = FLOWERS[index % FLOWERS.length]!;
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + rand();
        const f = CreateSphere('lamp-flower', { diameter: 0.13, segments: 4 }, b.scene);
        b.finish(f, flower, { cast: false });
        f.position.set(bx + Math.cos(a) * 0.24, 2.8 + rand() * 0.12, z + Math.sin(a) * 0.24);
      }
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + 0.4;
        const vine = b.box('lamp-vine', 0.05, 0.35 + rand() * 0.2, 0.05, '#40916c', { cast: false });
        vine.position.set(bx + Math.cos(a) * 0.24, 2.4, z + Math.sin(a) * 0.24);
      }
      // A colored banner on the road side, under the arm.
      const color = BANNERS[index % BANNERS.length]!;
      const rod = b.box('lamp-banner-rod', 0.5, 0.04, 0.04, '#2b2d42', { cast: false });
      rod.position.set(x - out * 0.27, 3.75, z);
      const banner = b.box('lamp-banner', 0.42, 0.85, 0.03, color, { cast: false });
      banner.position.set(x - out * 0.3, 3.3, z);
      banner.rotation.y = Math.PI / 2;
      const stripe = b.box('lamp-banner-stripe', 0.42, 0.1, 0.04, '#fdfcf7', { cast: false });
      stripe.position.set(x - out * 0.3, 3.15, z);
      stripe.rotation.y = Math.PI / 2;
    },
    ['#2b2d42', '#52b788', BANNERS[index % BANNERS.length]!],
  );
}

/** Leaf colors for the round trees: [main, accent]. */
const LEAVES = {
  green: ['#5fa83a', '#4a8f2c'],
  lime: ['#9bc53d', '#80ad2f'],
  cherry: ['#f7a8c4', '#ee86ab'],
  autumn: ['#f4a259', '#e07a3f'],
  gold: ['#f6c453', '#e3a83a'],
} as const;
type Leaves = keyof typeof LEAVES;

/** Pick a round-tree color: mostly greens, with some blossom and autumn for color. */
function pickLeaves(rand: () => number): Leaves {
  const r = rand();
  return r < 0.42 ? 'green' : r < 0.62 ? 'lime' : r < 0.78 ? 'cherry' : r < 0.9 ? 'autumn' : 'gold';
}

/** Low-poly round tree: a tapered trunk and a cluster of faceted leaf balls. */
function buildRoundTree(
  b: Builder,
  x: number,
  z: number,
  scale: number,
  leaves: Leaves,
  rand: () => number,
  y = 0,
): void {
  const s = scale * (0.85 + rand() * 0.3);
  b.smashable('tree', { x, z, y, radius: 0.9 * s, height: 3.2 * s, hp: 3 }, () => {
    const [main, accent] = LEAVES[leaves];
    const trunk = CreateCylinder(
      'tree-trunk',
      { diameterTop: 0.16 * s, diameterBottom: 0.3 * s, height: 1.7 * s, tessellation: 6 },
      b.scene,
    );
    b.finish(trunk, '#7a5236');
    trunk.position.set(x, y + 0.85 * s, z);
    const crown: [number, number, number, number, string][] = [
      [0, 2.35, 0, 1.0, main],
      [0.65, 2.05, 0.25, 0.65, accent],
      [-0.55, 2.1, -0.35, 0.7, accent],
      [0.15, 2.0, -0.65, 0.6, main],
      [-0.1, 2.95, 0.15, 0.6, main],
    ];
    const turn = rand() * Math.PI * 2;
    for (const [cx, cy, cz, r, color] of crown) {
      const ball = CreateIcoSphere('tree-crown', { radius: r * s, subdivisions: 1, flat: true }, b.scene);
      b.finish(ball, color);
      const c = Math.cos(turn);
      const sn = Math.sin(turn);
      ball.position.set(x + (cx * c - cz * sn) * s, y + cy * s, z + (cx * sn + cz * c) * s);
      ball.rotation.set(rand(), rand() * 6.28, rand());
    }
    b.cylinderCollider(x, z, 2 * s, 0.18 * s);
    // The top of the crown is a platform: land on it from a high jump (or someone's head). It sits
    // high in the leaves, above head height, so walking under the tree is unchanged.
    b.discCollider(x, y + 3.15 * s, z, 0.85 * s, 0.3 * s);
  });
}

/** Pine (Kenney model): kept for the forest edge. */
function buildPine(b: Builder, x: number, z: number, scale: number, rand: () => number): void {
  const h = 4.6 * scale * (0.85 + rand() * 0.3);
  b.smashable(
    'pine',
    { x, z, radius: 0.8 * scale, height: h * 0.8, hp: 3 },
    () => {
      b.model(CITY_MODELS.tree, 'tree', { x, z, height: h, yaw: rand() * 6.28 });
      b.cylinderCollider(x, z, 2 * scale, 0.3 * scale);
    },
    ['#2d6a4f', '#40916c', '#6b4f3a'],
  );
}

/** Street tree in a square planting bed with a stone edge. */
function buildStreetTree(b: Builder, x: number, z: number, leaves: Leaves, rand: () => number): void {
  const soil = b.box('tree-pit-soil', 1.0, 0.06, 1.0, '#5b4636', { cast: false });
  soil.position.set(x, 0.03, z);
  for (const [w, d, ox, oz] of [
    [1.2, 0.1, 0, 0.55],
    [1.2, 0.1, 0, -0.55],
    [0.1, 1.0, 0.55, 0],
    [0.1, 1.0, -0.55, 0],
  ] as const) {
    const edge = b.box('tree-pit-edge', w, 0.12, d, '#a39e93', { cast: false });
    edge.position.set(x + ox, 0.06, z + oz);
  }
  for (let k = 0; k < 5; k++) {
    const f = CreateSphere('tree-pit-flower', { diameter: 0.14, segments: 4 }, b.scene);
    b.finish(f, FLOWERS[(k + Math.floor(z)) % FLOWERS.length]!, { cast: false });
    f.position.set(x + (rand() - 0.5) * 0.7, 0.12, z + (rand() - 0.5) * 0.7);
  }
  buildRoundTree(b, x, z, 0.8, leaves, rand);
}

function buildCar(b: Builder, path: string, x: number, z: number, yaw: number): void {
  b.smashable(
    'car',
    { x, z, radius: 1.5, height: 1.5, hp: 6, coins: 3 },
    () => {
      b.model(path, 'car', { x, z, depth: 4.2, yaw });
      b.boxCollider(x, 0.8, z, 1.0, 0.8, 2.1, yaw);
    },
    ['#5c677d', '#2b2d42', '#adb5bd', '#ffd166'],
  );
}

/** The healing fountain: on the plaza, between the welcome sign and the corner planter. */
export const FOUNTAIN = { x: -6.3, z: -3.6, radius: 1.3, healRange: 2.2 };

/** A round stone fountain with a two-tier spout and a glowing heart above: stand by it to heal. */
function buildFountain(b: Builder, x: number, z: number): { x: number; z: number; heart: Mesh } {
  const stone = '#a39e93';
  const trim = '#8f877b';
  const water = '#56cfe1';
  const cyl = (h: number, top: number, bottom: number, y: number, color: string, tess = 16) => {
    const m = CreateCylinder(
      'fountain',
      { height: h, diameterTop: top, diameterBottom: bottom, tessellation: tess },
      b.scene,
    );
    b.finish(m, color, { cast: tess > 8 });
    m.position.set(x, y, z);
    return m;
  };
  const r = FOUNTAIN.radius * 2;
  cyl(0.55, r, r + 0.1, 0.275, stone); // basin wall
  cyl(0.1, r + 0.12, r + 0.12, 0.6, trim); // rim
  cyl(0.04, r - 0.3, r - 0.3, 0.45, water); // pool
  cyl(1.1, 0.34, 0.46, 0.85, stone, 10); // pillar
  cyl(0.18, 1.3, 0.5, 1.45, trim); // upper bowl
  cyl(0.03, 1.12, 1.12, 1.54, water); // its water
  cyl(0.4, 0.14, 0.22, 1.7, stone, 8); // spout
  // Falling water: thin glassy rings from the bowl's lip down to the pool.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const jet = b.box('fountain-jet', 0.06, 0.95, 0.06, water, { cast: false });
    jet.position.set(x + Math.cos(a) * 0.62, 1.0, z + Math.sin(a) * 0.62);
  }
  b.cylinderCollider(x, z, 0.65, FOUNTAIN.radius + 0.05);
  b.cylinderCollider(x, z, 1.9, 0.6);
  const heart = heartMesh(b.scene, 'fountain-heart', 0.55);
  heart.material = b.mat('#ff4d6d', true);
  heart.isPickable = false;
  heart.position.set(x, 2.5, z);
  return { x, z, heart };
}

function buildWelcomeSign(b: Builder, layout: CityLayout, name: string, title: string): { x: number; z: number } {
  const { x, z, yaw } = layout.welcomeSign;
  const root = new TransformNode('welcome', b.scene);
  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  for (const px of [-1.6, 1.6]) {
    const post = b.box(`welcome-post-${px}`, 0.22, 3.2, 0.22, '#6b4226', { parent: root });
    post.position.set(px, 1.6, 0);
    const top = b.box(`welcome-post-top-${px}`, 0.32, 0.12, 0.32, '#4a2e1a', { parent: root });
    top.position.set(px, 3.26, 0);
  }
  const frame = b.box('welcome-frame', 3.9, 1.9, 0.14, '#6b4226', { parent: root });
  frame.position.set(0, 2.1, 0.04);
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
  // Flower bed behind the sign.
  const bed = b.box('welcome-bed', 3.6, 0.25, 0.8, '#7f5539', { parent: root, cast: false });
  bed.position.set(0, 0.125, -0.7);
  for (let i = 0; i < 9; i++) {
    const f = CreateSphere(`welcome-flower-${i}`, { diameter: 0.3, segments: 4 }, b.scene);
    b.finish(f, FLOWERS[i % FLOWERS.length]!, { parent: root, cast: false });
    f.position.set(-1.5 + i * 0.375, 0.38, -0.7 + (i % 2 ? 0.15 : -0.15));
  }
  b.boxCollider(x, 1.5, z, 1.8, 1.5, 0.15, yaw);
  return toWorld(layout.welcomeSign, 0, 1.4);
}

export interface BuiltCity {
  doors: { lot: HouseLot; x: number; z: number }[];
  welcome: { x: number; z: number };
  spinners: Mesh[];
  /** Clouds (hide them indoors). */
  sky: TransformNode;
  clouds: TransformNode[];
  /** Trees, lamps, cars… that can be smashed (see scenery.ts). */
  smashables: Smashable[];
  /** The four worlds around the town: god-view spots and enemies. */
  worlds: WorldsOut;
  /** The relic tower in the last lot on the right of the street (city/tower). */
  tower: Tower;
  /** The healing fountain on the plaza: its floating heart spins (city/index). */
  fountain: { x: number; z: number; heart: Mesh };
  /** Small things that switch off a short way from the camera (world traps, rooms): see DETAIL_REACH. */
  details: Areas;
}

/**
 * Meters from the camera where small details switch off whole: world traps, flags and markers, and
 * the house interiors (built far away). Fog hides most of it by then; not checked at all past it.
 */
export const DETAIL_REACH = 100;

export function buildCity(ctx: GameContext, layout: CityLayout, profile: { name: string; title: string }): BuiltCity {
  const b = new Builder(ctx);
  const rand = rng(42);
  const bounds = buildGround(b, layout);
  const doors = layout.houses.map((lot, i) => ({ lot, ...buildHouse(b, lot, i, CITY_MODELS.bush).door }));
  const welcome = buildWelcomeSign(b, layout, profile.name, profile.title);

  // Street lamps on both sidewalks, offset between houses.
  for (let z = 0; z < layout.endZ; z += STREET.houseSpacingZ) {
    for (const side of [-1, 1]) {
      buildLamp(
        b,
        side * (STREET.sidewalkHalfWidth - 0.4),
        z + (side > 0 ? 5 : 0),
        side,
        Math.round(z / 5) + side + 1,
        rand,
      );
    }
  }
  // Trees: pines along the forest edge, round colorful trees in front of them.
  const midZ = (bounds.minZ + bounds.maxZ) / 2;
  for (let z = bounds.minZ + 4; z < bounds.maxZ - 2; z += 6) {
    if (Math.abs(z + 1.5 - midZ) < 6) continue; // keep the way to the bridges clear
    for (const side of [-1, 1]) {
      buildPine(b, side * (bounds.halfX - 3 - rand() * 2), z + (side > 0 ? 3 : 0) + rand() * 2, 1.2, rand);
      const tx = side * (bounds.halfX - 8 - rand() * 2);
      const tz = z + 1.5 + rand() * 2;
      if (!nearTower(tx, tz, 2)) buildRoundTree(b, tx, tz, 1.05, pickLeaves(rand), rand);
    }
  }
  // Street trees on both sidewalks, kept clear of doors, lamps, hydrants, mailboxes and benches.
  for (const side of [-1, 1] as const) {
    const x = side * (STREET.sidewalkHalfWidth - 0.85);
    const blocked: number[] = [];
    for (let z = 0; z < layout.endZ; z += STREET.houseSpacingZ) blocked.push(z + (side > 0 ? 5 : 0)); // lamps
    blocked.push(CROSSWALK_Z - 1, CROSSWALK_Z + 1); // keep the crossing's ends open
    if (side > 0) for (let z = 8; z < layout.endZ; z += STREET.houseSpacingZ * 2) blocked.push(z); // benches
    let last = -99;
    for (let z = 6; z < layout.endZ - 1; z += 0.5) {
      if (z - last < 4.5) continue;
      if (blocked.some((bz) => Math.abs(bz - z) < 1.6)) continue;
      if (layout.houses.some((h) => h.side === side && Math.abs(h.z - z) < 3.6)) continue; // door path, mailbox, hydrant
      buildStreetTree(b, x, z, side > 0 ? 'green' : 'lime', rand);
      last = z;
    }
  }
  for (const lot of layout.houses) {
    buildRoundTree(
      b,
      lot.side * (STREET.houseOffsetX - 1),
      lot.z + STREET.houseSpacingZ / 2 + 2.5,
      1,
      pickLeaves(rand),
      rand,
    );
    // Fire hydrant on the sidewalk in front of each house.
    const hx = lot.side * (STREET.roadHalfWidth + 0.6);
    b.smashable(
      'hydrant',
      { x: hx, z: lot.z - 2.5, radius: 0.35, height: 0.8 },
      () => b.model(CITY_MODELS.hydrant, `${lot.id}-hydrant`, { x: hx, z: lot.z - 2.5, height: 0.8, yaw: lot.yaw }),
      ['#e63946', '#c1121f'],
    );
  }
  for (const [tx, tz] of [
    [-7, -8],
    [7, -8],
    [-10.5, 4],
    [7.5, 2],
    [-12, -6],
    [12, -4],
  ] as const)
    buildRoundTree(b, tx, tz, 1, pickLeaves(rand), rand);

  // Parked cars along the curb, across from every other house.
  layout.houses.forEach((lot, i) => {
    if (i % 2 === 1) return;
    const x = -lot.side * (STREET.roadHalfWidth - 1.15);
    buildCar(b, CITY_MODELS.cars[(i / 2) % CITY_MODELS.cars.length]!, x, lot.z + 1, lot.side > 0 ? Math.PI : 0);
  });

  const fountain = buildFountain(b, FOUNTAIN.x, FOUNTAIN.z);

  // Round stone planters on the plaza corners, with a bush and flowers.
  for (const [px, pz] of [
    [-6.6, -6.6],
    [6.6, -6.6],
    [6.6, 2.6],
  ] as const) {
    b.smashable('planter', { x: px, z: pz, radius: 1.1, height: 2.6, hp: 4, coins: 2 }, () => {
      const rim = CreateCylinder('planter', { height: 0.5, diameter: 2, tessellation: 20 }, b.scene);
      b.finish(rim, '#a39e93');
      rim.position.set(px, 0.25, pz);
      const soil = CreateCylinder('planter-soil', { height: 0.04, diameter: 1.75, tessellation: 20 }, b.scene);
      b.finish(soil, '#6b4f3a', { cast: false });
      soil.position.set(px, 0.5, pz);
      b.cylinderCollider(px, pz, 0.5, 1);
      buildRoundTree(b, px, pz, 0.7, 'cherry', rand, 0.5);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const f = CreateSphere('planter-flower', { diameter: 0.2, segments: 4 }, b.scene);
        b.finish(f, FLOWERS[k % FLOWERS.length]!, { cast: false });
        f.position.set(px + Math.cos(a) * 0.7, 0.6, pz + Math.sin(a) * 0.7);
      }
    });
  }

  // Grass tufts on the lawns (no shadows: many and tiny).
  for (let i = 0; i < 110; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const x = side * (STREET.sidewalkHalfWidth + 0.6 + rand() * (bounds.halfX - STREET.sidewalkHalfWidth - 1.5));
    const z = bounds.minZ + 2 + rand() * (bounds.maxZ - bounds.minZ - 4);
    if (layout.houses.some((h) => Math.abs(h.x - x) < 6 && Math.abs(h.z - z) < 5.5)) continue; // yards
    if (Math.abs(x) < 8.5 && z < 4.5) continue; // plaza
    if (nearTower(x, z, 0.5)) continue;
    const height = 0.35 + rand() * 0.25;
    const yaw = rand() * 6.28;
    if (ctx.lite && i % 2) continue; // phones: half the tufts (same spots for the rest)
    b.model(CITY_MODELS.grass, 'tuft', { x, z, height, yaw, shadow: false });
  }

  // Flower patches and bush clumps on the open lawns.
  const lawnSpot = (): { x: number; z: number } | null => {
    const side = rand() < 0.5 ? -1 : 1;
    const x = side * (STREET.sidewalkHalfWidth + 1.5 + rand() * (bounds.halfX - STREET.sidewalkHalfWidth - 4));
    const z = bounds.minZ + 3 + rand() * (bounds.maxZ - bounds.minZ - 6);
    if (layout.houses.some((h) => Math.abs(h.x - x) < 7 && Math.abs(h.z - z) < 6)) return null;
    if (Math.abs(x) < 9 && z < 5) return null;
    if (nearTower(x, z, 1.5)) return null;
    return { x, z };
  };
  for (let i = 0; i < 26; i++) {
    const p = lawnSpot();
    if (!p) continue;
    const color = FLOWERS[i % FLOWERS.length]!;
    b.smashable('flowers', { ...p, radius: 0.9, height: 0.45, hp: 1, coins: 0 }, () => {
      for (let k = 0; k < 7; k++) {
        const a = rand() * 6.28;
        const r = rand() * 0.9;
        const fx = p.x + Math.cos(a) * r;
        const fz = p.z + Math.sin(a) * r;
        const stem = b.box('flower-stem', 0.05, 0.35, 0.05, '#40916c', { cast: false });
        stem.position.set(fx, 0.17, fz);
        const head = CreateSphere('flower-head', { diameter: 0.2, segments: 4 }, b.scene);
        b.finish(head, color, { cast: false });
        head.position.set(fx, 0.38, fz);
      }
    });
  }
  for (let i = 0; i < 16; i++) {
    const p = lawnSpot();
    if (!p) continue;
    // Every other clump is in bloom.
    const bloom = i % 2 === 0 ? FLOWERS[(i / 2) % FLOWERS.length]! : null;
    b.smashable(
      'bushes',
      { ...p, radius: 1.3, height: 1.1 },
      () => {
        for (let k = 0; k < 3; k++) {
          const bx = p.x + (rand() - 0.5) * 1.6;
          const bz = p.z + (rand() - 0.5) * 1.6;
          const h = 0.7 + rand() * 0.5;
          const yaw = rand() * 6.28;
          // Phones: two bushes a clump, not three (the rest of the town keeps its random layout).
          const skip = ctx.lite && k === 2;
          if (!skip) b.model(CITY_MODELS.bush, 'lawn-bush', { x: bx, z: bz, height: h, yaw });
          if (!bloom) continue;
          for (let f = 0; f < 6; f++) {
            const a = rand() * 6.28;
            const r = rand() * 0.35 * h;
            const y = h * (0.75 + rand() * 0.2);
            if (skip) continue;
            const dot = CreateSphere('bush-flower', { diameter: 0.12, segments: 4 }, b.scene);
            b.finish(dot, bloom, { cast: false });
            dot.position.set(bx + Math.cos(a) * r, y, bz + Math.sin(a) * r);
          }
        }
      },
      ['#52b788', '#40916c'],
    );
  }

  // Clouds drift slowly over the town.
  const sky = new TransformNode('sky', b.scene);
  const clouds: TransformNode[] = [];
  for (let i = 0; i < 12; i++) {
    const c = b.model(CITY_MODELS.cloud, `cloud-${i}`, {
      parent: sky,
      x: (rand() - 0.5) * 140,
      y: 26 + rand() * 12,
      z: bounds.minZ + rand() * (bounds.maxZ - bounds.minZ + 60),
      width: 8 + rand() * 8,
      yaw: rand() * 6.28,
      shadow: false,
    });
    clouds.push(c.root);
  }
  hideNearCamera(ctx, clouds); // god view flies through them

  const tower = buildTower(ctx, b);
  const before = new Set(ctx.scene.rootNodes);
  const worlds = buildWorlds(ctx, b, bounds);
  const areas = new Areas(ctx);
  const merged = b.mergeStatic(0, undefined, areas);
  b.freezeModels(0, (n) => n === sky); // clouds drift
  b.intoAreas(areas, merged, (n) => n === sky);
  // What the worlds made that's still loose (traps, flags, level markers, relics): a short reach.
  const details = new Areas(ctx, DETAIL_REACH, 'detail');
  for (const n of ctx.scene.rootNodes) {
    if (before.has(n) || n.parent || !(n instanceof TransformNode) || /^area-/.test(n.name)) continue;
    if (sharesMeshes(n)) continue;
    details.add(n);
  }
  if (ctx.lite) dropSmallFar(ctx.scene);
  return {
    doors,
    welcome,
    spinners: b.spinners,
    sky,
    clouds,
    smashables: b.smashables,
    worlds,
    fountain,
    details,
    tower,
  };
}

/** A model template: its instances live elsewhere, so it must never switch off with an area. */
export function sharesMeshes(n: TransformNode): boolean {
  for (const m of [n, ...n.getChildMeshes(false)]) if (m instanceof Mesh && m.instances.length) return true;
  return false;
}

/**
 * Phones: small things (tufts, bushes, posts, crates, lamps) aren't drawn past 90 m, where the fog
 * mostly hides them already. Seen from the worlds, the town then costs a fraction of its draws.
 * Set on the source meshes, so their instances follow.
 */
function dropSmallFar(scene: Scene): void {
  const done = new Set<Mesh>();
  for (const m of scene.meshes) {
    const src = m instanceof InstancedMesh ? m.sourceMesh : m;
    if (!(src instanceof Mesh) || done.has(src) || !src.getTotalVertices()) continue;
    done.add(src);
    if (m.getBoundingInfo().boundingSphere.radiusWorld < 1.6) src.addLODLevel(90, null);
  }
}
