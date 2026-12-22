// The water the export hands to Unreal's water system: the bay's shore and each inland body.
//
// The page draws its sea and ponds itself (the exporter leaves "water" and "beach" out, for
// Unreal to fill). What Unreal's Water plugin needs is where the water is and at what height: an
// ocean body along the shore, a lake for each pond or lagoon. The bay's extent comes from the
// page's own test (overWaterAt, the land/water grid its sea is drawn from) sampled every
// `step` metres and traced by marching squares; ponds come with their own rings and levels.
//
//   waterBodies({ isSea, inland, seaY }, bounds, { step }) ->
//     [{ kind: "ocean" | "lake", surface_y, outline: [[x, z], ...], area_m2 }]
//
// Coordinates are the tiles' own: glTF metres, x east, z south, y up. Pure functions, no page:
// tests/unreal_water.test.mjs.

//: Closed loops (each a list of [x, z]) round the cells where `inside(i, j)` is true, on an
//: nx x nz grid of samples spaced `step` from (x0, z0). Padded with outside, so every loop closes.
export function marchingLoops(inside, nx, nz, x0, z0, step) {
  const at = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && inside(i, j);
  // Edge midpoints are named by the edge: "h:i:j" from sample (i, j) to (i+1, j), "v:i:j" to (i, j+1).
  const next = new Map();
  const link = (a, b) => { next.set(a, b); };
  for (let j = -1; j < nz; j += 1) {
    for (let i = -1; i < nx; i += 1) {
      const c = (at(i, j) ? 1 : 0) | (at(i + 1, j) ? 2 : 0) | (at(i + 1, j + 1) ? 4 : 0) | (at(i, j + 1) ? 8 : 0);
      if (c === 0 || c === 15) continue;
      const top = `h:${i}:${j}`, right = `v:${i + 1}:${j}`, bottom = `h:${i}:${j + 1}`, left = `v:${i}:${j}`;
      switch (c) {
        case 1: link(left, top); break;
        case 2: link(top, right); break;
        case 3: link(left, right); break;
        case 4: link(right, bottom); break;
        case 5: link(left, top); link(right, bottom); break; // a saddle: kept apart
        case 6: link(top, bottom); break;
        case 7: link(left, bottom); break;
        case 8: link(bottom, left); break;
        case 9: link(bottom, top); break;
        case 10: link(top, right); link(bottom, left); break;
        case 11: link(bottom, right); break;
        case 12: link(right, left); break;
        case 13: link(right, top); break;
        case 14: link(top, left); break;
        default: break;
      }
    }
  }
  const point = (key) => {
    const [kind, si, sj] = key.split(":"), i = Number(si), j = Number(sj);
    return kind === "h" ? [x0 + (i + 0.5) * step, z0 + j * step] : [x0 + i * step, z0 + (j + 0.5) * step];
  };
  const loops = [];
  const seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let key = start;
    while (key !== undefined && !seen.has(key)) {
      seen.add(key);
      loop.push(point(key));
      key = next.get(key);
    }
    // Traced clockwise round water in x/z; turned so a shore is counter-clockwise (area > 0) and
    // land inside the water (a hole) clockwise.
    if (key === start && loop.length >= 3) loops.push(loop.reverse());
  }
  return loops;
}

//: Twice the signed area (x/z): positive counter-clockwise.
export function signedArea(loop) {
  let s = 0;
  for (let k = 0; k < loop.length; k += 1) {
    const [ax, az] = loop[k], [bx, bz] = loop[(k + 1) % loop.length];
    s += ax * bz - bx * az;
  }
  return s / 2;
}

function perpendicular(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 1e-9) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs(dx * (a[1] - p[1]) - dz * (a[0] - p[0])) / len;
}

function simplifyOpen(points, tolerance) {
  if (points.length < 3) return points.slice();
  let worst = 0, at = 0;
  for (let k = 1; k < points.length - 1; k += 1) {
    const d = perpendicular(points[k], points[0], points[points.length - 1]);
    if (d > worst) { worst = d; at = k; }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  const left = simplifyOpen(points.slice(0, at + 1), tolerance);
  return [...left.slice(0, -1), ...simplifyOpen(points.slice(at), tolerance)];
}

//: A closed loop with fewer points, none of the dropped ones more than `tolerance` from it.
export function simplifyLoop(loop, tolerance) {
  if (loop.length < 8) return loop.slice();
  // Split at the point farthest from the first, simplify both halves.
  let far = 0, best = -1;
  for (let k = 1; k < loop.length; k += 1) {
    const d = Math.hypot(loop[k][0] - loop[0][0], loop[k][1] - loop[0][1]);
    if (d > best) { best = d; far = k; }
  }
  const a = simplifyOpen(loop.slice(0, far + 1), tolerance);
  const b = simplifyOpen([...loop.slice(far), loop[0]], tolerance);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

const round = (v) => Math.round(v * 100) / 100;

//: Unreal's water bodies for an area. `isSea(x, z)`: the page's sea there (not a pond);
//: `inland`: [{ level, rings: [[[x, z], ...]], name }]; `seaY`: the sea's surface.
/** Water cells grown by `cells` in every direction (a square: rows, then columns). */
function grown(grid, nx, nz, cells) {
  let from = grid;
  for (const along of ["row", "column"]) {
    const to = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
      if (!from[j * nx + i]) continue;
      for (let d = -cells; d <= cells; d += 1) {
        const ii = along === "row" ? i + d : i, jj = along === "row" ? j : j + d;
        if (ii >= 0 && ii < nx && jj >= 0 && jj < nz) to[jj * nx + ii] = 1;
      }
    }
    from = to;
  }
  return from;
}

/**
 * The water bodies over `bounds` ([x0, z0, x1, z1], metres). `grow` (metres) widens the sea
 * into the land: the page's sea test is coarser than its seawalls, and a shore that stops short
 * leaves the seabed bare at the wall, while water under the land is hidden by the land above it.
 */
/** The cells of `low` joined (four ways) to a cell of `seed`: the sea, and the ground at its level that meets it. */
function joined(seed, low, nx, nz) {
  const out = new Uint8Array(nx * nz), stack = [];
  for (let k = 0; k < seed.length; k += 1) if (seed[k]) { out[k] = 1; stack.push(k); }
  while (stack.length) {
    const k = stack.pop(), i = k % nx, j = (k - i) / nx;
    for (const [ii, jj] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const n = jj * nx + ii;
      if (ii >= 0 && ii < nx && jj >= 0 && jj < nz && !out[n] && low[n]) { out[n] = 1; stack.push(n); }
    }
  }
  return out;
}

//: The sea's cells over `bounds` (before growing): the page's sea, and the ground at its level
//: that joins it (isLow). [grid, nx, nz].
function seaCells({ isSea, isLow = null }, bounds, step) {
  const [x0, z0, x1, z1] = bounds;
  const nx = Math.max(1, Math.ceil((x1 - x0) / step)), nz = Math.max(1, Math.ceil((z1 - z0) / step));
  const grid = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
    grid[j * nx + i] = isSea(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step) ? 1 : 0;
  }
  if (!isLow) return [grid, nx, nz];
  const low = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j += 1) for (let i = 0; i < nx; i += 1) {
    low[j * nx + i] = isLow(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step) ? 1 : 0;
  }
  const wet = new Uint8Array(nx * nz);
  for (let k = 0; k < wet.length; k += 1) wet[k] = grid[k] && low[k];
  return [joined(wet, low, nx, nz), nx, nz];
}

//: What stands where the land meets the sea, for Unreal to build (water_setup.py): a stone wall
//: from the ground's edge down into the water where the land stands over it, sand where the page
//: lays sand at the sea's edge (``sandAt``: a mapped beach, low). Walked along the real waterline
//: (the sea before it is grown under the land), each point's land read `inland` metres in from it.
//: Where the line runs along the area's own edge (the sea going on past the tiles) nothing is built.
//:   -> [{ kind: "wall" | "sand", points: [[x, z, top_y], ...] }]
export function shoreRuns({ isSea, isLow = null, seaY, groundY, sandAt = () => false }, bounds,
                          { step = 2, tolerance = 0.6, inland = 2, minRun = 4, coping = 0.12, minRise = 0.35 } = {}) {
  const [x0, z0, x1, z1] = bounds;
  const [wet, nx, nz] = seaCells({ isSea, isLow }, bounds, step);
  const loops = marchingLoops((i, j) => wet[j * nx + i] === 1, nx, nz, x0 + step / 2, z0 + step / 2, step);
  const edge = step * 1.01;
  const inside = ([x, z]) => x > x0 + edge && x < x1 - edge && z > z0 + edge && z < z1 - edge;
  const runs = [];
  for (const loop of loops) {
    if (Math.abs(signedArea(loop)) < 8) continue;
    // Round water counter-clockwise (x, z as a plane): the land is on the right of the way along.
    const marks = loop.map((p, k) => {
      const a = loop[(k - 1 + loop.length) % loop.length], b = loop[(k + 1) % loop.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      const land = [p[0] + (dz / len) * inland, p[1] - (dx / len) * inland];
      if (!inside(p)) return null;
      if (sandAt(land[0], land[1])) return { kind: "sand", p, top: groundY(land[0], land[1]) };
      return { kind: "wall", p, top: Math.max(groundY(land[0], land[1]), seaY + minRise) + coping };
    });
    // Runs of one kind, starting where the kind changes (or the loop leaves the area), so none is
    // cut in two at the loop's arbitrary first point.
    let start = marks.findIndex((m, k) => m && (!marks[(k - 1 + marks.length) % marks.length]
      || marks[(k - 1 + marks.length) % marks.length].kind !== m.kind));
    if (start < 0) start = marks[0] ? 0 : -1;
    if (start < 0) continue;
    let run = null;
    for (let n = 0; n <= marks.length; n += 1) {
      const m = marks[(start + n) % marks.length];
      if (run && (!m || m.kind !== run.kind || n === marks.length)) {
        if (n === marks.length && m && m.kind === run.kind) run.marks.push(m);
        if (run.marks.length >= minRun) runs.push(run);
        run = null;
      }
      if (n === marks.length) break;
      if (m && !run) run = { kind: m.kind, marks: [] };
      if (m) run.marks.push(m);
    }
  }
  return runs.map(({ kind, marks }) => {
    // The tops evened along the run (a median of five), so one odd reading is no step in the wall.
    const tops = marks.map((_, k) => {
      const near = marks.slice(Math.max(0, k - 2), k + 3).map((m) => m.top).sort((a, b) => a - b);
      return near[Math.floor(near.length / 2)];
    });
    const kept = simplifyOpen(marks.map((m, k) => [m.p[0], m.p[1], k]), tolerance);
    return { kind, points: kept.map(([x, z, k]) => [round(x), round(z), round(tops[k])]) };
  });
}

export function waterBodies({ isSea, isLow = null, inland = [], seaY }, bounds, { step = 2, tolerance = 1.0, minArea = 150, grow = 0 } = {}) {
  const [x0, z0, x1, z1] = bounds;
  // The sea is the ground at its level that joins it; where the map says water but the ground
  // stands above the sea (a pier, a seawall's top) it is land.
  const [wetGrid, nx, nz] = seaCells({ isSea, isLow }, bounds, step);
  const sea0 = grow > 0 ? grown(wetGrid, nx, nz, Math.round(grow / step)) : wetGrid;
  const loops = marchingLoops((i, j) => sea0[j * nx + i] === 1, nx, nz, x0 + step / 2, z0 + step / 2, step);
  // Outer shores only (counter-clockwise round water); a hole is land in the water -- a pier's
  // footprint, a breakwater -- which the land's own meshes stand on.
  const sea = loops.map((l) => ({ loop: l, area: signedArea(l) })).filter((l) => l.area >= minArea);
  sea.sort((a, b) => b.area - a.area);
  const bodies = sea.map((s, n) => ({
    kind: n === 0 ? "ocean" : "lake",
    surface_y: round(seaY),
    outline: simplifyLoop(s.loop, tolerance).map(([x, z]) => [round(x), round(z)]),
    area_m2: Math.round(s.area),
  }));
  for (const water of inland) {
    for (const ring of water.rings || []) {
      const flat = ring.slice();
      const [p, q] = [flat[0], flat[flat.length - 1]];
      if (flat.length > 1 && Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6) flat.pop();
      if (flat.length < 3 || !flat.some(([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) continue;
      const area = Math.abs(signedArea(flat));
      if (area < 20) continue;
      const ccw = signedArea(flat) > 0 ? flat : flat.slice().reverse();
      bodies.push({ kind: "lake", surface_y: round(water.level), name: water.name || null,
                    outline: ccw.map(([x, z]) => [round(x), round(z)]), area_m2: Math.round(area) });
    }
  }
  return bodies;
}
