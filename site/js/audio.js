// Tiny synthesized sound effects. The AudioContext is created on first user
// interaction, as required by iOS Safari.
export class Sound {
  constructor(muted) {
    this.ctx = null;
    this.muted = muted;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  tone(f1, f2, dur, { type = 'sine', vol = 0.2, delay = 0 } = {}) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  shoot() { this.tone(520, 340, 0.08, { type: 'triangle', vol: 0.08 }); }
  swap() { this.tone(700, 900, 0.06, { vol: 0.06 }); }
  stick() { this.tone(240, 140, 0.09, { vol: 0.14 }); }
  pop(n) {
    for (let i = 0; i < Math.min(n, 6); i++) {
      this.tone(620 + i * 90, 300, 0.09, { vol: 0.12, delay: i * 0.035 });
    }
  }
  fall(n) { this.tone(500, 120, 0.35 + Math.min(n, 10) * 0.02, { type: 'triangle', vol: 0.08, delay: 0.1 }); }
  grow() { this.tone(180, 260, 0.18, { type: 'triangle', vol: 0.1 }); }
  level() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f * 1.01, 0.18, { vol: 0.1, delay: i * 0.09 })); }
  over() { [392, 330, 262].forEach((f, i) => this.tone(f, f * 0.98, 0.26, { type: 'triangle', vol: 0.12, delay: i * 0.14 })); }
}
