import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { RAPIER, type GameContext, type Marker } from '../../engine/index.ts';

export const SHOPKEEPER_MODEL = 'kaykit-adventurers/Barbarian.glb';

const WOOD = '#a0673f';
const WOOD_DARK = '#7a4a2a';
const STRIPES = ['#e63946', '#fdfcf7'];

/**
 * An open-air market stall: counter, striped awning, goods, a sign and a shopkeeper.
 * Local +z = the customer side. Returns the shopkeeper's animations (to cheer on a sale).
 */
export function buildStall(ctx: GameContext, at: Marker): { cheer: () => void } {
  const scene = ctx.scene;
  const root = new TransformNode('stall', scene);
  root.position.set(at.position.x, 0, at.position.z);
  root.rotation.y = at.yaw;
  const mats = new Map<string, StandardMaterial>();
  const mat = (hex: string, glow = false) => {
    const key = hex + (glow ? '*' : '');
    let m = mats.get(key);
    if (!m) {
      m = new StandardMaterial(`stall-${key}`, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = Color3.Black();
      if (glow) m.emissiveColor = Color3.FromHexString(hex);
      mats.set(key, m);
    }
    return m;
  };
  const meshes: Mesh[] = [];
  const box = (w: number, h: number, d: number, hex: string, x: number, y: number, z: number, rx = 0) => {
    const m = CreateBox('stall-box', { width: w, height: h, depth: d }, scene);
    m.material = mat(hex);
    m.parent = root;
    m.position.set(x, y, z);
    m.rotation.x = rx;
    meshes.push(m);
    return m;
  };
  // Counter
  box(4.2, 1.0, 1.0, WOOD, 0, 0.5, 0.6);
  box(4.4, 0.1, 1.2, WOOD_DARK, 0, 1.05, 0.6);
  for (let i = 0; i < 6; i++) box(0.04, 0.9, 0.02, WOOD_DARK, -1.75 + i * 0.7, 0.5, 1.11);
  // Posts and back shelf
  for (const x of [-2.1, 2.1]) {
    box(0.16, 3.2, 0.16, WOOD_DARK, x, 1.6, 1.15);
    box(0.16, 3.6, 0.16, WOOD_DARK, x, 1.8, -1.2);
  }
  box(4.2, 0.08, 0.5, WOOD, 0, 1.7, -1.1);
  box(4.2, 0.08, 0.5, WOOD, 0, 2.35, -1.1);
  // Striped awning, sloping down to the front.
  const n = 8;
  for (let i = 0; i < n; i++) {
    const s = box(4.6 / n, 0.06, 2.9, STRIPES[i % 2]!, -2.3 + (i + 0.5) * (4.6 / n), 3.45, 0, -0.18);
    s.rotation.z = 0;
  }
  // Scalloped edge
  for (let i = 0; i < n; i++) {
    const c = CreateCylinder('stall-scallop', { diameter: 4.6 / n, height: 0.05, tessellation: 10, arc: 0.5 }, scene);
    c.material = mat(STRIPES[i % 2]!);
    c.parent = root;
    c.rotation.x = Math.PI / 2;
    c.rotation.y = Math.PI / 2;
    c.position.set(-2.3 + (i + 0.5) * (4.6 / n), 3.18, 1.45);
    meshes.push(c);
  }
  // Goods: shoes, hats, potions, a crate of gadgets.
  const goods: [string, number, number, number, number][] = [
    ['#e63946', -1.5, 1.2, 0.5, 0.28],
    ['#4d96ff', -0.95, 1.2, 0.65, 0.28],
    ['#7b2cbf', 1.3, 1.2, 0.55, 0.3],
    ['#43aa8b', 1.75, 1.2, 0.75, 0.24],
  ];
  for (const [hex, x, y, z, s] of goods) box(s, s * 0.6, s * 1.4, hex, x, y + s * 0.3, z);
  const hat = CreateCylinder(
    'stall-hat',
    { diameterTop: 0, diameterBottom: 0.36, height: 0.5, tessellation: 10 },
    scene,
  );
  hat.material = mat('#5a189a');
  hat.parent = root;
  hat.position.set(0.85, 1.35, 0.45);
  meshes.push(hat);
  for (const [hex, x] of [
    ['#80ffdb', -1.6],
    ['#ff70a6', -1.1],
    ['#ffd166', -0.6],
    ['#4cc9f0', 0.5],
    ['#c77dff', 1.0],
  ] as const) {
    const b = CreateSphere('stall-potion', { diameter: 0.2, segments: 6 }, scene);
    b.material = mat(hex, true);
    b.parent = root;
    b.position.set(x, 1.85, -1.05);
    meshes.push(b);
    const neck = box(0.06, 0.1, 0.06, '#fdfcf7', x, 2.0, -1.05);
    neck.isPickable = false;
  }
  for (let i = 0; i < 4; i++) box(0.3, 0.3, 0.3, i % 2 ? '#f4a261' : '#e9c46a', -1.4 + i * 0.9, 2.55, -1.1);
  // Lanterns
  for (const x of [-2.1, 2.1]) {
    const l = CreateSphere('stall-lantern', { diameter: 0.26, segments: 8 }, scene);
    l.material = mat('#ffd166', true);
    l.parent = root;
    l.position.set(x, 2.85, 1.35);
    meshes.push(l);
  }
  // Sign
  const tex = new DynamicTexture('stall-sign', { width: 512, height: 128 }, scene, true);
  const c2d = tex.getContext() as CanvasRenderingContext2D;
  c2d.fillStyle = '#2b2d42';
  c2d.fillRect(0, 0, 512, 128);
  c2d.fillStyle = '#ffd166';
  c2d.font = 'bold 64px system-ui, sans-serif';
  c2d.textAlign = 'center';
  c2d.textBaseline = 'middle';
  c2d.fillText('GADGET STALL', 256, 68);
  tex.update();
  const signMat = new StandardMaterial('stall-sign', scene);
  signMat.diffuseTexture = tex;
  signMat.emissiveColor = new Color3(0.5, 0.5, 0.5);
  signMat.specularColor = Color3.Black();
  for (const [z, ry] of [
    [1.52, Math.PI],
    [1.46, 0],
  ] as const) {
    const sign = CreatePlane('stall-sign', { width: 3, height: 0.75 }, scene);
    sign.material = signMat;
    sign.parent = root;
    sign.position.set(0, 3.75, z);
    sign.rotation.y = ry;
    meshes.push(sign);
  }
  // One draw call per color: merge the static parts by material.
  root.computeWorldMatrix(true);
  const byMat = new Map<unknown, Mesh[]>();
  for (const m of meshes) byMat.set(m.material, [...(byMat.get(m.material) ?? []), m]);
  for (const group of byMat.values()) {
    const m = group.length > 1 ? (Mesh.MergeMeshes(group, true, true) ?? group[0]!) : group[0]!;
    m.isPickable = false;
    m.receiveShadows = true;
    m.freezeWorldMatrix();
    ctx.castShadow(m);
  }
  // Collider: the counter and the back (you shop from the front).
  const yaw = at.yaw;
  const q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
  const world = (lx: number, lz: number) => ({
    x: at.position.x + lx * Math.cos(yaw) + lz * Math.sin(yaw),
    z: at.position.z - lx * Math.sin(yaw) + lz * Math.cos(yaw),
  });
  const counter = world(0, 0);
  ctx.sim.world.createCollider(
    RAPIER.ColliderDesc.cuboid(2.2, 0.55, 1.4).setTranslation(counter.x, 0.55, counter.z).setRotation(q),
  );

  // Shopkeeper behind the counter.
  const keeper = ctx.models.spawnSync(SHOPKEEPER_MODEL, 'shopkeeper', { parent: root, height: 1.9, clone: true });
  keeper.root.position.set(0, 0, -0.35);
  ctx.blobShadow(keeper.root, 0.75);
  const clips = new Map<string, AnimationGroup>();
  for (const g of keeper.animations) {
    g.stop();
    clips.set(g.name.replace(/^shopkeeper-/, ''), g);
  }
  for (const m of keeper.meshes) m.alwaysSelectAsActiveMesh = true;
  const idle = clips.get('Idle');
  idle?.start(true);
  return {
    cheer: () => {
      const cheer = clips.get('Cheer');
      if (!cheer) return;
      idle?.stop();
      cheer.start(false);
      cheer.onAnimationGroupEndObservable.addOnce(() => idle?.start(true));
    },
  };
}
