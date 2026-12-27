import RAPIER from '@dimforge/rapier3d';

export { RAPIER };

/**
 * Rapier's WASM is its own file (vite-plugin-wasm), fetched and compiled when this module loads,
 * so there's nothing left to wait for. Kept so callers don't change.
 */
export function initPhysics(): Promise<void> {
  return Promise.resolve();
}
