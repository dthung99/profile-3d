import { describe, expect, it } from 'vitest';
import { WORLD_REWARDS } from '../../contracts/game.ts';
import { FAMILY_ORDER } from './families.ts';
import { ITEMS } from './items.ts';

describe('Badge economy', () => {
  it('world level rewards pay for everything sold in the shop', () => {
    const cost: Record<string, number> = {};
    for (const item of ITEMS) {
      if (item.found) continue; // relics and secrets: not sold
      for (const f of item.price.badges) cost[f] = (cost[f] ?? 0) + 1;
    }
    const paid: Record<string, number> = {};
    for (const levels of Object.values(WORLD_REWARDS))
      for (const level of levels) for (const r of level) paid[r.family] = (paid[r.family] ?? 0) + r.count;
    for (const f of FAMILY_ORDER) expect(paid[f] ?? 0, `${f} badges`).toBeGreaterThanOrEqual(cost[f] ?? 0);
  });
});
