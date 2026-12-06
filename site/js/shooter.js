import { R, D } from './hex.js';

export const HIT_RADIUS = D * 0.86;
const MIN_AIM = -Math.PI + 0.12;
const MAX_AIM = -0.12;

export const clampAim = a => Math.max(MIN_AIM, Math.min(MAX_AIM, a));

export class Projectile {
  constructor(x, y, angle, c, speed) {
    this.x = x;
    this.y = y;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.c = c;
  }

  // Advances the projectile. Returns the hit cell, 'out', or null.
  step(dt, W, H, cluster) {
    const speed = Math.hypot(this.vx, this.vy);
    const n = Math.max(1, Math.ceil(speed * dt / (R * 0.4)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.x += this.vx * h;
      this.y += this.vy * h;
      if (this.x < R) { this.x = 2 * R - this.x; this.vx = Math.abs(this.vx); }
      else if (this.x > W - R) { this.x = 2 * (W - R) - this.x; this.vx = -Math.abs(this.vx); }
      if (this.y < R) { this.y = 2 * R - this.y; this.vy = Math.abs(this.vy); }
      if (this.y > H + R) return 'out';
      const hit = cluster.hitTest(this.x, this.y, HIT_RADIUS);
      if (hit) return hit;
    }
    return null;
  }
}

// Dotted aim guide. With `bounce` it follows wall reflections up to the cluster;
// otherwise it is a short straight line that ends at the first wall.
export function traceAim(sx, sy, angle, W, H, cluster, { maxLen = 1100, bounce = true } = {}) {
  let x = sx, y = sy;
  let vx = Math.cos(angle), vy = Math.sin(angle);
  const pts = [];
  const step = 5;
  let dist = 0, nextDot = 30;
  while (dist < maxLen) {
    x += vx * step; y += vy * step; dist += step;
    if (!bounce && (x < R || x > W - R || y < R)) break;
    if (x < R) { x = 2 * R - x; vx = -vx; }
    else if (x > W - R) { x = 2 * (W - R) - x; vx = -vx; }
    if (y < R) { y = 2 * R - y; vy = -vy; }
    if (y > H) break;
    if (cluster.hitTest(x, y, HIT_RADIUS)) { pts.push({ x, y, end: true }); break; }
    if (dist >= nextDot) { pts.push({ x, y }); nextDot += 22; }
  }
  return pts;
}
