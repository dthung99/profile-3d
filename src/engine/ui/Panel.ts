import type { ActionMap } from '../input/ActionMap.ts';

/**
 * One modal HTML panel over the canvas (house details, about me...).
 * Features fill it with their own DOM; while open, gameplay input is paused.
 */
export class Panel {
  private readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly panel: HTMLElement;
  private readonly actions: ActionMap;
  private onClose: (() => void) | null = null;

  constructor(actions: ActionMap, parent: HTMLElement = document.body) {
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'panel-backdrop';
    this.root.hidden = true;
    this.root.innerHTML = `
      <section class="panel" role="dialog" aria-modal="true" tabindex="-1">
        <button class="panel-close" type="button" aria-label="Close">×</button>
        <div class="panel-body"></div>
        <footer class="panel-hint"><kbd>Esc</kbd> or <kbd>Enter</kbd> to close</footer>
      </section>`;
    this.body = this.root.querySelector('.panel-body')!;
    this.panel = this.root.querySelector('.panel')!;
    this.root.querySelector('.panel-close')!.addEventListener('click', () => this.close());
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.close(); // click outside the panel
    });
    parent.appendChild(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** `accent` colors the header strip (e.g. the house color). */
  open(content: Node, opts: { accent?: string; onClose?: () => void } = {}): void {
    if (opts.accent) this.panel.style.setProperty('--panel-accent', opts.accent);
    else this.panel.style.removeProperty('--panel-accent');
    this.body.replaceChildren(content);
    this.body.scrollTop = 0;
    this.root.hidden = false;
    this.onClose = opts.onClose ?? null;
    this.actions.setModal(true);
    this.panel.focus?.();
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.body.replaceChildren();
    this.actions.setModal(false);
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }
}
