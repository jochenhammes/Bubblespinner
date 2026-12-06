// Axial hex grid helpers. All distances are in virtual field units.
export const R = 20;            // bubble radius
export const D = R * 2;         // distance between neighbouring cell centres
const ROW = D * Math.sqrt(3) / 2;

export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];

export const key = (q, r) => q + ',' + r;

export function toLocal(q, r) {
  return { x: D * (q + r / 2), y: ROW * r };
}

export function fromLocal(x, y) {
  const r = y / ROW;
  const q = x / D - r / 2;
  return roundAxial(q, r);
}

function roundAxial(q, r) {
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq, r: rr };
}

export const hexDist = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
