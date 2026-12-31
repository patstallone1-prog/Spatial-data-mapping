// How a sidewalk's three-foot squares run, and what is laid where their way turns (docs/190).
//
// A walk is cut into its straight runs, and each run's squares lie square to its own stretch of
// road. Where two runs meet at an angle a paver lays a triangle: its point on one edge of the walk,
// its two long sides straight across the walk, one square to each run, and its own cuts every three
// feet meeting the long joints on both sides. The next run's squares start from its far side.
//
// Pure geometry in metres on the ground (x east, z south): the page hands in its walks
// (NEAR_SURFACE.walkGrid, module 02) and gives what comes back to the walk's shader.

export const TURN = {
  square_m: 0.9144,
  grid_deg: 4,      // a run this near one of the city's street grids is laid on that grid, from the world's origin
  turn_deg: 4,      // squares turned less than this have no triangle: the one frame goes on
  kink_deg: 12,     // a corner in the walk's line
  bend_deg: 9,      // a curve is a new run once it has gone this far off the last one's way
  run_m: 4,         // ... and no run round a curve is shorter than this
  scrap_m: 1.6,     // shorter pieces between two runs belong to the turn
  cut_m: 8,         // a corner cut across in less than this, between two runs on one grid: that grid goes on through it
  reach_m: 7,       // how far from the line across the walk a turn says whose squares are whose
  corner_m: 7,      // two streets' walks meet at a corner: their ends no further apart than this
  butt_m: 6,        // one street's walk drawn as two, end to end: the ends no further apart than this
  butt_off_m: 1.6,  // ... and their kerbs no further out of line
  stretch: 0.18,    // squares between two turns are drawn out or in by up to this, so that whole ones fit
  most: 4095,
};
//: The same with no city lattice (docs/199): every run's squares lie exactly along its own kerb and are counted from it,
//: whole ones from corner to corner, and any turn that shows has its triangle. ``height(x, z)``, where the page gives it,
//: makes a square three feet along the hill, not along the map.
//: (``like_deg``: two streets this near to square have one corner, however little of a turn shows: a few metres aslant there are no run.)
export const OWN_TURN = { ...TURN, own: true, turn_deg: 1, run_turn_deg: 1.5, like_deg: 12, kerb_m: 4.5, kerb_deg: 1.5, beside_m: 6, beside_deg: 3 };
const DEG = Math.PI / 180;
//: An angle between two ways of a square grid (rad), in (-45, 45] degrees.
export const quarter = (a) => { const q = Math.PI / 2; let d = a - q * Math.round(a / q); if (d <= -Math.PI / 4) d += q; return d; };
const between = (a, b) => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);

//: A walk's line ([[x, z]...]) as straight runs: [{ i0, i1, u, L }], the points it goes from and to and its way.
export function runsOf(c, T = TURN) {
  const runs = [];
  let cur = null, last = null;
  for (let i = 0; i + 1 < c.length; i += 1) {
    const dx = c[i + 1][0] - c[i][0], dz = c[i + 1][1] - c[i][1], L = Math.hypot(dx, dz);
    if (!(L > 1e-6)) { if (cur) cur.i1 = i + 1; continue; }
    const u = [dx / L, dz / L];
    if (cur) {
      const mean = Math.hypot(cur.x, cur.z) || 1, off = Math.abs(between([cur.x / mean, cur.z / mean], u));
      if (Math.abs(between(last, u)) >= T.kink_deg * DEG || (cur.L >= T.run_m && off > T.bend_deg * DEG)) cur = null;
    }
    if (!cur) runs.push(cur = { i0: i, i1: i, x: 0, z: 0, L: 0 });
    cur.i1 = i + 1; cur.x += dx; cur.z += dz; cur.L += L; last = u;
  }
  // The scraps in a turn go to it; what is left on one way is one run.
  const way = (r) => { const l = Math.hypot(r.x, r.z) || 1; return [r.x / l, r.z / l]; };
  for (;;) {
    let k = -1;
    runs.forEach((r, i) => { if (runs.length > 1 && r.L < T.scrap_m && (k < 0 || r.L < runs[k].L)) k = i; });
    if (k < 0) break;
    const gone = runs[k], before = runs[k - 1], after = runs[k + 1], mid = Math.round((gone.i0 + gone.i1) / 2);
    if (before && after) { before.to = mid; after.from = mid; before.i1 = mid; after.i0 = mid; } else if (before) before.i1 = gone.i1; else after.i0 = gone.i0;
    runs.splice(k, 1);
  }
  for (let i = 1; i < runs.length;) {
    if (Math.abs(between(way(runs[i - 1]), way(runs[i]))) < (T.run_turn_deg ?? T.turn_deg) * DEG) { const [a, b] = [runs[i - 1], runs[i]]; a.i1 = b.i1; a.x += b.x; a.z += b.z; a.L += b.L; runs.splice(i, 1); } else i += 1;
  }
  return runs.map((r) => ({ i0: r.i0, i1: r.i1, u: way(r), L: r.L }));
}

//: The frame of a run: { way (rad), ox, oz, a, set }: a point's squares are counted from (ox, oz) along ``way``
//: (drawn out by ``a``) and across it. ``set``: whether it is laid yet; a grid's is, from the world's origin.
function frameOf(u, grids, T) {
  const way = Math.atan2(u[1], u[0]);
  let best = null, off = T.grid_deg * DEG;
  for (const p of grids) { const d = Math.abs(quarter(way - p * DEG)); if (d <= off) { off = d; best = p * DEG; } }
  return best === null ? { way, ox: 0, oz: 0, a: 0, set: false, grid: false } : { way: best, ox: 0, oz: 0, a: 0, set: true, grid: true };
}
//: A run's own frame: along its kerb's line, its squares counted from it. ``kerb``: a point of that line.
function ownFrame(line, r) {
  const E = (line.street < 0 ? line.right : line.left) || line.c, a = E[r.i0] || line.c[r.i0], b = E[r.i1] || line.c[r.i1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = l > 0.5 && dot([b[0] - a[0], b[1] - a[1]], r.u) > 0.9 * l ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : r.u;
  return { way: Math.atan2(u[1], u[0]), ox: a[0], oz: a[1], a: 0, set: false, grid: false, kerb: [a[0], a[1]] };
}
//: The place on a frame's kerb line beside ``p``.
const beside = (F, p) => { const c = Math.cos(F.way), s = Math.sin(F.way), t = (p[0] - F.kerb[0]) * c + (p[1] - F.kerb[1]) * s; return [F.kerb[0] + c * t, F.kerb[1] + s * t]; };
//: Counts a frame's squares from beside ``p``.
const countFrom = (F, p) => { [F.ox, F.oz] = beside(F, p); F.from = p; };
//: Whole squares between where a frame is counted from and beside ``p``, three feet each along the hill.
function fitTo(F, p, T) {
  const M = T.square_m, q = beside(F, p), o = [F.ox, F.oz], L = Math.hypot(q[0] - o[0], q[1] - o[1]), rise = T.height ? T.height(...q) - T.height(...o) : 0;
  const k = Math.max(1, Math.round((Number.isFinite(rise) ? Math.hypot(L, rise) : L) / M)), a = L / (k * M) - 1;
  if (L > M && Math.abs(a) <= T.stretch) { F.a = a; F.fitted = true; }
}
//: Two runs square to one another, or one going on in the other: no triangle, one joint where their kerbs' lines cross.
function joinOwn(A, B, near, T) {
  const c = (F) => [Math.cos(F.way), Math.sin(F.way)], K = meet(A.kerb, c(A), B.kerb, c(B));
  if (K && Math.hypot(K[0] - near[0], K[1] - near[1]) < 20) {
    if (!A.from) countFrom(A, K); else if (!A.fitted) fitTo(A, K, T);
    if (!B.set) countFrom(B, K); else if (!B.from) countFrom(B, K); else if (!B.fitted) fitTo(B, K, T);
  } else {
    // (On along A to its next joint from there.)
    const at = inFrame(A, near[0], near[1], T.square_m)[0], t = (Math.round(at) - at) * T.square_m * (1 + A.a), p = [near[0] + Math.cos(A.way) * t, near[1] + Math.sin(A.way) * t];
    if (!A.from) countFrom(A, p);
    if (!B.set || !B.from) countFrom(B, p); else if (!B.fitted) fitTo(B, p, T);
  }
  B.set = true;
}
//: Where (x, z) lies in a frame, in squares.
export function inFrame(F, x, z, M = TURN.square_m) {
  const dx = x - F.ox, dz = z - F.oz, c = Math.cos(F.way), s = Math.sin(F.way);
  return [(dx * c + dz * s) / (M * (1 + F.a)), (dz * c - dx * s) / M];
}
const cross = (a, b) => a[0] * b[1] - a[1] * b[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const part = (v) => v - Math.floor(v);

/**
 * The turn between ``A``, whose squares are laid, and ``B``, which starts from it. ``u``: B's way, away from the turn;
 * ``inner``: the corner of the walk's inside edge there; ``n``: across B's walk from the inside edge to the other; ``w`` its width.
 * Lays B's frame if it is not laid. Returns { P, la, lb, bis, s, phase, w, A, B }: the triangle's point, its side along A's joints
 * and its side straight across B, which way round it goes, and where its own cuts fall.
 */
export function turnOf(A, B, u, inner, n, w, T = TURN) {
  const M = T.square_m;
  // A's own direction nearest straight across B, seen from either edge; from one of them it leans back, away from B.
  const axis = (v) => { const a = Math.atan2(v[1], v[0]), t = quarter(A.way - a); return [Math.cos(a + t), Math.sin(a + t)]; };
  let v = n, la = axis(v), P = [inner[0], inner[1]];
  const turned = Math.abs(cross(v, la));
  if (dot(la, u) > 1e-6) {
    v = [-n[0], -n[1]]; la = axis(v);
    const s = w * turned / Math.sqrt(Math.max(1e-6, 1 - turned * turned));
    P = [inner[0] + n[0] * w + u[0] * s, inner[1] + n[1] * w + u[1] * s];
  }
  // On along B's edge to A's next joint, so that A ends in whole squares.
  const at = inFrame(A, P[0], P[1], M), more = inFrame(A, P[0] + u[0], P[1] + u[1], M);
  const along = Math.abs(la[0] * Math.cos(A.way) + la[1] * Math.sin(A.way)) > 0.7 ? 1 : 0, rate = more[along] - at[along];
  if (Math.abs(rate) > 0.3) {
    const next = rate > 0 ? Math.ceil(at[along] - 0.02) : Math.floor(at[along] + 0.02), t = Math.max(0, (next - at[along]) / rate);
    P = [P[0] + u[0] * t, P[1] + u[1] * t];
  }
  // How A's other joints fall along that side, from the point outward: B's and the triangle's own fall in with them.
  const p0 = inFrame(A, P[0], P[1], M), p1 = inFrame(A, P[0] + la[0], P[1] + la[1], M), o = 1 - along;
  const phase = part(p1[o] > p0[o] ? p0[o] : -p0[o]);
  if (T.own) {
    // (Each from its own kerb; the triangle's cuts fall in with the first one's.)
    if (!A.from) countFrom(A, P);
    if (!B.set || !B.from) countFrom(B, P); else if (!B.fitted) fitTo(B, P, T);
    B.set = true;
  } else if (!B.set) {
    const c = Math.cos(B.way), s = Math.sin(B.way), acrossB = [-s, c], y = dot(acrossB, v) > 0 ? phase : -phase;
    B.ox = P[0] - acrossB[0] * y * M; B.oz = P[1] - acrossB[1] * y * M; B.set = true; B.from = P;
  } else if (B.from && !B.a && !B.grid) {
    // Laid from its other end: whole squares between the two.
    const L = Math.abs((P[0] - B.from[0]) * Math.cos(B.way) + (P[1] - B.from[1]) * Math.sin(B.way)), k = Math.max(1, Math.round(L / M)), a = L / (k * M) - 1;
    if (Math.abs(a) <= T.stretch) B.a = a;
  }
  const bl = Math.hypot(la[0] + v[0], la[1] + v[1]) || 1, bis = [(la[0] + v[0]) / bl, (la[1] + v[1]) / bl];
  // (Which side of the line across is A's: the side B does not go to.)
  return { P, la, lb: v, bis, s: cross(v, u) > 0 ? 1 : -1, phase, w, A, B };
}

//: Whose the point (x, z) is by a turn: "A", "B", "turn", or null past its reach; with where it lies in the triangle's own
//: cuts ({ x: metres from its nearer long side, y: in squares outward }). The walk's shader (module 02) does the same.
export function sideOf(t, x, z, T = TURN) {
  const d = [x - t.P[0], z - t.P[1]], q = dot(d, t.bis), k = Math.max(0, Math.min(t.w, q));
  if (Math.hypot(d[0] - t.bis[0] * k, d[1] - t.bis[1] * k) > T.reach_m) return null;
  const a = t.s * cross(t.la, d), b = -t.s * cross(t.lb, d);
  if (a > 0 && b > 0) return { who: "turn", x: Math.min(a, b), y: t.phase + q / (dot(t.bis, t.lb) * T.square_m) };
  if (a <= 0 && b <= 0) return { who: t.s * cross(t.bis, d) <= 0 ? "A" : "B" };
  return { who: a <= 0 ? "A" : "B" };
}

const sameFrame = (F, G, M) => {
  if (Math.abs(quarter(F.way - G.way)) > 1e-4) return false;
  // (The one lattice: the other's origin on its joints.)
  const p = inFrame({ ...F, a: 0 }, G.ox, G.oz, M);
  return !F.a && !G.a && p.every((v) => Math.abs(v - Math.round(v)) < 0.02);
};
//: Where two lines (a point and a way each) cross, or null.
function meet(p, u, q, v) { const d = cross(u, v); if (Math.abs(d) < 0.17) return null; const t = cross([q[0] - p[0], q[1] - p[1]], v) / d; return [p[0] + u[0] * t, p[1] + u[1] * t]; }

/**
 * Every walk's runs, the frame each is laid in, and the turns between them. ``lines``: [{ c, left, right, street, under }]
 * (street: 1 the left edge is the kerb, -1 the right, 0 not known); ``grids``: the street grids' ways (degrees).
 * Returns { runs: [{ line, i0, i1, u, L, F }], turns }.
 */
export function layWalks(lines, grids, T = TURN) {
  const M = T.square_m, runs = [], links = [], ends = [];
  const walks = lines.map((line, k) => (line.under ? [whole(line.c)] : runsOf(line.c, T)).filter(Boolean).map((r) => ({ ...r, line: k, F: T.own ? ownFrame(line, r) : frameOf(r.u, grids, T) })));
  if (T.own) { sameKerb(lines, walks, T); lieUnder(lines, walks, T); }
  const alike = (r, q) => Math.abs(quarter(r.F.way - q.F.way)) < (T.like_deg ?? T.turn_deg) * DEG, nextTo = besides(lines, walks, T);
  lines.forEach((line, k) => {
    const c = line.c, mine = walks[k];
    if (!mine.length) return;
    runs.push(...mine);
    if (line.under || !line.left || !line.right) return;
    // (The walk's middle goes over a square corner aslant: its squares turned there and straight back again, though the
    // two streets' are one lattice. Those few metres are no run of their own: between two runs, or at an end that comes
    // to another walk.)
    const cut = (from, step, c0) => {
      let L = 0, i = from;
      while (mine[i] && (L += mine[i].L) <= T.cut_m) i += step;
      if (i === from || !mine[i] || !nextTo(c0, k).some((r) => alike(r, mine[i]))) return from;
      for (let j = from; j !== i; j += step) mine[j].as = mine[i];
      return i;
    };
    const first = cut(0, 1, c[0]), end = cut(mine.length - 1, -1, c[c.length - 1]);
    for (let i = first + 1; i <= end;) {
      let j = i, L = 0;
      for (let q = i; q < end && (L += mine[q].L) <= T.cut_m; q += 1) if (alike(mine[i - 1], mine[q + 1])) j = q + 1;
      for (let q = i; q < j; q += 1) mine[q].as = mine[i - 1];
      links.push({ a: mine[i - 1], b: mine[j], at: mine[i].i0, line });
      i = j + 1;
    }
    // Its two ends, for the corner it comes to: which edge is the kerb's has to be known.
    if (line.street) for (const [r, i, s] of [[mine[first], 0, -1], [mine[end], c.length - 1, 1]]) {
      const kerb = line.street > 0 ? line.left[i] : line.right[i], back = line.street > 0 ? line.right[i] : line.left[i];
      if (kerb && back) ends.push({ r, line: k, p: c[i], out: [r.u[0] * s, r.u[1] * s], kerb, back, w: Math.hypot(kerb[0] - back[0], kerb[1] - back[1]) });
    }
  });
  // The corners: one walk's end and another's, each heading for the other's inside corner.
  const cell = 12, cells = new Map(), key = (x, z) => `${Math.floor(x / cell)}:${Math.floor(z / cell)}`;
  for (const e of ends) { const k = key(...e.back); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(e); }
  const pairs = [];
  for (const e of ends) for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const f of cells.get(key(e.back[0] + i * cell, e.back[1] + j * cell)) || []) {
    if (f.line <= e.line) continue;
    // End to end: the one walk goes on in the other (each in its own frame, their squares cut into one another).
    if (dot(e.out, f.out) < -0.8) {
      const g = [f.kerb[0] - e.kerb[0], f.kerb[1] - e.kerb[1]], away = Math.hypot(f.p[0] - e.p[0], f.p[1] - e.p[1]), side = (q) => cross(q.out, [q.kerb[0] - q.back[0], q.kerb[1] - q.back[1]]) > 0;
      if (away <= T.butt_m + Math.abs(e.w - f.w) / 2 && Math.abs(cross(e.out, g)) <= T.butt_off_m && side(e) !== side(f)) pairs.push({ e, f, butt: true, far: away });
      continue;
    }
    const K = meet(e.back, e.out, f.back, f.out);
    if (!K) continue;
    // (Out of each end's way: how far on the corner lies, and that both kerbs are on its outside.)
    const on = [e, f].map((g) => dot([K[0] - g.back[0], K[1] - g.back[1]], g.out)), out = (g, h) => dot([g.kerb[0] - g.back[0], g.kerb[1] - g.back[1]], h.out) > 0;
    if (on.some((v) => v > T.corner_m || v < -T.corner_m) || !out(e, f) || !out(f, e)) continue;
    pairs.push({ e, f, K, far: Math.abs(on[0]) + Math.abs(on[1]) });
  }
  pairs.sort((p, q) => p.far - q.far);
  const taken = new Set();
  for (const p of pairs) { if (taken.has(p.e) || taken.has(p.f)) continue; taken.add(p.e); taken.add(p.f); links.push(p.butt ? { a: p.e.r, b: p.f.r, butt: p } : { a: p.e.r, b: p.f.r, corner: p }); }
  // Each link seen from the walk that starts at it.
  const seen = (l, r) => {
    if (l.corner) {
      const g = l.corner.e.r === r ? l.corner.e : l.corner.f, n = [g.kerb[0] - g.back[0], g.kerb[1] - g.back[1]], u = [-g.out[0], -g.out[1]], a = dot(n, u), x = [n[0] - u[0] * a, n[1] - u[1] * a], w = Math.hypot(...x) || 1;
      return { u, inner: l.corner.K, n: [x[0] / w, x[1] / w], w };
    }
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ends = l.butt && (l.butt.f.r === r ? [l.butt.e, l.butt.f] : [l.butt.f, l.butt.e]);
    const s = l.b === r ? 1 : -1, u = ends ? ends[1].out.map((v) => -v) : [r.u[0] * s, r.u[1] * s], o = ends ? ends[0].out : l.b === r ? l.a.u : l.b.u.map((v) => -v);
    const L = ends ? mid(ends[0].kerb, ends[1].kerb) : l.line.left[l.at], R = ends ? mid(ends[0].back, ends[1].back) : l.line.right[l.at];
    // (The inside of the turn is the side the walk turns to.)
    const to = cross(o, u) > 0 ? [-u[1], u[0]] : [u[1], -u[0]], inner = dot(L, to) > dot(R, to) ? L : R;
    return { u, inner, n: [-to[0], -to[1]], w: Math.max(0.6, Math.abs(dot([L[0] - R[0], L[1] - R[1]], to))) };
  };
  const turns = [], lay = (l, A, B) => { const { u, inner, n, w } = seen(l, B); turns.push(turnOf(A.F, B.F, u, inner, n, w, T)); l.done = true; };
  const angle = (l) => Math.abs(quarter(l.a.F.way - l.b.F.way));
  // Two grids that meet: the shorter walk is laid from the turn, not from the world's origin.
  for (const l of links) if (l.a.F.grid && l.b.F.grid && angle(l) >= T.turn_deg * DEG) { const r = l.a.L < l.b.L ? l.a : l.b; r.F = { ...r.F, set: false, grid: false }; }
  const placeOf = (l) => (l.corner ? l.corner.K : l.butt ? l.butt.f.p : l.line.c[l.at]);
  // (Each on its own kerb, nothing is laid beforehand, and the walks that hang together are laid one group after another, from
  // the longest of each: looked for among all of them anew each time, a city's took a second and more.)
  const groups = T.own ? groupsOf(links) : [links];
  for (const links of groups) for (;;) {
    let moved = false;
    for (const l of links) {
      if (l.done || l.a.F.set === l.b.F.set) continue;
      const [A, B] = l.a.F.set ? [l.a, l.b] : [l.b, l.a];
      if (angle(l) >= T.turn_deg * DEG) lay(l, A, B); else if (T.own) { joinOwn(A.F, B.F, placeOf(l), T); l.done = true; } else { B.F = A.F; l.done = true; }
      moved = true;
    }
    if (moved) continue;
    // Nothing laid to go on from: the longest walk of what is left, from its own start.
    const left = links.filter((l) => !l.done && !l.a.F.set).flatMap((l) => [l.a, l.b]).sort((a, b) => b.L - a.L)[0];
    if (!left) break;
    if (T.own) left.F.set = true; else setOwn(left, lines[left.line]);
  }
  for (const r of runs) if (!r.F.set && !r.as) { if (T.own) r.F.set = true; else setOwn(r, lines[r.line]); }
  // Both laid already, from elsewhere: a turn between them, or, square to one another, one straight joint where they meet.
  if (T.own) for (const l of links) if (!l.done) { if (l.a.F === l.b.F) { l.done = true; continue; } if (angle(l) < T.turn_deg * DEG) joinOwn(l.a.F, l.b.F, placeOf(l), T); else { const [A, B] = l.a.L >= l.b.L ? [l.a, l.b] : [l.b, l.a]; lay(l, A, B); } l.done = true; }
  for (const l of links) if (!l.done && !sameFrame(l.a.F, l.b.F, M)) { const free = l.a.F.grid && !l.b.F.grid ? l.b : l.b.F.grid && !l.a.F.grid ? l.a : l.a.L < l.b.L ? l.a : l.b; lay(l, free === l.a ? l.b : l.a, free); }
  // (A run with one end, or none, that anything meets: three feet along the hill all the same.)
  if (T.own && T.height) for (const r of runs) if (!r.F.fitted && !r.as) { const c = lines[r.line].c, rise = T.height(...c[r.i1]) - T.height(...c[r.i0]); if (Number.isFinite(rise) && r.L > 3) r.F.a = Math.max(-T.stretch, r.L / Math.hypot(r.L, rise) - 1); }
  for (const r of runs) if (r.as) { r.F = r.as.F; delete r.as; }
  if (turns.length > T.most) turns.length = T.most;
  return { runs, turns };
}
//: The links between runs, by which of them hang together; those with the longest run first.
function groupsOf(links) {
  const up = new Map(), top = (r) => { let k = r; while (up.has(k)) k = up.get(k); while (up.has(r)) { const n = up.get(r); if (n !== k) up.set(r, k); r = n; } return k; }, groups = new Map();
  for (const l of links) { const a = top(l.a), b = top(l.b); if (a !== b) up.set(b, a); }
  for (const l of links) { const k = top(l.a), g = groups.get(k); if (g) { g.links.push(l); g.L = Math.max(g.L, l.a.L, l.b.L); } else groups.set(k, { links: [l], L: Math.max(l.a.L, l.b.L) }); }
  return [...groups.values()].sort((a, b) => b.L - a.L).map((g) => g.links);
}
//: Two walks laid along one kerb, one over the other's length (the map has them twice, or one goes on past where the other starts): one frame,
//: the longer one's. Each counted from its own corner, their joints lay a hand's breadth beside one another.
function sameKerb(lines, walks, T) {
  const M = 12, cells = new Map(), key = (i, j) => i * 65536 + j, at = (v) => Math.floor(v / M) + 32768, kerb = (l, i) => (l.street < 0 ? l.right : l.left)?.[i] || l.c[i];
  const rows = walks.flatMap((mine, k) => (lines[k].under || !lines[k].street ? [] : mine.filter((r) => r.L > T.cut_m))).sort((a, b) => b.L - a.L);
  for (const r of rows) {
    const l = lines[r.line], got = new Map(), n = r.i1 - r.i0;
    // (Asked at three places of it: most of it has to lie along the other.)
    for (const f of [0.2, 0.5, 0.8]) {
      const p = kerb(l, r.i0 + Math.round(n * f)), here = new Set();
      for (const { a, b, q } of cells.get(key(at(p[0]), at(p[1]))) || []) {
        if (q.line === r.line || here.has(q) || Math.abs(quarter(q.F.way - r.F.way)) >= T.kerb_deg * DEG) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1e-9, s = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L, o = ((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L;
        if (s > -0.5 && s < L + 0.5 && Math.abs(o) < T.kerb_m) { here.add(q); got.set(q, (got.get(q) || 0) + 1); }
      }
    }
    const on = [...got].filter(([, times]) => times > 1).map(([q]) => q)[0];
    if (on) r.F = on.F;
    else for (let i = r.i0; i < r.i1; i += 1) {
      const a = kerb(l, i), b = kerb(l, i + 1);
      for (let x = at(Math.min(a[0], b[0]) - 1); x <= at(Math.max(a[0], b[0]) + 1); x += 1) for (let z = at(Math.min(a[1], b[1]) - 1); z <= at(Math.max(a[1], b[1]) + 1); z += 1) { const k = key(x, z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push({ a, b, q: r }); }
    }
  }
}
//: What is filled in under the walks and behind them (``under``) has no kerb of its own and bends with the walks: piece by piece it has the
//: squares of the walk with a kerb that is nearest to it. As one run from its first point to its last it lay aslant to every kerb.
function lieUnder(lines, walks, T) {
  const M = 12, cells = new Map(), key = (i, j) => i * 65536 + j, at = (v) => Math.floor(v / M) + 32768;
  walks.forEach((mine, k) => { if (!lines[k].under && lines[k].street) for (const r of mine) if (r.L > T.cut_m) for (let i = r.i0; i < r.i1; i += 1) {
    const a = lines[k].c[i], b = lines[k].c[i + 1], seg = { a, b, r };
    for (let x = at(Math.min(a[0], b[0])); x <= at(Math.max(a[0], b[0])); x += 1) for (let z = at(Math.min(a[1], b[1])); z <= at(Math.max(a[1], b[1])); z += 1) { const q = key(x, z); if (!cells.has(q)) cells.set(q, []); cells.get(q).push(seg); }
  } });
  const nearest = (x, z, within = M, u = null) => {
    let best = null, off = within;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const { a, b, r } of cells.get(key(at(x) + i, at(z) + j)) || []) {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1e-9))), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
      if (d < off - 1e-6 && (!u || Math.abs(quarter(Math.atan2(u[1], u[0]) - r.F.way)) < T.beside_deg * DEG)) { off = d; best = r; }
    }
    return best;
  };
  lines.forEach(({ c, under, street }, k) => {
    // (A walk whose kerb is not known, laid along one that has a kerb: the squares go on from the one into the other.)
    if (!under && !street) for (const r of walks[k]) {
      const n = r.i1 - r.i0, at = [0.2, 0.5, 0.8].map((f) => nearest(...c[r.i0 + Math.round(n * f)], T.beside_m, r.u)), on = at.find((q) => q && at.filter((o) => o === q).length > 1);
      if (on) r.F = on.F;
    }
    if (!under || !walks[k].length) return;
    const of = Array.from({ length: c.length - 1 }, (_, i) => nearest((c[i][0] + c[i + 1][0]) / 2, (c[i][1] + c[i + 1][1]) / 2)), known = of.findIndex(Boolean);
    if (known < 0) return;
    for (let i = known - 1; i >= 0; i -= 1) of[i] = of[i + 1];
    for (let i = known + 1; i < of.length; i += 1) of[i] ||= of[i - 1];
    const out = [];
    for (let i = 0; i < of.length; i += 1) {
      const x = c[i + 1][0] - c[i][0], z = c[i + 1][1] - c[i][1], L = Math.hypot(x, z), last = out.at(-1);
      if (last && last.as === of[i]) { last.i1 = i + 1; last.L += L; } else out.push({ i0: i, i1: i + 1, u: L > 1e-6 ? [x / L, z / L] : of[i].u, L, line: k, F: of[i].F, as: of[i] });
    }
    walks[k] = out;
  });
}
//: The long runs of other walks that pass within a walk's breadth of a place: (point, its own line) -> [run].
function besides(lines, walks, T) {
  const cells = new Map(), M = 6, near = 2.5, key = (i, j) => i * 65536 + j, at = (v) => Math.floor(v / M) + 32768;
  walks.forEach((mine, k) => {
    if (!lines[k].under) for (const r of mine) if (r.L > T.cut_m) for (let i = r.i0; i < r.i1; i += 1) {
      const a = lines[k].c[i], b = lines[k].c[i + 1], seg = { a, b, r, k };
      for (let x = at(Math.min(a[0], b[0]) - near); x <= at(Math.max(a[0], b[0]) + near); x += 1) for (let z = at(Math.min(a[1], b[1]) - near); z <= at(Math.max(a[1], b[1]) + near); z += 1) {
        const q = key(x, z); if (!cells.has(q)) cells.set(q, []); cells.get(q).push(seg);
      }
    }
  });
  return ([x, z], own) => (cells.get(key(at(x), at(z))) || []).filter(({ a, b, k }) => {
    if (k === own) return false;
    const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1e-9)));
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) <= near;
  }).map((s) => s.r);
}
function whole(c) {
  let best = null;
  for (let i = 0; i + 1 < c.length; i += 1) { const x = c[i + 1][0] - c[i][0], z = c[i + 1][1] - c[i][1], L = Math.hypot(x, z); if (L > 1e-6 && (!best || L > best.L)) best = { u: [x / L, z / L], L }; }
  return best && { i0: 0, i1: c.length - 1, ...best };
}
//: A walk by itself: from its start, its kerb edge (or, not known, its left one).
function setOwn(r, line) { const e = (line.street < 0 ? line.right : line.left)?.[r.i0] || line.c[r.i0]; Object.assign(r.F, { ox: e[0], oz: e[1], set: true, from: null }); }

//: The turns as numbers for the shader, four texels each (RGBA): the point and its two sides' ways; where its cuts fall, its
//: width, which way round; A's frame; B's frame.
export function packTurns(turns) {
  const out = new Float32Array(turns.length * 16);
  turns.forEach((t, i) => out.set([t.P[0], t.P[1], Math.atan2(t.la[1], t.la[0]), Math.atan2(t.lb[1], t.lb[0]), t.phase, t.w, t.s, 0, t.A.way, t.A.ox, t.A.oz, t.A.a, t.B.way, t.B.ox, t.B.oz, t.B.a], i * 16));
  return out;
}
//: The one or two turns nearest each cell of an ``n`` by ``n`` grid (cell k: j * n + i) whose reach comes into it, as one
//: number: the first plus 4096 times the second, counted from 1; 0 for none.
export function turnCells(turns, { x0, z0, cell, n }, T = TURN) {
  const out = new Float32Array(n * n), far = new Map(), slack = T.reach_m + cell * Math.SQRT1_2;
  turns.forEach((t, k) => {
    const Q = [t.P[0] + t.bis[0] * t.w, t.P[1] + t.bis[1] * t.w], span = (a, b, o) => [Math.max(0, Math.floor((Math.min(a, b) - slack - o) / cell)), Math.min(n - 1, Math.floor((Math.max(a, b) + slack - o) / cell))];
    const [i0, i1] = span(t.P[0], Q[0], x0), [j0, j1] = span(t.P[1], Q[1], z0);
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
      const d = [x0 + (i + 0.5) * cell - t.P[0], z0 + (j + 0.5) * cell - t.P[1]], q = Math.max(0, Math.min(t.w, dot(d, t.bis))), r = Math.hypot(d[0] - t.bis[0] * q, d[1] - t.bis[1] * q);
      if (r > slack) continue;
      const c = j * n + i; if (!far.has(c)) far.set(c, []); far.get(c).push([r, k + 1]);
    }
  });
  for (const [c, list] of far) { list.sort((a, b) => a[0] - b[0]); out[c] = list[0][1] + (list[1] ? 4096 * list[1][1] : 0); }
  return out;
}
