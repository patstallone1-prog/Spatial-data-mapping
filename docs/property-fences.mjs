// Fences on property lines (docs/property-fences.json, tools/build_property_fences.py): which
// stretches of a line actually carry fence once the buildings and streets standing there are
// known, and where its gates are.
//
// A gate that was surveyed or mapped is kept where it is. The rest are inferred, and only have to
// be logical: on the side people arrive from (the page scores each spot: beside a footway, facing
// a street, not at a corner), never two side by side (GATE.min_apart_m), and never further apart
// along one fence than GATE.max_between_m -- a long fence has several.
//
// Everything is in the page's flat metres ([x, z]); nothing here touches the scene.

export const GATE = {
  //: The most fence between two ways in (m): a longer stretch gets another gate.
  max_between_m: 80,
  //: No two gates nearer than this (m, in a straight line).
  min_apart_m: 15,
  //: A gate stands this far from a fence's end or a corner of it at least (m).
  corner_m: 2.5,
  //: A recorded gate further than this from any fence drawn is not one of this fence's (m).
  snap_m: 5,
  walk_w: 1.5,
  drive_w: 6,
  //: The shortest fence that gets a gate of its own (m).
  least_fence_m: 6,
};

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

//: A polyline's length and the running length at each point.
function measure(points) {
  const s = [0];
  for (let i = 1; i < points.length; i += 1) s.push(s[i - 1] + dist(points[i - 1], points[i]));
  return s;
}
//: The point `d` along a measured polyline, and the way it runs there ([x, z, ux, uz]).
export function pointAlong(points, s, d) {
  const total = s[s.length - 1];
  const at = Math.max(0, Math.min(total, d));
  let i = 1;
  while (i < s.length - 1 && s[i] < at) i += 1;
  const span = s[i] - s[i - 1] || 1, t = (at - s[i - 1]) / span, a = points[i - 1], b = points[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / span, (b[1] - a[1]) / span];
}

//: The stretches of `lines` (polylines; a ring is one that ends where it began) that carry fence:
//: walked a `step` at a time, a sample is fence unless `blocked(x, z, ux, uz)` says something else
//: is the barrier there (a building's wall, a roadway, a fence already drawn). Stretches shorter
//: than `least` are dropped; a gap shorter than `bridge` between two stretches is closed.
export function fenceRuns(lines, { blocked = () => false, step = 1, least = 2, bridge = 2.2 } = {}) {
  const runs = [];
  for (const line of lines) {
    if (!line || line.length < 2) continue;
    const s = measure(line), total = s[s.length - 1];
    if (!(total > least)) continue;
    const n = Math.max(1, Math.round(total / step)), marks = [];
    for (let k = 0; k <= n; k += 1) {
      const d = (k / n) * total, [x, z, ux, uz] = pointAlong(line, s, d);
      marks.push({ d, free: !blocked(x, z, ux, uz) });
    }
    // Stretches of free samples, as [from, to] along the line.
    let spans = [], from = null;
    for (let k = 0; k < marks.length; k += 1) {
      if (marks[k].free && from === null) from = marks[k].d;
      if ((!marks[k].free || k === marks.length - 1) && from !== null) {
        const to = marks[k].free ? marks[k].d : marks[k - 1].d;
        spans.push([from, to]); from = null;
      }
    }
    const joined = [];
    for (const span of spans) {
      const last = joined[joined.length - 1];
      if (last && span[0] - last[1] <= bridge) last[1] = span[1]; else joined.push(span.slice());
    }
    const closed = dist(line[0], line[line.length - 1]) < 0.01;
    // The line's own corners inside a stretch are kept: a fence turns where its line turns.
    const stretch = (a, b) => {
      const pts = [pointAlong(line, s, a).slice(0, 2)];
      for (let i = 1; i < line.length - 1; i += 1) if (s[i] > a + 0.05 && s[i] < b - 0.05) pts.push(line[i]);
      pts.push(pointAlong(line, s, b).slice(0, 2));
      return pts;
    };
    // Round a ring, the stretch that ends where the ring began and the one that begins there are one.
    let wrap = null;
    if (closed && joined.length > 1 && joined[0][0] <= 1e-6 && joined[joined.length - 1][1] >= total - 1e-6) wrap = [joined.pop(), joined.shift()];
    if (wrap && wrap[0][1] - wrap[0][0] + wrap[1][1] - wrap[1][0] >= least) {
      const head = stretch(wrap[0][0], wrap[0][1]), tail = stretch(wrap[1][0], wrap[1][1]);
      runs.push({ points: [...head, line[0], ...tail.slice(1)].filter((p, i, all) => !i || dist(p, all[i - 1]) > 1e-9), whole: false });
    }
    for (const [a, b] of joined) {
      if (b - a < least) continue;
      runs.push({ points: stretch(a, b), whole: closed && a <= 1e-6 && b >= total - 1e-6 });
    }
  }
  return runs;
}

//: Where a run turns by more than a little: gates keep clear of those (and of its ends).
function corners(points, s) {
  const out = [];
  for (let i = 1; i < points.length - 1; i += 1) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
    const turn = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
    if (turn > 0.5) out.push(s[i]);
  }
  return out;
}

//: The gates of one property's fence.
//:
//: `runs` are fenceRuns' (each `{ points, whole }`); `known` the recorded gates (`{ x, z, w }`);
//: `score(x, z, ux, uz)` how good a place for a way in a spot is (higher is better; -Infinity
//: never) -- the page's knowledge of footways, streets and doors. Returns `{ run, at, w, x, z,
//: basis }` (``at``: metres along that run), recorded ones first.
export function placeGates(runs, { known = [], score = () => 0, rules = GATE, drive = false } = {}) {
  const R = { ...GATE, ...rules }, gates = [];
  const M = runs.map((run) => { const s = measure(run.points); return { s, total: s[s.length - 1], corners: corners(run.points, s) }; });
  const fenceLength = M.reduce((a, m) => a + m.total, 0);
  if (!(fenceLength >= R.least_fence_m)) return gates;
  const apart = (x, z, least = R.min_apart_m) => gates.every((g) => Math.hypot(g.x - x, g.z - z) >= least);
  const fits = (i, at, w) => {
    const m = M[i], clear = R.corner_m + w / 2;
    // (A fence all the way round has no ends to keep clear of.)
    if (!runs[i].whole && (at < clear || at > m.total - clear)) return false;
    return m.corners.every((c) => Math.abs(c - at) >= clear);
  };
  // Recorded gates: on the fence where they were recorded, the first of any two side by side.
  for (const k of known) {
    let best = null;
    runs.forEach((run, i) => {
      const m = M[i];
      for (let d = 0; d <= m.total; d += 0.5) {
        const [x, z] = pointAlong(run.points, m.s, d), off = Math.hypot(x - k.x, z - k.z);
        if (off <= R.snap_m && (!best || off < best.off)) best = { off, run: i, at: d, x, z };
      }
    });
    const w = Math.max(1, Math.min(R.drive_w, k.w || R.walk_w));
    if (best && apart(best.x, best.z, Math.max(3, w))) gates.push({ run: best.run, at: best.at, w, x: best.x, z: best.z, basis: "recorded", src: k.src });
  }
  const width = drive ? R.drive_w : R.walk_w;
  // The best spot of a stretch [from, to] of run i that is clear of corners and of other gates.
  const bestIn = (i, from, to) => {
    let best = null;
    const run = runs[i], m = M[i];
    for (let d = from; d <= to; d += 1) {
      if (!fits(i, d, width)) continue;
      const [x, z, ux, uz] = pointAlong(run.points, m.s, d);
      if (!apart(x, z)) continue;
      const v = score(x, z, ux, uz);
      if (!(v > -Infinity)) continue;
      // (Equal scores: the middle of the stretch, so a lone gate is not at one end.)
      const mid = -Math.abs(d - (from + to) / 2) * 1e-3;
      if (!best || v + mid > best.v) best = { v: v + mid, at: d, x, z };
    }
    return best;
  };
  // No way in at all: the best place anywhere on the fence.
  if (!gates.length) {
    let best = null;
    runs.forEach((_, i) => { const b = bestIn(i, 0, M[i].total); if (b && (!best || b.v > best.v)) best = { ...b, run: i }; });
    if (best) gates.push({ run: best.run, at: best.at, w: width, x: best.x, z: best.z, basis: "inferred_best_approach" });
  }
  // Then no stretch of fence longer than the most allowed between two ways in.
  for (let guard = 0; guard < 200; guard += 1) {
    let worst = null;
    runs.forEach((run, i) => {
      const m = M[i], cuts = gates.filter((g) => g.run === i).map((g) => g.at).sort((a, b) => a - b);
      const marks = run.whole && cuts.length ? [...cuts, cuts[0] + m.total] : [0, ...cuts, m.total];
      for (let k = 1; k < marks.length; k += 1) {
        const len = marks[k] - marks[k - 1];
        if (len > R.max_between_m && (!worst || len > worst.len)) worst = { len, run: i, from: marks[k - 1], to: marks[k] };
      }
    });
    if (!worst) break;
    const m = M[worst.run], quarter = worst.len / 4;
    // (A ring's stretch may run past its start: looked for in two pieces.)
    const pieces = worst.to > m.total ? [[worst.from + quarter, Math.min(m.total, worst.to - quarter)], [0, worst.to - m.total - quarter]] : [[worst.from + quarter, worst.to - quarter]];
    let best = null;
    for (const [a, b] of pieces) { if (b < a) continue; const q = bestIn(worst.run, a, b); if (q && (!best || q.v > best.v)) best = q; }
    if (!best) {
      // Nowhere scored in the middle half: the middle itself, if it is clear of the others.
      const mid = ((worst.from + worst.to) / 2) % m.total, [x, z] = pointAlong(runs[worst.run].points, m.s, mid);
      if (!apart(x, z, 3)) break;
      best = { at: mid, x, z };
    }
    gates.push({ run: worst.run, at: best.at, w: width, x: best.x, z: best.z, basis: "inferred_max_fence_between" });
  }
  return gates;
}

//: A run with its gates cut out of it: the stretches of fence left (`panels`, polylines) and each
//: opening's two posts (`openings`: `{ a, b, w, basis }`, a and b the post positions).
export function cutGates(run, gates) {
  const s = measure(run.points), total = s[s.length - 1];
  const cuts = gates.map((g) => ({ lo: Math.max(0, g.at - g.w / 2), hi: Math.min(total, g.at + g.w / 2), g })).sort((p, q) => p.lo - q.lo);
  const panels = [], openings = [];
  const piece = (a, b) => {
    if (b - a < 0.2) return;
    const pts = [pointAlong(run.points, s, a).slice(0, 2)];
    for (let i = 1; i < run.points.length - 1; i += 1) if (s[i] > a + 0.05 && s[i] < b - 0.05) pts.push(run.points[i]);
    pts.push(pointAlong(run.points, s, b).slice(0, 2));
    panels.push(pts);
  };
  let at = 0;
  for (const c of cuts) {
    if (c.lo > at) piece(at, c.lo);
    openings.push({ a: pointAlong(run.points, s, c.lo).slice(0, 2), b: pointAlong(run.points, s, c.hi).slice(0, 2), w: c.hi - c.lo, basis: c.g.basis });
    at = Math.max(at, c.hi);
  }
  if (at < total) piece(at, total);
  return { panels, openings };
}

// ---- one walk round the line (2026-12-04) --------------------------------------------------------
//
// The fence a property's line carries, from one walk along it: each half metre of the line is
// what stands there --
//   "fence"  open ground: the fence runs on;
//   "wall"   a building on the line (or a hand either side of it), or another fence already
//            drawn there: the building or that fence is the boundary;
//   "road"   a roadway: a road out of the property, the fence stops either side;
//   "way"    a mapped path or a driveway crossing the line: a way in, an opening;
//   "front"  the ground between a street and the front of the property's own building: open to
//            the street, never fenced (a school's planted strip, a forecourt).
// Short changes are noise and are smoothed away (``bridge_m``, ``least_m``): a fence is continuous
// except at its walls, roads and ways. Each end is found exactly (``bisect``), so a fence stops on
// a building's wall, not short of it or in it; and where it meets a front it turns and runs
// square in to the building's wall (``connector``), so it closes on the building's corner
// instead of stopping in the open or carrying on across the front.
//
// ``classify(x, z, ux, uz, nx, nz)`` is the page's: the kind at a point of the line running
// (ux, uz), its own side (nx, nz). ``frontDepth(x, z, nx, nz)`` how far in the building's wall
// is from a point of a front (m), or null. Returns {runs: [{points, whole}], openings: [{a, b,
// kind}], connectors, corners} (``corners``: stretches left open as the corner between two fronts).
export const LINE = { step_m: 0.5, bridge_m: 1.6, least_m: 1.5, bisect: 8, connector_most_m: 30,
  //: Two turn-ins ending this near each other end on one corner of the building (m).
  corner_m: 3 };
//: Whether the segments a-b and c-d cross.
function crosses(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

//: The way a ring's own side lies from its edges: +1 when it is to the left of each edge.
export function ringInside(ring) {
  let a = 0;
  for (let i = 0; i + 1 < ring.length; i += 1) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a > 0 ? 1 : -1;
}

export function planLine(line, classify, { closed = null, inside = null, frontDepth = null, rules = {} } = {}) {
  const R = { ...LINE, ...rules };
  const pts = line.slice();
  const isClosed = closed ?? (pts.length > 3 && dist(pts[0], pts[pts.length - 1]) < 0.01);
  if (isClosed && dist(pts[0], pts[pts.length - 1]) >= 0.01) pts.push(pts[0]);
  const s = measure(pts), total = s[s.length - 1];
  if (!(total > R.least_m)) return { runs: [], openings: [], connectors: 0 };
  const side = inside ?? (isClosed ? ringInside(pts) : 1);
  // The point d along the line, its way and its own side.
  // (Round a ring a distance wraps; along an open line it does not. It wrapped for both once, so
  // an open line broken anywhere along it -- a path through, a wall -- had the end of its last
  // stretch put back at its start: a surveyed fence on three sides of a yard was drawn with a
  // phantom side from its last corner straight across to its first post, and the real last side
  // not at all -- a closed figure of fence nobody surveyed (Moscone's dog play area, 2026-12-12).)
  const at = (d) => {
    const [x, z, ux, uz] = pointAlong(pts, s, isClosed ? ((d % total) + total) % total : d);
    return { x, z, ux, uz, nx: -uz * side, nz: ux * side };
  };
  const kindAt = (d) => { const p = at(d); return classify(p.x, p.z, p.ux, p.uz, p.nx, p.nz); };
  const n = Math.max(2, Math.ceil(total / R.step_m)), step = total / n;
  // Stations at the middle of each step.
  const kinds = Array.from({ length: n }, (_, k) => kindAt((k + 0.5) * step));
  // Spans of one kind: [kind, from station, to station (exclusive)].
  const spansOf = () => {
    const out = [];
    for (let k = 0; k < n; k += 1) if (!out.length || out[out.length - 1][0] !== kinds[k]) out.push([kinds[k], k, k + 1]); else out[out.length - 1][2] = k + 1;
    if (isClosed && out.length > 1 && out[0][0] === out[out.length - 1][0]) { const last = out.pop(); out[0] = [last[0], last[1] - n, out[0][2]]; }
    return out;
  };
  const len = (sp) => (sp[2] - sp[1]) * step;
  // Smoothing: a short break in a fence (not a way in) is carried through; a short scrap of fence
  // between two breaks is no fence. Twice, the breaks first.
  const paint = (sp, kind) => { for (let k = sp[1]; k < sp[2]; k += 1) kinds[((k % n) + n) % n] = kind; };
  for (const sp of spansOf()) if (sp[0] !== "fence" && sp[0] !== "way" && len(sp) < R.bridge_m) {
    const all = spansOf(), i = all.findIndex((q) => q[1] === sp[1]);
    const prev = all[(i - 1 + all.length) % all.length], next = all[(i + 1) % all.length];
    if ((isClosed || (i > 0 && i < all.length - 1)) && prev[0] === "fence" && next[0] === "fence") paint(sp, "fence");
  }
  for (const sp of spansOf()) if (sp[0] === "fence" && len(sp) < R.least_m) {
    const all = spansOf(), i = all.findIndex((q) => q[1] === sp[1]), prev = all[(i - 1 + all.length) % all.length];
    paint(sp, prev && prev[0] !== "fence" ? prev[0] : "wall");
  }
  // An exact end: between station a (fence) and b (not), where the kind changes.
  const edgeBetween = (da, db, kindA) => {
    let lo = da, hi = db;
    for (let i = 0; i < R.bisect; i += 1) { const mid = (lo + hi) / 2; if (kindAt(mid) === kindA) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  const spans = spansOf();
  if (spans.length === 1 && spans[0][0] === "fence") {
    return { runs: [{ points: pts.slice(), whole: isClosed }], openings: [], connectors: 0 };
  }
  const runs = [], openings = [];
  let connectors = 0, corners = 0;
  const stretch = (a, b) => {
    // From a to b along the line (b may run past the end of a ring), its corners kept.
    const out = [[at(a).x, at(a).z]];
    for (let lap = 0; lap <= (isClosed ? 1 : 0); lap += 1)
      for (let i = 1; i < pts.length; i += 1) { const d = s[i] + lap * total; if (d > a + 0.05 && d < b - 0.05) out.push(pts[i]); }
    out.push([at(b).x, at(b).z]);
    return out;
  };
  // Square in from the end of a fence at a front, to the building's wall.
  // (The depth read a little into the front: right at its edge the ray only grazes the corner.)
  const turnIn = (d, into) => {
    if (typeof frontDepth !== "function") return null;
    const p = at(d);
    let depth = null;
    for (const e of [0.15, 0.35, 0.6]) { const q = at(d + into * e); depth = frontDepth(q.x, q.z, q.nx, q.nz); if (depth !== null) break; }
    if (!(depth > 0.3 && depth <= R.connector_most_m)) return null;
    connectors += 1;
    return [p.x + p.nx * depth, p.z + p.nz * depth];
  };
  spans.forEach((sp, i) => {
    if (sp[0] !== "fence") return;
    const prev = spans[i - 1] || (isClosed ? spans[spans.length - 1] : null), next = spans[i + 1] || (isClosed ? spans[0] : null);
    let a = sp[1] * step, b = sp[2] * step;
    // Exact ends, by bisection between the last station of one kind and the first of the next.
    if (prev) a = edgeBetween((sp[1] + 0.5) * step, (sp[1] - 0.5) * step, "fence");
    else a = 0;
    if (next) b = edgeBetween((sp[2] - 0.5) * step, (sp[2] + 0.5) * step, "fence");
    else b = total;
    if (b - a < R.least_m * 0.5) return;
    if (a < 0) { a += total; b += total; }
    const points = stretch(a, b);
    const qa = prev?.[0] === "front" ? turnIn(a, -1) : null, qb = next?.[0] === "front" ? turnIn(b, 1) : null;
    // A stretch between two fronts whose turn-ins come to one corner of the building (or cross
    // on the way to it) fences no yard: it is where the line cuts the corner between the two
    // fronts, looking at neither wall, and with its turn-ins it was a closed box of fence on the
    // forecourt at the street corner (Marina Middle School at Bay and Fillmore, 2026-12-12).
    // The corner is open like the fronts either side of it. A yard between two wings of a
    // building keeps its fence: its turn-ins run side by side to two walls.
    if (qa && qb && (dist(qa, qb) < R.corner_m || crosses(points[0], qa, points[points.length - 1], qb))) { connectors -= 2; corners += 1; return; }
    if (qa) points.unshift(qa);
    if (qb) points.push(qb);
    runs.push({ points, whole: false, from: prev?.[0] ?? null, to: next?.[0] ?? null });
  });
  // The ways in and roads out between two stretches of fence: openings with a post each side.
  spans.forEach((sp, i) => {
    if (sp[0] !== "way" && sp[0] !== "road") return;
    const prev = spans[i - 1] || (isClosed ? spans[spans.length - 1] : null), next = spans[i + 1] || (isClosed ? spans[0] : null);
    if (prev?.[0] !== "fence" || next?.[0] !== "fence") return;
    const a = edgeBetween((sp[1] - 0.5) * step, (sp[1] + 0.5) * step, "fence"), b = edgeBetween((sp[2] + 0.5) * step, (sp[2] - 0.5) * step, "fence");
    const pa = at(a), pb = at(b);
    openings.push({ a: [pa.x, pa.z], b: [pb.x, pb.z], w: Math.max(0, b - a), kind: sp[0] });
  });
  return { runs, openings, connectors, corners };
}

//: Closed boxes of inferred fence, found (and how they would be opened). Used by the page only to
//: count them (stats.closed_boxes): the owner asked on 12-09 for every box to be opened, and on
//: 12-10 for that rule to go -- courts and yards are fenced on every side -- and the one square
//: seen was fixed where it came from (small private car parks, src/smc/parks/fencing.py). The pieces of fence are split into their sides (straight stretches between turns of
//: more than ``turn`` rad); then, longest first, each side is kept unless it would join two ends
//: of fence that are already joined -- that side would close a loop, so it is left open. What is
//: left is a forest: fence can run on three sides of anything, never four, wherever the pieces
//: came from (one property's ring, or two neighbours' fences meeting). ``fixed`` pieces (fence
//: that was surveyed or mapped) are always kept and go in first, so it is the inferred side that
//: gives way. Ends within ``snap`` m are one end. Returns { pieces, from, dropped, dropped_m }.
export const LOOPS = { snap_m: 0.75, turn: 0.6, least_side_m: 0.3 };
export function openLoops(pieces, { fixed = [], rules = LOOPS } = {}) {
  const sidesOf = (pts) => {
    const out = []; let cur = [pts[0]];
    for (let i = 1; i < pts.length; i += 1) {
      cur.push(pts[i]);
      if (i < pts.length - 1) {
        const a = pts[i - 1], b = pts[i], c = pts[i + 1];
        const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1];
        if (Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) > rules.turn) { out.push(cur); cur = [pts[i]]; }
      }
    }
    if (cur.length > 1) out.push(cur);
    return out;
  };
  // Ends: snapped through a grid of cells ``snap`` wide (an end looks in its cell and the 8 round it).
  const nodes = [], grid = new Map(), parent = [];
  const cellKey = (x, z) => `${Math.floor(x / rules.snap_m)},${Math.floor(z / rules.snap_m)}`;
  const nodeAt = ([x, z]) => {
    const cx = Math.floor(x / rules.snap_m), cz = Math.floor(z / rules.snap_m);
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1)
      for (const i of grid.get(`${cx + dx},${cz + dz}`) || []) if (Math.hypot(nodes[i][0] - x, nodes[i][1] - z) <= rules.snap_m) return i;
    const i = nodes.length; nodes.push([x, z]); parent.push(i);
    const k = cellKey(x, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    return i;
  };
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const len = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  // (A side's points between its ends join nothing: only its two ends are nodes, so a side
  // crossing another's middle does not make a loop -- fences meet at their ends.)
  for (const p of fixed) for (const s of sidesOf(p)) { const a = find(nodeAt(s[0])), b = find(nodeAt(s[s.length - 1])); if (a !== b) parent[a] = b; }
  const sides = [];
  pieces.forEach((p, piece) => sidesOf(p).forEach((s, k) => sides.push({ s, piece, k, m: len(s) })));
  sides.sort((a, b) => b.m - a.m || a.piece - b.piece || a.k - b.k);
  const keep = new Set();
  let dropped = 0, dropped_m = 0;
  for (const side of sides) {
    if (side.m < rules.least_side_m) { keep.add(side); continue; }
    const a = find(nodeAt(side.s[0])), b = find(nodeAt(side.s[side.s.length - 1]));
    if (a === b) { dropped += 1; dropped_m += side.m; continue; }
    parent[a] = b; keep.add(side);
  }
  // Back in their own order, consecutive kept sides of one piece joined again.
  // (``from``: which of ``pieces`` each kept one came from.)
  const out = [], from = [];
  let open = null, last = null;
  for (const side of [...keep].sort((a, b) => a.piece - b.piece || a.k - b.k)) {
    if (open && last.piece === side.piece && last.k + 1 === side.k) open.push(...side.s.slice(1));
    else { open = side.s.slice(); out.push(open); from.push(side.piece); }
    last = side;
  }
  return { pieces: out, from, dropped, dropped_m };
}
