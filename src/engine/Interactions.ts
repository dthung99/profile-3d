import type { ActorSlot } from './Actor.ts';
import type { ActionMap } from './input/ActionMap.ts';
import type { Vec3 } from './hits.ts';
import type { Save } from './Save.ts';
import type { Panel } from './ui/Panel.ts';

export interface Interactable {
  id: string;
  position: Vec3;
  /** How close (horizontal meters) the actor must be. */
  radius: number;
  /** Shown in the prompt: "Enter — {label}". */
  label: string;
  /** door = moves you somewhere; content = opens something to read (default). */
  kind?: 'door' | 'content';
  /** For doors: where it takes you and which way to look there (lets a free camera use the door). */
  to?: { x: number; z: number; yaw: number };
  onInteract(): void;
}

export const INTERACTION_BINDINGS = {
  'ui.interact': ['Enter', 'NumpadEnter'],
  'ui.close': ['Escape'],
} as const;

/**
 * "Walk up to something and press Enter." Features register spots (doors, signs);
 * the player feature fills the actor slot. Neither knows the other.
 */
export class Interactions {
  private readonly spots = new Map<string, Interactable>();
  private current: Interactable | null = null;
  private readonly prompt: HTMLDivElement;
  private readonly actions: ActionMap;
  private readonly panel: Panel;
  private readonly actor: ActorSlot;
  /** While true (e.g. a fade is running), nothing can be opened. */
  paused = false;
  /** While false (e.g. god view: nobody is walking), Enter does nothing and no prompt shows. */
  enabled = true;
  private readonly seen: Set<string>;
  private readonly save: Save | null;

  constructor(
    actions: ActionMap,
    panel: Panel,
    actor: ActorSlot,
    save: Save | null = null,
    parent: HTMLElement = document.body,
  ) {
    this.save = save;
    this.seen = new Set(save?.get<string[]>('seen', []) ?? []);
    this.actions = actions;
    this.panel = panel;
    this.actor = actor;
    actions.bind(INTERACTION_BINDINGS);
    this.prompt = document.createElement('div');
    this.prompt.className = 'interact-prompt';
    this.prompt.hidden = true;
    // Tap or click the prompt = press Enter (phones have no Enter key).
    this.prompt.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      actions.hold('ui.interact', 1);
      requestAnimationFrame(() => actions.hold('ui.interact', 0));
    });
    parent.appendChild(this.prompt);
  }

  add(spot: Interactable): void {
    this.spots.set(spot.id, spot);
  }

  remove(id: string): void {
    this.spots.delete(id);
  }

  all(): Interactable[] {
    return [...this.spots.values()];
  }

  /** Opened at least once (remembered between visits). */
  isSeen(id: string): boolean {
    return this.seen.has(id);
  }

  /** Use a spot as if Enter was pressed near it (e.g. clicked in god view). */
  use(spot: Interactable): void {
    if (this.paused) return;
    this.markSeen(spot.id);
    spot.onInteract();
  }

  private markSeen(id: string): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.save?.set('seen', [...this.seen]);
  }

  /** Nearest spot in range (or null). */
  nearest(): Interactable | null {
    if (!this.enabled) return null;
    const actor = this.actor.get();
    if (!actor) return null;
    const p = actor.position();
    let best: Interactable | null = null;
    let bestDist = Infinity;
    for (const s of this.spots.values()) {
      const d = Math.hypot(s.position.x - p.x, s.position.z - p.z);
      if (d <= s.radius && d < bestDist && Math.abs(s.position.y - p.y) < 3) {
        best = s;
        bestDist = d;
      }
    }
    return best;
  }

  /** Once per tick: open/close on key press, update the prompt. */
  update(): void {
    const interact = this.actions.pressed('ui.interact');
    const close = this.actions.pressed('ui.close');
    if (this.paused || !this.enabled) {
      this.show(null);
      return;
    }
    if (this.panel.isOpen) {
      if (interact || close) this.panel.close();
      this.show(null);
      return;
    }
    const spot = this.nearest();
    this.show(spot);
    if (spot && interact) {
      this.show(null);
      this.use(spot);
    }
  }

  private show(spot: Interactable | null): void {
    if (spot === this.current) return;
    this.current = spot;
    this.prompt.hidden = !spot;
    if (spot) this.prompt.innerHTML = `<kbd>Enter</kbd> ${escapeHtml(spot.label)}`;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
