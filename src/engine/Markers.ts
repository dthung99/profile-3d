import type { Vec3 } from './hits.ts';

export interface Marker {
  /** What goes here, e.g. "prop.crate". Features agree on tags, not on imports. */
  tag: string;
  position: Vec3;
  /** Facing, radians (Babylon yaw: 0 = +z). */
  yaw: number;
}

/**
 * Named spots in the world. A layout feature (city) adds them; other features (props)
 * read them in setup, so they never import each other. Register layout features first.
 */
export class Markers {
  private readonly list: Marker[] = [];

  add(tag: string, position: Vec3, yaw = 0): void {
    this.list.push({ tag, position: { ...position }, yaw });
  }

  /** Markers whose tag equals `tag` or starts with `tag.` */
  find(tag: string): Marker[] {
    return this.list.filter((m) => m.tag === tag || m.tag.startsWith(`${tag}.`));
  }
}
