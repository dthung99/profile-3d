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
  /** Add noise (hits, explosions). `from`/`to` then sweep its filter. */
  noise?: boolean;
  /** Noise filter: lowpass (default, thuds), bandpass (crunch, splash) or highpass (hiss, ice). */
  band?: BiquadFilterType;
  /** Filter sharpness for noise (default 1). */
  q?: number;
  /** Fade-in seconds (default 0.01): longer for soft swells. */
  attack?: number;
}

/** A point in the world. */
export interface Where {
  x: number;
  y: number;
  z: number;
}

/** playAt: full volume within NEAR m, silent past FAR m. */
const NEAR = 4;
const FAR = 32;
/** Never more tones at once than this (a fight full of hits stays clean, phones stay smooth). */
const MAX_VOICES = 40;
/** Mix levels: music well under the sounds, ambience a little louder than its raw layers. */
const MUSIC_LEVEL = 0.4;
const AMBIENCE_LEVEL = 2.2;

/**
 * Sound with WebAudio, no files. Everything goes through one mixer:
 *   sounds ─┬─────────────► master ─► compressor ─► speakers
 *           └─► reverb ───►    ▲
 *   music ──────────────────────┤ (its own level, the Music toggle)
 *   ambience ───────────────────┘
 * The browser only lets it start after the first click or key press.
 */
export class Sfx {
  /** Where the ears are (the player) and which way is "right" on screen, for playAt. Set every frame. */
  readonly ear = { x: 0, y: 0, z: 0, rightX: 1, rightZ: 0 };
  private _muted = false;
  private _music = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private fx: GainNode | null = null;
  private wet: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private voices = 0;
  private readonly waiting: ((ac: AudioContext) => void)[] = [];

  constructor() {
    // Start (or wake) the audio on the first gesture, so music can begin before the first sound.
    const unlock = () => {
      const ac = this.audio();
      if (ac?.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(on: boolean) {
    this._muted = on;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  /** Background music on or off (sounds stay). */
  get music(): boolean {
    return this._music;
  }

  set music(on: boolean) {
    this._music = on;
    if (this.musicBus && this.ctx) this.musicBus.gain.setTargetAtTime(on ? MUSIC_LEVEL : 0, this.ctx.currentTime, 0.3);
  }

  /** Play right away, at full volume (your own actions, the HUD). */
  play(...tones: Tone[]): void {
    this.emit(tones, 1, 0);
  }

  /** Play from a spot in the world: quieter with distance, panned left or right. */
  playAt(at: Where, ...tones: Tone[]): void {
    const e = this.ear;
    const dx = at.x - e.x;
    const dz = at.z - e.z;
    const d = Math.hypot(dx, at.y - e.y, dz);
    if (d >= FAR) return;
    const k = d <= NEAR ? 1 : 1 - (d - NEAR) / (FAR - NEAR);
    const pan = d < 0.5 ? 0 : Math.max(-1, Math.min(1, ((dx * e.rightX + dz * e.rightZ) / d) * 0.8));
    this.emit(tones, k * k, pan);
  }

  /** How much echo: 'open' outdoors, 'room' inside a house, 'cave' in big stone places. */
  space(kind: 'open' | 'room' | 'cave'): void {
    if (!this.wet || !this.ctx) return;
    this.wet.gain.setTargetAtTime({ open: 0.12, room: 0.3, cave: 0.45 }[kind], this.ctx.currentTime, 0.4);
  }

  /** The running audio and the music / ambience inputs, for Music. Waits for the first gesture. */
  whenReady(fn: (ac: AudioContext) => void): void {
    if (this.ctx && this.ctx.state === 'running') fn(this.ctx);
    else this.waiting.push(fn);
  }

  /** Where music goes (its level follows the Music toggle). */
  get musicInput(): AudioNode | null {
    return this.musicBus;
  }

  /** Where ambience goes. */
  get ambienceInput(): AudioNode | null {
    return this.ambienceBus;
  }

  /** Half a second of white noise, shared by every noisy sound. */
  noise(ac: AudioContext): AudioBuffer {
    if (!this.noiseBuf) {
      this.noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuf;
  }

  private emit(tones: Tone[], level: number, pan: number): void {
    if (this._muted || level < 0.02) return;
    const ac = this.audio();
    if (!ac || !this.fx || ac.state !== 'running') return;
    if (this.voices + tones.length > MAX_VOICES) return;
    // A little random pitch on every play, so repeats (footsteps, hits) don't sound like a machine.
    const vary = 1 + (Math.random() - 0.5) * 0.06;
    let out: AudioNode = this.fx;
    if (pan) {
      const p = ac.createStereoPanner();
      p.pan.value = pan;
      p.connect(this.fx);
      out = p;
    }
    for (const t of tones) {
      const at = ac.currentTime + (t.delay ?? 0);
      const peak = Math.max(0.0002, (t.vol ?? 0.15) * level);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + Math.min(t.attack ?? 0.01, t.dur * 0.8));
      gain.gain.exponentialRampToValueAtTime(0.0001, at + t.dur);
      gain.connect(out);
      let src: AudioScheduledSourceNode;
      if (t.noise) {
        const n = ac.createBufferSource();
        n.buffer = this.noise(ac);
        n.loop = true;
        // Start somewhere random in the buffer: two noises in a row never sound the same.
        const filter = ac.createBiquadFilter();
        filter.type = t.band ?? 'lowpass';
        filter.Q.value = t.q ?? 1;
        filter.frequency.setValueAtTime(t.from * vary, at);
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, (t.to ?? t.from) * vary), at + t.dur);
        n.connect(filter).connect(gain);
        n.start(at, Math.random() * 0.4);
        src = n;
      } else {
        const osc = ac.createOscillator();
        osc.type = t.wave ?? 'square';
        osc.frequency.setValueAtTime(t.from * vary, at);
        if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to * vary, at + t.dur);
        osc.connect(gain);
        osc.start(at);
        src = osc;
      }
      src.stop(at + t.dur + 0.02);
      this.voices++;
      src.onended = () => {
        this.voices--;
        gain.disconnect();
      };
    }
  }

  private audio(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
      this.wire(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => this.flush());
    } else this.flush();
    return this.ctx;
  }

  private flush(): void {
    const ac = this.ctx;
    if (!ac || ac.state !== 'running') return;
    for (const fn of this.waiting.splice(0)) fn(ac);
  }

  /** Build the mixer once. */
  private wire(ac: AudioContext): void {
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    comp.connect(ac.destination);
    this.master = ac.createGain();
    this.master.gain.value = this._muted ? 0 : 1;
    this.master.connect(comp);
    this.fx = ac.createGain();
    this.fx.gain.value = 0.9;
    this.fx.connect(this.master);
    // A soft room echo: decaying noise as the impulse.
    const verb = ac.createConvolver();
    verb.buffer = impulse(ac, 1.6);
    this.wet = ac.createGain();
    this.wet.gain.value = 0.12;
    this.fx.connect(verb).connect(this.wet).connect(this.master);
    this.musicBus = ac.createGain();
    this.musicBus.gain.value = this._music ? MUSIC_LEVEL : 0;
    this.musicBus.connect(this.master);
    this.musicBus.connect(verb);
    this.ambienceBus = ac.createGain();
    this.ambienceBus.gain.value = AMBIENCE_LEVEL;
    this.ambienceBus.connect(this.master);
  }
}

/** A stereo reverb tail: noise fading out over `secs`. */
function impulse(ac: AudioContext, secs: number): AudioBuffer {
  const len = Math.floor(ac.sampleRate * secs);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  return buf;
}
