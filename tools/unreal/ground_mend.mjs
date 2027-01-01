#!/usr/bin/env node
// A finished export's ground and wire fences put right without the page (docs/202-ground.md), by the rules the page has now:
//
//   node tools/unreal/ground_mend.mjs <export> <out dir> --name ground1230a [--mouths lot-mouths.json] [--holes fence-holes.json] [--floors floors-over-the-line.json]
//        [--houses docs/sf-corridor-3d.json] [--only fences,paving,mouths,lots,lawns,rooms,under,climb,cabinets,gaps] [--beside neighbour.glb,...] [tiles, as -3:0 ...]
//
// mouths  the kerb and the walk let down where a car park's way out crosses them (kerbsideLotMouths in the page), and the
//         crossing pads that lay there taken up;
// lawns   the walk's squares taken out where a lawn lies on them: Unreal lifts the walk a centimetre and a half, through the grass;
// paving  what is paved behind the walk (its underlay, a front path, a plaza, inferred paving) brought up to the walk: it lay a
//         kerb's height below, so that the squares went on at the bottom of a step;
// fences  a net's foot down to the ground that is drawn, a bar along its top and posts where it had none or a straight one over a
//         bent net, and the leftover holes closed (kerbsideFenceGaps in the page).
// rooms   ground that lies over a room's floor, taken out;
// under   soft ground put 6 cm below what is laid on it: grass came up through play surfaces, courts and paths;
// climb   a car park's sheet let down where it climbed up a wall;   cabinets  those as high as the houses beside them pressed down;
// gaps    the walk's own faces joined where they did not meet and one saw the dark below (walk_gaps.mjs).
// The manifest is written with ``name``; tools/unreal/patch_tiles.py takes MENDED from it.
import { constants, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { NET, doorWay, gapPosts, gateWay, standsInWay, stations, straightPieces } from "../../docs/fence-net.mjs";
import { courtGatesIn } from "./court_ways.mjs";
import { readTile, writeTile } from "./recut_squares.mjs";
import { closeGaps } from "./walk_gaps.mjs";

const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
//: The surfaces a mended square brings in anew.
// (Unreal writes a surface's colon as an underscore: with the colon alone the old nets stayed in the map under the new ones.)
export const MENDED = "^(fence[:_](chainlink|board|picket|wall|court)|park[:_](garden|playground)_fence|walk|kerb$|plaza|front_walk|neutral_ground|yard$|service_yard$|terrain|inferred[:_](paving|service|grass|asphalt)|tactile_warning|park$|parking_(lot|bays|wheel_stop)|structure[:_]cabinet)";
const { hypot, min, max, abs, floor, ceil } = Math;
export const RULES = {
  mouth_over_m: 0.02,       // and this much over it from the kerb on (module 13 LOT_MOUTH.over_m)
  gutter_m: 0.062,          // the gutter over the ground, where a way out meets the street
  level_m: 3.2, down_m: 6.4,  // paving behind the walk: level with it this far, down to its own ground by here
  end_m: 0.6,               // no hole is closed without a fence of its make this near (unless check_fences.mjs --holes has asked all squares together)
  steep: 0.1,               // a street's climb along the kerb past which a way out's kerb is left as it is
  laid_m: 0.02, lot_lift_m: 0.01,  // a lowered walk over the asphalt laid under it, and what the import lifts a car park by more than a walk
  strip_m: 2, walk_left_m: 1.2, lot_under_m: 0.4,  // a strip of walk no wider than this over a car park's edge is the car park's
  rise_m: 0.4, rise_most_m: 1.2,  // paving this far under the walk comes all the way up, and from here on not at all: it is a lot below the street
  lift_m: 0.015,            // what the import lifts the walk by, and not what lies behind it (ground_setup.py LIFTS_CM)
  steep_share_m: 0.05,      // m2 made too steep a metre of the walk's edge, past which that stretch is left as it is
  step_m: 0.05,             // a step smaller than this is left
  foot_m: 0.1, foot_most_m: 1.5,
  float_m: 0.03, float_most_m: 1, reach_m: 0.3,
  under_m: 0.06, under_most_m: 0.5, rim_m: 0.8,  // soft ground this far under what is laid on it may stay, and from so far over it on it is another level
  wall_m: 5.5, climb_m: 0.03, climb_most_m: 2.4, box_m: 2.6,  // a car park near a wall; a cabinet's height where none was measured
  // a strip fence's foot over the ground on both its sides: from here on let down, whole, up to this; and how far a foot goes down to its lower side
};

// ---- a square's triangles --------------------------------------------------------------------------
const nameOf = (names) => names.map((n) => (n === "POSITION" ? 0 : 1)).indexOf(0);
//: A mesh part as rows: { names, sizes, kinds, V: [row...], T: [[i, j, k]...] }, a row all its numbers end to end.
export function soupOf({ doc, data }, part) {
  const names = Object.keys(part.attributes), acc = names.map((n) => part.attributes[n]), sizes = acc.map((i) => WIDTH[doc.accessors[i].type]), n = doc.accessors[acc[0]].count, V = [];
  for (let v = 0; v < n; v += 1) { const row = []; acc.forEach((a, q) => { for (let k = 0; k < sizes[q]; k += 1) row.push(data[a][v * sizes[q] + k]); }); V.push(row); }
  const I = data[part.indices], T = []; for (let t = 0; t < I.length; t += 3) T.push([I[t], I[t + 1], I[t + 2]]);
  const starts = []; sizes.reduce((s, w, q) => (starts[q] = s, s + w), 0);
  return { names, sizes, V, T, at: starts[nameOf(names)], starts };
}
export function storeSoup(file, part, soup) { return store(file, part, soup); }
function store(file, part, soup) {
  const { doc, data } = file, used = new Map(), rows = [], index = new Uint32Array(soup.T.length * 3);
  soup.T.forEach((t, i) => t.forEach((v, k) => { let u = used.get(v); if (u === undefined) { used.set(v, u = rows.length); rows.push(soup.V[v]); } index[i * 3 + k] = u; }));
  soup.names.forEach((name, q) => {
    const a = doc.accessors[part.attributes[name]], Kind = data[part.attributes[name]].constructor, w = soup.sizes[q], d = new Kind(rows.length * w), whole = a.componentType !== 5126;
    rows.forEach((row, v) => { for (let k = 0; k < w; k += 1) d[v * w + k] = whole ? Math.round(row[soup.starts[q] + k]) : row[soup.starts[q] + k]; });
    data[part.attributes[name]] = d; a.count = rows.length;
    if (a.min || name === "POSITION") { a.min = Array(w).fill(Infinity); a.max = Array(w).fill(-Infinity); for (let i = 0; i < d.length; i += 1) { a.min[i % w] = min(a.min[i % w], d[i]); a.max[i % w] = max(a.max[i % w], d[i]); } }
  });
  const a = doc.accessors[part.indices]; a.count = index.length; a.componentType = 5125; delete a.min; delete a.max; data[part.indices] = index;
}
const place = (soup, v) => { const r = soup.V[v], o = soup.at; return [r[o], r[o + 1], r[o + 2]]; };
//: Triangles split at the middles of their long sides (over ``most`` m) wherever ``near(x, z, reach)``: an edge is split or not by
//: itself, so the two triangles at it agree and no crack opens. ``from``: whose piece each triangle is, told for the new ones.
export function refine(soup, most, near, from = null) {
  const mid = new Map(), cut = (a, b) => {
    const k = a < b ? a * 1e8 + b : b * 1e8 + a; let m = mid.get(k); if (m !== undefined) return m;
    const p = place(soup, a), q = place(soup, b), L = hypot(p[0] - q[0], p[2] - q[2]);
    m = L > most && near((p[0] + q[0]) / 2, (p[2] + q[2]) / 2, L / 2) ? soup.V.push(soup.V[a].map((x, i) => (x + soup.V[b][i]) / 2)) - 1 : -1;
    mid.set(k, m); return m;
  };
  const out = [], whose = [], list = soup.T.map((t, i) => [t, from ? from[i] : i]).reverse();
  while (list.length) {
    const [[a, b, c], w] = list.pop(), x = cut(a, b), y = cut(b, c), z = cut(c, a), n = (x >= 0) + (y >= 0) + (z >= 0), put = (...ts) => { for (const t of ts) list.push([t, w]); };
    if (!n) { out.push([a, b, c]); whose.push(w); }
    else if (n === 3) put([a, x, z], [x, b, y], [z, y, c], [x, y, z]);
    else if (n === 1) { if (x >= 0) put([a, x, c], [x, b, c]); else if (y >= 0) put([a, b, y], [a, y, c]); else put([a, b, z], [z, b, c]); }
    else if (x < 0) put([z, y, c], [a, b, y], [a, y, z]); else if (y < 0) put([a, x, z], [x, b, c], [x, c, z]); else put([x, b, y], [a, x, y], [a, y, c]);
  }
  soup.T = out;
  return whose;
}
//: What is laid flat over the ground, by 2 m squares: top(x, z, low, high, wanted) -> [y, surface] of the highest there.
export class Ground {
  constructor(cell = 2) { this.cell = cell; this.cells = new Map(); }
  add(surface, soup) {
    for (const t of soup.T) {
      const [a, b, c] = t.map((v) => place(soup, v)), d = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]); if (abs(d) < 1e-7) continue;
      const row = [a, b, c, d, surface], C = this.cell;
      for (let i = floor(min(a[0], b[0], c[0]) / C); i <= floor(max(a[0], b[0], c[0]) / C); i += 1) for (let j = floor(min(a[2], b[2], c[2]) / C); j <= floor(max(a[2], b[2], c[2]) / C); j += 1) { const k = i * 1048576 + j; let l = this.cells.get(k); if (!l) this.cells.set(k, l = []); l.push(row); }
    }
  }
  top(x, z, low, high, wanted = null) {
    let best = null;
    for (const [a, b, c, d, s] of this.cells.get(floor(x / this.cell) * 1048576 + floor(z / this.cell)) || []) {
      if (wanted && !wanted(s)) continue;
      const u = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / d, w = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / d; if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
      const y = a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * w; if (y >= low && y <= high && (!best || y > best[0])) best = [y, s];
    }
    return best;
  }
}
//: Lines by 4 m squares: nearest(x, z, reach) -> { d, line, x, z, t } or null.
class Lines {
  constructor(lines, cell = 4) { this.cell = cell; this.cells = new Map(); for (const l of lines) { const n = max(1, ceil(hypot(l.b[0] - l.a[0], l.b[2] - l.a[2]) / (cell / 2))); for (let k = 0; k <= n; k += 1) { const c = floor((l.a[0] + (l.b[0] - l.a[0]) * k / n) / cell) * 1048576 + floor((l.a[2] + (l.b[2] - l.a[2]) * k / n) / cell); let q = this.cells.get(c); if (!q) this.cells.set(c, q = []); if (q.at(-1) !== l) q.push(l); } } }
  //: The lines' height as seen from here, those near counting most: one line's alone jumped from one of a steep street's squares to the next.
  height(x, z, reach) {
    const C = this.cell, R = ceil(reach / C), i0 = floor(x / C), j0 = floor(z / C), done = new Set(); let sum = 0, all = 0;
    for (let i = -R; i <= R; i += 1) for (let j = -R; j <= R; j += 1) for (const l of this.cells.get((i0 + i) * 1048576 + j0 + j) || []) { if (done.has(l)) continue; done.add(l); const vx = l.b[0] - l.a[0], vz = l.b[2] - l.a[2], L2 = vx * vx + vz * vz, t = L2 > 0 ? max(0, min(1, ((x - l.a[0]) * vx + (z - l.a[2]) * vz) / L2)) : 0, d = hypot(l.a[0] + vx * t - x, l.a[2] + vz * t - z); if (d > reach) continue; const w = max(0.05, Math.sqrt(L2)) / (d * d + 0.01) ** 2; sum += w * (l.a[1] + (l.b[1] - l.a[1]) * t); all += w; }
    return sum / all;
  }
  nearest(x, z, reach) {
    let best = null; const C = this.cell, R = ceil(reach / C), i0 = floor(x / C), j0 = floor(z / C);
    for (let i = -R; i <= R; i += 1) for (let j = -R; j <= R; j += 1) for (const l of this.cells.get((i0 + i) * 1048576 + j0 + j) || []) {
      const vx = l.b[0] - l.a[0], vz = l.b[2] - l.a[2], L2 = vx * vx + vz * vz, t = L2 > 0 ? max(0, min(1, ((x - l.a[0]) * vx + (z - l.a[2]) * vz) / L2)) : 0, px = l.a[0] + vx * t, pz = l.a[2] + vz * t, d = hypot(x - px, z - pz);
      if (d <= reach && (!best || d < best.d)) best = { d, line: l, x: px, z: pz, t };
    }
    return best;
  }
}

// ---- the ways out of car parks ---------------------------------------------------------------------
//: How far down (0..1) the way out ``m`` lets the walk at (x, z).
export function mouthShare(m, x, z) {
  const dx = x - m.x, dz = z - m.z, inward = dx * m.ox + dz * m.oz, across = abs(-dx * m.oz + dz * m.ox), half = m.w / 2, flare = m.flare ?? 0.9;
  if (inward < (m.front ?? 0) - 0.35 || inward > m.depth || across > half + flare) return 0;
  return across <= half ? 1 : 1 - (across - half) / flare;
}
//: A way out as it really lies: { front, low(across, inward) }. ``front``: where its kerb begins (its noted point is up to a metre and more behind that, and the kerb
//: stayed up with a pit behind it), ``low``: one even plane from the street's own height there up, or down, to what is laid behind.
//: ``topAt(x, z)`` -> [height, surface] or null, ``streetAt``, ``groundAt``, ``laidAt`` (x, z) -> a height or null.
export function rampOf(m, topAt, streetAt, groundAt, laidAt) {
  const p = (v, u) => [m.x - m.oz * v + m.ox * u, m.z + m.ox * v + m.oz * u], R = RULES; let front = 0; for (let u = -0.1; u > -2.6; u -= 0.1) { const t = topAt(...p(0, u)); if (!t || !/^(walk|kerb|tactile)/.test(t[1])) break; front = u; }
  // (And on to where the walk really ends: it stopped short of that, with a lip across the way out.)
  let depth = m.depth; for (let u = m.depth; u < m.depth + 3; u += 0.1) { const t = topAt(...p(0, u)); if (!t || !/^(walk|kerb|tactile)/.test(t[1])) break; depth = u + 0.1; }
  const half = m.w / 2 + 0.9, n = 8, base = Array.from({ length: n + 1 }, (_, i) => streetAt(...p(-half + 2 * half * i / n, front - 0.3))); if (base.some((b) => b === null)) return { front, depth, low: null };
  const from = (v) => { const f = max(0, min(n - 1e-6, (v + half) / (2 * half) * n)), i = floor(f); return base[i] + (base[i + 1] - base[i]) * (f - i); };
  // The lowest line without a dip over all that lies under the walk, from the street to the height behind the walk. (One slope for the whole depth, the steepest to any of it, ran over
  // the walk itself where a driveway goes on under it: the way in then ended in an edge of a hand's height at the fence.)
  // Each eighth of the width has its own line, for a drive that leans.
  const long = depth - front, lineAt = (v) => {
    const line = [[0, 0]], add = (u, h) => { if (h > -1e3) line.push([u - front, max(-0.1 * (u - front), min(0.12 * (u - front), h - from(v)))]); };
    for (let u = front + 0.6; u <= depth; u += 0.3) { const q = p(v, u), g = groundAt(...q), l = laidAt(...q); add(u, max(g === null ? -Infinity : g + R.gutter_m, l === null ? -Infinity : l - R.mouth_over_m)); }
    const t = topAt(...p(v, depth + 0.3)); if (t && !/^(walk|kerb|tactile)/.test(t[1])) add(depth, t[0]);
    const hull = []; for (const q of line.sort((a, b) => a[0] - b[0] || a[1] - b[1])) { while (hull.length > 1) { const [a, b] = hull.slice(-2); if ((b[1] - a[1]) * (q[0] - a[0]) <= (q[1] - a[1]) * (b[0] - a[0])) hull.pop(); else break; } if (hull.length === 1 && q[0] <= hull[0][0]) continue; hull.push(q); }
    return (d) => { if (hull.length < 2) return -0.1 * d; let i = 1; while (i < hull.length - 1 && hull[i][0] < d) i += 1; const [a, b] = [hull[i - 1], hull[i]]; return a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0]); };
  }, lines = Array.from({ length: 9 }, (_, i) => lineAt(-m.w / 2 + m.w * i / 8)), at = (v, d) => { const f = max(0, min(8 - 1e-6, (v + m.w / 2) / m.w * 8)), i = floor(f); return lines[i](d) + (lines[i + 1](d) - lines[i](d)) * (f - i); };
  return { front, depth, slope: at(0, long) / long, low: (v, u) => from(v) + 0.002 + R.mouth_over_m * max(0, min(1, (u - front) / 0.3)) + at(v, max(0, u - front)) };
}
export function letDown(soup, mouths, groundAt, under = 0, laidAt = () => null) {
  const near = (x, z, r) => mouths.some((m) => hypot(x - m.x, z - m.z) < m.w / 2 + 0.9 + m.depth + r + 0.5);
  refine(soup, 0.45, near);
  let n = 0;
  for (const row of soup.V) {
    const o = soup.at, x = row[o], z = row[o + 2]; let share = 0, over = 0, by = null; for (const m of mouths) { const s = mouthShare(m, x, z); if (s > share) { share = s; by = m; over = RULES.mouth_over_m * max(0, min(1, ((x - m.x) * m.ox + (z - m.z) * m.oz) / 0.3)); } } if (!share) continue;
    const plane = by.low ? by.low(-(x - by.x) * by.oz + (z - by.z) * by.ox, (x - by.x) * by.ox + (z - by.z) * by.oz) : null, g = plane === null ? groundAt(x, z, row[o + 1]) : 0; if (g === null) continue;
    // (And over what the car park has laid under the walk there: its asphalt came through in a strip.)
    const laid = laidAt(x, z, row[o + 1]), low = max(plane ?? g + RULES.gutter_m + over, laid === null ? -Infinity : laid) - under; if (row[o + 1] <= low + 1e-3) continue;
    row[o + 1] -= (row[o + 1] - low) * share; n += 1;
  }
  return n;
}

// ---- the paving behind the walk --------------------------------------------------------------------
const PAVED = /^(walk_underlay|walk_fill_underlay|plaza|front_walk|neutral_ground|inferred:(paving|service))$/, STREET = /^(road|kerb|crossing|marking|gutter|waterworks|tactile|bus|bike|median|island|transit)/;
const LAWN = /^(yard|park|inferred:grass)$/;
//: The outer sides of the walk where it stands over paving: [{ a, b }], the walk's height at each end.
export function backEdges(soups, ground) {
  const seen = new Map(), id = (p) => `${Math.round(p[0] * 50)},${Math.round(p[2] * 50)}`, out = [];
  for (const soup of soups) for (const t of soup.T) {
    const v = t.map((i) => place(soup, i)), up = abs((v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0])); if (up < 1e-4) continue;
    const c = [(v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3];
    for (let k = 0; k < 3; k += 1) { const a = v[k], b = v[(k + 1) % 3], i = id(a), j = id(b), key = i < j ? `${i}|${j}` : `${j}|${i}`, e = seen.get(key); if (e) e.n += 1; else seen.set(key, { n: 1, a, b, c }); }
  }
  for (const { n, a, b, c } of seen.values()) {
    if (n !== 1) continue;
    const L = hypot(b[0] - a[0], b[2] - a[2]); if (L < 0.03) continue;
    let nx = -(b[2] - a[2]) / L, nz = (b[0] - a[0]) / L; const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2, y = (a[1] + b[1]) / 2;
    if ((c[0] - mx) * nx + (c[1] - mz) * nz > 0) { nx = -nx; nz = -nz; }
    const o = ground.top(mx + nx * 0.06, mz + nz * 0.06, y - 0.6, y + 0.4);
    if (o && PAVED.test(o[1]) && y - o[0] > RULES.step_m) out.push({ a, b });
  }
  return out;
}
//: Paving raised to the walk along ``edges``: only what is seen (nothing laid over it), never in a house or across a wall.
//: The walk's edges worth raising ``soups`` to: a stretch (what hangs together within 24 m) stays only where the step it takes away, some 10 cm wide all along, is clearly
//: more than what becomes steeper than one walks on. Whole stretches, not corner by corner or metre by metre, which made ripples and ends of its own.
export function gentle(soups, edges, ground, opt) {
  const id = (p) => `${Math.round(p[0] * 20)},${Math.round(p[2] * 20)}`, root = new Map(), find = (k) => { while (root.get(k) !== k) { root.set(k, root.get(root.get(k))); k = root.get(k); } return k; };
  for (const e of edges) { for (const k of [id(e.a), id(e.b)]) if (!root.has(k)) root.set(k, k); root.set(find(id(e.a)), find(id(e.b))); }
  const of = new Map(edges.map((e) => [e, `${find(id(e.a))}|${floor((e.a[0] + e.b[0]) / 48)}|${floor((e.a[2] + e.b[2]) / 48)}`]));
  for (let round = 0; round < 3 && edges.length; round += 1) {
    const steep = new Map(), sum = new Map(); for (const s of soups) raise({ ...s, V: s.V.slice(), T: s.T.slice() }, edges, ground, { ...opt, walls: null, steep });
    for (const e of edges) { const k = of.get(e), q = sum.get(k) || [0, 0]; q[0] += hypot(e.b[0] - e.a[0], e.b[2] - e.a[2]); q[1] += steep.get(e) || 0; sum.set(k, q); }
    const left = edges.filter((e) => { const [m, m2] = sum.get(of.get(e)); return m2 <= m * RULES.steep_share_m; }); if (left.length === edges.length) return edges; edges = left;
  }
  return edges;
}
export function raise(soup, edges, ground, { inHouse, extra = 0, walls = null, steep = null }) {
  if (!edges.length) return { m2: 0, triangles: 0 };
  const lines = new Lines(edges), R = RULES, reach = (x, z) => lines.nearest(x, z, R.down_m);
  const whole = soup.T; let whose = refine(soup, 0.6, (x, z, r) => Boolean(lines.nearest(x, z, R.level_m + 0.5 + r)));
  whose = refine(soup, 1.5, (x, z, r) => Boolean(lines.nearest(x, z, R.down_m + r)), whose);
  // Cut at the walk's own edge: what lies past it comes up level, what lies under the walk stays where it is. (One piece across the edge ran from the one
  // to the other within the walk and flickered through it.)
  const at4 = new Map(); for (const { a, b } of edges) for (let i = floor((min(a[0], b[0]) - 0.7) / 4); i <= floor((max(a[0], b[0]) + 0.7) / 4); i += 1) for (let j = floor((min(a[2], b[2]) - 0.7) / 4); j <= floor((max(a[2], b[2]) + 0.7) / 4); j += 1) { const k = i * 1048576 + j; if (!at4.has(k)) at4.set(k, []); at4.get(k).push([a[0], a[2], b[0], b[2]]); }
  const cutT = [], cutW = []; soup.T.forEach((t, i) => { const v = t.map((k) => place(soup, k)), box = [min(...v.map((q) => q[0])), min(...v.map((q) => q[2])), max(...v.map((q) => q[0])), max(...v.map((q) => q[2]))]; let list = [t];
    if (max(box[2] - box[0], box[3] - box[1]) < 1.3) for (const q of at4.get(floor((box[0] + box[2]) / 8) * 1048576 + floor((box[1] + box[3]) / 8)) || []) if (max(q[0], q[2]) > box[0] - 0.01 && min(q[0], q[2]) < box[2] + 0.01 && max(q[1], q[3]) > box[1] - 0.01 && min(q[1], q[3]) < box[3] + 0.01) list = list.flatMap((p) => cutAlong(soup, p, q));
    for (const p of list) { cutT.push(p); cutW.push(whose[i]); } });
  soup.T = cutT; whose = cutW;
  const clear = (e, x, z) => { const n = max(1, ceil(e.d / 0.3)); for (let k = 1; k <= n; k += 1) if (inHouse(e.x + (x - e.x) * k / n, e.z + (z - e.z) * k / n)) return false; return true; };
  const o = soup.at, up = new Map(), keep = [], raised = [], stats = { m2: 0, triangles: 0 };
  const lifted = (v) => {      // a corner's twin at its new height
    if (up.has(v)) return up.get(v);
    const row = soup.V[v].slice(), e = reach(row[o], row[o + 2]); let u = v;
    // (Under the walk's own edge it comes up to just below the walk, so that no slot is left along it.)
    // (Anywhere under a walk, not only by its edge: what came up level with it there flickered through it.)
    const walk = e ? ground.top(row[o], row[o + 2], row[o + 1] - 0.05, row[o + 1] + 0.5, (s) => s === "walk") : null;
    if (walk) { if (walk[0] - 0.02 > row[o + 1] + 0.004) { row[o + 1] = walk[0] - 0.02; u = soup.V.push(row) - 1; } }
    else if (e) { const y = lines.height(row[o], row[o + 2], e.d + 1) + extra, share = e.d <= R.level_m ? 1 : max(0, 1 - (e.d - R.level_m) / (R.down_m - R.level_m)); const d = y - row[o + 1], rise = min(d, R.rise_m) * share * max(0, min(1, (R.rise_most_m - d) / (R.rise_most_m - R.rise_m))); if (rise > 0.004) { row[o + 1] += rise; u = soup.V.push(row) - 1; } }
    up.set(v, u); return u;
  };
  const moved = new Set(), still = [];
  soup.T.forEach((t, i) => {
    const v = t.map((i) => place(soup, i)), x = (v[0][0] + v[1][0] + v[2][0]) / 3, z = (v[0][2] + v[1][2] + v[2][2]) / 3, y = (v[0][1] + v[1][1] + v[2][1]) / 3, e = reach(x, z);
    if (!e) { still.push(i); return; }
    const over = ground.top(x, z, y - 0.3, y + 0.45); if ((over && (PAVED.test(over[1]) ? over[0] > y + 0.002 : true)) || !clear(e, x, z)) { still.push(i); return; }
    const n = t.map(lifted); if (n.every((q, k) => q === t[k])) { still.push(i); return; }
    raised.push([t, n]); moved.add(whose[i]); stats.m2 += abs((v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0])) / 2;
  });
  // (On trial: which of the walk's edges it would make steeper than one walks on, and how much of it, m2.)
  if (steep) {
    const slope = (v) => { const [a, b, c] = v, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2], ny = uz * wx - ux * wz; return abs(ny) < 2e-4 ? 0 : hypot(uy * wz - uz * wy, ux * wy - uy * wx) / abs(ny); };
    for (const [t, n] of raised) { const v = n.map((i) => place(soup, i)), is = slope(v); if (is < 0.29 || is < slope(t.map((i) => place(soup, i))) + 0.03) continue; const e = reach((v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3); if (e) steep.set(e.line, (steep.get(e.line) || 0) + abs((v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0])) / 2); }
    return stats;
  }
  // (A triangle none of whose pieces rose stays the one it was: cut fine and left, they were nine in ten of a square's paving.)
  const back = new Set(); for (const i of still) { const w = whose[i]; if (moved.has(w)) keep.push(soup.T[i]); else if (!back.has(w)) { back.add(w); keep.push(whole[w]); } }
  // A face down to the old ground along each side no raised neighbour has (a lawn's edge, a house's wall).
  const sides = new Map(), pid = (v) => { const r = soup.V[v]; return `${Math.round(r[o] * 200)},${Math.round(r[o + 2] * 200)}`; };
  for (const [t, n] of raised) for (let k = 0; k < 3; k += 1) { const i = pid(t[k]), j = pid(t[(k + 1) % 3]), key = i < j ? `${i}|${j}` : `${j}|${i}`; if (sides.has(key)) sides.set(key, null); else sides.set(key, [t[k], t[(k + 1) % 3], n[k], n[(k + 1) % 3]]); }
  soup.T = keep;
  for (const [, n] of raised) soup.T.push(n);
  const mine = [...sides.values()].filter((q) => q && max(soup.V[q[2]][o + 1] - soup.V[q[0]][o + 1], soup.V[q[3]][o + 1] - soup.V[q[1]][o + 1]) >= 0.01);
  if (walls) walls.push([soup, mine]); else { const g = new Ground(); g.add("raised", soup); wallsDown(soup, mine, g); }
  stats.triangles = raised.length; stats.edge_m = edges.reduce((m, e) => m + hypot(e.b[0] - e.a[0], e.b[2] - e.a[2]), 0);
  return stats;
}
//: A face down to the old ground along each side of raised paving, but not where other paving stands as high on its both hands.
export function wallsDown(soup, sides, ground) {
  const o = soup.at, N = soup.names.indexOf("NORMAL"); let n = 0;
  for (const [a, b, p, q] of sides) {
    const A = soup.V[a], B = soup.V[b], L = hypot(B[o] - A[o], B[o + 2] - A[o + 2]) || 1, nx = -(B[o + 2] - A[o + 2]) / L, nz = (B[o] - A[o]) / L, x = (A[o] + B[o]) / 2, z = (A[o + 2] + B[o + 2]) / 2, y = (soup.V[p][o + 1] + soup.V[q][o + 1]) / 2;
    if ([1, -1].every((k) => ground.top(x + nx * 0.04 * k, z + nz * 0.04 * k, y - 0.012, y + 0.6))) continue;
    const face = (v) => { const r = soup.V[v].slice(); if (N >= 0) { r[soup.starts[N]] = nx; r[soup.starts[N] + 1] = 0; r[soup.starts[N] + 2] = nz; } return soup.V.push(r) - 1; };
    const [w, u, c, d] = [a, b, p, q].map(face); soup.V[w][o + 1] -= 0.03; soup.V[u][o + 1] -= 0.03; soup.T.push([w, u, d], [w, d, c]); n += 1;
  }
  return n;
}
//: The floors of a square's rooms, as built. ``rooms``: its rooms' file; ``floors``: { house: metres }; ``house``: (x, z) -> whose outline that is in.
export function roomFloors(rooms, floors, house, more = []) {
  // (Boards: at their own house's floor. The rest, a slab 14 cm under them or run out past the wall, only keeps the ground under it.)
  const of = new Ground(1), known = Object.values(floors); let n = 0;
  if (rooms) for (const node of rooms.doc.nodes) if (node.mesh !== undefined && node.extras?.surface === "room_structure") for (const part of rooms.doc.meshes[node.mesh].primitives) {
    const s = soupOf(rooms, part), flat = s.T.map((t) => [t, t.map((i) => place(s, i))]).filter(([, v]) => abs(v[0][1] - v[1][1]) + abs(v[1][1] - v[2][1]) < 0.01 && known.some((f) => v[0][1] - f > -0.2 && v[0][1] - f < 0.03));
    const own = ([, v]) => { const f = floors[house((v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3)], y = v[0][1] - f; return y > -0.004 && y < 0.03; };
    for (const name of ["boards", "slab"]) { s.T = flat.filter((q) => own(q) === (name === "boards")).map(([t]) => t); n += s.T.length; of.add(name, s); }
  }
  // (And the floors of houses that reach in from the next square: their rooms are that square's.)
  if (more.length) { const V = more.flat(), s = { V, T: more.map((_, i) => [i * 3, i * 3 + 1, i * 3 + 2]), at: 0 }; of.add("boards", s); n += more.length; }
  return n ? of : null;
}
//: Ground lying over a room's floor, taken out: how much (m2). (An export takes it out over the floors it was told of; the
//: houses came down with the new ground and the list of floors was the old one: a walk 3 cm over a room's boards, docs/202.)
export function outOfRooms(soup, floors, inHouse = () => true) {
  // (Not the last hand's breadth, which runs in under the wall.)
  const R = 0.07, C = floors.cell, over = (p) => [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]].every(([a, b]) => { const h = inHouse(p[0] + a, p[2] + b) && floors.top(p[0] + a, p[2] + b, p[1] - 0.6, p[1] + 0.3); return h && h[1] === "boards" && h[0] <= p[1] + 0.01; }), keep = []; let m2 = 0;
  const near = (v) => {
    const lo = min(...v.map((q) => q[1])), hi = max(...v.map((q) => q[1]));
    for (let i = floor(min(...v.map((q) => q[0])) / C); i <= floor(max(...v.map((q) => q[0])) / C); i += 1) for (let j = floor(min(...v.map((q) => q[2])) / C); j <= floor(max(...v.map((q) => q[2])) / C); j += 1)
      if ((floors.cells.get(i * 1048576 + j) || []).some(([a]) => hi > a[1] - 0.01 && lo < a[1] + 0.6)) return true;
    return false;
  };
  // Halved at its longest side till it is all over a floor, all off it, or a hand across. Its pieces go back as one where none went.
  const sort = (t, left) => {
    const v = t.map((i) => place(soup, i)), sides = [0, 1, 2].map((k) => hypot(v[k][0] - v[(k + 1) % 3][0], v[k][2] - v[(k + 1) % 3][2])), L = max(...sides), k = sides.indexOf(L);
    const c = [0, 1, 2].map((q) => (v[0][q] + v[1][q] + v[2][q]) / 3), n = [...v.map((q) => q.map((x, w) => x + (c[w] - x) * 0.02)), c].filter(over).length;
    if (n === 4 && L < 2.5 || (L < 0.12 && n > 1)) { m2 += abs((v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0])) / 2; return 1; }
    if (L < 0.12 || (!n && L < 0.5) || !near(v)) { left.push(t); return 0; }
    const [a, b, d] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]], m = soup.V.push(soup.V[a].map((x, w) => (x + soup.V[b][w]) / 2)) - 1;
    return sort([a, m, d], left) + sort([m, b, d], left);
  };
  for (const t of soup.T) { const at = soup.V.length, left = []; if (sort(t, left)) keep.push(...left); else { soup.V.length = at; keep.push(t); } }
  soup.T = keep; return m2;
}
//: A triangle cut along the line through (ax, az) and (bx, bz): the pieces.
export function cutAlong(soup, t, [ax, az, bx, bz]) {
  const o = soup.at, L = hypot(bx - ax, bz - az), d = t.map((i) => ((soup.V[i][o] - ax) * (bz - az) - (soup.V[i][o + 2] - az) * (bx - ax)) / L); if (Math.min(...d) > -2e-3 || Math.max(...d) < 2e-3) return [t];
  const mid = (i, j) => { const f = d[i] / (d[i] - d[j]); return soup.V.push(soup.V[t[i]].map((v, k) => v + (soup.V[t[j]][k] - v) * f)) - 1; }, k = [0, 1, 2].find((i) => (d[i] > 0) !== (d[(i + 1) % 3] > 0) && (d[i] > 0) !== (d[(i + 2) % 3] > 0));
  const [a, b, c] = [k, (k + 1) % 3, (k + 2) % 3], p = mid(a, b), q = mid(a, c); return [[t[a], p, q], [p, t[b], t[c]], [p, t[c], q]];
}
//: The outer sides of a mesh, seen from above: [[ax, az, bx, bz], ...].
export function sidesOf(soup) {
  const seen = new Map(), id = (p) => `${Math.round(p[0] * 50)},${Math.round(p[2] * 50)}`; for (const t of soup.T) { const v = t.map((i) => place(soup, i)); for (let k = 0; k < 3; k += 1) { const a = v[k], b = v[(k + 1) % 3], i = id(a), j = id(b); if (i === j) continue; const key = i < j ? `${i}|${j}` : `${j}|${i}`; seen.set(key, seen.has(key) ? null : [a[0], a[2], b[0], b[2]]); } }
  return [...seen.values()].filter((q) => q && hypot(q[2] - q[0], q[3] - q[1]) > 0.03);
}
//: The stretches of a car park's sides where the walk's edge over it is a saw and enough walk is left behind the whole of it: [[ax, az, bx, bz, nx, nz], ...], n into
//: the car park. By whole stretches: point by point, a walk that is only just wide enough was cut here and left there, a saw where there was none.
//: ``look(x, z, nx, nz)`` -> { reach, left } or null, ``within(x, z)`` -> whether the car park is there.
export function uneven(sides, look, within) {
  const id = (x, z) => `${Math.round(x * 20)},${Math.round(z * 20)}`, open = new Set(), ends = new Map(), out = [];
  const rows = sides.map(([ax, az, bx, bz]) => { const L = hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, x = (ax + bx) / 2, z = (az + bz) / 2; return within(x + uz * 0.06, z - ux * 0.06) ? { a: [bx, bz], b: [ax, az], ux: -ux, uz: -uz, L } : { a: [ax, az], b: [bx, bz], ux, uz, L }; });     // (the car park on the left: n = (-uz, ux))
  for (const r of rows) { open.add(r); const k = id(...r.a); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(r); }
  const next = (r) => (ends.get(id(...r.b)) || []).find((q) => open.has(q) && q.ux * r.ux + q.uz * r.uz > 0.985), fed = new Set(rows.map((r) => { const q = (ends.get(id(...r.b)) || []).find((w) => w.ux * r.ux + w.uz * r.uz > 0.985); return q; }).filter(Boolean));
  for (const first of [...rows.filter((r) => !fed.has(r)), ...rows]) {
    if (!open.has(first)) continue; const line = []; for (let r = first; r; r = next(r)) { open.delete(r); line.push(r); }
    let run = [], s = 0; const close = () => { let keep = run; run = []; while (keep.length && !keep[0].reach) keep.shift(); while (keep.length && !keep.at(-1).reach) keep.pop(); if (keep.length < 10) return;
      const n = keep.length, mx = keep.reduce((m, p) => m + p.s, 0) / n, my = keep.reduce((m, p) => m + p.reach, 0) / n, sxx = keep.reduce((m, p) => m + (p.s - mx) ** 2, 0), k = sxx ? keep.reduce((m, p) => m + (p.s - mx) * (p.reach - my), 0) / sxx : 0;
      if (keep.filter((p) => !p.left).length > n * 0.02 || keep.filter((p) => abs(p.reach - my - k * (p.s - mx)) > 0.1).length < 3) return;
      for (const r of new Set(keep.map((p) => p.r))) { const t = keep.filter((p) => p.r === r).map((p) => p.t), lo = Math.min(...t) < 0.11 ? 0 : Math.min(...t) - 0.05, hi = Math.max(...t) > r.L - 0.11 ? r.L : Math.max(...t) + 0.05; out.push([r.a[0] + r.ux * lo, r.a[1] + r.uz * lo, r.a[0] + r.ux * hi, r.a[1] + r.uz * hi, -r.uz, r.ux]); } };
    // (Bare car park between two squares belongs to the saw; 3 m of it end the stretch.)
    let gap = 0, bare = 0; for (const r of line) { for (let t = 0.05; t < r.L; t += 0.1) { const f = look(r.a[0] + r.ux * t, r.a[1] + r.uz * t, -r.uz, r.ux); if (f) run.push({ ...f, s: s + t, t, r }); bare = f && !f.reach ? bare + 1 : 0; gap = f ? 0 : gap + 1; if (gap > 3 || bare > 30) close(); } s += r.L; } close();
  }
  return out;
}
//: The walk's squares that reach over a car park's edge, cut back to its line (whole squares laid along a line that is not theirs: a saw's teeth).
//: ``lot``: the Ground of the car parks alone, ``sides``: their outer sides, ``spared``: (x, z) -> whether the walk goes through there. Returns m2.
export function offLots(soup, lot, sides, ground, spared) {
  const R = RULES, C = lot.cell, o = soup.at, N = soup.names.indexOf("NORMAL"), by = new Map(), WALKED = /^(walk|kerb|tactile|tree_pit)/;
  // (A real side has car park on one hand only, and is not the square's own border.)
  sides = sides.filter(([ax, az, bx, bz]) => {
    const L = hypot(bx - ax, bz - az), nx = (bz - az) / L * 0.06, nz = -(bx - ax) / L * 0.06, x = (ax + bx) / 2, z = (az + bz) / 2, rim = (p, q) => abs(p - q) < 0.02 && abs(p - Math.round(p / 250) * 250) < 0.02;
    return !rim(ax, bx) && !rim(az, bz) && !!lot.top(x + nx, z + nz, -1e3, 1e3) !== !!lot.top(x - nx, z - nz, -1e3, 1e3);
  });
  const seen = (x, z, y) => ground.top(x, z, y - 0.5, y + 0.6);
  const allowed = uneven(sides, (x, z, nx, nz) => {
    const l = lot.top(x + nx * 0.05, z + nz * 0.05, -1e3, 1e3); if (!l) return null; const first = seen(x + nx * 0.05, z + nz * 0.05, l[0]); if (first && /^parking_/.test(first[1])) return { reach: 0, left: true }; if (!first || !/^walk/.test(first[1]) || spared(x + nx * 0.05, z + nz * 0.05)) return null;
    for (let r = 0.1; r <= R.strip_m; r += 0.05) { const q = seen(x + nx * r, z + nz * r, l[0]); if (q && /^parking_/.test(q[1])) return { reach: r, left: [0.4, R.walk_left_m].every((b) => { const w = seen(x - nx * b, z - nz * b, l[0]); return w && WALKED.test(w[1]); }) }; }
    return null;
  }, (x, z) => !!lot.top(x, z, -1e3, 1e3));
  for (const q of allowed) for (let i = floor((min(q[0], q[2]) - R.strip_m) / 4); i <= floor((max(q[0], q[2]) + R.strip_m) / 4); i += 1) for (let j = floor((min(q[1], q[3]) - R.strip_m) / 4); j <= floor((max(q[1], q[3]) + R.strip_m) / 4); j += 1) { const k = i * 1048576 + j; if (!by.has(k)) by.set(k, []); by.get(k).push(q); }
  const over = (x, z, y) => {
    if (spared(x, z) || !lot.top(x, z, y - R.lot_under_m, y + 0.002)) return false;
    for (const [ax, az, bx, bz, nx, nz] of by.get(floor(x / 4) * 1048576 + floor(z / 4)) || []) { const L = hypot(bx - ax, bz - az), t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L, d = (x - ax) * nx + (z - az) * nz; if (t > -0.01 && t < L + 0.01 && d > 0 && d < R.strip_m) return true; }
    return false;
  };
  if (!allowed.length) return 0;
  const near = (v) => { for (let i = floor(min(...v.map((q) => q[0])) / C); i <= floor(max(...v.map((q) => q[0])) / C); i += 1) for (let j = floor(min(...v.map((q) => q[2])) / C); j <= floor(max(...v.map((q) => q[2])) / C); j += 1) if (lot.cells.has(i * 1048576 + j)) return true; return false; };
  let m2 = 0; const T = [];
  const sort = (t, left) => {
    const v = t.map((i) => place(soup, i)), L = [0, 1, 2].map((k) => hypot(v[k][0] - v[(k + 1) % 3][0], v[k][2] - v[(k + 1) % 3][2])), long = max(...L), k = L.indexOf(long), c = [0, 1, 2].map((q) => (v[0][q] + v[1][q] + v[2][q]) / 3), n = [...v.map((q) => q.map((x, w) => x + (c[w] - x) * 0.04)), c].filter((p) => over(p[0], p[2], p[1])).length;
    if ((n === 4 && long < 1.2) || (long < 0.15 && n > 1)) { m2 += abs((v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0])) / 2; return 1; }
    if (long < 0.15 || (!n && long < 0.5)) { left.push(t); return 0; }
    const [a, b, d] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]], m = soup.V.push(soup.V[a].map((x, w) => (x + soup.V[b][w]) / 2)) - 1; return sort([a, m, d], left) + sort([m, b, d], left);
  };
  for (const t of soup.T) {
    const v = t.map((i) => place(soup, i)); if (!near(v)) { T.push(t); continue; }
    const box = [min(...v.map((q) => q[0])), min(...v.map((q) => q[2])), max(...v.map((q) => q[0])), max(...v.map((q) => q[2]))], at = soup.V.length; let list = [t];
    for (const q of sides) if (max(q[0], q[2]) > box[0] - 0.05 && min(q[0], q[2]) < box[2] + 0.05 && max(q[1], q[3]) > box[1] - 0.05 && min(q[1], q[3]) < box[3] + 0.05) list = list.flatMap((p) => cutAlong(soup, p, q));
    const left = []; let gone = 0; for (const p of list) gone += sort(p, left); if (!gone) { soup.V.length = at; T.push(t); continue; }
    T.push(...left);
    // (Its new edge gets a face down to the car park.)
    for (const p of left) for (let k = 0; k < 3; k += 1) { const A = soup.V[p[k]], B = soup.V[p[(k + 1) % 3]], c = soup.V[p[(k + 2) % 3]], l = hypot(B[o] - A[o], B[o + 2] - A[o + 2]); if (l < 0.02) continue; let nx = -(B[o + 2] - A[o + 2]) / l, nz = (B[o] - A[o]) / l; const x = (A[o] + B[o]) / 2, z = (A[o + 2] + B[o + 2]) / 2, y = (A[o + 1] + B[o + 1]) / 2; if (abs((c[o] - x) * nx + (c[o + 2] - z) * nz) < 1e-3) continue; const flip = (c[o] - x) * nx + (c[o + 2] - z) * nz > 0; if (flip) { nx = -nx; nz = -nz; }
      if (!over(x + nx * 0.03, z + nz * 0.03, y)) continue; const g = lot.top(x + nx * 0.03, z + nz * 0.03, y - R.lot_under_m, y + 0.002), row = (r, h) => { const q = r.slice(); q[o + 1] = h; if (N >= 0) { q[soup.starts[N]] = nx; q[soup.starts[N] + 1] = 0; q[soup.starts[N] + 2] = nz; } return soup.V.push(q) - 1; }, [a, b, d, e] = [row(A, A[o + 1]), row(B, B[o + 1]), row(B, g[0] - 0.02), row(A, g[0] - 0.02)]; T.push([b, a, e], [b, e, d]); }
  }
  soup.T = T; return m2;
}
//: The walk's faces a lawn lies on, taken out: how much (m2).
export function outOfLawns(soup, ground) {
  const lawn = (q) => LAWN.test(q), id = (p) => `${Math.round(p[0] * 100)},${Math.round(p[2] * 100)}`, under = new Set(), at = new Map(), rows = soup.T.map((t) => t.map((i) => place(soup, i))), size = (v) => abs((v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0])) / 2;
  const sides = (v) => [0, 1, 2].map((k) => { const i = id(v[k]), j = id(v[(k + 1) % 3]); return [i < j ? `${i}|${j}` : `${j}|${i}`, hypot(v[k][0] - v[(k + 1) % 3][0], v[k][2] - v[(k + 1) % 3][2])]; });
  rows.forEach((v, n) => {
    if (size(v) < 1e-5) return; for (const [k] of sides(v)) { if (!at.has(k)) at.set(k, []); at.get(k).push(n); }
    const c = [0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3); if ([c, ...v.map((q) => q.map((x, k) => x + (c[k] - x) * 0.06))].every((p) => ground.top(p[0], p[2], p[1] - 1e-4, p[1] + 0.05, lawn))) under.add(n);
  });
  // (In patches: one with more walk than lawn round it is a bump of the lawn in the middle of a walk, and taking it out bit teeth into the walk.)
  let m2 = 0; const seen = new Set(), gone = new Set();
  for (const first of under) { if (seen.has(first)) continue; const patch = [first]; let walk = 0, all = 0, area = 0; seen.add(first); for (let q = 0; q < patch.length; q += 1) { const v = rows[patch[q]]; area += size(v); for (const [k, L] of sides(v)) { const others = at.get(k).filter((n) => n !== patch[q]); for (const n of others) if (under.has(n) && !seen.has(n)) { seen.add(n); patch.push(n); } if (!others.some((n) => under.has(n))) { all += L; if (others.length) walk += L; } } }
    if (walk > all * 0.35) continue; for (const n of patch) gone.add(n); m2 += area; }
  soup.T = soup.T.filter((_, n) => !gone.has(n)); return m2;
}

// ---- the nets --------------------------------------------------------------------------------------
// ---- what lies under what is laid on it ------------------------------------------------------------
//: Laid on the ground: nothing soft comes through it. Soft: a park's, a yard's and the bare ground.
export const LAID = /^(walk|court|park:play_surface|parking_lot|plaza|front_walk|neutral_ground|inferred:(paving|service|asphalt))$/, SOFT = /^(park|terrain|yard|inferred:grass)$/;
//: The soft ground put ``under_m`` below whatever is laid on it (docs/202). ``laid``: soups. A face is cut along every laid face over it, so that the lawn
//: ends at the laid thing's own edge; what is under its rim goes down and is not taken away, or one looked in under a slab's edge into nothing. How much went, m2.
export function cutUnder(soup, laid, most = RULES.under_most_m, goesOn = () => false) {
  const C = 2, cells = new Map(), o = soup.at, over = [];
  for (const l of laid) for (const t of l.T) {
    let v = t.map((i) => place(l, i)); const d = (v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0]); if (abs(d) < 1e-6) continue; if (d < 0) v = [v[0], v[2], v[1]];
    const [a, b, c] = v, D = abs(d), row = { v, y: (x, z) => a[1] + (b[1] - a[1]) * (((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / D) + (c[1] - a[1]) * (((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / D), n: over.length }; over.push(row);
    for (let i = floor(min(a[0], b[0], c[0]) / C); i <= floor(max(a[0], b[0], c[0]) / C); i += 1) for (let j = floor(min(a[2], b[2], c[2]) / C); j <= floor(max(a[2], b[2], c[2]) / C); j += 1) { const k = i * 1048576 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(row); }
  }
  // (Under the middle of it, more than ``rim_m`` from its edge, nothing is left: a park's triangles were ten times as many.)
  const covered = (x, z, y0) => (cells.get(floor(x / C) * 1048576 + floor(z / C)) || []).some(({ v: [a, b, c], y }) => [[a, b], [b, c], [c, a]].every(([p, q]) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]) >= -1e-6) && abs(y(x, z) - y0) < 0.6);
  const amid = (p) => { const n = p.length, x = p.reduce((m, r) => m + r[0], 0) / n, z = p.reduce((m, r) => m + r[1], 0) / n, y0 = p.reduce((m, r) => m + r[2], 0) / n; return [...p, [x, z, y0]].every((r) => [0, 1, 2, 3, 4, 5, 6, 7].every((k) => covered(r[0] + Math.cos(k * Math.PI / 4) * RULES.rim_m, r[1] + Math.sin(k * Math.PI / 4) * RULES.rim_m, r[2]))); };
  // A corner is its share of the face's three: [x, z, y, u, v, w].
  const size = (p) => { let m = 0; for (let i = 0; i < p.length; i += 1) { const a = p[i], b = p[(i + 1) % p.length]; m += a[0] * b[1] - b[0] * a[1]; } return abs(m) / 2; };
  const part = (p, a, b) => { const side = (q) => (b[0] - a[0]) * (q[1] - a[2]) - (b[2] - a[2]) * (q[0] - a[0]), into = [], out = []; for (let i = 0; i < p.length; i += 1) { const q = p[i], r = p[(i + 1) % p.length], s = side(q), t = side(r); if (s >= 0) into.push(q); if (s <= 0) out.push(q); if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const f = s / (s - t), m = Array.from({ length: q[6] === undefined && r[6] === undefined ? 6 : 7 }, (_, k) => { const e = q[k] ?? q[2]; return e + ((r[k] ?? r[2]) - e) * f; }); into.push(m); out.push(m); } } return [into, out]; };
  let gone = 0; const T = [];
  for (const t of soup.T) {
    const v = t.map((i) => place(soup, i)), near = new Set(); for (let i = floor(min(v[0][0], v[1][0], v[2][0]) / C); i <= floor(max(v[0][0], v[1][0], v[2][0]) / C); i += 1) for (let j = floor(min(v[0][2], v[1][2], v[2][2]) / C); j <= floor(max(v[0][2], v[1][2], v[2][2]) / C); j += 1) for (const r of cells.get(i * 1048576 + j) || []) near.add(r);
    if (!near.size) { T.push(t); continue; }
    let polys = [v.map((q, k) => [q[0], q[2], q[1], +(k === 0), +(k === 1), +(k === 2)])], cut = 0;
    for (const { v: [a, b, c], y } of near) {
      const next = [];
      for (const p of polys) { let q = p; const kept = []; for (const [e, f] of [[a, b], [b, c], [c, a]]) { const [into, out] = part(q, e, f); if (out.length > 2 && size(out) > 1e-7) { out.down = p.down; kept.push(out); } q = into; if (q.length < 3 || size(q) < 1e-6) { q = null; break; } }
        const ups = q ? q.map((r) => r[2] - y(r[0], r[1])) : [], up = max(...ups); if (!q || up < -RULES.under_m + 1e-4 || ups.reduce((m, u) => m + u, 0) / ups.length > most || up > most * 3) { next.push(p); continue; } cut += size(q); next.push(...kept, q.map((r) => { const e = r.slice(); e[6] = r[6] ?? r[2]; e[2] = min(r[2], y(r[0], r[1]) - RULES.under_m); return e; })); next.at(-1).down = true; }
      polys = next;
    }
    if (!cut) { T.push(t); continue; } gone += cut; const R = t.map((i) => soup.V[i]);
    const corner = (r, y) => { const l = soup.V.push(R[0].map((_, k) => R[0][k] * r[3] + R[1][k] * r[4] + R[2][k] * r[5])) - 1; soup.V[l][o] = r[0]; soup.V[l][o + 1] = y; soup.V[l][o + 2] = r[1]; return l; };
    // (Where the lawn stands over a path, its edge comes down to what went under it, or there was a slot to look into: a bank by a car park, a kerb's height of grass.)
    for (const p of polys) if (p.down && size(p) >= 2e-5) { const turn = p.reduce((m, a, i) => { const b = p[(i + 1) % p.length]; return m + a[0] * b[1] - b[0] * a[1]; }, 0) >= 0 ? 1 : -1; for (let i = 0; i < p.length; i += 1) { const a = p[i], b = p[(i + 1) % p.length], L = hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01 || max(a[6] - a[2], b[6] - b[2]) < RULES.under_m + 0.01) continue;
      const nx = (b[1] - a[1]) / L * turn, nz = -(b[0] - a[0]) / L * turn, x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2; if (covered(x + nx * 0.01, z + nz * 0.01, (a[2] + b[2]) / 2 + RULES.under_m) || goesOn(x + nx * 0.01, z + nz * 0.01)) continue;
      const [ha, hb, lb, la] = [corner(a, a[6]), corner(b, b[6]), corner(b, b[2]), corner(a, a[2])]; if (turn < 0) T.push([ha, hb, lb], [ha, lb, la]); else T.push([hb, ha, la], [hb, la, lb]); } }
    for (const p of polys) { if (size(p) < 2e-5 || (p.down && amid(p))) continue; const at = p.map((r) => corner(r, r[2])); for (let k = 1; k + 1 < at.length; k += 1) T.push([at[0], at[k], at[k + 1]]); }
  }
  // (No needles: a new face less than a millimetre wide is a line, and the import counts it as a fault.)
  const old = new Set(soup.T); soup.T = T.filter((t) => { if (old.has(t)) return true; const [a, b, c] = t.map((i) => place(soup, i)), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], face = hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); return face / max(hypot(...u), hypot(...v), hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]), 1e-9) > 0.0012; }); return gone;
}
//: The grass fields' sods (grass_sods.mjs: 16 bytes, half-metre cell and height) without those on something laid, or whose lawn went down. ``was``, ``now``: Grounds.
export function sodsLeft(bytes, was, now) {
  const kept = []; for (let i = 0; i < bytes.length; i += 16) { const x = (bytes.readInt16LE(i) + 0.5) * 0.5, z = (bytes.readInt16LE(i + 2) + 0.5) * 0.5, y = bytes.readFloatLE(i + 4), laid = now.top(x, z, y - 0.3, y + 0.5, (s) => LAID.test(s)), a = was.top(x, z, y - 0.12, y + 0.12, (s) => SOFT.test(s)), b = now.top(x, z, y - 0.12, y + 0.12, (s) => SOFT.test(s));
    if ((laid && laid[0] > y - 0.02) || (a && (!b || b[0] < a[0] - 0.03))) continue; kept.push(bytes.subarray(i, i + 16)); } return Buffer.concat(kept);
}
const lawnsOf = (file) => { const g = new Ground(1); for (const node of file.doc.nodes) if (node.mesh !== undefined) { const q = String(node.extras?.surface || "").split(/[@|]/)[0]; if (LAID.test(q) || SOFT.test(q)) for (const part of file.doc.meshes[node.mesh].primitives) if (part.indices !== undefined) g.add(q, soupOf(file, part)); } return g; };
//: The walls of the houses, seen from above: [[ax, az, bx, bz, foot]].
export function wallLines(soups) {
  const lines = []; for (const s of soups) for (const t of s.T) { const v = t.map((i) => place(s, i)), plan = abs((v[1][0] - v[0][0]) * (v[2][2] - v[0][2]) - (v[1][2] - v[0][2]) * (v[2][0] - v[0][0])), low = min(v[0][1], v[1][1], v[2][1]), high = max(v[0][1], v[1][1], v[2][1]); if (plan > 0.02 || high - low < 1.5) continue; let best = null; for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) { const L = hypot(v[p][0] - v[q][0], v[p][2] - v[q][2]); if (!best || L > best[0]) best = [L, v[p][0], v[p][2], v[q][0], v[q][2], low]; } if (best[0] > 0.5) lines.push(best.slice(1)); } return lines;
}
//: A car park's sheet keeps the plane of its stalls up to a wall: the ground's grid is higher under a house and drew the asphalt up it. How far down
//: (x, z) goes, by the lot's own heights ``wall_m`` and more away from the nearest wall. ``doors``: [[x, z]], where it stays.
export function climbOf(lot, lines, doors = []) {
  const K = RULES, h = (x, z) => lot.top(x, z, -1e3, 1e3)?.[0] ?? null, C = 8, cells = new Map();
  for (const l of lines) for (let i = floor((min(l[0], l[2]) - K.wall_m) / C); i <= floor((max(l[0], l[2]) + K.wall_m) / C); i += 1) for (let j = floor((min(l[1], l[3]) - K.wall_m) / C); j <= floor((max(l[1], l[3]) + K.wall_m) / C); j += 1) { const k = i * 1048576 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(l); }
  return (x, z, y) => {
    let best = null; for (const l of cells.get(floor(x / C) * 1048576 + floor(z / C)) || []) { if (l[4] > y + 0.5) continue; const dx = l[2] - l[0], dz = l[3] - l[1], L = dx * dx + dz * dz, t = max(0, min(1, ((x - l[0]) * dx + (z - l[1]) * dz) / L)), px = l[0] + dx * t, pz = l[1] + dz * t, d = hypot(x - px, z - pz); if (d < K.wall_m && (!best || d < best.d)) best = { d, px, pz, nx: -dz / Math.sqrt(L), nz: dx / Math.sqrt(L), side: (x - px) * -dz + (z - pz) * dx }; }
    if (!best) return 0; let low = null;
    for (const s of best.side >= 0 ? [1, -1] : [-1, 1]) { const nx = best.nx * s, nz = best.nz * s, a = h(best.px + nx * K.wall_m, best.pz + nz * K.wall_m); if (a === null) continue; const b = h(best.px + nx * (K.wall_m + 3.5), best.pz + nz * (K.wall_m + 3.5)), g = b === null ? 0 : max(-0.05, min(0.05, (a - b) / 3.5)), d = (x - best.px) * nx + (z - best.pz) * nz; low = a + (K.wall_m - d) * g; break; }
    if (low === null || y - low < K.climb_m || y - low > K.climb_most_m) return 0;
    const near = doors.reduce((m, [p, q]) => min(m, hypot(x - p, z - q)), Infinity); return (low - y) * max(0, min(1, (near - 1.2) / 2));
  };
}
//: The strip along those walls, 30 cm to either side, at the height the sheet has there now: the bare ground goes under it as well, and its cut is in the house.
export function wallStrips(lot, lines, down) {
  const V = [], T = []; for (const [ax, az, bx, bz] of lines) { const L = hypot(bx - ax, bz - az), n = max(1, ceil(L)), nx = -(bz - az) / L, nz = (bx - ax) / L; let last = null;
    for (let i = 0; i <= n; i += 1) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; let h = null; for (const s of [0.1, -0.1, 0.3, -0.3]) { const y = lot.top(x + nx * s, z + nz * s, -1e3, 1e3)?.[0]; if (y === undefined) continue; const d = down(x + nx * s, z + nz * s, y); if (d < -1e-3) { h = y + d; break; } }
      if (h !== null) { V.push([x + nx * 0.3, h, z + nz * 0.3], [x - nx * 0.3, h, z - nz * 0.3]); const k = V.length - 2; if (last !== null) T.push([last, last + 1, k + 1], [last, k + 1, k]); last = k; } else last = null; } }
  return { V, T, at: 0 };
}
//: A cabinet with no height of its own was given its neighbour houses' (page: height_source neighbour_lod1): pressed to ``box_m``. [how many, those over 3.5 m before].
export function lowCabinets(soup) {
  const o = soup.at, up = soup.V.map((_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, at = new Map(); soup.V.forEach((r, i) => { const k = `${Math.round(r[o] * 50)},${Math.round(r[o + 2] * 50)}`; if (at.has(k)) up[find(i)] = find(at.get(k)); else at.set(k, i); }); for (const [a, b, c] of soup.T) { up[find(a)] = find(b); up[find(b)] = find(c); }
  const box = new Map(); for (const i of new Set(soup.T.flat())) { const r = soup.V[i], b = box.get(find(i)) || box.set(find(i), [Infinity, -Infinity, r[o], r[o + 2]]).get(find(i)); b[0] = min(b[0], r[o + 1]); b[1] = max(b[1], r[o + 1]); }
  const tall = [...box].filter(([, b]) => b[1] - b[0] > 3.5); for (const [k, b] of tall) for (let i = 0; i < soup.V.length; i += 1) if (find(i) === k) { const r = soup.V[i]; r[o + 1] = b[0] + (r[o + 1] - b[0]) * RULES.box_m / (b[1] - b[0]); }
  return tall.map(([, b]) => [+b[2].toFixed(0), +b[3].toFixed(0), +(b[1] - b[0]).toFixed(1)]);
}
const isNet = (surface, key) => /^(fence:chainlink|fence:court|park:garden_fence)(\||$)/.test(surface) && !/round/.test(key);
//: A net's panels, a piece along the ground each: { a: [x, z], b, ya: [foot, top], yb, feet: [the foot's corners at each end] }.
export function panelsOf(soup) {
  const at = new Map(), id = (p) => `${p[0].toFixed(3)},${p[2].toFixed(3)}`, seen = new Map();
  for (const t of soup.T) for (const i of t) { const p = place(soup, i), k = id(p); let e = at.get(k); if (!e) at.set(k, e = { x: p[0], z: p[2], low: Infinity, high: -Infinity, feet: new Set(), tops: new Set() }); if (p[1] < e.low - 1e-3) { e.feet.clear(); } if (p[1] <= e.low + 1e-3) { e.low = min(e.low, p[1]); e.feet.add(i); } if (p[1] > e.high) { e.high = p[1]; e.tops = new Set([i]); } }
  for (const t of soup.T) { const ks = [...new Set(t.map((i) => id(place(soup, i))))]; if (ks.length === 2) { ks.sort(); seen.set(ks.join("|"), ks.map((k) => at.get(k))); } }
  return { ends: [...at.values()].filter((e) => e.high - e.low > 0.3), panels: [...seen.values()].filter(([a, b]) => a.high - a.low > 0.3 && b.high - b.low > 0.3) };
}
//: Each foot set into the ground that is drawn there, the lowest of both sides, never higher than it was.
export function footDown(soup, ground) {
  const { ends, panels } = panelsOf(soup), side = new Map(), o = soup.at, uvs = soup.names.map((n, q) => (/^TEXCOORD/.test(n) ? soup.starts[q] : -1)).filter((q) => q >= 0); let n = 0;
  for (const [a, b] of panels) { const L = hypot(b.x - a.x, b.z - a.z) || 1; for (const e of [a, b]) side.set(e, [-(b.z - a.z) / L, (b.x - a.x) / L]); }
  for (const e of ends) {
    const [nx, nz] = side.get(e) || [1, 0]; let low = Infinity;
    for (const d of [0, 0.08, -0.08, 0.25, -0.25]) { const g = ground.top(e.x + nx * d, e.z + nz * d, e.low - RULES.foot_most_m - 1, e.high - 0.3); if (g) low = min(low, g[0]); }
    // (A net whose foot is higher than that over the ground hangs over a way in, a court's: it stays up.)
    const y = low - RULES.foot_m; if (!(y < e.low - 0.005) || e.low - low > RULES.foot_most_m) continue;
    const top = soup.V[[...e.tops][0]];
    for (const v of e.feet) { const row = soup.V[v] = soup.V[v].slice(), was = row[o + 1]; for (const q of uvs) for (let k = 0; k < 2; k += 1) row[q + k] += (row[q + k] - top[q + k]) / (was - top[o + 1]) * (y - was); row[o + 1] = y; }
    n += 1;
  }
  return n;
}
//: The runs a net's panels make end to end: [[end, end, ...], ...], broken where it turns or forks.
export function runsOf(panels) {
  const near = new Map(); for (const [a, b] of panels) for (const [p, q] of [[a, b], [b, a]]) { let l = near.get(p); if (!l) near.set(p, l = []); l.push(q); }
  const on = (a, b) => { const l = near.get(b); if (l.length !== 2) return null; const c = l[0] === a ? l[1] : l[0], u = [b.x - a.x, b.z - a.z], v = [c.x - b.x, c.z - b.z]; return (u[0] * v[0] + u[1] * v[1]) / ((hypot(...u) * hypot(...v)) || 1) > 0.97 ? c : null; };
  const done = new Set(), key = (a, b) => (near.get(a), `${a.x},${a.z}|${b.x},${b.z}`), out = [];
  for (const [a, b] of panels) {
    if (done.has(key(a, b)) || done.has(key(b, a))) continue;
    const walk = (p, q) => { const run = [p, q]; for (let c = on(p, q); c && !done.has(key(q, c)) && !run.includes(c); c = on(p, q)) { done.add(key(q, c)); done.add(key(c, q)); run.push(c); [p, q] = [q, c]; } return run; };
    done.add(key(a, b)); done.add(key(b, a)); const fore = walk(a, b), aft = walk(b, a); out.push([...aft.slice(2).reverse(), ...fore]);
  }
  return out;
}
//: A fence of strips or boards that stands over the ground: let down whole, its height kept, till it is in the higher ground of its two sides, then its foot reaches down to the lower.
//: Its picture is stretched with it: the two rails stay where they are on it. What stands higher than ``float_most_m`` stands on something else and is left. Returns [ends let down, left].
export function standOn(soup, ground) {
  const { ends, panels } = panelsOf(soup), side = new Map(), o = soup.at, R = RULES; let n = 0, left = 0; for (const [a, b] of panels) { const L = hypot(b.x - a.x, b.z - a.z) || 1; for (const e of [a, b]) side.set(e, [-(b.z - a.z) / L, (b.x - a.x) / L]); }
  for (const e of ends) {
    const [nx, nz] = side.get(e) || [1, 0], g = [0, 0.1, -0.1, 0.25, -0.25].map((d) => ground.top(e.x + nx * d, e.z + nz * d, e.low - 2.5, e.high - 0.2)?.[0]).filter((y) => y !== undefined); if (!g.length) continue;
    const over = e.low - max(...g), down = over > R.float_m ? over + R.float_m : 0; if (down > R.float_most_m) { left += 1; continue; } const foot = min(e.low - down, max(min(...g) - R.float_m, e.low - down - R.reach_m)); if (!down && foot > e.low - 0.005) continue;
    for (const v of e.tops) if (down) { const r = soup.V[v] = soup.V[v].slice(); r[o + 1] -= down; } for (const v of e.feet) { const r = soup.V[v] = soup.V[v].slice(); r[o + 1] = foot; } n += 1;
  }
  return [n, left];
}
//: ``from``'s panels as net of ``to``'s make, added to it: the same picture to the metre. ``from`` is empty afterwards.
export function asNet(from, to) {
  const at = (p, n) => p.starts[p.names.indexOf(n)], uv = at(to, "TEXCOORD_0"), [a, b] = panelsOf(to).panels[0], row = (s) => to.V[[...s][0]], L = hypot(b.x - a.x, b.z - a.z), du = abs(row(b.feet)[uv] - row(a.feet)[uv]) / L, dv = (row(a.tops)[uv + 1] - row(a.feet)[uv + 1]) / (a.high - a.low), like = row(a.feet), N = to.names.indexOf("NORMAL"), { panels } = panelsOf(from); let m = 0;
  for (const [p, q] of panels) { const l = hypot(q.x - p.x, q.z - p.z), v = [[p, p.low, 0], [q, q.low, l], [q, q.high, l], [p, p.high, 0]].map(([e, y, d]) => { const r = like.slice(); r[to.at] = e.x; r[to.at + 1] = y; r[to.at + 2] = e.z; r[uv] = (m + d) * du; r[uv + 1] = (y - e.low) * dv; if (N >= 0) { r[to.starts[N]] = -(q.z - p.z) / l; r[to.starts[N] + 1] = 0; r[to.starts[N] + 2] = (q.x - p.x) / l; } return to.V.push(r) - 1; }); to.T.push([v[0], v[1], v[2]], [v[0], v[2], v[3]]); m += l; }
  from.T = []; return m;
}
//: A round bar from p to q, ``d`` across, as rows of ``soup``'s kind.
export function bar(soup, p, q, d, sides = 6) {
  const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = hypot(...u) || 1, w = u.map((x) => x / L), s = abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const x = [w[1] * s[2] - w[2] * s[1], w[2] * s[0] - w[0] * s[2], w[0] * s[1] - w[1] * s[0]], X = hypot(...x), e = x.map((v) => v / X), f = [w[1] * e[2] - w[2] * e[1], w[2] * e[0] - w[0] * e[2], w[0] * e[1] - w[1] * e[0]], base = soup.V.length, N = soup.names.indexOf("NORMAL");
  for (let i = 0; i < sides; i += 1) { const t = i * 2 * Math.PI / sides, n = [0, 1, 2].map((k) => e[k] * Math.cos(t) + f[k] * Math.sin(t));
    for (const c of [p, q]) { const row = soup.fresh.slice(); for (let k = 0; k < 3; k += 1) { row[soup.at + k] = c[k] + n[k] * d / 2; if (N >= 0) row[soup.starts[N] + k] = n[k]; } soup.V.push(row); } }
  for (let i = 0; i < sides; i += 1) { const a = base + i * 2, b = base + ((i + 1) % sides) * 2; soup.T.push([a, b, a + 1], [b, b + 1, a + 1]); }
}
//: A part of posts' metal for a square that has none, in the net's own colour: beside the net's node, empty until bars are set in it.
function metalPart(file, net) {
  const { doc, data } = file, surface = "fence:chainlink_post", like = net.part, view = doc.accessors[like.attributes.POSITION].bufferView, c = net.soup.names.indexOf("COLOR_0");
  const colour = c >= 0 && net.soup.V.length ? net.soup.V[0].slice(net.soup.starts[c], net.soup.starts[c] + 3) : doc.materials[like.material]?.pbrMetallicRoughness?.baseColorFactor?.slice(0, 3) || [0.27, 0.3, 0.31];
  const accessor = (type, more = {}) => { data.push(new Float32Array(0)); return doc.accessors.push({ bufferView: view, componentType: 5126, count: 0, type, ...more }) - 1; };
  const attributes = { NORMAL: accessor("VEC3"), POSITION: accessor("VEC3", { min: [0, 0, 0], max: [0, 0, 0] }), TEXCOORD_0: accessor("VEC2") }, indices = accessor("SCALAR"); doc.accessors[indices].bufferView = doc.accessors[like.indices].bufferView;
  const material = doc.materials.push({ name: surface, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...colour, 1], metallicFactor: 0.35, roughnessFactor: 0.45 } }) - 1;
  const part = { ...like, attributes, indices, material }, mesh = doc.meshes.push({ primitives: [part] }) - 1, node = { ...net.node, name: surface, mesh, extras: { ...net.node.extras, surface, material_key: `${surface}|mended|o|round` } }, i = doc.nodes.push(node) - 1, was = doc.nodes.indexOf(net.node);
  const lists = [...doc.nodes.map((n) => n.children), ...(doc.scenes || []).map((q) => q.nodes)].filter((l) => l && l.includes(was)); for (const l of lists) l.push(i);
  return { node, part, surface, key: node.extras.material_key, soup: { ...soupOf(file, part), T: [] }, was: 0 };
}
//: The posts and bars of a net's runs, set into ``soup``.
export function hang(soup, runs, stats) {
  for (const run of runs) {
    const top = run.map((e) => [e.x, e.high, e.z]), foot = run.map((e) => [e.x, (e.ground ?? e.low) + NET.foot_h, e.z]);
    for (const [p, q] of straightPieces(top)) { bar(soup, p, q, NET.rail_d); stats.rails += 1; }
    for (const [p, q] of straightPieces(foot)) { bar(soup, p, q, NET.foot_d, 4); stats.rails += 1; }
    const s = [0]; for (let i = 1; i < run.length; i += 1) s.push(s[i - 1] + hypot(run[i].x - run[i - 1].x, run[i].z - run[i - 1].z));
    const n = max(1, ceil(s.at(-1) / NET.bay_m - 1e-6));
    for (let k = 0; k <= n; k += 1) { const d = s.at(-1) * k / n; let i = 1; while (i < s.length - 1 && s[i] < d) i += 1; const t = (d - s[i - 1]) / ((s[i] - s[i - 1]) || 1), a = run[i - 1], b = run[i], mix = (u, v) => u + (v - u) * t; bar(soup, [mix(a.x, b.x), mix(a.low, b.low) - 0.1, mix(a.z, b.z)], [mix(a.x, b.x), mix(a.high, b.high) + NET.post_over_m, mix(a.z, b.z)], NET.post_d, 8); stats.posts += 1; }
  }
}
//: A hole from a to b filled with net of the same make as the panels at its sides.
export function closeHole(soup, hole, ground) {
  const line = stations(...hole.a, ...hole.b).map(([x, z]) => { const g = ground.top(x, z, hole.y - 1.5, hole.y + 1.5); return { x, z, ground: g ? g[0] : hole.y }; }), N = soup.names.indexOf("NORMAL"), L = hypot(hole.b[0] - hole.a[0], hole.b[1] - hole.a[1]);
  // (Its colour, and how its picture lies on it, are the nearest panel's; a net's picture is 8 diamonds of 5 cm across.)
  const uv = soup.names.indexOf("TEXCOORD_0"), at = uv >= 0 ? soup.starts[uv] : -1; let tile = 8 / 14.142, tileV = tile, like = soup.V[soup.T[0][0]], best = Infinity;
  for (const t of soup.T) for (const i of t) { const p = place(soup, i), d = min(hypot(p[0] - hole.a[0], p[2] - hole.a[1]), hypot(p[0] - hole.b[0], p[2] - hole.b[1])) + (p[1] > hole.y + 0.2 ? 0 : 0.01); if (d < best) { best = d; like = soup.V[i];
    if (at >= 0 && !hole.net) { const v = t.map((k) => soup.V[k]), o = soup.at; for (const [r, q] of [[v[0], v[1]], [v[1], v[2]], [v[2], v[0]]]) { const flat = hypot(r[o] - q[o], r[o + 2] - q[o + 2]), up = abs(r[o + 1] - q[o + 1]); if (flat < 1e-3 && up > 0.2 && abs(r[at + 1] - q[at + 1]) > 1e-4) tileV = up / abs(r[at + 1] - q[at + 1]); else if (flat > 0.1 && abs(r[at] - q[at]) > 1e-4) tile = flat / abs(r[at] - q[at]); } } } }
  const rows = line.map((e) => { e.low = e.ground - 0.3; e.high = e.ground + hole.h; const s = (e.x * (hole.b[0] - hole.a[0]) + e.z * (hole.b[1] - hole.a[1])) / L;
    return [e.low, e.high].map((y) => { const r = like.slice(); r[soup.at] = e.x; r[soup.at + 1] = y; r[soup.at + 2] = e.z; if (N >= 0) { r[soup.starts[N]] = -(hole.b[1] - hole.a[1]) / L; r[soup.starts[N] + 1] = 0; r[soup.starts[N] + 2] = (hole.b[0] - hole.a[0]) / L; } if (uv >= 0) { r[at] = s / tile; r[at + 1] = hole.net ? y / tile : (y - e.ground) / tileV; } return soup.V.push(r) - 1; }); });
  for (let i = 0; i + 1 < rows.length; i += 1) { const [[a, c], [b, d]] = [rows[i], rows[i + 1]]; soup.T.push([a, b, d], [a, d, c]); }
  return line;
}

// ---- a square ---------------------------------------------------------------------------------------
//: (x, z) -> the id of the building whose outline it is in, or false.
let outlines = null;
export function housesFrom(file, box) {
  const doc = outlines?.file === file ? outlines.doc : (outlines = { file, doc: JSON.parse(readFileSync(file)) }).doc, k = 111319.49, kx = k * Math.cos(37.79775 * Math.PI / 180), C = 16, cells = new Map();
  for (const w of doc.ways) { if (w.kind !== "building" || !w.points) continue; const ring = w.points.map((p) => [(p[0] + 122.41975) * kx, -(p[1] - 37.79775) * k]), xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), b = [min(...xs), min(...zs), max(...xs), max(...zs)];
    if (b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3]) continue;
    for (let i = floor(b[0] / C); i <= floor(b[2] / C); i += 1) for (let j = floor(b[1] / C); j <= floor(b[3] / C); j += 1) { const c = i * 1048576 + j; if (!cells.has(c)) cells.set(c, []); cells.get(c).push([String(w.osm_id), ring]); } }
  return (x, z) => (cells.get(floor(x / C) * 1048576 + floor(z / C)) || []).find(([, r]) => { let q = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) q = !q; return q; })?.[0] || false;
}
const FLAT = /^(?!.*(fence|_post|_rail|gate_frame|sign|tree(?!_pit)|foliage|building|house|storefront|furniture))(terrain|tile|perimeter|park|yard|front_walk|service_yard|inferred:|plaza|walk|road|kerb|curb|parking|driveway|court|neutral_ground|median|island|beach|sand|tree_pit|public_stairs|footprint|waterworks:gutter|gutter|hero:lawn|lawn)/;
//: What a colour's full 1 is written as in an accessor.
const data = (doc, i) => { const a = doc.accessors[i]; return a.componentType === 5126 ? 1 : a.componentType === 5123 ? 65535 : 255; };
export function mendTile(file, { mouths = [], holes = [], inHouse = () => false, floors = null, only = null, leave = [], doors = [], ways = [], beside = [], box = null } = {}) {
  const { doc } = file, does = (k) => (!only || only.has(k)) && !leave.includes(k), stats = {}, parts = [];
  for (const node of doc.nodes) if (node.mesh !== undefined) for (const part of doc.meshes[node.mesh].primitives) { if (part.indices === undefined) continue; const surface = String(node.extras?.surface || ""), key = String(node.extras?.material_key || ""); if (FLAT.test(surface) || /^(fence:|park:(garden|playground)_fence|structure:cabinet)/.test(surface)) parts.push({ surface, key, node, part, soup: soupOf(file, part), was: 0 }); }
  for (const p of parts) p.was = p.soup.T.length;
  const plain = (p) => p.surface.split("|")[0], touched = new Set(), index = () => { const g = new Ground(); for (const p of parts) if (FLAT.test(p.surface)) g.add(plain(p), p.soup); return g; };
  let ground = index();
  if (does("mouths") && mouths.length) {
    stats.let_down = 0;
    const road = (s) => /^(terrain|tile|road|perimeter)/.test(s), g = (x, z, y) => { const t = ground.top(x, z, y - 0.6, y + 0.1, road); return t ? t[0] - (/^road/.test(t[1]) ? 0.06 : 0) : null; };
    // (Not on a street that climbs more than one in ten along the kerb: level across and level through, the walk crumpled there.)
    const all = mouths.length; mouths = mouths.filter((m) => { const at = (u) => ground.top(m.x - m.oz * u - m.ox * 0.7, m.z + m.ox * u - m.oz * 0.7, -1e3, 1e3, (s) => /^(road|terrain|tile|perimeter)/.test(s))?.[0], a = at(-m.w / 2 - 0.9), b = at(m.w / 2 + 0.9); return a === undefined || b === undefined || abs(a - b) <= RULES.steep * (m.w + 1.8); });
    stats.mouths = mouths.length; if (all > mouths.length) stats.too_steep = all - mouths.length;
    const other = (s) => !/^(walk|kerb|plaza|tactile|tree|terrain|perimeter|tile)/.test(s), laid = (x, z, y) => { let h = null; for (const [a, b] of [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) { const t = ground.top(x + a, z + b, y - 0.6, y - 1e-3, other); const y1 = t && t[0] + RULES.laid_m + (/^parking_/.test(t[1]) ? RULES.lot_lift_m : 0); if (t && (h === null || y1 > h)) h = y1; } return h; };
    const street = (q) => /^(road|marking|crossing)/.test(q), soil = (q) => /^(terrain|tile|perimeter)/.test(q), topAt = (x, z) => ground.top(x, z, -1e3, 1e3);
    mouths = mouths.map((m) => { const y = topAt(m.x, m.z)?.[0]; return y === undefined ? m : { ...m, ...rampOf(m, topAt, (x, z) => ground.top(x, z, y - 0.8, y + 0.4, street)?.[0] ?? null, (x, z) => ground.top(x, z, y - 0.8, y + 0.4, soil)?.[0] ?? null, (x, z) => laid(x, z, y + 0.05)) }; });
    for (const p of parts) if (/^(walk|walk_narrow|walk_underlay|walk_fill_underlay|kerb)$/.test(plain(p))) { const n = letDown(p.soup, mouths, g, /underlay/.test(p.surface) ? 0.03 : 0, laid); if (n) { stats.let_down += n; touched.add(p); } }
    for (const p of parts) if (/^tactile_warning/.test(p.surface)) { const n = p.soup.T.length; p.soup.T = p.soup.T.filter((t) => { const v = t.map((i) => place(p.soup, i)); return !mouths.some((m) => mouthShare(m, (v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3) > 0); }); if (p.soup.T.length < n) { stats.pads = (stats.pads || 0) + n - p.soup.T.length; touched.add(p); } }
    ground = index();
  }
  if (does("lots")) {
    const lots = parts.filter((p) => plain(p) === "parking_lot"), lot = new Ground(1); for (const p of lots) lot.add("lot", p.soup); const sides = lots.flatMap((p) => sidesOf(p.soup)), spared = (x, z) => mouths.some((m) => mouthShare(m, x, z) > 0); stats.lots_m2 = 0;
    if (lots.length) { for (const p of parts) if (/^walk(_narrow|_underlay|_fill_underlay)?$/.test(plain(p))) { const a = offLots(p.soup, lot, sides, ground, spared); if (a > 0) { stats.lots_m2 += a; touched.add(p); } } if (stats.lots_m2) ground = index(); }
  }
  if (does("lawns")) { stats.lawns_m2 = 0; for (const p of parts) if (plain(p) === "walk") { const a = outOfLawns(p.soup, ground); if (a > 0) { stats.lawns_m2 += a; touched.add(p); } } }
  if (does("paving")) {
    const all = backEdges(parts.filter((p) => plain(p) === "walk").map((p) => p.soup), ground), edges = !does("raise") ? [] : gentle(parts.filter((p) => PAVED.test(plain(p))).map((p) => p.soup), all, ground, { inHouse, extra: RULES.lift_m }), long = (l) => l.reduce((m, e) => m + hypot(e.b[0] - e.a[0], e.b[2] - e.a[2]), 0); stats.edge_steep_m = long(all) - long(edges); const walls = []; stats.paving_m2 = 0; stats.edge_m = edges.reduce((m, e) => m + hypot(e.b[0] - e.a[0], e.b[2] - e.a[2]), 0);
    // (The walk's own white and roughness: a plaza's and a service way's were a shade yellower and duller, module 18.)
    for (const p of parts) if (/^(plaza|neutral_ground|inferred:service)$/.test(plain(p))) { const c = p.soup.names.indexOf("COLOR_0"), m = doc.materials[p.part.material]; if (c < 0) continue;
      const at = p.soup.starts[c], full = data(doc, p.part.attributes.COLOR_0); let n = 0; p.soup.V = p.soup.V.map((r) => { if (r[at] === full && r[at + 1] === full && r[at + 2] === full) return r; const q = r.slice(); q[at] = q[at + 1] = q[at + 2] = full; n += 1; return q; });
      if (n) { stats.whitened = (stats.whitened || 0) + n; touched.add(p); if (m?.pbrMetallicRoughness) m.pbrMetallicRoughness.roughnessFactor = 0.94; } }
    for (const p of parts) if (PAVED.test(plain(p))) { const s = raise(p.soup, edges, ground, { inHouse, extra: RULES.lift_m, walls }); if (s.triangles) { stats.paving_m2 += s.m2; touched.add(p); } }
    ground = index(); stats.walls = 0; for (const [soup, sides] of walls) stats.walls += wallsDown(soup, sides, ground);
  }
  if (does("rooms") && floors) {
    stats.rooms_m2 = 0; for (const p of parts) if (FLAT.test(p.surface) && !/stairs/.test(p.surface)) { const m2 = outOfRooms(p.soup, floors, inHouse); if (m2 > 0) { stats.rooms_m2 += m2; (stats.over_floors ||= {})[plain(p)] = +((stats.over_floors?.[plain(p)] || 0) + m2).toFixed(2); touched.add(p); } }
    if (stats.rooms_m2) ground = index();
  }
  if (does("fences")) {
    // A playground's fence of strips is net like the others, with their posts and bars; the openings in it stay.
    const play = parts.filter((p) => p.surface === "park:playground_fence" && p.soup.T.length), make = parts.filter((p) => /^fence:chainlink(\||$)/.test(p.surface) && !/round/.test(p.key) && panelsOf(p.soup).panels.length).sort((a, b) => /property/.test(b.surface) - /property/.test(a.surface))[0];
    if (play.length && !make) stats.playgrounds_left = play.length;
    if (play.length && make) { stats.playgrounds_m = play.reduce((m, p) => { touched.add(p); return m + asNet(p.soup, make.soup); }, 0); touched.add(make); for (const p of parts) if (p.surface === "park:playground_fence_post") { p.soup.T = []; touched.add(p); } }
    for (const p of parts) if (/^fence:(board|board_tall|picket)$/.test(plain(p)) && p.soup.T.length) { const [n, left] = standOn(p.soup, ground); if (n) { stats.stood = (stats.stood || 0) + n; touched.add(p); } if (left) stats.high_up = (stats.high_up || 0) + left; }
    const nets = parts.filter((p) => isNet(p.surface, p.key)); Object.assign(stats, { feet: 0, rails: 0, posts: 0, closed: 0 });
    // (A hole somebody walks through is no hole: a house's door, a garden's gate or a court's gate behind it. The list of holes comes from a page that
    // had not hung its doors yet: 13 of 732 were closed in front of one, 31 December.)
    const through = [...ways, ...courtGatesIn(parts.filter((p) => /^fence:court/.test(p.surface)).flatMap((p) => p.soup.T.map((t) => t.flatMap((i) => place(p.soup, i))))).map((g) => gateWay(g.a, g.b))], asked = holes.length;
    holes = holes.filter((h) => !through.some((w) => standsInWay(h.a, h.b, w))); if (holes.length < asked) stats.ways_kept = asked - holes.length;
    const runs = [];
    for (const p of nets) {
      if (!p.soup.T.length) continue;
      const mine = panelsOf(p.soup);
      for (const e of mine.ends) { const g = ground.top(e.x, e.z, e.low - 1.5, e.high - 0.3); e.ground = g ? g[0] : e.low; }
      if (!/^fence:court/.test(p.surface)) runs.push(...runsOf(mine.panels));
      const n = footDown(p.soup, ground); if (n) { stats.feet += n; touched.add(p); }
    }
    // (A net's own posts and bars go: they were straight over a bent net, or there were none.)
    const old = parts.filter((p) => /^fence:chainlink_(post|rail)/.test(p.surface)), garden = parts.filter((p) => /^park:garden_fence_post/.test(p.surface)); let like = old[0] || garden[0] || parts.find((p) => /^fence:.*(_post|gate_frame)/.test(p.surface) || (/^fence:court/.test(p.surface) && /round/.test(p.key)));
    if (runs.length && !like) parts.push(like = metalPart(file, nets.find((p) => p.soup.T.length)));
    if (runs.length) {
      const soup = like.soup, white = soup.V.length ? soup.V[0].slice() : Array(soup.sizes.reduce((a, b) => a + b, 0)).fill(0); soup.fresh = white;
      for (const p of old) { p.soup.T = []; touched.add(p); }
      for (const h of holes.filter((h) => h.net)) { const p = nets.filter((q) => q.soup.T.length && /^fence:chainlink/.test(q.surface)).sort((a, b) => gapFrom(a, h) - gapFrom(b, h))[0]; if (!p || gapFrom(p, h) > (h.sure ? 6 : RULES.end_m)) { stats.not_found = (stats.not_found || 0) + 1; continue; } const line = closeHole(p.soup, h, ground); touched.add(p); stats.closed += 1;
        for (const [q, r] of straightPieces(line.map((e) => [e.x, e.high, e.z]))) bar(soup, q, r, NET.rail_d); for (const [x, z] of gapPosts(h.a, h.b)) { const e = line.reduce((u, v) => (hypot(v.x - x, v.z - z) < hypot(u.x - x, u.z - z) ? v : u)); bar(soup, [x, e.low, z], [x, e.high + NET.post_over_m, z], NET.post_d, 8); stats.posts += 1; } }
      hang(soup, runs, stats); touched.add(like);
    }
    // (A board fence's, a wall's: a panel of the fence it is a hole in.)
    const solid = parts.filter((p) => /^fence:(board|board_tall|picket|wall)$/.test(plain(p)) && p.soup.T.length);
    for (const h of holes.filter((h) => !h.net)) { const p = solid.map((q) => [gapFrom(q, h), q]).sort((a, b) => a[0] - b[0])[0]; if (!p || p[0] > (h.sure ? 6 : RULES.end_m)) { stats.not_found = (stats.not_found || 0) + 1; continue; } closeHole(p[1].soup, h, ground); touched.add(p[1]); stats.closed += 1; }
  }
  if (does("cabinets")) for (const p of parts) if (p.surface === "structure:cabinet") { const l = lowCabinets(p.soup); if (l.length) { (stats.cabinets ||= []).push(...l); touched.add(p); } }
  if (does("climb") && parts.some((p) => plain(p) === "parking_lot")) {
    const lot = new Ground(); for (const p of parts) if (plain(p) === "parking_lot") lot.add("lot", p.soup); const walls = []; for (const node of doc.nodes) if (node.mesh !== undefined && /^(building|hero|house_shell|inferred_storefront)/.test(node.extras?.surface || "")) for (const part of doc.meshes[node.mesh].primitives) if (part.indices !== undefined) walls.push(soupOf(file, part));
    // (A house and a car park go on over a square's line: with the neighbours' walls and sheets both sides come to one height there.)
    for (const f of beside) for (const node of f.doc.nodes) if (node.mesh !== undefined) for (const part of f.doc.meshes[node.mesh].primitives) { const q = String(node.extras?.surface || "").split(/[@|]/)[0]; if (part.indices === undefined) continue; if (q === "parking_lot") lot.add("lot", soupOf(f, part)); else if (/^(building|hero|house_shell|inferred_storefront)/.test(q)) walls.push(soupOf(f, part)); }
    const lines = wallLines(walls), down = climbOf(lot, lines, doors), low = [wallStrips(lot, lines, down)]; stats.climbed = 0; stats.climbed_most_m = 0;
    for (const p of parts) if (/^parking_(lot|bays|wheel_stop)(:geometry)?$/.test(plain(p))) { const o = p.soup.at, q = p.soup.names.indexOf("NORMAL"), w = p.soup.starts[q], used = new Set(p.soup.T.flat()), sunk = new Set(); let n = 0; for (const i of used) { const r = p.soup.V[i], y = lot.top(r[o], r[o + 2], r[o + 1] - (plain(p) === "parking_lot" ? 0.4 : 1), r[o + 1] + (plain(p) === "parking_lot" ? 0.1 : 0.5))?.[0]; if (y === undefined) continue; const d = down(r[o], r[o + 2], y); if (d > -1e-3) continue; r[o + 1] += d; n += 1; sunk.add(i); stats.climbed_most_m = max(stats.climbed_most_m, -d); if (q >= 0 && r[w + 1] > 0.5) { r[w] = 0; r[w + 1] = 1; r[w + 2] = 0; } } if (n) { stats.climbed += n; touched.add(p); if (plain(p) === "parking_lot") low.push({ ...p.soup, T: p.soup.T.filter((t) => t.some((i) => sunk.has(i))) }); } }
    // (The bare ground went up the wall as well, and stands far over the asphalt now.)
    for (const p of parts) if (SOFT.test(plain(p)) && p.soup.T.length && low[0].T.length && cutUnder(p.soup, low, RULES.climb_most_m + 0.5, (x, z) => lot.top(x, z, -1e3, 1e3) !== null) > 1e-4) touched.add(p);
    // (A plaza drawn under the house stood a finger out of its wall, or lay hidden under the asphalt and would be on top now.)
    for (const p of parts) if (plain(p) === "plaza" && p.soup.T.length && low[0].T.length && cutUnder(p.soup, low, RULES.climb_most_m + 0.5, (x, z) => lot.top(x, z, -1e3, 1e3) !== null) > 1e-4) touched.add(p);
  }
  if (does("under")) { const laid = parts.filter((p) => LAID.test(plain(p)) && p.soup.T.length).map((p) => p.soup); stats.under_m2 = {}; for (const p of parts) if (SOFT.test(plain(p)) && p.soup.T.length) { const a = cutUnder(p.soup, laid); if (a > 1e-4) { stats.under_m2[plain(p)] = +((stats.under_m2[plain(p)] || 0) + a).toFixed(1); touched.add(p); } } }
  if (does("gaps")) { const walks = parts.filter((p) => plain(p) === "walk" && p.soup.T.length); if (walks.length) { const g = closeGaps(walks.map((p) => p.soup), box); if (g.joints || g.closed_m) { stats.gaps = g; for (const p of walks) touched.add(p); } } }
  const surfaces = {};
  // (A face with no area, left where two cuts met: a cleaning step in the import would count it as a fault.)
  for (const p of touched) p.soup.T = p.soup.T.filter((t) => { const [a, b, c] = t.map((i) => place(p.soup, i)), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) > 2e-9; });
  for (const p of touched) { surfaces[p.surface] = (surfaces[p.surface] || 0) + p.soup.T.length - p.was; if (p.soup.T.length) store(file, p.part, p.soup); else { doc.meshes[p.node.mesh].primitives = doc.meshes[p.node.mesh].primitives.filter((q) => q !== p.part); } }
  for (const node of doc.nodes) if (node.mesh !== undefined && !doc.meshes[node.mesh].primitives.length) { delete node.mesh; }
  return { stats, surfaces };
}
const gapFrom = (p, h) => { let best = Infinity; for (let i = 0; i < p.soup.V.length; i += 1) { const r = p.soup.V[i], o = p.soup.at; best = min(best, hypot(r[o] - h.a[0], r[o + 2] - h.a[1]), hypot(r[o] - h.b[0], r[o + 2] - h.b[1])); } return best; };

//: { house: its floor (m) } of a square's doors file.
export const floorsOf = (doors) => Object.fromEntries(Object.entries(JSON.parse(readFileSync(doors)).rooms).map(([id, r]) => [id, Number(r.floor)]));
function main() {
  const args = process.argv.slice(2), option = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
  const name = option("--name"), mouthsFile = option("--mouths"), holesFile = option("--holes"), floorsFile = option("--floors"), houses = option("--houses") || new URL("../../docs/sf-corridor-3d.json", import.meta.url).pathname.replaceAll("%20", " "), only = option("--only"), beside = (option("--beside") || "").split(",").filter(Boolean), leaves = (option("--leave") || "").split(",").map((l) => l.split("@")), [from, to, ...wanted] = args;
  if (!to || !name) throw new Error("ground_mend.mjs <export> <out dir> --name <patch name>");
  const manifest = JSON.parse(readFileSync(`${from}/manifest.json`)), all = mouthsFile ? JSON.parse(readFileSync(mouthsFile)).mouths : [], gaps = holesFile ? JSON.parse(readFileSync(holesFile)).holes : [];
  const reach = floorsFile ? JSON.parse(readFileSync(floorsFile)).floors : [];
  mkdirSync(`${to}/tiles`, { recursive: true });
  if (from !== to) for (const d of readdirSync(from)) if (!["tiles", "manifest.json"].includes(d) && !d.startsWith(".")) cpSync(`${from}/${d}`, `${to}/${d}`, { recursive: true, mode: constants.COPYFILE_FICLONE });
  manifest.tiles = manifest.tiles.filter((t) => !wanted.length || wanted.includes(`${t.ix}:${t.iz}`));
  for (const tile of manifest.tiles) {
    const box = [tile.x0 - 20, tile.z0 - 20, tile.x1 + 20, tile.z1 + 20], here = (x, z) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3], own = (x, z) => x >= tile.x0 && x < tile.x1 && z >= tile.z0 && z < tile.z1, file = readTile(`${from}/${tile.file}`);
    const roomsFile = `${from}/rooms/tile_${tile.ix}_${tile.iz}.glb`, doors = `${from}/doors/tile_${tile.ix}_${tile.iz}.json`, built = existsSync(roomsFile) && existsSync(doors) ? floorsOf(doors) : {}, inHouse = housesFrom(houses, box);
    const field = (!only || /under/.test(only)) && tile.grass?.file && existsSync(`${from}/${tile.grass.file}`) ? readFileSync(`${from}/${tile.grass.file}`) : null, was = field && lawnsOf(file);
    const { stats, surfaces } = mendTile(file, { box: [tile.x0, tile.z0, tile.x1, tile.z1], beside: beside.filter((f) => !f.endsWith(`/${tile.file}`)).map(readTile), ways: readdirSync(existsSync(`${from}/doors`) ? `${from}/doors` : from).filter((f) => /^tile_.*\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(`${from}/doors/${f}`)).doors).map((d) => (d.kind === "gate" ? gateWay(...[-1, 1].map((q) => [d.at[0] - d.into[1] * q * d.width / 2, d.at[2] + d.into[0] * q * d.width / 2])) : doorWay(d))), doors: [doors, ...beside.map((f) => f.replace("/tiles/", "/doors/").replace(/\.glb$/, ".json"))].filter((f) => existsSync(f)).flatMap((f) => JSON.parse(readFileSync(f)).doors.map((d) => [d.at[0], d.at[2]])), leave: leaves.filter(([, at]) => at === `${tile.ix}:${tile.iz}`).map(([k]) => k), floors: roomFloors(Object.keys(built).length ? readTile(roomsFile) : null, built, inHouse, reach.filter((t) => t.some((q) => q[0] > tile.x0 - 5 && q[0] < tile.x1 + 5 && q[2] > tile.z0 - 5 && q[2] < tile.z1 + 5))), mouths: all.filter((m) => here(m.x, m.z)), holes: gaps.filter((h) => own((h.a[0] + h.b[0]) / 2, (h.a[1] + h.b[1]) / 2)), inHouse, only: only ? new Set(only.split(",")) : null });
    for (const [s, n] of Object.entries(surfaces)) { tile.surfaces[s] = (tile.surfaces[s] || 0) + n; if (!tile.surfaces[s]) delete tile.surfaces[s]; tile.triangles += n; }
    Object.assign(tile, writeTile(file, `${to}/${tile.file}`), { patch: name });
    if (field) { const left = sodsLeft(field, was, lawnsOf(file)); stats.sods_taken = (field.length - left.length) / 16; mkdirSync(dirname(`${to}/${tile.grass.file}`), { recursive: true }); writeFileSync(`${to}/${tile.grass.file}`, left); tile.grass = { ...tile.grass, count: left.length / 16, sha256: createHash("sha256").update(left).digest("hex") }; }
    // (What stands in a way out and cannot be moved here: the trees and lamps are the export's own files.)
    const more = `${from}/extras/tile_${tile.ix}_${tile.iz}.json`, stands = existsSync(more) ? JSON.parse(readFileSync(more)) : {};
    const inWay = (list) => (list || []).filter((q) => all.some((m) => mouthShare({ ...m, flare: 0.3 }, q[0] ?? q.x, q[2] ?? q.z) > 0)).map((q) => [Math.round(q[0] ?? q.x), Math.round(q[2] ?? q.z)]);
    const blocked = { trees: inWay(stands.trees), lamps: inWay(stands.lamps) }; if (blocked.trees.length + blocked.lamps.length) stats.in_the_way = blocked;
    console.log(`${tile.ix}:${tile.iz}`, JSON.stringify(stats));
  }
  writeFileSync(`${to}/manifest.json`, JSON.stringify({ ...manifest, mended: MENDED }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
