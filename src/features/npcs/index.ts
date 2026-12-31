import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Feature, GameContext, Vec3 } from '../../engine/index.ts';
import { INTERIOR_X, type Zone } from '../../contracts/game.ts';
import { Chest } from './chest.ts';
import { ALL_NPC_MODELS, NPCS, RANK, type NpcDef } from './defs.ts';
import { Bones } from './bones.ts';
import { Npc, type NpcWorld } from './Npc.ts';

/** NPCs farther than this from the camera's focus pause and hide. */
const ACTIVE_RANGE = 30;
/** A defeated enemy comes back after this long (somewhere you aren't looking). */
const RESPAWN = 25;
/** The lid creaks, then a sparkle. */
const CHEST_SOUND = [
  { wave: 'triangle' as const, from: 180, to: 320, dur: 0.3, vol: 0.05 },
  { noise: true, band: 'bandpass' as const, from: 2600, dur: 0.05, vol: 0.06, delay: 0.28 },
  { wave: 'triangle' as const, from: 1047, dur: 0.12, vol: 0.06, delay: 0.32 },
  { wave: 'triangle' as const, from: 1319, dur: 0.12, vol: 0.06, delay: 0.42 },
  { wave: 'triangle' as const, from: 1568, dur: 0.3, vol: 0.06, delay: 0.52 },
];
const SOUNDS = {
  hit: [{ wave: 'square' as const, from: 220, to: 120, dur: 0.1, vol: 0.08 }],
  die: [{ from: 900, to: 100, dur: 0.4, vol: 0.12, noise: true }],
};

/**
 * Skeletons and townsfolk on the street (zones from ctx.state 'npcZones'): hunters chase you,
 * neutrals hit back, guards defend the chest, a thief runs off with coins, townsfolk give hints.
 * Never in safe zones or interiors.
 */
export const npcsFeature: Feature = {
  name: 'npcs',
  models: ALL_NPC_MODELS,
  async setup(ctx) {
    await ctx.models.load(...ALL_NPC_MODELS);
    const zones = ctx.state.get('npcZones') ?? [];
    const safe = () => ctx.state.get('safeZones') ?? [];
    const isSafe = (x: number, z: number) => x > INTERIOR_X || safe().some((s) => Math.hypot(x - s.x, z - s.z) < s.r);
    const controller = ctx.sim.world.createCharacterController(0.02);
    controller.enableAutostep(0.35, 0.2, false);
    controller.enableSnapToGround(0.3);

    const bubbles = new Bubbles(ctx);
    const bones = new Bones(ctx);
    // Fighter ranks: wins per kind (saved). Every RANK.winsPerRank wins, that kind comes back one rank up.
    const wins = ctx.save.get<Record<string, number>>('npc.wins', {});
    const rankOf = (def: NpcDef) =>
      def.damage > 0 ? Math.min(2, Math.floor((wins[def.id] ?? 0) / RANK.winsPerRank)) : 0;
    const npcs: Npc[] = [];
    let n = 0;
    const street = zones.filter((z) => z.kind === 'street');
    const spawn = (def: NpcDef, zone: Zone & { kind?: string }) => {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * zone.r * 0.7;
      let x = zone.x + Math.cos(a) * r;
      const z = zone.z + Math.sin(a) * r;
      if (def.brain === 'townsfolk') x = (Math.random() < 0.5 ? -1 : 1) * (3.8 + Math.random()); // sidewalks
      const npc = new Npc(
        n++,
        def,
        { x, y: 0, z },
        { x, z, r: def.brain === 'townsfolk' ? 3 : zone.r },
        ctx.models,
        ctx.sim.world,
        controller,
        rankOf(def),
      );
      ctx.blobShadow(npc.root, 0.4 + npc.stats.height * 0.2);
      npc.onHurt = () => ctx.sfx.play(...SOUNDS.hit);
      npc.onFreeze = (on) => {
        const p = npc.position();
        ctx.bus.emit('fx.freeze', { x: p.x, y: p.y, z: p.z, thaw: !on });
      };
      npc.onDeath = () => {
        ctx.sfx.play(...SOUNDS.die);
        if (def.brain !== 'townsfolk') ctx.bus.emit('npc.defeated');
        const p = npc.position();
        const coins = npc.stats.coins;
        const bonus = coins * Math.min(2, npc.crits);
        ctx.bus.emit('loot.drop', { x: p.x, y: p.y, z: p.z, coins: coins + bonus });
        if (def.damage > 0) {
          const before = rankOf(def);
          wins[def.id] = (wins[def.id] ?? 0) + 1;
          ctx.save.set('npc.wins', wins);
          const after = rankOf(def);
          if (after > before)
            ctx.hud.toast(
              `${'★'.repeat(after + 1)} ${def.id[0]!.toUpperCase()}${def.id.slice(1)}s are now ${RANK.name[after]}s!`,
            );
        }
        if (bonus > 0)
          ctx.bus.emit('fx.text', { x: p.x, y: p.y + 2.2, z: p.z, text: `+${bonus} 🪙 crit bonus`, color: '#ffe066' });
        if (def.brain === 'thief') ctx.hud.toast('💰 You caught the coin thief!');
        setTimeout(() => respawn(def), RESPAWN * 1000 * (def.brain === 'thief' ? 3 : 1));
      };
      ctx.sim.hits.add(npc);
      ctx.sim.crowd.add(npc.crowd);
      npcs.push(npc);
      return npc;
    };
    const respawn = (def: NpcDef) => {
      const pool = def.brain === 'guard' ? zones.filter((z) => z.kind === 'guard') : street;
      const focus = ctx.camera.focus();
      // Somewhere not right next to the camera.
      const far = pool.filter((z) => Math.hypot(z.x - focus.x, z.z - focus.z) > 18);
      const zone = (far.length ? far : pool)[Math.floor(Math.random() * (far.length ? far.length : pool.length))];
      if (zone) spawn(def, zone);
    };

    // Initial population, spread over the street blocks (the first block stays calm).
    let town = 0; // townsfolk: one per block, so each has their own corner
    for (const def of NPCS) {
      const pool =
        def.brain === 'guard'
          ? zones.filter((z) => z.kind === 'guard')
          : def.brain === 'hunter'
            ? street.slice(2)
            : street.slice(def.brain === 'townsfolk' ? 0 : 1);
      if (!pool.length) continue;
      for (let i = 0; i < def.cap; i++) {
        // Phones: two townsfolk instead of three.
        if (def.brain === 'townsfolk' && ctx.lite && town >= 2) break;
        const k = def.brain === 'townsfolk' ? town++ : i;
        spawn(def, pool[k % pool.length]!);
      }
    }
    for (const g of zones.filter((z) => z.kind === 'guard')) {
      const chest = new Chest(ctx, g.x, g.z + 1.5, (at) => {
        ctx.bus.emit('loot.drop', { ...at, coins: 30 });
        ctx.bus.emit('chest.opened');
        ctx.sfx.playAt(at, ...CHEST_SOUND);
        ctx.hud.toast('🧰 Treasure!');
      });
      ctx.onFrame((_a, dt) => chest.update(dt));
    }

    const world: NpcWorld = {
      prey: () => {
        if (ctx.state.get('mode') !== 'play') return null;
        const p = ctx.actor.get()?.position();
        return p && !isSafe(p.x, p.z) ? p : null;
      },
      player: () => (ctx.state.get('mode') === 'play' ? (ctx.actor.get()?.position() ?? null) : null),
      strike: (by, at, radius, damage, dirX, dirZ) => {
        const actor = ctx.actor.get();
        if (!actor || !damage) return;
        const target = ctx.sim.hits.get(actor.id);
        const p = actor.position();
        if (!target?.canBeHit() || Math.hypot(p.x - at.x, p.z - at.z) > radius + 0.4) return;
        target.onHit({ attackerId: by, dirX, dirZ, force: 7, damage, knockdown: false });
      },
      throw: (by, from, to, damage) => bones.throw(by, from, to, damage),
      drop: (at, coins) => ctx.bus.emit('loot.drop', { ...at, coins }),
      say: (npc, html, seconds) => bubbles.say(npc, html, seconds),
      isSafe,
    };

    // Name tags: a ranked fighter shows its stars and rank when you come close.
    const tagged = new WeakMap<Npc, number>();
    ctx.sim.addSystem((dt) => {
      bones.step(dt);
      const f = ctx.camera.focus();
      const me = ctx.actor.get()?.position();
      const now = performance.now() / 1000;
      if (me)
        for (const npc of npcs) {
          if (!npc.active || npc.def.damage <= 0 || !npc.canBeHit()) continue;
          const p = npc.position();
          if (Math.hypot(p.x - me.x, p.z - me.z) > 7 || now < (tagged.get(npc) ?? 0)) continue;
          tagged.set(npc, now + 9);
          const name = `${npc.def.id[0]!.toUpperCase()}${npc.def.id.slice(1)}`;
          bubbles.say(npc, `<b>${'★'.repeat(npc.rank + 1)}</b> ${RANK.name[npc.rank]} ${name}`, 1.8);
        }
      for (let i = npcs.length - 1; i >= 0; i--) {
        const npc = npcs[i]!;
        const p = npc.position();
        npc.setActive(Math.hypot(p.x - f.x, p.z - f.z) < ACTIVE_RANGE);
        if (npc.active) npc.step(dt, world);
        if (npc.gone) {
          ctx.sim.hits.remove(npc.id);
          ctx.sim.crowd.remove(npc.id);
          npc.dispose();
          npcs.splice(i, 1);
        }
      }
    });
    ctx.onFrame(() => {
      for (const npc of npcs) if (npc.active) npc.render();
      bubbles.update();
      ctx.debug.set('npcs', `npcs ${npcs.filter((x) => x.active).length}/${npcs.length}`);
    });
  },
};

/** How long one townsperson's line stays up before the next one may speak (s). */
const TALK_TIME = 3.5;

/** Speech bubbles over NPC heads (HTML, projected each frame). */
class Bubbles {
  private readonly ctx: GameContext;
  private readonly layer: HTMLDivElement;
  private readonly live = new Map<Npc, { el: HTMLDivElement; until: number; talk: boolean }>();
  /** Townsfolk lines wait their turn: one at a time, so a crowd never talks over itself. */
  private readonly queue: { npc: Npc; html: string; seconds: number }[] = [];
  private readonly v = new Vector3();
  private readonly out = new Vector3();

  constructor(ctx: GameContext) {
    this.ctx = ctx;
    this.layer = document.createElement('div');
    this.layer.className = 'npc-bubbles';
    document.body.appendChild(this.layer);
  }

  say(npc: Npc, html: string, seconds: number): void {
    const talk = !html.includes('bang');
    if (talk) {
      const busy = [...this.live.values()].some((b) => b.talk);
      if (busy || this.queue.length) {
        if (!this.queue.some((q) => q.npc === npc) && !this.live.get(npc)?.talk)
          this.queue.push({ npc, html, seconds });
        return;
      }
    }
    this.show(npc, html, talk ? Math.min(seconds, TALK_TIME) : seconds, talk);
  }

  private show(npc: Npc, html: string, seconds: number, talk: boolean): void {
    let b = this.live.get(npc);
    if (!b) {
      const el = document.createElement('div');
      el.className = 'npc-bubble';
      this.layer.appendChild(el);
      b = { el, until: 0, talk };
      this.live.set(npc, b);
    }
    b.el.innerHTML = html;
    b.talk = talk;
    b.el.classList.toggle('alert', !talk);
    b.until = performance.now() + seconds * 1000;
  }

  update(): void {
    const { engine, scene, camera } = this.ctx;
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    const vp = camera.camera.viewport.toGlobal(w, h);
    const m = scene.getTransformMatrix();
    const sx = this.layer.clientWidth / w;
    const sy = this.layer.clientHeight / h;
    const now = performance.now();
    // Next in line speaks once nobody else is talking (skipping anyone who left).
    if (![...this.live.values()].some((b) => b.talk && now <= b.until)) {
      while (this.queue.length) {
        const q = this.queue.splice(Math.floor(Math.random() * this.queue.length), 1)[0]!; // random turn
        if (q.npc.active && q.npc.state === 'talk') {
          this.show(q.npc, q.html, Math.min(q.seconds, TALK_TIME), true);
          break;
        }
      }
    }
    for (const [npc, b] of this.live) {
      if (now > b.until || !npc.active || npc.state === 'dead') {
        b.el.remove();
        this.live.delete(npc);
        continue;
      }
      const p: Vec3 = npc.position();
      // Talk floats above the head (and the friendly gem); the attack "!" sits right on the head.
      this.v.set(p.x, p.y - 0.85 + npc.stats.height + (b.talk ? 0.8 : 0.1), p.z);
      Vector3.ProjectToRef(this.v, Matrix.IdentityReadOnly, m, vp, this.out);
      b.el.hidden = this.out.z < 0 || this.out.z > 1;
      b.el.style.transform = `translate(${this.out.x * sx}px, ${this.out.y * sy}px)`;
    }
  }
}
