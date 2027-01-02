// The curtains of every home's windows for Unreal (docs/230-homes.md), by the page's own rule (docs/curtains.mjs). A window has two folded
// lengths and a rod; a length is one of a few shared ones, brought to its window's size. So 14,000 windows are some fifteen small
// models in fifteen cloths, and what hangs is the same from the street, from far off and from inside (KerbsideHomeCurtains.cpp).
import { CLOTHS, curtainOf, foldedLength, HEM_M, lengths, OPENS, ROD_UP_M, FOLD_M, TILE_M } from "../../docs/curtains.mjs";

export const FOLDS = [4, 6, 9, 13, 18], HIGHS = [1.3, 1.9, 2.7], ROD = FOLDS.length * HIGHS.length, RODCLOTH = CLOTHS.length, NUMBERS = 9;
const nearest = (list, v) => list.reduce((b, q, i) => (Math.abs(Math.log(q / v)) < Math.abs(Math.log(list[b] / v)) ? i : b), 0), cm = (v) => Math.round(v * 1000) / 10;
export const unitName = (i) => (i === ROD ? "SM_curtain_rod" : `SM_curtain_${FOLDS[i % FOLDS.length]}_${Math.round(HIGHS[Math.floor(i / FOLDS.length)] * 100)}`);

//: One shared length, a meter wide, high and deep about its own foot: {pos, nor, uv, col, idx}. A rod: a meter long, two centimeters thick.
export function unitOf(i) {
  if (i === ROD) { const k = 8, pos = [], nor = [], uv = [], col = [], idx = []; for (let j = 0; j <= k; j += 1) for (const x of [-0.5, 0.5]) { const a = (j / k) * 2 * Math.PI; pos.push(x, Math.cos(a) * 0.5, Math.sin(a) * 0.5); nor.push(0, Math.cos(a), Math.sin(a)); uv.push(x, j / k); col.push(1, 1, 1); } for (let j = 0; j < k; j += 1) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } return { pos, nor, uv, col, idx }; }
  const folds = FOLDS[i % FOLDS.length], high = HIGHS[Math.floor(i / FOLDS.length)], full = folds * FOLD_M, f = foldedLength(-0.5, 0.5, high, full, 0.37 * i + 0.2), deep = Math.max(...f.pos.filter((_, k) => k % 3 === 2).map(Math.abs)), n = f.pos.length / 3, rows = 4;
  const pos = f.pos.map((v, k) => (k % 3 === 1 ? v / high : k % 3 === 2 ? v / deep / 2 : v)), uv = []; for (let k = 0; k < n; k += 1) uv.push((Math.floor(k / rows) / (n / rows - 1)) * (full / TILE_M), f.uv[k * 2 + 1]);
  // (The folds' own shading: across a fold the cloth turns; worked out at the size it hangs in, about a third drawn together.)
  const nor = new Array(f.pos.length).fill(0), wide = full * 0.6, size = [wide, high, 0.085]; for (let k = 0; k < f.idx.length; k += 3) { const [a, b, c] = f.idx.slice(k, k + 3).map((q) => [0, 1, 2].map((e) => pos[q * 3 + e] * size[e])), u = b.map((v, e) => v - a[e]), w = c.map((v, e) => v - a[e]), m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const q of f.idx.slice(k, k + 3)) for (let e = 0; e < 3; e += 1) nor[q * 3 + e] += m[e]; }
  const flip = nor.reduce((t, v, k) => t + (k % 3 === 2 ? v : 0), 0) < 0 ? -1 : 1; for (let k = 0; k < n; k += 1) { const v = [0, 1, 2].map((e) => nor[k * 3 + e] * flip * size[e]), L = Math.hypot(...v) || 1; for (let e = 0; e < 3; e += 1) nor[k * 3 + e] = v[e] / L; }
  const idx = flip > 0 ? f.idx : f.idx.flatMap((_, k) => (k % 3 ? [] : [f.idx[k], f.idx[k + 2], f.idx[k + 1]]));
  return { pos, nor, uv, col: f.shade.flatMap((v) => [v, v, v]), idx };
}

//: What hangs in a home's windows: nine numbers a piece, from the home's origin in cm: x, y, z of its foot's middle, its turn, how wide, deep and
//: high, which length, which cloth.
export function hangsOf(house, wall = 0.28) {
  const out = [];
  for (const o of house.envelope.windows) {
    const c = curtainOf(house.id, o.w, o.h, o.id); if (!c) continue; if (o.shut) c.open = 0;
    const L = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) || 1, u = [(o.b[0] - o.a[0]) / L, (o.b[1] - o.a[1]) / L], [nx, ny] = o.normal, along = u[0] * -ny + u[1] * nx < 0 ? -1 : 1, s = along > 0 ? o.u : o.u + o.w, off = wall / 2 + 0.065, high = o.h + ROD_UP_M - HEM_M;
    const d = [u[0] * along, u[1] * along], rot = (Math.atan2(d[1], d[0]) * 180) / Math.PI, yaw = Math.round(((((180 - rot) % 360) + 540) % 360 - 180) * 10) / 10, full = (o.w / 2 + 0.12) * 1.9;
    const at = (t) => [cm(o.a[0] + u[0] * s + d[0] * t - nx * off), cm(-(o.a[1] + u[1] * s + d[1] * t - ny * off))];
    for (const [p, q] of lengths(o.w, c.open)) { const folds = Math.max(2, Math.round(full / FOLD_M)), pitch = (q - p) / folds, deep = Math.min(0.05, Math.max(0.03, Math.sqrt(Math.max(0.0001, (FOLD_M * 0.95) ** 2 - pitch ** 2)) * 0.42)); out.push([...at((p + q) / 2), cm(o.v + HEM_M), yaw, cm(q - p), cm(deep * 2.3), cm(high), nearest(FOLDS, folds) + FOLDS.length * nearest(HIGHS, high), CLOTHS.indexOf(c.cloth)]); }
    out.push([...at(o.w / 2), cm(o.v + o.h + ROD_UP_M + 0.005), yaw, cm(o.w + 0.5), 2.2, 2.2, ROD, RODCLOTH]);
  }
  return out;
}
export { CLOTHS, OPENS };
