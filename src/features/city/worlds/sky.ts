import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { CreatureSpawn } from '../../../contracts/game.ts';
import type { Vec3 } from '../../../engine/index.ts';
import { hideNearCamera, type Builder } from '../kit.ts';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Hazards } from './hazards.ts';
import type { BuiltWorld, Site } from './types.ts';
import { column, Falling, loose, Platform, slab, type Look } from './parts.ts';

const ISLE: Look = { side: '#9c6644', top: '#80b918' };
const STONE: Look = { side: '#8d99ae', top: '#d9ed92' };
const MARBLE = '#f8f9fa';
const GOLD = '#ffd166';
const SPRING = { bounce: 20 };

interface Plate {
  /** Local (r, f) center, top height and radius. */
  r: number;
  f: number;
  y: number;
  rad: number;
}

/**
 * Sky Isles (Air, west): no ground at all. The bridge climbs to the first isle, then you jump
 * from floating rock to rock, higher and higher. Wide plates are rest stops with a flag, and
 * enemies on them try to knock you off. Moving rocks, spring pads and gusts of wind on the way;
 * the sky temple on top, where the guardian keeps the Wings.
 */
export function buildSky(b: Builder, s: Site, hz: Hazards, rand: () => number): BuiltWorld {
  const P = s.at;
  const creatures: CreatureSpawn[] = [];
  const foe = (kind: CreatureSpawn['kind'], p: Vec3, roam = 4) =>
    creatures.push({ id: `sky-${creatures.length}`, kind, skin: 'air', x: p.x, y: p.y, z: p.z, r: roam });
  const at = (p: Plate, r = 0, f = 0): Vec3 => ({ ...P(p.r + r, 0, p.f + f), y: p.y });

  const plates: Plate[] = [
    { r: 0, f: 11, y: 6, rad: 6.5 },
    { r: -10, f: 48, y: 14, rad: 6.5 },
    { r: 10, f: 82, y: 22, rad: 7 },
    { r: -8, f: 116, y: 31, rad: 6.5 },
    { r: 3, f: 152, y: 40, rad: 9.5 },
  ];
  for (const p of plates) {
    const c = at(p);
    column(b, c.x, c.z, p.y, p.rad, ISLE, rand, { float: true, bottom: p.y - p.rad * 1.6 });
    // A tree or two, some flowers: little gardens in the sky.
    for (let i = 0; i < 2; i++) {
      const a = rand() * Math.PI * 2;
      const d = p.rad * (p === plates[4] ? 0.75 + rand() * 0.15 : 0.45 + rand() * 0.35); // not inside the temple
      b.model('kenney-arena/tree.glb', 'sky-tree', {
        x: c.x + Math.cos(a) * d,
        y: p.y,
        z: c.z + Math.sin(a) * d,
        height: 3 + rand() * 1.5,
        yaw: rand() * 6,
      });
    }
  }
  // Clouds drift below and around (shared model, no shadows).
  const clouds: TransformNode[] = [];
  for (let i = 0; i < 14; i++) {
    const p = P((rand() - 0.5) * 60, 0, rand() * 160);
    const cloud = b.model('kenney-platformer/cloud.glb', 'sky-cloud', {
      x: p.x,
      y: -2 + rand() * 50,
      z: p.z,
      width: 6 + rand() * 8,
      yaw: rand() * 6,
      shadow: false,
    });
    clouds.push(cloud.root);
  }
  hideNearCamera(b.ctx, clouds); // the camera climbs right through them

  /** Rocks from one plate's edge to the next: `n` hops, zig-zagging, each a step up. */
  const hops = (a: Plate, c: Plate, n: number): Vec3[] => {
    const ca = at(a);
    const cc = at(c);
    const dx = cc.x - ca.x;
    const dz = cc.z - ca.z;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const start = { x: ca.x + ux * a.rad, z: ca.z + uz * a.rad };
    const span = len - a.rad - c.rad;
    const out: Vec3[] = [];
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      const side = (i % 2 ? 1 : -1) * 1.2;
      out.push({
        x: start.x + ux * span * t - uz * side,
        y: a.y + (c.y - a.y) * t,
        z: start.z + uz * span * t + ux * side,
      });
    }
    return out;
  };
  // The hardest climb of the four worlds: small stones, so every hop needs aim.
  const rockAt = (p: Vec3, rad = 1.2, look: Look = STONE) =>
    column(b, p.x, p.z, p.y, rad, look, rand, { float: true, bottom: p.y - rad * 2.2, sides: 6 });
  // ★★+: a stone that sits still at ★ but drifts side to side from ★★ (faster at ★★★).
  const driftAt = (p: Vec3, side: Vec3) => {
    const m = CreateCylinder('sky-drift', { height: 0.8, diameter: 2.3, tessellation: 6 }, b.scene);
    m.convertToFlatShadedMesh();
    loose(b, m, '#a3b18a');
    const plat = new Platform(
      b,
      m,
      { kind: 'disc', r: 1.15, hh: 0.4 },
      [
        { x: p.x, y: p.y - 0.4, z: p.z },
        { x: p.x + side.x * 2.5, y: p.y - 0.4, z: p.z + side.z * 2.5 },
      ],
      4,
    );
    plat.pace = () => [0, 1, 1.4][hz.level('sky')]!;
    hz.add(plat);
  };
  const across = (() => {
    const a = s.at(1, 0, 0);
    const o = s.at(0, 0, 0);
    return { x: a.x - o.x, y: 0, z: a.z - o.z };
  })();
  // ★★★: a cracked stone that crumbles a second after you land (back after 4 s).
  const crumbleAt = (p: Vec3) => {
    const m = CreateCylinder('sky-crumble', { height: 0.8, diameter: 2.3, tessellation: 6 }, b.scene);
    m.convertToFlatShadedMesh();
    loose(b, m, '#c9ada7');
    hz.add(
      new Falling(
        b,
        m,
        { r: 1.15, hh: 0.4 },
        { x: p.x, y: p.y - 0.4, z: p.z },
        {
          delay: 1,
          back: 4,
          when: () => hz.level('sky') === 2,
        },
      ),
    );
  };

  // 1 → 2: plain hops to learn the rhythm.
  hops(plates[0]!, plates[1]!, 6).forEach((p, i) =>
    i === 4 ? crumbleAt(p) : i === 2 ? driftAt(p, across) : rockAt(p),
  );
  // 2 → 3: one rock glides side to side; a spring pad halfway.
  hops(plates[1]!, plates[2]!, 6).forEach((p, i) => {
    if (i === 2) {
      const m = CreateCylinder('sky-mover', { height: 0.8, diameter: 3.2, tessellation: 6 }, b.scene);
      m.convertToFlatShadedMesh();
      loose(b, m, '#b5c99a');
      hz.add(
        new Platform(
          b,
          m,
          { kind: 'disc', r: 1.6, hh: 0.4 },
          [
            { x: p.x - 3, y: p.y - 0.4, z: p.z },
            { x: p.x + 3, y: p.y - 0.4, z: p.z },
          ],
          5,
        ),
      );
    } else if (i === 4) {
      rockAt(p, 1.7);
      slab(b, p.x, p.z, p.y + 0.12, 1.4, 1.4, 0.3, '#f15bb5', { ground: SPRING, cast: false });
    } else rockAt(p);
  });
  // 3 → 4: gusts push you sideways between the rocks; one rock rides up and down.
  const h34 = hops(plates[2]!, plates[3]!, 6);
  h34.forEach((p, i) => {
    if (i === 3) {
      const m = CreateBox('sky-lift', { width: 3, height: 0.6, depth: 3 }, b.scene);
      loose(b, m, '#b5c99a');
      hz.add(
        new Platform(
          b,
          m,
          { kind: 'box', hw: 1.5, hh: 0.3, hd: 1.5 },
          [
            { x: p.x, y: p.y - 2.3, z: p.z },
            { x: p.x, y: p.y + 1.5, z: p.z },
          ],
          6,
        ),
      );
    } else if (i === 1) crumbleAt(p);
    else rockAt(p, 1.1);
  });
  {
    const a = h34[1]!;
    const c = h34[4]!;
    const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 + 1, z: (a.z + c.z) / 2 };
    const side = s.at(1, 0, 0);
    const o = s.at(0, 0, 0);
    hz.wind(b, mid, { x: 6, y: 4, z: 6 }, { x: side.x - o.x, y: 0, z: side.z - o.z }, 9);
  }
  // 4 → 5: longer gaps, a spring up to the temple.
  hops(plates[3]!, plates[4]!, 5).forEach((p, i) => {
    if (i === 3) {
      rockAt(p, 1.6);
      slab(b, p.x, p.z, p.y + 0.12, 1.4, 1.4, 0.3, '#f15bb5', { ground: SPRING, cast: false });
    } else if (i === 4) rockAt({ ...p, y: p.y + 2.5 }, 1.4);
    else if (i === 1) crumbleAt(p);
    else if (i === 2) driftAt(p, across);
    else rockAt(p, i > 2 ? 1.05 : 1.15);
  });

  // Rest stops: a flag on every plate, enemies that try to knock you off.
  plates.forEach((p, i) => {
    if (i < 4) hz.checkpoint(b, at(p, -p.rad * 0.5, -p.rad * 0.35), s.color, i === 2);
  });
  foe('hopper', at(plates[0]!, 2, 2), 3);
  foe('charger', at(plates[1]!), 3);
  foe('shooter', at(plates[1]!, 3, 3), 0);
  foe('flyer', { ...at(plates[2]!), y: plates[2]!.y + 3 }, 6);
  foe('flyer', { ...at(plates[2]!, 4, -3), y: plates[2]!.y + 4 }, 6);
  foe('hopper', at(plates[2]!, -2, 2), 3);
  foe('shooter', at(plates[3]!, 2, 2), 0);
  foe('charger', at(plates[3]!, -1, -1), 3);
  foe('flyer', { ...at(plates[3]!, 0, 8), y: plates[3]!.y + 5 }, 8);

  // The sky temple: a ring of marble columns under a golden dome.
  const T = plates[4]!;
  const tc = at(T);
  slab(b, tc.x, tc.z, T.y + 0.3, 9, 9, 0.3, MARBLE, { yaw: s.yaw(0), cast: false });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = tc.x + Math.cos(a) * 4.2;
    const z = tc.z + Math.sin(a) * 4.2;
    const col = CreateCylinder('temple-col', { height: 5, diameter: 0.7, tessellation: 8 }, b.scene);
    b.finish(col, MARBLE);
    col.position.set(x, T.y + 0.3 + 2.5, z);
    b.discCollider(x, T.y + 2.8, z, 0.35, 5);
    const capital = b.box('temple-cap', 1, 0.3, 1, GOLD, { cast: false });
    capital.position.set(x, T.y + 5.45, z);
  }
  const ringTop = CreateCylinder('temple-ring', { height: 0.6, diameter: 9.6, tessellation: 16 }, b.scene);
  b.finish(ringTop, MARBLE);
  ringTop.position.set(tc.x, T.y + 5.9, tc.z);
  const dome = CreateSphere('temple-dome', { diameter: 8.4, segments: 8, slice: 0.5 }, b.scene);
  dome.convertToFlatShadedMesh();
  b.finish(dome, GOLD);
  dome.position.set(tc.x, T.y + 6.2, tc.z);
  hz.checkpoint(b, at(T, -6.5, -4), s.color);
  // ★★+: random gusts over the whole climb.
  {
    const a = at(plates[1]!);
    const c = at(plates[3]!);
    hz.gusts(b, { x: (a.x + c.x) / 2, y: (plates[1]!.y + plates[3]!.y) / 2, z: (a.z + c.z) / 2 }, 50);
  }
  foe('guardian', at(T, 0, -2.5), 2.5);
  return {
    places: [
      { label: 'Sky Isles', icon: '🌪️', at: at(plates[0]!) },
      { label: 'Sky Isles: the temple', icon: '🏛️', at: tc },
    ],
    creatures,
    relic: { ...tc, y: T.y + 0.3 },
  };
}
