import type { Tone } from '../../engine/index.ts';

export const SOUNDS = {
  coin: [
    { wave: 'square', from: 988, dur: 0.07, vol: 0.07 },
    { wave: 'square', from: 1319, dur: 0.18, vol: 0.07, delay: 0.07 },
  ],
  buy: [
    { wave: 'triangle', from: 523, dur: 0.1, vol: 0.12 },
    { wave: 'triangle', from: 659, dur: 0.1, vol: 0.12, delay: 0.1 },
    { wave: 'triangle', from: 784, dur: 0.1, vol: 0.12, delay: 0.2 },
    { wave: 'triangle', from: 1047, dur: 0.25, vol: 0.12, delay: 0.3 },
  ],
  badge: [
    { wave: 'triangle', from: 784, dur: 0.12, vol: 0.14 },
    { wave: 'triangle', from: 1175, dur: 0.12, vol: 0.14, delay: 0.12 },
    { wave: 'triangle', from: 1568, dur: 0.35, vol: 0.14, delay: 0.24 },
  ],
  nope: [{ wave: 'square', from: 180, to: 140, dur: 0.18, vol: 0.08 }],
  swish: [{ from: 1800, to: 400, dur: 0.15, vol: 0.06, noise: true }],
  slash: [
    { from: 3000, to: 600, dur: 0.15, vol: 0.08, noise: true },
    { wave: 'square', from: 220, to: 110, dur: 0.1, vol: 0.06 },
  ],
  bonk: [{ wave: 'square', from: 260, to: 80, dur: 0.15, vol: 0.12 }],
  slam: [
    { from: 600, to: 60, dur: 0.45, vol: 0.2, noise: true },
    { wave: 'sine', from: 120, to: 40, dur: 0.4, vol: 0.2 },
  ],
  zap: [{ wave: 'sawtooth', from: 1400, to: 300, dur: 0.22, vol: 0.06 }],
  fireball: [
    { wave: 'sawtooth', from: 300, to: 120, dur: 0.18, vol: 0.05 },
    { from: 2500, to: 600, dur: 0.2, vol: 0.04, noise: true },
  ],
  zapSmall: [{ wave: 'sawtooth', from: 2000, to: 800, dur: 0.1, vol: 0.04 }],
  frost: [
    { wave: 'triangle', from: 1800, to: 2600, dur: 0.25, vol: 0.06 },
    { from: 5000, to: 2000, dur: 0.3, vol: 0.05, noise: true },
  ],
  hook: [{ wave: 'square', from: 300, to: 900, dur: 0.18, vol: 0.08 }],
  equip: [{ wave: 'triangle', from: 660, to: 990, dur: 0.12, vol: 0.1 }],
} satisfies Record<string, Tone[]>;
