import type { Engine } from '@babylonjs/core/Engines/engine';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Dev only (the dev server, or ?debug): a small readout next to the hearts.
 * fps · ms per frame (CPU side) · draw calls · meshes drawn · render resolution (× = pixels per CSS pixel).
 * Red when the frame rate is low.
 */
export function perfMeter(engine: Engine, scene: Scene): void {
  const el = document.createElement('div');
  el.className = 'perf-meter';
  document.body.appendChild(el);
  const inst = new SceneInstrumentation(scene);
  inst.captureFrameTime = true;
  setInterval(() => {
    const fps = engine.getFps();
    const ms = inst.frameTimeCounter.lastSecAverage;
    const draws = inst.drawCallsCounter.current;
    const meshes = scene.getActiveMeshes().length;
    const ratio = 1 / engine.getHardwareScalingLevel();
    el.textContent =
      `${fps.toFixed(0)} fps · ${ms.toFixed(1)} ms · ${draws} draws · ${meshes} meshes · ` +
      `${engine.getRenderWidth()}×${engine.getRenderHeight()} @${ratio.toFixed(2).replace(/\.?0+$/, '')}×`;
    el.classList.toggle('slow', fps < 40);
    // Sit just right of the hearts (their width changes with max health).
    const hearts = document.querySelector('.hud-stats .heart')?.closest('.hud-stat')?.getBoundingClientRect();
    if (hearts?.width) {
      el.style.left = `${hearts.right + 8}px`;
      el.style.top = `${hearts.top + hearts.height / 2}px`;
    }
  }, 500);
}
