// The pavement's pits paved, a tile at a time (docs/170). Under its pavement the page lays low
// concrete, a hand to two hands down, so that a place no walk reached is concrete and not the hill.
// In the browser it is the walk's own pale grey and is not noticed. In Unreal it is a pit: a dark
// strip between the sidewalk and a house, a stair-stepped lip where two low layers meet, and squares
// of real sidewalk standing up between (the owner on Alhambra Street, 2026-12-24: "a dark strip
// between the sidewalk edge and a building with sidewalk poking through"). About seven hundred
// square metres of it in the four tiles round the start.
//
// Here every place where the low concrete is the top of the ground, out of doors and against a walk,
// is paved at the walk's height: the low concrete's own slope raised by what the walk beside it
// stands above it. The patch's edge is one drawn line, not cells, laps under its neighbours, and has
// a kerb's face where it is open.
//
// Pure: positions in, positions out (tests/unreal_pavement_pits.test.mjs).

export const PITS = {
  //: The grid the ground is drawn on to find them (m); a patch smaller than this is a seam's (m2).
  cell_m: 0.1, least_m2: 0.12,
  //: How much of a patch's edge must be walk; how far a walk may stand over the low concrete (m).
  beside: 0.12, raise_m: [0.08, 0.32], usual_m: 0.175,
  //: How far the patch laps under its neighbours, this far under them; how straight its edge is
  //: drawn; its longest side; its open edge's face.
  lap_cells: 1, under_m: 0.004, tolerance_m: 0.13, side_m: 2.0, face_m: 0.2,
};

function plane(p, o, x, z) {
  const ax = p[o], az = p[o + 2], bx = p[o + 3], bz = p[o + 5], cx = p[o + 6], cz = p[o + 8], d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(d) < 1e-7) return null;
  const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
  return [a, b, 1 - a - b, a * p[o + 1] + b * p[o + 4] + (1 - a - b) * p[o + 7]];
}
const level = (p, o) => {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2], vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
  return l > 0 && Math.abs(ny) / l > 0.9;
};

//: The outlines of the cells of ``on`` (Uint8Array, w wide): closed loops of cell corners, the
//: cells on one hand all the way round, so a hole's loop runs the other way.
export function outlines(on, w, h) {
  const from = new Map(), W = w + 1, at = (i, j) => i >= 0 && j >= 0 && i < w && j < h && on[j * w + i];
  const edge = (a, b) => { if (!from.has(a)) from.set(a, []); from.get(a).push(b); };
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
    if (!on[j * w + i]) continue;
    const a = j * W + i, b = a + 1, c = a + W + 1, d = a + W;
    if (!at(i, j - 1)) edge(a, b);
    if (!at(i + 1, j)) edge(b, c);
    if (!at(i, j + 1)) edge(c, d);
    if (!at(i - 1, j)) edge(d, a);
  }
  const loops = [];
  for (const [start, list] of from) while (list.length) {
    const loop = [start];
    let was = start, now = list.pop();
    while (now !== start) {
      loop.push(now);
      const next = from.get(now), dir = now - was;
      // Where two cells meet at a corner only, turn back round this cell: the loops stay apart.
      const turn = dir === 1 ? W : dir === W ? -1 : dir === -1 ? -W : 1;
      const k = next.length > 1 ? Math.max(0, next.indexOf(now + turn)) : 0;
      was = now; now = next.splice(k, 1)[0];
    }
    loops.push(loop.map((q) => [q % W, Math.floor(q / W)]));
  }
  return loops;
}
//: A closed loop drawn with fewer points, none further than ``tol`` from it.
export function straighten(loop, tol) {
  if (loop.length < 5) return loop;
  let far = 0, best = -1;
  loop.forEach((p, i) => { const d = Math.hypot(p[0] - loop[0][0], p[1] - loop[0][1]); if (d > best) { best = d; far = i; } });
  const part = (list) => {
    const keep = new Uint8Array(list.length); keep[0] = keep[list.length - 1] = 1;
    const todo = [[0, list.length - 1]];
    while (todo.length) {
      const [a, b] = todo.pop(), [ax, az] = list[a], ex = list[b][0] - ax, ez = list[b][1] - az, L = Math.hypot(ex, ez) || 1;
      let worst = tol, k = -1;
      for (let i = a + 1; i < b; i += 1) { const d = Math.abs((list[i][0] - ax) * ez - (list[i][1] - az) * ex) / L; if (d > worst) { worst = d; k = i; } }
      if (k > 0) { keep[k] = 1; todo.push([a, k], [k, b]); }
    }
    return list.filter((_, i) => keep[i]);
  };
  const one = part(loop.slice(0, far + 1)), two = part([...loop.slice(far), loop[0]]);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}

/**
 * ``low``, ``walks``, ``other``, ``houses``: positions (non-indexed, nine numbers a triangle) of the low
 * concrete, the walks, whatever else is ground, and what stands on it. ``box``: [x0, z0, x1, z1].
 * ``triangulate(outer, holes)``: index triples over the points of both, in order.
 * Returns { position: Float32Array, pits, m2, patches: [{ x, z, m2, raise }] }.
 */
export function pavePits({ low, walks, other = [], houses = [], box, triangulate }, S = PITS) {
  const C = S.cell_m, [x0, z0, x1, z1] = box, w = Math.ceil((x1 - x0) / C), h = Math.ceil((z1 - z0) / C), n = w * h;
  const draw = (lists, flat, each) => lists.forEach((p, k) => {
    for (let o = 0; o + 8 < p.length; o += 9) {
      if (flat && !level(p, o)) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(p[o], p[o + 3], p[o + 6]) - x0) / C - 0.5)), i1 = Math.min(w - 1, Math.floor((Math.max(p[o], p[o + 3], p[o + 6]) - x0) / C - 0.5));
      const j0 = Math.max(0, Math.ceil((Math.min(p[o + 2], p[o + 5], p[o + 8]) - z0) / C - 0.5)), j1 = Math.min(h - 1, Math.floor((Math.max(p[o + 2], p[o + 5], p[o + 8]) - z0) / C - 0.5));
      for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
        const q = plane(p, o, x0 + (i + 0.5) * C, z0 + (j + 0.5) * C);
        if (q && q[0] >= -1e-6 && q[1] >= -1e-6 && q[2] >= -1e-6) each(j * w + i, q[3], k, o);
      }
    }
  });
  const top = new Float32Array(n).fill(-Infinity), lowTop = new Float32Array(n).fill(-Infinity), walkTop = new Float32Array(n).fill(-Infinity), is = new Uint8Array(n), over = new Uint8Array(n);
  draw(low, true, (c, y) => { if (y > lowTop[c]) lowTop[c] = y; if (y > top[c]) { top[c] = y; is[c] = 1; } });
  draw(walks, true, (c, y) => { if (y > walkTop[c]) walkTop[c] = y; if (y > top[c]) { top[c] = y; is[c] = 2; } });
  draw(other, true, (c, y) => { if (y > top[c]) { top[c] = y; is[c] = 3; } });
  draw(houses, false, (c, y) => { if (top[c] > -1e9 && y > top[c] + 1) over[c] = 1; });
  const out = [], made = { pits: 0, m2: 0, patches: [] }, seen = new Uint8Array(n);
  const near = (c) => { const i = c % w; return [i > 0 ? c - 1 : -1, i < w - 1 ? c + 1 : -1, c - w, c + w < n ? c + w : -1]; };
  for (let s = 0; s < n; s += 1) {
    if (is[s] !== 1 || over[s] || seen[s]) continue;
    const cells = [s]; seen[s] = 1;
    let edge = 0, walk = 0;
    const rise = [];
    for (let k = 0; k < cells.length; k += 1) for (const q of near(cells[k])) {
      if (q < 0) continue;
      if (is[q] === 1 && !over[q]) { if (!seen[q]) { seen[q] = 1; cells.push(q); } continue; }
      if (over[q]) continue;     // (a house's wall is no edge of the pavement's)
      edge += 1;
      if (is[q] === 2) { walk += 1; const up = walkTop[q] - lowTop[cells[k]]; if (up >= S.raise_m[0] && up <= S.raise_m[1]) rise.push(up); }
    }
    if (cells.length * C * C < S.least_m2 || !walk || walk < S.beside * edge) continue;
    // Two low layers, a finger or two apart: each cell is raised to one height over the slope, read
    // from the walk beside the patch. Cells the lower layer tops are brought up to the other's.
    rise.sort((a, b) => a - b);
    const raise = rise.length ? rise[rise.length >> 1] : S.usual_m;
    let i0 = w, i1 = 0, j0 = h, j1 = 0;
    for (const c of cells) { const i = c % w, j = (c - i) / w; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    const m = S.lap_cells + 1, bw = i1 - i0 + 1 + 2 * m, bh = j1 - j0 + 1 + 2 * m;
    let on = new Uint8Array(bw * bh);
    const cell = (a, b) => { const i = a + i0 - m, j = b + j0 - m; return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i; };
    for (const c of cells) { const i = c % w, j = (c - i) / w; on[(j - j0 + m) * bw + i - i0 + m] = 1; }
    // Under the walk and the wall beside it, never out over the road or a garden.
    for (let g = 0; g < S.lap_cells; g += 1) {
      const next = on.slice();
      for (let b = 0; b < bh; b += 1) for (let a = 0; a < bw; a += 1) {
        const q = b * bw + a;
        if (on[q]) continue;
        const c = cell(a, b);
        if (c < 0 || !(is[c] === 2 || over[c])) continue;
        if ((a > 0 && on[q - 1]) || (a < bw - 1 && on[q + 1]) || (b > 0 && on[q - bw]) || (b < bh - 1 && on[q + bw])) next[q] = 1;
      }
      on = next;
    }
    // The height anywhere on the patch: the slope under it, evened over a pace so that the step
    // between the two low layers does not come up through it.
    const memo = new Map(), base = (x, z) => {
      const key = Math.round(x * 100) * 4194304 + Math.round(z * 100);
      let y = memo.get(key);
      if (y !== undefined) return y;
      const ci = Math.floor((x - x0) / C), cj = Math.floor((z - z0) / C);
      for (const reach of [3, 8, 20]) {
        let sum = 0, k = 0;
        for (let b = -reach; b <= reach; b += 1) for (let a = -reach; a <= reach; a += 1) {
          const i = ci + a, j = cj + b;
          if (i < 0 || j < 0 || i >= w || j >= h) continue;
          const c = j * w + i;
          if (!(lowTop[c] > -1e9) && !(walkTop[c] > -1e9)) continue;
          // (By the walk itself, where there is one: the patch meets it.)
          sum += (is[c] === 2 && Math.abs(walkTop[c] - (lowTop[c] > -1e9 ? lowTop[c] + raise : walkTop[c])) < 0.08 ? walkTop[c] : lowTop[c] > -1e9 ? lowTop[c] + raise : walkTop[c]); k += 1;
        }
        if (k) { y = sum / k - S.under_m; break; }
      }
      memo.set(key, y ?? NaN);
      return y ?? NaN;
    };
    const loops = outlines(on, bw, bh).map((loop) => straighten(loop.map(([a, b]) => [x0 + (a + i0 - m) * C, z0 + (b + j0 - m) * C]), S.tolerance_m)).filter((l) => l.length >= 3);
    const area = (l) => l.reduce((t, p, i) => { const q = l[(i + 1) % l.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
    const inside = (p, l) => { let r = false; for (let i = 0, j = l.length - 1; i < l.length; j = i, i += 1) if ((l[i][1] > p[1]) !== (l[j][1] > p[1]) && p[0] < (l[j][0] - l[i][0]) * (p[1] - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) r = !r; return r; };
    const outers = loops.filter((l) => area(l) > 0), holes = loops.filter((l) => area(l) < 0), before = out.length;
    const tri = (a, b, c) => { if ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) > 0) [b, c] = [c, b]; for (const p of [a, b, c]) out.push(p[0], base(p[0], p[1]), p[1]); };
    // Every side longer than side_m halved, so two triangles that share one halve it alike.
    const split = (a, b, c) => {
      const L = [Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1])], k = L.indexOf(Math.max(...L));
      if (L[k] <= S.side_m) { tri(a, b, c); return; }
      const [p, q, r] = k === 0 ? [a, b, c] : k === 1 ? [b, c, a] : [c, a, b], mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      split(p, mid, r); split(mid, q, r);
    };
    for (const outer of outers) {
      const mine = holes.filter((l) => inside(l[0], outer)), points = [outer, ...mine].flat();
      for (const [a, b, c] of triangulate(outer, mine)) split(points[a], points[b], points[c]);
      for (const loop of [outer, ...mine]) loop.forEach((p, i) => {
        const q = loop[(i + 1) % loop.length], parts = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / S.side_m));
        for (let k = 0; k < parts; k += 1) {
          const a = [p[0] + (q[0] - p[0]) * k / parts, p[1] + (q[1] - p[1]) * k / parts], b = [p[0] + (q[0] - p[0]) * (k + 1) / parts, p[1] + (q[1] - p[1]) * (k + 1) / parts], ya = base(...a), yb = base(...b), F = S.face_m;
          out.push(a[0], ya, a[1], b[0], yb, b[1], b[0], yb - F, b[1], a[0], ya, a[1], b[0], yb - F, b[1], a[0], ya - F, a[1]);
        }
      });
    }
    if (out.length === before) continue;
    if (out.slice(before).some((v) => !Number.isFinite(v))) { out.length = before; continue; }
    const at = cells[cells.length >> 1], m2 = cells.length * C * C;
    made.pits += 1; made.m2 += m2;
    made.patches.push({ x: Math.round((x0 + (at % w + 0.5) * C) * 10) / 10, z: Math.round((z0 + (Math.floor(at / w) + 0.5) * C) * 10) / 10, m2: Math.round(m2 * 10) / 10, raise: Math.round(raise * 1000) / 1000 });
  }
  return { position: new Float32Array(out), ...made };
}
