/**
 * The wings' energy as a thin bar at the bottom center, above the controls:
 * fades in while flying, fades out when full. Fixed on screen, so nothing moves or jitters.
 */
export class StaminaBar {
  private readonly el: HTMLDivElement;
  private readonly fill: HTMLSpanElement;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'stamina-bar';
    this.el.innerHTML = '<span></span>';
    this.fill = this.el.querySelector('span')!;
    document.body.appendChild(this.el);
  }

  /** 0..1 while flying, null when full or no wings. */
  set(v: number | null): void {
    this.el.classList.toggle('on', v !== null);
    if (v === null) return;
    this.fill.style.transform = `scaleX(${v})`;
    this.el.classList.toggle('low', v < 0.25);
  }
}
