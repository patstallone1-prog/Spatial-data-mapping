// The curb ramp under every crossing's pad (docs/103): the pavement let down to the street so
// the warning pad lies level with the road, and sloped back up to the footway behind it.
//
// Its shape is drawn in the walk itself, a grey a shade off the walk's: its inner line is where the
// footway first starts down, and its sides flare out to the kerb. Two crossings' pads close
// together at one corner share one shape, let down to the street between them and sloping up both
// ways; never more than two, one pad is never two crossings', and shapes never overlap.
//
// Pure: page x/z in metres; the page (module 19) gives the room each pad has behind it and lowers
// and cuts its walk meshes by these shapes.

export const RAMP = {
  road_m: 0.35,        // the shape reaches this far into the road (the kerb's own face is in it)
  level_back_m: 0.12,  // level ground behind the pad's back edge before the slope starts
  side_m: 0.15,        // level ground either side of the pad
  slope_m: 1.8,        // the slope up to the footway (six inches at one in twelve)
  slope_min_m: 0.6,    // the shortest slope drawn where the walk is shallow
  flare_m: 0.6,        // the flared sides, out along the kerb either side
  walk_keep_m: 0.6,    // footway left level behind a ramp, where the walk is shallow
  join_gap_m: 0.8,     // two shapes nearer than this (or overlapping) become one
  most_pads: 2,        // pads one shape may hold
  square_m: 0.9144,    // the walk's squares (three feet), counted from the kerb's lip
  lip_m: 0.1524,       // the kerb's top (six inches)
  kerb_search_m: 3.0,  // how far back from a pad its kerb is looked for
};

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

//: The convex hull of points, counter-clockwise (x to the right, z up the page's second axis).
export function hull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const half = (seq) => {
    const out = [];
    for (const p of seq) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out;
  };
  return half(pts).slice(0, -1).concat(half(pts.slice().reverse()).slice(0, -1));
}

//: Whether (x, z) is inside convex counter-clockwise polygon P (its edge counts, within eps).
export function inConvex(x, z, P, eps = 1e-9) {
  for (let i = 0; i < P.length; i += 1) {
    const a = P[i], b = P[(i + 1) % P.length];
    if ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) < -eps) return false;
  }
  return true;
}

function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], ll = dx * dx + dz * dz;
  const t = ll ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / ll)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
//: The distance from (x, z) to polygon P's edge.
export function edgeDist(x, z, P) {
  let d = Infinity;
  for (let i = 0; i < P.length; i += 1) d = Math.min(d, segDist(x, z, P[i], P[(i + 1) % P.length]));
  return d;
}

//: Whether two convex polygons overlap, or come within ``gap`` of each other (separating axes).
export function convexMeet(A, B, gap = 0) {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i += 1) {
      const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(L > 1e-9)) continue;
      const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      const span = (Q) => { let lo = Infinity, hi = -Infinity; for (const q of Q) { const v = q[0] * nx + q[1] * nz; lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
      const [a0, a1] = span(A), [b0, b1] = span(B);
      if (a1 + gap < b0 || b1 + gap < a0) return false;
    }
  }
  return true;
}

//: One pad's ramp: ``pad`` is the pad's frame (module 09: corners, width, depth, outX/outZ out of
//: the road into the walk, acrossX/acrossZ along the kerb); ``room(s)`` true while the walk goes on
//: ``s`` m in from the kerb. { level, shape, inner, pads: [pad] } or null where the walk has no room.
//: ``onWalk(x, z)``, where given, finds the kerb itself: back from the pad's front edge along its
//: crossing to where the walk ends (a pad stepped in from its crossing's mapped end, or along it
//: clear of another's, is further from the kerb than ``setback``).
export function rampOf(pad, room, R = RAMP, setback = 0.18, onWalk = null) {
  const ux = pad.outX, uz = pad.outZ, vx = pad.acrossX, vz = pad.acrossZ;
  const [a, b] = pad.corners;
  const fx = (a[0] + b[0]) / 2, fz = (a[1] + b[1]) / 2;
  if (onWalk && onWalk(fx + ux * 0.05, fz + uz * 0.05)) {
    let s = 0;
    while (s < R.kerb_search_m && onWalk(fx - ux * (s + 0.05), fz - uz * (s + 0.05))) s += 0.05;
    if (s < R.kerb_search_m) setback = s;
  }
  const kx = fx - ux * setback, kz = fz - uz * setback;
  const levelEnd = setback + pad.depth + R.level_back_m;
  // How deep the walk is behind the pad.
  let avail = 0;
  for (let s = 0.3; s <= levelEnd + R.slope_m + R.walk_keep_m + 1e-9; s += 0.1) { if (!room(kx + ux * s, kz + uz * s)) break; avail = s; }
  if (avail < levelEnd + 0.2) return null;
  const slope = Math.max(Math.min(R.slope_m, avail - levelEnd - R.walk_keep_m), Math.min(R.slope_min_m, avail - levelEnd));
  // Its inner line on a joint of the walk's squares where one is near enough (the squares are
  // counted from the kerb's lip), else exactly where the slope starts.
  let inner = levelEnd + slope;
  const n = Math.round((inner - R.lip_m) / R.square_m), onJoint = R.lip_m + n * R.square_m;
  if (onJoint >= levelEnd + Math.min(R.slope_min_m, slope) && onJoint <= avail && Math.abs(onJoint - inner) <= R.square_m / 2) inner = onJoint;
  const half = pad.width / 2 + R.side_m, flare = R.flare_m;
  const at = (u, v) => [kx + ux * u + vx * v, kz + uz * u + vz * v];
  const ccw = (P) => (P.length > 2 && cross(P[0], P[1], P[2]) < 0 ? P.slice().reverse() : P);
  const level = ccw([at(-R.road_m, -half), at(-R.road_m, half), at(levelEnd, half), at(levelEnd, -half)]);
  const shape = ccw([at(-R.road_m, -half - flare), at(-R.road_m, half + flare), at(inner, half), at(inner, -half)]);
  return { level: hull(level), shape: hull(shape), inner, kerb: [kx, kz], pads: [pad] };
}

//: The ramps as shapes: two whose shapes meet (or nearly) become one, holding both pads, its
//: level ground and its shape the hulls of theirs -- unless the joined shape would take in another
//: pad. A shape that still meets an earlier one is left out (its pad keeps the kerb's height).
export function joinRamps(ramps, R = RAMP) {
  const out = [];
  const allPads = ramps.flatMap((r) => r.pads);
  const used = new Set();
  for (let i = 0; i < ramps.length; i += 1) {
    if (used.has(i)) continue;
    let mine = ramps[i];
    for (let j = i + 1; j < ramps.length && mine.pads.length < R.most_pads; j += 1) {
      if (used.has(j) || !convexMeet(mine.shape, ramps[j].shape, R.join_gap_m)) continue;
      const shape = hull(mine.shape.concat(ramps[j].shape));
      const pads = mine.pads.concat(ramps[j].pads);
      // (Never over a third crossing's pad.)
      if (allPads.some((p) => !pads.includes(p) && p.corners.some(([x, z]) => inConvex(x, z, shape, 1e-6)))) continue;
      mine = { level: hull(mine.level.concat(ramps[j].level)), shape, inner: Math.max(mine.inner, ramps[j].inner), kerb: mine.kerb, pads };
      used.add(j);
    }
    used.add(i);
    if (out.some((o) => convexMeet(o.shape, mine.shape, 0))) { mine.dropped = true; continue; }
    out.push(mine);
  }
  return out;
}

//: The height of the walk at (x, z) on ramp ``r``, from its height ``y`` before (the footway's):
//: the gutter on the level ground, rising to ``y`` at the shape's edge; null outside the shape.
export function rampHeight(r, x, z, y, gutter) {
  if (!inConvex(x, z, r.shape, 1e-6)) return null;
  if (inConvex(x, z, r.level, 1e-9)) return gutter;
  const dl = edgeDist(x, z, r.level), ds = edgeDist(x, z, r.shape);
  const t = dl + ds > 1e-9 ? dl / (dl + ds) : 1;
  return gutter + (y - gutter) * t;
}

//: A polygon (a list of points, each { p: [x, z], ...rest }) cut by convex counter-clockwise
//: ``shape``: { inside: polygon or null, outside: [polygons] }. ``lerp(a, b, t)`` makes the point
//: between two at t (so every attribute a vertex carries is carried across the cut).
export function clipByShape(poly, shape, lerp) {
  const outside = [];
  let cur = poly;
  for (let i = 0; i < shape.length && cur.length >= 3; i += 1) {
    const a = shape[i], b = shape[(i + 1) % shape.length];
    const side = (q) => (b[0] - a[0]) * (q.p[1] - a[1]) - (b[1] - a[1]) * (q.p[0] - a[0]);
    const inn = [], out = [];
    for (let k = 0; k < cur.length; k += 1) {
      const P = cur[k], Q = cur[(k + 1) % cur.length], sp = side(P), sq = side(Q);
      if (sp >= 0) inn.push(P); else out.push(P);
      if ((sp >= 0) !== (sq >= 0)) { const m = lerp(P, Q, sp / (sp - sq)); inn.push(m); out.push(m); }
    }
    if (out.length >= 3 && Math.abs(area(out)) > 1e-8) outside.push(out);
    cur = inn;
  }
  return { inside: cur.length >= 3 && Math.abs(area(cur)) > 1e-8 ? cur : null, outside };
}
function area(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) { const a = poly[i].p, b = poly[(i + 1) % poly.length].p; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
