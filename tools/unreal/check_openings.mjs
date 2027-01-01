#!/usr/bin/env node
// Every way in through a fence in the finished squares: is it one? (docs/206)
//
//   node tools/unreal/check_openings.mjs <folder of .solid files> <out.json> [ix:iz ...]
//
// A way in is what looks like one: a hole of 0.5 to 6 m between two ends of fence that go on in one line, a frame over a way in, a net that
// hangs over one (a court's). A walker (check_ways.mjs) sets out a metre and a half before it, within its width and a step to either side, and has to
// come out a metre and a half behind it. Where it does not, what stands there is named, and how far behind the line.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { D, Walk, squareOf } from "./check_ways.mjs";

const { min, max, floor, abs, hypot, round } = Math, SQUARE = 250;
export const FENCE = /^(fence:(chainlink|board|board_tall|picket|wall|court|gate)|park:(garden|playground)_fence)$/;
const OPEN = [0.5, 6.2], DEEP = 1.5;

//: The fences' feet as lines on the ground: [ax, az, bx, bz, foot, top, surface]; ``hung``: the nets over a way in, foot over head height.
export function feetOf(s, box) {
  const feet = [], hung = [], all = [];
  for (let t = 0; t < s.count; t += 1) { const n = s.name(t); if (!FENCE.test(n) || s.up[t] > 0.3) continue; const T = s.T, i = t * 9; let best = [0];
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const d = hypot(T[i + a * 3] - T[i + b * 3], T[i + a * 3 + 2] - T[i + b * 3 + 2]); if (d > best[0]) best = [d, a, b]; }
    if (best[0] < 0.04) continue; const [, a, b] = best, f = [T[i + a * 3], T[i + a * 3 + 2], T[i + b * 3], T[i + b * 3 + 2], s.lo[t], s.hi[t], n], x = (f[0] + f[2]) / 2, z = (f[1] + f[3]) / 2;
    if (x < box[0] || z < box[1] || x >= box[2] || z >= box[3]) continue;
    const g = s.floor(x, z, f[5], (q) => FENCE.test(s.names[q])).y; if (f[4] - g < 1.6 || g === -Infinity) all.push(f); if (g === -Infinity) continue; if (f[4] - g > 1.6) { if (n === "fence:court") hung.push(f); } else if (f[5] - g > 0.5) feet.push(f); }
  return { feet, hung, all };
}
//: The ends of the lines: where nothing goes on.
export function endsOf(feet, all = feet) {
  const cell = 0.5, grid = new Map(), key = (x, z) => floor(x / cell) * 1048576 + floor(z / cell);
  for (const f of all) { const L = hypot(f[2] - f[0], f[3] - f[1]), n = max(1, Math.ceil(L / 0.2)); let last = null; for (let k = 0; k <= n; k += 1) { const q = key(f[0] + (f[2] - f[0]) * k / n, f[1] + (f[3] - f[1]) * k / n); if (q === last) continue; last = q; if (!grid.has(q)) grid.set(q, new Set()); grid.get(q).add(f); } }
  const near = (x, z, r) => { const out = new Set(); for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) for (const f of grid.get(key(x + a * cell, z + b * cell)) || []) { const dx = f[2] - f[0], dz = f[3] - f[1], t = max(0, min(1, ((x - f[0]) * dx + (z - f[1]) * dz) / (dx * dx + dz * dz || 1))); if (hypot(f[0] + dx * t - x, f[1] + dz * t - z) < r) out.add(f); } return out; };
  const ends = [], seen = new Set();
  for (const f of feet) for (const [x, z, ox, oz] of [[f[0], f[1], f[2], f[3]], [f[2], f[3], f[0], f[1]]]) { const L = hypot(x - ox, z - oz); if (L < 0.1) continue; const ux = (x - ox) / L, uz = (z - oz) / L, k = `${round(x * 10)}:${round(z * 10)}:${round(ux * 4)}:${round(uz * 4)}`; if (seen.has(k)) continue; seen.add(k);
    if ([...near(x + ux * 0.2, z + uz * 0.2, 0.14)].length) continue; ends.push({ x, z, ux, uz, s: f[6] }); }
  return { ends, near };
}
//: Two ends that look at each other across a hole.
export function holesOf({ ends, near }) {
  const out = [], used = new Set();
  const all = []; for (let i = 0; i < ends.length; i += 1) for (let j = i + 1; j < ends.length; j += 1) { const a = ends[i], b = ends[j], dx = b.x - a.x, dz = b.z - a.z, m = hypot(dx, dz); if (m < OPEN[0] || m > OPEN[1]) continue; const A = (a.ux * dx + a.uz * dz) / m, B = -(b.ux * dx + b.uz * dz) / m; if (A > 0.9 && B > 0.9) all.push({ i, j, m, a, b }); }
  for (const h of all.sort((p, q) => p.m - q.m)) { if (used.has(h.i) || used.has(h.j)) continue; let shut = 0; for (let t = 0.15; t < 0.9; t += 0.1) if ([...near(h.a.x + (h.b.x - h.a.x) * t, h.a.z + (h.b.z - h.a.z) * t, 0.12)].length) shut += 1; if (shut > 2) continue; used.add(h.i); used.add(h.j); out.push({ kind: "hole", a: [h.a.x, h.a.z], b: [h.b.x, h.b.z], m: h.m, by: [h.a.s, h.b.s] }); }
  return out;
}
//: Pieces of one thing (a frame, a net that hangs over a way in), each from end to end.
export function piecesOf(list, join = 0.35) {
  const left = list.slice(), out = []; while (left.length) { const mine = [left.pop()]; for (let i = 0; i < mine.length; i += 1) for (let j = left.length - 1; j >= 0; j -= 1) { const p = mine[i], q = left[j]; if ([[0, 1], [2, 3]].some(([a, b]) => [[0, 1], [2, 3]].some(([c, d]) => hypot(p[a] - q[c], p[b] - q[d]) < join))) mine.push(...left.splice(j, 1)); }
    const pts = mine.flatMap((f) => [[f[0], f[1]], [f[2], f[3]]]); let best = [0]; for (const p of pts) for (const q of pts) { const d = hypot(p[0] - q[0], p[1] - q[1]); if (d > best[0]) best = [d, p, q]; } if (best[0] > 0.7) out.push({ a: best[1], b: best[2], m: best[0], n: mine.length, foot: min(...mine.map((f) => f[4])), top: max(...mine.map((f) => f[5])) }); }
  return out;
}
//: Whether a walker gets through from a to b's line, both ways: {ok} or {why, behind}.
export function through(s, w, { a, b, m }, wider = 0.6) {
  const ux = (b[0] - a[0]) / m, uz = (b[1] - a[1]) / m, nx = -uz, nz = ux, half = m / 2 + wider, at = (u, v) => [a[0] + ux * (m / 2 + v) + nx * u, a[1] + uz * (m / 2 + v) + nz * u];
  const mid = at(0, 0), here = s.floor(mid[0], mid[1], Infinity, (q) => !/^(walk|yard|park|plaza|terrain|front_walk|service_yard|neutral_ground|parking_lot|road|court|kerb|inferred:|tree_pit|public_stairs)/.test(s.names[q])).y; if (here === -Infinity) return { ok: null, why: "no ground" };
  const one = (dir) => { const seen = new Map(), queue = [], i0 = floor((mid[0] - s.x0) / D), j0 = floor((mid[1] - s.z0) / D), R = Math.ceil((half + DEEP + 0.5) / D), stops = new Map(); let deep = -Infinity;
    const uv = (i, j) => { const x = w.x(i) - mid[0], z = w.z(j) - mid[1]; return [(x * nx + z * nz) * dir, x * ux + z * uz]; };
    for (let i = i0 - R; i <= i0 + R; i += 1) for (let j = j0 - R; j <= j0 + R; j += 1) { const [u, v] = uv(i, j); if (abs(v) > m / 2 || u < -DEEP || u > -DEEP + 0.12) continue; const y = w.to(i, j, here + 0.5); if (y !== null) { seen.set(i * w.nz + j, y); queue.push([i, j, y]); } }
    if (!queue.length) return { ok: false, why: "nowhere to stand before it", behind: -DEEP };
    while (queue.length) { const [i, j, y] = queue.shift(); const [u] = uv(i, j); if (u >= DEEP - 0.1) return { ok: true }; deep = max(deep, u);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = i + di, q = j + dj, k = p * w.nz + q; if (seen.has(k)) continue; const [uu, vv] = uv(p, q); if (uu < -DEEP - 0.2 || abs(vv) > half || (uu < 0.3 && uu > -0.3 && abs(vv) > m / 2)) continue; const to = w.to(p, q, y); if (to === null) { if (uu > u) stops.set(k, [uu, w.why.kind === "body" ? s.name(w.why.t) : `${w.why.kind}:${s.name(w.why.t)}`, w.why.over || 0]); continue; } seen.set(k, to); queue.push([p, q, to]); } }
    const by = new Map(); for (const [u, n, over] of stops.values()) if (u > deep - 0.35) { const e = by.get(n) || { n: 0, over: 0 }; e.n += 1; e.over += over; by.set(n, e); } const first = [...by].sort((p, q) => q[1].n - p[1].n); return { ok: false, why: first[0]?.[0] || "nothing", all: first.map(([n]) => n), over: first[0] ? +(first[0][1].over / first[0][1].n).toFixed(2) : 0, behind: +deep.toFixed(2) }; };
  const p = one(1), q = one(-1); return { ok: p.ok && q.ok, either: p.ok || q.ok, p, q };
}
export function openings(folder, ix, iz) {
  const s = squareOf(folder, ix, iz).settle(), w = new Walk(s), box = [ix * SQUARE, iz * SQUARE, (ix + 1) * SQUARE, (iz + 1) * SQUARE], { feet, hung, all } = feetOf(s, [box[0] - 7, box[1] - 7, box[2] + 7, box[3] + 7]), ends = endsOf(feet, all), list = holesOf(ends);
  for (const h of piecesOf(hung)) if (h.m < 6.5) list.push({ kind: "net over it", ...h, by: ["fence:court"] });
  const bars = []; for (let t = 0; t < s.count; t += 1) if (s.name(t) === "fence:gate_frame") { const i = t * 9; bars.push([s.T[i], s.T[i + 2], s.T[i + 3], s.T[i + 5], s.lo[t], s.hi[t]]); bars.push([s.T[i + 3], s.T[i + 5], s.T[i + 6], s.T[i + 8], s.lo[t], s.hi[t]]); }
  for (const p of piecesOf(bars, 0.03)) list.push({ kind: "frame", ...p, by: ["fence:gate_frame"] });
  const mine = list.filter((h) => { const x = (h.a[0] + h.b[0]) / 2, z = (h.a[1] + h.b[1]) / 2; return x >= box[0] && z >= box[1] && x < box[2] && z < box[3]; });
  return { s, w, feet, ends, list: mine.map((h) => ({ ...h, a: h.a.map((v) => +v.toFixed(2)), b: h.b.map((v) => +v.toFixed(2)), m: +h.m.toFixed(2), got: through(s, w, h) })) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [folder, to, ...only] = process.argv.slice(2), all = existsSync(to) ? JSON.parse(readFileSync(to)) : {}, keys = only.length ? only : readdirSync(folder).map((f) => /^tile_(-?\d+)_(-?\d+)\.solid$/.exec(f)).filter(Boolean).map((m) => `${m[1]}:${m[2]}`), sum = {};
  for (const key of keys) { const [ix, iz] = key.split(":").map(Number), { list } = openings(folder, ix, iz); all[key] = list; writeFileSync(to, JSON.stringify(all)); const say = {}; for (const h of list) { const k = `${h.kind} ${h.got.ok === null ? "no ground" : h.got.ok ? "open" : h.got.either ? "one way" : "SHUT"}`; say[k] = (say[k] || 0) + 1; sum[k] = (sum[k] || 0) + 1; } console.log(key, JSON.stringify(say)); }
  console.log("all", JSON.stringify(sum));
}
