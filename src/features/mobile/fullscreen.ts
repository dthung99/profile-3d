import type { GameContext } from '../../engine/index.ts';

/** Older Safari (iPad) names the Fullscreen API with a webkit prefix. */
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type WebkitDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type LockableOrientation = ScreenOrientation & { lock?: (o: 'landscape') => Promise<void> };

const EXPAND =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const SHRINK =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

/** Opened from the home screen (installed): already full screen, no browser bars. */
export function isInstalled(): boolean {
  return (
    matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

const root = document.documentElement as WebkitElement;
const doc = document as WebkitDocument;

/** Can this browser put a page full screen? (Not iPhone Safari.) */
export function canFullscreen(): boolean {
  return !!(root.requestFullscreen || root.webkitRequestFullscreen);
}

/** Go full screen and, on phones, sideways. Call from a tap (browsers require it). */
export async function enterFullscreen(): Promise<void> {
  try {
    if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
    else root.webkitRequestFullscreen?.();
    // Phones: play sideways. Only allowed in fullscreen, and not everywhere.
    await (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape');
  } catch {
    /* not allowed here (desktop orientation lock, iframe…): fullscreen alone is fine */
  }
}

/** iPhone: how to get the game full screen anyway (Add to Home Screen). */
export function explainInstall(ctx: GameContext): void {
  ctx.hud.popup(
    `<b>Play full screen</b>
      <p>Tap <b>Share</b> <span class="share-icon">⬆︎</span> then <b>Add to Home Screen</b>.
      Open Folioville from your home screen: no browser bars, just the game.</p>`,
    { className: 'install-tip' },
  );
}

/**
 * ⛶ button (F): fullscreen on desktop, Android and iPad, and turn the phone sideways.
 * iPhone Safari can't do that for a page, so there it explains "Add to Home Screen",
 * which opens the game full screen like an app (see manifest.webmanifest).
 */
export function setupFullscreen(ctx: GameContext): void {
  if (isInstalled()) return; // nothing to do: no browser bars
  const supported = canFullscreen();
  const isFull = () => !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);

  const exit = () => {
    if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => {});
    else doc.webkitExitFullscreen?.();
  };
  const btn = ctx.hud.button({
    id: 'fullscreen',
    icon: EXPAND,
    title: 'Full screen',
    key: 'KeyF',
    order: 90,
    onClick: () => {
      if (isFull()) exit();
      else if (supported) void enterFullscreen();
      else explainInstall(ctx);
    },
  });
  const icon = btn.querySelector('.hud-icon');
  const sync = () => {
    if (icon) icon.innerHTML = isFull() ? SHRINK : EXPAND;
    btn.title = isFull() ? 'Exit full screen (F)' : 'Full screen (F)';
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
}
