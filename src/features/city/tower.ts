import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Collider } from '@dimforge/rapier3d';
import type { GameContext, Tone } from '../../engine/index.ts';
import type { Builder } from './kit.ts';

/**
 * The relic tower: a tall stone tower in the last lot on the right of the street, facing the road. Its door has four sockets,
 * one per world; each relic you bring lights one. All four open the door, and a lift inside takes
 * you to the roof: the best view in town, and a chest with the game's last reward.
 */
export const TOWER = { x: 13, z: 52, radius: 3, height: 16, base: 0.5 } as const;
/** Which way the door faces along x: toward the road (-1 when the tower stands right of it). */
export const FACING = -Math.sign(TOWER.x);
/** The roof floor's top, and where a standing character's center is up there. */
const ROOF_TOP = TOWER.base + TOWER.height + 0.78;
const ROOF_Y = ROOF_TOP + 1;
/** The door faces the street (+x). */
const FRONT = TOWER.x + FACING * TOWER.radius;

/** The four worlds, in socket order (left to right above the door), with their colors. */
const SOCKETS = [
  { world: 'canyon', color: '#f4a259' },
  { world: 'sky', color: '#e0fbfc' },
  { world: 'frost', color: '#4cc9f0' },
  { world: 'ember', color: '#ff5e3a' },
] as const;

const STONE = '#e9dfc9';
const TRIM = '#c9b28f';
const DARK = '#6b5d4f';
const SLATE = '#3d5a80';
const GOLD = '#ffc94d';

export interface Tower {
  crystals: { mesh: Mesh; mat: StandardMaterial; color: string }[];
  door: Mesh;
  doorCollider: Collider;
  portal: Mesh;
  beacon: Mesh;
  beaconMat: StandardMaterial;
  lid: TransformNode;
}

/** Things moving on the tower are left out of the town's static merge (own materials, not Builder's). */
function own(ctx: GameContext, mesh: Mesh, color: string, glow = false): StandardMaterial {
  const m = new StandardMaterial(`tower-${mesh.name}`, ctx.scene);
  m.diffuseColor = Color3.FromHexString(color);
  m.specularColor = Color3.Black();
  if (glow) m.emissiveColor = Color3.FromHexString(color);
  mesh.material = m;
  mesh.isPickable = false;
  return m;
}

export function buildTower(ctx: GameContext, b: Builder): Tower {
  const { x, z, radius: r, height: h, base } = TOWER;
  const cyl = (name: string, height: number, top: number, bottom: number, y: number, color: string, tess = 8) => {
    const m = CreateCylinder(
      name,
      { height, diameterTop: top * 2, diameterBottom: bottom * 2, tessellation: tess },
      b.scene,
    );
    m.rotation.y = Math.PI / tess; // a flat face toward the street
    b.finish(m, color);
    m.position.set(x, y, z);
    return m;
  };
  // Plinth: two octagonal steps.
  cyl('tower-step', 0.25, r + 2.2, r + 2.3, 0.125, '#8f877b');
  cyl('tower-plinth', 0.5, r + 1.6, r + 1.7, 0.25, '#a39e93');
  // Shaft, a little narrower at the top, with carved bands.
  cyl('tower-shaft', h, r * 0.92, r, base + h / 2, STONE);
  for (const y of [base + 0.4, 4.6, 9, 13.4]) cyl('tower-band', 0.32, r + 0.1, r + 0.14, y, TRIM);
  // Corbels and the roof floor, wider than the shaft, and a low wall with merlons.
  cyl('tower-corbel', 0.7, r + 0.75, r * 0.92, base + h + 0.1, TRIM);
  cyl('tower-roof', 0.35, r + 0.8, r + 0.8, base + h + 0.6, STONE);
  b.discCollider(x, base + h + 0.6, z, r + 0.8, 0.35);
  b.cylinderCollider(x, z, base + h + 0.4, r);
  const wallR = r + 0.6;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const seg = b.box('tower-wall', 0.3, 0.55, 2 * wallR * Math.tan(Math.PI / 8) + 0.05, STONE);
    seg.position.set(x + Math.cos(a) * wallR, base + h + 1.05, z + Math.sin(a) * wallR);
    seg.rotation.y = -a;
    b.boxCollider(seg.position.x, base + h + 1.2, seg.position.z, 0.15, 0.6, wallR * Math.tan(Math.PI / 8), -a);
    const ma = a + Math.PI / 8;
    const merlon = b.box('tower-merlon', 0.42, 0.55, 0.55, TRIM);
    merlon.position.set(x + Math.cos(ma) * wallR, base + h + 1.55, z + Math.sin(ma) * wallR);
    merlon.rotation.y = -ma;
  }
  // A small pavilion on the roof: four columns, a slate cone and a gold finial.
  const top = base + h + 0.78;
  for (const [px, pz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const col = CreateCylinder('tower-column', { height: 2.3, diameter: 0.26, tessellation: 8 }, b.scene);
    b.finish(col, STONE);
    col.position.set(x + px * 1.35, top + 1.15, z + pz * 1.35);
    b.cylinderCollider(x + px * 1.35, z + pz * 1.35, top + 2.3, 0.15);
  }
  const eave = CreateCylinder('tower-eave', { height: 0.22, diameter: 4.1, tessellation: 8 }, b.scene);
  b.finish(eave, TRIM);
  eave.rotation.y = Math.PI / 8;
  eave.position.set(x, top + 2.4, z);
  const cone = CreateCylinder(
    'tower-cone',
    { height: 1.9, diameterTop: 0, diameterBottom: 4.4, tessellation: 8 },
    b.scene,
  );
  b.finish(cone, SLATE);
  cone.rotation.y = Math.PI / 8;
  cone.position.set(x, top + 3.45, z);
  // Arrow slits up the shaft, on the four faces that aren't the door.
  for (const a of [Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -Math.PI / 4, (3 * Math.PI) / 4]) {
    for (const y of [6.8, 11.2]) {
      if (y > 9 && Math.abs(Math.sin(2 * a)) < 0.1) continue; // a banner hangs there
      const slit = b.box('tower-slit', 0.12, 1.1, 0.34, '#2b2d42', { cast: false });
      const rr = r * (1 - ((y - base) / h) * 0.08) + 0.02;
      slit.position.set(x + Math.cos(a) * rr, y, z + Math.sin(a) * rr);
      slit.rotation.y = -a;
    }
  }
  // Long banners in the four worlds' colors, one per side, hanging from the top band.
  SOCKETS.forEach((s, i) => {
    const a = (i * Math.PI) / 2;
    const rr = r * 0.95 + 0.04;
    const cloth = b.box('tower-banner', 0.06, 3.6, 1.15, s.color);
    cloth.position.set(x + Math.cos(a) * rr, 10.9, z + Math.sin(a) * rr);
    cloth.rotation.y = -a;
    const rod = b.box('tower-banner-rod', 0.12, 0.12, 1.45, GOLD, { cast: false });
    rod.position.set(x + Math.cos(a) * (rr + 0.04), 12.75, z + Math.sin(a) * (rr + 0.04));
    rod.rotation.y = -a;
    const hem = b.box('tower-banner-hem', 0.08, 0.16, 1.15, GOLD, { cast: false });
    hem.position.set(x + Math.cos(a) * (rr + 0.01), 9.15, z + Math.sin(a) * (rr + 0.01));
    hem.rotation.y = -a;
    const gem = b.box('tower-banner-gem', 0.08, 0.36, 0.36, '#fdfcf7', { cast: false });
    gem.position.set(x + Math.cos(a) * (rr + 0.02), 11.6, z + Math.sin(a) * (rr + 0.02));
    gem.rotation.set(Math.PI / 4, -a, 0);
  });
  // A stepping-stone path from the pavement to the door.
  for (let d = 5.6; d < Math.abs(TOWER.x) - r - 1.8; d += 1.1) {
    const px = -FACING * d;
    const stone = b.box('tower-path', 0.9, 0.06, 1.3 + ((px * 7) % 0.3), '#c9bfae', { cast: false });
    stone.position.set(px, 0.11, z + Math.sin(px * 1.7) * 0.15);
  }
  // The door: an arch of trim stone, a dark recess, and the socket panel above.
  const frame = (w: number, hh: number, d: number, y: number, dz: number, color: string) => {
    const m = b.box('tower-door', d, hh, w, color);
    m.position.set(FRONT + FACING * (d / 2 - 0.05), y, z + dz);
    return m;
  };
  frame(0.4, 3.4, 0.35, base + 1.7, -1.25, TRIM);
  frame(0.4, 3.4, 0.35, base + 1.7, 1.25, TRIM);
  frame(2.9, 0.4, 0.38, base + 3.55, 0, TRIM);
  frame(2.1, 3, 0.1, base + 1.5, 0, '#2b2d42');
  frame(3.1, 1.1, 0.25, base + 4.35, 0, TRIM); // socket panel
  frame(3.3, 0.18, 0.4, base + 4.95, 0, DARK);

  // Moving parts (own materials: left out of the static merge).
  const crystals = SOCKETS.map((s, i) => {
    const dz = (i - 1.5) * 0.68;
    const cup = CreateCylinder('tower-socket', { height: 0.12, diameter: 0.5, tessellation: 10 }, b.scene);
    b.finish(cup, DARK, { cast: false });
    cup.rotation.z = Math.PI / 2;
    cup.position.set(FRONT + FACING * 0.32, base + 4.35, z + dz);
    const mesh = CreatePolyhedron(`tower-crystal-${s.world}`, { type: 1, size: 0.2 }, b.scene);
    const mat = own(ctx, mesh, '#5c5c66');
    mesh.position.set(FRONT + FACING * 0.48, base + 4.35, z + dz);
    mesh.scaling.y = 1.5;
    return { mesh, mat, color: s.color };
  });
  const door = CreateBox('tower-door-slab', { width: 0.28, height: 3, depth: 2.1 }, b.scene);
  own(ctx, door, '#8d7b68');
  door.position.set(FRONT + FACING * 0.12, base + 1.5, z);
  ctx.castShadow(door);
  // Carved lines on the slab: a ring of four, like the sockets.
  for (let i = 0; i < 4; i++) {
    const rune = CreateBox('tower-rune', { width: 0.04, height: 0.5, depth: 0.08 }, b.scene);
    own(ctx, rune, '#5e5246');
    rune.parent = door;
    rune.position.set(FACING * 0.15, 0.2, (i - 1.5) * 0.4);
  }
  const portal = CreateBox('tower-portal', { width: 0.05, height: 2.9, depth: 2 }, b.scene);
  own(ctx, portal, '#ffcf5a', true);
  portal.position.set(FRONT + FACING * 0.1, base + 1.5, z);
  portal.setEnabled(false);
  const doorCollider = b.boxCollider(FRONT + FACING * 0.2, base + 1.5, z, 0.3, 1.5, 1.1);
  const beacon = CreatePolyhedron('tower-beacon', { type: 1, size: 0.55 }, b.scene);
  const beaconMat = own(ctx, beacon, '#7a7a85');
  beacon.position.set(x, top + 5.1, z);
  beacon.scaling.y = 1.6;
  // The roof chest, under the pavilion, facing the lift (its lid hinges open).
  const chest = new TransformNode('tower-chest-root', b.scene);
  chest.position.set(x, top, z);
  chest.rotation.y = (FACING * Math.PI) / 2;
  const chestBody = CreateBox('tower-chest', { width: 1.1, height: 0.6, depth: 0.75 }, b.scene);
  own(ctx, chestBody, '#8b5a2b');
  chestBody.parent = chest;
  chestBody.position.y = 0.3;
  const band = CreateBox('tower-chest-band', { width: 1.14, height: 0.1, depth: 0.79 }, b.scene);
  own(ctx, band, GOLD);
  band.parent = chest;
  band.position.y = 0.5;
  const lid = new TransformNode('tower-chest-hinge', b.scene);
  lid.parent = chest;
  lid.position.set(0, 0.6, -0.37);
  const lidMesh = CreateBox('tower-chest-lid', { width: 1.1, height: 0.25, depth: 0.75 }, b.scene);
  own(ctx, lidMesh, '#a0522d');
  lidMesh.parent = lid;
  lidMesh.position.set(0, 0.12, 0.37);
  const lock = CreateBox('tower-chest-lock', { width: 0.18, height: 0.2, depth: 0.06 }, b.scene);
  own(ctx, lock, GOLD);
  lock.parent = lid;
  lock.position.set(0, 0, 0.76);
  b.boxCollider(x, top + 0.3, z, 0.38, 0.3, 0.55);
  return { crystals, door, doorCollider, portal, beacon, beaconMat, lid };
}

const SOUNDS = {
  rumble: [
    { noise: true, from: 220, to: 60, dur: 1.6, vol: 0.14, attack: 0.2 },
    { wave: 'sine', from: 55, to: 40, dur: 1.6, vol: 0.1, attack: 0.2 },
  ],
  light: [
    { wave: 'sine', from: 880, to: 1320, dur: 0.5, vol: 0.06 },
    { wave: 'triangle', from: 1760, dur: 0.6, vol: 0.03, delay: 0.1 },
  ],
  lift: [
    { wave: 'sine', from: 220, to: 880, dur: 0.9, vol: 0.06, attack: 0.3 },
    { noise: true, band: 'bandpass', from: 600, to: 2400, dur: 0.9, vol: 0.04, attack: 0.3 },
  ],
  sealed: [{ wave: 'triangle', from: 160, to: 120, dur: 0.25, vol: 0.08 }],
} satisfies Record<string, Tone[]>;

/** The tower's behaviour: sockets follow your relics, the door opens, the lift, the roof reward. */
export function runTower(ctx: GameContext, t: Tower): void {
  const lit = () => SOCKETS.map((s) => ctx.save.get(`relics.${s.world}`, false));
  let shown = SOCKETS.map(() => false);
  let open = false;
  let doorT = 0;
  const claimed = () => ctx.save.get('tower.claimed', false);
  const outside = { x: FRONT + FACING * 2.4, z: TOWER.z, yaw: (FACING * Math.PI) / 2 };
  const onRoof = { x: TOWER.x + FACING * 2.2, z: TOWER.z, yaw: (-FACING * Math.PI) / 2 };

  const refresh = (animate: boolean) => {
    const now = lit();
    now.forEach((on, i) => {
      const c = t.crystals[i]!;
      c.mat.diffuseColor = Color3.FromHexString(on ? c.color : '#5c5c66');
      c.mat.emissiveColor = on ? Color3.FromHexString(c.color).scale(0.85) : Color3.Black();
      if (on && !shown[i] && animate) {
        ctx.sfx.playAt(c.mesh.position, ...SOUNDS.light);
        ctx.bus.emit('fx.impact', { x: c.mesh.position.x, y: c.mesh.position.y, z: c.mesh.position.z, power: 0.6 });
      }
    });
    shown = now;
    const all = now.every(Boolean);
    t.beaconMat.diffuseColor = Color3.FromHexString(all ? GOLD : '#7a7a85');
    t.beaconMat.emissiveColor = all ? Color3.FromHexString(GOLD).scale(0.9) : Color3.Black();
    if (all && !open) {
      open = true;
      ctx.sim.world.removeCollider(t.doorCollider, false);
      t.portal.setEnabled(true);
      if (animate) ctx.sfx.playAt(t.door.position, ...SOUNDS.rumble);
      else doorT = 1;
    }
    door.label = open ? 'Ride up the relic tower' : `Sealed: bring the four relics (${now.filter(Boolean).length}/4)`;
  };

  const door = {
    id: 'relic-tower',
    position: { x: FRONT + FACING * 0.8, y: 0, z: TOWER.z },
    radius: 2.4,
    label: '',
    kind: 'door' as const,
    to: onRoof,
    onInteract: () => {
      if (!open) {
        ctx.sfx.play(...SOUNDS.sealed);
        const n = lit().filter(Boolean).length;
        ctx.hud.toast(`🗼 The door is sealed. Each world's relic lights a socket (${n}/4).`, 3200);
        return;
      }
      ctx.sfx.play(...SOUNDS.lift);
      void ctx.transition(() => ctx.actor.get()?.teleport({ x: onRoof.x, y: ROOF_Y + 0.3, z: onRoof.z }, onRoof.yaw));
    },
  };
  ctx.interactions.add(door);
  ctx.interactions.add({
    id: 'relic-tower-down',
    position: { x: onRoof.x, y: ROOF_Y, z: onRoof.z },
    radius: 1.4,
    label: 'Ride down',
    kind: 'door',
    to: outside,
    onInteract: () => {
      ctx.sfx.play(...SOUNDS.lift);
      void ctx.transition(() => ctx.actor.get()?.teleport({ x: outside.x, y: 1, z: outside.z }, outside.yaw));
    },
  });

  let lidT = claimed() ? 1 : 0;
  let opening = false;
  const arrive = () => {
    ctx.bus.emit('tower.climbed');
    if (claimed()) return;
    ctx.save.set('tower.claimed', true);
    opening = true;
    setTimeout(() => {
      const c = { x: TOWER.x, y: ROOF_Y + 0.6, z: TOWER.z };
      ctx.bus.emit('fx.impact', { ...c, power: 2 });
      const close = ctx.hud.banner(
        '🏆 Folioville completed!',
        'Every world, every relic. Enjoy the view.',
        'tower-banner',
      );
      setTimeout(close, 5000);
    }, 900);
  };

  refresh(false);
  ctx.bus.on('gear.grant', () => setTimeout(() => refresh(true), 300));
  // Standing on the roof counts however you got there: the lift, or flying up with the wings.
  let up = false;
  ctx.onFrame((_a, dt) => {
    const time = performance.now() / 1000;
    const me = ctx.actor.get()?.position();
    const here =
      !!me &&
      me.y > ROOF_TOP + 0.3 &&
      me.y < ROOF_TOP + 3 &&
      Math.hypot(me.x - TOWER.x, me.z - TOWER.z) < TOWER.radius + 0.6;
    if (here && !up) arrive();
    up = here;
    for (const [i, c] of t.crystals.entries()) {
      c.mesh.rotation.x = time * (shown[i] ? 1.6 : 0.3) + i;
    }
    t.beacon.rotation.y = time * (open ? 1.2 : 0.2);
    t.beacon.position.y = TOWER.base + TOWER.height + 5.9 + (open ? Math.sin(time * 1.5) * 0.15 : 0);
    if (open && doorT < 1) {
      doorT = Math.min(1, doorT + dt / 1.6);
      t.door.position.y = TOWER.base + 1.5 - doorT * 3.05;
      t.door.position.z = TOWER.z + Math.sin(time * 40) * 0.02 * (1 - doorT);
    } else if (open) t.door.setEnabled(false);
    if (open) t.portal.visibility = 0.85 + Math.sin(time * 2.4) * 0.12;
    if (opening || lidT > 0) {
      lidT = Math.min(1, lidT + dt * 1.5);
      t.lid.rotation.x = -lidT * 1.9;
      if (lidT >= 1) opening = false;
    }
  });
}
