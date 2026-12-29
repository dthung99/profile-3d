import { describe, expect, it } from 'vitest';
import { Save } from '../../engine/Save.ts';
import { ITEM_BY_ID, ITEMS, STARTER_COINS } from './items.ts';
import { Wallet } from './wallet.ts';

const item = (id: string) => ITEM_BY_ID.get(id)!;

describe('Wallet', () => {
  it('starts with enough coins for the first item', () => {
    const w = new Wallet(new Save());
    expect(w.coins).toBe(STARTER_COINS);
    expect(w.whyNot(item('rocket-sneakers'))).toBeNull();
  });

  it('buys, equips and turns items into mods', () => {
    const w = new Wallet(new Save());
    expect(w.buy(item('rocket-sneakers'))).toBe(true);
    expect(w.coins).toBe(STARTER_COINS - item('rocket-sneakers').price.coins);
    expect(w.loadout().mods.airJumps).toBe(1);
    expect(w.buy(item('rocket-sneakers'))).toBe(false);
  });

  it('refuses what it cannot afford', () => {
    const w = new Wallet(new Save());
    expect(w.whyNot(item('ai-drone'))).toMatch(/coins|badge/i);
    expect(w.buy(item('ai-drone'))).toBe(false);
  });

  it('every item has a unique id and a slot', () => {
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    for (const i of ITEMS) expect(i.slot).toBeTruthy();
  });
});
