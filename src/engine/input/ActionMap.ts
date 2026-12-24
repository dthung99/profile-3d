import type { Input } from './Input.ts';

/** action name → device codes ("KeyW", "Space", "Mouse0"...). */
export type Bindings = Record<string, readonly string[]>;

/**
 * Gameplay reads actions, never keys. Each feature registers its own default bindings;
 * rebinding (settings menu) or new devices (gamepad, touch) only change this map.
 */
export class ActionMap {
  /** While modal (a panel is open), only `ui.*` actions respond. */
  private modal = false;
  private readonly input: Input;
  private readonly bindings = new Map<string, readonly string[]>();

  constructor(input: Input) {
    this.input = input;
  }

  /** Register default bindings. Existing (e.g. user-rebound) actions are kept. */
  bind(bindings: Bindings): void {
    for (const [action, codes] of Object.entries(bindings)) {
      if (!this.bindings.has(action)) this.bindings.set(action, codes);
    }
  }

  rebind(action: string, codes: readonly string[]): void {
    this.bindings.set(action, codes);
  }

  codes(action: string): readonly string[] {
    if (this.modal && !action.startsWith('ui.')) return [];
    return this.bindings.get(action) ?? [];
  }

  isModal(): boolean {
    return this.modal;
  }

  /** Modal mode: gameplay actions go quiet, browser keys work normally, held keys are dropped. */
  setModal(on: boolean): void {
    if (on === this.modal) return;
    this.modal = on;
    this.input.captureKeys = !on;
    this.input.clear();
  }

  isDown(action: string): boolean {
    return this.input.isDown(...this.codes(action));
  }

  /** True once per press. */
  pressed(action: string): boolean {
    return this.input.consumePressed(...this.codes(action));
  }

  /** -1, 0 or 1 from two opposite actions. */
  axis(negative: string, positive: string): number {
    return (this.isDown(positive) ? 1 : 0) - (this.isDown(negative) ? 1 : 0);
  }
}
