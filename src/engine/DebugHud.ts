/** Tiny text overlay. Any feature can show a value: debug.set('player', 'punch 2'). */
export class DebugHud {
  private readonly el: HTMLElement | null;
  private readonly values = new Map<string, string>();
  private last = '';

  constructor(el: HTMLElement | null) {
    this.el = el;
  }

  set(key: string, value: string): void {
    this.values.set(key, value);
  }

  render(): void {
    if (!this.el) return;
    const text = [...this.values.values()].join(' · ');
    if (text !== this.last) this.el.textContent = this.last = text;
  }
}
