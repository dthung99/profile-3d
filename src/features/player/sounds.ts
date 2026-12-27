import type { Tone } from '../../engine/index.ts';

export const SOUNDS = {
  /** A soft whoosh: filtered noise sweeping down, plus a low swoop. */
  dash: [
    { noise: true, from: 2400, to: 500, dur: 0.22, vol: 0.09 },
    { wave: 'sine', from: 520, to: 180, dur: 0.18, vol: 0.05 },
  ],
  hurt: [{ wave: 'square', from: 300, to: 90, dur: 0.25, vol: 0.12 }],
  shield: [{ wave: 'triangle', from: 900, to: 1500, dur: 0.15, vol: 0.12 }],
  die: [
    { wave: 'square', from: 400, to: 300, dur: 0.18, vol: 0.12 },
    { wave: 'square', from: 300, to: 200, dur: 0.18, vol: 0.12, delay: 0.18 },
    { wave: 'square', from: 200, to: 70, dur: 0.5, vol: 0.12, delay: 0.36 },
  ],
} satisfies Record<string, Tone[]>;
