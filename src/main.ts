import './style.css';
import { startGame } from './engine/index.ts';
import { cityFeature, SPAWN } from './features/city/index.ts';
import { playerFeature } from './features/player/index.ts';
import { propsFeature } from './features/props/index.ts';

const loading = document.querySelector<HTMLElement>('#loading');

startGame({
  canvas: document.querySelector<HTMLCanvasElement>('#game')!,
  hud: new URLSearchParams(location.search).has('debug') ? document.querySelector<HTMLElement>('#status') : null,
  // Order matters: the city adds markers that props read.
  features: [cityFeature(), propsFeature, playerFeature({ spawn: SPAWN })],
  onReady: () => loading?.classList.add('done'),
}).catch((err: unknown) => {
  console.error(err);
  if (loading) loading.textContent = 'Could not start the 3D view. Try a recent Chrome, Edge, Firefox or Safari.';
});
