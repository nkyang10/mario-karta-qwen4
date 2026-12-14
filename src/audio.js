// Lightweight WebAudio synthesis: engine hum, drift charge, boosts, hits,
// countdown beeps and a finish fanfare. No audio files needed.
export class AudioSys {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.driftOsc = null;
    this.driftGain = null;
    this.enabled = true;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);

      // engine: sawtooth through lowpass
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 420;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(lp).connect(this.engineGain).connect(this.master);
      this.engineOsc.start();

      // drift charge: rising square blare
      this.driftOsc = this.ctx.createOscillator();
      this.driftOsc.type = 'square';
      this.driftGain = this.ctx.createGain();
      this.driftGain.gain.value = 0;
      this.driftOsc.connect(this.driftGain).connect(this.master);
      this.driftOsc.start();
    } catch (e) { this.enabled = false; }
  }

  setEngine(speed, throttle, boosting) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 55 + Math.abs(speed) * 4.2 + (boosting ? 40 : 0);
    this.engineOsc.frequency.setTargetAtTime(f, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.05 + (throttle ? 0.06 : 0.02) + Math.min(0.05, Math.abs(speed) * 0.001), t, 0.1);
  }

  setDrift(charge, tier) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (charge <= 0) { this.driftGain.gain.setTargetAtTime(0, t, 0.05); return; }
    this.driftOsc.frequency.setTargetAtTime(300 + tier * 220 + Math.min(charge, 4) * 90, t, 0.03);
    this.driftGain.gain.setTargetAtTime(0.035, t, 0.05);
  }

  _blip(freq, dur = 0.12, type = 'sine', gain = 0.2, when = 0) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  _noise(dur = 0.3, gain = 0.25) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = gain;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900;
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
  }

  countdown(n) { this._blip(n === 0 ? 880 : 440, n === 0 ? 0.5 : 0.18, 'sine', 0.3); }
  pickup() { this._blip(660, 0.08, 'square', 0.15); this._blip(990, 0.1, 'square', 0.15, 0.08); }
  coin() { this._blip(1320, 0.09, 'square', 0.12); this._blip(1760, 0.12, 'square', 0.12, 0.07); }
  boost(tier = 1) { this._noise(0.35, 0.2 + tier * 0.05); this._blip(300 + tier * 120, 0.25, 'sawtooth', 0.12); }
  hit() { this._noise(0.25, 0.3); this._blip(160, 0.3, 'sawtooth', 0.2); }
  slip() { this._blip(500, 0.15, 'triangle', 0.2); this._blip(350, 0.2, 'triangle', 0.2, 0.1); }
  shellFire() { this._blip(700, 0.12, 'square', 0.18); }
  lightning() { this._noise(0.6, 0.35); this._blip(1200, 0.4, 'sawtooth', 0.15); }
  star() { [660, 880, 1100, 1320].forEach((f, i) => this._blip(f, 0.15, 'square', 0.15, i * 0.09)); }
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this._blip(f, 0.22, 'square', 0.18, i * 0.16)); }
  bump() { this._blip(220, 0.08, 'triangle', 0.15); }
}