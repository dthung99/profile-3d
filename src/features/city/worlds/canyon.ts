import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { CreatureSpawn } from '../../../contracts/game.ts';
import { buildPart, type Vec3 } from '../../../engine/index.ts';
import type { Builder } from '../kit.ts';
import { ARCH } from './props.ts';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Collider } from '@dimforge/rapier3d';
import type { Hazards } from './hazards.ts';
import type { BuiltWorld, Site } from './types.ts';
import { column, crystal, Falling, loose, Platform, ramp, rock, stairs, type Look } from './parts.ts';

const SAND: Look = { side: '#c8553d', top: '#e9c46a' };
const RED: Look = { side: '#b7472a', top: '#e9a36a' };
const MOSS: Look = { side: '#a44a3f', top: '#95b046' };
const FLOOR = 0.5;

/**
 * Stone Canyon (Earth, east): a narrow canyon with boulders rolling across it, opening onto a bowl
 * with a great mesa in the middle. Rock columns spiral up around the mesa (stairs, a ledge that
 * crumbles, a lift) to the crystal arch on top, where the guardian keeps the Stone Relic.
 */
export function buildCanyon(b: Builder, s: Site, hz: Hazards, rand: () => number): BuiltWorld {
  const P = s.at;
  const creatures: CreatureSpawn[] = [];
  const foe = (kind: CreatureSpawn['kind'], p: Vec3, roam = 4) => {
    creatures.push({ id: `canyon-${creatures.length}`, kind, skin: 'earth', x: p.x, y: p.y, z: p.z, r: roam });
  };

  // The island: overlapping low mesas make the ground (and a ragged shore).
  for (const [r, f, rad] of [
    [0, 8, 11],
    [-16, 12, 10],
    [16, 12, 10],
    [-20, 34, 13],
    [0, 33, 13],
    [20, 34, 13],
    [-18, 56, 12],
    [0, 58, 13],
    [18, 56, 12],
  ] as const) {
    const p = P(r, 0, f);
    column(b, p.x, p.z, FLOOR, rad, rand() < 0.5 ? SAND : RED, rand, { cast: false });
  }

  // The canyon: tall cliff walls either side of the path in.
  for (let f = 9; f <= 29; f += 4.5) {
    for (const side of [-1, 1]) {
      const p = P(side * (7.5 + rand() * 1.5), 0, f + rand() * 1.5);
      column(b, p.x, p.z, 7 + rand() * 4, 3.2 + rand() * 0.8, side < 0 ? RED : SAND, rand, { bottom: -1 });
    }
  }
  // Boulders roll down ramps off the left cliffs and across the path.
  for (const [f, off] of [
    [15, 0],
    [24, 2.6],
  ] as const) {
    const top = P(-13, 6.5, f + 3);
    const foot = P(-4, FLOOR, f);
    ramp(b, top, foot, 2.6, '#9c4a2e');
    const pad = P(-14.5, 0, f + 3.5);
    column(b, pad.x, pad.z, 6.5, 2, RED, rand, { bottom: -1 });
    hz.boulder(b, [top, foot, P(9, FLOOR, f - 2)], 0.9, 5.2, off);
  }
  for (let i = 0; i < 14; i++)
    rock(b, ...xyz(P((rand() - 0.5) * 9, FLOOR + 0.2, 8 + rand() * 22)), 0.3 + rand() * 0.4, '#8d5b4c', rand);
  // ★★+: boulders roll at you from any side in the canyon.
  hz.rollers(b, P(0, FLOOR, 19), 12);
  hz.checkpoint(b, P(3, FLOOR, 3), s.color);
  hz.checkpoint(b, P(-3, FLOOR, 33), s.color, true);
  // ★★+: a rockfall blocks the canyon floor; climb the ledges on the right to get over it.
  // ★★★: the low ledge has crumbled away (a bigger jump), and a second rockfall waits further on.
  {
    const yaw = s.yaw(0);
    const block = (r: number, f: number, w: number, h: number, d: number, color: string, tilt = 0) => {
      const p = P(r, 0, f);
      const m = CreateBox('rockfall', { width: w, height: h, depth: d }, b.scene);
      m.material = b.mat(color);
      m.isPickable = false;
      m.rotation.y = yaw + tilt;
      m.position.set(p.x, FLOOR + h / 2, p.z);
      b.ctx.castShadow(m);
      const c = b.boxCollider(p.x, FLOOR + h / 2, p.z, w / 2, h / 2, d / 2, yaw + tilt);
      return { m, c };
    };
    const group = (parts: { m: Mesh; c: Collider }[], f: number, when: (l: number) => boolean) =>
      hz.levelOnly(
        P(0, FLOOR, f),
        when,
        parts.map((q) => q.m),
        parts.map((q) => q.c),
      );
    // The pile: a wall of boulders across the floor (3 m: too high to jump).
    const pile = (f: number) => [
      block(-4.6, f, 4.6, 3, 2, '#7a4b3a', 0.08),
      block(0, f + 0.2, 4.4, 3.2, 2.2, '#8d5b4c', -0.05),
      block(4.4, f - 0.1, 4.2, 2.9, 2, '#7a4b3a', 0.1),
      block(-1.8, f - 0.3, 1.6, 3.6, 1.4, '#a0674f', 0.4),
    ];
    group(pile(19.5), 19.5, (l) => l >= 1);
    group([block(5.2, 17.2, 1.5, 1.2, 1.5, '#a0674f')], 17.2, (l) => l === 1); // low ledge (★★ only)
    group([block(3.9, 17.7, 1.4, 1.95, 1.4, '#8d5b4c', 0.2)], 17.7, (l) => l >= 1); // high ledge
    group(pile(28.5), 28.5, (l) => l === 2);
    group([block(-5, 26.4, 1.4, 1.6, 1.4, '#a0674f', 0.3)], 26.4, (l) => l === 2);
  }
  foe('charger', P(0, FLOOR, 13), 3);
  foe('charger', P(0, FLOOR, 26), 3);

  // The bowl: shrubs, crystals and rocks around the mesa.
  const MESA = { r: 0, f: 50 };
  const SUMMIT = 17.6;
  for (let i = 0; i < 24; i++) {
    const a = rand() * Math.PI * 2;
    const d = 17 + rand() * 9;
    const p = P(MESA.r + Math.cos(a) * d, FLOOR, MESA.f + Math.sin(a) * d);
    if (rand() < 0.4) crystal(b, p.x, p.y, p.z, 1 + rand() * 1.4, rand() < 0.5 ? '#9d4edd' : '#4cc9f0', rand);
    else rock(b, p.x, p.y + 0.2, p.z, 0.5 + rand() * 0.8, rand() < 0.5 ? '#95b046' : '#8d5b4c', rand);
  }
  foe('hopper', P(-10, FLOOR, 38), 5);
  foe('hopper', P(10, FLOOR, 40), 5);
  foe('hopper', P(0, FLOOR, 66), 5);

  // The mesa (a cliff you can't climb) and the spiral of columns around it.
  const mp = P(MESA.r, 0, MESA.f);
  column(b, mp.x, mp.z, SUMMIT, 7, MOSS, rand, { bottom: -1, sides: 9 });
  const N = 10;
  const R = 13;
  const tops: Vec3[] = [];
  for (let i = 0; i < N; i++) {
    const a = -Math.PI / 2 - 0.5 - i * 0.62; // starts on the near side, climbs anticlockwise
    const top = 1.6 * (i + 1);
    const p = P(MESA.r + Math.cos(a) * R, top, MESA.f + Math.sin(a) * R);
    tops.push(p);
    if (i === 4) continue; // a crumbling ledge stands in for this one (below)
    if (i === 7) continue; // and a lift for this one
    column(b, p.x, p.z, top, 3.2, i % 3 === 2 ? MOSS : RED, rand, { bottom: -1 });
    if (i % 3 === 1) crystal(b, p.x + 1.4, top, p.z - 1, 1.2, '#4cc9f0', rand);
  }
  // Stairs on the first links so the start is gentle.
  stairs(b, P(MESA.r, FLOOR, MESA.f - R - 3.5), { ...tops[0]!, y: tops[0]!.y }, 2.6, '#d08c60');
  // A ledge that crumbles a moment after you land (and grows back).
  {
    const p = tops[4]!;
    const m = CreateBox('ledge', { width: 4.4, height: 0.7, depth: 4.4 }, b.scene);
    loose(b, m, '#d08c60');
    hz.add(new Falling(b, m, { hw: 2.2, hh: 0.35, hd: 2.2 }, { ...p, y: p.y - 0.35 }, { delay: 0.7, back: 3.5 }));
  }
  // A floating stone lift between columns 6 and 8.
  {
    const a = tops[6]!;
    const c = tops[8]!;
    const m = CreateBox('lift', { width: 3.4, height: 0.6, depth: 3.4 }, b.scene);
    loose(b, m, '#e9c46a');
    hz.add(
      new Platform(
        b,
        m,
        { kind: 'box', hw: 1.7, hh: 0.3, hd: 1.7 },
        [
          { x: a.x + (c.x - a.x) * 0.3, y: a.y - 0.3, z: a.z + (c.z - a.z) * 0.3 },
          { x: a.x + (c.x - a.x) * 0.7, y: c.y - 0.3, z: a.z + (c.z - a.z) * 0.7 },
        ],
        7,
      ),
    );
  }
  hz.checkpoint(b, tops[5]!, s.color);
  foe('shooter', tops[2]!, 0);
  foe('shooter', tops[6]!, 0);
  foe('flyer', { ...tops[9]!, y: tops[9]!.y + 3 }, 6);
  // Last column → stairs onto the mesa top.
  const last = tops[N - 1]!;
  const toward = { x: mp.x + (last.x - mp.x) * 0.45, y: SUMMIT, z: mp.z + (last.z - mp.z) * 0.45 };
  stairs(
    b,
    { ...last, x: last.x + (mp.x - last.x) * 0.15, z: last.z + (mp.z - last.z) * 0.15 },
    toward,
    2.6,
    '#d08c60',
  );

  // The summit: a crystal arch over the shrine.
  const top = P(MESA.r, SUMMIT, MESA.f);
  const foot = P(MESA.r, SUMMIT, MESA.f + 2);
  const yaw = s.yaw(0);
  const ARCH_COLORS = { rock: '#a0674f', rockdark: '#7a4b3a', crystal: '#9d4edd', crystal2: '#c77dff' };
  for (const part of ARCH) {
    const m = buildPart(b.scene, part);
    m.rotation.y = yaw;
    m.position.set(foot.x, foot.y, foot.z);
    b.finish(m, ARCH_COLORS[part[1]], { cast: part[0] === 'b' });
  }
  for (const side of [-1, 1])
    b.discCollider(foot.x + side * 3.1 * Math.cos(yaw), foot.y + 2.25, foot.z - side * 3.1 * Math.sin(yaw), 0.8, 4.5);
  hz.checkpoint(b, P(MESA.r - 4, SUMMIT, MESA.f - 3), s.color);
  foe('guardian', P(MESA.r + 2, SUMMIT, MESA.f - 2), 4);

  return {
    places: [
      { label: 'Stone Canyon', icon: '🪨', at: P(0, FLOOR, 4) },
      { label: 'Stone Canyon: the mesa', icon: '💎', at: top },
    ],
    creatures,
    relic: P(MESA.r, SUMMIT, MESA.f + 2),
  };
}

function xyz(p: Vec3): [number, number, number] {
  return [p.x, p.y, p.z];
}
