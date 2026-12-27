import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePolyhedron } from '@babylonjs/core/Meshes/Builders/polyhedronBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { rng, shade, signMesh, type Builder } from './kit.ts';
import { STREET, toWorld, type HouseLot } from './layout.ts';

/**
 * Each house gets its own architecture, picked from what's inside:
 * a modern studio and a brick townhouse for jobs, a barn workshop for projects,
 * a columned library for education.
 */
type Style = 'studio' | 'brick' | 'workshop' | 'library';

function styleFor(lot: HouseLot, index: number): Style {
  if (lot.content.kind === 'projects') return 'workshop';
  if (lot.content.kind === 'education') return 'library';
  return index % 2 === 0 ? 'studio' : 'brick';
}

/** Everything a style needs to build on one lot. Local frame: +z = front (door side), x across. */
interface Lot {
  b: Builder;
  lot: HouseLot;
  root: TransformNode;
  front: TransformNode;
  rand: () => number;
  W: number;
  D: number;
}

/** Where a style wants the name sign, and how it looks. */
interface SignSpot {
  y: number;
  z: number;
  bg: string;
  fg: string;
  frame?: string;
}

const WHITE = '#fdfcf7';
const GLASS = '#a9d6f5';

function node(name: string, l: Lot, parent: TransformNode, x = 0, y = 0, z = 0, yaw = 0): TransformNode {
  const n = new TransformNode(name, l.b.scene);
  n.parent = parent;
  n.position.set(x, y, z);
  n.rotation.y = yaw;
  return n;
}

function box(
  l: Lot,
  name: string,
  parent: TransformNode,
  size: [number, number, number],
  pos: [number, number, number],
  color: string,
  cast = true,
): Mesh {
  const m = l.b.box(`${l.lot.id}-${name}`, size[0], size[1], size[2], color, { parent, cast });
  m.position.set(pos[0], pos[1], pos[2]);
  return m;
}

function cyl(
  l: Lot,
  name: string,
  parent: TransformNode,
  d: number,
  h: number,
  pos: [number, number, number],
  color: string,
  tess = 16,
): Mesh {
  const m = CreateCylinder(`${l.lot.id}-${name}`, { diameter: d, height: h, tessellation: tess }, l.b.scene);
  l.b.finish(m, color, { parent });
  m.position.set(pos[0], pos[1], pos[2]);
  return m;
}

/** Collider for a small thing on the lot (local coordinates, sizes are half extents). */
function solid(l: Lot, x: number, z: number, hw: number, hh: number, hd: number): void {
  const w = toWorld(l.lot, x, z);
  l.b.boxCollider(w.x, hh, w.z, hw, hh, hd, l.lot.yaw);
}

/** Glowing box (lamps, lit windows). */
function glow(
  l: Lot,
  name: string,
  parent: TransformNode,
  size: [number, number, number],
  pos: [number, number, number],
  color: string,
): Mesh {
  const m = box(l, name, parent, size, pos, color, false);
  m.material = l.b.mat(color, true);
  return m;
}

/**
 * A convex outline (x, y points, counter-clockwise) pushed out along z: gables, pediments, barn ends.
 * Flat-shaded, so every face keeps a crisp edge.
 */
function prism(
  l: Lot,
  name: string,
  parent: TransformNode,
  pts: [number, number][],
  depth: number,
  color: string,
): Mesh {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const h = depth / 2;
  type V = [number, number, number];
  // Babylon's front faces wind so that cross(v1-v0, v2-v0) points away from the normal.
  const tri = (a: V, b: V, c: V, n: V): void => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    const flip = cr[0]! * n[0] + cr[1]! * n[1] + cr[2]! * n[2] > 0;
    const i = pos.length / 3;
    for (const v of flip ? [a, c, b] : [a, b, c]) {
      pos.push(...v);
      nor.push(...n);
      uv.push(v[0] + v[2], v[1]); // only so it merges with other meshes; untextured
    }
    idx.push(i, i + 1, i + 2);
  };
  for (const [z, nz] of [
    [h, 1],
    [-h, -1],
  ] as const) {
    const p0 = pts[0]!;
    for (let i = 1; i < pts.length - 1; i++) {
      const p1 = pts[i]!;
      const p2 = pts[i + 1]!;
      tri([p0[0], p0[1], z], [p1[0], p1[1], z], [p2[0], p2[1], z], [0, 0, nz]);
    }
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const c = pts[(i + 1) % pts.length]!;
    const dx = c[0] - a[0];
    const dy = c[1] - a[1];
    const len = Math.hypot(dx, dy);
    const n: V = [dy / len, -dx / len, 0];
    tri([a[0], a[1], -h], [c[0], c[1], -h], [c[0], c[1], h], n);
    tri([a[0], a[1], -h], [c[0], c[1], h], [a[0], a[1], h], n);
  }
  const mesh = new Mesh(`${l.lot.id}-${name}`, l.b.scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = nor;
  vd.uvs = uv;
  vd.indices = idx;
  vd.applyToMesh(mesh);
  l.b.finish(mesh, color, { parent });
  return mesh;
}

/** A roof slab lying along the segment (x0,y0)→(x1,y1) of an outline, sticking out `over` at each end. */
function slab(
  l: Lot,
  name: string,
  parent: TransformNode,
  a: [number, number],
  c: [number, number],
  depth: number,
  color: string,
  thick = 0.24,
  over = 0.25,
): Mesh {
  const dx = c[0] - a[0];
  const dy = c[1] - a[1];
  const len = Math.hypot(dx, dy);
  const m = box(l, name, parent, [len + over * 2, thick, depth], [0, 0, 0], color);
  const nx = -dy / len;
  const ny = dx / len;
  const s = ny < 0 ? -1 : 1; // offset toward the outside (up)
  m.position.set((a[0] + c[0]) / 2 + (s * nx * thick) / 2, (a[1] + c[1]) / 2 + (s * ny * thick) / 2, 0);
  m.rotation.z = Math.atan2(dy, dx);
  l.b.occlude(m);
  return m;
}

interface WindowOpts {
  frame?: string;
  bars?: 'cross' | 'grid' | 'none';
  shutter?: string;
  flower?: string;
  sill?: string;
  lintel?: string;
  lit?: boolean;
}

/** Window on the plane z = 0 of `parent`, facing +z. */
function windowAt(
  l: Lot,
  name: string,
  parent: TransformNode,
  x: number,
  y: number,
  w: number,
  h: number,
  o: WindowOpts = {},
): void {
  const frame = o.frame ?? WHITE;
  box(l, `${name}-frame`, parent, [w + 0.2, h + 0.2, 0.1], [x, y, 0.04], frame);
  const glass = box(l, `${name}-glass`, parent, [w, h, 0.1], [x, y, 0.07], GLASS, false);
  if (o.lit) glass.material = l.b.mat('#ffe8a8', true);
  const bars = o.bars ?? 'cross';
  if (bars !== 'none') {
    const cols = bars === 'grid' ? 3 : 2;
    const rows = bars === 'grid' ? Math.max(2, Math.round(h / 0.5)) : 2;
    for (let i = 1; i < cols; i++)
      box(l, `${name}-v${i}`, parent, [0.06, h, 0.12], [x - w / 2 + (w * i) / cols, y, 0.09], frame, false);
    for (let i = 1; i < rows; i++)
      box(l, `${name}-h${i}`, parent, [w, 0.06, 0.12], [x, y - h / 2 + (h * i) / rows, 0.09], frame, false);
  }
  if (o.shutter)
    for (const s of [-1, 1])
      box(l, `${name}-shutter${s}`, parent, [w * 0.4, h + 0.2, 0.07], [x + s * (w * 0.7 + 0.15), y, 0.05], o.shutter);
  if (o.sill) box(l, `${name}-sill`, parent, [w + 0.4, 0.12, 0.25], [x, y - h / 2 - 0.12, 0.12], o.sill);
  if (o.lintel) box(l, `${name}-lintel`, parent, [w + 0.5, 0.22, 0.16], [x, y + h / 2 + 0.2, 0.08], o.lintel);
  if (o.flower) {
    box(l, `${name}-flowerbox`, parent, [w + 0.1, 0.26, 0.34], [x, y - h / 2 - 0.25, 0.22], '#7f5539');
    const n = Math.max(3, Math.round(w / 0.28));
    for (let i = 0; i < n; i++) {
      const f = CreateSphere(`${l.lot.id}-${name}-fl${i}`, { diameter: 0.22, segments: 4 }, l.b.scene);
      l.b.finish(f, i % 2 ? '#52b788' : o.flower, { parent, cast: false });
      f.position.set(x - w / 2 + 0.1 + (i * (w - 0.2)) / (n - 1), y - h / 2 - 0.04, 0.22);
    }
  }
}

/** Run `fn` once for each side wall, on a node at that wall facing outward. */
function sides(l: Lot, fn: (wall: TransformNode, s: -1 | 1) => void, inset = 0): void {
  for (const s of [-1, 1] as const)
    fn(node(`${l.lot.id}-side${s}`, l, l.root, s * (l.W / 2 + inset), 0, 0, (s * Math.PI) / 2), s);
}

/** Panelled front door with a frame and brass knob, centered on the front. */
function door(l: Lot, color: string, frame: string, w = 1.4, h = 2.3): void {
  const f = l.front;
  box(l, 'door-frame', f, [w + 0.4, h + 0.3, 0.1], [0, (h + 0.3) / 2 + 0.25, 0.03], frame);
  box(l, 'door', f, [w, h, 0.14], [0, h / 2 + 0.25, 0.08], color);
  for (const [i, py] of [0.35, 0.62, 0.86].entries())
    box(l, `door-panel${i}`, f, [w * 0.7, h * 0.18, 0.04], [0, 0.25 + h * py, 0.16], shade(color, 0.18), false);
  const knob = CreateSphere(`${l.lot.id}-knob`, { diameter: 0.12, segments: 6 }, l.b.scene);
  l.b.finish(knob, '#e9c46a', { parent: f, cast: false });
  knob.position.set(w / 2 - 0.2, 0.25 + h * 0.48, 0.2);
}

function wallLantern(l: Lot, name: string, parent: TransformNode, x: number, y: number, z = 0.2): void {
  glow(l, `${name}-glass`, parent, [0.22, 0.32, 0.22], [x, y, z], '#fff1b8');
  box(l, `${name}-cap`, parent, [0.3, 0.08, 0.3], [x, y + 0.2, z], '#2b2d42', false);
  box(l, `${name}-arm`, parent, [0.06, 0.06, z], [x, y + 0.1, z / 2], '#2b2d42', false);
}

// ---------------------------------------------------------------- styles

/** Two-storey modern studio: white ground floor with a glass front, a dark cantilevered upper box, solar roof. */
function studio(l: Lot): { height: number; sign: SignSpot } {
  const { W, D, root, front } = l;
  const H1 = 3.2;
  const H2 = 2.9;
  box(l, 'plinth', root, [W + 0.3, 0.3, D + 0.3], [0, 0.15, 0], '#5c5f66');
  l.b.occlude(box(l, 'ground', root, [W, H1, D], [0, H1 / 2, 0], '#f1efe9'));
  const up = box(l, 'upper', root, [W + 0.4, H2, D + 1.2], [0, H1 + H2 / 2, 0.6], '#3a3f47');
  l.b.occlude(up);
  // Wood slats on both sides of the upper box.
  sides(
    l,
    (wall) => {
      for (let i = 0; i < 18; i++)
        box(l, `slat${i}`, wall, [0.12, H2 - 0.3, 0.08], [-3.6 + i * 0.36 - 0.6, H1 + H2 / 2, 0.04], '#b07d4f', false);
    },
    0.2,
  );
  // Parapet and roof kit: solar panels, an AC unit, an antenna.
  const top = H1 + H2;
  for (const s of [-1, 1]) {
    box(l, `parapet-x${s}`, root, [W + 0.5, 0.3, 0.16], [0, top + 0.15, 0.6 + (s * (D + 1.2)) / 2], '#2b2f36');
    box(l, `parapet-z${s}`, root, [0.16, 0.3, D + 1.2], [(s * (W + 0.4)) / 2, top + 0.15, 0.6], '#2b2f36');
  }
  for (let i = 0; i < 3; i++) {
    const p = box(l, `solar${i}`, root, [1.6, 0.08, 1.1], [-2.2 + i * 1.9, top + 0.5, -1], '#1f3b73');
    p.rotation.x = -0.45;
    for (let k = 1; k < 3; k++) {
      box(l, `solar${i}-l${k}`, p, [0.03, 0.02, 1.1], [-0.8 + (1.6 * k) / 3, 0.05, 0], '#6c8cc9', false);
    }
    box(l, `solar${i}-leg`, root, [0.1, 0.5, 0.1], [-2.2 + i * 1.9, top + 0.25, -1.4], '#888888', false);
  }
  box(l, 'ac', root, [1.1, 0.7, 0.9], [2.4, top + 0.35, 2.2], '#c9ccd1');
  cyl(l, 'ac-fan', root, 0.6, 0.05, [2.4, top + 0.72, 2.2], '#55585e');
  cyl(l, 'antenna', root, 0.06, 1.6, [-3.2, top + 0.8, 2.6], '#55585e', 6);
  glow(l, 'antenna-tip', root, [0.14, 0.14, 0.14], [-3.2, top + 1.65, 2.6], '#ff6b6b');

  // Ground floor: full-height glass with thin dark mullions; the door sits in the middle.
  const gf = front;
  const glass = box(l, 'storefront', gf, [W - 0.6, H1 - 0.6, 0.08], [0, H1 / 2 + 0.05, 0.04], GLASS, false);
  glass.material = l.b.mat('#bfe3f7');
  for (const x of [-3.7, -2.6, -1.1, 1.1, 2.6, 3.7])
    box(l, `mullion${x}`, gf, [0.1, H1 - 0.6, 0.14], [x, H1 / 2 + 0.05, 0.08], '#2b2f36', false);
  box(l, 'transom', gf, [W - 0.6, 0.1, 0.14], [0, 2.75, 0.08], '#2b2f36', false);
  box(l, 'door', gf, [1.8, 2.4, 0.1], [0, 1.4, 0.1], '#2b2f36');
  box(l, 'door-glass', gf, [1.5, 2.1, 0.12], [0, 1.4, 0.12], '#d7eef9', false);
  box(l, 'door-handle', gf, [0.06, 0.9, 0.08], [0.3, 1.4, 0.2], '#c0c4c9', false);
  // Downlights under the overhang.
  for (const x of [-2.6, 0, 2.6])
    glow(l, `downlight${x}`, root, [0.3, 0.04, 0.3], [x, H1 - 0.02, D / 2 + 0.8], '#fff4d1');
  // Upper floor: ribbon window above the sign.
  const uf = node(`${l.lot.id}-upper-front`, l, root, 0, 0, D / 2 + 1.2);
  box(l, 'ribbon', uf, [W - 0.6, 0.95, 0.08], [0, 5.45, 0.04], '#bfe3f7', false);
  for (let i = 0; i <= 5; i++)
    box(
      l,
      `ribbon-m${i}`,
      uf,
      [0.08, 0.95, 0.12],
      [-(W - 0.6) / 2 + (i * (W - 0.6)) / 5, 5.45, 0.06],
      '#1d2026',
      false,
    );
  // Side windows on the ground floor: tall slits.
  sides(l, (wall) => {
    for (const z of [-2, 0, 2]) windowAt(l, `slit${z}`, wall, z, 1.7, 0.5, 2.0, { frame: '#2b2f36', bars: 'none' });
  });
  // Long planters with grasses either side of the door.
  for (const s of [-1, 1]) {
    box(l, `planter${s}`, root, [2.2, 0.5, 0.7], [s * 2.7, 0.25, D / 2 + 1.6], '#4a4e56');
    solid(l, s * 2.7, D / 2 + 1.6, 1.1, 0.25, 0.35);
    for (let i = 0; i < 6; i++) {
      const g = box(
        l,
        `grass${s}-${i}`,
        root,
        [0.08, 0.6 + l.rand() * 0.3, 0.08],
        [s * 2.7 - 0.9 + i * 0.36, 0.75, D / 2 + 1.6],
        '#6a994e',
        false,
      );
      g.rotation.z = (l.rand() - 0.5) * 0.5;
    }
  }
  return { height: top + 0.3, sign: { y: 4.25, z: 1.21, bg: '#1d2026', fg: '#ffffff' } };
}

/** Brick townhouse office: two floors, stone corners, a cornice, a water tower and a striped awning. */
function brick(l: Lot): { height: number; sign: SignSpot } {
  const { W, D, root, front } = l;
  const H = 6.4;
  const brickCol = '#b5573f';
  const course = shade(brickCol, -0.14);
  const stone = '#e6dcc8';
  const accent = l.lot.color;
  box(l, 'base', root, [W + 0.3, 0.6, D + 0.3], [0, 0.3, 0], '#8d8a83');
  l.b.occlude(box(l, 'walls', root, [W, H, D], [0, H / 2, 0], brickCol));
  // Brick courses on the front and sides.
  for (let y = 0.9; y < H - 0.6; y += 0.42) {
    box(l, `course-f${y}`, front, [W - 0.1, 0.05, 0.03], [0, y, 0.015], course, false);
    for (const s of [-1, 1])
      box(l, `course-s${s}${y}`, root, [0.03, 0.05, D - 0.1], [(s * W) / 2 + s * 0.015, y, 0], course, false);
  }
  // Stone quoins up the corners.
  for (const cx of [-1, 1])
    for (const cz of [-1, 1])
      for (let i = 0; i < 9; i++) {
        const big = i % 2 === 0;
        box(
          l,
          `quoin${cx}${cz}${i}`,
          root,
          [big ? 0.6 : 0.4, 0.34, big ? 0.4 : 0.6],
          [(cx * W) / 2, 0.85 + i * 0.66, (cz * D) / 2],
          stone,
          false,
        );
      }
  // Cornice with dentils, and a band between the floors.
  box(l, 'cornice1', root, [W + 0.5, 0.25, D + 0.5], [0, H + 0.12, 0], stone);
  box(l, 'cornice2', root, [W + 0.8, 0.18, D + 0.8], [0, H + 0.33, 0], WHITE);
  for (let x = -W / 2 + 0.2; x <= W / 2 - 0.2; x += 0.4)
    box(l, `dentil${x}`, front, [0.18, 0.16, 0.16], [x, H - 0.08, 0.08], WHITE, false);
  box(l, 'floor-band', front, [W, 0.18, 0.12], [0, 3.0, 0.06], stone);
  // Ground floor: tall windows by the door; upper floor: three windows with flower boxes.
  for (const x of [-2.7, 2.7])
    windowAt(l, `gwin${x}`, front, x, 1.75, 1.3, 1.7, {
      frame: WHITE,
      bars: 'grid',
      lintel: stone,
      sill: stone,
      lit: true,
    });
  for (const x of [-2.7, 0, 2.7])
    windowAt(l, `uwin${x}`, front, x, 5.25, 1.1, 1.3, {
      frame: WHITE,
      bars: 'cross',
      lintel: stone,
      flower: x === 0 ? '#ffd166' : '#ef476f',
    });
  sides(l, (wall) => {
    for (const z of [-1.7, 1.7]) {
      windowAt(l, `sg${z}`, wall, z, 1.75, 1.1, 1.5, { bars: 'grid', lintel: stone, sill: stone });
      windowAt(l, `su${z}`, wall, z, 5.1, 1.1, 1.3, { bars: 'cross', lintel: stone, sill: stone });
    }
  });
  door(l, accent, WHITE, 1.4, 2.2);
  // Striped awning over the door.
  const aw = node(`${l.lot.id}-awning`, l, front, 0, 2.7, 0.55);
  aw.rotation.x = 0.35;
  for (let i = 0; i < 6; i++)
    box(l, `awning${i}`, aw, [0.42, 0.06, 1.15], [-1.05 + i * 0.42, 0, 0], i % 2 ? WHITE : accent);
  for (let i = 0; i < 6; i++)
    box(l, `awning-v${i}`, aw, [0.42, 0.25, 0.04], [-1.05 + i * 0.42, -0.12, 0.57], i % 2 ? WHITE : accent, false);
  wallLantern(l, 'lantern-l', front, -1.35, 2.1);
  wallLantern(l, 'lantern-r', front, 1.35, 2.1);
  // Rooftop water tower on legs, and chimney pots.
  const tx = 2;
  const tz = -1.3;
  for (const [lx, lz] of [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ] as const)
    box(l, `tower-leg${lx}${lz}`, root, [0.1, 1.1, 0.1], [tx + lx, H + 0.95, tz + lz], '#4a3b30', false);
  cyl(l, 'tank', root, 1.6, 1.4, [tx, H + 2.2, tz], '#8b5e3c', 14);
  for (const y of [1.8, 2.6]) cyl(l, `tank-hoop${y}`, root, 1.66, 0.06, [tx, H + y, tz], '#3b2f2a', 14);
  const cone = CreateCylinder(
    `${l.lot.id}-tank-roof`,
    { diameterTop: 0, diameterBottom: 1.8, height: 0.7, tessellation: 14 },
    l.b.scene,
  );
  l.b.finish(cone, '#5c4033', { parent: root });
  cone.position.set(tx, H + 3.25, tz);
  box(l, 'chimney', root, [1.2, 1.0, 0.6], [-2.4, H + 0.9, -1.6], brickCol);
  for (const x of [-2.7, -2.1]) cyl(l, `pot${x}`, root, 0.24, 0.4, [x, H + 1.6, -1.6], '#a0522d', 8);
  return { height: H + 0.4, sign: { y: 3.55, z: 0.1, bg: '#1f3d2b', fg: '#f2d17c', frame: '#c9a227' } };
}

/** Barn workshop: gambrel roof facing the street, board-and-batten siding, big sliding doors, a gear on the gable. */
function workshop(l: Lot): { height: number; sign: SignSpot } {
  const { W, D, root, front } = l;
  const H = 3.4;
  const body = '#b8473d';
  const trim = WHITE;
  box(l, 'base', root, [W + 0.3, 0.3, D + 0.3], [0, 0.15, 0], '#8d8a83');
  l.b.occlude(box(l, 'walls', root, [W, H, D], [0, H / 2, 0], body));
  // Gambrel outline across the front, pushed back through the whole house.
  const hw = W / 2;
  const outline: [number, number][] = [
    [-hw, H],
    [hw, H],
    [hw - 1.1, H + 1.7],
    [0, H + 2.5],
    [-(hw - 1.1), H + 1.7],
  ];
  l.b.occlude(prism(l, 'gable', root, outline, D, body));
  const roofCol = '#4a4e56';
  const pts: [number, number][] = [
    [-hw - 0.35, H - 0.3],
    [-(hw - 1.1), H + 1.7],
    [0, H + 2.5],
    [hw - 1.1, H + 1.7],
    [hw + 0.35, H - 0.3],
  ];
  for (let i = 0; i < 4; i++) slab(l, `roof${i}`, root, pts[i]!, pts[i + 1]!, D + 0.9, roofCol, 0.22, 0.12);
  box(l, 'ridge', root, [0.4, 0.2, D + 1], [0, H + 2.62, 0], shade(roofCol, -0.3));
  // Board and batten siding on the front and sides.
  for (let x = -hw + 0.25; x < hw; x += 0.5)
    box(l, `batten-f${x}`, front, [0.08, H - 0.2, 0.05], [x, H / 2 + 0.1, 0.025], shade(body, -0.12), false);
  sides(l, (wall) => {
    for (let z = -D / 2 + 0.3; z < D / 2; z += 0.5)
      box(l, `batten${z}`, wall, [0.08, H - 0.2, 0.05], [z, H / 2 + 0.1, 0.025], shade(body, -0.12), false);
    for (const z of [-1.6, 1.6])
      windowAt(l, `win${z}`, wall, z, 1.9, 1.6, 1.2, { frame: trim, bars: 'grid', sill: trim });
  });
  // White corner trim and the outline of the gable.
  for (const cx of [-1, 1])
    for (const cz of [-1, 1])
      box(l, `corner${cx}${cz}`, root, [0.2, H, 0.2], [(cx * W) / 2, H / 2, (cz * D) / 2], trim);
  // Big sliding barn doors with X braces (the middle is the way in).
  for (const s of [-1, 1]) {
    const dx = s * 0.85;
    box(l, `bdoor${s}`, front, [1.6, 2.7, 0.12], [dx, 1.5, 0.08], shade(body, -0.2));
    for (const [w, h, x, y] of [
      [1.6, 0.14, dx, 2.78],
      [1.6, 0.14, dx, 0.22],
      [0.14, 2.7, dx - s * 0.73, 1.5],
      [0.14, 2.7, dx + s * 0.73, 1.5],
    ] as const)
      box(l, `bdoor${s}-t${x}${y}`, front, [w, h, 0.05], [x, y, 0.16], trim, false);
    for (const r of [1, -1]) {
      const brace = box(l, `bdoor${s}-x${r}`, front, [0.12, 2.9, 0.04], [dx, 1.5, 0.16], trim, false);
      brace.rotation.z = r * 0.53;
    }
  }
  box(l, 'door-rail', front, [3.8, 0.12, 0.14], [0, 3.0, 0.1], '#2b2d42');
  for (const x of [-1.9, 1.9]) wallLantern(l, `lamp${x}`, front, x, 2.6);
  // A golden gear on the gable.
  const gear = node(`${l.lot.id}-gear`, l, front, 0, H + 1.6, 0.05);
  gear.scaling.setAll(0.75);
  cyl(l, 'gear-disc', gear, 0.9, 0.1, [0, 0, 0], '#e9c46a', 20).rotation.x = Math.PI / 2;
  cyl(l, 'gear-hub', gear, 0.32, 0.14, [0, 0, 0.03], '#b5892d', 12).rotation.x = Math.PI / 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const t = box(
      l,
      `gear-tooth${i}`,
      gear,
      [0.2, 0.2, 0.1],
      [Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0],
      '#e9c46a',
      false,
    );
    t.rotation.z = a;
  }
  // Weather vane on the ridge.
  cyl(l, 'vane-pole', root, 0.06, 1.1, [0, H + 3.15, -1.5], '#2b2d42', 6);
  box(l, 'vane-arrow', root, [0.06, 0.06, 1.0], [0, H + 3.5, -1.5], '#2b2d42', false);
  box(l, 'vane-tail', root, [0.04, 0.3, 0.25], [0, H + 3.5, -1.95], '#2b2d42', false);
  // Workshop clutter: a bench, lumber, a barrel.
  box(l, 'bench-top', root, [1.8, 0.12, 0.7], [-hw - 0.6, 0.9, 1.2], '#9c6b3f');
  for (const [x, z] of [
    [-0.8, -0.28],
    [0.8, -0.28],
    [-0.8, 0.28],
    [0.8, 0.28],
  ] as const)
    box(l, `bench-leg${x}${z}`, root, [0.1, 0.85, 0.1], [-hw - 0.6 + x, 0.42, 1.2 + z], '#6f4a2b', false);
  solid(l, -hw - 0.6, 1.2, 0.9, 0.5, 0.35);
  box(l, 'vise', root, [0.3, 0.25, 0.25], [-hw - 0.1, 1.08, 1.2], '#55585e', false);
  for (let i = 0; i < 4; i++)
    box(
      l,
      `plank${i}`,
      root,
      [0.2, 0.1, 2.4],
      [hw + 0.6 + (i % 2) * 0.22, 0.05 + Math.floor(i / 2) * 0.1, -1],
      '#d4a373',
      false,
    );
  cyl(l, 'barrel', root, 0.7, 0.9, [hw + 0.6, 0.45, 1.6], '#7f5539', 12);
  solid(l, hw + 0.6, 1.6, 0.35, 0.45, 0.35);
  return { height: H + 2.6, sign: { y: H + 0.3, z: 0.1, bg: '#6b4423', fg: '#fff3d6', frame: WHITE } };
}

/** Columned library: pale stone, a portico with a pediment, tall windows and a little dome. */
function library(l: Lot): { height: number; sign: SignSpot } {
  const { W, D, root, front } = l;
  const H = 4.6;
  const stoneCol = '#ebe4d3';
  const dark = shade(stoneCol, -0.12);
  const P = 2.1; // portico depth
  box(l, 'base', root, [W + 0.4, 0.4, D + 0.4], [0, 0.2, 0], '#bdb5a3');
  l.b.occlude(box(l, 'walls', root, [W, H, D], [0, H / 2, 0], stoneCol));
  // Wide steps under the portico.
  for (let i = 0; i < 3; i++)
    box(
      l,
      `step${i}`,
      root,
      [W + 0.6 - i * 0.4, 0.12, P + 0.9 - i * 0.35],
      [0, 0.06 + i * 0.12, D / 2 + (P + 0.9) / 2 - i * 0.175],
      '#d6cfbe',
      false,
    );
  // Four columns, each with a base and capital.
  for (const x of [-3.3, -1.25, 1.25, 3.3]) {
    const cz = D / 2 + P - 0.4;
    cyl(l, `col${x}`, root, 0.5, H - 0.4, [x, H / 2 + 0.15, cz], WHITE, 16);
    box(l, `col${x}-base`, root, [0.7, 0.2, 0.7], [x, 0.45, cz], stoneCol);
    box(l, `col${x}-cap`, root, [0.72, 0.22, 0.72], [x, H - 0.05, cz], stoneCol);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      box(
        l,
        `col${x}-flute${k}`,
        root,
        [0.05, H - 0.8, 0.05],
        [x + Math.cos(a) * 0.25, H / 2 + 0.15, cz + Math.sin(a) * 0.25],
        dark,
        false,
      );
    }
    const w = toWorld(l.lot, x, cz);
    l.b.cylinderCollider(w.x, w.z, H, 0.3);
  }
  // Entablature over the portico (the sign sits on it), then the pediment roof over everything.
  const eTop = H + 1.3;
  const ent = box(l, 'entablature', root, [W + 0.6, 1.3, D + P + 0.2], [0, H + 0.65, P / 2], stoneCol);
  l.b.occlude(ent);
  box(l, 'ent-band', root, [W + 0.7, 0.14, D + P + 0.3], [0, eTop - 0.07, P / 2], WHITE);
  const hw = W / 2 + 0.3;
  const ped = prism(
    l,
    'pediment',
    root,
    [
      [-hw, eTop],
      [hw, eTop],
      [0, eTop + 1.5],
    ],
    D + P + 0.2,
    stoneCol,
  );
  ped.position.z = P / 2;
  l.b.occlude(ped);
  const roofCol = '#b0603f';
  const pz = P / 2;
  for (const s of [-1, 1]) {
    const r = slab(
      l,
      `roof${s}`,
      root,
      s < 0 ? [-hw - 0.3, eTop - 0.15] : [0, eTop + 1.5],
      s < 0 ? [0, eTop + 1.5] : [hw + 0.3, eTop - 0.15],
      D + P + 0.5,
      roofCol,
      0.2,
      0.05,
    );
    r.position.z = pz;
  }
  // Tympanum: a darker inset triangle with an open book on it.
  const tym = prism(
    l,
    'tympanum',
    root,
    [
      [-hw + 0.7, eTop + 0.15],
      [hw - 0.7, eTop + 0.15],
      [0, eTop + 1.1],
    ],
    0.06,
    dark,
  );
  tym.position.z = D / 2 + P + 0.12;
  for (const s of [-1, 1]) {
    const page = box(l, `book${s}`, root, [0.45, 0.04, 0.32], [s * 0.21, eTop + 0.5, D / 2 + P + 0.2], WHITE, false);
    page.rotation.x = -Math.PI / 2;
    page.rotation.y = s * 0.25;
  }
  // Portico ceiling lamps.
  for (const x of [-2.3, 0, 2.3]) {
    glow(l, `pendant${x}`, root, [0.28, 0.28, 0.28], [x, H - 0.55, D / 2 + 1.1], '#fff1b8');
    box(l, `pendant${x}-cord`, root, [0.03, 0.55, 0.03], [x, H - 0.15, D / 2 + 1.1], '#2b2d42', false);
  }
  // Front: tall windows either side of a big double door.
  for (const x of [-2.6, 2.6])
    windowAt(l, `fwin${x}`, front, x, 2.3, 1.1, 2.4, {
      frame: WHITE,
      bars: 'grid',
      lintel: WHITE,
      sill: WHITE,
      lit: true,
    });
  door(l, '#5b3a29', WHITE, 1.8, 2.6);
  // Sides: tall arched windows.
  sides(l, (wall) => {
    for (const z of [-2, 0, 2]) {
      windowAt(l, `swin${z}`, wall, z, 2.1, 1.0, 2.2, { frame: WHITE, bars: 'grid', sill: WHITE });
      const arch = cyl(l, `arch${z}`, wall, 1.2, 0.1, [z, 3.2, 0.04], WHITE, 16);
      arch.rotation.x = Math.PI / 2;
      const ag = cyl(l, `arch-glass${z}`, wall, 1.0, 0.12, [z, 3.2, 0.06], GLASS, 16);
      ag.rotation.x = Math.PI / 2;
    }
  });
  // A small dome on a drum at the back.
  cyl(l, 'drum', root, 2.0, 1.0, [0, eTop + 1.2, -1.6], stoneCol, 12);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const w = box(
      l,
      `drum-win${k}`,
      root,
      [0.25, 0.5, 0.05],
      [Math.cos(a) * 1.0, eTop + 1.25, -1.6 + Math.sin(a) * 1.0],
      '#5b7a99',
      false,
    );
    w.rotation.y = -a + Math.PI / 2;
  }
  const dome = CreateSphere(`${l.lot.id}-dome`, { diameter: 2.1, segments: 12, slice: 0.5 }, l.b.scene);
  l.b.finish(dome, '#6fa39a', { parent: root });
  dome.position.set(0, eTop + 1.7, -1.6);
  cyl(l, 'finial', root, 0.1, 0.6, [0, eTop + 2.95, -1.6], '#e9c46a', 6);
  const ball = CreateSphere(`${l.lot.id}-finial-ball`, { diameter: 0.22, segments: 6 }, l.b.scene);
  l.b.finish(ball, '#e9c46a', { parent: root, cast: false });
  ball.position.set(0, eTop + 3.3, -1.6);
  // Globe lamps on posts by the steps.
  for (const s of [-1, 1]) {
    cyl(l, `lamp-post${s}`, root, 0.12, 1.4, [s * (W / 2 + 0.7), 0.7, D / 2 + P + 0.6], '#2b2d42', 8);
    solid(l, s * (W / 2 + 0.7), D / 2 + P + 0.6, 0.15, 0.8, 0.15);
    const g = CreateSphere(`${l.lot.id}-lamp-globe${s}`, { diameter: 0.45, segments: 8 }, l.b.scene);
    l.b.finish(g, '#fff1b8', { parent: root, cast: false });
    g.material = l.b.mat('#fff1b8', true);
    g.position.set(s * (W / 2 + 0.7), 1.55, D / 2 + P + 0.6);
  }
  return { height: eTop + 1.5, sign: { y: H + 0.65, z: P + 0.11, bg: '#3f4a5a', fg: '#fdf6e3', frame: WHITE } };
}

const STYLES: Record<Style, (l: Lot) => { height: number; sign: SignSpot }> = { studio, brick, workshop, library };

/** Builds one house on its lot and returns where its door trigger goes. */
/** A smashable bush in front of a house (house-local x, z). */
function yardBush(
  b: Builder,
  lot: HouseLot,
  x: number,
  z: number,
  height: number,
  yaw: number,
  model: string,
  parent: TransformNode,
): void {
  const w = toWorld(lot, x, z);
  b.smashable(
    'yard-bush',
    { x: w.x, z: w.z, radius: 0.6, height },
    () => b.model(model, `${lot.id}-bush-${x}`, { parent, x, z, height, yaw }),
    ['#52b788', '#40916c'],
  );
}

export function buildHouse(
  b: Builder,
  lot: HouseLot,
  index: number,
  bushModel: string,
): { door: { x: number; z: number } } {
  const { width: W, depth: D } = STREET.house;
  const root = new TransformNode(lot.id, b.scene);
  root.position.set(lot.x, 0, lot.z);
  root.rotation.y = lot.yaw;
  const l: Lot = {
    b,
    lot,
    root,
    front: new TransformNode(`${lot.id}-front`, b.scene),
    rand: rng(index * 7919 + 13),
    W,
    D,
  };
  l.front.parent = root;
  l.front.position.z = D / 2;

  const style = styleFor(lot, index);
  const { height, sign } = STYLES[style](l);
  b.boxCollider(lot.x, height / 2, lot.z, W / 2, height / 2, D / 2, lot.yaw);

  // Name sign, styled per house.
  const sz = D / 2 + sign.z;
  box(l, 'sign-back', root, [6.6, 1.3, 0.08], [0, sign.y, sz], sign.frame ?? '#fdfcf7');
  const s = signMesh(
    b,
    `${lot.id}-sign`,
    6.4,
    1.1,
    [
      { text: lot.title, size: 64, bold: true },
      { text: lot.subtitle, size: 30 },
    ],
    { bg: sign.bg, fg: sign.fg },
  );
  s.parent = root;
  s.position.set(0, sign.y, sz + 0.06);
  s.rotation.y = Math.PI; // planes face -z; turn to face out of the door side

  // Stepping-stone path to the sidewalk and bushes along the front.
  const front = D / 2;
  const toWalk = STREET.houseOffsetX - STREET.sidewalkHalfWidth - front;
  const pathFrom = style === 'library' ? front + 3.1 : style === 'studio' ? front + 2.1 : front + 1.0;
  for (let z = pathFrom; z < front + toWalk; z += 0.9)
    box(l, `path${z}`, root, [1.2, 0.04, 0.6], [(l.rand() - 0.5) * 0.2, 0.02, z], '#c9c2b4', false);
  if (style !== 'library') {
    box(l, 'step', root, [2.4, 0.25, 1], [0, 0.125, front + 0.5], '#a39e93', false);
    for (const bx of style === 'studio' ? [-4.6, 4.6] : [-1.8, 1.8, -4.4, 4.4])
      yardBush(b, lot, bx, front + 0.55, 0.9 + l.rand() * 0.3, l.rand() * 6.28, bushModel, root);
  } else {
    for (const bx of [-5, 5]) yardBush(b, lot, bx, front + 0.6, 1.1, l.rand() * 6.28, bushModel, root);
  }

  const marker = CreatePolyhedron(`${lot.id}-marker`, { type: 1, size: 0.18 }, b.scene);
  marker.material = b.mat('#ffd166', true);
  marker.isPickable = false;
  marker.parent = root;
  marker.position.set(0, 2.75, front + 0.9);
  b.spinners.push(marker);

  return { door: toWorld(lot, 0, front + 1.3) };
}
