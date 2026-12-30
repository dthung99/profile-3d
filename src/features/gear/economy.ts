import { FAMILY_ORDER, type Family } from './families.ts';
import { ITEMS } from './items.ts';

/** Badges of each family the shop asks for, over everything it sells (relics excluded). */
export function shopNeeds(): Record<Family, number> {
  const cost = Object.fromEntries(FAMILY_ORDER.map((f) => [f, 0])) as Record<Family, number>;
  for (const item of ITEMS) {
    if (item.found) continue;
    for (const f of item.price.badges) cost[f]++;
  }
  return cost;
}

/** `count` random families, each weighted by its share of the shop's needs. */
export function rollFamilies(count: number, rand: () => number = Math.random): Family[] {
  const need = shopNeeds();
  const total = FAMILY_ORDER.reduce((n, f) => n + need[f], 0);
  const out: Family[] = [];
  for (let i = 0; i < count; i++) {
    let r = rand() * total;
    const f = FAMILY_ORDER.find((x) => (r -= need[x]) < 0) ?? FAMILY_ORDER[0]!;
    out.push(f);
  }
  return out;
}
