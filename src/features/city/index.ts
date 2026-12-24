import type { Feature } from '../../engine/index.ts';
import { PROFILE, type Profile } from '../../content/profile.ts';
import { buildCity } from './build.ts';
import { createGlow, DoorRing } from './DoorRing.ts';
import { buildInterior, INDOOR_LIGHT, INDOOR_VIEW } from './interiors.ts';
import { Builder } from './kit.ts';
import { layoutCity, STREET, toWorld } from './layout.ts';
import { aboutPanel } from './panels.ts';

export { SPAWN } from './layout.ts';

/**
 * The portfolio street: one house per job + an Education & Certificates house,
 * a welcome sign, decor, and spots (markers) where props go. Each door leads to a
 * themed interior (built far away; the door teleports you) with exhibits to read.
 */
export function cityFeature(profile: Profile = PROFILE): Feature {
  return {
    name: 'city',
    setup(ctx) {
      const layout = layoutCity(profile);
      const city = buildCity(ctx, layout, profile);
      const glow = createGlow(ctx.scene);
      const rings = [
        new DoorRing('welcome', ctx.scene, glow, city.welcome.x, city.welcome.z),
        ...city.doors.map((d) => new DoorRing(d.lot.id, ctx.scene, glow, d.x, d.z)),
      ];

      ctx.interactions.add({
        id: 'welcome',
        position: { x: city.welcome.x, y: 0, z: city.welcome.z },
        radius: 2.2,
        label: `About ${profile.name}`,
        onInteract: () => ctx.panel.open(aboutPanel(profile), { accent: '#ef8354' }),
      });
      const kit = new Builder(ctx);
      const cam = ctx.camera.camera;
      // Camera and lights from outside, restored on the way out.
      let outsideAlpha = cam.alpha;
      let outsideView = ctx.camera.getView();
      let outsideLight = ctx.lighting.get();
      const go = (x: number, z: number, yaw: number, entering: boolean) =>
        void ctx.transition(() => {
          ctx.actor.get()?.teleport({ x, y: 1, z }, yaw);
          if (entering) {
            outsideAlpha = cam.alpha;
            outsideView = ctx.camera.getView();
            outsideLight = ctx.lighting.get();
            ctx.camera.setBehind(yaw);
            ctx.camera.setView(INDOOR_VIEW);
            ctx.lighting.set(INDOOR_LIGHT);
          } else {
            cam.alpha = outsideAlpha;
            ctx.camera.setView(outsideView);
            ctx.lighting.set(outsideLight);
          }
        });
      const interiors = city.doors.map(({ lot, x, z }, slot) => {
        const inside = buildInterior(kit, lot, slot, profile, glow);
        ctx.interactions.add({
          id: lot.id,
          position: { x, y: 0, z },
          radius: 2,
          label: `Go inside ${lot.title}`,
          onInteract: () => go(inside.entry.x, inside.entry.z, inside.entry.yaw, true),
        });
        ctx.interactions.add({
          id: `${lot.id}-exit`,
          position: { x: inside.exit.x, y: 0, z: inside.exit.z },
          radius: 1.3,
          label: 'Go outside',
          // Back out a few steps from the door, facing the street.
          onInteract: () => go(x + Math.sin(lot.yaw) * 2.2, z + Math.cos(lot.yaw) * 2.2, lot.yaw, false),
        });
        rings.push(new DoorRing(`${lot.id}-exit`, ctx.scene, glow, inside.exit.x, inside.exit.z, 0.8));
        for (const ex of inside.exhibits) {
          ctx.interactions.add({
            id: ex.id,
            position: { x: ex.x, y: 0, z: ex.z },
            radius: 1.6,
            label: ex.label,
            onInteract: () =>
              ex.action ? ex.action() : ex.content && ctx.panel.open(ex.content(), { accent: lot.color }),
          });
          rings.push(new DoorRing(ex.id, ctx.scene, glow, ex.x, ex.z, 0.7));
        }
        for (const p of inside.props) ctx.markers.add(p.tag, { x: p.x, y: 0, z: p.z }, p.yaw);
        return inside;
      });

      // Prop spots. The props feature decides what each tag looks like and how it breaks.
      const W = STREET.house.width;
      const D = STREET.house.depth;
      for (const lot of layout.houses) {
        const at = (lx: number, lz: number) => {
          const p = toWorld(lot, lx, lz);
          return { x: p.x, y: 0, z: p.z };
        };
        ctx.markers.add('prop.crate', at(W / 2 - 0.4, D / 2 + 1.2), lot.yaw);
        ctx.markers.add('prop.crate', at(W / 2 + 0.6, D / 2 + 0.9), lot.yaw + 0.4);
        ctx.markers.add('prop.barrel', at(-W / 2 + 0.3, D / 2 + 1.0), lot.yaw);
        ctx.markers.add('prop.vase', at(-1.3, D / 2 + 0.45), lot.yaw);
        ctx.markers.add('prop.vase', at(1.3, D / 2 + 0.45), lot.yaw);
        ctx.markers.add('prop.mailbox', at(-2.2, D / 2 + 3.4), lot.yaw);
        // Fence around the sides and back of the yard; the front stays open.
        const fx = W / 2 + 1; // side fence line
        const back = -(D / 2 + 1.5);
        const front = D / 2;
        /** Centers of evenly spaced fence segments (~1.44 m each) filling [from, to]. */
        const segments = (from: number, to: number) => {
          const n = Math.ceil((to - from) / 1.44);
          return Array.from({ length: n }, (_, i) => from + ((i + 0.5) * (to - from)) / n);
        };
        for (const z of segments(back, front)) {
          ctx.markers.add('prop.fence', at(-fx, z), lot.yaw + Math.PI / 2);
          ctx.markers.add('prop.fence', at(fx, z), lot.yaw + Math.PI / 2);
        }
        for (const x of segments(-fx, fx)) ctx.markers.add('prop.fence', at(x, back), lot.yaw);
      }
      // A few on the plaza so visitors find them right away.
      ctx.markers.add('prop.crate', { x: 3.2, y: 0, z: 0.5 }, 0.3);
      ctx.markers.add('prop.crate', { x: 4.2, y: 0, z: 1.2 }, -0.2);
      ctx.markers.add('prop.barrel', { x: 3.6, y: 0, z: -1 }, 0);
      ctx.markers.add('prop.bench', { x: -4.6, y: 0, z: -3 }, Math.PI / 2);
      for (let z = 8; z < layout.endZ; z += STREET.houseSpacingZ * 2) {
        ctx.markers.add('prop.bench', { x: STREET.sidewalkHalfWidth - 0.6, y: 0, z }, -Math.PI / 2);
      }

      let t = 0;
      ctx.onFrame((_alpha, dt) => {
        t += dt;
        const near = ctx.panel.isOpen ? null : ctx.interactions.nearest()?.id;
        for (const r of rings) r.update(t, dt, r.id === near);
        for (const room of interiors) room.update(cam.position, t);
        for (const m of city.spinners) {
          m.rotation.y = t * 1.5;
          m.position.y = 2.75 + Math.sin(t * 2.5) * 0.08;
        }
      });
      ctx.debug.set('city', `${layout.houses.length} houses`);
    },
  };
}
