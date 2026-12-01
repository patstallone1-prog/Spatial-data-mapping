// An ambulance's crew at a crash, step by step, as a crew works (the owner, 2026-12-01: "the medics
// come out first without the stretcher then go back and get it; they also walk right through their
// ambulance rather than opening the back, getting the stretcher, bringing it over, loading you,
// rolling it into the back by taking it around the side of the car, not through, then each opening
// their doors and getting in"):
//
//   each opens their own cab door and gets out, and shuts it behind them; both walk round the body
//   to the back -- along their own side, never through it; they open the back doors and take the
//   stretcher out; wheel it round the body to the casualty; lower it beside them, kneel to them,
//   lift them onto it and raise it; wheel it back round the side to the back; raise it to the floor
//   and roll it in; shut the back; each walks to their own door, opens it, gets in and shuts it.
//
// Pure: the ambulance stood where it pulled up, the casualties where they lie -- and every step
// worked out once, as a script of timed tracks (``crewScript``) that ``crewAt`` samples at any
// moment. crash-scene.mjs draws it; tests/city_ambulance_steps.test.mjs walks it through.

//: The E-450's footprint, read off its model (city/models/cars/e450-npc.glb, front -z): the box
//: from 3.3 m behind its middle to 1.1 ahead, 1.3 m either side; the cab and bonnet ahead of it to
//: 3.55, 1.05 either side. The cab doors: hinged 2.15 ahead, 0.9 m long, on the cab's sides; the
//: crew get out and in a step outside them. ``back``: the box's back face (behind the middle), and
//: where the stretcher stands to go in (``stand`` behind that face).
export const AMBULANCE_BODY = Object.freeze({
  rects: [{ a0: -3.3, a1: 1.1, half: 1.3 }, { a0: 1.1, a1: 3.55, half: 1.05 }],
  cab: { hinge: 2.15, len: 0.9, side: 1.02, step: 1.65, at: 1.55 },
  back: { face: 3.15, stand: 1.3, crew: 0.42 },
});
//: The crew's pace (m/s) on foot and wheeling the stretcher; how far clear of the body they keep (m);
//: and how long each step takes (s).
export const CREW = Object.freeze({
  walk_ms: 1.45, wheel_ms: 1.05, clear_m: 0.5, wheel_clear_m: 0.8, stretcher_m: 1.9,
  cab_open_s: 0.7, out_s: 0.7, cab_shut_s: 0.5, back_open_s: 0.9, take_out_s: 2.4, turn_s: 0.9,
  lower_s: 1.1, assess_s: 5, lift_s: 2.6, raise_s: 1.0, step_s: 1.0, roll_in_s: 2.2, back_shut_s: 0.9, in_s: 0.8,
  //: The stretcher's deck over the ground: wheeled, low beside the casualty, at the floor to go in.
  deck_m: 0.75, low_m: 0.32, floor_m: 0.86,
});

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
const turn = (from, to) => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

//: The ambulance's own frame: ``ahead`` along its front, ``side`` to its right (its left is -).
export function frameOf(a) {
  const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
  return {
    fx, fz,
    world: (ahead, side) => ({ x: a.x + fx * ahead - fz * side, z: a.z + fz * ahead + fx * side }),
    local: (x, z) => { const dx = x - a.x, dz = z - a.z; return { a: dx * fx + dz * fz, s: -dx * fz + dz * fx }; },
    //: The heading (yaw, as the page's) of a way along (da, ds) in this frame.
    yawOf: (da, ds) => { const wx = fx * da - fz * ds, wz = fz * da + fx * ds; return Math.atan2(-wx, -wz); },
  };
}

// ---- a way round the body ---------------------------------------------------------------------

//: Whether the segment p -> q (in the frame: {a, s}) crosses the inside of ``r`` grown by ``c``.
function crosses(p, q, r, c) {
  const a0 = r.a0 - c, a1 = r.a1 + c, s0 = -r.half - c, s1 = r.half + c;
  let t0 = 0, t1 = 1;
  const da = q.a - p.a, ds = q.s - p.s;
  for (const [d, lo, hi, x] of [[da, a0, a1, p.a], [ds, s0, s1, p.s]]) {
    if (Math.abs(d) < 1e-9) { if (x <= lo || x >= hi) return false; continue; }
    let u = (lo - x) / d, v = (hi - x) / d;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    if (t0 >= t1) return false;
  }
  return t1 - t0 > 1e-4;
}
const insideAny = (p, rects, c) => rects.some((r) => p.a > r.a0 - c + 1e-6 && p.a < r.a1 + c - 1e-6 && Math.abs(p.s) < r.half + c - 1e-6);
//: The shortest way on foot from p to q (the frame's {a, s}) that keeps ``clear`` off the body:
//: straight where nothing is in the way, else round its corners. A list of points, p first.
export function wayRound(p, q, { rects = AMBULANCE_BODY.rects, clear = CREW.clear_m } = {}) {
  const blocked = (u, v) => rects.some((r) => crosses(u, v, r, clear));
  // (Starting or ending nearer the body than the clearance -- at a cab door -- the way runs out
  // square to the nearest side first, or in from it last.)
  const outOf = (x) => { for (const r of rects) if (x.a > r.a0 - clear && x.a < r.a1 + clear && Math.abs(x.s) < r.half + clear) { const ds = r.half + clear + 0.02 - Math.abs(x.s), da0 = x.a - (r.a0 - clear - 0.02), da1 = r.a1 + clear + 0.02 - x.a; const m = Math.min(ds, da0, da1); return m === ds ? { a: x.a, s: Math.sign(x.s || 1) * (r.half + clear + 0.02) } : m === da0 ? { a: r.a0 - clear - 0.02, s: x.s } : { a: r.a1 + clear + 0.02, s: x.s }; } return null; };
  const p1 = outOf(p), q1 = outOf(q);
  if (p1 || q1) { const mid = wayRound(p1 || p, q1 || q, { rects, clear }); return [...(p1 ? [p] : []), ...mid, ...(q1 ? [q] : [])]; }
  if (!blocked(p, q)) return [p, q];
  // (The corners of each rectangle grown a little more than the clearance, so a way along a side
  // is not counted as crossing it.)
  const g = clear + 0.03, nodes = [p, q];
  for (const r of rects) for (const [a, s] of [[r.a0 - g, -r.half - g], [r.a1 + g, -r.half - g], [r.a1 + g, r.half + g], [r.a0 - g, r.half + g]]) {
    const n = { a, s };
    if (!insideAny(n, rects, clear)) nodes.push(n);
  }
  const N = nodes.length, dist = new Array(N).fill(Infinity), prev = new Array(N).fill(-1), done = new Array(N).fill(false);
  dist[0] = 0;
  for (let it = 0; it < N; it += 1) {
    let u = -1;
    for (let i = 0; i < N; i += 1) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || dist[u] === Infinity) break;
    done[u] = true;
    if (u === 1) break;
    for (let v = 0; v < N; v += 1) {
      if (done[v] || blocked(nodes[u], nodes[v])) continue;
      const d = dist[u] + Math.hypot(nodes[v].a - nodes[u].a, nodes[v].s - nodes[u].s);
      if (d < dist[v]) { dist[v] = d; prev[v] = u; }
    }
  }
  if (prev[1] < 0) return [p, q];   // (none found: the straight way, which never happens round a box)
  const out = [];
  for (let i = 1; i >= 0; i = prev[i]) { out.unshift(nodes[i]); if (i === 0) break; }
  return out;
}

//: A way as a polyline in the world: { pts: [[x, z]...], s: [cumulative m], length }.
function polyline(F, pts) {
  const w = pts.map((p) => { const q = F.world(p.a, p.s); return [q.x, q.z]; });
  const s = [0];
  for (let i = 1; i < w.length; i += 1) s.push(s[i - 1] + Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1]));
  return { pts: w, s, length: s[s.length - 1] };
}
//: The point ``d`` metres along a polyline (clamped to its ends; past them, on along the end's way).
export function along(line, d) {
  const { pts, s } = line;
  if (pts.length === 1) return { x: pts[0][0], z: pts[0][1], yaw: 0 };
  let i = 0;
  while (i < pts.length - 2 && s[i + 1] < d) i += 1;
  const seg = Math.max(1e-6, s[i + 1] - s[i]), k = (d - s[i]) / seg;
  const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
  return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, yaw: Math.atan2(-(bx - ax), -(bz - az)) };
}

// ---- the script ---------------------------------------------------------------------------------

//: The whole call, worked out once when the ambulance has pulled up. ``a``: where it stands {x, z,
//: yaw}; ``casualties``: [{id, x, z, yaw}] where each lies (``yaw``: the way their body lies along).
//: Returns { tracks: { crew: [[seg...], [seg...]], stretcher: [seg...], back: [...], cab: [[...], [...]] },
//: loads: [{ id, on (s: on the stretcher from), lifted (s: lifted across by), inside (s) }], closing (s:
//: the last one in, the back being shut), end (s: both in their seats, doors shut) }.
export function crewScript(a, casualties = []) {
  const F = frameOf(a), B = AMBULANCE_BODY, C = CREW;
  const crew = [[], []], stretcher = [], back = [], cab = [[], []], loads = [];
  // Each one's own side: the driver on the left (-), the other on the right (+), as a US cab.
  const SIDES = [-1, 1];
  const door = (k) => F.world(B.cab.at, SIDES[k] * (B.cab.side + 0.62));
  const cabFace = (k) => F.yawOf(0, -SIDES[k]);           // facing the cab, at its door
  const backMid = -(B.back.face + B.back.stand);          // where the stretcher stands to go in
  const atBack = (k) => F.world(-(B.back.face + 0.62), SIDES[k] * B.back.crew);
  const intoBack = F.yawOf(1, 0);
  const hold = (track, t0, t1, at, yaw, more = {}) => { track.push({ t0, t1, x: at.x, z: at.z, yaw, ...more }); return t1; };
  const walk = (track, t0, from, to, more = {}, via = null) => {
    const pts = via ? [F.local(from.x, from.z), ...wayRound(F.local(via.x, via.z), F.local(to.x, to.z))] : wayRound(F.local(from.x, from.z), F.local(to.x, to.z));
    const line = polyline(F, pts), dur = Math.max(0.3, line.length / C.walk_ms);
    track.push({ t0, t1: t0 + dur, line, moving: true, ...more });
    return t0 + dur;
  };
  // Out of the cab: each door opened, stepped out of, shut behind them.
  let t = 0;
  const tOut = [];
  for (let k = 0; k < 2; k += 1) {
    const d0 = k * 0.25;   // (not as one: the driver's a beat first)
    cab[k].push({ t0: d0, t1: d0 + C.cab_open_s, from: 0, to: 1 });
    cab[k].push({ t0: d0 + C.cab_open_s + C.out_s, t1: d0 + C.cab_open_s + C.out_s + C.cab_shut_s, from: 1, to: 0 });
    // (Seen from the moment the door is half open: stepping down beside it, then pushing it to.)
    hold(crew[k], d0 + C.cab_open_s * 0.5, d0 + C.cab_open_s + C.out_s + C.cab_shut_s, door(k), cabFace(k), { work: "door" });
    tOut.push(d0 + C.cab_open_s + C.out_s + C.cab_shut_s);
  }
  // Round the body to the back, each along their own side.
  const tBack = [walk(crew[0], tOut[0], door(0), atBack(0)), walk(crew[1], tOut[1], door(1), atBack(1))];
  t = Math.max(...tBack);
  for (let k = 0; k < 2; k += 1) if (tBack[k] < t) hold(crew[k], tBack[k], t, atBack(k), intoBack);
  // The back doors swung open, one leaf each.
  for (let k = 0; k < 2; k += 1) hold(crew[k], t, t + C.back_open_s, atBack(k), intoBack, { work: "door" });
  back.push({ t0: t, t1: t + C.back_open_s, from: 0, to: 1 });
  t += C.back_open_s;
  stretcher.push({ t0: -1, t1: t, inside: true });
  for (let i = 0; i < casualties.length; i += 1) {
    const c = casualties[i];
    // Out on its rails, the legs letting down as it clears the floor; one pulling at its foot,
    // the other beside it.
    const standAt = F.world(backMid, 0);
    stretcher.push({ t0: t, t1: t + C.take_out_s, x: standAt.x, z: standAt.z, yaw: intoBack, slide: [1, 0], lift: [C.floor_m, C.deck_m] });
    const pullAt = F.world(backMid - C.stretcher_m / 2 - 0.45, 0), sideAt = F.world(backMid + 0.2, B.back.crew + 0.55);
    hold(crew[0], t, t + C.take_out_s, pullAt, intoBack, { work: "carry", move: "StretcherCarry", walks: false });
    hold(crew[1], t, t + C.take_out_s, sideAt, F.yawOf(0, -1), { work: "carry" });
    t += C.take_out_s;
    // Wheeled round the body to the casualty: the stretcher laid alongside them on the side
    // nearer the back of the ambulance, the crew one at each end of it.
    const lie = c.yaw || 0, ux = -Math.sin(lie), uz = -Math.cos(lie), px = -uz, pz = ux;
    const toBack = (standAt.x - c.x) * px + (standAt.z - c.z) * pz >= 0 ? 1 : -1;
    const beside = { x: c.x + px * toBack * 0.78, z: c.z + pz * toBack * 0.78 };
    // (Its way: from where it stands at the back to a point a little short of beside them, on the
    // way they lie, so it comes in along them.)
    const near = { x: beside.x - ux * 1.2, z: beside.z - uz * 1.2 };
    const pts = wayRound(F.local(standAt.x, standAt.z), F.local(near.x, near.z), { clear: CREW.wheel_clear_m });
    const line = polyline(F, [...pts, F.local(beside.x, beside.z)]), dur = Math.max(1, line.length / C.wheel_ms);
    stretcher.push({ t0: t, t1: t + dur, line, lift: [C.deck_m, C.deck_m], from: intoBack, wheel: true });
    crew[0].push({ t0: t, t1: t + dur, line, ahead: -C.stretcher_m / 2 - 0.35, moving: true, work: "carry", move: "StretcherCarry", walks: true });
    crew[1].push({ t0: t, t1: t + dur, line, ahead: C.stretcher_m / 2 + 0.35, moving: true, work: "carry", move: "StretcherCarry", walks: true });
    t += dur;
    // Beside them: turned to lie along them, lowered; the crew round to their far side, kneel to
    // them, then lift them across onto it, and raise it.
    const along = Math.atan2(-ux, -uz);
    stretcher.push({ t0: t, t1: t + C.lower_s, x: beside.x, z: beside.z, yaw: along, lift: [C.deck_m, C.low_m], turnFrom: true });
    const far = (k) => ({ x: c.x - px * toBack * 0.62 + ux * (k ? 0.45 : -0.45), z: c.z - pz * toBack * 0.62 + uz * (k ? 0.45 : -0.45) });
    const faceIn = Math.atan2(px * toBack, pz * toBack);   // (from the far side, toward them and the stretcher)
    const tKneel = [];
    for (let k = 0; k < 2; k += 1) {
      const last = crew[k][crew[k].length - 1], from = last.line ? along_(last, last.line.length + (last.ahead || 0)) : last;
      // (Round the end of the stretcher and of the casualty, not over them.)
      const sgn = k ? 1 : -1, via = { x: c.x + ux * sgn * 1.55, z: c.z + uz * sgn * 1.55 };
      tKneel.push(walk(crew[k], t, from, far(k), {}, via));
    }
    t = Math.max(t + C.lower_s, ...tKneel);
    for (let k = 0; k < 2; k += 1) if (tKneel[k] < t) hold(crew[k], tKneel[k], t, far(k), faceIn);
    for (let k = 0; k < 2; k += 1) hold(crew[k], t, t + C.assess_s, far(k), faceIn, { move: "CPR", work: "treat" });
    t += C.assess_s;
    for (let k = 0; k < 2; k += 1) hold(crew[k], t, t + C.lift_s, far(k), faceIn, { move: "StretcherLift", work: "carry" });
    const lifted = { id: c.id, on: t, lifted: t + C.lift_s, from: { x: c.x, z: c.z, yaw: lie }, to: { x: beside.x, z: beside.z, yaw: along } };
    stretcher.push({ t0: t, t1: t + C.lift_s, x: beside.x, z: beside.z, yaw: along, lift: [C.low_m, C.low_m] });
    t += C.lift_s;
    stretcher.push({ t0: t, t1: t + C.raise_s, x: beside.x, z: beside.z, yaw: along, lift: [C.low_m, C.deck_m] });
    // To its ends (round it, not over it) while it goes up.
    const endOf = (k) => ({ x: beside.x + ux * (k ? 1 : -1) * (C.stretcher_m / 2 + 0.35), z: beside.z + uz * (k ? 1 : -1) * (C.stretcher_m / 2 + 0.35) });
    const tEnds = [];
    for (let k = 0; k < 2; k += 1) {
      const p0 = far(k), p1 = { x: far(k).x + ux * (k ? 1 : -1) * 1.2, z: far(k).z + uz * (k ? 1 : -1) * 1.2 };
      const line2 = { pts: [[p0.x, p0.z], [p1.x, p1.z], [endOf(k).x, endOf(k).z]] };
      line2.s = [0, 1.2, 1.2 + Math.hypot(endOf(k).x - p1.x, endOf(k).z - p1.z)]; line2.length = line2.s[2];
      const d2 = Math.max(C.raise_s, line2.length / C.walk_ms);
      crew[k].push({ t0: t, t1: t + d2, line: line2, moving: true });
      tEnds.push(t + d2);
    }
    t = Math.max(t + C.raise_s, ...tEnds);
    // Back round the side to the back of the ambulance, and in.
    const pts2 = wayRound(F.local(beside.x, beside.z), F.local(F.world(backMid - 1.4, 0).x, F.world(backMid - 1.4, 0).z), { clear: CREW.wheel_clear_m });
    const line3 = polyline(F, [...pts2, { a: backMid, s: 0 }]), dur3 = Math.max(1, line3.length / C.wheel_ms);
    stretcher.push({ t0: t, t1: t + dur3, line: line3, lift: [C.deck_m, C.deck_m], from: along, wheel: true, end: intoBack });
    // (Each takes the end nearer the way it goes: the one behind pushes, the one ahead leads.)
    const lead = Math.cos(turn(along, along_(stretcher[stretcher.length - 1], 1.5).yaw)) >= 0 ? 1 : 0;
    // (The one leading steps aside to the doors as it comes up to them.)
    crew[lead].push({ t0: t, t1: t + dur3, line: line3, ahead: C.stretcher_m / 2 + 0.35, aside: F.world(-(B.back.face + 0.55), B.back.crew + 0.75), moving: true, work: "carry", move: "StretcherCarry", walks: true });
    crew[1 - lead].push({ t0: t, t1: t + dur3, line: line3, ahead: -C.stretcher_m / 2 - 0.35, moving: true, work: "carry", move: "StretcherCarry", walks: true });
    t += dur3;
    // Raised to the floor and rolled in, the one behind pushing it home; the other at the doors.
    stretcher.push({ t0: t, t1: t + C.roll_in_s, x: F.world(backMid, 0).x, z: F.world(backMid, 0).z, yaw: intoBack, slide: [0, 1], lift: [C.deck_m, C.floor_m] });
    const pusher = F.world(backMid - C.stretcher_m / 2 - 0.45, 0), pushed = F.world(-(B.back.face + 0.5), 0);
    crew[1 - lead].push({ t0: t, t1: t + C.roll_in_s, line: polyline(F, [F.local(pusher.x, pusher.z), F.local(pushed.x, pushed.z)]), moving: true, work: "carry", move: "StretcherCarry", walks: true });
    hold(crew[lead], t, t + C.roll_in_s, F.world(-(B.back.face + 0.55), B.back.crew + 0.75), F.yawOf(0, -1), { work: "carry" });
    loads.push({ ...lifted, inside: t + C.roll_in_s });
    t += C.roll_in_s;
    // (Another to fetch: the stretcher out again for them, emptied onto the bench inside.)
    stretcher.push({ t0: t, t1: t + (i + 1 < casualties.length ? 0.6 : 1e9), inside: true });
    t += i + 1 < casualties.length ? 0.6 : 0;
    // (The crew to the back for the next.)
    if (i + 1 < casualties.length) for (let k = 0; k < 2; k += 1) { const last = crew[k][crew[k].length - 1]; t = Math.max(t, walk(crew[k], last.t1, last.line ? along_(last) : last, atBack(k))); }
  }
  // The back shut, one leaf each; then each to their own door, round their own side, and in.
  const closing = t;
  for (let k = 0; k < 2; k += 1) {
    const last = crew[k][crew[k].length - 1], from = last.line ? along_(last) : last;
    const tt = walk(crew[k], last.t1, from, atBack(k));
    if (tt < t) hold(crew[k], tt, t, atBack(k), intoBack);
  }
  t = Math.max(t, ...crew.map((m) => m[m.length - 1].t1));
  for (let k = 0; k < 2; k += 1) hold(crew[k], t, t + C.back_shut_s, atBack(k), intoBack, { work: "door" });
  back.push({ t0: t, t1: t + C.back_shut_s, from: 1, to: 0 });
  t += C.back_shut_s;
  const tIn = [];
  for (let k = 0; k < 2; k += 1) {
    const t1 = walk(crew[k], t, atBack(k), door(k));
    cab[k].push({ t0: t1, t1: t1 + C.cab_open_s, from: 0, to: 1 });
    hold(crew[k], t1, t1 + C.cab_open_s + C.in_s, door(k), cabFace(k), { work: "door" });
    cab[k].push({ t0: t1 + C.cab_open_s + C.in_s, t1: t1 + C.cab_open_s + C.in_s + C.cab_shut_s, from: 1, to: 0 });
    tIn.push(t1 + C.cab_open_s + C.in_s + C.cab_shut_s);
  }
  const end = Math.max(...tIn);
  return { a: { x: a.x, z: a.z, yaw: a.yaw }, tracks: { crew, stretcher, back, cab }, loads, closing, end };
}
//: Where a walking segment ends (or ``d`` m along it).
function along_(seg, d = null) { const p = along(seg.line, d === null ? seg.line.length : d); return { x: p.x, z: p.z, yaw: p.yaw }; }

//: A track's state at ``t``: the segment it is in (or the last one begun).
function segAt(track, t) {
  let seg = null;
  for (const s of track) { if (s.t0 <= t) seg = s; else break; }
  return seg;
}
const openAt = (track, t) => { const s = segAt(track, t); return s ? s.from + (s.to - s.from) * ease((t - s.t0) / Math.max(1e-6, s.t1 - s.t0)) : 0; };

//: The call at ``t`` seconds from pulling up: { crew: [{x, z, yaw, visible, moving, move, moveWalks,
//: work}], stretcher: {x, z, yaw, lift, slide, legs, visible}, back (0 shut .. 1 open), cab: [open, open],
//: casualties: {id: {x, z, yaw, lift, on, hidden}}, phase: "working" | "closing" | "done" }.
export function crewAt(script, t) {
  const C = CREW, T = script.tracks;
  const crew = [0, 1].map((k) => {
    const s = segAt(T.crew[k], t);
    if (!s || t >= script.end - C.cab_shut_s * 0.5 && t > s.t1) return { visible: false };
    // (Out of sight before they are out of the cab, and once they are back in it.)
    const last = T.crew[k][T.crew[k].length - 1];
    if (s === last && t > s.t1 - C.cab_shut_s * 0.2 && s.work === "door" && t > script.closing) return { visible: false };
    if (s.line) {
      const u = clamp01((t - s.t0) / Math.max(1e-6, s.t1 - s.t0)), d = u * s.line.length + (s.ahead || 0);
      let p = along(s.line, d);
      // (Ahead of the stretcher, past the end of its way: off to one side, not on into the body.)
      if (s.aside && d > s.line.length - 1.2) { const e = along(s.line, s.line.length - 1.2), k2 = ease((d - s.line.length + 1.2) / (s.ahead || 1)); p = { x: e.x + (s.aside.x - e.x) * k2, z: e.z + (s.aside.z - e.z) * k2, yaw: Math.atan2(-(s.aside.x - e.x), -(s.aside.z - e.z)) }; }
      return { visible: true, x: p.x, z: p.z, yaw: p.yaw, moving: Boolean(s.moving) && u < 1, move: s.move || null, moveWalks: Boolean(s.walks), work: s.work || null };
    }
    return { visible: true, x: s.x, z: s.z, yaw: s.yaw, moving: false, move: s.move || null, moveWalks: false, work: s.work || null };
  });
  // The stretcher.
  let st = { visible: false };
  const s = segAt(T.stretcher, t);
  if (s && !s.inside) {
    const u = clamp01((t - s.t0) / Math.max(1e-6, s.t1 - s.t0)), e = ease(u);
    const lift = s.lift ? s.lift[0] + (s.lift[1] - s.lift[0]) * e : C.deck_m;
    if (s.line) {
      // Wheeled: the middle along the way, turned as a trailer is -- to the line between its ends --
      // and from the way it stood at first over the first second.
      const d = u * s.line.length, h = C.stretcher_m / 2, p = along(s.line, d), q0 = along(s.line, d - h), q1 = along(s.line, d + h);
      let yaw = Math.atan2(-(q1.x - q0.x), -(q1.z - q0.z));
      if (!(Math.hypot(q1.x - q0.x, q1.z - q0.z) > 0.2)) yaw = p.yaw;
      if (s.from !== undefined) yaw = s.from + turn(s.from, yaw) * ease((t - s.t0) / C.turn_s);
      if (s.end !== undefined) yaw = yaw + turn(yaw, s.end) * ease((t - (s.t1 - C.turn_s)) / C.turn_s);
      st = { visible: true, x: p.x, z: p.z, yaw, lift, slide: 0, legs: 1 };
    } else {
      const slide = s.slide ? s.slide[0] + (s.slide[1] - s.slide[0]) * e : 0;
      let yaw = s.yaw;
      if (s.turnFrom) { const was = T.stretcher[T.stretcher.indexOf(s) - 1], w = was ? crewYawEnd(was) : yaw; yaw = w + turn(w, s.yaw) * ease(u * 1.6); }
      // (In and out on its rails: ``slide`` 0 standing at the back, 1 all the way in.)
      const F = frameOf(script.a), at = slide ? (() => { const l = F.local(s.x, s.z); return F.world(l.a + slide * 1.9, l.s); })() : { x: s.x, z: s.z };
      st = { visible: slide < 0.97, x: at.x, z: at.z, yaw, lift, slide, legs: clamp01(1 - slide * 1.6) };
    }
  }
  const casualties = {};
  for (const L of script.loads) {
    if (t < L.on) continue;
    if (t >= L.inside) { casualties[L.id] = { hidden: true }; continue; }
    if (t < L.lifted) {
      // Lifted across: up off the road, over, and down onto the deck.
      const u = ease((t - L.on) / (L.lifted - L.on));
      casualties[L.id] = { on: false, x: L.from.x + (L.to.x - L.from.x) * u, z: L.from.z + (L.to.z - L.from.z) * u, yaw: L.from.yaw + turn(L.from.yaw, L.to.yaw) * u,
        lift: (C.low_m + 0.06) * u + Math.sin(u * Math.PI) * 0.25 };
      continue;
    }
    casualties[L.id] = st.visible || st.slide > 0 ? { on: true, x: st.x, z: st.z, yaw: st.yaw, lift: st.lift + 0.06, hidden: !st.visible } : { hidden: true };
  }
  return { crew, stretcher: st, back: openAt(T.back, t), cab: [openAt(T.cab[0], t), openAt(T.cab[1], t)], casualties, phase: t >= script.end ? "done" : t >= script.closing ? "closing" : "working" };
}
const crewYawEnd = (seg) => (seg.line ? (() => { const q0 = along(seg.line, seg.line.length - CREW.stretcher_m / 2), q1 = along(seg.line, seg.line.length + CREW.stretcher_m / 2); return Math.atan2(-(q1.x - q0.x), -(q1.z - q0.z)); })() : seg.yaw);
