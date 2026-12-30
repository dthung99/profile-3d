import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { CreatureSpawn } from '../../../contracts/game.ts';
import type { Vec3 } from '../../../engine/index.ts';
import type { Builder } from '../kit.ts';
import type { Hazards } from './hazards.ts';
import type { BuiltWorld, Site } from './types.ts';
import { column, crystal, loose, pine, Platform, ramp, rock, slab, stairs, type Look } from './parts.ts';

const SNOW: Look = { side: '#7d8fa3', top: '#f1faee' };
const SLATE: Look = { side: '#5c6f82', top: '#e8f1f2' };
const ICE = '#a8dadc';
const ICY = { traction: 0.08 };
const FLOOR = 0.5;

/**
 * Frost Bay (Water, north): a snowy shore, a frozen lake you slide across while icicles fall, a
 * channel of open water crossed on drifting ice floes, then glacier terraces (an icy ramp,
 * stepping stones, a lift) up to the ice spire, where the guardian keeps the Frost Relic.
 */
export function buildFrost(b: Builder, s: Site, hz: Hazards, rand: () => number): BuiltWorld {
  const P = s.at;
  const creatures: CreatureSpawn[] = [];
  const foe = (kind: CreatureSpawn['kind'], p: Vec3, roam = 4) =>
    creatures.push({ id: `frost-${creatures.length}`, kind, skin: 'water', x: p.x, y: p.y, z: p.z, r: roam });

  // Snowy shore around the landing.
  for (const [r, f, rad] of [
    [0, 6, 9],
    [-15, 9, 8],
    [15, 9, 8],
    [-22, 24, 7],
    [22, 24, 7],
  ] as const) {
    const p = P(r, 0, f);
    column(b, p.x, p.z, FLOOR, rad, SNOW, rand, { cast: false });
  }
  for (let i = 0; i < 9; i++) {
    const side = i % 2 ? -1 : 1;
    const p = P(side * (8 + rand() * 12), FLOOR, 2 + rand() * 11);
    pine(b, p.x, p.y, p.z, 3 + rand() * 2.5, '#2d6a4f', rand);
  }
  hz.checkpoint(b, P(3, FLOOR, 4), s.color);

  // The frozen lake (slippery), walled by snowy rocks; icicles fall where you skate.
  const lake = P(0, 0, 24);
  slab(b, lake.x, lake.z, 0.42, 32, 22, 0.6, ICE, { yaw: s.yaw(0), ground: ICY, cast: false });
  for (let f = 14; f <= 34; f += 4) {
    for (const side of [-1, 1]) {
      const p = P(side * (17.5 + rand()), 0, f);
      column(b, p.x, p.z, 1.6 + rand() * 2.5, 2.4 + rand(), SLATE, rand);
    }
  }
  for (let i = 0; i < 6; i++) {
    const p = P((rand() - 0.5) * 26, 0.42, 16 + rand() * 16);
    rock(b, p.x, p.y + 0.15, p.z, 0.35 + rand() * 0.3, '#e8f1f2', rand);
  }
  hz.icicles(b, P(0, 0.42, 24), 14, 2.2);
  // ★★+: thin ice that breaks under you (more of it at ★★★).
  hz.thinIce(
    b,
    (
      [
        [-4, 18, 1],
        [5, 22, 1],
        [-2, 28, 1],
        [8, 31, 2],
        [-9, 25, 2],
        [2, 16, 2],
        [-6, 31, 2],
      ] as const
    ).map(([r, f, from]) => ({ at: P(r, 0.42, f), from })),
  );
  foe('hopper', P(-7, 0.42, 20), 5);
  foe('hopper', P(7, 0.42, 26), 5);
  foe('hopper', P(0, 0.42, 31), 4);
  hz.checkpoint(b, P(-10, 0.42, 34), s.color);

  // The channel: open water, drifting floes.
  for (const [f, phase, period] of [
    [37.3, 0, 7],
    [41.6, 0.35, 6],
    [45.9, 0.7, 8],
  ] as const) {
    const a = P(-9, 0, f);
    const c = P(9, 0, f);
    const m = CreateBox('floe', { width: 3.8, height: 0.7, depth: 3.8 }, b.scene);
    m.rotation.y = rand();
    loose(b, m, '#e0fbfc', false);
    const plat = new Platform(
      b,
      m,
      { kind: 'box', hw: 1.9, hh: 0.35, hd: 1.9 },
      [
        { x: a.x, y: 0.05, z: a.z },
        { x: c.x, y: 0.05, z: c.z },
      ],
      period,
      phase,
    );
    plat.ground.traction = 0.25; // a little slippery
    plat.pace = () => [1, 1.2, 1.6][hz.level('frost')]!; // ★★★: the floes drift faster
    hz.add(plat);
  }
  // Little icebergs out at sea.
  for (let i = 0; i < 10; i++) {
    const p = P((rand() < 0.5 ? -1 : 1) * (26 + rand() * 20), -0.3, 10 + rand() * 80);
    rock(b, p.x, p.y, p.z, 1 + rand() * 2.2, '#e0fbfc', rand);
  }

  // The glacier: a landing, then terraces up.
  const land = P(0, 0, 55);
  column(b, land.x, land.z, FLOOR, 6.5, SNOW, rand, { cast: false });
  hz.checkpoint(b, P(-3, FLOOR, 53.5), s.color);
  const T1 = { c: P(0, 0, 63), r: 7, top: 3 };
  const T2 = { c: P(-6, 0, 74), r: 6, top: 6.5 };
  const S1 = { c: P(2, 0, 77.5), r: 1.9, top: 8 };
  const T3 = { c: P(8, 0, 82), r: 5.6, top: 9.6 };
  const T4 = { c: P(-2, 0, 92), r: 5, top: 13.6 };
  const TOP = { c: P(9, 0, 102), r: 6.5, top: 17.6 };
  for (const t of [T1, T2, S1, T3, T4, TOP])
    column(b, t.c.x, t.c.z, t.top, t.r, t === TOP ? SLATE : SNOW, rand, { bottom: -1 });
  stairs(b, P(0, FLOOR, 51), { ...P(0, 0, 57.5), y: T1.top }, 3, '#dfe7ec');
  // An icy ramp: slick, so climb it carefully.
  ramp(b, { ...P(0.5, 0, 64), y: T1.top }, { ...P(-4.5, 0, 69.5), y: T2.top }, 2.6, ICE, { traction: 0.3 });
  stairs(b, { ...P(5.4, 0, 84.5), y: T3.top }, { ...P(1.4, 0, 88.4), y: T4.top }, 2.4, '#dfe7ec');
  // The last climb: a lift of ice.
  {
    const m = CreateBox('ice-lift', { width: 2.8, height: 0.5, depth: 2.8 }, b.scene);
    loose(b, m, ICE);
    const at = P(3, 0, 96.3);
    hz.add(
      new Platform(
        b,
        m,
        { kind: 'box', hw: 1.4, hh: 0.25, hd: 1.4 },
        [
          { x: at.x, y: T4.top - 0.25, z: at.z },
          { x: at.x, y: TOP.top - 0.25, z: at.z },
        ],
        6,
      ),
    );
  }
  for (const t of [T1, T2, T3, T4]) {
    for (let i = 0; i < 2; i++) {
      const a = rand() * Math.PI * 2;
      pine(b, t.c.x + Math.cos(a) * (t.r - 1), t.top, t.c.z + Math.sin(a) * (t.r - 1), 2.5 + rand(), '#2d6a4f', rand);
    }
  }
  hz.icicles(b, { ...T4.c, y: T4.top }, 6, 2.6);
  hz.checkpoint(b, { ...T3.c, y: T3.top }, s.color, true);
  foe('charger', { ...T1.c, y: T1.top }, 3);
  foe('shooter', { ...T2.c, y: T2.top }, 0);
  foe('flyer', { ...T3.c, y: T3.top + 4 }, 6);
  foe('shooter', { ...T4.c, y: T4.top }, 0);

  // The ice spire, and its guardian.
  const top: Vec3 = { ...TOP.c, y: TOP.top };
  const back = P(11, 0, 105.5);
  crystal(b, back.x, TOP.top, back.z, 9, '#90e0ef', rand);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    crystal(
      b,
      back.x + Math.cos(a) * 1.6,
      TOP.top,
      back.z + Math.sin(a) * 1.6,
      3 + rand() * 3.5,
      i % 2 ? '#caf0f8' : '#48cae4',
      rand,
    );
  }
  hz.checkpoint(b, { ...P(6, 0, 99), y: TOP.top }, s.color);
  foe('guardian', { ...P(7.5, 0, 101), y: TOP.top }, 4);
  return {
    places: [
      { label: 'Frost Bay', icon: '💧', at: P(0, FLOOR, 4) },
      { label: 'Frost Bay: the ice spire', icon: '❄️', at: top },
    ],
    creatures,
    relic: { ...P(9.5, 0, 103.5), y: TOP.top },
  };
}
