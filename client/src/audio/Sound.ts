import { onSettingsChange, settings } from '../settings.ts';

/** [seconds, frequency] points that a tone glides through. */
type Glide = [number, number][];

/**
 * Every sound in the game, made from soft tones at the moment it is needed. There are no audio
 * files, so there is nothing to download and nothing to license. There is no noise in here either:
 * an earlier version had a crowd made of filtered noise, and it sounded like a badly tuned radio.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;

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
    const out = this.out(volume * (0.45 + power * 0.55), pan);
    this.tone(out, 'sine', [[0, 200 + power * 60], [0.1, 52]], 0.17, 1);
    this.tone(out, 'triangle', [[0, 760], [0.03, 260]], 0.045, 0.3);
    if (power > 0.6) this.tone(out, 'sine', [[0, 120], [0.26, 62]], 0.3, 0.45);
  }

  /** A foot on the ball while dribbling, or bringing a pass under control. */
  touch(speed: number, volume = 1, pan = 0) {
    this.tone(this.out(volume * Math.min(0.5, 0.1 + speed / 40), pan), 'sine', [[0, 260], [0.04, 130]], 0.06, 0.8);
  }

  bounce(speed: number, volume = 1, pan = 0) {
    const out = this.out(volume * (0.12 + Math.min(1, speed / 22) * 0.55), pan);
    this.tone(out, 'sine', [[0, 175], [0.07, 76]], 0.11, 0.9);
    this.tone(out, 'sine', [[0, 430], [0.04, 210]], 0.05, 0.2);
  }

  /** A body flopping onto the mat. */
  thud(speed: number, volume = 1, pan = 0) {
    this.tone(this.out(volume * Math.min(0.7, speed / 10), pan), 'sine', [[0, 98], [0.1, 44]], 0.15, 0.95);
  }

  /** Stuffing and squeaker. Each doll squeaks at its own pitch. */
  knockdown(voice: number, volume = 1, pan = 0) {
    const out = this.out(volume, pan);
    this.tone(out, 'sine', [[0, 135], [0.12, 48]], 0.18, 0.85);
    this.squeak(out, voice, 0.16);
  }

  bump(voice: number, volume = 1, pan = 0) {
    const out = this.out(volume * 0.8, pan);
    this.tone(out, 'sine', [[0, 180], [0.07, 95]], 0.1, 0.6);
    this.squeak(out, voice * 1.15, 0.09);
  }

  /** A slide whistle in miniature. */
  dive(volume = 1, pan = 0) {
    this.tone(this.out(volume * 0.3, pan), 'sine', [[0, 230], [0.15, 560], [0.34, 300]], 0.36, 0.8);
  }

  jump(volume = 1, pan = 0) {
    this.tone(this.out(volume * 0.35, pan), 'sine', [[0, 260], [0.12, 500]], 0.14, 0.8);
  }

  /** A kick that hit nothing. */
  swing(volume = 1, pan = 0) {
    this.tone(this.out(volume * 0.3, pan), 'sine', [[0, 300], [0.08, 470], [0.18, 240]], 0.2, 0.8);
  }

  // ---- The occasion --------------------------------------------------------------------------

  whistle(blasts = 1) {
    const out = this.out(0.4);
    for (let i = 0; i < blasts; i++) {
      const long = i === blasts - 1 && blasts > 1 ? 0.7 : 0.26;
      // Two notes this close together tremble against each other, like the pea in a whistle.
      for (const pitch of [1960, 1996]) this.tone(out, 'sine', [[0, pitch], [long, pitch * 0.985]], long, 0.5, i * 0.36);
    }
  }

  countdown() {
    this.pluck(this.out(0.3), 523, 0.6);
  }

  goal(ours: boolean) {
    const out = this.out(ours ? 0.42 : 0.3);
    const tune = ours ? [523, 659, 784, 1047, 1319] : [523, 440, 349];
    tune.forEach((f, i) => this.pluck(out, f, 0.6, i * (ours ? 0.09 : 0.16)));
    if (ours) [262, 330, 392].forEach((f) => this.tone(out, 'triangle', [[0, f]], 1.3, 0.16, 0.36));
  }

  fulltime(won: boolean | null) {
    this.whistle(3);
    const tune = won === null ? [392, 392, 440] : won ? [392, 523, 659, 784] : [392, 370, 330, 262];
    const out = this.out(0.4);
    tune.forEach((f, i) => this.pluck(out, f, 0.6, 1.4 + i * 0.2));
  }

  /** A press stud snapping shut. */
  click() {
    this.tone(this.out(0.45), 'sine', [[0, 560], [0.04, 840]], 0.055, 0.7);
  }

  // ---- Building blocks -----------------------------------------------------------------------

  private start() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    // Keeps a pile-up from crackling. It leaves everything quieter than that alone.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    this.master.connect(limiter).connect(this.ctx.destination);
    this.applyVolume();
  }

  private applyVolume() {
    this.master?.gain.setTargetAtTime(settings.muted ? 0 : settings.volume, this.ctx!.currentTime, 0.03);
  }

  /** A mixer channel for one sound. */
  private out(volume: number, pan = 0): AudioNode | null {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const gain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();
    gain.gain.value = volume;
    panner.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    gain.connect(panner).connect(this.master);
    return gain;
  }

  private squeak(out: AudioNode | null, voice: number, volume: number) {
    const f = 560 * voice * (0.94 + Math.random() * 0.12);
    this.tone(out, 'triangle', [[0, f], [0.07, f * 1.7], [0.2, f * 0.8]], 0.21, volume);
  }

  /** A wooden bar struck with a soft mallet. */
  private pluck(out: AudioNode | null, frequency: number, volume: number, delay = 0) {
    this.tone(out, 'sine', [[0, frequency]], 0.55, volume, delay);
    this.tone(out, 'sine', [[0, frequency * 4]], 0.1, volume * 0.16, delay);
  }

  /** An oscillator that fades out, all as soft-edged as a tone can be without losing its attack. */
  private tone(out: AudioNode | null, type: OscillatorType, glide: Glide, length: number, volume: number, delay = 0) {
    if (!out) return;
    const osc = this.ctx!.createOscillator();
    const gain = this.ctx!.createGain();
    const t = this.ctx!.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(glide[0][1], t);
    for (const [at, f] of glide.slice(1)) osc.frequency.exponentialRampToValueAtTime(f, t + at);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + length);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }
}
