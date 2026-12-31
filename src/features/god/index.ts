import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { RAPIER, type Feature, type GameContext, type Interactable } from '../../engine/index.ts';
import { worldAt, type Place } from '../../contracts/game.ts';

/** Free camera speed (m/s); hold the run key (double-tap) for more. */
const FLY_SPEED = 22;
/** Content rings farther than this from the camera's focus get no button. */
const RING_RANGE = 48;
const GOD_VIEW = { zoom: 24, maxZoom: 110, beta: 0.9 };
/** God view never tilts down to the horizon (the ground hides everything there). */
const GOD_MAX_BETA = 1.25;
/** Raise / lower the camera above the ground (m/s), and how far. */
const LIFT_SPEED = 18;
const LIFT_RANGE = { min: -80, max: 80 };
/** Never look below the sea. */
const FLOOR_Y = -1;
const DEAD_LINES = {
  self: 'You pressed K. Gods are made, not born.',
  hit: 'The skeletons got you. Happens to the best of us.',
};

/**
 * God view: K drops the character dead ("YOU ARE DEAD"), then the camera flies free.
 * A sidebar jumps to every house and room, every content ring gets a clickable button,
 * and "Descend" stands the character up where the camera looks. Made for recruiters in a hurry.
 */
export const godFeature: Feature = {
  name: 'god',
  setup(ctx) {
    ctx.state.set('mode', 'play');
    const ghost = new TransformNode('god-ghost', ctx.scene);
    ctx.actions.bind({ 'god.up': ['KeyE', 'PageUp'], 'god.down': ['KeyQ', 'PageDown'] });
    const ui = new GodUi(ctx, () => descend());
    let hideBanner: (() => void) | null = null;
    let closeIntro: (() => void) | null = null;

    const toggle = () => {
      closeIntro?.();
      const mode = ctx.state.get('mode');
      if (mode === 'play') ctx.bus.emit('player.kill');
      else if (mode === 'god') descend();
    };
    ctx.hud.button({
      id: 'god',
      icon: '👁',
      title: 'God view: see everything',
      key: 'KeyK',
      order: 10,
      onClick: toggle,
    });

    ctx.bus.on('player.dead', ({ cause }) => {
      ctx.state.set('mode', 'dead');
      hideBanner = ctx.hud.banner('YOU ARE DEAD', DEAD_LINES[cause], 'dead');
      setTimeout(() => {
        hideBanner?.();
        hideBanner = null;
        enter();
      }, 1700);
    });

    // The ghost (what the camera orbits) rides the ground as you move, plus a lift you set with
    // Q / E: over the mesa or the sky temple you look at the top, not inside the rock.
    let lift = 0;
    const groundY = (x: number, z: number): number | null => {
      const hit = ctx.sim.world.castRay(new RAPIER.Ray({ x, y: 120, z }, { x: 0, y: -1, z: 0 }), 130, true);
      return hit ? Math.max(0, 120 - hit.timeOfImpact) + 1 : null;
    };
    const place = (x: number, z: number) => ghost.position.set(x, Math.max(FLOOR_Y, (groundY(x, z) ?? 1) + lift), z);

    const enter = () => {
      const f = ctx.camera.focus();
      place(f.x, f.z);
      ctx.camera.follow(ghost, 0);
      ctx.camera.setView(GOD_VIEW);
      ctx.camera.camera.upperBetaLimit = GOD_MAX_BETA;
      ctx.camera.collide = false; // fly over roofs without the camera snapping in
      ctx.camera.setRotateButtons([0]); // left drag turns, right/middle drag moves the map
      ctx.interactions.enabled = false;
      ctx.state.set('mode', 'god');
      ui.show(true);
    };

    // In a world you can look anywhere, but you land only where you've been: its last checkpoint
    // (kept in the save), else its entrance. No skipping the climb.
    type Spot = { x: number; y: number; z: number };
    ctx.bus.on('player.checkpoint', (at) => {
      const w = worldAt(ctx.state.get('worldZones') ?? [], at.x, at.z);
      if (!w) return;
      const key = `checkpoint.${w.id}`;
      const old = ctx.save.get<Spot | null>(key, null);
      if (old && Math.hypot(old.x - at.x, old.y - at.y, old.z - at.z) < 0.5) return; // still standing there
      ctx.save.set(key, { x: at.x, y: at.y, z: at.z });
    });
    const landing = (x: number, z: number, yaw: number) => {
      const w = worldAt(ctx.state.get('worldZones') ?? [], x, z);
      if (!w) return { x, z, yaw };
      const cp = ctx.save.get<Spot | null>(`checkpoint.${w.id}`, null);
      ctx.hud.toast(cp ? `🚩 ${w.name}: back at your last checkpoint` : `${w.name}: from the start`, 2500);
      return cp ? { ...cp, yaw: w.entry.yaw } : { ...w.entry };
    };

    const descend = () => {
      if (ctx.state.get('mode') !== 'god') return;
      if (ctx.panel.isOpen) ctx.panel.close();
      ui.show(false);
      void ctx.transition(() => {
        const cam = ctx.camera.camera;
        const yaw = Math.atan2(-Math.cos(cam.alpha), -Math.sin(cam.alpha)); // face away from the camera
        ctx.bus.emit('player.revive', landing(ghost.position.x, ghost.position.z, yaw));
        const node = ctx.actor.get()?.node;
        if (node) ctx.camera.follow(node);
        ctx.interactions.enabled = true;
        ctx.camera.collide = true;
        ctx.camera.camera.upperBetaLimit = 1.5;
        ctx.camera.setRotateButtons([0, 2]);
        ctx.state.set('mode', 'play');
      });
    };

    const flyTo = (p: { x: number; z: number; yaw: number }) =>
      void ctx.transition(() => {
        place(p.x, p.z);
        ctx.camera.setBehind(p.yaw);
      });
    ui.onPlace = flyTo;
    ui.onDoor = flyTo;
    ui.onPan = (forward, right) => {
      const a = ctx.camera.camera.alpha;
      const fx = -Math.cos(a);
      const fz = -Math.sin(a);
      ghost.position.x += fx * forward + fz * right;
      ghost.position.z += fz * forward - fx * right;
    };

    // Coming back: if you left from inside a world, you're put back at its last checkpoint
    // (else its entrance); from the town you start at the spawn as usual. A shared link wins.
    // (player/index saves 'lastWorld' each time you walk into or out of a world.)
    let restored = false;
    ctx.onFrame(() => {
      if (restored) return;
      const me = ctx.actor.get();
      const zones = ctx.state.get('worldZones');
      if (!me || !zones || ctx.state.get('mode') !== 'play') return;
      restored = true;
      const id = ctx.save.get<string | null>('lastWorld', null);
      const w = id ? zones.find((z) => z.id === id) : undefined;
      if (w && !location.hash) {
        const cp = ctx.save.get<Spot | null>(`checkpoint.${w.id}`, null);
        const at = cp ?? { ...w.entry, y: undefined };
        ctx.bus.emit('player.revive', { x: at.x, y: at.y, z: at.z, yaw: w.entry.yaw });
        if (cp) ctx.bus.emit('player.checkpoint', cp);
        ctx.hud.toast(cp ? `🚩 ${w.name}: back at your last checkpoint` : `${w.name}: from the start`, 2500);
      }
    });

    ctx.onFrame((_a, dt) => {
      if (ctx.state.get('mode') !== 'god') return;
      const a = ctx.actions;
      const move = ctx.camera.toWorld(a.axis('player.back', 'player.forward'), a.axis('player.left', 'player.right'));
      const speed = FLY_SPEED * (a.isDown('player.dash') ? 2.5 : 1);
      ghost.position.x += move.x * speed * dt;
      ghost.position.z += move.z * speed * dt;
      // Q / E (or the ▲▼ buttons): lift above the ground. Then glide with the ground.
      lift = Math.min(LIFT_RANGE.max, Math.max(LIFT_RANGE.min, lift + a.axis('god.down', 'god.up') * LIFT_SPEED * dt));
      const ground = groundY(ghost.position.x, ghost.position.z);
      // Q stops at the sea, so E answers at once (no lift "owed" below the water).
      if (ground !== null) lift = Math.max(lift, FLOOR_Y - ground);
      if (ground !== null)
        ghost.position.y += (Math.max(FLOOR_Y, ground + lift) - ghost.position.y) * Math.min(1, dt * 5);
      ui.update(ghost.position);
    });

    // First visit: a little joke that is also the fastest way around.
    const showIntro = () =>
      setTimeout(() => {
        closeIntro = ctx.hud.popup(
          `<div class="intro-ghost">👻</div><div><b>Psst…</b> press <kbd>K</kbd> to become a god.<small>Fly anywhere and open everything with one click.</small></div>`,
          {
            className: 'intro',
            autoClose: 9000,
            onClose: () => {
              closeIntro = null;
              ctx.save.set('intro.seen', true);
              ctx.bus.emit('intro.done');
            },
          },
        );
      }, 900);
    // After the controls tutorial (first visit), or right away if it's already done.
    if (!ctx.save.get('intro.seen', false)) {
      if (ctx.save.get('tutorial.seen', false)) showIntro();
      else ctx.bus.on('tutorial.done', showIntro);
    }
  },
};

/** The sidebar of places, and clicking the content rings themselves. */
class GodUi {
  onPlace: (p: Place) => void = () => {};
  /** A door ring was clicked: fly the camera to where it leads. */
  onDoor: (to: { x: number; z: number; yaw: number }) => void = () => {};
  /** Right/middle drag: move the map by this many meters (camera-relative forward, right). */
  onPan: (forward: number, right: number) => void = () => {};
  private readonly ctx: GameContext;
  private readonly side: HTMLElement;
  /** Hover label over a ring. */
  private readonly tip: HTMLDivElement;
  private readonly rings: { spot: Interactable; x: number; y: number; r: number; depth: number }[] = [];
  private pointer: { x: number; y: number } | null = null;
  private active = false;
  private readonly world = new Vector3();
  private readonly screen = new Vector3();

  constructor(ctx: GameContext, descend: () => void) {
    this.ctx = ctx;
    this.side = document.createElement('aside');
    this.side.className = 'god-side';
    this.side.hidden = true;
    this.tip = document.createElement('div');
    this.tip.className = 'god-tip';
    this.tip.hidden = true;
    document.body.append(this.tip, this.side);
    this.listen();
    ctx.state.watch('places', (places) => this.renderPlaces(places, descend));
  }

  show(on: boolean): void {
    this.active = on;
    this.side.hidden = !on;
    document.body.classList.toggle('god-mode', on);
    // Phones: start with the places list open; it folds away when you pick one (or tap Places).
    this.openList(on);
    if (!on) this.hover(-1e4, -1e4);
  }

  private renderPlaces(places: Place[], descend: () => void): void {
    const groups = new Map<string, Place[]>();
    for (const p of places) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
    this.side.innerHTML = `
      <header><span class="god-eye">👁</span><div><b>God view</b><small>Fly over the town and worlds</small></div>
        <button type="button" class="god-toggle" aria-expanded="false">📍 Places</button></header>
      <nav></nav>
      <footer>
        <div class="god-lift">
          <button type="button" class="game-btn" data-lift="god.up" title="Camera up (E)">▲ Up</button>
          <button type="button" class="game-btn" data-lift="god.down" title="Camera down (Q)">▼ Down</button>
        </div>
        <button type="button" class="game-btn descend">⬇ Descend here <kbd>K</kbd></button>
      </footer>`;
    const nav = this.side.querySelector('nav')!;
    for (const [group, list] of groups) {
      const h = document.createElement('h4');
      h.textContent = group;
      nav.appendChild(h);
      for (const p of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'god-place';
        b.innerHTML = `<span>${p.icon}</span>${escape(p.label)}`;
        b.addEventListener('click', () => {
          b.blur();
          this.openList(false); // phones: get the list out of the way to see the place
          this.onPlace(p);
        });
        nav.appendChild(b);
      }
    }
    this.side.querySelector('.descend')!.addEventListener('click', () => descend());
    // Hold to move up or down (mouse or finger).
    for (const b of this.side.querySelectorAll<HTMLButtonElement>('[data-lift]')) {
      const action = b.dataset.lift!;
      const stop = () => this.ctx.actions.hold(action, 0);
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId);
        this.ctx.actions.hold(action, 1);
      });
      b.addEventListener('pointerup', stop);
      b.addEventListener('pointercancel', stop);
      b.addEventListener('lostpointercapture', stop);
    }
    // Phones: the list can fold away (only the header and Descend show), to see more of the town.
    this.side
      .querySelector('.god-toggle')!
      .addEventListener('click', () => this.openList(!this.side.classList.contains('open')));
  }

  private openList(open: boolean): void {
    this.side.classList.toggle('open', open);
    document.body.classList.toggle('god-list', open); // phones: the list gets the camera pad's room
    this.side.querySelector('.god-toggle')?.setAttribute('aria-expanded', String(open));
  }

  /** Each frame: where every content ring near the camera is on screen (for hover and click). */
  update(focus: Vector3): void {
    const { scene, camera, engine } = this.ctx;
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    const vp = camera.camera.viewport.toGlobal(w, h);
    const transform = scene.getTransformMatrix();
    this.rings.length = 0;
    for (const spot of this.ctx.interactions.all()) {
      if (spot.kind === 'door' && !spot.to) continue;
      const { x, y, z } = spot.position;
      if (Math.hypot(x - focus.x, z - focus.z) > RING_RANGE) continue;
      this.world.set(x, y + 0.05, z);
      Vector3.ProjectToRef(this.world, Matrix.IdentityReadOnly, transform, vp, this.screen);
      if (this.screen.z < 0 || this.screen.z > 1) continue;
      const sx = this.screen.x;
      const sy = this.screen.y;
      // On-screen size of the ring: project its edge too.
      let r = 0;
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
      ] as const) {
        this.world.set(x + dx * spot.radius, y + 0.05, z + dz * spot.radius);
        Vector3.ProjectToRef(this.world, Matrix.IdentityReadOnly, transform, vp, this.screen);
        r = Math.max(r, Math.hypot(this.screen.x - sx, this.screen.y - sy));
      }
      this.rings.push({ spot, x: sx, y: sy, r: Math.max(r, 24), depth: this.screen.z });
    }
    if (this.pointer) this.hover(this.pointer.x, this.pointer.y);
  }

  /** The ring under the pointer (canvas pixels), nearest to the camera first. */
  private ringAt(x: number, y: number): Interactable | null {
    let best: { spot: Interactable; depth: number } | null = null;
    for (const r of this.rings) {
      if (Math.hypot(x - r.x, y - r.y) <= r.r && (!best || r.depth < best.depth)) best = r;
    }
    return best?.spot ?? null;
  }

  private hover(x: number, y: number): void {
    const spot = this.active ? this.ringAt(x, y) : null;
    const canvas = this.ctx.engine.getRenderingCanvas();
    if (canvas) canvas.style.cursor = spot ? 'pointer' : '';
    this.tip.hidden = !spot;
    if (!spot) return;
    const k = canvas ? canvas.clientWidth / this.ctx.engine.getRenderWidth() : 1;
    const seen = spot.kind !== 'door' && this.ctx.interactions.isSeen(spot.id);
    this.tip.textContent = `${seen ? '✔ ' : ''}${spot.label}`;
    this.tip.style.transform = `translate(${x * k}px, ${y * k}px)`;
  }

  /** Click a ring (not a camera drag) to open what it holds. */
  private listen(): void {
    const canvas = this.ctx.engine.getRenderingCanvas();
    if (!canvas) return;
    const toCanvas = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const k = this.ctx.engine.getRenderWidth() / rect.width;
      return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k };
    };
    let down: { x: number; y: number } | null = null;
    let pan: { x: number; y: number } | null = null;
    canvas.addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => {
      this.pointer = toCanvas(e);
      if (!pan) return;
      if (!this.active || !(e.buttons & 6)) {
        pan = null;
        canvas.style.cursor = '';
        return;
      }
      const k = this.ctx.camera.metersPerPixel();
      // Grab the ground: dragging down pulls the map toward you, so the view goes forward.
      this.onPan((this.pointer.y - pan.y) * k, -(this.pointer.x - pan.x) * k);
      pan = this.pointer;
    });
    canvas.addEventListener('pointerleave', () => {
      this.pointer = null;
      this.hover(-1e4, -1e4);
    });
    canvas.addEventListener('pointerdown', (e) => {
      down = toCanvas(e);
      if (this.active && (e.button === 1 || e.button === 2)) {
        pan = down;
        canvas.style.cursor = 'grabbing';
        e.preventDefault();
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      const p = toCanvas(e);
      const click = e.button === 0 && down && Math.hypot(p.x - down.x, p.y - down.y) < 6;
      down = null;
      if (pan && !(e.buttons & 6)) {
        pan = null;
        canvas.style.cursor = '';
      }
      if (!click || !this.active) return;
      const spot = this.ringAt(p.x, p.y);
      if (!spot) return;
      if (spot.kind === 'door' && spot.to) this.onDoor(spot.to);
      else this.ctx.interactions.use(spot);
    });
  }
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
