// The way a long vehicle -- a bus above all -- is driven: its own path, not a car's.
//
// A car is drawn as a point on its lane's line with its body along it, and turns round a corner
// on a curve sized for a car. A bus is twelve metres long with its wheels seven apart: taken round
// a car's curve its back wheels cut across the inside kerb, and its body, held along a line its
// back half never follows, swung through the poles at the corner (the owner, 2026-12-16: "they are
// trying to turn the same way, hitting sidewalks and poles, then still glitching"). Here:
//
// * The path is the FRONT AXLE's. The back axle follows it as a trailer does (a tractrix: it is
//   pulled toward the front axle, a wheelbase behind it), so the body cuts inside a turn by just
//   as much as a real one does -- the off-tracking -- and never jumps: its place is the path's.
// * Each corner is planned for the body: how far into the junction the front goes before it turns
//   (later than a car), how wide it swings into the street it turns into (using the far lane, and
//   the far side of the line on a narrow street, as a bus driver does), and how soon it comes back
//   -- the plan whose whole swept body stays on the carriageway, with the least swing.
// * At a stop it pulls in to the kerb as drawn (the bus zone), stands with its front door by the
//   pole, clear of the junction, and pulls back out; a stand whose body would be over a kerb is
//   moved along the way to where it is not (standD).
// * It slows for a turn (its lateral acceleration held to what a standing passenger takes), pulls
//   away from a stop and brakes for the next, and keeps its timetable: the cruise between is what
//   the timetable's time for the leg leaves.
//
// Pure: no three.js, no page. The carriageway as drawn is people.mjs carriagewayAt (null in node:
// the streets' own widths are used, as a ribbon each).

import { LANE, carriagewayAt, carriagewayGen, drawnSeg, islandAt, laneIslandsGen, laneOffset, lanePlan, laneCount } from "./people.mjs";

//: A long vehicle's body: length, width, wheelbase, front overhang (m), from the makers' figures
//: where it is a kind the city draws (a New Flyer XT40 for Muni's 40-foot bus, an Isuzu NPR-type
//: box truck, the Ram ProMaster 159", the refuse truck's chassis); else from its length.
export const LONG_BODIES = {
  bus: { length: 12.2, width: 2.59, wheelbase: 7.2, front: 2.3 },
  box_truck: { length: 7.1, width: 2.29, wheelbase: 4.3, front: 1.1 },
  delivery_van: { length: 6.36, width: 2.05, wheelbase: 4.04, front: 1.0 },
  refuse_truck: { length: 9.6, width: 2.5, wheelbase: 5.5, front: 1.5 },
  street_sweeper: { length: 6.2, width: 2.4, wheelbase: 3.6, front: 1.2 },
  ambulance: { length: 7.0, width: 2.58, wheelbase: 4.5, front: 1.0 },
};
//: The body of ``model`` (LONG_BODIES), or one of ``length`` x ``width``: its wheelbase three
//: fifths of its length, its front overhang a sixth. ``rear``: its back overhang; ``centre``: how
//: far ahead of its back axle the middle of its body is.
export function longBody(model, length = null, width = null) {
  const b = LONG_BODIES[model] || { length: length || 4.6, width: width || 1.9, wheelbase: (length || 4.6) * 0.6, front: (length || 4.6) / 6 };
  const rear = b.length - b.wheelbase - b.front;
  return { ...b, rear, centre: b.length / 2 - rear };
}

//: How a bus is driven. ``step``: the path's sampling (m); ``warm_m``: how far back the back axle
//: is followed from to be where it is (a tractrix forgets where it began in a few wheelbases);
//: ``a_lat``: the most sideways acceleration on a turn (m/s^2: a standing passenger's comfort is
//: about 1.2); ``turn_min``: the least speed it rolls round one at; ``accel``/``decel``: pulling
//: away and braking (m/s^2); ``cruise_max``: the fastest it goes between; ``pull_m``: the road it
//: takes to pull in to the kerb or out again; ``kerb_gap``: how far its side stands off the kerb
//: as drawn at a stop; ``door_m``: its front door behind its nose (the pole is by it);
//: ``junction_clear_m``: how far its body keeps from a junction's middle standing at a stop (as
//: well as the crossing street's half width); ``corner_rad``: a bend under this is not a corner.
export const BUS_PATH = { step: 0.5, warm_m: 40, a_lat: 1.1, turn_min: 2.2, accel: 0.9, decel: 1.1, cruise_max: 15, cruise_min: 2.5, pull_m: 26, kerb_gap: 0.35,
  door_m: 1.2, pole_reach_m: 25, junction_clear_m: 3, corner_rad: 0.004, check_step: 1, max_tries: 200 };
//: The corner plans tried: the front's legs into and out of the corner (m), how far it swings out
//: into the street it turns into (m: toward the far lane and the middle line, away from the
//: inside kerb) and how far before the corner (m: a little away from the inside kerb first).
// (Swings and legs widened 12-17, docs/136c: a 12 m bus on the drawn corners needs up to 8.5 m out
// and 6 m in, and legs to 20 / 30 m, to keep its body on the road -- turning buses off it 14.8% ->
// 8.2% in the sweep. The least swing that clears is still taken first.)
export const BUS_TURN = { legs: [1.5, 4, 8, 14, 20], legs_out: [3, 8, 14, 22, 30], first: [[1.5, 8], [4, 8], [1.5, 14], [4, 14]], swing_out: [0, 1, 2, 3, 4, 5.5, 7, 8.5], swing_in: [0, 1, 2, 3, 4.5, 6], back_m: 14, ahead_m: 10, cost_out: 1, cost_in: 1.6, cost_leg: 0.04, cost_cross: 3, cost_span: 0.3 };

const KEYS = ["halves", "classes", "parks", "lanes", "oneways", "bikes", "twins"];
//: Bends to be made one (joinRoutes): each of more than ``bend_rad``, on pieces shorter than
//: ``piece_m`` (``same_m`` where they bend the same way), over no more than ``span_m``; the ways
//: either side meeting within ``reach_m``.
export const MERGE = { bend_rad: 0.05, piece_m: 7, same_m: 14, span_m: 24, reach_m: 14 };
// (How far either side of a corner its curve may reach over pieces that hardly bend.)
const ROOM_M = 40;
// How far from its vertex a corner's swing can reach: its room, and the longest swing in or out.
const SWING_REACH_M = ROOM_M + 45;

//: One route of ``parts`` (routes, each starting where the one before ends): {route, joins: [s of
//: each part's start]}. Where the way doubles back on itself at a join (the stop's node is a
//: little way down a side street, a turnaround) the spike is cut off: a bus does not drive into a
//: side street and back out of it to stand at a stop (a 180 degree turn on the spot, as it did).
// How far (m) the way goes back over itself from a reversal at vertex v: the length back from v
// over which the way on from it runs within 4 m of it (each side's vertices paired in turn).
const SPIKE_M = 30;
function spikeDepth(pts, v) {
  let depth = 0;
  for (let k = 1; v - k >= 0 && v + k < pts.length; k += 1) {
    const p = pts[v - k], q = pts[v + k];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 4) break;
    depth += Math.hypot(pts[v - k + 1][0] - p[0], pts[v - k + 1][1] - p[1]);
    if (depth >= SPIKE_M) break;
  }
  return depth;
}
const polyLength = (p) => { let L = 0; for (let i = 1; i < p.length; i += 1) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };
export function joinRoutes(parts) {
  const pts = [], ids = [], per = Object.fromEntries(KEYS.map((k) => [k, []])), marks = [];
  let given = 0;
  for (const r of parts) {
    if (!r || !r.pts?.length) continue;
    const first = !pts.length;
    // (With how far along the parts as given it is: the joined way is no longer, so a join is
    // looked for no further on -- not where a way doubling back passes the same node again.)
    marks.push(first ? [r.pts[0][0], r.pts[0][1], 0] : [pts[pts.length - 1][0], pts[pts.length - 1][1], given]);
    given += r.length ?? polyLength(r.pts);
    for (let i = first ? 0 : 1; i < r.pts.length; i += 1) {
      if (!first && i === 1) for (const k of KEYS) per[k][per[k].length - 1] = r[k]?.[0] ?? per[k][per[k].length - 1] ?? null;
      pts.push([r.pts[i][0], r.pts[i][1]]); ids.push(r.ids?.[i] ?? -1);
      for (const k of KEYS) per[k].push(r[k]?.[i] ?? r[k]?.[i - 1] ?? (k === "halves" ? 3 : k === "lanes" ? 2 : null));
    }
  }
  const drop = (v) => { pts.splice(v, 1); ids.splice(v, 1); for (const k of KEYS) per[k].splice(v, 1); };
  // Points on top of each other, and reversals at a short piece.
  const unspike = () => {
    for (let v = 1; v < pts.length; v += 1) if (Math.hypot(pts[v][0] - pts[v - 1][0], pts[v][1] - pts[v - 1][1]) < 0.05) { drop(v); v -= 1; }
    for (let v = 1; v < pts.length - 1; v += 1) {
      const ax = pts[v][0] - pts[v - 1][0], az = pts[v][1] - pts[v - 1][1], bx = pts[v + 1][0] - pts[v][0], bz = pts[v + 1][1] - pts[v][1];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), bend = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
      // (Only a short one: how far the way goes back over itself from the tip. A way that runs a
      // block down a street and back up it -- a router's way round a turn it may not make -- is
      // driven as it is: cut, the stop on it would be off the way, and the drive past it twice as fast.)
      if (bend > 2.4 && Math.min(la, lb) < SPIKE_M && pts.length > 3 && spikeDepth(pts, v) < SPIKE_M) {
        // (The piece kept is the longer one's street.)
        if (la < lb) for (const k of KEYS) per[k][v - 1] = per[k][v];
        drop(v);
        if (v < pts.length && Math.hypot(pts[v][0] - pts[v - 1][0], pts[v][1] - pts[v - 1][1]) < 0.05) drop(v);
        v = Math.max(0, v - 2);
      }
    }
  };
  unspike();
  // A turn the map draws as two or three bends a few metres apart (a junction's short links, a
  // jog where two ways meet off square) is one turn to a bus: its bends made one, where the ways
  // either side meet (or, a jog that goes on the same way, a straight past it).
  const len = (i) => Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  for (let v = 1; v < pts.length - 2; v += 1) {
    if (Math.abs(bendAt(pts, v)) < MERGE.bend_rad) continue;
    let w = v, span = 0;
    // (On a longer piece only bends the same way: a turn drawn in two halves; an S is a jog only when short.)
    const same = (k) => Math.sign(bendAt(pts, k)) === Math.sign(bendAt(pts, v));
    while (w + 1 < pts.length - 1 && (len(w) < MERGE.piece_m || (len(w) < MERGE.same_m && same(w + 1))) && span + len(w) < MERGE.span_m && Math.abs(bendAt(pts, w + 1)) >= MERGE.bend_rad) { span += len(w); w += 1; }
    if (w === v) continue;
    const [ax, az] = pts[v - 1], [px, pz] = pts[v], [qx, qz] = pts[w], [bx, bz] = pts[w + 1];
    const ux = px - ax, uz = pz - az, wx = bx - qx, wz = bz - qz, lu = Math.hypot(ux, uz) || 1, lw = Math.hypot(wx, wz) || 1;
    const cr = (ux / lu) * (wz / lw) - (uz / lu) * (wx / lw);
    // The vertex kept: the sharpest bend of them (the junction's node, for its id).
    let keep = v;
    for (let k = v; k <= w; k += 1) if (Math.abs(bendAt(pts, k)) > Math.abs(bendAt(pts, keep))) keep = k;
    let at = null;
    if (Math.abs(cr) > 0.08) {
      const t = ((qx - px) * (wz / lw) - (qz - pz) * (wx / lw)) / cr;
      const X = [px + (ux / lu) * t, pz + (uz / lu) * t];
      if (Math.hypot(X[0] - px, X[1] - pz) < span + MERGE.reach_m && Math.hypot(X[0] - qx, X[1] - qz) < span + MERGE.reach_m) at = X;
    }
    const keepAttrs = Object.fromEntries(KEYS.map((k) => [k, per[k][w]])), keepId = ids[keep];
    for (let k = w; k >= v; k -= 1) { pts.splice(k, 1); ids.splice(k, 1); for (const key of KEYS) per[key].splice(k, 1); }
    if (at) {
      pts.splice(v, 0, at); ids.splice(v, 0, keepId);
      for (const key of KEYS) per[key].splice(v, 0, keepAttrs[key]);
    }
    v = Math.max(0, v - 1);
  }
  unspike();
  const s = [0];
  for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const route = { pts, s, ids, ...per, length: s[s.length - 1], mode: "drive" };
  // Each join: where its node falls on what is left (along from the last).
  const joins = [];
  let from = 0;
  for (const [x, z, upTo] of marks) { const at = nearestOn(route, x, z, from, upTo + 5); joins.push(at.d); from = at.d; }
  return { route, joins };
}
//: The nearest point of ``route`` to (x, z) between ``d0`` and ``d1``: {d, m (how far off)}.
export function nearestOn(route, x, z, d0 = 0, d1 = Infinity) {
  const { pts, s } = route;
  let best = { d: Math.max(0, Math.min(route.length, d0)), m: Infinity };
  for (let i = 0; i + 1 < pts.length; i += 1) {
    if (s[i + 1] < d0 || s[i] > d1) continue;
    const ax = pts[i][0], az = pts[i][1], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, L2 = dx * dx + dz * dz || 1;
    let t = ((x - ax) * dx + (z - az) * dz) / L2;
    t = Math.max(0, Math.min(1, t));
    let d = s[i] + t * (s[i + 1] - s[i]);
    d = Math.max(d0, Math.min(d1, d));
    const q = pointOn(route, d), m = Math.hypot(q.x - x, q.z - z);
    if (m < best.m) best = { d, m };
  }
  return best;
}
// The segment d is on (binary search).
function segAt(s, d) {
  let lo = 0, hi = s.length - 1;
  if (d <= 0) return 0;
  if (d >= s[hi]) return Math.max(0, hi - 1);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= d) lo = m; else hi = m; }
  return lo;
}
// The centre line at d (carried on straight past either end): {x, z, ux, uz, i}.
export const centreOn = (route, d) => pointOn(route, d);
function pointOn(route, d) {
  const { pts, s } = route, i = segAt(s, d), a = pts[i], b = pts[i + 1] || pts[i], L = s[i + 1] - s[i] || 1;
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, t = d - s[i];
  return { x: a[0] + ux * t, z: a[1] + uz * t, ux, uz, i };
}
const smooth = (u) => { const w = Math.max(0, Math.min(1, u)); return w * w * (3 - 2 * w); };
const wrap = (a) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
function bendAt(pts, v) {
  const ax = pts[v][0] - pts[v - 1][0], az = pts[v][1] - pts[v - 1][1], bx = pts[v + 1][0] - pts[v][0], bz = pts[v + 1][1] - pts[v][1];
  return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
}

// ---- the path ----------------------------------------------------------------------------------
//: The front axle's path along ``route`` for ``body`` (longBody), standing at ``stands`` (each {d,
//: the front axle's place along the route}): kept as {route, body, lane, kerb, corners, stands}.
//: The corners are planned as they are first driven (planCorners), the carriageway as drawn
//: where it is known (and again when it changes).
export function busPath(route, body, stands = []) {
  const n = route.pts.length, lane = new Float32Array(n), kerb = new Float32Array(n);
  const plan = lanePlan(route);
  for (let i = 0; i + 1 < n; i += 1) {
    const half = route.halves?.[i] ?? 3, cls = route.classes?.[i] ?? null, park = route.parks?.[i] ?? null;
    // The kerb lane; the leftmost before a left turn close ahead on this block (as a car does).
    let j = 0;
    if (plan) {
      const lanes = laneCount(route, i);
      for (let v = i + 1; v < n - 1 && route.s[v] - route.s[i + 1] < 90; v += 1) if (plan.turn[v]) { if (plan.turn[v] < 0) j = lanes - 1; break; }
    }
    lane[i] = laneOffset(half, cls, park, i, route, j);
    // (As drawn -- docs/137a: the kerb lane painted; in to the kerb drawn where a parking lane is.)
    const d = drawnSeg(route, i);
    if (d) { const l0 = j === 0 ? lane[i] : laneOffset(half, cls, park, i, route, 0); kerb[i] = d.park !== null && d.park !== undefined ? Math.max(l0, d.kerb - BUS_KERB_DEFAULT) : l0; continue; }
    const l0 = LANE(half, cls, park), parked = park === true || (park === null && cls === "residential");
    kerb[i] = parked ? Math.max(l0, half - BUS_KERB_DEFAULT) : l0;
  }
  lane[n - 1] = lane[Math.max(0, n - 2)]; kerb[n - 1] = kerb[Math.max(0, n - 2)];
  const path = { route, body, lane, kerb, corners: new Array(n).fill(null), stands: [], gen: -1, nudge: null, kerbAt: null };
  return setStands(path, stands.map((q) => (typeof q === "number" ? q : q.d)));
}
//: The stands along ``path``: each {d} (its front axle's place), with the road it pulls in over
//: before it (to have its back axle at the kerb too) and out over after.
export function setStands(path, ds) {
  const B = path.body, P = BUS_PATH.pull_m;
  path.stands = ds.map((d) => { const in1 = d - B.wheelbase * 1.5, out0 = d + 1; return { d, in0: in1 - P, in1, out0, out1: out0 + P * 0.8 }; });
  return path;
}
//: Stand ``k`` of ``path``'s place (its front axle's, along the route), moved -- where the
//: carriageway as drawn is known and the bus standing there would be over a kerb (a stop just past
//: a turn, its body still round it; a kerb that juts) -- to the nearest place along the way where
//: it is not, ahead first (SETTLE_STEPS), keeping 20 m from the stands either side.
export const SETTLE_STEPS = [3, -3, 6, -6, 9, 12, -9, 15, 20, 25];
export const SETTLE_TURN = 4;
export function standD(path, k) {
  const st = path.stands[k];
  if (!st) return null;
  const gen = `${carriagewayGen()}:${laneIslandsGen()}`;
  if (st.settled === gen) return st.d;
  st.settled = gen;
  st.d = st.d0 ?? st.d; st.d0 = st.d;
  setZones(path, st);
  if (carriagewayAt(...frontXZ(path, st.d)) === null) return st.d;
  const lo = (path.stands[k - 1]?.d ?? -Infinity) + 20, hi = (path.stands[k + 1]?.d0 ?? path.stands[k + 1]?.d ?? Infinity) - 20;
  const off = (d) => { st.d = d; setZones(path, st); return standingOff(path, d); };
  // (Into a junction's or a turn's way (standAt's clearances) only for a good deal less over the kerb.)
  const B = path.body, clear = (d) => !(path.junctions || []).some((j) => {
    const reach = j.half + BUS_PATH.junction_clear_m, after = reach + (j.turn ? B.wheelbase * 1.5 : 0);
    return d + B.front > j.d - reach && d - B.wheelbase - B.rear < j.d + after;
  });
  let best = st.d0, bestOff = off(st.d0) + (clear(st.d0) ? 0 : SETTLE_TURN);
  for (const dd of SETTLE_STEPS) {
    if (bestOff === 0) break;
    const d = st.d0 + dd;
    if (d < lo || d > hi) continue;
    const o = off(d) + (clear(d) ? 0 : SETTLE_TURN);
    if (o < bestOff) { best = d; bestOff = o; }
  }
  st.d = best; setZones(path, st);
  return st.d;
}
function frontXZ(path, d) { frontAt(path, d, FA); return [FA.x, FA.z]; }
// How many of the body's outline points (and its sides' middles) are off the road standing at d.
function standingOff(path, d) {
  const p = poseAt(path, d), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = -fz, rz = fx, B = path.body, w = B.width / 2 - 0.05, l = B.length / 2 - 0.05;
  const i0 = segAt(path.route.s, d - 20), i1 = segAt(path.route.s, d + 5);
  let n = 0;
  for (let f = -l; f <= l + 1e-6; f += l / 3) for (const q of [-w, w]) if (offRoad(path.route, i0, i1, p.x + fx * f + rx * q, p.z + fz * f + rz * q)) n += 1;
  return n;
}
function setZones(path, st) {
  const B = path.body, P = BUS_PATH.pull_m, in1 = st.d - B.wheelbase * 1.5, out0 = st.d + 1;
  st.in0 = in1 - P; st.in1 = in1; st.out0 = out0; st.out1 = out0 + P * 0.8;
}
//: (transit.mjs BUS_KERB_M: how far in from the street's edge a bus at a stop has its middle.)
export const BUS_KERB_DEFAULT = 1.45;

// The road's lateral offset (right of the centre line) of the front axle at d, on the straight:
// its lane, eased over a taper where the lane moves at a vertex no corner is planned at; in to
// the kerb by a stop; swung out before and after a corner as the corner's plan says.
function offsetAt(path, d) {
  const { route, lane, kerb } = path, s = route.s, i = segAt(s, d);
  let o = lane[i] + (path.nudge ? path.nudge[i] : 0);
  // Tapers at the vertices within reach where the lane steps and the way goes on straight (each
  // over no more than 40 m: those within 20 m).
  let t0 = i + 1;
  while (t0 > 1 && s[t0 - 1] > d - 20) t0 -= 1;
  for (let v = Math.max(1, t0); v <= route.pts.length - 2 && s[v] < d + 20; v += 1) {
    const c = path.corners[v];
    if (c && c.zb > c.za) continue;
    const step = lane[v] - lane[v - 1] + (path.nudge ? path.nudge[v] - path.nudge[v - 1] : 0);
    if (Math.abs(step) < 0.02) continue;
    const L = Math.max(4, Math.min(40, Math.abs(step) * 8)), u = (d - s[v]) / L + 0.5;
    if (u <= 0 || u >= 1) continue;
    o += step * (smooth(u) - (s[v] <= d ? 1 : 0));
  }
  // In to the kerb at a stop.
  let pull = 0, at = null;
  for (const st of path.stands) {
    if (st.in0 > d) break;
    if (d > st.out1) continue;
    const w = d < st.in1 ? smooth((d - st.in0) / Math.max(0.1, st.in1 - st.in0)) : d > st.out0 ? 1 - smooth((d - st.out0) / Math.max(0.1, st.out1 - st.out0)) : 1;
    if (w > pull) { pull = w; at = st; }
  }
  if (pull > 0) {
    const k = at.kerbO ?? (path.kerbAt ? path.kerbAt(i) : kerb[i]);
    if (k > o) o += (k - o) * pull;
  }
  // Swung out for a corner near (any whose swing could reach d: SWING_REACH_M either side).
  let v0 = i;
  while (v0 > 1 && s[v0 - 1] > d - SWING_REACH_M) v0 -= 1;
  for (let v = v0, last = route.pts.length - 2; v <= last && s[v] < d + SWING_REACH_M; v += 1) {
    const c = path.corners[v];
    if (!c || !(c.zb > c.za)) continue;
    const a1 = c.za, a0 = a1 - c.aheadIn, b0 = c.zb, b1 = b0 + c.backOut;
    if (c.swingIn && d > a0 && d <= a1) o += c.swingIn * smooth((d - a0) / Math.max(0.1, a1 - a0));
    if (c.swingOut && d >= b0 && d < b1) o += c.swingOut * (1 - smooth((d - b0) / Math.max(0.1, b1 - b0)));
  }
  return o;
}
// The front axle at d: {x, z}. Round a planned corner on its curve (a cubic from where the curve
// begins, on the way in's line, to where it ends, on the way out's, tangent to both); else on the
// straight, offsetAt right of the centre line.
const P0 = { x: 0, z: 0 }, P2 = { x: 0, z: 0 };
function frontAt(path, d, out) {
  const { route } = path, s = route.s, i = segAt(s, d), last = route.pts.length - 2;
  // (Every corner whose curve could reach d: none runs further than its room, ROOM_M and a little.)
  let v0 = i;
  while (v0 > 1 && s[v0 - 1] > d - ROOM_M - 25) v0 -= 1;
  for (let v = Math.max(1, v0); v <= last && s[v] < d + ROOM_M + 25; v += 1) {
    const c = path.corners[v];
    if (!c || !(c.zb > c.za)) continue;
    const a = c.za, b = c.zb, vi = c.vi ?? v, vo = c.vo ?? v;
    if (d <= a || d >= b) continue;
    // From the way as it is where the curve begins to where it ends (the pieces it was let run
    // over hardly bend, but they do), along each of those pieces.
    const ia = Math.min(vi - 1, segAt(s, a)), ib = Math.max(vo, segAt(s, b));
    lineAt(path, a, ia, P0); lineAt(path, b, ib, P2);
    const pa = route.pts[ia], pi = route.pts[ia + 1], po = route.pts[ib], pb = route.pts[ib + 1];
    const la = Math.hypot(pi[0] - pa[0], pi[1] - pa[1]) || 1, lb = Math.hypot(pb[0] - po[0], pb[1] - po[1]) || 1;
    const ux = (pi[0] - pa[0]) / la, uz = (pi[1] - pa[1]) / la, wx = (pb[0] - po[0]) / lb, wz = (pb[1] - po[1]) / lb;
    // The two lines' meeting point (the corner of the way the front would take as a car does).
    const cr = ux * wz - uz * wx;
    let k0, k2;
    const gap = Math.hypot(P2.x - P0.x, P2.z - P0.z);
    if (Math.abs(cr) > 0.05) {
      const t = ((P2.x - P0.x) * wz - (P2.z - P0.z) * wx) / cr, t2 = -((P2.x - P0.x) * uz - (P2.z - P0.z) * ux) / cr;
      k0 = t > 0 && t < gap * 2 ? t : gap / 2; k2 = t2 > 0 && t2 < gap * 2 ? t2 : gap / 2;
    } else { k0 = k2 = gap * 0.6; }
    k0 *= 2 / 3; k2 *= 2 / 3;
    const c1x = P0.x + ux * k0, c1z = P0.z + uz * k0, c2x = P2.x - wx * k2, c2z = P2.z - wz * k2;
    const u = (d - a) / (b - a), m = 1 - u;
    out.x = m * m * m * P0.x + 3 * m * m * u * c1x + 3 * m * u * u * c2x + u * u * u * P2.x;
    out.z = m * m * m * P0.z + 3 * m * m * u * c1z + 3 * m * u * u * c2z + u * u * u * P2.z;
    return out;
  }
  return lineAt(path, d, i, out);
}
// On segment i's line (carried on past its ends) at d, offsetAt right of it.
function lineAt(path, d, i, out) {
  const { route } = path, { pts, s } = route, a = pts[i], b = pts[i + 1] || pts[i], L = s[i + 1] - s[i] || 1;
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, t = d - s[i], o = offsetAt(path, d);
  out.x = a[0] + ux * t - uz * o; out.z = a[1] + uz * t + ux * o;
  return out;
}

// ---- what is road ------------------------------------------------------------------------------
// Off the carriageway at (x, z): as drawn where it is known (and not on a kerb island); else
// outside every ribbon of the route's segments i0..i1 (their half widths), carried past their ends.
function offRoad(route, i0, i1, x, z) {
  const known = carriagewayAt(x, z);
  if (known !== null) return known === false || islandAt(x, z);
  const { pts, halves } = route;
  for (let i = Math.max(0, i0); i <= Math.min(pts.length - 2, i1); i += 1) {
    const p = pts[i], q = pts[i + 1], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
    const along = (x - p[0]) * ux + (z - p[1]) * uz, across = Math.abs(-(x - p[0]) * uz + (z - p[1]) * ux), h = (halves?.[i] ?? 3) - 0.1;
    if (along >= -h - 1 && along <= L + h + 1 && across <= h) return islandAt(x, z);
  }
  return true;
}
// The body's outline at a pose: back axle (qx, qz), heading (ux, uz): the four corners and both
// sides at each axle (8 points) into ``out`` as [x, z, ...].
function outline(body, qx, qz, ux, uz, out) {
  const w = body.width / 2 - 0.05, rx = -uz, rz = ux, back = -body.rear + 0.05, fore = body.wheelbase + body.front - 0.05;
  let k = 0;
  for (const f of OUTLINE_AT(body, back, fore)) for (const sd of [w, -w]) { out[k++] = qx + ux * f + rx * sd; out[k++] = qz + uz * f + rz * sd; }
  return out;
}
// The places along the body its outline is tried at: its ends, its axles and between (OUTLINE_N each side).
const OUTLINE_N = 9;
const outlineMemo = new WeakMap();
function OUTLINE_AT(body, back, fore) {
  let at = outlineMemo.get(body);
  if (!at) {
    const set = new Set([back, 0, body.wheelbase, fore]);
    for (let k = 1; set.size < OUTLINE_N; k += 1) set.add(back + ((fore - back) * k) / OUTLINE_N);
    at = [...set].sort((p, q) => p - q).slice(0, OUTLINE_N);
    outlineMemo.set(body, at);
  }
  return at;
}
const OUT8 = new Float64Array(OUTLINE_N * 4), FA = { x: 0, z: 0 };
// How much of the body's sweep from d0 to d1 is off the road: the outline points off it, each
// counted for its step (m). The back axle followed from warm_m before d0. (Counting stops at
// ``limit``: past it the answer is only "too much".)
function sweepOff(path, d0, d1, i0, i1, limit = Infinity) {
  const { body, route } = path, h = BUS_PATH.check_step, wb = body.wheelbase;
  let d = d0 - BUS_PATH.warm_m * 0.6;
  frontAt(path, d, FA);
  let fx = FA.x, fz = FA.z;
  frontAt(path, d + 0.5, FA);
  let ux = FA.x - fx, uz = FA.z - fz, ul = Math.hypot(ux, uz) || 1;
  let qx = fx - (ux / ul) * wb, qz = fz - (uz / ul) * wb, over = 0;
  for (; d <= d1; d += h) {
    frontAt(path, d, FA); fx = FA.x; fz = FA.z;
    ux = fx - qx; uz = fz - qz; ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    qx = fx - ux * wb; qz = fz - uz * wb;
    if (d < d0) continue;
    outline(body, qx, qz, ux, uz, OUT8);
    for (let k = 0; k < OUT8.length; k += 2) if (offRoad(route, i0, i1, OUT8[k], OUT8[k + 1])) over += h;
    if (over >= limit) return over;
  }
  return over;
}

//: Each corner's plan, from the first to the last (or those between ``v0`` and ``v1``): the
//: legs, swing out and swing in whose sweep is least off the road, the least swing first.
export const busPathStats = { corners: 0, clear: 0, over: 0, none: 0, tries: 0, kept: 0, ms: 0 };
// The plans made, by corner (cornerKey).
const CORNER_PLANS = new Map();
function cornerKey(path, vi, vo = vi) {
  const { route, body } = path, { pts } = route, N = path.nudge, r1 = (x) => Math.round(x * 10);
  return [path.gen, body.length, r1(pts[vi - 1][0]), r1(pts[vi - 1][1]), r1(pts[vi][0]), r1(pts[vi][1]), r1(pts[vo][0]), r1(pts[vo][1]), r1(pts[vo + 1][0]), r1(pts[vo + 1][1]),
    r1(path.lane[vi - 1] + (N ? N[vi - 1] : 0)), r1(path.lane[vo] + (N ? N[vo] : 0)), route.halves?.[vi - 1], route.halves?.[vo], route.oneways?.[vi - 1] ? 1 : 0, route.oneways?.[vo] ? 1 : 0].join(",");
}
export function planCorners(path, v0 = 1, v1 = Infinity) {
  const { route } = path, { pts, s } = route, n = pts.length, T = BUS_TURN, B = path.body;
  // (The plans hold for the carriageway they were made on.)
  const gen = `${carriagewayGen()}:${laneIslandsGen()}`;
  if (path.gen !== gen) { path.gen = gen; path.corners.fill(null); path.planned = new Uint8Array(n); nudgeLanes(path); }
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const gentle = (k) => Math.abs(bendAt(pts, k)) < MERGE.bend_rad;
  // The turns first (each in order, its curve beginning after the one before it ends; a few past
  // the end so one met later does not find its room taken), then the gentle bends in what is left.
  for (let pass = 0; pass < 2; pass += 1) for (let v = Math.max(1, v0 - 6); v <= Math.min(n - 2, pass ? v1 : v1 + 6); v += 1) {
    if (path.planned[v]) continue;
    const bend = bendAt(pts, v), ang = Math.abs(bend);
    if (pass === 0 && ang < 0.2) continue;
    path.planned[v] = 1;
    if (ang < BUS_PATH.corner_rad) continue;
    // The room for a curve over vertices vi..vo: back over the vertices where the way hardly bends
    // to the previous bend (half way to it) or the previous corner's curve's end, and on as far.
    const roomOf = (vi, vo) => {
      let kb = vi - 1;
      while (kb >= 1 && gentle(kb) && s[vi] - s[kb - 1] < ROOM_M && vi - kb < 4) kb -= 1;
      let kf = vo + 1;
      while (kf < n - 1 && gentle(kf) && s[kf + 1] - s[vo] < ROOM_M && kf - vo < 4) kf += 1;
      // (Past the route's ends the way goes on straight: a turn just after a line's first stop has room.)
      let lo = kb === 0 ? -ROOM_M : s[kb] + (!gentle(kb) ? (s[vi] - s[kb]) * 0.5 : 0.05);
      let hi = kf === n - 1 ? s[n - 1] + ROOM_M : s[vo] + (s[kf] - s[vo]) * (!gentle(kf) ? 0.5 : 0.95);
      // (A gentle bend's little curve gives way: cover.)
      for (let k = vi - 1; k >= Math.max(1, vi - 8); k -= 1) { const c = path.corners[k]; if (c && c.zb > c.za && c.zb > lo - 0.05 && !gentle(k)) { lo = c.zb + 0.05; break; } }
      for (let k = vo + 1; k <= Math.min(n - 2, vo + 8); k += 1) { const c = path.corners[k]; if (c && c.zb > c.za && c.za < hi + 0.05) { hi = c.za - 0.05; break; } }
      // (A curve holds its corner's vertices: one begun past them or ended short of them would
      // join the way's line on the wrong piece, a step.)
      return { lo, hi, fits: (z) => z && z.za >= lo && z.zb <= hi && z.za <= s[vi] - 0.05 && z.zb >= s[vo] + 0.05 && z.zb - z.za > 0.5 };
    };
    const dl = Math.abs(path.lane[v] - path.lane[v - 1]);
    // A gentle bend: a curve as long as the room and the step allow, no plan needed.
    if (ang < 0.2) {
      const { fits } = roomOf(v, v);
      let z = null;
      for (let r = Math.max(3 + ang * 30, dl * 4); r >= 0.3 && !fits(z); r *= 0.7) z = cornerZone(path, v, r, r, 0, 0);
      if (fits(z)) { path.corners[v] = { ...z, vi: v, vo: v, swingIn: 0, swingOut: 0, aheadIn: 0, backOut: 0, over: 0 }; cover(path, v); }
      continue;
    }
    busPathStats.corners += 1;
    // The way's own corner first; where that has no room or will not clear, the corner made of it
    // and its neighbours (a turn the map draws over several bends close together).
    const spans = [[v, v], [v - 1, v], [v, v + 1], [v - 1, v + 1], [v - 2, v + 1], [v - 1, v + 2], [v - 2, v + 2]].filter(([a, b]) => a >= 1 && b <= n - 2 && s[b] - s[a] <= MERGE.span_m
      && (a === v || !(path.corners[a] && !gentle(a))) && (a > v - 2 || !(path.corners[a + 1] && !gentle(a + 1))));
    let pick = null;
    for (const [vi, vo] of spans) {
      const got = planSpan(path, v, vi, vo, roomOf(vi, vo));
      if (got && (!pick || got.score < pick.score)) pick = got;
      if (pick && pick.over === 0) break;
    }
    if (!pick) {
      const { fits } = roomOf(v, v);
      let z = null;
      for (let r = 6; r >= 0.3 && !fits(z); r *= 0.7) z = cornerZone(path, v, r, r, 0, 0);
        if (fits(z)) { path.corners[v] = { ...z, vi: v, vo: v, swingIn: 0, swingOut: 0, aheadIn: 0, backOut: 0, over: -1, ang }; cover(path, v); }
      busPathStats.none += 1;
      continue;
    }
    path.corners[v] = pick.corner;
    cover(path, v);
    busPathStats[pick.over === 0 ? "clear" : "over"] += 1;
  }
  busPathStats.ms += (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
}
// The best plan for the corner over vertices vi..vo (kept at v), in ``room``: {corner, over, score}
// or null where none fits. Each swing tried first with a few legs (BUS_TURN.first), the least swing
// (out, then in) first, and at the swing that clears (or the best) the legs nearest a car's.
function planSpan(path, v, vi, vo, room) {
  const { route } = path, { pts } = route, T = BUS_TURN, B = path.body;
  const ux = pts[vi][0] - pts[vi - 1][0], uz = pts[vi][1] - pts[vi - 1][1], wx = pts[vo + 1][0] - pts[vo][0], wz = pts[vo + 1][1] - pts[vo][1];
  const turn = Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz), ang = Math.abs(turn), sgn = turn > 0 ? 1 : -1;
  const key = cornerKey(path, vi, vo);
  const mk = (c) => ({ za: c.z.za, zb: c.z.zb, vi, vo, swingIn: -sgn * c.si, swingOut: -sgn * c.so, aheadIn: c.si ? T.ahead_m : 0, backOut: c.so ? Math.max(T.back_m, c.so * 6) : 0 });
  const kept = CORNER_PLANS.get(key);
  if (kept) {
    const z = cornerZone(path, v, kept.a, kept.b, -sgn * kept.si, -sgn * kept.so, vi, vo);
    if (room.fits(z)) { busPathStats.kept += 1; return { corner: { ...mk({ ...kept, z }), over: kept.over, ang }, over: kept.over, score: kept.score }; }
  }
  const natural = 4 + ang * 2;
  const levels = [];
  for (const so of T.swing_out) for (const si of T.swing_in) {
    // (Only a right turn swings toward the middle line of a two-way street; a left one toward the kerb.)
    const cross = sgn > 0 ? (!route.oneways?.[vo] ? Math.max(0, B.width / 2 - (path.lane[vo] - so)) : 0) + (!route.oneways?.[vi - 1] ? Math.max(0, B.width / 2 - (path.lane[vi - 1] - si)) : 0) : 0;
    levels.push({ so, si, base: so * T.cost_out + si * T.cost_in + cross * T.cost_cross + (vo - vi) * T.cost_span });
  }
  levels.sort((p, q) => p.base - q.base);
  const legCost = (a, b) => (Math.abs(a - natural) + Math.abs(b - natural)) * T.cost_leg;
  let best = null, tries = 0;
  const tryOne = (lv, a, b) => {
    const z = cornerZone(path, v, a, b, -sgn * lv.si, -sgn * lv.so, vi, vo);
    if (!room.fits(z)) return false;
    const c = { si: lv.si, so: lv.so, a, b, z, cost: lv.base + legCost(a, b) };
    if (best && best.score <= c.cost) return false;
    const was = path.corners.slice(vi, vo + 1);
    for (let k = vi; k <= vo; k += 1) path.corners[k] = null;
    path.corners[v] = mk(c);
    tries += 1;
    const over = sweepOff(path, z.za - T.ahead_m - 2, z.zb + (c.so ? Math.max(T.back_m, c.so * 6) : 4) + B.wheelbase + B.rear, vi - 2, vo + 1, best ? (best.score - c.cost) / 10 : Infinity);
    for (let k = vi; k <= vo; k += 1) path.corners[k] = was[k - vi];
    const score = c.cost + over * 10;
    if (!best || score < best.score) best = { c, over, score, lv };
    return over === 0;
  };
  const legs = [];
  for (const a of T.legs) for (const b of T.legs_out) legs.push([a, b, legCost(a, b)]);
  legs.sort((p, q) => p[2] - q[2]);
  // (Where none of the first legs fits the turn -- a left one, whose lane lines meet past the
  // corner -- the cheapest few that do.)
  const firstOf = (lv) => {
    const fit = T.first.filter(([a, b]) => room.fits(cornerZone(path, v, a, b, -sgn * lv.si, -sgn * lv.so, vi, vo)));
    return fit.length ? fit : legs.filter(([a, b]) => room.fits(cornerZone(path, v, a, b, -sgn * lv.si, -sgn * lv.so, vi, vo))).slice(0, T.first.length);
  };
  let clearAt = null;
  for (const lv of levels) {
    if (best && best.score <= lv.base) break;
    if (firstOf(lv).some(([a, b]) => tryOne(lv, a, b))) { clearAt = lv; break; }
    if (tries >= BUS_PATH.max_tries) break;
  }
  const lv = clearAt || best?.lv;
  if (lv) for (const [a, b] of legs) if (tryOne(lv, a, b) && best.c.a === a && best.c.b === b) break;
  busPathStats.tries += tries;
  if (!best) return null;
  if (CORNER_PLANS.size > 4000) CORNER_PLANS.clear();
  CORNER_PLANS.set(key, { a: best.c.a, b: best.c.b, si: best.c.si, so: best.c.so, over: best.over, score: best.score });
  return { corner: { ...mk(best.c), over: best.over, ang }, over: best.over, score: best.score };
}
// The vertices within corner v's curve are no corners of their own (they hardly bend: planCorners).
function cover(path, v) {
  const c = path.corners[v], s = path.route.s;
  for (let k = v - 1; k >= 1 && s[k] > c.za; k -= 1) { path.corners[k] = null; path.planned[k] = 1; }
  for (let k = v + 1; k < s.length - 1 && s[k] < c.zb; k += 1) { path.corners[k] = null; path.planned[k] = 1; }
  // (A gentle bend's curve just outside it drawn in short of it.)
  for (let k = v - 1; k >= Math.max(1, v - 8); k -= 1) {
    const g = path.corners[k];
    if (!g || !(g.zb > c.za)) continue;
    const r = Math.min(s[k] - g.za, c.za - 0.05 - s[k]);
    path.corners[k] = r > 0.2 ? { ...g, za: s[k] - r, zb: s[k] + r } : null;
  }
  for (let k = v + 1; k <= Math.min(s.length - 2, v + 8); k += 1) {
    const g = path.corners[k];
    if (!g || !(g.za < c.zb)) continue;
    const r = Math.min(g.zb - s[k], s[k] - c.zb - 0.05);
    path.corners[k] = r > 0.2 ? { ...g, za: s[k] - r, zb: s[k] + r } : null;
  }
}
// Where along the route a corner's curve begins and ends ({za, zb}): ``a`` metres before the point
// where its two lines meet and ``b`` after -- the way in's lane (swung by ``si``, signed: right of
// the way) and the way out's (swung by ``so``). Late into the junction for a wide swing: the lines
// meet further on. (Where they hardly meet -- a bend of a few degrees, a U-turn -- either side of
// the vertex.)
function cornerZone(path, v, a, b, si, so, vi = v, vo = v) {
  const { route } = path, { pts, s } = route, N = path.nudge;
  const pa = pts[vi - 1], pi = pts[vi], po = pts[vo], pb = pts[vo + 1];
  const la = s[vi] - s[vi - 1] || 1, lb = s[vo + 1] - s[vo] || 1;
  const ux = (pi[0] - pa[0]) / la, uz = (pi[1] - pa[1]) / la, wx = (pb[0] - po[0]) / lb, wz = (pb[1] - po[1]) / lb;
  const cr = ux * wz - uz * wx;
  if (Math.abs(cr) < 0.05 || ux * wx + uz * wz < -0.5) return { za: s[vi] - a, zb: s[vo] + b };
  const oIn = path.lane[vi - 1] + (N ? N[vi - 1] : 0) + si, oOut = path.lane[vo] + (N ? N[vo] : 0) + so;
  // pi + u tX + n_u oIn = po + w tW + n_w oOut, n the way's right (-z, x).
  const rx = po[0] - pi[0] - wz * oOut + uz * oIn, rz = po[1] - pi[1] + wx * oOut - ux * oIn, det = -cr;
  const tX = (-rx * wz + wx * rz) / det, tW = (ux * rz - uz * rx) / det;
  return { za: s[vi] + tX - a, zb: s[vo] + tW + b };
}
// Where the carriageway as drawn is known: each piece's lane moved in off a kerb it is too near
// (the map's street lines and the kerbs as drawn are a metre or two apart in places), and each
// stop's kerb lane laid by the kerb as drawn (kerb_gap off it).
function nudgeLanes(path) {
  const { route, body } = path, { pts, s } = route, n = pts.length, w = body.width / 2;
  path.nudge = null; path.kerbAt = null;
  if (carriagewayAt(pts[0][0], pts[0][1]) === null && carriagewayAt(pts[n - 1][0], pts[n - 1][1]) === null && carriagewayAt(pts[n >> 1][0], pts[n >> 1][1]) === null) return;
  const nudge = new Float32Array(n), kerbs = new Float32Array(n).fill(NaN);
  for (let i = 0; i + 1 < n; i += 1) {
    const L = s[i + 1] - s[i];
    if (L < 6) continue;
    const ux = (pts[i + 1][0] - pts[i][0]) / L, uz = (pts[i + 1][1] - pts[i][1]) / L, rx = -uz, rz = ux;
    let need = 0, kerbMin = Infinity, known = 0;
    for (let t = 3; t <= L - 3; t += Math.max(2, (L - 6) / 8)) {
      const cx = pts[i][0] + ux * t, cz = pts[i][1] + uz * t;
      // The road's right edge here: the first point off it out from the lane's line.
      const o = path.lane[i];
      let edge = null;
      for (let e = Math.max(0, o - w - 1); e <= (route.halves?.[i] ?? 3) + 3; e += 0.25) {
        const r = carriagewayAt(cx + rx * e, cz + rz * e);
        if (r === null) { edge = null; break; }
        if (r === false || islandAt(cx + rx * e, cz + rz * e)) { edge = e; break; }
      }
      if (edge === null) continue;
      known += 1;
      kerbMin = Math.min(kerbMin, edge);
      need = Math.max(need, o + w + 0.25 - edge);
    }
    if (!known) continue;
    // (In by no more than a metre and a half: past that the map and the drawing disagree on more than a kerb.)
    if (need > 0) nudge[i] = -Math.min(1.5, need);
    if (kerbMin < Infinity) kerbs[i] = kerbMin - w - BUS_PATH.kerb_gap;
  }
  path.nudge = nudge;
  // Each stand's kerb as drawn, along the whole of the body standing there.
  for (const st of path.stands) {
    st.kerbO = undefined;
    let edgeMin = Infinity, laneO = null, kerbO = null;
    for (let f = st.d - body.wheelbase - body.rear; f <= st.d + body.front + 1e-6; f += 1.5) {
      const c = pointOn(route, f), i = c.i, rx = -c.uz, rz = c.ux;
      laneO = laneO === null ? path.lane[i] + nudge[i] : Math.min(laneO, path.lane[i] + nudge[i]);
      kerbO = kerbO === null ? path.kerb[i] : Math.min(kerbO, path.kerb[i]);
      for (let e = 0; e <= (route.halves?.[i] ?? 3) + 3; e += 0.2) {
        const r = carriagewayAt(c.x + rx * e, c.z + rz * e);
        if (r === null) { e = Infinity; break; }
        if (r === false || islandAt(c.x + rx * e, c.z + rz * e)) { edgeMin = Math.min(edgeMin, e); break; }
      }
    }
    if (edgeMin < Infinity) st.kerbO = Math.max(laneO - 1.5, Math.min(kerbO + 1, edgeMin - w - BUS_PATH.kerb_gap));
  }
  path.kerbAt = (i) => (Number.isFinite(kerbs[i]) ? Math.max(path.lane[i] + nudge[i], Math.min(kerbs[i], path.kerb[i] + 1)) : path.kerb[i]);
}

// ---- the stops ---------------------------------------------------------------------------------
//: Where along ``route`` a bus stands at the stop whose pole is at (px, pz) near ``near`` (the
//: stop's node along the route), between ``lo`` and ``hi``: its front axle's place, so that its
//: front door is by the pole, its body clear of the junction (``junctions``: [{d, half}] along the
//: route, each the half width of the street across), on the straight.
export function standAt(route, body, px, pz, near, lo, hi, junctions = []) {
  const at = nearestOn(route, px, pz, Math.max(lo, near - 70), Math.min(hi, near + 70));
  // (A pole nowhere near the way -- the stop's node is not on the street its pole is: the bus
  // stands a little past the node, as it always did.)
  if (!(at.m < BUS_PATH.pole_reach_m)) { at.d = near + 10; }
  let d = at.d + BUS_PATH.door_m - body.front;
  if (!Number.isFinite(d)) d = near;
  // Clear of each junction: the nose short of it (a stop before it) or the tail past it (after).
  const nose = (q) => q + body.front, tail = (q) => q - body.wheelbase - body.rear;
  for (let k = 0; k < 3; k += 1) {
    let moved = false;
    for (const j of junctions) {
      // (Past a turn, room for its body to come straight behind it as well.)
      const reach = j.half + BUS_PATH.junction_clear_m, after = reach + (j.turn ? body.wheelbase * 1.5 : 0);
      if (nose(d) > j.d - reach && tail(d) < j.d + after) {
        // Past it if the pole is past its middle; else short of it.
        d = at.d >= j.d && !j.back ? j.d + after + body.wheelbase + body.rear + 0.5 : j.d - reach - body.front - 0.5;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return Math.max(lo, Math.min(hi, d));
}
//: The junctions along ``route`` a bus is to stand clear of: [{d, half}] -- each vertex where
//: streets meet (``isJunction(id)``) or the way turns, with the half width of the street across
//: (``halfAcross(id, v)``; else the wider of the two either side).
export function junctionsOn(route, isJunction = null, halfAcross = null) {
  const out = [], { pts, s, ids } = route;
  for (let v = 1; v < pts.length - 1; v += 1) {
    const turn = Math.abs(bendAt(pts, v)) > 0.5, meet = isJunction ? isJunction(ids?.[v] ?? -1) : false;
    if (!turn && !meet) continue;
    const half = (halfAcross && halfAcross(ids?.[v] ?? -1, v)) || Math.max(route.halves?.[v - 1] ?? 3, route.halves?.[v] ?? 3);
    // (``back``: the way doubles back there -- a line's end -- and a stop is never past it, on the other side.)
    out.push({ d: s[v], half, turn, back: Math.abs(bendAt(pts, v)) > 2.4 });
  }
  return out;
}

// ---- the track: the body along the path in time -------------------------------------------------
//: The body from ``d0`` to ``d1`` along ``path`` (the front axle's places), standing at both ends,
//: over ``seconds``: sampled every BUS_PATH.step -- where its middle is (x, z), its heading (yaw:
//: 0 faces -z) and when (t, s from the start) -- with its speed (v).
export function busTrack(path, d0, d1, seconds) {
  const { route, body } = path, h = BUS_PATH.step, wb = body.wheelbase;
  // The corners it will meet (and those its back axle is still coming round from).
  const i0 = segAt(route.s, d0 - BUS_PATH.warm_m - 20), i1 = segAt(route.s, d1 + 30);
  planCorners(path, i0, i1 + 2);
  const n = Math.max(2, Math.ceil((d1 - d0) / h) + 1), step = (d1 - d0) / (n - 1);
  const X = new Float32Array(n), Z = new Float32Array(n), Y = new Float32Array(n), A = new Float64Array(n), V = new Float32Array(n), Tm = new Float64Array(n);
  // The front axle's places: warm_m before d0 (where the back axle is followed from) to d1.
  const W = Math.ceil(BUS_PATH.warm_m / h), m = W + n, FX = new Float64Array(m), FZ = new Float64Array(m), DD = new Float64Array(m);
  for (let j = 0; j < m; j += 1) {
    DD[j] = j < W ? d0 - BUS_PATH.warm_m + j * (BUS_PATH.warm_m / W) : d0 + (j - W) * step;
    frontAt(path, DD[j], FA); FX[j] = FA.x; FZ[j] = FA.z;
  }
  const bump = keepOnRoad(path, FX, FZ, DD, W, d0, d1);
  // The back axle after the front, a wheelbase behind; the body between and beyond.
  let ux = FX[1] - FX[0], uz = FZ[1] - FZ[0], ul = Math.hypot(ux, uz) || 1;
  let qx = FX[0] - (ux / ul) * wb, qz = FZ[0] - (uz / ul) * wb;
  for (let j = 0; j < m; j += 1) {
    const fx = FX[j] + (bump ? bump.nx[j] * bump.b[j] : 0), fz = FZ[j] + (bump ? bump.nz[j] * bump.b[j] : 0);
    ux = fx - qx; uz = fz - qz; ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    qx = fx - ux * wb; qz = fz - uz * wb;
    if (j < W) continue;
    const k = j - W;
    X[k] = qx + ux * body.centre; Z[k] = qz + uz * body.centre; Y[k] = Math.atan2(-ux, -uz);
    if (k) A[k] = A[k - 1] + Math.hypot(X[k] - X[k - 1], Z[k] - Z[k - 1]);
  }
  // The speeds: round a turn no faster than a_lat allows (its curvature, over a couple of metres),
  // from a stand and to one at accel and decel, and between at a cruise that keeps the time.
  const cap = new Float32Array(n);
  const span = Math.max(1, Math.round(2 / step));
  for (let k = 0; k < n; k += 1) {
    const a = Math.max(0, k - span), b = Math.min(n - 1, k + span), ds = A[b] - A[a];
    const turn = ds > 0.2 ? Math.abs(wrap(Y[b] - Y[a])) / ds : 0;
    cap[k] = turn > 1e-4 ? Math.max(BUS_PATH.turn_min, Math.sqrt(BUS_PATH.a_lat / turn)) : Infinity;
  }
  const timeFor = (cruise) => {
    for (let k = 0; k < n; k += 1) V[k] = Math.min(cruise, cap[k]);
    V[0] = 0; V[n - 1] = 0;
    for (let k = 1; k < n; k += 1) V[k] = Math.min(V[k], Math.sqrt(V[k - 1] ** 2 + 2 * BUS_PATH.accel * (A[k] - A[k - 1])));
    for (let k = n - 2; k >= 0; k -= 1) V[k] = Math.min(V[k], Math.sqrt(V[k + 1] ** 2 + 2 * BUS_PATH.decel * (A[k + 1] - A[k])));
    let t = 0;
    Tm[0] = 0;
    for (let k = 1; k < n; k += 1) { const ds = A[k] - A[k - 1], vm = (V[k] + V[k - 1]) / 2; t += ds > 0 ? ds / Math.max(0.05, vm) : 0; Tm[k] = t; }
    return t;
  };
  let lo = BUS_PATH.cruise_min, hi = BUS_PATH.cruise_max, total;
  if (timeFor(hi) > seconds) total = timeFor(hi);
  else if ((total = timeFor(lo)) < seconds) {
    // Time to spare even at its slowest: it gets there early and stands (no crawling the block).
    return { x: X, z: Z, yaw: Y, t: Tm, v: V, n, d0, d1, seconds };
  } else {
    for (let it = 0; it < 30; it += 1) { const mid = (lo + hi) / 2; if (timeFor(mid) > seconds) lo = mid; else hi = mid; }
    total = timeFor(hi);
  }
  // (Held to the timetable's time exactly: the few percent either way the cruise could not make up.)
  const k = total > 0 ? seconds / total : 1;
  for (let j = 0; j < n; j += 1) { Tm[j] *= k; V[j] /= k; }
  return { x: X, z: Z, yaw: Y, t: Tm, v: V, n, d0, d1, seconds };
}
//: Where the body swept along a drive would still go over a kerb as drawn (a street's line on the
//: map and its kerbs as drawn a metre apart, a corner the plan could not clear, a turn into a
//: carriageway split by an island), the front axle's way moved across, away from it -- by a little
//: at a time, eased along over ``ease_m`` either side, at most ``most_m`` -- and the sweep made
//: again (``tries`` times): {b, nx, nz} for each place (``FX``, ``FZ`` at ``DD``), or null where
//: nothing was off. Never near the stands at either end (``end_m`` of the body's length): the bus
//: stands where it stands, and pulls in and out the same whichever drive it is on.
export const KEEP_ON_ROAD = { tries: 4, push_m: 0.3, ease_m: 8, most_m: 2.5, end_m: 3, every: 2 };
function keepOnRoad(path, FX, FZ, DD, W, d0, d1) {
  const { body, route } = path, K = KEEP_ON_ROAD, m = FX.length, wb = body.wheelbase;
  if (carriagewayAt(FX[W], FZ[W]) === null && carriagewayAt(FX[m - 1], FZ[m - 1]) === null) return null;
  const nx = new Float32Array(m), nz = new Float32Array(m), b = new Float32Array(m), need = new Float32Array(m), gate = new Float32Array(m);
  const end = body.length + wb * 1.5 + K.end_m;
  for (let j = 0; j < m; j += 1) {
    const a = Math.max(0, j - 1), c = Math.min(m - 1, j + 1), tx = FX[c] - FX[a], tz = FZ[c] - FZ[a], tl = Math.hypot(tx, tz) || 1;
    nx[j] = -tz / tl; nz[j] = tx / tl;
    gate[j] = Math.min(smooth((DD[j] - d0 - end) / 6), smooth((d1 - end - DD[j]) / 6));
  }
  if (!(d1 - d0 > 2 * end)) return null;
  const step = (DD[m - 1] - DD[W]) / Math.max(1, m - 1 - W), ease = Math.max(1, Math.round(K.ease_m / step));
  // (Each point tried against the ribbons of the pieces near where it is along the way.)
  const near = new Int32Array(m);
  for (let j = 0, i = segAt(route.s, DD[0]); j < m; j += 1) { while (i + 2 < route.s.length && route.s[i + 1] < DD[j]) i += 1; near[j] = i; }
  let any = false;
  for (let t = 0; t < K.tries; t += 1) {
    need.fill(0);
    let off = 0;
    let ux = FX[1] - FX[0], uz = FZ[1] - FZ[0], ul = Math.hypot(ux, uz) || 1;
    let qx = FX[0] - (ux / ul) * wb, qz = FZ[0] - (uz / ul) * wb;
    for (let j = 0; j < m; j += 1) {
      const fx = FX[j] + nx[j] * b[j], fz = FZ[j] + nz[j] * b[j];
      ux = fx - qx; uz = fz - qz; ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
      qx = fx - ux * wb; qz = fz - uz * wb;
      // (Tried every metre: the pushes are eased over ease_m.)
      if (j < W || !(gate[j] > 0) || (j - W) % KEEP_ON_ROAD.every) continue;
      outline(body, qx, qz, ux, uz, OUT8);
      for (let k = 0; k < OUT8.length; k += 2) {
        if (!offRoad(route, near[j] - 3, near[j] + 3, OUT8[k], OUT8[k + 1])) continue;
        off += 1;
        // Pushed away from the side it is off, at the place along the way that point is.
        const px = OUT8[k] - fx, pz = OUT8[k + 1] - fz, lat = px * -uz + pz * ux, along = px * ux + pz * uz;
        const at = Math.max(W, Math.min(m - 1, j + Math.round(along / step)));
        need[at] += lat > 0 ? -K.push_m : K.push_m;
      }
    }
    if (!off) break;
    any = true;
    // Eased along, and the push held to the most.
    let changed = false;
    for (let j = W; j < m; j += 1) {
      let sum = 0, wsum = 0;
      for (let q = Math.max(W, j - ease); q <= Math.min(m - 1, j + ease); q += 1) { const w = 1 - Math.abs(q - j) / (ease + 1); sum += need[q] * w; wsum += w; }
      const add = Math.max(-K.push_m, Math.min(K.push_m, (sum / (wsum || 1)) * 3)) * gate[j];
      if (Math.abs(add) > 1e-3) { b[j] = Math.max(-K.most_m, Math.min(K.most_m, b[j] + add)); changed = true; }
    }
    if (!changed) break;
  }
  return any ? { b, nx, nz } : null;
}
//: The body ``u`` seconds into ``track``: {x, z, yaw, speed}.
export function trackAt(track, sec) {
  const { t, n } = track;
  if (!(sec > 0)) return { x: track.x[0], z: track.z[0], yaw: track.yaw[0], speed: 0 };
  if (sec >= t[n - 1]) return { x: track.x[n - 1], z: track.z[n - 1], yaw: track.yaw[n - 1], speed: 0 };
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= sec) lo = m; else hi = m; }
  const u = (sec - t[lo]) / (t[hi] - t[lo] || 1);
  return { x: track.x[lo] + (track.x[hi] - track.x[lo]) * u, z: track.z[lo] + (track.z[hi] - track.z[lo]) * u, yaw: track.yaw[lo] + wrap(track.yaw[hi] - track.yaw[lo]) * u, speed: track.v[lo] + (track.v[hi] - track.v[lo]) * u };
}
//: The body standing with its front axle at ``d`` (the back axle followed from behind).
export function poseAt(path, d) {
  const tr = busTrack(path, d, d + 0.01, 1);
  return { x: tr.x[0], z: tr.z[0], yaw: tr.yaw[0] };
}
