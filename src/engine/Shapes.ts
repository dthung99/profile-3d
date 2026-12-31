import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Low-poly models designed in Blender and exported as a list of primitives (scripts in the
 * Blender scenes "Creatures" and "WorldProps"). Each part:
 * [shape, color slot, 3x4 transform (rows: x, y, z with translation last), ...shape params].
 * Shapes: b box (1 m cube), i icosphere (0.5 m radius, subdivisions), s sphere (0.5 m, Blender
 * segments), c cone/cylinder (bottom radius, top radius, height, sides). Front is +z, up is +y.
 */
type M = readonly number[];
export type ShapePart<S extends string = string> =
  readonly ['b', S, M] | readonly ['i' | 's', S, M, number] | readonly ['c', S, M, number, number, number, number];

/** A free-form mesh: positions (x, y, z…) and triangle indices. */
export interface ShapeMesh {
  verts: readonly number[];
  idx: readonly number[];
}

/** Build one part, its transform baked in (not yet colored or given a material). */
export function buildPart(scene: Scene, part: ShapePart): Mesh {
  let m: Mesh;
  if (part[0] === 'b') m = CreateBox('b', { size: 1 }, scene);
  else if (part[0] === 'i') m = CreateIcoSphere('i', { radius: 0.5, subdivisions: part[3], flat: true }, scene);
  else if (part[0] === 's') m = CreateSphere('s', { diameter: 1, segments: part[3] > 6 ? 3 : 2 }, scene);
  else {
    const [, , , bottom, top, height, sides] = part as Extract<ShapePart, readonly ['c', ...unknown[]]>;
    m = CreateCylinder('c', { diameterBottom: bottom * 2, diameterTop: top * 2, height, tessellation: sides }, scene);
  }
  const t = part[2];
  // Rows of the Blender transform (column vectors) -> Babylon's row-vector matrix.
  m.bakeTransformIntoVertices(
    Matrix.FromValues(t[0]!, t[4]!, t[8]!, 0, t[1]!, t[5]!, t[9]!, 0, t[2]!, t[6]!, t[10]!, 0, t[3]!, t[7]!, t[11]!, 1),
  );
  return m;
}

/** A mesh from raw data, with normals and (empty) UVs so it merges with the primitives. */
export function shapeMesh(scene: Scene, name: string, shape: ShapeMesh): Mesh {
  const m = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = shape.verts as number[];
  data.indices = shape.idx as number[];
  const normals: number[] = [];
  VertexData.ComputeNormals(shape.verts, shape.idx, normals);
  data.normals = normals;
  data.uvs = new Array<number>((shape.verts.length / 3) * 2).fill(0);
  data.applyToMesh(m);
  return m;
}

/** A chunky low-poly heart about `size` m wide, facing +z (healing pickups, the fountain). */
export function heartMesh(scene: Scene, name: string, size = 0.5): Mesh {
  const parts = [-1, 1].map((sx) => {
    const lobe = CreateSphere('h', { diameter: 0.56, segments: 3 }, scene);
    lobe.position.set(sx * 0.2, 0.12, 0);
    return lobe;
  });
  const tip = CreateCylinder('h', { diameterTop: 0.94, diameterBottom: 0, height: 0.62, tessellation: 10 }, scene);
  tip.position.y = -0.2;
  const heart = Mesh.MergeMeshes([...parts, tip], true)!;
  heart.name = name;
  heart.scaling.set(size, size, size * 0.55);
  heart.bakeCurrentTransformIntoVertices();
  heart.convertToFlatShadedMesh();
  return heart;
}

/**
 * A model built from many primitives (a hat, a pair of boots, a pet): bake the parts that share a
 * parent and a material into one mesh, so it costs a few draw calls instead of dozens. Call it on
 * a freshly built model (still at the origin). Nodes in between (a wing's hinge) keep moving: their
 * parts merge under them.
 */
export function mergeParts<T extends TransformNode>(root: T): T {
  root.computeWorldMatrix(true);
  const groups = new Map<string, Mesh[]>();
  for (const m of root.getChildMeshes(false)) {
    if (!(m instanceof Mesh) || m.skeleton || !m.material || m.getChildren().length) continue;
    if (m.instances.length || !m.getTotalVertices()) continue;
    paintPlain(m, 'gear-plain');
    const key = `${m.parent?.uniqueId}:${m.material.uniqueId}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(m);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const parent = g[0]!.parent as TransformNode;
    const name = g[0]!.name;
    for (const m of g) m.computeWorldMatrix(true);
    let merged: Mesh | null;
    try {
      merged = Mesh.MergeMeshes(g, true, true);
    } catch {
      continue; // different vertex layouts: leave them separate
    }
    if (!merged) continue;
    merged.name = name;
    merged.isPickable = false;
    merged.setParent(parent); // keeps its place: the vertices are in world space
  }
  return root;
}

/** White, vertex-colored materials (by name and shine) for plain parts: see paintPlain. */
const plainMats = new WeakMap<Scene, Map<string, StandardMaterial>>();

/**
 * A plain flat-colored part (no glow, no texture, lit, one-sided): bake its color into its vertices
 * and give it a shared white vertex-colored material (`name`), so parts of every color can merge
 * into one mesh: one draw call. Returns whether it did.
 */
export function paintPlain(m: Mesh, name: string): boolean {
  const mat = m.material;
  if (!(mat instanceof StandardMaterial) || (m.useVertexColors && m.isVerticesDataPresent(VertexBuffer.ColorKind)))
    return false;
  if (mat.diffuseTexture || mat.emissiveTexture || mat.opacityTexture || mat.bumpTexture) return false;
  if (mat.alpha < 1 || mat.disableLighting || !mat.backFaceCulling) return false;
  if (mat.emissiveColor.r + mat.emissiveColor.g + mat.emissiveColor.b > 0) return false;
  const scene = m.getScene();
  let byKey = plainMats.get(scene);
  if (!byKey) plainMats.set(scene, (byKey = new Map()));
  const key = `${name}:${mat.specularColor.toHexString()}`;
  let plain = byKey.get(key);
  if (!plain) {
    plain = new StandardMaterial(name, scene);
    plain.diffuseColor = Color3.White();
    plain.specularColor = mat.specularColor.clone();
    byKey.set(key, plain);
  }
  const c = mat.diffuseColor;
  const n = m.getTotalVertices();
  const colors = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b, 1], i * 4);
  m.setVerticesData(VertexBuffer.ColorKind, colors);
  m.useVertexColors = true;
  m.hasVertexAlpha = false;
  m.material = plain;
  return true;
}
