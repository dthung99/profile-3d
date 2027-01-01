import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { MOVE_FILTER, RAPIER, type Feature } from '../../engine/index.ts';
import type { Slot } from '../../contracts/game.ts';
import { Companion } from './companions.ts';
import { rollFamilies } from './economy.ts';
import { chip, FAMILIES, familyOf, FAMILY_ORDER } from './families.ts';
import { ITEMS, ITEM_BY_ID, heavyOf, STARTER_COINS } from './items.ts';
import { Looks, WEAPON_MODELS } from './looks.ts';
import { Loot, type Collector } from './loot.ts';
import { ShopUi } from './shop.ts';
import { SOUNDS } from './sounds.ts';
import { buildStall, SHOPKEEPER_MODEL } from './stall.ts';
import { Wallet } from './wallet.ts';
import { Weapons } from './weapons.ts';

export { ITEMS, type ItemDef } from './items.ts';

/** Chance a drop also pops a heart: small drops (crates) and big ones (enemies, chests). */
/** Heart drop chance with the Snack pouch (none without it). */
const HEART_CHANCE = { small: 0.1, big: 0.3 };

/** Equipment slot → where it hangs on the character. Companions follow on their own. */
const ATTACH: Partial<Record<Slot, string>> = {
  head: 'head',
  feet: 'feet',
  back: 'back',
  hand: 'hand',
  charm: 'chest',
};

/**
 * Coins, badges and equipment: the shop stall (marker `shop`), the bag (I), coin drops,
 * weapons, companions and the hidden pet bug (marker `item.petbug`). Publishes the loadout
 * (ctx.state 'loadout') that the player reads.
 */
export const gearFeature: Feature = {
  name: 'gear',
  models: [...Object.values(WEAPON_MODELS), SHOPKEEPER_MODEL],
  async setup(ctx) {
    await ctx.models.load(...Object.values(WEAPON_MODELS), SHOPKEEPER_MODEL);
    const wallet = new Wallet(ctx.save);
    // Dev only: http://localhost:…/?all unlocks every item for testing (stripped from the build).
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('all')) {
      wallet.unlockAll(ITEMS);
      setTimeout(() => ctx.hud.toast('🧪 Dev: every item unlocked', 2500), 1500);
    }
    const looks = new Looks(ctx.scene, ctx.models);
    // Coins land on whatever is below them: a ray down, skipping characters and sensors.
    const down = { x: 0, y: -1, z: 0 };
    const loot = new Loot(ctx.scene, (x, y, z) => {
      const hit = ctx.sim.world.castRay(
        new RAPIER.Ray({ x, y, z }, down),
        60,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        MOVE_FILTER,
      );
      return hit ? y - hit.timeOfImpact : null;
    });
    let fraction = 0;
    let lastCoinSound = 0;
    const addCoins = (v: number) => {
      const mul = ctx.state.get('loadout')?.mods.coinMul ?? 1;
      fraction += v * mul;
      const whole = Math.floor(fraction);
      fraction -= whole;
      if (whole) wallet.addCoins(whole);
      const now = performance.now();
      if (now - lastCoinSound > 60) {
        lastCoinSound = now;
        ctx.sfx.play(...SOUNDS.coin);
      }
    };
    const weapons = new Weapons(ctx, looks, loot, addCoins);
    let companion: Companion | null = null;

    // Loadout → player (state), the character's look and the companion.
    let dressed = false;
    const dress = () => {
      const actor = ctx.actor.get();
      if (!actor?.equip) return;
      dressed = true;
      for (const [slot, attach] of Object.entries(ATTACH) as [Slot, string][]) {
        const item = wallet.equippedIn(slot);
        const look = item ? looks.get(item.look ?? item.id) : null;
        actor.equip(attach, look ? () => look.build() : null, look?.raw);
      }
      // Frost charm: a small icy glow on both hands (two glowing meshes, nothing per frame).
      const frost = wallet.equippedIn('charm')?.id === 'frost-charm' ? looks.get('frost-hands') : null;
      actor.equip('hands', frost ? () => frost.build() : null);
      const pet = wallet.equippedIn('companion')?.companion ?? null;
      if (companion?.kind !== pet) {
        companion?.dispose();
        companion = pet ? new Companion(pet, ctx, looks, loot, weapons) : null;
      }
    };
    const apply = () => {
      ctx.state.set('loadout', wallet.loadout());
      dress();
    };
    apply();

    // HUD: coins + badges, and the bag.
    const coins = ctx.hud.stat('coins', 2);
    const renderCoins = () => {
      const badges = FAMILY_ORDER.map((f) => (wallet.count(f) ? chip(f, wallet.count(f)) : '')).join('');
      coins.innerHTML = `<span class="coin-icon"></span><b>${wallet.coins}</b>${badges}`;
    };
    const shop = new ShopUi(ctx.hud, wallet, (ok, what) => {
      if (!ok) return ctx.sfx.play(...SOUNDS.nope);
      ctx.sfx.play(...(what === 'buy' ? SOUNDS.buy : SOUNDS.equip));
      if (what === 'buy') {
        stall?.cheer();
        ctx.bus.emit('gear.bought');
      }
    });
    // A coin only changes the counter: re-dressing the character per coin froze magnet pickups.
    let coinsDirty = false;
    wallet.onChange((coinsOnly) => {
      if (coinsOnly) {
        coinsDirty = true; // drawn once per frame below
        return;
      }
      renderCoins();
      apply();
    });
    ctx.onFrame(() => {
      if (!coinsDirty) return;
      coinsDirty = false;
      renderCoins();
    });
    renderCoins();
    ctx.hud.button({ id: 'bag', icon: '🎒', title: 'Bag', key: 'KeyI', order: 5, onClick: () => shop.open('bag') });
    ctx.state.watch('logos', (logos) => {
      shop.totals = {};
      for (const l of logos) shop.totals[familyOf(l.name)] = (shop.totals[familyOf(l.name)] ?? 0) + 1;
    });

    // The stall.
    const at = ctx.markers.find('shop')[0];
    const stall = at ? buildStall(ctx, at) : null;
    if (at) {
      const fx = Math.sin(at.yaw);
      const fz = Math.cos(at.yaw);
      ctx.interactions.add({
        id: 'shop',
        position: { x: at.position.x + fx * 2, y: 0, z: at.position.z + fz * 2 },
        radius: 2.4,
        label: 'Shop: gear & gadgets',
        onInteract: () => shop.open('shop'),
      });
    }
    // First visit: the shop opens by itself (so people know it exists) and the shopkeeper says hi.
    if (!ctx.save.get('shop.welcomed', false)) {
      let started = false;
      ctx.onFrame(() => {
        if (started || !ctx.actor.get()) return; // wait for the world (and the city's start route) first
        started = true;
        setTimeout(() => {
          ctx.save.set('shop.welcomed', true);
          shop.open(
            'shop',
            `Welcome, traveler! Here are <b>${STARTER_COINS} coins</b>: just enough for <b>Rocket sneakers</b> 👟. Break crates and beat skeletons for more!`,
          );
        }, 700);
      });
    }

    // Coins from crates and enemies; badges from logos.
    ctx.bus.on('loot.drop', ({ x, y, z, coins: n }) => {
      loot.drop({ x, y, z }, n);
      // Snack pouch: sometimes a heart too (more often from bigger drops: enemies, chests).
      if (!wallet.loadout().mods.snacks) return;
      if (Math.random() < (n >= 5 ? HEART_CHANCE.big : HEART_CHANCE.small)) loot.dropHeart({ x, y, z });
    });
    ctx.bus.on('badge.found', ({ id, name }) => {
      if (!wallet.addBadge({ id, name })) return;
      const f = familyOf(name);
      ctx.sfx.play(...SOUNDS.badge);
      ctx.hud.toast(`${chip(f)} <b>${name}</b> badge! <small>${FAMILIES[f].name}</small>`, 2600);
    });
    // One short card: the title, then a row of badge icons with counts (no family names).
    ctx.bus.on('badge.reward', ({ count, title }) => {
      const got = rollFamilies(count);
      wallet.addRewards(got);
      ctx.sfx.play(...SOUNDS.badge);
      const row = FAMILY_ORDER.filter((f) => got.includes(f))
        .map((f) => `<span class="reward-chip">${chip(f)}+${got.filter((x) => x === f).length}</span>`)
        .join('');
      ctx.hud.toast(`<b>${title ?? '🏅 Badges!'}</b><span class="reward-row">${row}</span>`, 3500);
    });
    ctx.bus.on('player.attack', ({ x, y, z, yaw, heavy }) => {
      const id = ctx.state.get('loadout')?.weapon?.id;
      const swing = id ? ITEM_BY_ID.get(id)?.swing : undefined;
      if (!swing) return;
      const attack = heavy && !swing.onX ? (swing.heavy ?? heavyOf(swing.attack)) : swing.attack;
      weapons.fire(attack, { x, y, z }, yaw, heavy);
    });

    // A world's relic (the Sky Isles give the wings): free, worn at once.
    ctx.bus.on('gear.grant', ({ id }) => {
      const item = ITEM_BY_ID.get(id);
      if (item) wallet.give(item);
    });

    // The hidden pet bug.
    const bugAt = ctx.markers.find('item.petbug')[0];
    const bug = ITEM_BY_ID.get('pet-bug');
    let bugNode: TransformNode | null = null;
    if (bugAt && bug && !wallet.owns(bug.id)) {
      bugNode = looks.companion('bug');
      bugNode.position.set(bugAt.position.x, 0.6, bugAt.position.z);
      bugNode.scaling.setAll(1.6);
      ctx.interactions.add({
        id: 'pet-bug',
        position: bugAt.position,
        radius: 1.8,
        label: 'Pick up the bug 🐛',
        onInteract: () => {
          wallet.give(bug);
          bugNode?.dispose();
          bugNode = null;
          ctx.interactions.remove('pet-bug');
          ctx.sfx.play(...SOUNDS.badge);
          ctx.hud.toast(
            "🐛 <b>It's not a bug, it's a feature!</b> <small>You can walk through walls now.</small>",
            4000,
          );
        },
      });
    }

    let t = 0;
    ctx.onFrame((_a, dt) => {
      t += dt;
      if (!dressed) dress();
      const actor = ctx.actor.get();
      const collectors: Collector[] = [];
      if (actor && ctx.state.get('mode') === 'play') {
        const p = actor.position();
        const hearts = ctx.state.get('hearts');
        collectors.push({
          p,
          radius: ctx.state.get('loadout')?.mods.magnet ?? 0,
          hearts: !!hearts && hearts.hp < hearts.max,
        });
      }
      if (companion?.kind === 'cat') collectors.push({ p: companion.position(), radius: 0.9 });
      loot.update(dt, collectors, addCoins, () => {
        const p = ctx.actor.get()?.position();
        ctx.bus.emit('player.heal', { amount: 1 });
        if (p) ctx.bus.emit('fx.text', { x: p.x, y: p.y + 2, z: p.z, text: '+❤️', color: '#ff4d6d' });
      });
      weapons.update(dt);
      companion?.update(dt);
      if (bugNode) {
        bugNode.position.y = 0.5 + Math.sin(t * 3) * 0.15;
        bugNode.rotation.y = t * 1.5;
      }
      ctx.debug.set('coins', `coins on floor ${loot.count}`);
    });
  },
};
