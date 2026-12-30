import type { Hud } from '../../engine/index.ts';
import type { Slot } from '../../contracts/game.ts';
import { chip, FAMILIES, FAMILY_ORDER, familyOf } from './families.ts';
import { ITEMS, SLOTS, type ItemDef } from './items.ts';
import type { Wallet } from './wallet.ts';

type Tab = 'shop' | 'bag' | 'badges';
type Filter = Slot | 'all';

/** Where each slot sits on the paper doll (3 × 3 grid, the character in the middle). */
const DOLL: Record<Slot, string> = {
  head: '1 / 2',
  back: '2 / 1',
  hand: '2 / 3',
  companion: '3 / 1',
  feet: '3 / 2',
  charm: '3 / 3',
  trinket: '1 / 3',
  outfit: '1 / 1',
};

/**
 * One inventory window for the shop and the bag (same size, same layout):
 * left = what you wear (paper doll) and your wallet, right = Shop / Bag / Badges.
 * Click a slot on the doll to see only that slot's items. Buying and selling need the stall.
 */
export class ShopUi {
  private readonly hud: Hud;
  private readonly wallet: Wallet;
  private readonly onResult: (ok: boolean, what: 'buy' | 'sell' | 'equip') => void;
  private el: HTMLElement | null = null;
  /** Opened at the stall (can buy and sell) or from the bag button. */
  private atStall = false;
  private tab: Tab = 'shop';
  private filter: Filter = 'all';
  private greeting = '';
  /** How many logos exist per family (for "3 / 5 found"). */
  totals: Record<string, number> = {};

  constructor(hud: Hud, wallet: Wallet, onResult: (ok: boolean, what: 'buy' | 'sell' | 'equip') => void) {
    this.hud = hud;
    this.wallet = wallet;
    this.onResult = onResult;
    wallet.onChange(() => this.render());
  }

  open(mode: 'shop' | 'bag', greeting = ''): void {
    this.atStall = mode === 'shop';
    this.greeting = greeting;
    this.tab = mode;
    this.filter = 'all';
    this.el = document.createElement('div');
    this.el.className = 'inv';
    this.render();
    this.hud.openPanel(mode, this.el, {
      accent: this.atStall ? '#f4a261' : '#8ecae6',
      onClose: () => (this.el = null),
    });
  }

  private render(): void {
    const el = this.el;
    if (!el) return;
    const scroll = el.querySelector('.inv-list')?.scrollTop ?? 0;
    el.replaceChildren(this.left(), this.right());
    const list = el.querySelector('.inv-list');
    if (list) list.scrollTop = scroll;
  }

  // ---- Left: paper doll + wallet ----
  private left(): HTMLElement {
    const w = this.wallet;
    const side = document.createElement('aside');
    side.className = 'inv-side';
    side.innerHTML = `<h2>${this.atStall ? '🛒 Gadget Stall' : '🎒 Inventory'}</h2><h4>Equipped</h4>`;
    const doll = document.createElement('div');
    doll.className = 'inv-doll';
    doll.innerHTML = '<div class="inv-figure" aria-hidden="true">🧍</div>';
    for (const s of SLOTS) {
      const item = w.equippedIn(s.slot);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `inv-slot${item ? ' full' : ''}${this.filter === s.slot ? ' on' : ''}`;
      const [row, col] = DOLL[s.slot].split(' / ');
      b.style.gridArea = `${row} / ${col}`;
      b.title = item ? `${item.name}: ${item.effect}` : `${s.name}: empty`;
      b.innerHTML = `<span class="inv-slot-icon">${item?.icon ?? s.icon}</span><small>${s.name}</small>`;
      b.addEventListener('click', () => {
        this.filter = this.filter === s.slot ? 'all' : s.slot;
        if (this.tab === 'badges') this.tab = 'bag';
        this.render();
      });
      doll.appendChild(b);
    }
    side.appendChild(doll);

    // Powers: what your gear does (outfits are looks only).
    const worn = SLOTS.map((s) => w.equippedIn(s.slot)).filter((i): i is ItemDef => !!i && !i.outfit);
    side.insertAdjacentHTML(
      'beforeend',
      `<h4>Powers</h4>
      <ul class="inv-powers">${
        worn.map((i) => `<li><span>${i.icon}</span><em>${i.effect}</em></li>`).join('') ||
        '<li class="muted">None yet: wear something!</li>'
      }</ul>
      <h4>Wallet</h4>
      <div class="inv-wallet">
        <span class="inv-coins"><i class="coin-icon"></i><b>${w.coins}</b></span>
        <span class="inv-chips">${FAMILY_ORDER.map((f) => `<span title="${FAMILIES[f].name} badges">${chip(f, w.count(f))}</span>`).join('')}</span>
      </div>`,
    );
    return side;
  }

  // ---- Right: tabs + list ----
  private right(): HTMLElement {
    const main = document.createElement('section');
    main.className = 'inv-main';
    const tabs: { id: Tab; label: string }[] = [
      { id: 'shop', label: '🛒 Shop' },
      { id: 'bag', label: `🎒 Bag <em>${ITEMS.filter((i) => this.wallet.owns(i.id)).length}</em>` },
      { id: 'badges', label: `🏅 Badges <em>${this.wallet.found.length}</em>` },
    ];
    main.innerHTML = `
      <nav class="inv-tabs" role="tablist">${tabs
        .map(
          (t) =>
            `<button type="button" role="tab" data-tab="${t.id}" class="${t.id === this.tab ? 'on' : ''}">${t.label}</button>`,
        )
        .join('')}</nav>`;
    for (const b of main.querySelectorAll<HTMLButtonElement>('.inv-tabs button')) {
      b.addEventListener('click', () => {
        this.tab = b.dataset.tab as Tab;
        this.greeting = '';
        this.render();
      });
    }
    if (this.greeting) {
      main.insertAdjacentHTML(
        'beforeend',
        `<p class="inv-greet"><span class="inv-greet-face">🧔</span><span>${this.greeting}</span></p>`,
      );
    }
    if (this.tab !== 'badges') main.appendChild(this.filters());
    const list = document.createElement('div');
    list.className = 'inv-list';
    if (this.tab === 'badges') this.badges(list);
    else this.items(list);
    main.appendChild(list);
    if (this.tab === 'shop' && !this.atStall) {
      main.insertAdjacentHTML(
        'beforeend',
        '<p class="inv-note">Window shopping: buy and sell at the <b>Gadget Stall</b> on the plaza.</p>',
      );
    }
    return main;
  }

  private filters(): HTMLElement {
    const nav = document.createElement('div');
    nav.className = 'inv-filters';
    const opts: { id: Filter; label: string }[] = [
      { id: 'all', label: 'All' },
      ...SLOTS.map((s) => ({ id: s.slot as Filter, label: `${s.icon} ${s.name}` })),
    ];
    for (const o of opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = o.id === this.filter ? 'on' : '';
      b.textContent = o.label;
      b.addEventListener('click', () => {
        this.filter = o.id;
        this.render();
      });
      nav.appendChild(b);
    }
    return nav;
  }

  private items(list: HTMLElement): void {
    const w = this.wallet;
    const items = ITEMS.filter(
      (i) => (this.filter === 'all' || i.slot === this.filter) && (this.tab === 'shop' ? true : w.owns(i.id)),
    );
    if (!items.length) {
      list.innerHTML =
        this.tab === 'bag'
          ? `<p class="inv-empty">🎒 Nothing here yet.<br><small>Break crates and beat skeletons for 🪙, then shop at the Gadget Stall.</small></p>`
          : '<p class="inv-empty">Nothing for this slot.</p>';
      return;
    }
    for (const item of items) list.appendChild(this.row(item));
  }

  private row(item: ItemDef): HTMLElement {
    const w = this.wallet;
    const owned = w.owns(item.id);
    const equipped = w.isEquipped(item);
    const secret = !!item.found && !owned;
    const why = w.whyNot(item);
    const r = document.createElement('div');
    r.className = `inv-item${owned ? ' owned' : ''}${equipped ? ' equipped' : ''}${secret ? ' secret' : ''}`;
    const price = item.found
      ? '<span class="inv-found">Found, not sold</span>'
      : `<span class="inv-price"><i class="coin-icon"></i>${item.price.coins}${item.price.badges.map((f) => chip(f)).join('')}</span>`;
    r.innerHTML = `
      <div class="inv-item-icon">${secret ? '❔' : item.icon}${equipped ? '<i class="inv-check">✔</i>' : ''}</div>
      <div class="inv-item-text">
        <b>${secret ? '???' : item.name}</b>
        <span>${secret ? 'Somewhere deep below the city…' : item.effect}</span>
        ${owned ? '' : price}
      </div>
      <div class="inv-item-actions"></div>`;
    const actions = r.querySelector('.inv-item-actions')!;
    const btn = (label: string, cls: string, fn: () => void, disabled = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `game-btn ${cls}`;
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener('click', fn);
      actions.appendChild(b);
    };
    if (!owned) {
      if (!item.found) {
        btn('Buy', 'buy', () => this.onResult(w.buy(item), 'buy'), !!why || !this.atStall);
        if (why && this.atStall) actions.insertAdjacentHTML('beforeend', `<small class="inv-why">${why}</small>`);
      }
      return r;
    }
    if (equipped) btn('Take off', 'ghost', () => (w.unequip(item.slot), this.onResult(true, 'equip')));
    else btn('Wear', 'equip', () => (w.equip(item), this.onResult(true, 'equip')));
    if (this.tab === 'shop' && this.atStall && !item.found) {
      btn('Sell', 'ghost', () => this.onResult(w.sell(item), 'sell'));
    }
    return r;
  }

  private badges(list: HTMLElement): void {
    list.classList.add('badges');
    list.insertAdjacentHTML(
      'beforeend',
      '<p class="inv-note">Smash the floating tech logos inside the houses: each one gives a badge to spend.</p>',
    );
    const found = this.wallet.found;
    for (const f of FAMILY_ORDER) {
      const fam = FAMILIES[f];
      const mine = found.filter((b) => familyOf(b.name) === f);
      const total = this.totals[f] ?? 0;
      const names = [...new Set(mine.map((b) => b.name))];
      const row = document.createElement('div');
      row.className = 'badge-row';
      row.style.setProperty('--c', fam.color);
      row.innerHTML = `
        <div class="badge-fam">${chip(f, this.wallet.count(f))}<b>${fam.name}</b><small>${mine.length} / ${total} found · ${this.wallet.count(f)} to spend</small></div>
        <div class="badge-names">${names.map((n) => `<span>${n}</span>`).join('') || '<em>None yet</em>'}</div>`;
      list.appendChild(row);
    }
  }
}
