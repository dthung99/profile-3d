import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Feature, GameContext, Interactable } from '../../engine/index.ts';
import type { Place } from '../../contracts/game.ts';

/** Free camera speed (m/s); hold the run key (double-tap) for more. */
const FLY_SPEED = 22;
/** Content rings farther than this from the camera's focus get no button. */
const RING_RANGE = 48;
const GOD_VIEW = { zoom: 24, maxZoom: 50, beta: 0.9 };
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

    const enter = () => {
      const f = ctx.camera.focus();
      ghost.position.set(f.x, 1, f.z);
      ctx.camera.follow(ghost, 0);
      ctx.camera.setView(GOD_VIEW);
      ctx.interactions.enabled = false;
      ctx.state.set('mode', 'god');
      ui.show(true);
    };

    const descend = () => {
      if (ctx.state.get('mode') !== 'god') return;
      if (ctx.panel.isOpen) ctx.panel.close();
      ui.show(false);
      void ctx.transition(() => {
        const cam = ctx.camera.camera;
        const yaw = Math.atan2(-Math.cos(cam.alpha), -Math.sin(cam.alpha)); // face away from the camera
        ctx.bus.emit('player.revive', { x: ghost.position.x, z: ghost.position.z, yaw });
        const node = ctx.actor.get()?.node;
        if (node) ctx.camera.follow(node);
        ctx.interactions.enabled = true;
        ctx.state.set('mode', 'play');
      });
    };

    ui.onPlace = (p) =>
      void ctx.transition(() => {
        ghost.position.set(p.x, 1, p.z);
        ctx.camera.setBehind(p.yaw);
      });

    ctx.onFrame((_a, dt) => {
      if (ctx.state.get('mode') !== 'god') return;
      const a = ctx.actions;
      const move = ctx.camera.toWorld(a.axis('player.back', 'player.forward'), a.axis('player.left', 'player.right'));
      const speed = FLY_SPEED * (a.isDown('player.dash') ? 2.5 : 1);
      ghost.position.x += move.x * speed * dt;
      ghost.position.z += move.z * speed * dt;
      ui.update(ghost.position);
    });

    // First visit: a little joke that is also the fastest way around.
    if (!ctx.save.get('intro.seen', false)) {
      setTimeout(() => {
        closeIntro = ctx.hud.popup(
          `<div class="intro-ghost">👻</div><div><b>Psst…</b> press <kbd>K</kbd> to become a god.<small>Fly anywhere and open everything with one click.</small></div>`,
          {
            className: 'intro',
            onClose: () => {
              closeIntro = null;
              ctx.save.set('intro.seen', true);
              ctx.bus.emit('intro.done');
            },
          },
        );
      }, 900);
    }
  },
};

/** The sidebar of places and the clickable ring buttons. */
class GodUi {
  onPlace: (p: Place) => void = () => {};
  private readonly ctx: GameContext;
  private readonly side: HTMLElement;
  private readonly layer: HTMLDivElement;
  private readonly pins = new Map<string, HTMLButtonElement>();
  private readonly world = new Vector3();
  private readonly screen = new Vector3();

  constructor(ctx: GameContext, descend: () => void) {
    this.ctx = ctx;
    this.side = document.createElement('aside');
    this.side.className = 'god-side';
    this.side.hidden = true;
    this.layer = document.createElement('div');
    this.layer.className = 'god-pins';
    this.layer.hidden = true;
    document.body.append(this.layer, this.side);
    ctx.state.watch('places', (places) => this.renderPlaces(places, descend));
  }

  show(on: boolean): void {
    this.side.hidden = this.layer.hidden = !on;
    document.body.classList.toggle('god-mode', on);
    if (on) for (const pin of this.pins.values()) this.mark(pin);
  }

  private renderPlaces(places: Place[], descend: () => void): void {
    const groups = new Map<string, Place[]>();
    for (const p of places) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
    this.side.innerHTML = `
      <header><span class="god-eye">👁</span><div><b>God view</b><small>Arrows fly · click a ring to read</small></div></header>
      <nav></nav>
      <footer><button type="button" class="game-btn descend">⬇ Descend here <kbd>K</kbd></button></footer>`;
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
          this.onPlace(p);
        });
        nav.appendChild(b);
      }
    }
    this.side.querySelector('.descend')!.addEventListener('click', () => descend());
  }

  /** Each frame: place a button over every content ring near the camera. */
  update(focus: Vector3): void {
    const { scene, camera, engine } = this.ctx;
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    const vp = camera.camera.viewport.toGlobal(w, h);
    const transform = scene.getTransformMatrix();
    const scaleX = this.layer.clientWidth / w;
    const scaleY = this.layer.clientHeight / h;
    const seen = new Set<string>();
    for (const spot of this.ctx.interactions.all()) {
      if (spot.kind === 'door') continue;
      const d = Math.hypot(spot.position.x - focus.x, spot.position.z - focus.z);
      if (d > RING_RANGE) continue;
      this.world.set(spot.position.x, spot.position.y + 0.2, spot.position.z);
      Vector3.ProjectToRef(this.world, Matrix.IdentityReadOnly, transform, vp, this.screen);
      if (this.screen.z < 0 || this.screen.z > 1) continue;
      seen.add(spot.id);
      const pin = this.pin(spot);
      pin.style.transform = `translate(${this.screen.x * scaleX}px, ${this.screen.y * scaleY}px)`;
    }
    for (const [id, pin] of this.pins) pin.hidden = !seen.has(id);
  }

  private pin(spot: Interactable): HTMLButtonElement {
    let pin = this.pins.get(spot.id);
    if (pin) return pin;
    pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'god-pin';
    pin.innerHTML = `<i></i><span>${escape(spot.label)}</span>`;
    pin.addEventListener('click', () => {
      pin!.blur();
      this.ctx.interactions.use(spot);
      this.mark(pin!);
    });
    pin.dataset.id = spot.id;
    this.mark(pin);
    this.layer.appendChild(pin);
    this.pins.set(spot.id, pin);
    return pin;
  }

  private mark(pin: HTMLButtonElement): void {
    pin.classList.toggle('seen', this.ctx.interactions.isSeen(pin.dataset.id ?? ''));
  }
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
