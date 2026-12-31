import '@babylonjs/loaders/glTF/glTFFileLoader';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_texture_transform';
// Models are meshopt-compressed (scripts/models/optimize.mjs): quantized and packed geometry + animations.
import '@babylonjs/loaders/glTF/2.0/Extensions/KHR_mesh_quantization';
import '@babylonjs/loaders/glTF/2.0/Extensions/EXT_meshopt_compression';
import { MeshoptCompression } from '@babylonjs/core/Meshes/Compression/meshoptCompression';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Skeleton } from '@babylonjs/core/Bones/skeleton';

// Babylon fetches the meshopt decoder from its CDN by default; use the bundled one instead
// (it looks for a global MeshoptDecoder after "loading" the script, so give it an empty one).
(globalThis as { MeshoptDecoder?: unknown }).MeshoptDecoder = MeshoptDecoder;
MeshoptCompression.Configuration.decoder.url = 'data:text/javascript,';

export interface SpawnOptions {
  parent?: TransformNode | null;
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  /** Uniform scale. Ignored when `height`, `width` or `depth` is given. */
  scale?: number;
  /** Scale so the model is this tall (meters). */
  height?: number;
  /** Scale so the model is this wide along x (meters). */
  width?: number;
  /** Scale so the model is this deep along z (meters). */
  depth?: number;
  /** Cast a shadow (default true). */
  shadow?: boolean;
  /** Real copies instead of GPU instances, e.g. to give a copy its own materials. Default false. */
  clone?: boolean;
}

export interface Spawned {
  /** Put this where you want the model; its origin is the model's bottom center. */
  root: TransformNode;
  meshes: AbstractMesh[];
  animations: AnimationGroup[];
}

interface Entry {
  container: AssetContainer;
  /** Size and bottom-center offset of the untouched model. */
  size: Vector3;
  center: Vector3;
}

/**
 * glTF model library: load once, spawn many copies (geometry is shared).
 * Materials become flat StandardMaterials so models light like the rest of the scene.
 */
export class Models {
  private readonly entries = new Map<string, Promise<Entry>>();
  private readonly mats = new Map<Material, StandardMaterial>();
  private readonly scene: Scene;
  private readonly base: string;
  private readonly castShadow: (m: AbstractMesh) => void;

  constructor(scene: Scene, castShadow: (m: AbstractMesh) => void, base = `${import.meta.env.BASE_URL}models/`) {
    this.scene = scene;
    this.castShadow = castShadow;
    this.base = base;
  }

  /** Start loading (paths relative to /models/, e.g. 'kaykit-city/bench.gltf'). */
  load(...paths: string[]): Promise<void> {
    return Promise.all(paths.map((p) => this.entry(p))).then(() => undefined);
  }

  /** Is this model loaded? (spawnSync needs it.) */
  has(path: string): boolean {
    return this.ready.has(path);
  }

  private readonly ready = new Map<string, Entry>();

  private entry(path: string): Promise<Entry> {
    let e = this.entries.get(path);
    if (!e) {
      e = LoadAssetContainerAsync(this.base + path, this.scene).then((container) => {
        for (const m of container.meshes) {
          if (m.material) m.material = this.flat(m.material);
          m.receiveShadows = true; // instances use their source's setting
        }
        shareSkeletons(container);
        // Measure once, at the origin.
        const probe = container.instantiateModelsToScene(undefined, false, { doNotInstantiate: true });
        const root = probe.rootNodes[0] as TransformNode;
        root.computeWorldMatrix(true);
        const { min, max } = root.getHierarchyBoundingVectors(true);
        probe.dispose();
        const entry: Entry = {
          container,
          size: max.subtract(min),
          center: new Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2),
        };
        this.ready.set(path, entry);
        return entry;
      });
      this.entries.set(path, e);
    }
    return e;
  }

  /** Natural size of a loaded model (meters). */
  size(path: string): Vector3 {
    const e = this.ready.get(path);
    if (!e) throw new Error(`Model not loaded: ${path}`);
    return e.size.clone();
  }

  async spawn(path: string, name: string, opts: SpawnOptions = {}): Promise<Spawned> {
    await this.entry(path);
    return this.spawnSync(path, name, opts);
  }

  /** Spawn a model that is already loaded (see load). */
  spawnSync(path: string, name: string, opts: SpawnOptions = {}): Spawned {
    const e = this.ready.get(path);
    if (!e) throw new Error(`Model not loaded: ${path}`);
    const inst = e.container.instantiateModelsToScene((n) => `${name}-${n}`, false, {
      doNotInstantiate: opts.clone ?? false,
    });
    const holder = new TransformNode(name, this.scene);
    const inner = new TransformNode(`${name}-inner`, this.scene);
    inner.parent = holder;
    let s = opts.scale ?? 1;
    if (opts.height) s = opts.height / e.size.y;
    else if (opts.width) s = opts.width / e.size.x;
    else if (opts.depth) s = opts.depth / e.size.z;
    // Width and depth both given: stretch to fit both (flat things like rugs).
    const sx = opts.width && opts.depth ? opts.width / e.size.x : s;
    const sz = opts.width && opts.depth ? opts.depth / e.size.z : s;
    inner.scaling.set(sx, s, sz);
    inner.position.set(-e.center.x * sx, -e.center.y * s, -e.center.z * sz);
    for (const r of inst.rootNodes) r.parent = inner;
    holder.parent = opts.parent ?? null;
    holder.position.set(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
    holder.rotation.y = opts.yaw ?? 0;
    if (opts.clone) mergeSkins(holder);
    const meshes = holder.getChildMeshes(false);
    for (const m of meshes) {
      m.isPickable = false;
      if (m instanceof Mesh) m.receiveShadows = true;
      if ((opts.shadow ?? true) && m.getTotalVertices() > 0) this.castShadow(m);
    }
    return { root: holder, meshes, animations: inst.animationGroups };
  }

  private flat(src: Material): StandardMaterial {
    let m = this.mats.get(src);
    if (m) return m;
    const pbr = src as Material & { albedoTexture?: BaseTexture | null; albedoColor?: Color3 };
    m = new StandardMaterial(`flat-${src.name}`, this.scene);
    m.specularColor = Color3.Black();
    if (pbr.albedoTexture) {
      m.diffuseTexture = pbr.albedoTexture;
      if (pbr.albedoTexture instanceof Texture) pbr.albedoTexture.updateSamplingMode(Texture.BILINEAR_SAMPLINGMODE);
    }
    m.diffuseColor = pbr.albedoColor?.clone() ?? Color3.White();
    m.backFaceCulling = src.backFaceCulling;
    this.mats.set(src, m);
    return m;
  }
}

/**
 * Characters come as several skinned parts (body, head, arms…), each with its own copy of the same
 * skeleton: every copy would be computed every frame. Give them all the first part's skeleton.
 * The copies differ only by a fixed offset (in their bind matrices), baked into each part's vertices.
 */
function shareSkeletons(container: AssetContainer): void {
  const groups = new Map<string, Mesh[]>();
  for (const m of container.meshes) {
    const k = m.skeleton;
    if (!(m instanceof Mesh) || !k || !k.bones.length) continue;
    const key = k.bones.map((b) => b.getTransformNode()?.uniqueId ?? -1).join(',');
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const drop = new Set<Skeleton>();
  for (const parts of groups.values()) {
    const main = parts[0]!.skeleton!;
    const inv0 = main.bones[0]!.getAbsoluteInverseBindMatrix().clone().invert();
    for (const m of parts.slice(1)) {
      const k = m.skeleton!;
      if (k === main || k.bones.length !== main.bones.length) continue;
      if ((m.geometry?.meshes.length ?? 0) > 1) continue; // shared geometry: can't bake for one
      // Offset D with: inverse bind (this part) = D × inverse bind (main), the same for every bone.
      const d = k.bones[0]!.getAbsoluteInverseBindMatrix().multiply(inv0);
      const fits = k.bones.every((b, i) => {
        const want = d.multiply(main.bones[i]!.getAbsoluteInverseBindMatrix()).m;
        const got = b.getAbsoluteInverseBindMatrix().m;
        return want.every((v, j) => Math.abs(v - got[j]!) < 1e-4);
      });
      if (!fits) continue;
      m.bakeTransformIntoVertices(d);
      m.skeleton = main;
      drop.add(k);
    }
  }
  for (const k of drop) {
    if (container.meshes.some((m) => m.skeleton === k)) continue;
    container.skeletons.splice(container.skeletons.indexOf(k), 1);
    k.dispose();
  }
}

/**
 * A character's skinned parts (head, body, arms, legs) share one skeleton, material and parent:
 * bake them into one mesh, one draw call instead of six (twice that with shadows). Only parts
 * with no offset of their own, so the vertices stay where they were.
 */
function mergeSkins(root: TransformNode): void {
  const groups = new Map<string, Mesh[]>();
  for (const m of root.getChildMeshes(false)) {
    if (!(m instanceof Mesh) || !m.skeleton || !m.material || m.getChildren().length || !m.getTotalVertices()) continue;
    const q = m.rotationQuaternion;
    const still =
      m.position.lengthSquared() < 1e-10 &&
      m.rotation.lengthSquared() < 1e-10 &&
      (!q || Math.abs(q.w) > 1 - 1e-6) &&
      Math.abs(m.scaling.x - 1) + Math.abs(m.scaling.y - 1) + Math.abs(m.scaling.z - 1) < 1e-6;
    if (!still) continue;
    const key = `${m.parent?.uniqueId}:${m.skeleton.uniqueId}:${m.material.uniqueId}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(m);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const first = g[0]!;
    let data: VertexData;
    try {
      const all = g.map((m) => VertexData.ExtractFromMesh(m, true, true));
      data = all[0]!.merge(all.slice(1), true);
    } catch {
      continue; // parts with different vertex layouts: leave them as they are
    }
    const merged = new Mesh(`${first.name}-skin`, first.getScene());
    data.applyToMesh(merged);
    merged.parent = first.parent;
    merged.skeleton = first.skeleton;
    merged.numBoneInfluencers = first.numBoneInfluencers;
    merged.material = first.material;
    for (const m of g) m.dispose(false, false);
  }
}
