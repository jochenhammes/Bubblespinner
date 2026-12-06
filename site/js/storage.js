const KEY = 'orbitpop.v1';
const data = { best: 0, muted: false, symbols: false, view: '2d', lite3d: false, aimFull: false, swap: false };

try {
  Object.assign(data, JSON.parse(localStorage.getItem(KEY) || '{}'));
} catch { /* storage unavailable */ }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

export const store = {
  get best() { return data.best; },
  set best(v) { data.best = v; save(); },
  get muted() { return data.muted; },
  set muted(v) { data.muted = v; save(); },
  get symbols() { return data.symbols; },
  set symbols(v) { data.symbols = v; save(); },
  get view() { return data.view; },
  set view(v) { data.view = v; save(); },
  get swap() { return data.swap; },
  set swap(v) { data.swap = v; save(); },
  get aimFull() { return data.aimFull; },
  set aimFull(v) { data.aimFull = v; save(); },
  get lite3d() { return data.lite3d; },
  set lite3d(v) { data.lite3d = v; save(); },
};
