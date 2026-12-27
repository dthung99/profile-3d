import type { Feature } from '../../engine/index.ts';
import { isInstalled, setupFullscreen } from './fullscreen.ts';
import { TouchControls } from './TouchControls.ts';

/** Phones and tablets: a finger is the main pointer (or ?touch to try it with a mouse). */
function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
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
      if (!isInstalled() && innerHeight > innerWidth) {
        ctx.hud.toast('📱 Turn your phone sideways for a bigger view', 4000);
      }
    };
    if (isTouchDevice()) enable();
    else window.addEventListener('touchstart', enable, { once: true, passive: true });
  },
};
