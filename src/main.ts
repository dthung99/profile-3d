import './style.css';
import { startGame } from './engine/index.ts';
import { cityFeature, SPAWN } from './features/city/index.ts';
import { playerFeature } from './features/player/index.ts';
import { propsFeature } from './features/props/index.ts';
import { gearFeature } from './features/gear/index.ts';
import { godFeature } from './features/god/index.ts';
import { npcsFeature } from './features/npcs/index.ts';
import { creaturesFeature } from './features/creatures/index.ts';
import { fxFeature } from './features/fx/index.ts';
import { mobileFeature, playGate } from './features/mobile/index.ts';
import { feedbackFeature } from './features/feedback/index.ts';
import { audioFeature } from './features/audio/index.ts';
import { tutorialFeature } from './features/tutorial/index.ts';
import { achievementsFeature } from './features/achievements/index.ts';
import { analyticsFeature } from './features/analytics/index.ts';

// Remember every file loaded (default is 250), so the offline cache gets them all (see below).
performance.setResourceTimingBufferSize(2000);
const loading = document.querySelector<HTMLElement>('#loading');
const debug = new URLSearchParams(location.search).has('debug');
// Phones: "Tap to play" right away, while the city downloads (it hides the welcome screen once both are done).
const gate = playGate();

startGame({
  canvas: document.querySelector<HTMLCanvasElement>('#game')!,
  hud: debug ? document.querySelector<HTMLElement>('#status') : null,
  // Order matters: the city adds markers and zones that the others read.
  features: [
    cityFeature(),
    fxFeature,
    propsFeature,
    gearFeature,
    npcsFeature,
    creaturesFeature,
    godFeature,
    playerFeature({ spawn: SPAWN }),
    feedbackFeature,
    mobileFeature,
    audioFeature,
    tutorialFeature,
    achievementsFeature,
    analyticsFeature,
  ],
  onReady: () => {
    if (!gate) loading?.classList.add('done');
  },
})
  .then((ctx) => {
    gate?.(ctx);
    if (debug) Object.assign(window, { game: ctx }); // poke at it from the console
    // Offline cache for returning visitors (built site only: in dev it would serve stale files).
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      // Hand the worker everything this visit loaded, to cache (again when a new deploy's worker takes over).
      const handOver = (to: ServiceWorker | null | undefined) =>
        to?.postMessage({
          cache: [location.href.split('?')[0], ...performance.getEntriesByType('resource').map((e) => e.name)],
        });
      navigator.serviceWorker.addEventListener('controllerchange', () => handOver(navigator.serviceWorker.controller));
      navigator.serviceWorker
        .register('./sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => handOver(reg.active))
        .catch(() => undefined);
    }
  })
  .catch((err: unknown) => {
    console.error(err);
    const text = document.querySelector('#loading-text');
    if (text) text.textContent = 'Could not start the 3D view. Try a recent Chrome, Edge, Firefox or Safari.';
  });
