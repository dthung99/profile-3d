import type { Feature } from '../../engine/index.ts';
import '../../contracts/game.ts';
import { Debris } from './Debris.ts';
import { Materials, PROP_DEFS } from './defs.ts';
import { Prop, PropShapes } from './Prop.ts';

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
