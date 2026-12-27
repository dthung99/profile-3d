import type { ActionMap } from '../../engine/index.ts';

/** Joystick radius (px): the knob stops here; past RUN of it you run. */
const RADIUS = 56;
const DEAD = 0.15;
const RUN = 0.85;

/** On-screen buttons, bottom right: action, icon, label, size class. */
const BUTTONS = [
  { action: 'player.attack', icon: '👊', label: 'Hit', cls: 'tb-attack' },
  { action: 'player.jump', icon: '⤒', label: 'Jump', cls: 'tb-jump' },
  { action: 'player.dash', icon: '💨', label: 'Dash', cls: 'tb-dash' },
  { action: 'player.heavy', icon: '💥', label: 'Heavy', cls: 'tb-heavy' },
] as const;

const DIRS = ['player.forward', 'player.back', 'player.left', 'player.right'] as const;

/** Keep getting this finger's moves even when it slides off the element. */
function capture(el: HTMLElement, id: number): void {
  try {
    el.setPointerCapture(id);
  } catch {
    /* pointer already gone */
  }
}

/**
 * Phone controls: a floating joystick (touch anywhere on the left, drag; drag far = run)
 * and big buttons on the right. They hold actions like keys do (ActionMap.hold), so the
 * game doesn't know or care whether it's a keyboard or a thumb. Drag elsewhere to look around.
 */
export class TouchControls {
  readonly root: HTMLDivElement;
  private readonly actions: ActionMap;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private stickId: number | null = null;
  private cx = 0;
  private cy = 0;

  constructor(actions: ActionMap) {
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'touch-ui';
    this.root.innerHTML = `
      <div class="touch-zone"></div>
      <div class="touch-stick"><div class="touch-knob"></div></div>
      <div class="touch-buttons">${BUTTONS.map(
        (b) =>
          `<button type="button" class="tb ${b.cls}" data-action="${b.action}" aria-label="${b.label}"><span>${b.icon}</span><small>${b.label}</small></button>`,
      ).join('')}</div>`;
    document.body.appendChild(this.root);
    this.base = this.root.querySelector('.touch-stick')!;
    this.knob = this.root.querySelector('.touch-knob')!;
    this.stick(this.root.querySelector('.touch-zone')!);
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.tb')) this.button(b);
  }

  /** Let go of everything (a panel opened, the tab lost focus). */
  release(): void {
    this.stickId = null;
    this.setStick(0, 0);
    this.base.classList.remove('on');
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.tb.on')) {
      b.classList.remove('on');
      this.actions.hold(b.dataset.action!, 0);
    }
  }

  private stick(zone: HTMLElement): void {
    zone.addEventListener('pointerdown', (e) => {
      if (this.stickId !== null) return;
      e.preventDefault();
      capture(zone, e.pointerId);
      this.stickId = e.pointerId;
      this.cx = e.clientX;
      this.cy = e.clientY;
      this.base.style.left = `${this.cx}px`;
      this.base.style.top = `${this.cy}px`;
      this.base.classList.add('on');
      this.setStick(0, 0);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickId) return;
      this.setStick(e.clientX - this.cx, e.clientY - this.cy);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      this.setStick(0, 0);
      this.base.classList.remove('on');
      this.base.style.left = this.base.style.top = '';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private setStick(dx: number, dy: number): void {
    const len = Math.hypot(dx, dy);
    const k = len > RADIUS ? RADIUS / len : 1;
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const mag = Math.min(1, len / RADIUS);
    const on = mag > DEAD;
    const x = on ? (dx / (len || 1)) * mag : 0;
    const y = on ? (-dy / (len || 1)) * mag : 0; // screen up = forward
    const [f, b, l, r] = DIRS;
    this.actions.hold(f, Math.max(0, y), false);
    this.actions.hold(b, Math.max(0, -y), false);
    this.actions.hold(l, Math.max(0, -x), false);
    this.actions.hold(r, Math.max(0, x), false);
    const run = on && mag >= RUN;
    this.actions.hold('player.run', run ? 1 : 0, false);
    this.base.classList.toggle('run', run);
  }

  private button(b: HTMLButtonElement): void {
    const action = b.dataset.action!;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(b, e.pointerId);
      b.classList.add('on');
      this.actions.hold(action, 1);
    });
    const up = () => {
      if (!b.classList.contains('on')) return;
      b.classList.remove('on');
      this.actions.hold(action, 0);
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('lostpointercapture', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
