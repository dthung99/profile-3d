import type { Sfx } from './Sfx.ts';

/**
 * A piece of generated music: a key, a chord per bar, and which instruments play. Nothing is a
 * recording: every note is made here, so it costs no download and never loops the same way twice.
 */
export interface Mood {
  bpm: number;
  /** MIDI note of the key's root (60 = middle C). */
  root: number;
  /** The scale, in semitones from the root (e.g. major pentatonic [0, 2, 4, 7, 9]). */
  scale: readonly number[];
  /** One chord per bar, cycling: semitones from the root, and 3 (minor) or 4 (major) for its third. */
  chords: readonly (readonly [number, 3 | 4])[];
  /** Soft held chords. `cutoff` Hz darkens them. */
  pad?: { wave: OscillatorType; vol: number; cutoff: number };
  /** Root notes low down, on these eighth-note steps of the bar (0..7). */
  bass?: { wave: OscillatorType; vol: number; steps: readonly number[] };
  /** A plucked tune made up as it goes (short motifs that repeat and change). density 0..1. */
  lead?: { wave: OscillatorType; vol: number; octave: number; density: number };
  /** Sparse high bell notes. */
  bell?: { vol: number; density: number };
  /** Drums on eighth-note steps (0..7). */
  drums?: { kick?: readonly number[]; hat?: readonly number[]; tom?: readonly number[]; vol: number };
}

/** A sound bed under everything: wind, a low rumble, birds, crackling fire, drips. */
export type AmbienceLayer =
  | { kind: 'wind'; vol: number; low: number; high: number }
  | { kind: 'rumble'; vol: number }
  | { kind: 'birds' | 'crackle' | 'drips' | 'creaks'; vol: number; every: number };

const LOOKAHEAD = 0.3;
const FADE = 1.2;

/** Plays one Mood at a time (crossfading on change) and one ambience. */
export class Music {
  private readonly sfx: Sfx;
  private ac: AudioContext | null = null;
  private out: GainNode | null = null;
  private amb: GainNode | null = null;
  private mood: Mood | null = null;
  private next: Mood | null | undefined = undefined;
  private swapAt = 0;
  private stepAt = 0;
  private step = 0;
  private bar = 0;
  private motif: (number | null)[] = [];
  private beds: { layer: AmbienceLayer; stop: () => void }[] = [];
  private events: { layer: AmbienceLayer & { every: number }; at: number }[] = [];

  constructor(sfx: Sfx) {
    this.sfx = sfx;
    sfx.whenReady((ac) => {
      this.ac = ac;
      this.out = ac.createGain();
      this.out.gain.value = 0;
      this.out.connect(sfx.musicInput!);
      this.amb = ac.createGain();
      this.amb.connect(sfx.ambienceInput!);
      this.stepAt = ac.currentTime + 0.1;
      if (this.next === undefined) this.next = this.mood;
      this.mood = null;
      this.swapAt = ac.currentTime;
      const pending = this.beds.map((b) => b.layer);
      this.beds = [];
      this.ambience(pending);
      setInterval(() => this.tick(), 60);
    });
  }

  /** Change the music (null = silence). Fades out, then the new one fades in. */
  play(mood: Mood | null): void {
    if (mood === (this.next === undefined ? this.mood : this.next)) return;
    if (!this.ac || !this.out) {
      this.next = mood;
      return;
    }
    this.next = mood;
    const now = this.ac.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(0, now, FADE / 4);
    this.swapAt = now + FADE;
  }

  /** Change the sound bed (crossfades layer by layer). */
  ambience(layers: readonly AmbienceLayer[]): void {
    const ac = this.ac;
    if (!ac || !this.amb) {
      // Not started yet: remember for later.
      this.beds = layers.map((layer) => ({ layer, stop: () => undefined }));
      return;
    }
    for (const b of this.beds) b.stop();
    this.beds = [];
    this.events = [];
    for (const l of layers) {
      if (l.kind === 'wind' || l.kind === 'rumble') this.beds.push({ layer: l, stop: this.bed(ac, l) });
      else this.events.push({ layer: l, at: ac.currentTime + Math.random() * l.every });
    }
  }

  private tick(): void {
    const ac = this.ac;
    if (!ac || !this.out) return;
    const now = ac.currentTime;
    if (this.next !== undefined && now >= this.swapAt) {
      this.mood = this.next;
      this.next = undefined;
      this.bar = 0;
      this.step = 0;
      this.stepAt = Math.max(this.stepAt, now + 0.05);
      if (this.mood) this.out.gain.setTargetAtTime(1, now, FADE / 2);
    }
    if (this.sfx.muted) {
      this.stepAt = Math.max(this.stepAt, now);
      return;
    }
    const m = this.mood;
    const eighth = m ? 30 / m.bpm : 0.25;
    while (this.stepAt < now + LOOKAHEAD) {
      if (m && this.sfx.music) this.playStep(ac, m, this.stepAt, eighth);
      this.stepAt += eighth;
      if (++this.step === 8) {
        this.step = 0;
        this.bar++;
      }
    }
    for (const e of this.events) {
      if (now < e.at) continue;
      e.at = now + e.layer.every * (0.5 + Math.random());
      this.ping(ac, e.layer, now + Math.random() * 0.1);
    }
  }

  private playStep(ac: AudioContext, m: Mood, t: number, eighth: number): void {
    const out = this.out!;
    const [chordRoot, third] = m.chords[this.bar % m.chords.length]!;
    const chord = [0, third, 7].map((n) => chordRoot + n);
    const s = this.step;
    if (s === 0 && m.pad) {
      for (const n of chord)
        for (const detune of [-6, 6])
          note(
            ac,
            out,
            t,
            hz(m.root - 12 + n) * cents(detune),
            eighth * 8.6,
            m.pad.wave,
            m.pad.vol / 2,
            0.7,
            m.pad.cutoff,
          );
    }
    if (m.bass?.steps.includes(s)) {
      const n = s >= 4 && this.bar % 2 ? chordRoot + 7 : chordRoot;
      note(ac, out, t, hz(m.root - 24 + n), eighth * 1.8, m.bass.wave, m.bass.vol, 0.01, 600);
    }
    if (m.lead) {
      // A two-bar motif, played twice, then a new one (a variation of the old most of the time).
      if (s === 0 && this.bar % 4 === 0) this.motif = this.makeMotif(m, this.motif);
      const i = (this.bar % 2) * 8 + s;
      let deg = this.motif[i];
      if (deg !== null && deg !== undefined) {
        if (s % 4 === 0) deg = nearestChordTone(m, deg, chord);
        const n = degree(m, deg) + m.lead.octave * 12;
        note(ac, out, t, hz(m.root + n), eighth * 1.6, m.lead.wave, m.lead.vol, 0.005, 3200);
      }
    }
    if (m.bell && Math.random() < m.bell.density) {
      const n = chord[Math.floor(Math.random() * 3)]! + 24;
      note(ac, out, t, hz(m.root + n), 1.4, 'sine', m.bell.vol, 0.005, 8000);
      note(ac, out, t, hz(m.root + n) * 2.76, 0.5, 'sine', m.bell.vol * 0.25, 0.005, 8000);
    }
    const d = m.drums;
    if (d) {
      if (d.kick?.includes(s)) sweep(ac, out, t, 130, 42, 0.22, 'sine', d.vol);
      if (d.tom?.includes(s)) sweep(ac, out, t, 200, 90, 0.25, 'sine', d.vol * 0.6);
      if (d.hat?.includes(s)) hiss(this.sfx, ac, out, t, 0.04, d.vol * 0.25, 'highpass', 7000);
    }
  }

  /** 16 eighth notes of scale degrees (null = rest): a stepwise walk, mostly small steps. */
  private makeMotif(m: Mood, old: (number | null)[]): (number | null)[] {
    const density = m.lead!.density;
    if (old.length && Math.random() < 0.6) {
      // Vary the last one: move a few notes, drop or add one.
      return old.map((d) => {
        const r = Math.random();
        if (r < 0.15) return d === null ? Math.floor(Math.random() * m.scale.length) : null;
        if (d !== null && r < 0.35) return d + (Math.random() < 0.5 ? -1 : 1);
        return d;
      });
    }
    const out: (number | null)[] = [];
    let deg = Math.floor(Math.random() * m.scale.length);
    for (let i = 0; i < 16; i++) {
      const strong = i % 4 === 0;
      if (Math.random() > (strong ? Math.min(1, density * 1.6) : density)) {
        out.push(null);
        continue;
      }
      deg += [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]!;
      deg = Math.max(-2, Math.min(m.scale.length + 2, deg));
      out.push(deg);
    }
    return out;
  }

  /** A looping noise bed. Returns a function that fades it out. */
  private bed(ac: AudioContext, l: AmbienceLayer): () => void {
    const src = ac.createBufferSource();
    src.buffer = this.sfx.noise(ac);
    src.loop = true;
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    g.gain.value = 0;
    if (l.kind === 'wind') {
      f.type = 'bandpass';
      f.Q.value = 0.8;
      f.frequency.value = (l.low + l.high) / 2;
      // Slow swells in pitch and loudness: gusts.
      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.11;
      const depth = ac.createGain();
      depth.gain.value = (l.high - l.low) / 2;
      lfo.connect(depth).connect(f.frequency);
      const lfo2 = ac.createOscillator();
      lfo2.frequency.value = 0.07;
      const depth2 = ac.createGain();
      depth2.gain.value = l.vol * 0.45;
      lfo2.connect(depth2).connect(g.gain);
      lfo.start();
      lfo2.start();
      src.addEventListener('ended', () => {
        lfo.stop();
        lfo2.stop();
      });
    } else {
      f.type = 'lowpass';
      f.frequency.value = 110;
    }
    src.connect(f).connect(g).connect(this.amb!);
    src.start(0, Math.random() * 0.4);
    g.gain.setTargetAtTime(l.vol, ac.currentTime, 1);
    return () => {
      g.gain.setTargetAtTime(0, ac.currentTime, 0.6);
      src.stop(ac.currentTime + 3);
    };
  }

  /** One ambience event: a bird call, a crackle, a drip, an ice creak. */
  private ping(ac: AudioContext, l: AmbienceLayer, t: number): void {
    const out = this.amb!;
    const v = l.vol;
    if (l.kind === 'birds') {
      const base = 2200 + Math.random() * 1800;
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++)
        sweep(ac, out, t + i * 0.11, base * (1 + i * 0.04), base * 1.35, 0.08, 'sine', v * (0.6 + Math.random() * 0.4));
    } else if (l.kind === 'crackle') {
      const n = 1 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++)
        hiss(
          this.sfx,
          ac,
          out,
          t + i * (0.03 + Math.random() * 0.08),
          0.02,
          v,
          'bandpass',
          1500 + Math.random() * 2500,
        );
    } else if (l.kind === 'drips') {
      sweep(ac, out, t, 1400 + Math.random() * 900, 700, 0.12, 'sine', v);
    } else if (l.kind === 'creaks') {
      sweep(ac, out, t, 90 + Math.random() * 60, 60, 0.9, 'triangle', v);
    }
  }
}

function hz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function cents(c: number): number {
  return Math.pow(2, c / 1200);
}

/** Scale degree (any integer, wraps into octaves) → semitones. */
function degree(m: Mood, d: number): number {
  const len = m.scale.length;
  const oct = Math.floor(d / len);
  return m.scale[((d % len) + len) % len]! + oct * 12;
}

/** The nearest degree whose note belongs to the chord (strong beats land on chord tones). */
function nearestChordTone(m: Mood, d: number, chord: number[]): number {
  const pcs = chord.map((n) => ((n % 12) + 12) % 12);
  for (const off of [0, 1, -1, 2, -2]) {
    const st = degree(m, d + off);
    if (pcs.includes(((st % 12) + 12) % 12)) return d + off;
  }
  return d;
}

/** One note through a lowpass, with an attack and a natural fade. */
function note(
  ac: AudioContext,
  out: AudioNode,
  t: number,
  freq: number,
  dur: number,
  wave: OscillatorType,
  vol: number,
  attack: number,
  cutoff: number,
): void {
  const o = ac.createOscillator();
  o.type = wave;
  o.frequency.value = freq;
  const f = ac.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = cutoff;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f).connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
  o.onended = () => g.disconnect();
}

function sweep(
  ac: AudioContext,
  out: AudioNode,
  t: number,
  from: number,
  to: number,
  dur: number,
  wave: OscillatorType,
  vol: number,
): void {
  const o = ac.createOscillator();
  o.type = wave;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
  o.onended = () => g.disconnect();
}

function hiss(
  sfx: Sfx,
  ac: AudioContext,
  out: AudioNode,
  t: number,
  dur: number,
  vol: number,
  type: BiquadFilterType,
  freq: number,
): void {
  const src = ac.createBufferSource();
  src.buffer = sfx.noise(ac);
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.4);
  src.stop(t + dur + 0.02);
  src.onended = () => g.disconnect();
}
