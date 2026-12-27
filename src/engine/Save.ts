/** Bump when saved data changes shape: old saves are then ignored, not misread. */
const VERSION = 1;
const PREFIX = `portfolio-city.v${VERSION}.`;

/** Progress in localStorage (JSON per key). Works without storage (private mode): just forgets. */
export class Save {
  private readonly memory = new Map<string, string>();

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
    const raw = JSON.stringify(value);
    this.memory.set(PREFIX + key, raw);
    try {
      localStorage.setItem(PREFIX + key, raw);
    } catch {
      // storage full or blocked: keep it for this visit only
    }
  }

  /** Forget everything this game saved (all versions). */
  reset(): void {
    this.memory.clear();
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('portfolio-city.')) localStorage.removeItem(k);
    } catch {
      // nothing saved
    }
  }

  private read(key: string): string | null {
    try {
      return localStorage.getItem(key) ?? this.memory.get(key) ?? null;
    } catch {
      return this.memory.get(key) ?? null;
    }
  }
}
