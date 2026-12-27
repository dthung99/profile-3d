/** A short synthesized sound: one oscillator sweeping from `from` to `to` Hz. */
export interface Tone {
  wave?: OscillatorType;
  from: number;
  to?: number;
  /** Seconds. */
  dur: number;
  vol?: number;
  /** Start after this many seconds (for little jingles of several tones). */
  delay?: number;
  /** Add noise (hits, explosions). */
  noise?: boolean;
}

/** Tiny sound effects with WebAudio, no files. Starts after the first user gesture (browser rule). */
export class Sfx {
  muted = false;
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;

  play(...tones: Tone[]): void {
    if (this.muted) return;
    const ac = this.audio();
    if (!ac) return;
    for (const t of tones) {
      const at = ac.currentTime + (t.delay ?? 0);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(t.vol ?? 0.15, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + t.dur);
      gain.connect(ac.destination);
      if (t.noise) {
        const src = ac.createBufferSource();
        src.buffer = this.noise(ac);
        const filter = ac.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(t.from, at);
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, t.to ?? t.from), at + t.dur);
        src.connect(filter).connect(gain);
        src.start(at);
        src.stop(at + t.dur);
        continue;
      }
      const osc = ac.createOscillator();
      osc.type = t.wave ?? 'square';
      osc.frequency.setValueAtTime(t.from, at);
      if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, at + t.dur);
      osc.connect(gain);
      osc.start(at);
      osc.stop(at + t.dur);
    }
  }

  private audio(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private noise(ac: AudioContext): AudioBuffer {
    if (!this.noiseBuf) {
      this.noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuf;
  }
}
