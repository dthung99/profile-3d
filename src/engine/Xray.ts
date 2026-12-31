import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { Material } from '@babylonjs/core/Materials/material';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';

/** How the see-through hole looks: its size around the player (m, wide enough to see a fight) and how much of the scenery stays. */
const HOLE = { radius: 3.5, keep: 0.2 };
/** Materials that always stay solid: enemies, their shots, pickups, effects, gear and shadows. */
const SOLID = /^(blob-shadow|coin|creature|loot|npc|chest|debris|fx|gear|glow|shield)/;

/**
 * Characters are skinned; their rigid parts (helmets, hats, held things) hang off the same model.
 * Walks up to the model's root and checks it once for a skinned mesh (cached per root).
 */
const characterRoots = new WeakMap<object, boolean>();
function partOfCharacter(mesh: AbstractMesh): boolean {
  if (mesh.skeleton) return true;
  let root: Node = mesh;
  while (root.parent) root = root.parent;
  let known = characterRoots.get(root);
  if (known === undefined) {
    known = root.getChildMeshes(false).some((m) => !!m.skeleton);
    characterRoots.set(root, known);
  }
  return known;
}

/** Where the hole is this frame (pixels from the bottom-left, like gl_FragCoord). */
const state = { x: 0, y: 0, radius: 0, cam: new Vector3(), dist: 0, feet: 0 };

/**
 * Scenery between the camera and the player turns see-through around the player: a dithered
 * (screen-door) hole, so it costs no transparency sorting. Only scenery gets the hole: characters
 * (skinned), enemies, their shots and pickups always stay solid, so you can see a fight.
 */
class XrayPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'Xray', 300, { XRAY_CUT: false });
    this._enable(true);
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void {
    defines['XRAY_CUT'] = !partOfCharacter(mesh);
  }

  override getClassName(): string {
    return 'XrayPlugin';
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'xrayHole', size: 3, type: 'vec3' },
        { name: 'xrayCam', size: 4, type: 'vec4' },
        { name: 'xrayFeet', size: 1, type: 'float' },
      ],
      fragment: `#ifdef XRAY_CUT
uniform vec3 xrayHole;
uniform vec4 xrayCam;
uniform float xrayFeet;
#endif`,
    };
  }

  override bindForSubMesh(ubo: UniformBuffer): void {
    ubo.updateFloat3('xrayHole', state.x, state.y, state.radius);
    ubo.updateFloat4('xrayCam', state.cam.x, state.cam.y, state.cam.z, state.dist);
    ubo.updateFloat('xrayFeet', state.feet);
  }

  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_MAIN_BEGIN: `#ifdef XRAY_CUT
if (xrayHole.z > 0.0 && vPositionW.y > xrayFeet && distance(vPositionW, xrayCam.xyz) < xrayCam.w) {
  float r = length(gl_FragCoord.xy - xrayHole.xy) / xrayHole.z;
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (n < (1.0 - ${HOLE.keep.toFixed(2)}) * (1.0 - smoothstep(0.55, 1.0, r))) discard;
}
#endif`,
    };
  }
}

/** Give every StandardMaterial made from now on the see-through hole (call before building). */
export function registerXray(): void {
  RegisterMaterialPlugin('Xray', (m) =>
    m instanceof StandardMaterial && !SOLID.test(m.name) ? new XrayPlugin(m) : null,
  );
}

const tmp = new Vector3();

/** Put the hole around `target` (the player's center) for this frame, or switch it off (null). */
export function updateXray(scene: Scene, camera: ArcRotateCamera, target: Vector3 | null, feetY: number): void {
  if (!target) {
    state.radius = 0;
    return;
  }
  const engine = scene.getEngine();
  const w = engine.getRenderWidth();
  const h = engine.getRenderHeight();
  Vector3.ProjectToRef(
    target,
    Matrix.IdentityReadOnly,
    scene.getTransformMatrix(),
    camera.viewport.toGlobal(w, h),
    tmp,
  );
  const dist = Vector3.Distance(camera.globalPosition, target);
  state.x = tmp.x;
  state.y = h - tmp.y;
  state.radius = (HOLE.radius * h) / (2 * Math.tan(camera.fov / 2) * Math.max(dist, 0.1));
  state.cam.copyFrom(camera.globalPosition);
  state.dist = dist - 0.7; // only what's in front of the player
  state.feet = feetY + 0.25; // never the floor you stand on
}
