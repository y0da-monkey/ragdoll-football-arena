import { onSettingsChange, settings } from '../settings.ts';

/**
 * Every sound in the game, made from oscillators and filtered noise at the moment it is needed.
 * There are no audio files, so there is nothing to download and nothing to license.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private crowd!: GainNode;
  private murmur!: GainNode;
  private noise!: AudioBuffer;

  constructor() {
    // Browsers only allow sound after the visitor has done something.
    const wake = () => {
      this.start();
      void this.ctx?.resume();
    };
    for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, wake);
    document.addEventListener('visibilitychange', () => (document.hidden ? this.ctx?.suspend() : this.ctx?.resume()));
    onSettingsChange(() => this.applyVolume());
  }

  // ---- On the pitch --------------------------------------------------------------------------

  kick(power: number, volume = 1, pan = 0) {
    const out = this.out(volume * (0.5 + power * 0.5), pan);
    this.tone(out, 'sine', [[0, 210 + power * 60], [0.1, 52]], 0.16, 1);
    this.hiss(out, 'bandpass', [[0, 1900], [0.04, 900]], 0.045, 0.7);
    if (power > 0.6) this.hiss(out, 'bandpass', [[0, 700], [0.3, 2600]], 0.3, 0.16);
  }

  bounce(speed: number, volume = 1, pan = 0) {
    const hard = Math.min(1, speed / 22);
    const out = this.out(volume * (0.15 + hard * 0.7), pan);
    this.tone(out, 'sine', [[0, 170], [0.07, 70]], 0.1, 0.9);
    this.hiss(out, 'lowpass', [[0, 1200], [0.05, 300]], 0.05, 0.4);
  }

  /** A body flopping onto the mat. */
  thud(speed: number, volume = 1, pan = 0) {
    const out = this.out(volume * Math.min(0.8, speed / 9), pan);
    this.tone(out, 'sine', [[0, 95], [0.1, 42]], 0.14, 0.9);
    this.hiss(out, 'lowpass', [[0, 700], [0.1, 160]], 0.11, 0.55);
  }

  /** Stuffing and squeaker. Each doll squeaks at its own pitch. */
  knockdown(voice: number, volume = 1, pan = 0) {
    const out = this.out(volume, pan);
    this.hiss(out, 'lowpass', [[0, 2400], [0.2, 240]], 0.24, 0.75);
    this.tone(out, 'sine', [[0, 130], [0.12, 48]], 0.16, 0.9);
    this.squeak(out, voice, 0.3);
  }

  bump(voice: number, volume = 1, pan = 0) {
    const out = this.out(volume * 1.2, pan);
    this.hiss(out, 'bandpass', [[0, 500], [0.08, 260]], 0.1, 0.8);
    this.squeak(out, voice * 1.15, 0.14);
  }

  dive(volume = 1, pan = 0) {
    this.hiss(this.out(volume * 1.6, pan), 'bandpass', [[0, 380], [0.14, 1700], [0.36, 420]], 0.38, 0.8);
  }

  jump(volume = 1, pan = 0) {
    this.tone(this.out(volume * 0.28, pan), 'triangle', [[0, 250], [0.12, 480]], 0.13, 0.8);
  }

  swing(volume = 1, pan = 0) {
    this.hiss(this.out(volume * 0.9, pan), 'bandpass', [[0, 600], [0.1, 1500], [0.2, 500]], 0.2, 0.7);
  }

  // ---- The occasion --------------------------------------------------------------------------

  whistle(blasts = 1) {
    if (!this.ctx) return;
    const out = this.out(0.5);
    for (let i = 0; i < blasts; i++) {
      const long = i === blasts - 1 && blasts > 1 ? 0.75 : 0.28;
      const at = i * 0.36;
      for (const pitch of [2350, 2420]) {
        const { osc, gain } = this.tone(out, 'square', [[0, pitch], [long, pitch * 0.985]], long, 0.22, at);
        // The pea rattling around inside.
        const pea = this.ctx.createOscillator();
        const depth = this.ctx.createGain();
        pea.frequency.value = 34;
        depth.gain.value = 0.1;
        pea.connect(depth).connect(gain.gain);
        pea.start(osc.context.currentTime + at);
        pea.stop(osc.context.currentTime + at + long);
      }
    }
  }

  countdown(final: boolean) {
    this.tone(this.out(0.3), 'triangle', [[0, final ? 880 : 523]], final ? 0.35 : 0.13, 0.8);
  }

  /** The sewing machine goes wild and the crowd goes with it. */
  goal(ours: boolean) {
    const out = this.out(0.55);
    for (let i = 0; i < 26; i++) {
      this.hiss(out, 'highpass', [[0, 2600]], 0.018, 0.5, i * 0.042);
      if (i % 2 === 0) this.tone(out, 'square', [[0, 140]], 0.02, 0.18, i * 0.042);
    }
    const chord = ours ? [262, 330, 392, 523] : [262, 311, 370, 466];
    chord.forEach((f, i) => this.tone(out, 'sawtooth', [[0, f], [1.1, f * (ours ? 1 : 0.94)]], 1.1, 0.13, i * 0.07));
    this.roar(ours ? 1 : 0.7);
  }

  fulltime(won: boolean | null) {
    this.whistle(3);
    const tune = won === null ? [392, 392, 440] : won ? [392, 523, 659, 784] : [392, 370, 330, 262];
    const out = this.out(0.3);
    tune.forEach((f, i) => this.tone(out, 'triangle', [[0, f]], 0.42, 0.8, 1.3 + i * 0.2));
    if (won) this.roar(1);
  }

  /** How excited the background crowd sounds, 0 to 1. */
  setMood(level: number) {
    if (this.ctx) this.murmur.gain.setTargetAtTime(0.2 + level * 0.6, this.ctx.currentTime, 0.4);
  }

  // ---- Menus ---------------------------------------------------------------------------------

  /** A press stud snapping shut. */
  click() {
    const out = this.out(0.5);
    this.hiss(out, 'highpass', [[0, 2800]], 0.012, 0.7);
    this.tone(out, 'triangle', [[0, 620], [0.05, 940]], 0.06, 0.3, 0.012);
  }

  hover() {
    this.hiss(this.out(0.12), 'highpass', [[0, 3800]], 0.01, 0.6);
  }

  // ---- Building blocks -----------------------------------------------------------------------

  private start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    const limiter = ctx.createDynamicsCompressor();
    this.master = ctx.createGain();
    this.effects = ctx.createGain();
    this.crowd = ctx.createGain();
    this.murmur = ctx.createGain();
    this.master.connect(limiter).connect(ctx.destination);
    this.effects.connect(this.master);
    this.crowd.connect(this.master);
    this.murmur.connect(this.crowd);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.applyVolume();
    this.setMood(0);

    // Three bands of slowly swelling noise add up to a room full of chatter.
    for (const [frequency, level, wave] of [[320, 1, 0.13], [620, 0.7, 0.21], [1250, 0.25, 0.34]]) {
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const swell = ctx.createGain();
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      source.buffer = this.noise;
      source.loop = true;
      source.playbackRate.value = 0.8 + wave;
      filter.type = 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = 1.4;
      swell.gain.value = level;
      lfo.frequency.value = wave;
      depth.gain.value = level * 0.35;
      lfo.connect(depth).connect(swell.gain);
      source.connect(filter).connect(swell).connect(this.murmur);
      source.start();
      lfo.start();
    }
  }

  private applyVolume() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(settings.muted ? 0 : settings.master, now, 0.03);
    this.effects.gain.setTargetAtTime(settings.effects, now, 0.03);
    this.crowd.gain.setTargetAtTime(settings.crowd, now, 0.03);
  }

  /** A mixer channel for one sound. */
  private out(volume: number, pan = 0): AudioNode | null {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const gain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();
    gain.gain.value = volume;
    panner.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    gain.connect(panner).connect(this.effects);
    return gain;
  }

  private roar(level: number) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const [f, k] of [[480, 1], [900, 0.8], [1700, 0.4]]) {
      this.hiss(this.crowd, 'bandpass', [[0, f * 0.8], [0.5, f * 1.15], [2.8, f * 0.75]], 3, level * k * 0.9, 0, 0.25);
    }
  }

  private squeak(out: AudioNode | null, voice: number, volume: number) {
    const f = 620 * voice * (0.94 + Math.random() * 0.12);
    this.tone(out, 'triangle', [[0, f], [0.07, f * 1.75], [0.2, f * 0.8]], 0.21, volume);
    this.tone(out, 'square', [[0, f * 2], [0.07, f * 3.5], [0.2, f * 1.6]], 0.18, volume * 0.12);
  }

  /** An oscillator that glides through [time, frequency] points and fades out. */
  private tone(out: AudioNode | null, type: OscillatorType, glide: [number, number][], length: number, volume: number, delay = 0) {
    const osc = this.ctx?.createOscillator() as OscillatorNode;
    const gain = this.ctx?.createGain() as GainNode;
    if (!out) return { osc, gain };
    const t = this.ctx!.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(glide[0][1], t);
    for (const [at, f] of glide.slice(1)) osc.frequency.exponentialRampToValueAtTime(f, t + at);
    this.envelope(gain, t, length, volume, 0.004);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + length + 0.02);
    return { osc, gain };
  }

  /** Noise through a filter that glides through [time, frequency] points and fades out. */
  private hiss(
    out: AudioNode | null, type: BiquadFilterType, glide: [number, number][], length: number, volume: number, delay = 0, attack = 0.003,
  ) {
    if (!out) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.noise;
    filter.type = type;
    filter.frequency.setValueAtTime(glide[0][1], t);
    for (const [at, f] of glide.slice(1)) filter.frequency.exponentialRampToValueAtTime(f, t + at);
    this.envelope(gain, t, length, volume, attack);
    source.connect(filter).connect(gain).connect(out);
    source.start(t, Math.random() * 2);
    source.stop(t + length + 0.02);
  }

  private envelope(gain: GainNode, t: number, length: number, volume: number, attack: number) {
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + length);
  }
}
