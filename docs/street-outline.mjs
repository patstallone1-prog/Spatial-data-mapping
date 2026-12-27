// The street's one outline about a junction (docs/184): the union of the roads there, its corners rounded, and that
// one curve for everything that lies along it -- the gutter inside it, the kerb on it, the walk outside it.
//
// Pure: page metres (x, z). ``clip`` is polygon-clipping (docs/vendor). Module 19 gives the roads as drawn, the walk's
// depth, the ramps' pads and where the old kerb lies; docs/street-corners.mjs turns the plans into triangles.
import { RAMP, hull, inConvex, joinRamps, rampOf } from "./crossing-ramps.mjs";

export const OUTLINE = {
  radius_m: 3.0, radius_least_m: 0.3,   // how a corner is turned: as wide as its pads and its sides leave room for
  tangent_most_m: 7,                    // ... and no further along a side than this (a fork's nose)
  pad_clear_m: 0.25,
  arc_deg: 9,
  bend_deg: 12,                         // less than this is the street's own curve: left as it is
  flat_m: 0.12,                         // the outline's points nearer a straight line than this go
  jog_m: 1.6, taper_m: 3,               // a step in a street's width no wider than this is drawn out to a taper
  slit_m: 1.2, loop_m: 0.3, loop_m2: 6,
  bare_m: 0.6,                          // walk without a kerb, this much of it, gets one
  chunk_m: 11,                          // a hole in the street's walk no longer than this is closed
  join_m: 22,                           // a corner without a walk, no longer than this between two walks that end at it, gets one
  thorn_walk_m2: 4,                     // and with more walk on it than this it is a refuge
  thorn_m: 9,                           // ground without a walk between two road lines, no longer than this, is roadway
  swell_m: 16, swell_deep_m: 5,         // walk left out in the road where two roads of one street join, no longer and no deeper: roadway
  pocket_m: 3.2,                        // road let into the walk there with a mouth no wider than this: walk
  walked: 0.3,                          // a piece is laid where a walk was, along this share of it at least
 
  hole_m2: 14,                          // ground wholly inside the roadway smaller than this is roadway
  block_m2: 20,                         // ... and what is smaller than this is a painted nose, not an island
  allm2: 260,                        // an island no larger than this that a walk or a crossing stands on is paved whole
  reach_m: 34,                          // the outline is known this far from a junction
  along_most_m: 15, along_least_m: 0.6, // how far past a turn its piece may go, and goes at least
  same_m: 0.1,                          // the old kerb lies on the outline within this: the piece may end there
  depth_least_m: 1.2, depth_most_m: 7,
  behind_m: 2,                          // low ground this wide between the new walk and the old one behind it is walk
  slant_m: 6,                           // where old walk stays, it runs in to the new kerb over this far, with no step
  stray_m: 3,                           // walk standing in the road this far in front of a street's own kerb goes
  pad_reach_m: 3.6,                     // a pad this near the kerb is let down to it
  station_m: 0.5,
  lip_m: 0.1524,                        // the kerb's flat top: the walk begins behind it
  road_kept_m2: 1,                      // a piece that lays more walk than this on old roadway, away from its turns, is not laid
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], dot = (a, b) => a[0] * b[0] + a[1] * b[1], cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const add = (p, u, s) => [p[0] + u[0] * s, p[1] + u[1] * s], unit = (a) => { const L = Math.hypot(a[0], a[1]) || 1; return [a[0] / L, a[1] / L]; };
const area = (r) => r.reduce((s, p, i) => s + cross(p, r[(i + 1) % r.length]), 0) / 2;

//: A road ([[x, z, half]...]) as a polygon: its two sides, mitred.
export function roadRing(points) {
  const pts = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.02);
  if (pts.length < 2) return null;
  const left = [], right = [];
  pts.forEach((p, i) => {
    const a = i ? unit(sub(p, pts[i - 1])) : null, b = i + 1 < pts.length ? unit(sub(pts[i + 1], p)) : null, u = a && b ? unit([a[0] + b[0], a[1] + b[1]]) : a || b;
    const k = a && b ? Math.max(0.5, dot(u, a)) : 1, n = [-u[1], u[0]], h = p[2] / k;
    left.push(add(p, n, h)); right.push(add(p, n, -h));
  });
  return [...left, ...right.reverse()];
}
/**
 * A corner's kerb extension as the ground it takes from the road: ``K`` where the two kerb lines meet as they stand at
 * the corner, ``sides`` [{ dir: along the street, into: into the block, bulb: how far its kerb stands out there, run: how
 * far along }] each. Convex rings; none where neither side stands out. Each reaches in to where the road ends
 * (``onRoad``), or a slot of road is left between the extension and its block; not where no end is near.
 */
export function bulbRings(K, sides, onRoad = () => false) {
  const deep = (dir, n, run) => Math.max(0, ...[0.35, 0.6, 0.85].map((t) => { let d = 0; for (let k = 0.3; k < 9; k += 0.1) { if (onRoad(...add(add(K, dir, run * t), n, k))) d = k; else if (d) return d; } return 0; }));
  return sides.filter((s) => s.bulb > 0.3).map(({ dir, into: n, bulb, run }) => { const d = Math.max(bulb, deep(dir, n, run)) + 0.3; return hull([K, add(K, dir, run), add(add(K, dir, run + d), n, d), add(K, n, d)]); });
}
//: The union of the roads within ``reach`` of ``at``: rings of the roadway's edge, the road on their left hand, clipped to
//: a square (``edge``: whether a side of a ring is the square's own).
//: ``rings``: road already joined into shapes, [ring, hole...] each (tools/dev/corner_trial.mjs).
//: ``bulbs``: kerb extensions [{ K, sides }], taken out of it.
export function roadwayRings(clip, roads, nodes, at, C = OUTLINE, rings = [], bulbs = []) {
  const R = C.reach_m, box = [[at[0] - R, at[1] - R], [at[0] + R, at[1] - R], [at[0] + R, at[1] + R], [at[0] - R, at[1] + R]], parts = [];
  const near = (p, q, h) => Math.max(p[0], q[0]) + h > box[0][0] && Math.min(p[0], q[0]) - h < box[1][0] && Math.max(p[1], q[1]) + h > box[0][1] && Math.min(p[1], q[1]) - h < box[2][1];
  for (const pts of roads) {
    // (Only the stretch in the square: a long street's far end is nothing to this place.)
    let run = [];
    const flush = () => { const ring = run.length > 1 && roadRing(run); if (ring) parts.push([ring]); run = []; };
    for (let i = 1; i < pts.length; i += 1) { if (near(pts[i - 1], pts[i], pts[i][2] + 1)) { if (!run.length) run.push(pts[i - 1]); run.push(pts[i]); } else flush(); }
    flush();
  }
  // (Where two roads meet end to end at an angle, the outside of the bend: a round of the narrower.)
  for (const [x, z, h] of nodes) if (near([x, z], [x, z], h)) parts.push([Array.from({ length: 24 }, (_, i) => [x + Math.cos(i * Math.PI / 12) * h, z + Math.sin(i * Math.PI / 12) * h])]);
  for (const poly of rings) if (poly[0].some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < R * 2.5)) parts.push(poly);
  if (!parts.length) return [];
  const snap = (r) => r.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
  let got = clip.intersection(clip.union(...parts.map((p) => p.map(snap))), [snap(box)]);
  const whole = got, taken = bulbs.filter(({ K }) => Math.hypot(K[0] - at[0], K[1] - at[1]) < R * 1.5).flatMap(({ K, sides }) => bulbRings(K, sides, (x, z) => inShapes(x, z, whole))).map((r) => [snap(r)]);
  if (taken.length) got = clip.difference(got, ...taken);
  const found = [];
  for (const poly of got) poly.forEach((ring, k) => {
    const open = ring.slice(0, -1), size = Math.abs(area(open));
    if (k && size < C.hole_m2) return;
    found.push((area(open) > 0) === (k === 0) ? open : open.reverse());
  });
  const onBox = (p, q) => [0, 1].some((a) => [box[0][a], box[2][a]].some((v) => Math.abs(p[a] - v) < 0.01 && Math.abs(q[a] - v) < 0.01));
  return Object.assign(found.map((ring) => ({ ring, edge: ring.map((p, i) => onBox(p, ring[(i + 1) % ring.length])) })), { road: got, bulbs: taken });
}
//: The roadway's edges as open lines (a whole ring where it never meets the square), each { line, closed }.
export function outlineLines(rings) {
  const out = [];
  for (const { ring, edge } of rings) {
    const n = ring.length, from = edge.findIndex(Boolean);
    if (from < 0) { out.push({ line: [...ring, ring[0]], closed: true }); continue; }
    let line = [];
    for (let k = 1; k <= n; k += 1) { const i = (from + k) % n; line.push(ring[i]); if (edge[i]) { if (line.length > 1) out.push({ line, closed: false }); line = []; } }
  }
  return out;
}
//: The line without the slits a hand or two wide that the road runs into the walk, or the walk into the road.
function noSlits(pts, C, paved = () => true) {
  for (let i = 0; i + 2 < pts.length; i += 1) for (let j = Math.min(pts.length - 1, i + 6); j > i + 1; j -= 1) {
    const L = Math.hypot(...sub(pts[j], pts[i])), way = pts.slice(i + 1, j + 1).reduce((d, p, k) => d + Math.hypot(...sub(p, pts[i + k])), 0);
    if (L > C.slit_m || way < L * 1.6 + 0.2 || way > 18) continue;
    // (A long one is a needle left between two roads that meet end to end, unless there is a walk on it.)
    if (way > 8 && pts.slice(i + 1, j).some((p) => { const m = add(p, sub(add(pts[i], sub(pts[j], pts[i]), 0.5), p), 0.5); return paved(...m); })) continue;
    pts = [...pts.slice(0, i + 1), ...pts.slice(j)]; break;
  }
  return pts;
}
//: The line without its loops: where it comes back to where it was round no more than a sliver of ground, it never went.
function noLoops(pts, C) {
  // (Out and straight back again, too.)
  for (let i = 1; i + 1 < pts.length;) { if (dot(unit(sub(pts[i], pts[i - 1])), unit(sub(pts[i + 1], pts[i]))) < -0.985) { pts = [...pts.slice(0, i), ...pts.slice(i + 1)]; i = Math.max(1, i - 1); } else i += 1; }
  for (let i = 0; i + 1 < pts.length; i += 1) for (let j = Math.min(pts.length - 1, i + 8); j > i; j -= 1) {
    if (i === 0 && j === pts.length - 1) continue;      // (a whole ring)
    if (Math.hypot(...sub(pts[j], pts[i])) > C.loop_m || (j > i + 1 && Math.abs(area(pts.slice(i, j))) > C.loop_m2)) continue;
    pts = [...pts.slice(0, i + 1), ...pts.slice(j + 1)]; break;
  }
  return pts;
}
//: The line without its thorns: ground between two road lines, no longer than ``thorn_m`` along the street, where no walk
//: was ever laid, is roadway.
function noThorns(pts, world, C) {
  for (let i = 0; i + 2 < pts.length; i += 1) for (let j = i + 2; j < Math.min(pts.length, i + 7); j += 1) {
    const a = pts[i], b = pts[j], w = sub(b, a), L = Math.hypot(...w);
    if (L > C.thorn_m || L < 0.5) continue;
    const u = unit(w), off = pts.slice(i + 1, j).map((p) => cross(u, sub(p, a)));
    if (Math.min(...off) < -0.02 || Math.max(...off) < 0.3) continue;       // (out on the road's side, all of it)
    // (A sharp point, not the street's own bow.)
    if (!pts.slice(i + 1, j).some((p, k) => dot(unit(sub(p, pts[i + k])), unit(sub(pts[i + k + 2], p))) < 0.6)) continue;
    const ring = pts.slice(i, j + 1), xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    if (world.pads.some((pad) => pad.some((p) => inRing(...p, ring)))) continue;       // (a crossing lands on it)
    let asked = 0, paved = 0, own = 0;
    for (let x = Math.min(...xs) + 0.1; x < Math.max(...xs); x += 0.3) for (let z = Math.min(...zs) + 0.1; z < Math.max(...zs); z += 0.3) if (inRing(x, z, ring)) { asked += 1; if (world.paved(x, z)) { paved += 1; if (!world.island(x, z)) own += 1; } }
    // (A refuge in it, between the halves of a crossing, is walk all the same: only scraps go. A path over an island is no refuge.)
    if (asked < 3 || paved > asked * 0.3 || own * 0.09 > C.thorn_walk_m2) continue;
    world.thorns?.push(ring); world.road.push([ring]);
    pts = [...pts.slice(0, i + 1), ...pts.slice(j)];
    i = Math.max(-1, i - 3);
    break;
  }
  return pts;
}
//: The line without the swellings where two roads of one street join: the end of a wide road is cut square, and beside a
//: narrower or a bent one a wedge of walk was left standing in the street, or a pocket of road in the walk. The kerb goes
//: straight across. A mapped extension, a footway or a crossing's landing is none, nor what one road's own width does.
function noSwells(pts, world, C) {
  const { roads } = world; if (!roads) return pts;     // (whose width it is cannot be told)
  const along = (p) => roads.filter((l) => l.some((b, i) => { if (!i) return false; const a = l[i - 1], w = sub(b, a), L2 = dot(w, w) || 1, t = Math.max(0, Math.min(1, dot(sub(p, a), w) / L2)); return Math.abs(Math.hypot(...sub(p, add(a, w, t))) - a[2] - (b[2] - a[2]) * t) < 0.15; }));
  for (let i = 1; i + 2 < pts.length; i += 1) for (let j = Math.min(pts.length - 2, i + 9); j > i + 1; j -= 1) {
    const a = pts[i], b = pts[j], w = sub(b, a), L = Math.hypot(...w);
    if (L > C.swell_m || L < 0.5) continue;
    const u = unit(w), from = sub(a, pts[i - 1]), to = sub(pts[j + 1], b);
    if (Math.hypot(...from) < 2 || Math.hypot(...to) < 2 || dot(unit(from), u) < 0.9 || dot(unit(to), u) < 0.9) continue;
    // (What lies on the road's side of the straight line is walk to go, on the other road to close: there may be some of both.)
    const ring = pts.slice(i, j + 1), m = [-u[1], u[0]], off = ring.map((p) => cross(u, sub(p, a))), most = Math.max(...off), least = Math.min(...off), side = (keep) => ring.map((p, k) => (keep(off[k]) ? p : add(p, m, -off[k])));
    const out = most > 0.3, pocket = least < -0.5;
    if ((!out && !pocket) || most > C.swell_deep_m || least < -C.swell_deep_m || (pocket ? L > C.pocket_m : least < -0.05) || (pocket && !out && most > 0.05)) continue;
    if (out) {
      const wedge = side((v) => v > 0);
      // (The street's own bow has no sharp point; one road's own width is the city's.)
      if (!ring.slice(1, -1).some((p, k) => dot(unit(sub(p, ring[k])), unit(sub(ring[k + 2], p))) < 0.6)) continue;
      const [before, after] = [add(a, unit(from), -1), add(b, unit(to), 1)].map(along);
      if (before.some((l) => after.includes(l))) continue;
      try { if (world.bulbs?.length && world.clip.intersection([wedge], ...[world.bulbs]).some((q) => Math.abs(area(q[0].slice(0, -1))) > 0.3)) continue; } catch { continue; }
      if (world.pads.some((pad) => pad.some((p) => inRing(...p, wedge)))) continue;
      const mid = wedge.reduce((c, p) => add(c, p, 1 / wedge.length), [0, 0]);
      if (world.footway?.(...mid) && world.paved(...mid)) continue;
      world.thorns?.push(wedge); world.strips?.push(hull(wedge)); world.road.push([wedge]);
    }
    if (pocket) {
      const hole = side((v) => v < 0);
      (world.filled ||= []).push(hole);
      try { world.road = world.clip.difference(world.road, [hole]); } catch { continue; }
    }
    pts = [...pts.slice(0, i + 1), ...pts.slice(j)]; break;
  }
  return pts;
}
//: A line with its small wrinkles gone: points nearly on the way between their neighbours, and steps in the street's
//: width drawn out to a taper.
export function plainLine(line, C = OUTLINE) {
  const thin = (pts) => {
    if (pts.length < 3) return pts;
    const [a, b] = [pts[0], pts[pts.length - 1]], u = unit(sub(b, a)), same = Math.hypot(...sub(b, a)) < 1e-6;
    let far = 0, at = -1;
    for (let i = 1; i < pts.length - 1; i += 1) { const w = sub(pts[i], a), d = same ? Math.hypot(...w) : Math.abs(cross(u, w)); if (d > far) { far = d; at = i; } }
    return far <= C.flat_m ? [a, b] : [...thin(pts.slice(0, at + 1)).slice(0, -1), ...thin(pts.slice(at))];
  };
  let pts = thin(line);
  for (let i = 1; i + 2 < pts.length; i += 1) {
    const [a, b, c, d] = pts.slice(i - 1, i + 3), L = Math.hypot(...sub(c, b)), u = unit(sub(b, a)), v = unit(sub(d, c));
    if (L > C.jog_m || dot(u, v) < 0.94 || Math.abs(dot(unit(sub(c, b)), u)) > 0.9) continue;
    const s = Math.min(C.taper_m / 2, Math.hypot(...sub(b, a)) * 0.45), t = Math.min(C.taper_m / 2, Math.hypot(...sub(d, c)) * 0.45);
    pts = [...pts.slice(0, i), add(b, u, -s), add(c, v, t), ...pts.slice(i + 2)];
  }
  return thin(pts);
}
/**
 * One edge of the roadway as the pieces to lay on it. ``line``: its points, the road on the left hand. ``world``:
 *   pads: [[x, z] x 4]; ramps: [{ shape }]; walkDepth(x, z, nx, nz) how deep the walk is there (0: none);
 *   road: the roadway's shapes ([[ring, hole...]...]); clip: polygon-clipping;
 *   paved(x, z) whether walk is laid there; strips: list to put what is to be cleared between the pieces;
 *   onKerb(x, z) whether the old kerb lies there within ``same_m``; opening(x, z) whether a lane or a lot's way in crosses the walk there;
 *   lane(x, z) whether that was roadway before, lanes and junctions' middles too;
 *   roads: the roads about it, as roadwayRings takes them; bulbs: the extensions' ground (roadwayRings' ``bulbs``), walk
 *   though the street's width runs over it;
 *   shut(x, z) whether a house or a lawn stands there: no walk is carried over it;
 *   footway(x, z) whether a mapped footway runs there;
 *   laid(x, z) whether another piece's kerb lies there already;
 *   island(x, z) whether a median or an island stands there.
 * Returns plans for street-corners.mjs: { path: [{ p, n, turn }], pieces, wedge, clear, turns, K, ... }.
 */
export function planLine(...given) { const steps = planLineSteps(...given); for (;;) { const r = steps.next(); if (r.done) return r.value; } }
/** The same in steps, for a page with a player in it. */
export function* planLineSteps(line, closed, world, C = OUTLINE, said = {}) {
  let pts = plainLine(line, C);
  pts = noLoops(noSlits(pts, C, world.paved), C);
  if (!closed) pts = noThorns(noSwells(pts, world, C), world, C);
  let all = null;
  if (closed) {
    // (A ring is opened half way along its longest side, so that no turn is at its seam.)
    pts = pts.slice(0, -1);
    if (pts.length < 3 || Math.abs(area(pts)) < C.block_m2) return [];
    if (Math.abs(area(pts)) < C.allm2) {
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      let asked = 0, paved = 0;
      for (let x = Math.min(...xs); x < Math.max(...xs); x += 0.5) for (let z = Math.min(...zs); z < Math.max(...zs); z += 0.5) if (inRing(x, z, pts)) { asked += 1; if (world.paved(x, z)) paved += 1; }
      const mid = pts.reduce((m, p) => add(m, p, 1 / pts.length), [0, 0]);
      if (world.island(...mid) || (paved < asked * 0.1 && !world.pads.some((pad) => pad.some((p) => inRing(...p, pts))))) return [];
      all = pts;
    }
    let k = 0, most = 0;
    pts.forEach((p, i) => { const d = Math.hypot(...sub(pts[(i + 1) % pts.length], p)); if (d > most) { most = d; k = i; } });
    const q = pts[(k + 1) % pts.length], half = [(pts[k][0] + q[0]) / 2, (pts[k][1] + q[1]) / 2];
    pts = [half, ...pts.slice(k + 1), ...pts.slice(0, k + 1), half]; closed = false;
  }
  const n = pts.length, at = (i) => pts[(i + n) % n], sides = closed ? n : n - 1, no = (why, p) => { (said.left ||= []).push([...p, why]); };
  if (n < (closed ? 3 : 2)) return [];
  const u = Array.from({ length: sides }, (_, i) => unit(sub(at(i + 1), at(i)))), L = u.map((_, i) => Math.hypot(...sub(at(i + 1), at(i))));
  // (The road on the left: the walk is on the right.)
  const into = u.map((d) => [d[1], -d[0]]);
  // Each vertex's turn, by how sharp it is and what is in its way.
  const turns = pts.map((V, i) => {
    if (!closed && (i === 0 || i === n - 1)) return null;
    const a = (i - 1 + sides) % sides, b = i % sides, c = Math.max(-1, Math.min(1, dot(u[a], u[b]))), bend = Math.acos(c), way = cross(u[a], u[b]);
    if (bend * 180 / Math.PI < C.bend_deg) return { V, a, b, T: 0, r: 0, bend, soft: true };
    const tan = Math.tan(bend / 2), room = Math.min(C.tangent_most_m, L[a] * 0.48, L[b] * 0.48);
    // (The walk's own corner stands out, or the road's does: the round is on that side.)
    const out = way < 0 ? -1 : 1, m = unit([into[a][0] + into[b][0], into[a][1] + into[b][1]]), cos = Math.cos(bend / 2);
    const make = (r) => ({ V, a, b, r, T: r * tan, bend, out, centre: add(V, m, -out * r / cos), m });
    const free = (t, clear) => out > 0 || world.pads.every((pad) => pad.every((p) => { const w = sub(p, V), s = dot(w, u[b]), q = -dot(w, u[a]); if (s > t.T || q > t.T || dot(w, into[a]) < -0.6 || dot(w, into[b]) < -0.6) return true; return Math.hypot(...sub(p, t.centre)) <= t.r - clear; }));
    let best = null;
    // (Never more taken off a nose than the corner's radius: the sharper it is, the tighter it is turned.)
    const nose = C.radius_m / Math.max(1e-6, 1 / cos - 1);
    for (let r = Math.min(C.radius_m, nose, room / tan); r >= C.radius_least_m && !best; r -= 0.3) { const t = make(r); if (free(t, C.pad_clear_m)) best = t; }
    const least = make(Math.min(C.radius_least_m, nose, room / tan));
    return best || least;
  });
  // The whole edge as a path: straight, round, straight, a station every half metre; where along it each turn is.
  const deepAt = (p, nn) => { let k = 0; if (world.bulbs?.length) while (k < C.depth_most_m && inShapes(...add(p, nn, k + 0.3), world.bulbs)) k += 0.3; return k ? Math.max(k + 0.2, k + world.walkDepth(...add(p, nn, k), ...nn)) : world.walkDepth(...p, ...nn); };
  const path = [], spans = [];
  let run = 0;
  const lay = (p, nn, side, turn) => { const q = path[path.length - 1]; if (q) { const d = Math.hypot(...sub(p, q.p)); if (d < 1e-3) return; run += d; } path.push({ p, n: nn, side, turn, s: run }); };
  const round = (t) => {
    if (!t || t.soft) { if (t) lay(t.V, unit([into[t.a][0] + into[t.b][0], into[t.a][1] + into[t.b][1]]), t.b, false); return; }
    const from = run, steps = Math.max(2, 2 * Math.ceil(t.bend * 90 / Math.PI / C.arc_deg)), n0 = into[t.a], sign = Math.sign(cross(into[t.a], into[t.b]));
    for (let k = 0; k <= steps; k += 1) { const w = sign * t.bend * k / steps, nn = [n0[0] * Math.cos(w) - n0[1] * Math.sin(w), n0[0] * Math.sin(w) + n0[1] * Math.cos(w)]; lay(add(t.centre, nn, t.out * t.r), nn, k * 2 < steps ? t.a : t.b, true); }
    spans.push({ t, from: Math.max(from, run - t.bend * t.r - 1e-6), to: run });
  };
  const straight = (i, from, to) => { const k = Math.max(1, Math.ceil((to - from) / C.station_m)); for (let j = 0; j <= k; j += 1) lay(add(at(i), u[i], from + (to - from) * j / k), into[i], i, false); };
  for (let i = 0; i < sides; i += 1) { straight(i, turns[i % n]?.T || 0, L[i] - (turns[(i + 1) % n]?.T || 0)); if (i + 1 < sides || closed) round(turns[(i + 1) % n]); }
  // Where the street has a walk and no kerb to be seen, or a chunk of its walk is missing, though it does not turn.
  // (No lane: a mapped extension's ground, a pocket of road that was closed, and the round a street's end is given past
  // it, which reached some metres into the walk where the next street of the same line begins.)
  const ends = (world.roads || []).flatMap((l) => [[l[0], l[1]], [l[l.length - 1], l[l.length - 2]]]).map(([e, i]) => [e, unit(sub(e, i))]);
  const past = (x, z) => ends.some(([e, u]) => { const w = [x - e[0], z - e[1]]; return Math.hypot(...w) < e[2] && dot(w, u) > 0; });
  const given = [...(world.bulbs || []), ...(world.filled || []).map((q) => [q])], opening = (x, z) => Boolean(world.opening(x, z)) && !inShapes(x, z, given) && !past(x, z);
  // (A mapped extension's ground is walk, laid or not; the walk behind it goes on from it.)
  const mapped = (q, d) => (world.bulbs?.length ? inShapes(...add(q.p, q.n, d), world.bulbs) : false);
  const behind = (q) => world.paved(...add(q.p, q.n, 0.4)) || world.paved(...add(q.p, q.n, 1)) || mapped(q, 0.4), walks = path.map(behind);
  const faults = path.map((q, i) => (walks[i] ? !(world.onKerb(...q.p) && !world.paved(...add(q.p, q.n, 0.06))) : null));
  for (let i = 0; i < path.length; i += 1) {
    if (faults[i] !== null) continue;
    let j = i; while (j < path.length && faults[j] === null) j += 1;
    // (A chunk: walk on both sides of it, and no lane or lot's way in.)
    const chunk = i > 0 && j < path.length && path[j].s - path[i - 1].s <= C.chunk_m && !path.slice(i, j).some((q) => opening(...add(q.p, q.n, 0.8)));
    for (let k = i; k < j; k += 1) faults[k] = chunk;
    i = j;
  }
  for (let i = 0; i < path.length; i += 1) {
    if (!faults[i]) continue;
    let j = i; while (j + 1 < path.length && faults[j + 1]) j += 1;
    if (path[j].s - path[i].s >= C.bare_m) spans.push({ t: null, hole: !walks[(i + j) >> 1], from: path[i].s, to: path[j].s, V: path[(i + j) >> 1].p });
    i = j;
  }
  if (!spans.length) return [];
  // How far each turn's piece goes: past every ramp that stands on it, then on to where the old kerb lies on this line.
  const whole = path[path.length - 1].s, near = (p) => { let best = null, d = 1.2; for (const q of path) { const e = Math.hypot(...sub(p, q.p)); if (e < d) { d = e; best = q; } } return best; };
  const made = padRamps(path, world, C);
  const ramps = [...world.ramps, ...made].map((r) => r.shape.map(near).filter(Boolean).map((q) => q.s)).filter((l) => l.length > 1).map((l) => [Math.min(...l) - 0.3, Math.max(...l) + 0.3]).filter(([a, b]) => b - a < 16);
  const placeAt = (e) => { const k = Math.max(1, path.findIndex((q) => q.s >= e - 1e-9)), q = path[k], p0 = path[k - 1], t = (e - p0.s) / Math.max(1e-6, q.s - p0.s); return { p: [p0.p[0] + (q.p[0] - p0.p[0]) * t, p0.p[1] + (q.p[1] - p0.p[1]) * t], n: q.n }; };
  const end = (s, dir) => {
    // (Half way to the next turn at the most, where that one is another piece's.)
    const next = spans.filter((q) => (dir > 0 ? q.from > s + 1e-6 : q.to < s - 1e-6)).map((q) => (dir > 0 ? q.from : q.to)), most = next.length ? Math.abs((dir > 0 ? Math.min(...next) : Math.max(...next)) - s) / 2 : Infinity;
    // (... and not in the middle of a ramp: at its nearer edge, the same one seen from either side. Where one ramp lies
    // under both turns there is no such edge: the piece carries the whole of it, and the other's stops there.)
    let mid = s + dir * most;
    for (const [a, b] of ramps) if (mid > a && mid < b) mid = [a, b].filter((v) => (v - s) * dir > 0 && (v - s) * dir < 2 * most).sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid))[0] ?? (dir > 0 ? b : a);
    const held = (v) => Math.max(0, Math.min(whole, dir > 0 ? Math.min(v, mid) : Math.max(v, mid)));
    let e = s + dir * C.along_least_m;
    for (let pass = 0; pass < 4; pass += 1) for (const [a, b] of ramps) if (e > a && e < b) e = dir > 0 ? b : a;
    let on = 0, walked = e;
    for (; Math.abs(e - s) < C.along_most_m && e > 0 && e < whole; e += dir * 0.25) {
      const { p, n: nn } = placeAt(e);
      // (The kerb seen, not one the old walk was laid over.)
      on = world.onKerb(...p) && !world.paved(...add(p, nn, 0.06)) && [0.35, 0.9].every((d) => world.paved(...add(p, nn, d))) && !ramps.some(([a, b]) => e > a && e < b) ? on + 1 : 0;
      if (on >= 4) return held(e - dir * 0.35);
      if (behind({ p, n: nn })) walked = e;
    }
    // (No kerb of the street's own on this line: the piece brings it, as far as there is a walk or a piece goes.)
    return held(walked);
  };
  let pieces = spans.filter(({ t, V }) => !world.mine || world.mine(...(t ? t.V : V))).map((q) => ({ from: end(q.from, -1), to: end(q.to, 1), spans: [q] })).sort((a, b) => a.from - b.from);
  pieces = pieces.reduce((l, q) => { const p = l[l.length - 1]; if (p && q.from < p.to + 0.8) { p.to = Math.max(p.to, q.to); p.spans.push(...q.spans); } else l.push(q); return l; }, []);
  // (Every turn a piece goes round is its own, whoever asked for it: the road in front of the round is its to lay.)
  for (const p of pieces) for (const q of spans) if (q.t && q.from > p.from && q.to < p.to && !p.spans.includes(q)) p.spans.push(q);
  // No piece takes roadway beyond a turn's own round (a lane's mouth, a junction's middle): there the old edge stays.
  const own = turns.filter((t) => t && !t.soft), byTurn = (p) => own.some((t) => Math.hypot(...sub(p, t.V)) < C.radius_m + 0.5), lane = (x, z) => Boolean(world.lane?.(x, z)) && !inShapes(x, z, given) && !past(x, z), wasRoad = (p) => lane(...p) && !world.paved(...p) && !byTurn(p);
  // (Nor walk that is really walked on: a mapped footway out in front of the kerb as the road's width would have it.)
  // (Nor walk that stands further out than may be taken: a strip of it would be left in the road by itself.)
  const standsOut = (q) => (Boolean(world.footway) && !byTurn(q.p) && [0.9, 1.5, 2.1, 2.7].some((o) => { const p = add(q.p, q.n, -o); return world.paved(...p) && world.footway(...p); })) || [0.9, 1.8, 2.7, C.stray_m + 0.3].every((o) => world.paved(...add(q.p, q.n, -o)));
  // (A strip of old walk in front of the kerb that is long, or runs on past what is looked at here, is a wider walk than
  // the street's width says, and stays whole: only scraps about a corner go. Where it stays it does not end in a step:
  // into a corner's own piece it runs in to the new kerb. ``slant``: how far out it reaches there; what is further out goes.)
  const front = (q) => { let o = 0; while (o < 6 && world.paved(...add(q.p, q.n, -o - 0.3))) o += 0.3; return o; }, fronts = all ? [] : path.map(front);
  const kept = new Set(), slant = new Map();
  for (let i = 0; i < fronts.length; i += 1) {
    const wide = (k) => k >= 0 && k < path.length && ((fronts[k] >= 0.6 && !byTurn(path[k].p)) || standsOut(path[k]));
    if (!wide(i)) continue;
    let e = i; while (wide(e + 1)) e += 1;
    const l = path.slice(i, e + 1);
    if (i === 0 || e === path.length - 1 || path[e].s - path[i].s >= C.slant_m || l.some(standsOut)) {
      for (const q of l) kept.add(q);
      for (const [from, dir] of [[i, -1], [e, 1]]) for (let k = from + dir; k >= 0 && k < path.length && !path[k].turn && fronts[k] >= 0.6; k += dir) {
        const reach = fronts[from] * (1 - Math.abs(path[k].s - path[from].s) / C.slant_m);
        if (reach < 0.3) break;
        kept.add(path[k]); slant.set(path[k], Math.max(reach, slant.get(path[k]) || 0));
      }
    }
    i = e;
  }
  const inFront = (q) => kept.has(q);
  yield;
  const onRoad = (q) => [0.5, 0.9].every((d) => { const p = add(q.p, q.n, d); return lane(...p) && !world.paved(...p); });
  // A corner without a walk between two walks that end at it is one that was never laid: the kerb goes on round from the
  // one to the other, where no lane or lot's way in crosses. (The junction's box lies over it, but no car drives there.)
  const joinedAt = (piece) => {
    const l = path.filter((q) => q.s >= piece.from - 1 && q.s <= piece.to + 1), on = l.map(behind), a = on.indexOf(true), b = on.lastIndexOf(true);
    // (Only where one is missing, and no wide old walk stands out in front: that one stays.)
    if (all || a < 0 || !piece.spans.some((q) => q.t) || !on.slice(a, b).includes(false) || l.some(inFront)) return false;
    for (let i = a; i < b; i += 1) { if (on[i]) continue; let j = i; while (!on[j]) j += 1; if (l[j].s - l[i].s > C.join_m || l.slice(i, j).some((q) => opening(...add(q.p, q.n, 0.8)))) return false; i = j; }
    return l[a].s - piece.from < 0.8 && piece.to - l[b].s < 0.8;
  };
  for (const piece of pieces) piece.joined = joinedAt(piece);
  if (!all) pieces = pieces.flatMap((piece) => {
    if (piece.joined) return [piece];
    const out = []; let run = null, last = null;
    // (An end cut off at the road goes back to where there was a walk, though a turn is near: else it sticks out alone.)
    const close = () => { while (run && run.at.length && onRoad(run.at[run.at.length - 1])) { run.at.pop(); run.to = run.at.length ? run.at[run.at.length - 1].s : run.from; } run = null; };
    let begun = true;
    for (const q of path) {
      if (q.s < piece.from - 1e-6 || q.s > piece.to + 1e-6) continue;
      if ([0.5, 0.9].every((d) => wasRoad(add(q.p, q.n, d))) || inFront(q)) { close(); last = null; begun = false; continue; }
      // (Nor where a piece from the junction next to it lies already: the two meet.)
      if (world.laid?.(...q.p)) { if (run) run.to = q.s; run = null; last = q.s; continue; }
      if (!run && !begun && onRoad(q)) continue;
      begun = true;
      if (!run) out.push(run = { at: [], from: last ?? (out.length || q.s > piece.from + 0.6 ? q.s : piece.from), to: q.s, spans: [] });
      last = null; run.to = q.s; run.at.push(q);
    }
    if (run) run.to = piece.to;
    if (out.length === 1 && out[0].from === piece.from && out[0].to === piece.to) return [piece];
    for (const r of out) r.spans = piece.spans.filter((q) => q.from < r.to - 0.1 && q.to > r.from + 0.1);
    return out.filter((r) => r.to - r.from > 1.2 && r.spans.length);
  });
  // Between the pieces the street keeps its own kerb: what walk stands out in the road in front of it is cleared.
  const strips = [], clears = [];
  if (all) pieces = pieces.length ? [{ from: 0, to: whole, spans }] : [];
  if (world.strips) for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1], path[i]], ins = [a, b].map((q) => slant.get(q) ?? (kept.has(q) ? front(q) : 0));
    if (!(slant.has(a) || slant.has(b)) || b.s - a.s < 0.05) continue;
    const far = Math.max(front(a), front(b)) + 0.3;
    if (far > Math.min(...ins) + 0.1 && ![a, b].some((q) => { for (let o = 0.3; o <= far; o += 0.3) { const p = add(q.p, q.n, -o); if (world.island(...p) || (world.footway && world.footway(...p) && o > ins[0])) return true; } return false; })) strips.push(hull([add(a.p, a.n, -ins[0]), add(b.p, b.n, -ins[1]), add(b.p, b.n, -Math.max(far, ins[1])), add(a.p, a.n, -Math.max(far, ins[0]))]));
  }
  if (world.strips) for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1], path[i]];
    if (pieces.some((q) => a.s > q.from - 1e-6 && b.s < q.to + 1e-6) || b.s - a.s < 0.05 || kept.has(a) || kept.has(b) || !world.onKerb(...a.p) || !world.onKerb(...b.p)) continue;
    let out = 0;
    for (let o = 0.25; o <= C.stray_m; o += 0.25) { const p = add(a.p, a.n, -o), q = add(b.p, b.n, -o); if ([p, q].some((v) => !inShapes(...v, world.road) || world.island(...v) || (o > 0.3 && world.onKerb(...v)))) { if (o > 0.3 && [p, q].some((v) => world.onKerb(...v))) out = 0; break; } out = o; }
    // (Walk that a mapped footway runs on is real, whatever the road's width says.)
    if (out > C.stray_m - 0.1 && [a, b].some((q) => world.paved(...add(q.p, q.n, -out - 0.3)) && world.paved(...add(q.p, q.n, -out / 2)))) out = 0;
    if (out && world.footway && [0.3, 0.6, 0.9].some((t) => { const m = add(a.p, sub(b.p, a.p), 0.5), w = add(m, a.n, -out * t); return world.paved(...w) && world.footway(...w); })) out = 0;
    // (Steps in a row that are cleared as far, on one straight line, are one strip.)
    const was = clears[clears.length - 1];
    if (out && was && was.b === a && was.out === out && dot(was.a.n, b.n) > 0.99999 && Math.abs(cross(sub(a.p, was.a.p), unit(sub(b.p, was.a.p)))) < 0.002) was.b = b;
    else if (out) clears.push({ a, b, out });
  }
  for (const { a, b, out } of clears) strips.push(hull([add(a.p, a.n, -0.06), add(b.p, b.n, -0.06), add(b.p, b.n, -out), add(a.p, a.n, -out)]));
  world.strips?.push(...strips);
  const layPiece = (piece) => {
    const cut = (s) => { const k = Math.max(1, path.findIndex((q) => q.s >= s - 1e-6)), a = path[k - 1], b = path[k], t = Math.max(0, Math.min(1, (s - a.s) / Math.max(1e-6, b.s - a.s))); return { ...(t < 0.5 ? a : b), p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t], s }; };
    const mine = [cut(piece.from), ...path.filter((q) => q.s > piece.from + 0.03 && q.s < piece.to - 0.03), cut(piece.to)];
    if (mine.length < 3) return null;
    // (Road again a few steps behind the kerb: a median or an island, which has its own builder.)
    const across = mine.filter((q) => [1, 2, 3].some((d) => inShapes(...add(q.p, q.n, d), world.road)) || world.island(...add(q.p, q.n, 1))).length;
    if (!all && across > mine.length * 0.5) { no("island", mine[mine.length >> 1].p); return null; }
    // Each side's depth: the middle one of the walk's depths along it.
    const order = [...new Set(mine.map((q) => q.side))], depth = new Map();
    for (const side of order) {
      const got = mine.filter((q) => q.side === side && !q.turn).filter((q, i, l) => l.length < 7 || i % 3 === 1).map((q) => deepAt(q.p, into[side])).filter((d) => d > 0.4).sort((a, b) => a - b);
      depth.set(side, got.length ? Math.max(C.depth_least_m, Math.min(C.depth_most_m, got[got.length >> 1])) : null);
    }
    const known = [...depth.values()].filter(Boolean), has = mine.filter(behind).length;
    if (all && !known.length) known.push(2);
    // (A hole in the walk is as deep as the walk on either side of it.)
    const hole = piece.spans.every((q) => q.hole);
    if (hole && !known.length) for (const e of [piece.from - 0.8, piece.to + 0.8]) if (e > 0 && e < whole) { const { p, n: nn } = placeAt(e), d = world.walkDepth(...p, ...nn); if (d > 0.4) known.push(Math.max(C.depth_least_m, Math.min(C.depth_most_m, d))); }
    if (piece.joined && !known.length) for (const q of [mine[0], mine[mine.length - 1]]) { const d = Math.max(...[-1, -0.4, 0, 0.4, 1].map((t) => deepAt(add(q.p, [-q.n[1], q.n[0]], t), q.n))); if (d > 0.4) known.push(Math.max(C.depth_least_m, Math.min(C.depth_most_m, d))); }
    if (!known.length || (!all && !hole && !piece.joined && has < mine.length * C.walked)) { no("no walk", mine[mine.length >> 1].p); return null; }
    for (const side of order) if (!depth.get(side)) depth.set(side, hole ? Math.min(...known) : Math.min(...known, 2.4));
    // The walk: a band behind each step of the kerb, joined, and none of it where the road is. Laid so it cannot cross
    // itself and cannot stand in the road, however sharp the corner and however deep its walks.
    // (A round's points are those of its own stretch: another's may lie inside its circle.)
    const arcOf = (span) => mine.filter((q) => q.turn && q.s > span.from - 0.02 && q.s < span.to + 0.02);
    const bands = [], fills = [], kerbs = [], corner = new Set();
    // (On to the old walk behind it, where only a hand or two of low ground would be left between; not over a lawn.)
    const deep = (q) => { const d = depth.get(q.side); for (let k = d; k < d + C.behind_m; k += 0.2) { const p = add(q.p, q.n, k + 0.1); if (world.paved(...p)) return k > d ? k + 0.2 : d; if (world.shut?.(...p)) return d; } return d; };
    for (const span of piece.spans) {
      const { t } = span;
      if (!t) continue;
      const arc = arcOf(span);
      if (t.out < 0 && arc.length > 1) {
        // (The inside of the corner: each side's band goes on to the point, and the round is cut off both.)
        for (const q of arc) corner.add(q);
        for (const [q, side] of [[arc[0], t.a], [arc[arc.length - 1], t.b]]) bands.push([hull([q.p, t.V, add(t.V, into[side], depth.get(side)), add(q.p, into[side], depth.get(side))])]);
        kerbs.push([[t.V, ...arc.map((q) => q.p)]]);
        continue;
      }
      // (The outside of a bend: what the round leaves behind its kerb was road, and is walk now.)
      if (arc.length > 1) fills.push([[...arc.map((q) => add(q.p, q.n, C.lip_m)), add(t.V, t.m, C.lip_m)]]);
    }
    for (let i = 1; i < mine.length; i += 1) {
      const [q, w] = [mine[i - 1], mine[i]];
      // (Where a step in the street's width was drawn out to a taper the kerb runs over what the roads' shape calls road.)
      const over = [q, w].map(({ p, n: nn }) => { let k = 0; while (k < C.jog_m + 0.4 && inShapes(...add(p, nn, k + 0.2), world.road)) k += 0.2; return k; });
      if (Math.max(...over) > 0 && Math.max(...over) < C.jog_m + 0.4) fills.push([hull([add(q.p, q.n, C.lip_m), add(w.p, w.n, C.lip_m), add(w.p, w.n, over[1] + 0.3), add(q.p, q.n, over[0] + 0.3)])]);
      if (!(corner.has(q) && corner.has(w))) bands.push([hull([q.p, w.p, add(w.p, w.n, deep(w)), add(q.p, q.n, deep(q))])]);
      kerbs.push([hull([add(q.p, q.n, -0.35), add(w.p, w.n, -0.35), add(w.p, w.n, C.lip_m), add(q.p, q.n, C.lip_m)])]);
    }
    // (Past its ends the ground is the street's own: a deep walk's band does not go on over the other street's kerb.)
    if (!all) for (const [q, dir] of [[mine[0], -1], [mine[mine.length - 1], 1]]) {
      const t = [-q.n[1] * dir, q.n[0] * dir], far = C.depth_most_m + 2, d = deep(q) + 0.05;
      kerbs.push([hull([add(q.p, q.n, -1), add(q.p, q.n, d), add(add(q.p, q.n, d), t, far), add(add(q.p, q.n, -1), t, far)])]);
    }
    const solid = (l) => l.map((p) => p.map((r) => r.map((v) => [Math.round(v[0] * 1000) / 1000, Math.round(v[1] * 1000) / 1000]))).filter((p) => Math.abs(area(p[0])) > 0.004);
    let walk = [];
    try {
      walk = all ? solid([[[...all]]]) : world.clip.union(...solid(bands));
      walk = world.clip.difference(walk, ...world.road, ...solid(kerbs));
      if (fills.length) walk = world.clip.union(walk, ...solid(fills));
    } catch { walk = []; }
    // (Its scraps go, and holes no wider than a hand are closed.)
    walk = walk.filter((p) => Math.abs(area(p[0])) > 0.4).map((p) => p.filter((r, k) => !k || Math.abs(area(r)) > 0.3).map((r) => r.slice(0, -1)));
    if (!walk.length) { no("no room for a walk", mine[mine.length >> 1].p); return null; }
    if (world.lane && !piece.joined) {
      let m2 = 0;
      for (const [ring, ...holes] of walk) { const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); for (let x = Math.min(...xs) + 0.15; x < Math.max(...xs); x += 0.3) for (let z = Math.min(...zs) + 0.15; z < Math.max(...zs); z += 0.3) if (wasRoad([x, z]) && inRing(x, z, ring) && !holes.some((h) => inRing(x, z, h))) m2 += 0.09; }
      if (m2 > C.road_kept_m2) { no("the road stays", mine[mine.length >> 1].p); return null; }
    }
    const wedge = [], corners = [], mid = mine[mine.length >> 1];
    for (const span of piece.spans) {
      const { t } = span;
      if (!t) continue;
      const arc = arcOf(span);
      if (!arc.length) continue;
      const reach = (q) => (t.out < 0 ? add(q.p, q.n, 0.04) : add(q.p, q.n, 0.04)), tip = t.out < 0 ? add(t.V, t.m, -0.06 / Math.cos(t.bend / 2)) : null;
      // (Only a corner of the walk leaves road outside its round; round the outside of a bend the walk fills in.)
      if (tip) for (let i = 1; i < arc.length; i += 1) wedge.push([tip, reach(arc[i - 1]), reach(arc[i])]);
      corners.push({ x: arc[arc.length >> 1].p[0], z: arc[arc.length >> 1].p[1], r: Math.max(2.5, Math.hypot(...sub(arc[0].p, arc[arc.length - 1].p)) / 2) });
    }
    // (Its ramps are the ones made on this kerb.)
    const mineRamps = made.filter((r) => r.s > piece.from && r.s < piece.to);
    return { ramps: mineRamps, K: mid.p, path: mine.map(({ p, n: nn, turn }) => ({ p, n: nn, turn })), walk, wedge, turns: corners, radius: Math.min(...piece.spans.filter((q) => q.t).map((q) => q.t.r), 99), length: piece.to - piece.from, closed: Boolean(all) };
  };
  const plans = [];
  for (const piece of pieces) { yield; plans.push(layPiece(piece)); }
  // A piece that ran on to meet another, which is not laid or is the next junction's, would stand open in the road there:
  // it goes back to where there was a walk.
  if (!all) for (const [i, piece] of pieces.entries()) {
    if (!plans[i] || piece.joined) continue;
    const meets = (e) => pieces.some((q, k) => k !== i && plans[k] && q.from < e + 0.8 && q.to > e - 0.8) || world.laid?.(...placeAt(Math.max(0, Math.min(whole, e))).p), alone = (e) => e > 0.1 && e < whole - 0.1 && !meets(e), on = path.filter((q) => q.s >= piece.from - 1e-6 && q.s <= piece.to + 1e-6);
    let { from, to } = piece;
    if (alone(to)) while (on.length && onRoad(on[on.length - 1])) to = on.pop().s;
    if (alone(from)) while (on.length && onRoad(on[0])) from = on.shift().s;
    if (from === piece.from && to === piece.to) continue;
    const spans = piece.spans.filter((q) => q.from < to - 0.1 && q.to > from + 0.1);
    yield;
    plans[i] = to - from > 1.2 && spans.length ? layPiece({ ...piece, from, to, spans }) : null;
  }
  return plans.filter(Boolean);
}
/**
 * Old walk that ran straight across a street's mouth, between two corners that are laid now: each takes its own side of
 * it, and the middle stood alone in the road. The strips ([[x, z]...]) to clear; ``plans`` those just laid, ``others`` those
 * laid before (the other side may be the next junction's).
 */
export function mouthStrips(plans, others, world) {
  const of = (l) => l.flatMap((p) => p.turns.map((t) => [t.x, t.z])), own = of(plans), turns = [...own, ...of(others)], out = [], road = (p) => inShapes(...p, world.road) && !world.island(...p);
  for (let i = 0; i < own.length; i += 1) for (let j = i + 1; j < turns.length; j += 1) {
    const [a, b] = [turns[i], turns[j]], w = sub(b, a), L = Math.hypot(...w); if (L < 5 || L > 20) continue;
    const u = unit(w), n = [-u[1], u[0]], ts = Array.from({ length: Math.floor(L / 0.5) + 1 }, (_, k) => k * 0.5), old = (o) => { const l = ts.map((t) => add(add(a, u, t), n, o)).filter(road); return l.length * 0.5 > L * 0.6 && l.filter((p) => world.paved(...p)).length > l.length * 0.9; };
    // (The two corners need not face each other to a hair: the walk is looked for a few steps to either side.)
    const at = [0, 1, -1, 2, -2, 3, -3].find(old); if (at === undefined) continue;
    let lo = at, hi = at; while (lo > at - 8 && old(lo - 0.25)) lo -= 0.25; while (hi < at + 8 && old(hi + 0.25)) hi += 0.25;
    const on = ts.filter((t) => road(add(add(a, u, t), n, (lo + hi) / 2))), [t0, t1] = [on[0], on[on.length - 1]];
    out.push(hull([[t0, lo - 0.3], [t1, lo - 0.3], [t1, hi + 0.3], [t0, hi + 0.3]].map(([t, o]) => add(add(a, u, t), n, o))));
  }
  return out;
}
/**
 * The ramp under each pad that lies along a path, made on that path: let down square to the kerb as it now runs, not to
 * the one the pad was first laid by. ``world.pads``: rings of four corners; two close together share one (joinRamps).
 */
function padRamps(path, world, C) {
  const list = [];
  const paved = (x, z) => [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].some(([a, b]) => world.paved(x + a, z + b)) && !inShapes(x, z, world.road);
  for (const pad of world.pads) {
    const c = [0, 1].map((k) => pad.reduce((m, p) => m + p[k], 0) / pad.length);
    let best = null, d = C.pad_reach_m;
    for (const q of path) { const e = Math.hypot(...sub(c, q.p)); if (e < d) { d = e; best = q; } }
    if (!best || dot(sub(c, best.p), best.n) < 0.2) continue;
    const n = best.n, t = [-n[1], n[0]], us = pad.map((p) => dot(sub(p, best.p), n)), vs = pad.map((p) => dot(sub(p, best.p), t));
    const u0 = Math.max(0.05, Math.min(...us)), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), at = (u, v) => add(add(best.p, n, u), t, v);
    const frame = { outX: n[0], outZ: n[1], acrossX: t[0], acrossZ: t[1], width: v1 - v0, depth: u1 - u0, corners: [at(u0, v0), at(u0, v1), at(u1, v1), at(u1, v0)], of: pad };
    const ramp = rampOf(frame, paved, RAMP, u0);
    if (ramp) list.push(ramp);
  }
  return joinRamps(list, RAMP, paved).map((r) => {
    const xs = r.shape.map((p) => p[0]), zs = r.shape.map((p) => p[1]);
    let s = 0, d = Infinity;
    for (const q of path) { const e = Math.hypot(...sub(r.kerb, q.p)); if (e < d) { d = e; s = q.s; } }
    return { ...r, s, ramp: true, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  });
}
//: Whether an old ramp gives way to a plan's: its pads are on the plan's ramps, or it stands on the plan's walk.
export const rampReplaced = (old, plan) => plan.ramps.some((r) => r.pads.some(({ of }) => inConvex(of.reduce((m, p) => m + p[0], 0) / of.length, of.reduce((m, p) => m + p[1], 0) / of.length, old.shape, 0.1)))
  || plan.pieces.some((ring) => inConvex(old.kerb[0] + old.out[0] * 0.8, old.kerb[1] + old.out[1] * 0.8, ring));
//: Whether (x, z) is in a ring.
export function inRing(x, z, ring) {
  let on = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) { const [a, b] = [ring[i], ring[j]]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) on = !on; }
  return on;
}
//: Whether (x, z) is in shapes of [ring, hole...].
export const inShapes = (x, z, shapes) => shapes.some(([outer, ...holes]) => inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h)));
/**
 * A plan's ground as convex pieces: ``triangulate(ring, holes)`` -> triangles of points. ``street_m`` how far out in the
 * road the scraps of the old walk are cleared, never past the roadway's other edge nor onto an island.
 */
export function finishPlan(plan, triangulate, { street_m = OUTLINE.radius_m, island = () => false, road = [] } = {}) {
  // How far out into the road what lay there is cleared, for each step of the kerb.
  plan.outs = plan.path.slice(1).map((b, i) => {
    const a = plan.path[i];
    // (In front of a round the old corner's point comes first, which was no road.)
    let out = 0.3, met = !(a.turn && b.turn);
    for (; out < street_m; out += 0.3) {
      const ps = [a, b].map((q) => add(q.p, q.n, -out - 0.3)), on = ps.every((p) => inShapes(...p, road));
      if (ps.some((p) => island(...p)) || (!on && (met || out > 2.5))) break;
      met = met || on;
    }
    return out;
  });
  return clearOf(plan, triangulate);
}
//: A plan with its walk as convex pieces, and all the ground that is cut free for it.
export function clearOf(plan, triangulate) {
  const convex = (l) => l.map(hull).filter((t) => t.length > 2), lip = OUTLINE.lip_m;
  plan.pieces = convex(plan.walk.flatMap(([outer, ...holes]) => triangulate(outer, holes)));
  plan.clear = [...plan.pieces, ...convex(plan.wedge), ...convex(plan.outs.map((out, i) => { const a = plan.path[i], b = plan.path[i + 1]; return [add(a.p, a.n, lip), add(b.p, b.n, lip), add(b.p, b.n, -out), add(a.p, a.n, -out)]; }))];
  // (And a hand past each end, on the road's side: what stuck out there is not cut off flush and left as a splinter.)
  const n = plan.path.length;
  if (!plan.closed) for (const [q, r, out] of [[plan.path[0], plan.path[1], plan.outs[0]], [plan.path[n - 1], plan.path[n - 2], plan.outs[n - 2]]]) {
    const t = unit(sub(q.p, r.p)), e = add(q.p, t, 0.3);
    if (out > 0.5) plan.clear.push(...convex([[add(q.p, q.n, -0.1), add(e, q.n, -0.1), add(e, q.n, -out), add(q.p, q.n, -out)]]));
  }
  return plan;
}

export const LOT = {
  step_m: 1, walk_most_m: 8, probe_m: 0.1,
  gap_m: 1.5, gap_least_m: 0.25,        // the walk is carried back to the lot over a strip this wide
  bend_m: 0.5,                          // two steps whose edges lie further apart than this are two strips
  lap_m: 0.03,
};
/**
 * The strip between a street's walk and the lots behind it: the walk stopped short of the property line and only low
 * concrete lay there, a ditch a step deep and a metre wide. ``roads``: [[x, z, half]...] each; ``world``: paved(x, z) the
 * walk, lot(x, z) a lot's ground or a building, refused(x, z) roadway or an island. Returns quads, the walk's side first.
 */
export function lotStrips(roads, world, L = LOT) {
  const quads = [];
  for (const pts of roads) for (const side of [1, -1]) for (let i = 1; i < pts.length; i += 1) {
    const [ax, az, ha] = pts[i - 1], [bx, bz, hb] = pts[i], span = Math.hypot(bx - ax, bz - az);
    if (span < 0.2) continue;
    const u = [(bx - ax) / span, (bz - az) / span], n = [-u[1] * side, u[0] * side], steps = Math.max(1, Math.round(span / L.step_m));
    const at = (t, d) => { const h = ha + (hb - ha) * t / span + d; return [ax + u[0] * t + n[0] * h, az + u[1] * t + n[1] * h]; };
    const probe = (t) => {
      let walk = 0;
      for (let d = 0.3; d <= L.walk_most_m; d += L.probe_m) {
        const p = at(t, d);
        if (world.paved(...p)) { walk = d; continue; }
        if (!walk) { if (d > 1.5) return null; continue; }
        if (world.refused(...p) || d - walk > L.gap_m) return null;
        if (world.lot(...p)) return d - walk > L.gap_least_m ? [walk, d] : null;
      }
      return null;
    };
    const got = Array.from({ length: steps }, (_, k) => probe((k + 0.5) * span / steps));
    for (let k = 0; k < steps; k += 1) {
      if (!got[k]) continue;
      let m = k; while (m + 1 < steps && got[m + 1] && Math.abs(got[m + 1][0] - got[m][0]) < L.bend_m && Math.abs(got[m + 1][1] - got[m][1]) < L.bend_m) m += 1;
      // (On past its ends by its own width, over ground nothing is laid on: the square behind a corner.)
      let from = k * span / steps, to = (m + 1) * span / steps;
      const w0 = got[k][1] - got[k][0], w1 = got[m][1] - got[m][0], open = (t, g) => { const p = at(t, (g[0] + g[1]) / 2); return !world.paved(...p) && !world.lot(...p) && !world.refused(...p); };
      if (k === 0 || !got[k - 1]) { let e = 0; while (e < w0 && open(from - e - 0.1, got[k])) e += 0.1; from -= e; }
      if (m === steps - 1 || !got[m + 1]) { let e = 0; while (e < w1 && open(to + e + 0.1, got[m])) e += 0.1; to += e; }
      for (let q = k; q <= m; q += 1) {
        const t0 = q === k ? from : q * span / steps, t1 = q === m ? to : (q + 1) * span / steps, mean = (a, b, j) => (a && b && Math.abs(a[j] - b[j]) < L.bend_m ? (a[j] + b[j]) / 2 : null);
        const near = (j, e) => (e ? mean(got[q], q < m ? got[q + 1] : null, j) : mean(got[q], q > k ? got[q - 1] : null, j)) ?? got[q][j];
        quads.push([at(t0, near(0, 0) - L.lap_m), at(t1, near(0, 1) - L.lap_m), at(t1, near(1, 1) + L.lap_m), at(t0, near(1, 0) + L.lap_m)]);
      }
      k = m;
    }
  }
  return quads;
}
