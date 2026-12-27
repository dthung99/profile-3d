import './style.css';
import { startGame } from './engine/index.ts';
import { cityFeature, SPAWN } from './features/city/index.ts';
import { playerFeature } from './features/player/index.ts';
import { propsFeature } from './features/props/index.ts';
import { gearFeature } from './features/gear/index.ts';
import { godFeature } from './features/god/index.ts';
import { npcsFeature } from './features/npcs/index.ts';
import { fxFeature } from './features/fx/index.ts';
import { mobileFeature } from './features/mobile/index.ts';

const loading = document.querySelector<HTMLElement>('#loading');
const debug = new URLSearchParams(location.search).has('debug');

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
    godFeature,
    playerFeature({ spawn: SPAWN }),
    mobileFeature,
  ],
  onReady: () => loading?.classList.add('done'),
})
  .then((ctx) => {
    if (debug) Object.assign(window, { game: ctx }); // poke at it from the console
  })
  .catch((err: unknown) => {
    console.error(err);
    if (loading) loading.textContent = 'Could not start the 3D view. Try a recent Chrome, Edge, Firefox or Safari.';
  });
