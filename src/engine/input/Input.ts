/**
 * Keyboard + mouse state. Codes are KeyboardEvent.code ("KeyW", "Space"...)
 * or "Mouse0" / "Mouse2" for buttons.
 * "Pressed" is latched until a fixed tick consumes it, so short taps are never missed.
 */
const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  /** When false, game keys keep their browser behavior (e.g. arrows scroll an open panel). */
  captureKeys = true;

  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (this.captureKeys && GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    target.addEventListener('pointerdown', (e) => {
      this.pressed.add(`Mouse${e.button}`);
      this.down.add(`Mouse${e.button}`);
    });
    window.addEventListener('pointerup', (e) => this.down.delete(`Mouse${e.button}`));
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Forget held and pressed keys (window blur, modal open/close). */
  clear(): void {
    this.down.clear();
    this.pressed.clear();
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }

  /** True once per press, for any of the given codes. */
  consumePressed(...codes: string[]): boolean {
    let hit = false;
    for (const c of codes) if (this.pressed.delete(c)) hit = true;
    return hit;
  }
}
