import type { Sfx, Tone } from '../../engine/index.ts';
import type { PlayerSnapshot } from './PlayerSim.ts';

/** What the feet are on: each sounds different. */
export type Surface = 'grass' | 'stone' | 'wood' | 'snow' | 'ice' | 'sand' | 'ash';

const STEP: Record<Surface, Tone[]> = {
  grass: [
    { noise: true, from: 900, to: 300, dur: 0.09, vol: 0.045 },
    { wave: 'sine', from: 120, to: 70, dur: 0.05, vol: 0.03 },
  ],
  stone: [
    { noise: true, band: 'bandpass', q: 1.5, from: 2200, to: 1200, dur: 0.05, vol: 0.05 },
    { wave: 'triangle', from: 220, to: 110, dur: 0.04, vol: 0.025 },
  ],
  wood: [
    { wave: 'sine', from: 170, to: 95, dur: 0.09, vol: 0.06 },
    { noise: true, band: 'bandpass', q: 2, from: 900, to: 600, dur: 0.06, vol: 0.035 },
  ],
  snow: [{ noise: true, from: 1600, to: 500, dur: 0.14, vol: 0.05, attack: 0.03 }],
  ice: [
    { noise: true, band: 'highpass', from: 5000, to: 3500, dur: 0.04, vol: 0.03 },
    { wave: 'triangle', from: 1400, to: 1100, dur: 0.05, vol: 0.012 },
  ],
  sand: [{ noise: true, band: 'bandpass', q: 0.7, from: 1800, to: 900, dur: 0.1, vol: 0.035, attack: 0.02 }],
  ash: [
    { noise: true, band: 'bandpass', from: 1200, to: 700, dur: 0.08, vol: 0.045 },
    { noise: true, band: 'highpass', from: 4000, dur: 0.03, vol: 0.015 },
  ],
};

const SOUNDS = {
  jump: [
    { wave: 'sine', from: 260, to: 520, dur: 0.12, vol: 0.05 },
    { noise: true, band: 'bandpass', from: 1200, to: 2400, dur: 0.1, vol: 0.025 },
  ],
  airJump: [
    { wave: 'triangle', from: 520, to: 1040, dur: 0.14, vol: 0.05 },
    { wave: 'triangle', from: 780, to: 1560, dur: 0.12, vol: 0.03, delay: 0.03 },
    { noise: true, band: 'highpass', from: 2500, to: 5000, dur: 0.16, vol: 0.03 },
  ],
  sizzle: [
    { noise: true, band: 'highpass', from: 3000, to: 6000, dur: 0.5, vol: 0.07 },
    { noise: true, from: 300, to: 80, dur: 0.3, vol: 0.1 },
  ],
  boing: [
    { wave: 'sine', from: 180, to: 720, dur: 0.28, vol: 0.08 },
    { wave: 'triangle', from: 360, to: 1440, dur: 0.2, vol: 0.03 },
  ],
  flap: [{ noise: true, from: 700, to: 200, dur: 0.18, vol: 0.05, attack: 0.05 }],
  heartbeat: [
    { wave: 'sine', from: 70, to: 50, dur: 0.12, vol: 0.14 },
    { wave: 'sine', from: 65, to: 45, dur: 0.14, vol: 0.11, delay: 0.2 },
  ],
} satisfies Record<string, Tone[]>;

/** The world id (or null in town) and position → what you walk on. */
export function surfaceAt(world: string | null, x: number, onIce: boolean): Surface {
  if (onIce) return 'ice';
  if (x > 500) return 'wood'; // house rooms are built far east
  if (world === 'frost') return 'snow';
  if (world === 'ember') return 'ash';
  if (world === 'canyon') return 'sand';
  if (world === 'sky') return 'stone';
  return Math.abs(x) < 7 ? 'stone' : 'grass'; // the road and pavements, or the grass around them
}

/**
 * The player's body sounds: footsteps by surface, jumps, landings, lava and springs, wing flaps
 * and a heartbeat on the last heart.
 */
export class BodySounds {
  private stride = 0;
  private flap = 0;
  private beat = 0;

  update(
    sfx: Sfx,
    s: PlayerSnapshot,
    cues: { jumped: 0 | 1 | 2; impact: number; bounced: 'lava' | 'spring' | null },
    moved: number,
    surface: Surface,
    hearts: { hp: number; max: number },
    dt: number,
  ): void {
    const walking = (s.state === 'walk' || s.state === 'run') && moved > 0.005;
    if (walking) {
      this.stride += moved;
      const len = s.state === 'run' ? 1.9 : 1.3;
      if (this.stride >= len) {
        this.stride -= len;
        sfx.play(...STEP[surface]);
      }
    } else this.stride = 0.9; // the first step after standing still comes quickly

    if (cues.jumped === 1) sfx.play(...SOUNDS.jump, ...STEP[surface]);
    if (cues.jumped === 2) sfx.play(...SOUNDS.airJump);
    if (cues.impact > 0) {
      const k = Math.min(1, cues.impact / 16);
      sfx.play(...STEP[surface], { wave: 'sine', from: 110, to: 45, dur: 0.15, vol: 0.04 + k * 0.14 });
      if (k > 0.85) sfx.play({ noise: true, from: 400, to: 80, dur: 0.3, vol: 0.12 });
    }
    if (cues.bounced) sfx.play(...(cues.bounced === 'lava' ? SOUNDS.sizzle : SOUNDS.boing));

    if (s.floating) {
      this.flap -= dt;
      if (this.flap <= 0) {
        this.flap = s.state === 'air' ? 0.34 : 0.5;
        sfx.play(...SOUNDS.flap);
      }
    } else this.flap = 0;

    if (hearts.hp === 1 && hearts.max > 1 && s.state !== 'dead') {
      this.beat -= dt;
      if (this.beat <= 0) {
        this.beat = 1.1;
        sfx.play(...SOUNDS.heartbeat);
      }
    } else this.beat = 0;
  }
}
