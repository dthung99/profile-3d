import type { Feature, Tone } from '../../engine/index.ts';
import '../../contracts/game.ts';

/** One lesson: what to do (keyboard and touch wording) and how we know you did it. */
interface Lesson {
  icon: string;
  title: string;
  keys: string;
  touch: string;
  /** How far along this lesson is, 0..1 (done at 1). Called every frame. */
  progress(p: Progress): number;
}

interface Progress {
  walked: number;
  turned: number;
  /** Seconds spent in each player state since this lesson began. */
  time: Record<string, number>;
  /** X was pressed (a weapon may turn the heavy hit into a swing). */
  heavyKey?: boolean;
}

const LESSONS: Lesson[] = [
  {
    icon: '🚶',
    title: 'Walk around',
    keys: '<kbd data-code="ArrowLeft">←</kbd><kbd data-code="ArrowUp">↑</kbd><kbd data-code="ArrowDown">↓</kbd><kbd data-code="ArrowRight">→</kbd> to walk',
    touch: 'Touch the left side and drag to walk',
    progress: (p) => p.walked / 5,
  },
  {
    icon: '🎥',
    title: 'Look around',
    keys: '<kbd data-code="KeyA">A</kbd> <kbd data-code="KeyD">D</kbd> turn the camera, <kbd data-code="KeyW">W</kbd> <kbd data-code="KeyS">S</kbd> tilt it (or drag with the mouse)',
    touch: 'Drag on the right side to turn the camera',
    progress: (p) => p.turned / 1.2,
  },
  {
    icon: '🏃',
    title: 'Run',
    keys: 'Double-tap an arrow and hold it to run',
    touch: 'Drag the stick all the way out to run',
    progress: (p) => (p.time.run ?? 0) / 0.8,
  },
  {
    icon: '⤒',
    title: 'Jump',
    keys: '<kbd data-code="Space">Space</kbd> to jump (hold it for a higher jump)',
    touch: 'Tap <b>Jump</b>',
    progress: (p) => (p.time.air ?? 0) / 0.3,
  },
  {
    icon: '💨',
    title: 'Dash',
    keys: '<kbd data-code="KeyZ">Z</kbd> to dash: quick, and great for dodging',
    touch: 'Tap <b>Dash</b>',
    progress: (p) => ((p.time.dash ?? 0) > 0 ? 1 : 0),
  },
  {
    icon: '👊',
    title: 'Fight',
    keys: '<kbd data-code="KeyC">C</kbd> to hit, then <kbd data-code="KeyX">X</kbd> for a heavy hit: try both',
    touch: 'Tap <b>Hit</b>, then <b>Heavy</b>: try both',
    // Both: a normal hit (punch or weapon swing) and a heavy one, half the bar each.
    progress: (p) =>
      ((p.time.punch ?? 0) + (p.time.swing ?? 0) + (p.time.move ?? 0) > 0.15 ? 0.5 : 0) +
      ((p.time.heavy ?? 0) > 0.15 || p.heavyKey ? 0.5 : 0),
  },
];

const SOUNDS = {
  step: [
    { wave: 'triangle', from: 660, dur: 0.09, vol: 0.07 },
    { wave: 'triangle', from: 990, dur: 0.16, vol: 0.07, delay: 0.08 },
  ],
  done: [
    { wave: 'triangle', from: 523, dur: 0.12, vol: 0.08 },
    { wave: 'triangle', from: 659, dur: 0.12, vol: 0.08, delay: 0.1 },
    { wave: 'triangle', from: 784, dur: 0.12, vol: 0.08, delay: 0.2 },
    { wave: 'triangle', from: 1047, dur: 0.4, vol: 0.09, delay: 0.3 },
  ],
} satisfies Record<string, Tone[]>;

/**
 * First visit: a short card at the bottom teaches the controls one at a time (walk, look, run,
 * jump, dash, fight). The keys light up as you press them, a bar fills as you do it, and each
 * step ends on a green "Nice!" before the next slides in. Skip any time; ⚙️ can replay it.
 */
export const tutorialFeature: Feature = {
  name: 'tutorial',
  setup(ctx) {
    let card: HTMLDivElement | null = null;
    let lesson = -1;
    let prog: Progress = { walked: 0, turned: 0, time: {} };
    let last: { x: number; z: number; alpha: number; beta: number } | null = null;
    /** Seconds left of the green "Nice!" between two lessons (nothing counts meanwhile). */
    let cheer = 0;
    let bar: HTMLElement | null = null;

    // The card's keys light up while held.
    const light = (e: KeyboardEvent, on: boolean) => {
      card?.querySelectorAll<HTMLElement>(`kbd[data-code="${e.code}"]`).forEach((k) => k.classList.toggle('down', on));
    };
    addEventListener('keydown', (e) => {
      light(e, true);
      if (e.code === 'KeyX') prog.heavyKey = true;
    });
    addEventListener('keyup', (e) => light(e, false));
    addEventListener('blur', () => card?.querySelectorAll('kbd.down').forEach((k) => k.classList.remove('down')));

    const finish = (skipped: boolean) => {
      if (!card) return;
      const el = card;
      card = null;
      lesson = -1;
      ctx.save.set('tutorial.seen', true);
      if (!skipped) {
        el.innerHTML = `<div class="tut-icon">🎉</div><div class="tut-body"><b>You're ready!</b>
          <small>Walk up to a door and press <kbd>Enter</kbd> to go in. Break things for coins.</small></div>`;
        ctx.sfx.play(...SOUNDS.done);
        setTimeout(() => close(el), 3500);
      } else close(el);
      ctx.bus.emit('tutorial.done');
    };
    const close = (el: HTMLElement) => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    };
    const show = () => {
      if (!card) return;
      const l = LESSONS[lesson]!;
      const touch = document.body.classList.contains('touch');
      const dots = LESSONS.map((_, i) => `<i class="${i < lesson ? 'on' : i === lesson ? 'now' : ''}"></i>`).join('');
      card.innerHTML = `<div class="tut-icon">${l.icon}</div>
        <div class="tut-body">
          <span class="tut-step">Controls ${lesson + 1}/${LESSONS.length}</span>
          <b>${l.title}</b>
          <small>${touch ? l.touch : l.keys}</small>
          <span class="tut-bar"><i></i></span>
          <span class="tut-dots">${dots}</span>
        </div>
        <button type="button" class="tut-skip">Skip</button>`;
      card.querySelector('.tut-skip')!.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).blur();
        finish(true);
      });
      bar = card.querySelector<HTMLElement>('.tut-bar i');
      card.classList.remove('pop', 'done');
      void card.offsetWidth; // restart the little pop animation
      card.classList.add('pop');
    };
    const start = () => {
      card?.remove();
      card = document.createElement('div');
      card.className = 'tutorial';
      document.body.appendChild(card);
      lesson = 0;
      cheer = 0;
      prog = { walked: 0, turned: 0, time: {} };
      last = null;
      show();
    };

    // First visit: start a moment after the welcome screen is gone.
    let wait = ctx.save.get('tutorial.seen', false) ? -1 : 1.2;
    ctx.onFrame((_a, dt) => {
      if (wait > 0 && document.querySelector('#loading:not(.done)') === null) {
        wait -= dt;
        if (wait <= 0) start();
      }
      if (lesson < 0 || ctx.state.get('mode') !== 'play') return;
      if (cheer > 0) {
        cheer -= dt;
        if (cheer > 0) return;
        lesson++;
        prog = { walked: 0, turned: 0, time: {} };
        if (lesson >= LESSONS.length) return finish(false);
        last = null;
        show();
        return;
      }
      const p = ctx.actor.get()?.position();
      if (!p) return;
      const { alpha, beta } = ctx.camera.camera;
      if (last) {
        prog.walked += Math.min(1, Math.hypot(p.x - last.x, p.z - last.z));
        prog.turned += Math.abs(alpha - last.alpha) + Math.abs(beta - last.beta) * 2; // tilting counts too
      }
      last = { x: p.x, z: p.z, alpha, beta };
      const st = ctx.state.get('playerState') ?? 'idle';
      prog.time[st] = (prog.time[st] ?? 0) + dt;
      const f = Math.min(1, LESSONS[lesson]!.progress(prog));
      if (bar) bar.style.transform = `scaleX(${f})`;
      if (f < 1 || !card) return;
      // Done: a green "Nice!" for a moment, then the next lesson.
      cheer = 1;
      ctx.sfx.play(...SOUNDS.step);
      card.classList.add('done');
      card.querySelector('.tut-icon')!.textContent = '✓';
      card.querySelector('.tut-body b')!.textContent = 'Nice!';
      card.querySelector('.tut-dots i.now')?.classList.replace('now', 'on');
    });

    ctx.hud.setting({
      id: 'tutorial',
      label: '🎓 Controls tutorial',
      kind: 'button',
      button: 'Play again',
      order: 6,
      onClick: () => {
        ctx.panel.close();
        start();
      },
    });
  },
};
