import type { Feature, GameContext } from '../../engine/index.ts';
import { canFullscreen, enterFullscreen, explainInstall, isInstalled, setupFullscreen } from './fullscreen.ts';
import { TouchControls } from './TouchControls.ts';

/** Phones and tablets: a finger is the main pointer (or ?touch to try it with a mouse). */
function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
}

/**
 * Phones and tablets in the browser: "Tap to play" shows on the welcome screen at once, while the
 * city still downloads. That tap is what browsers need to allow full screen, so it also goes full
 * screen and sideways (iPhone can't: it explains Add to Home Screen instead, once).
 * Call at page load; it returns what to call when the game is ready (which hides the welcome screen
 * once the player has tapped). Returns null when there is no gate (desktop, installed app).
 */
export function playGate(): ((ctx: GameContext) => void) | null {
  const loading = document.querySelector<HTMLElement>('#loading');
  const card = loading?.querySelector('.ld-card');
  if (!loading || !card || !isTouchDevice() || isInstalled()) return null;
  loading.dataset.gate = '1'; // main.ts leaves the welcome screen up
  card.querySelector('.ld-tips')?.remove();
  const status = card.querySelector('.ld-status');
  const actions = document.createElement('div');
  actions.className = 'ld-actions';
  actions.innerHTML = `<button type="button" class="ld-play">▶ Tap to play</button>
    <button type="button" class="ld-skip">${canFullscreen() ? 'Play in the browser instead' : 'Play'}</button>`;
  status?.before(actions);

  let game: GameContext | null = null;
  let full: boolean | null = null; // the player's choice, once tapped
  const start = () => {
    if (!game || full === null) return;
    loading.classList.add('done');
    if (full && canFullscreen()) return;
    if (full && !game.save.get('installTip', false)) {
      game.save.set('installTip', true);
      explainInstall(game);
    } else if (innerHeight > innerWidth) game.hud.toast('📱 Turn your phone sideways for a bigger view', 4000);
  };
  const choose = (wantFull: boolean) => {
    full = wantFull;
    if (wantFull && canFullscreen()) void enterFullscreen();
    actions.remove();
    if (!game && status) status.textContent = 'Almost there…';
    start();
  };
  actions.querySelector('.ld-play')?.addEventListener('click', () => choose(true));
  actions.querySelector('.ld-skip')?.addEventListener('click', () => choose(false));
  return (ctx) => {
    game = ctx;
    if (full === null && status) status.textContent = 'Ready!';
    start();
  };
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
    } else window.addEventListener('touchstart', enable, { once: true, passive: true });
  },
};
