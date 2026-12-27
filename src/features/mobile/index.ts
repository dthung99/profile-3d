import type { Feature, GameContext } from '../../engine/index.ts';
import { canFullscreen, enterFullscreen, explainInstall, isInstalled, setupFullscreen } from './fullscreen.ts';
import { TouchControls } from './TouchControls.ts';

/** Phones and tablets: a finger is the main pointer (or ?touch to try it with a mouse). */
function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
}

/**
 * Phones and tablets in the browser: when the city is ready, the welcome screen shows "Tap to play".
 * That tap is what browsers need to allow full screen, so it also goes full screen and sideways.
 * iPhone can't, so it explains Add to Home Screen instead (once).
 */
function playGate(ctx: GameContext): void {
  const loading = document.querySelector<HTMLElement>('#loading');
  const card = loading?.querySelector('.ld-card');
  if (!loading || !card) return;
  loading.dataset.gate = '1'; // main.ts leaves the welcome screen up
  let shown = false;
  ctx.onFrame(() => {
    if (shown) return;
    shown = true;
    card.querySelector('.ld-tips')?.remove();
    const status = card.querySelector('.ld-status');
    const actions = document.createElement('div');
    actions.className = 'ld-actions';
    actions.innerHTML = `<button type="button" class="ld-play">▶ Tap to play</button>
      <button type="button" class="ld-skip">${canFullscreen() ? 'Play in the browser instead' : 'Play'}</button>`;
    status?.replaceWith(actions);
    const start = (full: boolean) => {
      loading.classList.add('done');
      if (full && canFullscreen()) {
        void enterFullscreen();
        return;
      }
      if (full && !ctx.save.get('installTip', false)) {
        ctx.save.set('installTip', true);
        explainInstall(ctx);
      } else if (innerHeight > innerWidth) ctx.hud.toast('📱 Turn your phone sideways for a bigger view', 4000);
    };
    actions.querySelector('.ld-play')?.addEventListener('click', () => start(true));
    actions.querySelector('.ld-skip')?.addEventListener('click', () => start(false));
  });
}

/**
 * Mobile friendly: a fullscreen button for everyone, and on touch screens a joystick,
 * action buttons and a "turn your phone" hint. Laptops with a touch screen switch
 * to touch controls on the first touch.
 */
export const mobileFeature: Feature = {
  name: 'mobile',
  setup(ctx) {
    setupFullscreen(ctx);

    let controls: TouchControls | null = null;
    const enable = () => {
      if (controls) return;
      document.body.classList.add('touch');
      controls = new TouchControls(ctx.actions);
      // Hide while a panel is open (no walking then); let go of everything.
      let hidden = false;
      ctx.onFrame(() => {
        const hide = ctx.panel.isOpen;
        if (hide === hidden) return;
        hidden = hide;
        controls!.root.classList.toggle('hidden', hide);
        if (hide) controls!.release();
      });
      window.addEventListener('blur', () => controls?.release());
    };
    if (isTouchDevice()) {
      enable();
      if (!isInstalled()) playGate(ctx);
    } else window.addEventListener('touchstart', enable, { once: true, passive: true });
  },
};
