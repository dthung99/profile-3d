import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { GameContext, HitInfo, Hittable, Vec3 } from '../../engine/index.ts';
import '../../contracts/game.ts';
import type { RoomLogo } from './interiors.ts';

const SAVE_KEY = 'logos.broken';
const HP = 3;

/**
 * Floating tech logos as targets: smash one (once per game) for its badge and a few coins.
 * It shatters along with its stand. Graduation cap (xray mod): unbroken logos show through walls.
 */
export function breakableLogos(ctx: GameContext, logos: { id: string; logo: RoomLogo }[]): void {
  const broken = new Set(ctx.save.get<string[]>(SAVE_KEY, []));
  const alive: LogoTarget[] = [];
  for (const { id, logo } of logos) {
    if (broken.has(id)) {
      logo.smash(false);
      continue;
    }
    const t = new LogoTarget(id, logo, () => {
      broken.add(id);
      ctx.save.set(SAVE_KEY, [...broken]);
      ctx.sim.hits.remove(id);
      alive.splice(alive.indexOf(t), 1);
      setXray(t, false);
      const p = t.position();
      ctx.bus.emit('loot.drop', { x: p.x, y: 1, z: p.z, coins: 4 });
      ctx.bus.emit('badge.found', { id, name: logo.name });
    });
    alive.push(t);
    ctx.sim.hits.add(t);
  }
  ctx.state.set(
    'logos',
    logos.map(({ id, logo }) => ({ id, name: logo.name })),
  );

  const setXray = (t: LogoTarget, on: boolean) => {
    for (const m of t.meshes) m.renderingGroupId = on ? 1 : 0;
  };
  ctx.state.watch('loadout', (l) => {
    const on = (l.mods.xray ?? 0) > 0;
    for (const t of alive) setXray(t, on);
  });
  ctx.onFrame((_a, dt) => {
    for (const t of alive) t.update(dt);
  });
}

class LogoTarget implements Hittable {
  readonly id: string;
  readonly radius = 0.6;
  /** Tall: the punch (at chest height) reaches logos floating up to ~3 m. */
  readonly halfHeight = 2.2;
  readonly meshes: AbstractMesh[];
  private readonly logo: RoomLogo;
  private readonly onBreak: () => void;
  private hp = HP;
  private shake = 0;
  private dead = false;

  constructor(id: string, logo: RoomLogo, onBreak: () => void) {
    this.id = id;
    this.logo = logo;
    this.onBreak = onBreak;
    this.meshes = logo.node.getChildMeshes(false);
  }

  position(): Vec3 {
    const p = this.logo.node.getAbsolutePosition();
    return { x: p.x, y: 1, z: p.z };
  }

  canBeHit(): boolean {
    return !this.dead;
  }

  onHit(hit: HitInfo): void {
    if (this.dead) return;
    this.hp -= hit.damage;
    this.shake = 0.3;
    if (this.hp > 0) return;
    this.dead = true;
    this.logo.node.scaling.setAll(1);
    this.logo.smash(true);
    this.onBreak();
  }

  update(dt: number): void {
    if (this.shake <= 0) return;
    this.shake = Math.max(0, this.shake - dt);
    const s = 1 + Math.sin(this.shake * 60) * this.shake * 0.6;
    this.logo.node.scaling.setAll(s);
  }
}
