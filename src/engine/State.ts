/**
 * Shared values (State) and one-off messages (Bus) between features, so they never import each other.
 * The engine knows no keys: a contracts file adds them by augmenting GameState and GameEvents
 * (`declare module '../engine/State.ts' { interface GameState { coins: number } }`).
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface GameState {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface GameEvents {}

type Listener<T> = (value: T) => void;

/** Current values: one owner sets a key, anyone reads or watches it. */
export class State {
  private readonly values = new Map<string, unknown>();
  private readonly watchers = new Map<string, Set<Listener<never>>>();

  get<K extends keyof GameState & string>(key: K): GameState[K] | undefined {
    return this.values.get(key) as GameState[K] | undefined;
  }

  set<K extends keyof GameState & string>(key: K, value: GameState[K]): void {
    this.values.set(key, value);
    for (const fn of this.watchers.get(key) ?? []) (fn as Listener<GameState[K]>)(value);
  }

  /** Called now (if the key is set) and on every change. Returns an unsubscribe function. */
  watch<K extends keyof GameState & string>(key: K, fn: Listener<GameState[K]>): () => void {
    let set = this.watchers.get(key);
    if (!set) this.watchers.set(key, (set = new Set()));
    set.add(fn as Listener<never>);
    if (this.values.has(key)) fn(this.values.get(key) as GameState[K]);
    return () => set.delete(fn as Listener<never>);
  }
}

type Payload<E extends keyof GameEvents> = GameEvents[E] extends void ? [] : [GameEvents[E]];

/** Fire-and-forget messages ("the player died", "a crate broke here"). */
export class Bus {
  private readonly handlers = new Map<string, Set<Listener<never>>>();

  on<E extends keyof GameEvents & string>(event: E, fn: Listener<GameEvents[E]>): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(fn as Listener<never>);
    return () => set.delete(fn as Listener<never>);
  }

  emit<E extends keyof GameEvents & string>(event: E, ...payload: Payload<E>): void {
    for (const fn of this.handlers.get(event) ?? []) (fn as Listener<unknown>)(payload[0]);
  }
}
