import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { CreatureSpawn } from '../../../contracts/game.ts';
import { RAPIER, type Vec3 } from '../../../engine/index.ts';
import { rng, type Builder } from '../kit.ts';
import type { Hazards } from './hazards.ts';
import type { BuiltWorld, Site } from './types.ts';
import { column, Falling, loose, ramp, rampLoose, rock, tag, type Look } from './parts.ts';

const ASH: Look = { side: '#3d3a3a', top: '#5a4a42' };
const BASALT: Look = { side: '#2b2b2b', top: '#6b4f3f' };
const LAVA = { hurt: 1, bounce: 16 };
const FLOOR = 0.6;

/**
 * Ember Crater (Fire, south): stepping stones across a lava field (some sink, some spit fire),
 * then a path spiralling up the volcano, fire vents on the way, to the crater rim, where the
 * guardian keeps the Ember Relic. Lava burns a heart and throws you up: get out quick.
 */
export function buildEmber(b: Builder, s: Site, hz: Hazards, rand: () => number): BuiltWorld {
  const P = s.at;
  const creatures: CreatureSpawn[] = [];
  const foe = (kind: CreatureSpawn['kind'], p: Vec3, roam = 4) =>
    creatures.push({ id: `ember-${creatures.length}`, kind, skin: 'fire', x: p.x, y: p.y, z: p.z, r: roam });

  // Ash shore.
  for (const [r, f, rad] of [
    [0, 4, 8],
    [-13, 6, 7],
    [13, 6, 7],
  ] as const) {
    const p = P(r, 0, f);
    column(b, p.x, p.z, FLOOR, rad, ASH, rand, { cast: false });
  }
  for (let i = 0; i < 8; i++) {
    const p = P((rand() - 0.5) * 30, FLOOR, 1 + rand() * 9);
    rock(b, p.x, p.y + 0.2, p.z, 0.4 + rand() * 0.6, '#4a4040', rand);
  }
  hz.checkpoint(b, P(4, FLOOR, 3), s.color);

  // The lava field: a glowing floor that burns, walled in by basalt.
  lavaPool(b, hz, P(0, 0, 26), 38, 34, 0.15, s.yaw(0));
  for (let f = 10; f <= 42; f += 4) {
    for (const side of [-1, 1]) {
      const p = P(side * (19.5 + rand()), 0, f);
      column(b, p.x, p.z, 2 + rand() * 3.5, 2.3 + rand() * 0.8, BASALT, rand);
    }
  }
  const stones: [number, number, number, number, 'vent' | 'sink' | null][] = [
    [2, 12, 1.0, 2.2, null],
    [-2, 16.5, 1.4, 1.8, null],
    [2, 20.5, 1.2, 1.7, 'vent'],
    [-1, 24.5, 1.6, 1.8, 'sink'],
    [3, 28, 2.0, 1.8, null],
    [0, 31.5, 1.4, 2.2, 'vent'],
    [-3, 35, 1.8, 1.7, 'sink'],
  ];
  stones.forEach(([r, f, top, rad, kind], i) => {
    const p = P(r, 0, f);
    if (kind === 'sink') {
      const m = CreateCylinder('sink-rock', { height: 1.2, diameter: rad * 2, tessellation: 7 }, b.scene);
      m.convertToFlatShadedMesh();
      loose(b, m, '#6b4f3f');
      hz.add(
        new Falling(b, m, { r: rad, hh: 0.6 }, { x: p.x, y: top - 0.6, z: p.z }, { delay: 1.6, back: 3, sink: true }),
      );
      return;
    }
    column(b, p.x, p.z, top, rad, BASALT, rand, { bottom: -1 });
    if (kind === 'vent') hz.vent(b, { x: p.x, y: top, z: p.z }, 3.2, i * 0.37);
  });
  foe('flyer', P(-8, 4, 20), 7);
  foe('flyer', P(8, 4, 32), 7);

  // The landing, and the path up the volcano.
  for (const [r, f, rad] of [
    [0, 41, 4],
    [-3, 46.5, 3.6],
  ] as const) {
    const p = P(r, 0, f);
    column(b, p.x, p.z, FLOOR, rad, ASH, rand, { cast: false });
  }
  hz.checkpoint(b, P(1, FLOOR, 41), s.color);
  foe('hopper', P(0, FLOOR, 41), 2);

  const C = { r: 0, f: 68 };
  const BOTTOM = -1;
  const TOP = 21;
  const R0 = 18;
  const R1 = 8;
  const radiusAt = (y: number) => R0 - ((R0 - R1) * (y - BOTTOM)) / (TOP - BOTTOM);
  volcano(b, P(C.r, 0, C.f), R0, R1, BOTTOM, TOP, rand);
  const pathAt = (a: number, y: number) => {
    const d = radiusAt(y) + 1.5;
    return { ...P(C.r + Math.cos(a) * d, 0, C.f + Math.sin(a) * d), y };
  };
  const SEGS = 17;
  const A0 = -Math.PI / 2 - 0.3;
  const STEP = 0.44;
  let prev = pathAt(A0, FLOOR);
  for (let i = 1; i <= SEGS; i++) {
    const y = FLOOR + ((TOP - FLOOR) * i) / SEGS;
    const next = pathAt(A0 - i * STEP, y);
    if (i === 14) {
      // ★★★: this stretch of path has fallen away; one stepping rock is left in the gap.
      const gap = rampLoose(b, prev, next, 3.1, '#5e4537');
      hz.levelOnly(next, (l) => l < 2, [gap.mesh], [gap.collider]);
      const mid = { x: (prev.x + next.x) / 2, y: (prev.y + next.y) / 2, z: (prev.z + next.z) / 2 };
      const stone = CreateCylinder('ember-step', { height: 0.6, diameter: 1.7, tessellation: 6 }, b.scene);
      stone.material = b.mat('#3d3a3a');
      stone.isPickable = false;
      stone.position.set(mid.x, mid.y - 0.3, mid.z);
      hz.levelOnly(mid, (l) => l === 2, [stone], [b.discCollider(mid.x, mid.y - 0.3, mid.z, 0.85, 0.6)]);
    } else ramp(b, prev, next, 3.1, i % 2 ? '#6b4f3f' : '#5e4537');
    if (i % 4 === 2)
      hz.vent(b, { x: (prev.x + next.x) / 2, y: (prev.y + next.y) / 2, z: (prev.z + next.z) / 2 }, 3.6, i * 0.21);
    if (i === 6 || i === 12) foe('shooter', next, 0);
    if (i === 9) hz.checkpoint(b, next, s.color, true);
    prev = next;
  }
  foe('hopper', pathAt(A0 - 3 * STEP, FLOOR + ((TOP - FLOOR) * 3) / SEGS), 1.5);
  // ★★+: the path cracks and bursts under you; ★★★ adds lava bombs from the crater.
  hz.eruptions(b, { ...P(C.r, 0, C.f), y: FLOOR }, R0 + 6, { ...P(C.r, 0, C.f), y: TOP + 1 });

  // The crater: a lava pool ringed by the rim you stand on.
  const top = P(C.r, 0, C.f);
  lavaPool(b, hz, { ...top, y: 0 }, 7, 7, TOP + 0.08, s.yaw(0), true);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const p = P(C.r + Math.cos(a) * (R1 - 0.8), 0, C.f + Math.sin(a) * (R1 - 0.8));
    rock(b, p.x, TOP + 0.3, p.z, 0.5 + rand() * 0.4, '#3d3a3a', rand, true);
  }
  foe('guardian', { ...P(C.r - 5.5, 0, C.f - 1), y: TOP }, 2.5);
  const shrine = P(C.r + 5.6, 0, C.f + 1.5);
  hz.checkpoint(b, { ...P(C.r - 4, 0, C.f - 5.5), y: TOP }, s.color);
  return {
    places: [
      { label: 'Ember Crater', icon: '🔥', at: P(0, FLOOR, 3) },
      { label: 'Ember Crater: the rim', icon: '🌋', at: { ...top, y: TOP } },
    ],
    creatures,
    relic: { ...shrine, y: TOP },
  };
}

/** The volcano: a steep jagged cone (too steep to walk up: take the path). */
function volcano(b: Builder, c: Vec3, r0: number, r1: number, bottom: number, top: number, rand: () => number): void {
  const h = top - bottom;
  const SIDES = 11;
  const cone = CreateCylinder(
    'volcano',
    { height: h, diameterTop: r1 * 2, diameterBottom: r0 * 2, tessellation: SIDES, subdivisions: 5 },
    b.scene,
  );
  cone.convertToFlatShadedMesh();
  b.finish(cone, '#3d3a3a');
  cone.position.set(c.x, bottom + h / 2, c.z);
  // Glowing cracks down its sides.
  const crack = rng(11);
  for (let i = 0; i < 9; i++) {
    const a = crack() * Math.PI * 2;
    const y = bottom + 2 + crack() * (h - 5);
    const d = r0 - ((r0 - r1) * (y - bottom)) / h;
    const m = b.box('crack', 0.25, 2 + crack() * 2, 0.25, '#ff7b00', { cast: false });
    m.material = b.mat('#ff7b00', true);
    m.position.set(c.x + Math.cos(a) * d, y, c.z + Math.sin(a) * d);
    m.rotation.set(0.6, -a, 0);
  }
  const pts: number[] = [];
  for (let i = 0; i < SIDES; i++) {
    const a = (i / SIDES) * Math.PI * 2;
    pts.push(Math.cos(a) * r0, bottom, Math.sin(a) * r0, Math.cos(a) * r1, top, Math.sin(a) * r1);
  }
  const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
  if (desc) b.world.createCollider(desc.setTranslation(c.x, 0, c.z));
  void rand;
}

/** Lava: a glowing, slowly churning floor that burns and throws you up. */
function lavaPool(b: Builder, hz: Hazards, c: Vec3, w: number, d: number, y: number, yaw: number, round = false): void {
  const mat = lavaMaterial(b);
  const m = round
    ? CreateCylinder('lava', { height: 0.1, diameter: w, tessellation: 16 }, b.scene)
    : CreateGround('lava', { width: w, height: d }, b.scene);
  m.material = mat;
  m.isPickable = false;
  m.position.set(c.x, y, c.z);
  m.rotation.y = yaw;
  const col = round
    ? RAPIER.ColliderDesc.cylinder(0.3, w / 2).setTranslation(c.x, y - 0.28, c.z)
    : RAPIER.ColliderDesc.cuboid(w / 2, 0.3, d / 2)
        .setTranslation(c.x, y - 0.3, c.z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
  tag(b, b.world.createCollider(col), LAVA);
  void hz;
}

let lavaMat: StandardMaterial | null = null;
function lavaMaterial(b: Builder): StandardMaterial {
  if (lavaMat && !lavaMat.getScene().isDisposed) return lavaMat;
  const mat = new StandardMaterial('lava', b.scene);
  mat.disableLighting = true;
  mat.specularColor = Color3.Black();
  mat.diffuseColor = Color3.Black();
  // Bright lava with darker crust patches, drifting.
  const tex = new DynamicTexture('lava-tex', 128, b.scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  g.fillStyle = '#ff6d00';
  g.fillRect(0, 0, 128, 128);
  const r = rng(5);
  for (let i = 0; i < 22; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(120,20,0,0.55)' : 'rgba(255,200,60,0.6)';
    g.beginPath();
    g.ellipse(r() * 128, r() * 128, 6 + r() * 14, 3 + r() * 8, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  tex.update();
  tex.uScale = tex.vScale = 6;
  mat.emissiveTexture = tex;
  mat.emissiveColor = Color3.Black(); // the texture adds to this
  b.ctx.onFrame((_a, dt) => {
    tex.uOffset = (tex.uOffset + dt * 0.02) % 1;
    tex.vOffset = (tex.vOffset + dt * 0.013) % 1;
  });
  lavaMat = mat;
  return mat;
}
