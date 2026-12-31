import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { GameContext } from '../../engine/index.ts';

/** Side of one area, in meters. Big enough to keep draw calls low, small enough to skip far ones. */
export const AREA = 64;

/** The area cell a world position falls in. */
export function areaOf(x: number, z: number): string {
  return `${Math.floor(x / AREA)}:${Math.floor(z / AREA)}`;
}

interface Area {
  node: TransformNode;
  min: Vector3;
  max: Vector3;
}

/**
 * The town in areas: static scenery hangs under one node per area, and an area out of the camera's
 * reach (past its far plane, hidden by fog anyway) is switched off whole. Far parts of a big map
 * then cost nothing a frame: not drawn, not even checked. Turning an area off doesn't touch its
 * things' own on/off state (a broken fence stays broken).
 */
export class Areas {
  private readonly areas = new Map<string, Area>();

  private readonly ctx: GameContext;
  private readonly reach: number | undefined;
  private readonly tag: string;

  /**
   * `reach`: switch an area off past this many meters from the camera (default: the camera's far
   * plane). A short reach suits small details (props, traps, rooms) that fog would hide anyway.
   */
  constructor(ctx: GameContext, reach?: number, tag = 'area') {
    this.ctx = ctx;
    this.reach = reach;
    this.tag = tag;
    const cam = new Vector3();
    ctx.onFrame(() => {
      const camera = ctx.scene.activeCamera;
      if (!camera) return;
      cam.copyFrom(camera.globalPosition);
      const reach = this.reach ?? camera.maxZ;
      for (const a of this.areas.values()) {
        const dx = Math.max(a.min.x - cam.x, 0, cam.x - a.max.x);
        const dy = Math.max(a.min.y - cam.y, 0, cam.y - a.max.y);
        const dz = Math.max(a.min.z - cam.z, 0, cam.z - a.max.z);
        const on = dx * dx + dy * dy + dz * dz < reach * reach;
        if (a.node.isEnabled(false) !== on) a.node.setEnabled(on);
      }
    });
  }

  /** Put a static node (no parent, world matrix settled) into the area its middle falls in. */
  add(n: TransformNode): void {
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    const meshes = n.getChildMeshes(false);
    if ('getBoundingInfo' in n) meshes.push(n as AbstractMesh);
    n.computeWorldMatrix(true);
    for (const m of meshes) {
      m.computeWorldMatrix(true); // not placed yet before the first frame: bounds would sit at the origin
      const b = m.getBoundingInfo().boundingBox;
      min.minimizeInPlace(b.minimumWorld);
      max.maximizeInPlace(b.maximumWorld);
    }
    if (!isFinite(min.x) || !isFinite(max.x)) return; // nothing to see
    const key = areaOf((min.x + max.x) / 2, (min.z + max.z) / 2);
    let a = this.areas.get(key);
    if (!a) {
      const node = new TransformNode(`${this.tag}-${key}`, this.ctx.scene);
      node.freezeWorldMatrix(); // stays at the origin: children keep their world place
      a = { node, min: min.clone(), max: max.clone() };
      this.areas.set(key, a);
    }
    a.min.minimizeInPlace(min);
    a.max.maximizeInPlace(max);
    n.parent = a.node;
  }
}
