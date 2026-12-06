import { R } from './hex.js';

export const PALETTE = ['#EF6F6C', '#F4B24C', '#4CBF8C', '#4C9BE0', '#9A80E8', '#EB86B8'];

const THEMES = {
  light: {
    bg: '#F4F3F0', card: '#FBFAF8', edge: 'rgba(30,31,36,0.07)', ink: '#1E1F24',
    soft: 'rgba(30,31,36,0.12)', faint: 'rgba(30,31,36,0.06)', muted: 'rgba(30,31,36,0.45)',
    shadow: 'rgba(40,36,30,0.22)', danger: '#E5484D',
  },
  dark: {
    bg: '#111114', card: '#17171B', edge: 'rgba(255,255,255,0.06)', ink: '#ECECF1',
    soft: 'rgba(236,236,241,0.16)', faint: 'rgba(236,236,241,0.07)', muted: 'rgba(236,236,241,0.5)',
    shadow: 'rgba(0,0,0,0.55)', danger: '#FF6369',
  },
};

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Rounded", "SF Pro Display", Inter, "Segoe UI", system-ui, sans-serif';
const TAU = Math.PI * 2;
const PAD = 8;

const easeOutBack = t => { const c = 1.6; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

function mix(hex, to, a) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return `rgb(${Math.round(r + (to - r) * a)},${Math.round(g + (to - g) * a)},${Math.round(b + (to - b) * a)})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dark = matchMedia('(prefers-color-scheme: dark)');
    this.dark.addEventListener?.('change', () => this.rebuild());
    this.theme = THEMES.light;
  }

  // layout: { vw, vh, dpr, scale, ox, oy }
  resize(layout) {
    Object.assign(this, layout);
    this.canvas.width = Math.round(layout.vw * layout.dpr);
    this.canvas.height = Math.round(layout.vh * layout.dpr);
    this.rebuild();
  }

  rebuild() {
    this.theme = this.dark.matches ? THEMES.dark : THEMES.light;
    const k = (this.scale || 1) * (this.dpr || 1);
    this.k = k;
    this.spriteV = 2 * R + PAD * 2;
    this.sprites = PALETTE.map(c => this.bubbleSprite(c, -1, k));
    this.spritesSym = PALETTE.map((c, i) => this.bubbleSprite(c, i, k));
  }

  bubbleSprite(col, symbol, k) {
    const vs = this.spriteV;
    const px = Math.ceil(vs * k);
    const cv = document.createElement('canvas');
    cv.width = cv.height = px;
    const x = cv.getContext('2d');
    const s = px / vs;
    x.scale(s, s);
    x.translate(vs / 2, vs / 2);
    const r = R * 0.93;

    x.shadowColor = this.theme.shadow;
    x.shadowBlur = 5 * s;
    x.shadowOffsetY = 1.6 * s;
    const gr = x.createLinearGradient(0, -r, 0, r);
    gr.addColorStop(0, mix(col, 255, 0.16));
    gr.addColorStop(1, col);
    x.fillStyle = gr;
    x.beginPath();
    x.arc(0, 0, r, 0, TAU);
    x.fill();
    x.shadowColor = 'transparent';

    x.fillStyle = 'rgba(255,255,255,0.38)';
    x.beginPath();
    x.ellipse(-r * 0.34, -r * 0.42, r * 0.32, r * 0.18, -0.55, 0, TAU);
    x.fill();

    if (symbol >= 0) {
      x.fillStyle = 'rgba(255,255,255,0.7)';
      x.strokeStyle = 'rgba(255,255,255,0.7)';
      x.lineWidth = 2.2;
      const a = r * 0.3;
      x.beginPath();
      switch (symbol) {
        case 0: x.arc(0, 0, a * 0.8, 0, TAU); x.fill(); break;
        case 1: x.moveTo(0, -a); x.lineTo(a * 0.95, a * 0.7); x.lineTo(-a * 0.95, a * 0.7); x.closePath(); x.fill(); break;
        case 2: x.rect(-a * 0.75, -a * 0.75, a * 1.5, a * 1.5); x.fill(); break;
        case 3: x.moveTo(0, -a); x.lineTo(a, 0); x.lineTo(0, a); x.lineTo(-a, 0); x.closePath(); x.fill(); break;
        case 4: x.moveTo(-a, 0); x.lineTo(a, 0); x.moveTo(0, -a); x.lineTo(0, a); x.stroke(); break;
        default: x.arc(0, 0, a * 0.8, 0, TAU); x.stroke(); break;
      }
    }
    return cv;
  }

  bubble(g, c, x, y, s = 1, alpha = 1) {
    const sp = (g.symbols ? this.spritesSym : this.sprites)[c];
    if (!sp) return;
    const size = this.spriteV * s;
    const ctx = this.ctx;
    if (alpha !== 1) ctx.globalAlpha = alpha;
    ctx.drawImage(sp, x - size / 2, y - size / 2, size, size);
    if (alpha !== 1) ctx.globalAlpha = 1;
  }

  core(x, y, t) {
    const { ctx, theme } = this;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    ctx.strokeStyle = theme.soft;
    ctx.globalAlpha = 0.35 + 0.4 * pulse;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, R * (1.12 + 0.08 * pulse), 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.ink;
    ctx.beginPath();
    ctx.arc(x, y, R * 0.9, 0, TAU);
    ctx.fill();
    ctx.fillStyle = theme.card;
    ctx.beginPath();
    ctx.arc(x, y, R * 0.34, 0, TAU);
    ctx.fill();
  }

  draw(g) {
    const { ctx, theme } = this;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    ctx.setTransform(this.k, 0, 0, this.k, this.ox * dpr, this.oy * dpr);
    const { W, H } = g;
    const px = 1 / this.scale;

    // Field card
    ctx.fillStyle = theme.card;
    ctx.strokeStyle = theme.edge;
    ctx.lineWidth = px;
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 26);
    ctx.fill();
    ctx.stroke();

    const cl = g.cluster;
    const { x: cx, y: cy } = g.center;

    // Danger ring
    const warn = cl.maxR > g.DANGER - R * 1.5 && g.state !== 'menu';
    ctx.lineWidth = 1.5;
    if (warn) {
      ctx.strokeStyle = theme.danger;
      ctx.globalAlpha = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(g.time * 7));
    } else {
      ctx.strokeStyle = theme.soft;
    }
    ctx.setLineDash([2, 7]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, g.DANGER, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Aim guide
    if (g.state === 'playing' && !g.proj && g.aimPts.length) {
      ctx.fillStyle = PALETTE[g.current];
      const n = g.aimPts.length;
      for (let i = 0; i < n; i++) {
        const p = g.aimPts[i];
        ctx.globalAlpha = 0.75 * (1 - i / (n + 4));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.end ? 3.5 : 2.6, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Cluster
    for (const c of cl.cells.values()) {
      if (c.core) { this.core(c.wx, c.wy, g.time); continue; }
      let s = 1;
      if (c.born >= 0) {
        const t = (g.time - c.born) / 0.28;
        if (t < 1) { const f = c.from ?? 0; s = Math.max(0, f + (1 - f) * easeOutBack(t)); }
      }
      this.bubble(g, c.c, c.wx, c.wy, s);
    }

    // Projectile
    if (g.proj) this.bubble(g, g.proj.c, g.proj.x, g.proj.y);

    // Effects
    for (const e of g.effects) this.effect(g, e);

    // Shooter
    if (g.state !== 'menu') this.shooter(g);

    // Level-clear banner
    if (g.state === 'clear') {
      const t = 1 - g.timer / g.clearDuration;
      const a = Math.min(1, t * 4, (1 - t) * 4);
      ctx.globalAlpha = a;
      ctx.fillStyle = theme.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 13px ${FONT}`;
      ctx.fillStyle = theme.muted;
      ctx.fillText('LEVEL GESCHAFFT', cx, cy - 34);
      ctx.fillStyle = theme.ink;
      ctx.font = `700 40px ${FONT}`;
      ctx.fillText(`+${g.clearBonus}`, cx, cy + 6);
      ctx.globalAlpha = 1;
    }
  }

  shooter(g) {
    const { ctx, theme } = this;
    const { x, y } = g.shooter;

    ctx.strokeStyle = theme.soft;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, R + 9, 0, TAU);
    ctx.stroke();

    // Direction tick
    const a = g.aim;
    ctx.strokeStyle = theme.ink;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (R + 14), y + Math.sin(a) * (R + 14));
    ctx.lineTo(x + Math.cos(a) * (R + 22), y + Math.sin(a) * (R + 22));
    ctx.stroke();
    ctx.globalAlpha = 1;

    const sw = Math.min(1, (g.time - g.swapAt) / 0.2);
    this.bubble(g, g.current, x, y, 0.85 + 0.15 * easeOutBack(sw));

    // Next bubble
    const n = g.nextPos;
    ctx.fillStyle = theme.faint;
    ctx.beginPath();
    ctx.arc(n.x, n.y, R * 0.95, 0, TAU);
    ctx.fill();
    this.bubble(g, g.next, n.x, n.y, 0.66);

    // Shots until the cluster grows
    const total = g.growEvery;
    const gap = 11;
    const sx = x + 62;
    for (let i = 0; i < total; i++) {
      const filled = i < g.shotsLeft;
      ctx.fillStyle = filled ? theme.ink : theme.soft;
      ctx.globalAlpha = filled ? (g.shotsLeft <= 2 ? 0.9 : 0.55) : 1;
      ctx.beginPath();
      ctx.arc(sx + i * gap, n.y, 3, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  effect(g, e) {
    const ctx = this.ctx;
    switch (e.k) {
      case 'pop': {
        const t = e.t / 0.22;
        if (t < 1) this.bubble(g, e.c, e.x, e.y, 1 + 0.3 * t, 1 - t);
        break;
      }
      case 'spark': {
        const t = e.t / e.life;
        ctx.fillStyle = PALETTE[e.c];
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (1 - t * 0.5), 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
        break;
      }
      case 'fall':
        if (e.t >= 0) this.bubble(g, e.c, e.x, e.y, 1, Math.max(0, Math.min(1, (g.H + 40 - e.y) / 120)));
        else this.bubble(g, e.c, e.x, e.y);
        break;
      case 'text': {
        const t = e.t / 1.0;
        ctx.globalAlpha = Math.max(0, 1 - t * t);
        ctx.fillStyle = this.theme.ink;
        ctx.font = `700 ${e.size || 20}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(e.text, e.x, e.y - 36 * t);
        ctx.globalAlpha = 1;
        break;
      }
    }
  }
}
