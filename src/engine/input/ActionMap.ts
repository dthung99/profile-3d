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

  /** The action's keys, plus its virtual code `@action` that on-screen controls hold. */
  codes(action: string): readonly string[] {
    if (this.modal && !action.startsWith('ui.')) return [];
    return [...(this.bindings.get(action) ?? []), `@${action}`];
  }

  /**
   * On-screen controls (touch): hold an action like a key. 1 = pressed, 0 = released,
   * in between = joystick strength. Pass latch false for a joystick (no double-tap run).
   */
  hold(action: string, value: number, latch = value >= 1): void {
    this.input.setVirtual(`@${action}`, value, latch);
  }

  /** 0..1 how strongly the action is held (keys are 0 or 1, a joystick anything between). */
  value(action: string): number {
    return this.input.value(...this.codes(action));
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

  /** -1..1 from two opposite actions (keys give -1, 0 or 1; a joystick anything between). */
  axis(negative: string, positive: string): number {
    return this.value(positive) - this.value(negative);
  }
}
