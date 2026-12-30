import { describe, expect, it } from 'vitest';
import { WORLD_BADGES } from '../../contracts/game.ts';
import { rollFamilies, shopNeeds } from './economy.ts';
import { FAMILY_ORDER } from './families.ts';

describe('Badge economy', () => {
  it('guardian badges roll in the shop’s ratio', () => {
    const need = shopNeeds();
    const total = FAMILY_ORDER.reduce((n, f) => n + need[f], 0);
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const got = rollFamilies(20000, rand);
    for (const f of FAMILY_ORDER) {
      const share = got.filter((x) => x === f).length / got.length;
      expect(share, f).toBeCloseTo(need[f] / total, 1);
    }
  });

  it('the hard levels pay badges', () => {
    expect(WORLD_BADGES[1]).toBeGreaterThan(0);
    expect(WORLD_BADGES[2]).toBeGreaterThan(WORLD_BADGES[1]);
  });
});
