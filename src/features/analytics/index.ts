import type { Feature } from '../../engine/index.ts';

/** GoatCounter site (https://dthung.goatcounter.com): free, no cookies, so no consent banner. */
const ENDPOINT = 'https://dthung.goatcounter.com/count';

interface GoatCounter {
  count?: (vars: { path: string; title?: string; event?: boolean }) => void;
}

/**
 * Visit stats: page views (GoatCounter's script), plus a few game moments counted once per
 * visit, so the dashboard shows how far people get. Built site only, never in dev.
 */
export const analyticsFeature: Feature = {
  name: 'analytics',
  setup(ctx) {
    if (!import.meta.env.PROD) return;
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://gc.zgo.at/count.js';
    s.dataset.goatcounter = ENDPOINT;
    document.head.appendChild(s);

    const sent = new Set<string>();
    const event = (path: string, title = path) => {
      if (sent.has(path)) return;
      sent.add(path);
      const gc = (window as { goatcounter?: GoatCounter }).goatcounter;
      if (gc?.count) gc.count({ path, title, event: true });
      else sent.delete(path); // script not there yet (or blocked): try again next time
    };

    // Houses and rooms opened (the city routes them by hash).
    const onRoute = () => {
      const h = location.hash.replace(/^#\/?/, '').split('/')[0];
      if (h) event(`house-${h}`, `Opened ${h}`);
    };
    addEventListener('hashchange', onRoute);
    ctx.state.watch('mode', (m) => {
      if (m === 'god') event('god-view', 'Used god view');
    });
    ctx.bus.on('creature.defeated', ({ world, kind }) => {
      if (kind === 'guardian') event(`guardian-${world}`, `Beat the ${world} guardian`);
    });
    ctx.bus.on('gear.grant', ({ id }) => event(`gear-${id}`, `Got ${id}`));
    document.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest('.hud-btn-mail')) event('guestbook', 'Opened the guestbook');
    });
    // Stayed a while.
    for (const min of [2, 10]) setTimeout(() => event(`stayed-${min}min`, `Stayed ${min} min`), min * 60_000);
  },
};
