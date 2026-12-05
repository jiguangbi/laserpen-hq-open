// Occupancy grid + 8-neighbour A* with line-of-sight smoothing.
// The grid is built once per obstacle list (each floor rebuild creates a fresh list) and cached on it.
import {PROP_CLEARANCE} from './movement.js';
const CELL = 0.2, RADIUS = PROP_CLEARANCE; // extra clearance on top of the obstacles' own padding

export function gridFor(obstacles) {
  if (obstacles.__grid) return obstacles.__grid;
  const bx = obstacles.bounds?.x || 9.6, bz = obstacles.bounds?.z || 7.1;
  const w = Math.ceil((bx * 2) / CELL) + 1, h = Math.ceil((bz * 2) / CELL) + 1, ox = -bx, oz = -bz;
  const blocked = new Uint8Array(w * h);
  for (const o of obstacles) {
    const x0 = Math.max(0, Math.floor((o.x - o.w / 2 - RADIUS - ox) / CELL)), x1 = Math.min(w - 1, Math.ceil((o.x + o.w / 2 + RADIUS - ox) / CELL));
    const z0 = Math.max(0, Math.floor((o.z - o.d / 2 - RADIUS - oz) / CELL)), z1 = Math.min(h - 1, Math.ceil((o.z + o.d / 2 + RADIUS - oz) / CELL));
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const cx = ox + i * CELL, cz = oz + j * CELL;
      if (Math.abs(cx - o.x) < o.w / 2 + RADIUS && Math.abs(cz - o.z) < o.d / 2 + RADIUS) blocked[j * w + i] = 1;
    }
  }
  const g = { w, h, ox, oz, blocked, cell: CELL };
  Object.defineProperty(obstacles, '__grid', { value: g, enumerable: false, configurable: true });
  return g;
}
const idx = (g, i, j) => j * g.w + i;
const free = (g, i, j) => i >= 0 && j >= 0 && i < g.w && j < g.h && !g.blocked[idx(g, i, j)];
const toCell = (g, p) => [Math.round((p.x - g.ox) / g.cell), Math.round((p.z - g.oz) / g.cell)];
const toWorld = (g, i, j) => ({ x: g.ox + i * g.cell, z: g.oz + j * g.cell });

function nearestFree(g, [i, j], max = 12) {
  if (free(g, i, j)) return [i, j];
  for (let r = 1; r <= max; r++) {
    let best = null, bd = 1e9;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !free(g, i + di, j + dj)) continue;
      const d = di * di + dj * dj; if (d < bd) { bd = d; best = [i + di, j + dj]; }
    }
    if (best) return best;
  }
  return null;
}
// v8: when the start cell sits inside its own chair/desk padding, seed A* from every free cell of the first two
// free rings (not only the single nearest one), so a closed pocket on one side cannot hide an open exit on the other.
function startCells(g, [i, j], max = 12) {
  if (free(g, i, j)) return [[i, j, 0]];
  const out = []; let first = 0;
  for (let r = 1; r <= max && (!first || r <= first + 1); r++) {
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (Math.max(Math.abs(di), Math.abs(dj)) === r && free(g, i + di, j + dj)) out.push([i + di, j + dj, Math.hypot(di, dj)]);
    if (out.length && !first) first = r;
  }
  return out;
}
function los(g, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], n = Math.ceil(Math.hypot(dx, dz) * 3);
  for (let k = 0; k <= n; k++) { const t = n ? k / n : 0, x = a[0] + dx * t, z = a[1] + dz * t;
    // check the 4 cells the sample touches so diagonal shortcuts never graze a corner
    const fx = Math.floor(x), fz = Math.floor(z), cx = Math.ceil(x), cz = Math.ceil(z);
    if (!free(g, fx, fz) || !free(g, cx, cz) || !free(g, fx, cz) || !free(g, cx, fz)) return false; }
  return true;
}

// returns an array of {x,z} waypoints (excluding the start), or null if unreachable
export function findPath(obstacles, from, to) {
  const g = gridFor(obstacles), ss = startCells(g, toCell(g, from)), es = startCells(g, toCell(g, to)), e = toCell(g, to);
  if (!ss.length || !es.length) return null;
  const N = g.w * g.h, gs = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = []; const push = (k, f) => { heap.push([f, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const H = (i, j) => { const dx = Math.abs(i - e[0]), dz = Math.abs(j - e[1]); return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz); };
  const goals = new Set(es.map(([a, b]) => idx(g, a, b))); let ek = -1; for (const [si, sj, c0] of ss) { const sk = idx(g, si, sj); if (c0 < gs[sk]) { gs[sk] = c0; push(sk, c0 + H(si, sj)); } }
  const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  let found = false, iter = 0;
  while (heap.length && iter++ < 60000) {
    const [, k] = pop(); if (closed[k]) continue; closed[k] = 1; if (goals.has(k)) { ek = k; found = true; break; }
    const i = k % g.w, j = (k / g.w) | 0;
    for (const [di, dj, c] of D) {
      const ni = i + di, nj = j + dj; if (!free(g, ni, nj)) continue;
      if (di && dj && (!free(g, i + di, j) || !free(g, i, j + dj))) continue; // no corner cutting
      const nk = idx(g, ni, nj), ng = gs[k] + c; if (ng < gs[nk]) { gs[nk] = ng; came[nk] = k; push(nk, ng + H(ni, nj)); }
    }
  }
  if (!found) return null;
  const cells = []; for (let k = ek; k !== -1; k = came[k]) cells.push([k % g.w, (k / g.w) | 0]); cells.reverse();
  // string pulling
  const out = [cells[0]]; let a = 0;
  while (a < cells.length - 1) { let b = cells.length - 1; while (b > a + 1 && !los(g, cells[a], cells[b])) b--; out.push(cells[b]); a = b; }
  const pts = out.map(c => toWorld(g, ...c));
  if (Math.hypot(pts[0].x - from.x, pts[0].z - from.z) < 0.05) pts.shift();
  pts.push({ x: to.x, z: to.z }); // final step onto the exact station / rest point
  return pts;
}
// debug helper: is a world point inside an (unpadded) obstacle footprint?
export function insideObstacle(obstacles, p, pad = 0.2) {
  return obstacles.some(o => Math.abs(p.x - o.x) < o.w / 2 - pad && Math.abs(p.z - o.z) < o.d / 2 - pad);
}
