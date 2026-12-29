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
  /** On-screen controls (touch): code → strength 0..1. */
  private readonly virtual = new Map<string, number>();

  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (typing(e.target)) return; // a form field (feedback, search): the keys are text, not moves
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
    this.virtual.clear();
  }

  /**
   * Hold a virtual code from an on-screen control: 1 = a button, 0 = released,
   * in between = a joystick direction. `latch` counts going from released to held as a press.
   */
  setVirtual(code: string, value: number, latch = value >= 1): void {
    const was = this.virtual.get(code) ?? 0;
    if (value > 0) this.virtual.set(code, Math.min(1, value));
    else this.virtual.delete(code);
    if (latch && was <= 0 && value > 0) this.pressed.add(code);
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.down.has(c) || (this.virtual.get(c) ?? 0) >= 0.3);
  }

  /** 0..1: 1 for a held key, the joystick strength for a virtual code. */
  value(...codes: string[]): number {
    let v = 0;
    for (const c of codes) v = Math.max(v, this.down.has(c) ? 1 : (this.virtual.get(c) ?? 0));
    return v;
  }

  /** True once per press, for any of the given codes. */
  consumePressed(...codes: string[]): boolean {
    let hit = false;
    for (const c of codes) if (this.pressed.delete(c)) hit = true;
    return hit;
  }
}

/** True for text fields, where keys must type instead of playing. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(target.type)
  );
}
