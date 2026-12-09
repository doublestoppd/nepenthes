// Small synthesised soundscape (no audio files): room tone, birds by day,
// crickets at night, and effects for care actions.
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer = 0;
  enabled = false;
  daylight = 1;

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on && !this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      // soft room tone
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise(2);
      src.loop = true;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      const g = this.ctx.createGain();
      g.gain.value = 0.05;
      src.connect(lp).connect(g).connect(this.master);
      src.start();
      this.timer = window.setInterval(() => this.ambient(), 1700);
    }
    if (this.ctx && this.master) {
      void this.ctx.resume();
      this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.15);
    }
  }
  private noise(seconds: number): AudioBuffer {
    const c = this.ctx!;
    const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  private tone(freq: number, t0: number, dur: number, vol: number, type: OscillatorType = 'sine', slide = 0): void {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master!);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  private hiss(t0: number, dur: number, vol: number, f0: number, f1: number, q = 0.8): void {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise(Math.min(2, dur + 0.1));
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t0);
    s.stop(t0 + dur + 0.05);
  }
  private ambient(): void {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime + 0.05;
    if (this.daylight > 0.5) {
      if (Math.random() < 0.3) {
        const base = 2200 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) this.tone(base * (1 + 0.08 * Math.sin(i * 2)), t + i * 0.11, 0.09, 0.018, 'sine', 500 * (Math.random() - 0.3));
      }
    } else if (Math.random() < 0.55) {
      for (let i = 0; i < 3; i++) this.tone(4300, t + i * 0.07, 0.04, 0.008, 'triangle');
    }
  }
  click(): void {
    if (this.enabled && this.ctx) this.tone(660, this.ctx.currentTime, 0.06, 0.04, 'triangle');
  }
  water(): void {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.hiss(t, 1.3, 0.16, 900, 2600, 1.2);
    for (let i = 0; i < 7; i++) this.tone(500 + Math.random() * 900, t + 0.1 + i * 0.14, 0.09, 0.03, 'sine', 400);
  }
  mist(): void {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.hiss(t, 0.35, 0.14, 5200, 7500, 0.6);
    this.hiss(t + 0.45, 0.35, 0.14, 5200, 7500, 0.6);
  }
  feed(): void {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(190, t, 0.8, 0.03, 'sawtooth', 40);
    this.tone(320, t + 1.05, 0.18, 0.07, 'sine', -200);
  }
  chime(): void {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    [523, 659, 784].forEach((f, i) => this.tone(f, t + i * 0.09, 0.5, 0.035, 'sine'));
  }
  dispose(): void {
    window.clearInterval(this.timer);
    void this.ctx?.close();
  }
}
