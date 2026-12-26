import type { CameraRig } from '../CameraRig.ts';

const ICONS = {
  left: '<path d="M9 7H4V2M4.5 7A8 8 0 1 1 4 13"/>',
  right: '<path d="M15 7h5V2M19.5 7A8 8 0 1 0 20 13"/>',
  in: '<path d="M12 5v14M5 12h14"/>',
  out: '<path d="M5 12h14"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  reset: '<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/>',
};

function icon(name: keyof typeof ICONS): string {
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
}

/**
 * Camera controls in the top-right corner: drag the round pad to look around,
 * buttons to turn, tilt, zoom and reset. A compass needle points north (up the street).
 */
export class CameraPad {
  private readonly el: HTMLDivElement;
  private readonly needle: SVGElement;
  private readonly rig: CameraRig;

  constructor(rig: CameraRig, parent: HTMLElement = document.body) {
    this.rig = rig;
    this.el = document.createElement('div');
    this.el.className = 'camera-pad';
    this.el.innerHTML = `
      <div class="camera-pad-orbit" title="Drag to look around">
        <svg class="camera-pad-needle" viewBox="-50 -50 100 100">
          <circle r="46" class="ring"/>
          <path d="M0 -26 L8 0 L-8 0 Z" class="tip"/>
          <path d="M0 26 L8 0 L-8 0 Z" class="tail"/>
          <text y="-33" class="n">N</text>
        </svg>
        <span>drag</span>
      </div>
      <div class="camera-pad-buttons">
        <button data-act="left" title="Turn left">${icon('left')}</button>
        <button data-act="up" title="Look more from above">${icon('up')}</button>
        <button data-act="right" title="Turn right">${icon('right')}</button>
        <button data-act="out" title="Zoom out">${icon('out')}</button>
        <button data-act="down" title="Look more from the side">${icon('down')}</button>
        <button data-act="in" title="Zoom in">${icon('in')}</button>
      </div>
      <button class="camera-pad-reset" data-act="reset" title="Back to the standard view">${icon('reset')} Reset view</button>`;
    parent.appendChild(this.el);
    this.needle = this.el.querySelector('.camera-pad-needle')!;

    const acts: Record<string, () => void> = {
      left: () => rig.turn(Math.PI / 4),
      right: () => rig.turn(-Math.PI / 4),
      up: () => rig.tilt(-0.2),
      down: () => rig.tilt(0.2),
      in: () => rig.zoomBy(0.8),
      out: () => rig.zoomBy(1.25),
      reset: () => rig.reset(),
    };
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('button')) {
      b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep keyboard focus on the game
      b.addEventListener('click', () => acts[b.dataset.act ?? '']?.());
    }

    // Drag the pad to orbit (works with a left click and on touch screens).
    const orbit = this.el.querySelector<HTMLDivElement>('.camera-pad-orbit')!;
    let last: { x: number; y: number } | null = null;
    orbit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      orbit.setPointerCapture(e.pointerId);
      last = { x: e.clientX, y: e.clientY };
    });
    orbit.addEventListener('pointermove', (e) => {
      if (!last) return;
      rig.orbit((e.clientX - last.x) * 0.012, (e.clientY - last.y) * 0.008);
      last = { x: e.clientX, y: e.clientY };
    });
    const end = (): void => {
      last = null;
    };
    orbit.addEventListener('pointerup', end);
    orbit.addEventListener('pointercancel', end);
  }

  /** Turn the compass with the camera (call every frame). */
  update(): void {
    const deg = ((this.rig.camera.alpha + Math.PI / 2) * 180) / Math.PI;
    this.needle.style.transform = `rotate(${deg}deg)`;
  }
}
