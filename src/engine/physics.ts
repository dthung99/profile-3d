import RAPIER from '@dimforge/rapier3d-compat';

export { RAPIER };

let ready: Promise<void> | null = null;

/** Loads Rapier's WASM. Call once (client and server) before creating a Simulation. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}
