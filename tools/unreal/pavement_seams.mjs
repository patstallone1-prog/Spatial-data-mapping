// The pavement's seams closed, a tile at a time. The page lays its walks as strips, a street and a
// corner at a time, and two that meet at an angle can stop a finger's width apart, or leave a
// notch a hand across at the kerb: the browser's ground under them is close in colour, but in
// Unreal it is asphalt, and the corner the walker starts on had a black hole in it (2026-12-22:
// 38 such places in one ninety-metre square). Here every narrow gap shut in by pavement is laid by
// carrying on the slab beside it -- its own plane, its own squares, its own colour.
//
// Pure: positions in, positions out (tests/unreal_pavement_seams.test.mjs).

export const SEAMS = {
  //: The grid the pavement is drawn on to find them (m), and the widest gap closed (m).
  cell_m: 0.05, gap_m: 0.45,
  //: How much of a gap's edge must be pavement (a corner's own angle, open on its long side, is
  //: 0.59 at most), and how far the two sides may differ in height (a kerb up is not a seam).
  enclosed: 0.65, step_m: 0.06,
  //: A piece laps under its neighbours by this much, this far under them; its open side faces down
  //: to the road by this much (a kerb's height).
  lap_m: 0.03, under_m: 0.003, face_m: 0.17,
};

//: (x, z)'s weights on triangle ``o`` of ``p``'s three corners, in plan; past its edges they carry
//: on (one of them negative). Null for one with no plan area.
function weights(p, o, x, z) {
  const ax = p[o], az = p[o + 2], bx = p[o + 3], bz = p[o + 5], cx = p[o + 6], cz = p[o + 8];
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(d) < 1e-7) return null;
  const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
  return [a, b, 1 - a - b];
}
const flat = (p, o) => {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2], vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
  return l > 0 && Math.abs(ny) / l > 0.9;
};

/**
 * ``walks``: the pavement's parts, each with ``position`` (non-indexed, 9 numbers a triangle);
 * ``laid``: positions of what else is laid on purpose (a planted square, a ramp's pad): not a gap.
 * ``box``: [x0, z0, x1, z1]. Returns {pieces: [{part, tri, corners: [[x, y, z] x 4], up}], gaps, m2}: each
 * piece a quad carrying on triangle ``tri`` (its first number) of walks[part].
 */
export function closeSeams({ walks, laid = [], box }, S = SEAMS) {
  const C = S.cell_m, [x0, z0, x1, z1] = box, w = Math.ceil((x1 - x0) / C), h = Math.ceil((z1 - z0) / C);
  const top = new Int32Array(w * h), high = new Float32Array(w * h).fill(-Infinity), tris = [null];
  const draw = (p, each) => {
    for (let o = 0; o + 8 < p.length; o += 9) {
      if (!flat(p, o)) continue;
      const i0 = Math.max(0, Math.floor((Math.min(p[o], p[o + 3], p[o + 6]) - x0) / C)), i1 = Math.min(w - 1, Math.floor((Math.max(p[o], p[o + 3], p[o + 6]) - x0) / C));
      const j0 = Math.max(0, Math.floor((Math.min(p[o + 2], p[o + 5], p[o + 8]) - z0) / C)), j1 = Math.min(h - 1, Math.floor((Math.max(p[o + 2], p[o + 5], p[o + 8]) - z0) / C));
      if (i1 < i0 || j1 < j0) continue;
      const id = each(o);
      for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
        const q = weights(p, o, x0 + (i + 0.5) * C, z0 + (j + 0.5) * C);
        if (!q || q[0] < -1e-6 || q[1] < -1e-6 || q[2] < -1e-6) continue;
        const y = q[0] * p[o + 1] + q[1] * p[o + 4] + q[2] * p[o + 7], at = j * w + i;
        if (id < 0 ? !top[at] : y > high[at]) { high[at] = y; top[at] = id; }
      }
    }
  };
  walks.forEach((part, n) => draw(part.position, (o) => tris.push([n, o]) - 1));
  // (Laid on purpose where no pavement is over it.)
  for (const p of laid) draw(p, () => -1);
  // The runs of bare cells, along x and along z, between two pieces of pavement no further apart
  // than ``gap_m`` and level with each other: each cell to the nearer.
  const most = Math.round(S.gap_m / C), from = new Int32Array(w * h), width = new Uint8Array(w * h);
  const yOn = (id, x, z) => { const [n, o] = tris[id], p = walks[n].position, q = weights(p, o, x, z); return q[0] * p[o + 1] + q[1] * p[o + 4] + q[2] * p[o + 7]; };
  const runs = (count, length, at) => {
    for (let a = 0; a < count; a += 1) {
      let last = -1;
      for (let b = 0; b < length; b += 1) {
        const k = at(a, b);
        if (!top[k]) continue;
        const n = b - last - 1;
        if (last >= 0 && n > 0 && n <= most && top[k] > 0 && top[at(a, last)] > 0) {
          const L = at(a, last), m = at(a, last + 1 + (n >> 1)), x = x0 + ((m % w) + 0.5) * C, z = z0 + (Math.floor(m / w) + 0.5) * C;
          if (Math.abs(yOn(top[L], x, z) - yOn(top[k], x, z)) <= S.step_m) for (let c = last + 1; c < b; c += 1) {
            const q = at(a, c);
            if (!from[q] || n < width[q]) { from[q] = c - last <= b - c ? top[L] : top[k]; width[q] = n; }
          }
        }
        last = b;
      }
    }
  };
  runs(h, w, (j, i) => j * w + i);
  runs(w, h, (i, j) => j * w + i);
  // Each gap kept where pavement is round enough of it.
  const seen = new Uint8Array(w * h), out = { pieces: [], gaps: 0, m2: 0 };
  const quad = (id, corners, up) => out.pieces.push({ part: tris[id][0], tri: tris[id][1], corners, up });
  for (let k = 0; k < from.length; k += 1) {
    if (!from[k] || seen[k]) continue;
    const cells = [k]; seen[k] = 1;
    let paved = 0, open = 0;
    for (let c = 0; c < cells.length; c += 1) {
      const q = cells[c], i = q % w;
      for (const [r, ok] of [[q - 1, i > 0], [q + 1, i < w - 1], [q - w, q >= w], [q + w, q + w < from.length]]) {
        if (!ok) continue;
        if (from[r]) { if (!seen[r]) { seen[r] = 1; cells.push(r); } } else if (top[r] > 0) paved += 1; else open += 1;
      }
    }
    if (paved < S.enclosed * (paved + open)) { for (const q of cells) from[q] = 0; continue; }
    out.gaps += 1; out.m2 += cells.length * C * C;
  }
  const L = S.lap_m, y = (id, x, z, down = 0) => yOn(id, x, z) - S.under_m - down;
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
    const id = from[j * w + i];
    if (!id) continue;
    let e = i;
    while (e + 1 < w && from[j * w + e + 1] === id) e += 1;
    const xa = x0 + i * C, xb = x0 + (e + 1) * C, za = z0 + j * C, zb = za + C;
    // (Lapped under the pavement beside it, not out over the road.)
    const bare = (q, ok) => ok && !from[q] && !(top[q] > 0);
    const west = bare(j * w + i - 1, i > 0), east = bare(j * w + e + 1, e + 1 < w), l = xa - (west ? 0 : L), r = xb + (east ? 0 : L);
    let north = false, south = false;
    for (let c = i; c <= e; c += 1) { north ||= bare((j - 1) * w + c, j > 0); south ||= bare((j + 1) * w + c, j + 1 < h); }
    const n = za - (north ? 0 : L), s = zb + (south ? 0 : L), P = (x, z, down = 0) => [x, y(id, x, z, down), z], F = S.face_m;
    quad(id, [P(l, n), P(l, s), P(r, s), P(r, n)], true);
    if (west) quad(id, [P(l, n), P(l, n, F), P(l, s, F), P(l, s)], false);
    if (east) quad(id, [P(r, s), P(r, s, F), P(r, n, F), P(r, n)], false);
    if (north) quad(id, [P(r, n), P(r, n, F), P(l, n, F), P(l, n)], false);
    if (south) quad(id, [P(l, s), P(l, s, F), P(r, s, F), P(r, s)], false);
    i = e;
  }
  return out;
}

//: The pieces of one part as attribute arrays (non-indexed), each corner's values carried on from
//: the triangle it extends: ``attributes`` {name: {array, itemSize}}. A colour is kept within its
//: triangle's own; a normal is worked out from the piece.
export function seamAttributes(pieces, attributes) {
  const p = attributes.position.array, out = Object.fromEntries(Object.keys(attributes).map((name) => [name, []]));
  for (const { tri, corners } of pieces) for (const ids of [[0, 1, 2], [0, 2, 3]]) {
    const [a, b, c] = ids.map((i) => corners[i]), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    for (const q of [a, b, c]) {
      const k = weights(p, tri, q[0], q[2]), held = k.map((t) => Math.max(0, t)), sum = held[0] + held[1] + held[2];
      for (const [name, { array, itemSize }] of Object.entries(attributes)) {
        if (name === "position") { out.position.push(...q); continue; }
        if (name === "normal") { out.normal.push(n[0] / l, n[1] / l, n[2] / l); continue; }
        const t = name.startsWith("uv") ? k : held.map((s) => s / sum), at = (tri / 3) * itemSize;
        for (let d = 0; d < itemSize; d += 1) out[name].push(t[0] * array[at + d] + t[1] * array[at + itemSize + d] + t[2] * array[at + 2 * itemSize + d]);
      }
    }
  }
  return out;
}
