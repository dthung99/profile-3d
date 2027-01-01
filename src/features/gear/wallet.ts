import type { Save } from '../../engine/index.ts';
import type { Loadout, Mods, Slot } from '../../contracts/game.ts';
import { familyOf, FAMILIES, type Family } from './families.ts';
import { ITEM_BY_ID, RETIRED, STARTER_COINS, type ItemDef } from './items.ts';

export interface Badge {
  /** The logo it came from (unique per logo in the world). */
  id: string;
  /** Tech name, e.g. "Java". */
  name: string;
}

interface WalletData {
  coins: number;
  /** Badges you can spend. */
  badges: Badge[];
  /** Every badge ever found (the collection in the bag). */
  found: Badge[];
  /** Owned items and the badges paid for them (given back when sold). */
  owned: Record<string, { paid: Badge[] }>;
  equipped: Partial<Record<Slot, string>>;
  /** Reward badges paid so far (gives each a unique id). */
  rewarded?: number;
}

const KEY = 'wallet';

/** Coins, badges and items, saved between visits. All buying rules live here. */
export class Wallet {
  private data: WalletData;
  private readonly save: Save;
  private readonly listeners: ((coinsOnly: boolean) => void)[] = [];

  constructor(save: Save) {
    this.save = save;
    const fresh: WalletData = { coins: STARTER_COINS, badges: [], found: [], owned: {}, equipped: {} };
    this.data = { ...fresh, ...save.get<Partial<WalletData>>(KEY, {}) };
    // Items taken out of the game: give back the coins and badges paid for them.
    for (const [id, refund] of Object.entries(RETIRED)) {
      const owned = this.data.owned[id];
      if (!owned) continue;
      this.data.coins += refund.coins;
      this.data.badges.push(...owned.paid);
      delete this.data.owned[id];
    }
    // Drop items that no longer exist (renamed in an update).
    for (const id of Object.keys(this.data.owned)) if (!ITEM_BY_ID.has(id)) delete this.data.owned[id];
    for (const [slot, id] of Object.entries(this.data.equipped)) {
      if (!id || !this.data.owned[id]) delete this.data.equipped[slot as Slot];
      else {
        // An item moved to another slot in an update (coin magnet → trinket): wear it there.
        const now = ITEM_BY_ID.get(id)!.slot;
        if (now !== slot) {
          delete this.data.equipped[slot as Slot];
          this.data.equipped[now] ??= id;
        }
      }
    }
  }

  /** `coinsOnly`: just the coin count moved (no gear change), so listeners can skip heavy work. */
  onChange(fn: (coinsOnly: boolean) => void): void {
    this.listeners.push(fn);
  }

  get coins(): number {
    return this.data.coins;
  }

  get found(): readonly Badge[] {
    return this.data.found;
  }

  hasFound(id: string): boolean {
    return this.data.found.some((b) => b.id === id);
  }

  count(f: Family): number {
    return this.data.badges.filter((b) => familyOf(b.name) === f).length;
  }

  owns(id: string): boolean {
    return id in this.data.owned;
  }

  equippedIn(slot: Slot): ItemDef | null {
    const id = this.data.equipped[slot];
    return (id && ITEM_BY_ID.get(id)) || null;
  }

  isEquipped(item: ItemDef): boolean {
    return this.data.equipped[item.slot] === item.id;
  }

  /** Coins come in bursts (a magnet pulls in twenty at once): save at most every half second. */
  addCoins(n: number): void {
    this.data.coins += n;
    for (const fn of this.listeners) fn(true);
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = 0;
      this.save.set(KEY, this.data);
    }, 500);
  }

  private saveTimer: ReturnType<typeof setTimeout> | 0 = 0;

  /** Badges won (not from a logo): `count` of a family, once per reward id. */
  /** Reward badges (a guardian win): one family badge per entry, not tied to a logo. */
  addRewards(families: Family[]): void {
    for (const f of families) {
      const n = (this.data.rewarded = (this.data.rewarded ?? 0) + 1);
      this.data.badges.push({ id: `reward-${n}`, name: FAMILIES[f].techs[0]! });
    }
    this.changed();
  }

  addBadge(b: Badge): boolean {
    if (this.hasFound(b.id)) return false;
    this.data.found.push(b);
    this.data.badges.push(b);
    this.changed();
    return true;
  }

  /** Why you can't buy it, or null if you can. */
  whyNot(item: ItemDef): string | null {
    if (item.found) return 'Not for sale: find it somewhere in the world.';
    if (this.owns(item.id)) return 'You have it.';
    if (this.data.coins < item.price.coins) return `Need ${item.price.coins - this.data.coins} more coins.`;
    const need = new Map<Family, number>();
    for (const f of item.price.badges) need.set(f, (need.get(f) ?? 0) + 1);
    for (const [f, n] of need) {
      if (this.count(f) < n) return `Need ${n - this.count(f)} more ${FAMILIES[f].name} badge${n > 1 ? 's' : ''}.`;
    }
    return null;
  }

  buy(item: ItemDef): boolean {
    if (this.whyNot(item)) return false;
    this.data.coins -= item.price.coins;
    const paid: Badge[] = [];
    for (const f of item.price.badges) {
      const i = this.data.badges.findIndex((b) => familyOf(b.name) === f);
      paid.push(...this.data.badges.splice(i, 1));
    }
    this.data.owned[item.id] = { paid };
    this.data.equipped[item.slot] = item.id; // wear it right away
    this.changed();
    return true;
  }

  /** Found items (pet bug): free, equipped at once. */
  give(item: ItemDef): void {
    if (this.owns(item.id)) return;
    this.data.owned[item.id] = { paid: [] };
    this.data.equipped[item.slot] = item.id;
    this.changed();
  }

  /** Dev cheat (?all on localhost): own every item, plenty of coins. Equipment is left alone. */
  unlockAll(items: readonly ItemDef[]): void {
    for (const item of items) this.data.owned[item.id] ??= { paid: [] };
    this.data.coins = Math.max(this.data.coins, 9999);
    this.changed();
  }

  /** Badges come back, coins don't. */
  sell(item: ItemDef): boolean {
    const owned = this.data.owned[item.id];
    if (!owned || item.found) return false;
    this.data.badges.push(...owned.paid);
    delete this.data.owned[item.id];
    if (this.data.equipped[item.slot] === item.id) delete this.data.equipped[item.slot];
    this.changed();
    return true;
  }

  equip(item: ItemDef): void {
    if (!this.owns(item.id)) return;
    this.data.equipped[item.slot] = item.id;
    this.changed();
  }

  unequip(slot: Slot): void {
    delete this.data.equipped[slot];
    this.changed();
  }

  /** What the equipped items add up to. *Mul mods multiply, magnet takes the biggest, the rest add. */
  loadout(): Loadout {
    const mods: Mods = {};
    let weapon: Loadout['weapon'] = null;
    let outfit: string | null = null;
    for (const id of Object.values(this.data.equipped)) {
      const item = id ? ITEM_BY_ID.get(id) : undefined;
      if (!item) continue;
      if (item.outfit) outfit = item.outfit;
      for (const [k, v] of Object.entries(item.mods ?? {}) as [keyof Mods, number][]) {
        const cur = mods[k];
        mods[k] = k.endsWith('Mul') ? (cur ?? 1) * v : k === 'magnet' ? Math.max(cur ?? 0, v) : (cur ?? 0) + v;
      }
      if (item.swing)
        weapon = {
          id: item.id,
          move: item.swing.move,
          time: item.swing.time,
          range: item.swing.attack.range,
          onX: item.swing.onX,
        };
    }
    return { mods, weapon, outfit };
  }

  private changed(): void {
    this.save.set(KEY, this.data);
    for (const fn of this.listeners) fn(false);
  }
}
