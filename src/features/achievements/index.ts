import type { Feature, GameContext, Tone } from '../../engine/index.ts';
import { worldAt } from '../../contracts/game.ts';

/** Counters kept between visits (saved under `ach.count.<key>`). */
type Counter = 'props' | 'fighters' | 'badges' | 'falls' | 'deaths' | 'guardians';

interface Achievement {
  id: string;
  icon: string;
  name: string;
  line: string;
  /** For counted ones: which counter, and how many. */
  count?: { of: Counter; need: number };
  /** For lists (rooms, worlds): which list and how many entries. `need` 0 = all there are. */
  list?: { of: 'rooms' | 'worlds'; need: number };
  /** Secret until unlocked (name and line hidden). */
  secret?: boolean;
}

const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-door', icon: '🚪', name: 'Come on in', line: 'Walk into a house.', list: { of: 'rooms', need: 1 } },
  {
    id: 'all-doors',
    icon: '🗝️',
    name: 'Nosy neighbour',
    line: 'Visit every room in town.',
    list: { of: 'rooms', need: 0 },
  },
  {
    id: 'smash-20',
    icon: '📦',
    name: 'Bull in a china shop',
    line: 'Break 20 things.',
    count: { of: 'props', need: 20 },
  },
  {
    id: 'smash-100',
    icon: '💥',
    name: 'Demolition crew',
    line: 'Break 100 things.',
    count: { of: 'props', need: 100 },
  },
  { id: 'chest', icon: '🧰', name: 'Finders keepers', line: 'Smash open a guarded chest.' },
  { id: 'shopper', icon: '🛍️', name: 'Retail therapy', line: 'Buy something at the stall.' },
  {
    id: 'fighter-10',
    icon: '🥊',
    name: 'Street brawler',
    line: 'Beat 10 town fighters.',
    count: { of: 'fighters', need: 10 },
  },
  {
    id: 'badges-10',
    icon: '🎖️',
    name: 'Tech collector',
    line: 'Find 10 tech badges.',
    count: { of: 'badges', need: 10 },
  },
  { id: 'god', icon: '👻', name: 'Divine perspective', line: 'Try god view.' },
  {
    id: 'worlds',
    icon: '🧭',
    name: 'Globetrotter',
    line: 'Set foot in all four worlds.',
    list: { of: 'worlds', need: 4 },
  },
  { id: 'guardian', icon: '⚔️', name: 'Giant slayer', line: 'Beat a guardian.', count: { of: 'guardians', need: 1 } },
  { id: 'relics', icon: '💎', name: 'Four elements', line: 'Collect all four relics.' },
  { id: 'master', icon: '👑', name: 'Grand master', line: 'Beat a ★★★ guardian.' },
  { id: 'sky-high', icon: '☁️', name: 'Head in the clouds', line: 'Reach the top of the Sky Isles.' },
  { id: 'tower', icon: '🗼', name: 'On top of the world', line: 'Climb the relic tower.' },
  {
    id: 'splash',
    icon: '🌊',
    name: 'Wet socks',
    line: 'Fall into the sea.',
    count: { of: 'falls', need: 1 },
    secret: true,
  },
  {
    id: 'oops',
    icon: '💀',
    name: 'Learning experience',
    line: 'Get knocked out 5 times.',
    count: { of: 'deaths', need: 5 },
    secret: true,
  },
];

const SOUND: Tone[] = [
  { wave: 'triangle', from: 784, dur: 0.1, vol: 0.08 },
  { wave: 'triangle', from: 988, dur: 0.1, vol: 0.08, delay: 0.09 },
  { wave: 'triangle', from: 1175, dur: 0.1, vol: 0.08, delay: 0.18 },
  { wave: 'triangle', from: 1568, dur: 0.45, vol: 0.09, delay: 0.27 },
  { wave: 'sine', from: 3136, dur: 0.3, vol: 0.02, delay: 0.27 },
];

/**
 * Little goals all over the game (doors, smashing, worlds, guardians, the tower). Unlocks pop up
 * with a chime; the 🏆 button (J) lists them all with progress. Saved between visits.
 */
export const achievementsFeature: Feature = {
  name: 'achievements',
  setup(ctx) {
    const got = new Set<string>(ctx.save.get<string[]>('ach.got', []));
    const count = (c: Counter) => ctx.save.get(`ach.count.${c}`, 0);
    const list = (l: 'rooms' | 'worlds') => ctx.save.get<string[]>(`ach.list.${l}`, []);
    const rooms = () => (ctx.state.get('places') ?? []).filter((p) => p.group === 'Inside');

    const unlock = (id: string) => {
      if (got.has(id)) return;
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (!a) return;
      got.add(id);
      ctx.save.set('ach.got', [...got]);
      ctx.sfx.play(...SOUND);
      ctx.hud.toast(
        `<span class="ach-toast"><i>${a.icon}</i><span><small>Achievement</small><b>${a.name}</b></span></span>`,
        3600,
      );
      refresh();
    };
    /** Unlock everything whose counter or list is now full. */
    const check = () => {
      for (const a of ACHIEVEMENTS) {
        if (got.has(a.id)) continue;
        if (a.count && count(a.count.of) >= a.count.need) unlock(a.id);
        if (a.list) {
          const need = a.list.need || rooms().length;
          if (need > 0 && list(a.list.of).length >= need) unlock(a.id);
        }
      }
    };
    const bump = (c: Counter) => {
      ctx.save.set(`ach.count.${c}`, count(c) + 1);
      check();
    };
    const add = (l: 'rooms' | 'worlds', id: string) => {
      const have = list(l);
      if (have.includes(id)) return;
      ctx.save.set(`ach.list.${l}`, [...have, id]);
      check();
    };

    ctx.bus.on('prop.broken', () => bump('props'));
    ctx.bus.on('npc.defeated', () => bump('fighters'));
    ctx.bus.on('badge.found', () => bump('badges'));
    ctx.bus.on('player.fell', () => {
      // A fall in town is the sea; in a world it can be a cliff, but water is under all of it.
      bump('falls');
    });
    ctx.bus.on('player.dead', () => bump('deaths'));
    ctx.bus.on('chest.opened', () => unlock('chest'));
    ctx.bus.on('gear.bought', () => unlock('shopper'));
    ctx.bus.on('tower.climbed', () => unlock('tower'));
    ctx.bus.on('creature.defeated', ({ kind, world }) => {
      if (kind !== 'guardian') return;
      // The level it was fought at: a win already raised it, so ★★★ shows as 2 either way.
      if ((ctx.state.get('worldLevels') ?? {})[world] === 2) setTimeout(() => unlock('master'), 1500);
      bump('guardians');
    });
    ctx.state.watch('mode', (m) => m === 'god' && unlock('god'));
    const relics = () => ['canyon', 'sky', 'frost', 'ember'].every((w) => ctx.save.get(`relics.${w}`, false));
    ctx.bus.on('gear.grant', () => setTimeout(() => relics() && unlock('relics'), 500));

    // Where you are: rooms (near a room's entry, far east), worlds, the top of the Sky Isles.
    let since = 0;
    ctx.onFrame((_a, dt) => {
      since += dt;
      if (since < 0.5) return;
      since = 0;
      const p = ctx.actor.get()?.position();
      if (!p || ctx.state.get('mode') !== 'play') return;
      if (p.x > 500) {
        let best: string | null = null;
        let bd = 14;
        for (const r of rooms()) {
          const d = Math.hypot(r.x - p.x, r.z - p.z);
          if (d < bd) [best, bd] = [r.id, d];
        }
        if (best) add('rooms', best);
        return;
      }
      const w = worldAt(ctx.state.get('worldZones') ?? [], p.x, p.z)?.id;
      if (w) add('worlds', w);
      if (w === 'sky' && p.y > 36) unlock('sky-high');
    });
    setTimeout(() => {
      if (relics()) unlock('relics');
      check();
    }, 3000);

    // The list.
    const btn = ctx.hud.button({
      id: 'achievements',
      icon: '🏆',
      title: 'Achievements',
      key: 'KeyJ',
      order: 7,
      onClick: () => open(),
    });
    // The badge counts only achievements unlocked since you last opened the panel.
    const seen = new Set(ctx.save.get<string[]>('ach.seen', [...got]));
    const refresh = () => {
      const fresh = [...got].filter((id) => !seen.has(id)).length;
      if (fresh) btn.dataset.count = `${fresh}`;
      else delete btn.dataset.count;
    };
    refresh();
    const open = () => {
      ctx.hud.openPanel('achievements', render(ctx, got, count, list, rooms().length), { accent: '#ffd166' });
      for (const id of got) seen.add(id);
      ctx.save.set('ach.seen', [...seen]);
      refresh();
    };
  },
};

function render(
  _ctx: GameContext,
  got: Set<string>,
  count: (c: Counter) => number,
  list: (l: 'rooms' | 'worlds') => string[],
  roomCount: number,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'achievements';
  const cards = ACHIEVEMENTS.map((a) => {
    const done = got.has(a.id);
    const hidden = a.secret && !done;
    let bar = '';
    const need = a.count?.need ?? (a.list ? a.list.need || roomCount : 0);
    const have = a.count ? count(a.count.of) : a.list ? list(a.list.of).length : 0;
    if (!done && !hidden && need > 1) {
      bar = `<span class="ach-bar"><i style="width:${Math.min(100, (have / need) * 100)}%"></i></span><span class="ach-num">${Math.min(have, need)}/${need}</span>`;
    }
    return `<div class="ach ${done ? 'done' : ''}">
      <i class="ach-icon">${hidden ? '❔' : a.icon}</i>
      <span class="ach-text"><b>${hidden ? 'Secret' : a.name}</b><small>${hidden ? 'Keep playing to find out.' : a.line}</small>${bar}</span>
    </div>`;
  }).join('');
  el.innerHTML = `<h2>Achievements <span class="ach-total">${got.size}/${ACHIEVEMENTS.length}</span></h2><div class="ach-grid">${cards}</div>`;
  return el;
}
