import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { GameContext, Vec3 } from '../../../engine/index.ts';
import type { Site, Town, WorldsOut } from './types.ts';
import { type Builder, rng, signMesh } from '../kit.ts';
import { Hazards } from './hazards.ts';
import { ramp, slab } from './parts.ts';
import { GATE_LOOK, GATES } from './gates.ts';
import { buildPart } from '../../../engine/index.ts';
import { buildCanyon } from './canyon.ts';
import { buildEmber } from './ember.ts';
import { buildFrost } from './frost.ts';
import { buildSky } from './sky.ts';
import { Relics } from './relics.ts';
import { WorldLevels } from './levels.ts';

/** Sea level (water surface), meters. */
export const SEA = -0.6;
/** Sand around the town, past the hedges (m). */
export const SHORE = 5;
/** Open water between the town and each world (m). */
const GAP = 14;

export type { BuiltWorld, Site, Town, WorldsOut } from './types.ts';

function site(id: Site['id'], name: string, icon: string, color: string, o: Vec3, fx: number, fz: number): Site {
  // Right = forward turned a quarter clockwise (seen from above).
  const rx = fz;
  const rz = -fx;
  return {
    id,
    name,
    icon,
    color,
    at: (r, y, f) => ({ x: o.x + rx * r + fx * f, y: o.y + y, z: o.z + rz * r + fz * f }),
    yaw: (local) => Math.atan2(fx, fz) + local,
  };
}

/** The four sites around a town of these bounds (the middle of each edge). */
export function sites(t: Town): Site[] {
  const midZ = (t.minZ + t.maxZ) / 2;
  const edge = t.halfX + SHORE;
  return [
    site('canyon', 'Stone Canyon', '🪨', '#e76f51', { x: edge + GAP, y: 0, z: midZ }, 1, 0),
    site('sky', 'Sky Isles', '🌪️', '#90e0ef', { x: -edge - GAP, y: 0, z: midZ }, -1, 0),
    site('frost', 'Frost Bay', '💧', '#48cae4', { x: 0, y: 0, z: t.maxZ + SHORE + GAP }, 0, 1),
    site('ember', 'Ember Crater', '🔥', '#f77f00', { x: 0, y: 0, z: t.minZ - SHORE - GAP }, 0, -1),
  ];
}

/**
 * The sea, the bridges and the four worlds around the town. Built with the town's Builder, so
 * everything static merges into the same few meshes per color and area.
 */
export function buildWorlds(ctx: GameContext, b: Builder, town: Town): WorldsOut {
  buildSea(ctx);
  const hazards = new Hazards(ctx);
  const levels = new WorldLevels(ctx, hazards);
  const relics = new Relics(ctx, b, hazards, (world) => levels.claim(world));
  const out: WorldsOut = { places: [], creatures: [], zones: [] };
  for (const s of sites(town)) {
    bridge(b, s);
    levels.add(s);
    hazards.world = s.id;
    const rand = rng(s.id.length * 977 + s.id.charCodeAt(0));
    const w =
      s.id === 'sky'
        ? buildSky(b, s, hazards, rand)
        : s.id === 'frost'
          ? buildFrost(b, s, hazards, rand)
          : s.id === 'ember'
            ? buildEmber(b, s, hazards, rand)
            : buildCanyon(b, s, hazards, rand);
    relics.add(s, w.relic);
    // God view lists only the entrance (the first place) of each world.
    for (const p of w.places.slice(0, 1)) {
      out.places.push({
        id: `world-${s.id}-${out.places.length}`,
        label: p.label,
        icon: p.icon,
        group: 'Worlds',
        x: p.at.x,
        z: p.at.z,
        yaw: s.yaw(0),
      });
    }
    out.creatures.push(...w.creatures.map((c) => ({ ...c, world: s.id })));
    const o = s.at(0, 0, 0);
    const ahead = s.at(0, 0, 1);
    const entry = w.places[0]!.at;
    out.zones.push({
      id: s.id,
      name: s.name,
      x: o.x,
      z: o.z,
      fx: ahead.x - o.x,
      fz: ahead.z - o.z,
      back: GAP, // the bridge counts as the world
      ahead: 200,
      half: 75,
      entry: { x: entry.x, z: entry.z, yaw: s.yaw(0) },
    });
  }
  levels.publish();
  return out;
}

/** One big sea to the horizon (stops short of the interiors, x ≥ 300). */
function buildSea(ctx: GameContext): void {
  const x0 = -700;
  const x1 = 285;
  const z0 = -650;
  const z1 = 800;
  const sea = CreateGround('sea', { width: x1 - x0, height: z1 - z0 }, ctx.scene);
  sea.position.set((x0 + x1) / 2, SEA, (z0 + z1) / 2);
  const mat = new StandardMaterial('sea', ctx.scene);
  mat.diffuseColor = Color3.FromHexString('#3a9ad9');
  mat.specularColor = new Color3(0.35, 0.4, 0.45);
  mat.specularPower = 48;
  // Soft lighter ripples, tiled and drifting: water without a shader.
  const tex = new DynamicTexture('sea-ripples', 128, ctx.scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  const rand = rng(7);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(150,210,245,${0.25 + rand() * 0.3})`;
    g.beginPath();
    g.ellipse(rand() * 128, rand() * 128, 6 + rand() * 14, 2 + rand() * 3, 0, 0, Math.PI * 2);
    g.fill();
  }
  tex.update();
  tex.uScale = tex.vScale = 90;
  mat.diffuseTexture = tex;
  sea.material = mat;
  sea.isPickable = false;
  sea.receiveShadows = false;
  sea.freezeWorldMatrix();
  ctx.onFrame((_a, dt) => {
    tex.uOffset = (tex.uOffset + dt * 0.004) % 1;
    tex.vOffset = (tex.vOffset + dt * 0.0025) % 1;
  });
}

const WOOD = '#a47148';
const WOOD_DARK = '#7f5539';
const ROPE = '#d4a373';

/** A bridge from the town's shore to the world (the Sky Isles one climbs). */
function bridge(b: Builder, s: Site): void {
  const len = GAP + 2;
  const from = s.at(0, 0.25, -len);
  const sky = s.id === 'sky';
  const to = sky ? s.at(0, 6, 4) : s.at(0, 0.25, 0);
  const yaw = s.yaw(0);
  // Deck (one long collider) + planks on top.
  ramp(b, from, to, 3.6, WOOD_DARK);
  const n = Math.round(Math.hypot(to.x - from.x, to.z - from.z) / 0.55);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
    const plank = b.box('plank', 3.9, 0.08, 0.42, i % 3 ? WOOD : '#b5835a', { cast: false });
    plank.position.set(p.x, p.y + 0.02, p.z);
    plank.rotation.y = yaw;
    if (sky) plank.rotation.x = 0; // flat planks on a slope read as steps
  }
  // Rails: posts and a rope or beam each side; colliders keep you on it.
  for (const side of [-1, 1]) {
    const steps = Math.round(n / 5);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const base = s.at(side * 1.95, 0, -len + (len + (sky ? 4 : 0)) * t);
      const y = from.y + (to.y - from.y) * t;
      const post = b.box('bridge-post', 0.18, 1.1, 0.18, WOOD_DARK);
      post.position.set(base.x, y + 0.55, base.z);
      if (!sky && i % 2 === 0 && i > 0 && i < steps) {
        const pile = b.box('bridge-pile', 0.35, 3, 0.35, WOOD_DARK, { cast: false });
        pile.position.set(base.x, y - 1.6, base.z);
      }
    }
    const a = s.at(side * 1.95, 0, -len);
    const c = sky ? s.at(side * 1.95, 0, 4) : s.at(side * 1.95, 0, 0);
    ramp(b, { x: a.x, y: from.y + 1.05, z: a.z }, { x: c.x, y: to.y + 1.05, z: c.z }, 0.12, sky ? ROPE : WOOD);
  }
  // Stone posts on the town side, an arch in the world's color on the far side.
  for (const side of [-1, 1]) {
    const p = s.at(side * 2.4, 0, -len - 0.5);
    slab(b, p.x, p.z, 1.4, 0.7, 0.7, 1.6, '#adb5bd');
    const lamp = b.box('bridge-lamp', 0.4, 0.4, 0.4, '#ffd166', { cast: false });
    lamp.material = b.mat('#ffd166', true);
    lamp.position.set(p.x, 1.6, p.z);
  }
  const archAt = sky ? s.at(0, 6, 4) : s.at(0, 0.25, 0.5);
  // The world's own gate, designed in Blender (gates.ts): sandstone, marble, ice or basalt.
  const gate = s.id as keyof typeof GATES;
  const look = GATE_LOOK[gate];
  for (const part of GATES[gate]) {
    const m = buildPart(b.scene, part);
    m.rotation.y = yaw;
    m.position.set(archAt.x, archAt.y, archAt.z);
    const hex = look.colors[part[1]] ?? s.color;
    b.finish(m, hex, { cast: part[0] === 'b' });
    if (look.glow.includes(part[1])) m.material = b.mat(hex, true);
  }
  for (const side of [-1, 1]) {
    const p = s.at(side * 2.3, 0, sky ? 4 : 0.5);
    b.boxCollider(p.x, archAt.y + 2.1, p.z, 0.45, 2.1, 0.45);
  }
  // Name sign over the town end, readable as you walk up.
  const sign = signMesh(b, `sign-${s.id}`, 4.4, 0.9, [{ text: `${s.icon} ${s.name}`, size: 70, bold: true }], {
    bg: '#2b2d42',
    fg: '#ffffff',
  });
  const sp = s.at(0, 0, -len - 0.3);
  const top = b.box('sign-bar', 5.2, 0.15, 0.15, WOOD_DARK);
  top.position.set(sp.x, 2.75, sp.z);
  top.rotation.y = yaw;
  sign.position.set(sp.x, 2.2, sp.z);
  sign.rotation.y = yaw;
}
