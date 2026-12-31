// How a street's ground is shaped: a crown down its middle, a gutter line along each kerb, a walk that falls to the
// kerb, and a corner that rises to the middle of the crossing (docs/199).
//
// The surveyed ground is a grid of 2 m cells to the nearest few centimetres. Laid straight onto it a street has the
// survey's own ripple, the kerb's step is smeared over two cells, and its crown, eight centimetres in the middle of
// eleven metres, is lost in both. So each street is read along three lines, its middle and one line at each kerb, and
// each line is drawn through its readings as a mason's string would hang: smooth, no reading far off it. The cross
// section between them is what streets are built to: a parabola from gutter to gutter, and a walk rising two in a
// hundred to the houses. Where streets cross, their middles meet at one height and their gutters at each kerb corner.
//
// Pure: metres on the page (x east, z south), heights in metres. The page (module 01) gives the streets and the ground.

export const GRADES = {
  station_m: 2,        // a street's readings are this far apart
  turn_deg: 25,        // one street goes on in another that turns less than this
  tangent_m: 6,        // the way a street runs is taken over this far either side
  gutter_in_m: 0.9,    // a kerb's line is read this far inside the road,
  gutter_in2_m: 1.3,   // ... this far,
  walk_in_m: 1.4,      // ... and this far onto the walk, the middle one of the three taken
  walk_up_m: 0.05,     // how much higher the grid has the walk there than the gutter (measured: docs/199)
  stiff: 4,            // the smoothing: half of a ripple 17 m long is kept, a longer one's nearly all (a hill's break at its corner is one)
  crown_stiff: 600,    // ... of the crown's height
  spike_m: 0.05,       // a reading this far off what stands either side of it counts half as much as one that is not,
  scale_m: 0.3,        // ... and so does one this far off its line
  passes: 3,
  crown: [0.012, 0.035], crown_most_m: 0.2, crown_node: 0.006, node_m: 14,   // the crown's height over the half width, at least and most (and never over this), and least at a corner
  rise: 0.02,          // the walk's rise to the building line
  walk_m: 3,           // a walk whose width is not known
  bench_m: 3.4,        // a wall this near behind the walk: the walk's grade goes on to its foot, and the step is the house's own
  ease_m: 4,           // behind the walk the ground goes back to what it was in this far
  open_m: 10,          // ... and where a street ends in the open, or in a bridge or a tunnel's cut, in this far
  pin: 60,             // how hard a corner holds the lines that meet at it
  corner_m: 45,        // the kerb corner of two streets that meet at a sharp angle is no corner further off than this
  own_m: [0.25, 0.6],  // ground this far off its street's line (a deck, a portal, a wall) is left as surveyed
  apart_m: 0.6,        // streets whose middles are further apart in height where the map joins them do not meet
  guess: 0.001,        // where a kerb's line has no reading (another street lies there) it keeps its height to the middle, held this hard
  far_m: [0.6, 2.4],   // ground this far off what the streets say of it lies on another level (a street below, a terrace): left as surveyed
  tight: 0.8,          // bends whose centre lies nearer than the street's own width over this, one after another: left as surveyed
  bend: 0.35,          // inside a bend, a street says less from this share of the way to the bend's centre on, and nothing at it
  near: 0.05,          // of two streets' ground the nearer middle's counts more: 1 / (near + (off / reach)^2)
  court_m: 2,          // from this far off a hard court on, behind the walk, the street's shape gives way to the court's level
  tile_m: 32, tile_unit: 0.0005,
};

const median = (v) => { const a = v.filter(Number.isFinite).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => { const q = clamp(t, 0, 1); return q * q * (3 - 2 * q); };

/**
 * A line through readings a step apart (NaN: none), no stiffer than it has to be: the least sum of its misses squared
 * and ``stiff`` times its bends squared. A reading that stands off the ones on both sides of it is counted less, but not one
 * at a break in the grade, which is in line with one side. ``pins``: [{ s, y, w }],
 * heights it is held to at s (in steps). Null with fewer than two readings.
 */
export function drawLine(readings, stiff, { weights = null, pins = [], passes = GRADES.passes, scale = GRADES.scale_m } = {}) {
  const n = readings.length, w = new Float64Array(n);
  let known = 0;
  const v = (i) => (i >= 0 && i < n ? readings[i] : NaN), least = (...e) => { let m = Infinity; for (const x of e) if (Math.abs(x) < m) m = Math.abs(x); return m; };
  for (let i = 0; i < n; i += 1) if (Number.isFinite(readings[i])) {
    const e = least(v(i) - 2 * v(i - 1) + v(i - 2), v(i) - 2 * v(i + 1) + v(i + 2), v(i) - (v(i - 1) + v(i + 1)) / 2);
    w[i] = (weights ? weights[i] : 1) / (1 + (e < Infinity ? e / GRADES.spike_m : 0) ** 2);
    if (w[i] > 0) known += 1;
  }
  if (known + pins.length < 2) return null;
  let line = null;
  for (let pass = 0; pass < passes; pass += 1) {
    const a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), y = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      let k = w[i];
      if (k > 0) { if (line) { const e = (readings[i] - line[i]) / scale; k /= 1 + e * e; } y[i] = k * readings[i]; }
      a[i] = k + 1e-9;
    }
    for (const p of pins) {
      const i = clamp(Math.floor(p.s), 0, Math.max(0, n - 2)), t = clamp(p.s - i, 0, 1), u = 1 - t;
      a[i] += p.w * u * u; y[i] += p.w * u * p.y;
      if (i + 1 < n) { a[i + 1] += p.w * t * t; b[i] += p.w * u * t; y[i + 1] += p.w * t * p.y; }
    }
    for (let i = 0; i + 2 < n; i += 1) { a[i] += stiff; a[i + 1] += 4 * stiff; a[i + 2] += stiff; b[i] -= 2 * stiff; b[i + 1] -= 2 * stiff; c[i] += stiff; }
    // (L D L', two off the diagonal.)
    const l1 = new Float64Array(n), l2 = new Float64Array(n), d = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      d[i] = a[i] - (i > 0 ? l1[i - 1] ** 2 * d[i - 1] : 0) - (i > 1 ? l2[i - 2] ** 2 * d[i - 2] : 0);
      l1[i] = (b[i] - (i > 0 ? l1[i - 1] * l2[i - 1] * d[i - 1] : 0)) / d[i];
      l2[i] = c[i] / d[i];
      y[i] -= (i > 0 ? l1[i - 1] * y[i - 1] : 0) + (i > 1 ? l2[i - 2] * y[i - 2] : 0);
    }
    for (let i = n - 1; i >= 0; i -= 1) y[i] = y[i] / d[i] - (i + 1 < n ? l1[i] * y[i + 1] : 0) - (i + 2 < n ? l2[i] * y[i + 2] : 0);
    line = y;
  }
  return line;
}
//: A line's height at ``s`` steps along it; straight on past its ends.
const along = (v, s) => { const n = v.length, i = clamp(Math.floor(s), 0, n - 2), t = s - i; return v[i] + (v[i + 1] - v[i]) * t; };

//: ``readings`` with what is missing filled in by the line beside it (``by``): as far off that as the readings before and after.
function keepTo(readings, by) {
  const n = readings.length, out = Float64Array.from(readings);
  let last = -1;
  for (let i = 0; i <= n; i += 1) {
    if (i < n && !Number.isFinite(readings[i])) continue;
    const a = last < 0 ? null : readings[last] - by[last], b = i < n ? readings[i] - by[i] : null;
    if (a !== null || b !== null) for (let k = last + 1; k < i; k += 1) out[k] = by[k] + (a === null ? b : b === null ? a : a + (b - a) * (k - last) / (i - last));
    last = i;
  }
  return out;
}

//: Ways joined end to end into whole streets: [{ points, half: [], walk: [], name, ends: [key, key] }], half and walk by point.
export function joinStreets(streets, K = GRADES) {
  const key = (p) => `${Math.round(p[0] * 5)},${Math.round(p[1] * 5)}`, live = new Map(), ends = new Map();
  streets.forEach((s, i) => {
    const points = s.points.filter((p, k) => !k || Math.hypot(p[0] - s.points[k - 1][0], p[1] - s.points[k - 1][1]) > 0.05);
    if (points.length < 2) return;
    live.set(i, { points, half: points.map(() => s.half), walk: points.map(() => s.walk || K.walk_m), name: s.name || "" });
    for (const [end, p] of [[0, points[0]], [1, points[points.length - 1]]]) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push({ i, end }); }
  });
  // At each place the ends that go on in one another, the straightest first, a street's own name before another's.
  const out = ({ i, end }) => { const P = live.get(i).points, [a, b] = end ? [P[P.length - 1], P[P.length - 2]] : [P[0], P[1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const next = new Map(), id = (e) => e.i * 2 + e.end;
  for (const here of ends.values()) {
    const pairs = [];
    for (let a = 0; a < here.length; a += 1) for (let b = a + 1; b < here.length; b += 1) {
      if (here[a].i === here[b].i) continue;
      const u = out(here[a]), v = out(here[b]), turn = Math.acos(clamp(-(u[0] * v[0] + u[1] * v[1]), -1, 1)) * 180 / Math.PI;
      if (turn <= K.turn_deg) pairs.push([turn + (live.get(here[a].i).name === live.get(here[b].i).name ? 0 : 100), here[a], here[b]]);
    }
    pairs.sort((p, q) => p[0] - q[0]);
    for (const [, a, b] of pairs) if (!next.has(id(a)) && !next.has(id(b))) { next.set(id(a), b); next.set(id(b), a); }
  }
  const done = new Set(), chains = [];
  for (const start of live.keys()) {
    if (done.has(start)) continue;
    // Back to where the street begins (or round, if it is a ring), then on to its end.
    let at = { i: start, end: 0 };
    for (let k = 0; k < live.size; k += 1) { const b = next.get(id(at)); if (!b || b.i === start) break; at = { i: b.i, end: 1 - b.end }; }
    const chain = { points: [], half: [], walk: [], name: live.get(at.i).name };
    while (at && !done.has(at.i)) {
      done.add(at.i);
      const s = live.get(at.i), turned = at.end === 1, order = s.points.map((_, k) => (turned ? s.points.length - 1 - k : k));
      for (const k of order) { if (chain.points.length && k === order[0]) continue; chain.points.push(s.points[k]); chain.half.push(s.half[k]); chain.walk.push(s.walk[k]); }
      at = next.get(id({ i: at.i, end: 1 - at.end }));
      if (at) at = { i: at.i, end: at.end };
    }
    chains.push(chain);
  }
  return { chains, key };
}

/**
 * The streets' ground. ``streets``: [{ points: [[x, z]], half, walk, name }]; ``heightAt(x, z)``: the surveyed ground (NaN: none).
 * ``wallAt(x, z)``: whether a building stands there (optional): the setback before one is graded with the walk.
 * Returns { chains, at(x, z) -> { g, q } | null, report }: g the ground's height, q how far it is the street's to say (0..1).
 */
export function layGrades(streets, heightAt, K = GRADES, wallAt = null, courtOff = null) {
  const { chains: joined, key } = joinStreets(streets, K), chains = [], places = new Map();
  for (const j of joined) {
    const D = [0];
    for (let i = 1; i < j.points.length; i += 1) D.push(D[i - 1] + Math.hypot(j.points[i][0] - j.points[i - 1][0], j.points[i][1] - j.points[i - 1][1]));
    const L = D[D.length - 1], n = Math.max(3, Math.round(L / K.station_m)) + 1, step = L / (n - 1);
    if (L < 4) continue;
    const c = { name: j.name, n, step, L, x: new Float64Array(n), z: new Float64Array(n), tx: new Float64Array(n), tz: new Float64Array(n), half: new Float64Array(n), walk: new Float64Array(n), ends: ["open", "open"], nodes: [] };
    for (let i = 0, k = 0; i < n; i += 1) {
      const s = Math.min(L, i * step);
      while (k + 2 < D.length && D[k + 1] < s) k += 1;
      const t = (s - D[k]) / (D[k + 1] - D[k]);
      c.x[i] = j.points[k][0] + (j.points[k + 1][0] - j.points[k][0]) * t; c.z[i] = j.points[k][1] + (j.points[k + 1][1] - j.points[k][1]) * t;
      c.half[i] = j.half[Math.min(k + 1, j.half.length - 1)]; c.walk[i] = j.walk[Math.min(k + 1, j.walk.length - 1)];
    }
    // The way it runs, and its widths, with no jump from one piece to the next.
    const far = Math.max(1, Math.round(K.tangent_m / step)), mean = (v) => Float64Array.from(v, (_, i) => { let s = 0, m = 0; for (let q = Math.max(0, i - 3); q <= Math.min(n - 1, i + 3); q += 1) { s += v[q]; m += 1; } return s / m; });
    for (let i = 0; i < n; i += 1) { const a = Math.max(0, i - far), b = Math.min(n - 1, i + far), l = Math.hypot(c.x[b] - c.x[a], c.z[b] - c.z[a]) || 1; c.tx[i] = (c.x[b] - c.x[a]) / l; c.tz[i] = (c.z[b] - c.z[a]) / l; }
    c.half = mean(c.half); c.walk = mean(c.walk);
    // How sharply it bends there (1 / m, + towards its left): inside a bend a place has more than one nearest place on the street.
    c.bend = Float64Array.from(c.tx, (_, i) => { const w = Math.min(3, i, n - 1 - i); if (!w) return 0; const ax = c.x[i] - c.x[i - w], az = c.z[i] - c.z[i - w], bx = c.x[i + w] - c.x[i], bz = c.z[i + w] - c.z[i]; return Math.atan2(ax * bz - az * bx, ax * bx + az * bz) / (w * step); });
    // How far behind the walk a wall stands, each side: nothing where there is none near. (The survey has the ground under a
    // house at the house's height, and its two metres smear that step out over the setback: a ramp that is not there.)
    c.bench = [1, -1].map((side) => {
      const found = new Float64Array(n);
      if (wallAt) for (let i = 0; i < n; i += 1) for (let d = 0; d <= K.bench_m; d += 0.4) { const o = side * (c.half[i] + c.walk[i] + d); if (wallAt(c.x[i] - c.tz[i] * o, c.z[i] + c.tx[i] * o)) { found[i] = d + 0.3; break; } }
      const wide = found.map((_, i) => Math.max(found[Math.max(0, i - 1)], found[i], found[Math.min(n - 1, i + 1)]));
      return wide.map((v, i) => (wide[Math.max(0, i - 1)] + 2 * v + wide[Math.min(n - 1, i + 1)]) / 4);
    });
    const k = chains.push(c) - 1;
    j.points.forEach((p, i) => { const q = key(p); if (!places.has(q)) places.set(q, []); places.get(q).push({ k, s: D[i] / step, end: i === 0 ? 0 : i === j.points.length - 1 ? 1 : -1 }); });
  }
  // Which stations come near each 16 m of ground.
  const CELL = 16, cells = new Map(), cellKey = (i, j) => (i + 32768) * 65536 + j + 32768;
  chains.forEach((c, k) => {
    for (let i = 0; i < c.n; i += 1) {
      const r = c.half[i] + c.walk[i] + Math.max(c.bench[0][i], c.bench[1][i]) + K.ease_m + c.step;
      for (let a = Math.floor((c.x[i] - r) / CELL); a <= Math.floor((c.x[i] + r) / CELL); a += 1) for (let b = Math.floor((c.z[i] - r) / CELL); b <= Math.floor((c.z[i] + r) / CELL); b += 1) {
        const q = cellKey(a, b), list = cells.get(q);
        if (!list) { cells.set(q, [[k, i, i]]); continue; }
        const last = list[list.length - 1];
        // (A street that comes back past the same place is there twice.)
        if (last[0] === k && i - last[2] < 12) last[2] = i; else list.push([k, i, i]);
      }
    }
  });
  //: Where (x, z) lies along a street and across it: between the lines square to it at two stations. [steps, metres off its middle].
  const place = [0, 0];
  const locate = (c, lo, hi, x, z) => {
    let k = lo, best = Infinity;
    for (let i = lo; i <= hi; i += 1) { const d = (x - c.x[i]) ** 2 + (z - c.z[i]) ** 2; if (d < best) { best = d; k = i; } }
    locateFrom(c, k, x, z);
  };
  const locateFrom = (c, k, x, z) => {
    const on = (i) => (x - c.x[i]) * c.tx[i] + (z - c.z[i]) * c.tz[i];
    let a = on(k);
    for (let t = 0; t < 6 && a < 0 && k > 0; t += 1) a = on(k -= 1);
    if (a < 0) { place[0] = k + a / c.step; place[1] = (z - c.z[k]) * c.tx[k] - (x - c.x[k]) * c.tz[k]; return; }
    let b = k + 1 < c.n ? on(k + 1) : 1;
    for (let t = 0; t < 6 && b >= 0 && k + 1 < c.n; t += 1) { k += 1; a = b; b = k + 1 < c.n ? on(k + 1) : 1; if (k + 1 >= c.n) break; }
    if (k + 1 >= c.n) { place[0] = k + a / c.step; place[1] = (z - c.z[k]) * c.tx[k] - (x - c.x[k]) * c.tz[k]; return; }
    const t = a / (a - b), px = c.x[k] + (c.x[k + 1] - c.x[k]) * t, pz = c.z[k] + (c.z[k + 1] - c.z[k]) * t, ux = c.tx[k] + (c.tx[k + 1] - c.tx[k]) * t, uz = c.tz[k] + (c.tz[k + 1] - c.tz[k]) * t;
    place[0] = k + t; place[1] = ((z - pz) * ux - (x - px) * uz) / Math.hypot(ux, uz);
  };
  const listAt = (x, z) => cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  const onOther = (own, x, z, slack) => { for (const [k, lo, hi] of listAt(x, z) || []) if (k !== own) { locate(chains[k], lo, hi, x, z); const c = chains[k], i = Math.round(place[0]); if (i >= -1 && i <= c.n && Math.abs(place[1]) < c.half[clamp(i, 0, c.n - 1)] + slack) return true; } return false; };
  // The readings: the middle, and at each kerb the middle one of three, all taken to the gutter's own place.
  const mid3 = (a, b, c) => { const v = [a, b, c].filter(Number.isFinite).sort((p, q) => p - q); return v.length === 3 ? v[1] : v.length ? v.reduce((p, q) => p + q, 0) / v.length : NaN; };
  chains.forEach((c, k) => {
    c.readC = new Float64Array(c.n); c.readG = [new Float64Array(c.n), new Float64Array(c.n)];
    for (let i = 0; i < c.n; i += 1) {
      const at = (o) => heightAt(c.x[i] - c.tz[i] * o, c.z[i] + c.tx[i] * o), h = c.half[i];
      c.readC[i] = at(0);
      for (const [q, side] of [[0, 1], [1, -1]]) {
        const o = Math.max(h * 0.6, h - K.gutter_in_m);
        c.readG[q][i] = onOther(k, c.x[i] - c.tz[i] * side * o, c.z[i] + c.tx[i] * side * o, 2.2) ? NaN : mid3(at(side * o), at(side * Math.max(h * 0.5, h - K.gutter_in2_m)), at(side * (h + Math.min(K.walk_in_m, c.walk[i] * 0.6))) - K.walk_up_m);
      }
    }
  });
  const lost = [];
  const fit = (c, pinsC = [], pinsG = [[], []]) => {
    c.C = drawLine(c.readC, K.stiff, { pins: pinsC });
    if (!c.C) return false;
    // (Where a kerb has no reading for a while, a line drawn on from the last ones would run off into the air or the ground: it
    // keeps to the middle what it had, and goes over to what it has again.)
    const full = c.readG.map((g) => keepTo(g, c.C)), sure = c.readG.map((g) => Float64Array.from(g, (y) => (Number.isFinite(y) ? 1 : K.guess)));
    const read = full.map((g, q) => drawLine(g, K.stiff, { weights: sure[q] }) || Float64Array.from(c.C, (y, i) => y - 0.014 * c.half[i]));
    // The crown: what the middle stands over the two kerbs' lines, drawn out from where they were read to the gutter.
    const r = Array.from(c.half, (h) => (Math.max(h * 0.6, h - K.gutter_in_m) / h) ** 2);
    const crown = drawLine(Array.from(c.C, (y, i) => (y - (read[0][i] + read[1][i]) / 2) / r[i]), K.crown_stiff, { passes: 1 });
    c.raw = Float64Array.from(crown);
    for (let i = 0; i < c.n; i += 1) {
      const d = Math.min(...c.nodes.map((q) => Math.abs(q.s - i) * c.step), Infinity), least = (K.crown_node + (K.crown[0] - K.crown_node) * ease(d / K.node_m)) * ease((c.half[i] - 1.5) / 2);
      crown[i] = clamp(crown[i], least * c.half[i], Math.min(K.crown_most_m, K.crown[1] * c.half[i]));
    }
    // Each gutter where the survey has it, the two of them moved together so that the crown is a street's.
    const level = [0, 1].map((q) => Float64Array.from(full[q], (y, i) => y - crown[i] * (1 - r[i])));
    const G = level.map((g, q) => drawLine(g, K.stiff, { pins: pinsG[q], weights: sure[q] }) || Float64Array.from(c.C, (y, i) => y - crown[i]));
    const off = drawLine(Array.from(c.C, (y, i) => y - crown[i] - (G[0][i] + G[1][i]) / 2), K.stiff, { passes: 1 });
    c.crown = Float64Array.from(c.C, (y, i) => y - (G[0][i] + G[1][i]) / 2 - off[i]);
    c.G = G.map((g) => Float64Array.from(g, (y, i) => y + off[i]));
    return true;
  };
  for (const [q, all] of places) {
    const here = all.filter((e, i) => all.findIndex((f) => f.k === e.k) === i);
    if (here.length < 2) places.delete(q); else { places.set(q, here); for (const e of here) chains[e.k].nodes.push(e); }
  }
  chains.forEach((c) => { c.ok = fit(c); if (!c.ok) lost.push(c.name); });
  // Where streets meet: one height in the middle, and one at each corner of their kerbs.
  const report = { nodes: 0, corners: 0, node_gap_m: [], corner_gap_m: [], apart: [] };
  chains.forEach((c) => { c.pinsC = []; c.pinsG = [[], []]; });
  for (const all of places.values()) {
    let here = all.filter((e) => chains[e.k].ok);
    if (here.length < 2) continue;
    const y = here.map((e) => along(chains[e.k].C, e.s)), m = y.reduce((a, b) => a + b, 0) / y.length, gap = Math.max(...y) - Math.min(...y);
    if (gap > K.apart_m) { report.apart.push([chains[here[0].k].name, chains[here[1].k].name, gap]); continue; }
    report.nodes += 1; report.node_gap_m.push(gap);
    here.forEach((e) => chains[e.k].pinsC.push({ s: e.s, y: m, w: K.pin }));
    const through = here.some((e) => e.end < 0), wide = Math.max(...here.map((e) => (e.end < 0 ? chains[e.k].half[clamp(Math.round(e.s), 0, chains[e.k].n - 1)] : 0)));
    for (const e of here) if (e.end >= 0) chains[e.k].ends[e.end] = through ? { tee: wide } : "cap";
    for (let a = 0; a < here.length; a += 1) for (let b = a + 1; b < here.length; b += 1) {
      const [A, B] = [chains[here[a].k], chains[here[b].k]], i = clamp(Math.round(here[a].s), 0, A.n - 1), j = clamp(Math.round(here[b].s), 0, B.n - 1);
      const u = [A.tx[i], A.tz[i]], v = [B.tx[j], B.tz[j]], det = u[0] * v[1] - u[1] * v[0];
      if (Math.abs(det) < 0.2) continue;
      for (const [p, sa] of [[0, 1], [1, -1]]) for (const [q, sb] of [[0, 1], [1, -1]]) {
        // node + u a + nA sa hA = node + v b + nB sb hB
        const dx = -v[1] * sb * B.half[j] + u[1] * sa * A.half[i], dz = v[0] * sb * B.half[j] - u[0] * sa * A.half[i];
        const s = (dx * v[1] - dz * v[0]) / det, t = (dx * u[1] - dz * u[0]) / det, ka = here[a].s + s / A.step, kb = here[b].s + t / B.step;
        if (Math.abs(s) > K.corner_m || Math.abs(t) > K.corner_m || ka < -1 || kb < -1 || ka > A.n || kb > B.n) continue;
        // (Read at the corner itself: a line drawn on over the crossing knows nothing of the bench the other street lies on.)
        const x = A.x[i] + u[0] * s - u[1] * sa * A.half[i], z = A.z[i] + u[1] * s + u[0] * sa * A.half[i], ix = A.x[i] - x, iz = A.z[i] - z, l = Math.hypot(ix, iz) || 1;
        const y = median([0.8, 1.6, 2.4].flatMap((d) => [-0.8, 0.8].map((o) => heightAt(x + (ix * d - iz * o) / l, z + (iz * d + ix * o) / l))));
        if (!Number.isFinite(y)) continue;
        report.corners += 1; report.corner_gap_m.push(Math.abs(y - along(A.G[p], ka)), Math.abs(y - along(B.G[q], kb)));
        A.pinsG[p].push({ s: ka, y, w: K.pin }); B.pinsG[q].push({ s: kb, y, w: K.pin });
      }
    }
  }
  chains.forEach((c) => { if (c.ok) fit(c, c.pinsC, c.pinsG); });
  // How far the lines ended up from what was read: what stands off a street is named, not hidden.
  report.off = [];
  chains.forEach((c) => {
    if (!c.ok) return;
    const miss = Array.from(c.readC, (y, i) => (Number.isFinite(y) ? Math.abs(y - c.C[i]) : 0));
    c.say = Float64Array.from(miss, (_, i) => { let s = 0, w = 0; for (let q = -3; q <= 3; q += 1) { const k = clamp(i + q, 0, c.n - 1), m = 4 - Math.abs(q); w += m; s += m * (1 - ease((Math.max(miss[k], miss[Math.max(0, k - 1)], miss[Math.min(c.n - 1, k + 1)]) - K.own_m[0]) / (K.own_m[1] - K.own_m[0]))); } return s / w; });
    // (A street that winds down a hill in bends tighter than itself, Lombard's, is no crown and two gutters.)
    const sharp = Array.from(c.bend, (b, i) => Math.abs(b) * (c.half[i] + c.walk[i]) > K.tight), many = Math.round(30 / c.step), held = new Float64Array(c.n).fill(1);
    for (let i = 0; i < c.n; i += 1) if (sharp[i]) { let turns = 0; for (let q = Math.max(1, i - many); q <= Math.min(c.n - 1, i + many); q += 1) if (sharp[q] && !sharp[q - 1]) turns += 1; if (turns > 1) for (let q = Math.max(0, i - 12); q <= Math.min(c.n - 1, i + 12); q += 1) held[q] = Math.min(held[q], ease((Math.abs(q - i) - 4) / 8)); }
    if (held.some((v) => v < 1)) { (report.winding ||= []).push(c.name); c.say = c.say.map((v, i) => v * held[i]); }
    for (let i = 0; i < c.n; i += 1) {
      const e = c.readC[i] - c.C[i];
      if (Number.isFinite(e) && Math.abs(e) > 0.12) { const last = report.off[report.off.length - 1]; if (last && last.name === c.name && Math.hypot(last.x - c.x[i], last.z - c.z[i]) < 12) { if (Math.abs(e) > Math.abs(last.off_m)) Object.assign(last, { x: c.x[i], z: c.z[i], off_m: e }); } else report.off.push({ name: c.name, x: c.x[i], z: c.z[i], off_m: e }); }
    }
  });
  report.lost = lost; report.streets = chains.length;
  const claimAt = (c, s) => {
    let q = 1;
    for (const [end, d] of [[c.ends[0], s * c.step], [c.ends[1], (c.n - 1 - s) * c.step]]) {
      if (end === "open") q *= ease(d / K.open_m);
      else if (end === "cap") { const i = d < c.L / 2 ? 0 : c.n - 1, back = c.half[i] + c.walk[i]; q *= ease((d + back + K.ease_m) / K.ease_m); }
      else q *= ease(d / end.tee);
    }
    return q;
  };
  const out = { g: 0, q: 0 };
  const at = (x, z) => {
    const list = listAt(x, z);
    if (!list) return null;
    let sum = 0, all = 0, left = 1;
    const there = heightAt(x, z);
    for (const [k, lo, hi] of list) {
      const c = chains[k];
      if (!c.ok) continue;
      // Each time the street comes by: one that turns back on itself has as many heights to say, and between two of them none
      // may take over from the other at a stroke.
      for (let m = lo, before = m > 0 ? (x - c.x[m - 1]) ** 2 + (z - c.z[m - 1]) ** 2 : Infinity, here = (x - c.x[m]) ** 2 + (z - c.z[m]) ** 2, after; m <= hi; m += 1, before = here, here = after) {
      after = m + 1 < c.n ? (x - c.x[m + 1]) ** 2 + (z - c.z[m + 1]) ** 2 : Infinity;
      if (here > before || here >= after) continue;
      locateFrom(c, m, x, z);
      const s = place[0], o = place[1], i = clamp(Math.floor(s), 0, c.n - 2), t = clamp(s - i, 0, 1), f = s - i;
      const h = c.half[i] + (c.half[i + 1] - c.half[i]) * t, bench = c.bench[o > 0 ? 0 : 1], back = h + c.walk[i] + (c.walk[i + 1] - c.walk[i]) * t + bench[i] + (bench[i + 1] - bench[i]) * t, off = Math.abs(o), reach = back + K.ease_m;
      if (off >= reach) continue;
      let q = (1 - ease((off - back) / K.ease_m)) * claimAt(c, s) * (c.say[i] + (c.say[i + 1] - c.say[i]) * t) * ease((1 - o * (c.bend[i] + (c.bend[i + 1] - c.bend[i]) * t)) / K.bend);
      if (!(q > 0)) continue;
      // (A hard court behind the walk is level: the street's shape ends at the walk there.)
      if (courtOff && off > h) { const from = h + c.walk[i] + (c.walk[i + 1] - c.walk[i]) * t, d = off > from ? courtOff(x, z) : Infinity; if (d < K.court_m) q *= 1 - (1 - ease(d / K.court_m)) * ease(off - from); }
      if (!(q > 0)) continue;
      const g0 = c.G[0][i] + (c.G[0][i + 1] - c.G[0][i]) * f, g1 = c.G[1][i] + (c.G[1][i + 1] - c.G[1][i]) * f, r = o / h;
      const y = off <= h ? (g0 + g1) / 2 + (g0 - g1) / 2 * r + (c.crown[i] + (c.crown[i + 1] - c.crown[i]) * t) * (1 - r * r) : (o > 0 ? g0 : g1) + K.rise * (off - h);
      // (Of two streets side by side on two levels each says only what is on its own.)
      // (Before a house near the walk the survey has the house's own height: there the walk's level is asked.)
      let ground = there; const shut = bench[i] + (bench[i + 1] - bench[i]) * t, edge = back - shut - 0.5;
      if (shut > 0.4 && off > edge) { const u = Math.sign(o) * edge, tx = c.tx[i], tz = c.tz[i], v = heightAt(c.x[i] + (c.x[i + 1] - c.x[i]) * t - tz * u, c.z[i] + (c.z[i + 1] - c.z[i]) * t + tx * u); if (Number.isFinite(v)) ground = v; }
      const mine = Number.isFinite(ground) ? q * (1 - ease((Math.abs(y - ground) - K.far_m[0]) / (K.far_m[1] - K.far_m[0]))) : q;
      if (!(mine > 0)) continue;
      const w = mine / (K.near + (off / reach) ** 2);
      sum += w * y; all += w; left *= 1 - mine;
      }
    }
    if (!all) return null;
    out.g = sum / all; out.q = 1 - left;
    return out;
  };
  return { chains, at, report, places };
}

//: Where walls stand, to the metre: wallAt for layGrades, from the buildings' rings [[x, z]...].
export function wallCells(rings) {
  const cells = new Set(), key = (x, z) => (Math.floor(x) + 32768) * 65536 + Math.floor(z) + 32768;
  for (const ring of rings) for (let i = 0; i < ring.length; i += 1) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    for (let k = 0; k <= n; k += 1) cells.add(key(ax + (bx - ax) * k / n, az + (bz - az) * k / n));
  }
  return (x, z) => cells.has(key(x, z));
}

/**
 * The same as tiles of 1 m, made as they are asked for: the page asks for the ground's height more than for anything else.
 * ``ground``: what layGrades gave. Returns { at(x, z, base) -> height, tiles, built_ms }.
 */
export function tiledGrades(ground, K = GRADES) {
  const N = K.tile_m, W = N + 1, tiles = new Map(), stats = { tiles: 0, empty: 0, built_ms: 0 }, now = () => (typeof performance === "undefined" ? 0 : performance.now());
  let lastKey = null, last = null;
  const build = (i, j) => {
    const from = now(), g = new Float64Array(W * W), q = new Uint8Array(W * W);
    let any = false, lo = Infinity, hi = -Infinity;
    for (let b = 0; b < W; b += 1) for (let a = 0; a < W; a += 1) {
      const p = ground.at(i * N + a, j * N + b), k = b * W + a;
      if (!p) { g[k] = NaN; continue; }
      any = true; g[k] = p.g; q[k] = Math.round(p.q * 255); lo = Math.min(lo, p.g); hi = Math.max(hi, p.g);
    }
    stats.built_ms += now() - from;
    if (!any) { stats.empty += 1; return null; }
    stats.tiles += 1;
    // (A tile at a cliff spans more than the unit times 65,534.)
    const y0 = (lo + hi) / 2, unit = Math.max(K.tile_unit, (hi - lo) / 2 / 32767), y = new Int16Array(W * W);
    // (Where no street says anything a height is wanted all the same, for the place between it and one that does.)
    for (let k = 0; k < W * W; k += 1) {
      let v = g[k];
      if (Number.isNaN(v)) { const c = k % W, r = (k - c) / W; let s = 0, n = 0; for (let dr = -1; dr <= 1; dr += 1) for (let dc = -1; dc <= 1; dc += 1) { const cc = c + dc, rr = r + dr; if (cc < 0 || rr < 0 || cc >= W || rr >= W) continue; const u = g[rr * W + cc]; if (!Number.isNaN(u)) { s += u; n += 1; } } v = n ? s / n : y0; }
      y[k] = clamp(Math.round((v - y0) / unit), -32767, 32767);
    }
    return { y0, unit, y, q };
  };
  const at = (x, z, base) => {
    const i = Math.floor(x / N), j = Math.floor(z / N), key = (i + 32768) * 65536 + j + 32768;
    if (key !== lastKey) { last = tiles.get(key); if (last === undefined) tiles.set(key, last = build(i, j)); lastKey = key; }
    const T = last;
    if (!T) return base;
    const fx = x - i * N, fz = z - j * N, a = Math.min(N - 1, Math.floor(fx)), b = Math.min(N - 1, Math.floor(fz)), u = fx - a, v = fz - b, k = b * W + a;
    const w0 = (1 - u) * (1 - v), w1 = u * (1 - v), w2 = (1 - u) * v, w3 = u * v, q = (T.q[k] * w0 + T.q[k + 1] * w1 + T.q[k + W] * w2 + T.q[k + W + 1] * w3) / 255;
    if (q <= 0) return base;
    const y = T.y0 + (T.y[k] * w0 + T.y[k + 1] * w1 + T.y[k + W] * w2 + T.y[k + W + 1] * w3) * T.unit;
    if (!Number.isFinite(base)) return y;
    // (Between four whole metres of which one lies over a drop the street's height is nobody's.)
    return base + clamp(y - base, -K.far_m[1], K.far_m[1]) * q;
  };
  return { at, tiles, stats };
}

//: How far (x, z) is from the nearest of these outlines (hard courts), 0 inside one and Infinity where none is within ``reach``.
export function offRings(rings, reach = GRADES.court_m) {
  const C = 16, cells = new Map();
  for (const R of rings) {
    const X = R.map((p) => p[0]), Z = R.map((p) => p[1]);
    for (let i = Math.floor((Math.min(...X) - reach) / C); i <= (Math.max(...X) + reach) / C; i += 1) for (let j = Math.floor((Math.min(...Z) - reach) / C); j <= (Math.max(...Z) + reach) / C; j += 1) { const k = `${i},${j}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(R); }
  }
  return (x, z) => {
    let best = Infinity;
    for (const R of cells.get(`${Math.floor(x / C)},${Math.floor(z / C)}`) || []) {
      let inside = false;
      for (let i = 0, j = R.length - 1; i < R.length; j = i, i += 1) {
        const [ax, az] = R[i], [bx, bz] = R[j], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        if ((az > z) !== (bz > z) && x < dx * (z - az) / dz + ax) inside = !inside;
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      if (inside) return 0;
    }
    return best <= reach ? best : Infinity;
  };
}

//: The way the ground faces at (x, z), from its height a little either side: [nx, ny, nz].
export function facing(heightAt, x, z, d = 0.5) {
  const gx = (heightAt(x + d, z) - heightAt(x - d, z)) / (2 * d), gz = (heightAt(x, z + d) - heightAt(x, z - d)) / (2 * d), l = Math.hypot(gx, gz, 1);
  return [-gx / l, 1 / l, -gz / l];
}
