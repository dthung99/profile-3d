/** Bump when saved data changes shape: old saves are then ignored, not misread. */
const VERSION = 1;
const PREFIX = `portfolio-city.v${VERSION}.`;

/**
 * Progress in localStorage (JSON per key). Works without storage (private mode): just forgets.
 * Writes are batched (storage writes are slow and come in bursts: twenty coins, a row of broken
 * crates): memory answers at once, storage catches up within FLUSH_MS, and when the tab closes.
 */
const FLUSH_MS = 400;

export class Save {
  private readonly memory = new Map<string, string>();
  private readonly pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | 0 = 0;

  /** After reset: the page is reloading, nothing more gets written. */
  private wiped = false;

  constructor() {
    if (typeof document === 'undefined') return; // tests
    const flush = () => this.flush();
    addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  get<T>(key: string, fallback: T): T {
    const raw = this.read(PREFIX + key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  set(key: string, value: unknown): void {
    if (this.wiped) return;
    const raw = JSON.stringify(value);
    this.memory.set(PREFIX + key, raw);
    this.pending.add(PREFIX + key);
    this.timer ||= setTimeout(() => this.flush(), FLUSH_MS);
  }

  /** Write what's waiting to storage now. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = 0;
    for (const k of this.pending) {
      try {
        localStorage.setItem(k, this.memory.get(k)!);
      } catch {
        // storage full or blocked: keep it for this visit only
      }
    }
    this.pending.clear();
  }

  /** Forget everything this game saved (all versions). */
  reset(): void {
    this.memory.clear();
    this.pending.clear();
    this.wiped = true;
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('portfolio-city.')) localStorage.removeItem(k);
    } catch {
      // nothing saved
    }
  }

  private read(key: string): string | null {
    const known = this.memory.get(key); // newest: storage may still be catching up
    if (known !== undefined) return known;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
}
