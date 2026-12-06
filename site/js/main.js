import { R, hexDist } from './hex.js';
import { Cluster } from './cluster.js';
import { Projectile, traceAim, clampAim } from './shooter.js';
import { bindInput, keys } from './input.js';
import { Renderer, PALETTE } from './render.js';
import { Sound } from './audio.js';
import { store } from './storage.js';

const W = 560;          // virtual field width
const HUD_H = 72;       // reserved space for the HUD at the top of the field
const SPEED = 1250;     // projectile speed (units/s)
const FRICTION = 1.3;   // angular damping
const SPIN = 7;         // how strongly hits spin the cluster
const CLEAR_TIME = 1.8;
const AIM_SHORT = { maxLen: 170, bounce: false };
const AIM_FULL = { maxLen: 1100, bounce: true };

const $ = id => document.getElementById(id);
const rand = n => Math.floor(Math.random() * n);

const g = {
  W, H: 800, HUD_H,
  state: 'menu', level: 1, score: 0,
  cluster: new Cluster(), proj: null, effects: [], aimPts: [],
  current: 0, next: 1, aim: -Math.PI / 2, swapAt: -1,
  time: 0, timer: 0, clearDuration: CLEAR_TIME, clearBonus: 0,
  shotsLeft: 7, growEvery: 7, growCount: 4, nColors: 4,
  center: { x: W / 2, y: 380 }, shooter: { x: W / 2, y: 720 }, nextPos: { x: 0, y: 0 },
  symbols: store.symbols,
};

const renderer = new Renderer($('game'));
const sound = new Sound(store.muted);
let layoutInfo = null;
let scene3d = null;      // three.js view, loaded on demand
let hudBottom = 0;       // px, used by the 3D camera framing

/* ---------- Layout ---------- */

function safeInsets() {
  const cs = getComputedStyle($('safe'));
  return {
    t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0,
    b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0,
  };
}

function layout() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const sa = safeInsets();
  const m = Math.min(vw, vh) > 600 ? 20 : 6;
  const aw = vw - sa.l - sa.r - 2 * m;
  const ah = vh - sa.t - sa.b - 2 * m;
  g.H = Math.round(Math.max(760, Math.min(1100, W * ah / aw)));
  const scale = Math.min(aw / W, ah / g.H);
  const ox = sa.l + m + (aw - W * scale) / 2;
  const oy = sa.t + m + (ah - g.H * scale) / 2;

  g.shooter = { x: W / 2, y: g.H - 78 };
  g.center = { x: W / 2, y: Math.round((HUD_H + g.shooter.y - 70) / 2) };
  g.nextPos = { x: W / 2 - 78, y: g.shooter.y + 10 };

  layoutInfo = { vw, vh, dpr: Math.min(window.devicePixelRatio || 1, 3), scale, ox, oy };
  renderer.resize(layoutInfo);

  const hud = $('hud');
  if (scene3d) {
    // 3D: HUD across the top of the screen, the camera frames the board below it
    const w = Math.min(vw - sa.l - sa.r - 16, 680);
    const h = Math.max(52, Math.min(64, vh * 0.07));
    hud.style.left = (vw - w) / 2 + 'px';
    hud.style.top = sa.t + 6 + 'px';
    hud.style.width = w + 'px';
    hud.style.height = h + 'px';
    hud.style.fontSize = '15px';
    hudBottom = sa.t + 6 + h;
    scene3d.relayout();
  } else {
    hud.style.left = ox + 'px';
    hud.style.top = oy + 'px';
    hud.style.width = W * scale + 'px';
    hud.style.height = HUD_H * scale + 'px';
    hud.style.fontSize = Math.max(12, Math.min(18, 21 * scale)) + 'px';
  }
  g.cluster.updateWorld(g.center.x, g.center.y);
}

function toVirtual(x, y) {
  if (scene3d) return scene3d.toVirtual(x, y);
  const L = layoutInfo;
  return { x: (x - L.ox) / L.scale, y: (y - L.oy) / L.scale };
}

/* ---------- Levels ---------- */

function levelConfig(l) {
  return {
    rings: Math.min(2 + Math.ceil(l / 2), 5),
    colors: Math.min(3 + Math.ceil(l / 2), 6),
    growEvery: Math.max(4, 8 - Math.floor(l / 2)),
    growCount: 3 + Math.min(l, 6),
  };
}

function buildCluster(l) {
  const cfg = levelConfig(l);
  const cl = new Cluster();
  cl.add(0, 0, -1);
  for (let ring = 1; ring <= cfg.rings; ring++) {
    for (let q = -ring; q <= ring; q++) {
      for (let r = Math.max(-ring, -q - ring); r <= Math.min(ring, -q + ring); r++) {
        if (hexDist(q, r) !== ring) continue;
        if (ring === cfg.rings && Math.random() < 0.3) continue;
        const nb = cl.neighbors({ q, r }).filter(n => n.c >= 0);
        const c = nb.length && Math.random() < 0.45 ? nb[rand(nb.length)].c : rand(cfg.colors);
        cl.add(q, r, c);
      }
    }
  }
  for (const f of cl.floating()) cl.remove(f);
  cl.theta = Math.random() * Math.PI * 2;
  cl.recompute();
  return cl;
}

function pickColor() {
  const cs = [...g.cluster.colors()];
  return cs.length ? cs[rand(cs.length)] : rand(g.nColors);
}

function validateColors() {
  const cs = g.cluster.colors();
  if (!cs.size) return;
  if (!cs.has(g.current)) g.current = pickColor();
  if (!cs.has(g.next)) g.next = pickColor();
}

function startLevel(l) {
  const cfg = levelConfig(l);
  g.level = l;
  g.nColors = cfg.colors;
  g.growEvery = cfg.growEvery;
  g.growCount = cfg.growCount;
  g.shotsLeft = cfg.growEvery;
  g.cluster = buildCluster(l);
  g.cluster.updateWorld(g.center.x, g.center.y);
  const now = g.time;
  for (const c of g.cluster.cells.values()) {
    if (!c.core) c.born = now + hexDist(c.q, c.r) * 0.05;
  }
  g.current = pickColor();
  g.next = pickColor();
  g.proj = null;
  updateHud();
}

function newGame() {
  g.score = 0;
  g.effects = [];
  startLevel(1);
  setState('playing');
}

/* ---------- State & UI ---------- */

function setState(s) {
  g.state = s;
  for (const id of ['ov-start', 'ov-pause', 'ov-over']) $(id).classList.remove('show');
  if (s === 'menu') $('ov-start').classList.add('show');
  if (s === 'paused') $('ov-pause').classList.add('show');
  if (s === 'over') $('ov-over').classList.add('show');
  $('hud').classList.toggle('hidden', s === 'menu');
  if (s === 'playing' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

function updateHud() {
  $('score').textContent = g.score.toLocaleString('de-DE');
  $('level').textContent = g.level;
  $('best').textContent = store.best.toLocaleString('de-DE');
}

function addScore(n, x, y) {
  if (!n) return;
  g.score += n;
  if (x != null) g.effects.push({ k: 'text', text: '+' + n, x, y, t: 0, size: n >= 200 ? 26 : 20 });
  updateHud();
}

function togglePause() {
  if (g.state === 'playing') setState('paused');
  else if (g.state === 'paused') setState('playing');
}

function setMute(m) {
  sound.muted = m;
  store.muted = m;
  document.body.classList.toggle('muted', m);
}

/* ---------- Actions ---------- */

function aimAt(p) {
  let dx = p.x - g.shooter.x;
  let dy = p.y - g.shooter.y;
  if (dy > -12) dy = -12;
  g.aim = clampAim(Math.atan2(dy, dx));
}

function fire() {
  if (g.state !== 'playing' || g.proj) return;
  g.proj = new Projectile(g.shooter.x, g.shooter.y, g.aim, g.current, SPEED);
  g.current = g.next;
  g.next = pickColor();
  g.swapAt = g.time;
  sound.shoot();
}

function swap() {
  if (g.state !== 'playing' || !store.swap) return;
  [g.current, g.next] = [g.next, g.current];
  g.swapAt = g.time;
  sound.swap();
}

function onHit(hit) {
  const cl = g.cluster;
  const p = g.proj;
  const { x: cx, y: cy } = g.center;
  g.proj = null;

  const lp = cl.toLocal(p.x, p.y, cx, cy);
  cl.impulse(p.x, p.y, p.vx, p.vy, cx, cy, SPIN);
  const s = cl.snapCell(lp.x, lp.y, hit);
  const cell = cl.add(s.q, s.r, p.c, g.time);
  cell.from = 0.82;
  cl.updateWorld(cx, cy);

  const group = cl.matchGroup(cell);
  if (group.length >= 3) {
    for (const b of group) {
      g.effects.push({ k: 'pop', c: b.c, x: b.wx, y: b.wy, t: 0 });
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 120;
        g.effects.push({ k: 'spark', c: b.c, x: b.wx, y: b.wy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 2 + Math.random() * 2.5, t: 0, life: 0.35 + Math.random() * 0.2 });
      }
      cl.remove(b);
    }
    const loose = cl.floating();
    for (const b of loose) {
      const rx = b.wx - cx, ry = b.wy - cy, len = Math.hypot(rx, ry) || 1;
      g.effects.push({
        k: 'fall', c: b.c, x: b.wx, y: b.wy, t: 0,
        vx: -cl.omega * ry + rx / len * 70 + (Math.random() - 0.5) * 60,
        vy: cl.omega * rx + ry / len * 40 - 120 - Math.random() * 80,
      });
      cl.remove(b);
    }
    const n = group.length, m = loose.length;
    addScore(10 * n + 20 * m * (1 + Math.floor(m / 4)), cell.wx, cell.wy);
    sound.pop(n);
    if (m) sound.fall(m);
  } else {
    sound.stick();
    consumeShot();
  }

  cl.recompute();
  validateColors();
  if (cl.count === 1) levelClear();
  else if (touchesEdge()) gameOver();
}

function onMiss() {
  g.proj = null;
  consumeShot();
  g.cluster.recompute();
  if (touchesEdge()) gameOver();
}

function consumeShot() {
  g.shotsLeft--;
  if (g.shotsLeft <= 0) {
    grow();
    g.shotsLeft = g.growEvery;
  }
}

function grow() {
  const cl = g.cluster;
  const spots = cl.perimeter();
  for (let i = spots.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  const cs = [...cl.colors()];
  const pool = cs.length ? cs : [rand(g.nColors)];
  for (const s of spots.slice(0, g.growCount)) {
    const nb = cl.neighbors(s).filter(n => n.c >= 0);
    const c = nb.length && Math.random() < 0.5 ? nb[rand(nb.length)].c : pool[rand(pool.length)];
    const cell = cl.add(s.q, s.r, c, g.time + Math.random() * 0.15);
    cell.from = 0;
  }
  cl.updateWorld(g.center.x, g.center.y);
  sound.grow();
}

function levelClear() {
  g.clearBonus = 250 * g.level;
  addScore(g.clearBonus);
  g.timer = CLEAR_TIME;
  g.state = 'clear';
  sound.level();
}

function gameOver() {
  const cl = g.cluster;
  const { x: cx, y: cy } = g.center;
  for (const b of [...cl.cells.values()]) {
    if (b.core) continue;
    const rx = b.wx - cx, ry = b.wy - cy, len = Math.hypot(rx, ry) || 1;
    const delay = len / 600 + Math.random() * 0.15;
    g.effects.push({
      k: 'fall', c: b.c, x: b.wx, y: b.wy, t: -delay,
      vx: rx / len * 90 + (Math.random() - 0.5) * 80, vy: -80 - Math.random() * 120,
    });
    cl.remove(b);
  }
  cl.recompute();
  if (g.score > store.best) {
    store.best = g.score;
    $('ov-over').classList.add('record');
  } else {
    $('ov-over').classList.remove('record');
  }
  $('final-score').textContent = g.score.toLocaleString('de-DE');
  $('final-level').textContent = g.level;
  updateHud();
  g.timer = 1.3;
  g.state = 'dying';
  sound.over();
}

// The game is lost only when a bubble actually touches the edge of the field
// (also while the cluster keeps turning after a hit).
function touchesEdge() {
  const r = R * 0.93;
  for (const c of g.cluster.cells.values()) {
    if (c.core) continue;
    if (c.wx - r < 0 || c.wx + r > W || c.wy - r < 0 || c.wy + r > g.H) return true;
  }
  return false;
}

/* ---------- Loop ---------- */

function update(dt) {
  const cl = g.cluster;
  const { x: cx, y: cy } = g.center;

  if (g.state !== 'paused') g.time += dt;
  if (g.state === 'menu') {
    cl.theta += 0.22 * dt;
    cl.updateWorld(cx, cy);
  } else if (g.state === 'playing' || g.state === 'clear' || g.state === 'dying') {
    cl.step(dt, FRICTION);
    cl.updateWorld(cx, cy);

    if (g.state === 'playing') {
      if (keys.left) g.aim = clampAim(g.aim - 1.6 * dt);
      if (keys.right) g.aim = clampAim(g.aim + 1.6 * dt);
      if (g.proj) {
        const res = g.proj.step(dt, W, g.H, cl);
        if (res === 'out') onMiss();
        else if (res) onHit(res);
      }
      if (g.state === 'playing' && touchesEdge()) gameOver();
      g.aimPts = g.proj ? [] : traceAim(g.shooter.x, g.shooter.y, g.aim, W, g.H, cl, store.aimFull ? AIM_FULL : AIM_SHORT);
    } else {
      g.timer -= dt;
      if (g.timer <= 0) {
        if (g.state === 'clear') { startLevel(g.level + 1); g.state = 'playing'; }
        else setState('over');
      }
    }
  }

  if (g.state === 'menu' || g.state === 'paused') return;
  for (const e of g.effects) {
    e.t += dt;
    if (e.k === 'fall' && e.t >= 0) {
      e.vy += 2000 * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
    } else if (e.k === 'spark') {
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vx *= 0.92; e.vy *= 0.92;
    }
  }
  g.effects = g.effects.filter(e =>
    e.k === 'fall' ? e.y < g.H + 60 :
    e.k === 'pop' ? e.t < 0.25 :
    e.k === 'spark' ? e.t < e.life :
    e.t < 1.0);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  update(dt);
  if (scene3d) scene3d.render(g);
  else renderer.draw(g);
  requestAnimationFrame(frame);
}

/* ---------- 2D / 3D view ---------- */

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

function updateViewControls() {
  const v = store.view;
  for (const b of document.querySelectorAll('[data-view]')) {
    b.setAttribute('aria-checked', String(b.dataset.view === v));
  }
  for (const el of document.querySelectorAll('.opt-lite')) el.checked = store.lite3d;
  document.body.classList.toggle('want3d', v === '3d');
}

let viewToken = 0;
async function setView(v) {
  const token = ++viewToken;
  if (v === '3d' && !hasWebGL()) v = '2d';
  store.view = v;
  updateViewControls();
  if (scene3d) { scene3d.dispose(); scene3d = null; }
  if (v === '3d') {
    document.body.classList.add('loading3d');
    try {
      const mod = await import('./scene3d.js');
      if (token !== viewToken) return;
      scene3d = mod.createScene3D($('stage'), { lite: store.lite3d, topInset: () => hudBottom });
    } catch (err) {
      console.error('3D view unavailable, using 2D', err);
      store.view = '2d';
      updateViewControls();
    }
    document.body.classList.remove('loading3d');
  }
  document.body.classList.toggle('view3d', !!scene3d);
  layout();
}

/* ---------- Boot ---------- */

function boot() {
  layout();
  window.addEventListener('resize', layout);
  window.visualViewport?.addEventListener('resize', layout);
  window.addEventListener('orientationchange', () => setTimeout(layout, 120));

  // Demo cluster behind the start screen
  g.cluster = buildCluster(3);
  g.cluster.updateWorld(g.center.x, g.center.y);

  bindInput($('stage'), {
    canPlay: () => g.state === 'playing',
    toVirtual,
    isOnNext: p => store.swap && Math.hypot(p.x - g.nextPos.x, p.y - g.nextPos.y) < R * 1.6,
    aimAt, fire, swap, togglePause,
    unlock: () => sound.unlock(),
    toggleMute: () => setMute(!sound.muted),
    enter: () => {
      if (g.state === 'menu' || g.state === 'over') newGame();
      else if (g.state === 'paused') setState('playing');
    },
  });

  const tap = (id, fn) => $(id).addEventListener('click', e => { sound.unlock(); fn(e); });
  tap('btn-play', newGame);
  tap('btn-again', newGame);
  tap('btn-resume', () => setState('playing'));
  tap('btn-restart', newGame);
  tap('btn-menu', () => { g.effects = []; setState('menu'); });
  tap('btn-pause', togglePause);
  tap('btn-center', () => scene3d?.resetView());
  tap('btn-mute', () => setMute(!sound.muted));

  const swapOpts = document.querySelectorAll('.opt-swap');
  for (const el of swapOpts) {
    el.checked = store.swap;
    el.addEventListener('change', () => {
      store.swap = el.checked;
      for (const o of swapOpts) o.checked = el.checked;
    });
  }

  const aimOpts = document.querySelectorAll('.opt-aim');
  for (const el of aimOpts) {
    el.checked = store.aimFull;
    el.addEventListener('change', () => {
      store.aimFull = el.checked;
      for (const o of aimOpts) o.checked = el.checked;
    });
  }

  const sym = $('opt-symbols');
  sym.checked = g.symbols;
  sym.addEventListener('change', () => { g.symbols = store.symbols = sym.checked; });

  for (const b of document.querySelectorAll('[data-view]')) {
    b.addEventListener('click', () => { if (b.dataset.view !== store.view) setView(b.dataset.view); });
  }
  for (const el of document.querySelectorAll('.opt-lite')) {
    el.addEventListener('change', () => { store.lite3d = el.checked; if (store.view === '3d') setView('3d'); });
  }
  updateViewControls();
  if (store.view === '3d') setView('3d');

  setMute(store.muted);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && g.state === 'playing') setState('paused');
  });

  updateHud();
  setState('menu');
  requestAnimationFrame(frame);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

if (new URLSearchParams(location.search).has('debug')) window.__g = g;
boot();
