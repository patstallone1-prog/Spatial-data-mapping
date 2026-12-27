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
  kerb_out_m: 0.05,    // the shape's natural side: just out past the kerb's face, in the road
  same_kerb_deg: 25,   // two pads' kerbs this near parallel are one kerb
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
//: ``s`` m in from the kerb. { level, shape, rise, inner, pads: [pad] } or null where the walk has
//: no room. ``onWalk(x, z)``, where given, finds the kerb itself: back from the pad's front edge
//: along its crossing to where the walk ends (a pad stepped in from its crossing's mapped end, or
//: along it clear of another's, is further from the kerb than ``setback``).
//:
//: Its shape is the kerb -- its natural side, where the walk ends anyway -- and exactly three sides
//: of its own (``rise``, the lines the walk rises to): the two flares out along the kerb, and the
//: inner line behind the pad where the footway first starts down. Only those three are risen to.
export function rampOf(pad, room, R = RAMP, setback = 0.18, onWalk = null) {
  const setback0 = setback;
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
  const half = pad.width / 2 + R.side_m, flare = R.flare_m, e = R.kerb_out_m;
  const at = (u, v) => [kx + ux * u + vx * v, kz + uz * u + vz * v];
  const level = hull([at(-e, -half), at(-e, half), at(levelEnd, half), at(levelEnd, -half)]);
  const shape = hull([at(-e, -half - flare), at(-e, half + flare), at(inner, half), at(inner, -half)]);
  const rise = [[at(-e, half + flare), at(inner, half)], [at(inner, half), at(inner, -half)], [at(inner, -half), at(-e, -half - flare)]];
  return { level, shape, rise, inner, levelEnd, slope: inner - levelEnd, half, kerb: [kx, kz], out: [ux, uz], across: [vx, vz], pads: [pad],
    remake: (R2) => rampOf(pad, room, R2, setback0, onWalk) };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const unit = (a) => { const L = Math.hypot(a[0], a[1]) || 1; return [a[0] / L, a[1] / L]; };

//: Two pads' ramps as one shape, or null where they do not make one. Always the kerb and exactly
//: three sides of its own: a flare from each far end and one inner line behind both pads -- along
//: one kerb, the inner line parallel to it; round a corner, straight across behind the two (square
//: to the corner's bisector), so the corner between them is let down to the street and slopes up
//: both ways, as tight to them as the slope allows: never the whole corner. Every point of its
//: rising sides must be on the walk (``room``).
export function joinTwo(A, B, R = RAMP, room = null) {
  const e = R.kerb_out_m, onRoom = (p) => !room || room(p[0], p[1]);
  const slope = Math.min(A.slope, B.slope);
  const along = dot(A.out, B.out);
  // (Sampled along each side, short of its kerb end, which is just out in the road.)
  const fits = (rise) => rise.every(([p, q]) => [0.1, 0.25, 0.5, 0.75, 0.9].every((t) => onRoom([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])));
  if (along > Math.cos(R.same_kerb_deg * Math.PI / 180)) {
    // Along one kerb, in A's frame.
    const vOf = (p) => dot(sub(p, A.kerb), A.across), uOf = (p) => dot(sub(p, A.kerb), A.out);
    const corners = A.level.concat(B.level);
    const vmin = Math.min(...corners.map(vOf)), vmax = Math.max(...corners.map(vOf));
    const levelEnd = Math.max(...corners.map(uOf));
    const inner = Math.min(A.inner, B.inner);
    if (inner < levelEnd + Math.min(R.slope_min_m, slope) - 1e-9) return null;
    const at = (u, v) => [A.kerb[0] + A.out[0] * u + A.across[0] * v, A.kerb[1] + A.out[1] * u + A.across[1] * v];
    const rise = [[at(-e, vmax + R.flare_m), at(inner, vmax)], [at(inner, vmax), at(inner, vmin)], [at(inner, vmin), at(-e, vmin - R.flare_m)]];
    if (!fits(rise)) return null;
    return { level: hull(corners), shape: hull(rise.flat()), rise, inner, levelEnd, slope: inner - levelEnd, half: (vmax - vmin) / 2,
      kerb: A.kerb, out: A.out, across: A.across, pads: A.pads.concat(B.pads) };
  }
  if (along < -0.5) return null;        // facing each other: two sides of a narrow island
  // Round a corner: where the two kerbs (just out in the road, past their faces) meet.
  const pA = [A.kerb[0] - A.out[0] * e, A.kerb[1] - A.out[1] * e], pB = [B.kerb[0] - B.out[0] * e, B.kerb[1] - B.out[1] * e];
  const den = A.across[0] * B.across[1] - A.across[1] * B.across[0];
  if (Math.abs(den) < 1e-6) return null;
  const w = sub(pB, pA), t = (w[0] * B.across[1] - w[1] * B.across[0]) / den;
  const C = [pA[0] + A.across[0] * t, pA[1] + A.across[1] * t];
  const mid = unit([A.out[0] + B.out[0], A.out[1] + B.out[1]]);
  // Level: both pads' level ground and the corner between them.
  const level = hull(A.level.concat(B.level, [C]));
  // The inner line: square to the bisector, the slope behind the level ground's furthest point.
  const innerD = Math.max(...level.map((q) => dot(sub(q, C), mid))) + slope;
  // Each pad's way along its kerb from the corner, how far along its level ground runs, its far
  // flare's end on the kerb, and where its far side meets the inner line.
  const side = (P) => {
    const dir0 = Math.sign(dot(sub(P.kerb, C), P.across)) || 1, dir = [P.across[0] * dir0, P.across[1] * dir0];
    const d = Math.max(...P.level.map((q) => dot(sub(q, C), dir)));
    const k = dot(P.out, mid);
    if (!(k > 0.2)) return null;
    const s = (innerD - d * dot(dir, mid)) / k;
    if (!(s > 0)) return null;
    return { kerbEnd: [C[0] + dir[0] * (d + R.flare_m), C[1] + dir[1] * (d + R.flare_m)], inner: [C[0] + dir[0] * d + P.out[0] * s, C[1] + dir[1] * d + P.out[1] * s] };
  };
  const sA = side(A), sB = side(B);
  if (!sA || !sB) return null;
  const rise = [[sA.kerbEnd, sA.inner], [sA.inner, sB.inner], [sB.inner, sB.kerbEnd]];
  const shape = hull([C, sA.kerbEnd, sA.inner, sB.inner, sB.kerbEnd]);
  // (Convex, with the corner and both far ends on it: else it is not one shape.)
  if (shape.length !== 5 || !level.every(([x, z]) => inConvex(x, z, shape, 1e-6))) return null;
  if (!fits(rise)) return null;
  return { level, shape, rise, inner: innerD, levelEnd: innerD - slope, slope, half: 0,
    kerb: C, out: mid, across: [-mid[1], mid[0]], pads: A.pads.concat(B.pads), corner: true };
}

//: The ramps as shapes: two whose shapes meet (or nearly) become one (joinTwo), holding both pads
//: -- unless the joined shape would take in another pad, or has no room. Two that meet and cannot
//: be one are each made smaller (``remake``: the shortest slope, the narrowest flares) until they
//: are apart; only a ramp that still meets an earlier one is left out (its pad keeps the kerb's
//: height), and counted.
export function joinRamps(ramps, R = RAMP, room = null) {
  const out = [];
  const allPads = ramps.flatMap((r) => r.pads);
  const used = new Set();
  const small = { ...R, slope_m: R.slope_min_m, walk_keep_m: 0, flare_m: R.side_m };
  const smaller = (r) => (r.remake ? r.remake(small) || r : r);
  // The largest of a ramp's smaller makes that ``fits``, else its smallest: the short slope first, its flares
  // narrowed only as far as they must be (at their narrowest a flare is a step, docs/183).
  const FLARES = [R.flare_m, (R.flare_m + R.side_m) / 2, R.side_m];
  const apart = (r, fits) => {
    if (r.remake) for (const flare_m of FLARES) { const made = r.remake({ ...small, flare_m }); if (made && fits(made)) return made; }
    return smaller(r);
  };
  const takesIn = (joined) => allPads.some((p) => !joined.pads.includes(p) && p.corners.some(([x, z]) => inConvex(x, z, joined.shape, 1e-6)));
  for (let i = 0; i < ramps.length; i += 1) {
    if (used.has(i)) continue;
    let mine = ramps[i];
    for (let j = i + 1; j < ramps.length && mine.pads.length < R.most_pads; j += 1) {
      if (used.has(j) || !convexMeet(mine.shape, ramps[j].shape, R.join_gap_m)) continue;
      let joined = joinTwo(mine, ramps[j], R, room);
      // (Shorter slopes first, the flares kept as wide as they fit: at once at their narrowest they
      // were a step of a kerb's height in a hand's width beside the pad, docs/183.)
      for (const flare_m of FLARES) {
        if ((joined && !takesIn(joined)) || mine.pads.length !== 1) break;
        const less = { ...small, flare_m }, made = (r) => (r.remake ? r.remake(less) || r : r);
        joined = joinTwo(made(mine), made(ramps[j]), less, room);
      }
      if (!joined || takesIn(joined)) continue;
      mine = joined;
      used.add(j);
    }
    used.add(i);
    const meets = (r, k = -1) => out.some((o, n) => n !== k && convexMeet(o.shape, r.shape, 0));
    if (meets(mine)) mine = apart(mine, (r) => !meets(r));
    if (meets(mine)) {
      // The earlier one made smaller too, where that parts them.
      const k = out.findIndex((o) => convexMeet(o.shape, mine.shape, 0)), fits = (r) => !meets(r, k) && !convexMeet(r.shape, mine.shape, 0);
      const other = apart(out[k], fits);
      if (!meets(mine, k) && fits(other)) out[k] = other;
      else { mine.dropped = true; continue; }
    }
    out.push(mine);
  }
  return out;
}

//: The height of the walk at (x, z) on ramp ``r``, from its height ``y`` before (the footway's):
//: the gutter on the level ground, rising to ``y`` at its three sides (never at the kerb, its
//: natural side); null outside the shape.
export function rampHeight(r, x, z, y, gutter) {
  if (!inConvex(x, z, r.shape, 1e-6)) return null;
  if (inConvex(x, z, r.level, 1e-9)) return gutter;
  const dl = edgeDist(x, z, r.level);
  let ds = Infinity;
  for (const [p, q] of r.rise) ds = Math.min(ds, segDist(x, z, p, q));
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
