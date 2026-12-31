// Gaps in the walk's top through which one sees the dark below it (docs/202-ground.md), found and closed:
//   node tools/unreal/walk_gaps.mjs <folder of a finished area, or a list of "before<tab>after" folders> [--places n]      the count, a line a square
// A gap: an edge of the walk's top that no other face shares, beyond which the walk goes on within 12 cm, more than a centimetre away or lower.
import { readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Ground, soupOf } from "./ground_mend.mjs";
import { readTile } from "./recut_squares.mjs";

const { hypot, abs, min, max, round, floor } = Math;
export const GAP = { reach_m: 0.12, seen_m: 0.01, plain_m: 0.03, step_m: 0.1, join_m: 0.03, lift_m: 0.1, piece_m: 0.2, under_m: 0.012 };
const AWAY = [0.004, 0.01, 0.02, 0.035, 0.05, 0.08, 0.12], at = (s, i) => { const r = s.V[i], o = s.at; return [r[o], r[o + 1], r[o + 2]]; };
//: The faces on a square's line stay as they are, or its neighbour does not meet it any more: their corners, by key. ``box``: [x0, z0, x1, z1].
export function heldBy(soups, box) {
  const held = new Set(); if (box) for (const s of soups) for (const t of s.T) { const v = t.map((i) => at(s, i)), on = [0, 2].some((q, n) => [box[n], box[n + 2]].some((l) => min(...v.map((p) => p[q])) < l + 0.02 && max(...v.map((p) => p[q])) > l - 0.02)); if (on) for (const p of v) held.add(key(p)); } return held;
}
const lying = ([a, b, c]) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], ny = uz * vx - ux * vz, l = hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx); return l > 1e-9 && abs(ny) > 0.5 * l; };
const key = (p) => `${round(p[0] * 500)},${round(p[1] * 500)},${round(p[2] * 500)}`;
//: The open edges of the top of ``soups`` together: [{ soup, t, k, a, b, nx, nz, L }...], n outward, and the top itself.
export function openEdges(soups) {
  const top = new Ground(0.5), any = new Ground(0.5), E = new Map(); for (const s of soups) { any.add("walk", s); const flat = { V: s.V, at: s.at, T: s.T.filter((t) => lying(t.map((i) => at(s, i)))) }; top.add("walk", flat); for (const t of flat.T) for (let k = 0; k < 3; k += 1) { const a = at(s, t[k]), b = at(s, t[(k + 1) % 3]), q = [key(a), key(b)].sort().join("|"), l = E.get(q); if (l) l.push(null); else E.set(q, [{ soup: s, t, k, a, b, c: at(s, t[(k + 2) % 3]) }]); } }
  const out = []; for (const l of E.values()) { if (l.length > 1) continue; const e = l[0], { a, b, c } = e, L = hypot(b[0] - a[0], b[2] - a[2]); if (L < 0.004) continue; let nx = (b[2] - a[2]) / L, nz = -(b[0] - a[0]) / L; if ((c[0] - a[0]) * nx + (c[2] - a[2]) * nz > 0) { nx = -nx; nz = -nz; }
    // (Only the top: the walk has an underside of the same name.)
    const m = [0, 1, 2].map((q) => (a[q] + b[q]) / 2), t = top.top(m[0] - nx * 0.004, m[2] - nz * 0.004, m[1] - 0.05, m[1] + 0.4); if (t && t[0] > m[1] + 0.03) continue; out.push({ ...e, nx, nz, L }); }
  return { edges: out, top, any };
}
//: Along an open edge, a piece each few cm: [{ f0, f1, away, low }...] where the walk goes on: how far off and how much lower (negative: higher).
export function beyond(e, top, piece = 0.05) {
  const n = max(1, round(e.L / piece)), out = []; for (let i = 0; i < n; i += 1) { const f = (i + 0.5) / n, p = [0, 1, 2].map((q) => e.a[q] + (e.b[q] - e.a[q]) * f); for (const d of AWAY) { const r = top.top(p[0] + e.nx * d, p[2] + e.nz * d, p[1] - GAP.step_m, p[1] + GAP.step_m); if (r) { out.push({ f0: i / n, f1: (i + 1) / n, away: d, low: p[1] - r[0] }); break; } } } return out;
}
//: { wide, high: metres of gap, by width and by height; over: metres of them over 3 cm; places } . Each gap once: by height from its upper side, by width half from each.
export function gapsOf(soups) {
  const { edges, top, any } = openEdges(soups), out = { wide: 0, high: 0, over: 0, most_m: 0, places: [] }; for (const e of edges) { let m = 0, worst = 0; for (const g of beyond(e, top)) { const f = (g.f0 + g.f1) / 2, p = [0, 1, 2].map((q) => e.a[q] + (e.b[q] - e.a[q]) * f), z = any.top(p[0] + e.nx * 0.002, p[2] + e.nz * 0.002, p[1] - 0.0095, p[1] + 0.0095); if (z && !top.top(p[0] + e.nx * 0.002, p[2] + e.nz * 0.002, p[1] - 0.0095, p[1] + 0.0095)) continue; const l = e.L * (g.f1 - g.f0); if (g.away > GAP.plain_m) out.over += l / 2; else if (g.low > GAP.plain_m) out.over += l; if (g.away > GAP.seen_m) { out.wide += l / 2; m += l / 2; worst = max(worst, g.away); } else if (g.low > GAP.seen_m) { out.high += l; m += l; worst = max(worst, g.low); } } if (m > 0) { out.most_m = max(out.most_m, worst); out.places.push([m, (e.a[0] + e.b[0]) / 2, (e.a[2] + e.b[2]) / 2, worst]); } } return out;
}
//: Open corners of the top within ``join_m`` in plan and ``lift_m`` in height of one another drawn to their middle, all copies of each. How many moved.
export function joinCorners(soups, held = new Set()) {
  const { edges } = openEdges(soups), open = new Map(); for (const e of edges) for (const p of [e.a, e.b]) if (!held.has(key(p)) && !open.has(key(p))) open.set(key(p), p); const ks = [...open.keys()], ps = [...open.values()], up = ks.map((_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, C = 0.1, cells = new Map(); ps.forEach((p, i) => { const k = `${floor(p[0] / C)},${floor(p[2] / C)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); });
  const pairs = []; ps.forEach((p, i) => { const ci = floor(p[0] / C), cj = floor(p[2] / C); for (let a = ci - 1; a <= ci + 1; a += 1) for (let b = cj - 1; b <= cj + 1; b += 1) for (const j of cells.get(`${a},${b}`) || []) if (j > i) { const q = ps[j], d = hypot(p[0] - q[0], p[2] - q[2]); if (d < GAP.join_m && abs(p[1] - q[1]) < GAP.lift_m) pairs.push([d + abs(p[1] - q[1]), i, j]); } });
  // (Nearest first, and a cluster never wider than that: a row of corners 2 cm apart must not run together into one.)
  const box = ps.map((p) => [...p, ...p]); for (const [, i, j] of pairs.sort((a, b) => a[0] - b[0])) { const a = find(i), b = find(j); if (a === b) continue; const m = [0, 1, 2].map((q) => min(box[a][q], box[b][q])), n = [3, 4, 5].map((q) => max(box[a][q], box[b][q])); if (hypot(n[0] - m[0], n[2] - m[2]) > GAP.join_m * 1.2 || n[1] - m[1] > GAP.lift_m) continue; up[a] = b; box[b] = [...m, ...n]; }
  const sum = new Map(); ps.forEach((p, i) => { const f = find(i), v = sum.get(f) || sum.set(f, [0, 0, 0, 0]).get(f); for (let q = 0; q < 3; q += 1) v[q] += p[q]; v[3] += 1; }); const to = new Map(); ks.forEach((k, i) => { const v = sum.get(find(i)); if (v[3] > 1) to.set(k, [v[0] / v[3], v[1] / v[3], v[2] / v[3]]); });
  let moved = 0; for (const s of soups) for (const i of new Set(s.T.flat())) { const t = to.get(key(at(s, i))); if (t) { s.V[i] = s.V[i].slice(); [s.V[i][s.at], s.V[i][s.at + 1], s.V[i][s.at + 2]] = t; moved += 1; } } return moved;
}
//: A piece of the walk that lies on another one, its rim up to ``lift_m`` over it: the rim comes down onto it, or it stood there as a step. How many corners.
export function rimsDown(soups, held = new Set()) {
  const { edges, top } = openEdges(soups), to = new Map(); for (const e of edges) for (const p of [e.a, e.b]) { const k = key(p); if (held.has(k)) continue; let y = Infinity; for (const d of [0.02, 0.05]) { const r = top.top(p[0] - e.nx * d, p[2] - e.nz * d, p[1] - GAP.lift_m, p[1] - 0.006), o = top.top(p[0] + e.nx * d, p[2] + e.nz * d, p[1] - GAP.lift_m, p[1] + GAP.lift_m); if (r && o && o[0] < p[1] - 0.006 && abs(o[0] - r[0]) < 0.02) y = min(y, (r[0] + o[0]) / 2 + 0.003); } if (y < p[1] && !(to.get(k) <= y)) to.set(k, y); }
  let moved = 0; for (const s of soups) for (const i of new Set(s.T.flat())) { const y = to.get(key(at(s, i))); if (y !== undefined) { s.V[i] = s.V[i].slice(); s.V[i][s.at + 1] = y; moved += 1; } } return moved;
}
//: Closed. First the rims and corners, then the T-joints: an open edge gets the corners of the walk beside it that lie on its line but not at its height, so that it follows the same slope. Then what is still open
//: gets a narrow face of the walk itself from the edge down to just under the walk beyond it. { rims, corners, joints, closed_m }.
export function closeGaps(soups, box = null) {
  const held = heldBy(soups, box);
  let rims = 0, corners = 0, joints = 0; for (let k = 0; k < 2; k += 1) { rims += rimsDown(soups, held); corners += joinCorners(soups, held); } for (let round_ = 0; round_ < 3; round_ += 1) {
    const { edges } = openEdges(soups), C = 0.5, cells = new Map(), put = (p) => { const k = `${floor(p[0] / C)},${floor(p[2] / C)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); }; for (const e of edges) { put(e.a); put(e.b); }
    const cut = new Map(); for (const e of edges) { const { a, b, L } = e; if (held.size && held.has(key(a)) && held.has(key(b))) continue; const dx = (b[0] - a[0]) / L, dz = (b[2] - a[2]) / L, on = []; for (let i = floor(min(a[0], b[0]) / C - 0.1); i <= floor(max(a[0], b[0]) / C + 0.1); i += 1) for (let j = floor(min(a[2], b[2]) / C - 0.1); j <= floor(max(a[2], b[2]) / C + 0.1); j += 1) for (const p of cells.get(`${i},${j}`) || []) { const u = (p[0] - a[0]) * dx + (p[2] - a[2]) * dz, w = abs((p[0] - a[0]) * dz - (p[2] - a[2]) * dx); if (u < 0.02 || u > L - 0.02 || w > 0.006) continue; const y = a[1] + (b[1] - a[1]) * u / L; if (abs(p[1] - y) > GAP.lift_m) continue; if (!on.some((q) => abs(q.u - u) < 0.02)) on.push({ u, p }); }
      if (!on.length) continue; const l = cut.get(e.t); if (!l || l.on.length < on.length) cut.set(e.t, { e, on: on.sort((p, q) => p.u - q.u) }); }
    if (!cut.size) break;
    for (const s of soups) { if (!s.T.some((t) => cut.has(t))) continue; s.T = s.T.flatMap((t) => { const c = cut.get(t); if (!c) return [t]; const { k } = c.e, i = t[k], j = t[(k + 1) % 3], q = t[(k + 2) % 3], line = [i, ...c.on.map(({ u, p }) => { const f = u / c.e.L, r = s.V[i].map((v, n) => v + (s.V[j][n] - v) * f); r[s.at] = p[0]; r[s.at + 1] = p[1]; r[s.at + 2] = p[2]; return s.V.push(r) - 1; }), j]; joints += c.on.length; return line.slice(1).map((v, n) => [line[n], v, q]); }); }
  }
  const { edges, top } = openEdges(soups); let closed_m = 0;
  for (const e of edges) { const { soup: s, t, k } = e, i = t[k], j = t[(k + 1) % 3], g = beyond(e, top, GAP.piece_m).filter((q) => q.away > 0.004 || q.low > 0.004); if (!g.length) continue; const o = s.at, side = (f, q, down) => { const r = s.V[i].map((v, n) => v + (s.V[j][n] - v) * f); if (down) { r[o] += e.nx * (q.away + 0.02); r[o + 2] += e.nz * (q.away + 0.02); r[o + 1] -= max(q.low, 0) + GAP.under_m; } return s.V.push(r) - 1; };
    for (const q of g) { const [a, b, c, d] = [side(q.f0, q), side(q.f1, q), side(q.f1, q, true), side(q.f0, q, true)]; s.T.push([b, a, d], [b, d, c]); closed_m += e.L * (q.f1 - q.f0); } }
  return { rims, corners, joints, closed_m: +closed_m.toFixed(1) };
}
export const walksOf = (file) => file.doc.nodes.flatMap((n) => (n.mesh === undefined || String(n.extras?.surface || "").split(/[@|]/)[0] !== "walk" ? [] : file.doc.meshes[n.mesh].primitives.filter((p) => p.indices !== undefined).map((p) => soupOf(file, p))));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), i = args.indexOf("--places"), places = i < 0 ? 0 : +args.splice(i, 2)[1], [from] = args, folders = statSync(from).isDirectory() ? [from] : readFileSync(from, "utf8").trim().split("\n").map((l) => resolve(dirname(from), l.split("\t")[1])); let all = 0, over = 0, squares = 0;
  for (const f of folders) for (const t of JSON.parse(readFileSync(`${f}/manifest.json`)).tiles) { const g = gapsOf(walksOf(readTile(`${f}/${t.file}`))), m = g.wide + g.high; all += m; over += g.over; squares += 1; console.log(`${m.toFixed(1).padStart(7)} m  ${t.ix}:${t.iz}  ${g.high.toFixed(1)} by height, ${g.wide.toFixed(1)} by width, ${g.over.toFixed(1)} over 3 cm  ${f.split("/").pop()}`); for (const p of g.places.sort((a, b) => b[0] - a[0]).slice(0, places)) console.log(`            ${p[0].toFixed(2)} m at ${p[1].toFixed(1)},${p[2].toFixed(1)}, ${(p[3] * 100).toFixed(0)} cm`); }
  console.log(`${squares} squares: ${all.toFixed(0)} m, ${over.toFixed(0)} m of it over 3 cm`);
}
