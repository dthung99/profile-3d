import type { Hud } from '../../engine/index.ts';
import type { Slot } from '../../contracts/game.ts';
import { chip, FAMILIES, FAMILY_ORDER, familyOf } from './families.ts';
import { ITEMS, SLOTS, type ItemDef } from './items.ts';
import type { Wallet } from './wallet.ts';

type Tab = Slot | 'gear' | 'badges';

/** The shop (buy, sell) and the bag (equip, badges) as one panel with tabs. */
export class ShopUi {
  private readonly hud: Hud;
  private readonly wallet: Wallet;
  private readonly onResult: (ok: boolean, what: 'buy' | 'sell' | 'equip') => void;
  private el: HTMLElement | null = null;
  private mode: 'shop' | 'bag' = 'shop';
  private tab: Tab = 'feet';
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
    this.mode = mode;
    this.greeting = greeting;
    this.tab = mode === 'bag' ? 'gear' : 'feet';
    this.el = document.createElement('div');
    this.el.className = `shop ${mode}`;
    this.render();
    this.hud.openPanel(mode, this.el, {
      accent: mode === 'shop' ? '#f4a261' : '#8ecae6',
      onClose: () => (this.el = null),
    });
  }

  private render(): void {
    const el = this.el;
    if (!el) return;
    const w = this.wallet;
    const chips = FAMILY_ORDER.map((f) => chip(f, w.count(f))).join('');
    const title = this.mode === 'shop' ? '🛒 Gadget Stall' : '🎒 Your bag';
    const tabs: { id: Tab; label: string }[] =
      this.mode === 'shop'
        ? SLOTS.map((s) => ({ id: s.slot, label: `${s.icon} ${s.name}` }))
        : [
            { id: 'gear', label: '🧰 Gear' },
            { id: 'badges', label: '🏅 Badges' },
          ];
    el.innerHTML = `
      <header class="shop-head">
        <h2>${title}</h2>
        <div class="shop-wallet"><span class="coin-amount">🪙 ${w.coins}</span>${chips}</div>
      </header>
      ${this.greeting ? `<p class="shop-greet"><span class="shop-greet-face">🧔</span><span>${this.greeting}</span></p>` : ''}
      <nav class="shop-tabs">${tabs
        .map(
          (t) =>
            `<button type="button" data-tab="${t.id}" class="${t.id === this.tab ? 'on' : ''}">${t.label}</button>`,
        )
        .join('')}</nav>
      <div class="shop-body"></div>`;
    for (const b of el.querySelectorAll<HTMLButtonElement>('.shop-tabs button')) {
      b.addEventListener('click', () => {
        this.tab = b.dataset.tab as Tab;
        this.greeting = '';
        this.render();
      });
    }
    const body = el.querySelector<HTMLElement>('.shop-body')!;
    if (this.tab === 'gear') this.renderGear(body);
    else if (this.tab === 'badges') this.renderBadges(body);
    else this.renderSlot(body, this.tab);
  }

  private renderSlot(body: HTMLElement, slot: Slot): void {
    body.className = 'shop-body shop-grid';
    for (const item of ITEMS.filter((i) => i.slot === slot)) body.appendChild(this.card(item));
  }

  private card(item: ItemDef): HTMLElement {
    const w = this.wallet;
    const owned = w.owns(item.id);
    const equipped = w.isEquipped(item);
    const why = w.whyNot(item);
    const c = document.createElement('div');
    c.className = `card${owned ? ' owned' : ''}${equipped ? ' equipped' : ''}${item.found && !owned ? ' secret' : ''}`;
    const price = item.found
      ? '<span class="card-found">Found, not sold</span>'
      : `<span class="coin-amount">🪙 ${item.price.coins}</span>${item.price.badges.map((f) => chip(f)).join('')}`;
    c.innerHTML = `
      <div class="card-icon">${item.found && !owned ? '❔' : item.icon}</div>
      <div class="card-name">${item.found && !owned ? '???' : item.name}</div>
      <div class="card-effect">${item.found && !owned ? 'Somewhere deep below the city…' : item.effect}</div>
      <div class="card-price">${owned ? '<span class="card-owned">✔ Yours</span>' : price}</div>
      <div class="card-actions"></div>`;
    const actions = c.querySelector('.card-actions')!;
    const btn = (label: string, cls: string, fn: () => void, disabled = false, title = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `game-btn ${cls}`;
      b.textContent = label;
      b.disabled = disabled;
      if (title) b.title = title;
      b.addEventListener('click', fn);
      actions.appendChild(b);
    };
    if (!owned) {
      if (!item.found) {
        btn('Buy', 'buy', () => this.onResult(w.buy(item), 'buy'), !!why, why ?? '');
        if (why) actions.insertAdjacentHTML('beforeend', `<small class="card-why">${why}</small>`);
      }
    } else {
      if (equipped) btn('Take off', 'ghost', () => (w.unequip(item.slot), this.onResult(true, 'equip')));
      else btn('Wear', 'equip', () => (w.equip(item), this.onResult(true, 'equip')));
      if (this.mode === 'shop' && !item.found) btn('Sell', 'ghost', () => this.onResult(w.sell(item), 'sell'));
    }
    return c;
  }

  private renderGear(body: HTMLElement): void {
    body.className = 'shop-body';
    const slots = document.createElement('div');
    slots.className = 'bag-slots';
    for (const s of SLOTS) {
      const item = this.wallet.equippedIn(s.slot);
      const d = document.createElement('div');
      d.className = `bag-slot${item ? ' full' : ''}`;
      d.innerHTML = `<div class="bag-slot-icon">${item?.icon ?? s.icon}</div><b>${s.name}</b><small>${item?.name ?? 'Empty'}</small>`;
      slots.appendChild(d);
    }
    body.appendChild(slots);
    const owned = ITEMS.filter((i) => this.wallet.owns(i.id));
    const grid = document.createElement('div');
    grid.className = 'shop-grid';
    if (!owned.length) {
      grid.innerHTML =
        '<p class="muted">Nothing yet. Visit the Gadget Stall on the plaza: you have coins for Rocket sneakers!</p>';
    }
    for (const item of owned) grid.appendChild(this.card(item));
    body.appendChild(grid);
    body.insertAdjacentHTML(
      'beforeend',
      '<p class="muted bag-tip">Earn 🪙 by breaking crates and beating skeletons. Hit floating tech logos in the houses for badges.</p>',
    );
  }

  private renderBadges(body: HTMLElement): void {
    body.className = 'shop-body badges';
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
      body.appendChild(row);
    }
  }
}
