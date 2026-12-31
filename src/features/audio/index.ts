import type { AmbienceLayer, Feature, Mood, Tone } from '../../engine/index.ts';
import { worldAt } from '../../contracts/game.ts';

/** Where you are, for the music: the town, a house, one of the worlds, or a guardian fight. */
type Place = 'town' | 'room' | 'canyon' | 'sky' | 'frost' | 'ember' | 'boss';

const MAJOR_PENTA = [0, 2, 4, 7, 9];
const MINOR_PENTA = [0, 3, 5, 7, 10];

/** Every place's music (all generated, see engine/Music.ts). Quiet on purpose: it sits under the game. */
const MOODS: Record<Place, Mood> = {
  // Sunny and easy: C major, I-vi-IV-V, plucks over a soft pad, light kick and hat.
  town: {
    bpm: 92,
    root: 60,
    scale: MAJOR_PENTA,
    chords: [
      [0, 4],
      [9, 3],
      [5, 4],
      [7, 4],
    ],
    pad: { wave: 'triangle', vol: 0.045, cutoff: 1300 },
    bass: { wave: 'triangle', vol: 0.08, steps: [0, 3, 4] },
    lead: { wave: 'triangle', vol: 0.045, octave: 1, density: 0.33 },
    bell: { vol: 0.025, density: 0.04 },
    drums: { kick: [0, 4], hat: [2, 6], vol: 0.1 },
  },
  // Inside a house: slower, softer, no drums.
  room: {
    bpm: 72,
    root: 65,
    scale: MAJOR_PENTA,
    chords: [
      [0, 4],
      [5, 4],
      [9, 3],
      [7, 4],
    ],
    pad: { wave: 'sine', vol: 0.06, cutoff: 900 },
    bass: { wave: 'sine', vol: 0.07, steps: [0] },
    lead: { wave: 'sine', vol: 0.04, octave: 1, density: 0.25 },
    bell: { vol: 0.03, density: 0.06 },
  },
  // Dusty and tribal: D minor pentatonic, toms.
  canyon: {
    bpm: 84,
    root: 62,
    scale: MINOR_PENTA,
    chords: [
      [0, 3],
      [-2, 4],
      [5, 4],
      [0, 3],
    ],
    pad: { wave: 'sawtooth', vol: 0.025, cutoff: 700 },
    bass: { wave: 'triangle', vol: 0.09, steps: [0, 3, 6] },
    lead: { wave: 'triangle', vol: 0.045, octave: 1, density: 0.3 },
    drums: { kick: [0], tom: [3, 6], vol: 0.13 },
  },
  // Airy and bright: G lydian, bells, a ticking hat.
  sky: {
    bpm: 100,
    root: 67,
    scale: [0, 2, 4, 6, 7, 9, 11],
    chords: [
      [0, 4],
      [2, 4],
      [0, 4],
      [7, 4],
    ],
    pad: { wave: 'sine', vol: 0.05, cutoff: 2400 },
    bass: { wave: 'sine', vol: 0.06, steps: [0, 4] },
    lead: { wave: 'sine', vol: 0.04, octave: 1, density: 0.38 },
    bell: { vol: 0.035, density: 0.12 },
    drums: { hat: [1, 3, 5, 7], vol: 0.09 },
  },
  // Cold and sparse: E minor, music-box notes high up.
  frost: {
    bpm: 68,
    root: 64,
    scale: MINOR_PENTA,
    chords: [
      [0, 3],
      [8, 4],
      [3, 4],
      [10, 4],
    ],
    pad: { wave: 'sine', vol: 0.06, cutoff: 1800 },
    bass: { wave: 'sine', vol: 0.06, steps: [0] },
    lead: { wave: 'sine', vol: 0.03, octave: 2, density: 0.2 },
    bell: { vol: 0.045, density: 0.1 },
  },
  // Hot and heavy: A phrygian, dark saw pad, pounding drums.
  ember: {
    bpm: 88,
    root: 57,
    scale: [0, 1, 3, 5, 7, 8, 10],
    chords: [
      [0, 3],
      [1, 4],
      [0, 3],
      [-2, 4],
    ],
    pad: { wave: 'sawtooth', vol: 0.03, cutoff: 600 },
    bass: { wave: 'sawtooth', vol: 0.06, steps: [0, 1, 4] },
    lead: { wave: 'square', vol: 0.02, octave: 0, density: 0.25 },
    drums: { kick: [0, 3, 4], tom: [6, 7], vol: 0.15 },
  },
  // A guardian: fast, driving eighths.
  boss: {
    bpm: 132,
    root: 57,
    scale: [0, 2, 3, 5, 7, 8, 10],
    chords: [
      [0, 3],
      [0, 3],
      [8, 4],
      [7, 4],
    ],
    pad: { wave: 'sawtooth', vol: 0.03, cutoff: 900 },
    bass: { wave: 'sawtooth', vol: 0.07, steps: [0, 1, 2, 3, 4, 5, 6, 7] },
    lead: { wave: 'square', vol: 0.025, octave: 1, density: 0.45 },
    drums: { kick: [0, 2, 4, 6], hat: [1, 3, 5, 7], tom: [7], vol: 0.16 },
  },
};

const AMBIENCE: Record<Exclude<Place, 'boss'>, AmbienceLayer[]> = {
  town: [
    { kind: 'wind', vol: 0.012, low: 300, high: 700 },
    { kind: 'birds', vol: 0.018, every: 5 },
  ],
  room: [],
  canyon: [{ kind: 'wind', vol: 0.03, low: 200, high: 500 }],
  sky: [{ kind: 'wind', vol: 0.05, low: 400, high: 1400 }],
  frost: [
    { kind: 'wind', vol: 0.04, low: 500, high: 1600 },
    { kind: 'creaks', vol: 0.03, every: 9 },
  ],
  ember: [
    { kind: 'rumble', vol: 0.09 },
    { kind: 'crackle', vol: 0.035, every: 1.2 },
  ],
};

const SOUNDS = {
  /** Fell into the sea: a splash. */
  splash: [
    { noise: true, band: 'bandpass', from: 1800, to: 300, dur: 0.6, vol: 0.12 },
    { noise: true, from: 500, to: 80, dur: 0.4, vol: 0.08 },
  ],
  /** Fell off a sky island: a long whoosh down. */
  fall: [{ noise: true, band: 'bandpass', from: 1800, to: 200, dur: 0.9, vol: 0.08, attack: 0.2 }],
  heal: [
    { wave: 'sine', from: 660, dur: 0.12, vol: 0.06 },
    { wave: 'sine', from: 880, dur: 0.12, vol: 0.06, delay: 0.08 },
    { wave: 'sine', from: 1320, dur: 0.3, vol: 0.06, delay: 0.16 },
  ],
  /** A relic or a reward item: a short fanfare. */
  fanfare: [
    { wave: 'triangle', from: 523, dur: 0.14, vol: 0.1 },
    { wave: 'triangle', from: 659, dur: 0.14, vol: 0.1, delay: 0.14 },
    { wave: 'triangle', from: 784, dur: 0.14, vol: 0.1, delay: 0.28 },
    { wave: 'triangle', from: 1047, dur: 0.7, vol: 0.11, delay: 0.42 },
    { wave: 'sine', from: 523, dur: 1.1, vol: 0.06, delay: 0.42 },
    { wave: 'sine', from: 784, dur: 1.1, vol: 0.05, delay: 0.42 },
  ],
  /** A guardian beaten. */
  victory: [
    { wave: 'triangle', from: 392, dur: 0.12, vol: 0.1 },
    { wave: 'triangle', from: 392, dur: 0.12, vol: 0.1, delay: 0.14 },
    { wave: 'triangle', from: 392, dur: 0.12, vol: 0.1, delay: 0.28 },
    { wave: 'triangle', from: 523, dur: 0.5, vol: 0.11, delay: 0.42 },
    { wave: 'triangle', from: 466, dur: 0.3, vol: 0.1, delay: 0.95 },
    { wave: 'triangle', from: 523, dur: 1, vol: 0.11, delay: 1.25 },
    { wave: 'sine', from: 262, dur: 1.4, vol: 0.06, delay: 1.25 },
  ],
  /** A guardian is back, or shows up: a low gong. */
  gong: [
    { wave: 'sine', from: 98, to: 92, dur: 2, vol: 0.12 },
    { wave: 'sine', from: 247, to: 240, dur: 1.4, vol: 0.04 },
    { noise: true, from: 500, to: 100, dur: 0.4, vol: 0.06 },
  ],
  doorOpen: [
    { wave: 'triangle', from: 200, to: 300, dur: 0.3, vol: 0.04 },
    { noise: true, band: 'bandpass', q: 3, from: 2600, dur: 0.04, vol: 0.05 },
  ],
  doorShut: [
    { noise: true, from: 420, to: 90, dur: 0.18, vol: 0.12, delay: 0.38 },
    { wave: 'sine', from: 120, to: 60, dur: 0.15, vol: 0.08, delay: 0.38 },
  ],
  click: [{ wave: 'sine', from: 1300, to: 1000, dur: 0.035, vol: 0.035 }],
} satisfies Record<string, Tone[]>;

/**
 * The game's soundtrack and ambience, picked from where you are, plus the sounds of things that
 * other features only announce on the bus (falls, heals, relics, guardians, doors, buttons).
 */
export const audioFeature: Feature = {
  name: 'audio',
  setup(ctx) {
    const { sfx, music } = ctx;
    let place: Place | null = null;
    let calm: Exclude<Place, 'boss'> | null = null;
    const where = (): Exclude<Place, 'boss'> => {
      const p = ctx.actor.get()?.position();
      if (!p) return 'town';
      if (p.x > 500) return 'room';
      const w = worldAt(ctx.state.get('worldZones') ?? [], p.x, p.z)?.id;
      return w === 'canyon' || w === 'sky' || w === 'frost' || w === 'ember' ? w : 'town';
    };
    const update = () => {
      const here = where();
      if (here !== calm) {
        calm = here;
        music.ambience(AMBIENCE[here]);
        sfx.space(here === 'room' ? 'room' : here === 'canyon' ? 'cave' : 'open');
      }
      const next: Place = ctx.state.get('bossFight') ? 'boss' : here;
      if (next === place) return;
      if (next === 'boss') sfx.play(...SOUNDS.gong);
      place = next;
      music.play(MOODS[next]);
    };

    // Ears follow the player; "right" is the camera's right, so sounds pan the way you see them.
    let since = 0;
    ctx.onFrame((_a, dt) => {
      const p = ctx.actor.get()?.position();
      if (p) {
        const a = ctx.camera.camera.alpha;
        Object.assign(sfx.ear, { x: p.x, y: p.y, z: p.z, rightX: -Math.sin(a), rightZ: Math.cos(a) });
      }
      since += dt;
      if (since > 0.5) {
        since = 0;
        update();
      }
    });
    ctx.state.watch('bossFight', update);

    ctx.bus.on('player.fell', () => sfx.play(...(where() === 'sky' ? SOUNDS.fall : SOUNDS.splash)));
    let lastHeal = 0;
    ctx.bus.on('player.heal', () => {
      const now = performance.now();
      if (now - lastHeal < 900) return;
      lastHeal = now;
      sfx.play(...SOUNDS.heal);
    });
    ctx.bus.on('gear.grant', () => sfx.play(...SOUNDS.fanfare));
    ctx.bus.on('creature.defeated', ({ kind }) => {
      if (kind === 'guardian') setTimeout(() => sfx.play(...SOUNDS.victory), 600);
    });
    ctx.bus.on('world.rearm', () => sfx.play(...SOUNDS.gong));

    // Doors: entering or leaving a house changes the address (#/projects …).
    addEventListener('hashchange', () => sfx.play(...SOUNDS.doorOpen, ...SOUNDS.doorShut));

    // Every button and toggle in the HUD and panels clicks softly.
    document.addEventListener(
      'click',
      (e) => {
        const t = e.target as Element | null;
        if (t?.closest?.('button, input[type="checkbox"], a')) sfx.play(...SOUNDS.click);
      },
      true,
    );
  },
};
