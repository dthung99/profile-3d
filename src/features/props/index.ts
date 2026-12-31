import type { Feature } from '../../engine/index.ts';
import '../../contracts/game.ts';
import { Debris } from './Debris.ts';
import { Materials, PROP_DEFS } from './defs.ts';
import { Prop, PropShapes } from './Prop.ts';
import type { Tone } from '../../engine/index.ts';

/** Breaking sounds by material: wood splinters, pottery shatters, metal clangs. */
const BREAK: Record<'wood' | 'pot' | 'metal', Tone[]> = {
  wood: [
    { noise: true, band: 'bandpass', q: 1.2, from: 1400, to: 300, dur: 0.28, vol: 0.12 },
    { wave: 'triangle', from: 160, to: 70, dur: 0.18, vol: 0.08 },
    { noise: true, band: 'bandpass', q: 3, from: 2400, dur: 0.05, vol: 0.06, delay: 0.09 },
  ],
  pot: [
    { noise: true, band: 'highpass', from: 3500, to: 6000, dur: 0.3, vol: 0.09 },
    { wave: 'triangle', from: 1900, dur: 0.12, vol: 0.04, delay: 0.02 },
    { wave: 'triangle', from: 2500, dur: 0.1, vol: 0.03, delay: 0.07 },
    { wave: 'triangle', from: 3100, dur: 0.08, vol: 0.025, delay: 0.12 },
  ],
  metal: [
    { wave: 'triangle', from: 620, to: 560, dur: 0.4, vol: 0.06 },
    { wave: 'triangle', from: 930, to: 860, dur: 0.3, vol: 0.04 },
    { noise: true, band: 'bandpass', from: 2000, to: 800, dur: 0.15, vol: 0.07 },
  ],
};
const MATERIAL: Record<string, keyof typeof BREAK> = { vase: 'pot', mailbox: 'metal' };

export { PROP_DEFS, type BreakKind, type PropDef } from './defs.ts';

/**
 * Breakable things. Placement comes from `prop.<type>` markers (added by a layout
 * feature such as the city), so props never import the city.
 */
export const propsFeature: Feature = {
  name: 'props',
  setup(ctx) {
    const mats = new Materials(ctx.scene);
    const shapes = new PropShapes(ctx.scene, mats, (m) => {
      ctx.castShadow(m);
      m.receiveShadows = true;
    });
    const debris = new Debris(ctx.scene);
    const props: Prop[] = [];

    for (const [i, m] of ctx.markers.find('prop').entries()) {
      const type = m.tag.slice('prop.'.length);
      const def = PROP_DEFS[type];
      if (!def) {
        console.warn(`props: unknown prop type "${type}"`);
        continue;
      }
      const prop = new Prop(`prop-${type}-${i}`, def, m.position, m.yaw, ctx.sim.world, ctx.scene, shapes);
      ctx.sim.hits.add(prop);
      props.push(prop);
    }

    const propIds = new Set(props.map((p) => p.id));
    ctx.sim.addSystem((dt) => {
      for (const p of props) {
        // Don't come back on top of someone.
        p.step(dt, () => ctx.sim.hits.sphere(p.position(), p.radius + 0.2, propIds).length === 0);
        if (p.brokeBy) {
          const c = p.position();
          debris.spawn(c, p.def.debris.count, p.def.debris.size, p.def.debris.colors, p.brokeBy.dirX, p.brokeBy.dirZ);
          if (p.def.coins) ctx.bus.emit('loot.drop', { x: c.x, y: c.y, z: c.z, coins: p.def.coins });
          const type = p.id.split('-')[1] ?? '';
          ctx.sfx.playAt(c, ...BREAK[MATERIAL[type] ?? 'wood']);
          ctx.bus.emit('prop.broken', { type });
          p.brokeBy = null;
        }
      }
    });

    ctx.onFrame((_alpha, dt) => {
      for (const p of props) p.render();
      debris.update(dt);
      const broken = props.filter((p) => p.state !== 'intact').length;
      ctx.debug.set('props', `props ${props.length - broken}/${props.length}`);
    });
  },
};
