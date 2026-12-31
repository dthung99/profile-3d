import type { ActionMap } from '../input/ActionMap.ts';
import type { Save } from '../Save.ts';
import type { Sfx } from '../Sfx.ts';
import type { Panel } from './Panel.ts';

/** A round button under the stats, optionally with a key (KeyboardEvent.code). */
export interface HudButton {
  id: string;
  icon: string;
  title: string;
  /** e.g. 'KeyI'. Shown as a small key cap on the button. */
  key?: string;
  /** Lower comes first. */
  order?: number;
  onClick(): void;
}

export type Setting =
  | { id: string; label: string; kind: 'toggle'; get(): boolean; set(on: boolean): void; order?: number }
  | { id: string; label: string; kind: 'button'; button: string; danger?: boolean; onClick(): void; order?: number };

/**
 * Game HUD in the top-left: stats (hearts, coins...) that features fill, round buttons
 * (bag, settings...) with keys, plus toasts, small popups and big banners.
 * A built-in ⚙️ settings panel lists the settings features register.
 */
export class Hud {
  readonly root: HTMLDivElement;
  private readonly stats: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly toasts: HTMLDivElement;
  private readonly buttons: HudButton[] = [];
  private readonly settings: Setting[] = [];
  private readonly actions: ActionMap;
  private readonly panel: Panel;
  private readonly sfx: Sfx;
  /** The button whose panel is open, so its key closes it again. */
  private panelOwner: string | null = null;

  constructor(actions: ActionMap, panel: Panel, save: Save, sfx: Sfx, parent: HTMLElement = document.body) {
    this.actions = actions;
    this.panel = panel;
    this.sfx = sfx;
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `<div class="hud-stats"></div><div class="hud-bar"></div>`;
    this.stats = this.root.querySelector('.hud-stats')!;
    this.bar = this.root.querySelector('.hud-bar')!;
    this.toasts = document.createElement('div');
    this.toasts.className = 'hud-toasts';
    parent.append(this.root, this.toasts);

    sfx.muted = save.get('settings.muted', false);
    this.setting({
      id: 'sound',
      label: '🔊 Sound',
      kind: 'toggle',
      order: 0,
      get: () => !sfx.muted,
      set: (on) => {
        sfx.muted = !on;
        save.set('settings.muted', !on);
      },
    });
    sfx.music = save.get('settings.music', true);
    this.setting({
      id: 'music',
      label: '🎵 Music',
      kind: 'toggle',
      order: 1,
      get: () => sfx.music,
      set: (on) => {
        sfx.music = on;
        save.set('settings.music', on);
      },
    });
    let armed = false;
    this.setting({
      id: 'reset',
      label: '♻️ Start over (coins, items, badges, intro)',
      kind: 'button',
      button: 'Reset progress',
      danger: true,
      order: 100,
      onClick: () => {
        const btn = document.querySelector<HTMLButtonElement>('[data-setting="reset"]');
        if (!armed) {
          armed = true;
          if (btn) btn.textContent = 'Sure? Click again';
          return;
        }
        save.reset();
        location.reload();
      },
    });
    this.button({ id: 'settings', icon: '⚙️', title: 'Settings', order: 100, onClick: () => this.openSettings() });
  }

  /** A row in the stats block; the caller fills it (innerHTML / textContent). */
  stat(id: string, order = 0): HTMLDivElement {
    const el = document.createElement('div');
    el.className = `hud-stat hud-${id}`;
    el.style.order = String(order);
    this.stats.appendChild(el);
    return el;
  }

  button(b: HudButton): HTMLButtonElement {
    this.buttons.push(b);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'hud-btn';
    el.title = b.key ? `${b.title} (${keyName(b.key)})` : b.title;
    el.style.order = String(b.order ?? 0);
    el.innerHTML = `<span class="hud-icon">${b.icon}</span>${b.key ? `<kbd>${keyName(b.key)}</kbd>` : ''}`;
    el.addEventListener('click', () => {
      el.blur(); // keys go back to the game
      this.press(b);
    });
    this.bar.appendChild(el);
    if (b.key) this.actions.bind({ [`ui.hud.${b.id}`]: [b.key] });
    return el;
  }

  setting(s: Setting): void {
    this.settings.push(s);
  }

  /** Small message that fades away (bottom center, above the prompt). */
  /**
   * A short message. They queue: at most 2 on screen (1 on a phone), the rest wait their turn,
   * the same text never shows twice at once, and an overlong queue drops its oldest.
   */
  toast(html: string, ms = 2200): void {
    if (this.shownToasts.includes(html) || this.queuedToasts.some((q) => q.html === html)) return;
    this.queuedToasts.push({ html, ms });
    if (this.queuedToasts.length > 4) this.queuedToasts.shift();
    this.nextToast();
  }

  private readonly shownToasts: string[] = [];
  private readonly queuedToasts: { html: string; ms: number }[] = [];

  private nextToast(): void {
    const max = window.matchMedia('(max-width: 700px), (max-height: 500px)').matches ? 1 : 2;
    while (this.shownToasts.length < max && this.queuedToasts.length) {
      const { html, ms } = this.queuedToasts.shift()!;
      const el = document.createElement('div');
      el.className = 'hud-toast';
      el.innerHTML = html;
      this.toasts.appendChild(el);
      this.shownToasts.push(html);
      this.sfx.play(...TOAST_SOUND);
      // A queue behind it: shorter turns, so nothing waits long.
      const stay = this.queuedToasts.length ? Math.min(ms, 1800) : ms;
      setTimeout(() => el.classList.add('out'), stay);
      setTimeout(() => {
        el.remove();
        this.shownToasts.splice(this.shownToasts.indexOf(html), 1);
        this.nextToast();
      }, stay + 400);
    }
  }

  /** A small closable card (top center). Returns a function that closes it. */
  popup(
    html: string,
    opts: { onClose?: () => void; className?: string; /** ms, then it closes itself */ autoClose?: number } = {},
  ): () => void {
    const el = document.createElement('div');
    el.className = `hud-popup ${opts.className ?? ''}`;
    el.innerHTML = `<button class="hud-popup-x" type="button" aria-label="Close">×</button>${html}`;
    let open = true;
    const close = () => {
      if (!open) return;
      open = false;
      el.classList.add('out');
      setTimeout(() => el.remove(), 250);
      opts.onClose?.();
    };
    el.querySelector('.hud-popup-x')!.addEventListener('click', close);
    if (opts.autoClose) {
      // A thin bar that runs down until it closes itself.
      const bar = document.createElement('i');
      bar.className = 'hud-popup-timer';
      bar.style.animationDuration = `${opts.autoClose}ms`;
      el.appendChild(bar);
      setTimeout(close, opts.autoClose);
    }
    document.body.appendChild(el);
    return close;
  }

  /** Big centered title ("YOU ARE DEAD"). Stays until the returned function is called. */
  banner(title: string, sub = '', className = ''): () => void {
    const el = document.createElement('div');
    el.className = `hud-banner ${className}`;
    el.innerHTML = `<div class="hud-banner-title">${title}</div>${sub ? `<div class="hud-banner-sub">${sub}</div>` : ''}`;
    document.body.appendChild(el);
    return () => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 400);
    };
  }

  /** Open a panel as this button's (its key toggles it). */
  openPanel(owner: string, content: Node, opts: { accent?: string; onClose?: () => void } = {}): void {
    this.panel.open(content, {
      ...opts,
      onClose: () => {
        if (this.panelOwner === owner) this.panelOwner = null;
        opts.onClose?.();
      },
    });
    this.panelOwner = owner;
  }

  /** Once per tick: button keys. */
  update(): void {
    for (const b of this.buttons) if (b.key && this.actions.pressed(`ui.hud.${b.id}`)) this.press(b);
  }

  private press(b: HudButton): void {
    if (this.panel.isOpen) {
      const owner = this.panelOwner;
      this.panel.close();
      if (owner === b.id) return;
    }
    b.onClick();
  }

  private openSettings(): void {
    const el = document.createElement('div');
    el.className = 'settings';
    el.innerHTML = '<h2>Settings</h2>';
    const list = document.createElement('div');
    list.className = 'settings-list';
    for (const s of [...this.settings].sort((a, b) => (a.order ?? 50) - (b.order ?? 50))) {
      const row = document.createElement('label');
      row.className = 'settings-row';
      row.innerHTML = `<span>${s.label}</span>`;
      if (s.kind === 'toggle') {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'toggle';
        input.checked = s.get();
        input.addEventListener('change', () => s.set(input.checked));
        row.appendChild(input);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `game-btn${s.danger ? ' danger' : ''}`;
        btn.dataset.setting = s.id;
        btn.textContent = s.button;
        btn.addEventListener('click', () => s.onClick());
        row.appendChild(btn);
      }
      list.appendChild(row);
    }
    el.appendChild(list);
    this.openPanel('settings', el, { accent: '#8d99ae' });
  }
}

/** A soft two-note pop when a toast appears. */
const TOAST_SOUND = [
  { wave: 'sine' as const, from: 880, dur: 0.08, vol: 0.05 },
  { wave: 'sine' as const, from: 1320, dur: 0.14, vol: 0.04, delay: 0.06 },
];

function keyName(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '');
}
