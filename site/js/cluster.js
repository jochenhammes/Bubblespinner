import { R, DIRS, key, toLocal, fromLocal } from './hex.js';

// A rotating cluster of bubbles on a hex grid, anchored to a fixed core at (0,0).
export class Cluster {
  constructor() {
    this.cells = new Map();
    this.theta = 0;
    this.omega = 0;
    this.cos = 1;
    this.sin = 0;
    this.inertia = 1;
    this.maxR = 0;
  }

  get count() { return this.cells.size; }

  add(q, r, c, born = -1) {
    const p = toLocal(q, r);
    const cell = { q, r, c, x: p.x, y: p.y, wx: 0, wy: 0, born, core: c < 0 };
    this.cells.set(key(q, r), cell);
    return cell;
  }

  get(q, r) { return this.cells.get(key(q, r)); }
  has(q, r) { return this.cells.has(key(q, r)); }
  remove(cell) { this.cells.delete(key(cell.q, cell.r)); }

  neighbors(cell) {
    const out = [];
    for (const [dq, dr] of DIRS) {
      const n = this.get(cell.q + dq, cell.r + dr);
      if (n) out.push(n);
    }
    return out;
  }

  // Moment of inertia and outer radius; call after structural changes.
  recompute() {
    let I = 40000, m = 0;
    for (const c of this.cells.values()) {
      const d2 = c.x * c.x + c.y * c.y;
      I += d2 + R * R;
      if (d2 > m) m = d2;
    }
    this.inertia = I;
    this.maxR = Math.sqrt(m) + R;
  }

  step(dt, friction) {
    this.theta += this.omega * dt;
    this.omega *= Math.exp(-friction * dt);
    if (Math.abs(this.omega) < 0.003) this.omega = 0;
  }

  updateWorld(cx, cy) {
    this.cos = Math.cos(this.theta);
    this.sin = Math.sin(this.theta);
    for (const c of this.cells.values()) {
      c.wx = cx + c.x * this.cos - c.y * this.sin;
      c.wy = cy + c.x * this.sin + c.y * this.cos;
    }
  }

  toLocal(px, py, cx, cy) {
    const dx = px - cx, dy = py - cy;
    return { x: dx * this.cos + dy * this.sin, y: -dx * this.sin + dy * this.cos };
  }

  // Angular impulse from a projectile hitting at (px,py) with velocity (vx,vy).
  impulse(px, py, vx, vy, cx, cy, k) {
    const rx = px - cx, ry = py - cy;
    this.omega += k * (rx * vy - ry * vx) / this.inertia;
    this.omega = Math.max(-5, Math.min(5, this.omega));
  }

  hitTest(px, py, rad) {
    let best = null, bd = rad * rad;
    for (const c of this.cells.values()) {
      const dx = c.wx - px, dy = c.wy - py;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // Nearest free cell next to the hit bubble (or its neighbours) for a local point.
  snapCell(lx, ly, hit) {
    let best = null, bd = Infinity;
    const consider = (q, r) => {
      if (this.has(q, r)) return;
      const p = toLocal(q, r);
      const d = (p.x - lx) ** 2 + (p.y - ly) ** 2;
      if (d < bd) { bd = d; best = { q, r }; }
    };
    for (const s of [hit, ...this.neighbors(hit)]) {
      for (const [dq, dr] of DIRS) consider(s.q + dq, s.r + dr);
    }
    if (!best) {
      const g = fromLocal(lx, ly);
      if (!this.has(g.q, g.r)) best = g;
      else for (const p of this.perimeter()) consider(p.q, p.r);
    }
    return best;
  }

  matchGroup(start) {
    const out = [start], seen = new Set([start]);
    for (let i = 0; i < out.length; i++) {
      for (const n of this.neighbors(out[i])) {
        if (!seen.has(n) && n.c === start.c) { seen.add(n); out.push(n); }
      }
    }
    return out;
  }

  // Bubbles no longer connected to the core.
  floating() {
    const core = this.get(0, 0);
    const seen = new Set();
    if (core) {
      const stack = [core];
      seen.add(core);
      while (stack.length) {
        for (const n of this.neighbors(stack.pop())) {
          if (!seen.has(n)) { seen.add(n); stack.push(n); }
        }
      }
    }
    return [...this.cells.values()].filter(c => !seen.has(c));
  }

  perimeter() {
    const out = new Map();
    for (const c of this.cells.values()) {
      for (const [dq, dr] of DIRS) {
        const q = c.q + dq, r = c.r + dr, k = key(q, r);
        if (!this.cells.has(k) && !out.has(k)) out.set(k, { q, r });
      }
    }
    return [...out.values()];
  }

  colors() {
    const s = new Set();
    for (const c of this.cells.values()) if (c.c >= 0) s.add(c.c);
    return s;
  }
}
