import type { Tone } from '../../engine/index.ts';

export const SOUNDS = {
  /** A soft whoosh: filtered noise sweeping down, plus a low swoop. */
  dash: [
    { noise: true, from: 2400, to: 500, dur: 0.22, vol: 0.09 },
    { wave: 'sine', from: 520, to: 180, dur: 0.18, vol: 0.05 },
  ],
  /** Heavy attack wind-up. */
  charge: [{ wave: 'sawtooth', from: 120, to: 420, dur: 0.34, vol: 0.06 }],
  /** Bare-hands heavy slam. */
  slam: [
    { wave: 'sine', from: 110, to: 35, dur: 0.3, vol: 0.22 },
    { noise: true, from: 900, to: 120, dur: 0.3, vol: 0.14 },
  ],
  /** Critical hit: a bright ding on top of the smack. */
  crit: [
    { wave: 'square', from: 140, to: 40, dur: 0.16, vol: 0.16 },
    { wave: 'triangle', from: 1400, to: 1900, dur: 0.18, vol: 0.12 },
    { wave: 'triangle', from: 2100, to: 2600, dur: 0.14, vol: 0.08, delay: 0.06 },
  ],
  /** Punch whoosh. */
  swing: [{ noise: true, from: 3000, to: 900, dur: 0.12, vol: 0.06 }],
  /** Punch connects. */
  thwack: [
    { wave: 'square', from: 180, to: 60, dur: 0.09, vol: 0.14 },
    { noise: true, from: 1800, to: 300, dur: 0.08, vol: 0.12 },
  ],
  /** Combo finisher connects. */
  smack: [
    { wave: 'square', from: 140, to: 40, dur: 0.16, vol: 0.16 },
    { noise: true, from: 2500, to: 200, dur: 0.18, vol: 0.16 },
  ],
  hurt: [{ wave: 'square', from: 300, to: 90, dur: 0.25, vol: 0.12 }],
  shield: [{ wave: 'triangle', from: 900, to: 1500, dur: 0.15, vol: 0.12 }],
  die: [
    { wave: 'square', from: 400, to: 300, dur: 0.18, vol: 0.12 },
    { wave: 'square', from: 300, to: 200, dur: 0.18, vol: 0.12, delay: 0.18 },
    { wave: 'square', from: 200, to: 70, dur: 0.5, vol: 0.12, delay: 0.36 },
  ],
} satisfies Record<string, Tone[]>;
