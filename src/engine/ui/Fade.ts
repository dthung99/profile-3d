import type { ActionMap } from '../input/ActionMap.ts';

const MS = 220;

/** Fade to black, run something (e.g. a teleport), fade back. Input is paused meanwhile. */
export class Fade {
  private readonly el: HTMLDivElement;
  private readonly actions: ActionMap;
  private busy = false;

  constructor(actions: ActionMap, parent: HTMLElement = document.body) {
    this.actions = actions;
    this.el = document.createElement('div');
    this.el.className = 'screen-fade';
    this.el.style.transitionDuration = `${MS}ms`;
    parent.appendChild(this.el);
  }

  get isBusy(): boolean {
    return this.busy;
  }

  async run(during: () => void): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.actions.setModal(true);
    this.el.classList.add('on');
    await wait(MS);
    during();
    await wait(60);
    this.el.classList.remove('on');
    await wait(MS);
    this.actions.setModal(false);
    this.busy = false;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
