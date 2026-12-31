// A pavement's triangles cut so that each lies in one frame of its squares (docs/190-walk-turns.md).
//
// The page's shader asks at every pixel whose squares it is in: the walk's run nearest that 6 m cell or, by
// a turn, the run this side of it, the run that side, or the triangle laid between them (module 02 kbSwFrame).
// Unreal is given the squares as uvs, one place to a corner, and a triangle whose corners lay in two frames
// drew neither: on every curved corner the squares ran in broken wedges. So the pavement is cut along the
// lines where the frame changes, and each piece keeps one frame at all its corners.
//
// Plain arrays, metres on the ground (x east, z south).

export const CUT = {
  reach_m: 7,       // walk-turns.mjs TURN.reach_m, the shader's KB_SW_REACH
  least_m: 0.3,     // where the frame changes along a curve (two turns' reach), pieces no longer than this
  speck_m2: 1e-7,
  cell_m: 6,        // ownersOf: its own cells, and how far past a walk's edge it still says whose the ground is
  near_m: 3,
};

//: The page's grid as numbers: { frame, kerb, x0, z0, inv, n } from NEAR_SURFACE.walkGrid; null before it is built.
export function gridOf(walkGrid) {
  const frame = walkGrid?.map?.value?.image?.data, box = walkGrid?.box?.value, n = box?.w | 0;
  return frame && n > 1 ? { frame, kerb: walkGrid.kerb?.value?.image?.data || null, x0: box.x, z0: box.y, inv: box.z, n } : null;
}
/**
 * Whose each point of the pavement is, told exactly: the page's shader knows it a 6 m cell at a time, and the two turns nearest
 * the cell, so by a corner the squares of one walk ran on into the next one's. Here a triangle is asked by its middle for the
 * run it was laid as (its own spine is the nearest), and only the turns that run comes to are asked about it.
 * ``walkGrid``: the page's (its lines, its grids, its library, and the rule it laid them by: each along its own kerb with the street grades, docs/199); null where its turns are not the ones on the grid.
 */
export function ownersOf(walkGrid, grid, C = CUT) {
  if (!grid?.kerb || !walkGrid?.lib?.layWalks || !walkGrid.grid_ways || !walkGrid.segments || walkGrid.lines.some((l) => l.realm && (l.realm.ox || l.realm.oz || (l.realm.sx ?? 1) !== 1))) return null;
  const { runs, turns } = walkGrid.lib.layWalks(walkGrid.lines, walkGrid.grid_ways, walkGrid.turn ?? undefined), packed = walkGrid.lib.packTurns(turns), base = grid.n * grid.n * 4;
  if (packed.length > grid.frame.length - base || packed.some((v, i) => v !== grid.frame[base + i])) return null;
  const cells = new Map(), frames = new Map(), key = (i, j) => i * 65536 + j, at = (v) => Math.floor(v / C.cell_m) + 32768;
  const answer = (F) => {
    if (!frames.has(F)) frames.set(F, { F: { F: [F.way, F.ox, F.oz, F.a].map(Math.fround) }, turns: turns.flatMap((t, k) => (t.A === F || t.B === F ? [turnAt(grid, k)] : [])) });
    return frames.get(F);
  };
  for (const [ax, az, bx, bz, F, , , , half, under] of walkGrid.segments(runs, walkGrid.lines)) {
    const seg = { ax, az, dx: bx - ax, dz: bz - az, F, half, under }, g = half + C.near_m;
    for (let i = at(Math.min(ax, bx) - g); i <= at(Math.max(ax, bx) + g); i += 1) for (let j = at(Math.min(az, bz) - g); j <= at(Math.max(az, bz) + g); j += 1) {
      const k = key(i, j); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(seg);
    }
  }
  return (x, z) => {
    let best = null, least = Infinity;
    for (const s of cells.get(key(at(x), at(z))) || []) {
      const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / (s.dx * s.dx + s.dz * s.dz || 1e-9))), o = Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t);
      if (o > s.half + C.near_m) continue;
      // (Of two walks over one another, the one whose spine is nearer.)
      const d = Math.max(0, o - s.half) + s.under + o * 1e-3;
      if (d < least) { least = d; best = s.F; }
    }
    return best && answer(best);
  };
}
const row = (g, i) => { const k = (g.n * g.n + i) * 4; return [g.frame[k], g.frame[k + 1], g.frame[k + 2], g.frame[k + 3]]; };
//: A turn as packTurns wrote it.
function turnAt(g, k) {
  const T = row(g, k * 4), U = row(g, k * 4 + 1), la = [Math.cos(T[2]), Math.sin(T[2])], lb = [Math.cos(T[3]), Math.sin(T[3])];
  const l = Math.hypot(la[0] + lb[0], la[1] + lb[1]) || 1;
  return { k, x: T[0], z: T[1], la, lb, b: [(la[0] + lb[0]) / l, (la[1] + lb[1]) / l], phase: U[0], w: U[1], s: U[2], A: row(g, k * 4 + 2), B: row(g, k * 4 + 3) };
}
const off = (t, x, z) => { const dx = x - t.x, dz = z - t.z, q = Math.max(0, Math.min(t.w, dx * t.b[0] + dz * t.b[1])); return Math.hypot(dx - t.b[0] * q, dz - t.b[1] * q); };
const same = (p, q) => p === q || Boolean(p && q && !p.turn && !q.turn && p.F.every((v, i) => v === q.F[i]));

//: The place of (x, z) in a frame, in squares: [along, across].
export function placeIn(f, x, z, slab) {
  if (!f) return [x / slab, z / slab];
  if (f.turn) {
    const t = f.turn, dx = x - t.x, dz = z - t.z;
    const d = f.side === "a" ? t.s * (t.la[0] * dz - t.la[1] * dx) : -t.s * (t.lb[0] * dz - t.lb[1] * dx);
    // (Its cuts are the lines across it: past half a square from its side there is no other.)
    return [((3001 + t.k * 7) % 1024) + Math.max(0, f.middle ? 0.5 : Math.min(0.5, d / slab)), t.phase + (dx * t.b[0] + dz * t.b[1]) / ((t.b[0] * t.lb[0] + t.b[1] * t.lb[1]) * slab)];
  }
  // (A way of 5 rad and more is a frame counted the other way about: an older page's.)
  const [r, ox, oz, a] = f.F, flip = r >= 5, way = flip ? r - 10 : r, c = Math.cos(way), s = Math.sin(way), dx = x - ox, dz = z - oz;
  return [(dx * c + dz * s) / (slab * (1 + a)), ((dz * c - dx * s) * (flip ? -1 : 1)) / slab];
}

//: A polygon ([[x, z, ...]]) cut by a line: [the part where ``d`` is at most 0, the rest]; either may be null.
function halves(poly, d) {
  const v = poly.map(d), eps = 1e-6;
  if (v.every((q) => q <= eps)) return [poly, null];
  if (v.every((q) => q >= -eps)) return [null, poly];
  const low = [], high = [];
  poly.forEach((p, i) => {
    const j = (i + 1) % poly.length, q = poly[j], a = v[i], b = v[j];
    if (a <= eps) low.push(p);
    if (a >= -eps) high.push(p);
    if ((a > eps && b < -eps) || (a < -eps && b > eps)) {
      // (Reckoned from the same end whichever of its two triangles an edge is met from.)
      const turn = p[0] > q[0] || (p[0] === q[0] && p[1] > q[1]), [e, f, ve, vf] = turn ? [q, p, b, a] : [p, q, a, b], t = ve / (ve - vf);
      const m = e.map((c, k) => c + (f[k] - c) * t);
      low.push(m); high.push(m);
    }
  });
  return [low.length > 2 ? low : null, high.length > 2 ? high : null];
}
const middle = (poly) => { let x = 0, z = 0; for (const p of poly) { x += p[0]; z += p[1]; } return [x / poly.length, z / poly.length]; };

//: Whose a piece of one cell is, and what is left to cut: calls ``out(poly, frame)``.
function byTurn(poly, F, turns, slab, C, out) {
  if (!turns.length) { out(poly, F); return; }
  // By each turn's own three lines, and half a square in from the triangle's sides.
  let parts = [poly];
  for (const t of turns) {
    if (Math.min(...poly.map((p) => off(t, p[0], p[1]))) > C.reach_m + 9) continue;
    const cr = (u, p) => u[0] * (p[1] - t.z) - u[1] * (p[0] - t.x);
    for (const d of [(p) => cr(t.la, p), (p) => cr(t.lb, p), (p) => cr(t.b, p)]) parts = parts.flatMap((q) => halves(q, d).filter(Boolean));
    parts = parts.flatMap((q) => {
      const [x, z] = middle(q), a = t.s * cr(t.la, [x, z]), c = -t.s * cr(t.lb, [x, z]);
      return a > 0 && c > 0 ? halves(q, a < c ? (p) => t.s * cr(t.la, p) - slab / 2 : (p) => -t.s * cr(t.lb, p) - slab / 2).filter(Boolean) : [q];
    });
  }
  const says = (t, x, z) => {
    const dx = x - t.x, dz = z - t.z, cr = (u) => u[0] * dz - u[1] * dx, a = t.s * cr(t.la), c = -t.s * cr(t.lb);
    if (a > 0 && c > 0) return { turn: t, side: a < c ? "a" : "b", middle: Math.min(a, c) >= slab / 2, key: `${t.k}${a < c ? "a" : "b"}` };
    return { F: (a <= 0 && c <= 0 ? t.s * cr(t.b) <= 0 : a <= 0) ? t.A : t.B };
  };
  const whose = (q, mine) => {
    // The nearer turn's answer inside its reach, the cell's outside it: the same over the piece, or it is halved.
    const [mx, mz] = middle(q), at = (x, z) => { let best = -1, r = Infinity; turns.forEach((t, i) => { const o = off(t, x, z); if (o < r) { r = o; best = i; } }); return r <= C.reach_m ? best : -1; };
    const answer = (i) => (i < 0 ? F : mine[i]), centre = answer(at(mx, mz));
    let side = 0, j = 0;
    q.forEach((p, i) => { const n = q[(i + 1) % q.length], l = Math.hypot(n[0] - p[0], n[1] - p[1]); if (l > side) { side = l; j = i; } });
    const one = (a, b) => same(a, b) || Boolean(a?.key && a.key === b?.key);
    if (side <= C.least_m || q.every((p) => one(answer(at(p[0] + (mx - p[0]) * 1e-3, p[1] + (mz - p[1]) * 1e-3)), centre))) { out(q, centre); return; }
    // (Across its longest side, at the middle.)
    const p = q[j], n = q[(j + 1) % q.length], cx = (p[0] + n[0]) / 2, cz = (p[1] + n[1]) / 2, ux = n[0] - p[0], uz = n[1] - p[1];
    for (const h of halves(q, (v) => (v[0] - cx) * ux + (v[1] - cz) * uz)) if (h) whose(h, mine);
  };
  for (const q of parts) { const [x, z] = middle(q); whose(q, turns.map((t) => says(t, x, z))); }
}

/**
 * The triangles ``attributes`` ({ name: { array, itemSize } }, non-indexed, "position" among them) cut by the squares' frames.
 * Returns { attributes, count, frames: [one a triangle], cut: how many triangles were cut }; every other attribute carried
 * evenly over each triangle. ``owner``: ownersOf's, asked first; the grid's cells say where it does not know.
 */
export function cutByFrames(attributes, grid, slab, C = CUT, owner = null) {
  const P = attributes.position.array, names = Object.keys(attributes), out = Object.fromEntries(names.map((n) => [n, []])), frames = [];
  const held = new Map(), turns = new Map(), turn = (k) => { if (!turns.has(k)) turns.set(k, turnAt(grid, k)); return turns.get(k); };
  const cellAt = (i, j) => {
    const k = i < 0 || j < 0 || i >= grid.n || j >= grid.n ? -1 : j * grid.n + i;
    let c = held.get(k);
    if (!c) {
      const F = k < 0 ? null : [0, 1, 2, 3].map((q) => grid.frame[k * 4 + q]), code = k < 0 || !grid.kerb || !(F[0] > -50) ? 0 : grid.kerb[k * 4 + 3];
      held.set(k, c = { F: F && F[0] > -50 ? { F } : null, turns: [code % 4096, Math.floor(code / 4096)].filter((q) => q > 0).map((q) => turn(q - 1)) });
    }
    return c;
  };
  const alike = (a, b) => a === b || (!a.turns.length && !b.turns.length && ((!a.F && !b.F) || same(a.F, b.F)));
  let cut = 0;
  for (let t = 0; t * 9 < P.length; t += 1) {
    const X = [0, 1, 2].map((v) => P[t * 9 + v * 3]), Z = [0, 1, 2].map((v) => P[t * 9 + v * 3 + 2]);
    const area = (X[1] - X[0]) * (Z[2] - Z[0]) - (X[2] - X[0]) * (Z[1] - Z[0]), pieces = [];
    const cell = (x, z) => [Math.floor((x - grid.x0) * grid.inv), Math.floor((z - grid.z0) * grid.inv)];
    if (Math.abs(area) < C.speck_m2 * 2) {
      // (An upright face: no squares are drawn on it, so one frame will do.)
      const c = cellAt(...cell((X[0] + X[1] + X[2]) / 3, (Z[0] + Z[1] + Z[2]) / 3));
      pieces.push([null, c.F]);
    } else {
      const byCells = (poly, i0, j0, i1, j1) => {
        const first = cellAt(i0, j0);
        let one = true;
        for (let j = j0; one && j <= j1; j += 1) for (let i = i0; one && i <= i1; i += 1) one = alike(first, cellAt(i, j));
        if (one) { byTurn(poly, first.F, first.turns, slab, C, (q, f) => pieces.push([q, f])); return; }
        const wide = i1 - i0 >= j1 - j0, m = wide ? (i0 + i1 + 1) >> 1 : (j0 + j1 + 1) >> 1, at = (wide ? grid.x0 : grid.z0) + m / grid.inv, k = wide ? 0 : 1;
        const [low, high] = halves(poly, (p) => p[k] - at);
        if (low) byCells(low, i0, j0, wide ? m - 1 : i1, wide ? j1 : m - 1);
        if (high) byCells(high, wide ? m : i0, wide ? j0 : m, i1, j1);
      };
      const whole = [[X[0], Z[0], 1, 0, 0], [X[1], Z[1], 0, 1, 0], [X[2], Z[2], 0, 0, 1]], own = owner?.((X[0] + X[1] + X[2]) / 3, (Z[0] + Z[1] + Z[2]) / 3);
      const [i0, j0] = cell(Math.min(...X), Math.min(...Z)), [i1, j1] = cell(Math.max(...X), Math.max(...Z));
      if (own) byTurn(whole, own.F, own.turns, slab, C, (q, f) => pieces.push([q, f]));
      else byCells(whole, i0, j0, i1, j1);
    }
    if (pieces.length > 1) cut += 1;
    if (pieces.length === 1) {       // (whole: its corners as they came)
      for (const n of names) { const { array, itemSize } = attributes[n]; for (let c = t * 3 * itemSize; c < (t + 1) * 3 * itemSize; c += 1) out[n].push(array[c]); }
      frames.push(pieces[0][1]);
      continue;
    }
    for (const [poly, f] of pieces) for (let i = 1; i + 1 < poly.length; i += 1) {
      const tri = [poly[0], poly[i], poly[i + 1]];
      if (Math.abs((tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[2][0] - tri[0][0]) * (tri[1][1] - tri[0][1])) < C.speck_m2 * 2) continue;
      for (const n of names) {
        const { array, itemSize } = attributes[n], at = t * 3 * itemSize;
        for (const p of tri) for (let d = 0; d < itemSize; d += 1) out[n].push(p[2] * array[at + d] + p[3] * array[at + itemSize + d] + p[4] * array[at + 2 * itemSize + d]);
      }
      frames.push(f);
    }
  }
  return { attributes: out, count: out.position.length / 3, frames, cut };
}
