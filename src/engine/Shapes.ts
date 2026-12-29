import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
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
