const KEY = 'orbitpop.v1';
const data = { best: 0, muted: false, symbols: false };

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
};
